"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { isAddress, type Address } from "viem";
import {
  ArrowUpRight,
  Bot,
  Check,
  ChevronRight,
  Coins,
  Copy,
  Download,
  Droplets,
  ExternalLink,
  KeyRound,
  Layers,
  Loader2,
  LogOut,
  Plus,
  RefreshCw,
  Repeat,
  ShieldCheck,
  Sparkles,
  Wallet,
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

  // Clean 3-section top navigation so every view has generous breathing room
  const [mainView, setMainView] = useState<"wallet" | "agent" | "shield">("wallet");
  const [portfolioTab, setPortfolioTab] = useState<"coins" | "positions">("coins");
  const [showZeroBalances, setShowZeroBalances] = useState(false);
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
  const exposedBurnedCount = useMemo(
    () => vaultChain.filter((v) => v.index < session.vaultIndex && v.ethBalance > 0n).length,
    [vaultChain, session.vaultIndex]
  );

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
    <div className="min-h-screen pb-20">
      {/* Clean Top Navigation */}
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#080B12]/90 backdrop-blur-xl">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          {/* Left: Brand + ENS Name */}
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMainView("wallet")}
              className="flex items-center gap-2.5 shrink-0"
            >
              <ZettaMark size={32} />
              <span className="text-xl font-bold tracking-tight text-white">Zetta</span>
            </button>

            {fullEnsName && (
              <button
                onClick={() => {
                  navigator.clipboard.writeText(fullEnsName);
                  setCopiedEns(true);
                  setTimeout(() => setCopiedEns(false), 1600);
                }}
                className="hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#121829] hover:bg-[#19223A] border border-white/12 text-xs font-mono text-white transition truncate"
                title="Copy your permanent ENS name"
              >
                <span className="w-2 h-2 rounded-full bg-[#7BB6FF] shrink-0" />
                <span className="truncate">{fullEnsName}</span>
                {copiedEns ? (
                  <Check className="w-3.5 h-3.5 text-[#F2C166] shrink-0" />
                ) : (
                  <Copy className="w-3.5 h-3.5 text-[#94A3B8] shrink-0" />
                )}
              </button>
            )}
          </div>

          {/* Center: 3 Intuitive Top-Level Views */}
          <nav className="inline-flex p-1 rounded-xl bg-[#0F1524] border border-white/10">
            {[
              { id: "wallet", label: "Wallet", icon: Wallet },
              { id: "agent", label: "Agent", icon: Bot, badge: exposedBurnedCount > 0 },
              { id: "shield", label: "Quantum Shield", icon: ShieldCheck },
            ].map((item) => {
              const Icon = item.icon;
              const active = mainView === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setMainView(item.id as "wallet" | "agent" | "shield")}
                  className={`px-3.5 py-1.5 rounded-lg text-sm font-semibold transition flex items-center gap-2 ${
                    active
                      ? "bg-[#1C263E] text-white shadow-sm"
                      : "text-[#94A3B8] hover:text-white"
                  }`}
                >
                  <Icon
                    className={`w-4 h-4 ${
                      active
                        ? item.id === "shield"
                          ? "text-[#7BB6FF]"
                          : "text-[#F2C166]"
                        : ""
                    }`}
                  />
                  <span className="hidden md:inline">{item.label}</span>
                  {item.badge && (
                    <span className="w-2 h-2 rounded-full bg-rose-400 animate-pulse" />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Right: Seed + Sign Out */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => setShowSeedModal(true)}
              className="p-2 rounded-xl bg-[#121829] hover:bg-[#1B243D] border border-white/10 text-[#A3B0C6] hover:text-white transition"
              title="Backup Seed Phrase"
            >
              <KeyRound className="w-4 h-4" />
            </button>
            <button
              onClick={onSignOut}
              className="p-2 rounded-xl bg-[#121829] hover:bg-rose-500/15 border border-white/10 hover:border-rose-500/35 text-[#A3B0C6] hover:text-rose-300 transition"
              title="Lock / Switch Wallet"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Spacious Container */}
      <main className="max-w-3xl mx-auto px-4 sm:px-6 pt-8 space-y-6">
        {/* Confirmation Toast */}
        {toast && (
          <div
            className={`p-4 rounded-2xl border flex items-start justify-between gap-4 ${
              toast.type === "success"
                ? "bg-[#7BB6FF]/12 border-[#7BB6FF]/35 text-white"
                : "bg-rose-500/12 border-rose-500/35 text-rose-100"
            }`}
          >
            <div className="space-y-1">
              <div className="text-sm font-semibold flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#7BB6FF] shrink-0" />
                {toast.title}
              </div>
              <div className="text-xs text-[#CBD5E1]">{toast.detail}</div>
              {toast.txHash && (
                <a
                  href={`${ETHERSCAN_SEPOLIA}/tx/${toast.txHash}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-mono font-medium text-[#FAE0A8] hover:text-white pt-0.5"
                >
                  View 1-Tx EIP-7702 Proof on Etherscan <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
            </div>
            <button
              onClick={() => setToast(null)}
              className="p-1 text-[#94A3B8] hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* VIEW 1: CLEAN, INTUITIVE EVERYDAY WALLET */}
        {mainView === "wallet" && (
          <>
            {/* Hero Balance Card */}
            <section className="zetta-card rounded-2xl p-6 sm:p-8 space-y-6">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2 text-sm text-[#A3B0C6] mb-1">
                    <span>Total Balance</span>
                    <span className="text-xs font-mono px-2 py-0.5 rounded-md bg-white/8 text-[#CBD5E1]">
                      Sepolia
                    </span>
                  </div>
                  <div className="text-4xl sm:text-5xl font-bold tracking-tight text-white tabular-nums">
                    {loading ? (
                      <span className="text-[#475569]">—</span>
                    ) : (
                      `$${totalUsdValue.toLocaleString("en-US", {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}`
                    )}
                  </div>
                </div>

                <button
                  onClick={() => refreshState(false)}
                  disabled={refreshing}
                  className="p-2.5 rounded-xl bg-[#151D31] hover:bg-[#1D2844] border border-white/10 text-[#CBD5E1] hover:text-white transition"
                  title="Refresh balances & Uniswap positions"
                >
                  <RefreshCw className={`w-4 h-4 ${refreshing ? "animate-spin" : ""}`} />
                </button>
              </div>

              {/* 4 Clean Action Buttons */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <button
                  onClick={() => setModal("send")}
                  className="flex items-center justify-center gap-2 py-3.5 px-4 rounded-xl bg-[#F2C166] hover:bg-[#F7CF82] text-[#080B12] font-bold text-sm transition"
                >
                  <ArrowUpRight className="w-4 h-4" />
                  Send
                </button>
                <button
                  onClick={() => setModal("receive")}
                  className="flex items-center justify-center gap-2 py-3.5 px-4 rounded-xl bg-[#162038] hover:bg-[#1F2D4D] border border-white/12 text-white font-semibold text-sm transition"
                >
                  <Download className="w-4 h-4 text-[#7BB6FF]" />
                  Receive
                </button>
                <button
                  onClick={() => setModal("swap")}
                  className="flex items-center justify-center gap-2 py-3.5 px-4 rounded-xl bg-[#162038] hover:bg-[#1F2D4D] border border-white/12 text-white font-semibold text-sm transition"
                >
                  <Repeat className="w-4 h-4 text-[#F2C166]" />
                  Swap
                </button>
                <button
                  onClick={() => setModal("mint")}
                  className="flex items-center justify-center gap-2 py-3.5 px-4 rounded-xl bg-[#162038] hover:bg-[#1F2D4D] border border-white/12 text-white font-semibold text-sm transition"
                >
                  <Droplets className="w-4 h-4 text-[#7BB6FF]" />
                  Add LP
                </button>
              </div>

              {/* Quiet Single-Line Shield Summary Strip */}
              <div className="pt-4 border-t border-white/10 flex flex-wrap items-center justify-between gap-3">
                <button
                  onClick={() => setMainView("shield")}
                  className="flex items-center gap-2 text-sm text-[#C5DFFF] hover:text-white transition"
                >
                  <ShieldCheck className="w-4 h-4 text-[#7BB6FF]" />
                  <span>
                    <strong className="font-semibold">
                      {activeProof?.isQuantumSafe ?? true ? "Quantum Shield Active" : "Key Exposed"}
                    </strong>{" "}
                    · Vault #{session.vaultIndex} (Nonce 0)
                  </span>
                  <ChevronRight className="w-4 h-4 text-[#94A3B8]" />
                </button>

                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setMainView("agent")}
                    className="px-3 py-1.5 rounded-lg bg-[#F2C166]/12 hover:bg-[#F2C166]/20 border border-[#F2C166]/30 text-xs font-semibold text-[#FAE0A8] flex items-center gap-1.5 transition"
                  >
                    <Bot className="w-3.5 h-3.5" />
                    Ask Agent
                  </button>
                  <button
                    onClick={handleManualRotate}
                    disabled={rotatingNow}
                    className="px-3 py-1.5 rounded-lg bg-white/6 hover:bg-white/12 border border-white/10 text-xs font-semibold text-[#CBD5E1] hover:text-white flex items-center gap-1.5 transition disabled:opacity-50"
                  >
                    {rotatingNow ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5 text-[#7BB6FF]" />
                    )}
                    {rotatingNow ? "Rotating…" : "Rotate Now"}
                  </button>
                </div>
              </div>
            </section>

            {/* Coins & Uniswap Positions Card */}
            <section className="zetta-card rounded-2xl p-6 sm:p-7">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
                <div className="inline-flex p-1 rounded-xl bg-[#090C14] border border-white/10">
                  <button
                    onClick={() => setPortfolioTab("coins")}
                    className={`px-4 py-2 rounded-lg text-sm font-semibold transition flex items-center gap-2 ${
                      portfolioTab === "coins"
                        ? "bg-[#1B253E] text-white"
                        : "text-[#94A3B8] hover:text-white"
                    }`}
                  >
                    <Coins className="w-4 h-4 text-[#F2C166]" />
                    Coins ({coins.filter((c) => c.balance > 0n).length})
                  </button>
                  <button
                    onClick={() => setPortfolioTab("positions")}
                    className={`px-4 py-2 rounded-lg text-sm font-semibold transition flex items-center gap-2 ${
                      portfolioTab === "positions"
                        ? "bg-[#1B253E] text-white"
                        : "text-[#94A3B8] hover:text-white"
                    }`}
                  >
                    <Layers className="w-4 h-4 text-[#7BB6FF]" />
                    Uniswap Positions ({positions.length})
                  </button>
                </div>

                {portfolioTab === "coins" && (
                  <label className="flex items-center gap-2 text-xs font-medium text-[#A3B0C6] cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={showZeroBalances}
                      onChange={(e) => setShowZeroBalances(e.target.checked)}
                      className="w-4 h-4 accent-[#F2C166]"
                    />
                    Show all Uniswap coins
                  </label>
                )}
              </div>

              {portfolioTab === "coins" ? (
                <div className="space-y-2.5">
                  {loading ? (
                    <div className="py-12 text-center text-sm text-[#94A3B8] flex items-center justify-center gap-2">
                      <Loader2 className="w-4 h-4 animate-spin text-[#F2C166]" /> Loading Sepolia
                      balances…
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
                          className="flex items-center justify-between p-4 rounded-xl bg-[#121829] hover:bg-[#171F35] border border-white/8 transition"
                        >
                          <div className="flex items-center gap-3.5">
                            <div
                              className="w-10 h-10 rounded-full flex items-center justify-center font-bold text-xs text-white shrink-0"
                              style={{
                                background: `linear-gradient(135deg, ${c.token.color}, #101626)`,
                              }}
                            >
                              {c.token.symbol.slice(0, 4)}
                            </div>
                            <div>
                              <div className="text-sm font-semibold text-white">
                                {c.token.name}
                              </div>
                              <div className="text-xs text-[#94A3B8] font-mono mt-0.5">
                                {c.token.symbol}
                                {c.usdPrice > 0
                                  ? ` · $${c.usdPrice.toLocaleString("en-US", { maximumFractionDigits: 2 })}`
                                  : ""}
                              </div>
                            </div>
                          </div>

                          <div className="text-right">
                            <div
                              className={`text-sm font-semibold font-mono ${
                                c.balance > 0n ? "text-white" : "text-[#64748B]"
                              }`}
                            >
                              {displayBal} {c.token.symbol}
                            </div>
                            <div className="text-xs text-[#94A3B8] font-mono mt-0.5">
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

                  {/* Add Custom ERC-20 */}
                  <form onSubmit={handleAddCustomToken} className="pt-3 flex gap-2">
                    <input
                      type="text"
                      value={customTokenInput}
                      onChange={(e) => setCustomTokenInput(e.target.value)}
                      placeholder="Add custom Sepolia ERC-20 address (0x…)"
                      className="flex-1 rounded-xl bg-[#090C14] border border-white/12 focus:border-[#F2C166] outline-none px-4 py-2.5 text-sm font-mono text-white placeholder:text-[#64748B]"
                    />
                    <button
                      type="submit"
                      disabled={addingToken || !customTokenInput.trim()}
                      className="px-4 py-2.5 rounded-xl bg-[#182138] hover:bg-[#223052] border border-white/12 text-sm font-semibold text-white flex items-center gap-1.5 disabled:opacity-40 transition"
                    >
                      {addingToken ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Plus className="w-4 h-4 text-[#F2C166]" />
                      )}
                      Add
                    </button>
                  </form>
                  {addTokenErr && <div className="text-xs text-rose-400 px-1">{addTokenErr}</div>}
                </div>
              ) : (
                <div className="space-y-3">
                  {loading ? (
                    <div className="py-12 text-center text-sm text-[#94A3B8] flex items-center justify-center gap-2">
                      <Loader2 className="w-4 h-4 animate-spin text-[#7BB6FF]" /> Scanning Uniswap
                      V3 positions…
                    </div>
                  ) : positions.length === 0 ? (
                    <div className="p-8 rounded-xl bg-[#0A0E18] border border-dashed border-white/15 text-center space-y-3">
                      <div className="w-12 h-12 mx-auto rounded-xl bg-[#7BB6FF]/12 flex items-center justify-center">
                        <Droplets className="w-6 h-6 text-[#7BB6FF]" />
                      </div>
                      <div>
                        <div className="text-base font-semibold text-white">
                          No Uniswap V3 LP positions yet
                        </div>
                        <p className="text-sm text-[#94A3B8] max-w-md mx-auto mt-1">
                          Mint a live Sepolia Uniswap V3 LP NFT in one click. It is discovered here
                          automatically and migrated on every future transaction.
                        </p>
                      </div>
                      <button
                        onClick={() => setModal("mint")}
                        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#F2C166] hover:bg-[#F7CF82] text-[#080B12] font-bold text-sm transition"
                      >
                        <Sparkles className="w-4 h-4" />
                        Add Uniswap V3 Liquidity
                      </button>
                    </div>
                  ) : (
                    positions.map((pos) => (
                      <div
                        key={pos.tokenId.toString()}
                        className="p-5 rounded-xl bg-[#121829] border border-white/10 space-y-4"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2.5">
                            <span className="text-base font-bold text-white">
                              {pos.token0Symbol} / {pos.token1Symbol}
                            </span>
                            <span className="text-xs font-mono px-2.5 py-0.5 rounded-md bg-white/10 text-[#E2E8F0]">
                              {(pos.fee / 10000).toFixed(2)}%
                            </span>
                            <span
                              className={`text-xs font-medium px-2.5 py-0.5 rounded-full ${
                                pos.inRange
                                  ? "bg-[#7BB6FF]/15 text-[#C5DFFF]"
                                  : "bg-amber-500/15 text-amber-300"
                              }`}
                            >
                              {pos.inRange ? "● In Range" : "● Out of Range"}
                            </span>
                          </div>

                          <a
                            href={`${ETHERSCAN_SEPOLIA}/nft/${UNISWAP_SEPOLIA.positionManager}/${pos.tokenId.toString()}`}
                            target="_blank"
                            rel="noreferrer"
                            className="text-xs font-mono text-[#FAE0A8] hover:text-white flex items-center gap-1"
                          >
                            NFT #{pos.tokenId.toString()} <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                          <div className="p-3 rounded-lg bg-[#0A0E18] border border-white/8">
                            <div className="text-[#94A3B8] mb-0.5">Tick Range</div>
                            <div className="font-mono text-white font-medium">
                              {pos.tickLower} ↔ {pos.tickUpper}
                            </div>
                          </div>
                          <div className="p-3 rounded-lg bg-[#0A0E18] border border-white/8">
                            <div className="text-[#94A3B8] mb-0.5">Liquidity</div>
                            <div className="font-mono text-white font-medium truncate">
                              {pos.liquidity.toString()}
                            </div>
                          </div>
                          <div className="p-3 rounded-lg bg-[#0A0E18] border border-white/8">
                            <div className="text-[#94A3B8] mb-0.5">Quantum Protection</div>
                            <div className="font-semibold text-[#7BB6FF]">Auto-Migrates ✓</div>
                          </div>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}
            </section>
          </>
        )}

        {/* VIEW 2: DEDICATED SPACIOUS AGENT COMPANION WORKSPACE */}
        {mainView === "agent" && (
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
        )}

        {/* VIEW 3: DEDICATED SPACIOUS QUANTUM SHIELD & BINARY STAR ORBIT */}
        {mainView === "shield" && (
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
        )}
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
          <div className="w-full max-w-md zetta-card rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-white flex items-center gap-2">
                <KeyRound className="w-5 h-5 text-[#F2C166]" />
                Recovery Seed Phrase
              </h3>
              <button
                onClick={() => setShowSeedModal(false)}
                className="p-1.5 rounded-lg text-[#94A3B8] hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-sm text-[#A3B0C6] leading-relaxed">
              This 12-word seed phrase derives all past burned vaults and every future hidden vault
              (<span className="font-mono text-white">m/44&apos;/60&apos;/0&apos;/0/i</span>).
            </p>
            <div className="p-4 rounded-xl bg-[#090C14] border border-white/12 font-mono text-sm text-white leading-relaxed select-all">
              {session.mnemonic}
            </div>
            <button
              onClick={() => {
                navigator.clipboard.writeText(session.mnemonic);
                setShowSeedModal(false);
              }}
              className="w-full py-3 rounded-xl bg-[#F2C166] hover:bg-[#F7CF82] text-[#080B12] font-bold text-sm transition"
            >
              Copy Seed Phrase &amp; Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
