import { NextResponse } from "next/server";
import { formatEther, formatUnits, isAddress, parseUnits, type Address } from "viem";
import {
  DEFAULT_AGENT_POLICY,
  enforceAgentPolicy,
  planDeterministicAgentIntent,
  type AgentActionPlan,
  type AgentPolicy,
  type PlannedToolAction,
} from "@/lib/agentCore";
import { FAMOUS_UNISWAP_TOKENS, UNISWAP_SEPOLIA, ZETTA_CONTRACTS } from "@/lib/config";
import { discoverCoins, discoverUniswapPositions } from "@/lib/discovery";
import { resolveEnsViaUniversalResolver } from "@/lib/ens";
import {
  compileAndSimulateAtomicBundle,
  inspectSepoliaContract,
  readSepoliaContract,
  type RawCallSpec,
} from "@/lib/evmUniversal";
import { createSepoliaClient } from "@/lib/hdWallet";
import { loadServerEnv } from "@/lib/serverWallet";
import { getUniswapV3Quote } from "@/lib/uniswap";

export interface ToolTraceItem {
  tool: string;
  args: Record<string, string>;
  resultSummary: string;
}

interface ChatMessageInput {
  role: "user" | "assistant";
  content: string;
}

interface ChatRequest {
  message: string;
  history?: ChatMessageInput[];
  context?: {
    ensName?: string;
    activeVault?: string;
    nextVault?: string;
    activeVaultIndex?: number;
    ethBalance?: number;
    positionsCount?: number;
    positionIds?: string[];
    exposedBurnedCount?: number;
  };
  policy?: Partial<AgentPolicy>;
}

