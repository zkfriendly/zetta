import { NextResponse } from "next/server";
import { ENS_SEPOLIA, SEPOLIA_CHAIN_ID, UNISWAP_SEPOLIA, ZETTA_CONTRACTS } from "@/lib/config";

/**
 * Standard A2A Agent Discovery Card at `/.well-known/agent.json`.
 */
export async function GET(req: Request) {
  const fwdHost = req.headers.get("x-forwarded-host");
  const fwdProto = req.headers.get("x-forwarded-proto") || "https";
  const origin = fwdHost ? `${fwdProto}://${fwdHost}` : new URL(req.url).origin;

  return NextResponse.json({
    name: "Zetta — Binary Post-Quantum Vault Agent",
    description:
      "Post-quantum single-use rotating Ethereum wallet and autonomous DeFi pilot powered by EIP-7702 atomic burn-and-rotate, ENSv2 Universal Pointer (*.zetta.eth), and Uniswap V3.",
    version: "1.0.0",
    url: origin,
    chainId: SEPOLIA_CHAIN_ID,
    contracts: {
      zettaBurnSweeper: ZETTA_CONTRACTS.burnSweeper,
      zettaEnsResolver: ZETTA_CONTRACTS.ensResolver,
      ensUniversalResolver: ENS_SEPOLIA.universalResolver,
      uniswapV3PositionManager: UNISWAP_SEPOLIA.positionManager,
      uniswapV3SwapRouter02: UNISWAP_SEPOLIA.swapRouter02,
    },
    capabilities: {
      mcp: true,
      a2aDiscovery: true,
      postQuantumSingleUseRotation: true,
      uniswapV3SwapAndLpZap: true,
      autonomousBurnedVaultRescue: true,
    },
    endpoints: {
      mcp: `${origin}/api/mcp`,
      agentCardTemplate: `${origin}/api/agent/{label}/card`,
      intentPlanner: `${origin}/api/agent/plan`,
      uniswapQuote: `${origin}/api/uniswap/quote`,
    },
  });
}
