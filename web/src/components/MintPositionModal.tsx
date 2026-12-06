"use client";

import React, { useState } from "react";
import { parseEther, type Address } from "viem";
import {
  AlertCircle,
  Droplets,
  Loader2,
  Orbit,
  Sparkles,
  X,
} from "lucide-react";
import { FAMOUS_UNISWAP_TOKENS } from "@/lib/config";
import { buildUniswapZapMintPositionCalls, type EvmCall } from "@/lib/uniswap";

interface MintPositionModalProps {
  ethBalance: bigint;
  fullEnsName: string;
  currentVaultAddress: Address;
  currentVaultIndex: number;
  nextVaultAddress: Address;
  onClose: () => void;
  onExecute: (params: {
    calls: EvmCall[];
    actionTitle: string;
    actionDetail: string;
  }) => Promise<void>;
}

const LP_POOLS = [
  { symbol: "UNI", label: "WETH / UNI", fee: 3000, feeLabel: "0.30%" },
  { symbol: "LINK", label: "WETH / LINK", fee: 3000, feeLabel: "0.30%" },
  { symbol: "USDC", label: "WETH / USDC", fee: 500, feeLabel: "0.05%" },
  { symbol: "DAI", label: "WETH / DAI", fee: 3000, feeLabel: "0.30%" },
];

export function MintPositionModal({
  ethBalance,
  fullEnsName,
  currentVaultAddress,
  currentVaultIndex,
  nextVaultAddress,
  onClose,
  onExecute,
}: MintPositionModalProps) {
  const [selectedSymbol, setSelectedSymbol] = useState("UNI");
  const [ethAmountStr, setEthAmountStr] = useState("0.01");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedPool = LP_POOLS.find((p) => p.symbol === selectedSymbol) ?? LP_POOLS[0];

  const handleMint = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const pairToken = FAMOUS_UNISWAP_TOKENS.find((t) => t.symbol === selectedPool.symbol);
    if (!pairToken) return;

    let amountWei: bigint;
    try {
      amountWei = parseEther(ethAmountStr.trim());
    } catch {
      setError("Enter a valid ETH amount.");
      return;
    }
    if (amountWei <= 0n || amountWei > ethBalance) {
      setError("Insufficient ETH balance for this LP Zap.");
      return;
    }

    try {
      setSubmitting(true);
      const { calls, tickLower, tickUpper } = await buildUniswapZapMintPositionCalls({
        pairToken,
        fee: selectedPool.fee,
        ethAmountTotal: amountWei,
        currentVault: currentVaultAddress,
        nextVault: nextVaultAddress,
      });

      await onExecute({
        calls,
        actionTitle: `Minted Uniswap V3 ${selectedPool.label} LP NFT`,
        actionDetail: `Zapped ${ethAmountStr} ETH into active range [${tickLower}, ${tickUpper}] straight into Vault #${currentVaultIndex + 1}`,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to mint Uniswap V3 position");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
      <div className="w-full max-w-md star-plate reticle-corners rounded-xl p-6">
        <div className="flex items-center justify-between mb-5">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-[#7EB2FF]/12 border border-[#7EB2FF]/30 flex items-center justify-center">
              <Droplets className="w-4 h-4 text-[#B8D5FF]" />
            </div>
            <div>
              <h3 className="font-serif text-xl font-semibold text-[#FFF6E3]">
                1-Click Uniswap V3 LP
              </h3>
              <p className="text-[11px] font-mono text-[#9A9387]">
                Atomic ETH Zap → LP NFT → Veiled Twin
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

        <form onSubmit={handleMint} className="space-y-4">
          <div>
            <label className="block font-mono text-[10px] uppercase tracking-[0.16em] text-[#B8AE9A] mb-2">
              Select Liquid Sepolia Pool
            </label>
            <div className="grid grid-cols-2 gap-2">
              {LP_POOLS.map((pool) => (
                <button
                  key={pool.symbol}
                  type="button"
                  onClick={() => setSelectedSymbol(pool.symbol)}
                  className={`p-3 rounded-lg border text-left transition ${
                    selectedSymbol === pool.symbol
                      ? "bg-[#7EB2FF]/14 border-[#7EB2FF]/50 text-[#FFF6E3]"
                      : "bg-[#07070F] border-[#E8B968]/16 text-[#9A9387] hover:text-[#FFF6E3]"
                  }`}
                >
                  <div className="font-serif text-base font-semibold">{pool.label}</div>
                  <div className="text-[11px] font-mono text-[#E8B968] mt-0.5">
                    {pool.feeLabel} fee tier
                  </div>
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block font-mono text-[10px] uppercase tracking-[0.16em] text-[#B8AE9A] mb-1.5">
              Total ETH to Zap (50% WETH / 50% {selectedPool.symbol})
            </label>
            <input
              type="text"
              inputMode="decimal"
              value={ethAmountStr}
              onChange={(e) => setEthAmountStr(e.target.value)}
              placeholder="0.01"
              className="w-full rounded-lg bg-[#07070F] border border-[#7EB2FF]/25 focus:border-[#7EB2FF] outline-none px-3.5 py-3 text-base font-mono text-[#FFF6E3]"
            />
          </div>

          <div className="p-3.5 rounded-lg bg-[#7EB2FF]/[0.06] border border-[#7EB2FF]/22 text-[11px] text-[#9A9387] space-y-1.5">
            <div className="flex items-center gap-1.5 text-[#B8D5FF] font-mono font-semibold">
              <Orbit className="w-3.5 h-3.5 text-[#E8B968]" />
              5-STEP DEFI ZAP + FULL VAULT ROTATION IN 1 TX
            </div>
            <p className="leading-relaxed">
              Swaps half to {selectedPool.symbol}, wraps half to WETH, mints an in-range Uniswap V3
              LP NFT straight into{" "}
              <span className="font-mono text-[#E5F0FF]">Vault #{currentVaultIndex + 1}</span>,
              sweeps leftover dust, and rotates{" "}
              <span className="text-[#E8B968]">{fullEnsName || "ENS"}</span>.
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
            disabled={submitting}
            className="w-full py-3.5 rounded-lg bg-gradient-to-r from-[#7EB2FF] to-[#B8D5FF] hover:brightness-105 disabled:opacity-40 text-[#070812] font-semibold text-sm transition flex items-center justify-center gap-2"
          >
            {submitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Zapping &amp; Minting LP NFT…</span>
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4" />
                <span>Mint Uniswap V3 Position &amp; Rotate</span>
              </>
            )}
          </button>
        </form>
      </div>
    </div>
  );
}
