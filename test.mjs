import fs from 'node:fs';
import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { AbiCoder, Interface, id } from 'ethers';
import { render, Refused } from './reader.mjs';
import { problems } from './rules.mjs';
import { expand } from './expand.mjs';
import { CHAINS as DEPLOYED } from './gen.mjs';
import { byContract, find } from './lookup.mjs';
import { display, provider } from './registry.mjs';

const c = AbiCoder.defaultAbiCoder();
const load = (v) => JSON.parse(fs.readFileSync(`descriptors/universal-router-${v}.json`));
const D10 = load('1.0'), D12 = load('1.2'), D20 = load('2.0'), D21 = load('2.1'), D23 = load('2.3');
const R10 = '0xef1c6e67703c7bd7107eed8303fbe6ec2554bf6b', R12 = '0x3fc91a3afd70395cd496c647d5a6cc9d4b2b7fad';
const R20 = '0x66a9893cc07d91d95644aedd05d03f95e1dba8af', R21 = '0x23617e59a5925b2a4bf75d73ff6711cd0b29de85', R23 = '0x0000000000f3c8b616435bd4cf6fd1486afd02c8';
// each router with its descriptor; from 2.1 on, a swap also carries its prices per hop
const ROUTERS = [[D10, R10], [D12, R12], [D20, R20], [D21, R21], [D23, R23]], WITH_V4 = ROUTERS.slice(2), hasPrices = (d) => d === D21 || d === D23;
const ME = '0x1111111111111111111111111111111111111111', S_OWNER = '0x2222222222222222222222222222222222222222', BAD = '0xbad0000000000000000000000000000000000bad';
const FLAG_ME = '0x0000000000000000000000000000000000000001', FLAG_ROUTER = '0x0000000000000000000000000000000000000002', ZERO = '0x' + '0'.repeat(40);
const DAI = '0x6b175474e89094c44da98b954eedeac495271d0f', WETH = '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2', USDC = '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48';
const TOKENS = { [DAI]: { symbol: 'DAI', decimals: 18 }, [WETH]: { symbol: 'WETH', decimals: 18 }, [USDC]: { symbol: 'USDC', decimals: 6 } };
const USDC_BASE = '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913', WETH_UNICHAIN = '0x4200000000000000000000000000000000000006';
const ELSEWHERE = { [`8453:${USDC_BASE}`]: { symbol: 'USDC', decimals: 6 }, [`130:${WETH_UNICHAIN}`]: { symbol: 'WETH', decimals: 18 } };
const CHAINS = { 130: 'Unichain', 8453: 'Base' };
const V3_POSITIONS = '0xc36442b4a4522e871399cd717abdd847ab11fe88';
const V3_POSITIONS_FILE = 'vendor/registry/calldata-UniswapV3NonfungiblePositionManager.json';
const V4_POSITIONS = '0xbd216513d74c8cf14cf4747e6aaa6420ff64ee9e', V4_POSITIONS_FILE = 'descriptors/v4-position-manager.json';
const DPM = JSON.parse(fs.readFileSync(V4_POSITIONS_FILE));
const CALLED = { [V3_POSITIONS]: JSON.parse(fs.readFileSync(V3_POSITIONS_FILE)), [V4_POSITIONS]: DPM };
const env = {
  native: { symbol: 'ETH', decimals: 18 },
  token: (a, chain) => (chain === undefined ? TOKENS[a] : ELSEWHERE[`${chain}:${a}`]) ?? null,
  chain: (n) => CHAINS[n],
  // descriptors of the contracts the router forwards calls to: the registry's own file for the v3 position manager
  descriptor: (a) => CALLED[a],
};
const strip = (x) => x.slice(2);
const path = (...p) => '0x' + p.map((x) => (typeof x === 'number' ? x.toString(16).padStart(6, '0') : strip(x))).join('');

function tx(commands, inputs, { to = R20, value = 0n, deadline = 1795600000n } = {}) {
  return { from: ME, to, value, input: '0x3593564c' + strip(c.encode(['bytes', 'bytes[]', 'uint256'], [commands, inputs, deadline])) };
}
const v3 = (p, { recipient = FLAG_ME, min = 990n * 10n ** 6n, amount = 1000n * 10n ** 18n, byUser = true, v21 = false } = {}) => c.encode(
  ['address', 'uint256', 'uint256', 'bytes', 'bool', ...(v21 ? ['uint256[]'] : [])], [recipient, amount, min, p, byUser, ...(v21 ? [[]] : [])]);
const PK = '(address,address,uint24,int24,address)', PATH = '(address,uint24,int24,address,bytes)[]';
const isBad = (label) => (l) => l.toLowerCase() === `${label}: ${BAD}`.toLowerCase();
const MAY_FAIL = 'Allowed to Fail: Yes, the rest may continue', WHOLE = 1n << 255n, NO_LIMIT = (1n << 256n) - 1n; // ActionConstants.CONTRACT_BALANCE, type(uint256).max
const MAX48 = (1n << 48n) - 1n, MAX128 = (1n << 128n) - 1n, MAX160 = (1n << 160n) - 1n;
const rows = (f) => (f.steps ? f.steps.flatMap(rows) : [f]);
const flat = (r) => r.fields.flatMap(rows).map((f) => `${f.label}: ${f.value}`);
// Every check made against one of the router descriptors is also kept as data, for readers in other languages.
const kept = [];
let current = '';
const it = (name, fn) => test(name, () => { current = name; return fn(); });
const VERSIONS = new Map([[D10, '1.0'], [D12, '1.2'], [D20, '2.0'], [D21, '2.1'], [D23, '2.3']]);
const keep = (d, t, outcome) => {
  const router = VERSIONS.get(d);
  if (!router && d !== DPM) return; // a descriptor altered for a test is not a case
  // A wallet finds a descriptor by the address that is called. The reader takes the one it is given, so a case that
  // reads a call with the descriptor of another contract would be one that no wallet can reproduce.
  assert.ok(d.context.contract.deployments.some((x) => x.chainId === 1 && x.address.toLowerCase() === t.to.toLowerCase()), `${current}: ${t.to} is not a contract of the descriptor that reads it`);
  // without a router, the call goes straight to a contract that the routers call too
  kept.push({ name: current, ...(router ? { router } : {}), tx: { from: t.from, to: t.to, value: '0x' + BigInt(t.value).toString(16), input: t.input }, ...outcome });
};
const shown = (d, t) => { const lines = flat(render(d, t, env)); keep(d, t, { display: lines }); return lines; };
// `asCase`: false for a refusal that comes from a limit of this reader, which another reader need not have.
const refused = (d, t, why, asCase = true) => {
  assert.throws(() => render(d, t, env), (e) => e instanceof Refused && why.test(e.message));
  if (asCase) keep(d, t, { refused: true });
};

