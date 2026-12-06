import {
  decodeAbiParameters,
  encodeFunctionData,
  formatEther,
  isAddress,
  parseAbi,
  parseEther,
  type Abi,
  type AbiFunction,
  type AbiParameter,
  type Address,
  type Hex,
} from "viem";
import {
  ERC20_TOKENS,
  FAMOUS_UNISWAP_TOKENS,
  SEPOLIA_RPC_URLS,
  UNISWAP_SEPOLIA,
  ZETTA_CONTRACTS,
} from "./config";
import { ZETTA_BURN_SWEEPER_ABI } from "./eip7702";
import { computeLabelHash } from "./ens";
import { createSepoliaClient } from "./hdWallet";

const BLOCKSCOUT_SEPOLIA_API = "https://eth-sepolia.blockscout.com/api/v2";
const UINT128_MAX = (1n << 128n) - 1n;
const UINT256_MAX = (1n << 256n) - 1n;

export interface RawCallSpec {
  description: string;
  target: string;
  functionSignature?: string;
  args?: unknown[];
  valueEth?: string;
  rawData?: string;
}

export interface CompiledVerifiedCall {
  description: string;
  target: Address;
  valueWei: string;
  valueEth: string;
  data: Hex;
  selector: Hex;
  functionSignature: string;
  argsDisplay: string;
}

export interface BundleSimulationResult {
  ok: boolean;
  error?: string;
  simulatedBlockNumber?: string;
  totalEthValue: number;
  compiledCalls: CompiledVerifiedCall[];
  excludeNftIds: string[];
  extraSweepTokens: Address[];
}

interface KnownContractEntry {
  name: string;
  address: Address;
  summary: string;
  signatures: string[];
}

const STANDARD_ERC20_SIGS = [
  "function name() view returns (string)",
  "function symbol() view returns (string)",
  "function decimals() view returns (uint8)",
  "function balanceOf(address account) view returns (uint256)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 amount) returns (bool)",
  "function transfer(address to, uint256 amount) returns (bool)",
];

const KNOWN_CONTRACTS: KnownContractEntry[] = [
  {
    name: "Uniswap V3 NonfungiblePositionManager",
    address: UNISWAP_SEPOLIA.positionManager,
    summary:
      "Manages Uniswap V3 LP NFTs on Sepolia: read positions, increaseLiquidity, decreaseLiquidity, collect fees/principal, and burn empty NFTs.",
    signatures: [
      "function positions(uint256 tokenId) view returns (uint96 nonce, address operator, address token0, address token1, uint24 fee, int24 tickLower, int24 tickUpper, uint128 liquidity, uint256 feeGrowthInside0LastX128, uint256 feeGrowthInside1LastX128, uint128 tokensOwed0, uint128 tokensOwed1)",
      "function ownerOf(uint256 tokenId) view returns (address)",
      "function balanceOf(address owner) view returns (uint256)",
      "function tokenOfOwnerByIndex(address owner, uint256 index) view returns (uint256)",
      "function decreaseLiquidity((uint256 tokenId, uint128 liquidity, uint256 amount0Min, uint256 amount1Min, uint256 deadline) params) payable returns (uint256 amount0, uint256 amount1)",
      "function collect((uint256 tokenId, address recipient, uint128 amount0Max, uint128 amount1Max) params) payable returns (uint256 amount0, uint256 amount1)",
      "function burn(uint256 tokenId) payable",
      "function increaseLiquidity((uint256 tokenId, uint256 amount0Desired, uint256 amount1Desired, uint256 amount0Min, uint256 amount1Min, uint256 deadline) params) payable returns (uint128 liquidity, uint256 amount0, uint256 amount1)",
      "function safeTransferFrom(address from, address to, uint256 tokenId)",
      "function approve(address to, uint256 tokenId)",
    ],
  },
  {
    name: "Uniswap V3 SwapRouter02",
    address: UNISWAP_SEPOLIA.swapRouter02,
    summary: "Executes single-hop and multi-hop Uniswap V3 swaps on Sepolia.",
    signatures: [
      "function exactInputSingle((address tokenIn, address tokenOut, uint24 fee, address recipient, uint256 amountIn, uint256 amountOutMinimum, uint160 sqrtPriceLimitX96) params) payable returns (uint256 amountOut)",
      "function unwrapWETH9(uint256 amountMinimum, address recipient) payable",
      "function multicall(bytes[] data) payable returns (bytes[] results)",
    ],
  },
  {
    name: "WETH9 (Wrapped Ether)",
    address: UNISWAP_SEPOLIA.weth,
    summary: "Canonical Sepolia Wrapped Ether: deposit() wraps ETH→WETH, withdraw(wad) unwraps WETH→ETH.",
    signatures: [
      ...STANDARD_ERC20_SIGS,
      "function deposit() payable",
      "function withdraw(uint256 wad)",
    ],
  },
  ...FAMOUS_UNISWAP_TOKENS.filter(
    (t) => !t.isNative && t.address.toLowerCase() !== UNISWAP_SEPOLIA.weth.toLowerCase()
  ).map((t) => ({
    name: `${t.name} (${t.symbol})`,
    address: t.address,
    summary: `Sepolia ERC-20 token ${t.symbol} (${t.decimals} decimals).`,
    signatures: STANDARD_ERC20_SIGS,
  })),
];

