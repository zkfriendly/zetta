"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Loader2,
  Send,
  ShieldCheck,
  Sparkles,
  Wrench,
  X,
} from "lucide-react";
import { type AgentActionPlan, type AgentPolicy } from "@/lib/agentCore";
import { ETHERSCAN_SEPOLIA } from "@/lib/config";
import { type ToolTraceItem } from "@/app/api/agent/chat/route";

export type PetMood = "idle" | "thinking" | "alert" | "happy";

export interface AgentExecutionResult {
  txHash?: string;
  blockNumber?: string;
  gasUsed?: string;
  title: string;
  detail: string;
  rotatedFromIndex?: number;
  rotatedToIndex?: number;
  noTxNeeded?: boolean;
}

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  engine?: string;
  toolTraces?: ToolTraceItem[];
  plan?: AgentActionPlan | null;
  receipt?: AgentExecutionResult;
  isError?: boolean;
}

interface AlcorSpriteProps {
  mood: PetMood;
  size?: number;
}

/**
 * Animated Binary-Star Pet Companion ("Alcor"):
 * A cute glowing blue star sprite with an orbiting golden Mizar companion & expressive eyes.
 */
export function AlcorSprite({ mood, size = 56 }: AlcorSpriteProps) {
  const coreColor =
    mood === "alert" ? "#8F1D1D" : mood === "happy" ? "#1D4E89" : "#2563EB";
  const haloColor =
    mood === "alert" ? "#8F1D1D" : mood === "thinking" ? "#B7852B" : "#1D4E89";

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={mood === "thinking" ? "" : "animate-pet-float"}
      aria-label="Alcor Zetta Pet Agent"
    >
      <defs>
        <radialGradient id="alcorAura" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor={haloColor} stopOpacity="0.2" />
          <stop offset="100%" stopColor={haloColor} stopOpacity="0" />
        </radialGradient>
        <radialGradient id="alcorBody" cx="38%" cy="32%" r="65%">
          <stop offset="0%" stopColor="#E8F0FA" />
          <stop offset="48%" stopColor={coreColor} />
          <stop offset="100%" stopColor="#141619" />
        </radialGradient>
      </defs>

      {/* Soft Aura */}
      <circle cx="32" cy="32" r="29" fill="url(#alcorAura)" />

      {/* Orbiting Mizar Brass Mini-Star */}
      <g className={mood === "thinking" ? "animate-pet-orbit-fast" : "animate-pet-orbit"}>
        <ellipse
          cx="32"
          cy="32"
          rx="25"
          ry="11"
          transform="rotate(-22 32 32)"
          stroke="#9A6B19"
          strokeOpacity="0.65"
          strokeWidth="1.3"
          strokeDasharray="3 3"
        />
        <circle cx="54" cy="24" r="3.8" fill="#B7852B" stroke="#141619" strokeWidth="1" />
        <circle cx="54" cy="24" r="1.4" fill="#FFFCF6" />
      </g>

      {/* Star Sprite Body */}
      <circle cx="32" cy="32" r="16" fill="url(#alcorBody)" stroke="#141619" strokeWidth="1.5" />

      {/* Tiny engraved crown star */}
      <path d="M32 9L33.3 12.6L36.8 13.8L33.3 15L32 18.6L30.7 15L27.2 13.8L30.7 12.6Z" fill="#B7852B" />

      {/* Expressive Eyes */}
      {mood === "happy" ? (
        <>
          <path d="M24.5 31.5 Q27 28 29.5 31.5" stroke="#FFFCF6" strokeWidth="2.2" strokeLinecap="round" fill="none" />
          <path d="M34.5 31.5 Q37 28 39.5 31.5" stroke="#FFFCF6" strokeWidth="2.2" strokeLinecap="round" fill="none" />
          <path d="M29 36.5 Q32 39.5 35 36.5" stroke="#FFFCF6" strokeWidth="1.8" strokeLinecap="round" fill="none" />
        </>
      ) : mood === "alert" ? (
        <>
          <circle cx="27" cy="31" r="2.6" fill="#FFFCF6" />
          <circle cx="37" cy="31" r="2.6" fill="#FFFCF6" />
          <circle cx="27.6" cy="30.6" r="1" fill="#141619" />
          <circle cx="37.6" cy="30.6" r="1" fill="#141619" />
          <circle cx="32" cy="37.5" r="2" fill="#FFFCF6" />
        </>
      ) : (
        <>
          <ellipse cx="27" cy="31.5" rx="2" ry="2.6" fill="#FFFCF6" />
          <ellipse cx="37" cy="31.5" rx="2" ry="2.6" fill="#FFFCF6" />
          <circle cx="27.5" cy="31" r="0.9" fill="#141619" />
          <circle cx="37.5" cy="31" r="0.9" fill="#141619" />
          <path d="M29.5 36.5 Q32 38.5 34.5 36.5" stroke="#FFFCF6" strokeWidth="1.6" strokeLinecap="round" fill="none" />
        </>
      )}

      {/* Subtle Warm Cheeks */}
      <circle cx="23" cy="34.5" r="1.7" fill="#E5C17B" opacity="0.6" />
      <circle cx="41" cy="34.5" r="1.7" fill="#E5C17B" opacity="0.6" />
    </svg>
  );
}

