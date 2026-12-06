import { NextResponse } from "next/server";
import { isAddress } from "viem";
import { SEPOLIA_CHAIN_ID, ZETTA_CONTRACTS } from "@/lib/config";
import { ZETTA_BURN_SWEEPER_ABI, type SerializedRotationPayload } from "@/lib/eip7702";
import { getFastSepoliaFees, getServerClients, withRelayerLock } from "@/lib/serverWallet";

export async function POST(req: Request) {
  try {
    const payload = (await req.json()) as SerializedRotationPayload;

    if (!payload?.burnedVault || !isAddress(payload.burnedVault)) {
      return NextResponse.json({ error: "Invalid burnedVault address." }, { status: 400 });
    }
    if (!payload?.plan?.nextVault || !isAddress(payload.plan.nextVault)) {
      return NextResponse.json({ error: "Invalid nextVault address." }, { status: 400 });
    }

    if (payload.authorization) {
      if (
        payload.authorization.address?.toLowerCase() !== ZETTA_CONTRACTS.burnSweeper.toLowerCase()
      ) {
        return NextResponse.json(
          { error: "Relayer only sponsors delegations to the audited ZettaBurnSweeper contract." },
          { status: 400 }
        );
      }
      if (payload.authorization.chainId !== SEPOLIA_CHAIN_ID) {
        return NextResponse.json(
          { error: "Authorization chainId must be Sepolia (11155111)." },
          { status: 400 }
        );
      }
    }

    const result = await withRelayerLock(async () => {
      const { publicClient, walletClient } = getServerClients();

      // If authorization omitted (e.g. autonomous rescue sweep of an already-delegated vault),
      // verify on-chain that the vault is already delegated to our audited ZettaBurnSweeper.
      if (!payload.authorization) {
        const existingCode = await publicClient.getCode({ address: payload.burnedVault });
        const expectedCode = `0xef0100${ZETTA_CONTRACTS.burnSweeper.slice(2).toLowerCase()}`;
        if (!existingCode || existingCode.toLowerCase() !== expectedCode) {
          throw new Error("Vault is not delegated to ZettaBurnSweeper and no EIP-7702 authorization was supplied.");
        }
      }

      const planStruct = {
        calls: payload.plan.calls.map((c) => ({
          target: c.target,
          value: BigInt(c.value),
          data: c.data,
        })),
        sweepTokens: payload.plan.sweepTokens,
        nftContracts: payload.plan.nftContracts,
        nftIds: payload.plan.nftIds.map((id) => BigInt(id)),
        ensResolver: payload.plan.ensResolver,
        ensLabelHash: payload.plan.ensLabelHash,
        nextVault: payload.plan.nextVault,
        relayerFee: BigInt(payload.plan.relayerFee),
        deadline: BigInt(payload.plan.deadline),
      };

      const gasBudget =
        planStruct.calls.length >= 3
          ? 6_000_000n
          : planStruct.calls.length >= 2 || planStruct.nftIds.length > 0
            ? 3_000_000n
            : 1_500_000n;

      const fees = await getFastSepoliaFees(publicClient);

      const txHash = payload.authorization
        ? await walletClient.writeContract({
            address: payload.burnedVault,
            abi: ZETTA_BURN_SWEEPER_ABI,
            functionName: "executeAndRotate",
            authorizationList: [
              {
                address: payload.authorization.address,
                chainId: payload.authorization.chainId,
                nonce: payload.authorization.nonce,
                r: payload.authorization.r,
                s: payload.authorization.s,
                yParity: payload.authorization.yParity,
              },
            ],
            args: [planStruct, payload.signature],
            gas: gasBudget,
            ...fees,
          })
        : await walletClient.writeContract({
            address: payload.burnedVault,
            abi: ZETTA_BURN_SWEEPER_ABI,
            functionName: "executeAndRotate",
            args: [planStruct, payload.signature],
            gas: gasBudget,
            ...fees,
          });

      const receipt = await publicClient.waitForTransactionReceipt({
        hash: txHash,
        confirmations: 1,
      });

      if (receipt.status !== "success") {
        throw new Error(`Atomic EIP-7702 rotation reverted on-chain (tx: ${txHash}).`);
      }

      return {
        txHash,
        blockNumber: receipt.blockNumber.toString(),
        gasUsed: receipt.gasUsed.toString(),
        status: receipt.status,
      };
    });

    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to relay EIP-7702 rotation";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