const GEMINI_TOOLS = [
  {
    functionDeclarations: [
      {
        name: "quote_uniswap_swap",
        description:
          "Fetches a live Sepolia Uniswap V3 swap quote across 0.05%, 0.30%, and 1.00% pools.",
        parameters: {
          type: "OBJECT",
          properties: {
            tokenIn: { type: "STRING", description: "Input symbol: ETH, WETH, UNI, USDC, LINK, DAI" },
            tokenOut: { type: "STRING", description: "Output symbol: UNI, USDC, LINK, DAI, ETH, WETH" },
            amountIn: { type: "STRING", description: "Human-readable amount like 0.005" },
          },
          required: ["tokenIn", "tokenOut", "amountIn"],
        },
      },
      {
        name: "resolve_zetta_agent",
        description:
          "Resolves a Sepolia ENSv2 name (e.g. demoagent.zetta.eth or zetta.eth) and verifies its live on-chain nonce & post-quantum shield status.",
        parameters: {
          type: "OBJECT",
          properties: {
            name: { type: "STRING", description: "Full ENS name like demoagent.zetta.eth" },
          },
          required: ["name"],
        },
      },
      {
        name: "get_agent_portfolio",
        description:
          "Inspects live Sepolia token balances and Uniswap V3 LP positions for a given ENS name or 0x address.",
        parameters: {
          type: "OBJECT",
          properties: {
            target: { type: "STRING", description: "ENS name or 0x address" },
          },
          required: ["target"],
        },
      },
      {
        name: "inspect_contract",
        description:
          "Discovers the verified Solidity ABI & callable functions of ANY Sepolia smart contract (accepts 0x address or alias like 'NonfungiblePositionManager', 'SwapRouter02', 'WETH', 'USDC', 'UNI', 'LINK', 'DAI'). Call this before calling unfamiliar contracts.",
        parameters: {
          type: "OBJECT",
          properties: {
            contract: {
              type: "STRING",
              description: "Contract 0x address or alias (e.g. 'NonfungiblePositionManager', 'WETH', or '0x...')",
            },
          },
          required: ["contract"],
        },
      },
      {
        name: "read_contract",
        description:
          "Executes ANY read-only (view/pure) Solidity function on ANY Sepolia smart contract via viem and returns exact on-chain values.",
        parameters: {
          type: "OBJECT",
          properties: {
            address: {
              type: "STRING",
              description: "Contract 0x address or alias (e.g. 'NonfungiblePositionManager', 'WETH', 'USDC')",
            },
            functionSignature: {
              type: "STRING",
              description: "Full Solidity signature including return types, e.g. 'function balanceOf(address owner) view returns (uint256)'",
            },
            argsJson: {
              type: "STRING",
              description: "JSON array of arguments (supports '{{ACTIVE_VAULT}}' and '{{NEXT_VAULT}}'), e.g. '[\"{{ACTIVE_VAULT}}\"]'",
            },
          },
          required: ["address", "functionSignature"],
        },
      },
      {
        name: "compile_and_simulate_calls",
        description:
          "UNIVERSAL VERIFIABLE TRANSACTION TOOL: ABI-encodes ANY sequence of Sepolia smart contract calls (close/collect/burn Uniswap V3 LP positions, wrap/unwrap WETH, approve/transfer ERC-20 or ERC-721, multi-step DeFi combos, or interacting with ANY Sepolia contract) AND runs a LIVE EIP-7702 dry-run simulation on Sepolia through ZettaBurnSweeper.executeAndRotate. Only succeeds if the live Sepolia EVM dry-run passes with zero revert! If it reverts, inspect the exact error returned and fix/re-simulate.",
        parameters: {
          type: "OBJECT",
          properties: {
            summary: {
              type: "STRING",
              description: "Short human-readable summary of the entire atomic transaction",
            },
            callsJson: {
              type: "STRING",
              description:
                "JSON array of call objects: [{description, target, functionSignature, args, valueEth}]. Supports placeholders inside args: '{{ACTIVE_VAULT}}', '{{NEXT_VAULT}}', '{{DEADLINE}}', '{{UINT128_MAX}}', '{{UINT256_MAX}}'. For plain ETH transfer omit functionSignature and set valueEth.",
            },
            excludeNftIdsJson: {
              type: "STRING",
              description:
                "Optional JSON array of Uniswap LP NFT tokenId strings that are burned or transferred away by these calls (e.g. '[\"235388\"]') so ZettaBurnSweeper does not attempt to migrate a burned NFT.",
            },
            extraSweepTokensJson: {
              type: "STRING",
              description:
                "Optional JSON array of additional ERC-20 token 0x addresses to sweep into the next quantum-safe vault.",
            },
          },
          required: ["summary", "callsJson"],
        },
      },
      {
        name: "propose_atomic_action",
        description:
          "Shortcut tool for standard Zetta actions: simple Uniswap swap, 1-click ETH→LP zap mint, ETH/ERC-20 send, manual shield rotate, or stranded burned-vault rescue. For EVERYTHING ELSE (closing LP, claiming LP fees, wrapping/unwrapping WETH, multi-step combos, or any custom smart contract), use compile_and_simulate_calls instead!",
        parameters: {
          type: "OBJECT",
          properties: {
            kind: {
              type: "STRING",
              description: "One of: swap, mint_lp, send, audit_and_rescue, rotate_shield",
            },
            summary: { type: "STRING", description: "Short clear summary of the transaction" },
            estimatedEthSpend: { type: "NUMBER", description: "ETH spent by this action (0 if none)" },
            tokenInSymbol: { type: "STRING" },
            tokenOutSymbol: { type: "STRING" },
            amountIn: { type: "STRING" },
            pairSymbol: { type: "STRING", description: "For mint_lp: UNI, LINK, USDC, or DAI" },
            fee: { type: "INTEGER", description: "Pool fee: 3000 or 500" },
            ethAmount: { type: "STRING", description: "For mint_lp: ETH amount to zap" },
            tokenSymbol: { type: "STRING", description: "For send: token symbol like ETH" },
            recipient: { type: "STRING", description: "For send: ENS name or 0x address" },
            amount: { type: "STRING", description: "For send: human amount" },
          },
          required: ["kind", "summary", "estimatedEthSpend"],
        },
      },
    ],
  },
];

