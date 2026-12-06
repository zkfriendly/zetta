"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { isAddress, type Address } from "viem";
import {
  ArrowUpRight,
  Check,
  Coins,
  Copy,
  Download,
  Droplets,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Layers,
  Loader2,
  LogOut,
  Orbit,
  Plus,
  RefreshCw,
  Repeat,
  Sparkles,
  X,
} from "lucide-react";
import { ETHERSCAN_SEPOLIA, UNISWAP_SEPOLIA, type TokenConfig } from "@/lib/config";
import {
  discoverCoins,
  discoverUniswapPositions,
  getAllSweepTokenAddresses,
  loadCustomTokenMetadata,
  type DiscoveredCoin,
  type DiscoveredUniswapPosition,
} from "@/lib/discovery";
import { signAtomicBurnAndRotate } from "@/lib/eip7702";
import { formatFullEnsName, resolveEnsViaUniversalResolver } from "@/lib/ens";
import {
  createSepoliaClient,
  deriveVaultAddress,
  inspectVaultChain,
  type VaultSecurityProof,
} from "@/lib/hdWallet";
import { type EvmCall } from "@/lib/uniswap";
import { AgentCompanionPanel } from "./AgentCompanionPanel";
import { ZettaMark } from "./BinaryStarDiagram";
import { MintPositionModal } from "./MintPositionModal";
import { type RotationAuditEntry, type WalletSession } from "./OnboardingFlow";
import { QuantumXRayPanel } from "./QuantumXRayPanel";
import { ReceiveModal } from "./ReceiveModal";
import { SendModal } from "./SendModal";
import { SwapModal } from "./SwapModal";

interface WalletDashboardProps {
  session: WalletSession;
  onUpdateSession: (next: WalletSession) => void;
  onSignOut: () => void;
}

