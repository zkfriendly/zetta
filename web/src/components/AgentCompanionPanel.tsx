"use client";

import React, { useState } from "react";
import { formatEther, type Address } from "viem";
import {
  Activity,
  AlertTriangle,
  Check,
  Compass,
  Copy,
  ExternalLink,
  Flame,
  Loader2,
  Pause,
  Play,
  Repeat,
  Send,
  ShieldCheck,
  Sparkles,
  Zap,
} from "lucide-react";
import {
  analyzeLpRangeHealth,
  type AgentPolicy,
} from "@/lib/agentCore";
import { ETHERSCAN_SEPOLIA } from "@/lib/config";
import { type DiscoveredUniswapPosition } from "@/lib/discovery";
import { sanitizeEnsLabel } from "@/lib/ens";
import { type VaultSecurityProof } from "@/lib/hdWallet";

export interface AgentFeedEntry {
  id: string;
  timestamp: string;
  level: "info" | "alert" | "success";
  agentName: string;
  title: string;
  detail: string;
  txHash?: string;
}

export interface DcaAgentState {
  enabled: boolean;
  targetSymbol: "UNI" | "USDC" | "LINK";
  ethPerTrade: string;
  intervalSeconds: number;
  countdownSeconds: number;
  runsCompleted: number;
  maxRuns: number;
  runningNow: boolean;
}

