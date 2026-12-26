// The tests of the six descriptors in the format of the ERC-7730 registry: an unsigned transaction, the data a wallet
// needs to show it, and what it has to show. The calls are those of registry-cases.mjs.
// usage: node registry-tests.mjs                  makes the files again and compares them with registry-tests/, offline
//        node registry-tests.mjs --write          writes them, reading tokens and unknown transactions from public nodes
//        node registry-tests.mjs --to <registry>  puts the descriptors and their tests into a checkout of the registry
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { AbiCoder, Transaction, getAddress } from 'ethers';
import { CHAINS } from './gen.mjs';
import { find } from './lookup.mjs';
import { render } from './reader.mjs';
import { describe, display, layout, provider } from './registry.mjs';
import { BUILT, NAMES, REAL } from './registry-cases.mjs';

const write = process.argv.includes('--write'), registry = process.argv.includes('--to') ? process.argv[process.argv.indexOf('--to') + 1] : undefined;
const json = (file) => JSON.parse(fs.readFileSync(file)), unzip = (file) => JSON.parse(zlib.gunzipSync(fs.readFileSync(file)));
// the name of a descriptor in the registry
const named = (file) => (file === 'v4-position-manager' ? 'calldata-UniswapV4PositionManager' : `calldata-UniswapUniversalRouter-${file.split('-').at(-1)}`);

// --- what is read from the chains, with --write only ---
async function rpc(chainId, method, params) {
  for (let i = 1; ; i++) {
    try {
      const reply = await fetch(CHAINS[chainId].node, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(20000) });
      const { result, error } = await reply.json();
      if (result) return result;
      throw new Error(`${CHAINS[chainId].name}: ${method} ${JSON.stringify(params)}: ${error?.message ?? 'nothing'}`);
    } catch (e) { if (i === 6) throw e; await new Promise((s) => setTimeout(s, 500 * i)); }
  }
}
const view = async (chainId, to, selector, type) => AbiCoder.defaultAbiCoder().decode([type], await rpc(chainId, 'eth_call', [{ to, data: selector }, 'latest']))[0];
const readName = (chainId, a) => view(chainId, a, '0x06fdde03', 'string');
const readToken = async (chainId, a) => ({ name: await readName(chainId, a), symbol: await view(chainId, a, '0x95d89b41', 'string'), decimals: Number(await view(chainId, a, '0x313ce567', 'uint8')) });

// --- the transactions ---
// A real one is in the samples, or in the test file itself, or it is read from its chain.
const samples = new Map();
function sampled(chainId, hash) {
  if (!samples.has(chainId)) {
    const file = chainId === 1 ? 'survey/sample.json.gz' : { 42161: 'arbitrum', 8453: 'base', 56: 'bsc', 10: 'optimism', 137: 'polygon', 130: 'unichain' }[chainId];
    const from = chainId === 1 ? file : file ? `survey/chains/${file}.json.gz` : `survey/calls/${chainId}.json.gz`;
    samples.set(chainId, new Map(unzip(from).txs.map((t) => [t.hash, t])));
  }
  return samples.get(chainId).get(hash);
}
const MAINNET = { V2: '0x66a9893cc07d91d95644aedd05d03f95e1dba8af', V2_1_1: '0x4c82d1fbfe28c977cbb58d8c7ff8fcf9f70a2cca', V2_1_2: '0x23617e59a5925b2a4bf75d73ff6711cd0b29de85' }; // the Mainnet sample names the router only
async function real([chainId, hash], before) {
  const t = sampled(chainId, hash), kept = before?.tests.find((x) => x.txHash === hash);
  if (t) return { chainId, hash, from: t.from, to: t.to ?? MAINNET[t.v], value: t.value, input: t.input };
  if (kept) { const x = Transaction.from(kept.rawTx); return { chainId, hash, from: kept.from, to: x.to, value: x.value, input: x.data }; }
  if (!write) throw new Error(`${hash} is not in the repository: node registry-tests.mjs --write`);
  const { from, to, value, input } = await rpc(chainId, 'eth_getTransactionByHash', [hash]);
  return { chainId, hash, from, to, value, input };
}
// As in the registry's own tests, an unsigned transaction with no fee and no nonce.
const unsigned = (t) => Transaction.from({ type: 2, chainId: t.chainId, nonce: 0, gasLimit: 1000000n, maxFeePerGas: 0n, maxPriorityFeePerGas: 0n, to: getAddress(t.to), value: t.value, data: t.input, accessList: [] }).unsignedSerialized;

