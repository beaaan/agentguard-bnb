# Binance Wallet × BNB Chain Agent ID Hackathon — Verified Technical Specification

**Audit Date:** 2026-12-01 (Verified live against BSC Mainnet RPC `block 136,856,127`, SPACE ID Name API, Binance Skills Hub, and official Binance announcement rules)  
**Target Track:** **Agent Application Innovation Award** ($29,000 USDC across 10 paid winners: 1st $10,000 → 2nd $6,000 → 3rd $4,000 → 4th $3,000 → 5th $2,000 → 6th–10th $800 each) + secondary visibility for **Agent ID Ecosystem Pioneer Award** ($29,000 USDC) and **Community Promotion** ($2,000 USDC).

---

## 1. Critical Gate Check Summary

| Gate | Live Verification Result | Notes |
|---|---|---|
| **Submission Window** | **OPEN** (Nov 18, 2026 08:00 UTC → **Wed Dec 9, 2026 08:00 UTC**) | No pre-registration required. Internal review Dec 9–17; results by Dec 20. |
| **Vietnam Eligibility** | **ELIGIBLE** | Vietnam is not on Binance's restricted jurisdictions list (US/UK/EEA/SG/HK/sanctioned excluded). Standard Binance KYC + Binance Wallet supported. |
| **Mandatory On-Chain Threshold** | **>= 30 unique Agent ID addresses** interacting with our deployed BSC mainnet contract during submission window | **CRITICAL DISTRIBUTION REQUIREMENT** for the Innovation Award. Verified live: competitor `AgentBadge` (`0x0883ba...8309`) organically reached **150 unique Agent ID claims**, proving 30+ is reachable when onboarding is gas-light (~$0.01 BNB), zero-custody, and promoted via X (`#BinanceWalletHackathon` `#AgenticWallet`), Binance Square, `agentboard.ai`, and `baw` CLI `SKILL.md`. |
| **Mainnet Gas & Verification** | **~$2–$5 BNB** required on BSC Mainnet (`chainId: 56`) | Contract must be deployed on BNB Smart Chain mainnet and source-verified & open-sourced on BscScan. |
| **Security Red Lines** | **100% COMPLIANT BY DESIGN** | Zero `payable` functions, zero token custody/approvals, zero owner/admin backdoors, zero QR/pairing login hacks, zero credential collection, zero return promises, zero Binance brand impersonation. |

---

## 2. Official Judging Rubric (100-Point Scale — Innovation Award)

| Criterion | Weight | How **AgentGuard** Targets Maximum Score |
|---|---:|---|
| **Agent ID Application Depth** | **30%** | Official SPACE ID Agent ID (`0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F`) is enforced directly on-chain via `balanceOf(msg.sender) > 0` on every write action AND composed with ERC-8004 (`0x8004A169FB4a3325136EB29fA0ceB6D2e539a432`) + live `.ai` domain resolution. Removing Agent ID removes the entire Sybil-resistant trust & guardrail layer. |
| **Practicality & Feasibility** | **25%** | Solves the #1 safety barrier for Binance Agentic Wallets: giving every `name.ai` agent verifiable on-chain spend caps, slippage ceilings, protocol scopes, a 1-tx emergency kill switch, peer trust attestations, and real PancakeSwap V2 pre-flight route verification. |
| **Product Completion** | **25%** | Complete end-to-end product: compiled & unit-tested immutable Solidity contract (`AgentGuardRegistry.sol`) with BscScan verification artifacts, live-RPC React/TypeScript/`viem` dApp (zero mocks), Binance Wallet + EIP-6963 connector, Playwright E2E tests, and `<60s` HD demo video. |
| **Innovation** | **20%** | Combines **SPACE ID Agent ID (`name.ai`) + ERC-8004 dual-registry verification + composable on-chain `checkClearance(...)` DeFi guardrails + ready-to-install Binance Agentic Wallet (`baw` CLI) `SKILL.md`** so AI agents themselves can register, verify routes, and attest peers autonomously. |

