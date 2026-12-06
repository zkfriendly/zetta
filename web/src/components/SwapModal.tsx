"use client";

import React, { useEffect, useState } from "react";
import { formatUnits, parseUnits, type Address } from "viem";
import {
  AlertCircle,
  ArrowDownUp,
  Loader2,
  Orbit,
  Repeat,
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
        actionTitle: `Uniswap Swap ${amountInStr.trim()} ${tokenInCoin.token.symbol} → ${tokenOutCoin.token.symbol}`,
        actionDetail: `~${formattedOut} ${tokenOutCoin.token.symbol} routed to veiled Vault #${currentVaultIndex + 1} · ${fullEnsName || "ENS"} updated`,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Swap failed");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
      <div className="w-full max-w-md star-plate reticle-corners rounded-xl p-6">
        <div className="flex items-center justify-between mb-5">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-[#E8B968]/12 border border-[#E8B968]/30 flex items-center justify-center">
              <Repeat className="w-4 h-4 text-[#E8B968]" />
            </div>
            <div>
              <h3 className="font-serif text-xl font-semibold text-[#FFF6E3]">Uniswap V3 Swap</h3>
              <p className="text-[11px] font-mono text-[#9A9387]">
                {quote?.source === "uniswap-trading-api"
                  ? "Uniswap Trading API · V3"
                  : "Uniswap API / Sepolia QuoterV2"}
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

        <form onSubmit={handleSwap} className="space-y-3">
          <div className="p-4 rounded-lg bg-[#07070F] border border-[#E8B968]/22">
            <div className="flex items-center justify-between text-[11px] font-mono text-[#9A9387] mb-2">
              <span className="uppercase tracking-[0.12em]">You Pay</span>
              {tokenInCoin && (
                <button
                  type="button"
                  onClick={() => setAmountInStr(tokenInCoin.formatted)}
                  className="text-[#E8B968] hover:text-[#FFF6E3]"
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
                className="w-full bg-transparent text-2xl font-mono text-[#FFF6E3] outline-none placeholder:text-[#5A554E]"
              />
              <select
                value={inAddr}
                onChange={(e) => setInAddr(e.target.value)}
                className="shrink-0 rounded-md bg-[#141425] border border-[#E8B968]/25 px-3 py-2 text-xs font-mono font-semibold text-[#FFF6E3] outline-none"
              >
                {coins.map((c) => (
                  <option key={c.token.address} value={c.token.address} className="bg-[#0B0B14]">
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
              className="p-2 rounded-md bg-[#121221] border border-[#E8B968]/35 text-[#E8B968] hover:text-[#FFF6E3] transition"
            >
              <ArrowDownUp className="w-4 h-4" />
            </button>
          </div>

          <div className="p-4 rounded-lg bg-[#07070F] border border-[#7EB2FF]/22">
            <div className="flex items-center justify-between text-[11px] font-mono text-[#9A9387] mb-2">
              <span>Receive in Vault #{currentVaultIndex + 1}</span>
              {quote && quote.fee > 0 && (
                <span className="text-[#B8D5FF]">Pool {(quote.fee / 10000).toFixed(2)}%</span>
              )}
            </div>
            <div className="flex items-center gap-3">
              <div className="w-full text-2xl font-mono text-[#E5F0FF] truncate">
                {quoting ? (
                  <span className="text-xs text-[#9A9387] flex items-center gap-2">
                    <Loader2 className="w-4 h-4 animate-spin text-[#E8B968]" /> Quoting Uniswap V3…
                  </span>
                ) : quote && tokenOutCoin ? (
                  Number(formatUnits(quote.amountOut, tokenOutCoin.token.decimals)).toPrecision(5)
                ) : (
                  <span className="text-[#5A554E]">0.0</span>
                )}
              </div>
              <select
                value={outAddr}
                onChange={(e) => setOutAddr(e.target.value)}
                className="shrink-0 rounded-md bg-[#141425] border border-[#7EB2FF]/28 px-3 py-2 text-xs font-mono font-semibold text-[#E5F0FF] outline-none"
              >
                {coins.map((c) => (
                  <option key={c.token.address} value={c.token.address} className="bg-[#0B0B14]">
                    {c.token.symbol}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="p-3.5 rounded-lg bg-[#7EB2FF]/[0.06] border border-[#7EB2FF]/22 text-[11px] text-[#9A9387] leading-relaxed">
            <div className="flex items-center gap-1.5 text-[#B8D5FF] font-mono font-semibold mb-1">
              <Orbit className="w-3.5 h-3.5 text-[#E8B968]" />
              ATOMIC SWAP + SWEEP + ENSv2 ROTATE (1 TX)
            </div>
            Swapped {tokenOutCoin?.token.symbol} lands directly in veiled{" "}
            <span className="font-mono text-[#E5F0FF]">Vault #{currentVaultIndex + 1}</span> while
            all coins, LP NFTs &amp; <span className="text-[#E8B968]">{fullEnsName}</span> rotate
            atomically.
          </div>

          {!quoting && amountInStr && Number(amountInStr) > 0 && !quote && (
            <div className="text-xs text-[#E8B968] px-1">
              No direct liquid Sepolia V3 pool for this pair — try swapping via ETH / WETH.
            </div>
          )}

          {error && (
            <div className="p-3 rounded-lg bg-[#D9664C]/12 border border-[#D9664C]/40 text-[#F4B4A4] text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting || quoting || !quote}
            className="w-full py-3.5 rounded-lg bg-gradient-to-r from-[#E8B968] via-[#F2CE88] to-[#D9A24B] hover:brightness-105 disabled:opacity-35 text-[#090912] font-semibold text-sm transition flex items-center justify-center gap-2"
          >
            {submitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Swapping &amp; Rotating Orbit…</span>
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
