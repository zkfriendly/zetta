"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { formatEther, formatUnits, isAddress, parseEther, parseUnits, type Address } from "viem";
import {
  Activity,
  AlertTriangle,
  Bot,
  Check,
  CheckCircle2,
  Compass,
  Copy,
  ExternalLink,
  Flame,
  Loader2,
  Radio,
  Send,
  ShieldCheck,
  Sparkles,
  Terminal,
  Zap,
} from "lucide-react";
import {
  analyzeLpRangeHealth,
  DEFAULT_AGENT_POLICY,
  type AgentActionPlan,
  type AgentPolicy,
} from "@/lib/agentCore";
import { ETHERSCAN_SEPOLIA, FAMOUS_UNISWAP_TOKENS, type TokenConfig } from "@/lib/config";
import {
  getAllSweepTokenAddresses,
  type DiscoveredCoin,
  type DiscoveredUniswapPosition,
} from "@/lib/discovery";
import { signRescueSweep } from "@/lib/eip7702";
import { resolveEnsViaUniversalResolver, sanitizeEnsLabel } from "@/lib/ens";
import { type VaultSecurityProof } from "@/lib/hdWallet";
import {
  buildSendCalls,
  buildUniswapSwapCalls,
  buildUniswapZapMintPositionCalls,
  type EvmCall,
} from "@/lib/uniswap";

export interface AgentFeedEntry {
  id: string;
  timestamp: string;
  level: "info" | "alert" | "success";
  title: string;
  detail: string;
  txHash?: string;
}

interface DiscoveredAgentCard {
  ensName: string;
  barycenter: {
    currentVeiledVault: Address;
    vaultIndex: number;
    universalResolver: Address;
  };
  quantumAttestation: {
    status: string;
    onChainNonce: number;
    ecdsaPubKeyExposed: boolean;
    ensRecords: Record<string, string>;
  };
  portfolioSnapshot: {
    ethBalance: string;
    uniswapV3Positions: Array<{
      tokenId: string;
      pair: string;
      feeTier: string;
      inRange: boolean;
    }>;
  };
  endpoints: {
    agentCard: string;
    mcpServer: string;
  };
}

interface AgentCompanionPanelProps {
  mnemonic: string;
  ensLabel: string;
  fullEnsName: string;
  activeVaultIndex: number;
  activeVaultAddress: Address;
  nextVaultAddress: Address;
  coins: DiscoveredCoin[];
  customTokens: TokenConfig[];
  positions: DiscoveredUniswapPosition[];
  vaultChain: VaultSecurityProof[];
  onExecuteRotation: (params: {
    calls: EvmCall[];
    actionTitle: string;
    actionDetail: string;
  }) => Promise<void>;
  onRefreshState: () => Promise<void>;
}

const QUICK_PROMPTS = [
  { label: "Swap 0.005 ETH → UNI", prompt: "Swap 0.005 ETH to UNI and keep my position shielded" },
  { label: "Zap 0.01 ETH → WETH/UNI LP", prompt: "Rebalance 0.01 ETH into WETH/UNI LP" },
  { label: "Pay zetta.eth 0.002 ETH", prompt: "Pay zetta.eth 0.002 ETH" },
  { label: "Audit LP & Rescue Vaults", prompt: "Check if any Uniswap LP is out of range and rescue exposed vaults" },
];

