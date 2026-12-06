# Uniswap Developer Experience Feedback — Zetta (ETHGlobal Agentic Markets)

**Project:** Zetta — Binary Post-Quantum Rotating Wallet & Autonomous Uniswap V3 Pilot
**Network:** Ethereum Sepolia (`chainId: 11155111`)
**Uniswap Stack Used:** Uniswap Trading API (`trade-api.gateway.uniswap.org/v1/quote`), Uniswap V3 `QuoterV2`, `SwapRouter02`, `NonfungiblePositionManager`, `UniswapV3Factory`

---

## 1. What Worked Really Well

- **Clean Canonical Sepolia Deployments:** Having `SwapRouter02` (`0x3bFA4769FB09eefC5a80d6E87c3B9C650f7Ae48E`), `NonfungiblePositionManager` (`0x1238536071E1c677A632429e3655c799b22cDA52`), `QuoterV2` (`0xEd1f6473345F45b75F8179591dd5bA1888cf2FB3`), and live liquid Sepolia V3 pools (`WETH/UNI`, `WETH/USDC`, `WETH/LINK`, `WETH/DAI`, `WETH/USDT`) allowed us to ship real end-to-end swaps, live LP position discovery, and 1-click ETH → Uniswap V3 LP Zaps without mocking anything.
- **Native ETH Forwarding + Custom `recipient` in `SwapRouter02` & `NonfungiblePositionManager`:** Being able to pass `recipient: nextVault` directly into `exactInputSingle`, `unwrapWETH9`, and `NonfungiblePositionManager.mint` paired beautifully with our EIP-7702 atomic burn-and-rotate architecture — newly swapped tokens and newly minted LP NFTs land straight in the user's fresh unexposed (`nonce == 0`) vault in a single atomic transaction.
- **ERC-721 Enumerable LP Discovery:** `NonfungiblePositionManager.balanceOf` + `tokenOfOwnerByIndex` + `positions(tokenId)` made automatic client-side LP discovery and atomic `safeTransferFrom` migration straightforward with zero indexer dependencies.
- **Trading API Structure:** The `/v1/quote` request schema (`tokenIn`, `tokenOut`, `tokenInChainId`, `tokenOutChainId`, `type: "EXACT_INPUT"`, `amount`, `swapper`) is clean and easy to wrap inside an agent tool call.

---

## 2. Friction Points & Concrete Improvement Suggestions

### A. First-Class `recipient` Override in Uniswap Trading API (`/v1/quote` & `/v1/swap`) for EIP-7702 & Smart-Account Agents
- **Friction:** In post-quantum rotating wallets (and many agentic treasury architectures using EIP-7702), `swapper` (the address signing/executing the swap, i.e., the vault being burned) is **intentionally different** from the `recipient` (the fresh `nonce == 0` vault receiving the output tokens).
- **Suggestion:** Expose an explicit `recipient` parameter on `/v1/quote` and `/v1/swap` alongside `swapper` so EIP-7702 wallets and autonomous agents can route swap outputs straight into a fresh destination vault without needing a second ERC-20 transfer call inside the batch.

### B. Sepolia Testnet Pool Liquidity Skew & Multi-Tick Gas Spikes
- **Friction:** On Sepolia, certain popular V3 pools (e.g., `WETH/UNI 0.30%`) have heavily fragmented/sparse tick distributions left by testnet bots. A small `0.004 ETH` swap inside a 5-call EIP-7702 LP Zap crossed dozens of initialized ticks and consumed `~3.1M gas` (causing initial `700k`–`3.2M` gas estimates to run out of gas inside nested calls).
- **Suggestion:** Return a **pessimistic / EIP-7702-safe `gasEstimate`** (or `initializedTicksCrossed` directly in `/v1/quote` responses) and maintain official balanced testnet reference pools for `WETH/USDC` and `WETH/UNI` on Sepolia for smoother hackathon DX.

### C. Permit2 Approval Flow Inside Single-Use EIP-7702 Wallets
- **Friction:** For single-use EIP-7702 wallets that burn after 1 transaction, the standard `/v1/check_approval` → Permit2 off-chain signature → `/v1/swap` flow adds an extra signature and Permit2 approval step even though the EOA can execute `[ERC20.approve(router, exactAmount), router.exactInputSingle(...)]` atomically inside its EIP-7702 call array with zero residual approval risk.
- **Suggestion:** Add a `batchMode: "eip7702"` or `approvalMode: "inline-calldata"` flag to `/v1/swap` that returns an ordered `calls[]` array (compatible with EIP-5792 `wallet_sendCalls` and EIP-7702 batch executors) instead of requiring a separate pre-approval transaction.

### D. Native LP Position & Pool Health Endpoint in the Developer Platform API
- **Friction:** Building an autonomous LP Watchdog (`slot0().tick` vs `[tickLower, tickUpper]` + range margin calculation + mint zap range suggestions) required combining multiple direct RPC multicalls across `Factory`, `Pool`, `QuoterV2`, and `NonfungiblePositionManager`.
- **Suggestion:** Adding a lightweight `/v1/positions/{chainId}/{address}` and `/v1/lp/mint_calldata` endpoint to the Uniswap Developer Platform API would dramatically accelerate agentic LP management workflows.

---

## 3. Summary

Overall, the Uniswap V3 contracts and Trading API enabled us to build a real, auditable, live-on-Sepolia agentic finance workflow where an AI companion quotes swaps, mints in-range LP NFTs, monitors tick drift, and executes every action inside a single post-quantum EIP-7702 transaction. Adding native `recipient` separation and EIP-5792/7702 `calls[]` output to the Trading API would make Uniswap the undisputed gold standard for agentic smart wallets.
