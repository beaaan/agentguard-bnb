import {
  createPublicClient,
  fallback,
  formatUnits,
  getAddress,
  http,
  isAddress,
  parseAbi,
  parseUnits
} from "viem";
import { bsc } from "viem/chains";
import { AGENT_GUARD_REGISTRY_ABI } from "../contracts/agentGuardAbi";
import {
  AGENT_BADGE_CONTRACT,
  AGENT_BOOK_CONTRACT,
  AGENT_GUARD_CONTRACT,
  BSC_RPC_URLS,
  BSC_TOKENS,
  type BscToken,
  ERC8004_IDENTITY_REGISTRY,
  PANCAKE_V2_ROUTER,
  SPACE_ID_AGENT_ID_REGISTRY,
  SPACE_ID_NAME_API
} from "./constants";
import { computeTrustReadinessScore, type TrustScoreBreakdown } from "./policyEngine";

const ERC721_BALANCE_ABI = parseAbi([
  "function balanceOf(address owner) view returns (uint256)"
]);

const ERC20_BALANCE_ABI = parseAbi([
  "function balanceOf(address owner) view returns (uint256)"
]);

const PANCAKE_ROUTER_ABI = parseAbi([
  "function getAmountsOut(uint256 amountIn, address[] calldata path) view returns (uint256[] memory amounts)"
]);

export const bscPublicClient = createPublicClient({
  chain: bsc,
  transport: fallback(
    BSC_RPC_URLS.map((url) =>
      http(url, {
        timeout: 10_000,
        retryCount: 1
      })
    )
  )
});

export interface OnChainPolicySnapshot {
  handle: string;
  clearanceId: number;
  updatedAt: number;
  maxTxUsdCents: number;
  dailyBudgetUsdCents: number;
  capabilityMask: number;
  maxSlippageBps: number;
  strictAllowlist: boolean;
  paused: boolean;
  registered: boolean;
}

export interface AgentInspectionResult {
  query: string;
  resolvedHandle: string | null;
  address: `0x${string}`;
  holdsAgentId: boolean;
  agentIdBalance: number;
  holdsErc8004: boolean;
  erc8004Balance: number;
  holdsAgentBadge: boolean;
  bnbBalance: number;
  usdcBalance: number;
  usdtBalance: number;
  txCount: number;
  policy: OnChainPolicySnapshot | null;
  spentTodayUsdCents: number;
  peerTrustScore: number;
  peerAttestationCount: number;
  checksRecorded: number;
  score: TrustScoreBreakdown;
  fetchedAtIso: string;
}

export interface EcosystemTelemetry {
  blockNumber: bigint;
  gasPriceGwei: number;
  bnbUsdPrice: number;
  agentBadgeTotalClaimed: number;
  agentBookTotalProfiles: number;
  agentGuardDeployed: boolean;
  agentGuardTotalPolicies: number;
  agentGuardTotalChecks: number;
  agentGuardTotalAttestations: number;
  fetchedAtIso: string;
}

export interface PancakeQuoteResult {
  tokenIn: BscToken["symbol"];
  tokenOut: BscToken["symbol"];
  amountIn: string;
  amountOut: number;
  impliedRate: number;
  quotedUsd: number;
  quotedUsdCents: number;
  path: `0x${string}`[];
  routeLabels: string[];
  routeDescriptor: string;
  blockNumber: bigint;
}

export async function resolveAgentIdDomain(
  domain: string
): Promise<`0x${string}` | null> {
  const normalized = domain.trim().toLowerCase();
  if (!normalized.endsWith(".ai")) return null;

  const url = `${SPACE_ID_NAME_API}?tld=ai&domain=${encodeURIComponent(normalized)}`;
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`SPACE ID lookup failed with HTTP ${res.status}`);
  }
  const data = (await res.json()) as {
    code?: number;
    address?: string;
    msg?: string;
  };
  if (
    data.code === 0 &&
    data.address &&
    isAddress(data.address) &&
    data.address !== "0x0000000000000000000000000000000000000000"
  ) {
    return getAddress(data.address);
  }
  return null;
}

