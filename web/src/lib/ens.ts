import {
  decodeAbiParameters,
  encodeFunctionData,
  keccak256,
  namehash,
  parseAbi,
  stringToHex,
  toBytes,
  toHex,
  type Address,
  type Hex,
} from "viem";
import { ENS_SEPOLIA, ZETTA_CONTRACTS } from "./config";
import { createSepoliaClient } from "./hdWallet";

export const ZETTA_ENS_RESOLVER_ABI = parseAbi([
  "function isAvailable(string label) view returns (bool)",
  "function getVaultInfo(string label) view returns (address currentVault, uint256 currentIndex, bool registered)",
  "function registerSubname(string label, address initialVault) returns (bytes32 labelHash)",
  "function rotateVault(bytes32 labelHash, address nextVault)",
  "function resolve(bytes name, bytes data) view returns (bytes)",
]);

const UNIVERSAL_RESOLVER_ABI = parseAbi([
  "function resolve(bytes name, bytes data) view returns (bytes result, address resolver)",
]);

const RESOLVER_DATA_ABI = parseAbi([
  "function addr(bytes32 node) view returns (address)",
  "function text(bytes32 node, string key) view returns (string)",
]);

export function sanitizeEnsLabel(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/\.zetta\.eth$/i, "")
    .replace(/[^a-z0-9-]/g, "");
}

export function formatFullEnsName(label: string): string {
  const clean = sanitizeEnsLabel(label);
  return clean ? `${clean}.${ZETTA_CONTRACTS.parentDomain}` : "";
}

export function computeLabelHash(label: string): Hex {
  return keccak256(stringToHex(sanitizeEnsLabel(label)));
}

/**
 * DNS-encodes an ENS name per ENSIP-10 / RFC 1035 (e.g. "alice.zetta.eth" -> 0x05616c696365057a657474610365746800).
 */
export function dnsEncodeName(name: string): Hex {
  const normalized = name.trim().toLowerCase().replace(/^\.+|\.+$/g, "");
  if (!normalized) return "0x00";
  const labels = normalized.split(".");
  const bytes: number[] = [];
  for (const label of labels) {
    const encoded = toBytes(label);
    bytes.push(encoded.length, ...encoded);
  }
  bytes.push(0);
  return toHex(new Uint8Array(bytes));
}

export async function checkSubnameAvailable(label: string): Promise<boolean> {
  const clean = sanitizeEnsLabel(label);
  if (!clean || clean.length > 32 || clean.startsWith("-") || clean.endsWith("-")) {
    return false;
  }
  const client = createSepoliaClient();
  return client.readContract({
    address: ZETTA_CONTRACTS.ensResolver,
    abi: ZETTA_ENS_RESOLVER_ABI,
    functionName: "isAvailable",
    args: [clean],
  });
}

export async function getZettaEnsInfo(label: string): Promise<{
  currentVault: Address;
  currentIndex: number;
  registered: boolean;
}> {
  const clean = sanitizeEnsLabel(label);
  const client = createSepoliaClient();
  const [currentVault, currentIndex, registered] = await client.readContract({
    address: ZETTA_CONTRACTS.ensResolver,
    abi: ZETTA_ENS_RESOLVER_ABI,
    functionName: "getVaultInfo",
    args: [clean],
  });
  return {
    currentVault,
    currentIndex: Number(currentIndex),
    registered,
  };
}

/**
 * Resolves ANY Sepolia ENS name (including `<label>.zetta.eth` via official ENSv2 UniversalResolver!)
 * directly on-chain.
 */
export async function resolveEnsViaUniversalResolver(fullName: string): Promise<{
  address: Address | null;
  resolver: Address | null;
  vaultIndexText?: string;
}> {
  const trimmed = fullName.trim().toLowerCase();
  if (!trimmed.includes(".")) return { address: null, resolver: null };

  const client = createSepoliaClient();
  const dnsName = dnsEncodeName(trimmed);
  const node = namehash(trimmed);

  try {
    const addrCalldata = encodeFunctionData({
      abi: RESOLVER_DATA_ABI,
      functionName: "addr",
      args: [node],
    });
    const [rawAddr, resolver] = await client.readContract({
      address: ENS_SEPOLIA.universalResolver,
      abi: UNIVERSAL_RESOLVER_ABI,
      functionName: "resolve",
      args: [dnsName, addrCalldata],
    });
    const [resolvedAddress] = decodeAbiParameters([{ type: "address" }], rawAddr);

    let vaultIndexText: string | undefined;
    if (trimmed.endsWith(`.${ZETTA_CONTRACTS.parentDomain}`)) {
      try {
        const textCalldata = encodeFunctionData({
          abi: RESOLVER_DATA_ABI,
          functionName: "text",
          args: [node, "pq.vaultIndex"],
        });
        const [rawText] = await client.readContract({
          address: ENS_SEPOLIA.universalResolver,
          abi: UNIVERSAL_RESOLVER_ABI,
          functionName: "resolve",
          args: [dnsName, textCalldata],
        });
        const [decodedText] = decodeAbiParameters([{ type: "string" }], rawText);
        vaultIndexText = decodedText;
      } catch {
        // Ignore optional text record lookup failures
      }
    }

    const isZero = resolvedAddress === "0x0000000000000000000000000000000000000000";
    return {
      address: isZero ? null : resolvedAddress,
      resolver,
      vaultIndexText,
    };
  } catch {
    // Direct fallback for *.zetta.eth if UniversalResolver lookup has transient RPC issues
    if (trimmed.endsWith(`.${ZETTA_CONTRACTS.parentDomain}`)) {
      const label = trimmed.slice(0, -(`.${ZETTA_CONTRACTS.parentDomain}`).length);
      const info = await getZettaEnsInfo(label);
      if (info.registered) {
        return {
          address: info.currentVault,
          resolver: ZETTA_CONTRACTS.ensResolver,
          vaultIndexText: String(info.currentIndex),
        };
      }
    }
    return { address: null, resolver: null };
  }
}
