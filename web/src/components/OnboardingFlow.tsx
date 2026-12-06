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
      setError("Pick an available .zetta.eth name (at least 2 lowercase letters or digits).");
      return;
    }

    try {
      const vault0 = deriveVaultAddress(mnemonic, 0);
      setBusyStep(`Registering ${formatFullEnsName(cleanLabel)} on ENSv2…`);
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
      setError(err instanceof Error ? err.message : "Failed to initialize Zetta wallet");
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
      setBusyStep("Scanning Sepolia for your active unexposed vault…");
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
      {/* Editorial Broadsheet Hero Header */}
      <div className="w-full max-w-4xl mb-8 pb-5 masthead-border text-center space-y-2.5">
        <div className="text-xs font-mono font-semibold uppercase tracking-[0.16em] text-[#8F1D1D]">
          Post-Quantum Custody · Ethereum Sepolia · EIP-7702 &amp; ENSv2
        </div>
        <div className="flex items-center justify-center gap-3.5">
          <ZettaMark size={44} />
          <h1 className="font-display text-4xl sm:text-5xl font-black tracking-tight text-[#141619]">
            ZETTA
          </h1>
        </div>
        <p className="text-base text-[#2E3238] max-w-2xl mx-auto leading-relaxed">
          Automated post-quantum &ldquo;bunker mode&rdquo; inspired by{" "}
          <span className="font-semibold text-[#141619]">binary Zeta stars</span>. Every transaction
          burns the spent key to <span className="font-mono font-semibold text-[#8F1D1D]">0 wei</span>{" "}
          and shifts all coins, Uniswap LP NFTs, and your{" "}
          <span className="font-mono font-semibold text-[#1D4E89]">.zetta.eth</span> name to a fresh
          hidden vault.
        </p>
      </div>

      {/* Main Centered Spacious Archival Card */}
      <div className="w-full max-w-lg zetta-card rounded-lg p-6 sm:p-8">
        {/* Tabs */}
        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-md bg-[#EBE4D6] border border-[#C5BCAB] mb-7">
          <button
            type="button"
            onClick={() => {
              setMode("create");
              setError(null);
            }}
            className={`py-2.5 text-sm font-bold rounded transition flex items-center justify-center gap-2 ${
              mode === "create"
                ? "bg-[#141619] text-[#F4EFE6]"
                : "text-[#5A564E] hover:text-[#141619]"
            }`}
          >
            <Sparkles className={`w-4 h-4 ${mode === "create" ? "text-[#E5C17B]" : "text-[#9A6B19]"}`} />
            Create Wallet
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("recover");
              setError(null);
            }}
            className={`py-2.5 text-sm font-bold rounded transition flex items-center justify-center gap-2 ${
              mode === "recover"
                ? "bg-[#141619] text-[#F4EFE6]"
                : "text-[#5A564E] hover:text-[#141619]"
            }`}
          >
            <KeyRound className={`w-4 h-4 ${mode === "recover" ? "text-[#E5C17B]" : "text-[#1D4E89]"}`} />
            Recover Seed
          </button>
        </div>

        {mode === "create" ? (
          <form onSubmit={handleCreateWallet} className="space-y-6">
            {/* Step 1: ENS Name */}
            <div>
              <label className="block text-sm font-bold text-[#141619] mb-2">
                1. Choose your permanent ENSv2 name
              </label>
              <div className="relative flex items-center">
                <input
                  type="text"
                  value={ensInput}
                  onChange={(e) => setEnsInput(e.target.value)}
                  placeholder="alcor"
                  autoComplete="off"
                  spellCheck={false}
                  className="w-full rounded-md bg-[#F4EFE6] border border-[#141619]/30 focus:border-[#141619] focus:bg-[#FFFCF6] outline-none pl-4 pr-32 py-3 text-base font-medium text-[#141619] placeholder:text-[#8A8377] transition"
                />
                <span className="absolute right-4 text-sm font-mono font-semibold text-[#9A6B19] select-none">
                  .{ZETTA_CONTRACTS.parentDomain}
                </span>
              </div>

              <div className="mt-2 min-h-[22px] text-sm">
                {availability === "checking" && (
                  <span className="text-[#5A564E] flex items-center gap-2">
                    <Loader2 className="w-4 h-4 animate-spin text-[#9A6B19]" /> Checking Sepolia
                    ENSv2…
                  </span>
                )}
                {availability === "available" && (
                  <span className="text-[#1D4E89] font-semibold flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4" /> {formatFullEnsName(cleanLabel)} is
                    available!
                  </span>
                )}
                {availability === "taken" && (
                  <span className="text-[#8F1D1D] font-semibold flex items-center gap-2">
                    <AlertCircle className="w-4 h-4" /> {formatFullEnsName(cleanLabel)} is already
                    taken.
                  </span>
                )}
                {availability === "invalid" && (
                  <span className="text-[#9A6B19] font-medium">
                    Use 2–32 lowercase letters, numbers, or hyphens.
                  </span>
                )}
                {availability === "idle" && (
                  <span className="text-[#5A564E]">
                    Your ENS name automatically follows every wallet rotation.
                  </span>
                )}
              </div>
            </div>

            {/* Step 2: Seed Phrase */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="text-sm font-bold text-[#141619]">
                  2. Master recovery phrase
                </label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setMnemonic(generateNewSeedPhrase())}
                    className="text-xs font-semibold text-[#5A564E] hover:text-[#141619] flex items-center gap-1 px-2.5 py-1.5 rounded border border-[#C5BCAB] hover:border-[#141619] transition"
                  >
                    <RefreshCw className="w-3.5 h-3.5" /> New
                  </button>
                  <button
                    type="button"
                    onClick={handleCopySeed}
                    className="text-xs font-semibold text-[#141619] hover:bg-[#141619] hover:text-[#F4EFE6] flex items-center gap-1 px-2.5 py-1.5 rounded bg-[#EBE4D6] border border-[#141619]/30 transition"
                  >
                    {copiedSeed ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedSeed ? "Copied" : "Copy"}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 p-3 rounded-md bg-[#EBE4D6] border border-[#C5BCAB]">
                {words.map((word, idx) => (
                  <div
                    key={`${idx}-${word}`}
                    className="flex items-center gap-2 px-2.5 py-2 rounded bg-[#FFFCF6] border border-[#D9D0BE] text-xs font-mono"
                  >
                    <span className="text-[#8A8377] w-4 text-right">{idx + 1}.</span>
                    <span className="text-[#141619] font-semibold">{word}</span>
                  </div>
                ))}
              </div>

              {previewVault0 && (
                <div className="mt-2.5 flex items-center justify-between px-3.5 py-2.5 rounded-md bg-[#E8F0FA] border border-[#1D4E89]/30 text-xs">
                  <span className="text-[#1D4E89] font-semibold flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-[#1D4E89]" />
                    First Vault #0 (Hidden Key)
                  </span>
                  <span className="font-mono font-semibold text-[#141619]">
                    {previewVault0.slice(0, 8)}…{previewVault0.slice(-6)}
                  </span>
                </div>
              )}
            </div>

            {/* Pre-fund option */}
            <label className="flex items-center justify-between gap-4 p-4 rounded-md bg-[#EBE4D6] border border-[#C5BCAB] cursor-pointer hover:border-[#141619] transition">
              <div>
                <div className="text-sm font-bold text-[#141619]">
                  Pre-fund with 0.05 Sepolia ETH
                </div>
                <div className="text-xs text-[#5A564E] mt-0.5">
                  Instant testnet funds so you can try Send, Swap, Add LP &amp; Agent immediately
                </div>
              </div>
              <input
                type="checkbox"
                checked={fundOnCreate}
                onChange={(e) => setFundOnCreate(e.target.checked)}
                className="w-5 h-5 accent-[#141619] cursor-pointer shrink-0"
              />
            </label>

            {error && (
              <div className="p-3.5 rounded-md bg-[#F9ECEC] border border-[#8F1D1D]/45 text-[#8F1D1D] text-sm font-medium flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={Boolean(busyStep) || availability !== "available"}
              className="w-full py-3.5 rounded-md bg-[#141619] hover:bg-[#2E3238] disabled:opacity-40 disabled:cursor-not-allowed text-[#F4EFE6] font-bold text-base transition flex items-center justify-center gap-2"
            >
              {busyStep ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin text-[#E5C17B]" />
                  <span>{busyStep}</span>
                </>
              ) : (
                <>
                  <span>Launch Zetta Wallet</span>
                  <ArrowRight className="w-5 h-5" />
                </>
              )}
            </button>
          </form>
        ) : (
          <form onSubmit={handleRecoverWallet} className="space-y-5">
            <div>
              <label className="block text-sm font-bold text-[#141619] mb-2">
                12 or 24-word recovery phrase
              </label>
              <textarea
                rows={3}
                value={recoverMnemonic}
                onChange={(e) => setRecoverMnemonic(e.target.value)}
                placeholder="word1 word2 word3 ... word12"
                className="w-full rounded-md bg-[#F4EFE6] border border-[#141619]/30 focus:border-[#141619] focus:bg-[#FFFCF6] outline-none p-4 text-sm font-mono text-[#141619] placeholder:text-[#8A8377]"
              />
            </div>

            <div>
              <label className="block text-sm font-bold text-[#141619] mb-2">
                Your Zetta ENS name (optional)
              </label>
              <div className="relative flex items-center">
                <input
                  type="text"
                  value={recoverEns}
                  onChange={(e) => setRecoverEns(e.target.value)}
                  placeholder="alcor"
                  className="w-full rounded-md bg-[#F4EFE6] border border-[#141619]/30 focus:border-[#141619] focus:bg-[#FFFCF6] outline-none pl-4 pr-32 py-3 text-base text-[#141619] placeholder:text-[#8A8377]"
                />
                <span className="absolute right-4 text-sm font-mono font-semibold text-[#1D4E89]">
                  .{ZETTA_CONTRACTS.parentDomain}
                </span>
              </div>
              <p className="mt-2 text-xs text-[#5A564E]">
                No account database needed — Zetta scans Sepolia to find your current hidden vault.
              </p>
            </div>

            {error && (
              <div className="p-3.5 rounded-md bg-[#F9ECEC] border border-[#8F1D1D]/45 text-[#8F1D1D] text-sm font-medium flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={Boolean(busyStep)}
              className="w-full py-3.5 rounded-md bg-[#141619] hover:bg-[#2E3238] disabled:opacity-40 text-[#F4EFE6] font-bold text-base transition flex items-center justify-center gap-2"
            >
              {busyStep ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin text-[#E5C17B]" />
                  <span>{busyStep}</span>
                </>
              ) : (
                <>
                  <span>Recover Wallet</span>
                  <ArrowRight className="w-5 h-5" />
                </>
              )}
            </button>
          </form>
        )}
      </div>

      {/* Editorial 3-Column Binary Zeta Footer Notes */}
      <div className="mt-8 pt-6 border-t border-[#C5BCAB] grid grid-cols-1 md:grid-cols-3 gap-6 max-w-4xl w-full">
        <div className="md:pr-5 md:border-r md:border-[#C5BCAB]">
          <div className="text-xs font-mono font-semibold uppercase tracking-wider text-[#1D4E89] mb-1">
            I · Mizar &amp; Alcor (ζ UMa)
          </div>
          <div className="font-display text-base font-bold text-[#141619] mb-1">
            Hidden Companion Key
          </div>
          <p className="text-xs text-[#5A564E] leading-relaxed">
            Your active vault stays at nonce 0 with its public key concealed — just like Alcor
            hidden beside Mizar.
          </p>
        </div>
        <div className="md:pr-5 md:border-r md:border-[#C5BCAB]">
          <div className="text-xs font-mono font-semibold uppercase tracking-wider text-[#8F1D1D] mb-1">
            II · Eclipsing Binary (ζ Aur)
          </div>
          <div className="font-display text-base font-bold text-[#141619] mb-1">
            1-Tx Atomic Burn &amp; Sweep
          </div>
          <p className="text-xs text-[#5A564E] leading-relaxed">
            One EIP-7702 transaction executes your trade or send, empties the spent key to 0 wei,
            and moves every asset to the next twin.
          </p>
        </div>
        <div>
          <div className="text-xs font-mono font-semibold uppercase tracking-wider text-[#9A6B19] mb-1">
            III · Twin Solar Pair (ζ Ret)
          </div>
          <div className="font-display text-base font-bold text-[#141619] mb-1">
            One Permanent ENS Name
          </div>
          <p className="text-xs text-[#5A564E] leading-relaxed">
            Senders and AI agents always pay <span className="font-mono font-semibold text-[#141619]">.zetta.eth</span>{" "}
            — ENSv2 points automatically to each fresh vault.
          </p>
        </div>
      </div>
    </div>
  );
}
