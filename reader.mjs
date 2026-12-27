// A small reader for the part of ERC-7730 2.2.0 (ethereum/ERCs#1925, a draft) that these descriptors use. It
// refuses (throws) instead of guessing.
import { FunctionFragment, ParamType, getAddress, id } from 'ethers';
import { expand } from './expand.mjs';

export class Refused extends Error {}
const refuse = (why) => { throw new Refused(why); };

// --- ABI data ---------------------------------------------------------------------------------------------------
// Read as `abi.decode` does in Solidity 0.9.0, which the draft asks for: what it reverts on is refused. That is a
// value wider than its type, a boolean that is neither 0 nor 1, an offset or a length that leaves the data. Bytes the
// type does not describe are ignored. ethers masks the first and accepts the second, so it only reads the signatures.
const isDynamic = (p) => (p.baseType === 'array' ? p.arrayLength === -1 || isDynamic(p.arrayChildren)
  : p.baseType === 'tuple' ? p.components.some(isDynamic) : p.type === 'bytes' || p.type === 'string');
const headSize = (p) => (isDynamic(p) ? 32 : p.baseType === 'array' ? p.arrayLength * headSize(p.arrayChildren)
  : p.baseType === 'tuple' ? p.components.reduce((n, c) => n + headSize(c), 0) : 32);
function decodeTuple(params, hex) {
  const data = Buffer.from(hex.slice(2), 'hex');
  const fail = (why) => refuse(`input does not decode as ${params.map((p) => p.format('sighash')).join(',')}: ${why}`);
  const word = (at) => BigInt('0x' + data.toString('hex', at, at + 32));
  // an offset or a length: more than there are bytes of data is always too much
  const count = (at) => { if (at + 32 > data.length) fail('no room for a length'); const n = word(at); if (n > BigInt(data.length)) fail('an offset or a length leaves the data'); return Number(n); };
  // The head of `types` is at `at`: a static value is there, a dynamic one where its offset from `at` says.
  const members = (types, at) => {
    if (at + types.reduce((n, p) => n + headSize(p), 0) > data.length) fail('not enough bytes');
    let head = at;
    return types.map((p) => { const v = value(p, isDynamic(p) ? at + count(head) : head); head += headSize(p); return v; });
  };
  const value = (p, at) => {
    if (p.baseType === 'tuple') { const v = members(p.components, at); return Object.fromEntries(p.components.map((c, i) => [c.name, v[i]])); }
    if (p.baseType === 'array') return p.arrayLength === -1 ? members(Array(count(at)).fill(p.arrayChildren), at + 32) : members(Array(p.arrayLength).fill(p.arrayChildren), at);
    if (p.type === 'bytes' || p.type === 'string') {
      const n = count(at);
      if (at + 32 + n > data.length) fail('not enough bytes');
      return p.type === 'bytes' ? '0x' + data.toString('hex', at + 32, at + 32 + n) : data.toString('utf8', at + 32, at + 32 + n);
    }
    const w = word(at), bits = Number(p.type.match(/\d+$/)?.[0]);
    const narrow = (n) => (w >> BigInt(n) ? fail(`${p.type} with higher bits set`) : w);
    if (p.type === 'address') return getAddress('0x' + narrow(160).toString(16).padStart(40, '0'));
    if (p.type === 'bool') return w > 1n ? fail('a bool that is neither 0 nor 1') : w === 1n;
    if (p.type.startsWith('uint')) return narrow(bits);
    if (p.type.startsWith('int')) { const v = BigInt.asIntN(256, w); return v === BigInt.asIntN(bits, w) ? v : fail(`${p.type} out of range`); }
    if (p.type.startsWith('bytes')) return w & ((1n << BigInt(256 - 8 * bits)) - 1n) ? fail(`${p.type} with lower bits set`) : '0x' + data.toString('hex', at, at + bits);
    return fail('type ' + p.type);
  };
  const values = members(params, 0);
  return Object.fromEntries(params.map((p, i) => [p.name, values[i]]));
}

