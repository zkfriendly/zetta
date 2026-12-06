import { type Address } from "viem";

export const SEPOLIA_CHAIN_ID = 11155111;

export const SEPOLIA_RPC_URLS: string[] = [
  ...(process.env.NEXT_PUBLIC_SEPOLIA_RPC_URL ? [process.env.NEXT_PUBLIC_SEPOLIA_RPC_URL] : []),
  "https://ethereum-sepolia-rpc.publicnode.com",
  "https://1rpc.io/sepolia",
];

export const ETHERSCAN_SEPOLIA = "https://sepolia.etherscan.io";

// Deployed Zetta Core Contracts on Sepolia
export const ZETTA_CONTRACTS = {
  burnSweeper: "0xb5444598383da9b616060A4846F2D73FDb8Dc1D3" as Address,
  ensResolver: "0x4f5741291ea13f6068b4635729AdE400f40a9c1d" as Address,
  parentDomain: "zetta.eth",
} as const;

// Official ENSv2 Sepolia Infrastructure
export const ENS_SEPOLIA = {
  universalResolver: "0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe" as Address,
  ethRegistry: "0xd4ebcbbdf463c9c45784603db0ddd499bc44a8b4" as Address,
  ethRegistrar: "0xf633e7fc17e2bbe0d0965d18ec1821dcb754a3d3" as Address,
} as const;

// Official Uniswap V3 Sepolia Infrastructure
export const UNISWAP_SEPOLIA = {
  factory: "0x0227628f3F023bb0B980b67D528571c95c6DaC1c" as Address,
  swapRouter02: "0x3bFA4769FB09eefC5a80d6E87c3B9C650f7Ae48E" as Address,
  positionManager: "0x1238536071E1c677A632429e3655c799b22cDA52" as Address,
  quoterV2: "0xEd1f6473345F45b75F8179591dd5bA1888cf2FB3" as Address,
  weth: "0xfFf9976782d46CC05630D1f6eBAb18b2324d6B14" as Address,
} as const;

export interface TokenConfig {
  symbol: string;
  name: string;
  address: Address; // 0x0000... for native ETH
  decimals: number;
  isNative?: boolean;
  uniswapPoolFee?: number; // Best liquid WETH pool fee tier on Sepolia
  color: string;
  fallbackUsdPrice: number;
}

export const NATIVE_ETH_ADDRESS = "0x0000000000000000000000000000000000000000" as Address;

export const FAMOUS_UNISWAP_TOKENS: TokenConfig[] = [
  {
    symbol: "ETH",
    name: "Ethereum",
    address: NATIVE_ETH_ADDRESS,
    decimals: 18,
    isNative: true,
    color: "#627EEA",
    fallbackUsdPrice: 2500,
  },
  {
    symbol: "WETH",
    name: "Wrapped Ether",
    address: "0xfFf9976782d46CC05630D1f6eBAb18b2324d6B14",
    decimals: 18,
    color: "#8B5CF6",
    fallbackUsdPrice: 2500,
  },
  {
    symbol: "USDC",
    name: "USD Coin",
    address: "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238",
    decimals: 6,
    uniswapPoolFee: 500,
    color: "#2775CA",
    fallbackUsdPrice: 1,
  },
  {
    symbol: "UNI",
    name: "Uniswap",
    address: "0x1f9840a85d5aF5bf1D1762F925BDADdC4201F984",
    decimals: 18,
    uniswapPoolFee: 3000,
    color: "#FF007A",
    fallbackUsdPrice: 8.5,
  },
  {
    symbol: "LINK",
    name: "Chainlink",
    address: "0x779877A7B0D9E8603169DdbD7836e478b4624789",
    decimals: 18,
    uniswapPoolFee: 3000,
    color: "#375BD2",
    fallbackUsdPrice: 15,
  },
  {
    symbol: "DAI",
    name: "Dai Stablecoin",
    address: "0xFF34B3d4Aee8ddCd6F9AFFFB6Fe49bD371b8a357",
    decimals: 18,
    uniswapPoolFee: 3000,
    color: "#F5AC37",
    fallbackUsdPrice: 1,
  },
  {
    symbol: "USDT",
    name: "Tether USD",
    address: "0x7169D38820dfd117C3FA1f22a697dBA58d90BA06",
    decimals: 6,
    uniswapPoolFee: 3000,
    color: "#26A17B",
    fallbackUsdPrice: 1,
  },
  {
    symbol: "AAVE",
    name: "Aave Token",
    address: "0x88541670E55cC00bEEFD87eB59EDd1b7C511AC9a",
    decimals: 18,
    uniswapPoolFee: 3000,
    color: "#B6509E",
    fallbackUsdPrice: 180,
  },
];

export const ERC20_TOKENS = FAMOUS_UNISWAP_TOKENS.filter((t) => !t.isNative);

export function getTokenByAddress(addr: string, extraTokens: TokenConfig[] = []): TokenConfig | undefined {
  const lower = addr.toLowerCase();
  return [...FAMOUS_UNISWAP_TOKENS, ...extraTokens].find((t) => t.address.toLowerCase() === lower);
}
