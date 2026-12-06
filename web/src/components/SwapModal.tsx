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
  const [quote, setQuote] = useState<(SwapQuote & { source?: string }) | null>(null);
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
        const res = await fetch("/api/uniswap/quote", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            tokenIn: tokenInCoin.token.address,
            tokenOut: tokenOutCoin.token.address,
            amountIn: parsed.toString(),
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as {
            amountOut?: string;
            fee?: number;
            gasEstimate?: string;
            source?: string;
          };
          if (!cancelled && data.amountOut) {
            setQuote({
              amountOut: BigInt(data.amountOut),
              fee: data.fee ?? 3000,
              gasEstimate: BigInt(data.gasEstimate ?? "250000"),
              source: data.source,
            });
            return;
          }
        }
        const q = await getUniswapV3Quote(tokenInCoin.token, tokenOutCoin.token, parsed);
        if (!cancelled) setQuote(q ? { ...q, source: "sepolia-quoter-v2" } : null);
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
      const minOut = (quote.amountOut * 92n) / 100n;
      const calls = buildUniswapSwapCalls({
        tokenIn: tokenInCoin.token,
        tokenOut: tokenOutCoin.token,
        amountIn,
        amountOutMinimum: minOut,
        fee: quote.fee,
        nextVault: nextVaultAddress,
      });

      const formattedOut = Number(
        formatUnits(quote.amountOut, tokenOutCoin.token.decimals)
      ).toPrecision(4);
      await onExecute({
        calls,
        actionTitle: `Swapped ${amountInStr.trim()} ${tokenInCoin.token.symbol} → ${tokenOutCoin.token.symbol}`,
        actionDetail: `~${formattedOut} ${tokenOutCoin.token.symbol} routed to hidden Vault #${currentVaultIndex + 1} · ${fullEnsName || "ENS"} updated`,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Swap failed");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#141619]/65 backdrop-blur-sm p-4">
      <div className="w-full max-w-md zetta-card rounded-lg border-[#141619] p-6">
        <div className="flex items-center justify-between pb-4 mb-5 border-b border-[#D9D0BE]">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded bg-[#F6EDD9] border border-[#B7852B]/40 flex items-center justify-center">
              <Repeat className="w-5 h-5 text-[#9A6B19]" />
            </div>
            <div>
              <h3 className="font-display text-xl font-bold text-[#141619]">Uniswap Swap</h3>
              <p className="text-xs text-[#5A564E]">
                {quote?.source === "uniswap-trading-api"
                  ? "Routed via Uniswap Trading API"
                  : "Uniswap API / Sepolia QuoterV2"}
              </p>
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

        <form onSubmit={handleSwap} className="space-y-3">
          <div className="p-4 rounded-md bg-[#F4EFE6] border border-[#C5BCAB]">
            <div className="flex items-center justify-between text-xs text-[#5A564E] mb-2">
              <span className="font-semibold">You pay</span>
              {tokenInCoin && (
                <button
                  type="button"
                  onClick={() => setAmountInStr(tokenInCoin.formatted)}
                  className="font-mono font-semibold text-[#9A6B19] hover:underline"
                >
                  Balance: {Number(tokenInCoin.formatted).toFixed(5)}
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
                className="w-full bg-transparent text-2xl font-mono font-bold text-[#141619] outline-none placeholder:text-[#8A8377]"
              />
              <select
                value={inAddr}
                onChange={(e) => setInAddr(e.target.value)}
                className="shrink-0 rounded bg-[#FFFCF6] border border-[#141619]/30 px-3 py-2 text-sm font-bold text-[#141619] outline-none"
              >
                {coins.map((c) => (
                  <option key={c.token.address} value={c.token.address} className="bg-[#FFFCF6]">
                    {c.token.symbol}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex justify-center -my-1.5 relative z-10">
            <button
              type="button"
              onClick={handleFlip}
              className="p-2 rounded bg-[#FFFCF6] border border-[#141619]/35 text-[#141619] hover:bg-[#141619] hover:text-[#F4EFE6] transition"
            >
              <ArrowDownUp className="w-4 h-4" />
            </button>
          </div>

          <div className="p-4 rounded-md bg-[#F4EFE6] border border-[#C5BCAB]">
            <div className="flex items-center justify-between text-xs text-[#5A564E] mb-2">
              <span className="font-semibold">You receive (in Vault #{currentVaultIndex + 1})</span>
              {quote && quote.fee > 0 && (
                <span className="font-mono font-semibold text-[#1D4E89]">
                  Pool {(quote.fee / 10000).toFixed(2)}%
                </span>
              )}
            </div>
            <div className="flex items-center gap-3">
              <div className="w-full text-2xl font-mono font-bold text-[#141619] truncate">
                {quoting ? (
                  <span className="text-sm text-[#5A564E] flex items-center gap-2">
                    <Loader2 className="w-4 h-4 animate-spin text-[#9A6B19]" /> Quoting…
                  </span>
                ) : quote && tokenOutCoin ? (
                  Number(formatUnits(quote.amountOut, tokenOutCoin.token.decimals)).toPrecision(5)
                ) : (
                  <span className="text-[#8A8377]">0.0</span>
                )}
              </div>
              <select
                value={outAddr}
                onChange={(e) => setOutAddr(e.target.value)}
                className="shrink-0 rounded bg-[#FFFCF6] border border-[#141619]/30 px-3 py-2 text-sm font-bold text-[#141619] outline-none"
              >
                {coins.map((c) => (
                  <option key={c.token.address} value={c.token.address} className="bg-[#FFFCF6]">
                    {c.token.symbol}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="p-3.5 rounded-md bg-[#E8F0FA] border border-[#1D4E89]/30 text-xs text-[#2E3238] leading-relaxed">
            <div className="flex items-center gap-1.5 text-[#1D4E89] font-bold mb-1">
              <ShieldCheck className="w-4 h-4 text-[#1D4E89]" />
              Atomic Swap + Sweep + ENS Rotate (1 Tx)
            </div>
            Swapped {tokenOutCoin?.token.symbol} lands directly in hidden Vault #
            {currentVaultIndex + 1} while all remaining coins, LP NFTs &amp;{" "}
            <span className="font-mono font-semibold text-[#141619]">{fullEnsName}</span> rotate automatically.
          </div>

          {!quoting && amountInStr && Number(amountInStr) > 0 && !quote && (
            <div className="text-xs font-medium text-[#9A6B19] px-1">
              No direct liquid Sepolia V3 pool for this pair — try swapping via ETH / WETH.
            </div>
          )}

          {error && (
            <div className="p-3 rounded-md bg-[#F9ECEC] border border-[#8F1D1D]/45 text-[#8F1D1D] text-xs font-medium flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting || quoting || !quote}
            className="w-full py-3.5 rounded-md bg-[#141619] hover:bg-[#2E3238] disabled:opacity-40 text-[#F4EFE6] font-bold text-sm transition flex items-center justify-center gap-2"
          >
            {submitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin text-[#E5C17B]" />
                <span>Swapping &amp; Rotating Shield…</span>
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