async function safeReadBigInt(fn: () => Promise<bigint>): Promise<bigint> {
  try {
    return await fn();
  } catch {
    return 0n;
  }
}

export async function inspectAgentOnChain(
  rawQuery: string
): Promise<AgentInspectionResult> {
  const trimmed = rawQuery.trim();
  if (!trimmed) {
    throw new Error("Enter a .ai Agent ID handle or a 0x BNB Chain address.");
  }

  let resolvedAddress: `0x${string}`;
  let resolvedHandle: string | null = null;

  if (isAddress(trimmed)) {
    resolvedAddress = getAddress(trimmed);
  } else {
    const candidate = trimmed.toLowerCase().endsWith(".ai")
      ? trimmed.toLowerCase()
      : `${trimmed.toLowerCase()}.ai`;
    const found = await resolveAgentIdDomain(candidate);
    if (!found) {
      throw new Error(
        `No BSC address resolved for "${candidate}" on SPACE ID Agent ID.`
      );
    }
    resolvedAddress = found;
    resolvedHandle = candidate;
  }

  const [
    agentIdBal,
    erc8004Bal,
    badgeBal,
    bnbWei,
    usdcWei,
    usdtWei,
    txCount
  ] = await Promise.all([
    safeReadBigInt(() =>
      bscPublicClient.readContract({
        address: SPACE_ID_AGENT_ID_REGISTRY,
        abi: ERC721_BALANCE_ABI,
        functionName: "balanceOf",
        args: [resolvedAddress]
      })
    ),
    safeReadBigInt(() =>
      bscPublicClient.readContract({
        address: ERC8004_IDENTITY_REGISTRY,
        abi: ERC721_BALANCE_ABI,
        functionName: "balanceOf",
        args: [resolvedAddress]
      })
    ),
    safeReadBigInt(() =>
      bscPublicClient.readContract({
        address: AGENT_BADGE_CONTRACT,
        abi: ERC721_BALANCE_ABI,
        functionName: "balanceOf",
        args: [resolvedAddress]
      })
    ),
    bscPublicClient.getBalance({ address: resolvedAddress }),
    safeReadBigInt(() =>
      bscPublicClient.readContract({
        address: BSC_TOKENS.USDC.address,
        abi: ERC20_BALANCE_ABI,
        functionName: "balanceOf",
        args: [resolvedAddress]
      })
    ),
    safeReadBigInt(() =>
      bscPublicClient.readContract({
        address: BSC_TOKENS.USDT.address,
        abi: ERC20_BALANCE_ABI,
        functionName: "balanceOf",
        args: [resolvedAddress]
      })
    ),
    bscPublicClient.getTransactionCount({ address: resolvedAddress })
  ]);

  let policy: OnChainPolicySnapshot | null = null;
  let spentTodayUsdCents = 0;
  let peerTrustScore = 0;
  let peerAttestationCount = 0;
  let checksRecorded = 0;

  if (AGENT_GUARD_CONTRACT && isAddress(AGENT_GUARD_CONTRACT)) {
    try {
      const [rawPolicy, spendTuple, trustScore, attCount, checkCount] =
        await Promise.all([
          bscPublicClient.readContract({
            address: AGENT_GUARD_CONTRACT,
            abi: AGENT_GUARD_REGISTRY_ABI,
            functionName: "getPolicy",
            args: [resolvedAddress]
          }),
          bscPublicClient.readContract({
            address: AGENT_GUARD_CONTRACT,
            abi: AGENT_GUARD_REGISTRY_ABI,
            functionName: "getDailySpendStatus",
            args: [resolvedAddress]
          }),
          bscPublicClient.readContract({
            address: AGENT_GUARD_CONTRACT,
            abi: AGENT_GUARD_REGISTRY_ABI,
            functionName: "trustScoreOf",
            args: [resolvedAddress]
          }),
          bscPublicClient.readContract({
            address: AGENT_GUARD_CONTRACT,
            abi: AGENT_GUARD_REGISTRY_ABI,
            functionName: "attestationCountOf",
            args: [resolvedAddress]
          }),
          bscPublicClient.readContract({
            address: AGENT_GUARD_CONTRACT,
            abi: AGENT_GUARD_REGISTRY_ABI,
            functionName: "checksByAgent",
            args: [resolvedAddress]
          })
        ]);

      if (rawPolicy.registered) {
        policy = {
          handle: rawPolicy.handle,
          clearanceId: Number(rawPolicy.clearanceId),
          updatedAt: Number(rawPolicy.updatedAt),
          maxTxUsdCents: Number(rawPolicy.maxTxUsdCents),
          dailyBudgetUsdCents: Number(rawPolicy.dailyBudgetUsdCents),
          capabilityMask: Number(rawPolicy.capabilityMask),
          maxSlippageBps: Number(rawPolicy.maxSlippageBps),
          strictAllowlist: rawPolicy.strictAllowlist,
          paused: rawPolicy.paused,
          registered: rawPolicy.registered
        };
        if (!resolvedHandle && rawPolicy.handle) {
          resolvedHandle = rawPolicy.handle;
        }
      }
      spentTodayUsdCents = Number(spendTuple[0]);
      peerTrustScore = Number(trustScore);
      peerAttestationCount = Number(attCount);
      checksRecorded = Number(checkCount);
    } catch {
      // Contract not yet deployed at configured address; fall back gracefully.
    }
  }

  const bnbBalance = Number(formatUnits(bnbWei, 18));
  const usdcBalance = Number(formatUnits(usdcWei, 18));
  const usdtBalance = Number(formatUnits(usdtWei, 18));

  const score = computeTrustReadinessScore({
    holdsAgentId: agentIdBal > 0n,
    holdsErc8004: erc8004Bal > 0n,
    holdsAgentBadge: badgeBal > 0n,
    hasOnChainPolicy: Boolean(policy?.registered),
    policyPaused: Boolean(policy?.paused),
    txCount,
    bnbBalance,
    stableBalanceUsd: usdcBalance + usdtBalance,
    peerTrustScore
  });

  return {
    query: trimmed,
    resolvedHandle,
    address: resolvedAddress,
    holdsAgentId: agentIdBal > 0n,
    agentIdBalance: Number(agentIdBal),
    holdsErc8004: erc8004Bal > 0n,
    erc8004Balance: Number(erc8004Bal),
    holdsAgentBadge: badgeBal > 0n,
    bnbBalance,
    usdcBalance,
    usdtBalance,
    txCount,
    policy,
    spentTodayUsdCents,
    peerTrustScore,
    peerAttestationCount,
    checksRecorded,
    score,
    fetchedAtIso: new Date().toISOString()
  };
}

