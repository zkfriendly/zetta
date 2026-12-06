"use client";

import React, { useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { type Address } from "viem";
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Loader2,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import { ETHERSCAN_SEPOLIA } from "@/lib/config";

interface ReceiveModalProps {
  fullEnsName: string;
  activeVaultAddress: Address;
  activeVaultIndex: number;
  onClose: () => void;
  onRefresh: () => Promise<void>;
}

export function ReceiveModal({
  fullEnsName,
  activeVaultAddress,
  activeVaultIndex,
  onClose,
  onRefresh,
}: ReceiveModalProps) {
  const [copiedField, setCopiedField] = useState<"ens" | "addr" | null>(null);
  const [fauceting, setFauceting] = useState(false);
  const [faucetTx, setFaucetTx] = useState<string | null>(null);
  const [faucetErr, setFaucetErr] = useState<string | null>(null);

  const copyText = (text: string, field: "ens" | "addr") => {
    navigator.clipboard.writeText(text);
    setCopiedField(field);
    setTimeout(() => setCopiedField(null), 1800);
  };

  const handleFaucet = async () => {
    setFaucetErr(null);
    setFaucetTx(null);
    try {
      setFauceting(true);
      const res = await fetch("/api/faucet", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ recipient: activeVaultAddress, amountEth: "0.05" }),
      });
      const data = (await res.json()) as { txHash?: string; error?: string };
      if (!res.ok) throw new Error(data.error || "Faucet failed");
      setFaucetTx(data.txHash ?? null);
      await onRefresh();
    } catch (err) {
      setFaucetErr(err instanceof Error ? err.message : "Faucet failed");
    } finally {
      setFauceting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-md glass-card rounded-3xl p-6 shadow-2xl border-white/15">
        <div className="flex items-center justify-between mb-5">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-2xl bg-sky-500/15 border border-sky-500/25 flex items-center justify-center">
              <Download className="w-5 h-5 text-sky-400" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-white">Receive Funds</h3>
              <p className="text-xs text-slate-400">Share your permanent ENSv2 name</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-white/5 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="space-y-4">
          {/* Primary ENS Identity Box */}
          {fullEnsName && (
            <div className="p-4 rounded-2xl bg-emerald-500/[0.08] border border-emerald-500/30">
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-emerald-300">
                  Permanent ENS Address (Recommended)
                </span>
                <span className="text-[10px] font-mono text-emerald-300/80">Auto-Updates</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-lg font-semibold font-mono text-white truncate">
                  {fullEnsName}
                </span>
                <button
                  onClick={() => copyText(fullEnsName, "ens")}
                  className="px-3 py-1.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 text-xs font-medium flex items-center gap-1.5 shrink-0 transition"
                >
                  {copiedField === "ens" ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedField === "ens" ? "Copied" : "Copy"}
                </button>
              </div>
              <p className="mt-2 text-[11px] text-slate-400 leading-relaxed">
                Senders only ever need <span className="text-slate-200 font-mono">{fullEnsName}</span> — it
                automatically points to your newest unexposed vault after every tx.
              </p>
            </div>
          )}

          {/* QR Code for current unexposed vault */}
          <div className="flex flex-col items-center p-5 rounded-2xl bg-obsidian-950 border border-white/10">
            <div className="p-3 rounded-2xl bg-white">
              <QRCodeSVG value={activeVaultAddress} size={156} level="M" />
            </div>
            <div className="mt-3 flex items-center gap-1.5 text-xs text-emerald-400 font-medium">
              <ShieldCheck className="w-4 h-4" />
              Vault #{activeVaultIndex} · Nonce 0 · PubKey Hidden
            </div>
            <button
              onClick={() => copyText(activeVaultAddress, "addr")}
              className="mt-2 px-3 py-1.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 text-xs font-mono text-slate-300 flex items-center gap-2 transition"
            >
              <span>
                {activeVaultAddress.slice(0, 12)}...{activeVaultAddress.slice(-10)}
              </span>
              {copiedField === "addr" ? (
                <Check className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <Copy className="w-3.5 h-3.5 text-slate-400" />
              )}
            </button>
          </div>

          {/* 1-Click Sepolia Demo Faucet */}
          <div className="p-3.5 rounded-2xl bg-white/[0.03] border border-white/[0.08] space-y-2.5">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-xs font-semibold text-white">Sepolia Demo Faucet</div>
                <div className="text-[11px] text-slate-400">
                  Simulate an incoming deposit directly to your shielded vault
                </div>
              </div>
              <button
                onClick={handleFaucet}
                disabled={fauceting}
                className="px-3.5 py-2 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/30 text-sky-200 text-xs font-semibold flex items-center gap-1.5 shrink-0 transition disabled:opacity-50"
              >
                {fauceting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                {fauceting ? "Sending..." : "+0.05 ETH"}
              </button>
            </div>
            {faucetTx && (
              <a
                href={`${ETHERSCAN_SEPOLIA}/tx/${faucetTx}`}
                target="_blank"
                rel="noreferrer"
                className="text-[11px] font-mono text-emerald-400 hover:text-emerald-300 flex items-center gap-1"
              >
                ✓ +0.05 Sepolia ETH received! View tx <ExternalLink className="w-3 h-3" />
              </a>
            )}
            {faucetErr && <div className="text-[11px] text-rose-400">{faucetErr}</div>}
          </div>
        </div>
      </div>
    </div>
  );
}
