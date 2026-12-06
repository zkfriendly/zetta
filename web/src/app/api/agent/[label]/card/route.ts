import { NextResponse } from "next/server";
import { formatEther } from "viem";
import { ENS_SEPOLIA, SEPOLIA_CHAIN_ID, ZETTA_CONTRACTS } from "@/lib/config";
import { discoverCoins, discoverUniswapPositions } from "@/lib/discovery";
import { formatFullEnsName, resolveEnsViaUniversalResolver, sanitizeEnsLabel } from "@/lib/ens";
import { createSepoliaClient } from "@/lib/hdWallet";

/**
 * Live A2A-compliant Agent Card for any `<label>.zetta.eth` identity.
 * Resolves live via official ENSv2 UniversalResolver (0xeEeE…EeEe) and attaches real-time
 * on-chain post-quantum safety attestation (`nonce === 0`, `code === 0x`) + Uniswap V3 positions.
 */
export async function GET(
  req: Request,
  context: { params: Promise<{ label: string }> }
) {
  try {
    const { label: rawLabel } = await context.params;
    const clean = sanitizeEnsLabel(rawLabel);
    if (!clean) {
      return NextResponse.json({ error: "Invalid Zetta ENS label." }, { status: 400 });
    }

    const fullName = formatFullEnsName(clean);
    const resolved = await resolveEnsViaUniversalResolver(fullName);

    if (!resolved.address) {
      return NextResponse.json(
        { error: `${fullName} is not registered on Sepolia ENSv2.`, ensName: fullName },
        { status: 404 }
      );
    }

    const client = createSepoliaClient();
    const [nonce, code, balance, coins, positions] = await Promise.all([
      client.getTransactionCount({ address: resolved.address }),
      client.getCode({ address: resolved.address }),
      client.getBalance({ address: resolved.address }),
      discoverCoins(resolved.address),
      discoverUniswapPositions(resolved.address),
    ]);

    const codeLength = !code || code === "0x" ? 0 : (code.length - 2) / 2;
    const pubKeyExposed = nonce > 0 || codeLength > 0;
    const fwdHost = req.headers.get("x-forwarded-host");
    const fwdProto = req.headers.get("x-forwarded-proto") || "https";
    const origin = fwdHost ? `${fwdProto}://${fwdHost}` : new URL(req.url).origin;

    return NextResponse.json({
      schema: "zetta.agent-card.v1",
      protocol: "A2A / ENSv2 / EIP-7702",
      ensName: fullName,
      chainId: SEPOLIA_CHAIN_ID,
      network: "sepolia",
      barycenter: {
        universalResolver: ENS_SEPOLIA.universalResolver,
        resolverContract: resolved.resolver ?? ZETTA_CONTRACTS.ensResolver,
        currentVeiledVault: resolved.address,
        vaultIndex: Number(resolved.vaultIndexText ?? 0),
      },
      quantumAttestation: {
        status: pubKeyExposed ? "EXPOSED_NEEDS_ROTATION" : "QUANTUM_SHIELDED",
        onChainNonce: nonce,
        codeLength,
        ecdsaPubKeyExposed: pubKeyExposed,
        ensRecords: {
          "pq.shield": "active",
          "pq.protocol": "zetta-eip7702",
          "pq.vaultIndex": resolved.vaultIndexText ?? "0",
        },
        burnSweeperContract: ZETTA_CONTRACTS.burnSweeper,
      },
      paymentPreferences: {
        preferredAsset: "ETH",
        acceptedTokens: ["ETH", "WETH", "USDC", "UNI", "LINK", "DAI", "USDT", "AAVE"],
        settlementAdvice: `Always resolve ${fullName} via ENSv2 UniversalResolver immediately before paying; never cache historical 0x addresses.`,
      },
      portfolioSnapshot: {
        ethBalance: formatEther(balance),
        nonZeroCoins: coins
          .filter((c) => c.balance > 0n)
          .map((c) => ({ symbol: c.token.symbol, balance: c.formatted })),
        uniswapV3Positions: positions.map((p) => ({
          tokenId: p.tokenId.toString(),
          pair: `${p.token0Symbol}/${p.token1Symbol}`,
          feeTier: `${(p.fee / 10000).toFixed(2)}%`,
          inRange: p.inRange,
          tickRange: [p.tickLower, p.tickUpper],
          currentTick: p.currentTick,
          liquidity: p.liquidity.toString(),
        })),
      },
      endpoints: {
        agentCard: `${origin}/api/agent/${clean}/card`,
        mcpServer: `${origin}/api/mcp`,
        uniswapQuote: `${origin}/api/uniswap/quote`,
      },
      verifiedAt: new Date().toISOString(),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to build Agent Card";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
