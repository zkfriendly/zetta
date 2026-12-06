"use client";

import React, { useEffect, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  Compass,
  Copy,
  KeyRound,
  Loader2,
  RefreshCw,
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
import { ZettaMark } from "./BinaryStarDiagram";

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

const ZETA_STAR_LORE = [
  {
    catalog: "ζ URSAE MAJORIS · MIZAR & ALCOR",
    role: "The Veiled Companion",
    body: "The first binary star ever resolved by telescope—long used as an ancient test of vision. Like Alcor hidden beside Mizar, your active vault stays at nonce 0 with its public key completely unseen.",
    accent: "text-[#B8D5FF]",
  },
  {
    catalog: "ζ AURIGAE · THE ECLIPSING BINARY",
    role: "Atomic Roche-Lobe Handoff",
    body: "When a star burns in open light, its mass streams cleanly to its twin. Every Zetta tx runs one EIP-7702 atomic sweep—emptying the spent star to 0 wei while igniting the next.",
    accent: "text-[#E8B968]",
  },
  {
    catalog: "ζ RETICULI · TWIN SOLAR PAIR",
    role: "One Seed · Fixed Barycenter",
    body: "Twin suns born from one nebula, orbiting one shared center of gravity. Your master seed derives every vault; your ENSv2 .zetta.eth name is the fixed barycenter senders always reach.",
    accent: "text-[#EB8A72]",
  },
];

export function OnboardingFlow({ onComplete }: OnboardingFlowProps) {
  const [mode, setMode] = useState<"create" | "recover">("create");
  const [mnemonic, setMnemonic] = useState<string>("");
  const [copiedSeed, setCopiedSeed] = useState(false);

  const [ensInput, setEnsInput] = useState("");
  const [availability, setAvailability] = useState<
    "idle" | "checking" | "available" | "taken" | "invalid"
  >("idle");
  const [fundOnCreate, setFundOnCreate] = useState(true);

  const [recoverMnemonic, setRecoverMnemonic] = useState("");
  const [recoverEns, setRecoverEns] = useState("");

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
      setError("Choose an available .zetta.eth coordinate (2–32 lowercase letters or digits).");
      return;
    }

    try {
      const vault0 = deriveVaultAddress(mnemonic, 0);
      setBusyStep(`Registering ${formatFullEnsName(cleanLabel)} on ENSv2 Sepolia…`);
      const regRes = await fetch("/api/ens/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ label: cleanLabel, initialVault: vault0 }),
      });
      const regData = (await regRes.json()) as { error?: string };
      if (!regRes.ok) {
        throw new Error(regData.error || "ENS registration failed");
      }

      if (fundOnCreate) {
        setBusyStep(`Funding ${formatFullEnsName(cleanLabel)} with 0.05 Sepolia ETH…`);
        const faucetRes = await fetch("/api/faucet", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ recipient: vault0, amountEth: "0.05" }),
        });
        if (!faucetRes.ok) {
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
      setError(err instanceof Error ? err.message : "Failed to initialize Zetta vault");
    }
  };

  const handleRecoverWallet = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleanedSeed = recoverMnemonic.trim().toLowerCase().replace(/\s+/g, " ");
    if (!validateSeedPhrase(cleanedSeed)) {
      setError("Invalid BIP-39 seed phrase. Enter a valid 12 or 24-word phrase.");
      return;
    }

    try {
      setBusyStep("Charting Sepolia orbital chain for active veiled vault…");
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
    <div className="min-h-screen flex items-center justify-center px-4 sm:px-8 py-12">
      <div className="w-full max-w-6xl grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
        {/* LEFT COLUMN: Editorial Binary Zeta Star Story */}
        <div className="lg:col-span-6 space-y-8 lg:pt-4">
          <div className="inline-flex items-center gap-2.5 px-3 py-1 rounded-sm border border-[#E8B968]/30 bg-[#E8B968]/[0.06] font-mono text-[11px] uppercase tracking-[0.18em] text-[#E8B968]">
            <span className="w-1.5 h-1.5 rounded-full bg-[#B8D5FF] shadow-[0_0_8px_#7EB2FF]" />
            EIP-7702 · ENSv2 · Uniswap V3 · Sepolia
          </div>

          <div className="space-y-4">
            <div className="flex items-center gap-4">
              <ZettaMark size={54} />
              <div>
                <h1 className="font-serif text-5xl sm:text-6xl font-semibold tracking-tight text-[#FFF6E3] leading-none">
                  Zetta
                </h1>
                <p className="font-mono text-[11px] uppercase tracking-[0.24em] text-[#E8B968]/85 mt-1">
                  Binary Post-Quantum Vault
                </p>
              </div>
            </div>

            <p className="font-serif italic text-2xl sm:text-[26px] leading-snug text-[#D9D2C5] max-w-xl">
              &ldquo;One star burns in open light; its twin waits veiled in shadow.&rdquo;
            </p>

            <p className="text-sm sm:text-[15px] leading-relaxed text-[#9F988C] max-w-xl">
              On Ethereum, an account&apos;s public key stays hidden from quantum attacks only until
              its first outgoing transaction. Inspired by the binary{" "}
              <span className="text-[#FFF6E3]">Zeta stars</span>, Zetta burns every spent key to{" "}
              <span className="font-mono text-[#E8B968]">0 wei</span> and atomically transfers your
              coins, Uniswap V3 positions, and{" "}
              <span className="font-mono text-[#B8D5FF]">.{ZETTA_CONTRACTS.parentDomain}</span>{" "}
              pointer to a fresh veiled companion in a single transaction.
            </p>
          </div>

          {/* Astronomical Star Lore Cards */}
          <div className="space-y-3 pt-1">
            {ZETA_STAR_LORE.map((star) => (
              <div
                key={star.catalog}
                className="p-4 rounded-lg bg-[#0C0C17]/75 border border-[#E8B968]/14 hover:border-[#E8B968]/30 transition-colors"
              >
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className={`font-mono text-[10px] tracking-[0.16em] ${star.accent}`}>
                    {star.catalog}
                  </span>
                  <span className="font-serif italic text-sm text-[#EDE8DC]">{star.role}</span>
                </div>
                <p className="text-xs leading-relaxed text-[#9A9387]">{star.body}</p>
              </div>
            ))}
          </div>
        </div>

        {/* RIGHT COLUMN: Architectural Observatory Creation Card */}
        <div className="lg:col-span-6">
          <div className="star-plate reticle-corners rounded-xl p-6 sm:p-8">
            {/* Mode Switcher */}
            <div className="grid grid-cols-2 border border-[#E8B968]/20 rounded-lg p-1 bg-[#07070F] mb-6">
              <button
                type="button"
                onClick={() => {
                  setMode("create");
                  setError(null);
                }}
                className={`py-2.5 text-xs font-mono uppercase tracking-[0.14em] rounded-md transition-all flex items-center justify-center gap-2 ${
                  mode === "create"
                    ? "bg-[#E8B968]/15 text-[#FFF6E3] border border-[#E8B968]/35"
                    : "text-[#8E877B] hover:text-[#EDE8DC]"
                }`}
              >
                <Sparkles className="w-3.5 h-3.5 text-[#E8B968]" />
                Create Quantum Wallet
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode("recover");
                  setError(null);
                }}
                className={`py-2.5 text-xs font-mono uppercase tracking-[0.14em] rounded-md transition-all flex items-center justify-center gap-2 ${
                  mode === "recover"
                    ? "bg-[#7EB2FF]/15 text-[#E5F0FF] border border-[#7EB2FF]/35"
                    : "text-[#8E877B] hover:text-[#EDE8DC]"
                }`}
              >
                <KeyRound className="w-3.5 h-3.5 text-[#7EB2FF]" />
                Recover from Seed
              </button>
            </div>

            {mode === "create" ? (
              <form onSubmit={handleCreateWallet} className="space-y-6">
                {/* Step 1: ENS Barycenter */}
                <div>
                  <label className="block font-mono text-[10px] uppercase tracking-[0.18em] text-[#B8AE9A] mb-2">
                    I. Claim Fixed ENSv2 Barycenter
                  </label>
                  <div className="relative flex items-center">
                    <input
                      type="text"
                      value={ensInput}
                      onChange={(e) => setEnsInput(e.target.value)}
                      placeholder="alcor"
                      autoComplete="off"
                      spellCheck={false}
                      className="w-full rounded-lg bg-[#07070F] border border-[#E8B968]/25 focus:border-[#E8B968] focus:ring-1 focus:ring-[#E8B968]/40 outline-none pl-4 pr-32 py-3.5 text-base font-medium text-[#FFF6E3] placeholder:text-[#524E4A] transition-all"
                    />
                    <span className="absolute right-4 text-sm font-mono text-[#E8B968] select-none">
                      .{ZETTA_CONTRACTS.parentDomain}
                    </span>
                  </div>

                  <div className="mt-2 min-h-[20px] flex items-center text-xs">
                    {availability === "checking" && (
                      <span className="text-[#9A9387] font-mono flex items-center gap-1.5">
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-[#E8B968]" /> Querying
                        Sepolia ENSv2…
                      </span>
                    )}
                    {availability === "available" && (
                      <span className="text-[#B8D5FF] font-mono flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#7EB2FF]" />{" "}
                        {formatFullEnsName(cleanLabel)} is available!
                      </span>
                    )}
                    {availability === "taken" && (
                      <span className="text-[#EB8A72] font-mono flex items-center gap-1.5">
                        <AlertCircle className="w-3.5 h-3.5" /> {formatFullEnsName(cleanLabel)} is
                        already claimed.
                      </span>
                    )}
                    {availability === "invalid" && (
                      <span className="text-[#E8B968] font-mono">
                        Use 2–32 lowercase letters, numbers, or hyphens.
                      </span>
                    )}
                    {availability === "idle" && (
                      <span className="text-[#7E786E]">
                        Senders always use this permanent name while your keys rotate silently.
                      </span>
                    )}
                  </div>
                </div>

                {/* Step 2: Master Seed Constellation */}
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <label className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#B8AE9A]">
                      II. Master Seed Constellation (12 Words)
                    </label>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setMnemonic(generateNewSeedPhrase())}
                        className="font-mono text-[11px] text-[#9A9387] hover:text-[#FFF6E3] flex items-center gap-1 px-2 py-1 rounded border border-transparent hover:border-[#E8B968]/25 transition"
                      >
                        <RefreshCw className="w-3 h-3" /> New
                      </button>
                      <button
                        type="button"
                        onClick={handleCopySeed}
                        className="font-mono text-[11px] text-[#E8B968] hover:text-[#FFF6E3] flex items-center gap-1 px-2.5 py-1 rounded bg-[#E8B968]/10 border border-[#E8B968]/25 transition"
                      >
                        {copiedSeed ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                        {copiedSeed ? "Copied" : "Copy"}
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 p-3 rounded-lg bg-[#07070F] border border-[#E8B968]/16">
                    {words.map((word, idx) => (
                      <div
                        key={`${idx}-${word}`}
                        className="flex items-center gap-1.5 px-2.5 py-1.5 rounded bg-[#11111F] border border-[#E8B968]/10 font-mono text-xs"
                      >
                        <span className="text-[#6F685E] w-4 text-right text-[10px]">{idx + 1}.</span>
                        <span className="text-[#EDE8DC]">{word}</span>
                      </div>
                    ))}
                  </div>

                  {previewVault0 && (
                    <div className="mt-2.5 flex items-center justify-between px-3 py-2 rounded-lg bg-[#7EB2FF]/[0.07] border border-[#7EB2FF]/22 text-xs font-mono">
                      <span className="text-[#B8D5FF] flex items-center gap-1.5">
                        <Compass className="w-3.5 h-3.5 text-[#7EB2FF]" />
                        <span>
                          Initial Companion ζ<sub className="text-[9px]">0</sub>
                        </span>{" "}
                        <span className="text-[#7E8EA8]">(m/44&apos;/60&apos;/0&apos;/0/0)</span>
                      </span>
                      <span className="text-[#E5F0FF]">
                        {previewVault0.slice(0, 8)}…{previewVault0.slice(-6)}
                      </span>
                    </div>
                  )}
                </div>

                {/* Pre-fund option */}
                <label className="flex items-center justify-between p-3.5 rounded-lg bg-[#0A0A15] border border-[#E8B968]/16 cursor-pointer hover:border-[#E8B968]/35 transition">
                  <div>
                    <div className="text-sm font-medium text-[#FFF6E3]">
                      Pre-fund with 0.05 Sepolia ETH
                    </div>
                    <div className="text-xs text-[#8E877B]">
                      Instant demo deposit from the testnet faucet so you can Send, Swap &amp; LP
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={fundOnCreate}
                    onChange={(e) => setFundOnCreate(e.target.checked)}
                    className="w-4 h-4 accent-[#E8B968] cursor-pointer"
                  />
                </label>

                {error && (
                  <div className="p-3 rounded-lg bg-[#D9664C]/12 border border-[#D9664C]/40 text-[#F4B4A4] text-xs flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{error}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={Boolean(busyStep) || availability !== "available"}
                  className="w-full py-3.5 rounded-lg bg-gradient-to-r from-[#E8B968] via-[#F2CE88] to-[#D9A24B] hover:brightness-105 disabled:opacity-35 disabled:cursor-not-allowed text-[#090912] font-semibold text-sm tracking-wide shadow-[0_10px_30px_-10px_rgba(232,185,104,0.55)] transition-all flex items-center justify-center gap-2"
                >
                  {busyStep ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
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
                  <label className="block font-mono text-[10px] uppercase tracking-[0.18em] text-[#B8AE9A] mb-2">
                    12 or 24-Word Seed Phrase
                  </label>
                  <textarea
                    rows={3}
                    value={recoverMnemonic}
                    onChange={(e) => setRecoverMnemonic(e.target.value)}
                    placeholder="word1 word2 word3 ... word12"
                    className="w-full rounded-lg bg-[#07070F] border border-[#7EB2FF]/25 focus:border-[#7EB2FF] outline-none p-3.5 text-sm font-mono text-[#E5F0FF] placeholder:text-[#52566A]"
                  />
                </div>

                <div>
                  <label className="block font-mono text-[10px] uppercase tracking-[0.18em] text-[#B8AE9A] mb-2">
                    Zetta ENSv2 Name (Optional)
                  </label>
                  <div className="relative flex items-center">
                    <input
                      type="text"
                      value={recoverEns}
                      onChange={(e) => setRecoverEns(e.target.value)}
                      placeholder="alcor"
                      className="w-full rounded-lg bg-[#07070F] border border-[#7EB2FF]/25 focus:border-[#7EB2FF] outline-none pl-4 pr-32 py-3 text-sm text-[#E5F0FF] placeholder:text-[#52566A]"
                    />
                    <span className="absolute right-4 text-xs font-mono text-[#7EB2FF]">
                      .{ZETTA_CONTRACTS.parentDomain}
                    </span>
                  </div>
                  <p className="mt-2 text-xs text-[#8E877B]">
                    Zero cloud database required — Zetta scans Sepolia nonces to jump straight to
                    your newest veiled companion star.
                  </p>
                </div>

                {error && (
                  <div className="p-3 rounded-lg bg-[#D9664C]/12 border border-[#D9664C]/40 text-[#F4B4A4] text-xs flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{error}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={Boolean(busyStep)}
                  className="w-full py-3.5 rounded-lg bg-gradient-to-r from-[#7EB2FF] to-[#B8D5FF] hover:brightness-105 disabled:opacity-40 text-[#070812] font-semibold text-sm tracking-wide transition-all flex items-center justify-center gap-2"
                >
                  {busyStep ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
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
        </div>
      </div>
    </div>
  );
}
