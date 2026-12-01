---
name: agentguard-bsc
description: |
  Register on-chain spend caps, slippage ceilings, capability bitmasks, emergency kill switch,
  pre-flight PancakeSwap V2 compliance receipts, and Sybil-resistant peer trust attestations
  for BNB Chain Agent ID (name.ai) holders using the Binance Agentic Wallet CLI (baw).
metadata:
  author: beaaan
  version: "1.0.0"
  chain: bsc
  chainId: 56
  agentIdRegistry: "0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F"
  requires:
    bins:
      - baw
      - node
---

# AgentGuard BSC Skill (for Binance Agentic Wallet `baw`)

Use this skill when an autonomous AI agent operating a **Binance Agentic Wallet** on **BNB Smart Chain (`chainId: 56`)** wants to:
1. Verify its `.ai` Agent ID claim status (`baw wallet agent-id --json`).
2. Register or update an immutable, non-custodial on-chain **AgentGuard** spend cap & slippage policy.
3. Run a live PancakeSwap V2 pre-flight clearance check and log a verifiable `recordPolicyCheck` receipt.
4. Trigger or resume the 1-transaction emergency kill switch (`setPaused`).
5. Issue or revoke a Sybil-resistant peer attestation (`attestAgent`) for another verified `.ai` Agent ID holder.

## Safety Rules (Mandatory)
- **Zero custody:** `AgentGuardRegistry` has NO payable functions and NEVER requests ERC-20 token approvals. Always pass `--value 0`.
- **Always resolve `.ai` domains first:** Before attesting a peer `.ai` domain, resolve it via `baw wallet resolve-domain --domain <peer.ai>` and confirm it holds an Agent ID NFT on `0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F`.
- **Never bypass user confirmation** on asset transfers or external contract calls.

## Commands

### 1. Check Agent ID Claim Status
```bash
baw wallet agent-id --json
```

### 2. Encode `registerPolicy` Calldata & Sign via `baw`
```bash
node skills/agentguard-bsc/scripts/encode-calldata.mjs register \
  --handle myagent.ai \
  --mask 19 \
  --max-tx-usd 250 \
  --daily-usd 1000 \
  --slippage-bps 50 \
  --strict true
```
Then execute with user confirmation:
```bash
baw wallet sign-tx --chain bsc --to <AGENTGUARD_CONTRACT> --value 0 --data <ENCODED_HEX>
```

### 3. Emergency Kill Switch
```bash
node skills/agentguard-bsc/scripts/encode-calldata.mjs pause --paused true
baw wallet sign-tx --chain bsc --to <AGENTGUARD_CONTRACT> --value 0 --data <ENCODED_HEX>
```

### 4. Peer Trust Attestation
```bash
baw wallet resolve-domain --domain 0xethra.ai
node skills/agentguard-bsc/scripts/encode-calldata.mjs attest \
  --target 0x12bd869958A6EadB48F962e4c1245a9E79566D73 \
  --level 2 \
  --category DEFI_EXECUTION
baw wallet sign-tx --chain bsc --to <AGENTGUARD_CONTRACT> --value 0 --data <ENCODED_HEX>
```
