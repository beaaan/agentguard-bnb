import { describe, expect, test } from "bun:test";
import { decodeFunctionData } from "viem";
import { AGENT_GUARD_REGISTRY_ABI } from "../src/contracts/agentGuardAbi";
import {
  buildBawSignTxCommand,
  computeTrustReadinessScore,
  encodeAttestAgentCalldata,
  encodeRecordPolicyCheckCalldata,
  encodeRegisterPolicyCalldata,
  encodeSetPausedCalldata,
  evaluateClearance,
  isValidAiHandle
} from "../src/lib/policyEngine";

describe("AgentGuard policyEngine unit tests", () => {
  test("validates .ai handles identically to Solidity _isValidAiHandle", () => {
    expect(isValidAiHandle("0xethra.ai")).toBe(true);
    expect(isValidAiHandle("agent-01.ai")).toBe(true);
    expect(isValidAiHandle("a.ai")).toBe(true);
    expect(isValidAiHandle(".ai")).toBe(false);
    expect(isValidAiHandle("-bad.ai")).toBe(false);
    expect(isValidAiHandle("bad-.ai")).toBe(false);
    expect(isValidAiHandle("Upper.ai")).toBe(false);
    expect(isValidAiHandle("alice.bnb")).toBe(false);
    expect(isValidAiHandle("bad_name.ai")).toBe(false);
  });

  test("evaluates clearance reason codes in strict contract precedence order", () => {
    const basePolicy = {
      handle: "alice.ai",
      capabilityMask: 1 | 2,
      maxTxUsdCents: 25_000,
      dailyBudgetUsdCents: 50_000,
      maxSlippageBps: 50,
      strictAllowlist: true,
      paused: false
    };

    expect(
      evaluateClearance({
        holdsAgentId: false,
        policyRegistered: true,
        policy: basePolicy,
        spentTodayUsdCents: 0,
        quotedUsdCents: 10_000,
        slippageBps: 25,
        requiredScope: 1
      }).reasonCode
    ).toBe(1);

    expect(
      evaluateClearance({
        holdsAgentId: true,
        policyRegistered: true,
        policy: { ...basePolicy, paused: true },
        spentTodayUsdCents: 0,
        quotedUsdCents: 10_000,
        slippageBps: 25,
        requiredScope: 1
      }).reasonCode
    ).toBe(3);

    expect(
      evaluateClearance({
        holdsAgentId: true,
        policyRegistered: true,
        policy: basePolicy,
        spentTodayUsdCents: 0,
        quotedUsdCents: 30_000,
        slippageBps: 25,
        requiredScope: 1
      }).reasonCode
    ).toBe(4);

    expect(
      evaluateClearance({
        holdsAgentId: true,
        policyRegistered: true,
        policy: basePolicy,
        spentTodayUsdCents: 35_000,
        quotedUsdCents: 20_000,
        slippageBps: 25,
        requiredScope: 1
      }).reasonCode
    ).toBe(5);

    expect(
      evaluateClearance({
        holdsAgentId: true,
        policyRegistered: true,
        policy: basePolicy,
        spentTodayUsdCents: 0,
        quotedUsdCents: 10_000,
        slippageBps: 80,
        requiredScope: 1
      }).reasonCode
    ).toBe(6);

    expect(
      evaluateClearance({
        holdsAgentId: true,
        policyRegistered: true,
        policy: basePolicy,
        spentTodayUsdCents: 0,
        quotedUsdCents: 10_000,
        slippageBps: 25,
        requiredScope: 4
      }).reasonCode
    ).toBe(7);

    const ok = evaluateClearance({
      holdsAgentId: true,
      policyRegistered: true,
      policy: basePolicy,
      spentTodayUsdCents: 10_000,
      quotedUsdCents: 20_000,
      slippageBps: 45,
      requiredScope: 1
    });
    expect(ok.allowed).toBe(true);
    expect(ok.reasonCode).toBe(0);
  });

  test("computes deterministic 0-100 trust readiness scores accurately", () => {
    const maxed = computeTrustReadinessScore({
      holdsAgentId: true,
      holdsErc8004: true,
      holdsAgentBadge: true,
      hasOnChainPolicy: true,
      policyPaused: false,
      txCount: 42,
      bnbBalance: 0.25,
      stableBalanceUsd: 500,
      peerTrustScore: 10
    });
    expect(maxed.total).toBe(100);
    expect(maxed.tier).toBe("High assurance");

    const zero = computeTrustReadinessScore({
      holdsAgentId: false,
      holdsErc8004: false,
      holdsAgentBadge: false,
      hasOnChainPolicy: false,
      policyPaused: false,
      txCount: 0,
      bnbBalance: 0,
      stableBalanceUsd: 0,
      peerTrustScore: 0
    });
    expect(zero.total).toBe(0);
    expect(zero.tier).toBe("Unverified");
  });

  test("encodes valid ABI calldata decodable against AgentGuardRegistry ABI", () => {
    const regData = encodeRegisterPolicyCalldata({
      handle: "builder.ai",
      capabilityMask: 19,
      maxTxUsdCents: 25_000,
      dailyBudgetUsdCents: 100_000,
      maxSlippageBps: 50,
      strictAllowlist: true,
      paused: false
    });
    const decodedReg = decodeFunctionData({
      abi: AGENT_GUARD_REGISTRY_ABI,
      data: regData
    });
    expect(decodedReg.functionName).toBe("registerPolicy");
    expect(decodedReg.args?.[0]).toBe("builder.ai");

    const pauseData = encodeSetPausedCalldata(true);
    const decodedPause = decodeFunctionData({
      abi: AGENT_GUARD_REGISTRY_ABI,
      data: pauseData
    });
    expect(decodedPause.functionName).toBe("setPaused");
    expect(decodedPause.args?.[0]).toBe(true);

    const check = encodeRecordPolicyCheckCalldata({
      routeDescriptor: "pancakeswap-v2:WBNB->USDC:0.25@136856200",
      quotedUsdCents: 15_000,
      slippageBps: 30,
      requiredScope: 1
    });
    expect(check.routeHash.startsWith("0x")).toBe(true);
    expect(check.calldata.startsWith("0x")).toBe(true);

    const attest = encodeAttestAgentCalldata({
      targetAgent: "0x12bd869958A6EadB48F962e4c1245a9E79566D73",
      trustLevel: 3,
      categoryLabel: "DEFI_EXECUTION"
    });
    const cmd = buildBawSignTxCommand(
      "0x0000000000000000000000000000000000000001",
      attest,
      "Attest peer"
    );
    expect(cmd).toContain("baw wallet sign-tx --chain bsc --to 0x0000000000000000000000000000000000000001 --value 0 --data 0x");
  });
});
