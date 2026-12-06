import { formatUnits, parseAbi, type Address } from "viem";
import {
  ERC20_TOKENS,
  FAMOUS_UNISWAP_TOKENS,
  UNISWAP_SEPOLIA,
  getTokenByAddress,
  type TokenConfig,
} from "./config";
import { createSepoliaClient } from "./hdWallet";

const ERC20_ABI = parseAbi([
  "function balanceOf(address owner) view returns (uint256)",
  "function symbol() view returns (string)",
  "function name() view returns (string)",
  "function decimals() view returns (uint8)",
]);

const V3_NPM_ABI = parseAbi([
  "function balanceOf(address owner) view returns (uint256)",
  "function tokenOfOwnerByIndex(address owner, uint256 index) view returns (uint256)",
  "function positions(uint256 tokenId) view returns (uint96 nonce, address operator, address token0, address token1, uint24 fee, int24 tickLower, int24 tickUpper, uint128 liquidity, uint256 feeGrowthInside0LastX128, uint256 feeGrowthInside1LastX128, uint128 tokensOwed0, uint128 tokensOwed1)",
]);

const V3_FACTORY_ABI = parseAbi([
  "function getPool(address tokenA, address tokenB, uint24 fee) view returns (address)",
]);

const V3_POOL_ABI = parseAbi([
  "function slot0() view returns (uint160 sqrtPriceX96, int24 tick, uint16 observationIndex, uint16 observationCardinality, uint16 observationCardinalityNext, uint8 feeProtocol, bool unlocked)",
  "function token0() view returns (address)",
  "function liquidity() view returns (uint128)",
]);

export interface DiscoveredCoin {
  token: TokenConfig;
  balance: bigint;
  formatted: string;
  usdPrice: number;
  usdValue: number;
}

export interface DiscoveredUniswapPosition {
  tokenId: bigint;
  token0Address: Address;
  token1Address: Address;
  token0Symbol: string;
  token1Symbol: string;
  token0Decimals: number;
  token1Decimals: number;
  fee: number;
  tickLower: number;
  tickUpper: number;
  currentTick: number | null;
  inRange: boolean;
  liquidity: bigint;
  tokensOwed0: bigint;
  tokensOwed1: bigint;
  poolAddress: Address;
}

/**
 * Fetches live ETH/USD reference price from Sepolia WETH/USDC Uniswap V3 pool,
 * falling back cleanly if testnet pool skews wildly.
 */
export async function fetchEthUsdPrice(): Promise<number> {
  try {
    const client = createSepoliaClient();
    const weth = UNISWAP_SEPOLIA.weth;
    const usdc = "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238" as Address;
    const pool = await client.readContract({
      address: UNISWAP_SEPOLIA.factory,
      abi: V3_FACTORY_ABI,
      functionName: "getPool",
      args: [weth, usdc, 500],
    });
    if (pool === "0x0000000000000000000000000000000000000000") return 2500;

    const [slot0, token0] = await Promise.all([
      client.readContract({ address: pool, abi: V3_POOL_ABI, functionName: "slot0" }),
      client.readContract({ address: pool, abi: V3_POOL_ABI, functionName: "token0" }),
    ]);

    const sqrtPrice = Number(slot0[0]) / 2 ** 96;
    const rawRatio = sqrtPrice * sqrtPrice; // token1 / token0 in raw units
    const wethIsToken0 = token0.toLowerCase() === weth.toLowerCase();
    // Adjust decimals: WETH=18, USDC=6 -> 10^(18-6) = 1e12
    const priceUsdcPerEth = wethIsToken0 ? rawRatio * 1e12 : (1 / rawRatio) * 1e12;
    // Testnet pools can occasionally have wild spoofed ticks; clamp to sane display range or fallback
    if (Number.isFinite(priceUsdcPerEth) && priceUsdcPerEth > 100 && priceUsdcPerEth < 25000) {
      return priceUsdcPerEth;
    }
    return 2500;
  } catch {
    return 2500;
  }
}

export async function discoverCoins(
  address: Address,
  customTokens: TokenConfig[] = []
): Promise<DiscoveredCoin[]> {
  const client = createSepoliaClient();
  const allTokens = [...FAMOUS_UNISWAP_TOKENS, ...customTokens];
  const erc20s = allTokens.filter((t) => !t.isNative);

  const [ethBalance, ethUsdPrice, erc20Results] = await Promise.all([
    client.getBalance({ address }),
    fetchEthUsdPrice(),
    client.multicall({
      allowFailure: true,
      contracts: erc20s.map((t) => ({
        address: t.address,
        abi: ERC20_ABI,
        functionName: "balanceOf" as const,
        args: [address] as const,
      })),
    }),
  ]);

  const coins: DiscoveredCoin[] = [];

  // Native ETH first
  const ethToken = FAMOUS_UNISWAP_TOKENS[0];
  const ethFormatted = formatUnits(ethBalance, 18);
  coins.push({
    token: ethToken,
    balance: ethBalance,
    formatted: ethFormatted,
    usdPrice: ethUsdPrice,
    usdValue: Number(ethFormatted) * ethUsdPrice,
  });

  // ERC-20 tokens
  erc20s.forEach((token, idx) => {
    const res = erc20Results[idx];
    const balance = res.status === "success" ? (res.result as bigint) : 0n;
    const formatted = formatUnits(balance, token.decimals);
    const usdPrice = token.symbol === "WETH" ? ethUsdPrice : token.fallbackUsdPrice;
    coins.push({
      token,
      balance,
      formatted,
      usdPrice,
      usdValue: Number(formatted) * usdPrice,
    });
  });

  // Sort: ETH first, then non-zero balances by USD value, then famous tokens
  return coins.sort((a, b) => {
    if (a.token.isNative) return -1;
    if (b.token.isNative) return 1;
    if (a.balance > 0n && b.balance === 0n) return -1;
    if (a.balance === 0n && b.balance > 0n) return 1;
    return b.usdValue - a.usdValue;
  });
}

