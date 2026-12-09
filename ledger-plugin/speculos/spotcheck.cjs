#!/usr/bin/env node
// Spot check of Ledger's Uniswap plugin with the Ethereum app, on Speculos or on a Nano S Plus.
// Sends real Universal Router calls (cases.json, made by select-cases.mjs) for signature and records, per
// call, the status word, the time, the resolution sent before it and, on Speculos, every screen shown.
// Nothing is broadcast: the script has no network access to any chain. Transactions are EIP-1559 on chain 1
// with nonce 0 and fixed fees; the signing key is the emulator's or the test device's.
//
// Modes (--mode):
//   public   resolution by Ledger's public library, as an integration gets it: hw-app-eth
//            ledgerService.resolveTransaction with its default configuration (Uniswap module, external plugins,
//            ERC-20). Pair with the production-key build of the Ethereum app (or a genuine app on a device).
//   testkey  what the app receives when a plugin entry is signed for the call's own router and selector:
//            SET_EXTERNAL_PLUGIN("Uniswap", to, selector) signed with Ledger's public CAL *test* key, as
//            Ledger's plugin tests do (app-plugin-uniswap CI builds app-ethereum with CAL_TEST_KEY=1).
//            Pair with a CAL_TEST_KEY=1 build. A genuine app must refuse these signatures.
//   --tokens none|ledger (testkey only): no token information (as in the harness), or ticker and decimals
//            from Ledger's public ERC-20 list (cal/erc20-signatures-1.json), re-signed with the test key, for
//            every listed token whose address appears in the calldata (at most 5, the app's slots).
//
// Speculos (default): --speculos http://127.0.0.1:5000. The script presses the buttons itself: right until
// "Sign transaction" (or "Accept risk and sign transaction"), then both; both on the blind-signing error screen
// and on the "Blind signing ahead" warning (when blind signing is turned on in the app settings). It never
// presses on the home screen.
//
// Device: --device --expect <address of m/44'/60'/0'/0/0 on the TEST device>. Refuses unless exactly one Ledger
// is connected, its model is a Nano S Plus (hw-transport model id "nanoSP"), the Ethereum app answers, and the
// address at the path equals --expect. The person at the device approves or rejects each call by hand.
//
// usage: node spotcheck.cjs --mode public|testkey [--tokens none|ledger] [--only A1,V1] [--cases cases.json]
//                           [--out results/x.jsonl] [--speculos http://127.0.0.1:5000]
//                           [--cal-test-key testkeys/cal-test.pem] [--erc20-list cal/erc20-signatures-1.json]
//        node spotcheck.cjs --device --expect 0x... --mode public [...]
// testkeys/ and cal/ are not in the repository: README.md says where the two files come from.
"use strict";
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { Transaction, Signature, getAddress } = require("ethers");
const EthMod = require("@ledgerhq/hw-app-eth");
const Eth = EthMod.default;
const { ledgerService } = EthMod;

const HERE = __dirname;
const PATH = "44'/60'/0'/0/0";
const CAL_TEST_PUBKEY = "044cca8fad496aa5040a00a7eb2f5cc3b85376d88ba147a7d7054a99c640561887fe17a096e36c3b523b244f3e2ff7f840ae26c4e77ad3bc739af5de6f2d77a7b6";
const MAX_ASSETS = 5; // app-ethereum src/shared_context.h