const ALIAS_MAP: Record<string, Address> = {
  npm: UNISWAP_SEPOLIA.positionManager,
  positionmanager: UNISWAP_SEPOLIA.positionManager,
  nonfungiblepositionmanager: UNISWAP_SEPOLIA.positionManager,
  uniswaplp: UNISWAP_SEPOLIA.positionManager,
  router: UNISWAP_SEPOLIA.swapRouter02,
  swaprouter: UNISWAP_SEPOLIA.swapRouter02,
  swaprouter02: UNISWAP_SEPOLIA.swapRouter02,
  factory: UNISWAP_SEPOLIA.factory,
  weth: UNISWAP_SEPOLIA.weth,
  weth9: UNISWAP_SEPOLIA.weth,
  ...Object.fromEntries(
    FAMOUS_UNISWAP_TOKENS.filter((t) => !t.isNative).map((t) => [t.symbol.toLowerCase(), t.address])
  ),
};

let cachedSweeperCode: Hex | null = null;

async function getSweeperRuntimeCode(): Promise<Hex> {
  if (cachedSweeperCode && cachedSweeperCode !== "0x") return cachedSweeperCode;
  const client = createSepoliaClient();
  const code = await client.getCode({ address: ZETTA_CONTRACTS.burnSweeper });
  if (!code || code === "0x") {
    throw new Error("Could not load ZettaBurnSweeper bytecode from Sepolia.");
  }
  cachedSweeperCode = code;
  return code;
}

export function resolveContractAliasOrAddress(input: string): Address | null {
  const cleaned = input.trim();
  if (isAddress(cleaned)) return cleaned as Address;
  const key = cleaned.toLowerCase().replace(/[^a-z0-9]/g, "");
  return ALIAS_MAP[key] ?? null;
}

function formatAbiJsonParam(p: { type: string; name?: string; components?: Array<{ type: string; name?: string; components?: unknown[] }> }): string {
  if (p.type.startsWith("tuple") && Array.isArray(p.components)) {
    const suffix = p.type.slice("tuple".length);
    const inner = p.components
      .map((c) => formatAbiJsonParam(c as { type: string; name?: string; components?: Array<{ type: string; name?: string; components?: unknown[] }> }))
      .join(", ");
    return `(${inner})${suffix}${p.name ? ` ${p.name}` : ""}`;
  }
  return `${p.type}${p.name ? ` ${p.name}` : ""}`;
}

