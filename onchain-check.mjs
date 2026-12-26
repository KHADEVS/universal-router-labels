// Compares the labels with what happened: for successful transactions, the ERC-20 transfers in the receipt must
// respect every "Send" / "Maximum to Send" (from the signer) and the last minimum of what is paid to the signer.
// usage: node onchain-check.mjs survey/sample.json survey/limited.json      Mainnet, the transactions with a limit
//        node onchain-check.mjs survey/calls/57073.json.gz [how many]       another chain, spread over its sample
import fs from 'node:fs';
import zlib from 'node:zlib';
import { render } from './reader.mjs';
import { find } from './lookup.mjs';
import { CHAINS } from './gen.mjs';
const [file, choice] = process.argv.slice(2), mainnet = !file.endsWith('.gz');
const sample = JSON.parse(mainnet ? fs.readFileSync(file) : zlib.gunzipSync(fs.readFileSync(file))), chainId = sample.chainId ?? 1;
const RPCS = mainnet ? ['https://ethereum-rpc.publicnode.com', 'https://eth.drpc.org'] : [CHAINS[chainId].node];
let turn = 0;
async function rpc(method, params) {
  for (let i = 0; i < 8; i++) {
    try {
      const r = await fetch(RPCS[turn % RPCS.length], { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(20000) });
      const j = await r.json(); if (j.result) return j.result;
    } catch {}
    turn++; await new Promise((s) => setTimeout(s, 400 * (i + 1)));
  }
  return null;
}
const load = (v) => JSON.parse(fs.readFileSync(`descriptors/universal-router-${v}.json`));
const mutate = { // controls: each of these must produce differences
  direction: (x) => x.replaceAll('"tokenPath": "~.swap.poolKey.currency0"', '"tokenPath": "@0"').replaceAll('"tokenPath": "~.swap.poolKey.currency1"', '"tokenPath": "~.swap.poolKey.currency0"').replaceAll('"@0"', '"~.swap.poolKey.currency1"'),
  path: (x) => x.replaceAll('~.path.hops.[-1].token', '~.path.first'),
  v2path: (x) => x.replaceAll('~.path.[-1]', '~.path.[0]'),
}[process.env.MUTATE] ?? ((x) => x);
const m = (d) => JSON.parse(mutate(JSON.stringify(d, null, 2)));
const changed = new Map(), other = (a) => { const d = find(chainId, a); if (!changed.has(d)) changed.set(d, m(d)); return changed.get(d); };
const desc = mainnet && { V2: m(load('2.0')), V2_1_1: m(load('2.1')), V2_1_2: m(load('2.1')) };
const TO = { V2: '0x66a9893cc07d91d95644aedd05d03f95e1dba8af', V2_1_1: '0x4c82d1fbfe28c977cbb58d8c7ff8fcf9f70a2cca', V2_1_2: '0x23617e59a5925b2a4bf75d73ff6711cd0b29de85' };
// raw units and addresses instead of symbols, so that the values can be compared
const env = { native: { symbol: 'native', decimals: 0 }, token: (a) => ({ symbol: a, decimals: 0 }), descriptor: (a) => (mainnet ? undefined : find(chainId, a)) };
const TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const NO_LIMIT = (1n << 256n) - 1n, number = (x) => (/^\d+$/.test(x) ? BigInt(x) : undefined);