it('a plain V3 swap', () => {
  assert.deepEqual(shown(D20, tx('0x00', [v3(path(DAI, 500, USDC))])), ['Send: 1000 DAI', 'Minimum Output: 990 USDC', 'Recipient: You', 'Valid Until: 2026-11-25 09:46 UTC']);
});
it('a token appended to a packed path is refused (registry#3136)', () => {
  refused(D20, tx('0x00', [v3(path(DAI, 500, WETH) + strip(USDC))]), /not enough bytes/);
});
it('the output token is the last hop', () => {
  assert.ok(shown(D20, tx('0x00', [v3(path(DAI, 500, WETH, 3000, USDC))])).includes('Minimum Output: 990 USDC'));
});
it('a token that the wallet does not know, or that has no name, is shown by its address', () => {
  const swap = tx('0x00', [v3(path(DAI, 500, BAD))]), line = `Minimum Output: 990000000 (unknown token ${BAD})`;
  assert.equal(shown(D20, swap)[1], line);
  assert.equal(flat(render(D20, swap, { ...env, token: (t) => (t === BAD ? { symbol: '', decimals: 0 } : env.token(t)) }))[1], line);
});
it('exact output paths are read in reverse', () => {
  const x = c.encode(['address', 'uint256', 'uint256', 'bytes', 'bool'], [FLAG_ME, 10n ** 18n, 4000n * 10n ** 6n, path(WETH, 500, USDC), true]);
  assert.deepEqual(shown(D20, tx('0x01', [x])).slice(0, 2), ['Maximum to Send: 4000 USDC', 'Exact Output: 1 WETH']);
});
it('the output sent to another address is shown', () => {
  assert.ok(shown(D20, tx('0x00', [v3(path(DAI, 500, USDC), { recipient: BAD })])).some(isBad('Recipient')));
});
it('a portion taken after the swap is shown, and what it is a portion of', () => {
  const fee = (token, bips) => c.encode(['address', 'address', 'uint256'], [token, BAD, bips]);
  const l = shown(D20, tx('0x0006', [v3(path(DAI, 500, USDC)), fee(USDC, 9900n)]));
  assert.deepEqual(l.slice(3, 5), ['Fee: 99%', 'Fee Taken from: Entire router balance USDC']); assert.ok(isBad('Fee Recipient')(l[5]));
  assert.equal(shown(D20, tx('0x06', [fee(ZERO, 25n)]))[1], 'Fee Taken from: Entire router balance ETH');
  assert.deepEqual(shown(D21, tx('0x07', [fee(ZERO, 25n * 10n ** 14n)], { to: R21 })).slice(0, 2), ['Fee: 0.25%', 'Fee Taken from: Entire router balance ETH']);
});
const permitted = (token, amount, expiration) => c.encode(['((address,uint160,uint48,uint48),address,uint256)', 'bytes'], [[[token, amount, expiration, 0], BAD, 0], '0x']);
it('a permit inside the plan shows the spender, the amount and when it ends', () => {
  const l = shown(D20, tx('0x0a', [permitted(USDC, MAX160, 1795600000n)]));
  assert.deepEqual([l[0], l[2]], ['Allow Spending: Unlimited USDC', 'Approval Expires: 2026-11-25 09:46 UTC']); assert.ok(isBad('Spender')(l[1]));
});
it('a permit with an expiration of 0 is good until the block ends, not since 1970', () => {
  // Simulated on Mainnet: in the same block the spender takes 1,000 USDC, in the next one it is refused.
  for (const [d, to] of ROUTERS) assert.equal(shown(d, tx('0x0a', [permitted(USDC, 10n ** 9n, 0n)], { to }))[2], 'Approval Expires: After this block');
  assert.equal(shown(D20, tx('0x0a', [permitted(USDC, 10n ** 9n, MAX48)]))[2], 'Approval Expires: Never');
});
test('a year beyond 9999 is written like the others, and a time that no date can show by its number', () => {
  const ends = (expiration) => flat(render(D20, tx('0x0a', [permitted(USDC, 10n ** 9n, expiration)]), env))[2];
  assert.deepEqual([253402300799n, 253402300800n, 8640000000000n, 8640000000001n].map(ends),
    ['9999-12-31 23:59 UTC', '10000-01-01 00:00 UTC', '275760-09-13 00:00 UTC', 'timestamp 8640000000001'].map((x) => `Approval Expires: ${x}`));
});
it('the revert-allowed flag is shown, and hides nothing', () => {
  const swap = [v3(path(DAI, 500, USDC))];
  assert.deepEqual(shown(D20, tx('0x80', swap)), [MAY_FAIL, ...shown(D20, tx('0x00', swap))]);
});
it('the ETH sent with a call comes first, in every form of it', () => {
  const calls = new Interface(['function execute(bytes,bytes[],uint256)', 'function execute(bytes,bytes[])', 'function executeSigned(bytes,bytes[],bytes32,bytes32,bool,bytes32,bytes,uint256)']);
  const plan = ['0x0b', [c.encode(['address', 'uint256'], [FLAG_ROUTER, 10n ** 18n])]], none = '0x' + '00'.repeat(32), end = 1795600000n;
  const forms = [['execute(bytes,bytes[],uint256)', [end]], ['execute(bytes,bytes[])', []], ['executeSigned(bytes,bytes[],bytes32,bytes32,bool,bytes32,bytes,uint256)', [none, none, false, none, '0x', end]]];
  for (const [d, to] of [[D20, R20], [D23, R23]]) for (const [f, more] of forms.slice(0, hasPrices(d) ? 3 : 2)) {
    assert.deepEqual(shown(d, { from: ME, to, value: 10n ** 18n, input: calls.encodeFunctionData(f, [...plan, ...more]) }), [
      'Native Amount: 1 ETH', 'Wrap: 1 ETH', 'Recipient: Uniswap router', ...(more.length ? ['Valid Until: 2026-11-25 09:46 UTC'] : [])]);
  }
});
it('wrapping and unwrapping show the amount and who gets it', () => {
  const x = (to, n) => c.encode(['address', 'uint256'], [to, n]);
  const l = shown(D20, tx('0x0b0c', [x(FLAG_ROUTER, WHOLE), x(BAD, 10n ** 18n)]));
  assert.deepEqual(l.slice(0, 3), ['Wrap: Entire router balance ETH', 'Recipient: Uniswap router', 'Unwrap All, at Least: 1 ETH']); assert.ok(isBad('Recipient')(l[3]));
});
it('more commands than inputs is refused', () => {
  refused(D20, tx('0x0004', [v3(path(DAI, 500, USDC))]), /#\.inputs\.\[\] has 1 elements, 2 expected/);
  refused(D20, tx('0x00', []), /0 elements, 1 expected/); // nothing to show, and still no match
});
it('more inputs than commands is refused', () => refused(D20, tx('0x00', [v3(path(DAI, 500, USDC)), '0x']), /2 elements, 1 expected/));
it('commands without a label are refused', () => {
  for (const k of ['0x0f', '0x15', '0x20', '0x22', '0x3f']) refused(D20, tx(k, ['0x']), /no case/);
  for (const k of ['0x0f', '0x15', '0x17', '0x41']) refused(D21, tx(k, ['0x'], { to: R21 }), /no case/); // three of them came with 2.3
  for (const k of ['0x18', '0x20', '0x22', '0x41']) refused(D23, tx(k, ['0x'], { to: R23 }), /no case/);
});
it('2.1: command 0x40 (Across deposit) is not read as a V3 swap', () => {
  const x = v3(path(DAI, 500, USDC));
  refused(D21, tx('0x40', [x], { to: R21 }), /does not decode/);
  // what the 0x3f mask of the draft's example would do on a 2.1 router
  const wrong = JSON.parse(JSON.stringify(D21).replaceAll('"0x7f"', '"0x3f"'));
  assert.ok(shown(wrong, tx('0x40', [v3(path(DAI, 500, USDC), { v21: true })], { to: R21 })).includes('Send: 1000 DAI'));
});

// --- routers older than 2.0 ---
const exactOut = c.encode(['address', 'uint256', 'uint256', 'bytes', 'bool'], [FLAG_ME, 10n ** 18n, 4000n * 10n ** 6n, path(WETH, 500, USDC), true]);
it('1.x: a swap on the two older routers reads as on 2.0', () => {
  for (const [d, to] of [[D10, R10], [D12, R12]]) {
    assert.deepEqual(shown(d, tx('0x00', [v3(path(DAI, 500, USDC))], { to })), ['Send: 1000 DAI', 'Minimum Output: 990 USDC', 'Recipient: You', 'Valid Until: 2026-11-25 09:46 UTC']);
  }
});
it('1.0: the router reads five bits of a command, so 0x21 is a V3 swap there, and a sub-plan on 1.2', () => {
  assert.deepEqual(shown(D10, tx('0x21', [exactOut], { to: R10 })).slice(0, 3), ['Allowed to Fail: No', 'Maximum to Send: 4000 USDC', 'Exact Output: 1 WETH']);
  refused(D12, tx('0x21', [exactOut], { to: R12 }), /does not decode/);
  // what the 0x3f mask of the later routers would do on the first one: a real swap is refused
  const wrong = JSON.parse(JSON.stringify(D10).replaceAll('"0x1f"', '"0x3f"'));
  assert.throws(() => render(wrong, tx('0x21', [exactOut], { to: R10 }), env), (e) => e instanceof Refused && /no case for 0x21/.test(e.message));
});
it('1.2: a sub-plan and a balance check are read', () => {
  const sub = c.encode(['bytes', 'bytes[]'], ['0x00', [v3(path(DAI, 500, USDC), { recipient: BAD })]]);
  assert.ok(shown(D12, tx('0x21', [sub], { to: R12 })).some(isBad('Recipient')));
  const check = c.encode(['address', 'address', 'uint256'], [ME, USDC, 5n * 10n ** 6n]);
  assert.deepEqual(shown(D12, tx('0x0e', [check], { to: R12 })).slice(0, 2), ['Require Balance of: 5 USDC', 'Owner: You']);
});
it('1.x: an NFT purchase, a v4 swap and a position call are refused', () => {
  for (const [d, to] of [[D10, R10], [D12, R12]]) for (const k of ['0x10', '0x11', '0x13', '0x14', '0x1c']) refused(d, tx(k, ['0x'], { to }), /no case/);
  refused(D10, tx('0x0e', ['0x'], { to: R10 }), /no case/); // no balance check on the first router
  refused(D12, tx('0x22', ['0x'], { to: R12 }), /no case/); // the approval of an NFT marketplace
});
it('a sweep minimum with bits above 160 is refused, except on the routers that check them', () => {
  // From 1.2 to 2.2 the router keeps the low 160 bits of the word: it would check a minimum of 1 unit, not this one.
  const s = c.encode(['address', 'address', 'uint256'], [USDC, FLAG_ME, (1n << 255n) | 1n]);
  for (const [d, to] of [[D12, R12], [D20, R20], [D21, R21]]) refused(d, tx('0x04', [s], { to }), /uint160 with higher bits set/);
  // The first router decodes the whole word, 2.3 reads it whole again, and that is the floor they check.
  for (const [d, to] of [[D10, R10], [D23, R23]]) assert.deepEqual(shown(d, tx('0x04', [s], { to })).slice(0, 2), [
    'Collect All, at Least: 57896044618658097711785492504343953926634992332820282019728792003956564.819969 USDC', 'Recipient: You']);
});

// --- addresses that stand for somebody, and addresses that do not ---
// Simulated on Mainnet: with 0x…01 as the recipient, 1,000 USDC arrive at that address, which is nobody's.
const moveBatch = (...list) => c.encode(['(address,address,uint160,address)[]'], [list.map(([to, amount, token]) => [ME, to, amount, token])]);
it('0x…01 and 0x…02 are "you" and "the router" only where the router maps them', () => {
  for (const [d, to] of ROUTERS) {
    const one = (who) => shown(d, tx('0x02', [c.encode(['address', 'address', 'uint160'], [USDC, who, 10n ** 9n])], { to }))[1];
    const batch = (who) => shown(d, tx('0x0d', [moveBatch([who, 10n ** 9n, USDC])], { to }))[1];
    const mapped = ['Recipient: You', 'Recipient: Uniswap router'], asIs = [`Recipient: ${FLAG_ME}`, `Recipient: ${FLAG_ROUTER}`];
    assert.deepEqual([one(FLAG_ME), one(FLAG_ROUTER)], d === D10 ? asIs : mapped);
    assert.deepEqual([batch(FLAG_ME), batch(FLAG_ROUTER)], d === D23 ? mapped : asIs);
    if (d === D10) continue;
    const owner = (who) => shown(d, tx('0x0e', [c.encode(['address', 'address', 'uint256'], [who, USDC, 1n])], { to }))[1];
    assert.deepEqual([owner(FLAG_ME), owner(FLAG_ROUTER), owner(ME)], d === D23 ? ['Owner: You', 'Owner: Uniswap router', 'Owner: You'] : [`Owner: ${FLAG_ME}`, `Owner: ${FLAG_ROUTER}`, 'Owner: You']);
  }
});

it('every step that can pay somebody shows who', () => {
  const to3 = (n) => c.encode(['address', 'address', 'uint256'], [USDC, BAD, n]), to2 = c.encode(['address', 'uint256'], [BAD, 1n]);
  const plan = (d) => {
    const prices = hasPrices(d) ? ['uint256[]'] : [], none = hasPrices(d) ? [[]] : [];
    const swap = (type, route) => c.encode(['address', 'uint256', 'uint256', type, 'bool', ...prices], [BAD, 1n, 1n, route, true, ...none]);
    const v3Route = path(DAI, 500, USDC), v2Route = [DAI, USDC];
    return [['00', swap('bytes', v3Route)], ['01', swap('bytes', v3Route)], ['02', to3(1n)], ['04', to3(1n)], ['05', to3(1n)], ['06', to3(1n)], ['08', swap('address[]', v2Route)], ['09', swap('address[]', v2Route)],
      ['0b', to2], ['0c', to2], ['0d', moveBatch([BAD, 1n, USDC])], ...(hasPrices(d) ? [['07', to3(1n)]] : []), ...(d === D23 ? [['0f', to2]] : [])];
  };
  for (const [d, to] of ROUTERS) {
    const steps = plan(d), l = shown(d, tx('0x' + steps.map(([k]) => k).join(''), steps.map(([, x]) => x), { to }));
    assert.equal(l.filter((x) => isBad('Recipient')(x) || isBad('Fee Recipient')(x)).length, steps.length);
  }
});

// --- inputs that abi.decode would not read, or not as the router does ---
// The words of a plain swap: recipient, amountIn, amountOutMinimum, offset of the path, payerIsUser, then the path.
const swapWords = strip(v3(path(DAI, 500, USDC))).match(/.{64}/g);
const withWord = (i, hex) => '0x' + swapWords.map((w, k) => (k === i ? hex.padStart(64, '0') : w)).join('');
it('a recipient or a boolean with other bits set is refused, though the router reads them', () => {
  refused(D20, tx('0x00', [withWord(0, 'ff' + strip(BAD))]), /address with higher bits set/);
  refused(D20, tx('0x00', [withWord(4, '2')]), /a bool that is neither 0 nor 1/);
});
it('an offset or a length that leaves the input is refused', () => {
  refused(D20, tx('0x00', [withWord(3, 'ffff')]), /leaves the data/);
  refused(D20, tx('0x00', [withWord(5, 'ffff')]), /leaves the data/);
  refused(D20, tx('0x00', [withWord(3, 'f'.repeat(64))]), /leaves the data/);
});
it('bytes that the type does not describe change nothing, and padding may be missing', () => {
  const plain = shown(D20, tx('0x00', [v3(path(DAI, 500, USDC))]));
  assert.deepEqual(shown(D20, tx('0x00', [v3(path(DAI, 500, USDC)) + strip(BAD)])), plain);
  assert.deepEqual(shown(D20, tx('0x00', ['0x' + swapWords.join('').slice(0, 6 * 64 + 2 * 43)])), plain); // cut after the 43 bytes of the path
});

// --- calls forwarded to the v3 position manager (moving a position to v4) ---
const positions = new Interface([
  'function permit(address spender,uint256 tokenId,uint256 deadline,uint8 v,bytes32 r,bytes32 s)',
  'function decreaseLiquidity((uint256 tokenId,uint128 liquidity,uint256 amount0Min,uint256 amount1Min,uint256 deadline) params)',
  'function collect((uint256 tokenId,address recipient,uint128 amount0Max,uint128 amount1Max) params)',
  'function burn(uint256 tokenId)',
  'function setApprovalForAll(address operator,bool approved)',
]);
const SIG = ['0x' + '11'.repeat(32), '0x' + '22'.repeat(32)];
const permit = (spender) => positions.encodeFunctionData('permit', [spender, 123456n, 1795600000n, 27, ...SIG]);
const collect = (to) => positions.encodeFunctionData('collect', [[123456n, to, MAX128, MAX128]]);
it('v3 position: the steps of a move to v4 are shown with the position manager\'s own labels', () => {
  const l = shown(D20, tx('0x11121212', [permit(R20), positions.encodeFunctionData('decreaseLiquidity', [[123456n, 10n ** 6n, 1n, 2n, 1795600000n]]), collect(R20), positions.encodeFunctionData('burn', [123456n])]));
  assert.deepEqual(l, ['Operator: Uniswap router', 'Position: 123456',
    'Position: 123456', 'Liquidity to Remove: 1000000', 'Min Token0 Due (raw): 1', 'Min Token1 Due (raw): 2', 'Deadline: 2026-11-25 09:46 UTC',
    'Position: 123456', `Max Token0 (raw): ${MAX128}`, `Max Token1 (raw): ${MAX128}`, 'Recipient: Uniswap router',
    'Position: 123456', 'Valid Until: 2026-11-25 09:46 UTC']);
});
it('v3 position: a permit for someone other than the router is shown', () => {
  // the router checks that the call is a permit, not who it is for
  assert.ok(shown(D20, tx('0x11', [permit(BAD)])).some(isBad('Operator')));
});
it('v3 position: what is collected to another address is shown, and "you" stays the signer', () => {
  assert.ok(shown(D20, tx('0x12', [collect(BAD)])).some(isBad('Recipient')));
  assert.ok(shown(D20, tx('0x12', [collect(ME)])).includes('Recipient: You'));
});
it('v3 position: a call the position manager descriptor does not have is refused', () => {
  refused(D20, tx('0x12', ['0xdeadbeef' + '00'.repeat(32)]), /unknown selector/);
  refused(D20, tx('0x11', ['0x']), /unknown selector/);
});
it('v3 position: an approval for all positions is shown, though the router would revert', () => {
  const l = shown(D20, tx('0x12', [positions.encodeFunctionData('setApprovalForAll', [BAD, true])]));
  assert.ok(l.includes('Access: Grant') && l.some(isBad('Operator')));
});

// --- calls forwarded to the v4 position manager ---
const manager = new Interface(['function modifyLiquidities(bytes unlockData,uint256 deadline)']);
const liquidity = (actions, params) => manager.encodeFunctionData('modifyLiquidities', [c.encode(['bytes', 'bytes[]'], [actions, params]), 1795600000n]);
const KEY = '(address,address,uint24,int24,address)';
const mint = (owner, key = [ZERO, USDC, 500, 10, ZERO]) => c.encode([KEY, 'int24', 'int24', 'uint256', 'uint128', 'uint128', 'address', 'bytes'],
  [key, -887220, 887220, 10n ** 12n, 10n ** 18n, 3900n * 10n ** 6n, owner, '0x']);
const pair = (a, b) => c.encode(['address', 'address'], [a, b]);
// SETTLE and TAKE have the same input in the router and in the position manager
const ALONG = 'Sent with Next Step: Entire router balance ETH'; // comes before each command 0x14
const settle = (token, n, byUser) => c.encode(['address', 'uint256', 'bool'], [token, n, byUser]), take = (token, to, n) => c.encode(['address', 'address', 'uint256'], [token, to, n]);
it('v4 position: creating a position through the router shows the amounts, the range, the owner and the fee of the pool', () => {
  assert.deepEqual(shown(D20, tx('0x14', [liquidity('0x020d', [mint(ME, [WETH, USDC, 500, 10, ZERO]), pair(WETH, USDC)])])), [
    ALONG, 'Maximum to Send: 1 WETH', 'Maximum to Send: 3900 USDC', 'Liquidity: 1000000000000', 'Lower Tick: -887220', 'Upper Tick: 887220', 'Position Owner: You', 'Pool Fee: 0.05%',
    'Pay Pool: Everything owed in WETH', 'Pay Pool: Everything owed in USDC', 'Valid Until: 2026-11-25 09:46 UTC', 'Valid Until: 2026-11-25 09:46 UTC']);
});
it('v4 position: two pools of the same pair that differ by their fee alone do not look the same', () => {
  const [low, high, byHook] = [[500, ZERO], [10000, ZERO], [0x800000, BAD]].map(([fee, hooks]) => shown(D20, tx('0x14', [liquidity('0x02', [mint(ME, [WETH, USDC, fee, 10, hooks])])])));
  const fee = (l) => l.filter((x) => x.startsWith('Pool Fee')), rest = (l) => l.filter((x) => !x.startsWith('Pool Fee'));
  assert.deepEqual([fee(low), fee(high), fee(byHook)], [['Pool Fee: 0.05%'], ['Pool Fee: 1%'], ['Pool Fee: Chosen by the pool hook']]);
  assert.deepEqual(rest(low), rest(high)); // nothing else tells them apart
});
it('v4 position: the native currency is named where an action carries no amount', () => {
  const who = (...a) => c.encode(a.map(() => 'address'), a);
  assert.deepEqual(shown(D20, tx('0x14', [liquidity('0x0d11121314', [pair(ZERO, USDC), who(ZERO, USDC, ME), who(ZERO), c.encode(['address', 'uint256'], [ZERO, 1n]), who(ZERO, ME)])])).slice(0, -2), [
    ALONG, 'Pay Pool: Everything owed in ETH', 'Pay Pool: Everything owed in USDC', 'Take from Pool: All available ETH', 'Take from Pool: All available USDC', 'Recipient: You',
    'Pay or Take: All that is open in ETH', 'Payer or Recipient: Uniswap router', 'Take from Pool: All available ETH', 'Forfeit if at Most: 0.000000000000000001 ETH', 'Recipient: Uniswap router', 'Collect: Entire balance ETH', 'Recipient: You']);
});
it('v4 position: the router sends all the ETH it holds with the call, and a line before the step says so', () => {
  // No argument holds this amount. Simulated on Celo, where CELO is an ERC-20 token too: a swap of the signer buys CELO for the
  // router, a call without any action takes it along, and a stranger collects it from the position manager.
  const call = [liquidity('0x', [])], until = 'Valid Until: 2026-11-25 09:46 UTC';
  for (const [d, to] of WITH_V4) {
    assert.deepEqual(shown(d, tx('0x14', call, { to })), [ALONG, until, until]);
    assert.deepEqual(shown(d, tx('0x94', call, { to })), [MAY_FAIL, ALONG, until, until]);
    // of the 256 bytes that a command can be, only those that the router reads as 0x14
    const [, along, step] = expand(d, 1).display.formats['execute(bytes commands,bytes[] inputs)'].fields.find((f) => f.iteration).fields;
    const read = (byte) => byte & Number(step.switch.expression.mask), known = Object.keys(step.switch.cases).filter((k) => k !== '$default').map(Number);
    for (let byte = 0; byte < 256; byte++) if (known.includes(read(byte))) assert.equal(!along.visible.ifNotIn.includes(byte), read(byte) === 0x14, `command ${byte}`);
  }
  for (const [k, flag] of [['0x54', 'No'], ['0xd4', 'Yes, the rest may continue']]) assert.deepEqual(shown(D20, tx(k, call)).slice(0, 2), [`Allowed to Fail: ${flag}`, ALONG]); // with a bit that 2.0 ignores
  const celo = { ...env, native: { symbol: 'CELO', decimals: 18 }, descriptor: (a) => find(42220, a) }, [to] = [D21.context.contract.deployments.find((x) => x.chainId === 42220).address];
  assert.equal(flat(render(D21, { ...tx('0x14', call, { to }), chainId: 42220 }, celo))[0], 'Sent with Next Step: Entire router balance CELO');
});
it('v4 position: the two actions that pay the caller name it', () => {
  // Simulated on Mainnet: 1,000 USDC of the signer go through the position manager and end in the router, where anybody can take them.
  const params = [settle(USDC, WHOLE, false), c.encode(['address'], [USDC]), c.encode(['address', 'uint256'], [USDC, 0n])];
  const ends = (l) => l.filter((x) => / or Recipient: |^Recipient: /.test(x));
  assert.deepEqual(ends(shown(D20, tx('0x14', [liquidity('0x0b1213', params)]))), ['Payer or Recipient: Uniswap router', 'Recipient: Uniswap router']);
  assert.deepEqual(ends(shown(DPM, { from: ME, to: V4_POSITIONS, value: 0n, input: liquidity('0x0b1213', params) })), ['Payer or Recipient: You', 'Recipient: You']);
});
it('v4 position: through the router, the owner 0x…01 is the router, not the signer, and 0x…02 the position manager', () => {
  assert.ok(shown(D20, tx('0x14', [liquidity('0x02', [mint(FLAG_ME)])])).includes('Position Owner: Uniswap router'));
  assert.ok(shown(D20, tx('0x14', [liquidity('0x02', [mint(FLAG_ROUTER)])])).includes('Position Owner: Position manager'));
});
it('v4 position: another owner, and what is left sent elsewhere, are shown', () => {
  const l = shown(D20, tx('0x14', [liquidity('0x0214', [mint(BAD), pair(USDC, BAD)])]));
  assert.ok(l.some(isBad('Position Owner')) && l.includes('Collect: Entire balance USDC') && l.some(isBad('Recipient')));
});
it('v4 position: what is paid from the position manager, and what may be given up, are shown', () => {
  const clear = c.encode(['address', 'uint256'], [USDC, 5n * 10n ** 6n]);
  assert.deepEqual(shown(D20, tx('0x14', [liquidity('0x0b13', [settle(USDC, 0n, false), clear])])).slice(1, 6), ['Pay Pool: Everything owed in USDC', 'Paid by Caller: false', 'Take from Pool: All available USDC', 'Forfeit if at Most: 5 USDC', 'Recipient: Uniswap router']);
});
it('v4 position: an amount that stands for something else is said in words', () => {
  const amount = (n) => c.encode(['uint256'], [n]);
  assert.deepEqual(shown(D20, tx('0x14', [liquidity('0x151516160e0e0b0b0b13', [amount(0n), amount(WHOLE), amount(0n), amount(10n ** 18n), take(ZERO, ME, 0n), take(USDC, ME, 5n * 10n ** 6n),
    settle(ZERO, 0n, false), settle(WETH, WHOLE, false), settle(WETH, WHOLE, true), c.encode(['address', 'uint256'], [USDC, NO_LIMIT])])])).slice(1, -2), [
    'Wrap: As much as is owed, in ETH', 'Wrap: Entire balance ETH', 'Unwrap: As much as is owed, in ETH', 'Unwrap: 1 ETH',
    'Take from Pool: All available ETH', 'Recipient: You', 'Take from Pool: 5 USDC', 'Recipient: You',
    'Pay Pool: Everything owed in ETH', 'Paid by Caller: false', 'Pay Pool: Entire balance WETH', 'Paid by Caller: false', 'Pay Pool: Unlimited WETH', 'Take from Pool: All available USDC', 'Forfeit if at Most: Unlimited USDC', 'Recipient: Uniswap router']);
});
it('v4 position: adding to a position is shown raw, though the router would revert', () => {
  const add = c.encode(['uint256', 'uint256', 'uint128', 'uint128', 'bytes'], [77n, 10n ** 9n, 5n, 6n, '0x']);
  assert.deepEqual(shown(D20, tx('0x14', [liquidity('0x00', [add])])).slice(1, 5), ['Position: 77', 'Liquidity to Add: 1000000000', 'Max Token0 (raw): 5', 'Max Token1 (raw): 6']);
});
it('v4 position: removing, closing, adding what is open, and a position made from it', () => {
  const params = [c.encode(['uint256', 'uint256', 'uint128', 'uint128', 'bytes'], [77n, 10n ** 9n, 5n, 6n, '0x12']), c.encode(['uint256', 'uint128', 'uint128', 'bytes'], [78n, 7n, 8n, '0x34']), c.encode(['uint256', 'uint128', 'uint128', 'bytes'], [79n, 9n, 10n, '0x56']),
    c.encode([KEY, 'int24', 'int24', 'uint128', 'uint128', 'address', 'bytes'], [[ZERO, USDC, 500, 10, BAD], -10, 20, 10n ** 18n, 5n * 10n ** 6n, ME, '0x78'])];
  const l = shown(DPM, direct('0x01030405', params));
  assert.deepEqual(l.filter((x) => !isBad('Pool hook')(x)), ['Position: 77', 'Liquidity to Remove: 1000000000', 'Min Token0 (raw): 5', 'Min Token1 (raw): 6', 'Hook data: 0x12',
    'Position: 78', 'Min Token0 (raw): 7', 'Min Token1 (raw): 8', 'Hook data: 0x34', 'Position: 79', 'Max Token0 (raw): 9', 'Max Token1 (raw): 10', 'Hook data: 0x56',
    'Maximum to Send: 1 ETH', 'Maximum to Send: 5 USDC', 'Lower Tick: -10', 'Upper Tick: 20', 'Position Owner: You', 'Pool Fee: 0.05%', 'Hook data: 0x78', 'Valid Until: 2026-11-25 09:46 UTC']);
  assert.ok(isBad('Pool hook')(l[19]));
});
it('v4 position: an action the position manager does not have, or bytes that are no ABI encoding, are refused', () => {
  refused(D20, tx('0x14', [liquidity('0x06', ['0x'])]), /no case for 0x06/);
  refused(D20, tx('0x14', [manager.encodeFunctionData('modifyLiquidities', ['0x1234', 1795600000n])]), /no case for 0x1234 in #\.unlockData/);
  refused(D20, tx('0x14', ['0xdeadbeef' + '00'.repeat(64)]), /unknown selector/);
});
it('v4 position: unlockData is read only in the strict encoding that the position manager requires', () => {
  const words = strip(c.encode(['bytes', 'bytes[]'], ['0x02', [mint(ME)]])).match(/.{64}/g);
  const word = (n) => n.toString(16).padStart(64, '0');
  // the same values with a gap after the two offsets: valid ABI, which decodeActionsRouterParams refuses
  const loose = '0x' + [word(0x60n), word(BigInt('0x' + words[1]) + 32n), word(0n), ...words.slice(2)].join('');
  const [actions, params] = c.decode(['bytes', 'bytes[]'], loose);
  assert.equal(actions, '0x02'); assert.deepEqual([...params], [mint(ME)]);
  refused(D20, tx('0x14', [manager.encodeFunctionData('modifyLiquidities', [loose, 1795600000n])]), /no case for 0x0{62}60 in #\.unlockData\.\[0:32\]/);
  // the strict first word, then no ABI encoding
  refused(D20, tx('0x14', [manager.encodeFunctionData('modifyLiquidities', ['0x' + word(0x40n) + 'ff'.repeat(32), 1795600000n])]), /does not decode/);
});
const direct = (actions, params, value = 0n) => ({ from: ME, to: V4_POSITIONS, value, input: liquidity(actions, params) });
it('v4 position: called directly, 0x…01 is the signer and 0x…02 the position manager', () => {
  const l = shown(DPM, direct('0x0214', [mint(FLAG_ME), pair(USDC, FLAG_ROUTER)]));
  assert.ok(l.includes('Position Owner: You') && l.includes('Recipient: Position manager'));
});
it('v4 position: the ETH sent with a direct call is shown, though no argument holds it', () => {
  // Simulated on Mainnet: in the first call the position manager keeps the ETH, where anybody can take it. In the second a stranger receives it.
  const until = 'Valid Until: 2026-11-25 09:46 UTC';
  assert.deepEqual(shown(DPM, direct('0x14', [pair(USDC, FLAG_ME)], 10n ** 18n)), ['Native Amount: 1 ETH', 'Collect: Entire balance USDC', 'Recipient: You', until]);
  const l = shown(DPM, direct('0x14', [pair(ZERO, BAD)], 10n ** 18n));
  assert.deepEqual(l.slice(0, 2), ['Native Amount: 1 ETH', 'Collect: Entire balance ETH']); assert.ok(isBad('Recipient')(l[2]));
  assert.equal(shown(DPM, direct('0x14', [pair(ZERO, FLAG_ME)]))[0], 'Collect: Entire balance ETH'); // nothing sent, nothing said
});

// --- the other functions of the v4 position manager, alone or in its multicall ---
const DETAIL = '(address token,uint160 amount,uint48 expiration,uint48 nonce)';
const nfts = new Interface(['function multicall(bytes[] data)', `function initializePool(${KEY} key,uint160 sqrtPriceX96)`,
  `function permit(address owner,(${DETAIL} details,address spender,uint256 sigDeadline) permitSingle,bytes signature)`, `function permitBatch(address owner,(${DETAIL}[] details,address spender,uint256 sigDeadline) permitBatch,bytes signature)`,
  'function transferFrom(address,address,uint256)', 'function safeTransferFrom(address,address,uint256)', 'function safeTransferFrom(address,address,uint256,bytes)', 'function approve(address,uint256)', 'function setApprovalForAll(address,bool)',
  'function permit(address,uint256,uint256,uint256,bytes)', 'function permitForAll(address,address,bool,uint256,uint256,bytes)', 'function revokeNonce(uint256)', 'function subscribe(uint256,address,bytes)', 'function unsubscribe(uint256)',
  'function modifyLiquiditiesWithoutUnlock(bytes,bytes[])']);
const fn = (name, ...args) => nfts.encodeFunctionData(name, args), multicall = (...list) => fn('multicall', list);
const PERMIT_TOKEN = `permit(address,((address,uint160,uint48,uint48),address,uint256),bytes)`, PERMIT_NFT = 'permit(address,uint256,uint256,uint256,bytes)', SAFE = 'safeTransferFrom(address,address,uint256)', SAFE_WITH_DATA = 'safeTransferFrom(address,address,uint256,bytes)';
const asked = (input, value = 0n) => ({ from: ME, to: V4_POSITIONS, value, input });
const newPool = (fee = 500, hooks = ZERO) => fn('initializePool', [ZERO, USDC, fee, 10, hooks], 1n << 96n), PRICE = `Starting Price (sqrt, Q96): ${1n << 96n}`;
it('v4 position: in a multicall each call is shown as it is alone, and its caller is still the signer', () => {
  // The contract calls itself with a delegatecall, so the ETH is the same for each of them: it is sent once, and shown each time.
  const eth = 'Native Amount: 1 ETH', approval = fn('permitBatch', ME, [[[USDC, MAX160, 1795600000n, 0], [DAI, 10n ** 18n, 0n, 0]], V4_POSITIONS, 0n], '0x');
  const l = shown(DPM, asked(multicall(approval, newPool(), liquidity('0x0214', [mint(FLAG_ME), pair(ZERO, FLAG_ROUTER)])), 10n ** 18n));
  assert.deepEqual(l.filter((x) => !x.startsWith('Spender')), [eth,
    eth, 'Allow Spending: Unlimited USDC', 'Approval Expires: 2026-11-25 09:46 UTC', 'Allow Spending: 1 DAI', 'Approval Expires: After this block', 'Owner: You',
    eth, 'Token: Native currency', 'Token: USDC', 'Pool Fee: 0.05%', PRICE,
    eth, 'Maximum to Send: 1 ETH', 'Maximum to Send: 3900 USDC', 'Liquidity: 1000000000000', 'Lower Tick: -887220', 'Upper Tick: 887220', 'Position Owner: You', 'Pool Fee: 0.05%', 'Collect: Entire balance ETH', 'Recipient: Position manager', 'Valid Until: 2026-11-25 09:46 UTC']);
  assert.equal(l[6].toLowerCase(), `spender: ${V4_POSITIONS}`);
});
it('v4 position: what comes after a harmless first call of a multicall is shown, at any depth', () => {
  const first = fn('revokeNonce', 1n), l = shown(DPM, asked(multicall(first, fn(SAFE, ME, BAD, 77n), multicall(first, fn('setApprovalForAll', BAD, true)))));
  assert.deepEqual([l[1], l[3], l[5]], ['Position: 77', 'From: You', 'Access: Grant']); assert.ok(isBad('Recipient')(l[2]) && isBad('Operator')(l[6]));
});
it('v4 position: a multicall that holds a call without a label, or that goes too deep, is refused', () => {
  const plan = ['0x14', [pair(USDC, ME)]];
  refused(DPM, asked(multicall(newPool(), fn('modifyLiquiditiesWithoutUnlock', ...plan))), /unknown selector/);
  refused(DPM, asked(fn('modifyLiquiditiesWithoutUnlock', ...plan)), /unknown selector/);
  refused(DPM, asked(multicall('0x')), /unknown selector/);
  // The draft sets no limit on nesting. This reader stops at four calls inside one another, so that is not a case.
  let deep = fn('revokeNonce', 1n); for (let i = 0; i < 5; i++) deep = multicall(deep);
  refused(DPM, asked(deep), /nested too deep/, false);
});
it('a delegatecall is read only when a contract calls itself', () => {
  const elsewhere = JSON.parse(JSON.stringify(DPM).replace('"calleePath":"@.to"', `"callee":"${V3_POSITIONS}"`));
  refused(elsewhere, asked(multicall(fn('revokeNonce', 1n))), /a delegatecall/);
});
it('v4 position: the transfer of a position, and the ways to let somebody else move it, are shown', () => {
  for (const [name, more] of [['transferFrom', []], [SAFE, []], [SAFE_WITH_DATA, ['0x1234']]]) {
    const l = shown(DPM, asked(fn(name, ME, BAD, 77n, ...more)));
    assert.deepEqual([l[0], ...l.slice(2)], ['Position: 77', 'From: You', ...more.map((x) => `Data for Recipient: ${x}`)]); assert.ok(isBad('Recipient')(l[1]));
  }
  // The contract does not map the recipient of a transfer. Simulated on Mainnet: a position sent to 0x…01 belongs to that address.
  assert.equal(shown(DPM, asked(fn('transferFrom', ME, FLAG_ME, 77n)))[1], `Recipient: ${FLAG_ME}`);
  const operator = (...lines) => (l) => { assert.deepEqual(l.filter((x) => !isBad('Operator')(x)), lines); assert.equal(l.length, lines.length + 1); };
  operator('Position: 77')(shown(DPM, asked(fn('approve', BAD, 77n)))); operator('Position: 77')(shown(DPM, asked(fn(PERMIT_NFT, BAD, 77n, 1795600000n, 5n, '0x11'))));
  operator('Access: Grant')(shown(DPM, asked(fn('setApprovalForAll', BAD, true)))); operator('Access: Revoke')(shown(DPM, asked(fn('setApprovalForAll', BAD, false))));
  operator('Access: Grant', 'Owner: You')(shown(DPM, asked(fn('permitForAll', ME, BAD, true, 1795600000n, 5n, '0x11'))));
  for (const input of [fn('approve', ZERO, 77n), fn(PERMIT_NFT, ZERO, 77n, 1795600000n, 5n, '0x11')]) assert.deepEqual(shown(DPM, asked(input)), ['Operator: Nobody', 'Position: 77']);
});
it('v4 position: an approval for Permit2 shows whose tokens it opens', () => {
  const l = shown(DPM, asked(fn(PERMIT_TOKEN, S_OWNER, [[USDC, MAX160, MAX48, 0], BAD, 0n], '0x11')));
  assert.deepEqual([l[0], l[1], l[3].toLowerCase()], ['Allow Spending: Unlimited USDC', 'Approval Expires: Never', `owner: ${S_OWNER}`]); assert.ok(isBad('Spender')(l[2]));
});
it('v4 position: a subscriber, the end of it, and a permit that is cancelled', () => {
  const l = shown(DPM, asked(fn('subscribe', 77n, BAD, '0x1234')));
  assert.deepEqual([l[0], l[2]], ['Position: 77', 'Data for Subscriber: 0x1234']); assert.ok(isBad('Subscriber')(l[1]));
  assert.deepEqual([shown(DPM, asked(fn('unsubscribe', 77n))), shown(DPM, asked(fn('revokeNonce', 5n)))], [['Position: 77'], ['Permit Nonce: 5']]);
});
it('v4 position: the ETH sent with a call that uses none is shown', () => {
  // Simulated on Mainnet: an empty multicall and the creation of a pool leave the ETH in the contract, where anybody can take it.
  const calls = [multicall(), newPool(), fn(PERMIT_TOKEN, ME, [[USDC, 1n, 0n, 0], BAD, 0n], '0x'), fn('permitBatch', ME, [[], BAD, 0n], '0x'), fn(PERMIT_NFT, BAD, 77n, 1n, 5n, '0x'),
    fn('permitForAll', ME, BAD, true, 1n, 5n, '0x'), fn('revokeNonce', 5n), fn('subscribe', 77n, BAD, '0x'), fn('unsubscribe', 77n)];
  for (const input of calls) assert.equal(shown(DPM, asked(input, 10n ** 18n))[0], 'Native Amount: 1 ETH');
  assert.equal(shown(DPM, asked(multicall(), 10n ** 18n)).length, 1);
});
it('the fee of a new pool is shown, or that its hook chooses it', () => {
  const pool = (fee) => c.encode([PK, 'uint160'], [[ZERO, USDC, fee, 10, BAD], 1n << 96n]), fee = (l) => l.find((x) => x.startsWith('Pool Fee'));
  for (const [n, words] of [[3000, '0.3%'], [0, '0%'], [1000000, '100%'], [0x800000, 'Chosen by the pool hook']]) {
    assert.equal(fee(shown(D20, tx('0x13', [pool(n)]))), `Pool Fee: ${words}`); assert.equal(fee(shown(DPM, asked(newPool(n, BAD)))), `Pool Fee: ${words}`);
  }
});

// --- Across deposit (2.1+) ---
const DEPOSITOR = 'Depositor (gets refund, can change recipient and amount)'; // the words of the registry's file for the Across pool
const across = (o = {}) => tx('0x40', [c.encode(['(address,address,address,address,uint256,uint256,uint256,address,uint32,uint32,uint32,bytes,bool)'], [[
  o.depositor ?? ME, o.recipient ?? ME, o.inputToken ?? USDC, o.outputToken ?? USDC_BASE, o.inputAmount ?? 1000n * 10n ** 6n, o.outputAmount ?? 999n * 10n ** 6n,
  o.chain ?? 8453n, o.relayer ?? ZERO, 1795590000, 1795603600, o.relayer ? 1795603600 : 0, o.message ?? '0x', o.useNative ?? false]])], { to: R21 });
it('Across: a deposit shows what arrives, on which chain, to whom, and who its depositor is', () => {
  assert.deepEqual(shown(D21, across()), ['Send: 1000 USDC', 'Output on Destination: 999 USDC', 'Destination Chain: Base', 'Recipient on Destination: You',
    `${DEPOSITOR}: You`, 'Refunded if Not Filled by: 2026-11-25 10:46 UTC', 'Valid Until: 2026-11-25 09:46 UTC']);
});
it('Across: a deposit whose depositor is a stranger says so, though the recipient is the signer', () => {
  // The depositor is refunded if nobody fills the deposit, and until then signs another recipient and another amount
  // for it. Here it is also the only relayer allowed until the deadline. Simulated with across-owner.mjs: Mainnet takes
  // such a deposit, and on Base the pool accepts the stranger's fill of 0 wei, sent to the stranger.
  const l = shown(D21, across({ depositor: BAD, relayer: BAD }));
  assert.ok(l.includes('Recipient on Destination: You') && l.some(isBad(DEPOSITOR)));
  // who relays is not shown: the depositor is the one line that differs from a deposit of the signer's own
  assert.deepEqual(l.filter((x) => !isBad(DEPOSITOR)(x)), flat(render(D21, across(), env)).filter((x) => x !== `${DEPOSITOR}: You`));
});
it('Across: a native deposit is shown as ETH, and the token received is looked up on the other chain', () => {
  const l = shown(D21, across({ useNative: true, inputToken: WETH, outputToken: WETH_UNICHAIN, chain: 130n, inputAmount: 10n ** 18n, outputAmount: 999n * 10n ** 15n }));
  assert.deepEqual(l.slice(0, 3), ['Send: 1 ETH', 'Output on Destination: 0.999 WETH', 'Destination Chain: Unichain']);
  // the same address on a chain where the wallet does not know it
  assert.ok(shown(D21, across({ outputToken: WETH_UNICHAIN })).includes(`Output on Destination: 999000000 (unknown token ${WETH_UNICHAIN})`));
});
it('Across: 0x…01 and 0x…02 are plain addresses, not "you" and "the router"', () => {
  const l = shown(D21, across({ recipient: FLAG_ME, depositor: FLAG_ROUTER }));
  assert.ok(l.includes(`Recipient on Destination: ${FLAG_ME}`) && l.includes(`${DEPOSITOR}: ${FLAG_ROUTER}`));
});
it('Across: another recipient and another depositor are shown', () => {
  const l = shown(D21, across({ recipient: BAD, depositor: BAD }));
  assert.ok(l.some(isBad('Recipient on Destination')) && l.some(isBad(DEPOSITOR)));
});
it('Across: the whole balance of the router, and a message for the recipient', () => {
  const l = shown(D21, across({ inputAmount: WHOLE, message: '0x1234' }));
  assert.ok(l.includes('Send: Entire router balance USDC') && l.includes('Message for Recipient: 0x1234'));
});
it('Across: a deposit that names no output token is refused', () => refused(D21, across({ outputToken: ZERO }), /no case for 0x00/));
it('Across: an unknown chain is shown by its number', () => assert.ok(shown(D21, across({ chain: 424242n })).includes('Destination Chain: chain 424242')));

const v4 = (actions, params, opt) => tx('0x10', [c.encode(['bytes', 'bytes[]'], [actions, params])], opt);
const single20 = (z, hooks = ZERO, hookData = '0x') => c.encode([`(${PK},bool,uint128,uint128,bytes)`], [[[ZERO, USDC, 500, 10, hooks], z, 10n ** 18n, 3900n * 10n ** 6n, hookData]]);
it('v4: the token sent follows the swap direction', () => {
  const end = [c.encode(['address', 'uint256'], [ZERO, 10n ** 18n]), c.encode(['address', 'uint256'], [USDC, 3900n * 10n ** 6n])];
  assert.deepEqual(shown(D20, v4('0x060c0f', [single20(true), ...end])).slice(0, 4), ['Send: 1 ETH', 'Minimum Output: 3900 USDC', 'Maximum to Send: 1 ETH', 'Minimum to Receive: 3900 USDC']);
  assert.deepEqual(shown(D20, v4('0x060c0f', [single20(false), ...end])).slice(0, 2), ['Send: 1000000000000 USDC', 'Minimum Output: 0.0000000039 ETH']);
});
it('v4: a hook and its data are shown', () => {
  for (const k of ['0x06', '0x08']) {
    const l = shown(D20, v4(k, [single20(true, BAD, '0x1234')]));
    assert.ok(l.some(isBad('Pool hook')) && l.includes('Hook data: 0x1234'));
  }
});
it('v4: the output taken to another address is shown', () => {
  assert.deepEqual(shown(D20, v4('0x060e', [single20(true), take(USDC, BAD, 0n)])).slice(2, 4).map((x) => x.toLowerCase()), ['take from pool: all available usdc', `recipient: ${BAD}`]);
});

it('v4: a portion of what the pool owes is shown, and what it is a portion of', () => {
  for (const [d, to] of WITH_V4) {
    const l = shown(d, v4('0x10', [c.encode(['address', 'address', 'uint256'], [ZERO, BAD, 25n])], { to }));
    assert.deepEqual(l.slice(0, 2), ['Fee: 0.25%', 'Fee Taken from: All available ETH']); assert.ok(isBad('Fee Recipient')(l[2]));
  }
});
it('v4: the hooks of every hop are shown', () => {
  const hops = [[DAI, 500, 10, ZERO, '0x'], [USDC, 100, 1, BAD, '0x1234']], many = [`(address,${PATH},uint128,uint128)`];
  for (const k of ['0x07', '0x09']) {
    const l = shown(D20, v4(k, [c.encode(many, [[ZERO, hops, 1n, 1n]])]));
    assert.ok(l.some(isBad('Pool hook')) && l.includes('Hook data: 0x1234'));
  }
});

// --- amounts that stand for something else ---
// The four v4 swaps with an amount of 0, which is not nothing: the contract replaces it with what is open.
const swapsOf = (v21, amount) => {
  const key = [ZERO, USDC, 500, 10, ZERO], hops = [[DAI, 500, 10, ZERO, '0x'], [USDC, 100, 1, ZERO, '0x']], one = v21 ? [0n] : [], many = v21 ? [[]] : [];
  const single = [`(${PK},bool,uint128,uint128${v21 ? ',uint256' : ''},bytes)`], multi = [`(address,${PATH}${v21 ? ',uint256[]' : ''},uint128,uint128)`];
  return [c.encode(single, [[key, true, amount, 5n * 10n ** 6n, ...one, '0x']]), c.encode(single, [[key, false, amount, 10n ** 18n, ...one, '0x']]), c.encode(multi, [[ZERO, hops, ...many, amount, 5n * 10n ** 6n]]),
    c.encode(single, [[key, true, amount, 10n ** 18n, ...one, '0x']]), c.encode(multi, [[ZERO, hops, ...many, amount, 5n * 10n ** 18n]])];
};
it('v4: a swap of amount 0 is a swap of all that is open, and the token is named', () => {
  for (const [d, to] of WITH_V4) {
    const output = d === D23 ? 'Exact Output' : 'Target Output';
    assert.deepEqual(shown(d, v4('0x0606070809', swapsOf(hasPrices(d), 0n), { to })).slice(0, -1), [
      'Send: All from earlier steps in ETH', 'Minimum Output: 5 USDC', 'Send: All from earlier steps in USDC', 'Minimum Output: 1 ETH', 'Send: All from earlier steps in ETH', 'Minimum Output: 5 USDC',
      'Maximum to Send: 1 ETH', `${output}: Everything owed in USDC`, 'Maximum to Send: 5 DAI', `${output}: Everything owed in ETH`]);
  }
});
it('what a swap asks for is "exact" only on the routers that deliver it or fail', () => {
  // Simulated on Mainnet for "1 WETH, at most 3,000 USDC": a v4 pool with little in it gives 0.0000966 WETH for 2,993 USDC on 2.0
  // and 2.1.1, and in v2 a route through a token that keeps 99.9% of each transfer gives 0.003 for 2,888 on every router before 2.3.
  for (const [d, to] of ROUTERS) {
    const more = hasPrices(d) ? ['uint256[]'] : [], none = hasPrices(d) ? [[]] : [];
    const v3Out = c.encode(['address', 'uint256', 'uint256', 'bytes', 'bool', ...more], [FLAG_ME, 10n ** 18n, 4000n * 10n ** 6n, path(WETH, 500, USDC), true, ...none]);
    const v2Out = c.encode(['address', 'uint256', 'uint256', 'address[]', 'bool', ...more], [FLAG_ME, 10n ** 18n, 4000n * 10n ** 6n, [USDC, WETH], true, ...none]);
    assert.deepEqual([shown(d, tx('0x01', [v3Out], { to }))[1], shown(d, tx('0x09', [v2Out], { to }))[1]], ['Exact Output: 1 WETH', d === D23 ? 'Exact Output: 1 WETH' : 'Target Output: 1 WETH']);
  }
});
it('"receive" is only said of the step that can pay nobody but the signer', () => {
  const texts = (x, at = []) => (!x || typeof x !== 'object' ? [] : Object.entries(x).flatMap(([k, v]) => (['label', 'intent', 'message'].includes(k) && typeof v === 'string' ? [[v, at.join(' ')]] : texts(v, [...at, k]))));
  for (const d of [...ROUTERS.map(([x]) => x), DPM]) for (const [text, at] of texts(d.display)) {
    if (/receive/i.test(text)) assert.match(at, / 0x10 .* cases 0x0f /, `"${text}" at ${at}`); // V4_SWAP, TAKE_ALL
  }
});
it('v2: a swap of amount 0 spends what the pair was sent before', () => {
  const swap = (n, byUser) => c.encode(['address', 'uint256', 'uint256', 'address[]', 'bool'], [FLAG_ME, n, 10n ** 6n, [DAI, USDC], byUser]);
  assert.deepEqual(shown(D20, tx('0x08', [swap(0n, true)])).slice(0, 2), ['Send: All from earlier steps in DAI', 'Minimum Output: 1 USDC']);
  assert.equal(shown(D20, tx('0x08', [swap(WHOLE, false)]))[0], 'Send: Entire router balance DAI');
});
it('v4: a debt the signer pays is shown, though its amount is only known when the call runs', () => {
  // Simulated on Mainnet: the stranger receives 1,000 USDC and the signer pays them, with no swap at all.
  assert.deepEqual(shown(D20, v4('0x0e0b', [take(USDC, BAD, 1000n * 10n ** 6n), settle(USDC, 0n, true)])).slice(0, 3).map((x) => x.toLowerCase()), [
    'take from pool: 1000 usdc', `recipient: ${BAD}`, 'pay pool: everything owed in usdc']);
});
it('2^255 is the entire router balance only if the router pays: for the signer it is no limit', () => {
  // Simulated on Mainnet: with the router holding 40,000 of the token, the signer pays 40,000 and the router keeps its own.
  for (const [d, to] of ROUTERS) for (const [byUser, text] of [[true, 'Send: Unlimited DAI'], [false, 'Send: Entire router balance DAI']]) {
    const l = shown(d, tx('0x00', [v3(path(DAI, 500, USDC), { amount: WHOLE, byUser, v21: hasPrices(d) })], { to }));
    assert.equal(l[0], text); assert.equal(l.includes('Paid by you: false'), !byUser);
  }
  for (const [d, to] of WITH_V4) for (const [byUser, text] of [[true, 'Pay Pool: Unlimited USDC'], [false, 'Pay Pool: Entire router balance USDC']]) {
    const l = shown(d, v4('0x0b0e', [settle(USDC, WHOLE, byUser), take(USDC, BAD, 0n)], { to }));
    assert.equal(l[0], text); assert.equal(l.includes('Paid by you: false'), !byUser);
  }
});
it('a maximum that limits nothing is not shown as a number', () => {
  const max = c.encode(['address', 'uint256'], [USDC, NO_LIMIT]), swap = c.encode([`(${PK},bool,uint128,uint128,bytes)`], [[[ZERO, USDC, 500, 10, ZERO], true, 10n ** 6n, MAX128, '0x']]);
  assert.deepEqual(shown(D20, v4('0x080c', [swap, max])).slice(0, 3), ['Maximum to Send: Unlimited ETH', 'Target Output: 1 USDC', 'Maximum to Send: Unlimited USDC']);
  const out = c.encode(['address', 'uint256', 'uint256', 'bytes', 'bool'], [FLAG_ME, 10n ** 18n, NO_LIMIT, path(WETH, 500, USDC), true]);
  assert.equal(shown(D20, tx('0x01', [out]))[0], 'Maximum to Send: Unlimited USDC');
  const v2 = c.encode(['address', 'uint256', 'uint256', 'address[]', 'bool'], [FLAG_ME, 10n ** 18n, NO_LIMIT, [USDC, WETH], true]);
  assert.equal(shown(D20, tx('0x09', [v2]))[0], 'Maximum to Send: Unlimited USDC');
  const hops = c.encode([`(address,${PATH},uint128,uint128)`], [[USDC, [[ZERO, 500, 10, ZERO, '0x']], 10n ** 6n, MAX128]]);
  assert.equal(shown(D20, v4('0x09', [hops]))[0], 'Maximum to Send: Unlimited ETH');
  const position = c.encode([KEY, 'int24', 'int24', 'uint256', 'uint128', 'uint128', 'address', 'bytes'], [[ZERO, USDC, 500, 10, ZERO], -10, 10, 1n, MAX128, MAX128, ME, '0x']);
  assert.deepEqual(shown(DPM, direct('0x02', [position])).slice(0, 2), ['Maximum to Send: Unlimited ETH', 'Maximum to Send: Unlimited USDC']);
});

// --- steps that may fail ---
// Simulated on Mainnet: in the three calls below the last step fails, the transaction succeeds, and the signer has paid
// 1,000 USDC while the WETH stays in the router, where anybody can take it.
const toRouter = v3(path(USDC, 500, WETH), { recipient: FLAG_ROUTER, amount: 1000n * 10n ** 6n, min: 0n });
const sweepAll = c.encode(['address', 'address', 'uint256'], [WETH, FLAG_ME, 10n ** 18n]), subPlan = c.encode(['bytes', 'bytes[]'], ['0x04', [sweepAll]]);
it('a minimum inside a sub-plan that may fail comes with a warning', () => {
  const l = shown(D20, tx('0x00a1', [toRouter, subPlan]));
  assert.equal(l[l.indexOf('Collect All, at Least: 1 WETH') - 1], MAY_FAIL);
  assert.ok(!shown(D20, tx('0x0021', [toRouter, subPlan])).includes(MAY_FAIL));
});
it('a balance check that may fail comes with a warning', () => {
  const check = c.encode(['address', 'address', 'uint256'], [ME, WETH, 10n ** 18n]);
  const l = shown(D20, tx('0x008e', [toRouter, check]));
  assert.equal(l[l.indexOf('Require Balance of: 1 WETH') - 1], MAY_FAIL);
});
it('inside a sub-plan, a step that may fail is shown too', () => {
  const l = shown(D20, tx('0x0021', [toRouter, c.encode(['bytes', 'bytes[]'], ['0xa1', [subPlan]])]));
  assert.equal(l[l.indexOf('Collect All, at Least: 1 WETH') - 1], MAY_FAIL);
});
it('v4: an action without a label is refused', () => refused(D20, v4('0x0614', [single20(true), '0x']), /no case for 0x14/));

// The same multi-hop swap, encoded for 2.1 and read with the tuple of 2.0: no error, wrong amounts.
it('v4: a 2.1 multi-hop swap read with the 2.0 tuple', () => {
  const swap = c.encode([`(address,${PATH},uint256[],uint128,uint128)`], [[ZERO, [[DAI, 500, 10, ZERO, '0x'], [USDC, 100, 1, ZERO, '0x']], [], 10n ** 18n, 3900n * 10n ** 6n]]);
  const t = v4('0x07', [swap], { to: R21 });
  assert.deepEqual(shown(D21, t).slice(0, 2), ['Send: 1 ETH', 'Minimum Output: 3900 USDC']);
  const wrong = shown(D20, { ...t, to: R20 }).slice(0, 2); // the same bytes, as the 2.0 router's descriptor reads them
  assert.notDeepEqual(wrong, ['Send: 1 ETH', 'Minimum Output: 3900 USDC']);
  console.log('      read with the wrong tuple:', wrong.join(' | '));
});

it('a sub-plan is read like the plan itself, and hides nothing', () => {
  const sub = c.encode(['bytes', 'bytes[]'], ['0x00', [v3(path(DAI, 500, USDC), { recipient: BAD })]]);
  const l = shown(D20, tx('0x21', [sub]));
  assert.ok(l.includes('Send: 1000 DAI') && l.some(isBad('Recipient')));
  // allowed to revert: Uniswap's own SDK sets that flag on sub-plans, and on nothing else
  assert.deepEqual(shown(D20, tx('0xa1', [sub])), [MAY_FAIL, ...l]);
});
it('inside a sub-plan, 0x…01 is still the signer', () => {
  // The router calls itself and keeps its lock, so the sender it maps 0x…01 to does not change.
  for (const [d, to] of ROUTERS.slice(1)) {
    const sub = c.encode(['bytes', 'bytes[]'], ['0x00', [v3(path(DAI, 500, USDC), { v21: hasPrices(d) })]]);
    assert.ok(shown(d, tx('0x21', [sub], { to })).includes('Recipient: You'));
  }
});
test('a sub-plan is one step, a call to the router itself', () => {
  const [step] = render(D20, tx('0x21', [subPlan]), env).fields;
  assert.deepEqual([step.group, step.label, step.steps[0].label], ['Step', 'Uniswap trade', 'Collect']);
});
test('a call inside a call has the ETH that its field gives, and to give none is not to give 0', () => {
  // Without an amount `@.value` has no value there, and it is the first thing that both descriptors read.
  for (const [command, input] of [['0x21', subPlan], ['0x14', liquidity('0x', [])]]) {
    const lines = (amount) => {
      const d = structuredClone(D20), { params } = d.display.definitions.step.switch.cases[command];
      delete params.amount; Object.assign(params, amount);
      return flat(render(d, tx(command, [input]), env));
    };
    assert.deepEqual(lines({ amount: 0 }), flat(render(D20, tx(command, [input]), env)));
    assert.deepEqual(lines({ amount: 5 }).filter((x) => !lines({ amount: 0 }).includes(x)), ['Native Amount: 0.000000000000000005 ETH']);
    assert.throws(() => lines({}), (e) => e instanceof Refused && /path @\.value/.test(e.message));
  }
  // a multicall is a delegatecall: it keeps the ETH of the call around it, and an amount would mean nothing
  const inside = (x) => (!x || typeof x !== 'object' ? [] : [...(x.format === 'calldata' ? [x.params] : []), ...Object.values(x).flatMap(inside)]);
  for (const [d, name] of [...VERSIONS, [DPM, 'positions']]) for (const p of inside(d.display)) assert.equal('amount' in p, p.operation !== 'DELEGATECALL', name);
});
it('sub-plans nested too deep are refused', () => {
  let sub = c.encode(['bytes', 'bytes[]'], ['0x00', [v3(path(DAI, 500, USDC))]]);
  for (let i = 0; i < 5; i++) sub = c.encode(['bytes', 'bytes[]'], ['0x21', [sub]]);
  refused(D20, tx('0x21', [sub]), /nested too deep/, false); // a limit of this reader, not of the draft: not a case
});
it('a batch permit shows each token with its amount and its end, then the spender', () => {
  const p = c.encode(['((address,uint160,uint48,uint48)[],address,uint256)', 'bytes'], [[[[USDC, MAX160, MAX48, 0], [DAI, 5n * 10n ** 18n, 1795600000, 0], [WETH, 1n, 0, 0]], BAD, 0], '0x']);
  const l = shown(D20, tx('0x03', [p]));
  assert.deepEqual(l.slice(0, 6), ['Allow Spending: Unlimited USDC', 'Approval Expires: Never', 'Allow Spending: 5 DAI', 'Approval Expires: 2026-11-25 09:46 UTC',
    'Allow Spending: 0.000000000000000001 WETH', 'Approval Expires: After this block']);
  assert.ok(isBad('Spender')(l[6]));
});
it('a batch transfer shows each amount with its own recipient', () => {
  for (const [d, to] of [[D20, R20], [D23, R23]]) {
    const l = shown(d, tx('0x0d', [moveBatch([BAD, 7n * 10n ** 6n, USDC], [ME, 10n ** 18n, DAI])], { to }));
    assert.deepEqual([l[0], l[2], l[3]], ['Send: 7 USDC', 'Send: 1 DAI', 'Recipient: You']); assert.ok(isBad('Recipient')(l[1]));
  }
});
it('the tokens of a new pool are shown, the native currency by its name', () => {
  const pool = c.encode([PK, 'uint160'], [[ZERO, USDC, 500, 10, BAD], 1n << 96n]);
  const l = shown(D20, tx('0x13', [pool]));
  assert.deepEqual([...l.slice(0, 3), l[4]], ['Token: Native currency', 'Token: USDC', 'Pool Fee: 0.05%', PRICE]); assert.ok(isBad('Pool hook')(l[3]));
});
it('2.1: a signed route shows the same plan', () => {
  const v = v3(path(DAI, 500, USDC), { recipient: BAD, v21: true });
  const input = '0x' + 'XXXXXXXX' + strip(c.encode(['bytes', 'bytes[]', 'bytes32', 'bytes32', 'bool', 'bytes32', 'bytes', 'uint256'], ['0x00', [v], '0x' + '11'.repeat(32), '0x' + '22'.repeat(32), true, '0x' + '33'.repeat(32), '0x' + '44'.repeat(65), 1795600000n]));
  const sel = id('executeSigned(bytes,bytes[],bytes32,bytes32,bool,bytes32,bytes,uint256)').slice(2, 10);
  const l = shown(D21, { from: ME, to: R21, value: 0n, input: input.replace('XXXXXXXX', sel) });
  assert.ok(l.includes('Send: 1000 DAI') && l.some(isBad('Recipient')) && l.at(-1).startsWith('Valid Until'));
  refused(D20, { from: ME, to: R20, value: 0n, input: input.replace('XXXXXXXX', sel) }, /unknown selector/);
});

// --- router 2.3 ---
const ON_CHAIN = 'Any amount read on chain, in', PRICES = 'uint256[]';
it('2.3: an amount of type(uint128).max is one that a contract gives while the call runs', () => {
  const resolve = c.encode(['address', 'bytes'], [BAD, '0x1234']), wrap = (to) => c.encode(['address', 'uint256'], [to, MAX128]);
  const plan = [
    ['15', resolve], ['00', v3(path(DAI, 500, USDC), { amount: MAX128, v21: true })],
    ['01', c.encode(['address', 'uint256', 'uint256', 'bytes', 'bool', PRICES], [FLAG_ME, MAX128, 10n ** 9n, path(WETH, 500, USDC), true, []])],
    ['02', c.encode(['address', 'address', 'uint160'], [USDC, FLAG_ROUTER, MAX128])], ['05', c.encode(['address', 'address', 'uint256'], [USDC, ME, MAX128])],
    ['08', c.encode(['address', 'uint256', 'uint256', 'address[]', 'bool', PRICES], [FLAG_ME, MAX128, 1n, [DAI, USDC], true, []])],
    ['09', c.encode(['address', 'uint256', 'uint256', 'address[]', 'bool', PRICES], [FLAG_ME, MAX128, 10n ** 9n, [USDC, DAI], true, []])],
    ['0b', wrap(FLAG_ROUTER)], ['0d', moveBatch([FLAG_ROUTER, MAX128, USDC])], ['0f', wrap(FLAG_ME)]];
  const l = shown(D23, tx('0x' + plan.map(([k]) => k).join(''), plan.map(([, i]) => i), { to: R23 }));
  assert.ok(isBad('Amount Set by')(l[0])); assert.equal(l[1], 'Resolver data: 0x1234');
  assert.deepEqual(l.filter((x) => x.includes(ON_CHAIN)), [`Send: ${ON_CHAIN} DAI`, `Exact Output: ${ON_CHAIN} WETH`, `Send: ${ON_CHAIN} USDC`, `Send: ${ON_CHAIN} USDC`,
    `Send: ${ON_CHAIN} DAI`, `Exact Output: ${ON_CHAIN} DAI`, `Wrap: ${ON_CHAIN} ETH`, `Send: ${ON_CHAIN} USDC`, `Unwrap: ${ON_CHAIN} ETH`]);
  // in v4, the four swaps, what is paid and what is taken; in the Across deposit, what is sent
  assert.deepEqual(shown(D23, v4('0x06060708090b0b0e', [...swapsOf(true, MAX128), settle(USDC, MAX128, true), settle(USDC, MAX128, false), take(USDC, ME, MAX128)], { to: R23 })).filter((x) => x.includes(ON_CHAIN)), [
    `Send: ${ON_CHAIN} ETH`, `Send: ${ON_CHAIN} USDC`, `Send: ${ON_CHAIN} ETH`, `Exact Output: ${ON_CHAIN} USDC`, `Exact Output: ${ON_CHAIN} ETH`,
    `Pay Pool: ${ON_CHAIN} USDC`, `Pay Pool: ${ON_CHAIN} USDC`, `Take from Pool: ${ON_CHAIN} USDC`]);
  const deposit = across({ inputAmount: MAX128 }), native = across({ inputAmount: MAX128, useNative: true, inputToken: WETH });
  assert.deepEqual([deposit, native].map((t) => shown(D23, { ...t, to: R23 })[0]), [`Send: ${ON_CHAIN} USDC`, `Send: ${ON_CHAIN} ETH`]);
});
it('2.3: a minimum of type(uint128).max is a minimum, and before 2.3 so is every other amount', () => {
  assert.equal(shown(D23, tx('0x00', [v3(path(DAI, 500, USDC), { min: MAX128, v21: true })], { to: R23 }))[1], 'Minimum Output: 340282366920938463463374607431768.211455 USDC');
  assert.equal(shown(D21, tx('0x00', [v3(path(DAI, 500, USDC), { amount: MAX128, v21: true })], { to: R21 }))[0], 'Send: 340282366920938463463.374607431768211455 DAI');
  assert.equal(shown(D21, v4('0x0b', [settle(USDC, MAX128, true)], { to: R21 }))[0], 'Pay Pool: 340282366920938463463374607431768.211455 USDC');
});
it('2.3: 0 and 2^255 keep their meaning', () => {
  assert.deepEqual(shown(D23, v4('0x0b0b0e', [settle(USDC, 0n, true), settle(USDC, WHOLE, true), take(USDC, ME, 0n)], { to: R23 })).slice(0, 4), [
    'Pay Pool: Everything owed in USDC', 'Pay Pool: Unlimited USDC', 'Take from Pool: All available USDC', 'Recipient: You']);
  assert.equal(shown(D23, tx('0x05', [c.encode(['address', 'address', 'uint256'], [USDC, ME, WHOLE])], { to: R23 }))[0], 'Send: Entire router balance USDC');
});
it('2.3: an exact amount unwrapped for another address is shown', () => {
  const l = shown(D23, tx('0x0f', [c.encode(['address', 'uint256'], [BAD, 10n ** 18n])], { to: R23 }));
  assert.equal(l[0], 'Unwrap: 1 ETH'); assert.ok(isBad('Recipient')(l[1]));
});
it('2.3: a fee update names the pool, and nothing else', () => {
  assert.ok(shown(D23, tx('0x16', [c.encode([PK], [[ZERO, USDC, 500, 10, BAD]])], { to: R23 })).some(isBad('Pool hook')));
  const key = c.encode([PK], [[ZERO, USDC, 500, 10, ZERO]]);
  const l = shown(D23, tx('0x1617', [key, c.encode(['address'], [BAD])], { to: R23 }));
  assert.deepEqual(l.slice(0, 2), ['Token: Native currency', 'Token: USDC']); assert.ok(isBad('Pool')(l[2])); assert.equal(l.length, 4);
});
it('2.3: a nested execution is refused: it is for a contract, not for a person', () => {
  const nested = new Interface(['function executeNested(bytes,bytes[],uint256)', 'function executeNested(bytes,bytes[])']);
  for (const [f, more] of [['executeNested(bytes,bytes[],uint256)', [1795600000n]], ['executeNested(bytes,bytes[])', []]]) {
    refused(D23, { from: ME, to: R23, value: 0n, input: nested.encodeFunctionData(f, ['0x00', [v3(path(DAI, 500, USDC), { v21: true })], ...more]) }, /unknown selector/);
  }
});

// --- other chains: one file for all of them ---
// These calls are not kept as cases: those are all of Mainnet.
const forwarded = (chainId, command, router) => {
  const asked = [], { to } = router;
  const call = '0xac9650d8' + strip(c.encode(['bytes[]'], [[]])); // multicall([])
  try { render(router.file, { ...tx(command, [call], { to }), chainId }, { ...env, descriptor: (a) => { asked.push(a); return undefined; } }); } catch (e) { if (!(e instanceof Refused)) throw e; }
  return asked;
};
test('a forwarded call is read with the position manager of its chain', () => {
  let n = 0;
  for (const file of [D20, D21, D23]) for (const { chainId, address } of file.context.contract.deployments) {
    const v3 = chainId === 1868 && file === D20 ? '0x8702463e73f74d0b6765abceb314ef07acb92650' : DEPLOYED[chainId].v3PositionManager.toLowerCase();
    const v4 = DEPLOYED[chainId].v4PositionManager.toLowerCase(), router = { file, to: address.toLowerCase() };
    assert.deepEqual(['0x11', '0x12', '0x14'].map((k) => forwarded(chainId, k, router)), [[v3], [v3], [v4]]);
    n++;
  }
  assert.equal(n, [D20, D21, D23].reduce((k, d) => k + d.context.contract.deployments.length, 0));
});
test('a wallet finds one descriptor for each contract, and the v4 position manager on every chain', () => {
  for (const d of [...ROUTERS.map(([x]) => x), DPM]) for (const x of d.context.contract.deployments) assert.equal(find(x.chainId, x.address).context.$id, d.context.$id);
  for (const [id, chain] of Object.entries(DEPLOYED)) assert.equal(find(id, chain.v4PositionManager).context.$id, DPM.context.$id);
  // the same address can hold another version on another chain, or another contract
  const at = (id, a) => find(id, a)?.context.$id ?? 'nothing';
  assert.deepEqual([at(137, '0x643770E279d5D0733F21d6DC03A8efbABf3255B4'), at(56, '0xDc264714F68d84CF29BC605589405E78bDBE7C9f'), at(8453, '0xDc264714F68d84CF29BC605589405E78bDBE7C9f')],
    ['Uniswap Universal Router 1.2', 'Uniswap Universal Router 2.1', 'nothing']);
  assert.throws(() => byContract([D20, D21, D20]), /two descriptors for 1:0x66a9893cc07d91d95644aedd05d03f95e1dba8af/);
});
test('a call that the router forwards is on the same chain as the call of the router', () => {
  const called = { display: { formats: { 'multicall(bytes[] data)': { intent: 'Called', fields: [{ path: '@.chainId', label: 'Network', format: 'chainId' }] } } } };
  const lines = (chainId) => flat(render(D20, { ...tx('0x12', ['0xac9650d8' + strip(c.encode(['bytes[]'], [[]]))]), ...chainId }, { ...env, descriptor: () => called }));
  assert.equal(lines({ chainId: 8453 })[0], 'Network: Base');
  assert.equal(lines({})[0], 'Network: chain 1');
});
test('the 2.0 router of Soneium has no v3: a call to its position manager is refused', () => {
  const t = { ...tx('0x12', ['0xac9650d8'], { to: '0x4cded7edf52c8aa5259a54ec6a3ce7c6d2a455df' }), chainId: 1868 };
  assert.throws(() => render(D20, t, { ...env, descriptor: (a) => find(1868, a) }), /no descriptor for the contract called, 0x8702463e/);
});
test('a file without a value for the chain is not used at all', () => {
  const swap = tx('0x00', [v3(path(DAI, 500, USDC))]);
  assert.equal(render(D20, { ...swap, chainId: 10 }, env).fields.length, 2);
  assert.throws(() => render(D20, { ...swap, chainId: 5 }, env), /no value for chain 5 in \$\.metadata\.maps\.v3PositionManager/);
});
test('a field keeps what it says itself over the definition it names', () => {
  const shared = { label: 'Amount', format: 'tokenAmount', params: { token: DAI, message: 'All' } };
  const file = (field, definitions = { amount: shared }) => ({ metadata: {}, display: { definitions, formats: { 'f(uint256 a)': { intent: 'F', fields: [field] } } } });
  const [x] = expand(file({ path: '#.a', $ref: '$.display.definitions.amount', label: 'Sent', params: { message: 'Everything' } }), 1).display.formats['f(uint256 a)'].fields;
  assert.deepEqual(x, { label: 'Sent', format: 'tokenAmount', params: { token: DAI, message: 'Everything' }, path: '#.a' });
  assert.throws(() => expand(file({ path: '#.a', $ref: '$.display.definitions.other' }), 1), /no definition/);
  const loop = { again: { switch: { expression: { path: '#.a' }, cases: { '0x00': { '(uint256 b)': { fields: [{ path: '~.b', $ref: '$.display.definitions.again' }] } } } } } };
  assert.throws(() => expand(file({ path: '#.a', $ref: '$.display.definitions.again' }, loop), 1), /contains itself/);
});

// --- what the reader does with other files ---
test('a parameter can name a constant of the file', () => {
  const calls = new Interface(['function unwrapWETH9(uint256,address)']); // the registry's file for the v3 position manager
  assert.deepEqual(flat(render(CALLED[V3_POSITIONS], { from: ME, to: V3_POSITIONS, value: 0n, input: calls.encodeFunctionData('unwrapWETH9', [10n ** 18n, ME]) }, env)), ['Minimum to Unwrap: 1 WETH', 'Recipient: You']);
});
test('a value that an enum does not name is shown, and said to be unknown', () => {
  const calls = new Interface(['function f(uint8)']), params = { $ref: '$.metadata.enums.modes' };
  const file = { metadata: { enums: { modes: { 1: 'Stable' } } }, display: { formats: { 'f(uint8 mode)': { intent: 'F', fields: [{ path: '#.mode', label: 'Mode', format: 'enum', params }] } } } };
  const line = (mode) => flat(render(file, { from: ME, to: BAD, value: 0n, input: calls.encodeFunctionData('f', [mode]) }, env))[0];
  assert.deepEqual([line(1), line(2)], ['Mode: Stable', 'Mode: 2 (meaning unknown)']);
});
test('a format or an entry that the reader does not know is refused, not left out', () => {
  const calls = new Interface(['function f(bytes)']), file = (field) => ({ metadata: {}, display: { formats: { 'f(bytes data)': { intent: 'F', fields: [{ path: '#.data', ...field }] } } } });
  const lines = (field) => flat(render(file(field), { from: ME, to: BAD, value: 0n, input: calls.encodeFunctionData('f', [BAD]) }, env));
  const packed = (entry) => ({ format: 'customEncoding', params: { type: 'object', entries: [{ name: 'to', schema: { type: 'packed_address', length: 20 }, ...entry }] } });
  assert.deepEqual([lines({ label: 'Data' }), lines({ label: 'Data', format: 'raw' }), lines(packed({ visible: 'never' }))], [[`Data: ${BAD}`], [`Data: ${BAD}`], []]);
  assert.throws(() => lines({ label: 'Data', format: 'tokenTicker' }), /format tokenTicker/);
  for (const entry of [{ label: 'To', format: 'addressName' }, { format: 'raw' }, { visible: { mustMatch: [ME] } }, { visible: 'always' }]) assert.throws(() => lines(packed(entry)), /an entry that shows itself/);
});

// --- the tests of the registry ---
test('a display for the registry: steps in one list, a call inside the call on its own, and the names that the test gives', () => {
  const sub = c.encode(['bytes', 'bytes[]'], ['0x0004', [v3(path(DAI, 500, USDC)), c.encode(['address', 'address', 'uint256'], [WETH, S_OWNER, 10n ** 18n])]]);
  const plan = tx('0x0b21', [c.encode(['address', 'uint256'], [FLAG_ROUTER, 10n ** 18n]), sub], { value: 10n ** 18n }), line = (label, value) => ({ label, value });
  assert.deepEqual(display(render(D20, plan, provider(1, { tokens: TOKENS, addressNames: { [S_OWNER]: 'Savings', [R20]: 'Universal Router' } }))), {
    intent: 'Uniswap trade', owner: 'Uniswap Labs', fields: [
      line('Native Amount', '1 ETH'), line('Wrap', '1 ETH'), line('Recipient', 'Uniswap router'),
      line('Step', { intent: 'Uniswap trade', owner: 'Uniswap Labs', fields: [
        line('Send', '1000 DAI'), line('Minimum Output', '990 USDC'), line('Recipient', 'Sender'), line('Collect All, at Least', '1 WETH'), line('Recipient', 'Savings')] }),
      line('Valid Until', '2026-11-25 09:46:40Z')],
  });
});

// --- the rules of the draft that its JSON schema does not check ---
test('the descriptors follow the rules that the schema cannot check', () => {
  for (const [d, name] of [...VERSIONS, [DPM, 'positions']]) assert.deepEqual(problems(d), [], name);
});
test('a descriptor that breaks one of these rules is found', () => {
  const change = (d, from, to) => { const s = JSON.stringify(d); assert.ok(s.includes(from), from); return problems(JSON.parse(s.replaceAll(from, to))); };
  assert.match(change(D20, '"#.commands.[]"', '"#.commands.[$index]"')[0], /\$index is used/);
  assert.match(change(D20, '"name":"fee","visible":"never"', '"name":"fee"')[0], /fee is neither shown nor hidden/);
  assert.match(change(DPM, '"path":"~.params.[]"', '"path":"~.params"')[0], /~\.actions\.\[\] is read outside a list/);
  assert.match(change(D20, '"0x01":{"(address recipient', '"0x0000":{"(address recipient')[0], /two keys match the same value/);
  assert.match(change(D20, '{"path":"~.transfers.[]","fields"', '{"iteration":"bundled","fields"')[0], /a bundle inside a bundle/);
  // the entry `first` gets a field that shows it, and keeps its own `visible`
  const twice = JSON.parse(JSON.stringify(D20));
  Object.values(twice.display.definitions.step.switch.cases['0x00'])[0].fields.push({ path: '~.path.first', label: 'Token' });
  assert.match(problems(twice)[0], /path\.first is shown by a field, and carries its own display/);
  const missing = JSON.parse(JSON.stringify(D20));
  delete missing.metadata.maps.v4PositionManager.values[8453];
  assert.deepEqual(problems(missing), ['$.metadata.maps.v4PositionManager has no value for chain 8453']);
});

// Each run rewrites cases/built-to-mislead.json; cases.mjs replays it, and CI checks it is the committed one.
after(() => {
  const numbered = kept.map((k, i, all) => {
    const nth = all.slice(0, i).filter((x) => x.name === k.name).length + 1;
    const many = all.filter((x) => x.name === k.name).length > 1;
    return { ...k, name: many ? `${k.name} (${nth})` : k.name };
  });
  fs.mkdirSync('cases', { recursive: true });
  fs.writeFileSync('cases/built-to-mislead.json', JSON.stringify({
    about: 'Universal Router calls built to mislead a reader, with what a careful wallet shows, or the fact that it refuses. See cases/README.md.',
    environment: {
      chainId: 1, sender: ME, native: env.native, tokens: TOKENS, tokensOnOtherChains: ELSEWHERE, chainNames: CHAINS,
      descriptorsOfCalledContracts: { [V3_POSITIONS]: V3_POSITIONS_FILE, [V4_POSITIONS]: V4_POSITIONS_FILE },
      routers: { '1.0': R10, '1.2': R12, '2.0': R20, '2.1': R21, '2.3': R23 },
    },
    cases: numbered,
  }, null, 1) + '\n');
});
