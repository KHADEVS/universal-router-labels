// A small reader for the part of ERC-7730 2.2.0 (ethereum/ERCs#1925, a draft) that these descriptors use. It
// refuses (throws) instead of guessing.
import { AbiCoder, FunctionFragment, ParamType, getAddress, id } from 'ethers';
const coder = AbiCoder.defaultAbiCoder();

export class Refused extends Error {}
const refuse = (why) => { throw new Refused(why); };

const decodeTuple = (params, hex) => {
  let values;
  try { values = coder.decode(params, hex); } catch { refuse('input does not decode as ' + params.map((p) => p.format('sighash')).join(',')); }
  return Object.fromEntries(params.map((p, i) => [p.name, named(p, values[i])]));
};
// ethers results -> plain objects keyed by the names of the descriptor
function named(p, v) {
  if (p.baseType === 'array') return [...v].map((x) => named(p.arrayChildren, x));
  if (p.baseType === 'tuple') return Object.fromEntries(p.components.map((c, i) => [c.name, named(c, v[i])]));
  return v;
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
// #. = function arguments, ~. = payload of the current case, @. = transaction. `.[$index]` is the position in the
// iteration that the current field belongs to. `.[a:b]` is a slice: of the bytes of a byte string, or of a list.
const SLICE = /^(-?\d*):(-?\d*)$/;
const isSlice = (path) => SLICE.test(path.match(/\.\[([^\]]*)\]$/)?.[1] ?? '');
function slice(v, a, b) {
  if (typeof v === 'string' && /^0x([0-9a-f]{2})*$/i.test(v)) return '0x' + Buffer.from(v.slice(2), 'hex').subarray(a, b).toString('hex');
  if (Array.isArray(v)) return v.slice(a, b);
  refuse('slice of a value that is neither bytes nor a list');
}
function resolve(path, scope) {
  let root, rest;
  if (path.startsWith('#.')) [root, rest] = [scope.args, path.slice(2)];
  else if (path.startsWith('~.')) [root, rest] = [scope.local, path.slice(2)];
  else if (path.startsWith('@.')) [root, rest] = [scope.tx, path.slice(2)];
  else if (path.startsWith('$.')) [root, rest] = [scope.descriptor, path.slice(2)]; // a constant of the descriptor
  else [root, rest] = [scope.local ?? scope.args, path];
  let vals = [root];
  for (const part of rest.split('.')) {
    const m = part.match(/^\[(.*)\]$/);
    if (!m) vals = vals.map((v) => (v && typeof v === 'object' && part in v ? v[part] : refuse('path ' + path)));
    else if (m[1] === '') vals = vals.flatMap((v) => v);
    else if (SLICE.test(m[1])) { const [a, b] = m[1].split(':').map((x) => (x === '' ? undefined : Number(x))); vals = vals.map((v) => slice(v, a, b)); }
    else { if (m[1] !== '$index' && !/^-?\d+$/.test(m[1])) refuse('path ' + path); const i = m[1] === '$index' ? scope.index : Number(m[1]); vals = vals.map((v) => { const x = v.at(i); if (x === undefined) refuse('index out of range in ' + path); return x; }); }
  }
  return rest.includes('[]') ? vals : vals[0];
}

