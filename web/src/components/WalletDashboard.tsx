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
  Plus,
  RefreshCw,
  Repeat,
  Shield,
  ShieldCheck,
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
        // If we just confirmed a rotation tx, wait briefly until the load-balanced RPC replica
        // has caught up to that block so the UI never flickers stale $0.00 balances.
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

        // Guard against a lagging RPC node returning stale pre-rotation ENS/balance state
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

  /**
   * Core 1-Click Atomic Burn-and-Rotate Executor:
   * Signs EIP-7702 + EIP-712 locally in browser, relays ONE Type-0x04 tx on Sepolia,
   * advances HD index seamlessly, and refreshes live on-chain proofs.
   */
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
      detail: `Silently rotated Vault #${session.vaultIndex} → Vault #${nextVaultIndex} (0 wei left on burned key)`,
      txHash: data.txHash,
    });

    // Staggered post-tx refresh to account for Sepolia public RPC load balancing
    setTimeout(() => refreshState(true), 2500);
    setTimeout(() => refreshState(true), 6000);
  };

  const handleManualRotate = async () => {
    setRotatingNow(true);
    setToast(null);
    try {
      await executeAtomicRotation({
        calls: [],
        actionTitle: "Manual Quantum Shield Rotation",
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
      {/* Top Navigation */}
      <header className="sticky top-0 z-30 border-b border-white/[0.06] bg-obsidian-950/80 backdrop-blur-xl">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          {/* Left: Brand + ENS identity */}
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-emerald-400 to-sky-500 p-[1px] shrink-0">
              <div className="w-full h-full rounded-xl bg-obsidian-950 flex items-center justify-center">
                <Shield className="w-4 h-4 text-emerald-400" />
              </div>
            </div>
            <span className="font-semibold text-lg tracking-tight text-white hidden sm:inline">
              Zetta
            </span>

            {fullEnsName && (
              <button
                onClick={() => {
                  navigator.clipboard.writeText(fullEnsName);
                  setCopiedEns(true);
                  setTimeout(() => setCopiedEns(false), 1600);
                }}
                className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/[0.05] hover:bg-white/[0.09] border border-white/10 text-xs sm:text-sm font-mono text-white transition truncate max-w-[200px] sm:max-w-none"
                title="Click to copy permanent ENSv2 identity"
              >
                <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" />
                <span className="truncate">{fullEnsName}</span>
                {copiedEns ? (
                  <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                ) : (
                  <Copy className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                )}
              </button>
            )}
          </div>

          {/* Right: Shield Status + Controls */}
          <div className="flex items-center gap-2 shrink-0">
            <div
              className={`hidden md:flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border ${
                activeProof?.isQuantumSafe ?? true
                  ? "bg-emerald-500/10 text-emerald-300 border-emerald-500/25"
                  : "bg-amber-500/10 text-amber-300 border-amber-500/25"
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>
                {activeProof?.isQuantumSafe ?? true
                  ? "Quantum Shield Active"
                  : "Key Exposed — Rotate"}
              </span>
            </div>

            <button
              onClick={() => setShowXRay((v) => !v)}
              className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition flex items-center gap-1.5 ${
                showXRay
                  ? "bg-sky-500/15 text-sky-300 border-sky-400/35"
                  : "bg-white/[0.04] text-slate-300 border-white/10 hover:text-white"
              }`}
              title="Toggle Quantum X-Ray cryptographic audit panel"
            >
              {showXRay ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">X-Ray Audit</span>
            </button>

            <button
              onClick={() => setShowSeedModal(true)}
              className="p-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 text-slate-400 hover:text-white transition"
              title="Backup Seed Phrase"
            >
              <KeyRound className="w-4 h-4" />
            </button>

            <button
              onClick={onSignOut}
              className="p-2 rounded-xl bg-white/[0.04] hover:bg-rose-500/15 border border-white/10 text-slate-400 hover:text-rose-300 transition"
              title="Lock / Switch Wallet"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 pt-6">
        {/* Toast notification */}
        {toast && (
          <div
            className={`mb-5 p-4 rounded-2xl border flex items-start justify-between gap-3 ${
              toast.type === "success"
                ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-100"
                : "bg-rose-500/10 border-rose-500/30 text-rose-100"
            }`}
          >
            <div className="space-y-0.5 text-sm">
              <div className="font-semibold flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                {toast.title}
              </div>
              <div className="text-xs text-slate-300">{toast.detail}</div>
              {toast.txHash && (
                <a
                  href={`${ETHERSCAN_SEPOLIA}/tx/${toast.txHash}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-mono text-sky-300 hover:text-sky-200 mt-1"
                >
                  Inspect 1-Tx Atomic EIP-7702 Proof on Etherscan{" "}
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
            <button
              onClick={() => setToast(null)}
              className="p-1 rounded-lg text-slate-400 hover:text-white"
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
          {/* LEFT COLUMN: Seamless Normal Wallet Experience */}
          <div className={showXRay ? "lg:col-span-7 space-y-5" : "space-y-5"}>
            {/* Hero Portfolio Card */}
            <section className="glass-card rounded-3xl p-6 sm:p-7 relative overflow-hidden">
              <div className="absolute -top-24 -right-24 w-64 h-64 rounded-full bg-emerald-500/10 blur-3xl pointer-events-none" />

              <div className="flex items-start justify-between gap-3 mb-6">
                <div>
                  <div className="flex items-center gap-2 text-xs text-slate-400 mb-1.5">
                    <span>Total Portfolio Balance</span>
                    <span className="px-2 py-0.5 rounded-full bg-white/[0.05] text-[10px] font-mono text-slate-300">
                      Sepolia
                    </span>
                  </div>
                  <div className="text-4xl sm:text-5xl font-semibold tracking-tight text-white font-mono">
                    {loading ? (
                      <span className="text-slate-600">...</span>
                    ) : (
                      `$${totalUsdValue.toLocaleString("en-US", {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}`
                    )}
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-400">
                    <span className="text-emerald-400 font-medium flex items-center gap-1">
                      <ShieldCheck className="w-3.5 h-3.5" />
                      {fullEnsName || `Vault #${session.vaultIndex}`}
                    </span>
                    <span className="text-slate-600">·</span>
                    <span className="font-mono text-slate-400">
                      Vault #{session.vaultIndex} ({session.vaultIndex} rotation
                      {session.vaultIndex === 1 ? "" : "s"})
                    </span>
                  </div>
                </div>

                <button
                  onClick={() => refreshState(false)}
                  disabled={refreshing}
                  className="p-2.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 text-slate-300 transition"
                  title="Refresh live Sepolia balances & Uniswap positions"
                >
                  <RefreshCw className={`w-4 h-4 ${refreshing ? "animate-spin" : ""}`} />
                </button>
              </div>

              {/* 4 Primary Wallet Actions */}
              <div className="grid grid-cols-4 gap-2.5">
                <button
                  onClick={() => setModal("send")}
                  className="group flex flex-col items-center justify-center gap-1.5 py-3.5 rounded-2xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/25 text-emerald-200 transition"
                >
                  <ArrowUpRight className="w-5 h-5 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" />
                  <span className="text-xs font-semibold">Send</span>
                </button>
                <button
                  onClick={() => setModal("receive")}
                  className="group flex flex-col items-center justify-center gap-1.5 py-3.5 rounded-2xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/25 text-sky-200 transition"
                >
                  <Download className="w-5 h-5 group-hover:translate-y-0.5 transition-transform" />
                  <span className="text-xs font-semibold">Receive</span>
                </button>
                <button
                  onClick={() => setModal("swap")}
                  className="group flex flex-col items-center justify-center gap-1.5 py-3.5 rounded-2xl bg-pink-500/15 hover:bg-pink-500/25 border border-pink-500/25 text-pink-200 transition"
                >
                  <Repeat className="w-5 h-5 group-hover:rotate-180 transition-transform duration-300" />
                  <span className="text-xs font-semibold">Swap</span>
                </button>
                <button
                  onClick={() => setModal("mint")}
                  className="group flex flex-col items-center justify-center gap-1.5 py-3.5 rounded-2xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/25 text-cyan-200 transition"
                >
                  <Droplets className="w-5 h-5" />
                  <span className="text-xs font-semibold">Add LP</span>
                </button>
              </div>

              {/* Quick Manual Rotate + Faucet Bar */}
              <div className="mt-4 pt-4 border-t border-white/[0.06] flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-slate-400">
                  Every outgoing tx auto-sweeps all coins, LP NFTs &amp; ENS atomically.
                </span>
                <button
                  onClick={handleManualRotate}
                  disabled={rotatingNow}
                  className="px-3 py-1.5 rounded-xl bg-white/[0.05] hover:bg-emerald-500/15 border border-white/10 hover:border-emerald-500/30 text-slate-200 hover:text-emerald-200 font-medium transition flex items-center gap-1.5 disabled:opacity-50"
                >
                  {rotatingNow ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
                  )}
                  {rotatingNow ? "Rotating..." : "Rotate Shield Now"}
                </button>
              </div>
            </section>

            {/* Assets & Uniswap Positions Tabs */}
            <section className="glass-card rounded-3xl p-5 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
                <div className="inline-flex p-1 rounded-2xl bg-white/[0.04] border border-white/[0.06]">
                  <button
                    onClick={() => setActiveTab("coins")}
                    className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-medium transition flex items-center gap-2 ${
                      activeTab === "coins"
                        ? "bg-white/10 text-white shadow-sm"
                        : "text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    <Coins className="w-4 h-4 text-emerald-400" />
                    Coins ({coins.filter((c) => c.balance > 0n).length})
                  </button>
                  <button
                    onClick={() => setActiveTab("positions")}
                    className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-medium transition flex items-center gap-2 ${
                      activeTab === "positions"
                        ? "bg-white/10 text-white shadow-sm"
                        : "text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    <Layers className="w-4 h-4 text-pink-400" />
                    Uniswap Positions ({positions.length})
                  </button>
                </div>

                {activeTab === "coins" && (
                  <label className="flex items-center gap-2 text-xs text-slate-400 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={showZeroBalances}
                      onChange={(e) => setShowZeroBalances(e.target.checked)}
                      className="rounded accent-emerald-500"
                    />
                    Show all Uniswap coins
                  </label>
                )}
              </div>

              {activeTab === "coins" ? (
                <div className="space-y-2">
                  {loading ? (
                    <div className="py-10 text-center text-sm text-slate-500 flex items-center justify-center gap-2">
                      <Loader2 className="w-4 h-4 animate-spin" /> Discovering Sepolia Uniswap coins...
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
                          className="flex items-center justify-between p-3.5 rounded-2xl bg-white/[0.02] hover:bg-white/[0.045] border border-white/[0.05] transition"
                        >
                          <div className="flex items-center gap-3">
                            <div
                              className="w-10 h-10 rounded-full flex items-center justify-center font-bold text-xs text-white shadow-inner shrink-0"
                              style={{
                                background: `linear-gradient(135deg, ${c.token.color}, #0f172a)`,
                                border: "1px solid rgba(255,255,255,0.18)",
                              }}
                            >
                              {c.token.symbol.slice(0, 4)}
                            </div>
                            <div>
                              <div className="text-sm font-semibold text-white flex items-center gap-2">
                                {c.token.name}
                                {c.balance > 0n && (
                                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300">
                                    Shielded
                                  </span>
                                )}
                              </div>
                              <div className="text-xs text-slate-400 font-mono">
                                {c.token.symbol}
                                {c.usdPrice > 0 ? ` · $${c.usdPrice.toLocaleString("en-US", { maximumFractionDigits: 2 })}` : ""}
                              </div>
                            </div>
                          </div>

                          <div className="text-right font-mono">
                            <div
                              className={`text-sm font-semibold ${
                                c.balance > 0n ? "text-white" : "text-slate-500"
                              }`}
                            >
                              {displayBal} {c.token.symbol}
                            </div>
                            <div className="text-xs text-slate-500">
                              ${c.usdValue.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}

                  {/* Add Custom Token */}
                  <form onSubmit={handleAddCustomToken} className="pt-3 flex gap-2">
                    <input
                      type="text"
                      value={customTokenInput}
                      onChange={(e) => setCustomTokenInput(e.target.value)}
                      placeholder="Track custom Sepolia ERC-20 (0x...)"
                      className="flex-1 rounded-xl bg-obsidian-950/90 border border-white/10 focus:border-emerald-400/50 outline-none px-3.5 py-2 text-xs font-mono text-white placeholder:text-slate-600"
                    />
                    <button
                      type="submit"
                      disabled={addingToken || !customTokenInput.trim()}
                      className="px-3.5 py-2 rounded-xl bg-white/[0.06] hover:bg-white/10 border border-white/10 text-xs font-medium text-slate-200 flex items-center gap-1 disabled:opacity-40 transition"
                    >
                      {addingToken ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                      Track
                    </button>
                  </form>
                  {addTokenErr && <div className="text-xs text-rose-400 px-1">{addTokenErr}</div>}
                </div>
              ) : (
                <div className="space-y-3">
                  {loading ? (
                    <div className="py-10 text-center text-sm text-slate-500 flex items-center justify-center gap-2">
                      <Loader2 className="w-4 h-4 animate-spin" /> Scanning Uniswap V3 LP positions...
                    </div>
                  ) : positions.length === 0 ? (
                    <div className="p-8 rounded-2xl bg-white/[0.02] border border-dashed border-white/10 text-center space-y-3">
                      <div className="w-12 h-12 mx-auto rounded-2xl bg-pink-500/10 border border-pink-500/20 flex items-center justify-center">
                        <Droplets className="w-6 h-6 text-pink-400" />
                      </div>
                      <div>
                        <div className="text-sm font-semibold text-white">
                          No Uniswap V3 LP Positions Yet
                        </div>
                        <p className="text-xs text-slate-400 max-w-sm mx-auto mt-1">
                          Mint a real Sepolia Uniswap V3 LP NFT in 1 click — it will be automatically
                          discovered here and atomically migrated on every future wallet transaction!
                        </p>
                      </div>
                      <button
                        onClick={() => setModal("mint")}
                        className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-sky-500 to-cyan-400 text-obsidian-950 font-semibold text-xs hover:opacity-95 transition"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        Mint 1-Click Uniswap V3 LP Position
                      </button>
                    </div>
                  ) : (
                    positions.map((pos) => (
                      <div
                        key={pos.tokenId.toString()}
                        className="p-4 rounded-2xl bg-gradient-to-br from-pink-500/[0.06] via-obsidian-900/80 to-sky-500/[0.05] border border-white/10 space-y-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2.5">
                            <span className="text-base font-semibold text-white">
                              {pos.token0Symbol} / {pos.token1Symbol}
                            </span>
                            <span className="text-xs font-mono px-2 py-0.5 rounded-lg bg-white/10 text-slate-200">
                              {(pos.fee / 10000).toFixed(2)}%
                            </span>
                            <span
                              className={`text-[11px] font-medium px-2 py-0.5 rounded-full flex items-center gap-1 ${
                                pos.inRange
                                  ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
                                  : "bg-amber-500/15 text-amber-300 border border-amber-500/30"
                              }`}
                            >
                              <span
                                className={`w-1.5 h-1.5 rounded-full ${
                                  pos.inRange ? "bg-emerald-400" : "bg-amber-400"
                                }`}
                              />
                              {pos.inRange ? "In Range" : "Out of Range"}
                            </span>
                          </div>

                          <a
                            href={`${ETHERSCAN_SEPOLIA}/nft/${UNISWAP_SEPOLIA.positionManager}/${pos.tokenId.toString()}`}
                            target="_blank"
                            rel="noreferrer"
                            className="text-xs font-mono text-sky-400 hover:text-sky-300 flex items-center gap-1"
                          >
                            NFT #{pos.tokenId.toString()}
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        </div>

                        <div className="grid grid-cols-3 gap-2 text-xs font-mono">
                          <div className="p-2.5 rounded-xl bg-obsidian-950/70 border border-white/[0.05]">
                            <div className="text-[10px] text-slate-500">TICK RANGE</div>
                            <div className="text-slate-200 mt-0.5">
                              {pos.tickLower} ↔ {pos.tickUpper}
                            </div>
                          </div>
                          <div className="p-2.5 rounded-xl bg-obsidian-950/70 border border-white/[0.05]">
                            <div className="text-[10px] text-slate-500">LIQUIDITY</div>
                            <div className="text-slate-200 mt-0.5 truncate">
                              {pos.liquidity.toString()}
                            </div>
                          </div>
                          <div className="p-2.5 rounded-xl bg-obsidian-950/70 border border-white/[0.05]">
                            <div className="text-[10px] text-slate-500">PQ MIGRATION</div>
                            <div className="text-emerald-400 mt-0.5">Auto-Sweep ✓</div>
                          </div>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}
            </section>
          </div>

          {/* RIGHT COLUMN: Live Quantum Shield X-Ray Panel */}
          {showXRay && (
            <div className="lg:col-span-5">
              <QuantumXRayPanel
                fullEnsName={fullEnsName}
                ensResolvedAddress={ensResolvedAddr}
                ensVaultIndexText={ensVaultIndexText}
                activeVaultIndex={session.vaultIndex}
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <div className="w-full max-w-md glass-card rounded-3xl p-6 shadow-2xl border-white/15 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-white flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-emerald-400" />
                Master HD Seed Phrase
              </h3>
              <button
                onClick={() => setShowSeedModal(false)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-400">
              This single 12-word seed phrase deterministically derives all past burned vaults and
              every future quantum-shielded vault (<span className="font-mono">m/44&apos;/60&apos;/0&apos;/0/i</span>).
            </p>
            <div className="p-4 rounded-2xl bg-obsidian-950 border border-white/10 font-mono text-sm text-emerald-200 leading-relaxed select-all">
              {session.mnemonic}
            </div>
            <button
              onClick={() => {
                navigator.clipboard.writeText(session.mnemonic);
                setShowSeedModal(false);
              }}
              className="w-full py-3 rounded-2xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/30 text-emerald-200 font-semibold text-sm transition"
            >
              Copy Seed Phrase &amp; Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
