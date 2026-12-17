// Simulated-wallet browser test of the full UI flow. It drives a real browser,
// but replaces MetaMask with a small stand-in that forwards to the node's
// unlocked development accounts. Run ONLY against a fresh, disposable chain:
//   npx hardhat node  ->  ignition deploy  ->  backend npm start  ->  frontend npm run dev
//   cd e2e && npm install && npm test
import { chromium } from "playwright-core";
import { ethers } from "ethers";
const node = new ethers.JsonRpcProvider("http://127.0.0.1:8545", 31337, { staticNetwork: true });
const ADMIN = "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266", STUDENT = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";
const browser = await chromium.launch(process.env.BROWSER_PATH ? { executablePath: process.env.BROWSER_PATH, args: process.env.CI ? ["--no-sandbox"] : [] } : { channel: "msedge" });
const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
const logs = []; page.on("console", m => logs.push(m.type() + ": " + m.text())); page.on("pageerror", e => logs.push("PAGEERROR " + e.message));
const calls = [];
await page.exposeFunction("__rpc", async (method, params) => {
  calls.push(method);
  try { return { result: await node.send(method, params || []) }; } catch (e) { return { error: { code: e.error?.code ?? -32603, message: e.error?.message || e.message } }; }
});
await page.addInitScript(({ STUDENT }) => {
  const listeners = {};
  const state = window.__mm = { account: sessionStorage.getItem("mm.account") || STUDENT, get connected() { return sessionStorage.getItem("mm.connected") === "1"; }, set connected(v) { sessionStorage.setItem("mm.connected", v ? "1" : "0"); }, failNextSign: null, emit(ev, v) { (listeners[ev] || []).forEach(f => f(v)); } };
  const provider = {
    isMetaMask: true,
    async request({ method, params }) {
      if (method === "eth_requestAccounts") { state.connected = true; return [state.account.toLowerCase()]; }
      if (method === "eth_accounts") return state.connected ? [state.account.toLowerCase()] : [];
      if (method === "eth_chainId") return "0x7a69";
      if (method === "wallet_switchEthereumChain") return null;
      if (method === "wallet_requestPermissions") { state.connected = true; state.permRequests = (state.permRequests || 0) + 1; return [{ parentCapability: "eth_accounts" }]; }
      if (method === "personal_sign" || method === "eth_sendTransaction") {
        if (method === "personal_sign" && state.failNextSign) { const e = state.failNextSign; state.failNextSign = null; throw Object.assign(new Error(e.message), { code: e.code }); }
        const who = method === "personal_sign" ? params[1] : params[0].from;
        if (!state.connected || who.toLowerCase() !== state.account.toLowerCase()) throw Object.assign(new Error("The requested account and/or method has not been authorized by the user."), { code: 4100 });
      }
      const r = await window.__rpc(method, params);
      if (r.error) throw Object.assign(new Error(r.error.message), { code: r.error.code });
      return r.result;
    },
    on(ev, f) { (listeners[ev] ||= []).push(f); }, removeListener(ev, f) { listeners[ev] = (listeners[ev] || []).filter(x => x !== f); },
  };
  const announce = () => window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail: Object.freeze({ info: { uuid: "test-mm", name: "MetaMask", icon: "data:,", rdns: "io.metamask" }, provider }) }));
  window.addEventListener("eip6963:requestProvider", announce); announce();
}, { STUDENT });

const step = async (name, fn) => { try { await fn(); console.log("PASS", name); } catch (e) { console.log("FAIL", name, e.message.split("\n")[0]); await page.screenshot({ path: `fail-${name.replace(/\W+/g, "_")}.png` }); throw e; } };
const alertText = () => page.locator(".alert").allInnerTexts();
const switchTo = async (addr) => { await page.evaluate(a => { window.__mm.account = a; sessionStorage.setItem("mm.account", a); window.__mm.emit("accountsChanged", [a.toLowerCase()]); }, addr); await page.waitForTimeout(400); };

await page.goto("http://localhost:5173/");
await page.getByText("Node online").waitFor();

