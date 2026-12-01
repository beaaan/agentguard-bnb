import { useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  Copy,
  ExternalLink,
  Power,
  RefreshCw,
  Search,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Wallet
} from "lucide-react";
import { isAddress } from "viem";
import {
  AGENT_BADGE_CONTRACT,
  AGENT_BOOK_CONTRACT,
  AGENT_GUARD_CONTRACT,
  BSC_CHAIN_ID,
  BSC_TOKENS,
  type BscToken,
  CAPABILITY_SCOPES,
  ERC8004_IDENTITY_REGISTRY,
  EXAMPLE_AGENT_QUERIES,
  PANCAKE_V2_ROUTER,
  SPACE_ID_AGENT_ID_REGISTRY
} from "./lib/constants";
import {
  type AgentInspectionResult,
  type EcosystemTelemetry,
  fetchEcosystemTelemetry,
  fetchPancakeQuote,
  inspectAgentOnChain,
  type PancakeQuoteResult
} from "./lib/bscClient";
import {
  buildBawSignTxCommand,
  encodeAttestAgentCalldata,
  encodeRecordPolicyCheckCalldata,
  encodeRegisterPolicyCalldata,
  encodeSetPausedCalldata,
  evaluateClearance,
  isValidAiHandle,
  type PolicyDraft
} from "./lib/policyEngine";
import {
  connectEip1193Wallet,
  discoverInjectedWallets,
  type DiscoveredWallet,
  sendPreparedTransaction
} from "./lib/wallet";

type ActiveTab = "inspector" | "preflight" | "trust" | "cli";

