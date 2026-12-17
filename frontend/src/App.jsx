import { useCallback, useEffect, useRef, useState } from "react";
import { Contract, JsonRpcProvider, ZeroAddress, getAddress, isAddress } from "ethers";
import {
  ShieldCheck, LayoutDashboard, BookOpen, Wallet, Award, Store, History,
  Shield, Network, Search, LockKeyhole, Coins, CheckCircle2, ArrowRight,
  RefreshCw, Terminal, AlertCircle, LogOut,
  ChevronRight, ListChecks, KeyRound, Menu, X, UserCog, Copy, FileCheck2,
  ScanLine, Activity
} from "lucide-react";
import ABI from "./contract-abi.json";
import { api } from "./lib/api.js";
import * as wallet from "./lib/wallet.js";

const ADDRESS = getAddress(import.meta.env.VITE_CONTRACT_ADDRESS || "0x5FbDB2315678afecb367f032d93F642f64180aa3");
const CHAIN = 31337;
const RPC_URL = new URL("/rpc", window.location.origin).toString();
const rpc = new JsonRpcProvider(RPC_URL, CHAIN, { staticNetwork: true });
const read = new Contract(ADDRESS, ABI, rpc);
const ASSETS = [
  { id: 1, label: "CyberCoins", kind: "Transferable · fungible", icon: Coins },
  { id: 101, label: "Networking badge", kind: "Non-transferable achievement", icon: Network },
  { id: 102, label: "SOC badge", kind: "Non-transferable achievement", icon: Shield },
  { id: 103, label: "Digital Forensics badge", kind: "Non-transferable achievement", icon: ScanLine },
  { id: 104, label: "Advanced SOC badge", kind: "Non-transferable achievement", icon: ShieldCheck },
  { id: 201, label: "Advanced SOC access", kind: "Non-transferable access pass", icon: KeyRound }
];
const PATHS = [
  { id: 1, title: "Cybersecurity Foundations", description: "Network analysis, SOC triage and forensic fundamentals.", ids: [1,2,3] },
  { id: 2, title: "Advanced SOC Investigations", description: "Foundational SOC skills and the gated investigation lab.", ids: [2,4], premium: true }
];
const NAV = [
  ["dashboard","Overview",LayoutDashboard], ["challenges","Challenges",BookOpen],
  ["market","Training store",Store], ["inventory","My assets",Wallet],
  ["certificates","Certificates",Award], ["activity","Activity",History]
];
const EMPTY_FORM = { challengeId:"", title:"", reward:"50", badgeId:"101", premium:false, category:"Networking", difficulty:"Intermediate", description:"", evidence:"", question:"", answer:"" };
const fmt = (v) => v === undefined || v === null ? "—" : String(v);
const short = (v) => v ? v.slice(0,6) + "…" + v.slice(-4) : "—";
const same = (a,b) => Boolean(a && b && a.toLowerCase() === b.toLowerCase());
const errText = wallet.describeError;
const TOKEN_KEY = "cyberchain.session.";
function showTime(value) { return value ? new Date(Number(value) * 1000).toLocaleString() : "—"; }

function Section({title, description, right, children}) {
  return <section className="section"><div className="section-head"><div><h2>{title}</h2>{description && <p>{description}</p>}</div>{right}</div>{children}</section>;
}
function Empty({icon: Icon = AlertCircle, title, message, children}) {
  return <div className="empty"><Icon size={28}/><h3>{title}</h3><p>{message}</p>{children}</div>;
}
function Pill({children,tone=""}) { return <span className={"pill "+tone}>{children}</span>; }

