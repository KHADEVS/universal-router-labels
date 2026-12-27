// What would the registry tests let through? Each text, amount limit, case, format and rule of visibility of a descriptor
// is broken alone, and at least one test of that descriptor has to show something else.
// usage: node registry-coverage.mjs [descriptor]
import fs from 'node:fs';
import { Transaction } from 'ethers';
import { render } from './reader.mjs';
import { display, provider } from './registry.mjs';

const json = (file) => JSON.parse(fs.readFileSync(file)), at = (x, path) => path.reduce((y, k) => y[k], x), DEAD = '0x000000000000000000000000000000000000dead';
// The other token of a swap, for a path that names one of the two.
const PAIRS = [['currency0', 'currency1'], ['.path.first', '.path.hops.[-1].token'], ['.[0]', '.[-1]']];
const otherToken = (path) => { for (const pair of PAIRS) for (const [a, b] of [pair, [...pair].reverse()]) if (path.includes(a)) return path.replace(a, b); };

// Every breakage of a descriptor: where, what, and how it is done to a copy.
function breakages(descriptor) {
  const out = [], add = (path, what, how) => out.push({ path, what, how: (d) => how(at(d, path.slice(0, -1)), path.at(-1)) });
  const text = (p, k) => { p[k] += '~'; }, leaveOut = (p, k) => { delete p[k]; };
  const walk = (x, path) => {
    if (typeof x !== 'object' || x === null) return;
    const field = path.at(-2) === 'fields';
    if (field && x.visible === 'never') { add([...path, 'visible'], 'always shown', leaveOut); return; } // nothing else in it can change a display
    if (field) add(path, 'field left out', (p, k) => p.splice(k, 1));
    for (const [k, v] of Object.entries(x)) {
      const here = [...path, k];
      if (['label', 'intent', 'message', 'base'].includes(k)) add(here, 'another text', text);
      if (k === 'threshold') { add(here, 'no limit', leaveOut); if (BigInt(v)) add(here, 'limit one higher', (p) => { p[k] = '0x' + (BigInt(v) + 1n).toString(16); }); }
      if (k === 'decimals') add(here, 'one more', (p) => { p[k]++; });
      if (k === 'nativeCurrencyAddress') add(here, 'not the native currency', (p) => { p[k] = DEAD; });
      if (k === 'format' && v !== 'raw' && v !== 'customEncoding') add(here, 'raw', (p) => { p[k] = 'raw'; });
      if (k === 'types' && v.includes('token')) add(here, 'not a token', (p) => { p[k] = ['contract']; });
      if (k === 'tokenPath' && otherToken(v)) add(here, 'the other token', (p) => { p[k] = otherToken(v); });
      if (['mask', 'senderAddress', 'operation', 'amount', 'spenderPath', 'chainIdPath', 'collectionPath'].includes(k)) add(here, 'left out', leaveOut);
      if (k === 'cases') for (const c of Object.keys(v)) add([...here, c], v[c] === 'reject' ? 'not refused' : 'case left out', leaveOut);
      if (k === 'visible' && field) {
        add(here, 'always shown', leaveOut);
        if (v !== 'never') add(here, 'never shown', (p) => { p[k] = 'never'; });
        for (const [rule, values] of Object.entries(v)) if (Array.isArray(values)) values.forEach((value, i) => add([...here, rule, i], `without ${value}`, (p) => p.splice(i, 1)));
      }
      walk(v, here);
    }
  };
  walk(descriptor.display, ['display']);
  for (const [name, words] of Object.entries(descriptor.metadata.enums ?? {})) for (const k of Object.keys(words)) add(['metadata', 'enums', name, k], 'another text', text);
  return out;
}

// What no test in this format can notice, or only one with a call that makes no sense, and why.
const NO_NATIVE = ['0x00', '0x01', '0x02', '0x03', '0x08', '0x09', '0x0a', '0x0d', '0x0e'];
function outOfReach({ path, what }, descriptor) {
  const key = path.at(-1), parent = at(descriptor, path.slice(0, -1)), native = what === 'not the native currency';
  // the closest switch around it, on which value, and in which case; and the command of the router
  const last = path.lastIndexOf('cases'), on = last < 0 ? '' : at(descriptor, path.slice(0, last)).expression.path, inCase = path[last + 1], command = path[1] === 'definitions' && path[path.indexOf('cases') + 1];
  const named = (c) => c === 'reject' || Object.keys(c)[0].startsWith('(');
  if (what === 'not refused') return 'a call that is refused has no display to compare';
  if ((key === 'intent' && last > 0) || (key === 'label' && parent.switch && Object.values(parent.switch.cases).every(named))) return 'the names of steps are not in these displays';
  if (what === 'not a token') return 'a test gives the name of an address, whatever its type';
  if (key === 'chainIdPath') return 'a test gives a token by its address, whatever its chain';
  if (path[1] === 'enums' && key === '0x00' && descriptor.display.definitions.step.switch.expression.mask === '0x7f') return 'the word for a step that cannot fail is never shown by a router that reads every bit of a command';
  if ((native && /poolKey\.currency1$/.test(parent.tokenPath)) || (/currency1$/.test(on) && inCase === '0x00')) return 'the native currency is never the second one of a pool';
  if (native && (NO_NATIVE.includes(command) || path.some((k) => /^permit(Batch)?\(/.test(k)))) return 'v2 and v3 pools, Permit2 and the check of a balance know no native currency';
}

let missed = 0;
for (const file of process.argv[2] ? [process.argv[2]] : fs.readdirSync('descriptors').map((x) => x.replace('.json', ''))) {
  const descriptor = json(`descriptors/${file}.json`), name = fs.readdirSync('registry-tests').find((x) => json(`registry-tests/${x}`).descriptor === `../descriptors/${file}.json`);
  const { dataProvider, tests } = json(`registry-tests/${name}`);
  const calls = tests.map((t) => { const x = Transaction.from(t.rawTx); return { t, env: provider(Number(x.chainId), dataProvider), tx: { chainId: Number(x.chainId), from: t.from.toLowerCase(), to: x.to.toLowerCase(), value: x.value, input: x.data }, expected: JSON.stringify(t.expected) }; });
  const notices = (d) => { // the call that noticed the last breakage is asked first
    const i = calls.findIndex((c) => { try { return JSON.stringify(display(render(d, c.tx, c.env))) !== c.expected; } catch { return true; } });
    if (i > 0) calls.unshift(...calls.splice(i, 1));
    return i >= 0;
  };
  if (notices(descriptor)) throw new Error(`${name}: "${calls[0].t.description}" fails before anything is broken`);
  const all = breakages(descriptor), reasons = new Map(); let noticed = 0;
  for (const b of all) {
    const d = structuredClone(descriptor); b.how(d);
    if (notices(d)) { noticed++; continue; }
    const why = outOfReach(b, descriptor);
    if (why) { reasons.set(why, (reasons.get(why) ?? 0) + 1); continue; }
    missed++;
    console.log(`NOT NOTICED ${file}: ${b.path.filter((k) => !['display', 'definitions', 'formats', 'fields', 'params', 'switch'].includes(k)).map((k) => String(k).replace(/\(.*/, '()')).join(' > ')}: ${b.what}`);
  }
  console.log(`${file}: ${tests.length} tests notice ${noticed} of ${all.length} breakages${[...reasons].map(([why, n]) => `\n  ${n} out of reach: ${why}`).join('')}`);
}
console.log(missed ? `${missed} breakages that no test notices` : 'every breakage within reach is noticed');
process.exit(missed ? 1 : 0);