export async function loadCustomTokenMetadata(address: Address): Promise<TokenConfig> {
  const client = createSepoliaClient();
  const [symbol, name, decimals] = await Promise.all([
    client.readContract({ address, abi: ERC20_ABI, functionName: "symbol" }),
    client.readContract({ address, abi: ERC20_ABI, functionName: "name" }).catch(() => "Custom Token"),
    client.readContract({ address, abi: ERC20_ABI, functionName: "decimals" }),
  ]);
  return {
    symbol,
    name,
    address,
    decimals: Number(decimals),
    color: "#38BDF8",
    fallbackUsdPrice: 0,
  };
}

/**
 * Discovers all Uniswap V3 LP NFT positions owned by `address` on Sepolia,
 * including live pool tick & in-range status.
 */
export async function discoverUniswapPositions(
  address: Address,
  customTokens: TokenConfig[] = []
): Promise<DiscoveredUniswapPosition[]> {
  const client = createSepoliaClient();

  const nftCount = await client.readContract({
    address: UNISWAP_SEPOLIA.positionManager,
    abi: V3_NPM_ABI,
    functionName: "balanceOf",
    args: [address],
  });

  const count = Number(nftCount);
  if (count === 0) return [];

  // Fetch all tokenIds
  const tokenIdCalls = Array.from({ length: count }, (_, i) => ({
    address: UNISWAP_SEPOLIA.positionManager,
    abi: V3_NPM_ABI,
    functionName: "tokenOfOwnerByIndex" as const,
    args: [address, BigInt(i)] as const,
  }));

  const tokenIdResults = await client.multicall({
    allowFailure: true,
    contracts: tokenIdCalls,
  });

  const tokenIds = tokenIdResults
    .filter((r): r is { status: "success"; result: bigint } => r.status === "success")
    .map((r) => r.result);

  if (tokenIds.length === 0) return [];

  const posResults = await client.multicall({
    allowFailure: true,
    contracts: tokenIds.map((id) => ({
      address: UNISWAP_SEPOLIA.positionManager,
      abi: V3_NPM_ABI,
      functionName: "positions" as const,
      args: [id] as const,
    })),
  });

  const positions: DiscoveredUniswapPosition[] = [];

  for (let i = 0; i < tokenIds.length; i++) {
    const res = posResults[i];
    if (res.status !== "success") continue;
    const [
      ,
      ,
      token0,
      token1,
      fee,
      tickLower,
      tickUpper,
      liquidity,
      ,
      ,
      tokensOwed0,
      tokensOwed1,
    ] = res.result;

    // Resolve token symbols (known list first, on-chain fallback)
    const resolveSym = async (addr: Address): Promise<{ sym: string; dec: number }> => {
      const known = getTokenByAddress(addr, customTokens);
      if (known) return { sym: known.symbol, dec: known.decimals };
      try {
        const [sym, dec] = await Promise.all([
          client.readContract({ address: addr, abi: ERC20_ABI, functionName: "symbol" }),
          client.readContract({ address: addr, abi: ERC20_ABI, functionName: "decimals" }),
        ]);
        return { sym, dec: Number(dec) };
      } catch {
        return { sym: `${addr.slice(0, 6)}...`, dec: 18 };
      }
    };

    const [t0, t1, poolAddress] = await Promise.all([
      resolveSym(token0),
      resolveSym(token1),
      client.readContract({
        address: UNISWAP_SEPOLIA.factory,
        abi: V3_FACTORY_ABI,
        functionName: "getPool",
        args: [token0, token1, fee],
      }),
    ]);

    let currentTick: number | null = null;
    if (poolAddress !== "0x0000000000000000000000000000000000000000") {
      try {
        const slot0 = await client.readContract({
          address: poolAddress,
          abi: V3_POOL_ABI,
          functionName: "slot0",
        });
        currentTick = Number(slot0[1]);
      } catch {
        currentTick = null;
      }
    }

    const inRange =
      currentTick !== null && currentTick >= Number(tickLower) && currentTick < Number(tickUpper);

    positions.push({
      tokenId: tokenIds[i],
      token0Address: token0,
      token1Address: token1,
      token0Symbol: t0.sym,
      token1Symbol: t1.sym,
      token0Decimals: t0.dec,
      token1Decimals: t1.dec,
      fee: Number(fee),
      tickLower: Number(tickLower),
      tickUpper: Number(tickUpper),
      currentTick,
      inRange,
      liquidity,
      tokensOwed0,
      tokensOwed1,
      poolAddress,
    });
  }

  return positions;
}

export function getAllSweepTokenAddresses(customTokens: TokenConfig[] = []): Address[] {
  const seen = new Set<string>();
  const out: Address[] = [];
  for (const t of [...ERC20_TOKENS, ...customTokens]) {
    if (t.isNative) continue;
    const key = t.address.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(t.address);
    }
  }
  return out;
}
