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
      <div className="w-full max-w-md zetta-card rounded-2xl p-6">
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#7BB6FF]/15 flex items-center justify-center">
              <Download className="w-5 h-5 text-[#7BB6FF]" />
            </div>
            <div>
              <h3 className="text-lg font-bold text-white">Receive Funds</h3>
              <p className="text-xs text-[#94A3B8]">Share your permanent ENSv2 name</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-lg text-[#94A3B8] hover:text-white hover:bg-white/5 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="space-y-4">
          {fullEnsName && (
            <div className="p-4 rounded-xl bg-[#F2C166]/10 border border-[#F2C166]/30">
              <div className="flex items-center justify-between text-xs mb-1.5">
                <span className="font-semibold text-[#FAE0A8]">Permanent ENS Name (Recommended)</span>
                <span className="font-mono text-[#CBD5E1]">Auto-updates</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-base font-mono font-bold text-white truncate">
                  {fullEnsName}
                </span>
                <button
                  onClick={() => copyText(fullEnsName, "ens")}
                  className="px-3 py-1.5 rounded-lg bg-[#F2C166] hover:bg-[#F7CF82] text-[#080B12] text-xs font-bold flex items-center gap-1.5 shrink-0 transition"
                >
                  {copiedField === "ens" ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedField === "ens" ? "Copied" : "Copy"}
                </button>
              </div>
            </div>
          )}

          <div className="flex flex-col items-center p-5 rounded-xl bg-[#090C14] border border-white/10">
            <div className="p-3 rounded-xl bg-white">
              <QRCodeSVG value={activeVaultAddress} size={156} level="M" />
            </div>
            <div className="mt-3 flex items-center gap-1.5 text-xs font-semibold text-[#7BB6FF]">
              <ShieldCheck className="w-4 h-4" />
              Vault #{activeVaultIndex} · Nonce 0 · Hidden Public Key
            </div>
            <button
              onClick={() => copyText(activeVaultAddress, "addr")}
              className="mt-2 px-3.5 py-2 rounded-lg bg-[#121829] hover:bg-[#1B253E] border border-white/10 text-xs font-mono text-[#E2E8F0] flex items-center gap-2 transition"
            >
              <span>
                {activeVaultAddress.slice(0, 12)}…{activeVaultAddress.slice(-10)}
              </span>
              {copiedField === "addr" ? (
                <Check className="w-3.5 h-3.5 text-[#F2C166]" />
              ) : (
                <Copy className="w-3.5 h-3.5 text-[#94A3B8]" />
              )}
            </button>
          </div>

          <div className="p-4 rounded-xl bg-[#121829] border border-white/10 space-y-2">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-sm font-semibold text-white">Sepolia Demo Faucet</div>
                <div className="text-xs text-[#94A3B8]">
                  Sends 0.05 Sepolia ETH from your .env funding wallet
                </div>
              </div>
              <button
                onClick={handleFaucet}
                disabled={fauceting}
                className="px-3.5 py-2 rounded-xl bg-[#7BB6FF] hover:bg-[#9CC9FF] text-[#080B12] text-xs font-bold flex items-center gap-1.5 shrink-0 transition disabled:opacity-50"
              >
                {fauceting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                {fauceting ? "Sending…" : "+0.05 ETH"}
              </button>
            </div>
            {faucetTx && (
              <a
                href={`${ETHERSCAN_SEPOLIA}/tx/${faucetTx}`}
                target="_blank"
                rel="noreferrer"
                className="text-xs font-mono text-[#FAE0A8] hover:text-white flex items-center gap-1"
              >
                ✓ +0.05 Sepolia ETH received! View tx <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
            {faucetErr && <div className="text-xs text-rose-400">{faucetErr}</div>}
          </div>
        </div>
      </div>
    </div>
  );
}
