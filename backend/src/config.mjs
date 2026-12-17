import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ethers } from "ethers";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

// All settings can be overridden through backend/.env (see .env.example).
export function loadConfig(env = process.env) {
  const appOrigin = new URL(env.APP_ORIGIN || "http://localhost:5173");
  return {
    port: Number(env.PORT || 3001),
    host: env.HOST || "127.0.0.1",
    rpcUrl: env.RPC_URL || "http://127.0.0.1:8545",
    chainId: Number(env.CHAIN_ID || 31337),
    contractAddress: ethers.getAddress(env.CONTRACT_ADDRESS || "0x5FbDB2315678afecb367f032d93F642f64180aa3"),
    // The browser origin that is allowed to sign in (the Vite dev server).
    appOrigin: appOrigin.origin,
    appDomain: appOrigin.host,
    dataFile: env.DATA_FILE || join(ROOT, "data", "state.json"),
    nonceTtlMs: 5 * 60 * 1000,
    sessionTtlMs: 2 * 60 * 60 * 1000,
  };
}

export const ABI = JSON.parse(readFileSync(join(ROOT, "contract-abi.json"), "utf8"));