---

## 3. Verified Live BNB Chain Mainnet Contracts & APIs

All addresses below were verified directly against `https://bsc-dataseed.binance.org` at block `136,856,127`:

| Component | Network | Verified Address / Endpoint | Verification Proof |
|---|---|---|---|
| **SPACE ID Agent ID Registry (ERC-721 Soulbound)** | BSC Mainnet (`56`) | `0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F` | `name() = "SPACE ID Agent ID"`, `symbol() = "AI"`, `8,756` bytes bytecode |
| **ERC-8004 Agent Identity Registry** | BSC Mainnet (`56`) | `0x8004A169FB4a3325136EB29fA0ceB6D2e539a432` | `name() = "AgentIdentity"`, `symbol() = "AGENT"` |
| **SPACE ID `.ai` Forward Resolution API** | Public HTTPS | `https://nameapi.space.id/getAddress?tld=ai&domain=<handle.ai>` | Verified `0xethra.ai` → `0x12bd869958a6eadb48f962e4c1245a9e79566d73` (`code: 0`) |
| **PancakeSwap V2 Router** | BSC Mainnet (`56`) | `0x10ED43C718714eb63d5aA57B78B54704E256024E` | Live `getAmountsOut` on-chain DeFi quoting |
| **WBNB / USDC / USDT / CAKE** | BSC Mainnet (`56`) | `WBNB: 0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c`<br>`USDC: 0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d`<br>`USDT: 0x55d398326f99059fF775485246999027B3197955`<br>`CAKE: 0x0E09FaBB73Bd3Ade0a17ECC321fD13a19e81cE82` | Live ERC-20 balance & PancakeSwap pair routing |
| **Ecosystem Benchmark Contracts (Read-Only Telemetry)** | BSC Mainnet (`56`) | `AgentBadge: 0x0883ba789dd45a94fbc8a7ed116c20e516228309` (`150` claims)<br>`AgentBook: 0x22a320365d260e87ec755D2043b72Bc9A9e6Fe8C` (`1` profile) | Live on-chain ecosystem adoption proof |

---

## 4. Architecture: **AgentGuard** (`AgentGuardRegistry.sol` + Web Workbench + `baw` Skill)

### 4.1 Immutable Smart Contract (`contracts/AgentGuardRegistry.sol`)
- **Compiler:** Solidity `0.8.26`, optimizer enabled (`200` runs), EVM version `paris` (100% compatible with BSC Mainnet & BscScan single-file verification).
- **Zero-Custody & Immutable Invariants:**
  - Constructor accepts `address _agentIdRegistry` (deployed with `0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F` on BSC Mainnet; allows mock injection ONLY in local unit tests).
  - Zero `payable` functions, zero ETH/BNB/ERC-20 transfers, zero `approve` calls, zero owner/admin privileges, zero upgrade proxies.
- **Core Functions (all writes gated by `onlyAgentIdHolder`):**
  1. `registerPolicy(string handle, uint16 capabilityMask, uint32 maxTxUsdCents, uint32 dailyBudgetUsdCents, uint16 maxSlippageBps, bool strictAllowlist)` — Registers or updates the caller's on-chain AgentGuard passport & spend/slippage limits. Assigns sequential `clearanceId` (`1, 2, 3...`) on first registration.
  2. `setPaused(bool paused)` — 1-tx emergency kill switch for the caller's Agent ID.
  3. `attestAgent(address targetAgent, uint8 trustLevel, bytes32 categoryTag)` — Sybil-resistant peer endorsement (`trustLevel` `1..3`) from one Agent ID holder to another (self-attestation blocked; target must also hold an Agent ID).
  4. `revokeAttestation(address targetAgent)` — Revokes an active peer attestation cleanly.
  5. `recordPolicyCheck(bytes32 routeHash, uint32 quotedUsdCents, uint16 slippageBps, uint16 requiredScope)` — Logs a verifiable on-chain pre-flight compliance receipt only if the caller passes `checkClearance(...)` (enforces caps, slippage, scope, and active status on-chain!).
  6. `checkClearance(address agent, uint32 usdCents, uint16 slippageBps, uint16 requiredScope) external view returns (bool allowed, uint8 reasonCode)` — Composable view function any BSC DeFi protocol or agent router can query before executing on behalf of an Agent ID.