// --- custom encoding -------------------------------------------------------------------------------------------
function layout(node, cur) {
  const take = (n) => { if (cur.pos + n > cur.buf.length) refuse('custom encoding: not enough bytes'); const b = cur.buf.subarray(cur.pos, cur.pos + n); cur.pos += n; return b; };
  const hex = (b) => '0x' + b.toString('hex');
  switch (node.type) {
    case 'packed_uint': return BigInt(hex(take(node.length)));
    // 32 bytes: an ABI word, whose 12 high bytes must be zero
    case 'packed_address': { const b = take(node.length); if (node.length === 32 && b.subarray(0, 12).some((x) => x)) refuse('dirty address'); return hex(b.subarray(-20)); }
    case 'sequence': {
      const out = [];
      while (cur.pos < cur.buf.length) { const at = cur.pos; out.push(layout(node.element, cur)); if (cur.pos === at) refuse('custom encoding: an element reads no byte'); }
      return out;
    }
    case 'object': return Object.fromEntries(node.entries.map((e) => {
      if (!e.schema) refuse('custom encoding: an entry without a schema');
      // allowed by the draft: a line of its own, or a value that has to be the right one. Not needed by these descriptors.
      if (['label', 'format', 'params'].some((k) => k in e) || (e.visible ?? 'never') !== 'never') refuse('custom encoding: an entry that shows itself');
      if (e.offset) take(e.offset);
      return [e.name, layout(e.schema, cur)];
    }));
    default: refuse('layout ' + node.type);
  }
}
function customEncoding(params, hexValue) {
  const cur = { buf: Buffer.from(hexValue.slice(2), 'hex'), pos: 0 };
  const v = layout(params, cur);
  if (cur.pos !== cur.buf.length) refuse('custom encoding: bytes left over');
  return v;
}

// --- paths ------------------------------------------------------------------------------------------------------
// #. = function arguments, ~. = payload of the current case, @. = transaction. A path without a root starts from the
// element of the group it is in. `.[]` and `.[i]` select elements of a list, or bytes of a byte string, each read as an
// unsigned integer. `.[a:b]` is a slice, still a byte string there.
const SLICE = /^(-?\d*):(-?\d*)$/;
const isSlice = (path) => SLICE.test(path.match(/\.\[([^\]]*)\]$/)?.[1] ?? '');
const isBytes = (v) => typeof v === 'string' && /^0x([0-9a-f]{2})*$/i.test(v);
function elements(v, path) {
  if (isBytes(v)) return [...Buffer.from(v.slice(2), 'hex')].map(BigInt);
  return Array.isArray(v) ? v : refuse(path + ' selects in a value that is neither bytes nor a list');
}
function slice(v, a, b) {
  if (isBytes(v)) return '0x' + Buffer.from(v.slice(2), 'hex').subarray(a, b).toString('hex');
  if (Array.isArray(v)) return v.slice(a, b);
  refuse('slice of a value that is neither bytes nor a list');
}
function resolve(path, scope) {
  let root, rest;
  if (path.startsWith('#.')) [root, rest] = [scope.args, path.slice(2)];
  else if (path.startsWith('~.')) [root, rest] = [scope.local, path.slice(2)];
  else if (path.startsWith('@.')) [root, rest] = [scope.tx, path.slice(2)];
  else if (path.startsWith('$.')) [root, rest] = [scope.descriptor, path.slice(2)];
  else [root, rest] = [scope.here ?? scope.local ?? scope.args, path];
  let vals = [root];
  for (const part of rest.split('.')) {
    const m = part.match(/^\[(.*)\]$/);
    if (!m) vals = vals.map((v) => (v && typeof v === 'object' && part in v ? v[part] : refuse('path ' + path)));
    else if (m[1] === '') vals = vals.flatMap((v) => elements(v, path));
    else if (SLICE.test(m[1])) { const [a, b] = m[1].split(':').map((x) => (x === '' ? undefined : Number(x))); vals = vals.map((v) => slice(v, a, b)); }
    else { if (!/^-?\d+$/.test(m[1])) refuse('path ' + path); vals = vals.map((v) => elements(v, path).at(Number(m[1])) ?? refuse('index out of range in ' + path)); }
  }
  return rest.includes('[]') ? vals : vals[0];
}
// In `params` and `switch`, `.[]` is the element at the position being shown, in a list that has to be as long as the
// one shown. `scope.step` is that position, in the innermost iteration.
function read(path, scope) {
  const v = resolve(path, scope);
  if (!path.includes('.[]')) return v;
  if (!scope.step) refuse(path + ' outside an iteration');
  if (v.length !== scope.step.of) refuse(`${path} has ${v.length} elements, ${scope.step.of} expected`);
  return v[scope.step.at];
}

