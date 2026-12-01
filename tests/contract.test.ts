import { describe, expect, test } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import { Common, Hardfork, Mainnet } from "@ethereumjs/common";
import { createEVM, type EVM } from "@ethereumjs/evm";
import { createAddressFromString, hexToBytes } from "@ethereumjs/util";
import {
  decodeErrorResult,
  decodeFunctionResult,
  encodeDeployData,
  encodeFunctionData,
  keccak256,
  toHex
} from "viem";

const artifactsDir = path.resolve(import.meta.dirname, "..", "artifacts");
const mockArtifact = JSON.parse(
  fs.readFileSync(path.join(artifactsDir, "MockAgentID.json"), "utf8")
);
const guardArtifact = JSON.parse(
  fs.readFileSync(path.join(artifactsDir, "AgentGuardRegistry.json"), "utf8")
);

const DEPLOYER = "0x1000000000000000000000000000000000000001";
const ALICE = "0x2000000000000000000000000000000000000002";
const BOB = "0x3000000000000000000000000000000000000003";
const NON_HOLDER = "0x4000000000000000000000000000000000000004";

class LocalEvmHarness {
  evm!: EVM;
  timestamp = 1_796_000_000n; // ~2026-12-01 UTC
  blockNumber = 136_856_200n;

  async init() {
    const common = new Common({ chain: Mainnet, hardfork: Hardfork.Paris });
    this.evm = await createEVM({ common });
  }

  private blockHeader() {
    const ts = this.timestamp;
    const num = this.blockNumber;
    return {
      number: num,
      timestamp: ts,
      coinbase: createAddressFromString(DEPLOYER),
      difficulty: 0n,
      prevRandao: new Uint8Array(32),
      gasLimit: 30_000_000n,
      baseFeePerGas: 0n
    };
  }

  async deploy(abi: readonly unknown[], bytecode: `0x${string}`, args: unknown[] = []) {
    const data = encodeDeployData({ abi, bytecode, args });
    const res = await this.evm.runCall({
      caller: createAddressFromString(DEPLOYER),
      data: hexToBytes(data),
      gasLimit: 10_000_000n,
      block: { header: this.blockHeader() } as never
    });
    if (res.execResult.exceptionError || !res.createdAddress) {
      throw new Error(
        `Deploy failed: ${res.execResult.exceptionError?.error ?? "no address"}`
      );
    }
    return res.createdAddress.toString() as `0x${string}`;
  }

  async call(
    to: `0x${string}`,
    abi: readonly unknown[],
    functionName: string,
    args: unknown[] = [],
    caller: `0x${string}` = ALICE,
    value = 0n
  ) {
    const data = encodeFunctionData({ abi, functionName, args });
    const res = await this.evm.runCall({
      to: createAddressFromString(to),
      caller: createAddressFromString(caller),
      data: hexToBytes(data),
      value,
      gasLimit: 5_000_000n,
      block: { header: this.blockHeader() } as never
    });

    if (res.execResult.exceptionError) {
      const returnHex = toHex(res.execResult.returnValue);
      let decodedName: string | undefined;
      if (returnHex.length >= 10) {
        try {
          const decoded = decodeErrorResult({ abi, data: returnHex });
          decodedName = decoded.errorName;
        } catch {
          decodedName = res.execResult.exceptionError.error;
        }
      }
      return { ok: false as const, errorName: decodedName ?? "revert", returnHex };
    }

    const returnHex = toHex(res.execResult.returnValue);
    let decoded: unknown = undefined;
    if (returnHex !== "0x") {
      decoded = decodeFunctionResult({ abi, functionName, data: returnHex });
    }
    return {
      ok: true as const,
      result: decoded,
      logs: res.execResult.logs ?? [],
      gasUsed: res.execResult.executionGasUsed
    };
  }
}

