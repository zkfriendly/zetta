import { NextResponse } from "next/server";
import { isAddress, type Address } from "viem";
import { ZETTA_CONTRACTS } from "@/lib/config";
import { formatFullEnsName, sanitizeEnsLabel, ZETTA_ENS_RESOLVER_ABI } from "@/lib/ens";
import { getFastSepoliaFees, getServerClients, withRelayerLock } from "@/lib/serverWallet";

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as { label?: string; initialVault?: string };
    const cleanLabel = sanitizeEnsLabel(body.label ?? "");

    if (!cleanLabel || cleanLabel.length < 1 || cleanLabel.length > 32 || cleanLabel.startsWith("-") || cleanLabel.endsWith("-")) {
      return NextResponse.json(
        { error: "Label must be 1–32 lowercase letters, numbers, or hyphens." },
        { status: 400 }
      );
    }

    if (!body.initialVault || !isAddress(body.initialVault)) {
      return NextResponse.json({ error: "Invalid initialVault address." }, { status: 400 });
    }

    const initialVault = body.initialVault as Address;

    const result = await withRelayerLock(async () => {
      const { publicClient, walletClient } = getServerClients();

      const available = await publicClient.readContract({
        address: ZETTA_CONTRACTS.ensResolver,
        abi: ZETTA_ENS_RESOLVER_ABI,
        functionName: "isAvailable",
        args: [cleanLabel],
      });

      if (!available) {
        throw new Error(`${formatFullEnsName(cleanLabel)} is already claimed.`);
      }

      const fees = await getFastSepoliaFees(publicClient);
      const txHash = await walletClient.writeContract({
        address: ZETTA_CONTRACTS.ensResolver,
        abi: ZETTA_ENS_RESOLVER_ABI,
        functionName: "registerSubname",
        args: [cleanLabel, initialVault],
        ...fees,
      });

      const receipt = await publicClient.waitForTransactionReceipt({
        hash: txHash,
        confirmations: 1,
      });

      if (receipt.status !== "success") {
        throw new Error("ENS registration transaction reverted on-chain.");
      }

      return {
        txHash,
        label: cleanLabel,
        fullName: formatFullEnsName(cleanLabel),
        initialVault,
        blockNumber: receipt.blockNumber.toString(),
      };
    });

    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to register ENS subname";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
