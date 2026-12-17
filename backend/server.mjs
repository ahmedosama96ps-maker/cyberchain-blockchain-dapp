import { ethers } from "ethers";
import { ABI, loadConfig } from "./src/config.mjs";
import { createApp } from "./src/app.mjs";
import { WalletAuth } from "./src/auth.mjs";
import { JsonStore } from "./src/store.mjs";

const config = loadConfig();
// Read-only connection: the backend never holds a private key and never sends
// transactions. Rewards are minted by the administrator's own MetaMask wallet.
const provider = new ethers.JsonRpcProvider(config.rpcUrl, config.chainId, { staticNetwork: true });
const contract = new ethers.Contract(config.contractAddress, ABI, provider);
const store = new JsonStore(config.dataFile);
const auth = new WalletAuth(config);
setInterval(() => auth.purgeExpired(), 60_000).unref();

const app = createApp({ config, contract, provider, store, auth });
app.listen(config.port, config.host, () => {
  console.log(`CyberChain verification API: http://${config.host}:${config.port}`);
  console.log(`Blockchain: ${config.rpcUrl} (chain ${config.chainId}) | Contract: ${config.contractAddress}`);
  console.log(`Accepting sign-in from: ${config.appOrigin}`);
});
