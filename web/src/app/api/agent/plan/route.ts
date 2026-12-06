import { NextResponse } from "next/server";
import {
  DEFAULT_AGENT_POLICY,
  enforceAgentPolicy,
  planDeterministicAgentIntent,
  type AgentPolicy,
  type PlannedToolAction,
} from "@/lib/agentCore";
import { loadServerEnv } from "@/lib/serverWallet";

interface PlanRequest {
  prompt?: string;
  ethBalance?: number;
  policy?: Partial<AgentPolicy>;
}

interface LlmStructuredOutput {
  summary: string;
  reasoning: string[];
  estimatedEthSpend: number;
  action: PlannedToolAction;
}

const SYSTEM_PROMPT = `You are Zetta Companion, a post-quantum DeFi agentic planner on Ethereum Sepolia.
Parse the user's request into ONE JSON object with exact keys:
{
  "summary": "short 1-line summary",
  "reasoning": ["step 1", "step 2", "step 3"],
  "estimatedEthSpend": 0.005,
  "action":
    | { "kind": "swap", "tokenInSymbol": "ETH|WETH|USDC|UNI|LINK|DAI|USDT|AAVE", "tokenOutSymbol": "...", "amountIn": "0.005" }
    | { "kind": "mint_lp", "pairSymbol": "UNI|LINK|USDC|DAI", "fee": 3000|500, "ethAmount": "0.01" }
    | { "kind": "send", "tokenSymbol": "ETH|UNI|USDC|...", "recipient": "name.zetta.eth or 0x...", "amount": "0.002" }
    | { "kind": "audit_and_rescue" }
    | { "kind": "rotate_shield" }
}
Return ONLY valid raw JSON with no markdown fences.`;

async function tryGeminiPlan(prompt: string, ethBalance: number): Promise<LlmStructuredOutput | null> {
  const apiKey = loadServerEnv("GEMINI_API_KEY");
  if (!apiKey) return null;
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [
            {
              role: "user",
              parts: [
                {
                  text: `${SYSTEM_PROMPT}\nCurrent veiled vault ETH balance: ${ethBalance.toFixed(5)} ETH.\nUser request: ${prompt}`,
                },
              ],
            },
          ],
          generationConfig: { responseMimeType: "application/json", temperature: 0.1 },
        }),
      }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const raw = data.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!raw) return null;
    return JSON.parse(raw) as LlmStructuredOutput;
  } catch {
    return null;
  }
}

async function tryOpenAiPlan(prompt: string, ethBalance: number): Promise<LlmStructuredOutput | null> {
  const apiKey = loadServerEnv("OPENAI_API_KEY");
  if (!apiKey) return null;
  try {
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "gpt-4o-mini",
        response_format: { type: "json_object" },
        temperature: 0.1,
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          {
            role: "user",
            content: `Current veiled vault ETH balance: ${ethBalance.toFixed(5)} ETH.\nUser request: ${prompt}`,
          },
        ],
      }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const raw = data.choices?.[0]?.message?.content;
    if (!raw) return null;
    return JSON.parse(raw) as LlmStructuredOutput;
  } catch {
    return null;
  }
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as PlanRequest;
    const prompt = body.prompt?.trim();
    if (!prompt) {
      return NextResponse.json({ error: "Prompt is required." }, { status: 400 });
    }

    const ethBalance = Number(body.ethBalance ?? 0);
    const policy: AgentPolicy = {
      ...DEFAULT_AGENT_POLICY,
      ...(body.policy ?? {}),
      mandatoryPostQuantumRotation: true,
    };

    // 1. Optional Gemini 2.5 Flash LLM planner when GEMINI_API_KEY is configured
    const gemini = await tryGeminiPlan(prompt, ethBalance);
    if (gemini?.action?.kind) {
      return NextResponse.json(
        enforceAgentPolicy(
          {
            engine: "gemini-3.5-flash-lite",
            summary: gemini.summary,
            reasoning: Array.isArray(gemini.reasoning) ? gemini.reasoning : [],
            action: gemini.action,
            estimatedEthSpend: Number(gemini.estimatedEthSpend ?? 0),
          },
          policy,
          ethBalance
        )
      );
    }

    // 2. Optional OpenAI planner when OPENAI_API_KEY is configured
    const openai = await tryOpenAiPlan(prompt, ethBalance);
    if (openai?.action?.kind) {
      return NextResponse.json(
        enforceAgentPolicy(
          {
            engine: "openai-gpt-4o-mini",
            summary: openai.summary,
            reasoning: Array.isArray(openai.reasoning) ? openai.reasoning : [],
            action: openai.action,
            estimatedEthSpend: Number(openai.estimatedEthSpend ?? 0),
          },
          policy,
          ethBalance
        )
      );
    }

    // 3. Rock-solid deterministic tool planner fallback (zero API key needed, never fails live!)
    const plan = planDeterministicAgentIntent(prompt, ethBalance, policy);
    return NextResponse.json(plan);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to plan agent intent";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