// --- formats ----------------------------------------------------------------------------------------------------
const trim = (x) => x.replace(/\.?0+$/, '');
function units(v, decimals) {
  const s = v.toString().padStart(decimals + 1, '0');
  return decimals ? trim(s.slice(0, -decimals) + '.' + s.slice(-decimals)) || '0' : s;
}
// written from its parts, since `toISOString` writes a year beyond 9999 in another way
function date(seconds) {
  const d = new Date(Number(seconds) * 1000), two = (n) => String(n).padStart(2, '0');
  return { minute: `${d.getUTCFullYear()}-${two(d.getUTCMonth() + 1)}-${two(d.getUTCDate())} ${two(d.getUTCHours())}:${two(d.getUTCMinutes())}`, second: two(d.getUTCSeconds()) };
}
// A parameter can name a constant of the file, such as `$.metadata.constants.WETH9`, instead of holding the value. The
// registry's file for the v3 position manager does.
const written = (params = {}, scope) => Object.fromEntries(Object.entries(params).map(([k, x]) =>
  [k, typeof x === 'string' && x.startsWith('$.') && k !== '$ref' && !k.endsWith('Path') ? read(x, scope) : x]));
// `env.registry` is set when the values are written as in the tests of the ERC-7730 registry. It then gives the names
// that the test file has for an address and for a collection of NFTs, and the sender is "Sender" there.
function format(f, value, scope, env) {
  const p = written(f.params, scope);
  switch (f.format ?? 'raw') {
    case 'tokenAmount': {
      const token = (p.token ?? read(p.tokenPath, scope)).toLowerCase();
      // a token on another chain is looked up there
      const chain = p.chainId ?? (p.chainIdPath ? read(p.chainIdPath, scope) : undefined);
      const meta = token === p.nativeCurrencyAddress?.toLowerCase() ? env.native : env.token(token, chain === undefined ? undefined : Number(chain));
      const symbol = meta?.symbol || `(unknown token ${token})`; // a token can call itself nothing at all
      if (p.threshold && value >= BigInt(p.threshold)) return `${p.message} ${symbol}`;
      return `${units(value, meta?.decimals ?? 0)} ${symbol}`;
    }
    case 'amount':
      if (p.threshold && value >= BigInt(p.threshold)) return p.message;
      return `${units(value, env.native.decimals)} ${env.native.symbol}`;
    case 'addressName': {
      // a flag for "the sender of this call": in a call the router forwards, that sender is the router
      const flag = p.senderAddress?.some((x) => x.toLowerCase() === value.toLowerCase());
      const a = (flag ? scope.tx.from : value).toLowerCase();
      if (env.registry) return flag && a === scope.names.you ? 'Sender' : env.registry.name(a, p.types) ?? getAddress(a);
      if (a === scope.names.you) return 'You';
      if (a === scope.names.router) return 'Uniswap router';
      if (p.types?.includes('token') && env.token(a)) return env.token(a).symbol;
      return flag ? getAddress(a) : value;
    }
    case 'nftName': {
      const collection = env.registry?.collection(String(p.collection ?? read(p.collectionPath, scope)).toLowerCase());
      return collection ? `${collection} #${value}` : String(value);
    }
    case 'date': {
      if (value > 8640000000000n) return 'timestamp ' + value; // beyond what a date can show, e.g. type(uint48).max
      const { minute, second } = date(value);
      return env.registry ? `${minute}:${second}Z` : `${minute} UTC`;
    }
    case 'unit': return `${units(value, p.decimals)}${p.base}`;
    case 'enum': {
      // keys match by value: `true` or 1 for a boolean, and an integer written in any way
      const names = read(p.$ref, scope), v = p.mask ? value & BigInt(p.mask) : BigInt(value);
      const number = (x) => BigInt(/^true$/i.test(x) ? 1 : /^false$/i.test(x) ? 0 : x);
      return names[Object.keys(names).find((x) => number(x) === v)] ?? `${value} (meaning unknown)`; // shown, not refused
    }
    case 'chainId': return env.chain?.(Number(value)) ?? `chain ${value}`;
    case 'raw': return String(value);
    default: refuse('format ' + f.format);
  }
}
const same = (a, b) => (typeof a === 'boolean' || typeof b === 'boolean' ? a === b : String(a).toLowerCase() === String(b).toLowerCase());

