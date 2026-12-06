"use client";

import React, { useState } from "react";
import { parseEther, type Address } from "viem";
import {
  AlertCircle,
  Droplets,
  Loader2,
  ShieldCheck,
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
        actionDetail: `Zapped ${ethAmountStr} ETH into active range [${tickLower}, ${tickUpper}] into Vault #${currentVaultIndex + 1}`,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to mint Uniswap V3 position");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-md zetta-card rounded-2xl p-6">
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#7BB6FF]/15 flex items-center justify-center">
              <Droplets className="w-5 h-5 text-[#7BB6FF]" />
            </div>
            <div>
              <h3 className="text-lg font-bold text-white">Add Uniswap V3 Liquidity</h3>
              <p className="text-xs text-[#94A3B8]">1-Click ETH Zap → LP NFT → Hidden Vault</p>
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

        <form onSubmit={handleMint} className="space-y-4">
          <div>
            <label className="block text-sm font-semibold text-white mb-2">Select Pool</label>
            <div className="grid grid-cols-2 gap-2.5">
              {LP_POOLS.map((pool) => (
                <button
                  key={pool.symbol}
                  type="button"
                  onClick={() => setSelectedSymbol(pool.symbol)}
                  className={`p-3.5 rounded-xl border text-left transition ${
                    selectedSymbol === pool.symbol
                      ? "bg-[#182442] border-[#7BB6FF] text-white"
                      : "bg-[#090C14] border-white/10 text-[#A3B0C6] hover:text-white"
                  }`}
                >
                  <div className="text-sm font-bold">{pool.label}</div>
                  <div className="text-xs font-mono text-[#FAE0A8] mt-0.5">
                    {pool.feeLabel} fee tier
                  </div>
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-sm font-semibold text-white mb-1.5">
              Total ETH to Zap (auto-split 50/50)
            </label>
            <input
              type="text"
              inputMode="decimal"
              value={ethAmountStr}
              onChange={(e) => setEthAmountStr(e.target.value)}
              placeholder="0.01"
              className="w-full rounded-xl bg-[#090C14] border border-white/15 focus:border-[#7BB6FF] outline-none px-4 py-3 text-base font-mono text-white"
            />
          </div>

          <div className="p-3.5 rounded-xl bg-[#7BB6FF]/10 border border-[#7BB6FF]/25 text-xs text-[#CBD5E1] leading-relaxed">
            <div className="flex items-center gap-1.5 text-white font-semibold mb-1">
              <ShieldCheck className="w-4 h-4 text-[#7BB6FF]" />
              5-Step DeFi Zap + Full Vault Rotation (1 Tx)
            </div>
            Swaps half to {selectedPool.symbol}, wraps half to WETH, mints an in-range Uniswap V3
            LP NFT directly into hidden Vault #{currentVaultIndex + 1}, sweeps leftover dust, and
            updates <span className="font-mono text-[#FAE0A8]">{fullEnsName || "ENS"}</span>.
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-rose-500/12 border border-rose-500/35 text-rose-200 text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-3.5 rounded-xl bg-[#7BB6FF] hover:bg-[#9CC9FF] disabled:opacity-40 text-[#080B12] font-bold text-sm transition flex items-center justify-center gap-2"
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
