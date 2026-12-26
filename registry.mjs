// What the tests of the ERC-7730 registry are made of: a display as its runner writes it, the names of the chains, a
// description of each call, and the layout of its JSON files.
import { AbiCoder, Interface } from 'ethers';
import { find } from './lookup.mjs';
import { COMMANDS, ACTIONS, PM_ACTIONS } from './names.mjs';

// The name of a chain and the symbol of its native currency, as the registry's runner reads them from
// https://chainid.network/chains_mini.json. HyperEVM is not here: 999 is another chain in that list.
export const NETWORKS = {
  1: ['Ethereum Mainnet', 'ETH'], 56: ['BNB Smart Chain Mainnet', 'BNB'], 137: ['Polygon Mainnet', 'POL'], 480: ['World Chain', 'ETH'], 1868: ['Soneium', 'ETH'],
  8453: ['Base', 'ETH'], 42161: ['Arbitrum One', 'ETH'], 57073: ['Ink', 'ETH'], 99901: ['Elysium', 'HYPE'],
};

// What a wallet is given for a call on this chain: the `dataProvider` of a test file, by address whatever the chain.
export const provider = (chainId, { tokens, addressNames, nftCollectionNames }) => ({
  native: { symbol: NETWORKS[chainId][1], decimals: 18 }, token: (a) => tokens[a] ?? null, chain: (id) => NETWORKS[id]?.[0], descriptor: (a) => find(chainId, a),
  registry: { name: (a) => addressNames?.[a], collection: (a) => nftCollectionNames?.[a] },
});

// The runner puts the fields of a group where the group is, and drops its name. So the steps of a plan follow one another
// in one list. Only a call inside the call is a display of its own.
const rows = (list) => list.flatMap((x) => (x.call ? [{ label: x.group, value: display(x.call) }] : x.steps ? rows(x.steps) : [{ label: x.label, value: x.value }]));
export const display = ({ intent, sentence, owner, fields }) => ({ intent, ...(sentence ? { interpolatedIntent: sentence } : {}), owner, fields: rows(fields) });

// --- the description of a call: its function, then what is in it ------------------------------------------------
const c = AbiCoder.defaultAbiCoder();
const both = (hex) => c.decode(['bytes', 'bytes[]'], hex), bytes = (hex) => [...Buffer.from(hex.slice(2), 'hex')], code = (x) => '0x' + x.toString(16).padStart(2, '0');
// neighbours that are the same are counted
function list(names) {
  const out = [];
  for (const name of names) if (out.at(-1)?.name === name) out.at(-1).times++; else out.push({ name, times: 1 });
  return out.map(({ name, times }) => (times > 1 ? `${times} x ${name}` : name)).join(', ');
}
const inside = (text) => (text ? ` (${text})` : '');
export function describe(descriptor, chainId, input, said) {
  const api = new Interface(Object.keys(descriptor.display.formats).map((x) => 'function ' + x)), { fragment, args } = api.parseTransaction({ data: input });
  const overloaded = api.fragments.filter((x) => x.name === fragment.name).length > 1, name = overloaded ? fragment.format('sighash') : fragment.name;
  const mask = Number(descriptor.display.definitions?.step.switch.expression.mask);
  const plan = (commands, inputs) => list(bytes(commands).map((x, i) => {
    const command = code(x & mask);
    const what = command === '0x10' ? list(bytes(both(inputs[i])[0]).map((y) => ACTIONS[code(y)])) : command === '0x21' ? plan(...both(inputs[i]))
      : ['0x11', '0x12', '0x14'].includes(command) ? describe(managers(command === '0x14' ? 'v4PositionManager' : 'v3PositionManager'), chainId, inputs[i]) : '';
    return COMMANDS[command] + inside(what) + (x & 0x80 ? ' (allowed to fail)' : '');
  }));
  const managers = (which) => find(chainId, descriptor.metadata.maps[which].values[chainId]);
  const content = said ?? (fragment.name.startsWith('execute') ? plan(args[0], args[1]) : fragment.name === 'multicall' ? list([...args[0]].map((x) => describe(descriptor, chainId, x)))
    : fragment.name === 'modifyLiquidities' ? list(bytes(both(args[0])[0]).map((x) => PM_ACTIONS[code(x)])) : '');
  return name + inside(content);
}

// --- the layout of the registry's formatter (python-erc7730, CompactJSONEncoder) ---------------------------------
// A list or an object goes on one line when it has at most 10 items and Python would print it in at most 122 characters.
const quoted = (s) => { const t = s.replaceAll('\\', '\\\\'); return t.includes("'") ? (t.includes('"') ? `'${t.replaceAll("'", "\\'")}'` : `"${t}"`) : `'${t}'`; };
const printed = (x) => (typeof x === 'string' ? quoted(x) : typeof x === 'boolean' ? (x ? 'True' : 'False') : Array.isArray(x) ? `[${x.map(printed).join(', ')}]`
  : typeof x === 'object' ? `{${Object.entries(x).map(([k, v]) => `${quoted(k)}: ${printed(v)}`).join(', ')}}` : String(x));
const text = (s) => JSON.stringify(s).replace(/[\u007f-\uffff]/g, (x) => '\\u' + x.charCodeAt(0).toString(16).padStart(4, '0'));
export function layout(x, level = 0) {
  if (typeof x !== 'object') return typeof x === 'string' ? text(x) : String(x);
  const many = Array.isArray(x), size = Object.keys(x).length, [open, close] = many ? '[]' : '{}';
  if (!size) return open + close;
  const oneLine = size <= 10 && [...printed(x)].length <= 122, below = oneLine ? level : level + 1;
  const items = many ? x.map((v) => layout(v, below)) : Object.entries(x).map(([k, v]) => `${text(k)}: ${layout(v, below)}`);
  if (oneLine) return many ? `[${items.join(', ')}]` : `{ ${items.join(', ')} }`;
  return `${open}\n${items.map((i) => '  '.repeat(below) + i).join(',\n')}\n${'  '.repeat(level)}${close}`;
}
