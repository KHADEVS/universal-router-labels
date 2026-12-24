// Replays registry-tests/*.tests.json with the reader of this repository: the transaction, the token data and the
// expected display are all in the files, so nothing is fetched.
// usage: node registry-replay.mjs [--write]   with --write, the expected displays become what the reader shows now
import fs from 'node:fs';
import { Transaction } from 'ethers';
import { render } from './reader.mjs';

const write = process.argv.includes('--write');
// a step is a field named after its group, whose value is another display
const registry = (rows) => rows.map((x) => (x.steps ? { label: x.group, value: { intent: x.label, fields: registry(x.steps) } } : { label: x.label, value: x.value }));
let total = 0, wrong = 0;
for (const name of fs.readdirSync('registry-tests').sort()) {
  const path = `registry-tests/${name}`, file = JSON.parse(fs.readFileSync(path));
  const descriptor = JSON.parse(fs.readFileSync(new URL(file.descriptor, new URL(path, import.meta.url))));
  const { tokens } = file.dataProvider;
  for (const t of file.tests) {
    const tx = Transaction.from(t.rawTx);
    const r = render(descriptor, { from: t.from.toLowerCase(), to: tx.to.toLowerCase(), value: tx.value, input: tx.data }, { registry: true, native: { symbol: 'ETH', decimals: 18 }, token: (a) => tokens[a] ?? null });
    const expected = { intent: r.intent, owner: descriptor.metadata.owner, fields: registry(r.fields) };
    total++;
    if (JSON.stringify(expected) === JSON.stringify(t.expected)) continue;
    wrong++;
    if (write) t.expected = expected;
    else console.log(`WRONG ${name}: ${t.txHash}\n  expected ${JSON.stringify(t.expected.fields)}\n  got      ${JSON.stringify(expected.fields)}`);
  }
  if (write) fs.writeFileSync(path, JSON.stringify(file, null, 2) + '\n');
}
console.log(write ? `${wrong} of ${total} registry tests rewritten` : wrong ? `${wrong} of ${total} registry tests wrong` : `all ${total} registry tests as expected`);
process.exit(wrong && !write ? 1 : 0);
