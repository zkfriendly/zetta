"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { formatEther, formatUnits, isAddress, parseEther, parseUnits, type Address } from "viem";
import {
  Activity,
  ArrowUpRight,
  Check,
  Coins,
  Copy,
  Download,
  Droplets,
  ExternalLink,
  KeyRound,
  Layers,
  Loader2,
  LogOut,
  Plus,
  RefreshCw,
  Repeat,
  ShieldCheck,
  Sparkles,
  Wallet,
  X,
} from "lucide-react";
import {
  DEFAULT_AGENT_POLICY,
  type AgentActionPlan,
  type AgentPolicy,
} from "@/lib/agentCore";
import {
  ETHERSCAN_SEPOLIA,
  FAMOUS_UNISWAP_TOKENS,
  UNISWAP_SEPOLIA,
  type TokenConfig,
} from "@/lib/config";
import {
  discoverCoins,
  discoverUniswapPositions,
  getAllSweepTokenAddresses,
  loadCustomTokenMetadata,
  type DiscoveredCoin,
  type DiscoveredUniswapPosition,
} from "@/lib/discovery";
import { signAtomicBurnAndRotate, signRescueSweep } from "@/lib/eip7702";
import { formatFullEnsName, resolveEnsViaUniversalResolver } from "@/lib/ens";
import {
  createSepoliaClient,
  deriveVaultAddress,
  inspectVaultChain,
  type VaultSecurityProof,
} from "@/lib/hdWallet";
import {
  buildSendCalls,
  buildUniswapSwapCalls,
  buildUniswapZapMintPositionCalls,
  type EvmCall,
} from "@/lib/uniswap";
import {
  AgentCompanionPanel,
  type AgentFeedEntry,
  type DcaAgentState,
} from "./AgentCompanionPanel";
import { ZettaMark } from "./BinaryStarDiagram";
import { MintPositionModal } from "./MintPositionModal";
import { type RotationAuditEntry, type WalletSession } from "./OnboardingFlow";
import { QuantumXRayPanel } from "./QuantumXRayPanel";
import { ReceiveModal } from "./ReceiveModal";
import { SendModal } from "./SendModal";
import { SwapModal } from "./SwapModal";
import {
  ZettaPetAgent,
  type AgentExecutionResult,
  type PetMood,
} from "./ZettaPetAgent";

interface WalletDashboardProps {
  session: WalletSession;
  onUpdateSession: (next: WalletSession) => void;
  onSignOut: () => void;
}

