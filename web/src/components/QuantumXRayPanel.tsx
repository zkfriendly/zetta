"use client";

import React from "react";
import { formatEther } from "viem";
import {
  Compass,
  ExternalLink,
  Flame,
  Lock,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { ETHERSCAN_SEPOLIA, ZETTA_CONTRACTS } from "@/lib/config";
import { type VaultSecurityProof } from "@/lib/hdWallet";
import { BinaryStarDiagram } from "./BinaryStarDiagram";
import { type RotationAuditEntry } from "./OnboardingFlow";

interface QuantumXRayPanelProps {
  fullEnsName: string;
  ensResolvedAddress: string | null;
  ensVaultIndexText?: string;
  activeVaultIndex: number;
  activeVaultAddress: string;
  nextVaultAddress: string;
  vaultChain: VaultSecurityProof[];
  rotationLogs: RotationAuditEntry[];
}

function shortAddr(addr: string) {
  return `${addr.slice(0, 8)}…${addr.slice(-6)}`;
}

export function QuantumXRayPanel({
  fullEnsName,
  ensResolvedAddress,
  ensVaultIndexText,
  activeVaultIndex,
  activeVaultAddress,
  nextVaultAddress,
  vaultChain,
  rotationLogs,
}: QuantumXRayPanelProps) {
  const activeProof = vaultChain.find((v) => v.index === activeVaultIndex) ?? {
    index: activeVaultIndex,
    address: (ensResolvedAddress ?? activeVaultAddress) as `0x${string}`,
    path: `m/44'/60'/0'/0/${activeVaultIndex}`,
    nonce: 0,
    codeLength: 0,
    ethBalance: 0n,
    isExposed: false,
    isQuantumSafe: true,
  };
  const burnedVaults = vaultChain.filter((v) => v.index < activeVaultIndex).reverse();

  return (
    <div className="space-y-6">
      {/* Binary Star Visual Orbit */}
      <BinaryStarDiagram
        ensName={fullEnsName}
        activeIndex={activeVaultIndex}
        activeAddress={activeProof.address}
        nextAddress={nextVaultAddress}
        burnedCount={burnedVaults.length}
        isQuantumSafe={activeProof.isQuantumSafe}
      />

      {/* Live Cryptographic Proof Card */}
      <div className="zetta-card rounded-lg p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-[#D9D0BE]">
          <div>
            <div className="text-[11px] font-mono font-semibold uppercase tracking-[0.14em] text-[#8F1D1D]">
              Cryptographic Ledger
            </div>
            <h2 className="font-display text-xl font-extrabold text-[#141619]">
              Live On-Chain Quantum Proof
            </h2>
            <p className="text-xs text-[#5A564E] mt-0.5">
              Verified directly from Sepolia RPC and the official ENSv2 UniversalResolver.
            </p>
          </div>
          <span
            className={`text-xs font-bold px-3 py-1 rounded ${
              activeProof.isQuantumSafe
                ? "bg-[#E8F0FA] text-[#1D4E89] border border-[#1D4E89]/35"
                : "bg-[#F9ECEC] text-[#8F1D1D] border border-[#8F1D1D]/35"
            }`}
          >
            {activeProof.isQuantumSafe ? "Quantum Shield Active" : "Key Exposed — Rotate"}
          </span>
        </div>

        {/* ENSv2 Pointer */}
        {fullEnsName && (
          <div className="p-4 rounded-md bg-[#F6EDD9] border border-[#B7852B]/45 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Compass className="w-5 h-5 text-[#9A6B19]" />
              <div>
                <div className="text-xs text-[#9A6B19] font-semibold">
                  Permanent ENSv2 Pointer {ensVaultIndexText ? `(pq.vaultIndex = "${ensVaultIndexText}")` : ""}
                </div>
                <div className="text-sm font-mono font-bold text-[#141619] mt-0.5">
                  {fullEnsName}
                </div>
              </div>
            </div>
            {ensResolvedAddress ? (
              <a
                href={`${ETHERSCAN_SEPOLIA}/address/${ensResolvedAddress}`}
                target="_blank"
                rel="noreferrer"
                className="text-sm font-mono font-semibold text-[#1D4E89] hover:underline flex items-center gap-1.5"
              >
                → {shortAddr(ensResolvedAddress)}
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            ) : (
              <span className="text-sm text-[#5A564E]">Syncing…</span>
            )}
          </div>
        )}

        {/* Active Vault Metrics */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="p-3.5 rounded-md bg-[#F4EFE6] border border-[#D9D0BE]">
            <div className="text-xs text-[#5A564E] mb-1">Active Vault #{activeProof.index}</div>
            <a
              href={`${ETHERSCAN_SEPOLIA}/address/${activeProof.address}`}
              target="_blank"
              rel="noreferrer"
              className="text-sm font-mono font-bold text-[#141619] hover:text-[#8F1D1D] flex items-center gap-1.5"
            >
              {shortAddr(activeProof.address)}
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
          <div className="p-3.5 rounded-md bg-[#F4EFE6] border border-[#D9D0BE]">
            <div className="text-xs text-[#5A564E] mb-1">HD Derivation Path</div>
            <div className="text-sm font-mono font-bold text-[#141619]">{activeProof.path}</div>
          </div>
          <div className="p-3.5 rounded-md bg-[#F4EFE6] border border-[#D9D0BE]">
            <div className="text-xs text-[#5A564E] mb-1">On-Chain Transaction Nonce</div>
            <div
              className={`text-sm font-mono font-bold flex items-center gap-1.5 ${
                activeProof.nonce === 0 ? "text-[#1D4E89]" : "text-[#8F1D1D]"
              }`}
            >
              {activeProof.nonce === 0 ? (
                <ShieldCheck className="w-4 h-4" />
              ) : (
                <ShieldAlert className="w-4 h-4" />
              )}
              {activeProof.nonce} {activeProof.nonce === 0 ? "(Never Transacted)" : "(Exposed)"}
            </div>
          </div>
          <div className="p-3.5 rounded-md bg-[#F4EFE6] border border-[#D9D0BE]">
            <div className="text-xs text-[#5A564E] mb-1">ECDSA Public Key Status</div>
            <div
              className={`text-sm font-bold flex items-center gap-1.5 ${
                activeProof.isQuantumSafe ? "text-[#1D4E89]" : "text-[#8F1D1D]"
              }`}
            >
              <Lock className="w-4 h-4" />
              {activeProof.isQuantumSafe ? "Hidden (Unexposed)" : "Exposed On-Chain"}
            </div>
          </div>
        </div>
      </div>

      {/* Burned Vault History */}
      <div className="zetta-card rounded-lg p-6 space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-[#D9D0BE]">
          <div className="flex items-center gap-2.5">
            <Flame className="w-5 h-5 text-[#8F1D1D]" />
            <h3 className="font-display text-lg font-extrabold text-[#141619]">
              Burned Vault History ({burnedVaults.length})
            </h3>
          </div>
          <span className="text-xs font-mono font-semibold text-[#5A564E]">0 wei residual check</span>
        </div>

        {burnedVaults.length === 0 ? (
          <div className="p-6 rounded-md bg-[#F4EFE6] border border-dashed border-[#B5AB98] text-center space-y-1">
            <div className="text-sm font-bold text-[#141619]">No burned vaults yet</div>
            <p className="text-sm text-[#5A564E]">
              Make your first Send, Uniswap Swap, or Add LP to see Vault #0 burn to 0.000000 ETH
              while Vault #1 takes over seamlessly.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {burnedVaults.map((v) => {
              const log = rotationLogs.find((r) => r.fromIndex === v.index);
              const ethBalStr = Number(formatEther(v.ethBalance)).toFixed(6);
              return (
                <div
                  key={v.index}
                  className="p-4 rounded-md bg-[#F4EFE6] border border-[#C5BCAB] space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <span className="text-sm font-bold text-[#141619]">Vault #{v.index}</span>
                      <span className="text-xs font-semibold px-2.5 py-0.5 rounded bg-[#F9ECEC] border border-[#8F1D1D]/30 text-[#8F1D1D]">
                        Burned · Exposed
                      </span>
                    </div>
                    <span
                      className={`text-sm font-mono font-bold ${
                        v.ethBalance === 0n ? "text-[#1D4E89]" : "text-[#8F1D1D]"
                      }`}
                    >
                      {v.ethBalance === 0n ? "0.000000 ETH" : `${ethBalStr} ETH (Stranded!)`}
                    </span>
                  </div>

                  {log && (
                    <div className="text-sm text-[#2E3238] bg-[#FFFCF6] px-3.5 py-2.5 rounded border border-[#D9D0BE]">
                      <div className="font-bold text-[#141619]">{log.actionTitle}</div>
                      <div className="text-xs text-[#5A564E] mt-0.5">{log.actionDetail}</div>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-[#5A564E]">
                    <a
                      href={`${ETHERSCAN_SEPOLIA}/address/${v.address}`}
                      target="_blank"
                      rel="noreferrer"
                      className="hover:text-[#141619] flex items-center gap-1"
                    >
                      {shortAddr(v.address)} (nonce {v.nonce})
                      <ExternalLink className="w-3 h-3" />
                    </a>
                    {log?.txHash && (
                      <a
                        href={`${ETHERSCAN_SEPOLIA}/tx/${log.txHash}`}
                        target="_blank"
                        rel="noreferrer"
                        className="text-[#8F1D1D] hover:underline flex items-center gap-1 font-bold"
                      >
                        View 1-Tx Atomic Proof <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Verified Contracts */}
        <div className="pt-4 border-t border-[#D9D0BE] flex flex-wrap items-center justify-between gap-3 text-xs font-mono text-[#5A564E]">
          <a
            href={`${ETHERSCAN_SEPOLIA}/address/${ZETTA_CONTRACTS.burnSweeper}#code`}
            target="_blank"
            rel="noreferrer"
            className="hover:text-[#141619] hover:underline flex items-center gap-1.5 transition"
          >
            ZettaBurnSweeper (Verified on Etherscan) <ExternalLink className="w-3.5 h-3.5" />
          </a>
          <a
            href={`${ETHERSCAN_SEPOLIA}/address/${ZETTA_CONTRACTS.ensResolver}#code`}
            target="_blank"
            rel="noreferrer"
            className="hover:text-[#141619] hover:underline flex items-center gap-1.5 transition"
          >
            ZettaENSResolver (Verified on Etherscan) <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      </div>
    </div>
  );
}
