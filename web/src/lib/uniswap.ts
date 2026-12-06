import { encodeFunctionData, parseAbi, type Address, type Hex } from "viem";
import { NATIVE_ETH_ADDRESS, UNISWAP_SEPOLIA, type TokenConfig } from "./config";
import { createSepoliaClient } from "./hdWallet";

export interface EvmCall {
  target: Address;
  value: bigint;
  data: Hex;
}

const QUOTER_V2_ABI = parseAbi([
  "function quoteExactInputSingle((address tokenIn, address tokenOut, uint256 amountIn, uint24 fee, uint160 sqrtPriceLimitX96) params) returns (uint256 amountOut, uint160 sqrtPriceX96After, uint32 initializedTicksCrossed, uint256 gasEstimate)",
]);

const SWAP_ROUTER_02_ABI = parseAbi([
  "function exactInputSingle((address tokenIn, address tokenOut, uint24 fee, address recipient, uint256 amountIn, uint256 amountOutMinimum, uint160 sqrtPriceLimitX96) params) payable returns (uint256 amountOut)",
  "function unwrapWETH9(uint256 amountMinimum, address recipient) payable",
  "function multicall(bytes[] data) payable returns (bytes[] results)",
]);

const ERC20_WRITE_ABI = parseAbi([
  "function approve(address spender, uint256 amount) returns (bool)",
  "function transfer(address to, uint256 amount) returns (bool)",
]);

const WETH_ABI = parseAbi([
  "function deposit() payable",
  "function withdraw(uint256 wad)",
  "function approve(address spender, uint256 amount) returns (bool)",
]);

const V3_FACTORY_ABI = parseAbi([
  "function getPool(address tokenA, address tokenB, uint24 fee) view returns (address)",
]);

const V3_POOL_ABI = parseAbi([
  "function slot0() view returns (uint160 sqrtPriceX96, int24 tick, uint16 observationIndex, uint16 observationCardinality, uint16 observationCardinalityNext, uint8 feeProtocol, bool unlocked)",
  "function tickSpacing() view returns (int24)",
  "function liquidity() view returns (uint128)",
]);

const V3_NPM_MINT_ABI = parseAbi([
  "function mint((address token0, address token1, uint24 fee, int24 tickLower, int24 tickUpper, uint256 amount0Desired, uint256 amount1Desired, uint256 amount0Min, uint256 amount1Min, address recipient, uint256 deadline) params) payable returns (uint256 tokenId, uint128 liquidity, uint256 amount0, uint256 amount1)",
]);

// SwapRouter02 sentinel for "hold tokens inside router until unwrapWETH9"
const ROUTER_ADDRESS_THIS = "0x0000000000000000000000000000000000000002" as Address;

export interface SwapQuote {
  amountOut: bigint;
  fee: number;
  gasEstimate: bigint;
}

export async function getUniswapV3Quote(
  tokenIn: TokenConfig,
  tokenOut: TokenConfig,
  amountIn: bigint
): Promise<SwapQuote | null> {
  if (amountIn <= 0n) return null;

  const actualIn = tokenIn.isNative ? UNISWAP_SEPOLIA.weth : tokenIn.address;
  const actualOut = tokenOut.isNative ? UNISWAP_SEPOLIA.weth : tokenOut.address;

  // Direct ETH <-> WETH wrap/unwrap is 1:1
  if (actualIn.toLowerCase() === actualOut.toLowerCase()) {
    return { amountOut: amountIn, fee: 0, gasEstimate: 45_000n };
  }

  const client = createSepoliaClient();
  const candidateFees = [500, 3000, 10000];

  const quotes = await Promise.all(
    candidateFees.map(async (fee): Promise<SwapQuote | null> => {
      try {
        const { result } = await client.simulateContract({
          address: UNISWAP_SEPOLIA.quoterV2,
          abi: QUOTER_V2_ABI,
          functionName: "quoteExactInputSingle",
          args: [
            {
              tokenIn: actualIn,
              tokenOut: actualOut,
              amountIn,
              fee,
              sqrtPriceLimitX96: 0n,
            },
          ],
        });
        return {
          amountOut: result[0],
          fee,
          gasEstimate: result[3],
        };
      } catch {
        return null;
      }
    })
  );

  const valid = quotes.filter((q): q is SwapQuote => q !== null && q.amountOut > 0n);
  if (valid.length === 0) return null;
  valid.sort((a, b) => (b.amountOut > a.amountOut ? 1 : -1));
  return valid[0];
}

export function buildSendCalls(params: {
  token: TokenConfig;
  recipient: Address;
  amount: bigint;
}): EvmCall[] {
  if (params.token.isNative || params.token.address.toLowerCase() === NATIVE_ETH_ADDRESS) {
    return [{ target: params.recipient, value: params.amount, data: "0x" }];
  }
  return [
    {
      target: params.token.address,
      value: 0n,
      data: encodeFunctionData({
        abi: ERC20_WRITE_ABI,
        functionName: "transfer",
        args: [params.recipient, params.amount],
      }),
    },
  ];
}

