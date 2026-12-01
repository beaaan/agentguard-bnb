# AgentGuard — Verifiable Guardrails & Trust Workbench for BNB Chain Agent ID (`name.ai`)

Built for the **Binance Wallet × BNB Chain Agent ID Hackathon** (Nov 18 – Dec 9, 2026).

**AgentGuard** gives every **SPACE ID Agent ID (`name.ai`)** holder on BNB Smart Chain (`chainId: 56`) an immutable, non-custodial on-chain **Guardrail Passport**, **1-transaction emergency kill switch**, **Sybil-resistant peer trust graph**, **live PancakeSwap V2 pre-flight route verifier**, and a bundled **Binance Agentic Wallet (`baw`) CLI skill**.

---

## Why Agent ID Is Core

Remove Agent ID (`0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F`) and AgentGuard cannot operate:
- **Sybil-resistant write gate:** Every state-changing function in `AgentGuardRegistry.sol` (`registerPolicy`, `setPaused`, `attestAgent`, `revokeAttestation`, `recordPolicyCheck`) enforces `IAgentIDRegistry(0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F).balanceOf(msg.sender) > 0` on-chain.
- **Dual-registry live verification:** Resolves `.ai` handles via SPACE ID Name API and cross-checks both **SPACE ID Agent ID** (`0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F`) and **ERC-8004 AgentIdentity** (`0x8004A169FB4a3325136EB29fA0ceB6D2e539a432`) live on BNB Smart Chain Mainnet.
- **Composable DeFi safety:** Any BNB Chain DEX router, payment rail, or protocol can call `checkClearance(agent, usdCents, slippageBps, requiredScope)` in a single view call to enforce spend caps, rolling UTC daily budgets, slippage ceilings, capability bitmasks, and emergency pause state.

---

## Live Mainnet Integrations (Zero Mocks)

| Integration | Network | Contract / Endpoint |
|---|---|---|
| **SPACE ID Agent ID Registry (ERC-721)** | BSC Mainnet (`56`) | `0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F` |
| **ERC-8004 AgentIdentity Registry** | BSC Mainnet (`56`) | `0x8004A169FB4a3325136EB29fA0ceB6D2e539a432` |
| **PancakeSwap V2 Router (`getAmountsOut`)** | BSC Mainnet (`56`) | `0x10ED43C718714eb63d5aA57B78B54704E256024E` |
| **SPACE ID `.ai` Forward Resolver** | Public HTTPS | `https://nameapi.space.id/getAddress?tld=ai&domain=<name.ai>` |
| **Binance Wallet & EIP-6963 Discovery** | Browser / CLI | Prioritizes `com.binance.wallet` + official `@binance/agentic-wallet` (`baw`) skill |

---

## Security & Hackathon Red-Line Compliance

`contracts/AgentGuardRegistry.sol` is deliberately immutable and zero-custody:
- **Zero `payable` functions** — never receives, holds, or moves BNB or ERC-20 tokens.
- **Zero token approvals** — never requests `approve` or `setApprovalForAll`.
- **Zero owner / admin privileges** — no admin pause, no fee switches, no upgradeable proxy.
- **Standard user-confirmed signing only** — EIP-6963 browser wallet discovery (prioritizing Binance Wallet) and official `baw wallet sign-tx` commands. Zero QR/pairing hacks, zero credential collection, zero financial return promises.

---

## Quick Start

```bash
# 1. Install dependencies
bun install

# 2. Compile AgentGuardRegistry.sol (solc 0.8.26, optimizer 200, evmVersion paris)
bun run compile:contracts

# 3. Run real EVM contract tests + policy engine unit tests
bun run test

# 4. Run local dev server (reads live BSC Mainnet RPC)
bun run dev

# 5. Production build
bun run build
```

---

## Binance Agentic Wallet (`baw`) Skill

See [skills/agentguard-bsc/SKILL.md](skills/agentguard-bsc/SKILL.md) for direct CLI usage with `@binance/agentic-wallet`:

```bash
# Check your claimed .ai Agent ID
baw wallet agent-id --json

# Encode registerPolicy calldata (0 BNB value)
node skills/agentguard-bsc/scripts/encode-calldata.mjs register \
  --handle myagent.ai --mask 19 --max-tx-usd 250 --daily-usd 1000 --slippage-bps 50 --strict true
```

---

## Project Structure

- `contracts/AgentGuardRegistry.sol` — Immutable, zero-custody Agent ID guardrail & peer trust contract (`solc 0.8.26`).
- `artifacts/AgentGuardRegistry.bscscan-standard-input.json` — Ready-to-upload BscScan Standard JSON verification input.
- `scripts/compile-contracts.mjs` & `scripts/deploy-bsc.mjs` — Deterministic compiler & env-driven BSC deployment script.
- `src/` — React 19 + TypeScript + `viem` live BSC Mainnet workbench.
- `skills/agentguard-bsc/` — Native `baw` CLI skill & calldata encoder for autonomous AI agents.
- `tests/` — Real in-memory EVM contract tests (`@ethereumjs/evm`) and unit tests (`bun test`).
- `demo/` — Desktop/mobile E2E screenshots (`demo/desktop-inspector.png`, `demo/desktop-preflight.png`, `demo/mobile-inspector.png`) and `<60s` HD walkthrough video (`demo/agentguard-demo.mp4`, `1280×720` H.264).

## Visual Walkthrough

![AgentGuard Live BSC Mainnet Inspector & Scoped Guardrail Workbench](demo/desktop-inspector.png)

Watch the live BSC Mainnet E2E walkthrough video: [`demo/agentguard-demo.mp4`](demo/agentguard-demo.mp4) (`1280×720`, H.264, `13.2s`).

## License

MIT
