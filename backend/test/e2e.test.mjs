// End-to-end test of the backend + contract on a DISPOSABLE Hardhat node.
// It deploys a fresh contract, so never point it at your demo node.
//
//   Terminal A (project root):  npx hardhat node --port 8546
//   Terminal B (backend):       npm run test:e2e
//
// Accounts are the node's own unlocked development accounts; no private key is
// used here. Wallet sign-in goes through personal_sign exactly like MetaMask.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ethers } from "ethers";
import { createApp } from "../src/app.mjs";
import { loadConfig } from "../src/config.mjs";
import { JsonStore } from "../src/store.mjs";

const RPC_URL = process.env.E2E_RPC_URL || "http://127.0.0.1:8546";
const ORIGIN = "http://localhost:5173";
const artifact = JSON.parse(readFileSync(new URL("../../artifacts/contracts/CyberChain.sol/CyberChain.json", import.meta.url), "utf8"));

let provider, admin, student, other, contract, server, base, dataDir;

before(async () => {
  provider = new ethers.JsonRpcProvider(RPC_URL, 31337, { staticNetwork: true });
  [admin, student, other] = await Promise.all([0, 1, 2].map((i) => provider.getSigner(i)));
  const factory = new ethers.ContractFactory(artifact.abi, artifact.bytecode, admin);
  contract = await factory.deploy();
  await contract.waitForDeployment();
  dataDir = mkdtempSync(join(tmpdir(), "cyberchain-e2e-"));
  const config = loadConfig({ CONTRACT_ADDRESS: await contract.getAddress(), RPC_URL, DATA_FILE: join(dataDir, "state.json") });
  const app = createApp({ config, contract: contract.connect(provider), provider, store: new JsonStore(config.dataFile), log: { warn() {}, error() {} } });
  await new Promise((resolve) => { server = app.listen(0, "127.0.0.1", resolve); });
  base = `http://127.0.0.1:${server.address().port}/api`;
});

after(() => {
  server?.close();
  provider?.destroy();
  if (dataDir) rmSync(dataDir, { recursive: true, force: true });
});

