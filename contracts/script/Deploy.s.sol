// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {ZettaBurnSweeper} from "../src/ZettaBurnSweeper.sol";
import {ZettaENSResolver} from "../src/ZettaENSResolver.sol";

interface VmDeploy {
    function envUint(string calldata name) external view returns (uint256);
    function addr(uint256 privateKey) external pure returns (address);
    function startBroadcast(uint256 privateKey) external;
    function stopBroadcast() external;
}

contract DeployZetta {
    VmDeploy constant vm = VmDeploy(address(uint160(uint256(keccak256("hevm cheat code")))));

    function run() external returns (ZettaBurnSweeper sweeper, ZettaENSResolver resolver) {
        uint256 pk = vm.envUint("PRIVATE_KEY");
        address deployer = vm.addr(pk);

        vm.startBroadcast(pk);
        sweeper = new ZettaBurnSweeper();
        resolver = new ZettaENSResolver(deployer);
        vm.stopBroadcast();
    }
}
