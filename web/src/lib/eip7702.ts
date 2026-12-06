import {
  encodeAbiParameters,
  keccak256,
  type Address,
  type Hex,
} from "viem";
import { SEPOLIA_CHAIN_ID, UNISWAP_SEPOLIA, ZETTA_CONTRACTS } from "./config";
import { computeLabelHash } from "./ens";
import { createSepoliaClient, deriveVaultAccount } from "./hdWallet";
import { type EvmCall } from "./uniswap";

export const ZETTA_BURN_SWEEPER_ABI = [
  {
    type: "function",
    name: "rotationNonce",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "getRotationDigest",
    stateMutability: "view",
    inputs: [
      {
        name: "plan",
        type: "tuple",
        components: [
          {
            name: "calls",
            type: "tuple[]",
            components: [
              { name: "target", type: "address" },
              { name: "value", type: "uint256" },
              { name: "data", type: "bytes" },
            ],
          },
          { name: "sweepTokens", type: "address[]" },
          { name: "nftContracts", type: "address[]" },
          { name: "nftIds", type: "uint256[]" },
          { name: "ensResolver", type: "address" },
          { name: "ensLabelHash", type: "bytes32" },
          { name: "nextVault", type: "address" },
          { name: "relayerFee", type: "uint256" },
          { name: "deadline", type: "uint256" },
        ],
      },
      { name: "nonce_", type: "uint256" },
    ],
    outputs: [{ name: "", type: "bytes32" }],
  },
  {
    type: "function",
    name: "executeAndRotate",
    stateMutability: "payable",
    inputs: [
      {
        name: "plan",
        type: "tuple",
        components: [
          {
            name: "calls",
            type: "tuple[]",
            components: [
              { name: "target", type: "address" },
              { name: "value", type: "uint256" },
              { name: "data", type: "bytes" },
            ],
          },
          { name: "sweepTokens", type: "address[]" },
          { name: "nftContracts", type: "address[]" },
          { name: "nftIds", type: "uint256[]" },
          { name: "ensResolver", type: "address" },
          { name: "ensLabelHash", type: "bytes32" },
          { name: "nextVault", type: "address" },
          { name: "relayerFee", type: "uint256" },
          { name: "deadline", type: "uint256" },
        ],
      },
      { name: "signature", type: "bytes" },
    ],
    outputs: [],
  },
] as const;

const ROTATION_PLAN_ABI_PARAM = ZETTA_BURN_SWEEPER_ABI[2].inputs[0];

export interface RotationPlan {
  calls: EvmCall[];
  sweepTokens: Address[];
  nftContracts: Address[];
  nftIds: bigint[];
  ensResolver: Address;
  ensLabelHash: Hex;
  nextVault: Address;
  relayerFee: bigint;
  deadline: bigint;
}

export interface SerializedAuthorization {
  address: Address;
  chainId: number;
  nonce: number;
  r: Hex;
  s: Hex;
  yParity: number;
}

export interface SerializedRotationPayload {
  burnedVault: Address;
  authorization?: SerializedAuthorization;
  isRescue?: boolean;
  plan: {
    calls: { target: Address; value: string; data: Hex }[];
    sweepTokens: Address[];
    nftContracts: Address[];
    nftIds: string[];
    ensResolver: Address;
    ensLabelHash: Hex;
    nextVault: Address;
    relayerFee: string;
    deadline: string;
  };
  signature: Hex;
}

export function hashRotationPlan(plan: RotationPlan): Hex {
  const encoded = encodeAbiParameters([ROTATION_PLAN_ABI_PARAM], [plan]);
  return keccak256(encoded);
}

/**
 * Signs BOTH the EIP-7702 authorization (delegating `currentVault -> ZettaBurnSweeper`)
 * AND the EIP-712 `RotateIntent` signature locally in memory using the user's seed phrase.
 * Zero wallet popups, true 1-click atomic execution.
 */
