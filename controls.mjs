// Runs the receipt check with the real descriptors, then with sabotaged ones, which must all produce differences.
// The receipts are read once, from a public node.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'receipts-')), RECEIPTS = path.join(dir, 'receipts.json');
for (const m of ['none', 'direction', 'path', 'v2path']) {
  const out = execFileSync('node', ['onchain-check.mjs', ...process.argv.slice(2)], { encoding: 'utf8', env: { ...process.env, MUTATE: m, RECEIPTS } });
  const kinds = {}, count = (name) => `${name} ${out.match(new RegExp(name + ': (\\d+)'))?.[1] ?? 0}`;
  for (const l of out.split('\n')) { const k = l.match(/^(sent|min|strict send|strict receive) 0x/); if (k) kinds[k[1]] = (kinds[k[1]] ?? 0) + 1; }
  console.log(m.padEnd(10), out.match(/differences \d+/)[0], JSON.stringify(kinds), ...['receipts', 'notRead', 'failed', 'strictSend', 'strictReceive'].map(count));
  if (m === 'none') console.log(out.split('\n').filter((l) => /^(sent|min|strict)/.test(l)).join('\n'));
}
fs.rmSync(dir, { recursive: true });
