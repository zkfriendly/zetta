// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

/// @title ZettaENSResolver
/// @notice ENSv2 ENSIP-10 Wildcard Resolver & Quantum-Safe Vault Pointer Registry for `*.zetta.eth`.
/// @dev Attached as the resolver of `zetta.eth` in the official ENSv2 ETHRegistry.
///      - Any user can claim an unclaimed `<label>.zetta.eth` pointing directly to their fresh Vault #0
///        (so Vault #0 stays at nonce == 0 with zero public key exposure).
///      - Once claimed, ONLY the current active vault (`vaultOwner[labelHash]`) can rotate its pointer
///        via `rotateVault(labelHash, nextVault)` — called atomically inside `ZettaBurnSweeper`.
///      - Globably resolvable through the official ENSv2 UniversalResolver (`0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe`)
///        for `addr(bytes32)`, `addr(bytes32,uint256)` (coinType 60), and `text(bytes32,string)`.
contract ZettaENSResolver {
    // Standard ERC-165 & ENSIP-10 interface IDs
    bytes4 private constant INTERFACE_ERC165 = 0x01ffc9a7;
    bytes4 private constant INTERFACE_EXTENDED_RESOLVER = 0x9061b923; // IExtendedResolver.resolve(bytes,bytes)

    // Standard ENS Resolver function selectors
    bytes4 private constant SEL_ADDR = 0x3b3b57de; // addr(bytes32)
    bytes4 private constant SEL_ADDR_MULTICOIN = 0xf1cb7e06; // addr(bytes32,uint256)
    bytes4 private constant SEL_TEXT = 0x59d1d43c; // text(bytes32,string)

    uint256 private constant COIN_TYPE_ETH = 60;

    /// @notice Root address returned when resolving bare `zetta.eth`.
    address public immutable rootAddress;

    /// @notice Current quantum-shielded vault owning & resolved for `keccak256(bytes(label))`.
    mapping(bytes32 labelHash => address vault) public vaultOwner;

    /// @notice Number of completed atomic burn-and-rotate hops for `labelHash` (starts at 0).
    mapping(bytes32 labelHash => uint256 index) public vaultIndex;

    /// @notice Human-readable label stored for reverse discovery/auditability.
    mapping(bytes32 labelHash => string label) public labelOf;

    event SubnameRegistered(string label, bytes32 indexed labelHash, address indexed initialVault);
    event VaultPointerRotated(
        bytes32 indexed labelHash,
        address indexed burnedVault,
        address indexed nextVault,
        uint256 newVaultIndex
    );

    error InvalidLabel();
    error InvalidVault();
    error SubnameAlreadyTaken();
    error UnauthorizedRotation();
    error UnsupportedFunction(bytes4 selector);

    constructor(address _rootAddress) {
        rootAddress = _rootAddress;
    }

    function supportsInterface(bytes4 interfaceId) external pure returns (bool) {
        return interfaceId == INTERFACE_ERC165 || interfaceId == INTERFACE_EXTENDED_RESOLVER;
    }

    /// @notice Checks whether `<label>.zetta.eth` is valid and available to claim.
    function isAvailable(string calldata label) external view returns (bool) {
        if (!_isValidLabel(label)) return false;
        return vaultOwner[keccak256(bytes(label))] == address(0);
    }

    /// @notice Returns full on-chain vault state for `<label>.zetta.eth`.
    function getVaultInfo(string calldata label)
        external
        view
        returns (address currentVault, uint256 currentIndex, bool registered)
    {
        bytes32 lh = keccak256(bytes(label));
        currentVault = vaultOwner[lh];
        currentIndex = vaultIndex[lh];
        registered = currentVault != address(0);
    }

    /// @notice Claims `<label>.zetta.eth` directly for an unexposed Vault #0 address.
    /// @dev Cannot overwrite an already claimed name. Once claimed, only `vaultOwner[labelHash]` can rotate it.
    function registerSubname(string calldata label, address initialVault) external returns (bytes32 labelHash) {
        if (!_isValidLabel(label)) revert InvalidLabel();
        if (initialVault == address(0)) revert InvalidVault();

        labelHash = keccak256(bytes(label));
        if (vaultOwner[labelHash] != address(0)) revert SubnameAlreadyTaken();

        vaultOwner[labelHash] = initialVault;
        labelOf[labelHash] = label;

        emit SubnameRegistered(label, labelHash, initialVault);
    }

    /// @notice Atomically rotates `<label>.zetta.eth` to `nextVault` and revokes `msg.sender`'s control.
    /// @dev Intended to be invoked inside `ZettaBurnSweeper.executeAndRotate` via EIP-7702.
    function rotateVault(bytes32 labelHash, address nextVault) external {
        address current = vaultOwner[labelHash];
        if (current == address(0) || msg.sender != current) revert UnauthorizedRotation();
        if (nextVault == address(0) || nextVault == current) revert InvalidVault();

        vaultOwner[labelHash] = nextVault;
        uint256 nextIdx = vaultIndex[labelHash] + 1;
        vaultIndex[labelHash] = nextIdx;

        emit VaultPointerRotated(labelHash, current, nextVault, nextIdx);
    }

    /// @notice ENSIP-10 Wildcard resolution entry point called by ENSv2 UniversalResolver.
    /// @param name DNS-encoded name, e.g. `\x05alice\x05zetta\x03eth\x00` or `\x05zetta\x03eth\x00`.
    /// @param data ABI-encoded resolver call (`addr(bytes32)`, `addr(bytes32,uint256)`, `text(bytes32,string)`).
    function resolve(bytes calldata name, bytes calldata data) external view returns (bytes memory) {
        if (data.length < 4) revert UnsupportedFunction(bytes4(0));
        bytes4 selector = bytes4(data[:4]);

        (bool isSubname, bytes32 labelHash) = _parseDnsName(name);
        address target = isSubname ? vaultOwner[labelHash] : rootAddress;

        if (selector == SEL_ADDR) {
            return abi.encode(target);
        }

        if (selector == SEL_ADDR_MULTICOIN) {
            (, uint256 coinType) = abi.decode(data[4:], (bytes32, uint256));
            if (coinType == COIN_TYPE_ETH && target != address(0)) {
                return abi.encode(abi.encodePacked(target));
            }
            return abi.encode(bytes(""));
        }

        if (selector == SEL_TEXT) {
            (, string memory key) = abi.decode(data[4:], (bytes32, string));
            bytes32 kh = keccak256(bytes(key));

            if (kh == keccak256("pq.shield")) {
                return abi.encode(target != address(0) ? "active" : "");
            }
            if (kh == keccak256("pq.protocol")) {
                return abi.encode(target != address(0) ? "zetta-eip7702" : "");
            }
            if (kh == keccak256("pq.vaultIndex")) {
                if (!isSubname || target == address(0)) return abi.encode("");
                return abi.encode(_uintToString(vaultIndex[labelHash]));
            }
            if (kh == keccak256("description")) {
                return abi.encode(
                    isSubname
                        ? "Zetta Post-Quantum Rotating Vault (EIP-7702 + ENSv2)"
                        : "Zetta - Post-Quantum Single-Use Rotating Wallet"
                );
            }
            return abi.encode("");
        }

        revert UnsupportedFunction(selector);
    }

    /// @dev Parses a DNS-encoded name. Expects either `<label>.zetta.eth` (3 labels) or `zetta.eth` (2 labels).
    function _parseDnsName(bytes calldata name) private pure returns (bool isSubname, bytes32 subLabelHash) {
        if (name.length == 0) return (false, bytes32(0));

        // First label
        uint256 len1 = uint8(name[0]);
        if (len1 == 0 || 1 + len1 >= name.length) return (false, bytes32(0));
        uint256 pos2 = 1 + len1;

        // Second label
        uint256 len2 = uint8(name[pos2]);
        if (len2 == 0 || pos2 + 1 + len2 >= name.length) return (false, bytes32(0));
        uint256 pos3 = pos2 + 1 + len2;

        // If 3rd byte is 0x00 -> 2-label name (`zetta.eth`)
        uint256 len3 = uint8(name[pos3]);
        if (len3 == 0) {
            return (false, bytes32(0));
        }

        // Verify 3-label name (`<label>.zetta.eth\x00`)
        uint256 posEnd = pos3 + 1 + len3;
        if (posEnd < name.length && uint8(name[posEnd]) == 0) {
            return (true, keccak256(name[1:1 + len1]));
        }

        // Deeper subnames (4+ labels) are not resolved
        return (true, bytes32(0));
    }

    function _isValidLabel(string calldata label) private pure returns (bool) {
        bytes memory b = bytes(label);
        if (b.length == 0 || b.length > 32) return false;
        for (uint256 i = 0; i < b.length; ++i) {
            bytes1 ch = b[i];
            bool isLower = ch >= 0x61 && ch <= 0x7a; // a-z
            bool isDigit = ch >= 0x30 && ch <= 0x39; // 0-9
            bool isHyphen = ch == 0x2d && i != 0 && i != b.length - 1;
            if (!isLower && !isDigit && !isHyphen) return false;
        }
        return true;
    }

    function _uintToString(uint256 value) private pure returns (string memory) {
        if (value == 0) return "0";
        uint256 temp = value;
        uint256 digits;
        while (temp != 0) {
            digits++;
            temp /= 10;
        }
        bytes memory buffer = new bytes(digits);
        while (value != 0) {
            digits -= 1;
            buffer[digits] = bytes1(uint8(48 + (value % 10)));
            value /= 10;
        }
        return string(buffer);
    }
}