function nowTime() {
  return new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

export function AgentCompanionPanel({
  mnemonic,
  ensLabel,
  fullEnsName,
  activeVaultIndex,
  activeVaultAddress,
  nextVaultAddress,
  coins,
  customTokens,
  positions,
  vaultChain,
  onExecuteRotation,
  onRefreshState,
}: AgentCompanionPanelProps) {
  const [subTab, setSubTab] = useState<"pilot" | "sentinel" | "passport">("pilot");
  const [policy, setPolicy] = useState<AgentPolicy>(DEFAULT_AGENT_POLICY);

  const [prompt, setPrompt] = useState("");
  const [planning, setPlanning] = useState(false);
  const [executing, setExecuting] = useState(false);
  const [currentPlan, setCurrentPlan] = useState<AgentActionPlan | null>(null);
  const [planError, setPlanError] = useState<string | null>(null);

  const [simulatingMistake, setSimulatingMistake] = useState(false);
  const [rescuingIndex, setRescuingIndex] = useState<number | null>(null);
  const rescuedTrackerRef = useRef<Set<string>>(new Set());
  const [feed, setFeed] = useState<AgentFeedEntry[]>([
    {
      id: "boot",
      timestamp: nowTime(),
      level: "info",
      title: "Zetta Companion Ready",
      detail:
        "Auto-Rescue Sentinel is watching burned vaults and live Uniswap V3 LP ranges on Sepolia.",
    },
  ]);

  const [lookupInput, setLookupInput] = useState(ensLabel || "demoagent");
  const [lookingUp, setLookingUp] = useState(false);
  const [discoveredCard, setDiscoveredCard] = useState<DiscoveredAgentCard | null>(null);
  const [lookupErr, setLookupErr] = useState<string | null>(null);
  const [copiedEndpoint, setCopiedEndpoint] = useState<string | null>(null);
  const [a2aPaying, setA2aPaying] = useState(false);

  const ethBalanceNum = useMemo(() => {
    const ethCoin = coins.find((c) => c.token.isNative);
    return ethCoin ? Number(ethCoin.formatted) : 0;
  }, [coins]);

  const lpHealth = useMemo(() => analyzeLpRangeHealth(positions), [positions]);

  const exposedBurnedVaults = useMemo(
    () => vaultChain.filter((v) => v.index < activeVaultIndex && v.ethBalance > 0n),
    [vaultChain, activeVaultIndex]
  );

  const pushFeed = useCallback((entry: Omit<AgentFeedEntry, "id" | "timestamp">) => {
    setFeed((prev) => [
      {
        ...entry,
        id: `${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
        timestamp: nowTime(),
      },
      ...prev.slice(0, 14),
    ]);
  }, []);

  const runRescueSweep = useCallback(
    async (exposedVault: VaultSecurityProof, autoTriggered: boolean) => {
      if (rescuingIndex !== null) return;
      const amtEth = formatEther(exposedVault.ethBalance);
      setRescuingIndex(exposedVault.index);

      pushFeed({
        level: "alert",
        title: autoTriggered
          ? `Sentinel Alert: Exposed funds on Vault #${exposedVault.index}`
          : `Rescuing exposed Vault #${exposedVault.index}`,
        detail: `Found ${Number(amtEth).toFixed(5)} ETH on burned vault ${exposedVault.address.slice(0, 8)}… — sweeping into hidden Vault #${activeVaultIndex}.`,
      });

      try {
        const { payload } = await signRescueSweep({
          mnemonic,
          exposedVaultIndex: exposedVault.index,
          activeVaultIndex,
          sweepTokens: getAllSweepTokenAddresses(customTokens),
        });

        const res = await fetch("/api/relay", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const data = (await res.json()) as { txHash?: string; error?: string };
        if (!res.ok || !data.txHash) {
          throw new Error(data.error || "Rescue relay failed");
        }

        pushFeed({
          level: "success",
          title: `Autonomous Rescue Confirmed (Vault #${exposedVault.index} → Vault #${activeVaultIndex})`,
          detail: `Swept ${Number(amtEth).toFixed(5)} ETH off the exposed key back to 0.000000 ETH.`,
          txHash: data.txHash,
        });

        await onRefreshState();
        setTimeout(() => onRefreshState(), 3000);
      } catch (err) {
        pushFeed({
          level: "alert",
          title: `Rescue Failed on Vault #${exposedVault.index}`,
          detail: err instanceof Error ? err.message : "Unknown error",
        });
      } finally {
        setRescuingIndex(null);
      }
    },
    [activeVaultIndex, customTokens, mnemonic, onRefreshState, pushFeed, rescuingIndex]
  );

  useEffect(() => {
    if (!policy.autoRescueSentinel || rescuingIndex !== null || exposedBurnedVaults.length === 0) {
      return;
    }
    const target = exposedBurnedVaults[0];
    const dedupeKey = `${target.index}:${target.ethBalance.toString()}:${activeVaultIndex}`;
    if (rescuedTrackerRef.current.has(dedupeKey)) return;
    rescuedTrackerRef.current.add(dedupeKey);

    const timer = setTimeout(() => {
      runRescueSweep(target, true);
    }, 1200);
    return () => clearTimeout(timer);
  }, [activeVaultIndex, exposedBurnedVaults, policy.autoRescueSentinel, rescuingIndex, runRescueSweep]);

  const executePlan = useCallback(
    async (plan: AgentActionPlan) => {
      setPlanError(null);
      if (!plan.policyApproved) {
        setPlanError("Blocked by your Agent Policy Guardrails. Raise Max Spend or lower the amount.");
        return;
      }

      setExecuting(true);
      try {
        const act = plan.action;

        if (act.kind === "audit_and_rescue") {
          const outOfRange = lpHealth.filter((p) => !p.inRange).length;
          pushFeed({
            level: exposedBurnedVaults.length > 0 || outOfRange > 0 ? "alert" : "success",
            title: "Quantum Posture & Uniswap LP Audit Complete",
            detail: `Active Vault #${activeVaultIndex} is shielded (nonce 0). Burned vaults with stranded funds: ${exposedBurnedVaults.length}. Uniswap V3 LP positions: ${positions.length} (${outOfRange} out of range).`,
          });
          if (exposedBurnedVaults.length > 0) {
            await runRescueSweep(exposedBurnedVaults[0], false);
          }
          setCurrentPlan(null);
          return;
        }

        if (act.kind === "rotate_shield") {
          await onExecuteRotation({
            calls: [],
            actionTitle: "Agent: Shield Rotation",
            actionDetail: `Swept portfolio & rotated ${fullEnsName} to fresh Vault #${activeVaultIndex + 1}`,
          });
          pushFeed({
            level: "success",
            title: "Agent Rotated Shield",
            detail: `Rotated Vault #${activeVaultIndex} → Vault #${activeVaultIndex + 1} with 0 wei left behind.`,
          });
          setCurrentPlan(null);
          return;
        }

        if (act.kind === "send") {
          const tokenCoin =
            coins.find((c) => c.token.symbol.toUpperCase() === act.tokenSymbol.toUpperCase()) ??
            coins[0];
          if (!tokenCoin) throw new Error(`Token ${act.tokenSymbol} not found.`);

          let resolvedAddr: Address | null = isAddress(act.recipient)
            ? (act.recipient as Address)
            : null;
          if (!resolvedAddr && act.recipient.includes(".")) {
            const res = await resolveEnsViaUniversalResolver(act.recipient);
            resolvedAddr = res.address;
          }
          if (!resolvedAddr) throw new Error(`Could not resolve ${act.recipient} on Sepolia ENSv2.`);

          const parsedAmt = parseUnits(act.amount, tokenCoin.token.decimals);
          const calls = buildSendCalls({
            token: tokenCoin.token,
            recipient: resolvedAddr,
            amount: parsedAmt,
          });

          await onExecuteRotation({
            calls,
            actionTitle: `Agent Paid ${act.amount} ${tokenCoin.token.symbol} → ${act.recipient}`,
            actionDetail: `Resolved via ENSv2 & rotated ${fullEnsName} to Vault #${activeVaultIndex + 1}`,
          });
          pushFeed({
            level: "success",
            title: `Agent Paid ${act.amount} ${tokenCoin.token.symbol} to ${act.recipient}`,
            detail: `Resolved ${act.recipient} → ${resolvedAddr.slice(0, 8)}… and rotated vault atomically.`,
          });
          setCurrentPlan(null);
          return;
        }

        if (act.kind === "swap") {
          const tokenInCoin =
            coins.find((c) => c.token.symbol.toUpperCase() === act.tokenInSymbol.toUpperCase()) ??
            coins[0];
          const tokenOutCoin = coins.find(
            (c) => c.token.symbol.toUpperCase() === act.tokenOutSymbol.toUpperCase()
          );
          if (!tokenInCoin || !tokenOutCoin) {
            throw new Error(`Unsupported swap pair ${act.tokenInSymbol}/${act.tokenOutSymbol}.`);
          }
          const amountIn = parseUnits(act.amountIn, tokenInCoin.token.decimals);
          const quoteRes = await fetch("/api/uniswap/quote", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              tokenIn: tokenInCoin.token.address,
              tokenOut: tokenOutCoin.token.address,
              amountIn: amountIn.toString(),
              swapper: activeVaultAddress,
            }),
          });
          const quoteData = (await quoteRes.json()) as {
            amountOut?: string;
            fee?: number;
            source?: string;
            error?: string;
          };
          if (!quoteRes.ok || !quoteData.amountOut) {
            throw new Error(quoteData.error || "Uniswap quote unavailable for this pair.");
          }
          const expectedOut = BigInt(quoteData.amountOut);
          const minOut = (expectedOut * 92n) / 100n;
          const calls = buildUniswapSwapCalls({
            tokenIn: tokenInCoin.token,
            tokenOut: tokenOutCoin.token,
            amountIn,
            amountOutMinimum: minOut,
            fee: quoteData.fee ?? 3000,
            nextVault: nextVaultAddress,
          });
          const outFmt = Number(formatUnits(expectedOut, tokenOutCoin.token.decimals)).toPrecision(4);

          await onExecuteRotation({
            calls,
            actionTitle: `Agent Swapped ${act.amountIn} ${tokenInCoin.token.symbol} → ${tokenOutCoin.token.symbol}`,
            actionDetail: `Quoted via ${quoteData.source} (~${outFmt} ${tokenOutCoin.token.symbol}) · Routed to Vault #${activeVaultIndex + 1}`,
          });
          pushFeed({
            level: "success",
            title: `Agent Swapped ${act.amountIn} ${tokenInCoin.token.symbol} → ${outFmt} ${tokenOutCoin.token.symbol}`,
            detail: `Quote source: ${quoteData.source} · Rotated atomically to Vault #${activeVaultIndex + 1}.`,
          });
          setCurrentPlan(null);
          return;
        }

        if (act.kind === "mint_lp") {
          const pairToken = FAMOUS_UNISWAP_TOKENS.find((t) => t.symbol === act.pairSymbol);
          if (!pairToken) throw new Error(`Unsupported LP pair token ${act.pairSymbol}`);
          const amountWei = parseEther(act.ethAmount);
          const { calls, tickLower, tickUpper } = await buildUniswapZapMintPositionCalls({
            pairToken,
            fee: act.fee,
            ethAmountTotal: amountWei,
            currentVault: activeVaultAddress,
            nextVault: nextVaultAddress,
          });
          await onExecuteRotation({
            calls,
            actionTitle: `Agent Minted Uniswap V3 WETH/${act.pairSymbol} LP NFT`,
            actionDetail: `Zapped ${act.ethAmount} ETH into range [${tickLower}, ${tickUpper}] into Vault #${activeVaultIndex + 1}`,
          });
          pushFeed({
            level: "success",
            title: `Agent Minted WETH/${act.pairSymbol} LP Position`,
            detail: `Active tick range [${tickLower}, ${tickUpper}] created in Vault #${activeVaultIndex + 1}.`,
          });
          setCurrentPlan(null);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Agent execution failed";
        setPlanError(msg);
        pushFeed({ level: "alert", title: "Agent Execution Halted", detail: msg });
      } finally {
        setExecuting(false);
      }
    },
    [
      activeVaultAddress,
      activeVaultIndex,
      coins,
      exposedBurnedVaults,
      fullEnsName,
      lpHealth,
      nextVaultAddress,
      onExecuteRotation,
      positions.length,
      pushFeed,
      runRescueSweep,
    ]
  );

  const handleSubmitPrompt = async (customPrompt?: string) => {
    const text = (customPrompt ?? prompt).trim();
    if (!text) return;
    if (customPrompt) setPrompt(customPrompt);
    setPlanError(null);
    setPlanning(true);
    try {
      const res = await fetch("/api/agent/plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: text,
          ethBalance: ethBalanceNum,
          policy,
        }),
      });
      const data = (await res.json()) as AgentActionPlan & { error?: string };
      if (!res.ok) throw new Error(data.error || "Planning failed");
      setCurrentPlan(data);
      pushFeed({
        level: "info",
        title: `Planned: ${data.summary}`,
        detail: data.policyApproved
          ? `Engine: ${data.engine} · All 4 guardrails passed.`
          : "Blocked by spend or balance guardrail.",
      });

      if (policy.autonomousMode && data.policyApproved) {
        await executePlan(data);
      }
    } catch (err) {
      setPlanError(err instanceof Error ? err.message : "Failed to plan intent");
    } finally {
      setPlanning(false);
    }
  };

  const handleSimulateMistakenDeposit = async () => {
    const burned0 = vaultChain.find((v) => v.index === 0);
    if (!burned0 || activeVaultIndex === 0) return;

    setSimulatingMistake(true);
    pushFeed({
      level: "alert",
      title: "Demo: Sending 0.005 ETH to burned Vault #0…",
      detail: `Simulating someone paying old exposed address ${burned0.address.slice(0, 8)}… instead of ${fullEnsName}.`,
    });
    try {
      const res = await fetch("/api/faucet", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ recipient: burned0.address, amountEth: "0.005" }),
      });
      const data = (await res.json()) as { txHash?: string; error?: string };
      if (!res.ok) throw new Error(data.error || "Simulation deposit failed");

      pushFeed({
        level: "alert",
        title: "0.005 ETH landed on exposed Vault #0!",
        detail: policy.autoRescueSentinel
          ? "Auto-Rescue Sentinel detected it — launching autonomous EIP-7702 rescue sweep…"
          : "Click Rescue Now below to sweep it safely.",
        txHash: data.txHash,
      });

      await onRefreshState();
      setTimeout(() => onRefreshState(), 2500);
    } catch (err) {
      pushFeed({
        level: "alert",
        title: "Simulation Failed",
        detail: err instanceof Error ? err.message : "Could not send demo deposit",
      });
    } finally {
      setSimulatingMistake(false);
    }
  };

  const handleDiscoverAgent = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const clean = sanitizeEnsLabel(lookupInput);
    if (!clean) return;
    setLookupErr(null);
    setLookingUp(true);
    try {
      const res = await fetch(`/api/agent/${clean}/card`);
      const data = (await res.json()) as DiscoveredAgentCard & { error?: string };
      if (!res.ok) throw new Error(data.error || "Agent not found on ENSv2");
      setDiscoveredCard(data);
    } catch (err) {
      setDiscoveredCard(null);
      setLookupErr(err instanceof Error ? err.message : "Lookup failed");
    } finally {
      setLookingUp(false);
    }
  };

  const handleA2APayDiscovered = async () => {
    if (!discoveredCard) return;
    setA2aPaying(true);
    try {
      const ethCoin = coins.find((c) => c.token.isNative);
      if (!ethCoin) throw new Error("ETH balance unavailable");
      const calls = buildSendCalls({
        token: ethCoin.token,
        recipient: discoveredCard.barycenter.currentVeiledVault,
        amount: parseEther("0.002"),
      });
      await onExecuteRotation({
        calls,
        actionTitle: `A2A Payment: 0.002 ETH → ${discoveredCard.ensName}`,
        actionDetail: `Verified hidden vault (${discoveredCard.barycenter.currentVeiledVault.slice(0, 8)}…) via ENSv2 & rotated sender vault`,
      });
      pushFeed({
        level: "success",
        title: `A2A Payment Sent → ${discoveredCard.ensName}`,
        detail: `Paid 0.002 ETH to verified nonce-0 vault & rotated sender to Vault #${activeVaultIndex + 1}.`,
      });
    } catch (err) {
      setLookupErr(err instanceof Error ? err.message : "A2A payment failed");
    } finally {
      setA2aPaying(false);
    }
  };

  const cycleMaxSpend = () => {
    const tiers = [0.005, 0.02, 0.05];
    const nextIdx = (tiers.indexOf(policy.maxEthPerAction) + 1) % tiers.length;
    setPolicy((p) => ({ ...p, maxEthPerAction: tiers[nextIdx] }));
  };

  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const myCardUrl = ensLabel ? `${origin}/api/agent/${ensLabel}/card` : `${origin}/.well-known/agent.json`;
  const mcpUrl = `${origin}/api/mcp`;

  return (
    <div className="space-y-6">
      {/* Clean Agent Header & 3 Sub-Tabs */}
      <div className="zetta-card rounded-2xl p-6 sm:p-7 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-[#F2C166]/15 border border-[#F2C166]/30 flex items-center justify-center shrink-0">
              <Bot className="w-6 h-6 text-[#F2C166]" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-white">Zetta Companion Agent</h2>
              <p className="text-sm text-[#A3B0C6]">
                Trade on Uniswap, rescue exposed vaults, and discover ENSv2 agents with built-in
                post-quantum rotation.
              </p>
            </div>
          </div>
        </div>

        {/* Sub-Tabs */}
        <div className="grid grid-cols-3 gap-1.5 p-1.5 rounded-xl bg-[#090C14] border border-white/10">
          {[
            { id: "pilot", label: "Command Bar", icon: Terminal },
            { id: "sentinel", label: "Auto-Rescue Sentinel", icon: Radio },
            { id: "passport", label: "A2A & MCP Passport", icon: Compass },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = subTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setSubTab(tab.id as "pilot" | "sentinel" | "passport")}
                className={`py-2.5 px-3 rounded-lg text-xs sm:text-sm font-semibold transition flex items-center justify-center gap-2 ${
                  active ? "bg-[#1B253E] text-white" : "text-[#94A3B8] hover:text-white"
                }`}
              >
                <Icon className={`w-4 h-4 ${active ? "text-[#F2C166]" : ""}`} />
                <span className="truncate">{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* SUB-TAB 1: COMMAND BAR */}
        {subTab === "pilot" && (
          <div className="space-y-5">
            {/* Guardrail Strip */}
            <div className="p-4 rounded-xl bg-[#0A0E18] border border-white/10 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={cycleMaxSpend}
                  className="px-3 py-1.5 rounded-lg bg-[#151D31] hover:bg-[#1E2A46] border border-[#F2C166]/35 text-[#FAE0A8] font-mono font-medium transition"
                  title="Click to cycle max spend cap"
                >
                  Max Spend: {policy.maxEthPerAction} ETH ↻
                </button>
                <span className="px-3 py-1.5 rounded-lg bg-[#7BB6FF]/12 border border-[#7BB6FF]/30 text-[#C5DFFF] font-medium">
                  Post-Quantum Rotation: Always On
                </span>
              </div>

              <label className="flex items-center gap-2 text-sm text-[#CBD5E1] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={policy.autonomousMode}
                  onChange={(e) => setPolicy((p) => ({ ...p, autonomousMode: e.target.checked }))}
                  className="w-4 h-4 accent-[#F2C166]"
                />
                Auto-execute within cap
              </label>
            </div>

            {/* Prompt Input */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSubmitPrompt();
              }}
              className="flex flex-col sm:flex-row gap-2.5"
            >
              <input
                type="text"
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder='e.g. "Swap 0.005 ETH to UNI" or "Pay zetta.eth 0.002 ETH"'
                className="flex-1 rounded-xl bg-[#090C14] border border-white/15 focus:border-[#F2C166] outline-none px-4 py-3.5 text-sm text-white placeholder:text-[#64748B]"
              />
              <button
                type="submit"
                disabled={planning || executing || !prompt.trim()}
                className="px-6 py-3.5 rounded-xl bg-[#F2C166] hover:bg-[#F7CF82] disabled:opacity-40 text-[#080B12] font-bold text-sm flex items-center justify-center gap-2 shrink-0 transition"
              >
                {planning ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Zap className="w-4 h-4" />
                )}
                {planning ? "Planning…" : "Plan Action"}
              </button>
            </form>

            {/* Quick Prompt Pills */}
            <div className="space-y-2">
              <div className="text-xs font-medium text-[#94A3B8]">Quick commands:</div>
              <div className="flex flex-wrap gap-2">
                {QUICK_PROMPTS.map((q) => (
                  <button
                    key={q.label}
                    type="button"
                    disabled={planning || executing}
                    onClick={() => handleSubmitPrompt(q.prompt)}
                    className="px-3.5 py-2 rounded-lg bg-[#121829] hover:bg-[#1A233A] border border-white/10 text-xs font-medium text-[#E2E8F0] hover:text-white transition"
                  >
                    {q.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Planned Action Review */}
            {currentPlan && (
              <div className="p-5 rounded-xl bg-[#121829] border border-[#7BB6FF]/35 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="text-xs font-mono text-[#7BB6FF] flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5" />
                      Planner: {currentPlan.engine}
                    </div>
                    <div className="text-base font-bold text-white mt-1">{currentPlan.summary}</div>
                  </div>
                  <span
                    className={`text-xs font-semibold px-3 py-1 rounded-full ${
                      currentPlan.policyApproved
                        ? "bg-[#7BB6FF]/15 text-[#C5DFFF]"
                        : "bg-rose-500/15 text-rose-300"
                    }`}
                  >
                    {currentPlan.policyApproved ? "Guardrails Passed" : "Blocked by Policy"}
                  </span>
                </div>

                <ol className="space-y-1.5 text-sm text-[#CBD5E1] list-decimal list-inside">
                  {currentPlan.reasoning.map((step, i) => (
                    <li key={i}>{step}</li>
                  ))}
                </ol>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {currentPlan.guardrailChecks.map((g) => (
                    <div
                      key={g.label}
                      className={`p-3 rounded-lg border text-xs flex items-start gap-2 ${
                        g.passed
                          ? "bg-[#0A0E18] border-[#7BB6FF]/25 text-[#E2E8F0]"
                          : "bg-rose-500/10 border-rose-500/35 text-rose-200"
                      }`}
                    >
                      {g.passed ? (
                        <CheckCircle2 className="w-4 h-4 text-[#7BB6FF] shrink-0 mt-0.5" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                      )}
                      <div>
                        <div className="font-semibold text-white">{g.label}</div>
                        <div className="text-[#94A3B8] mt-0.5">{g.detail}</div>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="flex items-center gap-3 pt-1">
                  <button
                    type="button"
                    disabled={executing || !currentPlan.policyApproved}
                    onClick={() => executePlan(currentPlan)}
                    className="flex-1 py-3 rounded-xl bg-[#7BB6FF] hover:bg-[#9CC9FF] disabled:opacity-40 text-[#080B12] font-bold text-sm flex items-center justify-center gap-2 transition"
                  >
                    {executing ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Executing Atomic EIP-7702 Plan…</span>
                      </>
                    ) : (
                      <>
                        <ShieldCheck className="w-4 h-4" />
                        <span>Approve &amp; Execute Plan</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    disabled={executing}
                    onClick={() => setCurrentPlan(null)}
                    className="px-4 py-3 rounded-xl bg-white/8 hover:bg-white/14 text-sm font-medium text-[#CBD5E1] transition"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {planError && (
              <div className="p-3.5 rounded-xl bg-rose-500/12 border border-rose-500/35 text-sm text-rose-200">
                {planError}
              </div>
            )}
          </div>
        )}

        {/* SUB-TAB 2: AUTO-RESCUE SENTINEL & LP WATCHDOG */}
        {subTab === "sentinel" && (
          <div className="space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Key Exposure Watch */}
              <div className="p-5 rounded-xl bg-[#121829] border border-white/10 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold text-white flex items-center gap-2">
                    <Flame className="w-4 h-4 text-[#F2C166]" />
                    Burned-Vault Rescue
                  </span>
                  <label className="flex items-center gap-2 text-xs font-semibold text-[#C5DFFF] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={policy.autoRescueSentinel}
                      onChange={(e) =>
                        setPolicy((p) => ({ ...p, autoRescueSentinel: e.target.checked }))
                      }
                      className="w-4 h-4 accent-[#7BB6FF]"
                    />
                    {policy.autoRescueSentinel ? "Active" : "Paused"}
                  </label>
                </div>
                <p className="text-xs text-[#A3B0C6] leading-relaxed">
                  If someone mistakenly sends funds to an old burned address, the Sentinel detects
                  it and autonomously sweeps 100% into hidden Vault #{activeVaultIndex}.
                </p>

                <button
                  type="button"
                  disabled={activeVaultIndex === 0 || simulatingMistake || rescuingIndex !== null}
                  onClick={handleSimulateMistakenDeposit}
                  className="w-full py-2.5 px-3.5 rounded-xl bg-[#F2C166]/14 hover:bg-[#F2C166]/24 disabled:opacity-40 border border-[#F2C166]/35 text-[#FAE0A8] font-semibold text-xs transition flex items-center justify-center gap-2"
                >
                  {simulatingMistake ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <AlertTriangle className="w-4 h-4" />
                  )}
                  {activeVaultIndex === 0
                    ? "Make 1 Tx First to Unlock Demo"
                    : simulatingMistake
                      ? "Sending 0.005 ETH to Burned Vault #0…"
                      : "Demo: Send 0.005 ETH to Burned Vault #0"}
                </button>

                {exposedBurnedVaults.map((v) => (
                  <button
                    key={v.index}
                    type="button"
                    disabled={rescuingIndex !== null}
                    onClick={() => runRescueSweep(v, false)}
                    className="w-full py-2.5 px-3.5 rounded-xl bg-[#7BB6FF] hover:bg-[#9CC9FF] text-[#080B12] font-bold text-xs flex items-center justify-center gap-2"
                  >
                    {rescuingIndex === v.index ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <ShieldCheck className="w-4 h-4" />
                    )}
                    Rescue {Number(formatEther(v.ethBalance)).toFixed(4)} ETH from Vault #{v.index}
                  </button>
                ))}
              </div>

              {/* Uniswap V3 LP Watchdog */}
              <div className="p-5 rounded-xl bg-[#121829] border border-white/10 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-bold text-white flex items-center gap-2">
                    <Activity className="w-4 h-4 text-[#7BB6FF]" />
                    Uniswap V3 LP Watchdog
                  </span>
                  <span className="text-xs font-mono text-[#A3B0C6]">{positions.length} active</span>
                </div>
                {lpHealth.length === 0 ? (
                  <p className="text-xs text-[#94A3B8] leading-relaxed">
                    No Uniswap V3 positions yet. Mint a position via Wallet → Add LP or the Command
                    Bar to monitor live tick range health.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {lpHealth.map((h) => (
                      <div
                        key={h.tokenId}
                        className="p-3 rounded-lg bg-[#0A0E18] border border-white/8 space-y-1"
                      >
                        <div className="flex items-center justify-between text-xs font-semibold">
                          <span className="text-white">
                            {h.pair} (#{h.tokenId})
                          </span>
                          <span
                            className={
                              h.status === "healthy"
                                ? "text-[#7BB6FF]"
                                : h.status === "drifting"
                                  ? "text-[#F2C166]"
                                  : "text-rose-400"
                            }
                          >
                            {h.status === "healthy"
                              ? `In Range (${h.marginPercent}% margin)`
                              : h.status === "drifting"
                                ? `Near Edge (${h.marginPercent}%)`
                                : "Out of Range"}
                          </span>
                        </div>
                        <div className="text-xs text-[#94A3B8]">{h.detail}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Clean Activity Log */}
            <div className="p-5 rounded-xl bg-[#0A0E18] border border-white/10 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-white">Live Agent Activity Log</span>
                <span className="text-xs text-[#94A3B8]">{feed.length} events</span>
              </div>
              <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                {feed.map((item) => (
                  <div
                    key={item.id}
                    className="p-3.5 rounded-lg bg-[#121829] border border-white/6 space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span
                        className={
                          item.level === "success"
                            ? "font-semibold text-[#7BB6FF]"
                            : item.level === "alert"
                              ? "font-semibold text-[#F2C166]"
                              : "font-semibold text-white"
                        }
                      >
                        {item.title}
                      </span>
                      <span className="font-mono text-[#64748B] shrink-0">{item.timestamp}</span>
                    </div>
                    <div className="text-xs text-[#A3B0C6]">{item.detail}</div>
                    {item.txHash && (
                      <a
                        href={`${ETHERSCAN_SEPOLIA}/tx/${item.txHash}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-mono text-[#FAE0A8] hover:text-white pt-0.5"
                      >
                        View Autonomous EIP-7702 Tx <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* SUB-TAB 3: A2A & MCP PASSPORT */}
        {subTab === "passport" && (
          <div className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="p-4 rounded-xl bg-[#121829] border border-white/10 space-y-1.5">
                <div className="text-xs font-semibold text-[#FAE0A8]">Your A2A Agent Card</div>
                <div className="flex items-center justify-between gap-2">
                  <a
                    href={myCardUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs font-mono text-white hover:text-[#F2C166] truncate"
                  >
                    /api/agent/{ensLabel || "demoagent"}/card
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(myCardUrl);
                      setCopiedEndpoint("card");
                      setTimeout(() => setCopiedEndpoint(null), 1500);
                    }}
                    className="p-1.5 text-[#94A3B8] hover:text-white"
                  >
                    {copiedEndpoint === "card" ? (
                      <Check className="w-4 h-4 text-[#F2C166]" />
                    ) : (
                      <Copy className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>

              <div className="p-4 rounded-xl bg-[#121829] border border-white/10 space-y-1.5">
                <div className="text-xs font-semibold text-[#C5DFFF]">MCP Tool Server</div>
                <div className="flex items-center justify-between gap-2">
                  <a
                    href={mcpUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs font-mono text-white hover:text-[#7BB6FF] truncate"
                  >
                    /api/mcp (4 Sepolia tools)
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(mcpUrl);
                      setCopiedEndpoint("mcp");
                      setTimeout(() => setCopiedEndpoint(null), 1500);
                    }}
                    className="p-1.5 text-[#94A3B8] hover:text-white"
                  >
                    {copiedEndpoint === "mcp" ? (
                      <Check className="w-4 h-4 text-[#7BB6FF]" />
                    ) : (
                      <Copy className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>
            </div>

            {/* Test A2A ENSv2 Agent Lookup & Pay */}
            <div className="space-y-3">
              <div className="text-sm font-semibold text-white">
                Discover &amp; Pay Any Zetta Agent via ENSv2
              </div>
              <form onSubmit={handleDiscoverAgent} className="flex gap-2">
                <div className="relative flex-1 flex items-center">
                  <input
                    type="text"
                    value={lookupInput}
                    onChange={(e) => setLookupInput(e.target.value)}
                    placeholder="demoagent"
                    className="w-full rounded-xl bg-[#090C14] border border-white/15 focus:border-[#7BB6FF] outline-none pl-4 pr-28 py-3 text-sm font-mono text-white"
                  />
                  <span className="absolute right-4 text-xs font-mono font-semibold text-[#7BB6FF]">
                    .zetta.eth
                  </span>
                </div>
                <button
                  type="submit"
                  disabled={lookingUp}
                  className="px-5 py-3 rounded-xl bg-[#7BB6FF] hover:bg-[#9CC9FF] text-[#080B12] font-bold text-sm flex items-center gap-2 shrink-0 transition"
                >
                  {lookingUp ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Compass className="w-4 h-4" />
                  )}
                  Discover
                </button>
              </form>
            </div>

            {lookupErr && (
              <div className="p-3.5 rounded-xl bg-rose-500/12 border border-rose-500/35 text-sm text-rose-200">
                {lookupErr}
              </div>
            )}

            {discoveredCard && (
              <div className="p-5 rounded-xl bg-[#121829] border border-white/12 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-base font-bold font-mono text-white">
                    {discoveredCard.ensName}
                  </span>
                  <span
                    className={`text-xs font-semibold px-3 py-1 rounded-full ${
                      !discoveredCard.quantumAttestation.ecdsaPubKeyExposed
                        ? "bg-[#7BB6FF]/15 text-[#C5DFFF]"
                        : "bg-rose-500/15 text-rose-300"
                    }`}
                  >
                    {discoveredCard.quantumAttestation.status}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="p-3 rounded-lg bg-[#0A0E18] border border-white/8">
                    <div className="text-[#94A3B8] mb-0.5">Current Hidden Vault</div>
                    <div className="font-mono text-white font-medium">
                      {discoveredCard.barycenter.currentVeiledVault.slice(0, 10)}…
                      {discoveredCard.barycenter.currentVeiledVault.slice(-8)}
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-[#0A0E18] border border-white/8">
                    <div className="text-[#94A3B8] mb-0.5">On-Chain Attestation</div>
                    <div className="font-mono text-[#7BB6FF] font-medium">
                      Nonce {discoveredCard.quantumAttestation.onChainNonce} · Vault #
                      {discoveredCard.barycenter.vaultIndex}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <span className="text-xs font-mono text-[#CBD5E1]">
                    ETH: {Number(discoveredCard.portfolioSnapshot.ethBalance).toFixed(4)} · LP NFTs:{" "}
                    {discoveredCard.portfolioSnapshot.uniswapV3Positions.length}
                  </span>
                  <button
                    type="button"
                    disabled={a2aPaying}
                    onClick={handleA2APayDiscovered}
                    className="px-4 py-2.5 rounded-xl bg-[#F2C166] hover:bg-[#F7CF82] text-[#080B12] font-bold text-xs flex items-center gap-2 transition disabled:opacity-40"
                  >
                    {a2aPaying ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Send className="w-4 h-4" />
                    )}
                    {a2aPaying ? "Paying…" : "A2A Pay 0.002 ETH"}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
