// Compares the ABI decoder of ../reader.mjs with `abi.decode` as Solidity 0.9.0 compiles it, run in a local EVM: on
// every input met in the sampled calls and in the cases, then on damaged copies of them. The two must accept the same
// bytes and read the same values.
// usage: npm ci --ignore-scripts && node check.mjs [rounds of damaged copies, 60 if not given]
import fs from 'node:fs';
import zlib from 'node:zlib';
import { createHash } from 'node:crypto';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { AbiCoder } from 'ethers';
import solc from 'solc';
import { createEVM } from '@ethereumjs/evm';
import { build, buildPositions, POSITION_MANAGERS } from '../gen.mjs';

// The work is shared between three threads, each with a third of the inputs and of the types. This one adds up.
if (isMainThread) {
  const parts = 3, rounds = Number(process.argv[2] ?? 60);
  const results = await Promise.all(Array.from({ length: parts }, (_, part) => new Promise((done, failed) => {
    new Worker(new URL(import.meta.url), { workerData: { rounds, part, parts } }).once('message', done).once('error', failed);
  })));
  const sum = (key) => results.reduce((n, r) => n + r[key], 0), different = results.flatMap((r) => r.different);
  console.log(results[0].about);
  console.log(`${sum('compared')} compared, ${sum('damaged')} of them damaged copies; ${sum('refusedByBoth')} refused by both; ${different.length} different`);
  for (const d of different.slice(0, 5)) console.log(JSON.stringify(d).slice(0, 700));
  process.exit(different.length ? 1 : 0);
}

const { rounds, part, parts } = workerData;
const at = (file) => new URL(`../${file}`, import.meta.url), json = (file) => JSON.parse(fs.readFileSync(at(file)));
const coder = AbiCoder.defaultAbiCoder();

// The reader keeps its decoder to itself, so this works on a copy that exports it and reports what it is given.
const source = fs.readFileSync(at('reader.mjs'), 'utf8');
const opened = source.replace('function decodeTuple(params, hex) {', 'export const hook = { seen: null };\nexport function decodeTuple(params, hex) {\n  hook.seen?.(params, hex);');
if (opened === source) throw new Error('decodeTuple has moved');
const copy = `reader-copy-${part}.mjs`;
fs.writeFileSync(new URL(copy, import.meta.url), opened);
const { render, Refused, decodeTuple, hook } = await import('./' + copy);
fs.unlinkSync(new URL(copy, import.meta.url));

// 1. The inputs, by type.
const types = new Map(); // canonical types -> { params, inputs }
const canonical = (params) => params.map((p) => p.format('sighash')).join(',');
hook.seen = (params, hex) => {
  const k = canonical(params);
  if (!types.has(k)) types.set(k, { params, inputs: new Set() });
  types.get(k).inputs.add(hex);
};
const collect = (descriptor, tx, env) => { try { render(descriptor, tx, env); } catch (e) { if (!(e instanceof Refused)) throw e; } };
const CHAINS = { arbitrum: 42161, base: 8453, bsc: 56, optimism: 10, polygon: 137, unichain: 130 };
const VERSIONS = { V1: '1.0', V1_2_V2Support: '1.2', V1_2_NoV2Support: '1.2', V2: '2.0', V2_1_1: '2.1', V2_1_2: '2.1', V2_2_0: '2.1' };
const v3Positions = json('vendor/registry/calldata-UniswapV3NonfungiblePositionManager.json');
const unzip = (file) => JSON.parse(zlib.gunzipSync(fs.readFileSync(at(file))));
const samples = [[1, unzip('survey/sample.json.gz').txs]];
for (const f of fs.readdirSync(at('survey/chains'))) { const s = unzip(`survey/chains/${f}`); samples.push([CHAINS[s.chain], s.txs]); }
let calls = 0;
for (const [chainId, txs] of samples) {
  const called = { [POSITION_MANAGERS[chainId].v3.toLowerCase()]: v3Positions, [POSITION_MANAGERS[chainId].v4.toLowerCase()]: buildPositions(chainId) };
  const env = { native: { symbol: 'native', decimals: 0 }, token: () => null, descriptor: (a) => called[a] }, descriptors = {};
  for (const t of txs) { calls++; collect(descriptors[t.v] ??= build(VERSIONS[t.v], chainId), { from: t.from, to: t.to ?? '0x' + '00'.repeat(20), value: t.value, input: t.input }, env); }
}
const met = [...types.values()].reduce((n, t) => n + t.inputs.size, 0);
const suite = json('cases/built-to-mislead.json');
const called = Object.fromEntries(Object.entries(suite.environment.descriptorsOfCalledContracts).map(([a, f]) => [a, json(f)]));
for (const c of suite.cases) collect(c.router ? build(c.router) : called[c.tx.to], { ...c.tx, value: BigInt(c.tx.value) }, { native: suite.environment.native, token: () => null, descriptor: (a) => called[a] });
hook.seen = null;
const list = [...types.values()].sort((a, b) => (canonical(a.params) < canonical(b.params) ? -1 : 1));

