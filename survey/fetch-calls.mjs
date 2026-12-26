// Samples blocks of the last five days on the chains of deployments.json, and keeps the calls to the routers and to the
// v4 position manager in survey/calls. Three blocks at a time on the public node of each chain, for a given time: a slow
// node gives fewer blocks.
// usage: node survey/fetch-calls.mjs <seconds> <chain id>...
import fs from 'node:fs';
import zlib from 'node:zlib';
import { CHAINS, ROUTERS } from '../gen.mjs';
const [seconds, ...ids] = process.argv.slice(2);
const DAYS = 5;

async function sample(id) {
  const { name, node, v4PositionManager } = CHAINS[id];
  const known = new Map([[v4PositionManager.toLowerCase(), 'positions']]);
  for (const [v, byChain] of Object.entries(ROUTERS)) for (const a of byChain[id] ?? []) known.set(a.toLowerCase(), v);
  const rpc = async (method, params) => {
    for (let i = 0; i < 6; i++) {
      try {
        const r = await fetch(node, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(15000) });
        const j = await r.json(); if (j.result) return j.result;
      } catch {}
      await new Promise((s) => setTimeout(s, 400 * (i + 1)));
    }
    return null;
  };
  const block = (n, full) => rpc('eth_getBlockByNumber', ['0x' + n.toString(16), full]);
  const head = Number(await rpc('eth_blockNumber', [])) - 20, time = async (n) => Number((await block(n, false)).timestamp);
  const span = Math.round((DAYS * 86400) / Math.max(((await time(head)) - (await time(head - 5000))) / 5000, 0.01));
  const out = { chain: name, chainId: Number(id), blocks: 0, transactions: 0, txs: [] }, seen = new Set(), until = Date.now() + Number(seconds) * 1000;
  let i = 0;
  const worker = async () => {
    while (Date.now() < until) {
      // steps of the golden ratio, so that a run that stops early has still covered the five days
      const n = head - Math.floor(((i++ * 0.6180339887498949) % 1) * span);
      if (seen.has(n)) continue; seen.add(n);
      const b = await block(n, true); if (!b) continue;
      out.blocks++; out.transactions += b.transactions.length;
      for (const t of b.transactions) { const v = known.get((t.to ?? '').toLowerCase()); if (v) out.txs.push({ v, block: n, time: Number(b.timestamp), hash: t.hash, from: t.from.toLowerCase(), to: t.to.toLowerCase(), value: t.value, input: t.input }); }
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  if (out.txs.length) fs.writeFileSync(new URL(`calls/${id}.json.gz`, import.meta.url), zlib.gzipSync(JSON.stringify(out), { level: 9 }));
  return `${name}: ${out.blocks} blocks, ${out.transactions} transactions, ${out.txs.length} calls`;
}
fs.mkdirSync(new URL('calls', import.meta.url), { recursive: true });
for (const line of await Promise.all(ids.map((id) => sample(id).catch((e) => `chain ${id}: ${e.message}`)))) console.log(line);
