# Zetta — Post-Quantum Rotating Ethereum Wallet

> **One-click atomic burn-and-rotate post-quantum wallet powered by EIP-7702, ENSv2 Universal Pointer (`*.zetta.eth`), and Uniswap V3.**

Built for **ETHGlobal Agentic Markets** (targeting **ENS** & **Uniswap Foundation** tracks).

---

## Why Zetta? (The Post-Quantum Threat on Ethereum)

On EVM chains, an Externally Owned Account's address is `keccak256(pubKey)[12:]`.

- **Before an EOA sends a transaction (`nonce == 0`):** Its 64-byte secp256k1 public key has **never appeared on-chain**. Only its Keccak-256 address hash is public — making it **quantum-resistant** against Shor's algorithm.
- **The instant an EOA signs and broadcasts a transaction:** Its ECDSA public key is permanently recoverable via `ecrecover`. Any funds left at that address are exposed to future quantum key-recovery attacks.

**Zetta solves this with zero UX friction:**
1. You generate a single **BIP-39 seed phrase** and claim a permanent **ENSv2 name** (e.g. `alice.zetta.eth`).
2. Every time you make an outgoing transaction (Send ETH/ERC-20, Swap on Uniswap V3, or Mint a Uniswap V3 LP Position), Zetta signs an **EIP-7702 Type-0x04 atomic transaction** that executes in **ONE single block**:
   - Executes your intended action (transfer / Uniswap V3 swap / Uniswap V3 LP Zap).
   - Sweeps **100% of all remaining ERC-20 tokens** to your next fresh HD address (`m/44'/60'/0'/0/(i+1)`, `nonce == 0`).
   - Migrates **100% of your Uniswap V3 LP NFTs** (`NonfungiblePositionManager.safeTransferFrom`) to the fresh vault.
   - Atomically rotates your **ENSv2 `<name>.zetta.eth`** pointer & revokes the burned key's ownership.
   - Sweeps **100% of remaining ETH** — leaving literally **`0 wei`** on the now-exposed address.
3. In the wallet UI, **nothing appears to change**: you still see `alice.zetta.eth`, your remaining coins, and your Uniswap V3 LP positions — while the **Quantum Shield X-Ray** proves live from Sepolia RPC that your active vault is at `nonce == 0` (`PubKey: HIDDEN`) and every burned vault holds `0.000000 ETH`.

---

## Architecture

```
Master BIP-39 Seed
  ├── Vault #0 (m/44'/60'/0'/0/0)  ──[1-Tx EIP-7702 Burn & Rotate]──▶  BURNED (0 wei, 0 tokens, 0 LP NFTs, 0 ENS control)
  ├── Vault #1 (m/44'/60'/0'/0/1)  ──[1-Tx EIP-7702 Burn & Rotate]──▶  BURNED (0 wei, 0 tokens, 0 LP NFTs, 0 ENS control)
  └── Vault #2 (m/44'/60'/0'/0/2)  ◀── alice.zetta.eth (ENSv2)         SHIELDED (nonce = 0, code = 0x, PubKey HIDDEN)
```

### Minimal, Auditable Smart Contracts (~270 lines total, zero dependencies)

