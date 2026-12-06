// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

interface IERC20Minimal {
    function balanceOf(address account) external view returns (uint256);
}

interface IERC721Minimal {
    function ownerOf(uint256 tokenId) external view returns (address);
    function safeTransferFrom(address from, address to, uint256 tokenId) external;
}

interface IZettaENSResolverMinimal {
    function rotateVault(bytes32 labelHash, address nextVault) external;
}

/// @title ZettaBurnSweeper
/// @notice Minimal, zero-dependency EIP-7702 delegate contract powering Zetta Post-Quantum Rotating Wallets.
/// @dev Delegated onto an unexposed EOA (nonce == 0) via an EIP-7702 Type-0x04 transaction.
///      In ONE atomic transaction, it:
///        1. Executes the user's intended action(s) (ETH send, ERC-20 send, Uniswap swap, LP mint, etc.)
///        2. Sweeps 100% of remaining ERC-20 balances to `nextVault` (a fresh, unexposed HD address)
///        3. Migrates all ERC-721 positions (e.g. Uniswap V3 LP NFTs) to `nextVault`
///        4. Atomically rotates the user's ENSv2 `<name>.zetta.eth` pointer & ownership to `nextVault`
///        5. Sweeps 100% of remaining ETH (leaving literally 0 wei on the now-exposed EOA)
///      No admin keys, no upgradeability, no external dependencies.
contract ZettaBurnSweeper {
    struct Call {
        address target;
        uint256 value;
        bytes data;
    }

    struct RotationPlan {
        Call[] calls;
        address[] sweepTokens;
        address[] nftContracts;
        uint256[] nftIds;
        address ensResolver;
        bytes32 ensLabelHash;
        address nextVault;
        uint256 relayerFee;
        uint256 deadline;
    }

    struct Storage {
        uint256 nonce;
        bool locked;
    }

    // ERC-7201 namespaced storage slot: keccak256(abi.encode(uint256(keccak256("zetta.storage.ZettaBurnSweeper")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 private constant STORAGE_SLOT =
        0xe138cdabe8dcbf7acf0423edb65a86753407f5a91cbe655f2dc4683e770aa900;

    bytes32 private constant EIP712_DOMAIN_TYPEHASH =
        keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)");
    bytes32 private constant NAME_HASH = keccak256("ZettaBurnSweeper");
    bytes32 private constant VERSION_HASH = keccak256("1");

    bytes32 public constant ROTATE_TYPEHASH =
        keccak256("RotateIntent(address nextVault,bytes32 ensLabelHash,bytes32 planHash,uint256 nonce,uint256 deadline)");

    uint256 private constant SECP256K1N_HALF =
        0x7FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF5D576E7357A4501DDFE92F46681B20A0;

    event VaultRotated(
        address indexed burnedVault,
        address indexed nextVault,
        bytes32 indexed ensLabelHash,
        uint256 rotationNonce,
        uint256 sweptEth,
        uint256 sweptTokensCount,
        uint256 migratedNftsCount
    );

    error Expired();
    error InvalidNextVault();
    error ArrayLengthMismatch();
    error Reentrant();
    error InvalidSignature();
    error ERC20TransferFailed(address token);
    error EthTransferFailed();

    function _getStorage() private pure returns (Storage storage s) {
        bytes32 slot = STORAGE_SLOT;
        assembly {
            s.slot := slot
        }
    }

    /// @notice Current replay-protection nonce for this delegated EOA.
    function rotationNonce() external view returns (uint256) {
        return _getStorage().nonce;
    }

    /// @notice EIP-712 domain separator bound to the current chainId and this EOA's address.
    function domainSeparator() public view returns (bytes32) {
        return keccak256(
            abi.encode(EIP712_DOMAIN_TYPEHASH, NAME_HASH, VERSION_HASH, block.chainid, address(this))
        );
    }

    /// @notice Computes the exact EIP-712 digest the EOA signs for a given RotationPlan and nonce.
    function getRotationDigest(RotationPlan calldata plan, uint256 nonce_) public view returns (bytes32) {
        bytes32 planHash = keccak256(abi.encode(plan));
        bytes32 structHash = keccak256(
            abi.encode(ROTATE_TYPEHASH, plan.nextVault, plan.ensLabelHash, planHash, nonce_, plan.deadline)
        );
        return keccak256(abi.encodePacked("\x19\x01", domainSeparator(), structHash));
    }

    /// @notice Atomically executes user actions, sweeps all assets, rotates ENS, and empties ETH into `nextVault`.
    /// @dev Callable either directly by the EOA itself (`msg.sender == address(this)`) or by any relayer
    ///      presenting a valid EIP-712 signature from `address(this)` (enabling 0-wei-dust sponsored rotation).
    function executeAndRotate(RotationPlan calldata plan, bytes calldata signature) external payable {
        if (block.timestamp > plan.deadline) revert Expired();
        if (plan.nextVault == address(0) || plan.nextVault == address(this)) revert InvalidNextVault();
        if (plan.nftContracts.length != plan.nftIds.length) revert ArrayLengthMismatch();

        Storage storage $ = _getStorage();
        if ($.locked) revert Reentrant();
        $.locked = true;

        uint256 currentNonce = $.nonce;
        $.nonce = currentNonce + 1;

        if (msg.sender != address(this)) {
            bytes32 digest = getRotationDigest(plan, currentNonce);
            if (_recoverSigner(digest, signature) != address(this)) revert InvalidSignature();
        }

        // 1. Execute user's primary transaction(s) (ETH/ERC-20 send, Uniswap swaps, LP mints, etc.)
        uint256 callsLen = plan.calls.length;
        for (uint256 i = 0; i < callsLen; ++i) {
            Call calldata c = plan.calls[i];
            (bool ok, bytes memory ret) = c.target.call{value: c.value}(c.data);
            if (!ok) {
                assembly {
                    revert(add(ret, 32), mload(ret))
                }
            }
        }

        // 2. Atomically sweep 100% of every discovered ERC-20 balance to `nextVault`
        uint256 sweptTokensCount = 0;
        uint256 tokensLen = plan.sweepTokens.length;
        for (uint256 i = 0; i < tokensLen; ++i) {
            address token = plan.sweepTokens[i];
            uint256 bal = IERC20Minimal(token).balanceOf(address(this));
            if (bal > 0) {
                _safeTransferERC20(token, plan.nextVault, bal);
                ++sweptTokensCount;
            }
        }

        // 3. Atomically migrate all ERC-721 positions (e.g. Uniswap V3 LP NFTs) to `nextVault`
        uint256 migratedNftsCount = 0;
        uint256 nftsLen = plan.nftContracts.length;
        for (uint256 i = 0; i < nftsLen; ++i) {
            IERC721Minimal nft = IERC721Minimal(plan.nftContracts[i]);
            uint256 tokenId = plan.nftIds[i];
            if (nft.ownerOf(tokenId) == address(this)) {
                nft.safeTransferFrom(address(this), plan.nextVault, tokenId);
                ++migratedNftsCount;
            }
        }

        // 4. Atomically rotate ENSv2 `<label>.zetta.eth` universal pointer & ownership to `nextVault`
        if (plan.ensResolver != address(0) && plan.ensLabelHash != bytes32(0)) {
            IZettaENSResolverMinimal(plan.ensResolver).rotateVault(plan.ensLabelHash, plan.nextVault);
        }

        // 5. Optional relayer fee + 100% ETH sweep (leaves 0 wei on the burned EOA)
        if (plan.relayerFee > 0 && msg.sender != address(this)) {
            (bool feeOk,) = payable(msg.sender).call{value: plan.relayerFee}("");
            if (!feeOk) revert EthTransferFailed();
        }

        uint256 remainingEth = address(this).balance;
        if (remainingEth > 0) {
            (bool sweepOk,) = payable(plan.nextVault).call{value: remainingEth}("");
            if (!sweepOk) revert EthTransferFailed();
        }

        emit VaultRotated(
            address(this),
            plan.nextVault,
            plan.ensLabelHash,
            currentNonce,
            remainingEth,
            sweptTokensCount,
            migratedNftsCount
        );

        $.locked = false;
    }

    function _safeTransferERC20(address token, address to, uint256 amount) private {
        (bool ok, bytes memory ret) =
            token.call(abi.encodeWithSelector(0xa9059cbb, to, amount)); // transfer(address,uint256)
        if (!ok || (ret.length != 0 && !abi.decode(ret, (bool)))) {
            revert ERC20TransferFailed(token);
        }
    }

    function _recoverSigner(bytes32 digest, bytes calldata sig) private pure returns (address) {
        if (sig.length != 65) return address(0);
        bytes32 r;
        bytes32 s;
        uint8 v;
        assembly {
            r := calldataload(sig.offset)
            s := calldataload(add(sig.offset, 32))
            v := byte(0, calldataload(add(sig.offset, 64)))
        }
        if (v < 27) v += 27;
        if (v != 27 && v != 28) return address(0);
        if (uint256(s) > SECP256K1N_HALF) return address(0);
        return ecrecover(digest, v, r, s);
    }

    /// @notice Allows receiving ETH mid-batch (e.g. from WETH.withdraw or DEX refund).
    receive() external payable {}

    /// @notice ERC-721 receiver hook for mid-batch NFT minting/transfers.
    function onERC721Received(address, address, uint256, bytes calldata) external pure returns (bytes4) {
        return 0x150b7a02;
    }

    /// @notice ERC-1155 receiver hook for mid-batch ERC-1155 transfers.
    function onERC1155Received(address, address, uint256, uint256, bytes calldata) external pure returns (bytes4) {
        return 0xf23a6e61;
    }

    function onERC1155BatchReceived(address, address, uint256[] calldata, uint256[] calldata, bytes calldata)
        external
        pure
        returns (bytes4)
    {
        return 0xbc197c81;
    }
}
