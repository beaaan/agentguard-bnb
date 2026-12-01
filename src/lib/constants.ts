export const BSC_CHAIN_ID = 56;
export const BSC_CHAIN_HEX = "0x38";

export const BSC_RPC_URLS = [
  "https://bsc-dataseed.binance.org",
  "https://bsc-dataseed1.defibit.io",
  "https://bsc-dataseed1.ninicoin.io"
] as const;

export const SPACE_ID_AGENT_ID_REGISTRY =
  "0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F" as const;

export const ERC8004_IDENTITY_REGISTRY =
  "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432" as const;

export const PANCAKE_V2_ROUTER =
  "0x10ED43C718714eb63d5aA57B78B54704E256024E" as const;

export const AGENT_BADGE_CONTRACT =
  "0x0883ba789dd45a94fbc8a7ed116c20e516228309" as const;

export const AGENT_BOOK_CONTRACT =
  "0x22a320365d260e87ec755D2043b72Bc9A9e6Fe8C" as const;

export const AGENT_GUARD_CONTRACT = (
  import.meta.env.VITE_AGENTGUARD_CONTRACT || ""
).trim() as `0x${string}` | "";

export const SPACE_ID_NAME_API = "https://nameapi.space.id/getAddress";

export interface BscToken {
  symbol: "WBNB" | "USDC" | "USDT" | "CAKE";
  name: string;
  address: `0x${string}`;
  decimals: number;
  isStable?: boolean;
}

export const BSC_TOKENS: Record<BscToken["symbol"], BscToken> = {
  WBNB: {
    symbol: "WBNB",
    name: "Wrapped BNB",
    address: "0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c",
    decimals: 18
  },
  USDC: {
    symbol: "USDC",
    name: "Binance-Peg USD Coin",
    address: "0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d",
    decimals: 18,
    isStable: true
  },
  USDT: {
    symbol: "USDT",
    name: "Binance-Peg BSC-USD",
    address: "0x55d398326f99059fF775485246999027B3197955",
    decimals: 18,
    isStable: true
  },
  CAKE: {
    symbol: "CAKE",
    name: "PancakeSwap Token",
    address: "0x0E09FaBB73Bd3Ade0a17ECC321fD13a19e81cE82",
    decimals: 18
  }
};

export interface CapabilityScope {
  bit: number;
  key: string;
  label: string;
  description: string;
}

export const CAPABILITY_SCOPES: readonly CapabilityScope[] = [
  {
    bit: 1,
    key: "SWAP_DEX",
    label: "DEX swap",
    description: "Route token swaps on allowlisted BNB Chain DEXs"
  },
  {
    bit: 2,
    key: "STABLE_PAY",
    label: "Stablecoin pay",
    description: "Settle USDC/USDT invoices and x402 API calls"
  },
  {
    bit: 4,
    key: "GOVERNANCE",
    label: "Governance",
    description: "Cast on-chain DAO or protocol votes"
  },
  {
    bit: 8,
    key: "DATA_ORACLE",
    label: "Oracle feed",
    description: "Submit signed market or evidence attestations"
  },
  {
    bit: 16,
    key: "ESCROW_SETTLE",
    label: "Escrow settle",
    description: "Release milestone payouts on delivery proofs"
  },
  {
    bit: 32,
    key: "CONTRACT_CALL",
    label: "Contract call",
    description: "Execute custom read/write contract instructions"
  }
] as const;

export const CLEARANCE_REASON_LABELS: Record<number, { label: string; detail: string }> = {
  0: { label: "Cleared", detail: "Passes live Agent ID, budget, slippage, scope, and pause checks." },
  1: { label: "Missing Agent ID", detail: "Address does not hold a SPACE ID Agent ID (.ai) NFT on BNB Chain." },
  2: { label: "No policy registered", detail: "Agent ID holder has not published an on-chain guardrail policy yet." },
  3: { label: "Kill switch active", detail: "Agent owner paused execution via on-chain emergency circuit breaker." },
  4: { label: "Exceeds per-tx cap", detail: "Quoted USD notional is higher than the agent's max per-transaction limit." },
  5: { label: "Exceeds daily budget", detail: "Cumulative UTC-day spend plus this quote exceeds the 24-hour budget." },
  6: { label: "Exceeds max slippage", detail: "Selected slippage tolerance exceeds the policy's maximum basis points." },
  7: { label: "Scope not permitted", detail: "Required capability bit is disabled in the agent's on-chain bitmask." }
};

export const EXAMPLE_AGENT_QUERIES = [
  { label: "0xethra.ai", query: "0xethra.ai", note: "Live Agent ID holder" },
  { label: "AgentBadge deployer", query: "0x0883ba789dd45a94fbc8a7ed116c20e516228309", note: "Contract benchmark" }
] as const;
