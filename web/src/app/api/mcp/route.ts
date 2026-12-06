import { NextResponse } from "next/server";
import { formatEther, formatUnits, isAddress, parseUnits, type Address } from "viem";
import { FAMOUS_UNISWAP_TOKENS, SEPOLIA_CHAIN_ID, ZETTA_CONTRACTS } from "@/lib/config";
import { discoverCoins, discoverUniswapPositions } from "@/lib/discovery";
import { resolveEnsViaUniversalResolver } from "@/lib/ens";
import { createSepoliaClient } from "@/lib/hdWallet";
import { getUniswapV3Quote } from "@/lib/uniswap";

const MCP_TOOLS = [
  {
    name: "resolve_zetta_agent",
    description:
      "Resolves a Sepolia ENSv2 name (e.g. demoagent.zetta.eth) through UniversalResolver and returns its live quantum-shield attestation (nonce === 0, code === 0x, pq.vaultIndex).",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", description: "ENS name such as alcor.zetta.eth" },
      },
      required: ["name"],
    },
  },
  {
    name: "get_agent_portfolio",
    description:
      "Discovers all Uniswap Sepolia ERC-20 coin balances and Uniswap V3 LP NFT positions owned by a Zetta ENSv2 agent.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", description: "ENS name such as demoagent.zetta.eth" },
      },
      required: ["name"],
    },
  },
  {
    name: "quote_uniswap_swap",
    description:
      "Quotes a live Sepolia Uniswap V3 swap across 0.05%, 0.30%, and 1.00% fee tiers.",
    inputSchema: {
      type: "object",
      properties: {
        tokenIn: { type: "string", description: "Symbol like ETH, WETH, UNI, USDC, LINK" },
        tokenOut: { type: "string", description: "Symbol like UNI, USDC, LINK, DAI, ETH" },
        amountIn: { type: "string", description: "Human-readable amount e.g. 0.005" },
      },
      required: ["tokenIn", "tokenOut", "amountIn"],
    },
  },
  {
    name: "check_quantum_exposure",
    description:
      "Audits any Ethereum Sepolia address for post-quantum ECDSA public key exposure (checks on-chain nonce, EIP-7702 code, and ETH balance).",
    inputSchema: {
      type: "object",
      properties: {
        address: { type: "string", description: "0x Ethereum address" },
      },
      required: ["address"],
    },
  },
];

interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: {
    name?: string;
    arguments?: Record<string, string>;
  };
}

export async function GET() {
  return NextResponse.json({
    protocol: "model-context-protocol",
    transport: "http-json-rpc-2.0",
    server: { name: "zetta-mcp-server", version: "1.0.0", chainId: SEPOLIA_CHAIN_ID },
    tools: MCP_TOOLS,
  });
}

