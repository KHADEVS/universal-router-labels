// What Ledger's Uniswap plugin does with the sampled router calls (output of replay.c), next to what the
// descriptors of this repository show, and the sizes a device has to handle for the same calls.
// usage: node ledger-plugin/compare.mjs ledger-plugin/replay-mainnet.jsonl.gz ledger-plugin/replay-chains.jsonl.gz
// (needs survey/sample.json: run `node survey/unpack.mjs` first; README.md says how the replay outputs are made)
import fs from 'node:fs';
import zlib from 'node:zlib';
import { AbiCoder } from 'ethers';
import { render, Refused } from '../reader.mjs';
import { build, buildPositions, POSITION_MANAGERS } from '../gen.mjs';

const abi = AbiCoder.defaultAbiCoder();
const NAMES = { 0x00: 'V3_SWAP_EXACT_IN', 0x01: 'V3_SWAP_EXACT_OUT', 0x02: 'PERMIT2_TRANSFER_FROM', 0x03: 'PERMIT2_PERMIT_BATCH', 0x04: 'SWEEP', 0x05: 'TRANSFER', 0x06: 'PAY_PORTION', 0x08: 'V2_SWAP_EXACT_IN', 0x09: 'V2_SWAP_EXACT_OUT', 0x0a: 'PERMIT2_PERMIT', 0x0b: 'WRAP_ETH', 0x0c: 'UNWRAP_WETH', 0x0d: 'PERMIT2_TRANSFER_FROM_BATCH', 0x0e: 'BALANCE_CHECK_ERC20', 0x10: 'V4_SWAP', 0x11: 'V3_POSITION_MANAGER_PERMIT', 0x12: 'V3_POSITION_MANAGER_CALL', 0x13: 'V4_INITIALIZE_POOL', 0x14: 'V4_POSITION_MANAGER_CALL', 0x21: 'EXECUTE_SUB_PLAN', 0x40: 'ACROSS_V4_DEPOSIT_V3' };
const name = (b) => (NAMES[b & 0x7f] ?? '0x' + (b & 0x7f).toString(16).padStart(2, '0')) + (b & 0x80 ? ' (may revert)' : '');
// The commands the plugin reads (src/handle_provide_parameter.c, prepare_reading_next_input), compared as raw
// bytes, flag included, as the plugin does. Any other command stops it.
const HANDLED = new Set([0x00, 0x01, 0x03, 0x04, 0x06, 0x08, 0x09, 0x0a, 0x0b, 0x0c, 0x0d]);
const ROUTER_20 = '0x66a9893cc07d91d95644aedd05d03f95e1dba8af';

const readText = (f) => (f.endsWith('.gz') ? zlib.gunzipSync(fs.readFileSync(f)).toString('utf8') : fs.readFileSync(f, 'utf8'));
const readResults = (f) => new Map(readText(f).trim().split('\n').map((l) => JSON.parse(l)).map((r) => [r.hash, r]));
const [mainnetOut, chainsOut] = process.argv.slice(2);
if (!mainnetOut || !chainsOut) throw new Error('usage: compare.mjs <mainnet replay output> <chains replay output>');

// The 32-byte words after the selector, and where each part of `execute` starts and ends among them.
function words(input) {
  const hex = input.slice(10); const W = [];
  for (let i = 0; i < hex.length; i += 64) W.push(BigInt('0x' + hex.slice(i, i + 64)));
  const inputsAt = Number(W[1] / 32n), count = Number(W[inputsAt]);
  const inputs = [];
  for (let i = 0; i < count; i++) {
    const at = inputsAt + 1 + Number(W[inputsAt + 1 + i] / 32n);
    inputs.push({ first: at, last: at + Math.ceil(Number(W[at]) / 32) });
  }
  return { commandsLength: Number(W[0] / 32n), lastOffset: inputsAt + count, inputs };
}

