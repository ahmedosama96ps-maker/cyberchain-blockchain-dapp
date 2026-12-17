import { randomBytes } from "node:crypto";
import { ethers } from "ethers";

// Wallet sign-in in the "Sign-In with Ethereum" (EIP-4361) message format.
// 1. The browser asks for a one-time challenge message for its address.
// 2. MetaMask signs that exact text with personal_sign (no transaction, no gas).
// 3. The server recovers the signer from the signature. If it matches, it
//    issues a random session token. No private key ever reaches the server.
export class WalletAuth {
  constructor(config, now = () => Date.now()) {
    this.config = config;
    this.now = now;
    this.challenges = new Map(); // lower-case address -> { message, expires }
    this.sessions = new Map(); // token -> { address, expires }
  }

  createChallenge(rawAddress) {
    const address = ethers.getAddress(rawAddress);
    const issued = this.now();
    const expires = issued + this.config.nonceTtlMs;
    const nonce = randomBytes(16).toString("hex");
    const message = [
      `${this.config.appDomain} wants you to sign in with your Ethereum account:`,
      address,
      "",
      "Sign in to CyberChain Security Academy. This proves you control this wallet. It is not a transaction and costs no gas.",
      "",
      `URI: ${this.config.appOrigin}`,
      "Version: 1",
      `Chain ID: ${this.config.chainId}`,
      `Nonce: ${nonce}`,
      `Issued At: ${new Date(issued).toISOString()}`,
      `Expiration Time: ${new Date(expires).toISOString()}`,
    ].join("\n");
    // A newer request for the same wallet replaces the older one.
    this.challenges.set(address.toLowerCase(), { message, expires });
    return { address, message, expires };
  }

  // Returns { token, address } or throws an Error with a .status of 400/401.
  verify(rawAddress, signature) {
    if (!ethers.isAddress(rawAddress || "") || typeof signature !== "string" || !/^0x[0-9a-fA-F]{130}$/.test(signature)) {
      throw httpError(400, "Invalid sign-in request.");
    }
    const address = ethers.getAddress(rawAddress);
    const key = address.toLowerCase();
    const record = this.challenges.get(key);
    if (!record || record.expires < this.now()) {
      this.challenges.delete(key);
      throw httpError(401, "Sign-in request expired. Click Sign in to try again.");
    }
    let recovered;
    try {
      recovered = ethers.verifyMessage(record.message, signature);
    } catch {
      throw httpError(401, "Invalid signature.");
    }
    if (recovered.toLowerCase() !== key) {
      // Do not consume the challenge here: otherwise anyone could cancel a
      // real user's sign-in by posting garbage signatures for their address.
      throw httpError(401, "The signature was made by a different account than the one connected.");
    }
    this.challenges.delete(key); // one-time use: a replayed signature fails
    const token = randomBytes(32).toString("hex");
    this.sessions.set(token, { address, expires: this.now() + this.config.sessionTtlMs });
    return { token, address };
  }

  session(token) {
    const s = token && this.sessions.get(token);
    if (!s) return null;
    if (s.expires < this.now()) {
      this.sessions.delete(token);
      return null;
    }
    return s;
  }

  logout(token) {
    this.sessions.delete(token);
  }

  purgeExpired() {
    const t = this.now();
    for (const map of [this.challenges, this.sessions]) {
      for (const [k, v] of map) if (v.expires < t) map.delete(k);
    }
  }
}

export function httpError(status, message) {
  return Object.assign(new Error(message), { status, expose: true });
}