export async function signAtomicBurnAndRotate(params: {
  mnemonic: string;
  currentVaultIndex: number;
  targetVaultIndex?: number;
  calls: EvmCall[];
  sweepTokens: Address[];
  uniswapPositionIds: bigint[];
  ensLabel?: string;
  isRescue?: boolean;
}): Promise<{
  payload: SerializedRotationPayload;
  currentVault: Address;
  nextVault: Address;
  nextVaultIndex: number;
}> {
  const {
    mnemonic,
    currentVaultIndex,
    targetVaultIndex,
    calls,
    sweepTokens,
    uniswapPositionIds,
    ensLabel,
    isRescue = false,
  } = params;
  const nextVaultIndex = targetVaultIndex ?? currentVaultIndex + 1;

  const currentAccount = deriveVaultAccount(mnemonic, currentVaultIndex);
  const nextAccount = deriveVaultAccount(mnemonic, nextVaultIndex);
  const client = createSepoliaClient();

  const [eoaNonce, currentCode] = await Promise.all([
    client.getTransactionCount({ address: currentAccount.address }),
    client.getCode({ address: currentAccount.address }),
  ]);

  const expectedDelegation = `0xef0100${ZETTA_CONTRACTS.burnSweeper.slice(2).toLowerCase()}`;
  const alreadyDelegated =
    Boolean(currentCode) && currentCode?.toLowerCase() === expectedDelegation;

  let rotationNonce = 0n;
  if (currentCode && currentCode !== "0x") {
    try {
      rotationNonce = await client.readContract({
        address: currentAccount.address,
        abi: ZETTA_BURN_SWEEPER_ABI,
        functionName: "rotationNonce",
      });
    } catch {
      rotationNonce = 0n;
    }
  }

  const deadline = BigInt(Math.floor(Date.now() / 1000) + 600);
  const ensLabelHash =
    ensLabel && !isRescue
      ? computeLabelHash(ensLabel)
      : ("0x0000000000000000000000000000000000000000000000000000000000000000" as Hex);

  const plan: RotationPlan = {
    calls,
    sweepTokens,
    nftContracts: uniswapPositionIds.map(() => UNISWAP_SEPOLIA.positionManager),
    nftIds: uniswapPositionIds,
    ensResolver:
      ensLabel && !isRescue
        ? ZETTA_CONTRACTS.ensResolver
        : ("0x0000000000000000000000000000000000000000" as Address),
    ensLabelHash,
    nextVault: nextAccount.address,
    relayerFee: 0n,
    deadline,
  };

  // 1. Sign EIP-7702 delegation authorization if not already delegated to ZettaBurnSweeper
  let serializedAuth: SerializedAuthorization | undefined;
  if (!alreadyDelegated) {
    if (!currentAccount.signAuthorization) {
      throw new Error("HD account does not support EIP-7702 signAuthorization");
    }
    const authorization = await currentAccount.signAuthorization({
      contractAddress: ZETTA_CONTRACTS.burnSweeper,
      chainId: SEPOLIA_CHAIN_ID,
      nonce: eoaNonce,
    });
    serializedAuth = {
      address: authorization.address,
      chainId: authorization.chainId,
      nonce: authorization.nonce,
      r: authorization.r,
      s: authorization.s,
      yParity: authorization.yParity ?? (authorization.v === 28n ? 1 : 0),
    };
  }

  // 2. Sign EIP-712 RotateIntent committing to EVERY field of `plan` + `rotationNonce`
  const planHash = hashRotationPlan(plan);
  const signature = await currentAccount.signTypedData({
    domain: {
      name: "ZettaBurnSweeper",
      version: "1",
      chainId: SEPOLIA_CHAIN_ID,
      verifyingContract: currentAccount.address,
    },
    types: {
      RotateIntent: [
        { name: "nextVault", type: "address" },
        { name: "ensLabelHash", type: "bytes32" },
        { name: "planHash", type: "bytes32" },
        { name: "nonce", type: "uint256" },
        { name: "deadline", type: "uint256" },
      ],
    },
    primaryType: "RotateIntent",
    message: {
      nextVault: plan.nextVault,
      ensLabelHash: plan.ensLabelHash,
      planHash,
      nonce: rotationNonce,
      deadline: plan.deadline,
    },
  });

  const payload: SerializedRotationPayload = {
    burnedVault: currentAccount.address,
    authorization: serializedAuth,
    isRescue,
    plan: {
      calls: plan.calls.map((c) => ({
        target: c.target,
        value: c.value.toString(),
        data: c.data,
      })),
      sweepTokens: plan.sweepTokens,
      nftContracts: plan.nftContracts,
      nftIds: plan.nftIds.map((id) => id.toString()),
      ensResolver: plan.ensResolver,
      ensLabelHash: plan.ensLabelHash,
      nextVault: plan.nextVault,
      relayerFee: plan.relayerFee.toString(),
      deadline: plan.deadline.toString(),
    },
    signature,
  };

  return {
    payload,
    currentVault: currentAccount.address,
    nextVault: nextAccount.address,
    nextVaultIndex,
  };
}

/**
 * Convenience helper for the Autonomous Quantum Rescue Sentinel:
 * Sweeps stranded ETH/tokens/NFTs off an already-burned (exposed) vault straight into the
 * current active veiled vault without touching ENSv2 ownership.
 */
export async function signRescueSweep(params: {
  mnemonic: string;
  exposedVaultIndex: number;
  activeVaultIndex: number;
  sweepTokens: Address[];
  uniswapPositionIds?: bigint[];
}) {
  return signAtomicBurnAndRotate({
    mnemonic: params.mnemonic,
    currentVaultIndex: params.exposedVaultIndex,
    targetVaultIndex: params.activeVaultIndex,
    calls: [],
    sweepTokens: params.sweepTokens,
    uniswapPositionIds: params.uniswapPositionIds ?? [],
    ensLabel: undefined,
    isRescue: true,
  });
}