export function buildUniswapSwapCalls(params: {
  tokenIn: TokenConfig;
  tokenOut: TokenConfig;
  amountIn: bigint;
  amountOutMinimum: bigint;
  fee: number;
  nextVault: Address;
}): EvmCall[] {
  const { tokenIn, tokenOut, amountIn, amountOutMinimum, fee, nextVault } = params;

  // ETH -> WETH wrap
  if (tokenIn.isNative && tokenOut.address.toLowerCase() === UNISWAP_SEPOLIA.weth.toLowerCase()) {
    return [
      {
        target: UNISWAP_SEPOLIA.weth,
        value: amountIn,
        data: encodeFunctionData({ abi: WETH_ABI, functionName: "deposit" }),
      },
    ];
  }

  // WETH -> ETH unwrap
  if (tokenOut.isNative && tokenIn.address.toLowerCase() === UNISWAP_SEPOLIA.weth.toLowerCase()) {
    return [
      {
        target: UNISWAP_SEPOLIA.weth,
        value: 0n,
        data: encodeFunctionData({
          abi: WETH_ABI,
          functionName: "withdraw",
          args: [amountIn],
        }),
      },
    ];
  }

  // Native ETH -> ERC-20 via SwapRouter02 (output goes straight to nextVault!)
  if (tokenIn.isNative) {
    return [
      {
        target: UNISWAP_SEPOLIA.swapRouter02,
        value: amountIn,
        data: encodeFunctionData({
          abi: SWAP_ROUTER_02_ABI,
          functionName: "exactInputSingle",
          args: [
            {
              tokenIn: UNISWAP_SEPOLIA.weth,
              tokenOut: tokenOut.address,
              fee,
              recipient: nextVault,
              amountIn,
              amountOutMinimum,
              sqrtPriceLimitX96: 0n,
            },
          ],
        }),
      },
    ];
  }

  // ERC-20 -> Native ETH via SwapRouter02 multicall (exactInputSingle + unwrapWETH9 -> nextVault!)
  if (tokenOut.isNative) {
    const swapData = encodeFunctionData({
      abi: SWAP_ROUTER_02_ABI,
      functionName: "exactInputSingle",
      args: [
        {
          tokenIn: tokenIn.address,
          tokenOut: UNISWAP_SEPOLIA.weth,
          fee,
          recipient: ROUTER_ADDRESS_THIS,
          amountIn,
          amountOutMinimum,
          sqrtPriceLimitX96: 0n,
        },
      ],
    });
    const unwrapData = encodeFunctionData({
      abi: SWAP_ROUTER_02_ABI,
      functionName: "unwrapWETH9",
      args: [amountOutMinimum, nextVault],
    });
    return [
      {
        target: tokenIn.address,
        value: 0n,
        data: encodeFunctionData({
          abi: ERC20_WRITE_ABI,
          functionName: "approve",
          args: [UNISWAP_SEPOLIA.swapRouter02, amountIn],
        }),
      },
      {
        target: UNISWAP_SEPOLIA.swapRouter02,
        value: 0n,
        data: encodeFunctionData({
          abi: SWAP_ROUTER_02_ABI,
          functionName: "multicall",
          args: [[swapData, unwrapData]],
        }),
      },
    ];
  }

  // ERC-20 -> ERC-20 via SwapRouter02 (output goes straight to nextVault!)
  return [
    {
      target: tokenIn.address,
      value: 0n,
      data: encodeFunctionData({
        abi: ERC20_WRITE_ABI,
        functionName: "approve",
        args: [UNISWAP_SEPOLIA.swapRouter02, amountIn],
      }),
    },
    {
      target: UNISWAP_SEPOLIA.swapRouter02,
      value: 0n,
      data: encodeFunctionData({
        abi: SWAP_ROUTER_02_ABI,
        functionName: "exactInputSingle",
        args: [
          {
            tokenIn: tokenIn.address,
            tokenOut: tokenOut.address,
            fee,
            recipient: nextVault,
            amountIn,
            amountOutMinimum,
            sqrtPriceLimitX96: 0n,
          },
        ],
      }),
    },
  ];
}

/**
 * 1-Click Atomic ETH-to-Uniswap-V3-LP Zap:
 * Inside ONE EIP-7702 tx, swaps 50% ETH -> pairToken, wraps 50% ETH -> WETH,
 * approves NonfungiblePositionManager, and mints an active in-range Uniswap V3 LP NFT
 * directly to `nextVault`. Any leftover dust is automatically swept to `nextVault` by ZettaBurnSweeper.
 */
