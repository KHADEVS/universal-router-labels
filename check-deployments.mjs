// Compares deployments.json with the chains. Each router, and each position manager, has to hold the code of a known
// build, apart from the values written into it when it was deployed. And a router has to hold the position managers that
// the descriptors give for its chain. Reads from public nodes, one request at a time on each chain.
import { keccak256 } from 'ethers';
import { CHAINS, ROUTERS, WITHOUT_V3 } from './gen.mjs';

// Two deployments of one build differ by their immutables, which are 32 bytes after a PUSH32, and sometimes by the hash
// of the metadata, in the CBOR at the end. With both set to zero, one build has one hash.
function read(code) {
  const blank = Buffer.from(code), constants = [];
  const end = code.length - 2 - code.readUInt16BE(code.length - 2); // where the CBOR begins
  for (let i = 0; i < end; i++) {
    if (code[i] === 0x7f) { constants.push(code.toString('hex', i + 1, i + 33)); blank.fill(0, i + 1, i + 33); }
    if (code[i] >= 0x60 && code[i] <= 0x7f) i += code[i] - 0x5f;
  }
  blank.fill(0, end, code.length - 2);
  return { build: keccak256(blank).slice(0, 18), constants };
}
// The start of that hash, then the name of the build and what describes it. The routers of 1.2 "without v2 support", and
// the 2.0 router of Soneium, are the same code as the others with other values.
const BUILDS = {
  '0x6d78a05b6bdfab2a': ['1.0', '1.0'],
  '0x26c774f983b6f688': ['1.2', '1.2'],
  '0x9123928212d9bf58': ['2.0', '2.0'],
  '0xe23978032ddead1b': ['2.1.1', '2.1'],
  '0xfceb520297b4fd18': ['2.1.2', '2.1'],
  '0xe25be31c38c71958': ['2.2.0', '2.1'],
  '0xdc66facacec01d3e': ['2.3.1', '2.3'],
  '0x9476a1e8dfd8b349': ['v3 positions', 'v3 positions'],
  '0x30d120617239eece': ['v4 positions', 'v4 positions'],
  '0xbbef0573afa20677': ['v4 positions (later build)', 'v4 positions'], // HyperEVM and Elysium: the same actions
};

async function rpc(url, method, params) {
  const reply = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(20000) });
  const { result, error } = await reply.json();
  if (error) throw new Error(JSON.stringify(error).slice(0, 120));
  return result;
}
async function check(id, chain) {
  const wrong = [], seen = [];
  if (Number(await rpc(chain.node, 'eth_chainId', [])) !== Number(id)) return { wrong: ['the node is one of another chain'], seen };
  const one = async (address, file) => {
    const code = Buffer.from((await rpc(chain.node, 'eth_getCode', [address, 'latest'])).slice(2), 'hex');
    if (!code.length) { wrong.push(`${address}: no code`); return []; }
    const { build, constants } = read(code), [name, described] = BUILDS[build] ?? [];
    if (described !== file) wrong.push(`${address}: ${name ?? 'unknown build ' + build}, not one of ${file}`);
    seen.push(name);
    return constants;
  };
  for (const [version, byChain] of Object.entries(ROUTERS)) for (const address of byChain[id] ?? []) {
    const constants = await one(address, version);
    if (version.startsWith('1.')) continue;
    for (const manager of [WITHOUT_V3[version]?.[id] ?? chain.v3PositionManager, chain.v4PositionManager]) {
      if (!constants.includes(manager.slice(2).toLowerCase().padStart(64, '0'))) wrong.push(`${address}: does not hold the position manager ${manager}`);
    }
  }
  await one(chain.v3PositionManager, 'v3 positions');
  await one(chain.v4PositionManager, 'v4 positions');
  return { wrong, seen };
}

const results = await Promise.all(Object.entries(CHAINS).map(async ([id, chain]) => {
  try { return { chain, ...await check(id, chain) }; } catch (e) { return { chain, seen: [], wrong: [`not read: ${e.message}`] }; }
}));
let bad = 0, contracts = 0;
for (const { chain, wrong, seen } of results) {
  console.log(`${chain.name.padEnd(16)} ${seen.join(', ')}`);
  for (const w of wrong) console.log(`  WRONG ${w}`);
  bad += wrong.length; contracts += seen.length;
}
console.log(`${contracts} contracts on ${results.length} chains, ${bad} wrong`);
process.exit(bad ? 1 : 0);
