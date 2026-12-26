// Renders the calls sampled on other chains, each with the descriptor of the contract it calls. survey/chains holds 24
// hours of November on six chains, survey/calls five days of December on eleven more, with the calls to the v4 position
// manager (survey/fetch-calls.mjs).
import fs from 'node:fs';
import zlib from 'node:zlib';
import { render, Refused } from './reader.mjs';
import { find } from './lookup.mjs';
const IDS = { arbitrum: 42161, base: 8453, bsc: 56, optimism: 10, polygon: 137, unichain: 130 };
const FILES = { V1: '1.0', V1_2_V2Support: '1.2', V1_2_NoV2Support: '1.2', V2: '2.0', V2_1_1: '2.1', V2_1_2: '2.1', V2_2_0: '2.1' };
const unzip = (path) => JSON.parse(zlib.gunzipSync(fs.readFileSync(path)));
const samples = [
  ...fs.readdirSync('survey/chains').sort().map((f) => unzip('survey/chains/' + f)).map((s) => ({ chain: s.chain, chainId: IDS[s.chain], blocks: s.blocks.length, transactions: s.blocks.reduce((a, b) => a + b.txs, 0), routersOnly: true, txs: s.txs.map((t) => ({ ...t, v: FILES[t.v] })) })),
  ...fs.readdirSync('survey/calls').map((f) => unzip('survey/calls/' + f)).sort((a, b) => b.txs.length - a.txs.length),
];
let failed = false; const all = { calls: 0, shown: 0 };
console.log('| chain | blocks | transactions | router calls | on 1.x / 2.0 / 2.1+ | position manager calls | rendered |');
console.log('|---|---|---|---|---|---|---|');
for (const { chain, chainId, blocks, transactions, routersOnly, txs } of samples) {
  const env = { native: { symbol: 'native', decimals: 18 }, token: () => null, descriptor: (a) => find(chainId, a) };
  let ok = 0; const on = { old: 0, v20: 0, v21: 0, positions: 0 }, bad = {};
  for (const t of txs) {
    const d = find(chainId, t.to), wanted = t.v === 'positions' ? 'Uniswap v4 Position Manager' : `Uniswap Universal Router ${t.v}`;
    if (d?.context.$id !== wanted) throw new Error(`${chain} ${t.to}: ${wanted} expected, found ${d?.context.$id}`);
    on[t.v === 'positions' ? 'positions' : t.v.startsWith('1.') ? 'old' : t.v === '2.0' ? 'v20' : 'v21']++;
    try { render(d, { chainId, from: t.from, to: t.to, value: t.value, input: t.input }, env); ok++; }
    catch (e) { if (!(e instanceof Refused)) throw e; (bad[e.message] ??= []).push(t.hash); }
  }
  console.log(`| ${chain} | ${blocks} | ${transactions} | ${txs.length - on.positions} | ${on.old} / ${on.v20} / ${on.v21} | ${routersOnly ? 'not kept' : on.positions} | ${ok} of ${txs.length} |`);
  all.calls += txs.length; all.shown += ok;
  // every call to a router of these generations has to render
  for (const [k, v] of Object.entries(bad)) { failed = true; console.log('   refused:', v.length, k, v.slice(0, 2).join(' ')); }
}
console.log(`${all.shown} of ${all.calls} calls on ${samples.length} chains`);
process.exit(failed ? 1 : 0);