// --- rendering --------------------------------------------------------------------------------------------------
function key(value) {
  if (typeof value === 'boolean') return value ? '0x01' : '0x00';
  return '0x' + BigInt(value).toString(16).padStart(2, '0');
}
function show(fields, scope, env, out) {
  for (const f of fields) {
    if (f.iteration !== undefined) { bundle(f, scope, env, out); continue; }
    if (f.fields) { group(f, scope, env, out); continue; }
    if (f.format === 'customEncoding') { if (f.visible !== undefined) refuse(NOT_READ); continue; } // decoded before the fields, see prepare()
    if (f.interaction) refuse('an interaction');
    if (f.value !== undefined) { constant(f, scope, env, out); continue; }
    const value = resolve(f.path, scope);
    if (!Array.isArray(value)) { showValue(f, value, scope, env, out); continue; }
    const step = (at) => ({ ...scope, step: { at, of: value.length } });
    if (f.switch && !value.length) read(tagPath(f.switch), step(0)); // nothing to show, and still as many tags as values
    value.forEach((v, at) => showValue(f, v, step(at), env, out));
  }
}
// allowed by the draft, not needed by these descriptors, so not read here; nor is an `interaction`
const NOT_READ = 'visible on a field that is a switch or a custom encoding';
// A field that looks nothing up. Here always the integer 0 with a `tokenAmount`, whose message says what happens to the token.
function constant(f, scope, env, out) {
  if (f.path !== undefined || f.switch || f.visible !== undefined || !Number.isInteger(f.value)) refuse('a constant of this kind');
  out.push({ label: f.label, value: format(f, BigInt(f.value), scope, env) });
}
// A group with a path shows its fields for the first element of a list, then for the second.
function group(f, scope, env, out) {
  if (!f.path?.endsWith('.[]') || f.label !== undefined) refuse('a group of this kind');
  const list = resolve(f.path, scope);
  list.forEach((here, at) => show(f.fields, { ...scope, here, step: { at, of: list.length } }, env, out));
}
// The value of a field, or one element of the list that its path selects.
function showValue(f, v, scope, env, out) {
  if (f.switch) { if (f.visible !== undefined) refuse(NOT_READ); showCase(pick(f.switch, scope), v, f, scope, env, out); return; }
  if (f.visible === 'never' || f.visible?.ifNotIn?.some((x) => same(x, v))) return;
  // hidden, and the call is refused when the value is any other
  if (f.visible?.mustMatch) { if (!f.visible.mustMatch.some((x) => same(x, v))) refuse(`${f.label} is not ${f.visible.mustMatch.join(' or ')}`); return; }
  if (f.format === 'calldata') { out.push({ ...embedded(f.params, v, scope, env), group: f.label }); return; }
  out.push({ label: f.label, value: format(f, v, scope, env) });
}
// A bundle shows the first element of each of its lists, then the second of each. They must have the same length.
function bundle(f, scope, env, out) {
  if (f.iteration !== 'bundled' || f.path !== undefined || f.label !== undefined) refuse('a group of this kind');
  const lists = f.fields.map((x) => (x.path?.endsWith('.[]') && x.format !== 'customEncoding' ? resolve(x.path, scope) : refuse('a bundled field of this kind')));
  const of = lists[0].length;
  lists.forEach((l, k) => { if (l.length !== of) refuse(`${f.fields[k].path} has ${l.length} elements, ${of} expected`); });
  for (let at = 0; at < of; at++) f.fields.forEach((x, k) => showValue(x, lists[k][at], { ...scope, step: { at, of } }, env, out));
}
// customEncoding fields replace the raw bytes they describe, so that paths can go through them.
function prepare(fields, root) {
  for (const f of fields) if (f.format === 'customEncoding') {
    const name = f.path.replace(/^[~#]\./, '');
    root[name] = customEncoding(f.params, root[name]);
  }
}
// An integer, an address or a boolean matches the key of the same value, at any width. A byte string, here a slice,
// matches only the key with exactly the same bytes.
const tagPath = (sw) => (typeof sw.expression === 'string' ? sw.expression : sw.expression.path) ?? refuse('switch expression without a path');
function pick(sw, scope) {
  const path = tagPath(sw);
  let v = read(path, scope), k;
  const keys = Object.keys(sw.cases).filter((x) => x !== '$default');
  if (isSlice(path)) {
    if (sw.expression.mask) refuse('mask on a byte string');
    v = v.toLowerCase(); k = keys.find((x) => x.toLowerCase() === v);
  } else {
    if (typeof v === 'string' && !/^0x[0-9a-f]+$/i.test(v)) refuse('switch on a value that is not a number');
    if (sw.expression.mask) v = BigInt(v) & BigInt(sw.expression.mask);
    v = BigInt(v); k = keys.find((x) => BigInt(x) === v); v = key(v);
  }
  const c = k === undefined ? sw.cases.$default : sw.cases[k];
  if (c === undefined || c === 'reject') refuse('no case for ' + v + ' in ' + path);
  return c;
}
// What a case does with its payload: decode it as a tuple and show the case's fields, show it with a format, show it
// with the descriptor of the contract it calls, say it with a label, or choose again with a second switch. A tuple case
// without an intent adds its fields where the switch is. The other cases decode nothing: their paths resolve where the
// switch is.
function showCase(c, payload, f, scope, env, out) {
  if (c.label !== undefined) { out.push({ label: f.label, value: c.label }); return; }
  if (c.switch) { showCase(pick(c.switch, scope), payload, f, scope, env, out); return; }
  if (c.format === 'calldata') { out.push({ ...embedded(c.params, payload, scope, env), group: f.label }); return; }
  if (c.format) { out.push({ label: f.label, value: format({ ...f, ...c }, payload, scope, env) }); return; }
  const [signature, spec] = Object.entries(c)[0];
  if (!signature.startsWith('(') || !spec.fields) refuse('case ' + signature);
  const inner = { ...scope, here: undefined, local: decodeTuple(ParamType.from(`tuple${signature}`).components, payload) };
  prepare(spec.fields, inner.local);
  if (spec.intent === undefined) { show(spec.fields, inner, env, out); return; }
  const step = []; show(spec.fields, inner, env, step);
  out.push({ label: spec.intent, group: f.label, steps: step });
}

const MAX_DEPTH = 4;
const describesCall = (spec) => { if (spec.callTypes && !spec.callTypes.includes('CALL')) refuse('a function described for a delegatecall only'); };
// ERC-7730's `calldata`: bytes that are a call, to another contract or to the same one. With a `selector` they are only
// the arguments of that call. It is shown with the descriptor of the contract called, which the wallet has to hold;
// without one the call is refused, not shown as a hash.
function embedded(params, payload, scope, env) {
  const p = written(params, scope);
  if (p.selectorPath || p.chainId || p.chainIdPath) refuse('a call of this kind'); // allowed too, and not needed here
  const callee = String(p.callee ?? read(p.calleePath, scope)).toLowerCase(), itself = callee === scope.tx.to.toLowerCase();
  // A nested call is a CALL unless its field says otherwise. The only delegatecall read here is that of a contract to
  // itself, as `multicall` does: it runs its own code on its own storage, which the draft counts as a call.
  const delegated = itself && p.operation === 'DELEGATECALL';
  if (!delegated && (p.operation ?? 'CALL') !== 'CALL') refuse('a call that is, or can be, a delegatecall');
  const descriptor = itself ? scope.descriptor : env.descriptor?.(callee);
  if (!descriptor) refuse('no descriptor for the contract called, ' + callee);
  if ((scope.depth ?? 0) >= MAX_DEPTH) refuse('calls nested too deep');
  const input = p.selector ? p.selector + payload.slice(2) : payload;
  // In a call, the contract that makes it is the sender, unless the field names another, and `@.value` is the amount that
  // the field gives. If it gives none, `@.value` has no value, and a descriptor that reads it is refused for this call. In
  // a delegatecall the sender, the contract and the value stay those of the outer call.
  const from = p.spenderPath ? read(p.spenderPath, scope) : p.spender ?? scope.tx.to;
  const value = p.amountPath ? read(p.amountPath, scope) : p.amount;
  const inner = delegated ? { ...scope.tx, input } : { chainId: scope.tx.chainId, from, to: callee, input, ...(value === undefined ? {} : { value }) };
  const call = render(descriptor, inner, env, { names: scope.names, depth: (scope.depth ?? 0) + 1 });
  return { label: call.intent, steps: call.fields, call };
}

// A descriptor is expanded once for each chain.
const ready = new WeakMap();
function forChain(descriptor, chainId) {
  if (!ready.has(descriptor)) ready.set(descriptor, new Map());
  const known = ready.get(descriptor);
  if (!known.has(chainId)) known.set(chainId, expand(descriptor, chainId, refuse));
  return known.get(chainId);
}
// A transaction without a `chainId` is one of Mainnet. `outer` is set when the call is one that another call carries:
// "You" and "the router" keep their meaning there.
export function render(file, { chainId = 1, ...tx }, env, outer = {}) {
  const descriptor = forChain(file, chainId);
  // the contract called is named only when it is the router; any other is shown by its address
  const names = outer.names ?? { you: tx.from.toLowerCase(), router: descriptor.metadata?.contractName === 'Universal Router' ? tx.to.toLowerCase() : undefined };
  for (const [signature, spec] of Object.entries(descriptor.display.formats)) {
    const fn = FunctionFragment.from('function ' + signature);
    if (id(fn.format('sighash')).slice(0, 10) !== tx.input.slice(0, 10)) continue;
    describesCall(spec);
    const value = 'value' in tx ? { value: BigInt(tx.value) } : {}; // a call inside a call may have none
    const scope = { descriptor, names, depth: outer.depth, tx: { chainId, ...tx, ...value }, args: decodeTuple([...fn.inputs], '0x' + tx.input.slice(10)) };
    prepare(spec.fields, scope.args);
    const out = []; show(spec.fields, scope, env, out);
    return { intent: spec.intent, sentence: sentence(spec, scope, env), owner: descriptor.metadata?.owner, fields: out };
  }
  refuse('unknown selector');
}
// `interpolatedIntent`: a sentence with the values of some fields in it. None of the descriptors here has one, but the
// registry's file for the v3 position manager does, and the registry's tests compare it.
function sentence(spec, scope, env) {
  if (!env.registry || !spec.interpolatedIntent) return undefined;
  if (/\{\{|\}\}/.test(spec.interpolatedIntent)) refuse('braces in an interpolated intent');
  return spec.interpolatedIntent.replace(/\{([^}]*)\}/g, (_, path) => {
    const f = spec.fields.find((x) => x.path === path) ?? refuse('no field for ' + path);
    return format(f, resolve(path, scope), scope, env);
  });
}