function formatAbiJsonFunction(item: {
  type?: string;
  name?: string;
  stateMutability?: string;
  inputs?: Array<{ type: string; name?: string; components?: unknown[] }>;
  outputs?: Array<{ type: string; name?: string; components?: unknown[] }>;
}): string | null {
  if (item.type !== "function" || !item.name) return null;
  const inputs = (item.inputs ?? []).map((p) => formatAbiJsonParam(p as never)).join(", ");
  const mut =
    item.stateMutability && item.stateMutability !== "nonpayable" ? ` ${item.stateMutability}` : "";
  const outputs =
    item.outputs && item.outputs.length > 0
      ? ` returns (${item.outputs.map((p) => formatAbiJsonParam(p as never)).join(", ")})`
      : "";
  return `function ${item.name}(${inputs})${mut}${outputs}`;
}

/**
 * Discovers any Sepolia contract's callable functions (instant for known DeFi contracts,
 * live Sepolia Blockscout verified ABI lookup for any arbitrary 0x contract address).
 */
export async function inspectSepoliaContract(addressOrAlias: string): Promise<{
  found: boolean;
  address?: Address;
  name?: string;
  verified?: boolean;
  summary?: string;
  signatures?: string[];
  error?: string;
}> {
  const addr = resolveContractAliasOrAddress(addressOrAlias);
  if (!addr) {
    return { found: false, error: `Unknown contract alias or invalid address: ${addressOrAlias}` };
  }

  const known = KNOWN_CONTRACTS.find((k) => k.address.toLowerCase() === addr.toLowerCase());
  if (known) {
    return {
      found: true,
      address: known.address,
      name: known.name,
      verified: true,
      summary: known.summary,
      signatures: known.signatures,
    };
  }

  try {
    const res = await fetch(`${BLOCKSCOUT_SEPOLIA_API}/smart-contracts/${addr}`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(8000),
    });
    if (res.ok) {
      const data = (await res.json()) as {
        name?: string;
        is_verified?: boolean;
        abi?: Array<{
          type?: string;
          name?: string;
          stateMutability?: string;
          inputs?: Array<{ type: string; name?: string; components?: unknown[] }>;
          outputs?: Array<{ type: string; name?: string; components?: unknown[] }>;
        }>;
      };
      const sigs = (data.abi ?? [])
        .map((item) => formatAbiJsonFunction(item))
        .filter((s): s is string => Boolean(s))
        .slice(0, 45);

      return {
        found: true,
        address: addr,
        name: data.name || "Verified Sepolia Contract",
        verified: Boolean(data.is_verified && sigs.length > 0),
        summary:
          sigs.length > 0
            ? `Fetched ${sigs.length} verified ABI functions live from Sepolia Blockscout.`
            : "Contract exists on Sepolia but ABI is not verified on Blockscout.",
        signatures: sigs,
      };
    }
  } catch {
    // Fall through to bytecode check
  }

  const client = createSepoliaClient();
  const code = await client.getCode({ address: addr }).catch(() => "0x");
  if (!code || code === "0x") {
    return {
      found: true,
      address: addr,
      name: "EOA (No Contract Code)",
      verified: false,
      summary: "Address is an externally owned account (no bytecode); supports plain ETH transfers.",
      signatures: [],
    };
  }

  return {
    found: true,
    address: addr,
    name: "Unverified Sepolia Contract",
    verified: false,
    summary:
      "Bytecode exists on Sepolia, but source ABI is not verified on Blockscout. Provide an exact Solidity function signature if known.",
    signatures: STANDARD_ERC20_SIGS,
  };
}

function normalizeSignature(sig: string): string {
  const trimmed = sig.trim();
  return trimmed.startsWith("function ") ? trimmed : `function ${trimmed}`;
}

interface PlaceholderContext {
  activeVault: Address;
  nextVault: Address;
  deadline: bigint;
}

