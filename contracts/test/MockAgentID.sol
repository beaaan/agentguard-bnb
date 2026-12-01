// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

/// @title MockAgentID
/// @notice LOCAL UNIT TEST STAND-IN ONLY. Never deployed to BNB Smart Chain.
///         In production, AgentGuardRegistry uses the official SPACE ID Agent ID registry
///         at 0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F.
contract MockAgentID {
    mapping(address => uint256) private _balances;

    function mint(address to) external {
        _balances[to] += 1;
    }

    function burn(address from) external {
        if (_balances[from] > 0) {
            _balances[from] -= 1;
        }
    }

    function balanceOf(address account) external view returns (uint256) {
        return _balances[account];
    }
}