export function WalletDashboard({
  session,
  onUpdateSession,
  onSignOut,
}: WalletDashboardProps) {
  const [coins, setCoins] = useState<DiscoveredCoin[]>([]);
  const [positions, setPositions] = useState<DiscoveredUniswapPosition[]>([]);
  const [customTokens, setCustomTokens] = useState<TokenConfig[]>([]);
  const [vaultChain, setVaultChain] = useState<VaultSecurityProof[]>([]);
  const [ensResolvedAddr, setEnsResolvedAddr] = useState<Address | null>(null);
  const [ensVaultIndexText, setEnsVaultIndexText] = useState<string | undefined>(undefined);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [rotatingNow, setRotatingNow] = useState(false);

  const [activeTab, setActiveTab] = useState<"coins" | "positions">("coins");
  const [showZeroBalances, setShowZeroBalances] = useState(true);
  const [showXRay, setShowXRay] = useState(true);
  const [showSeedModal, setShowSeedModal] = useState(false);

  const [modal, setModal] = useState<"send" | "receive" | "swap" | "mint" | null>(null);
  const [copiedEns, setCopiedEns] = useState(false);
  const [customTokenInput, setCustomTokenInput] = useState("");
  const [addingToken, setAddingToken] = useState(false);
  const [addTokenErr, setAddTokenErr] = useState<string | null>(null);
  const [toast, setToast] = useState<{
    title: string;
    detail: string;
    txHash?: string;
    type: "success" | "error";
  } | null>(null);
  const minBlockRef = useRef<bigint>(0n);

  const fullEnsName = useMemo(
    () => (session.ensLabel ? formatFullEnsName(session.ensLabel) : ""),
    [session.ensLabel]
  );

  const activeVaultAddress = useMemo(
    () => deriveVaultAddress(session.mnemonic, session.vaultIndex),
    [session.mnemonic, session.vaultIndex]
  );

  const nextVaultAddress = useMemo(
    () => deriveVaultAddress(session.mnemonic, session.vaultIndex + 1),
    [session.mnemonic, session.vaultIndex]
  );

  const refreshState = useCallback(
    async (silent = false) => {
      if (!silent) setRefreshing(true);
      try {
        if (minBlockRef.current > 0n) {
          const client = createSepoliaClient();
          for (let attempt = 0; attempt < 6; attempt++) {
            const latest = await client.getBlockNumber().catch(() => 0n);
            if (latest >= minBlockRef.current) break;
            await new Promise((r) => setTimeout(r, 1200));
          }
        }

        const [discoveredCoins, discoveredPositions, chainProofs, ensRes] = await Promise.all([
          discoverCoins(activeVaultAddress, customTokens),
          discoverUniswapPositions(activeVaultAddress, customTokens),
          inspectVaultChain(session.mnemonic, session.vaultIndex),
          fullEnsName
            ? resolveEnsViaUniversalResolver(fullEnsName)
            : Promise.resolve({ address: null, resolver: null, vaultIndexText: undefined }),
        ]);

        if (
          fullEnsName &&
          minBlockRef.current > 0n &&
          ensRes.address &&
          ensRes.address.toLowerCase() !== activeVaultAddress.toLowerCase()
        ) {
          setTimeout(() => refreshState(true), 1800);
          return;
        }

        setCoins(discoveredCoins);
        setPositions(discoveredPositions);
        setVaultChain(chainProofs);
        setEnsResolvedAddr(ensRes.address);
        setEnsVaultIndexText(ensRes.vaultIndexText);
      } catch (err) {
        console.error("Failed to refresh wallet state:", err);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [activeVaultAddress, customTokens, fullEnsName, session.mnemonic, session.vaultIndex]
  );

  useEffect(() => {
    refreshState(false);
    const interval = setInterval(() => refreshState(true), 20_000);
    return () => clearInterval(interval);
  }, [refreshState]);

  const totalUsdValue = useMemo(
    () => coins.reduce((acc, c) => acc + c.usdValue, 0),
    [coins]
  );

  const ethBalance = useMemo(
    () => coins.find((c) => c.token.isNative)?.balance ?? 0n,
    [coins]
  );

  const activeProof = vaultChain.find((v) => v.index === session.vaultIndex);

  const executeAtomicRotation = async (params: {
    calls: EvmCall[];
    actionTitle: string;
    actionDetail: string;
  }) => {
    const sweepTokens = getAllSweepTokenAddresses(customTokens);
    const uniswapPositionIds = positions.map((p) => p.tokenId);

    const { payload, currentVault, nextVault, nextVaultIndex } = await signAtomicBurnAndRotate({
      mnemonic: session.mnemonic,
      currentVaultIndex: session.vaultIndex,
      calls: params.calls,
      sweepTokens,
      uniswapPositionIds,
      ensLabel: session.ensLabel || undefined,
    });

    const res = await fetch("/api/relay", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    const data = (await res.json()) as {
      txHash?: string;
      blockNumber?: string;
      gasUsed?: string;
      error?: string;
    };

    if (!res.ok || !data.txHash) {
      throw new Error(data.error || "Atomic EIP-7702 rotation failed");
    }

    if (data.blockNumber) {
      minBlockRef.current = BigInt(data.blockNumber);
    }

    const newLog: RotationAuditEntry = {
      id: data.txHash,
      timestamp: Date.now(),
      actionTitle: params.actionTitle,
      actionDetail: params.actionDetail,
      fromIndex: session.vaultIndex,
      toIndex: nextVaultIndex,
      burnedAddress: currentVault,
      nextAddress: nextVault,
      txHash: data.txHash,
      gasUsed: data.gasUsed,
    };

    onUpdateSession({
      ...session,
      vaultIndex: nextVaultIndex,
      rotationLogs: [newLog, ...session.rotationLogs],
    });

    setToast({
      type: "success",
      title: `${params.actionTitle} Confirmed`,
      detail: `Eclipsed Vault #${session.vaultIndex} → ignited veiled Vault #${nextVaultIndex} (0 wei left on burned star)`,
      txHash: data.txHash,
    });

    setTimeout(() => refreshState(true), 2500);
    setTimeout(() => refreshState(true), 6000);
  };

  const handleManualRotate = async () => {
    setRotatingNow(true);
    setToast(null);
    try {
      await executeAtomicRotation({
        calls: [],
        actionTitle: "Manual Orbital Eclipse Rotation",
        actionDetail: `Swept all ETH, ERC-20 coins & ${positions.length} Uniswap LP NFT(s) to Vault #${session.vaultIndex + 1}`,
      });
    } catch (err) {
      setToast({
        type: "error",
        title: "Rotation Failed",
        detail: err instanceof Error ? err.message : "Could not rotate vault",
      });
    } finally {
      setRotatingNow(false);
    }
  };

  const handleAddCustomToken = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddTokenErr(null);
    const addr = customTokenInput.trim();
    if (!isAddress(addr)) {
      setAddTokenErr("Enter a valid Sepolia ERC-20 contract address.");
      return;
    }
    try {
      setAddingToken(true);
      const meta = await loadCustomTokenMetadata(addr as Address);
      setCustomTokens((prev) =>
        prev.some((t) => t.address.toLowerCase() === meta.address.toLowerCase())
          ? prev
          : [...prev, meta]
      );
      setCustomTokenInput("");
    } catch {
      setAddTokenErr("Could not read ERC-20 metadata at that address.");
    } finally {
      setAddingToken(false);
    }
  };

  const displayedCoins = useMemo(
    () => (showZeroBalances ? coins : coins.filter((c) => c.balance > 0n || c.token.isNative)),
    [coins, showZeroBalances]
  );

  return (
    <div className="min-h-screen pb-16">
      {/* Top Astronomical Observatory Bar */}
      <header className="sticky top-0 z-30 border-b hairline-divider bg-[#06060B]/85 backdrop-blur-xl">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          {/* Left: Zetta Emblem + ENSv2 Barycenter */}
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="flex items-center gap-2.5 shrink-0">
              <ZettaMark size={34} />
              <span className="font-serif text-2xl font-semibold tracking-tight text-[#FFF6E3] hidden sm:inline">
                Zetta
              </span>
            </div>

            {fullEnsName && (
              <button
                onClick={() => {
                  navigator.clipboard.writeText(fullEnsName);
                  setCopiedEns(true);
                  setTimeout(() => setCopiedEns(false), 1600);
                }}
                className="flex items-center gap-2 px-3 py-1.5 rounded-md bg-[#E8B968]/[0.08] hover:bg-[#E8B968]/[0.14] border border-[#E8B968]/30 text-xs sm:text-sm font-mono text-[#FFF6E3] transition truncate max-w-[200px] sm:max-w-none"
                title="Copy fixed ENSv2 barycenter coordinate"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-[#B8D5FF] shadow-[0_0_8px_#7EB2FF] shrink-0" />
                <span className="truncate">{fullEnsName}</span>
                {copiedEns ? (
                  <Check className="w-3.5 h-3.5 text-[#E8B968] shrink-0" />
                ) : (
                  <Copy className="w-3.5 h-3.5 text-[#B8AE9A] shrink-0" />
                )}
              </button>
            )}
          </div>

          {/* Right: Shield Status + Telemetry Toggle */}
          <div className="flex items-center gap-2 shrink-0">
            <div
              className={`hidden md:flex items-center gap-1.5 px-3 py-1.5 rounded-md text-[11px] font-mono uppercase tracking-[0.1em] border ${
                activeProof?.isQuantumSafe ?? true
                  ? "bg-[#7EB2FF]/10 text-[#B8D5FF] border-[#7EB2FF]/30"
                  : "bg-[#D9664C]/12 text-[#EB8A72] border-[#D9664C]/35"
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>
                {activeProof?.isQuantumSafe ?? true ? "Quantum Shield Active" : "Star Exposed"}
              </span>
            </div>

            <button
              onClick={() => setShowXRay((v) => !v)}
              className={`px-3 py-1.5 rounded-md text-xs font-mono border transition flex items-center gap-1.5 ${
                showXRay
                  ? "bg-[#E8B968]/15 text-[#FFF6E3] border-[#E8B968]/40"
                  : "bg-[#0D0D18] text-[#9A9387] border-[#E8B968]/18 hover:text-[#FFF6E3]"
              }`}
              title="Toggle Binary Orbit Telemetry X-Ray"
            >
              {showXRay ? <Eye className="w-3.5 h-3.5 text-[#E8B968]" /> : <EyeOff className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">Orbit X-Ray</span>
            </button>

            <button
              onClick={() => setShowSeedModal(true)}
              className="p-2 rounded-md bg-[#0D0D18] hover:bg-[#161628] border border-[#E8B968]/18 text-[#B8AE9A] hover:text-[#FFF6E3] transition"
              title="Master Seed Constellation"
            >
              <KeyRound className="w-4 h-4" />
            </button>

            <button
              onClick={onSignOut}
              className="p-2 rounded-md bg-[#0D0D18] hover:bg-[#D9664C]/15 border border-[#E8B968]/18 hover:border-[#D9664C]/40 text-[#B8AE9A] hover:text-[#EB8A72] transition"
              title="Lock / Switch Wallet"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 pt-6">
        {/* Rotation Confirmation Toast */}
        {toast && (
          <div
            className={`mb-5 p-4 rounded-lg border flex items-start justify-between gap-3 ${
              toast.type === "success"
                ? "bg-[#7EB2FF]/[0.09] border-[#7EB2FF]/35 text-[#E5F0FF]"
                : "bg-[#D9664C]/[0.12] border-[#D9664C]/40 text-[#F4B4A4]"
            }`}
          >
            <div className="space-y-0.5 text-sm">
              <div className="font-semibold flex items-center gap-2 text-[#FFF6E3]">
                <Orbit className="w-4 h-4 text-[#E8B968] shrink-0" />
                {toast.title}
              </div>
              <div className="text-xs text-[#C7C0B2]">{toast.detail}</div>
              {toast.txHash && (
                <a
                  href={`${ETHERSCAN_SEPOLIA}/tx/${toast.txHash}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-mono text-[#E8B968] hover:text-[#FFF6E3] mt-1 transition"
                >
                  Inspect 1-Tx Atomic EIP-7702 Proof on Etherscan{" "}
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
            <button
              onClick={() => setToast(null)}
              className="p-1 rounded text-[#9A9387] hover:text-[#FFF6E3]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        <div
          className={`grid gap-6 items-start ${
            showXRay ? "grid-cols-1 lg:grid-cols-12" : "grid-cols-1 max-w-2xl mx-auto"
          }`}
        >
          {/* LEFT COLUMN: Seamless Editorial Celestial Wallet */}
          <div className={showXRay ? "lg:col-span-7 space-y-5" : "space-y-5"}>
            {/* Hero Portfolio Plate */}
            <section className="star-plate reticle-corners rounded-xl p-6 sm:p-7 relative overflow-hidden">
              {/* Subtle celestial meridian arcs in background */}
              <svg
                className="pointer-events-none absolute -right-14 -top-16 w-64 h-64 opacity-20"
                viewBox="0 0 200 200"
                fill="none"
              >
                <circle cx="100" cy="100" r="88" stroke="#E8B968" strokeWidth="0.7" />
                <circle
                  cx="100"
                  cy="100"
                  r="60"
                  stroke="#7EB2FF"
                  strokeWidth="0.7"
                  strokeDasharray="3 4"
                />
                <ellipse
                  cx="100"
                  cy="100"
                  rx="90"
                  ry="32"
                  transform="rotate(-24 100 100)"
                  stroke="#E8B968"
                  strokeWidth="0.7"
                />
              </svg>

              <div className="flex items-start justify-between gap-3 mb-7 relative">
                <div>
                  <div className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.2em] text-[#B8AE9A] mb-2">
                    <span>Total Vault Mass</span>
                    <span className="px-2 py-0.5 rounded-sm bg-[#E8B968]/10 border border-[#E8B968]/20 text-[#E8B968]">
                      Sepolia
                    </span>
                  </div>

                  <div className="font-serif text-5xl sm:text-6xl font-semibold tracking-tight text-[#FFF6E3] leading-none">
                    {loading ? (
                      <span className="text-[#5A554E]">…</span>
                    ) : (
                      `$${totalUsdValue.toLocaleString("en-US", {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}`
                    )}
                  </div>

                  <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono">
                    <span className="text-[#B8D5FF] flex items-center gap-1.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#B8D5FF] shadow-[0_0_6px_#7EB2FF]" />
                      {fullEnsName || `Vault #${session.vaultIndex}`}
                    </span>
                    <span className="text-[#5A554E]">·</span>
                    <span className="text-[#9A9387]">
                      Vault #{session.vaultIndex} ({session.vaultIndex} orbital rotation
                      {session.vaultIndex === 1 ? "" : "s"})
                    </span>
                  </div>
                </div>

                <button
                  onClick={() => refreshState(false)}
                  disabled={refreshing}
                  className="p-2.5 rounded-md bg-[#0A0A14] hover:bg-[#141426] border border-[#E8B968]/22 text-[#E8B968] transition"
                  title="Refresh live Sepolia balances & Uniswap V3 positions"
                >
                  <RefreshCw className={`w-4 h-4 ${refreshing ? "animate-spin" : ""}`} />
                </button>
              </div>

              {/* 4 Tactile Primary Actions */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 relative">
                <button
                  onClick={() => setModal("send")}
                  className="group flex flex-col items-center justify-center gap-1.5 py-3.5 rounded-lg bg-[#E8B968]/14 hover:bg-[#E8B968]/22 border border-[#E8B968]/35 text-[#FFF6E3] transition"
                >
                  <ArrowUpRight className="w-4 h-4 text-[#E8B968] group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" />
                  <span className="text-xs font-mono uppercase tracking-[0.12em]">Send</span>
                </button>
                <button
                  onClick={() => setModal("receive")}
                  className="group flex flex-col items-center justify-center gap-1.5 py-3.5 rounded-lg bg-[#7EB2FF]/12 hover:bg-[#7EB2FF]/20 border border-[#7EB2FF]/32 text-[#E5F0FF] transition"
                >
                  <Download className="w-4 h-4 text-[#B8D5FF] group-hover:translate-y-0.5 transition-transform" />
                  <span className="text-xs font-mono uppercase tracking-[0.12em]">Receive</span>
                </button>
                <button
                  onClick={() => setModal("swap")}
                  className="group flex flex-col items-center justify-center gap-1.5 py-3.5 rounded-lg bg-[#161528] hover:bg-[#1F1D38] border border-[#E8B968]/22 hover:border-[#E8B968]/45 text-[#F6DFB0] transition"
                >
                  <Repeat className="w-4 h-4 text-[#E8B968] group-hover:rotate-180 transition-transform duration-300" />
                  <span className="text-xs font-mono uppercase tracking-[0.12em]">Swap</span>
                </button>
                <button
                  onClick={() => setModal("mint")}
                  className="group flex flex-col items-center justify-center gap-1.5 py-3.5 rounded-lg bg-[#12182C] hover:bg-[#192340] border border-[#7EB2FF]/25 hover:border-[#7EB2FF]/50 text-[#B8D5FF] transition"
                >
                  <Droplets className="w-4 h-4 text-[#7EB2FF]" />
                  <span className="text-xs font-mono uppercase tracking-[0.12em]">Add LP</span>
                </button>
              </div>

              {/* Manual Eclipse Rotation Strip */}
              <div className="mt-5 pt-4 border-t hairline-divider flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-[#9A9387] font-serif italic text-sm">
                  Every outgoing tx eclipses the spent key to 0 wei &amp; rotates your twin atomically.
                </span>
                <button
                  onClick={handleManualRotate}
                  disabled={rotatingNow}
                  className="px-3 py-1.5 rounded-md bg-[#0B0B15] hover:bg-[#E8B968]/15 border border-[#E8B968]/30 text-[#F6DFB0] font-mono text-[11px] uppercase tracking-[0.1em] transition flex items-center gap-1.5 disabled:opacity-50"
                >
                  {rotatingNow ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[#E8B968]" />
                  ) : (
                    <Orbit className="w-3.5 h-3.5 text-[#E8B968]" />
                  )}
                  {rotatingNow ? "Eclipsing…" : "Rotate Orbit Now"}
                </button>
              </div>
            </section>

            {/* Zetta Companion Agent Cockpit (Command Bar + Eclipsing Guard Sentinel + A2A/MCP) */}
            <AgentCompanionPanel
              mnemonic={session.mnemonic}
              ensLabel={session.ensLabel}
              fullEnsName={fullEnsName}
              activeVaultIndex={session.vaultIndex}
              activeVaultAddress={activeVaultAddress}
              nextVaultAddress={nextVaultAddress}
              coins={coins}
              customTokens={customTokens}
              positions={positions}
              vaultChain={vaultChain}
              onExecuteRotation={executeAtomicRotation}
              onRefreshState={() => refreshState(false)}
            />

            {/* Assets & Uniswap Positions Plate */}
            <section className="star-plate rounded-xl p-5 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
                <div className="inline-flex p-1 rounded-lg bg-[#07070F] border border-[#E8B968]/18">
                  <button
                    onClick={() => setActiveTab("coins")}
                    className={`px-3.5 py-2 rounded-md text-xs font-mono uppercase tracking-[0.1em] transition flex items-center gap-2 ${
                      activeTab === "coins"
                        ? "bg-[#E8B968]/16 text-[#FFF6E3] border border-[#E8B968]/30"
                        : "text-[#8E877B] hover:text-[#EDE8DC]"
                    }`}
                  >
                    <Coins className="w-3.5 h-3.5 text-[#E8B968]" />
                    Coins ({coins.filter((c) => c.balance > 0n).length})
                  </button>
                  <button
                    onClick={() => setActiveTab("positions")}
                    className={`px-3.5 py-2 rounded-md text-xs font-mono uppercase tracking-[0.1em] transition flex items-center gap-2 ${
                      activeTab === "positions"
                        ? "bg-[#7EB2FF]/16 text-[#E5F0FF] border border-[#7EB2FF]/30"
                        : "text-[#8E877B] hover:text-[#EDE8DC]"
                    }`}
                  >
                    <Layers className="w-3.5 h-3.5 text-[#7EB2FF]" />
                    Uniswap Positions ({positions.length})
                  </button>
                </div>

                {activeTab === "coins" && (
                  <label className="flex items-center gap-2 text-xs text-[#9A9387] cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={showZeroBalances}
                      onChange={(e) => setShowZeroBalances(e.target.checked)}
                      className="accent-[#E8B968]"
                    />
                    Show all Uniswap coins
                  </label>
                )}
              </div>

              {activeTab === "coins" ? (
                <div className="space-y-2">
                  {loading ? (
                    <div className="py-10 text-center text-xs font-mono text-[#8E877B] flex items-center justify-center gap-2">
                      <Loader2 className="w-4 h-4 animate-spin text-[#E8B968]" /> Surveying Sepolia
                      Uniswap coins…
                    </div>
                  ) : (
                    displayedCoins.map((c) => {
                      const numBal = Number(c.formatted);
                      const displayBal =
                        numBal === 0
                          ? "0"
                          : numBal < 0.0001
                            ? numBal.toExponential(2)
                            : numBal.toLocaleString("en-US", { maximumFractionDigits: 5 });
                      return (
                        <div
                          key={c.token.address}
                          className="flex items-center justify-between p-3.5 rounded-lg bg-[#090913]/85 hover:bg-[#111122] border border-[#E8B968]/10 hover:border-[#E8B968]/25 transition"
                        >
                          <div className="flex items-center gap-3">
                            <div
                              className="w-9 h-9 rounded-full flex items-center justify-center font-mono font-semibold text-[11px] text-[#FFF6E3] shrink-0"
                              style={{
                                background: `radial-gradient(circle at 30% 30%, ${c.token.color}, #0B0B14 85%)`,
                                border: "1px solid rgba(232,185,104,0.28)",
                              }}
                            >
                              {c.token.symbol.slice(0, 4)}
                            </div>
                            <div>
                              <div className="text-sm font-medium text-[#FFF6E3] flex items-center gap-2">
                                {c.token.name}
                                {c.balance > 0n && (
                                  <span className="text-[10px] font-mono uppercase tracking-[0.08em] px-1.5 py-0.5 rounded-sm bg-[#7EB2FF]/12 text-[#B8D5FF] border border-[#7EB2FF]/25">
                                    Veiled
                                  </span>
                                )}
                              </div>
                              <div className="text-xs text-[#8E877B] font-mono">
                                {c.token.symbol}
                                {c.usdPrice > 0
                                  ? ` · $${c.usdPrice.toLocaleString("en-US", { maximumFractionDigits: 2 })}`
                                  : ""}
                              </div>
                            </div>
                          </div>

                          <div className="text-right font-mono">
                            <div
                              className={`text-sm font-medium ${
                                c.balance > 0n ? "text-[#FFF6E3]" : "text-[#5A554E]"
                              }`}
                            >
                              {displayBal} {c.token.symbol}
                            </div>
                            <div className="text-xs text-[#8E877B]">
                              $
                              {c.usdValue.toLocaleString("en-US", {
                                minimumFractionDigits: 2,
                                maximumFractionDigits: 2,
                              })}
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}

                  {/* Track custom token */}
                  <form onSubmit={handleAddCustomToken} className="pt-3 flex gap-2">
                    <input
                      type="text"
                      value={customTokenInput}
                      onChange={(e) => setCustomTokenInput(e.target.value)}
                      placeholder="Track custom Sepolia ERC-20 (0x…)"
                      className="flex-1 rounded-lg bg-[#07070F] border border-[#E8B968]/18 focus:border-[#E8B968] outline-none px-3.5 py-2 text-xs font-mono text-[#FFF6E3] placeholder:text-[#5A554E]"
                    />
                    <button
                      type="submit"
                      disabled={addingToken || !customTokenInput.trim()}
                      className="px-3.5 py-2 rounded-lg bg-[#E8B968]/12 hover:bg-[#E8B968]/20 border border-[#E8B968]/30 text-xs font-mono text-[#FFF6E3] flex items-center gap-1 disabled:opacity-40 transition"
                    >
                      {addingToken ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Plus className="w-3.5 h-3.5 text-[#E8B968]" />
                      )}
                      Track
                    </button>
                  </form>
                  {addTokenErr && <div className="text-xs text-[#EB8A72] px-1">{addTokenErr}</div>}
                </div>
              ) : (
                <div className="space-y-3">
                  {loading ? (
                    <div className="py-10 text-center text-xs font-mono text-[#8E877B] flex items-center justify-center gap-2">
                      <Loader2 className="w-4 h-4 animate-spin text-[#7EB2FF]" /> Scanning Uniswap
                      V3 LP positions…
                    </div>
                  ) : positions.length === 0 ? (
                    <div className="p-8 rounded-lg bg-[#07070F]/75 border border-dashed border-[#E8B968]/22 text-center space-y-3">
                      <div className="w-11 h-11 mx-auto rounded-lg bg-[#7EB2FF]/10 border border-[#7EB2FF]/25 flex items-center justify-center">
                        <Droplets className="w-5 h-5 text-[#B8D5FF]" />
                      </div>
                      <div>
                        <div className="font-serif text-xl font-semibold text-[#FFF6E3]">
                          No Uniswap V3 Positions Yet
                        </div>
                        <p className="text-xs text-[#9A9387] max-w-sm mx-auto mt-1 leading-relaxed">
                          Mint a live Sepolia Uniswap V3 LP NFT in 1 click — it will be
                          automatically discovered here and carried across every future orbital
                          rotation.
                        </p>
                      </div>
                      <button
                        onClick={() => setModal("mint")}
                        className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-gradient-to-r from-[#E8B968] to-[#D9A24B] text-[#090912] font-semibold text-xs hover:brightness-105 transition"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        Mint 1-Click Uniswap V3 LP Position
                      </button>
                    </div>
                  ) : (
                    positions.map((pos) => (
                      <div
                        key={pos.tokenId.toString()}
                        className="p-4 rounded-lg bg-[#0B0C18] border border-[#7EB2FF]/25 space-y-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2.5">
                            <span className="font-serif text-xl font-semibold text-[#FFF6E3]">
                              {pos.token0Symbol} / {pos.token1Symbol}
                            </span>
                            <span className="text-[11px] font-mono px-2 py-0.5 rounded-sm bg-[#E8B968]/12 border border-[#E8B968]/25 text-[#F6DFB0]">
                              {(pos.fee / 10000).toFixed(2)}%
                            </span>
                            <span
                              className={`text-[10px] font-mono uppercase tracking-[0.1em] px-2 py-0.5 rounded-sm flex items-center gap-1.5 border ${
                                pos.inRange
                                  ? "bg-[#7EB2FF]/12 text-[#B8D5FF] border-[#7EB2FF]/35"
                                  : "bg-[#D9664C]/12 text-[#EB8A72] border-[#D9664C]/35"
                              }`}
                            >
                              <span
                                className={`w-1.5 h-1.5 rounded-full ${
                                  pos.inRange ? "bg-[#B8D5FF]" : "bg-[#EB8A72]"
                                }`}
                              />
                              {pos.inRange ? "In Range" : "Out of Range"}
                            </span>
                          </div>

                          <a
                            href={`${ETHERSCAN_SEPOLIA}/nft/${UNISWAP_SEPOLIA.positionManager}/${pos.tokenId.toString()}`}
                            target="_blank"
                            rel="noreferrer"
                            className="text-xs font-mono text-[#E8B968] hover:text-[#FFF6E3] flex items-center gap-1 transition"
                          >
                            NFT #{pos.tokenId.toString()}
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        </div>

                        <div className="grid grid-cols-3 gap-2 text-xs font-mono">
                          <div className="p-2.5 rounded bg-[#07070F] border border-[#E8B968]/12">
                            <div className="text-[9px] text-[#7E786E] tracking-[0.12em]">
                              TICK RANGE
                            </div>
                            <div className="text-[#EDE8DC] mt-0.5">
                              {pos.tickLower} ↔ {pos.tickUpper}
                            </div>
                          </div>
                          <div className="p-2.5 rounded bg-[#07070F] border border-[#E8B968]/12">
                            <div className="text-[9px] text-[#7E786E] tracking-[0.12em]">
                              LIQUIDITY
                            </div>
                            <div className="text-[#EDE8DC] mt-0.5 truncate">
                              {pos.liquidity.toString()}
                            </div>
                          </div>
                          <div className="p-2.5 rounded bg-[#07070F] border border-[#E8B968]/12">
                            <div className="text-[9px] text-[#7E786E] tracking-[0.12em]">
                              PQ MIGRATION
                            </div>
                            <div className="text-[#B8D5FF] mt-0.5">Auto-Sweep ✓</div>
                          </div>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}
            </section>
          </div>

          {/* RIGHT COLUMN: Binary Orbit Telemetry Panel */}
          {showXRay && (
            <div className="lg:col-span-5">
              <QuantumXRayPanel
                fullEnsName={fullEnsName}
                ensResolvedAddress={ensResolvedAddr}
                ensVaultIndexText={ensVaultIndexText}
                activeVaultIndex={session.vaultIndex}
                activeVaultAddress={activeVaultAddress}
                nextVaultAddress={nextVaultAddress}
                vaultChain={vaultChain}
                rotationLogs={session.rotationLogs}
              />
            </div>
          )}
        </div>
      </main>

      {/* Modals */}
      {modal === "send" && (
        <SendModal
          coins={coins}
          fullEnsName={fullEnsName}
          currentVaultIndex={session.vaultIndex}
          nextVaultAddress={nextVaultAddress}
          onClose={() => setModal(null)}
          onExecute={executeAtomicRotation}
        />
      )}
      {modal === "receive" && (
        <ReceiveModal
          fullEnsName={fullEnsName}
          activeVaultAddress={activeVaultAddress}
          activeVaultIndex={session.vaultIndex}
          onClose={() => setModal(null)}
          onRefresh={() => refreshState(false)}
        />
      )}
      {modal === "swap" && (
        <SwapModal
          coins={coins}
          fullEnsName={fullEnsName}
          currentVaultIndex={session.vaultIndex}
          nextVaultAddress={nextVaultAddress}
          onClose={() => setModal(null)}
          onExecute={executeAtomicRotation}
        />
      )}
      {modal === "mint" && (
        <MintPositionModal
          ethBalance={ethBalance}
          fullEnsName={fullEnsName}
          currentVaultAddress={activeVaultAddress}
          currentVaultIndex={session.vaultIndex}
          nextVaultAddress={nextVaultAddress}
          onClose={() => setModal(null)}
          onExecute={executeAtomicRotation}
        />
      )}

      {/* Seed Backup Modal */}
      {showSeedModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
          <div className="w-full max-w-md star-plate reticle-corners rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-serif text-xl font-semibold text-[#FFF6E3] flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-[#E8B968]" />
                Master Seed Constellation
              </h3>
              <button
                onClick={() => setShowSeedModal(false)}
                className="p-1.5 rounded text-[#8E877B] hover:text-[#FFF6E3]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-[#9A9387] leading-relaxed">
              This 12-word phrase deterministically generates every eclipsed vault and every future
              veiled companion (<span className="font-mono text-[#E8B968]">m/44&apos;/60&apos;/0&apos;/0/i</span>).
            </p>
            <div className="p-4 rounded-lg bg-[#07070F] border border-[#E8B968]/25 font-mono text-sm text-[#FFF6E3] leading-relaxed select-all">
              {session.mnemonic}
            </div>
            <button
              onClick={() => {
                navigator.clipboard.writeText(session.mnemonic);
                setShowSeedModal(false);
              }}
              className="w-full py-3 rounded-lg bg-gradient-to-r from-[#E8B968] to-[#D9A24B] text-[#090912] font-semibold text-sm transition hover:brightness-105"
            >
              Copy Seed Phrase &amp; Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
