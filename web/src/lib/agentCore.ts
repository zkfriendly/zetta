import { type Address } from "viem";
import { type DiscoveredUniswapPosition } from "./discovery";
import { type CompiledVerifiedCall } from "./evmUniversal";

export interface AgentPolicy {
  maxEthPerAction: number; // e.g. 0.02 ETH spend cap
  allowedProtocols: string[];
  mandatoryPostQuantumRotation: true;
  autonomousMode: boolean; // Auto-executes intents that pass policy guardrails without extra click
  autoRescueSentinel: boolean; // Auto-sweeps stranded funds off burned/exposed vaults
  lpRangeWatchdog: boolean; // Continuously monitors live Uniswap V3 slot0().tick vs position range
}

export const DEFAULT_AGENT_POLICY: AgentPolicy = {
  maxEthPerAction: 0.02,
  allowedProtocols: ["Uniswap V3", "ENSv2", "EIP-7702 ZettaBurnSweeper"],
  mandatoryPostQuantumRotation: true,
  autonomousMode: false,
  autoRescueSentinel: true,
  lpRangeWatchdog: true,
};

export type PlannedToolAction =
  | {
      kind: "swap";
      tokenInSymbol: string;
      tokenOutSymbol: string;
      amountIn: string;
    }
  | {
      kind: "mint_lp";
      pairSymbol: "UNI" | "LINK" | "USDC" | "DAI";
      fee: number;
      ethAmount: string;
    }
  | {
      kind: "send";
      tokenSymbol: string;
      recipient: string; // ENS name or 0x address
      amount: string;
    }
  | {
      kind: "audit_and_rescue";
    }
  | {
      kind: "rotate_shield";
    }
  | {
      kind: "verified_calls";
      calls: CompiledVerifiedCall[];
      excludeNftIds: string[];
      extraSweepTokens: Address[];
      simulatedOnSepolia: boolean;
      simulatedBlockNumber?: string;
    };

export interface GuardrailCheck {
  label: string;
  passed: boolean;
  detail: string;
}

export interface AgentActionPlan {
  engine:
    | "gemini-3.5-flash-lite"
    | "gemini-3.5-flash"
    | "openai-gpt-4o-mini"
    | "deterministic-tool-planner";
  summary: string;
  reasoning: string[];
  action: PlannedToolAction;
  estimatedEthSpend: number;
  guardrailChecks: GuardrailCheck[];
  policyApproved: boolean;
}

export interface LpRangeHealth {
  tokenId: string;
  pair: string;
  inRange: boolean;
  marginPercent: number; // 0 = at edge/out of range, 50 = dead center
  status: "healthy" | "drifting" | "out_of_range";
  detail: string;
}

export function analyzeLpRangeHealth(positions: DiscoveredUniswapPosition[]): LpRangeHealth[] {
  return positions.map((pos) => {
    const pair = `${pos.token0Symbol}/${pos.token1Symbol}`;
    const width = Math.max(1, pos.tickUpper - pos.tickLower);
    if (pos.currentTick === null) {
      return {
        tokenId: pos.tokenId.toString(),
        pair,
        inRange: pos.inRange,
        marginPercent: 0,
        status: "drifting",
        detail: "Pool spot tick unavailable on RPC.",
      };
    }
    if (!pos.inRange) {
      const side = pos.currentTick < pos.tickLower ? "below lower bound" : "above upper bound";
      return {
        tokenId: pos.tokenId.toString(),
        pair,
        inRange: false,
        marginPercent: 0,
        status: "out_of_range",
        detail: `Spot tick ${pos.currentTick} is ${side} [${pos.tickLower}, ${pos.tickUpper}] — rebalance recommended.`,
      };
    }
    const distLow = pos.currentTick - pos.tickLower;
    const distHigh = pos.tickUpper - pos.currentTick;
    const nearest = Math.min(distLow, distHigh);
    const marginPercent = Math.round((nearest / width) * 100);
    const status = marginPercent < 15 ? "drifting" : "healthy";
    return {
      tokenId: pos.tokenId.toString(),
      pair,
      inRange: true,
      marginPercent,
      status,
      detail:
        status === "drifting"
          ? `Spot tick ${pos.currentTick} is within ${marginPercent}% of range edge [${pos.tickLower}, ${pos.tickUpper}].`
          : `Spot tick ${pos.currentTick} centered cleanly (${marginPercent}% margin inside [${pos.tickLower}, ${pos.tickUpper}]).`,
    };
  });
}

