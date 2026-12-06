// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {ZettaBurnSweeper} from "../src/ZettaBurnSweeper.sol";
import {ZettaENSResolver} from "../src/ZettaENSResolver.sol";

interface Vm {
    struct SignedDelegation {
        uint8 v;
        bytes32 r;
        bytes32 s;
        uint64 nonce;
        address implementation;
    }

    function addr(uint256 privateKey) external pure returns (address);
    function deal(address who, uint256 newBalance) external;
    function prank(address msgSender) external;
    function sign(uint256 privateKey, bytes32 digest) external pure returns (uint8 v, bytes32 r, bytes32 s);
    function signDelegation(address implementation, uint256 privateKey) external returns (SignedDelegation memory);
    function attachDelegation(SignedDelegation calldata signedDelegation) external;
    function expectRevert(bytes4 selector) external;
    function warp(uint256 newTimestamp) external;
}

contract MockERC20 {
    mapping(address => uint256) public balanceOf;
    bool public returnBool;

    constructor(bool _returnBool) {
        returnBool = _returnBool;
    }

    function mint(address to, uint256 amt) external {
        balanceOf[to] += amt;
    }

    function transfer(address to, uint256 amt) external returns (bool) {
        require(balanceOf[msg.sender] >= amt, "insufficient");
        balanceOf[msg.sender] -= amt;
        balanceOf[to] += amt;
        if (!returnBool) {
            assembly {
                return(0, 0)
            }
        }
        return true;
    }
}

contract MockUniswapPositionNFT {
    mapping(uint256 => address) public ownerOf;
    mapping(address => uint256) public balanceOf;

    function mint(address to, uint256 tokenId) external {
        ownerOf[tokenId] = to;
        balanceOf[to] += 1;
    }

    function safeTransferFrom(address from, address to, uint256 tokenId) external {
        require(ownerOf[tokenId] == from && msg.sender == from, "not owner");
        ownerOf[tokenId] = to;
        balanceOf[from] -= 1;
        balanceOf[to] += 1;
    }
}

