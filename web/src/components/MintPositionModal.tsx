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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-md glass-card rounded-3xl p-6 shadow-2xl border-white/15">
        <div className="flex items-center justify-between mb-5">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-2xl bg-sky-500/15 border border-sky-500/25 flex items-center justify-center">
              <Droplets className="w-5 h-5 text-sky-400" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-white">1-Click Uniswap V3 LP</h3>
              <p className="text-xs text-slate-400">Atomic ETH Zap → LP NFT → Quantum Vault</p>
            </div>
          </div>
          <button
            onClick={onClose}
            disabled={submitting}
            className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-white/5 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleMint} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-400 mb-2">Select Liquid Sepolia Pool</label>
            <div className="grid grid-cols-2 gap-2">
              {LP_POOLS.map((pool) => (
                <button
                  key={pool.symbol}
                  type="button"
                  onClick={() => setSelectedSymbol(pool.symbol)}
                  className={`p-3 rounded-2xl border text-left transition ${
                    selectedSymbol === pool.symbol
                      ? "bg-sky-500/15 border-sky-400/50 text-white"
                      : "bg-obsidian-950 border-white/10 text-slate-400 hover:text-white"
                  }`}
                >
                  <div className="text-sm font-semibold">{pool.label}</div>
                  <div className="text-[11px] font-mono text-sky-300 mt-0.5">{pool.feeLabel} fee tier</div>
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-400 mb-1.5">
              Total ETH to Zap (auto-split 50% WETH / 50% {selectedPool.symbol})
            </label>
            <input
              type="text"
              inputMode="decimal"
              value={ethAmountStr}
              onChange={(e) => setEthAmountStr(e.target.value)}
              placeholder="0.01"
              className="w-full rounded-2xl bg-obsidian-950 border border-white/10 focus:border-sky-400/60 outline-none px-4 py-3 text-base font-mono text-white"
            />
          </div>

          <div className="p-3.5 rounded-2xl bg-emerald-500/[0.06] border border-emerald-500/20 text-[11px] text-slate-400 space-y-1.5">
            <div className="flex items-center gap-1.5 text-emerald-300 font-semibold text-xs">
              <ShieldCheck className="w-4 h-4" />
              5-Step DeFi Zap + Full Vault Rotation in ONE Tx
            </div>
            <p className="leading-relaxed">
              Swaps half to {selectedPool.symbol}, wraps half to WETH, mints an in-range Uniswap V3
              LP NFT straight into <span className="font-mono text-slate-200">Vault #{currentVaultIndex + 1}</span>,
              sweeps every leftover token + ETH, and updates{" "}
              <span className="text-emerald-300">{fullEnsName || "ENS"}</span>.
            </p>
          </div>

          {error && (
            <div className="p-3 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-sky-500 to-cyan-400 hover:from-sky-400 hover:to-cyan-300 disabled:opacity-40 text-obsidian-950 font-semibold text-sm transition flex items-center justify-center gap-2"
          >
            {submitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Zapping &amp; Minting LP NFT...</span>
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