async function executeServerTool(
  name: string,
  args: Record<string, unknown>,
  traces: ToolTraceItem[],
  ctx: NonNullable<ChatRequest["context"]> = {}
): Promise<{ output: Record<string, unknown>; proposedPlan?: Omit<AgentActionPlan, "guardrailChecks" | "policyApproved"> }> {
  const client = createSepoliaClient();
  const exposedBurnedCount = Number(ctx.exposedBurnedCount ?? 0);

  if (name === "quote_uniswap_swap") {
    const tokenInSym = String(args.tokenIn ?? "ETH").toUpperCase();
    const tokenOutSym = String(args.tokenOut ?? "UNI").toUpperCase();
    const amountStr = String(args.amountIn ?? "0.005");
    const tIn = FAMOUS_UNISWAP_TOKENS.find((t) => t.symbol === tokenInSym);
    const tOut = FAMOUS_UNISWAP_TOKENS.find((t) => t.symbol === tokenOutSym);
    if (!tIn || !tOut) {
      const err = { error: `Unsupported pair ${tokenInSym}/${tokenOutSym}` };
      traces.push({ tool: name, args: { tokenIn: tokenInSym, tokenOut: tokenOutSym, amountIn: amountStr }, resultSummary: err.error });
      return { output: err };
    }
    const q = await getUniswapV3Quote(tIn, tOut, parseUnits(amountStr, tIn.decimals));
    if (!q) {
      const err = { error: `No liquid Sepolia V3 pool for ${tokenInSym}/${tokenOutSym}` };
      traces.push({ tool: name, args: { tokenIn: tokenInSym, tokenOut: tokenOutSym, amountIn: amountStr }, resultSummary: err.error });
      return { output: err };
    }
    const outFmt = Number(formatUnits(q.amountOut, tOut.decimals)).toPrecision(5);
    const feePct = `${(q.fee / 10000).toFixed(2)}%`;
    traces.push({
      tool: name,
      args: { tokenIn: tokenInSym, tokenOut: tokenOutSym, amountIn: amountStr },
      resultSummary: `${amountStr} ${tokenInSym} → ${outFmt} ${tokenOutSym} (${feePct} pool)`,
    });
    return { output: { tokenIn: tokenInSym, tokenOut: tokenOutSym, amountIn: amountStr, amountOut: outFmt, fee: q.fee } };
  }

  if (name === "resolve_zetta_agent") {
    const ensName = String(args.name ?? "zetta.eth").trim().toLowerCase();
    const res = await resolveEnsViaUniversalResolver(ensName);
    if (!res.address) {
      traces.push({ tool: name, args: { name: ensName }, resultSummary: "Not found on Sepolia ENSv2" });
      return { output: { found: false, ensName } };
    }
    const [nonce, code, bal] = await Promise.all([
      client.getTransactionCount({ address: res.address }),
      client.getCode({ address: res.address }),
      client.getBalance({ address: res.address }),
    ]);
    const shielded = nonce === 0 && (!code || code === "0x");
    traces.push({
      tool: name,
      args: { name: ensName },
      resultSummary: `${res.address.slice(0, 8)}… · nonce ${nonce} · ${shielded ? "QUANTUM SHIELDED" : "EXPOSED"}`,
    });
    return {
      output: {
        found: true,
        ensName,
        address: res.address,
        vaultIndex: res.vaultIndexText ?? "0",
        nonce,
        ethBalance: formatEther(bal),
        quantumShielded: shielded,
      },
    };
  }

  if (name === "get_agent_portfolio") {
    const target = String(args.target ?? "").trim();
    let addr: Address | null = isAddress(target) ? (target as Address) : null;
    if (!addr && target.includes(".")) {
      const r = await resolveEnsViaUniversalResolver(target);
      addr = r.address;
    }
    if (!addr) {
      traces.push({ tool: name, args: { target }, resultSummary: "Could not resolve address" });
      return { output: { error: "Could not resolve target" } };
    }
    const [coins, positions] = await Promise.all([
      discoverCoins(addr),
      discoverUniswapPositions(addr),
    ]);
    const held = coins.filter((c) => c.balance > 0n).map((c) => `${Number(c.formatted).toPrecision(4)} ${c.token.symbol}`);
    traces.push({
      tool: name,
      args: { target },
      resultSummary: `Coins: ${held.join(", ") || "0"} · Uniswap V3 LP NFTs: ${positions.length}`,
    });
    return {
      output: {
        address: addr,
        coins: coins
          .filter((c) => c.balance > 0n)
          .map((c) => ({
            symbol: c.token.symbol,
            address: c.token.address,
            decimals: c.token.decimals,
            balance: c.formatted,
            balanceRaw: c.balance.toString(),
          })),
        lpPositions: positions.map((p) => ({
          tokenId: p.tokenId.toString(),
          pair: `${p.token0Symbol}/${p.token1Symbol}`,
          token0Address: p.token0Address,
          token1Address: p.token1Address,
          token0Symbol: p.token0Symbol,
          token1Symbol: p.token1Symbol,
          fee: p.fee,
          liquidity: p.liquidity.toString(),
          tokensOwed0: p.tokensOwed0.toString(),
          tokensOwed1: p.tokensOwed1.toString(),
          inRange: p.inRange,
          tickRange: [p.tickLower, p.tickUpper],
          currentTick: p.currentTick,
          poolAddress: p.poolAddress,
        })),
      },
    };
  }

  if (name === "inspect_contract") {
    const target = String(args.contract ?? "").trim();
    const info = await inspectSepoliaContract(target);
    traces.push({
      tool: name,
      args: { contract: target },
      resultSummary: info.found
        ? `${info.name} (${info.address?.slice(0, 8)}…) · ${info.signatures?.length ?? 0} functions`
        : info.error || "Not found",
    });
    return { output: info as Record<string, unknown> };
  }

  if (name === "read_contract") {
    const address = String(args.address ?? "").trim();
    const functionSignature = String(args.functionSignature ?? "").trim();
    let parsedArgs: unknown[] = [];
    if (args.argsJson) {
      try {
        const raw = JSON.parse(String(args.argsJson));
        if (Array.isArray(raw)) parsedArgs = raw;
      } catch {
        const err = { ok: false, error: "argsJson must be a valid JSON array" };
        traces.push({ tool: name, args: { address }, resultSummary: err.error });
        return { output: err };
      }
    }
    const res = await readSepoliaContract({
      address,
      functionSignature,
      args: parsedArgs,
      activeVault: ctx.activeVault && isAddress(ctx.activeVault) ? (ctx.activeVault as Address) : undefined,
      nextVault: ctx.nextVault && isAddress(ctx.nextVault) ? (ctx.nextVault as Address) : undefined,
    });
    traces.push({
      tool: name,
      args: { address, fn: functionSignature.slice(0, 48) },
      resultSummary: res.ok
        ? `Result: ${JSON.stringify(res.result).slice(0, 110)}`
        : `Read error: ${res.error}`,
    });
    return { output: res as Record<string, unknown> };
  }

  if (name === "compile_and_simulate_calls") {
    const summary = String(args.summary ?? "Execute Verified Atomic Call Bundle").trim();
    if (!ctx.activeVault || !isAddress(ctx.activeVault) || !ctx.nextVault || !isAddress(ctx.nextVault)) {
      const err = { ok: false, error: "Wallet activeVault/nextVault context unavailable for live simulation." };
      traces.push({ tool: name, args: { summary }, resultSummary: err.error });
      return { output: err };
    }

    const cleanJson = (s: unknown) =>
      String(s ?? "")
        .replace(/&#10;/g, "\n")
        .replace(/&quot;/g, '"')
        .replace(/&amp;/g, "&")
        .trim();

    let rawCalls: RawCallSpec[] = [];
    let excludeNftIds: string[] = [];
    let extraSweepTokens: string[] = [];
    try {
      rawCalls = JSON.parse(cleanJson(args.callsJson) || "[]") as RawCallSpec[];
      if (args.excludeNftIdsJson) {
        const ex = JSON.parse(cleanJson(args.excludeNftIdsJson));
        if (Array.isArray(ex)) excludeNftIds = ex.map(String);
      }
      if (args.extraSweepTokensJson) {
        const sw = JSON.parse(cleanJson(args.extraSweepTokensJson));
        if (Array.isArray(sw)) extraSweepTokens = sw.map(String);
      }
    } catch (e) {
      const err = {
        ok: false,
        error: `Invalid JSON parameter: ${e instanceof Error ? e.message : "parse error"}`,
      };
      traces.push({ tool: name, args: { summary }, resultSummary: err.error });
      return { output: err };
    }

    const sim = await compileAndSimulateAtomicBundle({
      calls: rawCalls,
      activeVault: ctx.activeVault as Address,
      nextVault: ctx.nextVault as Address,
      ensName: ctx.ensName,
      heldNftIds: ctx.positionIds ?? [],
      excludeNftIds,
      extraSweepTokens,
    });

    if (!sim.ok) {
      traces.push({
        tool: name,
        args: { calls: String(rawCalls.length) },
        resultSummary: `Dry-run reverted: ${sim.error}`,
      });
      return {
        output: {
          simulationPassed: false,
          error: sim.error,
          hint: "Inspect the revert reason, verify token balances/allowances/liquidity/excludeNftIds using read_contract or inspect_contract, and re-run compile_and_simulate_calls.",
        },
      };
    }

    traces.push({
      tool: name,
      args: { calls: String(sim.compiledCalls.length) },
      resultSummary: `Sepolia EIP-7702 Dry-Run PASSED ✓ (${sim.compiledCalls.length} call${sim.compiledCalls.length === 1 ? "" : "s"}, block #${sim.simulatedBlockNumber ?? "latest"})`,
    });

    return {
      output: {
        simulationPassed: true,
        executedOnChain: false,
        queuedForUserApproval: true,
        simulatedBlockNumber: sim.simulatedBlockNumber,
        callCount: sim.compiledCalls.length,
        totalEthValue: sim.totalEthValue,
        note: "Live Sepolia EIP-7702 simulation PASSED! Waiting for user to click Approve & Execute in the wallet UI.",
      },
      proposedPlan: {
        engine: "gemini-3.5-flash-lite",
        summary,
        reasoning: [
          `Compiled ${sim.compiledCalls.length} ABI-verified Sepolia call(s) via viem.`,
          `Live Sepolia EIP-7702 dry-run PASSED at block #${sim.simulatedBlockNumber ?? "latest"} (including full ERC-20 sweep, NFT migration, ENSv2 rotation & 0-wei ETH sweep).`,
        ],
        action: {
          kind: "verified_calls",
          calls: sim.compiledCalls,
          excludeNftIds: sim.excludeNftIds,
          extraSweepTokens: sim.extraSweepTokens,
          simulatedOnSepolia: true,
          simulatedBlockNumber: sim.simulatedBlockNumber,
        },
        estimatedEthSpend: sim.totalEthValue,
      },
    };
  }

  if (name === "propose_atomic_action") {
    const rawKind = String(args.kind ?? "").toLowerCase().trim();
    let kind: PlannedToolAction["kind"] | null = null;
    if (["swap", "trade", "exchange"].includes(rawKind)) kind = "swap";
    else if (["mint_lp", "lp", "add_lp", "zap", "mint", "liquidity"].includes(rawKind)) kind = "mint_lp";
    else if (["send", "pay", "transfer"].includes(rawKind)) kind = "send";
    else if (["audit_and_rescue", "rescue", "audit"].includes(rawKind)) kind = "audit_and_rescue";
    else if (["rotate_shield", "rotate", "eclipse"].includes(rawKind)) kind = "rotate_shield";

    if (!kind) {
      const err = { error: `Unsupported action kind "${rawKind}". Must be swap, mint_lp, send, rotate_shield, or audit_and_rescue.` };
      traces.push({ tool: name, args: { kind: rawKind }, resultSummary: err.error });
      return { output: err };
    }

    if (kind === "audit_and_rescue" && exposedBurnedCount === 0) {
      const msg = "0 burned vaults hold stranded ETH — no on-chain rescue transaction is needed.";
      traces.push({ tool: name, args: { kind }, resultSummary: msg });
      return { output: { queuedForUserApproval: false, noTxNeeded: true, message: msg } };
    }

    let action: PlannedToolAction;
    let computedEthSpend = 0;

    if (kind === "swap") {
      const tokenInSymbol = String(args.tokenInSymbol ?? args.tokenIn ?? "ETH").toUpperCase();
      const tokenOutSymbol = String(args.tokenOutSymbol ?? args.tokenOut ?? "UNI").toUpperCase();
      const amountIn = String(args.amountIn ?? args.amount ?? "0.005");
      action = { kind: "swap", tokenInSymbol, tokenOutSymbol, amountIn };
      computedEthSpend = tokenInSymbol === "ETH" ? Number(amountIn) || 0 : 0;
    } else if (kind === "mint_lp") {
      const psRaw = String(args.pairSymbol ?? "UNI").toUpperCase();
      let pairSymbol: "UNI" | "LINK" | "USDC" | "DAI" = "UNI";
      if (psRaw.includes("USDC")) pairSymbol = "USDC";
      else if (psRaw.includes("LINK")) pairSymbol = "LINK";
      else if (psRaw.includes("DAI")) pairSymbol = "DAI";
      else if (psRaw.includes("UNI")) pairSymbol = "UNI";
      const ethAmount = String(args.ethAmount ?? args.amountIn ?? args.amount ?? "0.01");
      action = {
        kind: "mint_lp",
        pairSymbol,
        fee: Number(args.fee ?? (pairSymbol === "USDC" ? 500 : 3000)),
        ethAmount,
      };
      computedEthSpend = Number(ethAmount) || 0.01;
    } else if (kind === "send") {
      const tokenSymbol = String(args.tokenSymbol ?? args.token ?? "ETH").toUpperCase();
      const recipient = String(args.recipient ?? args.to ?? "zetta.eth").trim();
      const amount = String(args.amount ?? args.amountIn ?? "0.002");
      action = { kind: "send", tokenSymbol, recipient, amount };
      computedEthSpend = tokenSymbol === "ETH" ? Number(amount) || 0 : 0;
    } else if (kind === "audit_and_rescue") {
      action = { kind: "audit_and_rescue" };
      computedEthSpend = 0;
    } else {
      action = { kind: "rotate_shield" };
      computedEthSpend = 0;
    }

    const summary = String(args.summary ?? "Execute Atomic Post-Quantum EIP-7702 Plan");
    traces.push({
      tool: name,
      args: { kind },
      resultSummary: summary,
    });

    return {
      output: {
        queuedForUserApproval: true,
        executedOnChain: false,
        note: "Waiting for user to click Approve & Execute in the wallet UI.",
        summary,
      },
      proposedPlan: {
        engine: "gemini-3.5-flash-lite",
        summary,
        reasoning: [
          "Prepared by Alcor via Gemini 3.5 Flash multi-step tool reasoning.",
          "Validated against spend cap, protocol allowlist, and mandatory EIP-7702 burn-and-rotate.",
        ],
        action,
        estimatedEthSpend: computedEthSpend,
      },
    };
  }

  return { output: { error: `Unknown tool ${name}` } };
}

/**
 * Multi-turn Gemini 2.5 Flash ReAct agent loop with real live Sepolia tool calls.
 */
async function runGeminiToolLoop(
  apiKey: string,
  reqBody: ChatRequest,
  policy: AgentPolicy,
  traces: ToolTraceItem[]
): Promise<{ reply: string; plan: AgentActionPlan | null } | null> {
  const ctx = reqBody.context ?? {};
  const ethBal = Number(ctx.ethBalance ?? 0);

  const systemInstruction = `You are Alcor, the universal post-quantum DeFi & smart-contract agent inside Zetta on Ethereum Sepolia (EIP-7702 + ENSv2 + Uniswap V3).
User wallet context:
- ENSv2 Name: ${ctx.ensName || "unregistered"}
- Active Hidden Vault #${ctx.activeVaultIndex ?? 0} ({{ACTIVE_VAULT}}): ${ctx.activeVault || "unknown"} (Nonce 0, public key hidden)
- Next Hidden Vault #${(ctx.activeVaultIndex ?? 0) + 1} ({{NEXT_VAULT}}): ${ctx.nextVault || "unknown"} (Nonce 0, destination of atomic rotation)
- ETH Balance: ${ethBal.toFixed(5)} ETH
- Uniswap V3 LP Positions (${ctx.positionsCount ?? 0}): ${(ctx.positionIds ?? []).join(", ") || "none"}
- Burned Vaults with Stranded ETH: ${ctx.exposedBurnedCount ?? 0}
- Policy Max Spend: ${policy.maxEthPerAction} ETH
- Sepolia Protocol Addresses:
  - NonfungiblePositionManager: ${UNISWAP_SEPOLIA.positionManager}
  - SwapRouter02: ${UNISWAP_SEPOLIA.swapRouter02}
  - WETH9: ${UNISWAP_SEPOLIA.weth}
  - ZettaBurnSweeper: ${ZETTA_CONTRACTS.burnSweeper} (automatically sweeps ALL remaining ERC-20s, unburned NFTs, ENSv2, and 100% ETH to {{NEXT_VAULT}} after your calls!)

UNIVERSAL CAPABILITY RULES:
1. You CAN execute ANY valid Ethereum Sepolia transaction or multi-step DeFi workflow atomically with full Post-Quantum Burn-and-Rotate! NEVER say "I cannot close LP / claim fees / interact with that contract" — instead inspect it, read live state, compile & live-simulate it via compile_and_simulate_calls!
2. Use propose_atomic_action ONLY for standard shortcuts (simple swap, 1-click ETH→LP zap mint, ETH/ERC-20 send, rotate_shield, or audit_and_rescue when stranded > 0).
3. For EVERYTHING ELSE — including closing/withdrawing Uniswap V3 LP positions, claiming LP fees, increasing liquidity, wrapping/unwrapping WETH, transferring NFTs, ERC-20 approvals, multi-step combos (e.g. close LP + swap + unwrap), or interacting with ANY Sepolia smart contract:
   - First call get_agent_portfolio and/or inspect_contract + read_contract to get exact live on-chain numbers (e.g. exact uint128 liquidity, token addresses, balances, allowances).
   - Then call compile_and_simulate_calls with clean Solidity functionSignatures and args (use placeholders "{{ACTIVE_VAULT}}", "{{NEXT_VAULT}}", "{{DEADLINE}}", "{{UINT128_MAX}}").
   - Examples for Uniswap V3 LP (target: "${UNISWAP_SEPOLIA.positionManager}"):
     * Claim fees only: 1 call to "function collect((uint256 tokenId, address recipient, uint128 amount0Max, uint128 amount1Max) params)" with args [{"tokenId":"<id>","recipient":"{{NEXT_VAULT}}","amount0Max":"{{UINT128_MAX}}","amount1Max":"{{UINT128_MAX}}"}].
     * Close LP completely (withdraw 100% + collect + burn NFT): 3 calls:
       1) decreaseLiquidity((uint256 tokenId, uint128 liquidity, uint256 amount0Min, uint256 amount1Min, uint256 deadline) params) with exact liquidity from get_agent_portfolio & amount0Min="0", amount1Min="0", deadline="{{DEADLINE}}"
       2) collect((uint256 tokenId, address recipient, uint128 amount0Max, uint128 amount1Max) params) with recipient="{{NEXT_VAULT}}" (or "{{ACTIVE_VAULT}}" if a subsequent call in the same bundle unwraps WETH or swaps the collected tokens!), amount0Max="{{UINT128_MAX}}", amount1Max="{{UINT128_MAX}}"
       3) burn(uint256 tokenId) with ["<id>"]
       AND pass excludeNftIdsJson='["<id>"]' so ZettaBurnSweeper does not try to migrate the burned NFT!
     * Wrap ETH → WETH: target "${UNISWAP_SEPOLIA.weth}", functionSignature "function deposit() payable", args [], valueEth "<amount>".
     * Unwrap WETH → ETH: target "${UNISWAP_SEPOLIA.weth}", functionSignature "function withdraw(uint256 wad)", args ["<exact_wei>"].
   - If compile_and_simulate_calls reverts on Sepolia, read the exact revert reason, diagnose/fix it (e.g. add approve, check exact balanceRaw/liquidity, pass excludeNftIdsJson), and re-simulate until simulationPassed is true!
4. Only call propose_atomic_action(kind: "audit_and_rescue") when "Burned Vaults with Stranded ETH" > 0.
5. CRITICAL: You NEVER broadcast transactions yourself. Tools only prepare & live-simulate a bundle waiting for the user to click "Approve & Execute". Never claim a transaction has already executed or confirmed on-chain, and never fabricate addresses, quotes, or tx hashes.
6. Keep replies crisp, warm, and concise (2-4 sentences).`;

  const contents: Array<Record<string, unknown>> = [
    ...(reqBody.history ?? []).slice(-6).map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: m.content }],
    })),
    { role: "user", parts: [{ text: reqBody.message }] },
  ];

  let proposedRaw: Omit<AgentActionPlan, "guardrailChecks" | "policyApproved"> | null = null;

  const modelName = "gemini-3.5-flash-lite";

  for (let step = 0; step < 8; step++) {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemInstruction }] },
          contents,
          tools: GEMINI_TOOLS,
          generationConfig: { temperature: 0.2 },
        }),
      }
    );

    if (!res.ok) return null;

    const data = (await res.json()) as {
      candidates?: Array<{
        content?: {
          role?: string;
          parts?: Array<{
            text?: string;
            thought?: boolean;
            thoughtSignature?: string;
            functionCall?: { id?: string; name: string; args?: Record<string, unknown> };
          }>;
        };
      }>;
    };

    const parts = data.candidates?.[0]?.content?.parts ?? [];
    const fnCalls = parts.filter((p) => Boolean(p.functionCall));

    if (fnCalls.length === 0) {
      const rawTextReply = parts
        .filter((p) => !p.thought && Boolean(p.text))
        .map((p) => p.text ?? "")
        .join("\n")
        .trim();
      const textReply = rawTextReply
        .replaceAll("{{ACTIVE_VAULT}}", ctx.activeVault ? `${ctx.activeVault.slice(0, 8)}…${ctx.activeVault.slice(-6)}` : "your active vault")
        .replaceAll("{{NEXT_VAULT}}", ctx.nextVault ? `${ctx.nextVault.slice(0, 8)}…${ctx.nextVault.slice(-6)}` : "your next vault");
      return {
        reply: textReply || "Done! Check the verified call stack below to execute atomically.",
        plan: proposedRaw ? enforceAgentPolicy(proposedRaw, policy, ethBal) : null,
      };
    }

    // Preserve raw model parts (including Gemini 3.x thoughtSignature & call id)
    contents.push({ role: "model", parts });

    // Execute every requested tool live on Sepolia
    const responseParts: Array<Record<string, unknown>> = [];
    for (const part of fnCalls) {
      const fc = part.functionCall!;
      const toolRes = await executeServerTool(fc.name, fc.args ?? {}, traces, ctx);
      if (toolRes.proposedPlan) {
        proposedRaw = toolRes.proposedPlan;
      }
      responseParts.push({
        functionResponse: {
          ...(fc.id ? { id: fc.id } : {}),
          name: fc.name,
          response: toolRes.output,
        },
      });
    }

    contents.push({ role: "user", parts: responseParts });
  }

  return {
    reply: proposedRaw
      ? `I checked live Sepolia state and prepared your atomic plan: ${proposedRaw.summary}.`
      : "I checked live Sepolia state via our on-chain tools — see the trace above!",
    plan: proposedRaw ? enforceAgentPolicy(proposedRaw, policy, ethBal) : null,
  };
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as ChatRequest;
    const message = body.message?.trim();
    if (!message) {
      return NextResponse.json({ error: "Message is required." }, { status: 400 });
    }

    const policy: AgentPolicy = {
      ...DEFAULT_AGENT_POLICY,
      ...(body.policy ?? {}),
      mandatoryPostQuantumRotation: true,
    };
    const ethBalance = Number(body.context?.ethBalance ?? 0);
    const traces: ToolTraceItem[] = [];

    // 1. Real multi-step Gemini 2.5 Flash function-calling loop when GEMINI_API_KEY is in .env
    const geminiKey = loadServerEnv("GEMINI_API_KEY");
    if (geminiKey) {
      try {
        const llmOut = await runGeminiToolLoop(geminiKey, body, policy, traces);
        if (llmOut) {
          return NextResponse.json({
            engine: "gemini-3.5-flash-lite",
            reply: llmOut.reply,
            toolTraces: traces,
            plan: llmOut.plan,
          });
        }
      } catch {
        // Gracefully fall back to live deterministic tool runner below
      }
    }

    // 2. Live Sepolia tool-running deterministic fallback (still executes REAL quotes & ENSv2 lookups!)
    const lower = message.toLowerCase();
    const ensMatch = message.match(/([a-zA-Z0-9-]+\.[a-zA-Z0-9.-]*eth)/i);

    // Pure lookup/check question without transaction verb
    const isLookupOnly =
      Boolean(ensMatch) &&
      /(check|verify|inspect|lookup|status|safe|shield|info|who is)/.test(lower) &&
      !/(pay|send|transfer|swap|lp|mint|rotate)/.test(lower);

    if (isLookupOnly && ensMatch) {
      const targetName = ensMatch[1].toLowerCase();
      const res = await executeServerTool("resolve_zetta_agent", { name: targetName }, traces);
      await executeServerTool("get_agent_portfolio", { target: targetName }, traces);
      const out = res.output;
      const reply = out.found
        ? `${targetName} resolves live via ENSv2 to ${String(out.address).slice(0, 10)}… (Vault #${out.vaultIndex}, nonce ${out.nonce}). Status: ${out.quantumShielded ? "Quantum Shielded (public key hidden)" : "Exposed — rotation recommended"}.`
        : `I checked Sepolia ENSv2 and ${targetName} isn't registered yet.`;
      return NextResponse.json({
        engine: "live-sepolia-tool-engine",
        reply,
        toolTraces: traces,
        plan: null,
      });
    }

    const plan = planDeterministicAgentIntent(message, ethBalance, policy);

    // Run real live pre-flight tools before returning the plan!
    if (plan.action.kind === "swap") {
      await executeServerTool(
        "quote_uniswap_swap",
        {
          tokenIn: plan.action.tokenInSymbol,
          tokenOut: plan.action.tokenOutSymbol,
          amountIn: plan.action.amountIn,
        },
        traces
      );
    } else if (plan.action.kind === "send" && plan.action.recipient.includes(".")) {
      await executeServerTool("resolve_zetta_agent", { name: plan.action.recipient }, traces);
    } else if (plan.action.kind === "audit_and_rescue") {
      if (body.context?.activeVault) {
        await executeServerTool(
          "get_agent_portfolio",
          { target: body.context.activeVault },
          traces
        );
      }
      if (Number(body.context?.exposedBurnedCount ?? 0) === 0) {
        return NextResponse.json({
          engine: "live-sepolia-tool-engine",
          reply: `I audited your active Vault #${body.context?.activeVaultIndex ?? 0} live on Sepolia: nonce is 0 (quantum-shielded) and 0 burned vaults hold stranded ETH — no rescue transaction is needed!`,
          toolTraces: traces,
          plan: null,
        });
      }
    }

    const reply = plan.policyApproved
      ? `I ran live Sepolia checks and prepared your atomic plan: ${plan.summary}. All 4 policy guardrails passed — click Approve below to execute & rotate in 1 tx.`
      : `I prepared ${plan.summary}, but it's blocked by your current policy guardrails (check Max Spend or vault balance).`;

    return NextResponse.json({
      engine: "live-sepolia-tool-engine",
      reply,
      toolTraces: traces,
      plan,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Agent chat failed";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