// ---------- arguments ----------
function parseArgs(argv) {
  const a = { mode: null, tokens: "none", only: null, cases: path.join(HERE, "cases.json"), out: null,
    speculos: "http://127.0.0.1:5000", device: false, expect: null, timeout: null,
    calTestKey: path.join(HERE, "testkeys", "cal-test.pem"), erc20List: path.join(HERE, "cal", "erc20-signatures-1.json") };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    const next = () => { if (i + 1 >= argv.length) throw new Error(`missing value after ${k}`); return argv[++i]; };
    if (k === "--mode") a.mode = next();
    else if (k === "--tokens") a.tokens = next();
    else if (k === "--only") a.only = next().split(",");
    else if (k === "--cases") a.cases = next();
    else if (k === "--out") a.out = next();
    else if (k === "--speculos") a.speculos = next().replace(/\/$/, "");
    else if (k === "--device") a.device = true;
    else if (k === "--expect") a.expect = next();
    else if (k === "--timeout") a.timeout = Number(next());
    else if (k === "--cal-test-key") a.calTestKey = next();
    else if (k === "--erc20-list") a.erc20List = next();
    else throw new Error(`unknown argument ${k}`);
  }
  if (!["public", "testkey"].includes(a.mode)) throw new Error("--mode public|testkey is required");
  if (!["none", "ledger"].includes(a.tokens)) throw new Error("--tokens none|ledger");
  if (a.mode === "public" && a.tokens !== "none") throw new Error("--tokens only applies to --mode testkey (public mode resolves tokens itself)");
  if (a.device && !/^0x[0-9a-fA-F]{40}$/.test(a.expect ?? "")) throw new Error("--device needs --expect <0x address of the test device at m/44'/60'/0'/0/0>");
  if (!a.device && a.expect) throw new Error("--expect is for --device only");
  a.timeout ??= a.device ? 300000 : 60000;
  return a;
}

// ---------- test-key signatures ----------
let testKey = null;
function loadTestKey(file) {
  if (!fs.existsSync(file)) throw new Error(`no CAL test key at ${file}: copy client/src/ledger_app_clients/ethereum/keychain/cal.pem from a LedgerHQ/app-ethereum checkout there (or pass --cal-test-key)`);
  const pem = fs.readFileSync(file, "utf8");
  const key = crypto.createPrivateKey(pem.slice(pem.indexOf("-----BEGIN EC PRIVATE KEY")));
  const jwk = crypto.createPublicKey(key).export({ format: "jwk" });
  const pub = "04" + Buffer.from(jwk.x, "base64url").toString("hex") + Buffer.from(jwk.y, "base64url").toString("hex");
  if (jwk.crv !== "secp256k1" || pub !== CAL_TEST_PUBKEY) throw new Error(`${file} is not Ledger's CAL test key`);
  return key;
}
// ECDSA secp256k1 over sha256(data), DER, as ledger_app_clients.ethereum.keychain.sign_data
const signTest = (data) => crypto.sign("sha256", data, { key: testKey, dsaEncoding: "der" });

// SET_EXTERNAL_PLUGIN payload: [name length][name][contract address][selector], signature after it
function externalPluginEntry(to, selector) {
  const payload = Buffer.concat([Buffer.from([7]), Buffer.from("Uniswap", "ascii"), Buffer.from(to.slice(2), "hex"), Buffer.from(selector, "hex")]);
  return { payload: payload.toString("hex"), signature: signTest(payload).toString("hex") };
}

// ---------- Ledger's public ERC-20 list (cal/erc20-signatures-1.json, from cdn.live.ledger.com) ----------
let tokenList = null;
function loadTokenList(file) {
  if (!fs.existsSync(file)) throw new Error(`no token list at ${file}: curl -o ${file} https://cdn.live.ledger.com/cryptoassets/evm/1/erc20-signatures.json (or pass --erc20-list)`);
  const buf = Buffer.from(JSON.parse(fs.readFileSync(file, "utf8")), "base64");
  const map = new Map();
  for (let i = 0; i < buf.length;) {
    const len = buf.readUInt32BE(i); i += 4;
    const item = buf.subarray(i, i + len); i += len;
    const tl = item[0];
    const ticker = item.subarray(1, 1 + tl).toString("ascii");
    const address = item.subarray(1 + tl, 21 + tl).toString("hex");
    const decimals = item.readUInt32BE(21 + tl);
    const chainId = item.readUInt32BE(25 + tl);
    if (chainId === 1) map.set(address, { ticker, decimals });
  }
  return map;
}
// listed tokens whose 20-byte address appears anywhere in the calldata, in order of first appearance
function tokensIn(input) {
  const hex = input.slice(2).toLowerCase(); const found = [];
  for (let i = 0; i + 40 <= hex.length; i += 2) {
    const a = hex.slice(i, i + 40);
    if (tokenList.has(a) && !found.includes(a)) found.push(a);
  }
  return found;
}
// PROVIDE_ERC20_TOKEN_INFORMATION data: [ticker length][ticker][address][decimals u32][chain id u32][signature];
// the signature covers everything after the ticker length (client.py provide_token_metadata, tmp[6:])
function tokenEntry(address) {
  const { ticker, decimals } = tokenList.get(address);
  const body = Buffer.alloc(ticker.length + 28);
  body.write(ticker, 0, "ascii");
  Buffer.from(address, "hex").copy(body, ticker.length);
  body.writeUInt32BE(decimals, ticker.length + 20);
  body.writeUInt32BE(1, ticker.length + 24);
  return { ticker, decimals, data: Buffer.concat([Buffer.from([ticker.length]), body, signTest(body)]).toString("hex") };
}

