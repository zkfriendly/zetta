"use client";

import React from "react";
import { formatEther } from "viem";
import {
  Activity,
  ExternalLink,
  Flame,
  Globe,
  Lock,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { ETHERSCAN_SEPOLIA, ZETTA_CONTRACTS } from "@/lib/config";
import { type VaultSecurityProof } from "@/lib/hdWallet";
import { type RotationAuditEntry } from "./OnboardingFlow";

interface QuantumXRayPanelProps {
  fullEnsName: string;
  ensResolvedAddress: string | null;
  ensVaultIndexText?: string;
  activeVaultIndex: number;
  vaultChain: VaultSecurityProof[];
  rotationLogs: RotationAuditEntry[];
}

function shortAddr(addr: string) {
  return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
}

export function QuantumXRayPanel({
  fullEnsName,
  ensResolvedAddress,
  ensVaultIndexText,
  activeVaultIndex,
  vaultChain,
  rotationLogs,
}: QuantumXRayPanelProps) {
  const activeProof = vaultChain.find((v) => v.index === activeVaultIndex) ?? (ensResolvedAddress
    ? {
        index: activeVaultIndex,
        address: ensResolvedAddress as `0x${string}`,
        path: `m/44'/60'/0'/0/${activeVaultIndex}`,
        nonce: 0,
        codeLength: 0,
        ethBalance: 0n,
        isExposed: false,
        isQuantumSafe: true,
      }
    : undefined);
  const burnedVaults = vaultChain.filter((v) => v.index < activeVaultIndex).reverse();

  return (
    <div className="space-y-4">
      {/* Header Banner */}
      <div className="glass-card rounded-3xl p-5 border-emerald-500/20">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-emerald-400" />
            <h2 className="text-sm font-semibold tracking-tight text-white">
              Quantum Shield X-Ray
            </h2>
          </div>
          <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/25">
            LIVE SEPOLIA RPC
          </span>
        </div>
        <p className="text-xs text-slate-400 leading-relaxed">
          Under the hood, every outgoing tx triggers an atomic{" "}
          <span className="text-slate-200 font-medium">EIP-7702 Type-0x04</span> burn-and-rotate.
          The UI stays seamless while your underlying key rotates automatically.
        </p>

        {/* ENSv2 Live Pointer Proof */}
        {fullEnsName && (
          <div className="mt-4 p-3.5 rounded-2xl bg-sky-500/[0.06] border border-sky-500/20 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium uppercase tracking-wider text-sky-300 flex items-center gap-1.5">
                <Globe className="w-3.5 h-3.5" /> ENSv2 Universal Pointer
              </span>
              {ensVaultIndexText !== undefined && (
                <span className="text-[11px] font-mono text-sky-300/90">
                  pq.vaultIndex=&quot;{ensVaultIndexText}&quot;
                </span>
              )}
            </div>
            <div className="flex items-center justify-between gap-2 text-xs font-mono">
              <span className="text-white font-semibold truncate">{fullEnsName}</span>
              <span className="text-slate-500">→</span>
              {ensResolvedAddress ? (
                <a
                  href={`${ETHERSCAN_SEPOLIA}/address/${ensResolvedAddress}`}
                  target="_blank"
                  rel="noreferrer"
                  className="text-emerald-300 hover:text-emerald-200 flex items-center gap-1 shrink-0"
                >
                  {shortAddr(ensResolvedAddress)}
                  <ExternalLink className="w-3 h-3" />
                </a>
              ) : (
                <span className="text-slate-500">Syncing...</span>
              )}
            </div>
          </div>
        )}

        {/* Active Quantum-Safe Vault Proof */}
        {activeProof && (
          <div className="mt-3 p-4 rounded-2xl bg-emerald-500/[0.07] border border-emerald-500/25">
            <div className="flex items-center justify-between mb-2.5">
              <div className="flex items-center gap-2">
                {activeProof.isQuantumSafe ? (
                  <ShieldCheck className="w-4 h-4 text-emerald-400" />
                ) : (
                  <ShieldAlert className="w-4 h-4 text-amber-400" />
                )}
                <span className="text-xs font-semibold text-white">
                  Active Vault #{activeProof.index}
                </span>
              </div>
              <span
                className={`text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full border ${
                  activeProof.isQuantumSafe
                    ? "bg-emerald-500/20 text-emerald-300 border-emerald-400/30"
                    : "bg-amber-500/20 text-amber-300 border-amber-400/30"
                }`}
              >
                {activeProof.isQuantumSafe ? "QUANTUM-SHIELDED" : "EXPOSED — ROTATE"}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 text-[11px] font-mono">
              <div className="p-2 rounded-xl bg-obsidian-950/70 border border-white/[0.05]">
                <div className="text-slate-500 text-[10px]">ADDRESS</div>
                <a
                  href={`${ETHERSCAN_SEPOLIA}/address/${activeProof.address}`}
                  target="_blank"
                  rel="noreferrer"
                  className="text-slate-200 hover:text-emerald-300 flex items-center gap-1 mt-0.5"
                >
                  {shortAddr(activeProof.address)}
                  <ExternalLink className="w-2.5 h-2.5" />
                </a>
              </div>
              <div className="p-2 rounded-xl bg-obsidian-950/70 border border-white/[0.05]">
                <div className="text-slate-500 text-[10px]">HD PATH</div>
                <div className="text-slate-200 mt-0.5">{activeProof.path}</div>
              </div>
              <div className="p-2 rounded-xl bg-obsidian-950/70 border border-white/[0.05]">
                <div className="text-slate-500 text-[10px]">ON-CHAIN NONCE</div>
                <div
                  className={`mt-0.5 font-semibold ${
                    activeProof.nonce === 0 ? "text-emerald-400" : "text-amber-400"
                  }`}
                >
                  {activeProof.nonce} {activeProof.nonce === 0 ? "(Fresh)" : "(Used)"}
                </div>
              </div>
              <div className="p-2 rounded-xl bg-obsidian-950/70 border border-white/[0.05]">
                <div className="text-slate-500 text-[10px]">ECDSA PUBKEY</div>
                <div
                  className={`mt-0.5 font-semibold flex items-center gap-1 ${
                    activeProof.isQuantumSafe ? "text-emerald-400" : "text-rose-400"
                  }`}
                >
                  <Lock className="w-3 h-3" />
                  {activeProof.isQuantumSafe ? "HIDDEN" : "EXPOSED"}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Burned Vault History & Atomic Rotation Feed */}
      <div className="glass-card rounded-3xl p-5">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <Flame className="w-4 h-4 text-orange-400" />
            <h3 className="text-sm font-semibold text-white">
              Burned Vaults ({burnedVaults.length})
            </h3>
          </div>
          <span className="text-[11px] text-slate-500">0 wei residual proof</span>
        </div>

        {burnedVaults.length === 0 ? (
          <div className="p-4 rounded-2xl bg-white/[0.02] border border-dashed border-white/10 text-center">
            <div className="text-xs text-slate-400">No burned vaults yet.</div>
            <div className="text-[11px] text-slate-500 mt-1">
              Make your first Send, Uniswap Swap, or LP Mint to watch Vault #0 atomically burn &amp;
              rotate into Vault #1!
            </div>
          </div>
        ) : (
          <div className="space-y-2.5 max-h-[380px] overflow-y-auto pr-1">
            {burnedVaults.map((v) => {
              const log = rotationLogs.find((r) => r.fromIndex === v.index);
              const ethBalStr = Number(formatEther(v.ethBalance)).toFixed(6);
              return (
                <div
                  key={v.index}
                  className="p-3.5 rounded-2xl bg-white/[0.025] border border-white/[0.07] space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-slate-200">
                        Vault #{v.index}
                      </span>
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-300 border border-rose-500/25">
                        BURNED · EXPOSED
                      </span>
                    </div>
                    <span className="text-[11px] font-mono text-emerald-400">
                      {v.ethBalance === 0n ? "0.000000 ETH" : `${ethBalStr} ETH`}
                    </span>
                  </div>

                  {log && (
                    <div className="text-xs text-slate-300 bg-obsidian-950/60 px-2.5 py-1.5 rounded-xl border border-white/[0.04]">
                      <div className="font-medium text-white">{log.actionTitle}</div>
                      <div className="text-[11px] text-slate-400 mt-0.5">{log.actionDetail}</div>
                    </div>
                  )}

                  <div className="flex items-center justify-between text-[11px] font-mono text-slate-400">
                    <a
                      href={`${ETHERSCAN_SEPOLIA}/address/${v.address}`}
                      target="_blank"
                      rel="noreferrer"
                      className="hover:text-white flex items-center gap-1"
                    >
                      {shortAddr(v.address)} (nonce {v.nonce})
                      <ExternalLink className="w-2.5 h-2.5" />
                    </a>
                    {log?.txHash && (
                      <a
                        href={`${ETHERSCAN_SEPOLIA}/tx/${log.txHash}`}
                        target="_blank"
                        rel="noreferrer"
                        className="text-sky-400 hover:text-sky-300 flex items-center gap-1 font-medium"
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

        {/* Auditable Contracts Footer */}
        <div className="mt-4 pt-3.5 border-t border-white/[0.06] flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 font-mono">
          <a
            href={`${ETHERSCAN_SEPOLIA}/address/${ZETTA_CONTRACTS.burnSweeper}`}
            target="_blank"
            rel="noreferrer"
            className="hover:text-emerald-300 flex items-center gap-1 transition"
          >
            ZettaBurnSweeper <ExternalLink className="w-2.5 h-2.5" />
          </a>
          <a
            href={`${ETHERSCAN_SEPOLIA}/address/${ZETTA_CONTRACTS.ensResolver}`}
            target="_blank"
            rel="noreferrer"
            className="hover:text-sky-300 flex items-center gap-1 transition"
          >
            ZettaENSResolver <ExternalLink className="w-2.5 h-2.5" />
          </a>
        </div>
      </div>
    </div>
  );
}