function decode(t) {
  const withDeadline = t.input.startsWith('0x3593564c');
  const v = abi.decode(withDeadline ? ['bytes', 'bytes[]', 'uint256'] : ['bytes', 'bytes[]'], '0x' + t.input.slice(10));
  const cmds = [...Buffer.from(v[0].slice(2), 'hex')];
  let actions = 0, maxActions = 0;
  cmds.forEach((c, i) => {
    if ((c & 0x7f) !== 0x10) return;
    const [a] = abi.decode(['bytes', 'bytes[]'], v[1][i]);
    const n = (a.length - 2) / 2; actions += n; maxActions = Math.max(maxActions, n);
  });
  return { withDeadline, cmds, actions, maxActions, bytes: (t.input.length - 2) / 2 };
}

// Why the plugin stopped, from the word it stopped at (replay.c) and the layout of the call.
function why(t, d, r) {
  if (r.step === 'ok') return 'shown';
  if (r.step === 'init') {
    if (r.result === 0 && t.to.toLowerCase() !== ROUTER_20) return 'refused at the start: not the 2.0 router address the plugin checks';
    if (r.result === 1 && !d.withDeadline) return 'refused at the start: execute without a deadline (selector 0x24856bc3)';
    return 'refused at the start: other';
  }
  if (r.step !== 'parameter') return 'refused at step ' + r.step;
  const L = words(t.input);
  if (d.cmds.length > 8 && r.word === L.commandsLength) return 'more than 8 commands';
  const j = d.cmds.findIndex((c) => !HANDLED.has(c));
  if (j >= 0 && r.word === (j === 0 ? L.lastOffset : L.inputs[j - 1].last)) return 'a command it does not read: ' + name(d.cmds[j]);
  const k = L.inputs.findIndex((x) => r.word >= x.first && r.word <= x.last);
  return k >= 0 ? 'a check inside ' + name(d.cmds[k]) : 'other, word ' + r.word;
}

// what our descriptors put on screen: label and value pairs, at every level
const leaves = (fields) => fields.reduce((n, f) => n + (f.steps ? leaves(f.steps) : 'value' in f ? 1 : 0), 0);
const depth = (fields) => fields.reduce((m, f) => Math.max(m, f.steps ? 1 + depth(f.steps) : 0), 0);

function stats(xs) {
  const a = [...xs].sort((x, y) => x - y), at = (q) => a[Math.max(0, Math.ceil(q * a.length) - 1)];
  return { median: at(0.5), p90: at(0.9), p99: at(0.99), max: a[a.length - 1] };
}
const row = (label, s) => `| ${label} | ${s.median} | ${s.p90} | ${s.p99} | ${s.max} |`;
const pct = (n, of) => `${n} (${(100 * n / of).toFixed(1)}%)`;

function survey(label, txs, results, descriptorFor, env) {
  const reasons = {}; const fig = { bytes: [], cmds: [], actions: [], maxActions: [], fields: [], depth: [] };
  let rendered = 0, overEight = 0; const shownByPlugin = [];
  for (const t of txs) {
    const r = results.get(t.key); if (!r) throw new Error('no replay output for ' + t.key);
    const d = decode(t);
    const w = why(t, d, r); reasons[w] = (reasons[w] ?? 0) + 1;
    if (r.step === 'ok') shownByPlugin.push({ t, r });
    fig.bytes.push(d.bytes); fig.cmds.push(d.cmds.length); fig.actions.push(d.actions); fig.maxActions.push(d.maxActions);
    if (d.cmds.length > 8) overEight++;
    try {
      const out = render(descriptorFor(t), { from: t.from, to: t.to, value: t.value, input: t.input }, env);
      rendered++; fig.fields.push(leaves(out.fields)); fig.depth.push(depth(out.fields));
    } catch (e) { if (!(e instanceof Refused)) throw e; }
  }
  console.log(`\n## ${label}: ${txs.length} router calls\n`);
  console.log('| | calls |\n|---|---|');
  console.log(`| shown by Ledger's plugin 1.5.1 | ${pct(reasons.shown ?? 0, txs.length)} |`);
  console.log(`| shown by this repository's descriptors | ${pct(rendered, txs.length)} |`);
  console.log('\nWhere the plugin stops (first reason only):\n\n| reason | calls |\n|---|---|');
  for (const [k, n] of Object.entries(reasons).filter(([k]) => k !== 'shown').sort((a, b) => b[1] - a[1])) console.log(`| ${k} | ${n} |`);
  console.log('\nWhat a device has to handle, per call:\n\n| | median | 90th percentile | 99th percentile | max |\n|---|---|---|---|---|');
  console.log(row('calldata, bytes', stats(fig.bytes)));
  console.log(row('commands', stats(fig.cmds)));
  console.log(row('v4 actions, all V4_SWAP commands together', stats(fig.actions)));
  console.log(row('v4 actions in one V4_SWAP', stats(fig.maxActions)));
  console.log(row("label and value pairs shown by this repository's descriptors", stats(fig.fields)));
  console.log(row('levels of nesting in that display', stats(fig.depth)));
  console.log(`\nCalls with more than 8 commands: ${pct(overEight, txs.length)}.`);
  return shownByPlugin;
}