await step("wallet-error-is-readable", async () => {
  await page.evaluate(() => { window.__mm.failNextSign = { code: -32002, message: "Request of type 'personal_sign' already pending" }; });
  await page.getByRole("button", { name: /Connect wallet/ }).first().click();
  await page.getByText(/already waiting/).waitFor({ timeout: 8000 });
  await page.getByText("Sign in to start challenges").waitFor();
});
await step("student-sign-in-recovers-from-4100", async () => {
  // MetaMask sometimes answers personal_sign with 4100 although the site is
  // listed as connected. The app must re-request permission and retry once.
  await page.evaluate(() => { window.__mm.failNextSign = { code: 4100, message: "The requested account and/or method has not been authorized by the user." }; });
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByText(/Signed in as 0x7099/).waitFor({ timeout: 8000 });
  if (await page.evaluate(() => window.__mm.permRequests) !== 1) throw new Error("permission was not re-requested");
});
await step("wrong-then-right-answer", async () => {
  await page.getByRole("button", { name: "Challenges", exact: true }).click();
  await page.getByRole("button", { name: /Start challenge/ }).first().click();
  await page.getByPlaceholder("Enter your answer").fill("NOERROR");
  await page.getByRole("button", { name: /Submit answer/ }).click();
  await page.getByText(/Incorrect answer/).first().waitFor();
  await page.getByPlaceholder("Enter your answer").fill("nxdomain");
  await page.getByRole("button", { name: /Submit answer/ }).click();
  await page.getByText(/waiting for administrator approval/).waitFor();
  await page.getByRole("button", { name: /Awaiting approval/ }).first().waitFor();
});
await step("reload-keeps-session", async () => {
  await page.reload(); await page.getByText("Node online").waitFor(); await page.waitForTimeout(800);
  if ((await page.getByText("Sign in to start challenges").count()) !== 0) throw new Error("session lost on reload");
  await page.getByRole("button", { name: /0x7099/ }).waitFor();
});
await step("switch-to-admin-requires-new-sign-in", async () => {
  await switchTo(ADMIN);
  await page.getByText("Sign in to start challenges").waitFor();
  if (await page.getByRole("button", { name: "Administrator" }).count() === 0) {} // owner nav appears from chain read, but API needs sign-in
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByText(/Signed in as 0xf39F/).waitFor({ timeout: 8000 });
});
await step("admin-approves-on-chain", async () => {
  await page.getByRole("button", { name: "Administrator" }).click();
  await page.getByRole("button", { name: /Approve reward/ }).first().click();
  await page.getByText(/Challenge approval confirmed on-chain/).waitFor({ timeout: 15000 });
});
await step("student-sees-reward", async () => {
  await switchTo(STUDENT);
  await page.waitForTimeout(800); // session restored from storage
  await page.getByRole("button", { name: "Overview" }).click();
  await page.waitForTimeout(800);
  const bal = await node.call({ to: "0x5FbDB2315678afecb367f032d93F642f64180aa3", data: new ethers.Interface(["function balanceOf(address,uint256)"]).encodeFunctionData("balanceOf", [STUDENT, 1]) });
  if (BigInt(bal) !== 50n) throw new Error("chain balance " + BigInt(bal));
  const txt = await page.locator(".stat-card").first().innerText();
  if (!txt.includes("50")) throw new Error("UI shows " + txt);
});
await step("transfer-coins", async () => {
  await page.getByRole("button", { name: "My assets" }).click();
  await page.getByPlaceholder("0x...").fill("0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC");
  await page.getByPlaceholder("10").fill("20");
  await page.getByRole("button", { name: /Send CyberCoins/ }).click();
  await page.getByText(/CyberCoin transfer confirmed on-chain/).waitFor({ timeout: 15000 });
});
await step("activity-shows-events", async () => {
  await page.getByRole("button", { name: "Activity" }).click();
  await page.getByText("Challenge approved").waitFor(); await page.getByText("CyberCoin transfer", { exact: true }).waitFor();
});

const solve = async (title, answer) => {
  await page.getByRole("button", { name: "Challenges", exact: true }).click();
  await page.locator("article.challenge-card", { hasText: title }).getByRole("button").click();
  await page.getByPlaceholder("Enter your answer").fill(answer);
  await page.getByRole("button", { name: /Submit answer/ }).click();
  await page.getByText(/waiting for administrator approval/).waitFor();
};
const approveAll = async () => {
  await switchTo(ADMIN); await page.waitForTimeout(600);
  await page.getByRole("button", { name: "Administrator" }).click();
  while (await page.getByRole("button", { name: "Approve reward" }).count()) {
    await page.getByRole("button", { name: "Approve reward" }).first().click();
    await page.getByText(/Challenge approval confirmed on-chain/).waitFor({ timeout: 15000 });
    await page.waitForTimeout(300);
  }
  await switchTo(STUDENT); await page.waitForTimeout(600);
};
await step("finish-foundations", async () => { await solve("SOC Operations", "4625"); await solve("Digital Forensics", "Run"); await approveAll(); });
await step("buy-access-pass", async () => {
  await page.getByRole("button", { name: "Training store" }).click();
  await page.locator("article.market-card").getByRole("button").click();
  await page.getByText(/Access purchase confirmed on-chain/).waitFor({ timeout: 15000 });
});
await step("advanced-challenge", async () => { await solve("Advanced SOC Investigations", "192.0.2.45"); await approveAll(); });
await step("claim-both-certificates", async () => {
  await page.getByRole("button", { name: "Certificates" }).click();
  for (let i = 0; i < 2; i++) {
    await page.getByRole("button", { name: /Claim certificate/ }).first().click();
    await page.getByText(/Certificate claim confirmed on-chain/).waitFor({ timeout: 15000 });
    await page.waitForTimeout(500);
  }
  await page.getByPlaceholder("10001").fill("10002");
  await page.getByRole("button", { name: /Verify/ }).click();
  await page.getByText("Valid certificate").waitFor();
  await page.getByPlaceholder("10001").fill("99999");
  await page.getByRole("button", { name: /Verify/ }).click();
  await page.getByText("Certificate not found").waitFor();
});
await page.screenshot({ path: "final.png", fullPage: false });
console.log("errors in console:", logs.filter(l => /^error|PAGEERROR/.test(l)).join("\n") || "none");
await browser.close(); node.destroy();