function nowTime() {
  return new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

export function WalletDashboard({
  session,
  onUpdateSession,
  onSignOut,
}: WalletDashboardProps) {
  const [coins, setCoins] = useState<DiscoveredCoin[]>([]);
  const [positions, setPositions] = useState<DiscoveredUniswapPosition[]>([]);
  const [customTokens, setCustomTokens] = useState<TokenConfig[]>([]);
  const [vaultChain, setVaultChain] = useState<VaultSecurityProof[]>([]);
  const [ensResolvedAddr, setEnsResolvedAddr] = useState<Address | null>(null);
  const [ensVaultIndexText, setEnsVaultIndexText] = useState<string | undefined>(undefined);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [rotatingNow, setRotatingNow] = useState(false);

  // Two clean top-level tabs: Wallet (with Quantum Shield Sidebar!) & Active Agents Monitor
  const [mainView, setMainView] = useState<"wallet" | "agents">("wallet");
  const [portfolioTab, setPortfolioTab] = useState<"coins" | "positions">("coins");
  const [showZeroBalances, setShowZeroBalances] = useState(false);
  const [showSeedModal, setShowSeedModal] = useState(false);
  const [modal, setModal] = useState<"send" | "receive" | "swap" | "mint" | null>(null);

  const [copiedEns, setCopiedEns] = useState(false);
  const [customTokenInput, setCustomTokenInput] = useState("");
  const [addingToken, setAddingToken] = useState(false);
  const [addTokenErr, setAddTokenErr] = useState<string | null>(null);
  const [toast, setToast] = useState<{
    title: string;
    detail: string;
    txHash?: string;
    type: "success" | "error";
  } | null>(null);

  // Alcor Pet & Autonomous Agent Fleet State (runs continuously across all views!)
  const [petOpen, setPetOpen] = useState(false);
  const [petMood, setPetMood] = useState<PetMood>("idle");
  const [petBubble, setPetBubble] = useState<string | null>(
    "Hi! I'm Alcor — click me for AI swaps, ENSv2 lookups, or agent monitoring ✨"
  );
  const [policy, setPolicy] = useState<AgentPolicy>(DEFAULT_AGENT_POLICY);
  const [rescuesCompleted, setRescuesCompleted] = useState(0);
  const [rescuingIndex, setRescuingIndex] = useState<number | null>(null);
  const [simulatingMistake, setSimulatingMistake] = useState(false);
  const [dcaState, setDcaState] = useState<DcaAgentState>({
    enabled: false,
    targetSymbol: "UNI",
    ethPerTrade: "0.003",
    intervalSeconds: 45,
    countdownSeconds: 45,
    runsCompleted: 0,
    maxRuns: 3,
    runningNow: false,
  });
  const [feed, setFeed] = useState<AgentFeedEntry[]>([
    {
      id: "boot",
      timestamp: nowTime(),
      level: "info",
      agentName: "Alcor",
      title: "Autonomous Fleet Online",
      detail: "Quantum Rescue Sentinel & Uniswap LP Watchdog are actively protecting your vaults.",
    },
  ]);

  const minBlockRef = useRef<bigint>(0n);
  const ensSyncRetriesRef = useRef<number>(0);
  const rescuedTrackerRef = useRef<Set<string>>(new Set());
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const refreshStateRef = useRef<(silent?: boolean) => Promise<void>>(async () => {});

  const fullEnsName = useMemo(
    () => (session.ensLabel ? formatFullEnsName(session.ensLabel) : ""),
    [session.ensLabel]
  );

  const activeVaultAddress = useMemo(
    () => deriveVaultAddress(session.mnemonic, session.vaultIndex),
    [session.mnemonic, session.vaultIndex]
  );

  const nextVaultAddress = useMemo(
    () => deriveVaultAddress(session.mnemonic, session.vaultIndex + 1),
    [session.mnemonic, session.vaultIndex]
  );

  const pushFeed = useCallback((entry: Omit<AgentFeedEntry, "id" | "timestamp">) => {
    setFeed((prev) => [
      {
        ...entry,
        id: `${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
        timestamp: nowTime(),
      },
      ...prev.slice(0, 18),
    ]);
  }, []);

  const flashPet = useCallback((mood: PetMood, bubble: string, durationMs = 7000) => {
    setPetMood(mood);
    setPetBubble(bubble);
    if (durationMs > 0) {
      setTimeout(() => {
        setPetMood((curr) => (curr === mood ? "idle" : curr));
        setPetBubble((curr) => (curr === bubble ? null : curr));
      }, durationMs);
    }
  }, []);

  const refreshState = useCallback(
    async (silent = false) => {
      if (!silent) setRefreshing(true);
      try {
        if (minBlockRef.current > 0n) {
          const client = createSepoliaClient();
          for (let attempt = 0; attempt < 6; attempt++) {
            const latest = await client.getBlockNumber().catch(() => 0n);
            if (latest >= minBlockRef.current) break;
            await new Promise((r) => setTimeout(r, 1200));
          }
        }

        const [discoveredCoins, discoveredPositions, chainProofs, ensRes] = await Promise.all([
          discoverCoins(activeVaultAddress, customTokens),
          discoverUniswapPositions(activeVaultAddress, customTokens),
          inspectVaultChain(session.mnemonic, session.vaultIndex),
          fullEnsName
            ? resolveEnsViaUniversalResolver(fullEnsName)
            : Promise.resolve({ address: null, resolver: null, vaultIndexText: undefined }),
        ]);

        if (
          fullEnsName &&
          minBlockRef.current > 0n &&
          ensRes.address &&
          ensRes.address.toLowerCase() !== activeVaultAddress.toLowerCase() &&
          ensSyncRetriesRef.current < 4
        ) {
          ensSyncRetriesRef.current += 1;
          setTimeout(() => refreshStateRef.current(true), 1800);
          return;
        }
        ensSyncRetriesRef.current = 0;

        setCoins(discoveredCoins);
        setPositions(discoveredPositions);
        setVaultChain(chainProofs);
        setEnsResolvedAddr(ensRes.address);
        setEnsVaultIndexText(ensRes.vaultIndexText);
      } catch (err) {
        console.error("Failed to refresh wallet state:", err);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [activeVaultAddress, customTokens, fullEnsName, session.mnemonic, session.vaultIndex]
  );

  refreshStateRef.current = refreshState;

  useEffect(() => {
    refreshState(false);
    const interval = setInterval(() => refreshState(true), 18_000);
    return () => clearInterval(interval);
  }, [refreshState]);

  // Dismiss initial welcome bubble gently after 9 seconds
  useEffect(() => {
    const t = setTimeout(() => {
      setPetBubble((b) => (b?.startsWith("Hi! I'm Alcor") ? null : b));
    }, 9000);
    return () => clearTimeout(t);
  }, []);

  const totalUsdValue = useMemo(
    () => coins.reduce((acc, c) => acc + c.usdValue, 0),
    [coins]
  );

  const ethBalance = useMemo(
    () => coins.find((c) => c.token.isNative)?.balance ?? 0n,
    [coins]
  );

  const ethBalanceNum = useMemo(() => Number(formatEther(ethBalance)), [ethBalance]);

  const exposedBurnedVaults = useMemo(
    () => vaultChain.filter((v) => v.index < session.vaultIndex && v.ethBalance > 0n),
    [vaultChain, session.vaultIndex]
  );

  const activeAgentsCount =
    (policy.autoRescueSentinel ? 1 : 0) +
    (policy.lpRangeWatchdog ? 1 : 0) +
    (dcaState.enabled ? 1 : 0);

  /**
   * Core Atomic Burn-and-Rotate Executor (used by Wallet Modals, Alcor Pet & Autonomous DCA Bot)
   */
  const executeAtomicRotation = useCallback(
    async (params: {
      calls: EvmCall[];
      actionTitle: string;
      actionDetail: string;
      excludeNftIds?: string[];
      extraSweepTokens?: Address[];
    }) => {
      const curSession = sessionRef.current;
      const baseSweepTokens = getAllSweepTokenAddresses(customTokens);
      const sweepMap = new Map<string, Address>();
      for (const addr of baseSweepTokens) sweepMap.set(addr.toLowerCase(), addr);
      for (const extra of params.extraSweepTokens ?? []) sweepMap.set(extra.toLowerCase(), extra);
      const sweepTokens = Array.from(sweepMap.values());

      const excludeSet = new Set(params.excludeNftIds ?? []);
      const uniswapPositionIds = positions
        .filter((p) => !excludeSet.has(p.tokenId.toString()))
        .map((p) => p.tokenId);

      const { payload, currentVault, nextVault, nextVaultIndex } = await signAtomicBurnAndRotate({
        mnemonic: curSession.mnemonic,
        currentVaultIndex: curSession.vaultIndex,
        calls: params.calls,
        sweepTokens,
        uniswapPositionIds,
        ensLabel: curSession.ensLabel || undefined,
      });

      const res = await fetch("/api/relay", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = (await res.json()) as {
        txHash?: string;
        blockNumber?: string;
        gasUsed?: string;
        error?: string;
      };

      if (!res.ok || !data.txHash) {
        throw new Error(data.error || "Atomic EIP-7702 rotation failed");
      }

      if (data.blockNumber) {
        minBlockRef.current = BigInt(data.blockNumber);
        ensSyncRetriesRef.current = 0;
      }

      const newLog: RotationAuditEntry = {
        id: data.txHash,
        timestamp: Date.now(),
        actionTitle: params.actionTitle,
        actionDetail: params.actionDetail,
        fromIndex: curSession.vaultIndex,
        toIndex: nextVaultIndex,
        burnedAddress: currentVault,
        nextAddress: nextVault,
        txHash: data.txHash,
        gasUsed: data.gasUsed,
      };

      onUpdateSession({
        ...curSession,
        vaultIndex: nextVaultIndex,
        rotationLogs: [newLog, ...curSession.rotationLogs],
      });

      setToast({
        type: "success",
        title: `${params.actionTitle} Confirmed`,
        detail: `Silently rotated Vault #${curSession.vaultIndex} → Vault #${nextVaultIndex} (0 wei left on burned key)`,
        txHash: data.txHash,
      });

      flashPet("happy", `✨ Rotated safely to Vault #${nextVaultIndex}! (0 wei left on old key)`);

      setTimeout(() => refreshStateRef.current(true), 2500);
      setTimeout(() => refreshStateRef.current(true), 6000);
      return {
        txHash: data.txHash,
        blockNumber: data.blockNumber,
        gasUsed: data.gasUsed,
        fromIndex: curSession.vaultIndex,
        toIndex: nextVaultIndex,
      };
    },
    [customTokens, flashPet, onUpdateSession, positions]
  );

  /**
   * Autonomous Quantum Rescue Sweep (Rescues stranded funds off burned Vault #k -> Active Vault #N)
   */
  const runRescueSweep = useCallback(
    async (
      exposedVault: VaultSecurityProof,
      autoTriggered: boolean,
      rethrowOnError = false
    ): Promise<string | undefined> => {
      if (rescuingIndex !== null) {
        if (rethrowOnError) throw new Error("Another rescue sweep is already in progress.");
        return undefined;
      }
      const curIndex = sessionRef.current.vaultIndex;
      const amtEth = formatEther(exposedVault.ethBalance);
      setRescuingIndex(exposedVault.index);
      flashPet(
        "alert",
        `⚠️ Stranded ${Number(amtEth).toFixed(4)} ETH on burned Vault #${exposedVault.index}! Rescuing to Vault #${curIndex}…`,
        0
      );

      pushFeed({
        level: "alert",
        agentName: "Rescue Sentinel",
        title: autoTriggered
          ? `Exposed funds detected on Vault #${exposedVault.index}`
          : `Manual rescue on Vault #${exposedVault.index}`,
        detail: `Sweeping ${Number(amtEth).toFixed(5)} ETH from exposed address ${exposedVault.address.slice(0, 8)}… into hidden Vault #${curIndex}.`,
      });

      try {
        const { payload } = await signRescueSweep({
          mnemonic: sessionRef.current.mnemonic,
          exposedVaultIndex: exposedVault.index,
          activeVaultIndex: curIndex,
          sweepTokens: getAllSweepTokenAddresses(customTokens),
        });
        const res = await fetch("/api/relay", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const data = (await res.json()) as { txHash?: string; error?: string };
        if (!res.ok || !data.txHash) throw new Error(data.error || "Rescue relay failed");

        setRescuesCompleted((n) => n + 1);
        pushFeed({
          level: "success",
          agentName: "Rescue Sentinel",
          title: `Rescued Vault #${exposedVault.index} → Vault #${curIndex}`,
          detail: `Swept ${Number(amtEth).toFixed(5)} ETH back to safety. Vault #${exposedVault.index} is 0.000000 ETH again.`,
          txHash: data.txHash,
        });
        flashPet("happy", `🛡️ Rescued ${Number(amtEth).toFixed(4)} ETH off Vault #${exposedVault.index}!`);
        await refreshStateRef.current(false);
        setTimeout(() => refreshStateRef.current(true), 3000);
        return data.txHash;
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Rescue failed";
        pushFeed({
          level: "alert",
          agentName: "Rescue Sentinel",
          title: `Rescue failed on Vault #${exposedVault.index}`,
          detail: msg,
        });
        flashPet("idle", `Rescue paused: ${msg}`);
        if (rethrowOnError) throw err;
        return undefined;
      } finally {
        setRescuingIndex(null);
      }
    },
    [customTokens, flashPet, pushFeed, rescuingIndex]
  );

  // Live background Auto-Rescue Sentinel loop
  useEffect(() => {
    if (!policy.autoRescueSentinel || rescuingIndex !== null || exposedBurnedVaults.length === 0) {
      return;
    }
    const target = exposedBurnedVaults[0];
    const dedupeKey = `${target.index}:${target.ethBalance.toString()}:${session.vaultIndex}`;
    if (rescuedTrackerRef.current.has(dedupeKey)) return;
    rescuedTrackerRef.current.add(dedupeKey);

    const timer = setTimeout(() => {
      runRescueSweep(target, true);
    }, 1200);
    return () => clearTimeout(timer);
  }, [exposedBurnedVaults, policy.autoRescueSentinel, rescuingIndex, runRescueSweep, session.vaultIndex]);

  /**
   * Autonomous Uniswap V3 Micro-DCA Agent Execution Step
   */
  const runDcaStep = useCallback(async () => {
    if (dcaState.runningNow) return;
    const targetToken = FAMOUS_UNISWAP_TOKENS.find((t) => t.symbol === dcaState.targetSymbol);
    const ethToken = FAMOUS_UNISWAP_TOKENS[0];
    if (!targetToken) return;

    const amountIn = parseEther(dcaState.ethPerTrade);
    if (amountIn > ethBalance) {
      setDcaState((d) => ({ ...d, enabled: false }));
      pushFeed({
        level: "alert",
        agentName: "DCA Bot",
        title: "Paused: Insufficient ETH balance",
        detail: `Needed ${dcaState.ethPerTrade} ETH for next autonomous swap.`,
      });
      return;
    }

    setDcaState((d) => ({ ...d, runningNow: true }));
    flashPet("thinking", `⚡ DCA Bot buying ${dcaState.ethPerTrade} ETH → ${dcaState.targetSymbol} on Uniswap…`, 0);

    try {
      const curVault = deriveVaultAddress(sessionRef.current.mnemonic, sessionRef.current.vaultIndex);
      const nextVault = deriveVaultAddress(
        sessionRef.current.mnemonic,
        sessionRef.current.vaultIndex + 1
      );

      const quoteRes = await fetch("/api/uniswap/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tokenIn: ethToken.address,
          tokenOut: targetToken.address,
          amountIn: amountIn.toString(),
          swapper: curVault,
        }),
      });
      const qData = (await quoteRes.json()) as { amountOut?: string; fee?: number; source?: string; error?: string };
      if (!quoteRes.ok || !qData.amountOut) throw new Error(qData.error || "Uniswap quote unavailable");

      const expectedOut = BigInt(qData.amountOut);
      const calls = buildUniswapSwapCalls({
        tokenIn: ethToken,
        tokenOut: targetToken,
        amountIn,
        amountOutMinimum: (expectedOut * 92n) / 100n,
        fee: qData.fee ?? 3000,
        nextVault,
      });

      const outFmt = Number(formatUnits(expectedOut, targetToken.decimals)).toPrecision(4);
      const exec = await executeAtomicRotation({
        calls,
        actionTitle: `Auto-DCA: ${dcaState.ethPerTrade} ETH → ${targetToken.symbol}`,
        actionDetail: `Autonomous Uniswap V3 buy (~${outFmt} ${targetToken.symbol}) + atomic rotation`,
      });

      pushFeed({
        level: "success",
        agentName: "DCA Bot",
        title: `Autonomous Buy: ${dcaState.ethPerTrade} ETH → ${outFmt} ${targetToken.symbol}`,
        detail: `Routed via ${qData.source} and rotated shield automatically to fresh Vault #${exec.toIndex}.`,
        txHash: exec.txHash,
      });

      setDcaState((d) => {
        const nextRuns = d.runsCompleted + 1;
        return {
          ...d,
          runningNow: false,
          runsCompleted: nextRuns,
          countdownSeconds: d.intervalSeconds,
          enabled: nextRuns >= d.maxRuns ? false : d.enabled,
        };
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "DCA trade failed";
      pushFeed({ level: "alert", agentName: "DCA Bot", title: "Autonomous Buy Halted", detail: msg });
      setDcaState((d) => ({ ...d, runningNow: false, enabled: false }));
      flashPet("idle", `DCA Bot paused: ${msg}`);
    }
  }, [dcaState.ethPerTrade, dcaState.runningNow, dcaState.targetSymbol, ethBalance, executeAtomicRotation, flashPet, pushFeed]);

  // Countdown tick for Autonomous Micro-DCA Agent when enabled
  useEffect(() => {
    if (!dcaState.enabled || dcaState.runningNow) return;
    const timer = setInterval(() => {
      setDcaState((d) => {
        if (!d.enabled || d.runningNow) return d;
        if (d.countdownSeconds <= 1) {
          return { ...d, countdownSeconds: 0 };
        }
        return { ...d, countdownSeconds: d.countdownSeconds - 1 };
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [dcaState.enabled, dcaState.runningNow]);

  useEffect(() => {
    if (dcaState.enabled && !dcaState.runningNow && dcaState.countdownSeconds === 0) {
      runDcaStep();
    }
  }, [dcaState.countdownSeconds, dcaState.enabled, dcaState.runningNow, runDcaStep]);

  /**
   * Executes a guardrail-approved plan coming from Alcor Pet Chat!
   */
  const executeAgentPlan = useCallback(
    async (plan: AgentActionPlan): Promise<AgentExecutionResult> => {
      const act = plan.action;
      const curSession = sessionRef.current;
      const curVault = deriveVaultAddress(curSession.mnemonic, curSession.vaultIndex);
      const nextVault = deriveVaultAddress(curSession.mnemonic, curSession.vaultIndex + 1);
      const knownTokens: TokenConfig[] = [
        ...coins.map((c) => c.token),
        ...FAMOUS_UNISWAP_TOKENS.filter(
          (ft) => !coins.some((c) => c.token.address.toLowerCase() === ft.address.toLowerCase())
        ),
      ];

      if (act.kind === "audit_and_rescue") {
        pushFeed({
          level: exposedBurnedVaults.length > 0 ? "alert" : "success",
          agentName: "Alcor",
          title: "Quantum Posture Audit Complete",
          detail: `Active Vault #${curSession.vaultIndex} is shielded (nonce 0). Stranded burned vaults: ${exposedBurnedVaults.length}.`,
        });
        if (exposedBurnedVaults.length === 0) {
          return {
            noTxNeeded: true,
            title: "Quantum Audit Clean",
            detail: `Active Vault #${curSession.vaultIndex} is shielded (nonce 0) and 0 burned vaults hold stranded ETH — no on-chain rescue transaction was needed.`,
          };
        }
        const target = exposedBurnedVaults[0];
        const rescueHash = await runRescueSweep(target, false, true);
        if (!rescueHash) throw new Error("Rescue sweep did not return a confirmed transaction hash.");
        return {
          txHash: rescueHash,
          title: `Rescued Vault #${target.index} → Vault #${curSession.vaultIndex}`,
          detail: `Swept ${Number(formatEther(target.ethBalance)).toFixed(5)} ETH off burned Vault #${target.index} back into hidden Vault #${curSession.vaultIndex}.`,
        };
      }

      if (act.kind === "rotate_shield") {
        const exec = await executeAtomicRotation({
          calls: [],
          actionTitle: "Alcor: Shield Rotation",
          actionDetail: `Rotated ${fullEnsName} to fresh hidden Vault #${curSession.vaultIndex + 1}`,
        });
        pushFeed({
          level: "success",
          agentName: "Alcor",
          title: "Executed Shield Rotation",
          detail: `Swept full portfolio to Vault #${exec.toIndex}.`,
          txHash: exec.txHash,
        });
        return {
          txHash: exec.txHash,
          blockNumber: exec.blockNumber,
          gasUsed: exec.gasUsed,
          title: "Shield Rotation Confirmed",
          detail: `Swept full portfolio & rotated ${fullEnsName} to fresh Vault #${exec.toIndex}.`,
          rotatedFromIndex: exec.fromIndex,
          rotatedToIndex: exec.toIndex,
        };
      }

      if (act.kind === "send") {
        const token = knownTokens.find(
          (t) => t.symbol.toUpperCase() === act.tokenSymbol.toUpperCase()
        );
        if (!token) throw new Error(`Unsupported token symbol: ${act.tokenSymbol}`);

        let dest: Address | null = isAddress(act.recipient) ? (act.recipient as Address) : null;
        if (!dest && act.recipient.includes(".")) {
          const r = await resolveEnsViaUniversalResolver(act.recipient);
          dest = r.address;
        }
        if (!dest) throw new Error(`Could not resolve ${act.recipient} on Sepolia ENSv2.`);

        const calls = buildSendCalls({
          token,
          recipient: dest,
          amount: parseUnits(act.amount, token.decimals),
        });
        const exec = await executeAtomicRotation({
          calls,
          actionTitle: `Alcor Paid ${act.amount} ${token.symbol} → ${act.recipient}`,
          actionDetail: `Resolved via ENSv2 & rotated ${fullEnsName} to Vault #${curSession.vaultIndex + 1}`,
        });
        pushFeed({
          level: "success",
          agentName: "Alcor",
          title: `Paid ${act.amount} ${token.symbol} to ${act.recipient}`,
          detail: `Atomic EIP-7702 send + shield rotation confirmed.`,
          txHash: exec.txHash,
        });
        return {
          txHash: exec.txHash,
          blockNumber: exec.blockNumber,
          gasUsed: exec.gasUsed,
          title: `Paid ${act.amount} ${token.symbol} → ${act.recipient}`,
          detail: `Sent ${act.amount} ${token.symbol} to ${dest.slice(0, 8)}…${dest.slice(-6)} and rotated shield to Vault #${exec.toIndex}.`,
          rotatedFromIndex: exec.fromIndex,
          rotatedToIndex: exec.toIndex,
        };
      }

      if (act.kind === "swap") {
        const tIn = knownTokens.find(
          (t) => t.symbol.toUpperCase() === act.tokenInSymbol.toUpperCase()
        );
        const tOut = knownTokens.find(
          (t) => t.symbol.toUpperCase() === act.tokenOutSymbol.toUpperCase()
        );
        if (!tIn || !tOut) {
          throw new Error(`Unsupported swap pair: ${act.tokenInSymbol} → ${act.tokenOutSymbol}`);
        }
        const amtIn = parseUnits(act.amountIn, tIn.decimals);
        const qRes = await fetch("/api/uniswap/quote", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            tokenIn: tIn.address,
            tokenOut: tOut.address,
            amountIn: amtIn.toString(),
            swapper: curVault,
          }),
        });
        const qData = (await qRes.json()) as { amountOut?: string; fee?: number; source?: string; error?: string };
        if (!qRes.ok || !qData.amountOut) throw new Error(qData.error || "No Uniswap quote available.");
        const expectedOut = BigInt(qData.amountOut);
        const calls = buildUniswapSwapCalls({
          tokenIn: tIn,
          tokenOut: tOut,
          amountIn: amtIn,
          amountOutMinimum: (expectedOut * 92n) / 100n,
          fee: qData.fee ?? 3000,
          nextVault,
        });
        const outFmt = Number(formatUnits(expectedOut, tOut.decimals)).toPrecision(4);
        const exec = await executeAtomicRotation({
          calls,
          actionTitle: `Alcor Swapped ${act.amountIn} ${tIn.symbol} → ${tOut.symbol}`,
          actionDetail: `~${outFmt} ${tOut.symbol} via ${qData.source} into hidden Vault #${curSession.vaultIndex + 1}`,
        });
        pushFeed({
          level: "success",
          agentName: "Alcor",
          title: `Swapped ${act.amountIn} ${tIn.symbol} → ${outFmt} ${tOut.symbol}`,
          detail: `Routed via ${qData.source} & rotated to Vault #${exec.toIndex}.`,
          txHash: exec.txHash,
        });
        return {
          txHash: exec.txHash,
          blockNumber: exec.blockNumber,
          gasUsed: exec.gasUsed,
          title: `Swapped ${act.amountIn} ${tIn.symbol} → ~${outFmt} ${tOut.symbol}`,
          detail: `Routed via ${qData.source} directly into hidden Vault #${exec.toIndex}.`,
          rotatedFromIndex: exec.fromIndex,
          rotatedToIndex: exec.toIndex,
        };
      }

      if (act.kind === "mint_lp") {
        const pairToken = FAMOUS_UNISWAP_TOKENS.find((t) => t.symbol === act.pairSymbol);
        if (!pairToken) throw new Error(`Unsupported LP pair ${act.pairSymbol}`);
        const { calls, tickLower, tickUpper } = await buildUniswapZapMintPositionCalls({
          pairToken,
          fee: act.fee,
          ethAmountTotal: parseEther(act.ethAmount),
          currentVault: curVault,
          nextVault,
        });
        const exec = await executeAtomicRotation({
          calls,
          actionTitle: `Alcor Minted WETH/${act.pairSymbol} LP NFT`,
          actionDetail: `Zapped ${act.ethAmount} ETH into range [${tickLower}, ${tickUpper}] into Vault #${curSession.vaultIndex + 1}`,
        });
        pushFeed({
          level: "success",
          agentName: "Alcor",
          title: `Minted WETH/${act.pairSymbol} Uniswap V3 LP`,
          detail: `Active tick range [${tickLower}, ${tickUpper}] minted in Vault #${exec.toIndex}.`,
          txHash: exec.txHash,
        });
        return {
          txHash: exec.txHash,
          blockNumber: exec.blockNumber,
          gasUsed: exec.gasUsed,
          title: `Minted WETH/${act.pairSymbol} LP NFT`,
          detail: `Zapped ${act.ethAmount} ETH into active range [${tickLower}, ${tickUpper}] in Vault #${exec.toIndex}.`,
          rotatedFromIndex: exec.fromIndex,
          rotatedToIndex: exec.toIndex,
        };
      }

      if (act.kind === "verified_calls") {
        if (!act.simulatedOnSepolia || act.calls.length === 0) {
          throw new Error("Blocked: universal call bundle did not pass live Sepolia EVM dry-run.");
        }
        const calls: EvmCall[] = act.calls.map((c) => ({
          target: c.target,
          value: BigInt(c.valueWei),
          data: c.data,
        }));
        const exec = await executeAtomicRotation({
          calls,
          actionTitle: `Alcor: ${plan.summary}`,
          actionDetail: `Executed ${calls.length} Sepolia-simulated call(s) & rotated to Vault #${curSession.vaultIndex + 1}`,
          excludeNftIds: act.excludeNftIds,
          extraSweepTokens: act.extraSweepTokens,
        });
        pushFeed({
          level: "success",
          agentName: "Alcor",
          title: plan.summary,
          detail: `Executed ${calls.length} ABI-verified call(s) atomically & rotated to Vault #${exec.toIndex}.`,
          txHash: exec.txHash,
        });
        return {
          txHash: exec.txHash,
          blockNumber: exec.blockNumber,
          gasUsed: exec.gasUsed,
          title: plan.summary,
          detail: `Executed ${calls.length} verified call(s) + swept all remaining coins/NFTs/ETH & ENSv2 to Vault #${exec.toIndex}.`,
          rotatedFromIndex: exec.fromIndex,
          rotatedToIndex: exec.toIndex,
        };
      }

      throw new Error(`Unsupported agent action kind: ${String((act as { kind?: string }).kind)}`);
    },
    [
      coins,
      executeAtomicRotation,
      exposedBurnedVaults,
      fullEnsName,
      pushFeed,
      runRescueSweep,
    ]
  );

  const handleSimulateMistake = async () => {
    const burned0 = vaultChain.find((v) => v.index === 0);
    if (!burned0 || session.vaultIndex === 0) return;
    setSimulatingMistake(true);
    flashPet("alert", "⚠️ Demo: Dropping 0.005 ETH onto burned Vault #0…", 0);
    pushFeed({
      level: "alert",
      agentName: "Demo Trigger",
      title: "Sending 0.005 ETH to burned Vault #0…",
      detail: `Simulating a mistaken deposit to exposed address ${burned0.address.slice(0, 8)}….`,
    });
    try {
      const res = await fetch("/api/faucet", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ recipient: burned0.address, amountEth: "0.005" }),
      });
      const data = (await res.json()) as { txHash?: string; error?: string };
      if (!res.ok) throw new Error(data.error || "Faucet deposit failed");
      pushFeed({
        level: "alert",
        agentName: "Rescue Sentinel",
        title: "0.005 ETH landed on EXPOSED Vault #0!",
        detail: policy.autoRescueSentinel
          ? "Autonomous Rescue Sentinel armed — initiating EIP-7702 rescue sweep…"
          : "Sentinel paused — click Rescue manually.",
        txHash: data.txHash,
      });
      await refreshState(false);
      setTimeout(() => refreshState(true), 2500);
    } catch (err) {
      pushFeed({
        level: "alert",
        agentName: "Demo Trigger",
        title: "Simulation failed",
        detail: err instanceof Error ? err.message : "Error",
      });
      flashPet("idle", "Demo deposit failed.");
    } finally {
      setSimulatingMistake(false);
    }
  };

  const handleA2APay = async (ensName: string, targetAddress: Address) => {
    const ethCoin = coins.find((c) => c.token.isNative);
    if (!ethCoin) throw new Error("ETH balance unavailable");
    const calls = buildSendCalls({
      token: ethCoin.token,
      recipient: targetAddress,
      amount: parseEther("0.002"),
    });
    const exec = await executeAtomicRotation({
      calls,
      actionTitle: `A2A Pay: 0.002 ETH → ${ensName}`,
      actionDetail: `Verified ENSv2 nonce-0 vault (${targetAddress.slice(0, 8)}…) & rotated sender`,
    });
    pushFeed({
      level: "success",
      agentName: "A2A Settlement",
      title: `Paid 0.002 ETH → ${ensName}`,
      detail: `Verified quantum-safe vault via ENSv2 and rotated sender atomically.`,
      txHash: exec.txHash,
    });
  };

  const handleManualRotate = async () => {
    setRotatingNow(true);
    setToast(null);
    try {
      await executeAtomicRotation({
        calls: [],
        actionTitle: "Manual Quantum Shield Rotation",
        actionDetail: `Swept all ETH, ERC-20 coins & ${positions.length} Uniswap LP NFT(s) to Vault #${session.vaultIndex + 1}`,
      });
    } catch (err) {
      setToast({
        type: "error",
        title: "Rotation Failed",
        detail: err instanceof Error ? err.message : "Could not rotate vault",
      });
    } finally {
      setRotatingNow(false);
    }
  };

  const handleAddCustomToken = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddTokenErr(null);
    const addr = customTokenInput.trim();
    if (!isAddress(addr)) {
      setAddTokenErr("Enter a valid Sepolia ERC-20 contract address.");
      return;
    }
    try {
      setAddingToken(true);
      const meta = await loadCustomTokenMetadata(addr as Address);
      setCustomTokens((prev) =>
        prev.some((t) => t.address.toLowerCase() === meta.address.toLowerCase())
          ? prev
          : [...prev, meta]
      );
      setCustomTokenInput("");
    } catch {
      setAddTokenErr("Could not read ERC-20 metadata at that address.");
    } finally {
      setAddingToken(false);
    }
  };

  const displayedCoins = useMemo(
    () => (showZeroBalances ? coins : coins.filter((c) => c.balance > 0n || c.token.isNative)),
    [coins, showZeroBalances]
  );

  return (
    <div className="min-h-screen pb-28">
      {/* Classic Broadsheet Masthead Top Bar */}
      <header className="sticky top-0 z-30 bg-[#F4EFE6]/95 backdrop-blur-md masthead-border">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          {/* Brand + Permanent ENS */}
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMainView("wallet")}
              className="flex items-center gap-2.5 shrink-0"
            >
              <ZettaMark size={32} />
              <span className="font-display text-2xl font-black tracking-tight text-[#141619]">
                ZETTA
              </span>
            </button>

            {fullEnsName && (
              <button
                onClick={() => {
                  navigator.clipboard.writeText(fullEnsName);
                  setCopiedEns(true);
                  setTimeout(() => setCopiedEns(false), 1600);
                }}
                className="hidden sm:flex items-center gap-2 px-3 py-1.5 rounded bg-[#FFFCF6] hover:bg-[#EBE4D6] border border-[#141619]/30 text-xs font-mono font-semibold text-[#141619] transition truncate"
                title="Copy your permanent ENSv2 name"
              >
                <span className="w-2 h-2 rounded-full bg-[#1D4E89] shrink-0" />
                <span className="truncate">{fullEnsName}</span>
                {copiedEns ? (
                  <Check className="w-3.5 h-3.5 text-[#1D4E89] shrink-0" />
                ) : (
                  <Copy className="w-3.5 h-3.5 text-[#5A564E] shrink-0" />
                )}
              </button>
            )}
          </div>

          {/* Center 2-Tab Navigation: Wallet (+ Sidebar) | Active Agents */}
          <nav className="inline-flex p-1 rounded-md bg-[#EBE4D6] border border-[#C5BCAB]">
            <button
              onClick={() => setMainView("wallet")}
              className={`px-4 py-1.5 rounded text-sm font-bold transition flex items-center gap-2 ${
                mainView === "wallet"
                  ? "bg-[#141619] text-[#F4EFE6]"
                  : "text-[#5A564E] hover:text-[#141619]"
              }`}
            >
              <Wallet className={`w-4 h-4 ${mainView === "wallet" ? "text-[#E5C17B]" : ""}`} />
              <span>Wallet</span>
            </button>
            <button
              onClick={() => setMainView("agents")}
              className={`px-4 py-1.5 rounded text-sm font-bold transition flex items-center gap-2 ${
                mainView === "agents"
                  ? "bg-[#141619] text-[#F4EFE6]"
                  : "text-[#5A564E] hover:text-[#141619]"
              }`}
            >
              <Activity className={`w-4 h-4 ${mainView === "agents" ? "text-[#E5C17B]" : ""}`} />
              <span>Active Agents</span>
              <span
                className={`px-1.5 py-0.5 rounded text-xs font-mono leading-none ${
                  mainView === "agents"
                    ? "bg-[#E5C17B]/20 text-[#E5C17B]"
                    : "bg-[#141619]/10 text-[#141619]"
                }`}
              >
                {activeAgentsCount}
              </span>
            </button>
          </nav>

          {/* Right Controls */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => setShowSeedModal(true)}
              className="p-2 rounded bg-[#FFFCF6] hover:bg-[#EBE4D6] border border-[#C5BCAB] text-[#2E3238] hover:text-[#141619] transition"
              title="Backup Seed Phrase"
            >
              <KeyRound className="w-4 h-4" />
            </button>
            <button
              onClick={onSignOut}
              className="p-2 rounded bg-[#FFFCF6] hover:bg-[#F9ECEC] border border-[#C5BCAB] hover:border-[#8F1D1D]/50 text-[#2E3238] hover:text-[#8F1D1D] transition"
              title="Lock / Switch Wallet"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 pt-7 space-y-6">
        {/* Confirmation Toast */}
        {toast && (
          <div
            className={`p-4 rounded-lg border flex items-start justify-between gap-4 ${
              toast.type === "success"
                ? "bg-[#E8F0FA] border-[#1D4E89]/45 text-[#141619]"
                : "bg-[#F9ECEC] border-[#8F1D1D]/45 text-[#8F1D1D]"
            }`}
          >
            <div className="space-y-1">
              <div className="text-sm font-bold flex items-center gap-2">
                <ShieldCheck
                  className={`w-4 h-4 shrink-0 ${
                    toast.type === "success" ? "text-[#1D4E89]" : "text-[#8F1D1D]"
                  }`}
                />
                {toast.title}
              </div>
              <div className="text-xs text-[#2E3238]">{toast.detail}</div>
              {toast.txHash && (
                <a
                  href={`${ETHERSCAN_SEPOLIA}/tx/${toast.txHash}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-mono font-semibold text-[#8F1D1D] hover:underline pt-0.5"
                >
                  View 1-Tx EIP-7702 Proof on Etherscan <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
            </div>
            <button
              onClick={() => setToast(null)}
              className="p-1 text-[#5A564E] hover:text-[#141619]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* VIEW 1: WALLET + LIVE QUANTUM SHIELD SIDEBAR */}
        {mainView === "wallet" && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* LEFT COLUMN (7/12): Clean Editorial Wallet */}
            <div className="lg:col-span-7 space-y-6">
              {/* Hero Balance Card */}
              <section className="zetta-card rounded-lg p-6 sm:p-7 space-y-6">
                <div className="flex items-start justify-between gap-4 pb-5 border-b border-[#D9D0BE]">
                  <div>
                    <div className="flex items-center gap-2 text-xs font-mono font-semibold uppercase tracking-[0.12em] text-[#5A564E] mb-1.5">
                      <span>Vault Ledger Balance</span>
                      <span className="px-2 py-0.5 rounded bg-[#EBE4D6] border border-[#C5BCAB] text-[#141619]">
                        Sepolia
                      </span>
                    </div>
                    <div className="font-display text-4xl sm:text-5xl font-black tracking-tight text-[#141619] tabular-nums">
                      {loading ? (
                        <span className="text-[#8A8377]">—</span>
                      ) : (
                        `$${totalUsdValue.toLocaleString("en-US", {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}`
                      )}
                    </div>
                  </div>

                  <button
                    onClick={() => refreshState(false)}
                    disabled={refreshing}
                    className="p-2.5 rounded bg-[#EBE4D6] hover:bg-[#DFD5C2] border border-[#C5BCAB] text-[#2E3238] hover:text-[#141619] transition"
                    title="Refresh balances & Uniswap positions"
                  >
                    <RefreshCw className={`w-4 h-4 ${refreshing ? "animate-spin" : ""}`} />
                  </button>
                </div>

                {/* 4 Tactile Primary Actions */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <button
                    onClick={() => setModal("send")}
                    className="flex items-center justify-center gap-2 py-3 px-4 rounded-md bg-[#141619] hover:bg-[#2E3238] text-[#F4EFE6] font-bold text-sm transition"
                  >
                    <ArrowUpRight className="w-4 h-4 text-[#E5C17B]" />
                    Send
                  </button>
                  <button
                    onClick={() => setModal("receive")}
                    className="flex items-center justify-center gap-2 py-3 px-4 rounded-md bg-[#F4EFE6] hover:bg-[#EBE4D6] border border-[#141619]/35 text-[#141619] font-bold text-sm transition"
                  >
                    <Download className="w-4 h-4 text-[#1D4E89]" />
                    Receive
                  </button>
                  <button
                    onClick={() => setModal("swap")}
                    className="flex items-center justify-center gap-2 py-3 px-4 rounded-md bg-[#F4EFE6] hover:bg-[#EBE4D6] border border-[#141619]/35 text-[#141619] font-bold text-sm transition"
                  >
                    <Repeat className="w-4 h-4 text-[#9A6B19]" />
                    Swap
                  </button>
                  <button
                    onClick={() => setModal("mint")}
                    className="flex items-center justify-center gap-2 py-3 px-4 rounded-md bg-[#F4EFE6] hover:bg-[#EBE4D6] border border-[#141619]/35 text-[#141619] font-bold text-sm transition"
                  >
                    <Droplets className="w-4 h-4 text-[#1D4E89]" />
                    Add LP
                  </button>
                </div>

                <div className="pt-4 border-t border-[#D9D0BE] flex flex-wrap items-center justify-between gap-3">
                  <span className="text-xs text-[#5A564E] italic">
                    Every outgoing tx rotates all coins, LP NFTs &amp; ENS to a fresh hidden key.
                  </span>
                  <button
                    onClick={handleManualRotate}
                    disabled={rotatingNow}
                    className="px-3.5 py-1.5 rounded bg-[#EBE4D6] hover:bg-[#141619] hover:text-[#F4EFE6] border border-[#141619]/30 text-xs font-bold text-[#141619] flex items-center gap-1.5 transition disabled:opacity-50"
                  >
                    {rotatingNow ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5 text-[#9A6B19]" />
                    )}
                    {rotatingNow ? "Rotating…" : "Rotate Now"}
                  </button>
                </div>
              </section>

              {/* Coins & Uniswap Positions Card */}
              <section className="zetta-card rounded-lg p-6 sm:p-7">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-4 mb-5 border-b border-[#D9D0BE]">
                  <div className="inline-flex p-1 rounded-md bg-[#EBE4D6] border border-[#C5BCAB]">
                    <button
                      onClick={() => setPortfolioTab("coins")}
                      className={`px-4 py-1.5 rounded text-sm font-bold transition flex items-center gap-2 ${
                        portfolioTab === "coins"
                          ? "bg-[#141619] text-[#F4EFE6]"
                          : "text-[#5A564E] hover:text-[#141619]"
                      }`}
                    >
                      <Coins className={`w-4 h-4 ${portfolioTab === "coins" ? "text-[#E5C17B]" : "text-[#9A6B19]"}`} />
                      Coins ({coins.filter((c) => c.balance > 0n).length})
                    </button>
                    <button
                      onClick={() => setPortfolioTab("positions")}
                      className={`px-4 py-1.5 rounded text-sm font-bold transition flex items-center gap-2 ${
                        portfolioTab === "positions"
                          ? "bg-[#141619] text-[#F4EFE6]"
                          : "text-[#5A564E] hover:text-[#141619]"
                      }`}
                    >
                      <Layers className={`w-4 h-4 ${portfolioTab === "positions" ? "text-[#E5C17B]" : "text-[#1D4E89]"}`} />
                      Uniswap Positions ({positions.length})
                    </button>
                  </div>

                  {portfolioTab === "coins" && (
                    <label className="flex items-center gap-2 text-xs font-semibold text-[#5A564E] cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={showZeroBalances}
                        onChange={(e) => setShowZeroBalances(e.target.checked)}
                        className="w-4 h-4 accent-[#141619]"
                      />
                      Show all Uniswap coins
                    </label>
                  )}
                </div>

                {portfolioTab === "coins" ? (
                  <div className="space-y-2.5">
                    {loading ? (
                      <div className="py-10 text-center text-sm text-[#5A564E] flex items-center justify-center gap-2">
                        <Loader2 className="w-4 h-4 animate-spin text-[#9A6B19]" /> Loading balances…
                      </div>
                    ) : (
                      displayedCoins.map((c) => {
                        const numBal = Number(c.formatted);
                        const displayBal =
                          numBal === 0
                            ? "0"
                            : numBal < 0.0001
                              ? numBal.toExponential(2)
                              : numBal.toLocaleString("en-US", { maximumFractionDigits: 5 });
                        return (
                          <div
                            key={c.token.address}
                            className="flex items-center justify-between p-4 rounded-md bg-[#F4EFE6] hover:bg-[#EBE4D6] border border-[#D9D0BE] transition"
                          >
                            <div className="flex items-center gap-3.5">
                              <div
                                className="w-10 h-10 rounded-full flex items-center justify-center font-mono font-bold text-xs text-[#FFFCF6] border border-[#141619]/25 shrink-0"
                                style={{
                                  background: `linear-gradient(135deg, ${c.token.color}, #141619)`,
                                }}
                              >
                                {c.token.symbol.slice(0, 4)}
                              </div>
                              <div>
                                <div className="text-sm font-bold text-[#141619]">
                                  {c.token.name}
                                </div>
                                <div className="text-xs text-[#5A564E] font-mono mt-0.5">
                                  {c.token.symbol}
                                  {c.usdPrice > 0
                                    ? ` · $${c.usdPrice.toLocaleString("en-US", { maximumFractionDigits: 2 })}`
                                    : ""}
                                </div>
                              </div>
                            </div>

                            <div className="text-right">
                              <div
                                className={`text-sm font-bold font-mono ${
                                  c.balance > 0n ? "text-[#141619]" : "text-[#8A8377]"
                                }`}
                              >
                                {displayBal} {c.token.symbol}
                              </div>
                              <div className="text-xs text-[#5A564E] font-mono mt-0.5">
                                $
                                {c.usdValue.toLocaleString("en-US", {
                                  minimumFractionDigits: 2,
                                  maximumFractionDigits: 2,
                                })}
                              </div>
                            </div>
                          </div>
                        );
                      })
                    )}

                    <form onSubmit={handleAddCustomToken} className="pt-3 flex gap-2">
                      <input
                        type="text"
                        value={customTokenInput}
                        onChange={(e) => setCustomTokenInput(e.target.value)}
                        placeholder="Add custom Sepolia ERC-20 address (0x…)"
                        className="flex-1 rounded-md bg-[#F4EFE6] border border-[#C5BCAB] focus:border-[#141619] focus:bg-[#FFFCF6] outline-none px-4 py-2.5 text-sm font-mono text-[#141619] placeholder:text-[#8A8377]"
                      />
                      <button
                        type="submit"
                        disabled={addingToken || !customTokenInput.trim()}
                        className="px-4 py-2.5 rounded-md bg-[#EBE4D6] hover:bg-[#141619] hover:text-[#F4EFE6] border border-[#141619]/30 text-sm font-bold text-[#141619] flex items-center gap-1.5 disabled:opacity-40 transition"
                      >
                        {addingToken ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Plus className="w-4 h-4" />
                        )}
                        Add
                      </button>
                    </form>
                    {addTokenErr && <div className="text-xs text-[#8F1D1D] font-medium px-1">{addTokenErr}</div>}
                  </div>
                ) : (
                  <div className="space-y-3">
                    {loading ? (
                      <div className="py-10 text-center text-sm text-[#5A564E] flex items-center justify-center gap-2">
                        <Loader2 className="w-4 h-4 animate-spin text-[#1D4E89]" /> Scanning Uniswap
                        V3 positions…
                      </div>
                    ) : positions.length === 0 ? (
                      <div className="p-8 rounded-md bg-[#F4EFE6] border border-dashed border-[#B5AB98] text-center space-y-3">
                        <div className="w-12 h-12 mx-auto rounded-full bg-[#E8F0FA] border border-[#1D4E89]/30 flex items-center justify-center">
                          <Droplets className="w-6 h-6 text-[#1D4E89]" />
                        </div>
                        <div>
                          <div className="font-display text-lg font-bold text-[#141619]">
                            No Uniswap V3 LP positions yet
                          </div>
                          <p className="text-sm text-[#5A564E] max-w-md mx-auto mt-1">
                            Mint a live Sepolia Uniswap V3 LP NFT in one click — it auto-migrates
                            on every future wallet or agent transaction.
                          </p>
                        </div>
                        <button
                          onClick={() => setModal("mint")}
                          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-md bg-[#141619] hover:bg-[#2E3238] text-[#F4EFE6] font-bold text-sm transition"
                        >
                          <Sparkles className="w-4 h-4 text-[#E5C17B]" />
                          Add Uniswap V3 Liquidity
                        </button>
                      </div>
                    ) : (
                      positions.map((pos) => (
                        <div
                          key={pos.tokenId.toString()}
                          className="p-5 rounded-md bg-[#F4EFE6] border border-[#C5BCAB] space-y-3.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2.5">
                              <span className="font-display text-lg font-bold text-[#141619]">
                                {pos.token0Symbol} / {pos.token1Symbol}
                              </span>
                              <span className="text-xs font-mono font-semibold px-2.5 py-0.5 rounded bg-[#EBE4D6] border border-[#C5BCAB] text-[#141619]">
                                {(pos.fee / 10000).toFixed(2)}%
                              </span>
                              <span
                                className={`text-xs font-semibold px-2.5 py-0.5 rounded ${
                                  pos.inRange
                                    ? "bg-[#E8F0FA] text-[#1D4E89] border border-[#1D4E89]/30"
                                    : "bg-[#F9ECEC] text-[#8F1D1D] border border-[#8F1D1D]/30"
                                }`}
                              >
                                {pos.inRange ? "● In Range" : "● Out of Range"}
                              </span>
                            </div>

                            <a
                              href={`${ETHERSCAN_SEPOLIA}/nft/${UNISWAP_SEPOLIA.positionManager}/${pos.tokenId.toString()}`}
                              target="_blank"
                              rel="noreferrer"
                              className="text-xs font-mono font-semibold text-[#8F1D1D] hover:underline flex items-center gap-1"
                            >
                              NFT #{pos.tokenId.toString()} <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                            <div className="p-3 rounded bg-[#FFFCF6] border border-[#D9D0BE]">
                              <div className="text-[#5A564E] mb-0.5">Tick Range</div>
                              <div className="font-mono text-[#141619] font-semibold">
                                {pos.tickLower} ↔ {pos.tickUpper}
                              </div>
                            </div>
                            <div className="p-3 rounded bg-[#FFFCF6] border border-[#D9D0BE]">
                              <div className="text-[#5A564E] mb-0.5">Liquidity</div>
                              <div className="font-mono text-[#141619] font-semibold truncate">
                                {pos.liquidity.toString()}
                              </div>
                            </div>
                            <div className="p-3 rounded bg-[#FFFCF6] border border-[#D9D0BE]">
                              <div className="text-[#5A564E] mb-0.5">Quantum Protection</div>
                              <div className="font-bold text-[#1D4E89]">Auto-Migrates ✓</div>
                            </div>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </section>
            </div>

            {/* RIGHT COLUMN (5/12): LIVE QUANTUM SHIELD SIDEBAR */}
            <aside className="lg:col-span-5">
              <QuantumXRayPanel
                fullEnsName={fullEnsName}
                ensResolvedAddress={ensResolvedAddr}
                ensVaultIndexText={ensVaultIndexText}
                activeVaultIndex={session.vaultIndex}
                activeVaultAddress={activeVaultAddress}
                nextVaultAddress={nextVaultAddress}
                vaultChain={vaultChain}
                rotationLogs={session.rotationLogs}
              />
            </aside>
          </div>
        )}

        {/* VIEW 2: ACTIVE AGENTS MONITOR & CONTROL ROOM */}
        {mainView === "agents" && (
          <AgentCompanionPanel
            ensLabel={session.ensLabel}
            fullEnsName={fullEnsName}
            activeVaultIndex={session.vaultIndex}
            policy={policy}
            onUpdatePolicy={setPolicy}
            dcaState={dcaState}
            onToggleDca={() =>
              setDcaState((d) => ({
                ...d,
                enabled: !d.enabled,
                countdownSeconds: d.intervalSeconds,
              }))
            }
            onChangeDcaTarget={(sym) => setDcaState((d) => ({ ...d, targetSymbol: sym }))}
            onRunDcaNow={runDcaStep}
            positions={positions}
            vaultChain={vaultChain}
            rescuesCompleted={rescuesCompleted}
            rescuingIndex={rescuingIndex}
            simulatingMistake={simulatingMistake}
            onSimulateMistake={handleSimulateMistake}
            onManualRescue={async (v) => {
              await runRescueSweep(v, false);
            }}
            feed={feed}
            onA2APay={handleA2APay}
            onOpenAlcorChat={() => setPetOpen(true)}
          />
        )}
      </main>

      {/* FLOATING ALCOR PET COMPANION AGENT (Always clickable in bottom-right!) */}
      <ZettaPetAgent
        open={petOpen}
        onToggleOpen={setPetOpen}
        mood={petMood}
        statusBubble={petBubble}
        activeAgentsCount={activeAgentsCount}
        policy={policy}
        context={{
          ensName: fullEnsName,
          activeVault: activeVaultAddress,
          nextVault: nextVaultAddress,
          activeVaultIndex: session.vaultIndex,
          ethBalance: ethBalanceNum,
          positionsCount: positions.length,
          positionIds: positions.map((p) => p.tokenId.toString()),
          exposedBurnedCount: exposedBurnedVaults.length,
        }}
        onExecutePlan={executeAgentPlan}
        onOpenMonitor={() => setMainView("agents")}
      />

      {/* Modals */}
      {modal === "send" && (
        <SendModal
          coins={coins}
          fullEnsName={fullEnsName}
          currentVaultIndex={session.vaultIndex}
          nextVaultAddress={nextVaultAddress}
          onClose={() => setModal(null)}
          onExecute={async (p) => {
            await executeAtomicRotation(p);
          }}
        />
      )}
      {modal === "receive" && (
        <ReceiveModal
          fullEnsName={fullEnsName}
          activeVaultAddress={activeVaultAddress}
          activeVaultIndex={session.vaultIndex}
          onClose={() => setModal(null)}
          onRefresh={() => refreshState(false)}
        />
      )}
      {modal === "swap" && (
        <SwapModal
          coins={coins}
          fullEnsName={fullEnsName}
          currentVaultIndex={session.vaultIndex}
          nextVaultAddress={nextVaultAddress}
          onClose={() => setModal(null)}
          onExecute={async (p) => {
            await executeAtomicRotation(p);
          }}
        />
      )}
      {modal === "mint" && (
        <MintPositionModal
          ethBalance={ethBalance}
          fullEnsName={fullEnsName}
          currentVaultAddress={activeVaultAddress}
          currentVaultIndex={session.vaultIndex}
          nextVaultAddress={nextVaultAddress}
          onClose={() => setModal(null)}
          onExecute={async (p) => {
            await executeAtomicRotation(p);
          }}
        />
      )}

      {/* Seed Backup Modal */}
      {showSeedModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#141619]/65 backdrop-blur-sm p-4">
          <div className="w-full max-w-md zetta-card rounded-lg border-[#141619] p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-[#D9D0BE]">
              <h3 className="font-display text-xl font-bold text-[#141619] flex items-center gap-2">
                <KeyRound className="w-5 h-5 text-[#9A6B19]" />
                Recovery Seed Phrase
              </h3>
              <button
                onClick={() => setShowSeedModal(false)}
                className="p-1.5 rounded text-[#5A564E] hover:text-[#141619]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-sm text-[#5A564E] leading-relaxed">
              This 12-word seed phrase derives all past burned vaults and every future hidden vault
              (<span className="font-mono font-semibold text-[#141619]">m/44&apos;/60&apos;/0&apos;/0/i</span>).
            </p>
            <div className="p-4 rounded-md bg-[#EBE4D6] border border-[#C5BCAB] font-mono text-sm font-semibold text-[#141619] leading-relaxed select-all">
              {session.mnemonic}
            </div>
            <button
              onClick={() => {
                navigator.clipboard.writeText(session.mnemonic);
                setShowSeedModal(false);
              }}
              className="w-full py-3 rounded-md bg-[#141619] hover:bg-[#2E3238] text-[#F4EFE6] font-bold text-sm transition"
            >
              Copy Seed Phrase &amp; Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