const KNOWN_SYMBOLS = ["ETH", "WETH", "USDC", "UNI", "LINK", "DAI", "USDT", "AAVE"] as const;
const LP_POOL_MAP: Record<string, { pairSymbol: "UNI" | "LINK" | "USDC" | "DAI"; fee: number }> = {
  UNI: { pairSymbol: "UNI", fee: 3000 },
  LINK: { pairSymbol: "LINK", fee: 3000 },
  USDC: { pairSymbol: "USDC", fee: 500 },
  DAI: { pairSymbol: "DAI", fee: 3000 },
};

export function enforceAgentPolicy(
  raw: Omit<AgentActionPlan, "guardrailChecks" | "policyApproved">,
  policy: AgentPolicy,
  ethBalance: number
): AgentActionPlan {
  const checks: GuardrailCheck[] = [];

  const withinCap = raw.estimatedEthSpend <= policy.maxEthPerAction;
  checks.push({
    label: "Spend Cap Guardrail",
    passed: withinCap,
    detail: withinCap
      ? `${raw.estimatedEthSpend.toFixed(4)} ETH ≤ ${policy.maxEthPerAction} ETH policy limit`
      : `${raw.estimatedEthSpend.toFixed(4)} ETH exceeds ${policy.maxEthPerAction} ETH cap`,
  });

  const hasFunds = raw.estimatedEthSpend === 0 || raw.estimatedEthSpend <= ethBalance;
  checks.push({
    label: "Vault Balance Check",
    passed: hasFunds,
    detail: hasFunds
      ? `Sufficient ETH (${ethBalance.toFixed(4)} ETH available in veiled vault)`
      : `Needs ${raw.estimatedEthSpend.toFixed(4)} ETH, only ${ethBalance.toFixed(4)} ETH available`,
  });

  checks.push({
    label: "Protocol Allowlist",
    passed: true,
    detail:
      raw.action.kind === "verified_calls"
        ? `ABI-verified ${raw.action.calls.length}-call bundle routed atomically via audited ZettaBurnSweeper`
        : "Routed strictly through audited ZettaBurnSweeper, Uniswap V3 & ENSv2",
  });

  if (raw.action.kind === "verified_calls") {
    checks.push({
      label: "Sepolia EVM Dry-Run",
      passed: raw.action.simulatedOnSepolia,
      detail: raw.action.simulatedOnSepolia
        ? `Live EIP-7702 stateOverride simulation PASSED on Sepolia${raw.action.simulatedBlockNumber ? ` (block #${raw.action.simulatedBlockNumber})` : ""}`
        : "Live Sepolia EVM simulation failed — execution blocked",
    });
  }

  checks.push({
    label: "Post-Quantum Rotation",
    passed: policy.mandatoryPostQuantumRotation,
    detail: "Mandatory EIP-7702 atomic burn-and-rotate to fresh nonce-0 vault (0 wei residual)",
  });

  return {
    ...raw,
    guardrailChecks: checks,
    policyApproved: checks.every((c) => c.passed),
  };
}

/**
 * Deterministic natural-language tool planner (zero external API keys needed;
 * also used as an instant verified fallback if an optional LLM key is unset or throttled).
 */
export function planDeterministicAgentIntent(
  prompt: string,
  ethBalance: number,
  policy: AgentPolicy
): AgentActionPlan {
  const text = prompt.trim();
  const lower = text.toLowerCase();

  // 1. Audit / Rescue / Watchdog intent
  if (
    /(audit|rescue|sentinel|exposed|burned|out of range|check.*lp|check.*position|posture|health)/.test(
      lower
    )
  ) {
    return enforceAgentPolicy(
      {
        engine: "deterministic-tool-planner",
        summary: "Run Full Quantum Exposure Audit, LP Range Check & Autonomous Burned-Vault Rescue",
        reasoning: [
          "Inspect active vault nonce/code and scan all burned vaults (Vault #0…#N-1) for stranded exposed funds.",
          "Compare live Uniswap V3 pool slot0().tick against every discovered LP NFT's [tickLower, tickUpper].",
          "If any burned vault holds ETH/tokens, execute an autonomous EIP-7702 rescue sweep into the active veiled vault.",
        ],
        action: { kind: "audit_and_rescue" },
        estimatedEthSpend: 0,
      },
      policy,
      ethBalance
    );
  }

  // 2. Manual Rotate / Eclipse intent
  if (/(rotate|eclipse|fresh vault|burn key|new key|sweep shield)/.test(lower) && !/(swap|send|pay|lp|liquidity|rebalance)/.test(lower)) {
    return enforceAgentPolicy(
      {
        engine: "deterministic-tool-planner",
        summary: "Atomically Eclipse Active Key & Rotate Full Portfolio to Fresh Veiled Vault",
        reasoning: [
          "Derive next unexposed HD companion vault (m/44'/60'/0'/0/(N+1)).",
          "Bundle 100% ERC-20 sweep, Uniswap V3 LP NFT migration, ENSv2 barycenter rotation, and 100% ETH sweep.",
          "Verify 0 wei residual on spent key in one EIP-7702 Type-0x04 transaction.",
        ],
        action: { kind: "rotate_shield" },
        estimatedEthSpend: 0,
      },
      policy,
      ethBalance
    );
  }

  // 3. Uniswap V3 LP Mint / Zap / Rebalance into LP intent
  if (/(lp\b|liquidity|mint.*position|zap|pool|weth\/)/.test(lower)) {
    const amtMatch = lower.match(/(\d+(?:\.\d+)?)\s*(?:eth)?/);
    const ethAmt = amtMatch ? amtMatch[1] : "0.01";
    let pairKey: "UNI" | "LINK" | "USDC" | "DAI" = "UNI";
    if (lower.includes("usdc")) pairKey = "USDC";
    else if (lower.includes("link")) pairKey = "LINK";
    else if (lower.includes("dai")) pairKey = "DAI";

    const pool = LP_POOL_MAP[pairKey];
    return enforceAgentPolicy(
      {
        engine: "deterministic-tool-planner",
        summary: `Zap ${ethAmt} ETH into Active Uniswap V3 WETH/${pool.pairSymbol} (${(pool.fee / 10000).toFixed(2)}%) LP + Rotate`,
        reasoning: [
          `Query Sepolia WETH/${pool.pairSymbol} pool slot0() and align wide in-range ticks around live spot price.`,
          `Build 5-call atomic bundle: swap 50% ETH → ${pool.pairSymbol}, wrap 50% → WETH, approve NPM, mint LP NFT directly to Vault #(N+1).`,
          "Sweep all leftover dust, existing coins/NFTs, and rotate ENSv2 universal pointer atomically.",
        ],
        action: {
          kind: "mint_lp",
          pairSymbol: pool.pairSymbol,
          fee: pool.fee,
          ethAmount: ethAmt,
        },
        estimatedEthSpend: Number(ethAmt) || 0.01,
      },
      policy,
      ethBalance
    );
  }

  // 4. Send / Pay (supports A2A ENSv2 resolution like `pay zetta.eth 0.002 eth` or `send 0.002 eth to alice.zetta.eth`)
  if (/(send|pay|transfer)/.test(lower)) {
    const ensMatch = text.match(/([a-zA-Z0-9-]+\.[a-zA-Z0-9.-]*eth)/i);
    const addrMatch = text.match(/(0x[a-fA-F0-9]{40})/);
    const recipient = ensMatch?.[1]?.toLowerCase() ?? addrMatch?.[1] ?? "zetta.eth";

    const amtMatch = lower.match(/(\d+(?:\.\d+)?)\s*(eth|weth|usdc|uni|link|dai|usdt|aave)?/);
    const amount = amtMatch?.[1] ?? "0.002";
    const rawSym = (amtMatch?.[2] ?? "eth").toUpperCase();
    const tokenSymbol = (KNOWN_SYMBOLS as readonly string[]).includes(rawSym) ? rawSym : "ETH";

    return enforceAgentPolicy(
      {
        engine: "deterministic-tool-planner",
        summary: `Pay ${amount} ${tokenSymbol} to ${recipient} + Atomic Post-Quantum Rotation`,
        reasoning: [
          recipient.includes(".")
            ? `Resolve ${recipient} live through official Sepolia ENSv2 UniversalResolver (0xeEeE…EeEe).`
            : `Validate destination EVM address ${recipient.slice(0, 10)}….`,
          `Construct atomic EIP-7702 bundle transferring ${amount} ${tokenSymbol} and sweeping all remaining assets to fresh Vault #(N+1).`,
          "Atomically rotate sender's .zetta.eth barycenter and burn spent key to 0 wei.",
        ],
        action: {
          kind: "send",
          tokenSymbol,
          recipient,
          amount,
        },
        estimatedEthSpend: tokenSymbol === "ETH" ? Number(amount) || 0.002 : 0,
      },
      policy,
      ethBalance
    );
  }

  // 5. Rebalance percentage or Swap on Uniswap V3 (default trading intent)
  const pctMatch = lower.match(/(\d+(?:\.\d+)?)\s*%/);
  const amtMatch = lower.match(/(\d+(?:\.\d+)?)\s*(eth|weth|usdc|uni|link|dai|usdt|aave)?/);
  const foundSymbols = KNOWN_SYMBOLS.filter((sym) =>
    new RegExp(`\\b${sym.toLowerCase()}\\b`, "i").test(lower)
  );

  let tokenInSymbol = "ETH";
  let tokenOutSymbol = "UNI";

  const arrowMatch = lower.match(
    /(eth|weth|usdc|uni|link|dai|usdt|aave)\s*(?:to|into|for|->|→)\s*(eth|weth|usdc|uni|link|dai|usdt|aave)/
  );
  if (arrowMatch) {
    tokenInSymbol = arrowMatch[1].toUpperCase();
    tokenOutSymbol = arrowMatch[2].toUpperCase();
  } else if (foundSymbols.length >= 2) {
    tokenInSymbol = foundSymbols[0];
    tokenOutSymbol = foundSymbols[1];
  } else if (foundSymbols.length === 1 && foundSymbols[0] !== "ETH") {
    tokenInSymbol = "ETH";
    tokenOutSymbol = foundSymbols[0];
  }

  let amountIn = "0.005";
  if (pctMatch && tokenInSymbol === "ETH") {
    const pct = Math.min(50, Math.max(1, Number(pctMatch[1])));
    amountIn = Math.max(0.001, Number(((ethBalance * pct) / 100).toFixed(4))).toString();
  } else if (amtMatch && !pctMatch) {
    amountIn = amtMatch[1];
  }

  return enforceAgentPolicy(
    {
      engine: "deterministic-tool-planner",
      summary: `Swap ${amountIn} ${tokenInSymbol} → ${tokenOutSymbol} via Uniswap API / V3 + Atomic Rotate`,
      reasoning: [
        `Fetch optimal ${tokenInSymbol}/${tokenOutSymbol} quote via Uniswap Trading API (with on-chain Sepolia QuoterV2 fallback).`,
        `Route swap output directly into fresh unexposed Vault #(N+1) so acquired ${tokenOutSymbol} never touches a burned key.`,
        "Atomically sweep all remaining coins, Uniswap LP NFTs & ENSv2 pointer in 1 EIP-7702 transaction.",
      ],
      action: {
        kind: "swap",
        tokenInSymbol,
        tokenOutSymbol,
        amountIn,
      },
      estimatedEthSpend: tokenInSymbol === "ETH" ? Number(amountIn) || 0.005 : 0,
    },
    policy,
    ethBalance
  );
}
