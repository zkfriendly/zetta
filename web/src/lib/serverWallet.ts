import fs from "node:fs";
import path from "node:path";
import { createPublicClient, createWalletClient, fallback, http, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { SEPOLIA_RPC_URLS } from "./config";

let cachedPrivateKey: Hex | null = null;
let relayerQueue: Promise<unknown> = Promise.resolve();

function loadPrivateKey(): Hex {
  if (cachedPrivateKey) return cachedPrivateKey;

  const envKey = process.env.PRIVATE_KEY?.trim();
  if (envKey && /^0x[0-9a-fA-F]{64}$/.test(envKey)) {
    cachedPrivateKey = envKey as Hex;
    return cachedPrivateKey;
  }

  // Fallback: read PRIVATE_KEY from workspace root ../.env or ./.env
  const candidates = [
    path.resolve(process.cwd(), ".env"),
    path.resolve(process.cwd(), "../.env"),
  ];

  for (const filePath of candidates) {
    if (fs.existsSync(filePath)) {
      const content = fs.readFileSync(filePath, "utf8");
      const match = content.match(/^PRIVATE_KEY\s*=\s*(0x[0-9a-fA-F]{64})/m);
      if (match) {
        cachedPrivateKey = match[1] as Hex;
        return cachedPrivateKey;
      }
    }
  }

  throw new Error("PRIVATE_KEY not found in environment or .env file");
}

export function getServerClients() {
  const account = privateKeyToAccount(loadPrivateKey());
  const transport = fallback(
    SEPOLIA_RPC_URLS.map((url) => http(url, { timeout: 25_000, retryCount: 2 })),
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
 * Serializes relayer writes so concurrent API calls never collide on EOA nonces.
 */
export function withRelayerLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = relayerQueue.then(fn, fn);
  relayerQueue = next.catch(() => {});
  return next;
}
