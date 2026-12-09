// Prints the current Speculos screen, then presses one button per argument (left, right or both) and prints the
// screen after each press. Used to turn blind signing on in the Ethereum app 1.22.5 (Nano S Plus), from its
// home screen: node nav-probe.mjs right both both right right right right right right both left
// (App settings, Blind signing: Enabled, then Back and home). Check each printed screen: the menu may differ
// in another app version.
const base = process.env.SPECULOS ?? 'http://127.0.0.1:5000';
const screen = async () => (await (await fetch(`${base}/events?currentscreenonly=true`)).json()).events.map((e) => e.text).join(' / ');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
console.log('start:', await screen());
for (const b of process.argv.slice(2)) {
  if (!['left', 'right', 'both'].includes(b)) throw new Error('buttons: left, right, both');
  await fetch(`${base}/button/${b}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'press-and-release' }) });
  await sleep(400);
  console.log(b.padEnd(5), '->', await screen());
}
