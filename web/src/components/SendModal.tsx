"use client";

import React, { useEffect, useState } from "react";
import { isAddress, parseUnits, type Address } from "viem";
import {
  AlertCircle,
  ArrowUpRight,
  CheckCircle2,
  Loader2,
  ShieldCheck,
  X,
} from "lucide-react";
import { type DiscoveredCoin } from "@/lib/discovery";
import { resolveEnsViaUniversalResolver } from "@/lib/ens";
import { buildSendCalls, type EvmCall } from "@/lib/uniswap";

interface SendModalProps {
  coins: DiscoveredCoin[];
  fullEnsName: string;
  currentVaultIndex: number;
  nextVaultAddress: Address;
  onClose: () => void;
  onExecute: (params: {
    calls: EvmCall[];
    actionTitle: string;
    actionDetail: string;
  }) => Promise<void>;
}

export function SendModal({
  coins,
  fullEnsName,
  currentVaultIndex,
  nextVaultAddress,
  onClose,
  onExecute,
}: SendModalProps) {
  const sendableCoins = coins.filter((c) => c.balance > 0n);
  const defaultCoin = sendableCoins[0] ?? coins[0];

  const [selectedAddr, setSelectedAddr] = useState<string>(defaultCoin?.token.address ?? "");
  const [recipientInput, setRecipientInput] = useState("");
  const [resolvedRecipient, setResolvedRecipient] = useState<Address | null>(null);
  const [resolvingEns, setResolvingEns] = useState(false);
  const [amountInput, setAmountInput] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedCoin = coins.find((c) => c.token.address === selectedAddr) ?? defaultCoin;

  useEffect(() => {
    const trimmed = recipientInput.trim();
    setError(null);
    if (!trimmed) {
      setResolvedRecipient(null);
      return;
    }
    if (isAddress(trimmed)) {
      setResolvedRecipient(trimmed as Address);
      return;
    }
    if (trimmed.includes(".")) {
      setResolvingEns(true);
      const timer = setTimeout(async () => {
        try {
          const res = await resolveEnsViaUniversalResolver(trimmed);
          setResolvedRecipient(res.address);
        } catch {
          setResolvedRecipient(null);
        } finally {
          setResolvingEns(false);
        }
      }, 350);
      return () => clearTimeout(timer);
    }
    setResolvedRecipient(null);
  }, [recipientInput]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!selectedCoin) return;
    if (!resolvedRecipient) {
      setError("Enter a valid 0x address or registered Sepolia ENS name (e.g. bob.zetta.eth).");
      return;
    }
    let parsedAmount: bigint;
    try {
      parsedAmount = parseUnits(amountInput.trim(), selectedCoin.token.decimals);
    } catch {
      setError("Enter a valid numeric amount.");
      return;
    }
    if (parsedAmount <= 0n) {
      setError("Amount must be greater than zero.");
      return;
    }
    if (parsedAmount > selectedCoin.balance) {
      setError(`Insufficient ${selectedCoin.token.symbol} balance.`);
      return;
    }

    try {
      setSubmitting(true);
      const calls = buildSendCalls({
        token: selectedCoin.token,
        recipient: resolvedRecipient,
        amount: parsedAmount,
      });
      const recipientLabel = recipientInput.trim().includes(".")
        ? recipientInput.trim()
        : `${resolvedRecipient.slice(0, 6)}...${resolvedRecipient.slice(-4)}`;

      await onExecute({
        calls,
        actionTitle: `Sent ${amountInput.trim()} ${selectedCoin.token.symbol}`,
        actionDetail: `To ${recipientLabel} · Atomically swept rest & rotated ${fullEnsName || "vault"} to Vault #${currentVaultIndex + 1}`,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Transaction failed");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-md glass-card rounded-3xl p-6 shadow-2xl border-white/15">
        <div className="flex items-center justify-between mb-5">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-2xl bg-emerald-500/15 border border-emerald-500/25 flex items-center justify-center">
              <ArrowUpRight className="w-5 h-5 text-emerald-400" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-white">Send Asset</h3>
              <p className="text-xs text-slate-400">1-click atomic send &amp; quantum rotation</p>
            </div>
          </div>
          <button
            onClick={onClose}
            disabled={submitting}
            className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-white/5 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Asset selector */}
          <div>
            <label className="block text-xs font-medium text-slate-400 mb-1.5">Asset</label>
            <select
              value={selectedAddr}
              onChange={(e) => {
                setSelectedAddr(e.target.value);
                setAmountInput("");
              }}
              className="w-full rounded-2xl bg-obsidian-950 border border-white/10 px-4 py-3 text-sm text-white outline-none focus:border-emerald-400/60"
            >
              {coins.map((c) => (
                <option key={c.token.address} value={c.token.address}>
                  {c.token.symbol} — Balance: {Number(c.formatted).toFixed(5)}
                </option>
              ))}
            </select>
          </div>

          {/* Recipient (0x or ENS!) */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-medium text-slate-400">
                Recipient (Address or ENS Name)
              </label>
              <button
                type="button"
                onClick={() => setRecipientInput("zetta.eth")}
                className="text-[11px] font-mono text-sky-400 hover:text-sky-300 px-2 py-0.5 rounded-md bg-sky-500/10 border border-sky-500/20 transition"
              >
                Use zetta.eth
              </button>
            </div>
            <input
              type="text"
              value={recipientInput}
              onChange={(e) => setRecipientInput(e.target.value)}
              placeholder="bob.zetta.eth or 0x..."
              spellCheck={false}
              className="w-full rounded-2xl bg-obsidian-950 border border-white/10 focus:border-emerald-400/60 outline-none px-4 py-3 text-sm font-mono text-white placeholder:text-slate-600"
            />
            <div className="mt-1.5 min-h-[18px] text-xs">
              {resolvingEns && (
                <span className="text-slate-400 flex items-center gap-1.5">
                  <Loader2 className="w-3 h-3 animate-spin" /> Resolving via ENSv2 UniversalResolver...
                </span>
              )}
              {!resolvingEns && recipientInput.includes(".") && resolvedRecipient && (
                <span className="text-emerald-400 font-mono flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Resolved → {resolvedRecipient.slice(0, 8)}...{resolvedRecipient.slice(-6)}
                </span>
              )}
              {!resolvingEns && recipientInput.includes(".") && !resolvedRecipient && (
                <span className="text-amber-400">ENS name not found on Sepolia.</span>
              )}
            </div>
          </div>

          {/* Amount */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-medium text-slate-400">Amount</label>
              {selectedCoin && (
                <button
                  type="button"
                  onClick={() => setAmountInput(selectedCoin.formatted)}
                  className="text-xs text-emerald-400 hover:text-emerald-300 font-mono"
                >
                  Max: {Number(selectedCoin.formatted).toFixed(5)} {selectedCoin.token.symbol}
                </button>
              )}
            </div>
            <input
              type="text"
              inputMode="decimal"
              value={amountInput}
              onChange={(e) => setAmountInput(e.target.value)}
              placeholder="0.005"
              className="w-full rounded-2xl bg-obsidian-950 border border-white/10 focus:border-emerald-400/60 outline-none px-4 py-3 text-base font-mono text-white placeholder:text-slate-600"
            />
          </div>

          {/* Auto-Shield Preview */}
          <div className="p-3.5 rounded-2xl bg-emerald-500/[0.06] border border-emerald-500/20 text-xs text-slate-300 space-y-1">
            <div className="flex items-center gap-1.5 text-emerald-300 font-semibold">
              <ShieldCheck className="w-4 h-4" />
              Atomic Post-Quantum Rotation Included
            </div>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              In 1 EIP-7702 tx: executes transfer, sweeps all remaining coins &amp; Uniswap LP NFTs
              to fresh <span className="font-mono text-slate-200">Vault #{currentVaultIndex + 1}</span>{" "}
              ({nextVaultAddress.slice(0, 6)}...{nextVaultAddress.slice(-4)}), and rotates{" "}
              <span className="text-emerald-300">{fullEnsName || "ENS"}</span> automatically.
            </p>
          </div>

          {error && (
            <div className="p-3 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting || !resolvedRecipient || !amountInput}
            className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-400 hover:from-emerald-400 hover:to-teal-300 disabled:opacity-40 text-obsidian-950 font-semibold text-sm transition flex items-center justify-center gap-2"
          >
            {submitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Executing Atomic Send &amp; Rotate...</span>
              </>
            ) : (
              <span>Send &amp; Auto-Rotate Shield</span>
            )}
          </button>
        </form>
      </div>
    </div>
  );
}