function resolvePlaceholder(val: unknown, ctx: PlaceholderContext): unknown {
  if (typeof val !== "string") return val;
  const trimmed = val.trim();
  if (trimmed === "{{ACTIVE_VAULT}}" || trimmed === "$ACTIVE_VAULT") return ctx.activeVault;
  if (trimmed === "{{NEXT_VAULT}}" || trimmed === "$NEXT_VAULT") return ctx.nextVault;
  if (trimmed === "{{DEADLINE}}" || trimmed === "$DEADLINE") return ctx.deadline;
  if (trimmed === "{{UINT128_MAX}}" || trimmed === "$UINT128_MAX") return UINT128_MAX;
  if (trimmed === "{{UINT256_MAX}}" || trimmed === "$UINT256_MAX") return UINT256_MAX;
  return val;
}

function coerceAbiValue(param: AbiParameter, rawVal: unknown, ctx: PlaceholderContext): unknown {
  const val = resolvePlaceholder(rawVal, ctx);
  const t = param.type;

  // Dynamic or fixed-length array (e.g. uint256[], address[], tuple[])
  if (t.endsWith("]")) {
    const baseType = t.replace(/\[\d*\]$/, "");
    const itemParam = { ...param, type: baseType } as AbiParameter;
    if (!Array.isArray(val)) {
      throw new Error(`Expected array for parameter ${param.name || t}`);
    }
    return val.map((el) => coerceAbiValue(itemParam, el, ctx));
  }

  // Solidity tuple / struct
  if (t === "tuple" && "components" in param && Array.isArray(param.components)) {
    const components = param.components as readonly AbiParameter[];
    if (Array.isArray(val)) {
      if (val.length !== components.length) {
        throw new Error(
          `Tuple ${param.name || ""} expects ${components.length} fields, got ${val.length}`
        );
      }
      return components.map((comp, idx) => coerceAbiValue(comp, val[idx], ctx));
    }
    if (val && typeof val === "object") {
      const obj = val as Record<string, unknown>;
      const out: Record<string, unknown> = {};
      for (const comp of components) {
        if (!comp.name) {
          throw new Error("Unnamed tuple component requires positional array arguments.");
        }
        if (!(comp.name in obj)) {
          throw new Error(`Missing tuple field "${comp.name}"`);
        }
        out[comp.name] = coerceAbiValue(comp, obj[comp.name], ctx);
      }
      return out;
    }
    throw new Error(`Expected object or array for tuple parameter ${param.name || ""}`);
  }

  if (t.startsWith("uint") || t.startsWith("int")) {
    const bits = Number(t.replace(/^u?int/, "") || "256");
    if (typeof val === "bigint") {
      return bits <= 48 ? Number(val) : val;
    }
    if (typeof val === "number") {
      return bits <= 48 ? Math.trunc(val) : BigInt(Math.trunc(val));
    }
    if (typeof val === "string") {
      const bi = BigInt(val.trim());
      return bits <= 48 ? Number(bi) : bi;
    }
    throw new Error(`Invalid integer value "${String(val)}" for ${t}`);
  }

  if (t === "bool") {
    if (typeof val === "boolean") return val;
    if (typeof val === "string") return val.toLowerCase() === "true" || val === "1";
    return Boolean(val);
  }

  if (t === "address") {
    const s = String(val ?? "").trim();
    const resolved = resolveContractAliasOrAddress(s);
    if (!resolved) {
      throw new Error(`Invalid address "${s}" for parameter ${param.name || "address"}`);
    }
    return resolved;
  }

  if (t.startsWith("bytes")) {
    const s = String(val ?? "0x").trim();
    if (!s.startsWith("0x")) {
      throw new Error(`Bytes parameter ${param.name || t} must be 0x-prefixed hex`);
    }
    return s as Hex;
  }

  return String(val ?? "");
}

function serializeJsonSafe(value: unknown): unknown {
  if (typeof value === "bigint") return value.toString();
  if (Array.isArray(value)) return value.map(serializeJsonSafe);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, serializeJsonSafe(v)])
    );
  }
  return value;
}

/**
 * Executes any view/pure read call on any Sepolia contract via viem.
 */
