"use client";

import React, { useEffect, useState } from "react";
import { formatUnits, parseUnits, type Address } from "viem";
import {
  AlertCircle,
  ArrowDownUp,
  Loader2,
  Repeat,
  ShieldCheck,
  X,
} from "lucide-react";
import { type DiscoveredCoin } from "@/lib/discovery";
import {
  buildUniswapSwapCalls,
  getUniswapV3Quote,
  type EvmCall,
  type SwapQuote,
} from "@/lib/uniswap";

interface SwapModalProps {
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

export function SwapModal({
  coins,
  fullEnsName,
  currentVaultIndex,
  nextVaultAddress,
  onClose,
  onExecute,
}: SwapModalProps) {
  const ethCoin = coins.find((c) => c.token.isNative) ?? coins[0];
  const defaultOut =
    coins.find((c) => c.token.symbol === "UNI") ??
    coins.find((c) => c.token.symbol === "USDC") ??
    coins[1];

  const [inAddr, setInAddr] = useState<string>(ethCoin?.token.address ?? "");
  const [outAddr, setOutAddr] = useState<string>(defaultOut?.token.address ?? "");
  const [amountInStr, setAmountInStr] = useState("0.005");
  const [quote, setQuote] = useState<SwapQuote | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const tokenInCoin = coins.find((c) => c.token.address === inAddr) ?? ethCoin;
  const tokenOutCoin = coins.find((c) => c.token.address === outAddr) ?? defaultOut;

  useEffect(() => {
    setError(null);
    if (!tokenInCoin || !tokenOutCoin || tokenInCoin.token.address === tokenOutCoin.token.address) {
      setQuote(null);
      return;
    }
    let parsed: bigint;
    try {
      parsed = parseUnits(amountInStr.trim() || "0", tokenInCoin.token.decimals);
    } catch {
      setQuote(null);
      return;
    }
    if (parsed <= 0n) {
      setQuote(null);
      return;
    }

    let cancelled = false;
    setQuoting(true);
    const timer = setTimeout(async () => {
      try {
        const q = await getUniswapV3Quote(tokenInCoin.token, tokenOutCoin.token, parsed);
        if (!cancelled) setQuote(q);
      } catch {
        if (!cancelled) setQuote(null);
      } finally {
        if (!cancelled) setQuoting(false);
      }
    }, 300);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [amountInStr, tokenInCoin, tokenOutCoin]);

  const handleFlip = () => {
    setInAddr(outAddr);
    setOutAddr(inAddr);
    setQuote(null);
  };

  const handleSwap = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!tokenInCoin || !tokenOutCoin || !quote) return;

    let amountIn: bigint;
    try {
      amountIn = parseUnits(amountInStr.trim(), tokenInCoin.token.decimals);
    } catch {
      setError("Invalid swap amount.");
      return;
    }
    if (amountIn <= 0n || amountIn > tokenInCoin.balance) {
      setError(`Insufficient ${tokenInCoin.token.symbol} balance.`);
      return;
    }

    try {
      setSubmitting(true);
      const minOut = (quote.amountOut * 92n) / 100n; // 8% testnet slippage guard
      const calls = buildUniswapSwapCalls({
        tokenIn: tokenInCoin.token,
        tokenOut: tokenOutCoin.token,
        amountIn,
        amountOutMinimum: minOut,
        fee: quote.fee,
        nextVault: nextVaultAddress,
      });

      const formattedOut = Number(formatUnits(quote.amountOut, tokenOutCoin.token.decimals)).toPrecision(4);
      await onExecute({
        calls,
        actionTitle: `Uniswap Swap ${amountInStr.trim()} ${tokenInCoin.token.symbol} → ${tokenOutCoin.token.symbol}`,
        actionDetail: `~${formattedOut} ${tokenOutCoin.token.symbol} routed to fresh Vault #${currentVaultIndex + 1} · ${fullEnsName || "ENS"} updated`,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Swap failed");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-md glass-card rounded-3xl p-6 shadow-2xl border-white/15">
        <div className="flex items-center justify-between mb-5">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-2xl bg-pink-500/15 border border-pink-500/25 flex items-center justify-center">
              <Repeat className="w-5 h-5 text-pink-400" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-white">Uniswap V3 Swap</h3>
              <p className="text-xs text-slate-400">Live Sepolia QuoterV2 + SwapRouter02</p>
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

        <form onSubmit={handleSwap} className="space-y-3">
          {/* Sell Box */}
          <div className="p-4 rounded-2xl bg-obsidian-950 border border-white/10">
            <div className="flex items-center justify-between text-xs text-slate-400 mb-2">
              <span>You Pay</span>
              {tokenInCoin && (
                <button
                  type="button"
                  onClick={() => setAmountInStr(tokenInCoin.formatted)}
                  className="font-mono text-emerald-400 hover:text-emerald-300"
                >
                  Bal: {Number(tokenInCoin.formatted).toFixed(5)}
                </button>
              )}
            </div>
            <div className="flex items-center gap-3">
              <input
                type="text"
                inputMode="decimal"
                value={amountInStr}
                onChange={(e) => setAmountInStr(e.target.value)}
                placeholder="0.0"
                className="w-full bg-transparent text-2xl font-mono text-white outline-none placeholder:text-slate-600"
              />
              <select
                value={inAddr}
                onChange={(e) => setInAddr(e.target.value)}
                className="shrink-0 rounded-xl bg-white/10 border border-white/10 px-3 py-2 text-sm font-semibold text-white outline-none"
              >
                {coins.map((c) => (
                  <option key={c.token.address} value={c.token.address} className="bg-obsidian-900">
                    {c.token.symbol}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Flip button */}
          <div className="flex justify-center -my-1.5 relative z-10">
            <button
              type="button"
              onClick={handleFlip}
              className="p-2 rounded-xl bg-obsidian-800 border border-white/15 text-slate-300 hover:text-white hover:border-emerald-400/40 transition"
            >
              <ArrowDownUp className="w-4 h-4" />
            </button>
          </div>

          {/* Receive Box */}
          <div className="p-4 rounded-2xl bg-obsidian-950 border border-white/10">
            <div className="flex items-center justify-between text-xs text-slate-400 mb-2">
              <span>You Receive (in fresh Vault #{currentVaultIndex + 1})</span>
              {quote && quote.fee > 0 && (
                <span className="font-mono text-pink-300">Pool {(quote.fee / 10000).toFixed(2)}%</span>
              )}
            </div>
            <div className="flex items-center gap-3">
              <div className="w-full text-2xl font-mono text-white truncate">
                {quoting ? (
                  <span className="text-sm text-slate-500 flex items-center gap-2">
                    <Loader2 className="w-4 h-4 animate-spin" /> Quoting Uniswap V3...
                  </span>
                ) : quote && tokenOutCoin ? (
                  Number(formatUnits(quote.amountOut, tokenOutCoin.token.decimals)).toPrecision(5)
                ) : (
                  <span className="text-slate-600">0.0</span>
                )}
              </div>
              <select
                value={outAddr}
                onChange={(e) => setOutAddr(e.target.value)}
                className="shrink-0 rounded-xl bg-white/10 border border-white/10 px-3 py-2 text-sm font-semibold text-white outline-none"
              >
                {coins.map((c) => (
                  <option key={c.token.address} value={c.token.address} className="bg-obsidian-900">
                    {c.token.symbol}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Atomic Rotation Notice */}
          <div className="p-3.5 rounded-2xl bg-emerald-500/[0.06] border border-emerald-500/20 text-[11px] text-slate-400 leading-relaxed">
            <div className="flex items-center gap-1.5 text-emerald-300 font-semibold text-xs mb-1">
              <ShieldCheck className="w-4 h-4" />
              Atomic Swap + Sweep + ENS Rotate (1 Tx)
            </div>
            Swapped {tokenOutCoin?.token.symbol} routes directly to unexposed{" "}
            <span className="font-mono text-slate-200">Vault #{currentVaultIndex + 1}</span> while
            remaining coins, LP NFTs &amp; <span className="text-emerald-300">{fullEnsName}</span>{" "}
            rotate atomically.
          </div>

          {!quoting && amountInStr && Number(amountInStr) > 0 && !quote && (
            <div className="text-xs text-amber-400 px-1">
              No direct liquid Sepolia V3 pool for this pair — try swapping via ETH / WETH.
            </div>
          )}

          {error && (
            <div className="p-3 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting || quoting || !quote}
            className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-pink-500 to-fuchsia-500 hover:from-pink-400 hover:to-fuchsia-400 disabled:opacity-40 text-white font-semibold text-sm transition flex items-center justify-center gap-2"
          >
            {submitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Swapping &amp; Rotating Shield...</span>
              </>
            ) : (
              <span>Swap on Uniswap &amp; Rotate</span>
            )}
          </button>
        </form>
      </div>
    </div>
  );
}
