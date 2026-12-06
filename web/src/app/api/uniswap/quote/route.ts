import { NextResponse } from "next/server";
import { isAddress, type Address } from "viem";
import { FAMOUS_UNISWAP_TOKENS, NATIVE_ETH_ADDRESS, SEPOLIA_CHAIN_ID, UNISWAP_SEPOLIA } from "@/lib/config";
import { loadServerEnv } from "@/lib/serverWallet";
import { getUniswapV3Quote } from "@/lib/uniswap";

const UNISWAP_API_BASE = "https://trade-api.gateway.uniswap.org/v1";

/**
 * Primary Uniswap Trading API integration (`POST /v1/quote` with `x-api-key`)
 * with automatic fallback to on-chain Sepolia Uniswap V3 `QuoterV2` when no API key is configured
 * or when a testnet pool isn't indexed by the gateway.
 */
export async function POST(req: Request) {
  try {
    const body = (await req.json()) as {
      tokenIn?: string;
      tokenOut?: string;
      amountIn?: string;
      swapper?: string;
    };

    const tokenInAddr = (body.tokenIn ?? NATIVE_ETH_ADDRESS) as Address;
    const tokenOutAddr = (body.tokenOut ?? "") as Address;
    const amountInStr = body.amountIn ?? "0";
    const swapper = (body.swapper && isAddress(body.swapper)
      ? body.swapper
      : "0x0000000000000000000000000000000000000001") as Address;

    if (!isAddress(tokenInAddr) || !isAddress(tokenOutAddr)) {
      return NextResponse.json({ error: "Invalid tokenIn or tokenOut address." }, { status: 400 });
    }

    const amountIn = BigInt(amountInStr);
    if (amountIn <= 0n) {
      return NextResponse.json({ error: "amountIn must be > 0." }, { status: 400 });
    }

    const apiKey = loadServerEnv("UNISWAP_API_KEY");
    const isNativeIn = tokenInAddr.toLowerCase() === NATIVE_ETH_ADDRESS;
    const isNativeOut = tokenOutAddr.toLowerCase() === NATIVE_ETH_ADDRESS;

    // 1. Try official Uniswap Trading API first when UNISWAP_API_KEY is configured
    if (apiKey) {
      try {
        const res = await fetch(`${UNISWAP_API_BASE}/quote`, {
          method: "POST",
          headers: {
            "x-api-key": apiKey,
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({
            tokenIn: isNativeIn ? NATIVE_ETH_ADDRESS : tokenInAddr,
            tokenOut: isNativeOut ? NATIVE_ETH_ADDRESS : tokenOutAddr,
            tokenInChainId: SEPOLIA_CHAIN_ID,
            tokenOutChainId: SEPOLIA_CHAIN_ID,
            type: "EXACT_INPUT",
            amount: amountIn.toString(),
            swapper,
            slippageTolerance: 1.0,
          }),
        });

        if (res.ok) {
          const data = (await res.json()) as {
            routing?: string;
            quote?: {
              output?: { amount?: string };
              gasUseEstimate?: string;
              route?: Array<Array<{ fee?: string | number }>>;
            };
          };
          const outAmt = data.quote?.output?.amount;
          if (outAmt && BigInt(outAmt) > 0n) {
            const firstFee = Number(data.quote?.route?.[0]?.[0]?.fee ?? 3000);
            return NextResponse.json({
              source: "uniswap-trading-api",
              routing: data.routing ?? "CLASSIC",
              amountOut: outAmt,
              fee: Number.isFinite(firstFee) && firstFee > 0 ? firstFee : 3000,
              gasEstimate: data.quote?.gasUseEstimate ?? "250000",
              rawQuote: data,
            });
          }
        }
      } catch {
        // Fall through seamlessly to on-chain QuoterV2
      }
    }

    // 2. Deterministic on-chain Sepolia QuoterV2 fallback (always works on Sepolia!)
    const tIn = FAMOUS_UNISWAP_TOKENS.find(
      (t) => t.address.toLowerCase() === tokenInAddr.toLowerCase()
    ) ?? {
      symbol: "IN",
      name: "Token In",
      address: tokenInAddr,
      decimals: 18,
      isNative: isNativeIn,
      color: "#E8B968",
      fallbackUsdPrice: 0,
    };

    const tOut = FAMOUS_UNISWAP_TOKENS.find(
      (t) => t.address.toLowerCase() === tokenOutAddr.toLowerCase()
    ) ?? {
      symbol: "OUT",
      name: "Token Out",
      address: tokenOutAddr,
      decimals: 18,
      isNative: isNativeOut,
      color: "#7EB2FF",
      fallbackUsdPrice: 0,
    };

    const quote = await getUniswapV3Quote(tIn, tOut, amountIn);
    if (!quote) {
      return NextResponse.json(
        {
          error: `No liquid Sepolia V3 pool found for ${tIn.symbol}/${tOut.symbol}.`,
          quoterV2: UNISWAP_SEPOLIA.quoterV2,
        },
        { status: 404 }
      );
    }

    return NextResponse.json({
      source: "sepolia-quoter-v2",
      routing: "CLASSIC_V3",
      amountOut: quote.amountOut.toString(),
      fee: quote.fee,
      gasEstimate: quote.gasEstimate.toString(),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to quote swap";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