| Contract | Sepolia Address | Purpose |
| :--- | :--- | :--- |
| **`ZettaBurnSweeper`** | [`0xb5444598383da9b616060A4846F2D73FDb8Dc1D3`](https://sepolia.etherscan.io/address/0xb5444598383da9b616060A4846F2D73FDb8Dc1D3) | EIP-7702 delegate executing user calls + ERC-20 sweeps + Uniswap V3 LP NFT migration + ENSv2 pointer rotation + 100% ETH sweep (0 wei residual). No admin keys, no upgradeability, ERC-7201 storage, EIP-712 replay protection. |
| **`ZettaENSResolver`** | [`0x4f5741291ea13f6068b4635729AdE400f40a9c1d`](https://sepolia.etherscan.io/address/0x4f5741291ea13f6068b4635729AdE400f40a9c1d) | Official ENSv2 ENSIP-10 wildcard resolver for `zetta.eth` (registered on Sepolia ENSv2 `ETHRegistrar` & resolvable via canonical `UniversalResolver` `0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe`). Only the current vault owner can rotate its pointer. |
| **Parent ENSv2 Domain** | `zetta.eth` | Registered on Sepolia ENSv2 (`0x49b662778f6cc3e10c7831528e0510007e2d0f13f2677c1618c191536d715b76`). |

### Security & Audit Highlights
- **Zero Admin Keys / Immutable:** Neither `ZettaBurnSweeper` nor `ZettaENSResolver` has an owner or admin capable of moving user funds or hijacking claimed subnames.
- **Full EIP-712 Plan Commitment:** Relayers cannot alter any call, recipient, sweep list, LP NFT, or `nextVault` — every field is hashed into `planHash` and signed by the EOA.
- **Permissionless Self-Execution Fallback:** `ZettaBurnSweeper.executeAndRotate` accepts `msg.sender == address(this)`, so users can always rotate directly without any relayer.
- **Non-Standard ERC-20 Safe:** Low-level `transfer` check supports USDT-style void-return tokens.
- **Stateless Seed Recovery:** Paste only your 12-word seed phrase (and optional `.zetta.eth` name) on any device to recover your active unexposed vault directly from Sepolia state.

---

## Features

- **ENSv2 Subname Identity (`<name>.zetta.eth`):** Live availability check, instant 1-tx claim pointing directly to unexposed `Vault #0`, automatic pointer + `pq.vaultIndex` text record rotation on every transaction, and ENS recipient resolution on Send.
- **Automatic Uniswap Coin Discovery:** Discovers balances and live Uniswap V3 prices for ETH, WETH, USDC, UNI, LINK, DAI, USDT, AAVE, plus any custom Sepolia ERC-20.
- **Uniswap V3 Swap & LP Position Discovery:** Live `QuoterV2` quotes across `0.05%` / `0.30%` / `1.00%` pools, `SwapRouter02` execution, automatic `NonfungiblePositionManager` LP NFT discovery (pair, fee tier, tick range, in-range status, liquidity), and **1-Click ETH → Uniswap V3 LP Position Zap**.
- **Quantum Shield X-Ray:** Toggleable live cryptographic verifier displaying real-time Sepolia `nonce == 0` proof, ENSv2 `UniversalResolver` resolution, burned vault graveyard (`0.000000 ETH`), and clickable 1-tx EIP-7702 Etherscan proofs.

---

## Quick Start

### 1. Smart Contract Tests (Foundry)
```bash
cd contracts
forge test -vvv
```

### 2. Run the Zetta Wallet App
Ensure `.env` in the repository root has a funded Sepolia `PRIVATE_KEY` (used for the testnet gas sponsor relayer, subname registration, and demo faucet):
```bash
cd web
bun install
bun run dev
```
Open [http://localhost:3000](http://localhost:3000).

---

## 2-Minute Demo Walkthrough

1. **Create Wallet:** Pick a name like `satoshi.zetta.eth` (leave *"Pre-fund with 0.05 Sepolia ETH"* checked) and click **Launch Zetta Wallet**.
2. **Verify Initial Shield:** Show the **Quantum Shield X-Ray** panel — `satoshi.zetta.eth` resolves via ENSv2 `UniversalResolver` to `Vault #0` (`Nonce: 0`, `PubKey: HIDDEN`, `QUANTUM-SHIELDED`).
3. **Swap on Uniswap V3:** Click **Swap**, swap `0.005 ETH → UNI`. In 12 seconds, `UNI` appears seamlessly in the Coins list — while X-Ray shows `Vault #0` burned to `0.000000 ETH` and `satoshi.zetta.eth` now pointing to fresh `Vault #1` (`Nonce: 0`).
4. **1-Click Uniswap V3 LP Position:** Click **Add LP**, mint a `WETH / UNI` position with `0.01 ETH`. Watch the **Uniswap Positions** tab automatically discover your live in-range LP NFT in `Vault #2`!
5. **Send & Watch Everything Auto-Migrate:** Click **Send**, send `0.002 ETH` to any address or `.zetta.eth` name. Open the single **1-Tx Proof** link on Sepolia Etherscan — one EIP-7702 tx executed the send, swept all UNI/WETH/ETH, migrated your Uniswap V3 LP NFT, rotated `satoshi.zetta.eth` to `Vault #3`, and left `Vault #2` with **0 wei**.