// --- one file ---
const sorted = (map) => Object.fromEntries([...map].sort(([a], [b]) => (a < b ? -1 : 1)));
async function testsOf(file, descriptor, before) {
  const calls = [...await Promise.all(REAL[file].map((x) => real(x, before))), ...BUILT[file]];
  // What the wallet has to know. The registry gives one entry for an address, whatever the chain.
  const tokens = new Map(), collections = new Map(), names = new Map(), wanted = new Map();
  const known = (map, read, data) => (chainId, address) => {
    if (!map.has(address) && !write && data?.[address] !== undefined) map.set(address, data[address]);
    const at = `${chainId}:${address}`;
    if (!wanted.has(at)) wanted.set(at, { map, address, read: () => read(chainId, address) });
    return map.get(address);
  };
  const token = known(tokens, readToken, before?.dataProvider.tokens), collection = known(collections, readName, before?.dataProvider.nftCollectionNames);
  const show = (t, env) => display(render(descriptor, { chainId: t.chainId, from: t.from.toLowerCase(), to: t.to.toLowerCase(), value: t.value, input: t.input }, env));
  const ask = (t) => show(t, { ...provider(t.chainId, {}), token: (a, chainId = t.chainId) => token(chainId, a) ?? null, registry: {
    // the name of a token that is shown without an amount, of an account in the calls built here, or of a contract that has a descriptor
    name: (a, types) => {
      const name = (types?.includes('token') && token(t.chainId, a)?.name) || NAMES[a] || find(t.chainId, a)?.metadata.contractName;
      if (name && (names.get(a) ?? name) !== name) throw new Error(`${a} is ${name} in one call and ${names.get(a)} in another`);
      if (name) names.set(a, name);
    },
    collection: (a) => collection(t.chainId, a),
  } });
  calls.forEach(ask);
  if (write) {
    await Promise.all([...wanted.values()].map(async ({ map, address, read }) => {
      const now = await read();
      if (map.has(address) && layout(map.get(address)) !== layout(now)) throw new Error(`${address} is ${layout(now)} on one chain and ${layout(map.get(address))} on another`);
      map.set(address, now);
    }));
    calls.forEach(ask); // the names of tokens
  }
  const dataProvider = { tokens: sorted(tokens), ...(names.size ? { addressNames: sorted(names) } : {}), ...(collections.size ? { nftCollectionNames: sorted(collections) } : {}) };
  const tests = calls.map((t) => ({
    description: `${describe(descriptor, t.chainId, t.input, t.content)}${t.note ? `, ${t.note}` : ''}${t.hash ? '' : ' (encoded; synthetic)'} - chain ${t.chainId}`,
    rawTx: unsigned(t), from: getAddress(t.from), ...(t.hash ? { txHash: t.hash } : {}), expected: show(t, provider(t.chainId, dataProvider)),
  }));
  for (const [i, { description }] of tests.entries()) if (tests.findIndex((x) => x.description === description) !== i) throw new Error(`${file}: two tests are called "${description}"`);
  return { dataProvider, tests };
}

let wrong = 0, total = 0;
for (const file of Object.keys(REAL)) {
  const name = named(file), at = `registry-tests/${name}.tests.json`, descriptor = json(`descriptors/${file}.json`), before = fs.existsSync(at) ? json(at) : undefined;
  const content = await testsOf(file, descriptor, before), text = (head) => layout({ ...head, ...content }) + '\n';
  const here = text({ descriptor: `../descriptors/${file}.json` });
  total += content.tests.length;
  if (registry) {
    const folder = path.join(registry, 'registry/uniswap');
    fs.writeFileSync(path.join(folder, `${name}.json`), layout({ ...descriptor, $schema: '../../specs/erc7730-v2.schema.json' }) + '\n');
    fs.writeFileSync(path.join(folder, 'testsv2', `${name}.tests.json`), text({ $schema: '../../../specs/erc7730-tests-v2.schema.json', descriptor: `../${name}.json` }));
  } else if (write) fs.writeFileSync(at, here);
  else if (!before || here !== fs.readFileSync(at, 'utf8').replaceAll('\r\n', '\n')) {
    wrong++;
    const old = before?.tests ?? [], other = content.tests.filter((t, i) => layout(t) !== layout(old[i] ?? ''));
    console.log(`WRONG ${at}: ${other.length} tests differ${other.length ? `, first "${other[0].description}"` : ''}`);
  }
  console.log(`${name}: ${content.tests.length} tests, ${REAL[file].length} of them real transactions`);
}
console.log(wrong ? `${wrong} files are not those that this script makes` : `${total} registry tests ${write ? 'written' : registry ? `written to ${registry}` : 'as expected'}`);
process.exit(wrong ? 1 : 0);