export async function POST(req: Request) {
  let id: string | number | null = null;
  try {
    const body = (await req.json()) as JsonRpcRequest;
    id = body.id ?? null;

    if (body.method === "initialize") {
      return NextResponse.json({
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: "2024-11-05",
          serverInfo: { name: "zetta-mcp-server", version: "1.0.0" },
          capabilities: { tools: {} },
        },
      });
    }

    if (body.method === "tools/list") {
      return NextResponse.json({
        jsonrpc: "2.0",
        id,
        result: { tools: MCP_TOOLS },
      });
    }

    if (body.method === "tools/call") {
      const toolName = body.params?.name;
      const args = body.params?.arguments ?? {};
      const client = createSepoliaClient();

      if (toolName === "resolve_zetta_agent") {
        const ensName = (args.name ?? "").trim();
        const resolved = await resolveEnsViaUniversalResolver(ensName);
        if (!resolved.address) {
          return NextResponse.json({
            jsonrpc: "2.0",
            id,
            result: {
              isError: true,
              content: [{ type: "text", text: `ENS name ${ensName} not found on Sepolia.` }],
            },
          });
        }
        const [nonce, code, balance] = await Promise.all([
          client.getTransactionCount({ address: resolved.address }),
          client.getCode({ address: resolved.address }),
          client.getBalance({ address: resolved.address }),
        ]);
        const exposed = nonce > 0 || Boolean(code && code !== "0x");
        const payload = {
          ensName,
          resolvedAddress: resolved.address,
          resolver: resolved.resolver,
          vaultIndex: resolved.vaultIndexText ?? "0",
          onChainNonce: nonce,
          ethBalance: formatEther(balance),
          quantumShielded: !exposed,
          burnSweeper: ZETTA_CONTRACTS.burnSweeper,
        };
        return NextResponse.json({
          jsonrpc: "2.0",
          id,
          result: { content: [{ type: "text", text: JSON.stringify(payload, null, 2) }] },
        });
      }

      if (toolName === "get_agent_portfolio") {
        const ensName = (args.name ?? "").trim();
        const resolved = await resolveEnsViaUniversalResolver(ensName);
        if (!resolved.address) {
          return NextResponse.json({
            jsonrpc: "2.0",
            id,
            result: {
              isError: true,
              content: [{ type: "text", text: `ENS name ${ensName} not found on Sepolia.` }],
            },
          });
        }
        const [coins, positions] = await Promise.all([
          discoverCoins(resolved.address),
          discoverUniswapPositions(resolved.address),
        ]);
        const payload = {
          ensName,
          vault: resolved.address,
          coins: coins
            .filter((c) => c.balance > 0n)
            .map((c) => ({ symbol: c.token.symbol, balance: c.formatted, usdValue: c.usdValue })),
          uniswapV3Positions: positions.map((p) => ({
            tokenId: p.tokenId.toString(),
            pair: `${p.token0Symbol}/${p.token1Symbol}`,
            fee: `${(p.fee / 10000).toFixed(2)}%`,
            inRange: p.inRange,
            liquidity: p.liquidity.toString(),
          })),
        };
        return NextResponse.json({
          jsonrpc: "2.0",
          id,
          result: { content: [{ type: "text", text: JSON.stringify(payload, null, 2) }] },
        });
      }

      if (toolName === "quote_uniswap_swap") {
        const tIn = FAMOUS_UNISWAP_TOKENS.find(
          (t) => t.symbol.toUpperCase() === (args.tokenIn ?? "ETH").toUpperCase()
        );
        const tOut = FAMOUS_UNISWAP_TOKENS.find(
          (t) => t.symbol.toUpperCase() === (args.tokenOut ?? "UNI").toUpperCase()
        );
        if (!tIn || !tOut) {
          return NextResponse.json({
            jsonrpc: "2.0",
            id,
            result: {
              isError: true,
              content: [{ type: "text", text: "Unsupported token symbol." }],
            },
          });
        }
        const amountIn = parseUnits(args.amountIn ?? "0.005", tIn.decimals);
        const quote = await getUniswapV3Quote(tIn, tOut, amountIn);
        const payload = quote
          ? {
              tokenIn: tIn.symbol,
              tokenOut: tOut.symbol,
              amountIn: args.amountIn,
              amountOut: formatUnits(quote.amountOut, tOut.decimals),
              feeTier: `${(quote.fee / 10000).toFixed(2)}%`,
              gasEstimate: quote.gasEstimate.toString(),
            }
          : { error: "No liquid Sepolia V3 pool found." };
        return NextResponse.json({
          jsonrpc: "2.0",
          id,
          result: { content: [{ type: "text", text: JSON.stringify(payload, null, 2) }] },
        });
      }

      if (toolName === "check_quantum_exposure") {
        const addr = (args.address ?? "").trim();
        if (!isAddress(addr)) {
          return NextResponse.json({
            jsonrpc: "2.0",
            id,
            result: { isError: true, content: [{ type: "text", text: "Invalid 0x address." }] },
          });
        }
        const [nonce, code, bal] = await Promise.all([
          client.getTransactionCount({ address: addr as Address }),
          client.getCode({ address: addr as Address }),
          client.getBalance({ address: addr as Address }),
        ]);
        const exposed = nonce > 0 || Boolean(code && code !== "0x");
        const payload = {
          address: addr,
          nonce,
          hasCode: Boolean(code && code !== "0x"),
          ethBalance: formatEther(bal),
          ecdsaPubKeyExposed: exposed,
          quantumSafe: !exposed,
        };
        return NextResponse.json({
          jsonrpc: "2.0",
          id,
          result: { content: [{ type: "text", text: JSON.stringify(payload, null, 2) }] },
        });
      }

      return NextResponse.json({
        jsonrpc: "2.0",
        id,
        error: { code: -32601, message: `Unknown MCP tool: ${toolName}` },
      });
    }

    return NextResponse.json({
      jsonrpc: "2.0",
      id,
      error: { code: -32601, message: `Unsupported method: ${body.method}` },
    });
  } catch (err) {
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        id,
        error: { code: -32000, message: err instanceof Error ? err.message : "MCP error" },
      },
      { status: 500 }
    );
  }
}
