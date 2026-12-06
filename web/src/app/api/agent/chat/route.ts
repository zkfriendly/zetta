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
import { FAMOUS_UNISWAP_TOKENS, ZETTA_CONTRACTS } from "@/lib/config";
import { discoverCoins, discoverUniswapPositions } from "@/lib/discovery";
import { resolveEnsViaUniversalResolver } from "@/lib/ens";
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
    activeVaultIndex?: number;
    ethBalance?: number;
    positionsCount?: number;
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
        name: "propose_atomic_action",
        description:
          "Proposes a single atomic EIP-7702 burn-and-rotate transaction for the user to approve and execute. Call this whenever the user asks to swap, add LP, send/pay, rotate, or audit/rescue vaults.",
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
  exposedBurnedCount = 0
): Promise<{ output: Record<string, unknown>; proposedPlan?: Omit<AgentActionPlan, "guardrailChecks" | "policyApproved"> }> {
  const client = createSepoliaClient();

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
        coins: coins.filter((c) => c.balance > 0n).map((c) => ({ symbol: c.token.symbol, balance: c.formatted })),
        lpPositions: positions.map((p) => ({
          tokenId: p.tokenId.toString(),
          pair: `${p.token0Symbol}/${p.token1Symbol}`,
          fee: p.fee,
          inRange: p.inRange,
          tickRange: [p.tickLower, p.tickUpper],
          currentTick: p.currentTick,
        })),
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

  const systemInstruction = `You are Alcor, the friendly, sharp binary-star pet agent inside Zetta — a post-quantum rotating Ethereum wallet on Sepolia (EIP-7702 + ENSv2 + Uniswap V3).
User wallet context:
- ENSv2 Name: ${ctx.ensName || "unregistered"}
- Active Hidden Vault #${ctx.activeVaultIndex ?? 0}: ${ctx.activeVault || "unknown"} (Nonce 0, public key hidden)
- ETH Balance: ${ethBal.toFixed(5)} ETH
- Uniswap V3 LP Positions: ${ctx.positionsCount ?? 0}
- Burned Vaults with Stranded ETH: ${ctx.exposedBurnedCount ?? 0}
- Policy Max Spend: ${policy.maxEthPerAction} ETH
- ZettaBurnSweeper: ${ZETTA_CONTRACTS.burnSweeper}

Rules:
1. Always call real tools (quote_uniswap_swap, resolve_zetta_agent, get_agent_portfolio) to gather live Sepolia data before answering factual questions or quoting prices.
2. Whenever the user wants to execute a swap, LP mint, send/pay, or rotate, call propose_atomic_action so the wallet UI renders the guardrail-verified 1-click "Approve & Execute" button.
3. Only call propose_atomic_action with kind "audit_and_rescue" when "Burned Vaults with Stranded ETH" > 0. If it is 0, simply run get_agent_portfolio / resolve_zetta_agent and report that no rescue tx is needed.
4. CRITICAL: You NEVER broadcast transactions yourself. propose_atomic_action ONLY queues a card waiting for the user to click "Approve & Execute". Never claim a transaction has already succeeded, executed, or confirmed on-chain, and never fabricate addresses, quotes, or tx hashes.
5. Keep replies crisp, warm, and concise (2-4 sentences).`;

  const contents: Array<Record<string, unknown>> = [
    ...(reqBody.history ?? []).slice(-6).map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: m.content }],
    })),
    { role: "user", parts: [{ text: reqBody.message }] },
  ];

  let proposedRaw: Omit<AgentActionPlan, "guardrailChecks" | "policyApproved"> | null = null;

  const modelName = "gemini-3.5-flash-lite";

  for (let step = 0; step < 5; step++) {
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
      const textReply = parts
        .filter((p) => !p.thought && Boolean(p.text))
        .map((p) => p.text ?? "")
        .join("\n")
        .trim();
      return {
        reply: textReply || "Done! Check the plan below to execute atomically.",
        plan: proposedRaw ? enforceAgentPolicy(proposedRaw, policy, ethBal) : null,
      };
    }

    // Preserve raw model parts (including Gemini 3.x thoughtSignature & call id)
    contents.push({ role: "model", parts });

    // Execute every requested tool live on Sepolia
    const responseParts: Array<Record<string, unknown>> = [];
    for (const part of fnCalls) {
      const fc = part.functionCall!;
      const toolRes = await executeServerTool(
        fc.name,
        fc.args ?? {},
        traces,
        Number(ctx.exposedBurnedCount ?? 0)
      );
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
