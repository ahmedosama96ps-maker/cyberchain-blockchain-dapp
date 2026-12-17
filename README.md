# CyberChain

**A cybersecurity training and certification platform built on Ethereum with the ERC-1155 multi-token standard.**

Students solve hands-on cybersecurity challenges, earn on-chain rewards, unlock advanced training and claim certificates that anyone can verify on the blockchain, without trusting a central server.

![Solidity](https://img.shields.io/badge/Solidity-0.8.39-363636?logo=solidity)
![ERC-1155](https://img.shields.io/badge/Token-ERC--1155-3C3C3D?logo=ethereum)
![Hardhat](https://img.shields.io/badge/Hardhat-3-FFF100)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![Express](https://img.shields.io/badge/Express-5-000000?logo=express)
![Tests](https://img.shields.io/badge/contract%20tests-25%20passing-2ea44f)
![License](https://img.shields.io/badge/license-MIT-blue)

![CyberChain overview](docs/screenshots/01-overview.png)

---

## Table of contents

- [Why CyberChain](#why-cyberchain)
- [Features](#features)
- [ERC-1155 token model](#erc-1155-token-model)
- [Architecture](#architecture)
- [Tech stack](#tech-stack)
- [Project structure](#project-structure)
- [Getting started](#getting-started)
- [Testing](#testing)
- [Screenshots](#screenshots)
- [Security design](#security-design)
- [Documentation](#documentation)
- [Author](#author)
- [License](#license)

## Why CyberChain

Training certificates are usually PDFs or database rows that only the issuer can vouch for. They can be forged, lost, or disappear when a platform shuts down. CyberChain records every reward, badge and certificate on Ethereum, so:

- **Ownership is real**: rewards live in the student's own wallet, not in a platform account.
- **Rules are enforced by code**: only the administrator can mint rewards, a challenge can never be rewarded twice, and achievements cannot be traded.
- **Verification is public**: anyone can check a certificate ID against the contract, with no login and no trust in the platform.

## Features

| Area | What it does |
|---|---|
| **Wallet sign-in** | Password-free login with MetaMask using Sign-In with Ethereum (EIP-4361). Supports multiple wallet extensions (EIP-6963) and explains MetaMask errors in plain English. |
| **Challenges** | Four built-in challenges (Networking, SOC, Digital Forensics, Advanced SOC) with realistic evidence. Answers are checked off-chain so they stay secret. |
| **Admin approval** | Correct submissions enter a queue. The administrator approves each one with an on-chain transaction that mints the reward. |
| **CyberCoin rewards** | Students earn a fungible ERC-1155 coin they can transfer to other wallets. |
| **Skill badges** | One non-transferable (soulbound) badge per completed skill area. |
| **Training store** | Students spend 200 CC to buy the Advanced SOC access pass. The coins are burned and the pass is minted in the same transaction. |
| **Premium content** | The advanced challenge is only rewarded if the student holds the access pass, checked on-chain. |
| **Certificates** | Two learning paths. Completing a path lets the student claim a uniquely numbered, non-transferable certificate. |
| **Public verification** | Anyone can verify a certificate ID directly against the contract, without connecting a wallet. |
| **Activity feed** | Shows the contract's events (approvals, purchases, transfers, certificates) with their transaction hashes. |
| **Admin tools** | Register new challenges on-chain and publish their content to the backend. |

## ERC-1155 token model

One contract, `CyberChain.sol`, manages every asset type. This is exactly what ERC-1155 was designed for: fungible and non-fungible tokens side by side, with cheap batch operations.

| Token ID | Name | Type | Transferable | How it is obtained |
|---|---|---|---|---|
| `1` | CyberCoin (CC) | Fungible | Yes | Reward for each approved challenge |
| `101` | Networking badge | Non-fungible achievement | No | Complete *Networking Fundamentals* (+50 CC) |
| `102` | SOC badge | Non-fungible achievement | No | Complete *SOC Operations* (+100 CC) |
| `103` | Digital Forensics badge | Non-fungible achievement | No | Complete *Digital Forensics* (+150 CC) |
| `104` | Advanced SOC badge | Non-fungible achievement | No | Complete *Advanced SOC Investigations* (+200 CC, needs the pass) |
| `201` | Advanced SOC access pass | Non-fungible access token | No | Buy in the store for 200 CC (burned) |
| `10001+` | Certificates | Unique, one per claim | No | Claim after completing a learning path |

**Learning paths**

| Path ID | Path | Required challenges |
|---|---|---|
| `1` | Cybersecurity Foundations | 1, 2, 3 |
| `2` | Advanced SOC Investigations | 2, 4 and the access pass |

Non-transferability is enforced by overriding OpenZeppelin's `_update` hook: only CyberCoin (ID 1) may move between two non-zero addresses.

### Contract interface

| Function | Who can call | Purpose |
|---|---|---|
| `createChallenge(id, title, reward, badgeId, premium)` | Owner | Register a new challenge on-chain |
| `approveCompletion(student, challengeId)` | Owner | Mint the CyberCoin reward and badge for a verified submission |
| `purchaseAccess()` | Student | Burn 200 CC and mint the access pass |
| `claimCertificate(pathId)` | Student | Mint a unique certificate for a completed path |
| `verifyCertificate(certificateId)` | Anyone (view) | Return whether a certificate is valid, its owner, path and issue time |
| `isPathComplete(student, pathId)` / `hasAccess(student)` | Anyone (view) | Eligibility checks |
| `getChallengeIds()` | Anyone (view) | List registered challenges |
| `setMetadataURI(uri)` | Owner | Set the ERC-1155 metadata URI |

Events: `ChallengeCreated`, `CompletionApproved`, `AccessPurchased`, `CertificateIssued`, plus the standard ERC-1155 transfer events.

## Architecture

```mermaid
flowchart LR
    U["Student / Admin<br/>(browser)"] --> FE["React + Vite app<br/>localhost:5173"]
    FE <-- "sign messages<br/>send transactions" --> MM["MetaMask"]
    MM -- "JSON-RPC" --> NODE["Hardhat node<br/>chain 31337"]
    FE -- "read contract state<br/>(Ethers.js)" --> NODE
    FE -- "REST API<br/>(session token)" --> API["Express API<br/>localhost:3001"]
    API -- "read-only checks<br/>(owner, balances)" --> NODE
    API --> DB[("JSON store<br/>answers, submissions")]
    NODE --- SC["CyberChain.sol<br/>ERC-1155 + Ownable"]
```

**Who does what**

- **Smart contract** holds all value and rules: balances, rewards, pass, certificates.
- **MetaMask** holds the keys. Every state change is a transaction the user signs. The backend never holds a private key.
- **Express API** keeps challenge answers secret, checks submissions, and maintains the approval queue. It proves wallet ownership with a signed EIP-4361 message and reads the chain to decide who is the administrator.
- **React app** ties it together: it reads the contract directly, talks to the API for challenge content, and asks MetaMask to sign.

**A reward, step by step**

1. The student signs in by signing a one-time message in MetaMask.
2. The student submits an answer. The API checks it and queues it for approval.
3. The administrator clicks *Approve reward* and confirms the transaction in MetaMask.
4. The contract mints CyberCoins and the badge, emits `CompletionApproved`, and the app updates from chain state.

## Tech stack

| Layer | Technology |
|---|---|
| Smart contract | Solidity `^0.8.24` (built with solc 0.8.39, EVM target Osaka), OpenZeppelin Contracts 5 (`ERC1155`, `Ownable`) |
| Development chain and tooling | Hardhat 3, Hardhat Ignition (deployment), Mocha + Chai (tests), TypeScript |
| Blockchain library | Ethers.js 6 |
| Wallet | MetaMask (EIP-1193, EIP-6963, `personal_sign`) |
| Backend | Node.js 22, Express 5, Sign-In with Ethereum (EIP-4361) |
| Frontend | React 19, Vite |
| End-to-end testing | Playwright with a simulated wallet |

## Project structure

```
cyberchain-blockchain-dapp/
├── contracts/
│   └── CyberChain.sol          # ERC-1155 contract: coins, badges, pass, certificates
├── ignition/modules/
│   └── CyberChain.ts           # Hardhat Ignition deployment module
├── test/
│   └── CyberChain.ts           # 25 contract tests (Mocha + Chai)
├── backend/                    # Express verification API
│   ├── server.mjs              # Entry point
│   ├── src/                    # app (routes), auth (SIWE), content, store, config
│   ├── test/                   # Sign-in unit tests and API end-to-end tests
│   └── contract-abi.json
├── frontend/                   # React + Vite dashboard
│   ├── src/App.jsx             # Pages: overview, challenges, store, assets, certificates, activity, admin
│   ├── src/lib/wallet.js       # All MetaMask logic (connect, network, sign-in, transactions, errors)
│   ├── src/lib/api.js          # Backend API client
│   └── src/contract-abi.json
├── e2e/                        # Full browser flow test with a stand-in wallet
├── docs/                       # Documentation, presentation and screenshots
├── hardhat.config.ts
├── package.json
└── tsconfig.json
```

## Getting started

### Prerequisites

- [Node.js](https://nodejs.org/) 22.10 or newer
- [MetaMask](https://metamask.io/) browser extension
- Git

### 1. Install

```bash
git clone https://github.com/ahmedosama96ps-maker/cyberchain-blockchain-dapp.git
cd cyberchain-blockchain-dapp

npm install                 # Hardhat, OpenZeppelin, test tools
cd backend && npm install && cd ..
cd frontend && npm install && cd ..
```

Copy the example environment files (the defaults work for a local chain):

```bash
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env
```

On Windows PowerShell use `Copy-Item backend\.env.example backend\.env` (and the same for `frontend`).

### 2. Run (four terminals)

| Terminal | Folder | Command | Leave running? |
|---|---|---|---|
| 1 | project root | `npx hardhat node` | Yes |
| 2 | project root | `npx hardhat ignition deploy ignition/modules/CyberChain.ts --network localhost --reset` | No, it finishes |
| 3 | `backend` | `npm start` | Yes |
| 4 | `frontend` | `npm run dev` | Yes |

On a fresh node the contract is always deployed to `0x5FbDB2315678afecb367f032d93F642f64180aa3`, which is the address already set in the `.env.example` files.

### 3. Set up MetaMask

1. Add a network: **RPC URL** `http://127.0.0.1:8545`, **Chain ID** `31337`, **Currency** `ETH`.
2. Import two of the test accounts that `npx hardhat node` prints:
   - **Account #0** is the contract owner, so it acts as the **administrator**.
   - **Account #1** acts as a **student**.
   These are public Hardhat development keys. Never send real funds to them or use them on a real network.
3. Open `http://localhost:5173`, click **Connect wallet**, then **Sign in**.

> After restarting the Hardhat node, open MetaMask **Settings > Advanced > Clear activity tab data**. Otherwise MetaMask reuses old transaction nonces and transactions fail.

### 4. Try the full journey

1. As the student, solve the three free challenges.
2. Switch MetaMask to the admin account, sign in, and approve each submission under **Administrator**.
3. Switch back to the student: you now hold 300 CC and three badges.
4. Buy the Advanced SOC access pass in the **Training store** (200 CC is burned).
5. Solve the advanced challenge and have the admin approve it.
6. Claim both certificates under **Certificates**, then verify them by ID.
7. Send some CyberCoins under **My assets**. Badges and certificates are refused by the contract if you try to move them.

## Testing

| Suite | Command | What it covers |
|---|---|---|
| Smart contract (25 tests) | `npx hardhat test` (root) | Ownership, challenge registration, rewards, no duplicate rewards, premium gate, pass purchase, certificates, soulbound transfers, batch transfers, metadata |
| Backend sign-in (6 tests) | `npm test` (in `backend`) | EIP-4361 message format, single-use signatures, wrong-account signatures, malformed or expired input, session expiry and logout |
| Backend API end-to-end (5 tests) | `npm run test:e2e` (in `backend`) | Full API flow against a disposable chain (see the file header for setup) |
| Browser flow (13 steps) | `npm test` (in `e2e`, with the whole app running on a fresh chain) | The full user journey in a real browser with a stand-in wallet |

```
  CyberChain
    Deployment            ✔ 2
    Challenge registration ✔ 3
    Completion approval   ✔ 6
    Access pass           ✔ 4
    Certificates          ✔ 4
    Transfers             ✔ 4
    Metadata              ✔ 1

  25 passing
```

## Screenshots

| | |
|---|---|
| ![Overview](docs/screenshots/01-overview.png) **Overview**: balances, badges and learning-path progress read from the chain | ![Challenges](docs/screenshots/02-challenges.png) **Challenges**: free and premium challenges with their rewards |
| ![Challenge](docs/screenshots/03-challenge-detail.png) **Challenge**: evidence and answer form | ![Store](docs/screenshots/04-training-store.png) **Training store**: buy the access pass with CyberCoins |
| ![Admin](docs/screenshots/05-admin-approvals.png) **Administrator**: approve verified submissions on-chain | ![Assets](docs/screenshots/06-my-assets.png) **My assets**: ERC-1155 balances and CyberCoin transfer |
| ![Certificates](docs/screenshots/07-certificate-verified.png) **Certificates**: claim and publicly verify | ![Activity](docs/screenshots/08-activity.png) **Activity**: contract events with transaction hashes |

## Security design

- **Owner-only minting**: `approveCompletion` and `createChallenge` use OpenZeppelin `onlyOwner`.
- **No double rewards**: `completed[student][challengeId]` blocks a second reward for the same challenge.
- **Soulbound credentials**: badges, the pass and certificates cannot be transferred; only CyberCoin moves.
- **On-chain premium gate**: the advanced reward requires the access pass, checked by the contract itself.
- **No private keys on the server**: the backend is read-only on the chain; every state change is signed in MetaMask.
- **Sign-In with Ethereum**: one-time nonces, domain and chain binding, expiring sessions, and a wrong signature cannot cancel a real user's pending login.
- **Hardened API**: rate limits on login and answer attempts, rejection of cross-site POSTs, and answers never sent to the browser.
- **Dependencies**: exact versions pinned in the app folders; `npm audit` reports 0 vulnerabilities for the backend and frontend.

**Limitations**: this is an academic project that runs on a local development chain. Challenge answers are verified off-chain by the API, and there is a single administrator. Moving to a public testnet, role-based access control and on-chain metadata are natural next steps.

## Documentation

- [Project documentation (Word)](docs/CyberChain-Documentation.docx): full report covering design, contract, architecture, sign-in flow, testing and setup.
- [Presentation (PowerPoint)](docs/CyberChain-Presentation.pptx): 28-slide project presentation.

## Author

**Ahmed Osama** (Student ID 231027258)
Blockchain & Applications course project, Arab Academy for Science, Technology and Maritime Transport (AAST).

## License

Released under the [MIT License](LICENSE).
