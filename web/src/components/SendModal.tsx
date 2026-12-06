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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#141619]/65 backdrop-blur-sm p-4">
      <div className="w-full max-w-md zetta-card rounded-lg border-[#141619] p-6">
        <div className="flex items-center justify-between pb-4 mb-5 border-b border-[#D9D0BE]">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded bg-[#141619] flex items-center justify-center">
              <ArrowUpRight className="w-5 h-5 text-[#E5C17B]" />
            </div>
            <div>
              <h3 className="font-display text-xl font-bold text-[#141619]">Send Asset</h3>
              <p className="text-xs text-[#5A564E]">Auto-rotates to Vault #{currentVaultIndex + 1}</p>
            </div>
          </div>
          <button
            onClick={onClose}
            disabled={submitting}
            className="p-2 rounded text-[#5A564E] hover:text-[#141619] hover:bg-[#EBE4D6] transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-sm font-bold text-[#141619] mb-1.5">Asset</label>
            <select
              value={selectedAddr}
              onChange={(e) => {
                setSelectedAddr(e.target.value);
                setAmountInput("");
              }}
              className="w-full rounded-md bg-[#F4EFE6] border border-[#C5BCAB] px-4 py-3 text-sm font-medium text-[#141619] outline-none focus:border-[#141619]"
            >
              {coins.map((c) => (
                <option key={c.token.address} value={c.token.address} className="bg-[#FFFCF6]">
                  {c.token.symbol} — Balance: {Number(c.formatted).toFixed(5)}
                </option>
              ))}
            </select>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-sm font-bold text-[#141619]">Recipient (Address or ENS)</label>
              <button
                type="button"
                onClick={() => setRecipientInput("zetta.eth")}
                className="text-xs font-mono font-semibold text-[#9A6B19] hover:bg-[#141619] hover:text-[#F4EFE6] px-2.5 py-1 rounded bg-[#F6EDD9] border border-[#B7852B]/40 transition"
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
              className="w-full rounded-md bg-[#F4EFE6] border border-[#C5BCAB] focus:border-[#141619] focus:bg-[#FFFCF6] outline-none px-4 py-3 text-sm font-mono text-[#141619] placeholder:text-[#8A8377]"
            />
            <div className="mt-1.5 min-h-[20px] text-xs">
              {resolvingEns && (
                <span className="text-[#5A564E] flex items-center gap-1.5">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#9A6B19]" /> Resolving via ENSv2…
                </span>
              )}
              {!resolvingEns && recipientInput.includes(".") && resolvedRecipient && (
                <span className="text-[#1D4E89] font-mono font-semibold flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Resolved → {resolvedRecipient.slice(0, 8)}…{resolvedRecipient.slice(-6)}
                </span>
              )}
              {!resolvingEns && recipientInput.includes(".") && !resolvedRecipient && (
                <span className="text-[#8F1D1D] font-medium">ENS name not found on Sepolia.</span>
              )}
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-sm font-bold text-[#141619]">Amount</label>
              {selectedCoin && (
                <button
                  type="button"
                  onClick={() => setAmountInput(selectedCoin.formatted)}
                  className="text-xs font-mono font-semibold text-[#9A6B19] hover:underline"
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
              className="w-full rounded-md bg-[#F4EFE6] border border-[#C5BCAB] focus:border-[#141619] focus:bg-[#FFFCF6] outline-none px-4 py-3 text-base font-mono font-semibold text-[#141619] placeholder:text-[#8A8377]"
            />
          </div>

          <div className="p-3.5 rounded-md bg-[#E8F0FA] border border-[#1D4E89]/30 text-xs text-[#2E3238] leading-relaxed">
            <div className="flex items-center gap-1.5 text-[#1D4E89] font-bold mb-1">
              <ShieldCheck className="w-4 h-4 text-[#1D4E89]" />
              Automatic 1-Tx Quantum Rotation
            </div>
            Transfers all leftover coins, Uniswap LP NFTs &amp;{" "}
            <span className="font-mono font-semibold text-[#141619]">{fullEnsName || "ENS"}</span> to hidden Vault
            #{currentVaultIndex + 1} ({nextVaultAddress.slice(0, 6)}…{nextVaultAddress.slice(-4)}).
          </div>

          {error && (
            <div className="p-3 rounded-md bg-[#F9ECEC] border border-[#8F1D1D]/45 text-[#8F1D1D] text-xs font-medium flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting || !resolvedRecipient || !amountInput}
            className="w-full py-3.5 rounded-md bg-[#141619] hover:bg-[#2E3238] disabled:opacity-40 text-[#F4EFE6] font-bold text-sm transition flex items-center justify-center gap-2"
          >
            {submitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin text-[#E5C17B]" />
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
