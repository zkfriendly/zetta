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
    mood === "alert" ? "#FB7185" : mood === "happy" ? "#93C5FD" : "#7BB6FF";
  const haloColor =
    mood === "alert" ? "#F43F5E" : mood === "thinking" ? "#F2C166" : "#7BB6FF";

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
          <stop offset="0%" stopColor={haloColor} stopOpacity="0.45" />
          <stop offset="100%" stopColor={haloColor} stopOpacity="0" />
        </radialGradient>
        <radialGradient id="alcorBody" cx="38%" cy="32%" r="65%">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="45%" stopColor={coreColor} />
          <stop offset="100%" stopColor="#1D4ED8" />
        </radialGradient>
      </defs>

      {/* Soft Aura */}
      <circle cx="32" cy="32" r="30" fill="url(#alcorAura)" />

      {/* Orbiting Mizar Golden Mini-Star */}
      <g className={mood === "thinking" ? "animate-pet-orbit-fast" : "animate-pet-orbit"}>
        <ellipse
          cx="32"
          cy="32"
          rx="25"
          ry="11"
          transform="rotate(-22 32 32)"
          stroke="#F2C166"
          strokeOpacity="0.55"
          strokeWidth="1.2"
          strokeDasharray="3 3"
        />
        <circle cx="54" cy="24" r="3.6" fill="#F2C166" />
        <circle cx="54" cy="24" r="1.5" fill="#FFFBEB" />
      </g>

      {/* Star Sprite Body */}
      <circle cx="32" cy="32" r="16.5" fill="url(#alcorBody)" stroke="#FFFFFF" strokeOpacity="0.45" strokeWidth="1.2" />

      {/* Tiny cute star crown sparkles */}
      <path d="M32 10L33.2 13.5L36.5 14.5L33.2 15.5L32 19L30.8 15.5L27.5 14.5L30.8 13.5Z" fill="#FAE0A8" />

      {/* Expressive Eyes */}
      {mood === "happy" ? (
        <>
          <path d="M24.5 31.5 Q27 28 29.5 31.5" stroke="#080B12" strokeWidth="2.2" strokeLinecap="round" fill="none" />
          <path d="M34.5 31.5 Q37 28 39.5 31.5" stroke="#080B12" strokeWidth="2.2" strokeLinecap="round" fill="none" />
          <path d="M29 36.5 Q32 39.5 35 36.5" stroke="#080B12" strokeWidth="1.8" strokeLinecap="round" fill="none" />
        </>
      ) : mood === "alert" ? (
        <>
          <circle cx="27" cy="31" r="2.6" fill="#080B12" />
          <circle cx="37" cy="31" r="2.6" fill="#080B12" />
          <circle cx="27.8" cy="30.2" r="0.9" fill="#FFFFFF" />
          <circle cx="37.8" cy="30.2" r="0.9" fill="#FFFFFF" />
          <circle cx="32" cy="37.5" r="2" fill="#080B12" />
        </>
      ) : (
        <>
          <ellipse cx="27" cy="31.5" rx="2" ry="2.6" fill="#080B12" />
          <ellipse cx="37" cy="31.5" rx="2" ry="2.6" fill="#080B12" />
          <circle cx="27.7" cy="30.5" r="0.85" fill="#FFFFFF" />
          <circle cx="37.7" cy="30.5" r="0.85" fill="#FFFFFF" />
          <path d="M29.5 36.5 Q32 38.5 34.5 36.5" stroke="#080B12" strokeWidth="1.6" strokeLinecap="round" fill="none" />
        </>
      )}

      {/* Subtle Rosy Cheeks */}
      <circle cx="23" cy="34.5" r="1.8" fill="#FDE68A" opacity="0.45" />
      <circle cx="41" cy="34.5" r="1.8" fill="#FDE68A" opacity="0.45" />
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
          {/* Live Speech Bubble (when Sentinel/Agent alerts or celebrates) */}
          {statusBubble && (
            <button
              onClick={() => onToggleOpen(true)}
              className="max-w-xs px-4 py-2.5 rounded-2xl rounded-br-sm bg-[#12192C] border border-[#7BB6FF]/40 shadow-xl text-left text-xs font-medium text-white hover:border-[#F2C166] transition"
            >
              {statusBubble}
            </button>
          )}

          <div className="flex items-center gap-2.5">
            {/* Active Agents Monitor Pill */}
            <button
              onClick={onOpenMonitor}
              className="px-3.5 py-2 rounded-full bg-[#0E1424]/95 hover:bg-[#172038] border border-white/15 shadow-lg text-xs font-semibold text-white flex items-center gap-2 backdrop-blur-md transition"
              title="Open Active Agents Monitor"
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  activeAgentsCount > 0 ? "bg-[#7BB6FF] animate-pulse" : "bg-[#64748B]"
                }`}
              />
              <span>
                {activeAgentsCount} Active Agent{activeAgentsCount === 1 ? "" : "s"}
              </span>
            </button>

            {/* Clickable Alcor Pet Avatar */}
            <button
              onClick={() => onToggleOpen(true)}
              className="group relative w-16 h-16 rounded-full bg-[#0E1424]/95 hover:scale-105 border border-[#7BB6FF]/45 hover:border-[#F2C166] shadow-[0_12px_36px_-6px_rgba(123,182,255,0.45)] flex items-center justify-center transition-all"
              title="Click to chat with Alcor (Zetta Agent)"
            >
              <AlcorSprite mood={effectiveMood} size={56} />
              <span className="absolute -top-1 -right-1 px-1.5 py-0.5 rounded-full bg-[#F2C166] text-[#080B12] text-[10px] font-bold shadow">
                AI
              </span>
            </button>
          </div>
        </div>
      )}

      {/* SLIDE-OVER ALCOR CHAT DRAWER */}
      {open && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-[2px]">
          <div className="w-full max-w-[460px] h-full bg-[#0B0F1B] border-l border-white/12 shadow-2xl flex flex-col">
            {/* Drawer Header */}
            <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between gap-3 bg-[#0E1424]">
              <div className="flex items-center gap-3">
                <AlcorSprite mood={effectiveMood} size={46} />
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-base font-bold text-white">Alcor</h3>
                    <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-[#7BB6FF]/15 text-[#C5DFFF]">
                      {lastEngine.startsWith("gemini") ? "Gemini 3.5 Flash" : "Live Tool Engine"}
                    </span>
                  </div>
                  <p className="text-xs text-[#94A3B8]">
                    Your Post-Quantum Binary-Star Companion
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => {
                    onToggleOpen(false);
                    onOpenMonitor();
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-[#162038] hover:bg-[#1E2C4D] text-xs font-semibold text-[#C5DFFF] flex items-center gap-1.5 transition"
                  title="Monitor Active Autonomous Agents"
                >
                  <Activity className="w-3.5 h-3.5 text-[#7BB6FF]" />
                  {activeAgentsCount}
                </button>
                <button
                  onClick={() => onToggleOpen(false)}
                  className="p-2 rounded-lg text-[#94A3B8] hover:text-white hover:bg-white/5 transition"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Policy Strip */}
            <div className="px-5 py-2.5 bg-[#090C16] border-b border-white/8 flex items-center justify-between text-xs text-[#A3B0C6]">
              <span>
                Cap: <strong className="text-[#FAE0A8] font-mono">{policy.maxEthPerAction} ETH</strong>
              </span>
              <span className="text-[#7BB6FF] font-medium flex items-center gap-1">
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
                    className={`max-w-[92%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                      msg.role === "user"
                        ? "bg-[#F2C166] text-[#080B12] font-medium rounded-br-sm"
                        : msg.isError
                          ? "bg-rose-500/15 border border-rose-500/40 text-rose-100 rounded-bl-sm"
                          : "bg-[#141C30] border border-white/10 text-[#F1F5F9] rounded-bl-sm"
                    }`}
                  >
                    {msg.content}
                  </div>

                  {/* Verified On-Chain Transaction Receipt Card */}
                  {msg.receipt?.txHash && (
                    <div className="mt-2 w-[92%] p-3.5 rounded-2xl bg-[#0D1A2B] border border-[#7BB6FF]/45 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[#C5DFFF] flex items-center gap-1.5">
                          <CheckCircle2 className="w-4 h-4 text-[#7BB6FF] shrink-0" />
                          Confirmed On-Chain
                        </span>
                        {msg.receipt.rotatedFromIndex !== undefined &&
                          msg.receipt.rotatedToIndex !== undefined && (
                            <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-[#7BB6FF]/15 text-[#C5DFFF]">
                              Vault #{msg.receipt.rotatedFromIndex} → #{msg.receipt.rotatedToIndex}
                            </span>
                          )}
                      </div>

                      <div className="text-xs text-[#CBD5E1]">{msg.receipt.detail}</div>

                      <div className="flex items-center justify-between gap-2 text-xs font-mono text-[#94A3B8] pt-1 border-t border-white/10">
                        <span>
                          tx: {msg.receipt.txHash.slice(0, 10)}…{msg.receipt.txHash.slice(-8)}
                        </span>
                        {msg.receipt.gasUsed && <span>{Number(msg.receipt.gasUsed).toLocaleString()} gas</span>}
                      </div>

                      <a
                        href={`${ETHERSCAN_SEPOLIA}/tx/${msg.receipt.txHash}`}
                        target="_blank"
                        rel="noreferrer"
                        className="w-full py-2 px-3 rounded-xl bg-[#F2C166]/15 hover:bg-[#F2C166]/25 border border-[#F2C166]/40 text-[#FAE0A8] hover:text-white font-semibold text-xs flex items-center justify-center gap-1.5 transition"
                      >
                        <span>View 1-Tx Proof on Sepolia Etherscan</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    </div>
                  )}

                  {/* Live Sepolia Tool Call Traces */}
                  {msg.toolTraces && msg.toolTraces.length > 0 && (
                    <div className="mt-2 w-[92%] space-y-1.5">
                      {msg.toolTraces.map((tr, i) => (
                        <div
                          key={i}
                          className="px-3 py-2 rounded-xl bg-[#0D1322] border border-white/8 text-xs font-mono text-[#CBD5E1] flex items-start gap-2"
                        >
                          <Wrench className="w-3.5 h-3.5 text-[#F2C166] shrink-0 mt-0.5" />
                          <div className="min-w-0">
                            <span className="text-[#FAE0A8] font-semibold">{tr.tool}</span>
                            <div className="text-[#94A3B8] truncate">{tr.resultSummary}</div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Interactive Guardrail Action Plan */}
                  {msg.plan && (
                    <div className="mt-2.5 w-[92%] p-4 rounded-2xl bg-[#101728] border border-[#7BB6FF]/35 space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="text-sm font-bold text-white">{msg.plan.summary}</div>
                        <span
                          className={`text-xs font-semibold px-2.5 py-0.5 rounded-full shrink-0 ${
                            msg.plan.policyApproved
                              ? "bg-[#7BB6FF]/15 text-[#C5DFFF]"
                              : "bg-rose-500/15 text-rose-300"
                          }`}
                        >
                          {msg.plan.policyApproved ? "Safe ✓" : "Blocked"}
                        </span>
                      </div>

                      <div className="space-y-1">
                        {msg.plan.guardrailChecks.map((g) => (
                          <div key={g.label} className="text-xs flex items-center gap-1.5 text-[#CBD5E1]">
                            {g.passed ? (
                              <CheckCircle2 className="w-3.5 h-3.5 text-[#7BB6FF] shrink-0" />
                            ) : (
                              <AlertTriangle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                            )}
                            <span>
                              <strong className="text-white">{g.label}:</strong> {g.detail}
                            </span>
                          </div>
                        ))}
                      </div>

                      {/* Review-Before-Settle Decoded Call Inspector for Universal Verified Bundles */}
                      {msg.plan.action.kind === "verified_calls" && (
                        <div className="p-3 rounded-xl bg-[#090D18] border border-white/10 space-y-2">
                          <div className="flex items-center justify-between gap-2 text-[11px] font-mono">
                            <span className="text-[#FAE0A8] font-semibold">
                              Verified Atomic Call Stack ({msg.plan.action.calls.length} + PQ Sweep)
                            </span>
                            {msg.plan.action.simulatedBlockNumber && (
                              <span className="text-[#7BB6FF]">
                                Dry-run #{msg.plan.action.simulatedBlockNumber} ✓
                              </span>
                            )}
                          </div>

                          <div className="space-y-1.5">
                            {msg.plan.action.calls.map((c, idx) => (
                              <div
                                key={`${c.target}-${idx}`}
                                className="p-2 rounded-lg bg-[#101728] border border-white/6 text-xs space-y-1"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-semibold text-white">
                                    {idx + 1}. {c.description}
                                  </span>
                                  {Number(c.valueEth) > 0 && (
                                    <span className="font-mono text-[#FAE0A8] shrink-0">
                                      {c.valueEth} ETH
                                    </span>
                                  )}
                                </div>
                                <div className="font-mono text-[11px] text-[#94A3B8] truncate">
                                  {c.functionSignature}
                                </div>
                                <div className="flex items-center justify-between gap-2 font-mono text-[11px] text-[#64748B]">
                                  <a
                                    href={`${ETHERSCAN_SEPOLIA}/address/${c.target}`}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="hover:text-[#C5DFFF] flex items-center gap-1"
                                  >
                                    {c.target.slice(0, 8)}…{c.target.slice(-6)}
                                    <ExternalLink className="w-3 h-3" />
                                  </a>
                                  <span>selector: {c.selector}</span>
                                </div>
                              </div>
                            ))}

                            <div className="px-2 py-1.5 rounded-lg bg-[#7BB6FF]/10 border border-[#7BB6FF]/25 text-[11px] font-mono text-[#C5DFFF]">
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
                        className="w-full py-2.5 rounded-xl bg-[#7BB6FF] hover:bg-[#9CC9FF] disabled:opacity-40 text-[#080B12] font-bold text-sm flex items-center justify-center gap-2 transition"
                      >
                        {executingId === msg.id ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            <span>Executing Atomic Tx…</span>
                          </>
                        ) : (
                          <>
                            <Sparkles className="w-4 h-4" />
                            <span>Approve &amp; Execute (1-Tx Rotate)</span>
                          </>
                        )}
                      </button>
                    </div>
                  )}
                </div>
              ))}

              {thinking && (
                <div className="flex items-center gap-2 text-xs text-[#94A3B8]">
                  <Loader2 className="w-4 h-4 animate-spin text-[#F2C166]" />
                  Alcor is calling live Sepolia tools…
                </div>
              )}
              <div ref={bottomRef} />
            </div>

            {/* Quick Prompt Pills + Input */}
            <div className="p-4 border-t border-white/10 bg-[#0E1424] space-y-3">
              <div className="flex flex-wrap gap-1.5">
                {PET_QUICK_PROMPTS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    disabled={thinking}
                    onClick={() => sendMessage(q)}
                    className="px-2.5 py-1.5 rounded-lg bg-[#162038] hover:bg-[#1F2E50] border border-white/10 text-xs font-medium text-[#E2E8F0] transition"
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
                  placeholder="Ask Alcor anything…"
                  className="flex-1 rounded-xl bg-[#090C14] border border-white/15 focus:border-[#F2C166] outline-none px-4 py-3 text-sm text-white placeholder:text-[#64748B]"
                />
                <button
                  type="submit"
                  disabled={thinking || !input.trim()}
                  className="px-4 py-3 rounded-xl bg-[#F2C166] hover:bg-[#F7CF82] disabled:opacity-40 text-[#080B12] font-bold transition flex items-center justify-center"
                >
                  <Send className="w-4 h-4" />
                </button>
              </form>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
