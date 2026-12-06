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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#141619]/65 backdrop-blur-sm p-4">
      <div className="w-full max-w-md zetta-card rounded-lg border-[#141619] p-6">
        <div className="flex items-center justify-between pb-4 mb-5 border-b border-[#D9D0BE]">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded bg-[#E8F0FA] border border-[#1D4E89]/30 flex items-center justify-center">
              <Droplets className="w-5 h-5 text-[#1D4E89]" />
            </div>
            <div>
              <h3 className="font-display text-xl font-bold text-[#141619]">Add Uniswap V3 Liquidity</h3>
              <p className="text-xs text-[#5A564E]">1-Click ETH Zap → LP NFT → Hidden Vault</p>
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

        <form onSubmit={handleMint} className="space-y-4">
          <div>
            <label className="block text-sm font-bold text-[#141619] mb-2">Select Pool</label>
            <div className="grid grid-cols-2 gap-2.5">
              {LP_POOLS.map((pool) => (
                <button
                  key={pool.symbol}
                  type="button"
                  onClick={() => setSelectedSymbol(pool.symbol)}
                  className={`p-3.5 rounded-md border text-left transition ${
                    selectedSymbol === pool.symbol
                      ? "bg-[#141619] border-[#141619] text-[#F4EFE6]"
                      : "bg-[#F4EFE6] border-[#C5BCAB] text-[#2E3238] hover:border-[#141619]"
                  }`}
                >
                  <div className="text-sm font-bold">{pool.label}</div>
                  <div
                    className={`text-xs font-mono mt-0.5 ${
                      selectedSymbol === pool.symbol ? "text-[#E5C17B]" : "text-[#9A6B19]"
                    }`}
                  >
                    {pool.feeLabel} fee tier
                  </div>
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-sm font-bold text-[#141619] mb-1.5">
              Total ETH to Zap (auto-split 50/50)
            </label>
            <input
              type="text"
              inputMode="decimal"
              value={ethAmountStr}
              onChange={(e) => setEthAmountStr(e.target.value)}
              placeholder="0.01"
              className="w-full rounded-md bg-[#F4EFE6] border border-[#C5BCAB] focus:border-[#141619] focus:bg-[#FFFCF6] outline-none px-4 py-3 text-base font-mono font-semibold text-[#141619]"
            />
          </div>

          <div className="p-3.5 rounded-md bg-[#E8F0FA] border border-[#1D4E89]/30 text-xs text-[#2E3238] leading-relaxed">
            <div className="flex items-center gap-1.5 text-[#1D4E89] font-bold mb-1">
              <ShieldCheck className="w-4 h-4 text-[#1D4E89]" />
              5-Step DeFi Zap + Full Vault Rotation (1 Tx)
            </div>
            Swaps half to {selectedPool.symbol}, wraps half to WETH, mints an in-range Uniswap V3
            LP NFT directly into hidden Vault #{currentVaultIndex + 1}, sweeps leftover dust, and
            updates <span className="font-mono font-semibold text-[#141619]">{fullEnsName || "ENS"}</span>.
          </div>

          {error && (
            <div className="p-3 rounded-md bg-[#F9ECEC] border border-[#8F1D1D]/45 text-[#8F1D1D] text-xs font-medium flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-3.5 rounded-md bg-[#141619] hover:bg-[#2E3238] disabled:opacity-40 text-[#F4EFE6] font-bold text-sm transition flex items-center justify-center gap-2"
          >
            {submitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin text-[#E5C17B]" />
                <span>Zapping &amp; Minting LP NFT…</span>
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4 text-[#E5C17B]" />
                <span>Mint Uniswap V3 Position &amp; Rotate</span>
              </>
            )}
          </button>
        </form>
      </div>
    </div>
  );
}