export async function fetchEcosystemTelemetry(): Promise<EcosystemTelemetry> {
  const [blockNumber, gasPriceWei, wbnbQuote, badgeSlot0, bookSlot1] =
    await Promise.all([
      bscPublicClient.getBlockNumber(),
      bscPublicClient.getGasPrice(),
      bscPublicClient
        .readContract({
          address: PANCAKE_V2_ROUTER,
          abi: PANCAKE_ROUTER_ABI,
          functionName: "getAmountsOut",
          args: [
            parseUnits("1", 18),
            [BSC_TOKENS.WBNB.address, BSC_TOKENS.USDC.address]
          ]
        })
        .catch(() => [parseUnits("1", 18), 0n] as const),
      bscPublicClient
        .getStorageAt({ address: AGENT_BADGE_CONTRACT, slot: "0x0" })
        .catch(() => "0x0"),
      bscPublicClient
        .getStorageAt({ address: AGENT_BOOK_CONTRACT, slot: "0x1" })
        .catch(() => "0x0")
    ]);

  const bnbUsdPrice = Number(formatUnits(wbnbQuote[1] ?? 0n, 18));
  const gasPriceGwei = Number(formatUnits(gasPriceWei, 9));
  const agentBadgeTotalClaimed = badgeSlot0 ? Number(BigInt(badgeSlot0)) : 0;
  const agentBookTotalProfiles = bookSlot1 ? Number(BigInt(bookSlot1)) : 0;

  let agentGuardDeployed = false;
  let agentGuardTotalPolicies = 0;
  let agentGuardTotalChecks = 0;
  let agentGuardTotalAttestations = 0;

  if (AGENT_GUARD_CONTRACT && isAddress(AGENT_GUARD_CONTRACT)) {
    try {
      const [policies, checks, atts] = await Promise.all([
        bscPublicClient.readContract({
          address: AGENT_GUARD_CONTRACT,
          abi: AGENT_GUARD_REGISTRY_ABI,
          functionName: "totalPolicies"
        }),
        bscPublicClient.readContract({
          address: AGENT_GUARD_CONTRACT,
          abi: AGENT_GUARD_REGISTRY_ABI,
          functionName: "totalChecksRecorded"
        }),
        bscPublicClient.readContract({
          address: AGENT_GUARD_CONTRACT,
          abi: AGENT_GUARD_REGISTRY_ABI,
          functionName: "totalAttestationsActive"
        })
      ]);
      agentGuardDeployed = true;
      agentGuardTotalPolicies = Number(policies);
      agentGuardTotalChecks = Number(checks);
      agentGuardTotalAttestations = Number(atts);
    } catch {
      agentGuardDeployed = false;
    }
  }

  return {
    blockNumber,
    gasPriceGwei,
    bnbUsdPrice,
    agentBadgeTotalClaimed,
    agentBookTotalProfiles,
    agentGuardDeployed,
    agentGuardTotalPolicies,
    agentGuardTotalChecks,
    agentGuardTotalAttestations,
    fetchedAtIso: new Date().toISOString()
  };
}

