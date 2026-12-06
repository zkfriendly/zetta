import fs from "node:fs";
import path from "node:path";
import { createPublicClient, createWalletClient, fallback, http, parseGwei, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { SEPOLIA_RPC_URLS } from "./config";

const envCache = new Map<string, string | null>();
let relayerQueue: Promise<unknown> = Promise.resolve();

/**
 * Loads an environment variable from process.env first (Vercel / Railway / Fly / Docker),
 * falling back to ./.env or workspace root ../.env for seamless local dev.
 */
export function loadServerEnv(name: string): string | null {
  const rawDirect = process.env[name]?.trim();
  if (rawDirect) return rawDirect.replace(/^["']|["']$/g, "").trim();
  if (envCache.has(name)) return envCache.get(name) ?? null;

  const candidates = [
    path.resolve(process.cwd(), ".env"),
    path.resolve(process.cwd(), "../.env"),
    "/etc/secrets/.env",
  ];

  const pattern = new RegExp(`^(?:export\\s+)?${name}\\s*=\\s*(.+)$`, "m");
  for (const filePath of candidates) {
    if (fs.existsSync(filePath)) {
      const content = fs.readFileSync(filePath, "utf8");
      const match = content.match(pattern);
      if (match && match[1].trim()) {
        const cleaned = match[1].trim().replace(/^["']|["']$/g, "").trim();
        envCache.set(name, cleaned);
        return cleaned;
      }
    }
  }

  envCache.set(name, null);
  return null;
}

function loadPrivateKey(): Hex {
  const key = loadServerEnv("PRIVATE_KEY");
  if (key && /^0x[0-9a-fA-F]{64}$/.test(key)) {
    return key as Hex;
  }
  if (key && /^[0-9a-fA-F]{64}$/.test(key)) {
    return `0x${key}` as Hex;
  }
  throw new Error(
    "PRIVATE_KEY not found in environment or .env file. Add PRIVATE_KEY and GEMINI_API_KEY in Render → Environment."
  );
}

export function getServerRpcUrls(): string[] {
  const custom = loadServerEnv("SEPOLIA_RPC_URL");
  return [...(custom ? [custom] : []), ...SEPOLIA_RPC_URLS];
}

export function getServerClients() {
  const account = privateKeyToAccount(loadPrivateKey());
  const transport = fallback(
    getServerRpcUrls().map((url) => http(url, { timeout: 25_000, retryCount: 2 })),
    { rank: false }
  );

  const publicClient = createPublicClient({
    chain: sepolia,
    transport,
  });

  const walletClient = createWalletClient({
    account,
    chain: sepolia,
    transport,
  });

  return { account, publicClient, walletClient };
}

/**
 * Computes generous EIP-1559 fees for Sepolia so demo transactions always confirm in the next block (~12s).
 */
export async function getFastSepoliaFees(
  publicClient: ReturnType<typeof getServerClients>["publicClient"]
) {
  const maxPriorityFeePerGas = parseGwei("1.5");
  try {
    const block = await publicClient.getBlock({ blockTag: "latest" });
    const baseFee = block.baseFeePerGas ?? parseGwei("0.5");
    return {
      maxPriorityFeePerGas,
      maxFeePerGas: baseFee * 2n + maxPriorityFeePerGas,
    };
  } catch {
    return {
      maxPriorityFeePerGas,
      maxFeePerGas: parseGwei("5"),
    };
  }
}

/**
 * Serializes relayer writes so concurrent API calls never collide on EOA nonces.
 */
export function withRelayerLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = relayerQueue.then(fn, fn);
  relayerQueue = next.catch(() => {});
  return next;
}
