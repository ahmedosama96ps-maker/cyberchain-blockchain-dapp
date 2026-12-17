import { test } from "node:test";
import assert from "node:assert/strict";
import { ethers } from "ethers";
import { WalletAuth } from "../src/auth.mjs";
import { loadConfig } from "../src/config.mjs";

const config = loadConfig({});
const wallet = ethers.Wallet.createRandom(); // throwaway key generated for this test only
const other = ethers.Wallet.createRandom();

test("issues an EIP-4361 style message bound to the app, chain and wallet", () => {
  const auth = new WalletAuth(config);
  const { message } = auth.createChallenge(wallet.address.toLowerCase());
  assert.match(message, /^localhost:5173 wants you to sign in with your Ethereum account:\n0x/);
  assert.ok(message.includes(`\n${wallet.address}\n`), "uses checksummed address");
  assert.ok(message.includes("Chain ID: 31337"));
  assert.ok(message.includes("URI: http://localhost:5173"));
  assert.match(message, /Nonce: [0-9a-f]{32}/);
  assert.ok(/^[\x20-\x7e\n]*$/.test(message), "message is plain ASCII");
});

test("accepts a valid signature exactly once", async () => {
  const auth = new WalletAuth(config);
  const { message } = auth.createChallenge(wallet.address);
  const signature = await wallet.signMessage(message);
  const session = auth.verify(wallet.address, signature);
  assert.equal(session.address, wallet.address);
  assert.equal(auth.session(session.token).address, wallet.address);
  assert.throws(() => auth.verify(wallet.address, signature), { status: 401 }); // replay
});

test("rejects a signature from another account without cancelling the real sign-in", async () => {
  const auth = new WalletAuth(config);
  const { message } = auth.createChallenge(wallet.address);
  const forged = await other.signMessage(message);
  assert.throws(() => auth.verify(wallet.address, forged), { status: 401 });
  const real = await wallet.signMessage(message);
  assert.ok(auth.verify(wallet.address, real).token);
});

test("rejects malformed input and expired challenges", async () => {
  let clock = 1_000_000;
  const auth = new WalletAuth(config, () => clock);
  assert.throws(() => auth.verify("nope", "0x"), { status: 400 });
  const { message } = auth.createChallenge(wallet.address);
  const signature = await wallet.signMessage(message);
  clock += config.nonceTtlMs + 1;
  assert.throws(() => auth.verify(wallet.address, signature), { status: 401 });
});

test("sessions expire and can be logged out", async () => {
  let clock = 1_000_000;
  const auth = new WalletAuth(config, () => clock);
  const { message } = auth.createChallenge(wallet.address);
  const { token } = auth.verify(wallet.address, await wallet.signMessage(message));
  auth.logout(token);
  assert.equal(auth.session(token), null);
  const second = auth.createChallenge(wallet.address);
  const s2 = auth.verify(wallet.address, await wallet.signMessage(second.message));
  clock += config.sessionTtlMs + 1;
  assert.equal(auth.session(s2.token), null);
});

test("a signature over hex-encoded UTF-8 (what MetaMask personal_sign receives) verifies", async () => {
  // The frontend sends personal_sign the message as 0x-hex UTF-8 bytes.
  // Signing those bytes must equal signing the text.
  const auth = new WalletAuth(config);
  const { message } = auth.createChallenge(wallet.address);
  const bytes = ethers.getBytes(ethers.hexlify(ethers.toUtf8Bytes(message)));
  const signature = await wallet.signMessage(bytes);
  assert.ok(auth.verify(wallet.address, signature).token);
});
