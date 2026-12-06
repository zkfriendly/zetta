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
      setError("Enter a valid 0x address or Sepolia ENS name (e.g. zetta.eth).");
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
        : `${resolvedRecipient.slice(0, 6)}…${resolvedRecipient.slice(-4)}`;

      await onExecute({
        calls,
        actionTitle: `Sent ${amountInput.trim()} ${selectedCoin.token.symbol}`,
        actionDetail: `To ${recipientLabel} · Rotated ${fullEnsName || "vault"} to Vault #${currentVaultIndex + 1}`,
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
      <div className="w-full max-w-md zetta-card rounded-2xl p-6">
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#F2C166]/15 flex items-center justify-center">
              <ArrowUpRight className="w-5 h-5 text-[#F2C166]" />
            </div>
            <div>
              <h3 className="text-lg font-bold text-white">Send Asset</h3>
              <p className="text-xs text-[#94A3B8]">Auto-rotates to Vault #{currentVaultIndex + 1}</p>
            </div>
          </div>
          <button
            onClick={onClose}
            disabled={submitting}
            className="p-2 rounded-lg text-[#94A3B8] hover:text-white hover:bg-white/5 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-sm font-semibold text-white mb-1.5">Asset</label>
            <select
              value={selectedAddr}
              onChange={(e) => {
                setSelectedAddr(e.target.value);
                setAmountInput("");
              }}
              className="w-full rounded-xl bg-[#090C14] border border-white/15 px-4 py-3 text-sm text-white outline-none focus:border-[#F2C166]"
            >
              {coins.map((c) => (
                <option key={c.token.address} value={c.token.address} className="bg-[#0E1320]">
                  {c.token.symbol} — Balance: {Number(c.formatted).toFixed(5)}
                </option>
              ))}
            </select>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-sm font-semibold text-white">Recipient (Address or ENS)</label>
              <button
                type="button"
                onClick={() => setRecipientInput("zetta.eth")}
                className="text-xs font-mono font-medium text-[#FAE0A8] hover:text-white px-2.5 py-1 rounded-md bg-[#F2C166]/12 border border-[#F2C166]/25 transition"
              >
                Use zetta.eth
              </button>
            </div>
            <input
              type="text"
              value={recipientInput}
              onChange={(e) => setRecipientInput(e.target.value)}
              placeholder="alcor.zetta.eth or 0x…"
              spellCheck={false}
              className="w-full rounded-xl bg-[#090C14] border border-white/15 focus:border-[#F2C166] outline-none px-4 py-3 text-sm font-mono text-white placeholder:text-[#64748B]"
            />
            <div className="mt-1.5 min-h-[20px] text-xs">
              {resolvingEns && (
                <span className="text-[#94A3B8] flex items-center gap-1.5">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#F2C166]" /> Resolving via ENSv2…
                </span>
              )}
              {!resolvingEns && recipientInput.includes(".") && resolvedRecipient && (
                <span className="text-[#7BB6FF] font-mono flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Resolved → {resolvedRecipient.slice(0, 8)}…{resolvedRecipient.slice(-6)}
                </span>
              )}
              {!resolvingEns && recipientInput.includes(".") && !resolvedRecipient && (
                <span className="text-rose-400">ENS name not found on Sepolia.</span>
              )}
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-sm font-semibold text-white">Amount</label>
              {selectedCoin && (
                <button
                  type="button"
                  onClick={() => setAmountInput(selectedCoin.formatted)}
                  className="text-xs font-mono text-[#FAE0A8] hover:text-white"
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
              placeholder="0.002"
              className="w-full rounded-xl bg-[#090C14] border border-white/15 focus:border-[#F2C166] outline-none px-4 py-3 text-base font-mono text-white placeholder:text-[#64748B]"
            />
          </div>

          <div className="p-3.5 rounded-xl bg-[#7BB6FF]/10 border border-[#7BB6FF]/25 text-xs text-[#CBD5E1] leading-relaxed">
            <div className="flex items-center gap-1.5 text-white font-semibold mb-1">
              <ShieldCheck className="w-4 h-4 text-[#7BB6FF]" />
              Automatic 1-Tx Quantum Rotation
            </div>
            Transfers all leftover coins, Uniswap LP NFTs &amp;{" "}
            <span className="font-mono text-[#FAE0A8]">{fullEnsName || "ENS"}</span> to hidden Vault
            #{currentVaultIndex + 1} ({nextVaultAddress.slice(0, 6)}…{nextVaultAddress.slice(-4)}).
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-rose-500/12 border border-rose-500/35 text-rose-200 text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting || !resolvedRecipient || !amountInput}
            className="w-full py-3.5 rounded-xl bg-[#F2C166] hover:bg-[#F7CF82] disabled:opacity-40 text-[#080B12] font-bold text-sm transition flex items-center justify-center gap-2"
          >
            {submitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Sending &amp; Rotating Shield…</span>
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