export async function readSepoliaContract(params: {
  address: string;
  functionSignature: string;
  args?: unknown[];
  activeVault?: Address;
  nextVault?: Address;
}): Promise<{ ok: boolean; result?: unknown; error?: string }> {
  try {
    const addr = resolveContractAliasOrAddress(params.address);
    if (!addr) return { ok: false, error: `Invalid contract address: ${params.address}` };

    const sig = normalizeSignature(params.functionSignature);
    const abi = parseAbi([sig] as readonly string[]) as unknown as Abi;
    const fn = abi[0] as AbiFunction;
    if (!fn || fn.type !== "function") {
      return { ok: false, error: `Invalid Solidity function signature: ${params.functionSignature}` };
    }

    const ctx: PlaceholderContext = {
      activeVault: params.activeVault ?? ("0x0000000000000000000000000000000000000000" as Address),
      nextVault: params.nextVault ?? ("0x0000000000000000000000000000000000000000" as Address),
      deadline: BigInt(Math.floor(Date.now() / 1000) + 1200),
    };

    const rawArgs = params.args ?? [];
    if (rawArgs.length !== fn.inputs.length) {
      return {
        ok: false,
        error: `${fn.name} expects ${fn.inputs.length} argument(s), got ${rawArgs.length}`,
      };
    }
    const coercedArgs = fn.inputs.map((inp, idx) => coerceAbiValue(inp, rawArgs[idx], ctx));

    const client = createSepoliaClient();
    const out: unknown = await client.readContract({
      address: addr,
      abi,
      functionName: fn.name,
      args: coercedArgs,
    });

    // If outputs are named tuple/multiple values, return an object for easy LLM reading
    if (Array.isArray(out) && fn.outputs.length === out.length && fn.outputs.every((o) => o.name)) {
      const mapped: Record<string, unknown> = {};
      fn.outputs.forEach((o, i) => {
        mapped[o.name!] = serializeJsonSafe(out[i]);
      });
      return { ok: true, result: mapped };
    }

    return { ok: true, result: serializeJsonSafe(out) };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Contract read failed",
    };
  }
}

function decodeRevertReason(hexData?: string): string | null {
  if (!hexData || !hexData.startsWith("0x") || hexData.length < 10) return null;
  const selector = hexData.slice(0, 10).toLowerCase();
  try {
    // Error(string)
    if (selector === "0x08c379a0") {
      const [reason] = decodeAbiParameters([{ type: "string" }], `0x${hexData.slice(10)}` as Hex);
      return `Solidity revert: "${reason}"`;
    }
    // Panic(uint256)
    if (selector === "0x4e487b71") {
      const [code] = decodeAbiParameters([{ type: "uint256" }], `0x${hexData.slice(10)}` as Hex);
      return `Solidity panic code 0x${code.toString(16)}`;
    }
  } catch {
    // Fall through
  }
  return `Custom revert (${selector})`;
}

/**
 * Universal Verifiable EVM Compiler + Live Sepolia EIP-7702 Dry-Run Simulator.
 * 1. Deterministically ABI-encodes arbitrary calls via viem (never trusting raw LLM hex).
 * 2. Enforces target safety (cannot call activeVault/ZettaBurnSweeper/ZettaENSResolver directly).
 * 3. Runs a LIVE `eth_call` with EIP-7702 `stateOverride` executing the EXACT full
 *    `ZettaBurnSweeper.executeAndRotate` (user calls + ERC-20 sweeps + NFT migration +
 *    ENSv2 rotation + 100% ETH sweep) on live Sepolia state before proposing to the user!
 */
