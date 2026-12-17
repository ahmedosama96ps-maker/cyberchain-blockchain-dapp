// Everything that talks to the browser wallet (MetaMask) lives here.
// The app performs four separate wallet operations, each with its own prompt:
//   1. connect   - eth_requestAccounts (site permission to see the address)
//   2. network   - wallet_switchEthereumChain / wallet_addEthereumChain
//   3. sign-in   - personal_sign of the server's message (free, no transaction)
//   4. transact  - eth_sendTransaction via an Ethers signer (costs test gas)
import { BrowserProvider, hexlify, toUtf8Bytes } from "ethers";

export const CHAIN_ID = 31337;
export const CHAIN_HEX = "0x7a69";
const NETWORK = {
  chainId: CHAIN_HEX,
  chainName: "CyberChain Local",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: ["http://127.0.0.1:8545"],
};

// ---- Provider discovery -------------------------------------------------
// With several wallet extensions installed, window.ethereum may belong to a
// different wallet. EIP-6963 lets each wallet announce itself; prefer MetaMask.
const announced = new Map();
if (typeof window !== "undefined") {
  window.addEventListener("eip6963:announceProvider", (event) => {
    const { info, provider } = event.detail || {};
    if (info?.uuid && provider) announced.set(info.uuid, { info, provider });
  });
  window.dispatchEvent(new Event("eip6963:requestProvider"));
}

export async function findWallet() {
  window.dispatchEvent(new Event("eip6963:requestProvider"));
  await new Promise((r) => setTimeout(r, 150));
  const list = [...announced.values()];
  const metamask = list.find((w) => w.info.rdns === "io.metamask" || w.info.rdns === "io.metamask.flask");
  if (metamask) return { provider: metamask.provider, name: metamask.info.name };
  if (list.length) return { provider: list[0].provider, name: list[0].info.name };
  const legacy = window.ethereum;
  if (!legacy) return null;
  const injected = legacy.providers?.find?.((p) => p.isMetaMask) || legacy;
  return { provider: injected, name: injected.isMetaMask ? "MetaMask" : "Browser wallet" };
}

// ---- Error decoding -----------------------------------------------------
// MetaMask errors carry an EIP-1193 numeric code. Ethers sometimes wraps them
// ("could not coalesce error"), hiding the real reason, so dig it back out.
function innerError(e) {
  return e?.info?.error || e?.error?.data?.originalError || e?.error || e?.data?.originalError || e;
}

export function walletErrorCode(e) {
  if (e?.code === "ACTION_REJECTED") return 4001;
  const inner = innerError(e);
  return typeof inner?.code === "number" ? inner.code : typeof e?.code === "number" ? e.code : undefined;
}

const MESSAGES = {
  4001: "You rejected the request in MetaMask.",
  4100: "MetaMask refused because this account is not authorized for this site (MetaMask may also be locked). Unlock MetaMask, check that this account is connected to localhost:5173, then try again.",
  4200: "MetaMask does not support this request.",
  4900: "MetaMask is disconnected from the network. Check that the Hardhat node is running.",
  4901: "MetaMask is on a different network. Switch to CyberChain Local (chain 31337).",
  4902: "CyberChain Local is not added to MetaMask yet.",
  "-32002": "A MetaMask request is already waiting. Click the MetaMask (fox) icon in the browser toolbar and approve or reject it, then try again.",
};

export function describeError(e) {
  const code = walletErrorCode(e);
  if (code !== undefined && MESSAGES[String(code)]) return MESSAGES[String(code)];
  const inner = innerError(e);
  // Contract revert reason, e.g. "Insufficient CyberCoins"
  if (e?.reason) return e.reason;
  const nonce = /nonce too (high|low)|invalid nonce/i;
  const text = inner?.message || e?.shortMessage || e?.message || String(e);
  if (nonce.test(text)) {
    return "MetaMask's saved transaction count does not match the local chain (this happens after restarting the Hardhat node). In MetaMask: Settings > Advanced > Clear activity tab data, then try again.";
  }
  if (/execution reverted:?\s*"?([^"]+)"?/i.test(text)) return text.match(/execution reverted:?\s*"?([^"]+)"?/i)[1];
  return code !== undefined ? `${text} (wallet error ${code})` : text;
}

// ---- Operations ---------------------------------------------------------
export async function getAuthorizedAccounts(provider) {
  return provider.request({ method: "eth_accounts" });
}

export async function requestAccounts(provider) {
  return provider.request({ method: "eth_requestAccounts" });
}

// Shows MetaMask's Connect window again so the user can (re)authorize accounts.
export async function requestPermissions(provider) {
  return provider.request({ method: "wallet_requestPermissions", params: [{ eth_accounts: {} }] });
}

export async function getChainId(provider) {
  return Number(BigInt(await provider.request({ method: "eth_chainId" })));
}

export async function ensureNetwork(provider) {
  if ((await getChainId(provider)) === CHAIN_ID) return;
  try {
    await provider.request({ method: "wallet_switchEthereumChain", params: [{ chainId: CHAIN_HEX }] });
  } catch (e) {
    if (walletErrorCode(e) !== 4902) throw e;
    await provider.request({ method: "wallet_addEthereumChain", params: [NETWORK] });
    await provider.request({ method: "wallet_switchEthereumChain", params: [{ chainId: CHAIN_HEX }] });
  }
}

// Ask MetaMask to sign the exact server message. Calling personal_sign
// directly (instead of through Ethers) shows MetaMask's real error if it fails.
// `address` should be the exact string MetaMask returned from eth_accounts.
export async function signMessage(provider, address, message) {
  return provider.request({
    method: "personal_sign",
    params: [hexlify(toUtf8Bytes(message)), address],
  });
}

// Ethers signer for transactions, pinned to the account the app signed in with.
export async function getSigner(provider, address) {
  const browserProvider = new BrowserProvider(provider, CHAIN_ID);
  return browserProvider.getSigner(address);
}
