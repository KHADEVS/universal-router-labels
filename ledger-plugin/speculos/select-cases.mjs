// Picks the spot-check cases from the Mainnet sample and the harness output (replay.c), deterministically.
// usage: node select-cases.mjs [labels repo] > cases.json
//   [labels repo]: clone of universal-router-labels with survey/sample.json unpacked (node survey/unpack.mjs)
//                  and ledger-plugin/replay-mainnet.jsonl.gz; default: the repository this file is in
// Cases (12):
//   A1-A4  calls the plugin shows in the harness: one per command shape, the four most common shapes
//   V1-V4  calls with a V4_SWAP command (where the harness stops): one per shape, the four most common
//   B1-B2  one call to each 2.1 router (2.1.1 and 2.1.2), shapes without V4_SWAP when there are some
//   D1     the call to router 2.0 that uses execute without a deadline (selector 0x24856bc3)
//   S1     SYNTHETIC: A1's calldata sent to router 1.2 (0x3fc91a3a...), the only router for which Ledger's
//          public library (hw-app-eth 7.14.x) carries a signed Uniswap plugin entry
// Within a shape, calls whose calldata does not name their sender as a 32-byte word come first, so that
// a recipient checked against the signer gives the same screens on Speculos (other key) as in the harness.
import fs from 'node:fs';
import zlib from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AbiCoder } from 'ethers';

const repo = process.argv[2] ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const abi = AbiCoder.defaultAbiCoder();
const ROUTER = {
  V2: '0x66a9893cc07d91d95644aedd05d03f95e1dba8af',
  V2_1_1: '0x4c82d1fbfe28c977cbb58d8c7ff8fcf9f70a2cca',
  V2_1_2: '0x23617e59a5925b2a4bf75d73ff6711cd0b29de85',
};
const ROUTER_12 = '0x3fc91a3afd70395cd496c647d5a6cc9d4b2b7fad';
const NAMES = { 0x00: 'V3_SWAP_EXACT_IN', 0x01: 'V3_SWAP_EXACT_OUT', 0x02: 'PERMIT2_TRANSFER_FROM', 0x03: 'PERMIT2_PERMIT_BATCH', 0x04: 'SWEEP', 0x05: 'TRANSFER', 0x06: 'PAY_PORTION', 0x08: 'V2_SWAP_EXACT_IN', 0x09: 'V2_SWAP_EXACT_OUT', 0x0a: 'PERMIT2_PERMIT', 0x0b: 'WRAP_ETH', 0x0c: 'UNWRAP_WETH', 0x0d: 'PERMIT2_TRANSFER_FROM_BATCH', 0x0e: 'BALANCE_CHECK_ERC20', 0x10: 'V4_SWAP', 0x11: 'V3_POSITION_MANAGER_PERMIT', 0x12: 'V3_POSITION_MANAGER_CALL', 0x13: 'V4_INITIALIZE_POOL', 0x14: 'V4_POSITION_MANAGER_CALL', 0x21: 'EXECUTE_SUB_PLAN', 0x40: 'ACROSS_V4_DEPOSIT_V3' };
const cmdName = (b) => (NAMES[b & 0x7f] ?? '0x' + (b & 0x7f).toString(16).padStart(2, '0')) + (b & 0x80 ? '?' : '');

const sample = JSON.parse(fs.readFileSync(path.join(repo, 'survey/sample.json'))).txs;
const replay = new Map(zlib.gunzipSync(fs.readFileSync(path.join(repo, 'ledger-plugin/replay-mainnet.jsonl.gz')))
  .toString('utf8').trim().split('\n').map((l) => JSON.parse(l)).map((r) => [r.hash, r]));

function shapeOf(input) {
  const withDeadline = input.startsWith('0x3593564c');
  const v = abi.decode(withDeadline ? ['bytes', 'bytes[]', 'uint256'] : ['bytes', 'bytes[]'], '0x' + input.slice(10));
  return [...Buffer.from(v[0].slice(2), 'hex')].map(cmdName).join('+');
}
const namesSender = (t) => t.input.toLowerCase().includes('000000000000000000000000' + t.from.slice(2).toLowerCase());

const txs = [...sample].sort((a, b) => (a.hash < b.hash ? -1 : 1)).map((t) => ({
  ...t, to: ROUTER[t.v], shape: shapeOf(t.input), harness: replay.get(t.hash),
}));
for (const t of txs) if (!t.harness) throw new Error('no harness output for ' + t.hash);

// one call per shape, the n most common shapes; inside a shape, calls that do not name their sender first
function perShape(list, n) {
  const groups = new Map();
  for (const t of list) { if (!groups.has(t.shape)) groups.set(t.shape, []); groups.get(t.shape).push(t); }
  return [...groups.entries()]
    .sort((a, b) => b[1].length - a[1].length || (a[0] < b[0] ? -1 : 1))
    .slice(0, n)
    .map(([shape, g]) => ({ ...([...g].sort((a, b) => namesSender(a) - namesSender(b))[0]), shapeCount: g.length }));
}

const accepted = txs.filter((t) => t.harness.step === 'ok');
const v4 = txs.filter((t) => t.v === 'V2' && t.input.startsWith('0x3593564c') && t.shape.split('+').some((c) => c.startsWith('V4_SWAP')));
const pickRouter21 = (v) => {
  const l = txs.filter((t) => t.v === v);
  return l.find((t) => !t.shape.includes('V4_SWAP') && !namesSender(t)) ?? l.find((t) => !t.shape.includes('V4_SWAP')) ?? l[0];
};
// the sample has 5 calls without a deadline; 1 goes to router 2.0, where the plugin's selector check is
// what stops it (the 4 others stop at its router address check)
const noDeadline = txs.filter((t) => t.input.startsWith('0x24856bc3') && t.v === 'V2');
if (noDeadline.length !== 1) throw new Error('expected one call without a deadline to router 2.0, found ' + noDeadline.length);

const out = [];
const add = (id, kind, t, extra = {}) => out.push({
  id, kind, hash: t.hash, router: t.v, to: t.to, from: t.from, value: t.value, input: t.input, shape: t.shape,
  shapeCount: t.shapeCount, namesSender: namesSender(t), harness: t.harness, ...extra,
});
perShape(accepted, 4).forEach((t, i) => add('A' + (i + 1), 'shown by the plugin in the harness', t));
perShape(v4, 4).forEach((t, i) => add('V' + (i + 1), 'V4_SWAP', t));
add('B1', 'router 2.1.1', pickRouter21('V2_1_1'));
add('B2', 'router 2.1.2', pickRouter21('V2_1_2'));
add('D1', 'execute without a deadline', noDeadline[0]);
const a1 = out[0];
out.push({ ...a1, id: 'S1', kind: 'SYNTHETIC: A1 calldata sent to router 1.2', router: '1.2 (synthetic)', to: ROUTER_12, synthetic: true });

process.stdout.write(JSON.stringify({
  made: 'select-cases.mjs', sampleCalls: sample.length, accepted: accepted.length, v4Calls: v4.length, cases: out,
}, null, 1) + '\n');
for (const c of out) process.stderr.write(`${c.id.padEnd(3)} ${c.router.padEnd(16)} ${c.harness.step.padEnd(9)} ${(c.input.length - 2) / 2} B  ${c.namesSender ? 'names sender' : '            '}  ${c.shape}\n`);