// 2. One contract for each type: decode, then encode again.
const structs = new Map();
const solidity = (p, inMemory) => {
  const where = inMemory ? ' memory' : '';
  if (p.baseType === 'array') return `${solidity(p.arrayChildren, false)}[${p.arrayLength === -1 ? '' : p.arrayLength}]${where}`;
  if (p.baseType === 'tuple') {
    const body = p.components.map((c, i) => `${solidity(c, false)} m${i};`).join(' '), name = 'S' + createHash('sha256').update(body).digest('hex').slice(0, 8);
    structs.set(name, body);
    return name + where;
  }
  return p.type + (p.type === 'bytes' || p.type === 'string' ? where : '');
};
const contracts = list.map(({ params }, i) => {
  const vars = params.map((p, k) => `${solidity(p, true)} v${k}`).join(', '), names = params.map((_, k) => `v${k}`).join(', ');
  const decoded = `abi.decode(data, (${params.map((p) => solidity(p, false)).join(', ')}))`;
  return `contract C${i} { function f(bytes calldata data) external pure returns (bytes memory) { ${params.length === 1 ? vars : `(${vars})`} = ${decoded}; return abi.encode(${names}); } }`;
});
const ordered = [];
const place = (name) => { if (ordered.includes(name)) return; for (const m of structs.get(name).match(/S[0-9a-f]{8}/g) ?? []) place(m); ordered.push(name); };
[...structs.keys()].forEach(place);
const file = `// SPDX-License-Identifier: MIT\npragma solidity 0.9.0;\n${ordered.map((n) => `struct ${n} { ${structs.get(n)} }`).join('\n')}\n${contracts.join('\n')}`;
const compiled = JSON.parse(solc.compile(JSON.stringify({
  language: 'Solidity', sources: { 'check.sol': { content: file } },
  settings: { evmVersion: 'cancun', optimizer: { enabled: true, runs: 200 }, outputSelection: { '*': { '*': ['evm.deployedBytecode.object', 'evm.methodIdentifiers'] } } },
})));
for (const e of compiled.errors ?? []) if (e.severity === 'error') throw new Error(e.formattedMessage);
const about = `${solc.version()}: ${list.length} types; ${met} inputs in ${calls} sampled calls, ${list.reduce((n, t) => n + t.inputs.size, 0)} with those of the cases`;

// 3. Compare.
const evm = await createEVM();
const bytes = (hex) => Uint8Array.from(Buffer.from(hex, 'hex'));
const count = { compared: 0, refusedByBoth: 0, damaged: 0 }, different = [];
async function compare(i, hex) {
  const { params } = list[i], c = compiled.contracts['check.sol'][`C${i}`].evm;
  const r = await evm.runCode({ code: bytes(c.deployedBytecode.object), data: bytes(Object.values(c.methodIdentifiers)[0] + coder.encode(['bytes'], [hex]).slice(2)), gasLimit: 3_000_000_000n });
  const theirs = r.exceptionError ? null : coder.decode(['bytes'], r.returnValue)[0];
  let ours = null;
  try { const v = decodeTuple(params, hex); ours = coder.encode(params, params.map((p) => v[p.name])); } catch (e) { if (!(e instanceof Refused)) throw e; }
  count.compared++;
  if (ours !== theirs) different.push({ type: canonical(params), hex, ours, theirs });
  else if (ours === null) count.refusedByBoth++;
}
// The same damage at each run: a word replaced by one that means something else, bytes cut or added, one bit changed.
let seed = 7730 + part;
const random = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return Math.floor((seed / 2 ** 32) * n); };
function damage(hex) {
  const b = Buffer.from(hex.slice(2), 'hex'), n = BigInt(b.length), words = Math.floor(b.length / 32), out = (x) => '0x' + x.toString('hex');
  switch (random(8)) {
    case 0: case 1: case 2: case 3: {
      if (!words) return '0x';
      const i = random(words), w = BigInt('0x' + b.toString('hex', i * 32, i * 32 + 32));
      const others = [0n, 1n, 2n, 31n, 32n, 33n, n, n - 31n, n - 32n, n - 33n, n - 64n, 1n << 32n, (1n << 64n) - 1n, 1n << 64n, 1n << 128n, 1n << 160n, (1n << 160n) - 1n, 1n << 255n, (1n << 256n) - 1n,
        w + 1n, w - 1n, w + 32n, w - 32n, w | (1n << 200n), w | (1n << 24n), w ^ (1n << BigInt(random(256)))];
      b.write(BigInt.asUintN(256, others[random(others.length)]).toString(16).padStart(64, '0'), i * 32, 'hex');
      return out(b);
    }
    case 4: return out(b.subarray(0, random(b.length + 1)));
    case 5: return out(b.subarray(0, Math.max(0, b.length - 1 - random(33))));
    case 6: return hex + Buffer.from(Array.from({ length: 1 + random(70) }, () => random(256))).toString('hex');
    default: if (!b.length) return '0x00'; b[random(b.length)] ^= 1 << random(8); return out(b);
  }
}
let k = 0;
for (let i = 0; i < list.length; i++) for (const hex of list[i].inputs) if (k++ % parts === part) await compare(i, hex);
// as many copies for each type, so that the rare ones count as much as the common ones
for (let round = 0; round < rounds; round++) for (let i = part; i < list.length; i += parts) {
  const all = [...list[i].inputs];
  for (let j = 0; j < 40; j++) { let hex = damage(all[random(all.length)]); if (random(4) === 0) hex = damage(hex); await compare(i, hex); count.damaged++; }
}
parentPort.postMessage({ about, ...count, different });
