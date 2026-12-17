// Reconstructed from Ahmed's successful deployment screenshot.
import { buildModule } from "@nomicfoundation/hardhat-ignition/modules";

export default buildModule("CyberChainModule", (m) => {
  const cyberChain = m.contract("CyberChain");
  return { cyberChain };
});
