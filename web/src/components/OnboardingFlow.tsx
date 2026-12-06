"use client";

import React, { useEffect, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  KeyRound,
  Loader2,
  RefreshCw,
  Shield,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import {
  deriveVaultAddress,
  discoverActiveVaultIndexFromSeed,
  generateNewSeedPhrase,
  validateSeedPhrase,
} from "@/lib/hdWallet";
import {
  checkSubnameAvailable,
  formatFullEnsName,
  getZettaEnsInfo,
  sanitizeEnsLabel,
} from "@/lib/ens";
import { ZETTA_CONTRACTS } from "@/lib/config";

export interface WalletSession {
  mnemonic: string;
  ensLabel: string;
  vaultIndex: number;
  rotationLogs: RotationAuditEntry[];
}

export interface RotationAuditEntry {
  id: string;
  timestamp: number;
  actionTitle: string;
  actionDetail: string;
  fromIndex: number;
  toIndex: number;
  burnedAddress: string;
  nextAddress: string;
  txHash: string;
  gasUsed?: string;
}

interface OnboardingFlowProps {
  onComplete: (session: WalletSession) => void;
}

export function OnboardingFlow({ onComplete }: OnboardingFlowProps) {
  const [mode, setMode] = useState<"create" | "recover">("create");
  const [mnemonic, setMnemonic] = useState<string>("");
  const [copiedSeed, setCopiedSeed] = useState(false);

  // Create state
  const [ensInput, setEnsInput] = useState("");
  const [availability, setAvailability] = useState<"idle" | "checking" | "available" | "taken" | "invalid">("idle");
  const [fundOnCreate, setFundOnCreate] = useState(true);

  // Recover state
  const [recoverMnemonic, setRecoverMnemonic] = useState("");
  const [recoverEns, setRecoverEns] = useState("");

  // Shared submit state
  const [busyStep, setBusyStep] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setMnemonic(generateNewSeedPhrase());
  }, []);

  const cleanLabel = sanitizeEnsLabel(ensInput);
  const previewVault0 = mnemonic ? deriveVaultAddress(mnemonic, 0) : "";

  useEffect(() => {
    if (mode !== "create") return;
    if (!cleanLabel) {
      setAvailability("idle");
      return;
    }
    if (cleanLabel.length < 2 || cleanLabel.startsWith("-") || cleanLabel.endsWith("-")) {
      setAvailability("invalid");
      return;
    }
    setAvailability("checking");
    const timer = setTimeout(async () => {
      try {
        const ok = await checkSubnameAvailable(cleanLabel);
        setAvailability(ok ? "available" : "taken");
      } catch {
        setAvailability("idle");
      }
    }, 320);
    return () => clearTimeout(timer);
  }, [cleanLabel, mode]);

  const handleCopySeed = () => {
    navigator.clipboard.writeText(mnemonic);
    setCopiedSeed(true);
    setTimeout(() => setCopiedSeed(false), 1800);
  };

  const handleCreateWallet = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!cleanLabel || availability !== "available") {
      setError("Please pick an available .zetta.eth name (at least 2 lowercase letters/numbers).");
      return;
    }

    try {
      const vault0 = deriveVaultAddress(mnemonic, 0);
      setBusyStep(`Registering ${formatFullEnsName(cleanLabel)} on ENSv2 Sepolia...`);
      const regRes = await fetch("/api/ens/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ label: cleanLabel, initialVault: vault0 }),
      });
      const regData = (await regRes.json()) as { error?: string; txHash?: string };
      if (!regRes.ok) {
        throw new Error(regData.error || "ENS registration failed");
      }

      if (fundOnCreate) {
        setBusyStep(`Funding ${formatFullEnsName(cleanLabel)} with 0.05 Sepolia ETH...`);
        const faucetRes = await fetch("/api/faucet", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ recipient: vault0, amountEth: "0.05" }),
        });
        if (!faucetRes.ok) {
          // Non-fatal: wallet still launches even if faucet skipped
          console.warn("Faucet funding skipped:", await faucetRes.text());
        }
      }

      setBusyStep(null);
      onComplete({
        mnemonic,
        ensLabel: cleanLabel,
        vaultIndex: 0,
        rotationLogs: [],
      });
    } catch (err) {
      setBusyStep(null);
      setError(err instanceof Error ? err.message : "Failed to initialize Zetta wallet");
    }
  };

  const handleRecoverWallet = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleanedSeed = recoverMnemonic.trim().toLowerCase().replace(/\s+/g, " ");
    if (!validateSeedPhrase(cleanedSeed)) {
      setError("Invalid BIP-39 seed phrase. Please enter a valid 12 or 24-word phrase.");
      return;
    }

    try {
      setBusyStep("Scanning Sepolia HD derivation chain for active quantum-safe vault...");
      const cleanRecoverLabel = sanitizeEnsLabel(recoverEns);
      let activeIndex = await discoverActiveVaultIndexFromSeed(cleanedSeed, 25);

      if (cleanRecoverLabel) {
        const ensInfo = await getZettaEnsInfo(cleanRecoverLabel);
        if (ensInfo.registered) {
          const derivedAtEnsIdx = deriveVaultAddress(cleanedSeed, ensInfo.currentIndex);
          if (derivedAtEnsIdx.toLowerCase() === ensInfo.currentVault.toLowerCase()) {
            activeIndex = ensInfo.currentIndex;
          }
        }
      }

      setBusyStep(null);
      onComplete({
        mnemonic: cleanedSeed,
        ensLabel: cleanRecoverLabel,
        vaultIndex: activeIndex,
        rotationLogs: [],
      });
    } catch (err) {
      setBusyStep(null);
      setError(err instanceof Error ? err.message : "Recovery failed");
    }
  };

  const words = mnemonic ? mnemonic.split(" ") : [];

  return (
    <div className="min-h-screen flex flex-col items-center justify-center px-4 py-10">
      {/* Top Hero Brand */}
      <div className="text-center max-w-2xl mb-8">
        <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-emerald-500/10 border border-emerald-500/25 text-emerald-300 text-xs font-medium mb-5">
          <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
          EIP-7702 Atomic Burn-and-Rotate · ENSv2 · Uniswap V3 (Sepolia)
        </div>

        <div className="flex items-center justify-center gap-3 mb-3">
          <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-emerald-400 via-teal-400 to-sky-500 p-[1px] shadow-lg shadow-emerald-500/20">
            <div className="w-full h-full rounded-2xl bg-obsidian-950 flex items-center justify-center">
              <Shield className="w-6 h-6 text-emerald-400" />
            </div>
          </div>
          <h1 className="text-4xl sm:text-5xl font-semibold tracking-tight bg-gradient-to-r from-white via-slate-100 to-emerald-200 bg-clip-text text-transparent">
            Zetta
          </h1>
        </div>

        <p className="text-slate-400 text-base sm:text-lg leading-relaxed">
          The post-quantum Ethereum wallet that never reuses an exposed key. Every transaction
          atomically sweeps your coins, Uniswap LP positions, and{" "}
          <span className="text-emerald-300 font-medium">.{ZETTA_CONTRACTS.parentDomain}</span>{" "}
          pointer into a fresh unexposed vault.
        </p>
      </div>

      {/* Main Onboarding Card */}
      <div className="w-full max-w-xl glass-card rounded-3xl p-6 sm:p-8 shadow-2xl shadow-black/50">
        {/* Mode Switcher */}
        <div className="grid grid-cols-2 p-1 rounded-2xl bg-white/[0.04] border border-white/[0.06] mb-6">
          <button
            type="button"
            onClick={() => {
              setMode("create");
              setError(null);
            }}
            className={`py-2.5 text-sm font-medium rounded-xl transition-all flex items-center justify-center gap-2 ${
              mode === "create"
                ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 shadow-sm"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            <Sparkles className="w-4 h-4" />
            Create Quantum Wallet
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("recover");
              setError(null);
            }}
            className={`py-2.5 text-sm font-medium rounded-xl transition-all flex items-center justify-center gap-2 ${
              mode === "recover"
                ? "bg-sky-500/15 text-sky-300 border border-sky-500/30 shadow-sm"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            <KeyRound className="w-4 h-4" />
            Recover from Seed
          </button>
        </div>

        {mode === "create" ? (
          <form onSubmit={handleCreateWallet} className="space-y-6">
            {/* Step 1: Choose permanent ENS identity */}
            <div>
              <label className="block text-xs font-medium uppercase tracking-wider text-slate-400 mb-2">
                1. Claim Your Permanent ENSv2 Identity
              </label>
              <div className="relative flex items-center">
                <input
                  type="text"
                  value={ensInput}
                  onChange={(e) => setEnsInput(e.target.value)}
                  placeholder="vitalik"
                  autoComplete="off"
                  spellCheck={false}
                  className="w-full rounded-2xl bg-obsidian-950/90 border border-white/10 focus:border-emerald-400/60 focus:ring-2 focus:ring-emerald-400/20 outline-none pl-4 pr-36 py-3.5 text-base font-medium text-white placeholder:text-slate-600 transition-all"
                />
                <span className="absolute right-4 text-sm font-mono text-emerald-400 font-medium select-none">
                  .{ZETTA_CONTRACTS.parentDomain}
                </span>
              </div>

              <div className="mt-2 min-h-[20px] flex items-center justify-between text-xs">
                {availability === "checking" && (
                  <span className="text-slate-400 flex items-center gap-1.5">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" /> Checking availability on Sepolia ENSv2...
                  </span>
                )}
                {availability === "available" && (
                  <span className="text-emerald-400 flex items-center gap-1.5 font-medium">
                    <CheckCircle2 className="w-3.5 h-3.5" /> {formatFullEnsName(cleanLabel)} is available!
                  </span>
                )}
                {availability === "taken" && (
                  <span className="text-rose-400 flex items-center gap-1.5">
                    <AlertCircle className="w-3.5 h-3.5" /> {formatFullEnsName(cleanLabel)} is already taken.
                  </span>
                )}
                {availability === "invalid" && (
                  <span className="text-amber-400">Use 2–32 lowercase letters, numbers, or hyphens.</span>
                )}
                {availability === "idle" && (
                  <span className="text-slate-500">
                    Your ENS pointer automatically follows every hidden vault rotation.
                  </span>
                )}
              </div>
            </div>

            {/* Step 2: Master Seed Phrase */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="text-xs font-medium uppercase tracking-wider text-slate-400">
                  2. Master HD Seed Phrase (Derives Unlimited Fresh Vaults)
                </label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setMnemonic(generateNewSeedPhrase())}
                    className="text-xs text-slate-400 hover:text-white flex items-center gap-1 px-2 py-1 rounded-lg hover:bg-white/5 transition"
                  >
                    <RefreshCw className="w-3 h-3" /> New
                  </button>
                  <button
                    type="button"
                    onClick={handleCopySeed}
                    className="text-xs text-emerald-400 hover:text-emerald-300 flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/20 transition"
                  >
                    {copiedSeed ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    {copiedSeed ? "Copied" : "Copy"}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 p-3.5 rounded-2xl bg-obsidian-950/90 border border-white/10">
                {words.map((word, idx) => (
                  <div
                    key={`${idx}-${word}`}
                    className="flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-white/[0.03] border border-white/[0.05] font-mono text-xs"
                  >
                    <span className="text-slate-500 w-4 text-right">{idx + 1}.</span>
                    <span className="text-slate-100">{word}</span>
                  </div>
                ))}
              </div>

              {previewVault0 && (
                <div className="mt-2.5 flex items-center justify-between px-3 py-2 rounded-xl bg-emerald-500/[0.06] border border-emerald-500/15 text-xs">
                  <span className="text-slate-400 flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                    Initial Vault #0 (<span className="font-mono text-slate-300">m/44&apos;/60&apos;/0&apos;/0/0</span>)
                  </span>
                  <span className="font-mono text-emerald-300">
                    {previewVault0.slice(0, 8)}...{previewVault0.slice(-6)}
                  </span>
                </div>
              )}
            </div>

            {/* Demo Faucet Toggle */}
            <label className="flex items-center justify-between p-3.5 rounded-2xl bg-white/[0.03] border border-white/[0.07] cursor-pointer hover:bg-white/[0.05] transition">
              <div>
                <div className="text-sm font-medium text-slate-100">
                  Pre-fund with 0.05 Sepolia ETH
                </div>
                <div className="text-xs text-slate-400">
                  Instant testnet funding so you can Send, Swap &amp; Mint Uniswap LP immediately
                </div>
              </div>
              <input
                type="checkbox"
                checked={fundOnCreate}
                onChange={(e) => setFundOnCreate(e.target.checked)}
                className="w-5 h-5 rounded accent-emerald-500 cursor-pointer"
              />
            </label>

            {error && (
              <div className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={Boolean(busyStep) || availability !== "available"}
              className="w-full py-4 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-400 hover:from-emerald-400 hover:to-teal-300 disabled:opacity-40 disabled:cursor-not-allowed text-obsidian-950 font-semibold text-base shadow-lg shadow-emerald-500/20 transition-all flex items-center justify-center gap-2"
            >
              {busyStep ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin" />
                  <span>{busyStep}</span>
                </>
              ) : (
                <>
                  <span>Launch Zetta Wallet</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>
        ) : (
          <form onSubmit={handleRecoverWallet} className="space-y-5">
            <div>
              <label className="block text-xs font-medium uppercase tracking-wider text-slate-400 mb-2">
                12 or 24-Word Seed Phrase
              </label>
              <textarea
                rows={3}
                value={recoverMnemonic}
                onChange={(e) => setRecoverMnemonic(e.target.value)}
                placeholder="word1 word2 word3 ... word12"
                className="w-full rounded-2xl bg-obsidian-950/90 border border-white/10 focus:border-sky-400/60 outline-none p-3.5 text-sm font-mono text-white placeholder:text-slate-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium uppercase tracking-wider text-slate-400 mb-2">
                Your Zetta ENS Name (Optional)
              </label>
              <div className="relative flex items-center">
                <input
                  type="text"
                  value={recoverEns}
                  onChange={(e) => setRecoverEns(e.target.value)}
                  placeholder="vitalik"
                  className="w-full rounded-2xl bg-obsidian-950/90 border border-white/10 focus:border-sky-400/60 outline-none pl-4 pr-32 py-3 text-sm text-white placeholder:text-slate-600"
                />
                <span className="absolute right-4 text-xs font-mono text-sky-400">
                  .{ZETTA_CONTRACTS.parentDomain}
                </span>
              </div>
              <p className="mt-1.5 text-xs text-slate-500">
                Zero cloud storage needed — Zetta scans Sepolia nonces to jump straight to your latest
                unexposed vault.
              </p>
            </div>

            {error && (
              <div className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={Boolean(busyStep)}
              className="w-full py-4 rounded-2xl bg-gradient-to-r from-sky-500 to-cyan-400 hover:from-sky-400 hover:to-cyan-300 disabled:opacity-40 text-obsidian-950 font-semibold text-base shadow-lg shadow-sky-500/20 transition-all flex items-center justify-center gap-2"
            >
              {busyStep ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin" />
                  <span>{busyStep}</span>
                </>
              ) : (
                <>
                  <span>Recover Active Quantum Vault</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>
        )}
      </div>

      {/* Bottom 3-pill Architecture Highlight */}
      <div className="mt-8 grid grid-cols-1 sm:grid-cols-3 gap-3 max-w-2xl w-full text-xs">
        <div className="p-3.5 rounded-2xl bg-white/[0.025] border border-white/[0.06]">
          <div className="text-emerald-400 font-semibold mb-1">Zero Public Key Exposure</div>
          <div className="text-slate-400">Active vault stays at nonce 0 — Shor&apos;s algorithm has no public key to attack.</div>
        </div>
        <div className="p-3.5 rounded-2xl bg-white/[0.025] border border-white/[0.06]">
          <div className="text-sky-400 font-semibold mb-1">1-Tx EIP-7702 Atomic Sweep</div>
          <div className="text-slate-400">Executes action, sweeps coins + Uniswap LP NFTs &amp; empties ETH to 0 wei atomically.</div>
        </div>
        <div className="p-3.5 rounded-2xl bg-white/[0.025] border border-white/[0.06]">
          <div className="text-purple-400 font-semibold mb-1">ENSv2 Universal Pointer</div>
          <div className="text-slate-400">Your <span className="font-mono">.zetta.eth</span> identity never changes while keys rotate seamlessly.</div>
        </div>
      </div>
    </div>
  );
}