describe("AgentGuardRegistry smart contract (real EVM execution)", () => {
  async function setupFixture() {
    const h = new LocalEvmHarness();
    await h.init();
    const mockId = await h.deploy(mockArtifact.abi, mockArtifact.bytecode);
    const guard = await h.deploy(guardArtifact.abi, guardArtifact.bytecode, [mockId]);

    // Mint Agent IDs to ALICE and BOB; NON_HOLDER has balance 0
    await h.call(mockId, mockArtifact.abi, "mint", [ALICE], DEPLOYER);
    await h.call(mockId, mockArtifact.abi, "mint", [BOB], DEPLOYER);

    return { h, mockId, guard };
  }

  test("gates policy registration strictly on SPACE ID Agent ID ownership", async () => {
    const { h, guard } = await setupFixture();

    const denied = await h.call(
      guard,
      guardArtifact.abi,
      "registerPolicy",
      ["stranger.ai", 3, 25_000, 100_000, 50, true],
      NON_HOLDER
    );
    expect(denied.ok).toBe(false);
    expect(denied.errorName).toBe("NotAgentIdHolder");

    const ok = await h.call(
      guard,
      guardArtifact.abi,
      "registerPolicy",
      ["alice-agent.ai", 3, 25_000, 100_000, 50, true],
      ALICE
    );
    expect(ok.ok).toBe(true);

    const policy = (await h.call(guard, guardArtifact.abi, "getPolicy", [ALICE], ALICE))
      .result as {
      handle: string;
      clearanceId: bigint;
      maxTxUsdCents: number;
      dailyBudgetUsdCents: number;
      capabilityMask: number;
      maxSlippageBps: number;
      strictAllowlist: boolean;
      paused: boolean;
      registered: boolean;
    };

    expect(policy.registered).toBe(true);
    expect(policy.clearanceId).toBe(1n);
    expect(policy.handle).toBe("alice-agent.ai");
    expect(policy.maxTxUsdCents).toBe(25_000);
    expect(policy.dailyBudgetUsdCents).toBe(100_000);
    expect(policy.maxSlippageBps).toBe(50);
    expect(policy.paused).toBe(false);
  });

  test("rejects malformed handles, invalid budgets, and excessive slippage", async () => {
    const { h, guard } = await setupFixture();

    const badSuffix = await h.call(
      guard,
      guardArtifact.abi,
      "registerPolicy",
      ["alice.eth", 1, 10_000, 50_000, 50, true],
      ALICE
    );
    expect(badSuffix.ok).toBe(false);
    expect(badSuffix.errorName).toBe("InvalidHandle");

    const upperCase = await h.call(
      guard,
      guardArtifact.abi,
      "registerPolicy",
      ["Alice.ai", 1, 10_000, 50_000, 50, true],
      ALICE
    );
    expect(upperCase.ok).toBe(false);
    expect(upperCase.errorName).toBe("InvalidHandle");

    const badBudget = await h.call(
      guard,
      guardArtifact.abi,
      "registerPolicy",
      ["alice.ai", 1, 50_000, 20_000, 50, true],
      ALICE
    );
    expect(badBudget.ok).toBe(false);
    expect(badBudget.errorName).toBe("InvalidBudgetBounds");

    const badSlippage = await h.call(
      guard,
      guardArtifact.abi,
      "registerPolicy",
      ["alice.ai", 1, 10_000, 50_000, 501, true],
      ALICE
    );
    expect(badSlippage.ok).toBe(false);
    expect(badSlippage.errorName).toBe("InvalidSlippageBps");
  });

  test("enforces composable checkClearance, rolling UTC daily budget, and kill switch", async () => {
    const { h, guard } = await setupFixture();

    // Max $250 per tx, $400 daily budget, 50 bps slippage, scope SWAP_DEX (1) | STABLE_PAY (2) = 3
    await h.call(
      guard,
      guardArtifact.abi,
      "registerPolicy",
      ["alice.ai", 3, 25_000, 40_000, 50, true],
      ALICE
    );

    const routeHash = keccak256(toHex("pancakeswap-v2:wbnb-usdc:250"));

    // 1. Valid pre-flight check ($250, 30 bps, SWAP_DEX=1)
    const firstCheck = await h.call(
      guard,
      guardArtifact.abi,
      "recordPolicyCheck",
      [routeHash, 25_000, 30, 1],
      ALICE
    );
    expect(firstCheck.ok).toBe(true);

    // 2. Second $200 tx on same UTC day exceeds $400 daily budget -> DENY_EXCEEDS_DAILY_BUDGET (5)
    const overDaily = (
      await h.call(guard, guardArtifact.abi, "checkClearance", [ALICE, 20_000, 30, 1], ALICE)
    ).result as [boolean, number];
    expect(overDaily).toEqual([false, 5]);

    const overDailyTx = await h.call(
      guard,
      guardArtifact.abi,
      "recordPolicyCheck",
      [routeHash, 20_000, 30, 1],
      ALICE
    );
    expect(overDailyTx.ok).toBe(false);
    expect(overDailyTx.errorName).toBe("ClearanceDenied");

    // 3. Advance to next UTC day -> daily spend resets automatically
    h.timestamp += 86_400n;
    const nextDayCheck = (
      await h.call(guard, guardArtifact.abi, "checkClearance", [ALICE, 20_000, 30, 1], ALICE)
    ).result as [boolean, number];
    expect(nextDayCheck).toEqual([true, 0]);

    // 4. Unauthorized scope GOVERNANCE (4) -> DENY_SCOPE_NOT_ALLOWED (7)
    const wrongScope = (
      await h.call(guard, guardArtifact.abi, "checkClearance", [ALICE, 5_000, 20, 4], ALICE)
    ).result as [boolean, number];
    expect(wrongScope).toEqual([false, 7]);

    // 5. Emergency kill switch -> DENY_PAUSED (3)
    const pauseRes = await h.call(guard, guardArtifact.abi, "setPaused", [true], ALICE);
    expect(pauseRes.ok).toBe(true);

    const whilePaused = (
      await h.call(guard, guardArtifact.abi, "checkClearance", [ALICE, 5_000, 20, 1], ALICE)
    ).result as [boolean, number];
    expect(whilePaused).toEqual([false, 3]);
  });

  test("manages Sybil-resistant peer attestations accurately (create, update, revoke, anti-self)", async () => {
    const { h, guard } = await setupFixture();
    const tag = keccak256(toHex("DEFI_EXECUTION"));

    // Cannot attest self
    const selfAttest = await h.call(
      guard,
      guardArtifact.abi,
      "attestAgent",
      [ALICE, 3, tag],
      ALICE
    );
    expect(selfAttest.ok).toBe(false);
    expect(selfAttest.errorName).toBe("CannotAttestSelf");

    // Cannot attest non-Agent-ID address
    const attestStranger = await h.call(
      guard,
      guardArtifact.abi,
      "attestAgent",
      [NON_HOLDER, 2, tag],
      ALICE
    );
    expect(attestStranger.ok).toBe(false);
    expect(attestStranger.errorName).toBe("NotAgentIdHolder");

    // Alice attests Bob at level 2
    const attestOk = await h.call(
      guard,
      guardArtifact.abi,
      "attestAgent",
      [BOB, 2, tag],
      ALICE
    );
    expect(attestOk.ok).toBe(true);
    expect((await h.call(guard, guardArtifact.abi, "trustScoreOf", [BOB])).result).toBe(2n);
    expect((await h.call(guard, guardArtifact.abi, "attestationCountOf", [BOB])).result).toBe(
      1n
    );

    // Alice upgrades attestation to level 3 -> no double-count!
    await h.call(guard, guardArtifact.abi, "attestAgent", [BOB, 3, tag], ALICE);
    expect((await h.call(guard, guardArtifact.abi, "trustScoreOf", [BOB])).result).toBe(3n);
    expect((await h.call(guard, guardArtifact.abi, "attestationCountOf", [BOB])).result).toBe(
      1n
    );

    // Alice revokes -> cleanly resets to 0
    const revokeOk = await h.call(guard, guardArtifact.abi, "revokeAttestation", [BOB], ALICE);
    expect(revokeOk.ok).toBe(true);
    expect((await h.call(guard, guardArtifact.abi, "trustScoreOf", [BOB])).result).toBe(0n);
    expect((await h.call(guard, guardArtifact.abi, "attestationCountOf", [BOB])).result).toBe(
      0n
    );
  });

  test("rejects accidental BNB transfers (zero-custody / non-payable safety invariant)", async () => {
    const { h, guard } = await setupFixture();

    const withValue = await h.call(
      guard,
      guardArtifact.abi,
      "registerPolicy",
      ["alice.ai", 1, 10_000, 50_000, 50, true],
      ALICE,
      1000n
    );
    expect(withValue.ok).toBe(false);
  });
});
