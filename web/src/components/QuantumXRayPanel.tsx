"use client";

import React from "react";
import { formatEther } from "viem";
import {
  Compass,
  ExternalLink,
  Flame,
  Lock,
  Orbit,
  ShieldAlert,
  Sparkles,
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
  return `${addr.slice(0, 6)}…${addr.slice(-4)}`;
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
    <div className="space-y-4">
      {/* Main Binary Orbit Telemetry Plate */}
      <div className="star-plate reticle-corners rounded-xl p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Orbit className="w-4 h-4 text-[#E8B968]" />
            <h2 className="font-serif text-xl font-semibold text-[#FFF6E3] tracking-tight">
              Binary Orbit Telemetry
            </h2>
          </div>
          <span className="text-[10px] font-mono uppercase tracking-[0.16em] px-2 py-0.5 rounded-sm bg-[#7EB2FF]/12 text-[#B8D5FF] border border-[#7EB2FF]/25">
            Live Sepolia RPC
          </span>
        </div>

        {/* Interactive SVG Binary Star Diagram */}
        <BinaryStarDiagram
          ensName={fullEnsName}
          activeIndex={activeVaultIndex}
          activeAddress={activeProof.address}
          nextAddress={nextVaultAddress}
          burnedCount={burnedVaults.length}
          isQuantumSafe={activeProof.isQuantumSafe}
        />

        {/* ENSv2 Barycenter Coordinate */}
        {fullEnsName && (
          <div className="p-3.5 rounded-lg bg-[#E8B968]/[0.06] border border-[#E8B968]/25 space-y-1.5">
            <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-[0.16em]">
              <span className="text-[#E8B968] flex items-center gap-1.5">
                <Compass className="w-3.5 h-3.5" /> ENSv2 Barycenter
              </span>
              {ensVaultIndexText !== undefined && (
                <span className="text-[#D5C9B4]">pq.vaultIndex=&quot;{ensVaultIndexText}&quot;</span>
              )}
            </div>
            <div className="flex items-center justify-between gap-2 text-xs font-mono">
              <span className="text-[#FFF6E3] font-medium truncate">{fullEnsName}</span>
              <span className="text-[#E8B968]/60">→</span>
              {ensResolvedAddress ? (
                <a
                  href={`${ETHERSCAN_SEPOLIA}/address/${ensResolvedAddress}`}
                  target="_blank"
                  rel="noreferrer"
                  className="text-[#B8D5FF] hover:text-white flex items-center gap-1 shrink-0 transition"
                >
                  {shortAddr(ensResolvedAddress)}
                  <ExternalLink className="w-3 h-3" />
                </a>
              ) : (
                <span className="text-[#8E877B]">Syncing…</span>
              )}
            </div>
          </div>
        )}

        {/* Active Veiled Companion Proof */}
        <div className="p-4 rounded-lg bg-[#7EB2FF]/[0.06] border border-[#7EB2FF]/25">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              {activeProof.isQuantumSafe ? (
                <Sparkles className="w-4 h-4 text-[#B8D5FF]" />
              ) : (
                <ShieldAlert className="w-4 h-4 text-[#EB8A72]" />
              )}
              <span className="text-xs font-mono font-semibold text-[#E5F0FF]">
                Active Vault #{activeProof.index} · ζA
              </span>
            </div>
            <span
              className={`text-[10px] font-mono uppercase tracking-[0.12em] px-2 py-0.5 rounded-sm border ${
                activeProof.isQuantumSafe
                  ? "bg-[#7EB2FF]/15 text-[#E5F0FF] border-[#7EB2FF]/40"
                  : "bg-[#D9664C]/15 text-[#EB8A72] border-[#D9664C]/40"
              }`}
            >
              {activeProof.isQuantumSafe ? "Veiled · Shielded" : "Exposed · Rotate"}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2 text-[11px] font-mono">
            <div className="p-2.5 rounded bg-[#07070F]/85 border border-[#E8B968]/12">
              <div className="text-[#7E786E] text-[9px] tracking-[0.14em]">COORDINATE</div>
              <a
                href={`${ETHERSCAN_SEPOLIA}/address/${activeProof.address}`}
                target="_blank"
                rel="noreferrer"
                className="text-[#EDE8DC] hover:text-[#E8B968] flex items-center gap-1 mt-0.5 transition"
              >
                {shortAddr(activeProof.address)}
                <ExternalLink className="w-2.5 h-2.5" />
              </a>
            </div>
            <div className="p-2.5 rounded bg-[#07070F]/85 border border-[#E8B968]/12">
              <div className="text-[#7E786E] text-[9px] tracking-[0.14em]">HD DERIVATION</div>
              <div className="text-[#EDE8DC] mt-0.5">{activeProof.path}</div>
            </div>
            <div className="p-2.5 rounded bg-[#07070F]/85 border border-[#E8B968]/12">
              <div className="text-[#7E786E] text-[9px] tracking-[0.14em]">ON-CHAIN NONCE</div>
              <div
                className={`mt-0.5 font-semibold ${
                  activeProof.nonce === 0 ? "text-[#B8D5FF]" : "text-[#EB8A72]"
                }`}
              >
                {activeProof.nonce} {activeProof.nonce === 0 ? "(Fresh)" : "(Spent)"}
              </div>
            </div>
            <div className="p-2.5 rounded bg-[#07070F]/85 border border-[#E8B968]/12">
              <div className="text-[#7E786E] text-[9px] tracking-[0.14em]">ECDSA PUBKEY</div>
              <div
                className={`mt-0.5 font-semibold flex items-center gap-1 ${
                  activeProof.isQuantumSafe ? "text-[#B8D5FF]" : "text-[#EB8A72]"
                }`}
              >
                <Lock className="w-3 h-3" />
                {activeProof.isQuantumSafe ? "HIDDEN" : "EXPOSED"}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Eclipsed Stellar Remnants (Burned Vaults) */}
      <div className="star-plate rounded-xl p-5">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <Flame className="w-4 h-4 text-[#EB8A72]" />
            <h3 className="font-serif text-lg font-semibold text-[#FFF6E3]">
              Eclipsed Vaults ({burnedVaults.length})
            </h3>
          </div>
          <span className="text-[10px] font-mono uppercase tracking-[0.14em] text-[#8E877B]">
            0 wei proof
          </span>
        </div>

        {burnedVaults.length === 0 ? (
          <div className="p-4 rounded-lg bg-[#07070F]/70 border border-dashed border-[#E8B968]/20 text-center">
            <div className="font-serif italic text-base text-[#D5C9B4]">
              No eclipsed stars yet.
            </div>
            <div className="text-xs text-[#8E877B] mt-1 leading-relaxed">
              Send, swap on Uniswap, or mint LP to watch Vault #0 shed 100% of its mass into Vault
              #1 across one atomic EIP-7702 tx.
            </div>
          </div>
        ) : (
          <div className="space-y-2.5 max-h-[340px] overflow-y-auto pr-1">
            {burnedVaults.map((v) => {
              const log = rotationLogs.find((r) => r.fromIndex === v.index);
              const ethBalStr = Number(formatEther(v.ethBalance)).toFixed(6);
              return (
                <div
                  key={v.index}
                  className="p-3.5 rounded-lg bg-[#0A0A14]/90 border border-[#D9664C]/22 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-mono font-semibold text-[#EDE8DC]">
                        Vault #{v.index}
                      </span>
                      <span className="text-[10px] font-mono uppercase tracking-[0.1em] px-2 py-0.5 rounded-sm bg-[#D9664C]/15 text-[#EB8A72] border border-[#D9664C]/30">
                        Eclipsed · Burned
                      </span>
                    </div>
                    <span className="text-[11px] font-mono text-[#B8D5FF]">
                      {v.ethBalance === 0n ? "0.000000 ETH" : `${ethBalStr} ETH`}
                    </span>
                  </div>

                  {log && (
                    <div className="text-xs bg-[#07070F] px-3 py-2 rounded border border-[#E8B968]/10">
                      <div className="font-medium text-[#FFF6E3]">{log.actionTitle}</div>
                      <div className="text-[11px] text-[#9A9387] mt-0.5">{log.actionDetail}</div>
                    </div>
                  )}

                  <div className="flex items-center justify-between text-[11px] font-mono text-[#8E877B]">
                    <a
                      href={`${ETHERSCAN_SEPOLIA}/address/${v.address}`}
                      target="_blank"
                      rel="noreferrer"
                      className="hover:text-[#FFF6E3] flex items-center gap-1 transition"
                    >
                      {shortAddr(v.address)} (nonce {v.nonce})
                      <ExternalLink className="w-2.5 h-2.5" />
                    </a>
                    {log?.txHash && (
                      <a
                        href={`${ETHERSCAN_SEPOLIA}/tx/${log.txHash}`}
                        target="_blank"
                        rel="noreferrer"
                        className="text-[#E8B968] hover:text-[#FFF6E3] flex items-center gap-1 font-medium transition"
                      >
                        1-Tx Proof
                        <ExternalLink className="w-2.5 h-2.5" />
                      </a>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Verified Auditable Contracts Footer */}
        <div className="mt-4 pt-3.5 border-t hairline-divider flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-[#8E877B]">
          <a
            href={`${ETHERSCAN_SEPOLIA}/address/${ZETTA_CONTRACTS.burnSweeper}#code`}
            target="_blank"
            rel="noreferrer"
            className="hover:text-[#E8B968] flex items-center gap-1 transition"
          >
            ZettaBurnSweeper (Verified) <ExternalLink className="w-2.5 h-2.5" />
          </a>
          <a
            href={`${ETHERSCAN_SEPOLIA}/address/${ZETTA_CONTRACTS.ensResolver}#code`}
            target="_blank"
            rel="noreferrer"
            className="hover:text-[#B8D5FF] flex items-center gap-1 transition"
          >
            ZettaENSResolver (Verified) <ExternalLink className="w-2.5 h-2.5" />
          </a>
        </div>
      </div>
    </div>
  );
}