function shortAddr(addr: string): string {
  if (addr.length < 12) return addr;
  return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
}

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>("inspector");

  // Live BSC ecosystem telemetry
  const [telemetry, setTelemetry] = useState<EcosystemTelemetry | null>(null);
  const [telemetryError, setTelemetryError] = useState<string | null>(null);

  // Wallet state (EIP-6963 + Binance Wallet)
  const [wallets, setWallets] = useState<DiscoveredWallet[]>([]);
  const [showWalletPicker, setShowWalletPicker] = useState(false);
  const [connectedWallet, setConnectedWallet] = useState<DiscoveredWallet | null>(null);
  const [connectedAddress, setConnectedAddress] = useState<`0x${string}` | null>(null);
  const [connectedChainId, setConnectedChainId] = useState<number | null>(null);
  const [walletNotice, setWalletNotice] = useState<string | null>(null);

  // Agent ID Inspector state
  const [queryInput, setQueryInput] = useState("0xethra.ai");
  const [inspection, setInspection] = useState<AgentInspectionResult | null>(null);
  const [inspectLoading, setInspectLoading] = useState(false);
  const [inspectError, setInspectError] = useState<string | null>(null);

  // Guardrail Policy Draft
  const [policyDraft, setPolicyDraft] = useState<PolicyDraft>({
    handle: "0xethra.ai",
    capabilityMask: 1 | 2 | 16,
    maxTxUsdCents: 25_000,
    dailyBudgetUsdCents: 100_000,
    maxSlippageBps: 50,
    strictAllowlist: true,
    paused: false
  });

  // PancakeSwap V2 Pre-Flight state
  const [tokenIn, setTokenIn] = useState<BscToken["symbol"]>("WBNB");
  const [tokenOut, setTokenOut] = useState<BscToken["symbol"]>("USDC");
  const [swapAmount, setSwapAmount] = useState("0.25");
  const [slippageBps, setSlippageBps] = useState(35);
  const [requiredScope, setRequiredScope] = useState(1);
  const [quote, setQuote] = useState<PancakeQuoteResult | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);

  // Peer Attestation state
  const [attestTarget, setAttestTarget] = useState("0x12bd869958A6EadB48F962e4c1245a9E79566D73");
  const [attestLevel, setAttestLevel] = useState(2);
  const [attestCategory, setAttestCategory] = useState("DEFI_EXECUTION");

  // Action feedback
  const [txStatus, setTxStatus] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Discover EIP-6963 & Binance Wallet providers
  useEffect(() => {
    return discoverInjectedWallets(setWallets);
  }, []);

  // Load live BSC Mainnet telemetry and default live Agent ID inspection
  useEffect(() => {
    void refreshTelemetry();
    void runInspect("0xethra.ai");
    void runQuote("WBNB", "USDC", "0.25");
  }, []);

  async function refreshTelemetry() {
    setTelemetryError(null);
    try {
      const live = await fetchEcosystemTelemetry();
      setTelemetry(live);
    } catch (err) {
      setTelemetryError(
        err instanceof Error ? err.message : "Failed to reach BSC Mainnet RPC."
      );
    }
  }

  async function runInspect(target: string) {
    setInspectLoading(true);
    setInspectError(null);
    try {
      const res = await inspectAgentOnChain(target);
      setInspection(res);
      if (res.policy) {
        setPolicyDraft({
          handle: res.policy.handle,
          capabilityMask: res.policy.capabilityMask,
          maxTxUsdCents: res.policy.maxTxUsdCents,
          dailyBudgetUsdCents: res.policy.dailyBudgetUsdCents,
          maxSlippageBps: res.policy.maxSlippageBps,
          strictAllowlist: res.policy.strictAllowlist,
          paused: res.policy.paused
        });
      } else if (res.resolvedHandle) {
        setPolicyDraft((prev) => ({ ...prev, handle: res.resolvedHandle ?? prev.handle }));
      }
    } catch (err) {
      setInspectError(err instanceof Error ? err.message : "Inspection failed.");
    } finally {
      setInspectLoading(false);
    }
  }

  async function runQuote(
    inSym: BscToken["symbol"],
    outSym: BscToken["symbol"],
    amt: string
  ) {
    setQuoteLoading(true);
    setQuoteError(null);
    try {
      const liveQuote = await fetchPancakeQuote({
        tokenIn: inSym,
        tokenOut: outSym,
        amountIn: amt
      });
      setQuote(liveQuote);
    } catch (err) {
      setQuoteError(err instanceof Error ? err.message : "Quote lookup failed.");
      setQuote(null);
    } finally {
      setQuoteLoading(false);
    }
  }

  async function handleConnectWallet(wallet: DiscoveredWallet) {
    setWalletNotice(null);
    try {
      const result = await connectEip1193Wallet(wallet);
      setConnectedWallet(wallet);
      setConnectedAddress(result.address);
      setConnectedChainId(result.chainId);
      setShowWalletPicker(false);
      setQueryInput(result.address);
      void runInspect(result.address);
    } catch (err) {
      setWalletNotice(err instanceof Error ? err.message : "Wallet connection rejected.");
    }
  }

  function handleDisconnect() {
    setConnectedWallet(null);
    setConnectedAddress(null);
    setConnectedChainId(null);
    setWalletNotice(null);
  }

  function toggleScopeBit(bit: number) {
    setPolicyDraft((prev) => {
      const next = (prev.capabilityMask & bit) === bit
        ? prev.capabilityMask & ~bit
        : prev.capabilityMask | bit;
      return { ...prev, capabilityMask: next === 0 ? bit : next };
    });
  }

  async function copyText(key: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      setCopiedKey(null);
    }
  }

  const handleValid = isValidAiHandle(policyDraft.handle);
  const budgetValid =
    policyDraft.maxTxUsdCents > 0 &&
    policyDraft.dailyBudgetUsdCents >= policyDraft.maxTxUsdCents &&
    policyDraft.maxSlippageBps >= 0 &&
    policyDraft.maxSlippageBps <= 500;

  const registerCalldata = useMemo(() => {
    if (!handleValid || !budgetValid) return null;
    try {
      return encodeRegisterPolicyCalldata(policyDraft);
    } catch {
      return null;
    }
  }, [policyDraft, handleValid, budgetValid]);

  const pauseCalldata = useMemo(
    () => encodeSetPausedCalldata(!policyDraft.paused),
    [policyDraft.paused]
  );

  const clearanceEval = useMemo(() => {
    return evaluateClearance({
      holdsAgentId: inspection?.holdsAgentId ?? false,
      policyRegistered: true,
      policy: policyDraft,
      spentTodayUsdCents: inspection?.spentTodayUsdCents ?? 0,
      quotedUsdCents: quote?.quotedUsdCents ?? 0,
      slippageBps,
      requiredScope
    });
  }, [inspection, policyDraft, quote, slippageBps, requiredScope]);

  const preflightEncoded = useMemo(() => {
    if (!quote) return null;
    return encodeRecordPolicyCheckCalldata({
      routeDescriptor: quote.routeDescriptor,
      quotedUsdCents: quote.quotedUsdCents,
      slippageBps,
      requiredScope
    });
  }, [quote, slippageBps, requiredScope]);

  const attestCalldata = useMemo(() => {
    if (!isAddress(attestTarget)) return null;
    return encodeAttestAgentCalldata({
      targetAgent: attestTarget,
      trustLevel: attestLevel,
      categoryLabel: attestCategory
    });
  }, [attestTarget, attestLevel, attestCategory]);

  async function submitOnChain(data: `0x${string}`, label: string) {
    setTxStatus(null);
    if (!AGENT_GUARD_CONTRACT || !isAddress(AGENT_GUARD_CONTRACT)) {
      setTxStatus({
        kind: "err",
        text: "Set VITE_AGENTGUARD_CONTRACT to your deployed BSC Mainnet AgentGuardRegistry address to broadcast, or copy the baw CLI command below."
      });
      return;
    }
    if (!connectedWallet || !connectedAddress) {
      setShowWalletPicker(true);
      setTxStatus({
        kind: "err",
        text: "Connect Binance Wallet or an injected EVM wallet to sign this transaction."
      });
      return;
    }
    try {
      const hash = await sendPreparedTransaction({
        provider: connectedWallet.provider,
        account: connectedAddress,
        to: AGENT_GUARD_CONTRACT,
        data
      });
      setTxStatus({
        kind: "ok",
        text: `${label} submitted on BNB Smart Chain: ${hash}`
      });
      void refreshTelemetry();
    } catch (err) {
      setTxStatus({
        kind: "err",
        text: err instanceof Error ? err.message : `${label} transaction rejected.`
      });
    }
  }

  return (
    <div>
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <span className="brand-mark" aria-hidden="true">
              <Shield size={16} strokeWidth={2.4} />
            </span>
            <span className="brand-wordmark">AgentGuard</span>
          </div>

          <nav className="nav-tabs" role="tablist" aria-label="Workbench views">
            <button
              type="button"
              role="tab"
              className="nav-tab"
              aria-selected={activeTab === "inspector"}
              onClick={() => setActiveTab("inspector")}
            >
              Inspector &amp; guardrails
            </button>
            <button
              type="button"
              role="tab"
              className="nav-tab"
              aria-selected={activeTab === "preflight"}
              onClick={() => setActiveTab("preflight")}
            >
              DeFi pre-flight
            </button>
            <button
              type="button"
              role="tab"
              className="nav-tab"
              aria-selected={activeTab === "trust"}
              onClick={() => setActiveTab("trust")}
            >
              Peer trust
            </button>
            <button
              type="button"
              role="tab"
              className="nav-tab"
              aria-selected={activeTab === "cli"}
              onClick={() => setActiveTab("cli")}
            >
              Agentic CLI
            </button>
          </nav>

          <div className="topbar-right">
            <div className="chain-readout tabular">
              {telemetry ? (
                <>
                  BSC <strong>#{telemetry.blockNumber.toLocaleString()}</strong> · BNB{" "}
                  <strong>${telemetry.bnbUsdPrice.toFixed(2)}</strong>
                </>
              ) : (
                "Connecting to BSC..."
              )}
            </div>

            {connectedAddress ? (
              <button
                type="button"
                className="btn-secondary tabular"
                onClick={handleDisconnect}
                title="Disconnect wallet"
              >
                <Wallet size={15} />
                {shortAddr(connectedAddress)}
                {connectedChainId && connectedChainId !== BSC_CHAIN_ID ? " (Switch BSC)" : ""}
              </button>
            ) : (
              <button
                type="button"
                className="btn-primary"
                onClick={() => setShowWalletPicker((v) => !v)}
              >
                <Wallet size={15} />
                Connect Binance Wallet
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="workspace">
        {showWalletPicker && (
          <section className="wallet-picker" aria-label="Wallet selector">
            <div>
              <strong>Select a browser wallet (EIP-6963)</strong>
              <div className="field-hint">
                Transactions are always confirmed in your own wallet. Never uses QR pairing or key collection.
              </div>
            </div>
            <div className="wallet-picker-list">
              {wallets.length > 0 ? (
                wallets.map((w) => (
                  <button
                    key={w.id}
                    type="button"
                    className={w.isBinance ? "btn-primary" : "btn-secondary"}
                    onClick={() => handleConnectWallet(w)}
                  >
                    <Wallet size={14} />
                    {w.name}
                  </button>
                ))
              ) : (
                <span className="field-hint">
                  No injected browser wallet detected. Install Binance Wallet extension or use the Agentic CLI tab with{" "}
                  <code>baw</code>.
                </span>
              )}
            </div>
          </section>
        )}

        {walletNotice && <div className="notice-bar notice-error">{walletNotice}</div>}
        {telemetryError && <div className="notice-bar notice-error">{telemetryError}</div>}
        {txStatus && (
          <div
            className={`notice-bar ${txStatus.kind === "ok" ? "notice-success" : "notice-error"}`}
          >
            {txStatus.text}
          </div>
        )}

        <section className="workspace-header">
          <div>
            <h1>Verifiable guardrails for BNB Chain Agent IDs</h1>
            <p className="workspace-subtitle">
              Inspect live SPACE ID Agent ID (.ai) and ERC-8004 identities on BSC Mainnet, publish
              scoped DeFi spend limits with a 1-tx kill switch, and verify PancakeSwap quotes before
              your agent signs.
            </p>
          </div>

          <div className="telemetry-strip tabular">
            <div className="telemetry-metric">
              <span className="telemetry-label">BSC gas price</span>
              <span className="telemetry-value">
                {telemetry ? `${telemetry.gasPriceGwei.toFixed(2)} Gwei` : "..."}
              </span>
            </div>
            <div className="telemetry-metric">
              <span className="telemetry-label">AgentBadge holders</span>
              <span className="telemetry-value">
                {telemetry ? telemetry.agentBadgeTotalClaimed.toLocaleString() : "..."}
              </span>
            </div>
            <div className="telemetry-metric">
              <span className="telemetry-label">AgentGuard policies</span>
              <span className="telemetry-value">
                {telemetry
                  ? telemetry.agentGuardDeployed
                    ? telemetry.agentGuardTotalPolicies.toLocaleString()
                    : "Ready"
                  : "..."}
              </span>
            </div>
          </div>
        </section>

        {activeTab === "inspector" && (
          <div className="grid-two">
            <section className="panel">
              <div className="panel-head">
                <div>
                  <h2>Live Agent ID &amp; ERC-8004 inspector</h2>
                  <p>
                    Reads SPACE ID Name API and BNB Smart Chain Mainnet RPC directly with zero mocked
                    records.
                  </p>
                </div>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => {
                    void refreshTelemetry();
                    void runInspect(queryInput);
                  }}
                  disabled={inspectLoading}
                >
                  <RefreshCw size={14} />
                  Refresh
                </button>
              </div>

              <form
                className="search-bar"
                onSubmit={(e) => {
                  e.preventDefault();
                  void runInspect(queryInput);
                }}
              >
                <input
                  type="text"
                  className="input"
                  aria-label="Agent ID handle or BSC address"
                  placeholder="Enter name.ai or 0x... BSC address"
                  value={queryInput}
                  onChange={(e) => setQueryInput(e.target.value)}
                />
                <button type="submit" className="btn-primary" disabled={inspectLoading}>
                  <Search size={15} />
                  {inspectLoading ? "Reading BSC..." : "Inspect"}
                </button>
              </form>

              <div className="quick-links">
                <span>Live mainnet lookups:</span>
                {EXAMPLE_AGENT_QUERIES.map((ex) => (
                  <button
                    key={ex.query}
                    type="button"
                    className="inline-link-btn"
                    onClick={() => {
                      setQueryInput(ex.query);
                      void runInspect(ex.query);
                    }}
                  >
                    {ex.label}
                  </button>
                ))}
              </div>

              {inspectError && <div className="notice-bar notice-error">{inspectError}</div>}

              {inspection && (
                <div>
                  <div className="score-banner">
                    <div style={{ flex: 1 }}>
                      <div className="score-primary tabular">
                        <span className="score-number">{inspection.score.total}</span>
                        <span className="score-max">/ 100 readiness</span>
                        <span
                          className={`status-cell ${
                            inspection.holdsAgentId ? "status-clear" : "status-deny"
                          }`}
                        >
                          {inspection.holdsAgentId ? (
                            <ShieldCheck size={14} />
                          ) : (
                            <ShieldAlert size={14} />
                          )}
                          {inspection.score.tier}
                        </span>
                      </div>
                      <div className="score-bar-track" aria-hidden="true">
                        <div
                          className="score-bar-fill"
                          style={{ width: `${inspection.score.total}%` }}
                        />
                      </div>
                    </div>
                  </div>

                  <table className="data-table tabular">
                    <tbody>
                      <tr>
                        <th>Resolved identity</th>
                        <td>
                          {inspection.resolvedHandle ? (
                            <strong>{inspection.resolvedHandle}</strong>
                          ) : (
                            "Direct BSC address"
                          )}
                          <div className="mono field-hint">
                            <a
                              href={`https://bscscan.com/address/${inspection.address}`}
                              target="_blank"
                              rel="noreferrer"
                            >
                              {inspection.address} <ExternalLink size={12} />
                            </a>
                          </div>
                        </td>
                      </tr>
                      <tr>
                        <th>SPACE ID Agent ID</th>
                        <td>
                          <span
                            className={`status-cell ${
                              inspection.holdsAgentId ? "status-clear" : "status-deny"
                            }`}
                          >
                            {inspection.holdsAgentId
                              ? `Verified (${inspection.agentIdBalance} NFT)`
                              : "Not held"}
                          </span>
                        </td>
                      </tr>
                      <tr>
                        <th>ERC-8004 identity</th>
                        <td>
                          <span
                            className={`status-cell ${
                              inspection.holdsErc8004 ? "status-clear" : "status-warn"
                            }`}
                          >
                            {inspection.holdsErc8004
                              ? `Registered (${inspection.erc8004Balance} AGENT)`
                              : "Not minted"}
                          </span>
                        </td>
                      </tr>
                      <tr>
                        <th>Live BSC balances</th>
                        <td>
                          {inspection.bnbBalance.toFixed(5)} BNB ·{" "}
                          {inspection.usdcBalance.toFixed(2)} USDC ·{" "}
                          {inspection.usdtBalance.toFixed(2)} USDT
                          <div className="field-hint">
                            {inspection.txCount.toLocaleString()} outgoing transactions ·{" "}
                            {inspection.holdsAgentBadge ? "Holds AgentBadge" : "No AgentBadge"}
                          </div>
                        </td>
                      </tr>
                    </tbody>
                  </table>

                  <h3
                    style={{
                      fontSize: "var(--text-body)",
                      fontWeight: 700,
                      margin: "1.1rem 0 0.45rem"
                    }}
                  >
                    Deterministic trust score breakdown
                  </h3>
                  <table className="data-table tabular">
                    <thead>
                      <tr>
                        <th>Signal</th>
                        <th>Points</th>
                        <th>Live on-chain evidence</th>
                      </tr>
                    </thead>
                    <tbody>
                      {inspection.score.items.map((item) => (
                        <tr key={item.label}>
                          <td>{item.label}</td>
                          <td style={{ whiteSpace: "nowrap" }}>
                            <strong>{item.earned}</strong> / {item.max}
                          </td>
                          <td className="field-hint">{item.detail}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section className="panel">
              <div className="panel-head">
                <div>
                  <h2>Scoped guardrail policy &amp; kill switch</h2>
                  <p>
                    Configure non-custodial limits written to AgentGuardRegistry. Only Agent ID
                    holders can register or pause their policy.
                  </p>
                </div>
              </div>

              <div className="form-grid">
                <div className="field field-full">
                  <label htmlFor="policy-handle">Agent ID handle (.ai)</label>
                  <input
                    id="policy-handle"
                    className="input"
                    value={policyDraft.handle}
                    onChange={(e) =>
                      setPolicyDraft((p) => ({ ...p, handle: e.target.value.toLowerCase() }))
                    }
                    placeholder="yourname.ai"
                  />
                  {!handleValid && (
                    <span className="field-hint" style={{ color: "var(--status-deny)" }}>
                      Must be lowercase alphanumeric or hyphen ending in .ai (4 to 64 chars).
                    </span>
                  )}
                </div>

                <div className="field">
                  <label htmlFor="max-tx-usd">Max per-transaction cap (USD)</label>
                  <input
                    id="max-tx-usd"
                    type="number"
                    min={1}
                    max={1000000}
                    className="input tabular"
                    value={(policyDraft.maxTxUsdCents / 100).toString()}
                    onChange={(e) =>
                      setPolicyDraft((p) => ({
                        ...p,
                        maxTxUsdCents: Math.max(0, Math.round(Number(e.target.value || 0) * 100))
                      }))
                    }
                  />
                </div>

                <div className="field">
                  <label htmlFor="daily-budget-usd">Rolling 24h UTC budget (USD)</label>
                  <input
                    id="daily-budget-usd"
                    type="number"
                    min={1}
                    max={5000000}
                    className="input tabular"
                    value={(policyDraft.dailyBudgetUsdCents / 100).toString()}
                    onChange={(e) =>
                      setPolicyDraft((p) => ({
                        ...p,
                        dailyBudgetUsdCents: Math.max(
                          0,
                          Math.round(Number(e.target.value || 0) * 100)
                        )
                      }))
                    }
                  />
                </div>

                <div className="field">
                  <label htmlFor="max-slippage">Max slippage ceiling (bps, max 500)</label>
                  <input
                    id="max-slippage"
                    type="number"
                    min={1}
                    max={500}
                    className="input tabular"
                    value={policyDraft.maxSlippageBps}
                    onChange={(e) =>
                      setPolicyDraft((p) => ({
                        ...p,
                        maxSlippageBps: Math.min(500, Math.max(0, Number(e.target.value || 0)))
                      }))
                    }
                  />
                  <span className="field-hint tabular">
                    {(policyDraft.maxSlippageBps / 100).toFixed(2)}% max allowed slippage
                  </span>
                </div>

                <div className="field">
                  <label htmlFor="strict-allowlist">Protocol allowlist mode</label>
                  <select
                    id="strict-allowlist"
                    className="select"
                    value={policyDraft.strictAllowlist ? "strict" : "open"}
                    onChange={(e) =>
                      setPolicyDraft((p) => ({
                        ...p,
                        strictAllowlist: e.target.value === "strict"
                      }))
                    }
                  >
                    <option value="strict">Strict (allowlisted BSC)</option>
                    <option value="open">Open (caps only)</option>
                  </select>
                </div>
              </div>

              <div className="field">
                <label>Permitted agent capabilities (bitmask: 0x{policyDraft.capabilityMask.toString(16)})</label>
                <div className="scope-grid">
                  {CAPABILITY_SCOPES.map((scope) => {
                    const checked = (policyDraft.capabilityMask & scope.bit) === scope.bit;
                    return (
                      <label key={scope.key} className="scope-item">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleScopeBit(scope.bit)}
                        />
                        <span>
                          <span className="scope-title">{scope.label}</span>
                          <span className="scope-desc">{scope.description}</span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="action-row">
                <button
                  type="button"
                  className="btn-primary"
                  disabled={!registerCalldata}
                  onClick={() =>
                    registerCalldata && submitOnChain(registerCalldata, "registerPolicy")
                  }
                >
                  <ShieldCheck size={15} />
                  Publish policy on BSC
                </button>

                <button
                  type="button"
                  className="btn-danger"
                  onClick={() =>
                    setPolicyDraft((p) => ({ ...p, paused: !p.paused }))
                  }
                >
                  <Power size={15} />
                  {policyDraft.paused ? "Resume kill switch" : "Test kill switch"}
                </button>

                {registerCalldata && (
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() =>
                      copyText(
                        "register",
                        buildBawSignTxCommand(
                          AGENT_GUARD_CONTRACT,
                          registerCalldata,
                          `Register AgentGuard policy for ${policyDraft.handle}`
                        )
                      )
                    }
                  >
                    <Copy size={14} />
                    {copiedKey === "register" ? "Copied baw cmd" : "Copy baw CLI"}
                  </button>
                )}
              </div>

              {registerCalldata && (
                <div style={{ marginTop: "1rem" }}>
                  <span className="field-hint">
                    Encoded <code>registerPolicy</code> ABI calldata (0 BNB value, zero token approvals):
                  </span>
                  <pre className="code-block">{registerCalldata}</pre>
                </div>
              )}
            </section>
          </div>
        )}

        {activeTab === "preflight" && (
          <div className="grid-two">
            <section className="panel">
              <div className="panel-head">
                <div>
                  <h2>Live PancakeSwap V2 quote simulator</h2>
                  <p>
                    Calls PancakeRouterV2.getAmountsOut directly on BNB Smart Chain Mainnet and
                    checks your Agent ID policy before signing.
                  </p>
                </div>
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={quoteLoading}
                  onClick={() => void runQuote(tokenIn, tokenOut, swapAmount)}
                >
                  <RefreshCw size={14} />
                  {quoteLoading ? "Quoting..." : "Refresh quote"}
                </button>
              </div>

              <div className="form-grid">
                <div className="field">
                  <label htmlFor="token-in">Sell token (BSC Mainnet)</label>
                  <select
                    id="token-in"
                    className="select"
                    value={tokenIn}
                    onChange={(e) => {
                      const nextIn = e.target.value as BscToken["symbol"];
                      const nextOut = nextIn === tokenOut ? (nextIn === "USDC" ? "WBNB" : "USDC") : tokenOut;
                      setTokenIn(nextIn);
                      setTokenOut(nextOut);
                      void runQuote(nextIn, nextOut, swapAmount);
                    }}
                  >
                    {Object.values(BSC_TOKENS).map((t) => (
                      <option key={t.symbol} value={t.symbol}>
                        {t.symbol} ({t.name})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="field">
                  <label htmlFor="token-out">Buy token (BSC Mainnet)</label>
                  <select
                    id="token-out"
                    className="select"
                    value={tokenOut}
                    onChange={(e) => {
                      const nextOut = e.target.value as BscToken["symbol"];
                      setTokenOut(nextOut);
                      void runQuote(tokenIn, nextOut, swapAmount);
                    }}
                  >
                    {Object.values(BSC_TOKENS)
                      .filter((t) => t.symbol !== tokenIn)
                      .map((t) => (
                        <option key={t.symbol} value={t.symbol}>
                          {t.symbol} ({t.name})
                        </option>
                      ))}
                  </select>
                </div>

                <div className="field">
                  <label htmlFor="swap-amount">Amount in ({tokenIn})</label>
                  <input
                    id="swap-amount"
                    type="number"
                    step="0.05"
                    min="0.001"
                    className="input tabular"
                    value={swapAmount}
                    onChange={(e) => setSwapAmount(e.target.value)}
                    onBlur={() => void runQuote(tokenIn, tokenOut, swapAmount)}
                  />
                </div>

                <div className="field">
                  <label htmlFor="sim-slippage">Requested slippage (bps)</label>
                  <input
                    id="sim-slippage"
                    type="number"
                    min="1"
                    max="500"
                    className="input tabular"
                    value={slippageBps}
                    onChange={(e) => setSlippageBps(Math.max(0, Number(e.target.value || 0)))}
                  />
                </div>

                <div className="field field-full">
                  <label htmlFor="req-scope">Required capability scope</label>
                  <select
                    id="req-scope"
                    className="select"
                    value={requiredScope}
                    onChange={(e) => setRequiredScope(Number(e.target.value))}
                  >
                    {CAPABILITY_SCOPES.map((s) => (
                      <option key={s.key} value={s.bit}>
                        {s.label} (bit {s.bit})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="action-row" style={{ marginBottom: "1rem" }}>
                <button
                  type="button"
                  className="btn-primary"
                  disabled={quoteLoading}
                  onClick={() => void runQuote(tokenIn, tokenOut, swapAmount)}
                >
                  Fetch live BSC quote
                </button>
              </div>

              {quoteError && <div className="notice-bar notice-error">{quoteError}</div>}

              {quote && (
                <table className="data-table tabular">
                  <tbody>
                    <tr>
                      <th>Estimated output</th>
                      <td>
                        <strong>
                          {quote.amountOut.toLocaleString(undefined, {
                            maximumFractionDigits: 6
                          })}{" "}
                          {quote.tokenOut}
                        </strong>
                      </td>
                    </tr>
                    <tr>
                      <th>Implied execution rate</th>
                      <td>
                        1 {quote.tokenIn} ={" "}
                        {quote.impliedRate.toLocaleString(undefined, {
                          maximumFractionDigits: 6
                        })}{" "}
                        {quote.tokenOut}
                      </td>
                    </tr>
                    <tr>
                      <th>Live USD notional</th>
                      <td>
                        <strong>${quote.quotedUsd.toFixed(2)} USD</strong> ({quote.quotedUsdCents}{" "}
                        cents)
                      </td>
                    </tr>
                    <tr>
                      <th>PancakeSwap V2 path</th>
                      <td>
                        {quote.routeLabels.join(" -> ")} (BSC block #{quote.blockNumber.toLocaleString()})
                      </td>
                    </tr>
                  </tbody>
                </table>
              )}
            </section>

            <section className="panel">
              <div className="panel-head">
                <div>
                  <h2>Guardrail clearance verdict</h2>
                  <p>
                    Mirrors AgentGuardRegistry.checkClearance() exactly before recording a
                    compliance receipt on-chain.
                  </p>
                </div>
                <span
                  className={`status-cell ${
                    clearanceEval.allowed ? "status-clear" : "status-deny"
                  }`}
                >
                  {clearanceEval.allowed ? (
                    <CheckCircle2 size={15} />
                  ) : (
                    <ShieldAlert size={15} />
                  )}
                  {clearanceEval.label}
                </span>
              </div>

              <div
                className={`notice-bar ${
                  clearanceEval.allowed ? "notice-success" : "notice-error"
                }`}
              >
                <strong>Reason code {clearanceEval.reasonCode}:</strong> {clearanceEval.detail}
              </div>

              <table className="data-table tabular">
                <thead>
                  <tr>
                    <th>Guardrail check</th>
                    <th>Status</th>
                    <th>Measured vs policy</th>
                  </tr>
                </thead>
                <tbody>
                  {clearanceEval.checks.map((c) => (
                    <tr key={c.id}>
                      <td>{c.label}</td>
                      <td>
                        <span
                          className={`status-cell ${c.passed ? "status-clear" : "status-deny"}`}
                        >
                          {c.passed ? "Pass" : "Fail"}
                        </span>
                      </td>
                      <td className="field-hint">{c.summary}</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {preflightEncoded && (
                <div style={{ marginTop: "1rem" }}>
                  <div className="action-row">
                    <button
                      type="button"
                      className="btn-primary"
                      disabled={!clearanceEval.allowed}
                      onClick={() =>
                        submitOnChain(preflightEncoded.calldata, "recordPolicyCheck")
                      }
                    >
                      <ShieldCheck size={15} />
                      Record compliance receipt
                    </button>

                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={() =>
                        copyText(
                          "preflight",
                          buildBawSignTxCommand(
                            AGENT_GUARD_CONTRACT,
                            preflightEncoded.calldata,
                            `Record pre-flight check for ${quote?.routeLabels.join("->")}`
                          )
                        )
                      }
                    >
                      <Copy size={14} />
                      {copiedKey === "preflight" ? "Copied baw cmd" : "Copy baw CLI"}
                    </button>
                  </div>

                  <pre className="code-block">
                    {`routeHash: ${preflightEncoded.routeHash}\ncalldata:  ${preflightEncoded.calldata}`}
                  </pre>
                </div>
              )}
            </section>
          </div>
        )}

        {activeTab === "trust" && (
          <div className="grid-equal">
            <section className="panel">
              <div className="panel-head">
                <div>
                  <h2>Sybil-resistant peer attestation</h2>
                  <p>
                    Only verified SPACE ID Agent ID holders can attest another Agent ID holder.
                    Self-attestation is blocked on-chain.
                  </p>
                </div>
              </div>

              <div className="form-grid">
                <div className="field field-full">
                  <label htmlFor="attest-target">Target Agent ID address (BSC)</label>
                  <input
                    id="attest-target"
                    className="input mono"
                    value={attestTarget}
                    onChange={(e) => setAttestTarget(e.target.value.trim())}
                    placeholder="0x..."
                  />
                </div>

                <div className="field">
                  <label htmlFor="attest-level">Trust level (1 to 3)</label>
                  <select
                    id="attest-level"
                    className="select"
                    value={attestLevel}
                    onChange={(e) => setAttestLevel(Number(e.target.value))}
                  >
                    <option value={1}>Level 1 (Observed counterparty)</option>
                    <option value={2}>Level 2 (Verified peer agent)</option>
                    <option value={3}>Level 3 (Core ecosystem operator)</option>
                  </select>
                </div>

                <div className="field">
                  <label htmlFor="attest-cat">Category tag</label>
                  <select
                    id="attest-cat"
                    className="select"
                    value={attestCategory}
                    onChange={(e) => setAttestCategory(e.target.value)}
                  >
                    <option value="DEFI_EXECUTION">DEFI_EXECUTION</option>
                    <option value="DATA_RESEARCH">DATA_RESEARCH</option>
                    <option value="PAYMENT_SETTLEMENT">PAYMENT_SETTLEMENT</option>
                    <option value="SECURITY_AUDITOR">SECURITY_AUDITOR</option>
                  </select>
                </div>
              </div>

              <div className="action-row">
                <button
                  type="button"
                  className="btn-primary"
                  disabled={!attestCalldata}
                  onClick={() => attestCalldata && submitOnChain(attestCalldata, "attestAgent")}
                >
                  <ShieldCheck size={15} />
                  Submit peer attestation
                </button>
                {attestCalldata && (
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() =>
                      copyText(
                        "attest",
                        buildBawSignTxCommand(
                          AGENT_GUARD_CONTRACT,
                          attestCalldata,
                          `Attest peer agent ${attestTarget}`
                        )
                      )
                    }
                  >
                    <Copy size={14} />
                    {copiedKey === "attest" ? "Copied" : "Copy baw CLI"}
                  </button>
                )}
              </div>

              {attestCalldata && <pre className="code-block">{attestCalldata}</pre>}
            </section>

            <section className="panel">
              <div className="panel-head">
                <div>
                  <h2>Verified BNB Chain contracts</h2>
                  <p>
                    Every address below is queried live against BNB Smart Chain Mainnet (chainId 56).
                  </p>
                </div>
              </div>

              <table className="data-table tabular">
                <thead>
                  <tr>
                    <th>Registry / protocol</th>
                    <th>Mainnet address</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>SPACE ID Agent ID (.ai)</td>
                    <td className="mono">
                      <a
                        href={`https://bscscan.com/address/${SPACE_ID_AGENT_ID_REGISTRY}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {SPACE_ID_AGENT_ID_REGISTRY}
                      </a>
                    </td>
                  </tr>
                  <tr>
                    <td>ERC-8004 AgentIdentity</td>
                    <td className="mono">
                      <a
                        href={`https://bscscan.com/address/${ERC8004_IDENTITY_REGISTRY}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {ERC8004_IDENTITY_REGISTRY}
                      </a>
                    </td>
                  </tr>
                  <tr>
                    <td>PancakeSwap Router V2</td>
                    <td className="mono">
                      <a
                        href={`https://bscscan.com/address/${PANCAKE_V2_ROUTER}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {PANCAKE_V2_ROUTER}
                      </a>
                    </td>
                  </tr>
                  <tr>
                    <td>AgentBadge benchmark</td>
                    <td className="mono">
                      <a
                        href={`https://bscscan.com/address/${AGENT_BADGE_CONTRACT}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {shortAddr(AGENT_BADGE_CONTRACT)} (
                        {telemetry ? `${telemetry.agentBadgeTotalClaimed} claimed` : "..."})
                      </a>
                    </td>
                  </tr>
                  <tr>
                    <td>AgentBook benchmark</td>
                    <td className="mono">
                      <a
                        href={`https://bscscan.com/address/${AGENT_BOOK_CONTRACT}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {shortAddr(AGENT_BOOK_CONTRACT)} (
                        {telemetry ? `${telemetry.agentBookTotalProfiles} profiles` : "..."})
                      </a>
                    </td>
                  </tr>
                  <tr>
                    <td>AgentGuardRegistry</td>
                    <td className="mono">
                      {AGENT_GUARD_CONTRACT ? (
                        <a
                          href={`https://bscscan.com/address/${AGENT_GUARD_CONTRACT}#code`}
                          target="_blank"
                          rel="noreferrer"
                        >
                          {AGENT_GUARD_CONTRACT}
                        </a>
                      ) : (
                        "Configured via VITE_AGENTGUARD_CONTRACT after mainnet deploy"
                      )}
                    </td>
                  </tr>
                </tbody>
              </table>
            </section>
          </div>
        )}

        {activeTab === "cli" && (
          <div className="grid-equal">
            <section className="panel">
              <div className="panel-head">
                <div>
                  <h2>Binance Agentic Wallet (baw) commands</h2>
                  <p>
                    Run directly from autonomous agents using the official @binance/agentic-wallet
                    CLI and our bundled skills/agentguard-bsc/SKILL.md.
                  </p>
                </div>
                <Terminal size={18} />
              </div>

              <pre className="code-block">
{`# 1. Verify your Agent ID (.ai) claim status
baw wallet agent-id --json

# 2. Resolve a counterparty Agent ID before transfer or attestation
baw wallet resolve-domain --domain ${policyDraft.handle || "0xethra.ai"}

# 3. Publish your AgentGuard guardrail policy (0 BNB value, zero approvals)
${
  registerCalldata
    ? buildBawSignTxCommand(
        AGENT_GUARD_CONTRACT,
        registerCalldata,
        "Register AgentGuard policy"
      )
    : "# Fix handle or budget fields in Inspector tab to generate calldata"
}

# 4. Toggle emergency kill switch in 1 transaction
${buildBawSignTxCommand(AGENT_GUARD_CONTRACT, pauseCalldata, "Toggle emergency kill switch")}`}
              </pre>
            </section>

            <section className="panel">
              <div className="panel-head">
                <div>
                  <h2>Security &amp; hackathon compliance audit</h2>
                  <p>
                    Engineered to satisfy every Binance Wallet Agent ID Hackathon safety red line by
                    construction.
                  </p>
                </div>
              </div>

              <table className="data-table">
                <tbody>
                  <tr>
                    <th>Zero fund custody</th>
                    <td>
                      AgentGuardRegistry has zero payable functions, holds zero BNB or ERC-20
                      balances, and never requests token approvals.
                    </td>
                  </tr>
                  <tr>
                    <th>Immutable &amp; ownerless</th>
                    <td>
                      No owner, no admin pause, no upgradeable proxy, and no privileged functions.
                      Only each Agent ID holder can edit or pause their own policy.
                    </td>
                  </tr>
                  <tr>
                    <th>Standard wallet signing</th>
                    <td>
                      Uses standard EIP-6963 browser wallet discovery prioritizing Binance Wallet,
                      plus official baw CLI commands. Zero QR pairing hacks or seed collection.
                    </td>
                  </tr>
                  <tr>
                    <th>Composable view API</th>
                    <td>
                      Any BNB Chain DEX router, payment rail, or AI agent can call{" "}
                      <code>checkClearance(agent, usdCents, slippageBps, scope)</code> in one
                      staticcall.
                    </td>
                  </tr>
                </tbody>
              </table>
            </section>
          </div>
        )}
      </main>

      <footer className="footer">
        <div>
          AgentGuard · Built for the Binance Wallet × BNB Chain Agent ID Hackathon · Non-custodial
          open-source smart contract &amp; workbench
        </div>
        <div className="footer-links">
          <a
            href={`https://bscscan.com/address/${SPACE_ID_AGENT_ID_REGISTRY}`}
            target="_blank"
            rel="noreferrer"
          >
            SPACE ID Agent ID
          </a>
          <a
            href={`https://bscscan.com/address/${ERC8004_IDENTITY_REGISTRY}`}
            target="_blank"
            rel="noreferrer"
          >
            ERC-8004 Registry
          </a>
          <a
            href="https://github.com/binance/binance-skills-hub"
            target="_blank"
            rel="noreferrer"
          >
            Binance Skills Hub
          </a>
        </div>
      </footer>
    </div>
  );
}