interface ZettaPetAgentProps {
  open: boolean;
  onToggleOpen: (next: boolean) => void;
  mood: PetMood;
  statusBubble: string | null;
  activeAgentsCount: number;
  policy: AgentPolicy;
  context: {
    ensName: string;
    activeVault: string;
    nextVault: string;
    activeVaultIndex: number;
    ethBalance: number;
    positionsCount: number;
    positionIds: string[];
    exposedBurnedCount: number;
  };
  onExecutePlan: (plan: AgentActionPlan) => Promise<AgentExecutionResult>;
  onOpenMonitor: () => void;
}

const PET_QUICK_PROMPTS = [
  "Swap 0.005 ETH to UNI",
  "Wrap 0.002 ETH to WETH",
  "Claim fees or close my LP",
  "Check demoagent.zetta.eth",
];

export function ZettaPetAgent({
  open,
  onToggleOpen,
  mood,
  statusBubble,
  activeAgentsCount,
  policy,
  context,
  onExecutePlan,
  onOpenMonitor,
}: ZettaPetAgentProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: "welcome",
      role: "assistant",
      content:
        "Hi! I'm Alcor, your binary-star wallet companion. Ask me to quote Uniswap pools, inspect any .zetta.eth agent via ENSv2, zap into LP, or execute a post-quantum swap & rotate!",
    },
  ]);
  const [input, setInput] = useState("");
  const [thinking, setThinking] = useState(false);
  const [executingId, setExecutingId] = useState<string | null>(null);
  const [lastEngine, setLastEngine] = useState<string>("live-sepolia-tool-engine");
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, open]);

  const effectiveMood: PetMood = thinking ? "thinking" : mood;

  const sendMessage = async (customText?: string) => {
    const text = (customText ?? input).trim();
    if (!text || thinking) return;
    if (!customText) setInput("");

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: "user",
      content: text,
    };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setThinking(true);

    try {
      const res = await fetch("/api/agent/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: text,
          history: nextHistory.slice(-6).map((m) => ({ role: m.role, content: m.content })),
          context,
          policy,
        }),
      });
      const data = (await res.json()) as {
        engine?: string;
        reply?: string;
        toolTraces?: ToolTraceItem[];
        plan?: AgentActionPlan | null;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || "Alcor couldn't reach Sepolia tools.");

      if (data.engine) setLastEngine(data.engine);

      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: "assistant",
          content: data.reply || "Done!",
          engine: data.engine,
          toolTraces: data.toolTraces,
          plan: data.plan,
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: "assistant",
          content: err instanceof Error ? err.message : "Something went wrong calling tools.",
        },
      ]);
    } finally {
      setThinking(false);
    }
  };

  const handleApprovePlan = async (msgId: string, plan: AgentActionPlan) => {
    setExecutingId(msgId);
    try {
      const result = await onExecutePlan(plan);
      if (!result.noTxNeeded && !result.txHash) {
        throw new Error("Transaction did not return a confirmed Sepolia hash.");
      }

      setMessages((prev) =>
        prev.map((m) => (m.id === msgId ? { ...m, plan: null } : m)).concat({
          id: `done-${Date.now()}`,
          role: "assistant",
          content: result.noTxNeeded
            ? result.detail
            : result.rotatedToIndex !== undefined && result.rotatedFromIndex !== undefined
              ? `Confirmed on Sepolia! ${result.title} — atomically rotated Vault #${result.rotatedFromIndex} → fresh Vault #${result.rotatedToIndex} with 0 wei left on the burned key.`
              : `Confirmed on Sepolia! ${result.title}.`,
          receipt: result,
        })
      );
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `fail-${Date.now()}`,
          role: "assistant",
          content: `Execution failed (no funds moved): ${err instanceof Error ? err.message : "Unknown error"}`,
          isError: true,
        },
      ]);
    } finally {
      setExecutingId(null);
    }
  };

  return (
    <>
      {/* FLOATING PET COMPANION DOCK (Bottom-Right) */}
      {!open && (
        <div className="fixed bottom-5 right-5 z-40 flex flex-col items-end gap-2.5">
          {/* Live Speech Bubble */}
          {statusBubble && (
            <button
              onClick={() => onToggleOpen(true)}
              className="max-w-xs px-4 py-2.5 rounded-lg rounded-br-none bg-[#FFFCF6] border border-[#141619] shadow-lg text-left text-xs font-medium text-[#141619] hover:bg-[#EBE4D6] transition"
            >
              {statusBubble}
            </button>
          )}

          <div className="flex items-center gap-2.5">
            {/* Active Agents Monitor Pill */}
            <button
              onClick={onOpenMonitor}
              className="px-3.5 py-2 rounded-full bg-[#141619] hover:bg-[#2E3238] border border-[#141619] shadow-lg text-xs font-bold text-[#F4EFE6] flex items-center gap-2 transition"
              title="Open Active Agents Monitor"
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  activeAgentsCount > 0 ? "bg-[#E5C17B] animate-pulse" : "bg-[#8A8377]"
                }`}
              />
              <span>
                {activeAgentsCount} Active Agent{activeAgentsCount === 1 ? "" : "s"}
              </span>
            </button>

            {/* Clickable Alcor Pet Avatar */}
            <button
              onClick={() => onToggleOpen(true)}
              className="group relative w-16 h-16 rounded-full bg-[#FFFCF6] hover:scale-105 border-2 border-[#141619] shadow-[0_10px_28px_-8px_rgba(20,22,25,0.35)] flex items-center justify-center transition-all"
              title="Click to chat with Alcor (Zetta Agent)"
            >
              <AlcorSprite mood={effectiveMood} size={54} />
              <span className="absolute -top-1 -right-1 px-1.5 py-0.5 rounded-full bg-[#8F1D1D] text-[#F4EFE6] text-[10px] font-mono font-bold shadow">
                AI
              </span>
            </button>
          </div>
        </div>
      )}

      {/* SLIDE-OVER ALCOR CHAT DRAWER */}
      {open && (
        <div className="fixed inset-0 z-50 flex justify-end bg-[#141619]/50 backdrop-blur-[2px]">
          <div className="w-full max-w-[470px] h-full bg-[#F4EFE6] border-l-2 border-[#141619] shadow-2xl flex flex-col">
            {/* Drawer Header */}
            <div className="px-5 py-4 border-b-2 border-[#141619] flex items-center justify-between gap-3 bg-[#FFFCF6]">
              <div className="flex items-center gap-3">
                <AlcorSprite mood={effectiveMood} size={46} />
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="font-display text-lg font-extrabold text-[#141619]">Alcor</h3>
                    <span className="text-[11px] font-mono font-semibold px-2 py-0.5 rounded bg-[#E8F0FA] border border-[#1D4E89]/30 text-[#1D4E89]">
                      {lastEngine.startsWith("gemini") ? "Gemini 3.5 Flash" : "Live Tool Engine"}
                    </span>
                  </div>
                  <p className="text-xs text-[#5A564E]">
                    Universal Post-Quantum Binary-Star Pilot
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => {
                    onToggleOpen(false);
                    onOpenMonitor();
                  }}
                  className="px-2.5 py-1.5 rounded bg-[#EBE4D6] hover:bg-[#141619] hover:text-[#F4EFE6] border border-[#C5BCAB] text-xs font-bold text-[#141619] flex items-center gap-1.5 transition"
                  title="Monitor Active Autonomous Agents"
                >
                  <Activity className="w-3.5 h-3.5 text-[#1D4E89]" />
                  {activeAgentsCount}
                </button>
                <button
                  onClick={() => onToggleOpen(false)}
                  className="p-2 rounded text-[#5A564E] hover:text-[#141619] hover:bg-[#EBE4D6] transition"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Policy Strip */}
            <div className="px-5 py-2.5 bg-[#EBE4D6] border-b border-[#C5BCAB] flex items-center justify-between text-xs text-[#2E3238]">
              <span>
                Cap: <strong className="text-[#141619] font-mono">{policy.maxEthPerAction} ETH</strong>
              </span>
              <span className="text-[#1D4E89] font-bold flex items-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5" /> PQ Rotation Always On
              </span>
            </div>

            {/* Messages Area */}
            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
              {messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex flex-col ${msg.role === "user" ? "items-end" : "items-start"}`}
                >
                  <div
                    className={`max-w-[92%] rounded-lg px-4 py-3 text-sm leading-relaxed ${
                      msg.role === "user"
                        ? "bg-[#141619] text-[#F4EFE6] font-medium rounded-br-none"
                        : msg.isError
                          ? "bg-[#F9ECEC] border border-[#8F1D1D]/45 text-[#8F1D1D] font-medium rounded-bl-none"
                          : "bg-[#FFFCF6] border border-[#C5BCAB] text-[#141619] rounded-bl-none"
                    }`}
                  >
                    {msg.content}
                  </div>

                  {/* Verified On-Chain Transaction Receipt Card */}
                  {msg.receipt?.txHash && (
                    <div className="mt-2 w-[92%] p-3.5 rounded-lg bg-[#E8F0FA] border border-[#1D4E89]/45 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[#1D4E89] flex items-center gap-1.5">
                          <CheckCircle2 className="w-4 h-4 text-[#1D4E89] shrink-0" />
                          Confirmed On-Chain
                        </span>
                        {msg.receipt.rotatedFromIndex !== undefined &&
                          msg.receipt.rotatedToIndex !== undefined && (
                            <span className="text-[11px] font-mono font-semibold px-2 py-0.5 rounded bg-[#141619] text-[#F4EFE6]">
                              Vault #{msg.receipt.rotatedFromIndex} → #{msg.receipt.rotatedToIndex}
                            </span>
                          )}
                      </div>

                      <div className="text-xs text-[#2E3238]">{msg.receipt.detail}</div>

                      <div className="flex items-center justify-between gap-2 text-xs font-mono text-[#5A564E] pt-1.5 border-t border-[#1D4E89]/20">
                        <span>
                          tx: {msg.receipt.txHash.slice(0, 10)}…{msg.receipt.txHash.slice(-8)}
                        </span>
                        {msg.receipt.gasUsed && <span>{Number(msg.receipt.gasUsed).toLocaleString()} gas</span>}
                      </div>

                      <a
                        href={`${ETHERSCAN_SEPOLIA}/tx/${msg.receipt.txHash}`}
                        target="_blank"
                        rel="noreferrer"
                        className="w-full py-2 px-3 rounded bg-[#141619] hover:bg-[#2E3238] text-[#F4EFE6] font-bold text-xs flex items-center justify-center gap-1.5 transition"
                      >
                        <span>View 1-Tx Proof on Sepolia Etherscan</span>
                        <ExternalLink className="w-3.5 h-3.5 text-[#E5C17B]" />
                      </a>
                    </div>
                  )}

                  {/* Live Sepolia Tool Call Traces */}
                  {msg.toolTraces && msg.toolTraces.length > 0 && (
                    <div className="mt-2 w-[92%] space-y-1.5">
                      {msg.toolTraces.map((tr, i) => (
                        <div
                          key={i}
                          className="px-3 py-2 rounded bg-[#EBE4D6] border border-[#C5BCAB] text-xs font-mono text-[#2E3238] flex items-start gap-2"
                        >
                          <Wrench className="w-3.5 h-3.5 text-[#9A6B19] shrink-0 mt-0.5" />
                          <div className="min-w-0">
                            <span className="text-[#141619] font-bold">{tr.tool}</span>
                            <div className="text-[#5A564E] truncate">{tr.resultSummary}</div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Interactive Guardrail Action Plan */}
                  {msg.plan && (
                    <div className="mt-2.5 w-[92%] p-4 rounded-lg bg-[#FFFCF6] border-2 border-[#141619] space-y-3 shadow-sm">
                      <div className="flex items-start justify-between gap-2 pb-2 border-b border-[#D9D0BE]">
                        <div className="text-sm font-bold text-[#141619]">{msg.plan.summary}</div>
                        <span
                          className={`text-xs font-bold px-2.5 py-0.5 rounded shrink-0 ${
                            msg.plan.policyApproved
                              ? "bg-[#E8F0FA] text-[#1D4E89] border border-[#1D4E89]/30"
                              : "bg-[#F9ECEC] text-[#8F1D1D] border border-[#8F1D1D]/30"
                          }`}
                        >
                          {msg.plan.policyApproved ? "Safe ✓" : "Blocked"}
                        </span>
                      </div>

                      <div className="space-y-1">
                        {msg.plan.guardrailChecks.map((g) => (
                          <div key={g.label} className="text-xs flex items-center gap-1.5 text-[#2E3238]">
                            {g.passed ? (
                              <CheckCircle2 className="w-3.5 h-3.5 text-[#1D4E89] shrink-0" />
                            ) : (
                              <AlertTriangle className="w-3.5 h-3.5 text-[#8F1D1D] shrink-0" />
                            )}
                            <span>
                              <strong className="text-[#141619]">{g.label}:</strong> {g.detail}
                            </span>
                          </div>
                        ))}
                      </div>

                      {/* Review-Before-Settle Decoded Call Inspector for Universal Verified Bundles */}
                      {msg.plan.action.kind === "verified_calls" && (
                        <div className="p-3 rounded bg-[#F4EFE6] border border-[#C5BCAB] space-y-2">
                          <div className="flex items-center justify-between gap-2 text-[11px] font-mono">
                            <span className="text-[#8F1D1D] font-bold">
                              Verified Atomic Call Stack ({msg.plan.action.calls.length} + PQ Sweep)
                            </span>
                            {msg.plan.action.simulatedBlockNumber && (
                              <span className="text-[#1D4E89] font-semibold">
                                Dry-run #{msg.plan.action.simulatedBlockNumber} ✓
                              </span>
                            )}
                          </div>

                          <div className="space-y-1.5">
                            {msg.plan.action.calls.map((c, idx) => (
                              <div
                                key={`${c.target}-${idx}`}
                                className="p-2 rounded bg-[#FFFCF6] border border-[#D9D0BE] text-xs space-y-1"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-bold text-[#141619]">
                                    {idx + 1}. {c.description}
                                  </span>
                                  {Number(c.valueEth) > 0 && (
                                    <span className="font-mono font-semibold text-[#9A6B19] shrink-0">
                                      {c.valueEth} ETH
                                    </span>
                                  )}
                                </div>
                                <div className="font-mono text-[11px] text-[#5A564E] truncate">
                                  {c.functionSignature}
                                </div>
                                <div className="flex items-center justify-between gap-2 font-mono text-[11px] text-[#5A564E]">
                                  <a
                                    href={`${ETHERSCAN_SEPOLIA}/address/${c.target}`}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="hover:text-[#1D4E89] hover:underline flex items-center gap-1"
                                  >
                                    {c.target.slice(0, 8)}…{c.target.slice(-6)}
                                    <ExternalLink className="w-3 h-3" />
                                  </a>
                                  <span>selector: {c.selector}</span>
                                </div>
                              </div>
                            ))}

                            <div className="px-2 py-1.5 rounded bg-[#E8F0FA] border border-[#1D4E89]/30 text-[11px] font-mono font-medium text-[#1D4E89]">
                              + Auto Post-Quantum Sweep: all ERC-20s, unburned NFTs, ENSv2 &amp; 100%
                              ETH → Vault #{context.activeVaultIndex + 1} (0 wei left)
                            </div>
                          </div>
                        </div>
                      )}

                      <button
                        type="button"
                        disabled={!msg.plan.policyApproved || executingId !== null}
                        onClick={() => handleApprovePlan(msg.id, msg.plan!)}
                        className="w-full py-2.5 rounded-md bg-[#141619] hover:bg-[#2E3238] disabled:opacity-40 text-[#F4EFE6] font-bold text-sm flex items-center justify-center gap-2 transition"
                      >
                        {executingId === msg.id ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin text-[#E5C17B]" />
                            <span>Executing Atomic Tx…</span>
                          </>
                        ) : (
                          <>
                            <Sparkles className="w-4 h-4 text-[#E5C17B]" />
                            <span>Approve &amp; Execute (1-Tx Rotate)</span>
                          </>
                        )}
                      </button>
                    </div>
                  )}
                </div>
              ))}

              {thinking && (
                <div className="flex items-center gap-2 text-xs font-medium text-[#5A564E]">
                  <Loader2 className="w-4 h-4 animate-spin text-[#9A6B19]" />
                  Alcor is calling live Sepolia tools…
                </div>
              )}
              <div ref={bottomRef} />
            </div>

            {/* Quick Prompt Pills + Input */}
            <div className="p-4 border-t border-[#C5BCAB] bg-[#FFFCF6] space-y-3">
              <div className="flex flex-wrap gap-1.5">
                {PET_QUICK_PROMPTS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    disabled={thinking}
                    onClick={() => sendMessage(q)}
                    className="px-2.5 py-1.5 rounded bg-[#F4EFE6] hover:bg-[#EBE4D6] border border-[#C5BCAB] text-xs font-semibold text-[#141619] transition"
                  >
                    {q}
                  </button>
                ))}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  sendMessage();
                }}
                className="flex gap-2"
              >
                <input
                  type="text"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder="Ask Alcor anything on Sepolia…"
                  className="flex-1 rounded-md bg-[#F4EFE6] border border-[#C5BCAB] focus:border-[#141619] focus:bg-[#FFFCF6] outline-none px-4 py-3 text-sm text-[#141619] placeholder:text-[#8A8377]"
                />
                <button
                  type="submit"
                  disabled={thinking || !input.trim()}
                  className="px-4 py-3 rounded-md bg-[#141619] hover:bg-[#2E3238] disabled:opacity-40 text-[#F4EFE6] font-bold transition flex items-center justify-center"
                >
                  <Send className="w-4 h-4 text-[#E5C17B]" />
                </button>
              </form>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