// --- formats ----------------------------------------------------------------------------------------------------
const trim = (x) => x.replace(/\.?0+$/, '');
function units(v, decimals) {
  const s = v.toString().padStart(decimals + 1, '0');
  return decimals ? trim(s.slice(0, -decimals) + '.' + s.slice(-decimals)) || '0' : s;
}
function format(f, value, scope, env) {
  const p = f.params ?? {};
  switch (f.format ?? 'raw') {
    case 'tokenAmount': {
      let token = p.token ?? resolve(p.tokenPath, scope);
      if (Array.isArray(token)) token = token[scope.each]; // tokenPath and path iterate the same array
      token = token.toLowerCase();
      // a token on another chain is looked up there
      const chain = p.chainId ?? (p.chainIdPath ? resolve(p.chainIdPath, scope) : undefined);
      const meta = token === p.nativeCurrencyAddress?.toLowerCase() ? env.native : env.token(token, chain === undefined ? undefined : Number(chain));
      const symbol = meta?.symbol ?? `(unknown token ${token})`;
      if (p.threshold && value >= BigInt(p.threshold)) return `${p.message} ${symbol}`;
      return `${units(value, meta?.decimals ?? 0)} ${symbol}`;
    }
    case 'amount':
      if (p.threshold && value >= BigInt(p.threshold)) return p.message;
      return `${units(value, env.native.decimals)} ${env.native.symbol}`;
    case 'addressName': {
      let a = value.toLowerCase();
      // a flag for "the sender of this call": in a call the router forwards, that sender is the router
      if (p.senderAddress?.some((x) => x.toLowerCase() === a)) a = scope.tx.from.toLowerCase();
      if (env.registry) return getAddress(a);
      // 0x…02 is "this contract" only where the contract maps recipient flags, which are the fields that also map
      // 0x…01. Not expressible today, see README.
      if (p.senderAddress && a === '0x0000000000000000000000000000000000000002') a = scope.tx.to.toLowerCase();
      if (a === scope.names.you) return 'You';
      if (a === scope.names.router) return 'Uniswap router';
      if (p.types?.includes('token') && env.token(a)) return env.token(a).symbol;
      return a === value.toLowerCase() ? value : getAddress(a);
    }
    case 'nftName': return String(value);
    case 'tokenTicker': return env.token(value.toLowerCase())?.symbol ?? `(unknown token ${value.toLowerCase()})`;
    case 'date': if (value > 8640000000000n) return 'timestamp ' + value; // beyond what a date can show, e.g. type(uint48).max
      if (env.registry) return new Date(Number(value) * 1000).toISOString().slice(0, 19).replace('T', ' ') + 'Z';
      return new Date(Number(value) * 1000).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
    case 'unit': return `${units(value, p.decimals)}${p.base}`;
    case 'chainId': return env.chain?.(Number(value)) ?? `chain ${value}`;
    default: return String(value);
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
    if (f.format === 'customEncoding') continue; // decoded before the fields, see prepare()
    if (f.switch) { showSwitch(f, scope, env, out); continue; }
    if (f.interaction) { interaction(f.interaction, scope, env, out); continue; }
    if (f.visible === 'never') continue;
    const value = resolve(f.path, scope);
    (Array.isArray(value) ? value : [value]).forEach((v, each) => {
      if (f.visible?.ifNotIn?.some((x) => same(x, v))) return;
      // hidden, and the call is refused when the value is any other
      if (f.visible?.mustMatch) { if (!f.visible.mustMatch.some((x) => same(x, v))) refuse(`${f.label} is not ${f.visible.mustMatch.join(' or ')}`); return; }
      out.push({ label: f.label, value: format(f, v, { ...scope, each }, env) });
    });
  }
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
function pick(sw, scope) {
  const path = typeof sw.expression === 'string' ? sw.expression : sw.expression.path;
  if (path === undefined) refuse('switch expression without a path');
  let v = resolve(path, scope), k;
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
// What a case does with its payload: decode it as a tuple and show the case's fields, show it with a format, or
// show it with the descriptor of the contract it calls. A tuple case without an intent adds its fields where the
// switch is. Paths in the params of a format case resolve where the switch is: such a case decodes nothing (the
// draft says they resolve "as in the case's own fields", see README).
function showCase(c, payload, f, scope, env, out) {
  if (c.format === 'calldata') { out.push({ ...embedded(c.params, payload, scope, env), group: f.label }); return; }
  if (c.format) { out.push({ label: f.label, value: format({ ...f, ...c }, payload, scope, env) }); return; }
  const [signature, spec] = Object.entries(c)[0];
  if (!signature.startsWith('(') || !spec.fields) refuse('case ' + signature);
  const inner = { ...scope, local: decodeTuple(ParamType.from(`tuple${signature}`).components, payload) };
  prepare(spec.fields, inner.local);
  if (spec.intent === undefined) { show(spec.fields, inner, env, out); return; }
  const step = []; show(spec.fields, inner, env, step);
  out.push({ label: spec.intent, group: f.label, steps: step });
}
function showSwitch(f, scope, env, out) {
  const value = resolve(f.path, scope);
  if (!f.path.endsWith('.[]')) { showCase(pick(f.switch, scope), value, f, scope, env, out); return; }
  const tags = resolve(f.switch.expression.path.replace('.[$index]', ''), scope);
  if (tags.length !== value.length) refuse('as many tags as inputs expected'); // the router reverts (LengthMismatch)
  value.forEach((payload, index) => { const inner = { ...scope, index }; showCase(pick(f.switch, inner), payload, f, inner, env, out); });
}

const MAX_DEPTH = 4;
// ERC-7730's `calldata`: bytes that are a whole call to another contract. It is shown with the descriptor of that
// contract, which the wallet has to hold; without one the call is refused, not shown as a hash.
function embedded(params, payload, scope, env) {
  let callee = params.callee ?? resolve(params.calleePath, scope);
  if (typeof callee === 'string' && callee.startsWith('$.')) callee = resolve(callee, scope);
  callee = String(callee).toLowerCase();
  const descriptor = env.descriptor?.(callee);
  if (!descriptor) refuse('no descriptor for the contract called, ' + callee);
  if ((scope.depth ?? 0) >= MAX_DEPTH) refuse('calls nested too deep');
  // the router is the caller, and sends no value of its own with these calls
  const r = render(descriptor, { from: scope.tx.to, to: callee, value: 0n, input: payload }, env, { names: scope.names, depth: (scope.depth ?? 0) + 1 });
  return { label: r.intent, steps: r.fields };
}

// A call the contract builds itself. Only calls to the contract being described are followed: the format is
// looked up in the same descriptor, and the arguments are the decoded values, not bytes.
function interaction(i, scope, env, out) {
  const to = i.callee ?? resolve(i.calleePath, scope);
  if (String(to).toLowerCase() !== scope.tx.to.toLowerCase()) refuse('interaction with another contract');
  if ((scope.depth ?? 0) >= MAX_DEPTH) refuse('interactions nested too deep');
  const wanted = FunctionFragment.from('function ' + i.signature).format('sighash');
  const found = Object.entries(scope.descriptor.display.formats).find(([s]) => FunctionFragment.from('function ' + s).format('sighash') === wanted);
  if (!found) refuse('no format for ' + i.signature);
  const fn = FunctionFragment.from('function ' + found[0]);
  // deep copy: prepare() replaces raw bytes by their decoded form
  const args = structuredClone(Object.fromEntries(fn.inputs.map((p, k) => [p.name, resolve(i.args[k].path, scope)])));
  // What the called format reads as @.value and @.from is what the interaction names. Without them the call
  // carries no value, and its sender is the contract that makes it.
  const value = i.amountPath ? BigInt(resolve(i.amountPath, scope)) : BigInt(i.amount ?? 0);
  const from = i.spenderPath ? resolve(i.spenderPath, scope) : i.spender ?? scope.tx.to;
  const inner = { ...scope, tx: { ...scope.tx, value, from }, args, local: undefined, index: undefined, depth: (scope.depth ?? 0) + 1 };
  prepare(found[1].fields, inner.args);
  show(found[1].fields, inner, env, out);
}

// `outer` is set when the call is one that another call carries: "You" and "the router" keep their meaning there.
export function render(descriptor, tx, env, outer = {}) {
  // the contract called is named only when it is the router; any other is shown by its address
  const names = outer.names ?? { you: tx.from.toLowerCase(), router: descriptor.metadata?.contractName === 'Universal Router' ? tx.to.toLowerCase() : undefined };
  for (const [signature, spec] of Object.entries(descriptor.display.formats)) {
    const fn = FunctionFragment.from('function ' + signature);
    if (id(fn.format('sighash')).slice(0, 10) !== tx.input.slice(0, 10)) continue;
    const scope = { descriptor, names, depth: outer.depth, tx: { ...tx, value: BigInt(tx.value) }, args: decodeTuple([...fn.inputs], '0x' + tx.input.slice(10)) };
    prepare(spec.fields, scope.args);
    const out = []; show(spec.fields, scope, env, out);
    return { intent: spec.intent, fields: out };
  }
  refuse('unknown selector');
}
