import { encodeFunctionData, keccak256, toHex } from "viem";
import { AGENT_GUARD_REGISTRY_ABI } from "../contracts/agentGuardAbi";
import { CLEARANCE_REASON_LABELS } from "./constants";

export interface PolicyDraft {
  handle: string;
  capabilityMask: number;
  maxTxUsdCents: number;
  dailyBudgetUsdCents: number;
  maxSlippageBps: number;
  strictAllowlist: boolean;
  paused: boolean;
}

export interface ClearanceEvaluation {
  allowed: boolean;
  reasonCode: number;
  label: string;
  detail: string;
  checks: {
    id: string;
    label: string;
    passed: boolean;
    summary: string;
  }[];
}

export function isValidAiHandle(handle: string): boolean {
  const trimmed = handle.trim();
  if (trimmed.length < 4 || trimmed.length > 64) return false;
  if (!trimmed.endsWith(".ai")) return false;
  const label = trimmed.slice(0, -3);
  if (label.startsWith("-") || label.endsWith("-")) return false;
  return /^[a-z0-9-]+$/.test(label);
}

export function evaluateClearance(params: {
  holdsAgentId: boolean;
  policyRegistered: boolean;
  policy: PolicyDraft;
  spentTodayUsdCents: number;
  quotedUsdCents: number;
  slippageBps: number;
  requiredScope: number;
}): ClearanceEvaluation {
  const {
    holdsAgentId,
    policyRegistered,
    policy,
    spentTodayUsdCents,
    quotedUsdCents,
    slippageBps,
    requiredScope
  } = params;

  const withinTxCap = quotedUsdCents <= policy.maxTxUsdCents;
  const withinDaily =
    spentTodayUsdCents + quotedUsdCents <= policy.dailyBudgetUsdCents;
  const withinSlippage = slippageBps <= policy.maxSlippageBps;
  const hasScope =
    requiredScope === 0 ||
    (policy.capabilityMask & requiredScope) === requiredScope;

  let reasonCode = 0;
  if (!holdsAgentId) reasonCode = 1;
  else if (!policyRegistered) reasonCode = 2;
  else if (policy.paused) reasonCode = 3;
  else if (!withinTxCap) reasonCode = 4;
  else if (!withinDaily) reasonCode = 5;
  else if (!withinSlippage) reasonCode = 6;
  else if (!hasScope) reasonCode = 7;

  const reason = CLEARANCE_REASON_LABELS[reasonCode];

  return {
    allowed: reasonCode === 0,
    reasonCode,
    label: reason.label,
    detail: reason.detail,
    checks: [
      {
        id: "agent-id",
        label: "SPACE ID Agent ID (.ai)",
        passed: holdsAgentId,
        summary: holdsAgentId ? "Verified soulbound NFT on BSC" : "No Agent ID held"
      },
      {
        id: "kill-switch",
        label: "Emergency kill switch",
        passed: !policy.paused,
        summary: policy.paused ? "Execution paused by owner" : "Operational"
      },
      {
        id: "tx-cap",
        label: "Per-transaction USD cap",
        passed: withinTxCap,
        summary: `$${(quotedUsdCents / 100).toFixed(2)} / $${(policy.maxTxUsdCents / 100).toFixed(2)} max`
      },
      {
        id: "daily-budget",
        label: "Rolling 24h UTC budget",
        passed: withinDaily,
        summary: `$${((spentTodayUsdCents + quotedUsdCents) / 100).toFixed(2)} / $${(policy.dailyBudgetUsdCents / 100).toFixed(2)} daily`
      },
      {
        id: "slippage",
        label: "Slippage ceiling",
        passed: withinSlippage,
        summary: `${(slippageBps / 100).toFixed(2)}% / ${(policy.maxSlippageBps / 100).toFixed(2)}% max`
      },
      {
        id: "scope",
        label: "Capability scope bitmask",
        passed: hasScope,
        summary: hasScope ? `Mask 0x${policy.capabilityMask.toString(16)} allows scope` : "Required scope disabled"
      }
    ]
  };
}

export interface TrustScoreBreakdown {
  total: number;
  tier: "High assurance" | "Verified agent" | "Basic identity" | "Unverified";
  items: { label: string; earned: number; max: number; detail: string }[];
}