// Mainnet: the 24-hour sample of survey/sample.json
const TO = { V2: ROUTER_20, V2_1_1: '0x4c82d1fbfe28c977cbb58d8c7ff8fcf9f70a2cca', V2_1_2: '0x23617e59a5925b2a4bf75d73ff6711cd0b29de85' };
const DESC = { V2: '2.0', V2_1_1: '2.1', V2_1_2: '2.1' };
const load = (v) => JSON.parse(fs.readFileSync(`descriptors/universal-router-${v}.json`));
const mainnetDesc = { '2.0': load('2.0'), '2.1': load('2.1') };
const mainnet = JSON.parse(fs.readFileSync('survey/sample.json')).txs.map((t) => ({ ...t, key: t.hash, to: TO[t.v] }));
const shown = survey('Mainnet, 24 hours', mainnet, readResults(mainnetOut), (t) => mainnetDesc[DESC[t.v]], { native: { symbol: 'ETH', decimals: 18 }, token: () => null });

// six other chains, same 24 hours (descriptors per chain, as in run-chains.mjs)
const IDS = { arbitrum: 42161, base: 8453, bsc: 56, optimism: 10, polygon: 137, unichain: 130 };
const v3Positions = JSON.parse(fs.readFileSync('vendor/registry/calldata-UniswapV3NonfungiblePositionManager.json'));
const chainTxs = []; const perChain = {};
for (const f of fs.readdirSync('survey/chains').sort()) {
  const s = JSON.parse(zlib.gunzipSync(fs.readFileSync('survey/chains/' + f)));
  const chainId = IDS[s.chain];
  perChain[s.chain] = {
    desc: { V1: build('1.0', chainId), V1_2_V2Support: build('1.2', chainId), V1_2_NoV2Support: build('1.2', chainId), V2: build('2.0', chainId), V2_1_1: build('2.1', chainId), V2_1_2: build('2.1', chainId), V2_2_0: build('2.1', chainId) },
    called: { [POSITION_MANAGERS[chainId].v3.toLowerCase()]: v3Positions, [POSITION_MANAGERS[chainId].v4.toLowerCase()]: buildPositions(chainId) },
  };
  for (const t of s.txs) chainTxs.push({ ...t, key: `${s.chain}:${t.hash}`, chain: s.chain });
}
// the reader asks the environment for the descriptor of a contract a call carries: per chain
let current;
const chainEnv = { native: { symbol: 'native', decimals: 18 }, token: () => null, descriptor: (a) => perChain[current.chain].called[a] };
survey('Six other chains, same 24 hours', chainTxs, readResults(chainsOut), (t) => { current = t; return perChain[t.chain].desc[t.v]; }, chainEnv);

// what the plugin showed, for the calls it accepted
const titles = {};
for (const { r } of shown) for (const s of r.screens) if (Array.isArray(s)) titles[s[0]] = (titles[s[0]] ?? 0) + 1;
console.log('\nScreens of the calls the plugin accepted (title: count):', JSON.stringify(titles));
