// Validates the descriptors (and, as a control, the draft's own examples) with the JSON schema of ERC-7730 2.2.0.
// usage: node schema-check.mjs <assets/erc-7730 of ethereum/ERCs#1925>
import fs from 'node:fs';
import Ajv2020 from 'ajv/dist/2020.js';
import Ajv from 'ajv';
const [dir] = process.argv.slice(2);
const schema = JSON.parse(fs.readFileSync(`${dir}/erc7730-v2.2.0.schema.json`));
const A = /2020-12/.test(schema.$schema) ? Ajv2020 : Ajv;
const check = new A({ strict: false, allErrors: true, validateFormats: false }).compile(schema);
const files = [...fs.readdirSync('descriptors').map((f) => 'descriptors/' + f), ...fs.readdirSync(dir).filter((f) => f.startsWith('example-') && f.endsWith('.json')).map((f) => `${dir}/${f}`)];
let invalid = 0;
for (const f of files) {
  // it only adds params to a field of the file it includes, so it is not a descriptor on its own
  if (f.endsWith('/example-include.json')) { console.log('skipped example-include.json (a partial file, see its `includes`)'); continue; }
  const ok = check(JSON.parse(fs.readFileSync(f)));
  if (!ok) invalid++;
  console.log(ok ? 'valid  ' : 'INVALID', f.split('/').pop());
  if (!ok) { const deep = [...check.errors].sort((a, b) => b.instancePath.length - a.instancePath.length).slice(0, 4); for (const e of deep) console.log('     ', e.instancePath.slice(-160), e.message, JSON.stringify(e.params)); }
}
console.log('schema version', schema.version);
process.exit(invalid ? 1 : 0);
