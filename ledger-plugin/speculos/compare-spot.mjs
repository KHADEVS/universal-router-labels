// Compares the Speculos runs of spotcheck.cjs with the harness output (replay.c) carried in cases.json.
// usage: node compare-spot.mjs results/speculos-public-none.jsonl results/speculos-testkey-none.jsonl [...]
// For each call it checks the expected outcome:
//   harness shows the call (step ok)           -> signed (9000) by the signer after the plugin's review, and the
//                                                 pairs the harness printed are on screen, in the same order
//                                                 (tokens none runs only)
//   harness: plugin refuses (init result 0, or a parameter it stops at)
//                                              -> 0x6a80 and no screen at all, whatever the blind-signing setting
//   harness: plugin unavailable (init result 1) -> as without a plugin: blind signing setting off, 0x6a80 after
//                                                 "Blind signing must be enabled in settings"; on, a blind-signed
//                                                 review after "Blind signing ahead"
// In public mode no plugin entry reaches the app for routers 2.0 and 2.1, so the expected outcome there is the
// no-plugin one whatever the harness says; S1 (router 1.2) gets the library's entry and the plugin refuses it.
// The blind-signing setting of a run is read from its screens (D1 always shows one of the two screens).
import fs from 'node:fs';

const cases = new Map(JSON.parse(fs.readFileSync(new URL('./cases.json', import.meta.url), 'utf8')).cases.map((c) => [c.id, c]));
const APP_SCREENS =/^(Review transaction|From$|Max fees|Network|Sign transaction|Transaction signed|Ethereum$|Blind signing must)/;
const norm = (s) => s.replace(/\s+/g, '');
// "Blind signing must be enabled in settings": the app refuses (blind signing off in its settings)
const refusalScreen = (r) => (r.screens ?? []).some((s) => s[0] === 'Blind signing must');
// "Blind signing ahead": the warning before a blind-signed review (blind signing on)
const warningScreen = (r) => (r.screens ?? []).some((s) => s[0] === 'Blind signing ahead');

// label and value pairs from the screens: first text is the label, the rest is the value split over lines;
// a value over several pages repeats its label with "(n/m)"
function pairs(screens) {
  const out = [];
  for (const s of screens ?? []) {
    if (s.length < 2 || APP_SCREENS.test(s[0])) continue;
    const label = s[0].replace(/\s*\(\d+\/\d+\)\s*$/, '');
    const value = s.slice(1).join('');
    const last = out[out.length - 1];
    if (last && last.label === label && /\(\d+\/\d+\)\s*$/.test(s[0]) && !/\(1\/\d+\)\s*$/.test(s[0])) last.value += value;
    else out.push({ label, value });
  }
  return out;
}

// blindSigning: the app setting, as the screens of the run show it ('on', 'off' or 'unknown')
function expected(rec, mode, blindSigning) {
  const h = rec.harness;
  // S1 carries A1's harness record (A1 went to router 2.0); sent to router 1.2, the plugin's address check stops it
  if (rec.synthetic) return 'plugin error';
  const noPlugin = mode === 'public' || (h.step === 'init' && h.result === 1);
  if (noPlugin) return blindSigning === 'on' ? 'blind-signed' : 'blind-signing refused';
  if (h.step === 'ok') return 'signed';
  return 'plugin error';
}
function observed(rec) {
  if (rec.sw === '9000') return !rec.signerOk ? 'signed by another key' : warningScreen(rec) ? 'blind-signed' : 'signed';
  if (rec.sw === '6a80') return refusalScreen(rec) ? 'blind-signing refused' : 'plugin error';
  return 'sw ' + rec.sw;
}

const lines = [];
for (const f of process.argv.slice(2)) {
  const all = fs.readFileSync(f, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const { header } = all[0]; const recs = all.slice(1);
  const blindSigning = recs.some(warningScreen) ? 'on' : recs.some(refusalScreen) ? 'off' : 'unknown';
  lines.push(`\n## ${header.mode}, tokens ${header.tokens}, blind signing ${blindSigning} (as the screens show) — ${header.target}, Ethereum app ${header.ethApp}, ${header.library}\n`);
  lines.push(`File: \`${f.replace(/^.*results\//, 'results/')}\`\n`);
  lines.push('| call | shape | setup sent (status) | expected | observed | ms | screen check |');
  lines.push('|---|---|---|---|---|---|---|');
  let agree = 0;
  for (const r of recs) {
    const exp = expected(r, header.mode, blindSigning), obs = observed(r);
    let check = '';
    if (r.harness.step === 'ok' && obs === 'signed') {
      const dev = pairs(r.screens).filter((p) => p.label !== 'Swap Recipient:');
      const recip = pairs(r.screens).find((p) => p.label === 'Swap Recipient:');
      if (header.tokens === 'none') {
        const h = r.harness.screens.map(([label, value]) => ({ label, value }));
        const same = h.length === dev.length && h.every((p, i) => p.label === dev[i].label && norm(p.value) === norm(dev[i].value));
        check = same ? `same ${h.length} pairs as the harness` : `DIFFERENT: harness ${JSON.stringify(h)} device ${JSON.stringify(dev)}`;
      } else {
        check = dev.map((p) => `${p.label}: ${p.value}`).join('; ');
      }
      if (recip) {
        const from = cases.get(r.id)?.from?.toLowerCase();
        check += `; plus "Swap Recipient: ${recip.value}" (${norm(recip.value).toLowerCase() === from ? "the call's own sender, not the Speculos key" : 'NOT the call\'s sender'})`;
      }
    }
    if (exp === obs) agree++;
    lines.push(`| ${r.id}${r.synthetic ? ' (synthetic)' : ''} | ${r.shape} | ${r.sent.setup.join(', ') || 'none'} | ${exp} | ${obs}${exp === obs ? '' : ' **≠**'} | ${r.ms} | ${check} |`);
  }
  lines.push(`\n${agree} of ${recs.length} as expected.`);
}
process.stdout.write(lines.join('\n') + '\n');