interface DiscoveredAgentCard {
  ensName: string;
  barycenter: {
    currentVeiledVault: Address;
    vaultIndex: number;
  };
  quantumAttestation: {
    status: string;
    onChainNonce: number;
    ecdsaPubKeyExposed: boolean;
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
}

interface AgentCompanionPanelProps {
  ensLabel: string;
  fullEnsName: string;
  activeVaultIndex: number;
  policy: AgentPolicy;
  onUpdatePolicy: (updater: (prev: AgentPolicy) => AgentPolicy) => void;
  dcaState: DcaAgentState;
  onToggleDca: () => void;
  onChangeDcaTarget: (sym: "UNI" | "USDC" | "LINK") => void;
  onRunDcaNow: () => Promise<void>;
  positions: DiscoveredUniswapPosition[];
  vaultChain: VaultSecurityProof[];
  rescuesCompleted: number;
  rescuingIndex: number | null;
  simulatingMistake: boolean;
  onSimulateMistake: () => Promise<void>;
  onManualRescue: (vault: VaultSecurityProof) => Promise<void>;
  feed: AgentFeedEntry[];
  onA2APay: (ensName: string, targetAddress: Address) => Promise<void>;
  onOpenAlcorChat: () => void;
}

export function AgentCompanionPanel({
  ensLabel,
  fullEnsName,
  activeVaultIndex,
  policy,
  onUpdatePolicy,
  dcaState,
  onToggleDca,
  onChangeDcaTarget,
  onRunDcaNow,
  positions,
  vaultChain,
  rescuesCompleted,
  rescuingIndex,
  simulatingMistake,
  onSimulateMistake,
  onManualRescue,
  feed,
  onA2APay,
  onOpenAlcorChat,
}: AgentCompanionPanelProps) {
  const [lookupInput, setLookupInput] = useState(ensLabel || "demoagent");
  const [lookingUp, setLookingUp] = useState(false);
  const [discoveredCard, setDiscoveredCard] = useState<DiscoveredAgentCard | null>(null);
  const [lookupErr, setLookupErr] = useState<string | null>(null);
  const [copiedEndpoint, setCopiedEndpoint] = useState<string | null>(null);
  const [a2aPaying, setA2aPaying] = useState(false);

  const lpHealth = analyzeLpRangeHealth(positions);
  const exposedBurnedVaults = vaultChain.filter(
    (v) => v.index < activeVaultIndex && v.ethBalance > 0n
  );

  const activeCount =
    (policy.autoRescueSentinel ? 1 : 0) +
    (policy.lpRangeWatchdog ? 1 : 0) +
    (dcaState.enabled ? 1 : 0);

  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const myCardUrl = ensLabel ? `${origin}/api/agent/${ensLabel}/card` : `${origin}/.well-known/agent.json`;
  const mcpUrl = `${origin}/api/mcp`;

  const cycleMaxSpend = () => {
    const tiers = [0.005, 0.02, 0.05];
    const nextIdx = (tiers.indexOf(policy.maxEthPerAction) + 1) % tiers.length;
    onUpdatePolicy((p) => ({ ...p, maxEthPerAction: tiers[nextIdx] }));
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

  const handlePayDiscovered = async () => {
    if (!discoveredCard) return;
    setA2aPaying(true);
    setLookupErr(null);
    try {
      await onA2APay(discoveredCard.ensName, discoveredCard.barycenter.currentVeiledVault);
    } catch (err) {
      setLookupErr(err instanceof Error ? err.message : "A2A payment failed");
    } finally {
      setA2aPaying(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Fleet Header & Policy Guardrails */}
      <section className="zetta-card rounded-lg p-6 flex flex-wrap items-center justify-between gap-4 border-[#141619]">
        <div>
          <div className="text-[11px] font-mono font-semibold uppercase tracking-[0.14em] text-[#8F1D1D] mb-1">
            Autonomous Operations Desk
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="font-display text-2xl font-black text-[#141619]">Active Agents Monitor</h2>
            <span className="px-3 py-1 rounded bg-[#E8F0FA] border border-[#1D4E89]/35 text-xs font-bold text-[#1D4E89] flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-[#1D4E89] animate-pulse" />
              {activeCount} Running
            </span>
          </div>
          <p className="text-sm text-[#5A564E] mt-1">
            Monitor autonomous agents protecting &amp; trading for{" "}
            <span className="font-mono font-semibold text-[#141619]">{fullEnsName || `Vault #${activeVaultIndex}`}</span>
            . Every autonomous action rotates your vault to a fresh nonce-0 key.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={cycleMaxSpend}
            className="px-3.5 py-2 rounded bg-[#F6EDD9] hover:bg-[#EBE4D6] border border-[#B7852B]/45 text-xs font-mono font-bold text-[#9A6B19] transition"
            title="Click to adjust autonomous spend cap"
          >
            Spend Cap: {policy.maxEthPerAction} ETH ↻
          </button>
          <button
            type="button"
            onClick={onOpenAlcorChat}
            className="px-4 py-2 rounded bg-[#141619] hover:bg-[#2E3238] text-[#F4EFE6] text-xs font-bold flex items-center gap-1.5 transition"
          >
            <Sparkles className="w-4 h-4 text-[#E5C17B]" />
            Chat with Alcor
          </button>
        </div>
      </section>

      {/* 3 LIVE AUTONOMOUS AGENT CARDS */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* AGENT 1: QUANTUM RESCUE SENTINEL */}
        <div className="zetta-card rounded-lg p-6 flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <div className="flex items-start justify-between gap-2 pb-3 border-b border-[#D9D0BE]">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded bg-[#F9ECEC] border border-[#8F1D1D]/30 flex items-center justify-center shrink-0">
                  <Flame className="w-5 h-5 text-[#8F1D1D]" />
                </div>
                <div>
                  <h3 className="font-display text-base font-extrabold text-[#141619]">
                    Quantum Rescue Sentinel
                  </h3>
                  <div className="flex items-center gap-1.5 text-xs mt-0.5">
                    <span
                      className={`w-2 h-2 rounded-full ${
                        policy.autoRescueSentinel ? "bg-[#1D4E89] animate-pulse" : "bg-[#8A8377]"
                      }`}
                    />
                    <span className={policy.autoRescueSentinel ? "text-[#1D4E89] font-semibold" : "text-[#5A564E]"}>
                      {policy.autoRescueSentinel ? "Watching Burned Vaults" : "Paused"}
                    </span>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() =>
                  onUpdatePolicy((p) => ({ ...p, autoRescueSentinel: !p.autoRescueSentinel }))
                }
                className={`px-3 py-1 rounded text-xs font-bold border transition ${
                  policy.autoRescueSentinel
                    ? "bg-[#141619] border-[#141619] text-[#F4EFE6]"
                    : "bg-[#F4EFE6] border-[#C5BCAB] text-[#5A564E]"
                }`}
              >
                {policy.autoRescueSentinel ? "ON" : "OFF"}
              </button>
            </div>

            <p className="text-sm text-[#2E3238] leading-relaxed">
              Continuously scans old burned keys. If funds ever land on an exposed address, it
              autonomously fires an EIP-7702 rescue sweep into Vault #{activeVaultIndex}.
            </p>

            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className="p-3 rounded bg-[#F4EFE6] border border-[#D9D0BE]">
                <div className="text-[#5A564E]">Burned Watched</div>
                <div className="text-base font-bold font-mono text-[#141619] mt-0.5">
                  {activeVaultIndex}
                </div>
              </div>
              <div className="p-3 rounded bg-[#F4EFE6] border border-[#D9D0BE]">
                <div className="text-[#5A564E]">Auto Rescues</div>
                <div className="text-base font-bold font-mono text-[#1D4E89] mt-0.5">
                  {rescuesCompleted}
                </div>
              </div>
            </div>
          </div>

          <div className="space-y-2 pt-3 border-t border-[#D9D0BE]">
            <button
              type="button"
              disabled={activeVaultIndex === 0 || simulatingMistake || rescuingIndex !== null}
              onClick={onSimulateMistake}
              className="w-full py-2.5 px-3 rounded bg-[#F9ECEC] hover:bg-[#8F1D1D] hover:text-[#F4EFE6] disabled:opacity-40 border border-[#8F1D1D]/40 text-[#8F1D1D] font-bold text-xs flex items-center justify-center gap-2 transition"
            >
              {simulatingMistake ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0" />
              )}
              <span>
                {activeVaultIndex === 0
                  ? "Make 1 Tx First to Unlock Demo"
                  : simulatingMistake
                    ? "Dropping 0.005 ETH on Vault #0…"
                    : "Demo: Drop 0.005 ETH on Vault #0"}
              </span>
            </button>

            {exposedBurnedVaults.map((v) => (
              <button
                key={v.index}
                type="button"
                disabled={rescuingIndex !== null}
                onClick={() => onManualRescue(v)}
                className="w-full py-2.5 px-3 rounded bg-[#141619] hover:bg-[#2E3238] text-[#F4EFE6] font-bold text-xs flex items-center justify-center gap-2"
              >
                {rescuingIndex === v.index ? (
                  <Loader2 className="w-4 h-4 animate-spin text-[#E5C17B]" />
                ) : (
                  <ShieldCheck className="w-4 h-4 text-[#E5C17B]" />
                )}
                Rescue {Number(formatEther(v.ethBalance)).toFixed(4)} ETH (Vault #{v.index})
              </button>
            ))}
          </div>
        </div>

        {/* AGENT 2: UNISWAP V3 LP RANGE WATCHDOG */}
        <div className="zetta-card rounded-lg p-6 flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <div className="flex items-start justify-between gap-2 pb-3 border-b border-[#D9D0BE]">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded bg-[#E8F0FA] border border-[#1D4E89]/30 flex items-center justify-center shrink-0">
                  <Activity className="w-5 h-5 text-[#1D4E89]" />
                </div>
                <div>
                  <h3 className="font-display text-base font-extrabold text-[#141619]">
                    Uniswap LP Watchdog
                  </h3>
                  <div className="flex items-center gap-1.5 text-xs mt-0.5">
                    <span
                      className={`w-2 h-2 rounded-full ${
                        policy.lpRangeWatchdog ? "bg-[#1D4E89] animate-pulse" : "bg-[#8A8377]"
                      }`}
                    />
                    <span className={policy.lpRangeWatchdog ? "text-[#1D4E89] font-semibold" : "text-[#5A564E]"}>
                      {policy.lpRangeWatchdog ? `Monitoring ${positions.length} LP NFT(s)` : "Paused"}
                    </span>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() =>
                  onUpdatePolicy((p) => ({ ...p, lpRangeWatchdog: !p.lpRangeWatchdog }))
                }
                className={`px-3 py-1 rounded text-xs font-bold border transition ${
                  policy.lpRangeWatchdog
                    ? "bg-[#141619] border-[#141619] text-[#F4EFE6]"
                    : "bg-[#F4EFE6] border-[#C5BCAB] text-[#5A564E]"
                }`}
              >
                {policy.lpRangeWatchdog ? "ON" : "OFF"}
              </button>
            </div>

            <p className="text-sm text-[#2E3238] leading-relaxed">
              Polls live Sepolia Uniswap V3 <span className="font-mono font-semibold text-[#141619]">slot0().tick</span>{" "}
              and tracks range safety across every vault rotation.
            </p>

            {lpHealth.length === 0 ? (
              <div className="p-4 rounded bg-[#F4EFE6] border border-dashed border-[#B5AB98] text-xs text-[#5A564E] leading-relaxed">
                No active LP positions yet. Ask Alcor to &ldquo;Zap 0.01 ETH into WETH/UNI LP&rdquo;
                or click Add LP in Wallet.
              </div>
            ) : (
              <div className="space-y-2.5">
                {lpHealth.map((h) => (
                  <div
                    key={h.tokenId}
                    className="p-3.5 rounded bg-[#F4EFE6] border border-[#C5BCAB] space-y-2"
                  >
                    <div className="flex items-center justify-between text-xs font-bold">
                      <span className="text-[#141619]">
                        {h.pair} (#{h.tokenId})
                      </span>
                      <span
                        className={
                          h.status === "healthy"
                            ? "text-[#1D4E89]"
                            : h.status === "drifting"
                              ? "text-[#9A6B19]"
                              : "text-[#8F1D1D]"
                        }
                      >
                        {h.status === "healthy"
                          ? `In Range · ${h.marginPercent}%`
                          : h.status === "drifting"
                            ? `Near Edge · ${h.marginPercent}%`
                            : "Out of Range"}
                      </span>
                    </div>
                    <div className="w-full h-1.5 rounded-full bg-[#D9D0BE] overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          h.status === "healthy"
                            ? "bg-[#1D4E89]"
                            : h.status === "drifting"
                              ? "bg-[#B7852B]"
                              : "bg-[#8F1D1D]"
                        }`}
                        style={{ width: `${Math.max(8, Math.min(100, h.marginPercent * 2))}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="pt-3 border-t border-[#D9D0BE] text-xs text-[#5A564E] italic">
            LP NFTs automatically migrate on every wallet &amp; agent transaction.
          </div>
        </div>

        {/* AGENT 3: AUTONOMOUS UNISWAP MICRO-DCA AGENT */}
        <div className="zetta-card rounded-lg p-6 flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <div className="flex items-start justify-between gap-2 pb-3 border-b border-[#D9D0BE]">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded bg-[#F6EDD9] border border-[#B7852B]/40 flex items-center justify-center shrink-0">
                  <Repeat className="w-5 h-5 text-[#9A6B19]" />
                </div>
                <div>
                  <h3 className="font-display text-base font-extrabold text-[#141619]">
                    Uniswap Micro-DCA Bot
                  </h3>
                  <div className="flex items-center gap-1.5 text-xs mt-0.5">
                    <span
                      className={`w-2 h-2 rounded-full ${
                        dcaState.enabled ? "bg-[#9A6B19] animate-pulse" : "bg-[#8A8377]"
                      }`}
                    />
                    <span className={dcaState.enabled ? "text-[#9A6B19] font-semibold" : "text-[#5A564E]"}>
                      {dcaState.runningNow
                        ? "Executing Autonomous Swap…"
                        : dcaState.enabled
                          ? `Next buy in ${dcaState.countdownSeconds}s`
                          : "Ready (Paused)"}
                    </span>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={onToggleDca}
                className={`px-3 py-1 rounded text-xs font-bold flex items-center gap-1 border transition ${
                  dcaState.enabled
                    ? "bg-[#141619] border-[#141619] text-[#F4EFE6]"
                    : "bg-[#F4EFE6] hover:bg-[#EBE4D6] text-[#141619] border-[#141619]/30"
                }`}
              >
                {dcaState.enabled ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                {dcaState.enabled ? "Pause" : "Start"}
              </button>
            </div>

            <p className="text-sm text-[#2E3238] leading-relaxed">
              Autonomously accumulates tokens on Uniswap V3 every {dcaState.intervalSeconds}s
              ({dcaState.ethPerTrade} ETH/buy) while keeping your vault at{" "}
              <span className="font-mono font-semibold text-[#141619]">nonce 0</span> after every trade.
            </p>

            <div className="flex items-center justify-between gap-2 p-3 rounded bg-[#F4EFE6] border border-[#D9D0BE] text-xs">
              <span className="text-[#5A564E] font-medium">Target Coin</span>
              <div className="inline-flex gap-1">
                {(["UNI", "USDC", "LINK"] as const).map((sym) => (
                  <button
                    key={sym}
                    type="button"
                    onClick={() => onChangeDcaTarget(sym)}
                    className={`px-2.5 py-1 rounded font-mono font-bold transition ${
                      dcaState.targetSymbol === sym
                        ? "bg-[#141619] text-[#F4EFE6]"
                        : "bg-[#FFFCF6] border border-[#C5BCAB] text-[#2E3238] hover:border-[#141619]"
                    }`}
                  >
                    {sym}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between text-xs font-mono text-[#5A564E] px-1">
              <span>Completed trades: {dcaState.runsCompleted}/{dcaState.maxRuns}</span>
              <span>{dcaState.ethPerTrade} ETH / trade</span>
            </div>
          </div>

          <div className="pt-3 border-t border-[#D9D0BE]">
            <button
              type="button"
              disabled={dcaState.runningNow}
              onClick={onRunDcaNow}
              className="w-full py-2.5 px-3 rounded bg-[#141619] hover:bg-[#2E3238] disabled:opacity-40 text-[#F4EFE6] font-bold text-xs flex items-center justify-center gap-2 transition"
            >
              {dcaState.runningNow ? (
                <Loader2 className="w-4 h-4 animate-spin text-[#E5C17B]" />
              ) : (
                <Zap className="w-4 h-4 text-[#E5C17B]" />
              )}
              {dcaState.runningNow
                ? "Running Autonomous Trade…"
                : `Run 1 Autonomous Buy (${dcaState.ethPerTrade} ETH → ${dcaState.targetSymbol})`}
            </button>
          </div>
        </div>
      </section>

      {/* BOTTOM 2-COLUMN: LIVE ACTIVITY FEED + A2A / MCP PASSPORT */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Live Agent Execution Feed */}
        <div className="lg:col-span-7 zetta-card rounded-lg p-6 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-[#D9D0BE]">
            <h3 className="font-display text-xl font-extrabold text-[#141619]">
              Live Autonomous Activity Log
            </h3>
            <span className="text-xs font-mono font-semibold text-[#5A564E]">{feed.length} events</span>
          </div>

          <div className="space-y-2.5 max-h-80 overflow-y-auto pr-1">
            {feed.map((item) => (
              <div
                key={item.id}
                className="p-4 rounded bg-[#F4EFE6] border border-[#D9D0BE] space-y-1.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded bg-[#EBE4D6] border border-[#C5BCAB] font-mono font-semibold text-[#141619]">
                      {item.agentName}
                    </span>
                    <span
                      className={
                        item.level === "success"
                          ? "font-bold text-[#1D4E89]"
                          : item.level === "alert"
                            ? "font-bold text-[#8F1D1D]"
                            : "font-bold text-[#141619]"
                      }
                    >
                      {item.title}
                    </span>
                  </div>
                  <span className="font-mono text-[#5A564E]">{item.timestamp}</span>
                </div>
                <p className="text-xs text-[#2E3238] leading-relaxed">{item.detail}</p>
                {item.txHash && (
                  <a
                    href={`${ETHERSCAN_SEPOLIA}/tx/${item.txHash}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-mono font-bold text-[#8F1D1D] hover:underline"
                  >
                    View On-Chain EIP-7702 Proof <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* ENSv2 A2A Passport & MCP Discovery */}
        <div className="lg:col-span-5 zetta-card rounded-lg p-6 space-y-4">
          <div className="pb-3 border-b border-[#D9D0BE]">
            <h3 className="font-display text-xl font-extrabold text-[#141619] flex items-center gap-2">
              <Compass className="w-5 h-5 text-[#1D4E89]" />
              ENSv2 A2A &amp; MCP Passport
            </h3>
            <p className="text-xs text-[#5A564E] mt-1">
              External AI agents discover &amp; verify your live nonce-0 vault via ENSv2 and MCP.
            </p>
          </div>

          <div className="space-y-2">
            <div className="p-3 rounded bg-[#F4EFE6] border border-[#C5BCAB] flex items-center justify-between gap-2 text-xs font-mono">
              <a href={myCardUrl} target="_blank" rel="noreferrer" className="text-[#9A6B19] font-semibold hover:underline truncate">
                GET /api/agent/{ensLabel || "demoagent"}/card
              </a>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(myCardUrl);
                  setCopiedEndpoint("card");
                  setTimeout(() => setCopiedEndpoint(null), 1500);
                }}
                className="p-1 text-[#5A564E] hover:text-[#141619] shrink-0"
              >
                {copiedEndpoint === "card" ? <Check className="w-4 h-4 text-[#1D4E89]" /> : <Copy className="w-4 h-4" />}
              </button>
            </div>
            <div className="p-3 rounded bg-[#F4EFE6] border border-[#C5BCAB] flex items-center justify-between gap-2 text-xs font-mono">
              <a href={mcpUrl} target="_blank" rel="noreferrer" className="text-[#1D4E89] font-semibold hover:underline truncate">
                POST /api/mcp (4 Sepolia MCP tools)
              </a>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(mcpUrl);
                  setCopiedEndpoint("mcp");
                  setTimeout(() => setCopiedEndpoint(null), 1500);
                }}
                className="p-1 text-[#5A564E] hover:text-[#141619] shrink-0"
              >
                {copiedEndpoint === "mcp" ? <Check className="w-4 h-4 text-[#1D4E89]" /> : <Copy className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <form onSubmit={handleDiscoverAgent} className="flex gap-2">
            <div className="relative flex-1 flex items-center">
              <input
                type="text"
                value={lookupInput}
                onChange={(e) => setLookupInput(e.target.value)}
                placeholder="demoagent"
                className="w-full rounded bg-[#F4EFE6] border border-[#C5BCAB] focus:border-[#141619] focus:bg-[#FFFCF6] outline-none pl-3.5 pr-24 py-2.5 text-sm font-mono text-[#141619]"
              />
              <span className="absolute right-3 text-xs font-mono font-semibold text-[#1D4E89]">.zetta.eth</span>
            </div>
            <button
              type="submit"
              disabled={lookingUp}
              className="px-4 py-2.5 rounded bg-[#141619] hover:bg-[#2E3238] text-[#F4EFE6] font-bold text-xs shrink-0 transition"
            >
              {lookingUp ? <Loader2 className="w-4 h-4 animate-spin text-[#E5C17B]" /> : "Discover"}
            </button>
          </form>

          {lookupErr && (
            <div className="p-3 rounded bg-[#F9ECEC] border border-[#8F1D1D]/45 text-xs font-medium text-[#8F1D1D]">
              {lookupErr}
            </div>
          )}

          {discoveredCard && (
            <div className="p-4 rounded bg-[#F4EFE6] border border-[#141619]/30 space-y-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono font-bold text-[#141619] text-sm">
                  {discoveredCard.ensName}
                </span>
                <span className="px-2.5 py-0.5 rounded bg-[#E8F0FA] border border-[#1D4E89]/30 text-[#1D4E89] font-bold">
                  {discoveredCard.quantumAttestation.status}
                </span>
              </div>
              <div className="font-mono text-[#2E3238] space-y-1">
                <div>
                  Vault #{discoveredCard.barycenter.vaultIndex}:{" "}
                  {discoveredCard.barycenter.currentVeiledVault.slice(0, 10)}…
                  {discoveredCard.barycenter.currentVeiledVault.slice(-6)}
                </div>
                <div className="text-[#5A564E]">
                  Nonce {discoveredCard.quantumAttestation.onChainNonce} · ETH{" "}
                  {Number(discoveredCard.portfolioSnapshot.ethBalance).toFixed(4)} · LP NFTs{" "}
                  {discoveredCard.portfolioSnapshot.uniswapV3Positions.length}
                </div>
              </div>
              <button
                type="button"
                disabled={a2aPaying}
                onClick={handlePayDiscovered}
                className="w-full py-2.5 rounded bg-[#141619] hover:bg-[#2E3238] text-[#F4EFE6] font-bold text-xs flex items-center justify-center gap-1.5 transition disabled:opacity-40"
              >
                {a2aPaying ? <Loader2 className="w-3.5 h-3.5 animate-spin text-[#E5C17B]" /> : <Send className="w-3.5 h-3.5 text-[#E5C17B]" />}
                {a2aPaying ? "Sending A2A Payment…" : "A2A Pay 0.002 ETH & Rotate"}
              </button>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
