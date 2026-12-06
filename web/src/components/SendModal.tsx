"use client";

import React, { useEffect, useState } from "react";
import { isAddress, parseUnits, type Address } from "viem";
import {
  AlertCircle,
  ArrowUpRight,
  CheckCircle2,
  Loader2,
  Orbit,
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
      setError("Enter a valid 0x address or registered Sepolia ENS name (e.g. zetta.eth).");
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
      <div className="w-full max-w-md star-plate reticle-corners rounded-xl p-6">
        <div className="flex items-center justify-between mb-5">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-[#E8B968]/12 border border-[#E8B968]/30 flex items-center justify-center">
              <ArrowUpRight className="w-4 h-4 text-[#E8B968]" />
            </div>
            <div>
              <h3 className="font-serif text-xl font-semibold text-[#FFF6E3]">Send Asset</h3>
              <p className="text-[11px] font-mono text-[#9A9387]">
                1-click atomic send &amp; binary eclipse
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            disabled={submitting}
            className="p-2 rounded text-[#8E877B] hover:text-[#FFF6E3] hover:bg-white/5 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block font-mono text-[10px] uppercase tracking-[0.16em] text-[#B8AE9A] mb-1.5">
              Asset
            </label>
            <select
              value={selectedAddr}
              onChange={(e) => {
                setSelectedAddr(e.target.value);
                setAmountInput("");
              }}
              className="w-full rounded-lg bg-[#07070F] border border-[#E8B968]/22 px-3.5 py-3 text-sm text-[#FFF6E3] outline-none focus:border-[#E8B968]"
            >
              {coins.map((c) => (
                <option key={c.token.address} value={c.token.address} className="bg-[#0B0B14]">
                  {c.token.symbol} — Balance: {Number(c.formatted).toFixed(5)}
                </option>
              ))}
            </select>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#B8AE9A]">
                Recipient (Address or ENSv2)
              </label>
              <button
                type="button"
                onClick={() => setRecipientInput("zetta.eth")}
                className="text-[11px] font-mono text-[#E8B968] hover:text-[#FFF6E3] px-2 py-0.5 rounded bg-[#E8B968]/10 border border-[#E8B968]/25 transition"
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
              className="w-full rounded-lg bg-[#07070F] border border-[#E8B968]/22 focus:border-[#E8B968] outline-none px-3.5 py-3 text-sm font-mono text-[#FFF6E3] placeholder:text-[#5A554E]"
            />
            <div className="mt-1.5 min-h-[18px] text-xs font-mono">
              {resolvingEns && (
                <span className="text-[#9A9387] flex items-center gap-1.5">
                  <Loader2 className="w-3 h-3 animate-spin text-[#E8B968]" /> Resolving via ENSv2…
                </span>
              )}
              {!resolvingEns && recipientInput.includes(".") && resolvedRecipient && (
                <span className="text-[#B8D5FF] flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#7EB2FF]" />
                  Resolved → {resolvedRecipient.slice(0, 8)}…{resolvedRecipient.slice(-6)}
                </span>
              )}
              {!resolvingEns && recipientInput.includes(".") && !resolvedRecipient && (
                <span className="text-[#EB8A72]">ENS name not found on Sepolia.</span>
              )}
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#B8AE9A]">
                Amount
              </label>
              {selectedCoin && (
                <button
                  type="button"
                  onClick={() => setAmountInput(selectedCoin.formatted)}
                  className="text-xs text-[#E8B968] hover:text-[#FFF6E3] font-mono"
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
              className="w-full rounded-lg bg-[#07070F] border border-[#E8B968]/22 focus:border-[#E8B968] outline-none px-3.5 py-3 text-base font-mono text-[#FFF6E3] placeholder:text-[#5A554E]"
            />
          </div>

          <div className="p-3.5 rounded-lg bg-[#7EB2FF]/[0.06] border border-[#7EB2FF]/22 text-xs space-y-1">
            <div className="flex items-center gap-1.5 text-[#B8D5FF] font-mono text-[11px] font-semibold">
              <Orbit className="w-3.5 h-3.5 text-[#E8B968]" />
              ATOMIC BINARY HANDOFF (1 EIP-7702 TX)
            </div>
            <p className="text-[11px] text-[#9A9387] leading-relaxed">
              Executes transfer, sweeps all coins &amp; Uniswap LP NFTs to veiled{" "}
              <span className="font-mono text-[#E5F0FF]">Vault #{currentVaultIndex + 1}</span> (
              {nextVaultAddress.slice(0, 6)}…{nextVaultAddress.slice(-4)}), and rotates{" "}
              <span className="text-[#E8B968]">{fullEnsName || "ENS"}</span> automatically.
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
            disabled={submitting || !resolvedRecipient || !amountInput}
            className="w-full py-3.5 rounded-lg bg-gradient-to-r from-[#E8B968] via-[#F2CE88] to-[#D9A24B] hover:brightness-105 disabled:opacity-35 text-[#090912] font-semibold text-sm transition flex items-center justify-center gap-2"
          >
            {submitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Executing Atomic Send &amp; Rotate…</span>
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