export async function compileAndSimulateAtomicBundle(params: {
  calls: RawCallSpec[];
  activeVault: Address;
  nextVault: Address;
  ensName?: string;
  heldNftIds?: string[];
  excludeNftIds?: string[];
  extraSweepTokens?: string[];
}): Promise<BundleSimulationResult> {
  const compiledCalls: CompiledVerifiedCall[] = [];
  const excludeNftIds = (params.excludeNftIds ?? [])
    .map((id) => String(id).trim())
    .filter((id) => /^\d+$/.test(id));
  const extraSweepTokens = (params.extraSweepTokens ?? [])
    .map((a) => resolveContractAliasOrAddress(a))
    .filter((a): a is Address => Boolean(a));

  const deadline = BigInt(Math.floor(Date.now() / 1000) + 1200);
  const ctx: PlaceholderContext = {
    activeVault: params.activeVault,
    nextVault: params.nextVault,
    deadline,
  };

  let totalValueWei = 0n;

  if (!Array.isArray(params.calls) || params.calls.length === 0) {
    return {
      ok: false,
      error: "At least one call is required in the bundle.",
      totalEthValue: 0,
      compiledCalls: [],
      excludeNftIds,
      extraSweepTokens,
    };
  }
  if (params.calls.length > 8) {
    return {
      ok: false,
      error: "Bundle exceeds safety limit of 8 calls per atomic transaction.",
      totalEthValue: 0,
      compiledCalls: [],
      excludeNftIds,
      extraSweepTokens,
    };
  }

  const forbiddenTargets = new Set<string>([
    params.activeVault.toLowerCase(),
    ZETTA_CONTRACTS.burnSweeper.toLowerCase(),
    ZETTA_CONTRACTS.ensResolver.toLowerCase(),
  ]);

  try {
    for (const c of params.calls) {
      const target = resolveContractAliasOrAddress(c.target);
      if (!target) {
        throw new Error(`Invalid target address/alias: "${c.target}"`);
      }
      if (forbiddenTargets.has(target.toLowerCase())) {
        throw new Error(
          `Direct calls to ${target} are blocked by Zetta security policy — ZettaBurnSweeper handles post-quantum sweeping and ENSv2 rotation automatically.`
        );
      }

      const valueEthStr = (c.valueEth ?? "0").trim() || "0";
      const valueWei = parseEther(valueEthStr);
      if (valueWei < 0n) throw new Error("ETH value cannot be negative.");
      totalValueWei += valueWei;

      let data: Hex = "0x";
      let fnDisplay = "ETH Transfer";
      let argsDisplay = valueWei > 0n ? `${valueEthStr} ETH` : "0 ETH";

      if (c.functionSignature && c.functionSignature.trim()) {
        const sig = normalizeSignature(c.functionSignature);
        const abi = parseAbi([sig] as readonly string[]) as unknown as Abi;
        const fn = abi[0] as AbiFunction;
        if (!fn || fn.type !== "function") {
          throw new Error(`Invalid Solidity signature: ${c.functionSignature}`);
        }
        const rawArgs = c.args ?? [];
        if (rawArgs.length !== fn.inputs.length) {
          throw new Error(
            `Function ${fn.name} expects ${fn.inputs.length} arg(s), received ${rawArgs.length}`
          );
        }
        const coerced = fn.inputs.map((inp, idx) => coerceAbiValue(inp, rawArgs[idx], ctx));
        data = encodeFunctionData({
          abi,
          functionName: fn.name,
          args: coerced,
        });
        fnDisplay = `${fn.name}(${fn.inputs.map((i) => i.name || i.type).join(", ")})`;
        argsDisplay = JSON.stringify(serializeJsonSafe(coerced));
        if (argsDisplay.length > 140) argsDisplay = `${argsDisplay.slice(0, 137)}…`;
      } else if (c.rawData && c.rawData.trim() && c.rawData.trim() !== "0x") {
        throw new Error(
          "Raw unverified calldata hex is disabled for safety — provide a human-readable functionSignature + args so Zetta can ABI-encode and display it verifiably."
        );
      }

      compiledCalls.push({
        description: c.description?.trim() || fnDisplay,
        target,
        valueWei: valueWei.toString(),
        valueEth: formatEther(valueWei),
        data,
        selector: (data.length >= 10 ? data.slice(0, 10) : "0x") as Hex,
        functionSignature: fnDisplay,
        argsDisplay,
      });
    }
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Failed to ABI-encode calls",
      totalEthValue: Number(formatEther(totalValueWei)),
      compiledCalls,
      excludeNftIds,
      extraSweepTokens,
    };
  }

  // Construct the exact full RotationPlan that ZettaBurnSweeper.executeAndRotate will run!
  const sweepSet = new Map<string, Address>();
  for (const t of ERC20_TOKENS) sweepSet.set(t.address.toLowerCase(), t.address);
  for (const extra of extraSweepTokens) sweepSet.set(extra.toLowerCase(), extra);
  const sweepTokens = Array.from(sweepSet.values());

  const excludeSet = new Set(excludeNftIds);
  const migratedNftIds = (params.heldNftIds ?? [])
    .filter((id) => /^\d+$/.test(id) && !excludeSet.has(id))
    .map((id) => BigInt(id));

  const ensLabel =
    params.ensName && params.ensName.toLowerCase().endsWith(".zetta.eth")
      ? params.ensName.slice(0, -".zetta.eth".length)
      : "";
  const ensLabelHash = ensLabel
    ? computeLabelHash(ensLabel)
    : ("0x0000000000000000000000000000000000000000000000000000000000000000" as Hex);

  const planStruct = {
    calls: compiledCalls.map((c) => ({
      target: c.target,
      value: BigInt(c.valueWei),
      data: c.data,
    })),
    sweepTokens,
    nftContracts: migratedNftIds.map(() => UNISWAP_SEPOLIA.positionManager),
    nftIds: migratedNftIds,
    ensResolver: ensLabel
      ? ZETTA_CONTRACTS.ensResolver
      : ("0x0000000000000000000000000000000000000000" as Address),
    ensLabelHash,
    nextVault: params.nextVault,
    relayerFee: 0n,
    deadline,
  };

  try {
    const sweeperCode = await getSweeperRuntimeCode();
    const calldata = encodeFunctionData({
      abi: ZETTA_BURN_SWEEPER_ABI,
      functionName: "executeAndRotate",
      args: [planStruct, "0x"],
    });

    // Live Sepolia EIP-7702 dry-run via eth_call + stateOverride!
    const rpcUrl = SEPOLIA_RPC_URLS[0];
    const [blockRes, simRes] = await Promise.all([
      fetch(rpcUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_blockNumber", params: [] }),
        signal: AbortSignal.timeout(10000),
      }).then((r) => r.json() as Promise<{ result?: string }>),
      fetch(rpcUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 2,
          method: "eth_call",
          params: [
            {
              from: params.activeVault,
              to: params.activeVault,
              data: calldata,
              gas: "0x5B8D80", // 6,000,000 gas ceiling
            },
            "latest",
            {
              [params.activeVault]: {
                code: sweeperCode,
              },
            },
          ],
        }),
        signal: AbortSignal.timeout(12000),
      }).then(
        (r) =>
          r.json() as Promise<{
            result?: string;
            error?: { message?: string; data?: string };
          }>
      ),
    ]);

    if (simRes.error) {
      const decoded = decodeRevertReason(simRes.error.data);
      const errMsg = decoded
        ? `${decoded} (${simRes.error.message || "execution reverted"})`
        : simRes.error.message || "EVM simulation reverted on Sepolia";
      return {
        ok: false,
        error: `Sepolia EIP-7702 simulation reverted: ${errMsg}`,
        totalEthValue: Number(formatEther(totalValueWei)),
        compiledCalls,
        excludeNftIds,
        extraSweepTokens,
      };
    }

    const simulatedBlockNumber = blockRes.result ? parseInt(blockRes.result, 16).toString() : undefined;

    return {
      ok: true,
      simulatedBlockNumber,
      totalEthValue: Number(formatEther(totalValueWei)),
      compiledCalls,
      excludeNftIds,
      extraSweepTokens,
    };
  } catch (err) {
    return {
      ok: false,
      error: `Sepolia dry-run failed: ${err instanceof Error ? err.message : "RPC error"}`,
      totalEthValue: Number(formatEther(totalValueWei)),
      compiledCalls,
      excludeNftIds,
      extraSweepTokens,
    };
  }
}