async function call(path, { token, body, origin = ORIGIN } = {}) {
  const res = await fetch(base + path, {
    method: body === undefined ? "GET" : "POST",
    headers: { Origin: origin, ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body !== undefined ? { "Content-Type": "application/json" } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, data: await res.json() };
}

async function signIn(signer) {
  const address = await signer.getAddress();
  const { data } = await call("/auth/nonce", { body: { address } });
  // Same call MetaMask receives: personal_sign(hex UTF-8 message, address)
  const signature = await provider.send("personal_sign", [ethers.hexlify(ethers.toUtf8Bytes(data.message)), address.toLowerCase()]);
  const verified = await call("/auth/verify", { body: { address, signature } });
  assert.equal(verified.status, 200, JSON.stringify(verified.data));
  return verified.data.token;
}

const tx = async (p) => (await p).wait();

test("health reports the deployment", async () => {
  const { status, data } = await call("/health");
  assert.equal(status, 200);
  assert.equal(data.chainId, 31337);
  assert.equal(data.challenges, 4);
});

test("public challenge list never contains answers", async () => {
  const { data } = await call("/challenges");
  assert.equal(data.challenges.length, 4);
  assert.ok(!JSON.stringify(data).toLowerCase().includes("nxdomain"));
});

test("protected endpoints need a valid session", async () => {
  assert.equal((await call("/challenges/1")).status, 401);
  assert.equal((await call("/challenges/1", { token: "f".repeat(64) })).status, 401);
});

test("sign-in rejects replay, wrong signer and foreign origins", async () => {
  const address = await student.getAddress();
  const { data } = await call("/auth/nonce", { body: { address } });
  const hex = ethers.hexlify(ethers.toUtf8Bytes(data.message));
  const wrong = await provider.send("personal_sign", [hex, (await other.getAddress()).toLowerCase()]);
  assert.equal((await call("/auth/verify", { body: { address, signature: wrong } })).status, 401);
  const good = await provider.send("personal_sign", [hex, address.toLowerCase()]);
  assert.equal((await call("/auth/verify", { body: { address, signature: good } })).status, 200);
  assert.equal((await call("/auth/verify", { body: { address, signature: good } })).status, 401, "replay");
  assert.equal((await call("/auth/nonce", { body: { address }, origin: "https://evil.example" })).status, 403);
});

test("full student and administrator journey", async () => {
  const studentAddr = await student.getAddress();
  const s = await signIn(student);
  const a = await signIn(admin);
  const asAdmin = contract.connect(admin);
  const asStudent = contract.connect(student);

  // Students cannot use admin endpoints
  assert.equal((await call("/admin/submissions", { token: s })).status, 403);
  assert.equal((await call("/admin/content", { token: s, body: { challengeId: 1 } })).status, 403);

  // Detail has evidence and question, never the answer
  const detail = await call("/challenges/1", { token: s });
  assert.equal(detail.status, 200);
  assert.ok(detail.data.evidence && detail.data.question);
  assert.equal(detail.data.answer, undefined);

  // Wrong then right answer
  assert.equal((await call("/challenges/1/submit", { token: s, body: { answer: "NOERROR" } })).status, 422);
  for (const [id, answer] of [[1, " nxdomain "], [2, "4625"], [3, "RUN"]]) {
    const r = await call(`/challenges/${id}/submit`, { token: s, body: { answer } });
    assert.equal(r.status, 200, JSON.stringify(r.data));
  }
  // Correct answers create pending records but no reward yet
  assert.equal(await contract.balanceOf(studentAddr, 1), 0n);
  const queue = await call("/admin/submissions", { token: a });
  assert.equal(queue.data.submissions.length, 3);
  assert.ok(queue.data.submissions.every((x) => x.status === "pending"));

  // Premium content is locked without the pass
  assert.equal((await call("/challenges/4", { token: s })).status, 403);

  // Admin approves with a real transaction from the admin wallet
  for (const id of [1, 2, 3]) await tx(asAdmin.approveCompletion(studentAddr, id));
  assert.equal(await contract.balanceOf(studentAddr, 1), 300n);
  const mine = await call("/me/submissions", { token: s });
  assert.ok(mine.data.submissions.every((x) => x.status === "approved"));
  assert.equal((await call("/challenges/1/submit", { token: s, body: { answer: "NXDOMAIN" } })).status, 409);

  // Buy the pass (burn 200 CC), unlock and complete the advanced challenge
  await tx(asStudent.purchaseAccess());
  assert.equal(await contract.balanceOf(studentAddr, 1), 100n);
  assert.equal((await call("/challenges/4", { token: s })).status, 200);
  assert.equal((await call("/challenges/4/submit", { token: s, body: { answer: "192.0.2.45" } })).status, 200);
  await tx(asAdmin.approveCompletion(studentAddr, 4));
  assert.equal(await contract.balanceOf(studentAddr, 1), 300n);

  // Certificates
  await tx(asStudent.claimCertificate(1));
  await tx(asStudent.claimCertificate(2));
  const certId = await contract.certificateOf(studentAddr, 2);
  const [valid, holder] = await contract.verifyCertificate(certId);
  assert.ok(valid);
  assert.equal(holder, studentAddr);

  // Coins move, credentials do not
  await tx(asStudent.safeTransferFrom(studentAddr, await other.getAddress(), 1, 20, "0x"));
  assert.equal(await contract.balanceOf(studentAddr, 1), 280n);
  await assert.rejects(asStudent.safeTransferFrom(studentAddr, await other.getAddress(), 101, 1, "0x"));

  // Admin publishes content for a new bonus challenge
  await tx(asAdmin.createChallenge(5, "Phishing Triage", 75, 102, false));
  const published = await call("/admin/content", { token: a, body: { challengeId: 5, category: "SOC", difficulty: "Beginner", description: "d", evidence: "e", question: "q?", answer: "spf" } });
  assert.equal(published.status, 200);
  assert.equal((await call("/challenges/5/submit", { token: s, body: { answer: "SPF" } })).status, 200);

  // Logout ends the session
  await call("/auth/logout", { token: s, body: {} });
  assert.equal((await call("/me/submissions", { token: s })).status, 401);
});