// ---------- transaction ----------
function unsignedTx(c) {
  const tx = Transaction.from({
    type: 2, chainId: 1, nonce: 0, gasLimit: 1_000_000n,
    maxPriorityFeePerGas: 1_000_000_000n, maxFeePerGas: 30_000_000_000n,
    to: getAddress(c.to), value: BigInt(c.value), data: c.input,
  });
  return tx;
}

// ---------- Speculos screen and buttons ----------
async function screenTexts(base) {
  const r = await fetch(`${base}/events?currentscreenonly=true`);
  const j = await r.json();
  return (j.events ?? []).map((e) => e.text);
}
async function press(base, button) {
  await fetch(`${base}/button/${button}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "press-and-release" }) });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const isHome = (s) => /app is ready/i.test(s);

// Walks the review while the signing request is pending. Returns the distinct screens seen, in order.
async function navigate(base, pending, timeoutMs) {
  const screens = []; let last = null; let state = "waiting"; let presses = 0; const t0 = Date.now();
  let settled = false; pending.then(() => { settled = true; }, () => { settled = true; });
  while (Date.now() - t0 < timeoutMs) {
    const texts = await screenTexts(base);
    const s = texts.join(" / ");
    if (s !== last) { screens.push(texts); last = s; }
    if (settled && (isHome(s) || state === "done")) {
      // give the app a moment to return home, then stop
      if (isHome(s)) break;
    }
    let button = null;
    if (/Blind signing must/.test(s)) { button = "both"; state = "done"; }
    // blind signing turned on in the app settings: accept the warning ("To accept risk, press both buttons")
    else if (/Blind signing ahead/.test(s)) { button = "both"; state = "review"; }
    // "Sign transaction", or "Accept risk and sign transaction" after the blind-signing warning
    else if (state !== "done" && /sign transaction/i.test(s)) { button = "both"; state = "done"; }
    else if (state === "waiting" && s && !isHome(s)) { state = "review"; button = "right"; }
    else if (state === "review" && s && !isHome(s)) button = "right";
    if (button) {
      if (++presses > 400) throw new Error("more than 400 button presses, stopping");
      await press(base, button);
      // wait for the screen to change (or 1.5 s)
      const t1 = Date.now();
      while (Date.now() - t1 < 1500) {
        await sleep(60);
        const now = (await screenTexts(base)).join(" / ");
        if (now !== s) break;
      }
    } else {
      if (settled && Date.now() - t0 > 3000 && state !== "review") break;
      await sleep(100);
    }
  }
  return { screens, presses, state };
}

// ---------- device gates ----------
async function openDevice(expect) {
  // The model is read from the USB product id of the enumeration, before anything is opened: a device that is
  // not a Nano S Plus (a Flex, "europa") is never opened. It is checked again from the product name once open.
  const { getDevices } = require("@ledgerhq/hw-transport-node-hid-noevents");
  const { identifyUSBProductId } = require("@ledgerhq/devices");
  const TransportNodeHid = require("@ledgerhq/hw-transport-node-hid").default;
  const found = getDevices();
  if (found.length !== 1) throw new Error(`REFUSED: exactly one Ledger must be connected, found ${found.length} (unplug every other Ledger, the Flex first)`);
  const listed = identifyUSBProductId(found[0].productId)?.id;
  if (listed !== "nanoSP") throw new Error(`REFUSED: the connected Ledger is a ${listed ?? "unknown model"} (USB product id 0x${found[0].productId.toString(16)}), this script only runs on a Nano S Plus (nanoSP); nothing was opened`);
  const transport = await TransportNodeHid.open(found[0].path);
  const model = transport.deviceModel?.id;
  if (model !== "nanoSP") { await transport.close(); throw new Error(`REFUSED: device model is ${model ?? "unknown"}, this script only runs on a Nano S Plus (nanoSP)`); }
  const eth = new Eth(transport);
  const conf = await eth.getAppConfiguration().catch((e) => { throw new Error("REFUSED: the Ethereum app does not answer (open it on the device): " + e.message); });
  const { address } = await eth.getAddress(PATH, false);
  if (address.toLowerCase() !== expect.toLowerCase()) { await transport.close(); throw new Error(`REFUSED: address at ${PATH} is ${address}, not the expected test address ${expect}`); }
  return { transport, eth, model, conf, address };
}

// ---------- main ----------
async function main() {
  const args = parseArgs(process.argv.slice(2));
  const all = JSON.parse(fs.readFileSync(args.cases, "utf8")).cases;
  const cases = args.only ? all.filter((c) => args.only.includes(c.id)) : all;
  if (!cases.length) throw new Error("no case selected");
  if (args.mode === "testkey") testKey = loadTestKey(args.calTestKey);
  if (args.tokens === "ledger") tokenList = loadTokenList(args.erc20List);

  let transport, eth, signer, target, conf;
  if (args.device) {
    const d = await openDevice(args.expect);
    ({ transport, eth, conf } = d); signer = d.address; target = `device ${d.model}`;
  } else {
    const Speculos = require("@ledgerhq/hw-transport-node-speculos-http").default;
    const u = new URL(args.speculos);
    transport = await Speculos.open({ baseURL: `${u.protocol}//${u.hostname}`, apiPort: u.port || "5000" });
    eth = new Eth(transport);
    conf = await eth.getAppConfiguration();
    signer = (await eth.getAddress(PATH, false)).address;
    target = `speculos ${args.speculos}`;
    const home = (await screenTexts(args.speculos)).join(" / ");
    if (!isHome(home)) throw new Error(`Speculos is not on the Ethereum home screen (shows "${home}")`);
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const out = args.out ?? path.join(HERE, "results", `${args.device ? "device" : "speculos"}-${args.mode}-${args.tokens}-${stamp}.jsonl`);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const header = { run: stamp, target, mode: args.mode, tokens: args.tokens, ethApp: conf.version, signer, path: PATH,
    library: "@ledgerhq/hw-app-eth " + require("@ledgerhq/hw-app-eth/package.json").version };
  fs.writeFileSync(out, JSON.stringify({ header }) + "\n");
  console.log(`${target} | Ethereum app ${conf.version} | signer ${signer} | mode ${args.mode} | tokens ${args.tokens}`);
  console.log(`results -> ${out}`);

  for (const c of cases) {
    const tx = unsignedTx(c);
    const raw = tx.unsignedSerialized.slice(2);
    const selector = c.input.slice(2, 10);
    let resolution; const sent = {};
    if (args.mode === "public") {
      resolution = await ledgerService.resolveTransaction(raw, {}, { externalPlugins: true, erc20: true, nft: false, uniswapV3: true });
    } else {
      const tokens = args.tokens === "ledger" ? tokensIn(c.input).slice(0, MAX_ASSETS).map(tokenEntry) : [];
      resolution = { externalPlugin: [externalPluginEntry(c.to, selector)], erc20Tokens: tokens.map((t) => t.data), nfts: [], plugin: [], domains: [] };
      sent.tokens = tokens.map((t) => `${t.ticker}/${t.decimals}`);
    }
    sent.externalPlugin = resolution.externalPlugin.map((p) => ({
      router: "0x" + p.payload.slice(16, 56), selector: p.payload.slice(56, 64),
      signature: p.signature ? (args.mode === "public" ? "from the library" : "test key") : "none",
    }));
    sent.erc20Tokens = resolution.erc20Tokens.length;
    // The setup APDUs are sent here, in the order hw-app-eth uses (plugin, external plugin, NFT, ERC-20), so that
    // each status word is recorded: hw-app-eth's setExternalPlugin turns a refusal (0x6a80, 0x6984, 0x6d00)
    // into `false` and signs anyway. The signing request then goes with an empty resolution.
    if (resolution.domains?.length) throw new Error("domain resolution is not handled by this script");
    const ACCEPT = [0x9000, 0x6a80, 0x6984, 0x6d00, 0x6985, 0x6a84, 0x6b00, 0x6e00];
    const setup = async (ins, label, hex) => {
      const r = await transport.send(0xe0, ins, 0x00, 0x00, Buffer.from(hex, "hex"), ACCEPT);
      return `${label} ${r.subarray(r.length - 2).toString("hex")}`;
    };
    sent.setup = [];
    for (const p of resolution.plugin) sent.setup.push(await setup(0x16, "SET_PLUGIN", p));
    for (const p of resolution.externalPlugin) sent.setup.push(await setup(0x12, "SET_EXTERNAL_PLUGIN", p.payload + (p.signature ?? "")));
    for (const p of resolution.nfts) sent.setup.push(await setup(0x14, "PROVIDE_NFT_INFORMATION", p));
    for (const p of resolution.erc20Tokens) sent.setup.push(await setup(0x0a, "PROVIDE_ERC20_TOKEN_INFORMATION", p));
    const empty = { externalPlugin: [], plugin: [], nfts: [], erc20Tokens: [], domains: [] };
    if (args.device) console.log(`\n${c.id}: approve or reject on the device (${c.shape})`);

    const t0 = process.hrtime.bigint();
    const pending = eth.signTransaction(PATH, raw, empty);
    const nav = args.device ? null : navigate(args.speculos, pending, args.timeout);
    let sw = null, error = null, sig = null, recovered = null, stuck = false;
    let timer;
    const limit = new Promise((_, reject) => { timer = setTimeout(() => reject(Object.assign(new Error(`no answer within ${args.timeout + 5000} ms`), { stuck: true })), args.timeout + 5000); });
    try {
      sig = await Promise.race([pending, limit]); sw = "9000";
    } catch (e) {
      stuck = !!e.stuck;
      // hw-app-eth replaces any 0x6a80 of the signing request by EthAppPleaseEnableContractData (Eth.js,
      // remapTransactionRelatedErrors), whatever the cause: a plugin error or blind signing turned off
      sw = e.statusCode !== undefined ? e.statusCode.toString(16).padStart(4, "0") : e.name === "EthAppPleaseEnableContractData" ? "6a80" : null;
      error = (e.statusText ? e.statusText + " " : "") + (e.message ?? String(e));
    } finally { clearTimeout(timer); }
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    const n = nav ? await nav : null;
    if (sig) {
      const signed = tx.clone();
      signed.signature = Signature.from({ r: "0x" + sig.r, s: "0x" + sig.s, yParity: parseInt(sig.v, 16) & 1 });
      recovered = signed.from;
    }
    const rec = {
      id: c.id, kind: c.kind, hash: c.hash, to: c.to, synthetic: !!c.synthetic, shape: c.shape, bytes: (c.input.length - 2) / 2,
      sent, sw, error, ms: Math.round(ms), signedBy: recovered, signerOk: recovered ? recovered.toLowerCase() === signer.toLowerCase() : null,
      screens: n ? n.screens : null, presses: n ? n.presses : null, harness: c.harness,
    };
    fs.appendFileSync(out, JSON.stringify(rec) + "\n");
    if (stuck) throw new Error(`${c.id}: the app did not answer; stopping (the request is still pending, restart the app or Speculos)`);
    console.log(`${c.id.padEnd(3)} sw ${sw ?? "----"} ${String(rec.ms).padStart(6)} ms  ${n ? String(n.screens.length).padStart(2) + " screens" : ""}  [${sent.setup.join(", ") || "no setup"}]  ${rec.signerOk === true ? "signed by the signer" : ""}${error ? " " + error.slice(0, 60) : ""}`);
    // back on the home screen before the next call
    if (!args.device) {
      const t1 = Date.now();
      while (!isHome((await screenTexts(args.speculos)).join(" / "))) {
        if (Date.now() - t1 > 10000) throw new Error(`${c.id}: Speculos did not come back to the home screen`);
        await sleep(200);
      }
    }
  }
  await transport.close();
}

main().catch((e) => { console.error(e.message ?? e); process.exit(1); });