export default function App() {
  const [page,setPage] = useState("dashboard");
  const [mobile,setMobile] = useState(false);
  const [account,setAccount] = useState("");
  const [token,setToken] = useState("");
  const [owner,setOwner] = useState("");
  const [chainOk,setChainOk] = useState(false);
  const [backendOk,setBackendOk] = useState(false);
  const [challengeList,setChallengeList] = useState([]);
  const [balances,setBalances] = useState({});
  const [completed,setCompleted] = useState({});
  const [certificateIds,setCertificateIds] = useState({});
  const [eligibility,setEligibility] = useState({});
  const [submissions,setSubmissions] = useState([]);
  const [adminQueue,setAdminQueue] = useState([]);
  const [busy,setBusy] = useState("");
  const [notice,setNotice] = useState(null);
  const [selected,setSelected] = useState(null);
  const [answer,setAnswer] = useState("");
  const [search,setSearch] = useState("");
  const [filter,setFilter] = useState("all");
  const [verifyId,setVerifyId] = useState("");
  const [verification,setVerification] = useState(null);
  const [recipient,setRecipient] = useState("");
  const [amount,setAmount] = useState("");
  const [form,setForm] = useState({...EMPTY_FORM});
  const [activity,setActivity] = useState([]);
  const [walletName,setWalletName] = useState(null);
  const [walletChain,setWalletChain] = useState(null);
  const walletRef = useRef(null);
  const isAdmin = same(owner,account);
  const hasPass = Number(balances[201] || 0) > 0;
  const earnedBadges = ASSETS.filter(a => a.id >= 101 && a.id <= 104 && Number(balances[a.id] || 0)>0);
  const completedCount = Object.values(completed).filter(Boolean).length;
  const numCertificates = Object.values(certificateIds).filter(v => v && Number(v)>0).length;
  const showNotice = (text,type="success") => setNotice({text,type});
  const go = (id) => { setPage(id); setMobile(false); setSelected(null); window.scrollTo(0,0); };

  const refresh = useCallback(async (wallet = account, auth = token) => {
    let chainOwner = "";
    try {
      const code = await rpc.getCode(ADDRESS,"latest");
      if (code === "0x") throw new Error("Contract is missing; deploy CyberChain again.");
      const [chainOwnerResult, ids] = await Promise.all([read.owner(),read.getChallengeIds()]);
      chainOwner = chainOwnerResult;
      setOwner(chainOwner);
      setChainOk(true);
      const chainChallenges = await Promise.all(ids.map(async id=>{
        const c = await read.challenges(id);
        return { id:Number(id), title:c.title, reward:c.reward.toString(), badgeId:Number(c.badgeId), premium:c.premium };
      }));
      let offchain = [];
      try {
        const health = await api("/health");
        if (!same(health.contract, ADDRESS) || health.chainId !== CHAIN) throw new Error("Backend is configured for a different deployment.");
        offchain = (await api("/challenges")).challenges;
        setBackendOk(true);
      } catch { setBackendOk(false); }
      setChallengeList(chainChallenges.map(c => ({category:"Custom",difficulty:"Unrated",available:false,...c,...offchain.find(x=>x.id===c.id)})));
      if (wallet) {
        const [b, status, certs, eligible] = await Promise.all([
          read.balanceOfBatch(ASSETS.map(()=>wallet),ASSETS.map(a=>a.id)),
          Promise.all(ids.map(id=>read.completed(wallet,id))),
          Promise.all(PATHS.map(p=>read.certificateOf(wallet,p.id))),
          Promise.all(PATHS.map(p=>read.isPathComplete(wallet,p.id)))
        ]);
        setBalances(Object.fromEntries(ASSETS.map((a,i)=>[a.id,b[i].toString()])));
        setCompleted(Object.fromEntries(ids.map((id,i)=>[Number(id),status[i]])));
        setCertificateIds(Object.fromEntries(PATHS.map((p,i)=>[p.id,certs[i].toString()])));
        setEligibility(Object.fromEntries(PATHS.map((p,i)=>[p.id,eligible[i]])));
      } else {
        setBalances({}); setCompleted({}); setCertificateIds({}); setEligibility({});
      }
    } catch (e) {
      setChainOk(false); setBackendOk(false); setOwner("");
      setChallengeList([]); setBalances({}); setCompleted({}); setCertificateIds({}); setEligibility({});
      console.warn("Blockchain check:",errText(e));
    }
    if (wallet && auth) {
      try { setSubmissions((await api("/me/submissions",auth)).submissions); }
      catch { setSubmissions([]); }
      if (same(wallet,chainOwner)) {
        try { setAdminQueue((await api("/admin/submissions",auth)).submissions); }
        catch { setAdminQueue([]); }
      } else { setAdminQueue([]); }
    } else { setSubmissions([]); setAdminQueue([]); }
  },[account,token]);

  useEffect(()=>{ refresh(); },[refresh]);

  // Restore a wallet that already granted this site access (no popup), and
  // follow MetaMask account / network changes.
  useEffect(()=>{
    let provider; let cancelled = false;
    async function adopt(accounts) {
      const next = accounts?.[0] ? getAddress(accounts[0]) : "";
      setSelected(null);
      setAccount(next);
      setToken("");
      if (!next) return;
      const saved = sessionStorage.getItem(TOKEN_KEY + next.toLowerCase());
      if (saved) {
        try {
          const s = await api("/auth/session", saved);
          if (!cancelled && same(s.address, next)) { setToken(saved); return; }
        } catch { sessionStorage.removeItem(TOKEN_KEY + next.toLowerCase()); }
      }
    }
    function onAccounts(accounts) {
      adopt(accounts);
      setPage(p => p === "admin" ? "dashboard" : p);
      setNotice(accounts?.length ? {type:"info",text:"MetaMask account changed to "+short(getAddress(accounts[0]))+". Sign in with this account to continue."} : {type:"info",text:"Wallet disconnected."});
    }
    function onChain(hex) { setWalletChain(Number(BigInt(hex))); }
    (async()=>{
      const found = await wallet.findWallet();
      if (cancelled || !found) { setWalletName(""); return; }
      provider = found.provider; walletRef.current = provider; setWalletName(found.name);
      try {
        setWalletChain(await wallet.getChainId(provider));
        await adopt(await wallet.getAuthorizedAccounts(provider));
      } catch (e) { console.warn("Wallet check:", errText(e)); }
      provider.on?.("accountsChanged",onAccounts);
      provider.on?.("chainChanged",onChain);
    })();
    return ()=>{ cancelled = true; provider?.removeListener?.("accountsChanged",onAccounts); provider?.removeListener?.("chainChanged",onChain); };
  },[]);

  const loadActivity = useCallback(async ()=>{
    if (!chainOk || !account) { setActivity([]); return; }
    try {
      const latest = await rpc.getBlockNumber();
      const from = Math.max(0,latest-5000);
      const events = await Promise.all([
        read.queryFilter(read.filters.CompletionApproved(),from,latest),
        read.queryFilter(read.filters.AccessPurchased(),from,latest),
        read.queryFilter(read.filters.CertificateIssued(),from,latest),
        read.queryFilter(read.filters.TransferSingle(),from,latest)
      ]);
      const result = [];
      function add(e,who,title,detail){if(isAdmin || same(who,account))result.push({id:e.transactionHash+":"+e.index,title,detail,block:e.blockNumber,index:e.index,hash:e.transactionHash});}
      events[0].forEach(e=>add(e,e.args.student,"Challenge approved","Challenge #"+e.args.challengeId+" · +"+e.args.reward+" CC"));
      events[1].forEach(e=>add(e,e.args.student,"Access pass purchased","−"+e.args.price+" CC"));
      events[2].forEach(e=>add(e,e.args.student,"Certificate issued","Certificate #"+e.args.certificateId));
      events[3].forEach(e=>{
        if(e.args.id!==1n || same(e.args.from,ZeroAddress) || same(e.args.to,ZeroAddress))return;
        if(isAdmin || same(e.args.from,account) || same(e.args.to,account)){
          result.push({id:e.transactionHash+":"+e.index,title:"CyberCoin transfer",detail:e.args.value+" CC · "+short(e.args.from)+" → "+short(e.args.to),block:e.blockNumber,index:e.index,hash:e.transactionHash});
        }
      });
      result.sort((a,b)=>b.block-a.block||b.index-a.index);
      setActivity(result);
    } catch(e){showNotice(errText(e),"error");}
  },[account,chainOk,isAdmin]);
  useEffect(()=>{if(page==="activity")loadActivity();},[page,loadActivity]);

  // Step 1 + 2: get permission to see the account, and make sure MetaMask is on
  // the local chain. Then go straight to sign-in so the user sees one flow.
  async function connect() {
    if (busy) return;
    setNotice(null);
    const provider = walletRef.current || (await wallet.findWallet())?.provider;
    if (!provider) { showNotice("MetaMask was not found. Install the MetaMask extension in this browser, then reload the page.","error"); return; }
    walletRef.current = provider;
    let address;
    setBusy("Waiting for MetaMask: connect account");
    try {
      const accounts = await wallet.requestAccounts(provider);
      if (!accounts?.length) throw new Error("No account was selected in MetaMask.");
      address = getAddress(accounts[0]);
      setAccount(address); setToken("");
      setBusy("Waiting for MetaMask: switch network");
      await wallet.ensureNetwork(provider);
      setWalletChain(CHAIN);
    } catch (e) { showNotice(errText(e),"error"); setBusy(""); return; }
    setBusy("");
    await signIn(address);
  }

  // Step 3: prove ownership of the address by signing the server's one-time
  // message. Free: it is not a transaction.
  async function signIn(address = account) {
    if (busy || !address) return;
    const provider = walletRef.current;
    if (!provider) { showNotice("MetaMask was not found. Reload the page.","error"); return; }
    setNotice(null);
    let stage = "request a sign-in message from the backend";
    try {
      setBusy("Preparing sign-in");
      const { message } = await api("/auth/nonce", null, { address });
      // Re-confirm access right before signing. eth_requestAccounts makes
      // MetaMask unlock itself if needed and returns the exact account string
      // it has authorized for this site (no popup if already connected).
      stage = "confirm the account with MetaMask";
      setBusy("Waiting for MetaMask: confirm account");
      const authorized = await wallet.requestAccounts(provider);
      const signerAccount = authorized?.find(a => same(a, address));
      if (!signerAccount) throw new Error("MetaMask's selected account is "+(authorized?.[0]?short(getAddress(authorized[0])):"none")+", not "+short(address)+". Select "+short(address)+" in MetaMask and click Sign in again.");
      stage = "sign the message in MetaMask";
      setBusy("Waiting for MetaMask: sign-in signature");
      let signature;
      try {
        signature = await wallet.signMessage(provider, signerAccount, message);
      } catch (e) {
        if (wallet.walletErrorCode(e) !== 4100) throw e;
        // MetaMask says the account is not authorized for this site even
        // though it is listed as connected. Re-grant the permission once
        // (MetaMask shows its Connect window) and retry.
        console.warn("[CyberChain sign-in] personal_sign returned 4100; re-requesting account permission", e);
        stage = "re-authorize the account in MetaMask";
        setBusy("Waiting for MetaMask: re-connect account");
        await wallet.requestPermissions(provider);
        const again = await wallet.getAuthorizedAccounts(provider);
        const retryAccount = again?.find(a => same(a, address));
        if (!retryAccount) throw new Error("In the MetaMask Connect window, tick "+short(address)+" and confirm, then click Sign in again.");
        stage = "sign the message in MetaMask";
        setBusy("Waiting for MetaMask: sign-in signature");
        signature = await wallet.signMessage(provider, retryAccount, message);
      }
      stage = "verify the signature";
      setBusy("Verifying signature");
      const result = await api("/auth/verify", null, { address, signature });
      sessionStorage.setItem(TOKEN_KEY + address.toLowerCase(), result.token);
      setToken(result.token);
      showNotice("Signed in as "+short(address)+".");
      await refresh(address, result.token);
    } catch (e) {
      console.error("[CyberChain sign-in] failed to "+stage, {code: wallet.walletErrorCode(e), message: e?.message, wallet: walletName, error: e});
      const code = wallet.walletErrorCode(e);
      showNotice("Sign-in failed while trying to "+stage+": "+errText(e)+(code!==undefined?" [code "+code+", wallet: "+(walletName||"unknown")+"]":""),"error");
    } finally { setBusy(""); }
  }

  async function disconnect() {
    if (token) api("/auth/logout", token, {}).catch(()=>{});
    if (account) sessionStorage.removeItem(TOKEN_KEY + account.toLowerCase());
    setAccount("");setToken("");setSelected(null);setPage("dashboard");
    setNotice({type:"info",text:"Signed out. To fully remove site access, use MetaMask > Connected sites."});
    setBalances({});setCompleted({});setEligibility({});setCertificateIds({});
  }

  // Step 4: Ethers signer for real transactions, pinned to the signed-in account.
  async function walletContract() {
    const provider = walletRef.current;
    if (!account || !provider) throw new Error("Connect your MetaMask wallet first.");
    const current = await wallet.getAuthorizedAccounts(provider);
    if (!current?.length || !same(current[0], account)) throw new Error("MetaMask's selected account is not "+short(account)+". Switch back to it in MetaMask or sign in again.");
    if (await wallet.getChainId(provider) !== CHAIN) await wallet.ensureNetwork(provider);
    return read.connect(await wallet.getSigner(provider, account));
  }
  async function transact(label,operation) {
    if(busy)return;
    setBusy(label);setNotice(null);
    try{
      const write=await walletContract();
      const tx=await operation(write);
      const receipt=await tx.wait();
      if(receipt.status!==1)throw new Error("Transaction reverted.");
      showNotice(label+" confirmed on-chain.");
      await refresh();
      if(page==="activity")await loadActivity();
      return true;
    }catch(e){showNotice(errText(e),"error");return false;}
    finally{setBusy("");}
  }

  async function openChallenge(challenge) {
    if(!account || !token){showNotice("Connect and sign in with your wallet to start a challenge.","info");return;}
    if(challenge.premium&&!hasPass){go("market");showNotice("Purchase the Advanced SOC access pass to unlock this challenge.","info");return;}
    setBusy("Opening challenge");setNotice(null);
    try{setSelected(await api("/challenges/"+challenge.id,token));setAnswer("");}
    catch(e){showNotice(errText(e),"error");}
    finally{setBusy("");}
  }
  async function submitAnswer(e) {
    e.preventDefault(); if(!selected || busy)return;
    setBusy("Checking answer");setNotice(null);
    try{
      const data=await api("/challenges/"+selected.id+"/submit",token,{answer});
      showNotice(data.message);
      setAnswer("");setSelected(null);await refresh();
    }catch(e){showNotice(errText(e),"error");}
    finally{setBusy("");}
  }
  async function verify(e) {
    e.preventDefault();setVerification(null);
    if(!/^\d+$/.test(verifyId)||BigInt(verifyId)<=0n){showNotice("Enter a valid certificate token ID.","error");return;}
    setBusy("Verifying certificate");setNotice(null);
    try{
      const c=await read.verifyCertificate(BigInt(verifyId));
      setVerification({valid:c.valid,student:c.student,pathId:Number(c.pathId),issuedAt:c.issuedAt.toString()});
    }catch(e){showNotice(errText(e),"error");}
    finally{setBusy("");}
  }
  async function transfer(e) {
    e.preventDefault();
    if(!isAddress(recipient)||same(recipient,ZeroAddress)||!/^\d+$/.test(amount)||BigInt(amount)<=0n){showNotice("Enter a valid recipient and positive whole-coin amount.","error");return;}
    if(BigInt(amount)>BigInt(balances[1]||0)){showNotice("Insufficient CyberCoins.","error");return;}
    if(await transact("CyberCoin transfer",w=>w.safeTransferFrom(account,recipient,1,BigInt(amount),"0x"))){setRecipient("");setAmount("");}
  }
  async function register(e) {
    e.preventDefault(); if(busy)return;
    setBusy("Publishing challenge");setNotice(null);
    try {
      if(!isAdmin||!token)throw new Error("Connect and authenticate as the administrator.");
      const id=Number(form.challengeId);
      if(!Number.isSafeInteger(id)||id<=0||!/^[1-9]\d*$/.test(form.reward))throw new Error("Enter positive challenge ID and reward.");
      const existing=await read.challenges(id);
      const title=form.title.trim();
      if(existing.reward===0n){
        const write=await walletContract();
        const tx=await write.createChallenge(id,title,BigInt(form.reward),Number(form.badgeId),form.premium);
        await tx.wait();
      }else if(existing.title!==title || existing.reward!==BigInt(form.reward) || Number(existing.badgeId)!==Number(form.badgeId) || existing.premium!==form.premium){
        throw new Error("This challenge ID already exists. Match its on-chain title, reward, badge and access type to update its off-chain content.");
      }
      await api("/admin/content",token,{...form,challengeId:id});
      setForm({...EMPTY_FORM});showNotice("Challenge registered and training content published.");await refresh();
    }catch(e){showNotice(errText(e)+" If already registered on-chain, retry with identical fields to publish its content.","error");await refresh();}
    finally{setBusy("");}
  }
  function copy(value){navigator.clipboard?.writeText(value).then(()=>showNotice("Copied to clipboard.")).catch(()=>showNotice("Copy failed.","error"));}
  const statusOf=(id)=>completed[id]?"completed":submissions.some(s=>s.challengeId===id&&s.status==="pending")?"pending":"available";
  const displayed=challengeList.filter(c=>(filter==="all"|| (filter==="premium"?c.premium:filter==="completed"?completed[c.id]:!c.premium))&&((c.title+" "+c.category).toLowerCase().includes(search.toLowerCase())));
  const displayWallet=account?short(account):"Connect wallet";
  const pageTitle={dashboard:"Overview",challenges:"Challenges",market:"Training store",inventory:"My assets",certificates:"Certificates",activity:"Activity",admin:"Administrator"}[page];
  return <div className="shell">
    {mobile&&<button className="mobile-overlay" aria-label="Close navigation" onClick={()=>setMobile(false)}/>}
    <aside className={"sidebar "+(mobile?"open":"")}>
      <button className="brand" onClick={()=>go("dashboard")}><span className="brand-icon"><ShieldCheck size={25}/></span><span>Cyber<span className="accent">Chain</span><small>SECURITY ACADEMY</small></span></button>
      <nav aria-label="Main navigation">
        {NAV.map(([id,label,Icon])=><button key={id} className={"nav-item "+(page===id?"active":"")} onClick={()=>go(id)}><Icon size={19}/><span>{label}</span>{page===id&&<ChevronRight className="nav-arrow" size={15}/>}</button>)}
        {isAdmin&&<><div className="nav-section">Management</div><button className={"nav-item "+(page==="admin"?"active":"")} onClick={()=>go("admin")}><UserCog size={19}/><span>Administrator</span></button></>}
      </nav>
      <div className="sidebar-bottom"><div className="network-card"><div className="network-title"><span className={"dot "+(chainOk?"online":"")}/>Local Ethereum</div><span>Chain ID 31337 · ERC-1155</span><button className="text-link network-address" onClick={()=>copy(ADDRESS)}>{short(ADDRESS)} <Copy size={13}/></button></div><p>Learning environment · Test ETH</p></div>
    </aside>
    <main className="main">
      <header className="topbar">
        <div className="top-left"><button className="icon-button mobile-menu" aria-label="Open navigation" onClick={()=>setMobile(true)}><Menu size={22}/></button><span className="breadcrumb">CyberChain <ChevronRight size={15}/> <strong>{pageTitle}</strong></span></div>
        <div className="top-actions"><button className="icon-button refresh-btn" title="Refresh blockchain data" aria-label="Refresh data" disabled={!!busy} onClick={()=>{setNotice(null);refresh();if(page==="activity")loadActivity();}}><RefreshCw size={17}/></button><span className={"connection-state "+(chainOk?"good":"bad")}><span className={"dot "+(chainOk?"online":"")}/>{chainOk?"Node online":"Node offline"}</span><button className="wallet-button" disabled={!!busy} title={account?(token?"Signed in. Click to copy address":"Click to sign in"):"Connect MetaMask"} onClick={()=>account?(token?copy(account):signIn()):connect()}><Wallet size={17}/><span>{displayWallet}</span>{account&&<span className={"dot "+(token?"online":"")}/>}</button>{account&&<button className="icon-button" title="Disconnect" aria-label="Disconnect wallet" onClick={disconnect}><LogOut size={17}/></button>}</div>
      </header>
      <div className="content">
        {!chainOk&&<div className="alert error"><AlertCircle size={19}/><div><strong>Blockchain unavailable</strong><p>Keep the Hardhat node running and deploy CyberChain at the configured address.</p></div></div>}
        {chainOk&&!backendOk&&<div className="alert info"><AlertCircle size={19}/><div><strong>Verification backend offline</strong><p>Start the backend to submit answers and approve completions. Blockchain-only actions remain available.</p></div></div>}
        {walletName===""&&<div className="alert info"><Wallet size={19}/><div><strong>MetaMask not detected</strong><p>Install the official MetaMask extension in this browser, then reload. You can still browse challenges and verify certificates.</p></div></div>}
        {account&&walletChain!==null&&walletChain!==CHAIN&&<div className="alert error"><AlertCircle size={19}/><div><strong>MetaMask is on another network</strong><p>Switch to CyberChain Local (chain ID 31337) to send transactions.</p></div><button className="button secondary" disabled={!!busy} onClick={()=>wallet.ensureNetwork(walletRef.current).catch(e=>showNotice(errText(e),"error"))}>Switch network</button></div>}
        {account&&!token&&backendOk&&<div className="alert info"><KeyRound size={19}/><div><strong>Sign in to start challenges</strong><p>Connected as {short(account)}. Approve the sign-in message in MetaMask. It is free: not a transaction.</p></div><button className="button secondary" onClick={()=>signIn()} disabled={!!busy}>Sign in</button></div>}
        {notice&&<div role="status" className={"alert "+notice.type}>{notice.type==="success"?<CheckCircle2 size={19}/>:<AlertCircle size={19}/>}<div>{notice.text}</div><button className="icon-button" aria-label="Dismiss notification" onClick={()=>setNotice(null)}><X size={17}/></button></div>}
        {page==="dashboard"&&<>
          <div className="hero"><div className="hero-copy"><div className="hero-kicker"><span className={"dot "+(chainOk?"online":"")}/> {chainOk?"Connected to local Ethereum":"Local Ethereum not connected"}</div><h1>Build your<br/>security skills<span className="accent">.</span></h1><p>Investigate real-world-style evidence, earn CyberCoins and build a verifiable record of your cybersecurity achievements.</p><button className="button primary" onClick={()=>go("challenges")}>Explore challenges <ArrowRight size={17}/></button></div><div className="hero-graphic"><div className="graphic-ring ring-one"/><div className="graphic-ring ring-two"/><span className="graphic-icon"><ShieldCheck size={75} strokeWidth={1.35}/></span><div className="graphic-tag"><Activity size={15}/> VERIFIED ON-CHAIN</div></div></div>
          <div className="stats-grid">
            {[["CyberCoin balance",balances[1],Coins,"CC"],["Challenges completed",account?completedCount+" / "+challengeList.length:null,ListChecks,""],["Badges earned",account?earnedBadges.length:null,Shield,""],["Certificates",account?numCertificates:null,Award,""]].map(([label,value,Icon,suffix])=><div className="stat-card" key={label}><div className="stat-top"><span>{label}</span><Icon size={20}/></div><strong>{fmt(value)} {suffix&&value!==undefined&&value!==null&&<small>{suffix}</small>}</strong></div>)}
          </div>
          <Section title="Learning paths" description="Follow a structured route from foundations to advanced investigation." right={<button className="text-link" onClick={()=>go("certificates")}>View certifications <ArrowRight size={15}/></button>}>
            <div className="path-grid">{PATHS.map(p=>{const total=p.ids.filter(id=>completed[id]).length;return <article className="panel path-card" key={p.id}><div className="card-row"><span className="tile-icon">{p.premium?<ShieldCheck/>:<BookOpen/>}</span>{p.premium?<Pill tone={hasPass?"green":"gold"}>{hasPass?"Unlocked":"200 CC"}</Pill>:<Pill tone="green">Free path</Pill>}</div><h3>{p.title}</h3><p>{p.description}</p><div className="progress-label"><span>{total} of {p.ids.length} complete</span><span>{Math.round(total/p.ids.length*100)}%</span></div><div className="progress"><div style={{width:(total/p.ids.length*100)+"%"}}/></div><button className="button secondary full" onClick={()=>go(p.premium&&!hasPass?"market":"challenges")}>{p.premium&&!hasPass?"Unlock training":"View challenges"} <ArrowRight size={15}/></button></article>})}</div>
          </Section>
          <Section title="Start an investigation" description="Practice with original synthetic logs and artifacts."><div className="challenge-grid">{challengeList.slice(0,3).map(c=><ChallengeCard key={c.id} c={c} status={statusOf(c.id)} hasPass={hasPass} open={()=>{go("challenges");openChallenge(c);}} busy={busy}/>)}</div>{!challengeList.length&&<Empty title="No challenges loaded" message="Start the blockchain and refresh to retrieve available training."/>}</Section>
        </>}
        {page==="challenges"&&<>
          <div className="page-heading"><h1>Challenges</h1><p>Analyze evidence, submit answers and earn on-chain rewards after approval.</p></div>
          <div className="toolbar"><div className="search-box"><Search size={18}/><input aria-label="Search challenges" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search challenges"/></div><select aria-label="Filter challenges" value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">All challenges</option><option value="free">Free challenges</option><option value="premium">Premium challenges</option><option value="completed">Completed</option></select></div>
          <div className="challenge-grid">{displayed.map(c=><ChallengeCard key={c.id} c={c} status={statusOf(c.id)} hasPass={hasPass} open={()=>openChallenge(c)} busy={busy}/>)}</div>
          {!displayed.length&&<Empty icon={BookOpen} title="No matching challenges" message="Try another filter or check the connection."/>}
          {selected&&<div className="modal-backdrop" onClick={()=>{if(!busy)setSelected(null)}}><div className="modal" role="dialog" aria-modal="true" aria-label="Challenge details" onClick={e=>e.stopPropagation()}><div className="card-row"><Pill tone="green">{selected.category}</Pill><button className="icon-button" onClick={()=>setSelected(null)} aria-label="Close challenge"><X size={21}/></button></div><h2>{selected.title}</h2><p>{selected.description}</p><div className="evidence-title"><Terminal size={16}/> Evidence</div><pre className="evidence">{selected.evidence}</pre><form onSubmit={submitAnswer}><label>{selected.question}<input value={answer} onChange={e=>setAnswer(e.target.value)} placeholder="Enter your answer" required autoFocus/></label><button className="button primary full" disabled={!!busy}>{busy==="Checking answer"?"Verifying…":"Submit answer"} <ArrowRight size={16}/></button></form>{notice&&notice.type==="error"&&<p className="inline-error">{notice.text}</p>}</div></div>}
        </>}
        {page==="market"&&<>
          <div className="page-heading"><h1>Training store</h1><p>Exchange earned CyberCoins for advanced training access.</p></div>
          <div className="market-layout"><article className="panel market-card"><div className="card-row"><span className="tile-icon big"><KeyRound size={34}/></span><Pill tone={hasPass?"green":"gold"}>{hasPass?"Owned":"Premium access"}</Pill></div><h2>Advanced SOC Investigations</h2><p>Unlock the advanced security investigation challenge and work toward a blockchain-verifiable Advanced SOC certificate.</p><ul className="benefits"><li><CheckCircle2 size={17}/> Synthetic incident evidence</li><li><CheckCircle2 size={17}/> Advanced SOC badge opportunity</li><li><CheckCircle2 size={17}/> Permanent access bound to your wallet</li></ul><div className="market-price"><Coins size={25}/><strong>200 <small>CC</small></strong></div><button className="button primary full" disabled={!!busy||!account||!chainOk||hasPass||BigInt(balances[1]||0)<200n} onClick={()=>transact("Access purchase",w=>w.purchaseAccess())}>{hasPass?"Access already unlocked":!account?"Connect wallet to purchase":BigInt(balances[1]||0)<200n?"Insufficient CyberCoins":"Purchase access pass"}{!hasPass&&<ArrowRight size={17}/>}</button>{hasPass&&<button className="button secondary full" onClick={()=>go("challenges")}>Open challenges</button>}</article><article className="panel balance-card"><Coins size={30}/><p>Available CyberCoins</p><h2>{fmt(balances[1])} CC</h2><p>Earn CyberCoins by completing approved training challenges. Purchases burn coins and mint a pass in the same transaction.</p><button className="button secondary full" onClick={()=>go("challenges")}>Earn rewards</button></article></div>
        </>}
        {page==="inventory"&&<>
          <div className="page-heading"><h1>My assets</h1><p>View the ERC-1155 balances recorded against your connected wallet.</p></div>
          {!account&&<Empty icon={Wallet} title="Connect your wallet" message="Your tokens and achievements belong to your Ethereum account."><button className="button primary" disabled={!!busy} onClick={connect}>Connect wallet</button></Empty>}
          {account&&<><div className="asset-grid">{ASSETS.map(a=><article className="panel asset-card" key={a.id}><span className="tile-icon"><a.icon size={25}/></span><div><h3>{a.label}</h3><p>{a.kind} · ID {a.id}</p></div><strong>{fmt(balances[a.id])}</strong></article>)}</div>
          <Section title="Transfer CyberCoins" description="Only CyberCoins can be sent to another Ethereum account."><form className="panel form-panel" onSubmit={transfer}><label>Recipient wallet address<input value={recipient} onChange={e=>setRecipient(e.target.value)} placeholder="0x..." required/></label><label>Amount (CC)<input value={amount} onChange={e=>setAmount(e.target.value)} type="number" min="1" step="1" required placeholder="10"/></label><button className="button primary" disabled={!!busy||!chainOk}>Send CyberCoins <ArrowRight size={16}/></button></form></Section></>}
        </>}
        {page==="certificates"&&<>
          <div className="page-heading"><h1>Certificates</h1><p>Claim unique, non-transferable credentials and verify their blockchain records.</p></div>
          <div className="path-grid">{PATHS.map(p=>{const id=certificateIds[p.id];const issued=Number(id||0)>0;const count=p.ids.filter(i=>completed[i]).length;return <article className="panel certificate-card" key={p.id}><div className="certificate-top"><Award size={40}/><Pill tone={issued?"green":eligibility[p.id]?"green":"gold"}>{issued?"Issued":eligibility[p.id]?"Eligible":"Not yet eligible"}</Pill></div><h3>{p.title}</h3><p>{p.description}</p><div className="progress-label"><span>{count}/{p.ids.length} required challenges</span><span>{p.premium&&!hasPass?"Pass required":""}</span></div><div className="progress"><div style={{width:(count/p.ids.length*100)+"%"}}/></div>{issued?<div className="certificate-id">Certificate #{id}<button className="text-link" onClick={()=>{setVerifyId(id);copy(id);}}>Copy ID <Copy size={15}/></button></div>:<button className="button primary full" disabled={!!busy||!account||!eligibility[p.id]} onClick={()=>transact("Certificate claim",w=>w.claimCertificate(p.id))}>Claim certificate <Award size={17}/></button>}</article>})}</div>
          <Section title="Verify a certificate" description="Verify a credential against the deployed contract without connecting a wallet."><form className="panel form-panel" onSubmit={verify}><label>Certificate token ID<input value={verifyId} onChange={e=>setVerifyId(e.target.value)} placeholder="10001" inputMode="numeric" required/></label><button className="button primary" disabled={!!busy||!chainOk}><ScanLine size={17}/> Verify</button>{verification&&<div className={"result "+(verification.valid?"valid":"invalid")}><strong>{verification.valid?"Valid certificate":"Certificate not found"}</strong>{verification.valid&&<dl><dt>Learning path</dt><dd>{PATHS.find(p=>p.id===verification.pathId)?.title}</dd><dt>Recipient wallet</dt><dd className="break">{verification.student}</dd><dt>Issued</dt><dd>{showTime(verification.issuedAt)}</dd></dl>}</div>}</form></Section>
        </>}
        {page==="activity"&&<>
          <div className="page-heading"><h1>Blockchain activity</h1><p>Recent transactions recorded by the CyberChain contract.</p></div>
          {!account?<Empty icon={History} title="Connect your wallet" message="View training rewards, purchases, transfers and certificate issuance."/>:<div className="panel activity-panel">{activity.length?activity.map(a=><div className="activity-row" key={a.id}><span className="tile-icon"><Activity size={20}/></span><div><strong>{a.title}</strong><p>{a.detail}</p><small>Block #{a.block}</small></div><button className="text-link" onClick={()=>copy(a.hash)}>{short(a.hash)} <Copy size={14}/></button></div>):<Empty icon={History} title="Nothing recorded yet" message="Complete a challenge or make a token transaction to begin."/>}</div>}
        </>}
        {page==="admin"&&<>
          <div className="page-heading"><h1>Administrator</h1><p>Manage challenges and approve verified student submissions.</p></div>
          {!isAdmin?<Empty icon={Shield} title="Administrator required" message="Switch to the deploying account in MetaMask."/>:<>
            <Section title="Verified submissions" description="Only correctly answered challenges enter this queue. Approval is a blockchain transaction." right={<button className="button secondary" disabled={!!busy} onClick={()=>refresh()}><RefreshCw size={16}/> Refresh</button>}>
              <div className="panel queue">{adminQueue.length?adminQueue.map(s=><div className="queue-row" key={s.id}><span className="tile-icon"><FileCheck2 size={22}/></span><div><strong>{s.title}</strong><p>{short(s.student)} · Challenge #{s.challengeId}</p><small>{new Date(s.submittedAt).toLocaleString()}</small></div><Pill tone={s.status==="approved"?"green":"gold"}>{s.status}</Pill><button className="button primary compact" disabled={!!busy||s.status==="approved"} onClick={()=>transact("Challenge approval",w=>w.approveCompletion(s.student,s.challengeId))}>{s.status==="approved"?"Approved":"Approve reward"}</button></div>):<Empty icon={ListChecks} title="No verified submissions" message="Correct student answers will appear here for approval."/>}</div>
            </Section>
            <Section title="Register a challenge" description="Register the reward rules on-chain and publish private answer content on the backend.">
              <form className="panel form-panel" onSubmit={register}>
                <div className="form-grid">{[["challengeId","Challenge ID","number"],["title","Title","text"],["reward","CyberCoin reward","number"],["category","Category","text"]].map(([field,label,type])=><label key={field}>{label}<input type={type} min={type==="number"?1:undefined} required value={form[field]} onChange={e=>setForm({...form,[field]:e.target.value})}/></label>)}
                <label>Achievement badge<select value={form.badgeId} onChange={e=>setForm({...form,badgeId:e.target.value})}>{ASSETS.filter(a=>a.id>=101&&a.id<=104).map(a=><option key={a.id} value={a.id}>{a.label}</option>)}</select></label><label>Difficulty<select value={form.difficulty} onChange={e=>setForm({...form,difficulty:e.target.value})}><option>Beginner</option><option>Intermediate</option><option>Advanced</option></select></label></div>
                <label className="check-label"><input type="checkbox" checked={form.premium} onChange={e=>setForm({...form,premium:e.target.checked})}/> Requires Advanced SOC pass</label>
                {[["description","Description"],["evidence","Evidence / sample logs"],["question","Question"]].map(([field,label])=><label key={field}>{label}<textarea required value={form[field]} onChange={e=>setForm({...form,[field]:e.target.value})} rows={field==="evidence"?5:2}/></label>)}
                <label>Correct answer (kept off-chain)<input required value={form.answer} onChange={e=>setForm({...form,answer:e.target.value})}/></label>
                <button className="button primary" disabled={!!busy||!token||!chainOk}>Register & publish challenge <ArrowRight size={16}/></button>
                <p className="muted">To update content for an existing challenge ID, enter the same on-chain title, reward, badge and premium flag. Additional challenges are bonus training; the two built-in certificate paths retain their original requirements.</p>
              </form>
            </Section>
          </>}
        </>}
        <footer><span>CyberChain · Academic demonstration</span><span>Ethereum development network · No real funds</span></footer>
      </div>
    </main>
    {busy&&busy!=="Opening challenge"&&busy!=="Checking answer"&&busy!=="Verifying certificate"&&<div className="working" role="status"><span className="spinner"/><span>{busy}…{busy.startsWith("Waiting for MetaMask")&&<small> If no window appears, click the MetaMask icon in the toolbar.</small>}</span></div>}
  </div>;
}

function ChallengeCard({c,status,hasPass,open,busy}) {
  const Icon=c.category==="Networking"?Network:c.category==="DFIR"?ScanLine:Shield;
  const locked=c.premium&&!hasPass;
  const statusText=status==="completed"?"Completed":status==="pending"?"Awaiting approval":locked?"Premium":"Available";
  return <article className="panel challenge-card"><div className="card-row"><span className="tile-icon"><Icon size={23}/></span><Pill tone={status==="completed"?"green":status==="pending"||locked?"gold":""}>{statusText}</Pill></div><div className="eyebrow">{c.category} · {c.difficulty}</div><h3>{c.title}</h3><p>{c.description||"Training content is awaiting publication by an administrator."}</p><div className="challenge-bottom"><span className="reward"><Coins size={17}/> +{c.reward} CC</span>{locked&&<LockKeyhole size={17}/>}</div><button className="button secondary full" disabled={!!busy||(!c.available&&!locked)||status==="completed"||status==="pending"} onClick={open}>{status==="completed"?"Completed":status==="pending"?"Awaiting approval":locked?"Unlock access":c.available?"Start challenge":"Content unavailable"} {status==="completed"?<CheckCircle2 size={15}/>:<ArrowRight size={15}/>}</button></article>;
}