export async function buildUniswapZapMintPositionCalls(params: {
  pairToken: TokenConfig;
  fee: number;
  ethAmountTotal: bigint;
  currentVault: Address;
  nextVault: Address;
}): Promise<{
  calls: EvmCall[];
  tickLower: number;
  tickUpper: number;
  currentTick: number;
  expectedPairTokenAmount: bigint;
}> {
  const { pairToken, fee, ethAmountTotal, currentVault, nextVault } = params;
  const client = createSepoliaClient();

  const poolAddress = await client.readContract({
    address: UNISWAP_SEPOLIA.factory,
    abi: V3_FACTORY_ABI,
    functionName: "getPool",
    args: [UNISWAP_SEPOLIA.weth, pairToken.address, fee],
  });

  if (poolAddress === "0x0000000000000000000000000000000000000000") {
    throw new Error(`No Uniswap V3 pool found for WETH/${pairToken.symbol} (${fee / 10000}%)`);
  }

  const [slot0, tickSpacingRaw] = await Promise.all([
    client.readContract({ address: poolAddress, abi: V3_POOL_ABI, functionName: "slot0" }),
    client.readContract({ address: poolAddress, abi: V3_POOL_ABI, functionName: "tickSpacing" }),
  ]);

  const currentTick = Number(slot0[1]);
  const tickSpacing = Number(tickSpacingRaw);
  const alignedTick = Math.floor(currentTick / tickSpacing) * tickSpacing;
  const rangeTicks = tickSpacing * 100; // Wide active range around spot
  const MIN_TICK = -887220;
  const MAX_TICK = 887220;
  const tickLower = Math.max(MIN_TICK, alignedTick - rangeTicks);
  const tickUpper = Math.min(MAX_TICK, alignedTick + rangeTicks);

  const halfSwap = ethAmountTotal / 2n;
  const halfWrap = ethAmountTotal - halfSwap;

  // Quote expected pairToken out for halfSwap
  const { result: quoteRes } = await client.simulateContract({
    address: UNISWAP_SEPOLIA.quoterV2,
    abi: QUOTER_V2_ABI,
    functionName: "quoteExactInputSingle",
    args: [
      {
        tokenIn: UNISWAP_SEPOLIA.weth,
        tokenOut: pairToken.address,
        amountIn: halfSwap,
        fee,
        sqrtPriceLimitX96: 0n,
      },
    ],
  });

  const expectedPairOut = quoteRes[0];
  if (expectedPairOut <= 0n) {
    throw new Error("Pool quote returned zero output");
  }
  // Use 95% of quoted output as amountDesired so mint never fails due to slight price movement
  const pairDesired = (expectedPairOut * 95n) / 100n;
  const minSwapOut = (expectedPairOut * 90n) / 100n;

  const wethIsToken0 = UNISWAP_SEPOLIA.weth.toLowerCase() < pairToken.address.toLowerCase();
  const token0 = wethIsToken0 ? UNISWAP_SEPOLIA.weth : pairToken.address;
  const token1 = wethIsToken0 ? pairToken.address : UNISWAP_SEPOLIA.weth;
  const amount0Desired = wethIsToken0 ? halfWrap : pairDesired;
  const amount1Desired = wethIsToken0 ? pairDesired : halfWrap;

  const deadline = BigInt(Math.floor(Date.now() / 1000) + 600);

  const calls: EvmCall[] = [
    // 1. Swap 50% ETH -> pairToken (delivered to currentVault for LP minting)
    {
      target: UNISWAP_SEPOLIA.swapRouter02,
      value: halfSwap,
      data: encodeFunctionData({
        abi: SWAP_ROUTER_02_ABI,
        functionName: "exactInputSingle",
        args: [
          {
            tokenIn: UNISWAP_SEPOLIA.weth,
            tokenOut: pairToken.address,
            fee,
            recipient: currentVault,
            amountIn: halfSwap,
            amountOutMinimum: minSwapOut,
            sqrtPriceLimitX96: 0n,
          },
        ],
      }),
    },
    // 2. Wrap 50% ETH -> WETH
    {
      target: UNISWAP_SEPOLIA.weth,
      value: halfWrap,
      data: encodeFunctionData({ abi: WETH_ABI, functionName: "deposit" }),
    },
    // 3. Approve NPM for WETH
    {
      target: UNISWAP_SEPOLIA.weth,
      value: 0n,
      data: encodeFunctionData({
        abi: WETH_ABI,
        functionName: "approve",
        args: [UNISWAP_SEPOLIA.positionManager, halfWrap],
      }),
    },
    // 4. Approve NPM for pairToken
    {
      target: pairToken.address,
      value: 0n,
      data: encodeFunctionData({
        abi: ERC20_WRITE_ABI,
        functionName: "approve",
        args: [UNISWAP_SEPOLIA.positionManager, expectedPairOut * 2n],
      }),
    },
    // 5. Mint active Uniswap V3 LP NFT straight into `nextVault`!
    {
      target: UNISWAP_SEPOLIA.positionManager,
      value: 0n,
      data: encodeFunctionData({
        abi: V3_NPM_MINT_ABI,
        functionName: "mint",
        args: [
          {
            token0,
            token1,
            fee,
            tickLower,
            tickUpper,
            amount0Desired,
            amount1Desired,
            amount0Min: 0n,
            amount1Min: 0n,
            recipient: nextVault,
            deadline,
          },
        ],
      }),
    },
  ];

  return {
    calls,
    tickLower,
    tickUpper,
    currentTick,
    expectedPairTokenAmount: expectedPairOut,
  };
}
