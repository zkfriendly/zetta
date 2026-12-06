import { createPublicClient, fallback, http, type Address } from "viem";
import { english, generateMnemonic, mnemonicToAccount, type HDAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { SEPOLIA_RPC_URLS } from "./config";

export function createSepoliaClient() {
  return createPublicClient({
    chain: sepolia,
    transport: fallback(
      SEPOLIA_RPC_URLS.map((url) => http(url, { timeout: 15_000, retryCount: 2 })),
      { rank: false }
    ),
  });
}

export function generateNewSeedPhrase(): string {
  return generateMnemonic(english);
}

export function validateSeedPhrase(mnemonic: string): boolean {
  const words = mnemonic.trim().toLowerCase().split(/\s+/);
  if (words.length !== 12 && words.length !== 24) return false;
  try {
    mnemonicToAccount(words.join(" "), { addressIndex: 0 });
    return true;
  } catch {
    return false;
  }
}

export function deriveVaultAccount(mnemonic: string, vaultIndex: number): HDAccount {
  return mnemonicToAccount(mnemonic.trim().toLowerCase().replace(/\s+/g, " "), {
    addressIndex: vaultIndex,
  });
}

export function deriveVaultAddress(mnemonic: string, vaultIndex: number): Address {
  return deriveVaultAccount(mnemonic, vaultIndex).address;
}

export function getDerivationPath(vaultIndex: number): string {
  return `m/44'/60'/0'/0/${vaultIndex}`;
}

export interface VaultSecurityProof {
  index: number;
  address: Address;
  path: string;
  nonce: number;
  codeLength: number;
  ethBalance: bigint;
  isExposed: boolean; // true if nonce > 0 or delegated code present
  isQuantumSafe: boolean; // true iff nonce === 0 && codeLength === 0
}

/**
 * Inspects a range of HD vaults on Sepolia to verify on-chain quantum safety (nonce === 0, no code)
 * and empty burned-vault status.
 */
export async function inspectVaultChain(
  mnemonic: string,
  upToIndex: number
): Promise<VaultSecurityProof[]> {
  const client = createSepoliaClient();
  const indices = Array.from({ length: upToIndex + 1 }, (_, i) => i);

  return Promise.all(
    indices.map(async (index) => {
      const address = deriveVaultAddress(mnemonic, index);
      const [nonce, code, ethBalance] = await Promise.all([
        client.getTransactionCount({ address }),
        client.getCode({ address }),
        client.getBalance({ address }),
      ]);
      const codeHex = code ?? "0x";
      const codeLength = codeHex === "0x" ? 0 : (codeHex.length - 2) / 2;
      const isExposed = nonce > 0 || codeLength > 0;
      return {
        index,
        address,
        path: getDerivationPath(index),
        nonce,
        codeLength,
        ethBalance,
        isExposed,
        isQuantumSafe: !isExposed,
      };
    })
  );
}

/**
 * Recovers the active unexposed vault index purely from a seed phrase by scanning on-chain nonces/code.
 * Finds the first index `i` where `nonce === 0 && code === '0x'`.
 */
export async function discoverActiveVaultIndexFromSeed(
  mnemonic: string,
  maxScan = 25
): Promise<number> {
  const client = createSepoliaClient();
  for (let i = 0; i < maxScan; i++) {
    const address = deriveVaultAddress(mnemonic, i);
    const [nonce, code] = await Promise.all([
      client.getTransactionCount({ address }),
      client.getCode({ address }),
    ]);
    const hasCode = Boolean(code && code !== "0x");
    if (nonce === 0 && !hasCode) {
      return i;
    }
  }
  return maxScan;
}