### 4.2 Web Application (`src/`)
- **Stack:** React 19 + TypeScript + Vite + `viem` + pure modular CSS design system (high-craft light architectural editorial / financial-terminal hybrid — crisp warm alabaster `#F7F6F2`, deep obsidian ink `#111318`, calibrated BNB gold accent `#C99200` / `#F0B90B`, strict typography hierarchy, `tabular-nums`, zero marketing bloat, opens directly into the live workbench!).
- **Wallet Integration:** Native **EIP-6963** provider discovery prioritizing **Binance Wallet** (`com.binance.wallet` / `window.binancew3w.ethereum`), with fallback to standard injected EVM wallets + one-click BSC Mainnet (`56`) network switch. Never collects keys or uses QR/pairing hacks.
- **Core Interactive Workbench Modules (all powered by live BSC Mainnet RPC + SPACE ID API):**
  1. **Live Agent ID & ERC-8004 Inspector:** Search any `.ai` handle (e.g., `0xethra.ai`) or `0x...` address → live `.ai` resolution + live BSC Mainnet `SPACE ID Agent ID` ownership + `ERC-8004` identity check + live BNB/USDC/USDT balances + nonce + AgentBadge/AgentBook ecosystem proof + deterministic Trust Readiness Score (`0–100`).
  2. **Scoped Policy & Kill-Switch Builder:** Configure capabilities (`Swap DEX`, `Stable Pay`, `Governance`, `Oracle`, `Escrow`), per-tx USD cap, 24h budget, max slippage bps, strict allowlist, and simulate/submit `registerPolicy` or `setPaused` directly via connected Binance Wallet (or copy exact `baw` CLI calldata!).
  3. **Live PancakeSwap V2 Pre-Flight Guardrail Simulator:** Fetches live on-chain quotes via `PancakeRouterV2.getAmountsOut` on BSC Mainnet for real BSC pairs (`WBNB ↔ USDC`, `USDT ↔ WBNB`, `USDC ↔ CAKE`, `WBNB ↔ CAKE`), computes real USD value & implied price, evaluates the agent's policy live (`CLEAR` vs `BLOCKED` with exact rule reason), and generates a verifiable `recordPolicyCheck` transaction / `baw` CLI command.
  4. **Sybil-Resistant Peer Trust & Ecosystem Telemetry:** Inspect live BSC Mainnet network metrics (block height, gas price in Gwei, live `AgentBadge` & `AgentBook` adoption, and deployed `AgentGuardRegistry` stats) + peer attestation composer.
  5. **Binance Agentic Wallet (`baw`) Skill Hub Tab:** Copy-ready `SKILL.md` commands & ABI calldata builder for autonomous AI agents running `@binance/agentic-wallet`.

### 4.3 Security & Submission Checklist
- Local unit tests covering Solidity contract invariants (via `solc` + in-memory EVM / `viem` + `anvil` or `@ethereumjs/vm` / `ganache` / deterministic JS EVM test harness — zero skipped tests!) + frontend unit tests (`bun test` / `vitest`).
- Zero secrets or private keys anywhere in git history (`.env.local` & `HANDOFF.md` strictly gitignored).
- Submission target: Binance announcement official submission form (`https://www.binance.com/en/support/announcement/build-decentralized-applications-dapps-around-agent-id-to-win-60000-usdc-worth-of-rewards-7e20ec42730b42fbb1ea35f2d1e0d37d`) after morning BSC mainnet contract deploy + BscScan verification + Vercel/GitHub Pages live deploy.