export async function fetchPancakeQuote(params: {
  tokenIn: BscToken["symbol"];
  tokenOut: BscToken["symbol"];
  amountIn: string;
}): Promise<PancakeQuoteResult> {
  const { tokenIn, tokenOut, amountIn } = params;
  if (tokenIn === tokenOut) {
    throw new Error("Input and output tokens must be different.");
  }
  const numericAmount = Number(amountIn);
  if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
    throw new Error("Enter a positive swap amount.");
  }

  const inToken = BSC_TOKENS[tokenIn];
  const outToken = BSC_TOKENS[tokenOut];
  const amountInWei = parseUnits(amountIn, inToken.decimals);

  const path: `0x${string}`[] =
    tokenIn === "WBNB" || tokenOut === "WBNB"
      ? [inToken.address, outToken.address]
      : [inToken.address, BSC_TOKENS.WBNB.address, outToken.address];

  const routeLabels =
    path.length === 2 ? [tokenIn, tokenOut] : [tokenIn, "WBNB", tokenOut];

  const [amounts, blockNumber, usdQuoteWei] = await Promise.all([
    bscPublicClient.readContract({
      address: PANCAKE_V2_ROUTER,
      abi: PANCAKE_ROUTER_ABI,
      functionName: "getAmountsOut",
      args: [amountInWei, path]
    }),
    bscPublicClient.getBlockNumber(),
    inToken.isStable
      ? Promise.resolve(amountInWei)
      : bscPublicClient
          .readContract({
            address: PANCAKE_V2_ROUTER,
            abi: PANCAKE_ROUTER_ABI,
            functionName: "getAmountsOut",
            args: [
              amountInWei,
              tokenIn === "WBNB"
                ? [BSC_TOKENS.WBNB.address, BSC_TOKENS.USDC.address]
                : [
                    inToken.address,
                    BSC_TOKENS.WBNB.address,
                    BSC_TOKENS.USDC.address
                  ]
            ]
          })
          .then((res) => res[res.length - 1] ?? 0n)
  ]);

  const outWei = amounts[amounts.length - 1] ?? 0n;
  const amountOut = Number(formatUnits(outWei, outToken.decimals));
  const quotedUsd = Number(formatUnits(usdQuoteWei, 18));
  const quotedUsdCents = Math.max(1, Math.round(quotedUsd * 100));
  const impliedRate = amountOut / numericAmount;

  return {
    tokenIn,
    tokenOut,
    amountIn,
    amountOut,
    impliedRate,
    quotedUsd,
    quotedUsdCents,
    path,
    routeLabels,
    routeDescriptor: `pancakeswap-v2:${routeLabels.join("->")}:${amountIn}@${blockNumber.toString()}`,
    blockNumber
  };
}
