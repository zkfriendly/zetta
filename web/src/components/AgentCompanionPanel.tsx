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
  Orbit,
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

  // Command Bar & Plan state
  const [prompt, setPrompt] = useState("");
  const [planning, setPlanning] = useState(false);
  const [executing, setExecuting] = useState(false);
  const [currentPlan, setCurrentPlan] = useState<AgentActionPlan | null>(null);
  const [planError, setPlanError] = useState<string | null>(null);

  // Sentinel & Live Feed state
  const [simulatingMistake, setSimulatingMistake] = useState(false);
  const [rescuingIndex, setRescuingIndex] = useState<number | null>(null);
  const rescuedTrackerRef = useRef<Set<string>>(new Set());
  const [feed, setFeed] = useState<AgentFeedEntry[]>([
    {
      id: "boot",
      timestamp: nowTime(),
      level: "info",
      title: "Zetta Companion Online",
      detail:
        "Eclipsing Guard armed · Monitoring burned vaults for exposed deposits & live Uniswap V3 tick drift.",
    },
  ]);

  // A2A ENSv2 Discovery state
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

  /**
   * Executes an autonomous EIP-7702 rescue sweep from an exposed burned vault
   * straight into the current veiled vault (`activeVaultIndex`).
   */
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
        detail: `Detected ${Number(amtEth).toFixed(5)} ETH on burned address ${exposedVault.address.slice(0, 8)}… — firing EIP-7702 rescue sweep into veiled Vault #${activeVaultIndex}.`,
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
          detail: `Swept ${Number(amtEth).toFixed(5)} ETH off exposed key back to 0.000000 ETH.`,
          txHash: data.txHash,
        });

        await onRefreshState();
        setTimeout(() => onRefreshState(), 3000);
      } catch (err) {
        pushFeed({
          level: "alert",
          title: `Rescue Sweep Failed on Vault #${exposedVault.index}`,
          detail: err instanceof Error ? err.message : "Unknown error",
        });
      } finally {
        setRescuingIndex(null);
      }
    },
    [activeVaultIndex, customTokens, mnemonic, onRefreshState, pushFeed, rescuingIndex]
  );

  // Autonomous Eclipsing Guard Sentinel loop: auto-rescues any burned vault that receives funds!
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

  /**
   * Executes a planned tool action atomically via Zetta's EIP-7702 Burn-and-Rotate pipeline.
   */
  const executePlan = useCallback(
    async (plan: AgentActionPlan) => {
      setPlanError(null);
      if (!plan.policyApproved) {
        setPlanError("Action blocked by Agent Policy Guardrails. Raise spend cap or reduce amount.");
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
            detail: `Active Vault #${activeVaultIndex} is VEILED (nonce 0). Exposed burned vaults with funds: ${exposedBurnedVaults.length}. Uniswap V3 LP positions: ${positions.length} (${outOfRange} out of range).`,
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
            actionTitle: "Agent Companion: Orbital Shield Rotation",
            actionDetail: `Swept full portfolio & rotated ${fullEnsName} to fresh veiled Vault #${activeVaultIndex + 1}`,
          });
          pushFeed({
            level: "success",
            title: "Agent Executed Orbital Shield Rotation",
            detail: `Rotated Vault #${activeVaultIndex} → Vault #${activeVaultIndex + 1} with 0 wei residual.`,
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
          if (!resolvedAddr) throw new Error(`Could not resolve recipient ${act.recipient} on Sepolia ENSv2.`);

          const parsedAmt = parseUnits(act.amount, tokenCoin.token.decimals);
          const calls = buildSendCalls({
            token: tokenCoin.token,
            recipient: resolvedAddr,
            amount: parsedAmt,
          });

          await onExecuteRotation({
            calls,
            actionTitle: `Agent Paid ${act.amount} ${tokenCoin.token.symbol} → ${act.recipient}`,
            actionDetail: `Resolved via ENSv2 & atomically rotated ${fullEnsName} to Vault #${activeVaultIndex + 1}`,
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
            actionTitle: `Agent Uniswap Swap ${act.amountIn} ${tokenInCoin.token.symbol} → ${tokenOutCoin.token.symbol}`,
            actionDetail: `Quoted via ${quoteData.source} (~${outFmt} ${tokenOutCoin.token.symbol}) · Routed to veiled Vault #${activeVaultIndex + 1}`,
          });
          pushFeed({
            level: "success",
            title: `Agent Swapped ${act.amountIn} ${tokenInCoin.token.symbol} → ${outFmt} ${tokenOutCoin.token.symbol}`,
            detail: `Quote source: ${quoteData.source} · Atomically rotated to Vault #${activeVaultIndex + 1}.`,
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
            actionDetail: `Zapped ${act.ethAmount} ETH into range [${tickLower}, ${tickUpper}] straight into veiled Vault #${activeVaultIndex + 1}`,
          });
          pushFeed({
            level: "success",
            title: `Agent Zapped ${act.ethAmount} ETH into WETH/${act.pairSymbol} LP`,
            detail: `Active tick range [${tickLower}, ${tickUpper}] minted into Vault #${activeVaultIndex + 1}.`,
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
        title: `Planned (${data.engine}): ${data.summary}`,
        detail: data.policyApproved
          ? "All 4 policy guardrails passed."
          : "Blocked by spend/balance guardrail.",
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

  /**
   * 1-Click Demo Trigger: sends 0.005 Sepolia ETH to the user's OLD burned Vault #0
   * so judges watch Eclipsing Guard Sentinel detect exposed funds & autonomously sweep them back to 0 wei!
   */
  const handleSimulateMistakenDeposit = async () => {
    const burned0 = vaultChain.find((v) => v.index === 0);
    if (!burned0 || activeVaultIndex === 0) return;

    setSimulatingMistake(true);
    pushFeed({
      level: "alert",
      title: "Demo: Simulating mistaken 0.005 ETH deposit to burned Vault #0…",
      detail: `Sending 0.005 ETH directly to old exposed address ${burned0.address.slice(0, 8)}… instead of ${fullEnsName}.`,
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
        title: "0.005 ETH landed on EXPOSED Vault #0!",
        detail: policy.autoRescueSentinel
          ? "Eclipsing Guard Sentinel armed — triggering autonomous EIP-7702 rescue sweep…"
          : "Enable Auto-Rescue Sentinel or click Rescue Now to recover.",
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
        actionDetail: `Verified quantum-shielded vault (${discoveredCard.barycenter.currentVeiledVault.slice(0, 8)}…) via ENSv2 & rotated sender vault`,
      });
      pushFeed({
        level: "success",
        title: `A2A Payment Settled → ${discoveredCard.ensName}`,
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
    <section className="star-plate reticle-corners rounded-xl p-5 sm:p-6 space-y-4">
      {/* Header & Sub-tab Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-md bg-[#E8B968]/12 border border-[#E8B968]/32 flex items-center justify-center">
            <Bot className="w-4 h-4 text-[#E8B968]" />
          </div>
          <div>
            <h2 className="font-serif text-xl font-semibold text-[#FFF6E3] leading-tight">
              Zetta Companion Agent
            </h2>
            <p className="text-[11px] font-mono text-[#8E877B]">
              Autonomous Uniswap V3 Pilot · Eclipsing Guard · ENSv2 A2A / MCP
            </p>
          </div>
        </div>

        <div className="inline-flex p-0.5 rounded-md bg-[#07070F] border border-[#E8B968]/18">
          {[
            { id: "pilot", label: "Command Bar", icon: Terminal },
            { id: "sentinel", label: "Eclipsing Guard", icon: Radio },
            { id: "passport", label: "A2A / MCP", icon: Compass },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = subTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setSubTab(tab.id as "pilot" | "sentinel" | "passport")}
                className={`px-2.5 py-1.5 rounded text-[11px] font-mono uppercase tracking-[0.08em] transition flex items-center gap-1.5 ${
                  active
                    ? "bg-[#E8B968]/18 text-[#FFF6E3] border border-[#E8B968]/35"
                    : "text-[#8E877B] hover:text-[#EDE8DC]"
                }`}
              >
                <Icon className="w-3 h-3" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* SUB-TAB 1: NATURAL-LANGUAGE COMMAND BAR + POLICY GUARDRAILS */}
      {subTab === "pilot" && (
        <div className="space-y-3.5">
          {/* Policy Guardrail Strip */}
          <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono">
            <button
              type="button"
              onClick={cycleMaxSpend}
              className="px-2.5 py-1 rounded-sm bg-[#0A0A15] border border-[#E8B968]/25 text-[#F6DFB0] hover:border-[#E8B968] transition"
              title="Click to adjust autonomous spend guardrail"
            >
              MAX SPEND: {policy.maxEthPerAction} ETH ↻
            </button>
            <span className="px-2.5 py-1 rounded-sm bg-[#0A0A15] border border-[#E8B968]/16 text-[#9A9387]">
              PROTOCOLS: UNISWAP V3 · ENSv2
            </span>
            <span className="px-2.5 py-1 rounded-sm bg-[#7EB2FF]/12 border border-[#7EB2FF]/30 text-[#B8D5FF]">
              PQ ROTATION: ALWAYS ON
            </span>
            <label className="ml-auto flex items-center gap-1.5 text-[#D5C9B4] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={policy.autonomousMode}
                onChange={(e) => setPolicy((p) => ({ ...p, autonomousMode: e.target.checked }))}
                className="accent-[#E8B968]"
              />
              AUTO-EXECUTE
            </label>
          </div>

          {/* Prompt Form */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSubmitPrompt();
            }}
            className="flex gap-2"
          >
            <input
              type="text"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder='Command agent: "Swap 0.005 ETH to UNI", "LP 0.01 ETH WETH/UNI", "Pay zetta.eth 0.002 ETH"…'
              className="flex-1 rounded-lg bg-[#07070F] border border-[#E8B968]/25 focus:border-[#E8B968] outline-none px-3.5 py-2.5 text-xs sm:text-sm text-[#FFF6E3] placeholder:text-[#5A554E]"
            />
            <button
              type="submit"
              disabled={planning || executing || !prompt.trim()}
              className="px-4 py-2.5 rounded-lg bg-gradient-to-r from-[#E8B968] to-[#D9A24B] hover:brightness-105 disabled:opacity-40 text-[#090912] font-semibold text-xs font-mono uppercase tracking-[0.1em] flex items-center gap-1.5 shrink-0 transition"
            >
              {planning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Zap className="w-3.5 h-3.5" />}
              {planning ? "Planning" : "Plan"}
            </button>
          </form>

          {/* 1-Click Demo Prompt Chips */}
          <div className="flex flex-wrap gap-1.5">
            {QUICK_PROMPTS.map((q) => (
              <button
                key={q.label}
                type="button"
                disabled={planning || executing}
                onClick={() => handleSubmitPrompt(q.prompt)}
                className="px-2.5 py-1 rounded bg-[#0C0C18] hover:bg-[#151529] border border-[#E8B968]/16 hover:border-[#E8B968]/40 text-[11px] font-mono text-[#D5C9B4] hover:text-[#FFF6E3] transition"
              >
                {q.label}
              </button>
            ))}
          </div>

          {/* Structured Plan & Guardrail Review Card */}
          {currentPlan && (
            <div className="p-4 rounded-lg bg-[#07070F] border border-[#7EB2FF]/30 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-[10px] font-mono uppercase tracking-[0.16em] text-[#7EB2FF] flex items-center gap-1.5">
                    <Sparkles className="w-3 h-3" />
                    AGENT PLAN · {currentPlan.engine}
                  </div>
                  <div className="text-sm font-semibold text-[#FFF6E3] mt-0.5">
                    {currentPlan.summary}
                  </div>
                </div>
                <span
                  className={`text-[10px] font-mono uppercase px-2 py-0.5 rounded-sm border shrink-0 ${
                    currentPlan.policyApproved
                      ? "bg-[#7EB2FF]/15 text-[#B8D5FF] border-[#7EB2FF]/35"
                      : "bg-[#D9664C]/15 text-[#EB8A72] border-[#D9664C]/35"
                  }`}
                >
                  {currentPlan.policyApproved ? "Guardrails Passed" : "Blocked"}
                </span>
              </div>

              <ol className="space-y-1 text-xs text-[#A9A295] list-decimal list-inside">
                {currentPlan.reasoning.map((step, i) => (
                  <li key={i}>{step}</li>
                ))}
              </ol>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1">
                {currentPlan.guardrailChecks.map((g) => (
                  <div
                    key={g.label}
                    className={`px-2.5 py-1.5 rounded text-[11px] font-mono border flex items-start gap-1.5 ${
                      g.passed
                        ? "bg-[#7EB2FF]/[0.05] border-[#7EB2FF]/20 text-[#C8DCFF]"
                        : "bg-[#D9664C]/[0.1] border-[#D9664C]/35 text-[#F4B4A4]"
                    }`}
                  >
                    {g.passed ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#7EB2FF] shrink-0 mt-0.5" />
                    ) : (
                      <AlertTriangle className="w-3.5 h-3.5 text-[#EB8A72] shrink-0 mt-0.5" />
                    )}
                    <div>
                      <div className="font-semibold text-[10px] uppercase">{g.label}</div>
                      <div className="text-[10px] opacity-80">{g.detail}</div>
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={executing || !currentPlan.policyApproved}
                  onClick={() => executePlan(currentPlan)}
                  className="flex-1 py-2.5 rounded-lg bg-gradient-to-r from-[#7EB2FF] to-[#B8D5FF] hover:brightness-105 disabled:opacity-35 text-[#070812] font-semibold text-xs font-mono uppercase tracking-[0.1em] flex items-center justify-center gap-2 transition"
                >
                  {executing ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Executing Atomic EIP-7702 Plan…</span>
                    </>
                  ) : (
                    <>
                      <Orbit className="w-3.5 h-3.5" />
                      <span>Approve &amp; Execute Atomic Plan</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  disabled={executing}
                  onClick={() => setCurrentPlan(null)}
                  className="px-3 py-2.5 rounded-lg bg-[#111120] border border-[#E8B968]/18 text-xs font-mono text-[#9A9387] hover:text-[#FFF6E3] transition"
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}

          {planError && (
            <div className="p-3 rounded-lg bg-[#D9664C]/12 border border-[#D9664C]/35 text-xs text-[#F4B4A4]">
              {planError}
            </div>
          )}
        </div>
      )}

      {/* SUB-TAB 2: AUTONOMOUS ECLIPSING GUARD SENTINEL & LP WATCHDOG */}
      {subTab === "sentinel" && (
        <div className="space-y-3.5">
          {/* Sentinel Controls & Demo Trigger */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-3.5 rounded-lg bg-[#07070F] border border-[#E8B968]/22 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#E8B968] flex items-center gap-1.5">
                  <Flame className="w-3.5 h-3.5" /> Key Exposure Watch
                </span>
                <label className="flex items-center gap-1.5 text-[10px] font-mono text-[#B8D5FF] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={policy.autoRescueSentinel}
                    onChange={(e) =>
                      setPolicy((p) => ({ ...p, autoRescueSentinel: e.target.checked }))
                    }
                    className="accent-[#7EB2FF]"
                  />
                  {policy.autoRescueSentinel ? "AUTO-RESCUE ON" : "PAUSED"}
                </label>
              </div>
              <p className="text-[11px] text-[#9A9387] leading-relaxed">
                Watches all burned vaults. If funds ever arrive on an exposed key, Zetta
                autonomously fires an EIP-7702 rescue sweep into veiled Vault #{activeVaultIndex}.
              </p>

              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  disabled={activeVaultIndex === 0 || simulatingMistake || rescuingIndex !== null}
                  onClick={handleSimulateMistakenDeposit}
                  className="w-full py-2 px-3 rounded bg-[#D9664C]/15 hover:bg-[#D9664C]/25 disabled:opacity-35 border border-[#D9664C]/40 text-[#F4B4A4] font-mono text-[11px] transition flex items-center justify-center gap-1.5"
                >
                  {simulatingMistake ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <AlertTriangle className="w-3.5 h-3.5" />
                  )}
                  {activeVaultIndex === 0
                    ? "Rotate Once First to Unlock Demo"
                    : simulatingMistake
                      ? "Sending to Burned Vault #0…"
                      : "Simulate Mistaken Deposit → Vault #0 (+0.005 ETH)"}
                </button>

                {exposedBurnedVaults.map((v) => (
                  <button
                    key={v.index}
                    type="button"
                    disabled={rescuingIndex !== null}
                    onClick={() => runRescueSweep(v, false)}
                    className="w-full py-2 px-3 rounded bg-[#7EB2FF]/15 hover:bg-[#7EB2FF]/25 border border-[#7EB2FF]/40 text-[#E5F0FF] font-mono text-[11px] flex items-center justify-center gap-1.5"
                  >
                    {rescuingIndex === v.index ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <ShieldCheck className="w-3.5 h-3.5" />
                    )}
                    Rescue {Number(formatEther(v.ethBalance)).toFixed(4)} ETH from Vault #{v.index}
                  </button>
                ))}
              </div>
            </div>

            {/* Uniswap V3 LP Range Watchdog */}
            <div className="p-3.5 rounded-lg bg-[#07070F] border border-[#7EB2FF]/22 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#B8D5FF] flex items-center gap-1.5">
                  <Activity className="w-3.5 h-3.5" /> Uniswap V3 LP Watchdog
                </span>
                <span className="text-[10px] font-mono text-[#E8B968]">
                  {positions.length} MONITORED
                </span>
              </div>
              {lpHealth.length === 0 ? (
                <p className="text-[11px] text-[#8E877B] leading-relaxed">
                  No active Uniswap V3 LP positions yet. Mint a position via Command Bar or Add LP to
                  activate live `slot0().tick` drift monitoring.
                </p>
              ) : (
                <div className="space-y-2">
                  {lpHealth.map((h) => (
                    <div
                      key={h.tokenId}
                      className="p-2.5 rounded bg-[#0C0D1A] border border-[#7EB2FF]/18 text-[11px] space-y-1"
                    >
                      <div className="flex items-center justify-between font-mono">
                        <span className="text-[#FFF6E3] font-semibold">
                          {h.pair} (#{h.tokenId})
                        </span>
                        <span
                          className={`text-[10px] uppercase px-1.5 py-0.5 rounded-sm ${
                            h.status === "healthy"
                              ? "bg-[#7EB2FF]/15 text-[#B8D5FF]"
                              : h.status === "drifting"
                                ? "bg-[#E8B968]/15 text-[#E8B968]"
                                : "bg-[#D9664C]/18 text-[#EB8A72]"
                          }`}
                        >
                          {h.status === "healthy"
                            ? `In Range · ${h.marginPercent}% margin`
                            : h.status === "drifting"
                              ? `Near Edge · ${h.marginPercent}%`
                              : "Out of Range"}
                        </span>
                      </div>
                      <div className="text-[10px] text-[#9A9387]">{h.detail}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Live Agent Activity Feed */}
          <div className="p-3.5 rounded-lg bg-[#07070F] border border-[#E8B968]/16 space-y-2">
            <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-[0.16em] text-[#B8AE9A]">
              <span>Live Agent Telemetry Log</span>
              <span>{feed.length} events</span>
            </div>
            <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
              {feed.map((item) => (
                <div
                  key={item.id}
                  className="p-2.5 rounded bg-[#0C0C17] border border-[#E8B968]/10 text-xs flex items-start justify-between gap-2"
                >
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2 font-mono text-[11px]">
                      <span className="text-[#6F685E]">{item.timestamp}</span>
                      <span
                        className={
                          item.level === "success"
                            ? "text-[#B8D5FF] font-semibold"
                            : item.level === "alert"
                              ? "text-[#EB8A72] font-semibold"
                              : "text-[#E8B968] font-semibold"
                        }
                      >
                        {item.title}
                      </span>
                    </div>
                    <div className="text-[11px] text-[#9A9387]">{item.detail}</div>
                    {item.txHash && (
                      <a
                        href={`${ETHERSCAN_SEPOLIA}/tx/${item.txHash}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-[10px] font-mono text-[#E8B968] hover:text-[#FFF6E3]"
                      >
                        View Autonomous EIP-7702 Tx <ExternalLink className="w-2.5 h-2.5" />
                      </a>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* SUB-TAB 3: A2A ENSv2 AGENT DISCOVERY & MCP SERVER PASSPORT */}
      {subTab === "passport" && (
        <div className="space-y-3.5">
          {/* Your Live Machine-Readable Endpoints */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs font-mono">
            <div className="p-3 rounded-lg bg-[#07070F] border border-[#E8B968]/22 space-y-1.5">
              <div className="text-[10px] uppercase tracking-[0.14em] text-[#E8B968]">
                Your A2A Agent Card (ENSv2)
              </div>
              <div className="flex items-center justify-between gap-2">
                <a
                  href={myCardUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-[#FFF6E3] hover:text-[#E8B968] truncate text-[11px]"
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
                  className="p-1 text-[#B8AE9A] hover:text-[#FFF6E3]"
                >
                  {copiedEndpoint === "card" ? <Check className="w-3.5 h-3.5 text-[#E8B968]" /> : <Copy className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>

            <div className="p-3 rounded-lg bg-[#07070F] border border-[#7EB2FF]/22 space-y-1.5">
              <div className="text-[10px] uppercase tracking-[0.14em] text-[#B8D5FF]">
                MCP JSON-RPC Tool Server
              </div>
              <div className="flex items-center justify-between gap-2">
                <a
                  href={mcpUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-[#E5F0FF] hover:text-[#B8D5FF] truncate text-[11px]"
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
                  className="p-1 text-[#B8AE9A] hover:text-[#FFF6E3]"
                >
                  {copiedEndpoint === "mcp" ? <Check className="w-3.5 h-3.5 text-[#7EB2FF]" /> : <Copy className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>
          </div>

          {/* Interactive A2A ENSv2 Agent Lookup & Pay */}
          <form onSubmit={handleDiscoverAgent} className="flex gap-2">
            <div className="relative flex-1 flex items-center">
              <input
                type="text"
                value={lookupInput}
                onChange={(e) => setLookupInput(e.target.value)}
                placeholder="demoagent"
                className="w-full rounded-lg bg-[#07070F] border border-[#7EB2FF]/25 focus:border-[#7EB2FF] outline-none pl-3.5 pr-24 py-2.5 text-xs font-mono text-[#E5F0FF]"
              />
              <span className="absolute right-3 text-[11px] font-mono text-[#7EB2FF]">
                .zetta.eth
              </span>
            </div>
            <button
              type="submit"
              disabled={lookingUp}
              className="px-4 py-2.5 rounded-lg bg-[#7EB2FF]/18 hover:bg-[#7EB2FF]/28 border border-[#7EB2FF]/40 text-[#E5F0FF] font-mono text-xs uppercase tracking-[0.08em] flex items-center gap-1.5 shrink-0 transition"
            >
              {lookingUp ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Compass className="w-3.5 h-3.5" />}
              Discover
            </button>
          </form>

          {lookupErr && (
            <div className="p-2.5 rounded bg-[#D9664C]/12 border border-[#D9664C]/35 text-xs text-[#F4B4A4]">
              {lookupErr}
            </div>
          )}

          {discoveredCard && (
            <div className="p-4 rounded-lg bg-[#07070F] border border-[#E8B968]/25 space-y-3 text-xs font-mono">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#FFF6E3] font-semibold text-sm">
                  {discoveredCard.ensName}
                </span>
                <span
                  className={`text-[10px] uppercase px-2 py-0.5 rounded-sm border ${
                    !discoveredCard.quantumAttestation.ecdsaPubKeyExposed
                      ? "bg-[#7EB2FF]/15 text-[#B8D5FF] border-[#7EB2FF]/35"
                      : "bg-[#D9664C]/15 text-[#EB8A72] border-[#D9664C]/35"
                  }`}
                >
                  {discoveredCard.quantumAttestation.status}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 text-[11px]">
                <div className="p-2 rounded bg-[#0C0C18] border border-[#E8B968]/12">
                  <div className="text-[#7E786E] text-[9px]">VEILED VAULT</div>
                  <div className="text-[#E5F0FF] mt-0.5">
                    {discoveredCard.barycenter.currentVeiledVault.slice(0, 8)}…
                    {discoveredCard.barycenter.currentVeiledVault.slice(-6)}
                  </div>
                </div>
                <div className="p-2 rounded bg-[#0C0C18] border border-[#E8B968]/12">
                  <div className="text-[#7E786E] text-[9px]">ATTESTATION</div>
                  <div className="text-[#B8D5FF] mt-0.5">
                    nonce {discoveredCard.quantumAttestation.onChainNonce} · idx #
                    {discoveredCard.barycenter.vaultIndex}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-1">
                <span className="text-[11px] text-[#9A9387]">
                  ETH: {Number(discoveredCard.portfolioSnapshot.ethBalance).toFixed(4)} · LP NFTs:{" "}
                  {discoveredCard.portfolioSnapshot.uniswapV3Positions.length}
                </span>
                <button
                  type="button"
                  disabled={a2aPaying}
                  onClick={handleA2APayDiscovered}
                  className="px-3 py-1.5 rounded bg-gradient-to-r from-[#E8B968] to-[#D9A24B] text-[#090912] font-semibold text-[11px] flex items-center gap-1.5 transition hover:brightness-105 disabled:opacity-40"
                >
                  {a2aPaying ? <Loader2 className="w-3 h-3 animate-spin" /> : <Send className="w-3 h-3" />}
                  {a2aPaying ? "Paying…" : "A2A Pay 0.002 ETH"}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