export function computeTrustReadinessScore(input: {
  holdsAgentId: boolean;
  holdsErc8004: boolean;
  holdsAgentBadge: boolean;
  hasOnChainPolicy: boolean;
  policyPaused: boolean;
  txCount: number;
  bnbBalance: number;
  stableBalanceUsd: number;
  peerTrustScore: number;
}): TrustScoreBreakdown {
  const items: TrustScoreBreakdown["items"] = [
    {
      label: "SPACE ID Agent ID (.ai) ownership",
      earned: input.holdsAgentId ? 35 : 0,
      max: 35,
      detail: input.holdsAgentId
        ? "Soulbound KYC-backed identity confirmed on BSC"
        : "Not found on 0x60B9...022F"
    },
    {
      label: "ERC-8004 cross-standard identity",
      earned: input.holdsErc8004 ? 15 : 0,
      max: 15,
      detail: input.holdsErc8004
        ? "Registered on ERC-8004 AgentIdentity (0x8004...a432)"
        : "Optional dual-registry identity not minted"
    },
    {
      label: "AgentGuard active policy",
      earned: input.hasOnChainPolicy && !input.policyPaused ? 20 : input.hasOnChainPolicy ? 5 : 0,
      max: 20,
      detail: input.hasOnChainPolicy
        ? input.policyPaused
          ? "Policy registered, kill switch paused"
          : "Active spend cap & slippage policy"
        : "No AgentGuard policy registered yet"
    },
    {
      label: "BNB Chain activity & gas readiness",
      earned:
        (input.txCount >= 10 ? 8 : input.txCount >= 1 ? 4 : 0) +
        (input.bnbBalance >= 0.005 ? 4 : input.bnbBalance > 0 ? 2 : 0) +
        (input.stableBalanceUsd >= 10 ? 3 : 0),
      max: 15,
      detail: `${input.txCount} txs, ${input.bnbBalance.toFixed(4)} BNB, $${input.stableBalanceUsd.toFixed(2)} USDC+USDT`
    },
    {
      label: "Ecosystem footprint & peer attestations",
      earned: Math.min(
        15,
        (input.holdsAgentBadge ? 5 : 0) + Math.min(10, input.peerTrustScore * 2)
      ),
      max: 15,
      detail: input.holdsAgentBadge
        ? `AgentBadge holder, ${input.peerTrustScore} peer trust points`
        : `${input.peerTrustScore} peer trust points`
    }
  ];

  const total = items.reduce((acc, item) => acc + item.earned, 0);
  let tier: TrustScoreBreakdown["tier"] = "Unverified";
  if (total >= 75) tier = "High assurance";
  else if (total >= 45) tier = "Verified agent";
  else if (total >= 25) tier = "Basic identity";

  return { total, tier, items };
}

export function encodeRegisterPolicyCalldata(draft: PolicyDraft): `0x${string}` {
  return encodeFunctionData({
    abi: AGENT_GUARD_REGISTRY_ABI,
    functionName: "registerPolicy",
    args: [
      draft.handle.trim().toLowerCase(),
      draft.capabilityMask,
      draft.maxTxUsdCents,
      draft.dailyBudgetUsdCents,
      draft.maxSlippageBps,
      draft.strictAllowlist
    ]
  });
}

export function encodeRecordPolicyCheckCalldata(params: {
  routeDescriptor: string;
  quotedUsdCents: number;
  slippageBps: number;
  requiredScope: number;
}): { routeHash: `0x${string}`; calldata: `0x${string}` } {
  const routeHash = keccak256(toHex(params.routeDescriptor));
  const calldata = encodeFunctionData({
    abi: AGENT_GUARD_REGISTRY_ABI,
    functionName: "recordPolicyCheck",
    args: [routeHash, params.quotedUsdCents, params.slippageBps, params.requiredScope]
  });
  return { routeHash, calldata };
}

export function encodeAttestAgentCalldata(params: {
  targetAgent: `0x${string}`;
  trustLevel: number;
  categoryLabel: string;
}): `0x${string}` {
  const categoryTag = keccak256(toHex(params.categoryLabel.trim() || "GENERAL"));
  return encodeFunctionData({
    abi: AGENT_GUARD_REGISTRY_ABI,
    functionName: "attestAgent",
    args: [params.targetAgent, params.trustLevel, categoryTag]
  });
}

export function encodeSetPausedCalldata(paused: boolean): `0x${string}` {
  return encodeFunctionData({
    abi: AGENT_GUARD_REGISTRY_ABI,
    functionName: "setPaused",
    args: [paused]
  });
}

export function buildBawSignTxCommand(
  contractAddress: string,
  calldata: `0x${string}`,
  label: string
): string {
  const target = contractAddress || "<DEPLOYED_AGENTGUARD_CONTRACT>";
  return `# ${label} via Binance Agentic Wallet CLI (baw)\nbaw wallet sign-tx --chain bsc --to ${target} --value 0 --data ${calldata}`;
}
