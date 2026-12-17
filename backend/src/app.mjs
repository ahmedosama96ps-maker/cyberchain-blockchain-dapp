import express from "express";
import { ethers } from "ethers";
import { WalletAuth, httpError } from "./auth.mjs";
import { SEEDED_CONTENT, normalizeAnswer, publicContent } from "./content.mjs";

const FIELD_LIMITS = { category: 60, difficulty: 60, description: 500, evidence: 6000, question: 500, answer: 200 };

// Very small fixed-window rate limiter (per IP + route group).
function rateLimit({ windowMs, max }) {
  const hits = new Map();
  return (req, res, next) => {
    const key = req.ip;
    const t = Date.now();
    const entry = hits.get(key);
    if (!entry || entry.reset < t) hits.set(key, { count: 1, reset: t + windowMs });
    else if (++entry.count > max) return res.status(429).json({ error: "Too many requests. Wait a moment and try again." });
    next();
  };
}

function validId(value) {
  if (!/^[1-9]\d{0,15}$/.test(String(value))) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) ? id : null;
}

export function createApp({ config, contract, provider, store, auth = new WalletAuth(config), log = console }) {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", "loopback");
  app.use(express.json({ limit: "32kb" }));

  // Browsers always send Origin on POST. Reject requests from other web pages
  // so a random site cannot use the API from a visitor's browser.
  app.use((req, res, next) => {
    const origin = req.get("origin");
    if (req.method !== "GET" && origin && origin !== config.appOrigin) {
      return res.status(403).json({ error: `Requests are only accepted from ${config.appOrigin}.` });
    }
    next();
  });

  const contentFor = (id) => store.content[id] || SEEDED_CONTENT[id];
  const sameAddress = (a, b) => a.toLowerCase() === b.toLowerCase();

  async function getChallenge(id) {
    const c = await contract.challenges(id);
    return c.reward > 0n ? c : null;
  }
  async function canRead(wallet, challenge) {
    return !challenge.premium || (await contract.hasAccess(wallet));
  }

  function authenticated(req, res, next) {
    const token = req.get("authorization")?.replace(/^Bearer\s+/i, "");
    const session = auth.session(token);
    if (!session) return next(httpError(401, "Your sign-in has expired. Click Sign in to continue."));
    req.wallet = session.address;
    req.token = token;
    next();
  }
  async function administrator(req, res, next) {
    if (!sameAddress(await contract.owner(), req.wallet)) return next(httpError(403, "Administrator wallet required."));
    next();
  }

  // ---- Public ----
  app.get("/api/health", async (req, res) => {
    const [net, code] = await Promise.all([provider.getNetwork(), provider.getCode(config.contractAddress)]);
    if (code === "0x") throw httpError(503, "No CyberChain contract at the configured address. Deploy it and restart the backend.");
    const ids = await contract.getChallengeIds();
    res.json({ online: true, chainId: Number(net.chainId), contract: config.contractAddress, challenges: ids.length, appOrigin: config.appOrigin });
  });

  app.get("/api/challenges", async (req, res) => {
    const ids = await contract.getChallengeIds();
    const challenges = await Promise.all(ids.map(async (id) => {
      const c = await contract.challenges(id);
      return { id: Number(id), title: c.title, reward: c.reward.toString(), badgeId: Number(c.badgeId), premium: c.premium, ...publicContent(contentFor(String(id))) };
    }));
    res.json({ challenges });
  });

  // ---- Wallet sign-in ----
  const authLimiter = rateLimit({ windowMs: 60_000, max: 30 });
  app.post("/api/auth/nonce", authLimiter, (req, res) => {
    if (!ethers.isAddress(req.body?.address || "")) throw httpError(400, "Invalid wallet address.");
    const { message, address } = auth.createChallenge(req.body.address);
    res.json({ message, address });
  });

  app.post("/api/auth/verify", authLimiter, (req, res) => {
    const { address, signature } = req.body || {};
    try {
      res.json(auth.verify(address, signature));
    } catch (e) {
      log.warn(`[auth] sign-in rejected for ${String(address).slice(0, 42)}: ${e.message}`);
      throw e;
    }
  });

  app.get("/api/auth/session", authenticated, (req, res) => res.json({ address: req.wallet }));
  app.post("/api/auth/logout", authenticated, (req, res) => {
    auth.logout(req.token);
    res.json({ ok: true });
  });

  // ---- Student ----
  app.get("/api/challenges/:id", authenticated, async (req, res) => {
    const id = validId(req.params.id);
    if (!id) throw httpError(400, "Invalid challenge ID.");
    const c = await getChallenge(id);
    if (!c) throw httpError(404, "Challenge not found.");
    if (!(await canRead(req.wallet, c))) throw httpError(403, "Advanced SOC access pass required.");
    const content = contentFor(id);
    if (!content) throw httpError(404, "Challenge content has not been published by the administrator.");
    res.json({ id, title: c.title, reward: c.reward.toString(), badgeId: Number(c.badgeId), premium: c.premium, ...publicContent(content, true) });
  });

  const submitLimiter = rateLimit({ windowMs: 60_000, max: 20 });
  app.post("/api/challenges/:id/submit", authenticated, submitLimiter, async (req, res) => {
    const id = validId(req.params.id);
    if (!id) throw httpError(400, "Invalid challenge ID.");
    const c = await getChallenge(id);
    const content = contentFor(id);
    if (!c || !content) throw httpError(404, "Challenge unavailable.");
    if (!(await canRead(req.wallet, c))) throw httpError(403, "Advanced SOC access pass required.");
    if (await contract.completed(req.wallet, id)) throw httpError(409, "This challenge is already completed on-chain.");
    const answer = normalizeAnswer(req.body?.answer);
    if (!answer) throw httpError(400, "Enter an answer.");
    if (answer.length > 200 || answer !== normalizeAnswer(content.answer)) throw httpError(422, "Incorrect answer. Re-examine the evidence.");
    const key = `${config.contractAddress.toLowerCase()}:${req.wallet.toLowerCase()}:${id}`;
    if (!store.submissions[key]) {
      store.submissions[key] = { id: key, contract: config.contractAddress, student: req.wallet, challengeId: id, title: c.title, submittedAt: new Date().toISOString() };
      store.save();
    }
    res.json({ correct: true, status: "pending", message: "Correct! Your answer is waiting for administrator approval." });
  });

  // Only records for the currently configured contract are shown.
  const currentSubmissions = () =>
    Object.values(store.submissions).filter((s) => !s.contract || sameAddress(s.contract, config.contractAddress));
  async function withStatus(s) {
    const approved = await contract.completed(s.student, s.challengeId);
    return { ...s, status: approved ? "approved" : "pending" };
  }

  app.get("/api/me/submissions", authenticated, async (req, res) => {
    const mine = currentSubmissions().filter((s) => sameAddress(s.student, req.wallet));
    res.json({ submissions: await Promise.all(mine.map(withStatus)) });
  });

  // ---- Administrator ----
  app.get("/api/admin/submissions", authenticated, administrator, async (req, res) => {
    const all = currentSubmissions().sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));
    res.json({ submissions: await Promise.all(all.map(withStatus)) });
  });

  app.post("/api/admin/content", authenticated, administrator, async (req, res) => {
    const id = validId(req.body?.challengeId);
    if (!id || !(await getChallenge(id))) throw httpError(400, "Register this challenge on-chain first.");
    const content = {};
    for (const [field, max] of Object.entries(FIELD_LIMITS)) {
      const value = req.body?.[field];
      if (typeof value !== "string" || !value.trim() || value.length > max) throw httpError(400, `Invalid ${field}.`);
      content[field] = value.trim();
    }
    store.content[id] = content;
    store.save();
    res.json({ saved: true, challengeId: id });
  });

  app.use((req, res) => res.status(404).json({ error: "Endpoint not found." }));
  // eslint-disable-next-line no-unused-vars
  app.use((e, req, res, next) => {
    if (e.type === "entity.parse.failed" || e.type === "entity.too.large") return res.status(400).json({ error: "Malformed request." });
    if (e.expose && e.status) return res.status(e.status).json({ error: e.message });
    log.error("[api]", e.shortMessage || e.message || e);
    res.status(503).json({ error: "Service unavailable. Check that the Hardhat node is running and the contract is deployed." });
  });

  return app;
}