contract ZettaTest {
    Vm constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));

    ZettaBurnSweeper sweeper;
    ZettaENSResolver resolver;
    MockERC20 uni;
    MockERC20 usdtNoReturn;
    MockUniswapPositionNFT lpNft;

    uint256 constant VAULT0_PK = 0xA11CE00000000000000000000000000000000000000000000000000000000001;
    uint256 constant VAULT1_PK = 0xA11CE00000000000000000000000000000000000000000000000000000000002;
    uint256 constant VAULT2_PK = 0xA11CE00000000000000000000000000000000000000000000000000000000003;
    uint256 constant ATTACKER_PK = 0xBAD0000000000000000000000000000000000000000000000000000000000001;

    address vault0;
    address vault1;
    address vault2;
    address bob = address(0xB0B);
    address relayer = address(0xBEEF);
    address rootTreasury = address(0x7777);

    function setUp() public {
        sweeper = new ZettaBurnSweeper();
        resolver = new ZettaENSResolver(rootTreasury);
        uni = new MockERC20(true);
        usdtNoReturn = new MockERC20(false); // Tests USDT-style void-return ERC20
        lpNft = new MockUniswapPositionNFT();

        vault0 = vm.addr(VAULT0_PK);
        vault1 = vm.addr(VAULT1_PK);
        vault2 = vm.addr(VAULT2_PK);

        vm.deal(vault0, 1 ether);
        uni.mint(vault0, 500e18);
        usdtNoReturn.mint(vault0, 250e6);
        lpNft.mint(vault0, 42001);
        lpNft.mint(vault0, 42002);

        resolver.registerSubname("alice", vault0);
    }

    function _signPlan(uint256 pk, address eoa, ZettaBurnSweeper.RotationPlan memory plan, uint256 nonce_)
        internal
        view
        returns (bytes memory)
    {
        bytes32 digest = ZettaBurnSweeper(payable(eoa)).getRotationDigest(plan, nonce_);
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(pk, digest);
        return abi.encodePacked(r, s, v);
    }

    function _dnsEncode(string memory label) internal pure returns (bytes memory) {
        bytes memory lb = bytes(label);
        return abi.encodePacked(uint8(lb.length), lb, uint8(5), "zetta", uint8(3), "eth", uint8(0));
    }

    function test_AtomicSponsoredBurnAndRotate_ZeroDust_ENS_Tokens_LPNFTs() public {
        // Verify initial ENSv2 wildcard resolution for alice.zetta.eth -> vault0
        bytes memory dnsAlice = _dnsEncode("alice");
        bytes memory addrResp = resolver.resolve(dnsAlice, abi.encodeWithSelector(0x3b3b57de, bytes32(0)));
        require(abi.decode(addrResp, (address)) == vault0, "initial addr mismatch");

        // Build full atomic rotation plan: send 0.25 ETH to Bob + sweep UNI & USDT + migrate 2 LP NFTs + rotate ENS + sweep rest ETH
        ZettaBurnSweeper.Call[] memory calls = new ZettaBurnSweeper.Call[](1);
        calls[0] = ZettaBurnSweeper.Call({target: bob, value: 0.25 ether, data: ""});

        address[] memory tokens = new address[](2);
        tokens[0] = address(uni);
        tokens[1] = address(usdtNoReturn);

        address[] memory nftContracts = new address[](2);
        nftContracts[0] = address(lpNft);
        nftContracts[1] = address(lpNft);

        uint256[] memory nftIds = new uint256[](2);
        nftIds[0] = 42001;
        nftIds[1] = 42002;

        ZettaBurnSweeper.RotationPlan memory plan = ZettaBurnSweeper.RotationPlan({
            calls: calls,
            sweepTokens: tokens,
            nftContracts: nftContracts,
            nftIds: nftIds,
            ensResolver: address(resolver),
            ensLabelHash: keccak256("alice"),
            nextVault: vault1,
            relayerFee: 0,
            deadline: block.timestamp + 300
        });

        // Attach EIP-7702 delegation on vault0 -> sweeper
        Vm.SignedDelegation memory delegation = vm.signDelegation(address(sweeper), VAULT0_PK);
        vm.attachDelegation(delegation);

        bytes memory sig = _signPlan(VAULT0_PK, vault0, plan, 0);

        // Relayer submits the single atomic transaction
        vm.prank(relayer);
        ZettaBurnSweeper(payable(vault0)).executeAndRotate(plan, sig);

        // ASSERTIONS:
        // 1. Bob got his 0.25 ETH
        require(bob.balance == 0.25 ether, "bob eth mismatch");
        // 2. Burned vault0 has LITERALLY 0 wei, 0 UNI, 0 USDT, 0 LP NFTs
        require(vault0.balance == 0, "vault0 must have 0 wei");
        require(uni.balanceOf(vault0) == 0, "vault0 must have 0 UNI");
        require(usdtNoReturn.balanceOf(vault0) == 0, "vault0 must have 0 USDT");
        require(lpNft.balanceOf(vault0) == 0, "vault0 must have 0 NFTs");
        // 3. Fresh vault1 received 100% of remaining assets (0.75 ETH, 500 UNI, 250 USDT, both LP NFTs)
        require(vault1.balance == 0.75 ether, "vault1 eth mismatch");
        require(uni.balanceOf(vault1) == 500e18, "vault1 UNI mismatch");
        require(usdtNoReturn.balanceOf(vault1) == 250e6, "vault1 USDT mismatch");
        require(lpNft.ownerOf(42001) == vault1 && lpNft.ownerOf(42002) == vault1, "vault1 NFTs mismatch");
        // 4. alice.zetta.eth now resolves to vault1 + pq.vaultIndex == "1" + vault0 can no longer touch it!
        bytes memory addrAfter = resolver.resolve(dnsAlice, abi.encodeWithSelector(0x3b3b57de, bytes32(0)));
        require(abi.decode(addrAfter, (address)) == vault1, "ENS did not rotate to vault1");

        bytes memory idxAfter = resolver.resolve(dnsAlice, abi.encodeWithSelector(0x59d1d43c, bytes32(0), "pq.vaultIndex"));
        require(keccak256(bytes(abi.decode(idxAfter, (string)))) == keccak256("1"), "vaultIndex text mismatch");

        // 5. Burned vault0 cannot rotate alice.zetta.eth anymore
        vm.prank(vault0);
        vm.expectRevert(ZettaENSResolver.UnauthorizedRotation.selector);
        resolver.rotateVault(keccak256("alice"), address(0xDEAD));

        // 6. Replay of the exact same signature fails
        vm.prank(relayer);
        vm.expectRevert(ZettaBurnSweeper.InvalidSignature.selector);
        ZettaBurnSweeper(payable(vault0)).executeAndRotate(plan, sig);
    }

    function test_ChainedRotation_Vault0_To_Vault1_To_Vault2() public {
        // Hop 1: Vault0 -> Vault1
        ZettaBurnSweeper.Call[] memory emptyCalls = new ZettaBurnSweeper.Call[](0);
        address[] memory emptyAddrs = new address[](0);
        uint256[] memory emptyIds = new uint256[](0);

        ZettaBurnSweeper.RotationPlan memory plan1 = ZettaBurnSweeper.RotationPlan({
            calls: emptyCalls,
            sweepTokens: emptyAddrs,
            nftContracts: emptyAddrs,
            nftIds: emptyIds,
            ensResolver: address(resolver),
            ensLabelHash: keccak256("alice"),
            nextVault: vault1,
            relayerFee: 0,
            deadline: block.timestamp + 300
        });

        vm.attachDelegation(vm.signDelegation(address(sweeper), VAULT0_PK));
        bytes memory sig1 = _signPlan(VAULT0_PK, vault0, plan1, 0);
        vm.prank(relayer);
        ZettaBurnSweeper(payable(vault0)).executeAndRotate(plan1, sig1);

        // Hop 2: Vault1 -> Vault2 (self-executed without relayer!)
        ZettaBurnSweeper.RotationPlan memory plan2 = ZettaBurnSweeper.RotationPlan({
            calls: emptyCalls,
            sweepTokens: emptyAddrs,
            nftContracts: emptyAddrs,
            nftIds: emptyIds,
            ensResolver: address(resolver),
            ensLabelHash: keccak256("alice"),
            nextVault: vault2,
            relayerFee: 0,
            deadline: block.timestamp + 300
        });

        vm.attachDelegation(vm.signDelegation(address(sweeper), VAULT1_PK));
        vm.prank(vault1);
        ZettaBurnSweeper(payable(vault1)).executeAndRotate(plan2, "");

        require(vault2.balance == 1 ether, "vault2 eth mismatch");
        require(vault1.balance == 0 && vault0.balance == 0, "old vaults not empty");
        (address cur, uint256 idx, bool reg) = resolver.getVaultInfo("alice");
        require(cur == vault2 && idx == 2 && reg, "chained ENS state mismatch");
    }

    function test_RevertUnauthorizedSignerAndExpiredDeadline() public {
        ZettaBurnSweeper.Call[] memory emptyCalls = new ZettaBurnSweeper.Call[](0);
        address[] memory emptyAddrs = new address[](0);
        uint256[] memory emptyIds = new uint256[](0);

        ZettaBurnSweeper.RotationPlan memory plan = ZettaBurnSweeper.RotationPlan({
            calls: emptyCalls,
            sweepTokens: emptyAddrs,
            nftContracts: emptyAddrs,
            nftIds: emptyIds,
            ensResolver: address(resolver),
            ensLabelHash: keccak256("alice"),
            nextVault: vault1,
            relayerFee: 0,
            deadline: block.timestamp + 60
        });

        vm.attachDelegation(vm.signDelegation(address(sweeper), VAULT0_PK));

        // Attacker signs instead of vault0
        bytes memory badSig = _signPlan(ATTACKER_PK, vault0, plan, 0);
        vm.prank(relayer);
        vm.expectRevert(ZettaBurnSweeper.InvalidSignature.selector);
        ZettaBurnSweeper(payable(vault0)).executeAndRotate(plan, badSig);

        // Valid sig but expired deadline
        bytes memory goodSig = _signPlan(VAULT0_PK, vault0, plan, 0);
        vm.warp(block.timestamp + 61);
        vm.prank(relayer);
        vm.expectRevert(ZettaBurnSweeper.Expired.selector);
        ZettaBurnSweeper(payable(vault0)).executeAndRotate(plan, goodSig);
    }

    function test_ENSResolver_CannotOverwriteSubnameAndResolvesMulticoin() public {
        vm.expectRevert(ZettaENSResolver.SubnameAlreadyTaken.selector);
        resolver.registerSubname("alice", address(0xDEAD));

        bytes memory dnsAlice = _dnsEncode("alice");
        bytes memory multicoinResp =
            resolver.resolve(dnsAlice, abi.encodeWithSelector(0xf1cb7e06, bytes32(0), uint256(60)));
        bytes memory rawAddr = abi.decode(multicoinResp, (bytes));
        require(rawAddr.length == 20, "multicoin addr must be 20 bytes");
        require(address(bytes20(rawAddr)) == vault0, "multicoin addr mismatch");

        // Bare zetta.eth resolves to rootTreasury
        bytes memory dnsRoot = abi.encodePacked(uint8(5), "zetta", uint8(3), "eth", uint8(0));
        bytes memory rootResp = resolver.resolve(dnsRoot, abi.encodeWithSelector(0x3b3b57de, bytes32(0)));
        require(abi.decode(rootResp, (address)) == rootTreasury, "root addr mismatch");
    }
}
