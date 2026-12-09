// Prints the sampled router calls as input lines for replay.c: <hash> <to> <from> <value> <calldata>.
// usage: node ledger-plugin/lines.mjs mainnet   (survey/sample.json, run `node survey/unpack.mjs` first)
//        node ledger-plugin/lines.mjs chains    (survey/chains/*.json.gz)
import fs from 'node:fs';
import zlib from 'node:zlib';
// the Mainnet sample names each router by version (same table as run-sample.mjs)
const TO = { V2: '0x66a9893cc07d91d95644aedd05d03f95e1dba8af', V2_1_1: '0x4c82d1fbfe28c977cbb58d8c7ff8fcf9f70a2cca', V2_1_2: '0x23617e59a5925b2a4bf75d73ff6711cd0b29de85' };
const out = [];
if (process.argv[2] === 'mainnet') {
  for (const t of JSON.parse(fs.readFileSync('survey/sample.json')).txs) out.push([t.hash, TO[t.v], t.from, t.value, t.input]);
} else if (process.argv[2] === 'chains') {
  for (const f of fs.readdirSync('survey/chains').sort()) {
    const s = JSON.parse(zlib.gunzipSync(fs.readFileSync('survey/chains/' + f)));
    for (const t of s.txs) out.push([`${s.chain}:${t.hash}`, t.to, t.from, t.value, t.input]);
  }
} else throw new Error('usage: lines.mjs mainnet|chains');
for (const l of out) {
  if (l.some((x) => typeof x !== 'string' || !/^[0-9a-z:]+$/i.test(x))) throw new Error('unexpected field in ' + l[0]);
  const v = l[3].replace(/^0x/, ''); l[3] = '0x' + (v.length % 2 ? '0' + v : v); // whole bytes for replay.c
  process.stdout.write(l.join(' ') + '\n');
}