// On Arc the native currency is USDC, and the USDC contract is a second door to the same balance: 6 decimals there, 18 for
// the native amount. A payment gives an event of each. The native one comes from an address of its own (EIP-7708).
const ARC = { native: '0xfffffffffffffffffffffffffffffffffffffffe', usdc: '0x3600000000000000000000000000000000000000' };
const hashes = mainnet && new Set(JSON.parse(fs.readFileSync(choice))), routers = mainnet ? [] : sample.txs.filter((t) => t.v !== 'positions');
const step = Math.max(1, routers.length / Number(choice ?? routers.length));
const list = mainnet ? sample.txs.filter((t) => hashes.has(t.hash)) : routers.filter((_, i) => Math.floor(i / step) !== Math.floor((i - 1) / step));
// RECEIPTS names a file where they are kept from one run to the next (controls.mjs)
const kept = process.env.RECEIPTS, receipts = kept && fs.existsSync(kept) ? JSON.parse(fs.readFileSync(kept)) : {};
const receipt = async (hash) => (receipts[hash] ??= await rpc('eth_getTransactionReceipt', [hash]).then((r) => r && { status: r.status, logs: r.logs.map(({ address, topics, data }) => ({ address, topics, data })) }));
const n = { receipts: 0, notRead: 0, failed: 0, sendChecked: 0, sendOk: 0, minChecked: 0, minOk: 0, minZero: 0 }; const bad = [];
let next = 0;
async function worker() {
  while (next < list.length) {
    const t = list[next++];
    const rc = await receipt(t.hash); if (!rc) { n.notRead++; continue; }
    n.receipts++; if (rc.status !== '0x1') { n.failed++; continue; }
    const flow = {}; // token -> { out, in } for the signer
    for (const l of rc.logs) if (l.topics[0] === TRANSFER && l.topics.length === 3) {
      const a = l.address.toLowerCase(), f = '0x' + l.topics[1].slice(26), to = '0x' + l.topics[2].slice(26), v = BigInt(l.data);
      flow[a] ??= { out: 0n, in: 0n }; if (f === t.from) flow[a].out += v; if (to === t.from) flow[a].in += v;
    }
    const r = render(mainnet ? desc[t.v] : other(t.to), { chainId, from: t.from, to: mainnet ? TO[t.v] : t.to, value: t.value, input: t.input }, env);
    const rows = r.fields.flatMap((x) => (x.steps ? x.steps.flatMap((s) => s.steps ?? [s]) : [x]));
    const send = {}; // the most the labels allow, per token
    for (const x of rows) if (['Send', 'Maximum to Send', 'Pay Pool'].includes(x.label)) {
      const m = x.value.match(/^(.+) (0x\w+)$/); if (!m) continue; // the native currency is not in the logs
      if (number(m[1]) !== undefined || m[1] === 'Unlimited') send[m[2]] = (send[m[2]] ?? 0n) + (number(m[1]) ?? NO_LIMIT);
      else send[m[2]] ??= 0n; // an amount said in words: another step has to account for it
    }
    if (chainId === 5042) send[ARC.native] = BigInt(t.value) + (send[ARC.usdc] ?? 0n) * 10n ** 12n;
    for (const [tok, f] of Object.entries(flow)) if (f.out > f.in) {
      n.sendChecked++;
      if (send[tok] !== undefined && f.out - f.in <= send[tok]) n.sendOk++; else bad.push(['sent', t.hash, tok, String(f.out - f.in), String(send[tok])]);
    }
    // strict: in a plan with a single swap, the labelled tokens must be the ones that moved
    const leaf = r.fields.flatMap((x) => (x.steps ? (x.steps.some((y) => y.steps) ? x.steps : [x]) : []));
    const swaps = leaf.filter((x) => x.label === 'Swap' && x.steps);
    const wraps = r.fields.some((x) => x.label === 'Wrap' || x.label === 'Unwrap');
    // a pool without liquidity swaps nothing: no token moves
    const nothing = !Object.keys(flow).length; if (nothing) n.nothingMoved = (n.nothingMoved ?? 0) + 1;
    if (swaps.length === 1 && !wraps && !nothing) {
      const get = (...labels) => swaps[0].steps.find((x) => labels.includes(x.label))?.value.match(/^(.+) (\S+)$/);
      const out = get('Send', 'Maximum to Send'), inn = get('Minimum Output', 'Target Output', 'Exact Output');
      const asNative = chainId === 5042 && rows.some((x) => x.label === 'Paid by you'); // on Arc the USDC can come with the call
      if (out && out[2] !== 'native' && !asNative) { n.strictSend = (n.strictSend ?? 0) + 1; const f = flow[out[2]]; if (!f || f.out - f.in <= 0n || f.out - f.in > (number(out[1]) === undefined ? NO_LIMIT : send[out[2]])) bad.push(['strict send', t.hash, out[2], f ? String(f.out - f.in) : 'no movement', out[1]]); }
      const toOther = rows.some((x) => x.label === 'Recipient' && x.value !== 'You');
      if (inn && inn[2] !== 'native' && !toOther) { n.strictReceive = (n.strictReceive ?? 0) + 1; const f = flow[inn[2]]; if (!f || f.in <= 0n || f.in < (number(inn[1]) ?? 0n)) bad.push(['strict receive', t.hash, inn[2], f ? String(f.in) : 'no movement', inn[1]]); }
    }
    // the last minimum of each token whose output goes to the signer
    const recips = rows.filter((x) => x.label === 'Recipient').map((x) => x.value); if (recips.some((x) => x !== 'You' && x !== 'Uniswap router')) continue;
    const mins = {}; for (const x of rows) if (['Minimum to Receive', 'Collect All, at Least'].includes(x.label)) { const m = x.value.match(/^(\d+) (0x\w+)$/); if (m) mins[m[2]] = BigInt(m[1]); }
    for (const [tok, min] of Object.entries(mins)) if (flow[tok] && flow[tok].in > 0n) {
      if (min === 0n) { n.minZero++; continue; }
      n.minChecked++; if (flow[tok].in >= min) n.minOk++; else bad.push(['min', t.hash, tok, String(flow[tok].in), String(min)]);
    }
  }
}
await Promise.all([worker(), worker(), worker(), worker()]);
if (kept) fs.writeFileSync(kept, JSON.stringify(receipts));
console.log(mainnet ? 'transactions' : `${sample.chain}: transactions`, list.length, n); for (const b of bad.slice(0, 15)) console.log(b.join(' ')); console.log('differences', bad.length);
