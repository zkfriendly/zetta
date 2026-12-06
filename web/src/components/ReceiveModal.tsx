"use client";

import React, { useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { type Address } from "viem";
import {
  Check,
  Compass,
  Copy,
  Download,
  ExternalLink,
  Loader2,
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
      <div className="w-full max-w-md star-plate reticle-corners rounded-xl p-6">
        <div className="flex items-center justify-between mb-5">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-[#7EB2FF]/12 border border-[#7EB2FF]/30 flex items-center justify-center">
              <Download className="w-4 h-4 text-[#B8D5FF]" />
            </div>
            <div>
              <h3 className="font-serif text-xl font-semibold text-[#FFF6E3]">Receive Funds</h3>
              <p className="text-[11px] font-mono text-[#9A9387]">
                Share your fixed ENSv2 barycenter
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded text-[#8E877B] hover:text-[#FFF6E3] hover:bg-white/5 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-4">
          {fullEnsName && (
            <div className="p-4 rounded-lg bg-[#E8B968]/[0.08] border border-[#E8B968]/32">
              <div className="flex items-center justify-between mb-1.5 text-[10px] font-mono uppercase tracking-[0.14em]">
                <span className="text-[#E8B968] flex items-center gap-1.5">
                  <Compass className="w-3.5 h-3.5" /> Fixed ENSv2 Coordinate
                </span>
                <span className="text-[#D5C9B4]">Auto-Rotates</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-lg font-mono font-medium text-[#FFF6E3] truncate">
                  {fullEnsName}
                </span>
                <button
                  onClick={() => copyText(fullEnsName, "ens")}
                  className="px-3 py-1.5 rounded bg-[#E8B968]/18 hover:bg-[#E8B968]/28 text-[#FFF6E3] text-xs font-mono flex items-center gap-1.5 shrink-0 transition"
                >
                  {copiedField === "ens" ? (
                    <Check className="w-3.5 h-3.5 text-[#E8B968]" />
                  ) : (
                    <Copy className="w-3.5 h-3.5 text-[#E8B968]" />
                  )}
                  {copiedField === "ens" ? "Copied" : "Copy"}
                </button>
              </div>
              <p className="mt-2 text-[11px] text-[#9A9387] leading-relaxed">
                Senders always use <span className="text-[#FFF6E3] font-mono">{fullEnsName}</span>{" "}
                — ENSv2 automatically routes every deposit to your newest veiled star.
              </p>
            </div>
          )}

          <div className="flex flex-col items-center p-5 rounded-lg bg-[#07070F] border border-[#E8B968]/16">
            <div className="p-3 rounded-lg bg-[#FFF6E3]">
              <QRCodeSVG value={activeVaultAddress} size={152} level="M" bgColor="#FFF6E3" fgColor="#06060B" />
            </div>
            <div className="mt-3 flex items-center gap-1.5 text-xs font-mono text-[#B8D5FF]">
              <Sparkles className="w-3.5 h-3.5 text-[#7EB2FF]" />
              Vault #{activeVaultIndex} · Nonce 0 · PubKey Veiled
            </div>
            <button
              onClick={() => copyText(activeVaultAddress, "addr")}
              className="mt-2 px-3 py-1.5 rounded bg-[#11111F] hover:bg-[#19192E] border border-[#E8B968]/18 text-xs font-mono text-[#D5C9B4] flex items-center gap-2 transition"
            >
              <span>
                {activeVaultAddress.slice(0, 12)}…{activeVaultAddress.slice(-10)}
              </span>
              {copiedField === "addr" ? (
                <Check className="w-3.5 h-3.5 text-[#E8B968]" />
              ) : (
                <Copy className="w-3.5 h-3.5 text-[#8E877B]" />
              )}
            </button>
          </div>

          <div className="p-3.5 rounded-lg bg-[#0A0A14] border border-[#7EB2FF]/22 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-xs font-semibold text-[#FFF6E3]">Sepolia Demo Faucet</div>
                <div className="text-[11px] text-[#8E877B]">
                  Send 0.05 Sepolia ETH from your .env funding wallet
                </div>
              </div>
              <button
                onClick={handleFaucet}
                disabled={fauceting}
                className="px-3.5 py-2 rounded-md bg-[#7EB2FF]/15 hover:bg-[#7EB2FF]/25 border border-[#7EB2FF]/35 text-[#E5F0FF] text-xs font-mono font-semibold flex items-center gap-1.5 shrink-0 transition disabled:opacity-50"
              >
                {fauceting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5 text-[#B8D5FF]" />
                )}
                {fauceting ? "Sending…" : "+0.05 ETH"}
              </button>
            </div>
            {faucetTx && (
              <a
                href={`${ETHERSCAN_SEPOLIA}/tx/${faucetTx}`}
                target="_blank"
                rel="noreferrer"
                className="text-[11px] font-mono text-[#E8B968] hover:text-[#FFF6E3] flex items-center gap-1"
              >
                ✓ +0.05 Sepolia ETH received! View tx <ExternalLink className="w-3 h-3" />
              </a>
            )}
            {faucetErr && <div className="text-[11px] text-[#EB8A72]">{faucetErr}</div>}
          </div>
        </div>
      </div>
    </div>
  );
}
