import { NextResponse } from "next/server";
import { isAddress, parseEther, type Address } from "viem";
import { getFastSepoliaFees, getServerClients, withRelayerLock } from "@/lib/serverWallet";

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as { recipient?: string; amountEth?: string };
    if (!body.recipient || !isAddress(body.recipient)) {
      return NextResponse.json({ error: "Invalid recipient address." }, { status: 400 });
    }

    const requested = Number(body.amountEth ?? "0.05");
    if (!Number.isFinite(requested) || requested <= 0 || requested > 0.1) {
      return NextResponse.json(
        { error: "Faucet amount must be between 0.001 and 0.1 Sepolia ETH." },
        { status: 400 }
      );
    }

    const recipient = body.recipient as Address;
    const value = parseEther(String(requested));

    const result = await withRelayerLock(async () => {
      const { publicClient, walletClient } = getServerClients();
      const fees = await getFastSepoliaFees(publicClient);
      const txHash = await walletClient.sendTransaction({
        to: recipient,
        value,
        ...fees,
      });
      const receipt = await publicClient.waitForTransactionReceipt({
        hash: txHash,
        confirmations: 1,
      });
      return {
        txHash,
        recipient,
        amountEth: String(requested),
        blockNumber: receipt.blockNumber.toString(),
      };
    });

    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Faucet transfer failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
