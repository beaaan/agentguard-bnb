// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

/// @notice Minimal read-only interface for the official SPACE ID Agent ID ERC-721 registry on BNB Chain.
interface IAgentIDRegistry {
    function balanceOf(address account) external view returns (uint256);
}

/// @title AgentGuardRegistry
/// @notice Immutable, zero-custody on-chain guardrail policy registry, kill switch, pre-flight receipt log,
///         and Sybil-resistant peer trust graph for Binance Wallet / SPACE ID Agent ID (`name.ai`) holders
///         on BNB Smart Chain (chainId 56).
/// @dev Security invariants (Binance Wallet Agent ID Hackathon red-line compliant):
///      - Zero payable functions; contract never accepts, holds, or moves BNB or tokens.
///      - Zero ERC-20 / ERC-721 approvals requested.
///      - Zero owner, zero admin privileges, zero pause-by-admin, zero upgrade proxy.
///      - Every state-changing action is gated by live `balanceOf(msg.sender) > 0` on the official
///        SPACE ID Agent ID registry (`0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F` on BSC Mainnet).
contract AgentGuardRegistry {
    // -------------------------------------------------------------------------
    // Constants
    // -------------------------------------------------------------------------

    uint16 public constant SCOPE_SWAP_DEX = 1 << 0; // 1
    uint16 public constant SCOPE_STABLE_PAY = 1 << 1; // 2
    uint16 public constant SCOPE_GOVERNANCE = 1 << 2; // 4
    uint16 public constant SCOPE_DATA_ORACLE = 1 << 3; // 8
    uint16 public constant SCOPE_ESCROW_SETTLE = 1 << 4; // 16
    uint16 public constant SCOPE_CONTRACT_CALL = 1 << 5; // 32
    uint16 public constant MAX_CAPABILITY_MASK = 63;

    uint16 public constant MAX_SLIPPAGE_CEILING_BPS = 500; // 5.00%
    uint256 public constant MIN_HANDLE_LEN = 4; // e.g. "a.ai"
    uint256 public constant MAX_HANDLE_LEN = 64;

    // Clearance status reason codes
    uint8 public constant CLEAR_OK = 0;
    uint8 public constant DENY_NO_AGENT_ID = 1;
    uint8 public constant DENY_NO_POLICY = 2;
    uint8 public constant DENY_PAUSED = 3;
    uint8 public constant DENY_EXCEEDS_TX_CAP = 4;
    uint8 public constant DENY_EXCEEDS_DAILY_BUDGET = 5;
    uint8 public constant DENY_EXCEEDS_SLIPPAGE = 6;
    uint8 public constant DENY_SCOPE_NOT_ALLOWED = 7;

    /// @notice Official SPACE ID Agent ID ERC-721 contract (`0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F` on BSC Mainnet).
    address public immutable agentIdRegistry;

    // -------------------------------------------------------------------------
    // Errors
    // -------------------------------------------------------------------------

    error ZeroAddress();
    error NotAgentIdHolder(address account);
    error InvalidHandle();
    error InvalidCapabilityMask();
    error InvalidBudgetBounds();
    error InvalidSlippageBps();
    error PolicyNotRegistered();
    error CannotAttestSelf();
    error InvalidTrustLevel();
    error NoActiveAttestation();
    error ClearanceDenied(uint8 reasonCode);

    // -------------------------------------------------------------------------
    // Types
    // -------------------------------------------------------------------------

    struct AgentPolicy {
        string handle;
        uint64 clearanceId;
        uint64 updatedAt;
        uint32 maxTxUsdCents;
        uint32 dailyBudgetUsdCents;
        uint16 capabilityMask;
        uint16 maxSlippageBps;
        bool strictAllowlist;
        bool paused;
        bool registered;
    }

    struct Attestation {
        uint8 trustLevel; // 1 = Observed, 2 = Verified Peer, 3 = Core Counterparty
        uint64 updatedAt;
        bytes32 categoryTag;
    }

    // -------------------------------------------------------------------------
    // State
    // -------------------------------------------------------------------------

    uint256 public totalPolicies;
    uint256 public totalChecksRecorded;
    uint256 public totalAttestationsActive;

    mapping(address => AgentPolicy) private _policies;
    mapping(address => uint32) private _dailySpentUsdCents;
    mapping(address => uint64) private _lastSpendDay;
    mapping(address => uint32) public checksByAgent;

    mapping(address => mapping(address => Attestation)) private _attestations;
    mapping(address => uint256) public trustScoreOf;
    mapping(address => uint256) public attestationCountOf;

    // -------------------------------------------------------------------------
    // Events
    // -------------------------------------------------------------------------

    event PolicyRegistered(
        address indexed agent,
        uint64 indexed clearanceId,
        string handle,
        uint16 capabilityMask,
        uint32 maxTxUsdCents,
        uint32 dailyBudgetUsdCents,
        uint16 maxSlippageBps,
        bool strictAllowlist
    );

    event AgentPauseToggled(address indexed agent, bool paused, uint64 timestamp);

    event AgentAttested(
        address indexed attester,
        address indexed target,
        uint8 trustLevel,
        bytes32 categoryTag
    );

    event AttestationRevoked(address indexed attester, address indexed target);

    event PolicyCheckRecorded(
        address indexed agent,
        bytes32 indexed routeHash,
        uint32 quotedUsdCents,
        uint16 slippageBps,
        uint16 requiredScope,
        uint32 dailySpentAfter
    );

    // -------------------------------------------------------------------------
    // Modifiers
    // -------------------------------------------------------------------------

    modifier onlyAgentIdHolder() {
        if (IAgentIDRegistry(agentIdRegistry).balanceOf(msg.sender) == 0) {
            revert NotAgentIdHolder(msg.sender);
        }
        _;
    }

    // -------------------------------------------------------------------------
    // Constructor
    // -------------------------------------------------------------------------

    constructor(address _agentIdRegistry) {
        if (_agentIdRegistry == address(0)) revert ZeroAddress();
        agentIdRegistry = _agentIdRegistry;
    }

    // -------------------------------------------------------------------------
    // Core Agent ID Write Flows
    // -------------------------------------------------------------------------

    /// @notice Register or update your Agent ID's on-chain guardrail policy.
    function registerPolicy(
        string calldata handle,
        uint16 capabilityMask,
        uint32 maxTxUsdCents,
        uint32 dailyBudgetUsdCents,
        uint16 maxSlippageBps,
        bool strictAllowlist
    ) external onlyAgentIdHolder {
        if (!_isValidAiHandle(handle)) revert InvalidHandle();
        if (capabilityMask == 0 || capabilityMask > MAX_CAPABILITY_MASK) {
            revert InvalidCapabilityMask();
        }
        if (maxTxUsdCents == 0 || dailyBudgetUsdCents < maxTxUsdCents) {
            revert InvalidBudgetBounds();
        }
        if (maxSlippageBps > MAX_SLIPPAGE_CEILING_BPS) {
            revert InvalidSlippageBps();
        }

        AgentPolicy storage policy = _policies[msg.sender];
        uint64 clearanceId = policy.clearanceId;
        if (!policy.registered) {
            unchecked {
                totalPolicies += 1;
            }
            clearanceId = uint64(totalPolicies);
            policy.clearanceId = clearanceId;
            policy.registered = true;
        }

        policy.handle = handle;
        policy.capabilityMask = capabilityMask;
        policy.maxTxUsdCents = maxTxUsdCents;
        policy.dailyBudgetUsdCents = dailyBudgetUsdCents;
        policy.maxSlippageBps = maxSlippageBps;
        policy.strictAllowlist = strictAllowlist;
        policy.updatedAt = uint64(block.timestamp);

        emit PolicyRegistered(
            msg.sender,
            clearanceId,
            handle,
            capabilityMask,
            maxTxUsdCents,
            dailyBudgetUsdCents,
            maxSlippageBps,
            strictAllowlist
        );
    }

    /// @notice 1-transaction emergency kill switch for the caller's Agent ID.
    function setPaused(bool paused) external onlyAgentIdHolder {
        AgentPolicy storage policy = _policies[msg.sender];
        if (!policy.registered) revert PolicyNotRegistered();

        policy.paused = paused;
        policy.updatedAt = uint64(block.timestamp);

        emit AgentPauseToggled(msg.sender, paused, uint64(block.timestamp));
    }

    /// @notice Sybil-resistant peer trust attestation between two verified Agent ID holders.
    function attestAgent(
        address targetAgent,
        uint8 trustLevel,
        bytes32 categoryTag
    ) external onlyAgentIdHolder {
        if (targetAgent == address(0)) revert ZeroAddress();
        if (targetAgent == msg.sender) revert CannotAttestSelf();
        if (trustLevel < 1 || trustLevel > 3) revert InvalidTrustLevel();
        if (IAgentIDRegistry(agentIdRegistry).balanceOf(targetAgent) == 0) {
            revert NotAgentIdHolder(targetAgent);
        }

        Attestation storage existing = _attestations[msg.sender][targetAgent];
        uint8 prevLevel = existing.trustLevel;

        if (prevLevel == 0) {
            attestationCountOf[targetAgent] += 1;
            totalAttestationsActive += 1;
            trustScoreOf[targetAgent] += trustLevel;
        } else {
            trustScoreOf[targetAgent] = trustScoreOf[targetAgent] - prevLevel + trustLevel;
        }

        existing.trustLevel = trustLevel;
        existing.updatedAt = uint64(block.timestamp);
        existing.categoryTag = categoryTag;

        emit AgentAttested(msg.sender, targetAgent, trustLevel, categoryTag);
    }

    /// @notice Revoke a previously issued peer trust attestation.
    function revokeAttestation(address targetAgent) external onlyAgentIdHolder {
        Attestation storage existing = _attestations[msg.sender][targetAgent];
        uint8 prevLevel = existing.trustLevel;
        if (prevLevel == 0) revert NoActiveAttestation();

        trustScoreOf[targetAgent] -= prevLevel;
        attestationCountOf[targetAgent] -= 1;
        totalAttestationsActive -= 1;

        delete _attestations[msg.sender][targetAgent];

        emit AttestationRevoked(msg.sender, targetAgent);
    }

    /// @notice Record a verifiable on-chain pre-flight compliance receipt for a DeFi swap or agent action.
    /// @dev Reverts if the caller's live clearance check fails, enforcing spend caps, slippage, and kill switch.
    function recordPolicyCheck(
        bytes32 routeHash,
        uint32 quotedUsdCents,
        uint16 slippageBps,
        uint16 requiredScope
    ) external onlyAgentIdHolder {
        (bool allowed, uint8 reasonCode) = checkClearance(
            msg.sender,
            quotedUsdCents,
            slippageBps,
            requiredScope
        );
        if (!allowed) revert ClearanceDenied(reasonCode);

        uint64 currentDay = uint64(block.timestamp / 1 days);
        uint32 spentToday = _lastSpendDay[msg.sender] == currentDay
            ? _dailySpentUsdCents[msg.sender]
            : 0;
        uint32 spentAfter = spentToday + quotedUsdCents;

        _lastSpendDay[msg.sender] = currentDay;
        _dailySpentUsdCents[msg.sender] = spentAfter;
        checksByAgent[msg.sender] += 1;
        totalChecksRecorded += 1;

        emit PolicyCheckRecorded(
            msg.sender,
            routeHash,
            quotedUsdCents,
            slippageBps,
            requiredScope,
            spentAfter
        );
    }

    // -------------------------------------------------------------------------
    // Composable View Functions (for DeFi Routers, Protocols & Agents)
    // -------------------------------------------------------------------------

    /// @notice Single-call on-chain guardrail check any BNB Chain protocol can invoke before executing an agent action.
    function checkClearance(
        address agent,
        uint32 usdCents,
        uint16 slippageBps,
        uint16 requiredScope
    ) public view returns (bool allowed, uint8 reasonCode) {
        if (IAgentIDRegistry(agentIdRegistry).balanceOf(agent) == 0) {
            return (false, DENY_NO_AGENT_ID);
        }

        AgentPolicy storage policy = _policies[agent];
        if (!policy.registered) {
            return (false, DENY_NO_POLICY);
        }
        if (policy.paused) {
            return (false, DENY_PAUSED);
        }
        if (usdCents > policy.maxTxUsdCents) {
            return (false, DENY_EXCEEDS_TX_CAP);
        }

        uint64 currentDay = uint64(block.timestamp / 1 days);
        uint32 spentToday = _lastSpendDay[agent] == currentDay ? _dailySpentUsdCents[agent] : 0;
        if (uint256(spentToday) + uint256(usdCents) > uint256(policy.dailyBudgetUsdCents)) {
            return (false, DENY_EXCEEDS_DAILY_BUDGET);
        }

        if (slippageBps > policy.maxSlippageBps) {
            return (false, DENY_EXCEEDS_SLIPPAGE);
        }
        if (requiredScope != 0 && (policy.capabilityMask & requiredScope) != requiredScope) {
            return (false, DENY_SCOPE_NOT_ALLOWED);
        }

        return (true, CLEAR_OK);
    }

    function getPolicy(address agent) external view returns (AgentPolicy memory) {
        return _policies[agent];
    }

    function getDailySpendStatus(address agent)
        external
        view
        returns (uint32 spentTodayUsdCents, uint32 remainingTodayUsdCents, uint64 utcDay)
    {
        utcDay = uint64(block.timestamp / 1 days);
        spentTodayUsdCents = _lastSpendDay[agent] == utcDay ? _dailySpentUsdCents[agent] : 0;
        uint32 budget = _policies[agent].dailyBudgetUsdCents;
        remainingTodayUsdCents = budget > spentTodayUsdCents ? budget - spentTodayUsdCents : 0;
    }

    function getAttestation(address attester, address target)
        external
        view
        returns (Attestation memory)
    {
        return _attestations[attester][target];
    }

    // -------------------------------------------------------------------------
    // Internal Helpers
    // -------------------------------------------------------------------------

    /// @dev Validates lowercase `name.ai` Agent ID handle format (`[a-z0-9-]`, no leading/trailing hyphen, `.ai` suffix).
    function _isValidAiHandle(string calldata handle) internal pure returns (bool) {
        bytes memory b = bytes(handle);
        uint256 len = b.length;
        if (len < MIN_HANDLE_LEN || len > MAX_HANDLE_LEN) return false;
        if (b[len - 3] != "." || b[len - 2] != "a" || b[len - 1] != "i") return false;

        uint256 labelLen = len - 3;
        if (b[0] == "-" || b[labelLen - 1] == "-") return false;

        for (uint256 i = 0; i < labelLen; i++) {
            bytes1 c = b[i];
            bool isLower = (c >= "a" && c <= "z");
            bool isDigit = (c >= "0" && c <= "9");
            bool isHyphen = (c == "-");
            if (!isLower && !isDigit && !isHyphen) return false;
        }
        return true;
    }
}
