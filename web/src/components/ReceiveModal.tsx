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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#141619]/65 backdrop-blur-sm p-4">
      <div className="w-full max-w-md zetta-card rounded-lg border-[#141619] p-6">
        <div className="flex items-center justify-between pb-4 mb-5 border-b border-[#D9D0BE]">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded bg-[#E8F0FA] border border-[#1D4E89]/30 flex items-center justify-center">
              <Download className="w-5 h-5 text-[#1D4E89]" />
            </div>
            <div>
              <h3 className="font-display text-xl font-bold text-[#141619]">Receive Funds</h3>
              <p className="text-xs text-[#5A564E]">Share your permanent ENSv2 name</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded text-[#5A564E] hover:text-[#141619] hover:bg-[#EBE4D6] transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="space-y-4">
          {fullEnsName && (
            <div className="p-4 rounded-md bg-[#F6EDD9] border border-[#B7852B]/45">
              <div className="flex items-center justify-between text-xs mb-1.5">
                <span className="font-bold text-[#9A6B19]">Permanent ENS Name (Recommended)</span>
                <span className="font-mono text-[#5A564E]">Auto-updates</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-base font-mono font-bold text-[#141619] truncate">
                  {fullEnsName}
                </span>
                <button
                  onClick={() => copyText(fullEnsName, "ens")}
                  className="px-3 py-1.5 rounded bg-[#141619] hover:bg-[#2E3238] text-[#F4EFE6] text-xs font-bold flex items-center gap-1.5 shrink-0 transition"
                >
                  {copiedField === "ens" ? <Check className="w-3.5 h-3.5 text-[#E5C17B]" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedField === "ens" ? "Copied" : "Copy"}
                </button>
              </div>
            </div>
          )}

          <div className="flex flex-col items-center p-5 rounded-md bg-[#F4EFE6] border border-[#C5BCAB]">
            <div className="p-3 rounded bg-white border border-[#141619]/20">
              <QRCodeSVG value={activeVaultAddress} size={156} level="M" />
            </div>
            <div className="mt-3 flex items-center gap-1.5 text-xs font-bold text-[#1D4E89]">
              <ShieldCheck className="w-4 h-4" />
              Vault #{activeVaultIndex} · Nonce 0 · Hidden Public Key
            </div>
            <button
              onClick={() => copyText(activeVaultAddress, "addr")}
              className="mt-2 px-3.5 py-2 rounded bg-[#FFFCF6] hover:bg-[#EBE4D6] border border-[#C5BCAB] text-xs font-mono font-semibold text-[#141619] flex items-center gap-2 transition"
            >
              <span>
                {activeVaultAddress.slice(0, 12)}…{activeVaultAddress.slice(-10)}
              </span>
              {copiedField === "addr" ? (
                <Check className="w-3.5 h-3.5 text-[#1D4E89]" />
              ) : (
                <Copy className="w-3.5 h-3.5 text-[#5A564E]" />
              )}
            </button>
          </div>

          <div className="p-4 rounded-md bg-[#EBE4D6] border border-[#C5BCAB] space-y-2">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-sm font-bold text-[#141619]">Sepolia Demo Faucet</div>
                <div className="text-xs text-[#5A564E]">
                  Sends 0.05 Sepolia ETH from your server funding wallet
                </div>
              </div>
              <button
                onClick={handleFaucet}
                disabled={fauceting}
                className="px-3.5 py-2 rounded bg-[#141619] hover:bg-[#2E3238] text-[#F4EFE6] text-xs font-bold flex items-center gap-1.5 shrink-0 transition disabled:opacity-50"
              >
                {fauceting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#E5C17B]" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5 text-[#E5C17B]" />
                )}
                {fauceting ? "Sending…" : "+0.05 ETH"}
              </button>
            </div>
            {faucetTx && (
              <a
                href={`${ETHERSCAN_SEPOLIA}/tx/${faucetTx}`}
                target="_blank"
                rel="noreferrer"
                className="text-xs font-mono font-semibold text-[#1D4E89] hover:underline flex items-center gap-1"
              >
                ✓ +0.05 Sepolia ETH received! View tx <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
            {faucetErr && <div className="text-xs font-medium text-[#8F1D1D]">{faucetErr}</div>}
          </div>
        </div>
      </div>
    </div>
  );
}
