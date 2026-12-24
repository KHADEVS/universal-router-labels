import fs from 'node:fs';
import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { AbiCoder, Interface, id } from 'ethers';
import { render, Refused } from './reader.mjs';
import { problems } from './rules.mjs';

const c = AbiCoder.defaultAbiCoder();
const load = (v) => JSON.parse(fs.readFileSync(`descriptors/universal-router-${v}.json`));
const D10 = load('1.0'), D12 = load('1.2'), D20 = load('2.0'), D21 = load('2.1');
const R10 = '0xef1c6e67703c7bd7107eed8303fbe6ec2554bf6b', R12 = '0x3fc91a3afd70395cd496c647d5a6cc9d4b2b7fad';
const R20 = '0x66a9893cc07d91d95644aedd05d03f95e1dba8af', R21 = '0x23617e59a5925b2a4bf75d73ff6711cd0b29de85';
const ME = '0x1111111111111111111111111111111111111111', BAD = '0xbad0000000000000000000000000000000000bad';
const FLAG_ME = '0x0000000000000000000000000000000000000001', ZERO = '0x' + '0'.repeat(40);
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
const rows = (f) => (f.steps ? f.steps.flatMap(rows) : [f]);
const flat = (r) => r.fields.flatMap(rows).map((f) => `${f.label}: ${f.value}`);
// Every check made against one of the router descriptors is also kept as data, for readers in other languages.
const kept = [];
let current = '';
const it = (name, fn) => test(name, () => { current = name; return fn(); });
const VERSIONS = new Map([[D10, '1.0'], [D12, '1.2'], [D20, '2.0'], [D21, '2.1']]);
const keep = (d, t, outcome) => {
  const router = VERSIONS.get(d) ?? null; // a descriptor altered for a test is not a case
  if (router) kept.push({ name: current, router, tx: { from: t.from, to: t.to, value: '0x' + BigInt(t.value).toString(16), input: t.input }, ...outcome });
};
const shown = (d, t) => { const lines = flat(render(d, t, env)); keep(d, t, { display: lines }); return lines; };
const refused = (d, t, why) => {
  assert.throws(() => render(d, t, env), (e) => e instanceof Refused && why.test(e.message));
  keep(d, t, { refused: true });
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
it('exact output paths are read in reverse', () => {
  const x = c.encode(['address', 'uint256', 'uint256', 'bytes', 'bool'], [FLAG_ME, 10n ** 18n, 4000n * 10n ** 6n, path(WETH, 500, USDC), true]);
  assert.deepEqual(shown(D20, tx('0x01', [x])).slice(0, 2), ['Maximum to Send: 4000 USDC', 'Receive: 1 WETH']);
});
it('the output sent to another address is shown', () => {
  assert.ok(shown(D20, tx('0x00', [v3(path(DAI, 500, USDC), { recipient: BAD })])).some(isBad('Recipient')));
});
it('a portion taken after the swap is shown', () => {
  const fee = c.encode(['address', 'address', 'uint256'], [USDC, BAD, 9900n]);
  const l = shown(D20, tx('0x0006', [v3(path(DAI, 500, USDC)), fee]));
  assert.ok(l.includes('Fee: 99%') && l.some(isBad('Fee Recipient')));
});
it('a permit inside the plan shows the spender and the amount', () => {
  const p = c.encode(['((address,uint160,uint48,uint48),address,uint256)', 'bytes'], [[[USDC, (1n << 160n) - 1n, (1n << 48n) - 1n, 0], BAD, 0], '0x']);
  const l = shown(D20, tx('0x0a', [p]));
  assert.ok(l.includes('Allow Spending: Unlimited USDC') && l.some(isBad('Spender')));
});
it('the revert-allowed flag is shown, and hides nothing', () => {
  const swap = [v3(path(DAI, 500, USDC))];
  assert.deepEqual(shown(D20, tx('0x80', swap)), [MAY_FAIL, ...shown(D20, tx('0x00', swap))]);
});
it('more commands than inputs is refused', () => {
  refused(D20, tx('0x0004', [v3(path(DAI, 500, USDC))]), /#\.inputs\.\[\] has 1 elements, 2 expected/);
  refused(D20, tx('0x00', []), /0 elements, 1 expected/); // nothing to show, and still no match
});
it('more inputs than commands is refused', () => refused(D20, tx('0x00', [v3(path(DAI, 500, USDC)), '0x']), /2 elements, 1 expected/));
it('commands without a label are refused', () => {
  for (const k of ['0x0f', '0x15', '0x20', '0x22', '0x3f']) refused(D20, tx(k, ['0x']), /no case/);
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
  assert.deepEqual(shown(D10, tx('0x21', [exactOut], { to: R10 })).slice(0, 3), ['Allowed to Fail: No', 'Maximum to Send: 4000 USDC', 'Receive: 1 WETH']);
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
it('a sweep minimum with bits above 160 is refused, except on the router that checks them', () => {
  // From 1.2 on the router keeps the low 160 bits of the word: it would check a minimum of 1 unit, not this one.
  const s = c.encode(['address', 'address', 'uint256'], [USDC, FLAG_ME, (1n << 255n) | 1n]);
  for (const [d, to] of [[D12, R12], [D20, R20], [D21, R21]]) refused(d, tx('0x04', [s], { to }), /uint160 with higher bits set/);
  // The first router decodes the whole word, and that is the floor it checks.
  assert.deepEqual(shown(D10, tx('0x04', [s], { to: R10 })).slice(0, 2), [
    'Collect at Least: 57896044618658097711785492504343953926634992332820282019728792003956564.819969 USDC', 'Recipient: You']);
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
const SIG = ['0x' + '11'.repeat(32), '0x' + '22'.repeat(32)], MAX128 = (1n << 128n) - 1n;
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
const settle = (token, n, byUser) => c.encode(['address', 'uint256', 'bool'], [token, n, byUser]), take = (token, to, n) => c.encode(['address', 'address', 'uint256'], [token, to, n]);
it('v4 position: creating a position through the router shows the amounts, the range and the owner', () => {
  assert.deepEqual(shown(D20, tx('0x14', [liquidity('0x020d', [mint(ME, [WETH, USDC, 500, 10, ZERO]), pair(WETH, USDC)])])), [
    'Maximum to Send: 1 WETH', 'Maximum to Send: 3900 USDC', 'Liquidity: 1000000000000', 'Lower Tick: -887220', 'Upper Tick: 887220', 'Position Owner: You',
    'Token: WETH', 'Token: USDC', 'Valid Until: 2026-11-25 09:46 UTC', 'Valid Until: 2026-11-25 09:46 UTC']);
});
it('v4 position: an amount in the native currency is shown, but the format cannot name it alone', () => {
  const l = shown(D20, tx('0x14', [liquidity('0x020d', [mint(ME), pair(ZERO, USDC)])]));
  assert.ok(l.includes('Maximum to Send: 1 ETH') && l.includes(`Token: (unknown token ${ZERO})`));
});
it('v4 position: through the router, the owner 0x…01 is the router, not the signer', () => {
  assert.ok(shown(D20, tx('0x14', [liquidity('0x02', [mint(FLAG_ME)])])).includes('Position Owner: Uniswap router'));
});
it('v4 position: another owner, and what is left sent elsewhere, are shown', () => {
  const l = shown(D20, tx('0x14', [liquidity('0x0214', [mint(BAD), pair(USDC, BAD)])]));
  assert.ok(l.some(isBad('Position Owner')) && l.includes('Collect All: USDC') && l.some(isBad('Recipient')));
});
it('v4 position: what is paid from the position manager, and what may be given up, are shown', () => {
  const clear = c.encode(['address', 'uint256'], [USDC, 5n * 10n ** 6n]);
  assert.deepEqual(shown(D20, tx('0x14', [liquidity('0x0b13', [settle(USDC, 0n, false), clear])])).slice(0, 3), ['Pay Pool: Everything owed in USDC', 'Paid by Caller: false', 'Forfeit if at Most: 5 USDC']);
});
it('v4 position: an amount that stands for something else is said in words', () => {
  const amount = (n) => c.encode(['uint256'], [n]);
  assert.deepEqual(shown(D20, tx('0x14', [liquidity('0x151516160e0e0b0b0b13', [amount(0n), amount(WHOLE), amount(0n), amount(10n ** 18n), take(ZERO, ME, 0n), take(USDC, ME, 5n * 10n ** 6n),
    settle(ZERO, 0n, false), settle(WETH, WHOLE, false), settle(WETH, WHOLE, true), c.encode(['address', 'uint256'], [USDC, NO_LIMIT])])])).slice(0, -2), [
    'Wrap: As much as is owed, in ETH', 'Wrap: Entire balance ETH', 'Unwrap: As much as is owed, in ETH', 'Unwrap: 1 ETH',
    'Take from Pool: All available ETH', 'Recipient: You', 'Take from Pool: 5 USDC', 'Recipient: You',
    'Pay Pool: Everything owed in ETH', 'Paid by Caller: false', 'Pay Pool: Entire balance WETH', 'Paid by Caller: false', 'Pay Pool: Unlimited WETH', 'Forfeit if at Most: Unlimited USDC']);
});
it('v4 position: adding to a position is shown raw, though the router would revert', () => {
  const add = c.encode(['uint256', 'uint256', 'uint128', 'uint128', 'bytes'], [77n, 10n ** 9n, 5n, 6n, '0x']);
  assert.deepEqual(shown(D20, tx('0x14', [liquidity('0x00', [add])])).slice(0, 4), ['Position: 77', 'Liquidity to Add: 1000000000', 'Max Token0 (raw): 5', 'Max Token1 (raw): 6']);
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
it('v4 position: called directly, 0x…01 is the signer and 0x…02 the position manager', () => {
  const direct = flat(render(DPM, { from: ME, to: V4_POSITIONS, value: 0n, input: liquidity('0x0214', [mint(FLAG_ME), pair(USDC, FLAG_ROUTER)]) }, env));
  assert.ok(direct.includes('Position Owner: You') && direct.some((x) => x.toLowerCase() === `recipient: ${V4_POSITIONS}`));
});

// --- Across deposit (2.1+) ---
const FLAG_ROUTER = '0x0000000000000000000000000000000000000002';
const across = (o = {}) => tx('0x40', [c.encode(['(address,address,address,address,uint256,uint256,uint256,address,uint32,uint32,uint32,bytes,bool)'], [[
  o.depositor ?? ME, o.recipient ?? ME, o.inputToken ?? USDC, o.outputToken ?? USDC_BASE, o.inputAmount ?? 1000n * 10n ** 6n, o.outputAmount ?? 999n * 10n ** 6n,
  o.chain ?? 8453n, ZERO, 1795590000, 1795603600, 0, o.message ?? '0x', o.useNative ?? false]])], { to: R21 });
it('Across: a deposit shows what arrives, on which chain, and to whom', () => {
  assert.deepEqual(shown(D21, across()), ['Send: 1000 USDC', 'Receive on Destination: 999 USDC', 'Destination Chain: Base', 'Recipient on Destination: You',
    'Refund Address: You', 'Refunded if Not Filled by: 2026-11-25 10:46 UTC', 'Valid Until: 2026-11-25 09:46 UTC']);
});
it('Across: a native deposit is shown as ETH, and the token received is looked up on the other chain', () => {
  const l = shown(D21, across({ useNative: true, inputToken: WETH, outputToken: WETH_UNICHAIN, chain: 130n, inputAmount: 10n ** 18n, outputAmount: 999n * 10n ** 15n }));
  assert.deepEqual(l.slice(0, 3), ['Send: 1 ETH', 'Receive on Destination: 0.999 WETH', 'Destination Chain: Unichain']);
  // the same address on a chain where the wallet does not know it
  assert.ok(shown(D21, across({ outputToken: WETH_UNICHAIN })).includes(`Receive on Destination: 999000000 (unknown token ${WETH_UNICHAIN})`));
});
it('Across: 0x…01 and 0x…02 are plain addresses, not "you" and "the router"', () => {
  const l = shown(D21, across({ recipient: FLAG_ME, depositor: FLAG_ROUTER }));
  assert.ok(l.includes(`Recipient on Destination: ${FLAG_ME}`) && l.includes(`Refund Address: ${FLAG_ROUTER}`));
});
it('Across: another recipient and another refund address are shown', () => {
  const l = shown(D21, across({ recipient: BAD, depositor: BAD }));
  assert.ok(l.some(isBad('Recipient on Destination')) && l.some(isBad('Refund Address')));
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
  const l = shown(D20, v4('0x06', [single20(true, BAD, '0x1234')]));
  assert.ok(l.some(isBad('Pool hook')) && l.includes('Hook data: 0x1234'));
});
it('v4: the output taken to another address is shown', () => {
  assert.deepEqual(shown(D20, v4('0x060e', [single20(true), take(USDC, BAD, 0n)])).slice(2, 4).map((x) => x.toLowerCase()), ['take from pool: all available usdc', `recipient: ${BAD}`]);
});

// --- amounts that stand for something else ---
// The four v4 swaps with an amount of 0, which is not nothing: the contract replaces it with what is open.
const zeroSwaps = (v21) => {
  const key = [ZERO, USDC, 500, 10, ZERO], hops = [[DAI, 500, 10, ZERO, '0x'], [USDC, 100, 1, ZERO, '0x']], one = v21 ? [0n] : [], many = v21 ? [[]] : [];
  const single = [`(${PK},bool,uint128,uint128${v21 ? ',uint256' : ''},bytes)`], multi = [`(address,${PATH}${v21 ? ',uint256[]' : ''},uint128,uint128)`];
  return [c.encode(single, [[key, true, 0n, 5n * 10n ** 6n, ...one, '0x']]), c.encode(single, [[key, false, 0n, 10n ** 18n, ...one, '0x']]), c.encode(multi, [[ZERO, hops, ...many, 0n, 5n * 10n ** 6n]]),
    c.encode(single, [[key, true, 0n, 10n ** 18n, ...one, '0x']]), c.encode(multi, [[ZERO, hops, ...many, 0n, 5n * 10n ** 18n]])];
};
it('v4: a swap of amount 0 is a swap of all that is open, and the token is named', () => {
  for (const [d, to, v21] of [[D20, R20, false], [D21, R21, true]]) {
    assert.deepEqual(shown(d, v4('0x0606070809', zeroSwaps(v21), { to })).slice(0, -1), [
      'Send: All from earlier steps in ETH', 'Minimum Output: 5 USDC', 'Send: All from earlier steps in USDC', 'Minimum Output: 1 ETH', 'Send: All from earlier steps in ETH', 'Minimum Output: 5 USDC',
      'Maximum to Send: 1 ETH', 'Receive: Everything owed in USDC', 'Maximum to Send: 5 DAI', 'Receive: Everything owed in ETH']);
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
  for (const [d, to] of [[D10, R10], [D12, R12], [D20, R20], [D21, R21]]) for (const [byUser, text] of [[true, 'Send: Unlimited DAI'], [false, 'Send: Entire router balance DAI']]) {
    assert.equal(shown(d, tx('0x00', [v3(path(DAI, 500, USDC), { amount: WHOLE, byUser, v21: d === D21 })], { to }))[0], text);
  }
  for (const [d, to] of [[D20, R20], [D21, R21]]) for (const [byUser, text] of [[true, 'Pay Pool: Unlimited USDC'], [false, 'Pay Pool: Entire router balance USDC']]) {
    assert.equal(shown(d, v4('0x0b0e', [settle(USDC, WHOLE, byUser), take(USDC, BAD, 0n)], { to }))[0], text);
  }
});
it('a maximum that limits nothing is not shown as a number', () => {
  const max = c.encode(['address', 'uint256'], [USDC, NO_LIMIT]), swap = c.encode([`(${PK},bool,uint128,uint128,bytes)`], [[[ZERO, USDC, 500, 10, ZERO], true, 10n ** 6n, MAX128, '0x']]);
  assert.deepEqual(shown(D20, v4('0x080c', [swap, max])).slice(0, 3), ['Maximum to Send: Unlimited ETH', 'Receive: 1 USDC', 'Maximum to Send: Unlimited USDC']);
  const out = c.encode(['address', 'uint256', 'uint256', 'bytes', 'bool'], [FLAG_ME, 10n ** 18n, NO_LIMIT, path(WETH, 500, USDC), true]);
  assert.equal(shown(D20, tx('0x01', [out]))[0], 'Maximum to Send: Unlimited USDC');
});

// --- steps that may fail ---
// Simulated on Mainnet: in the three calls below the last step fails, the transaction succeeds, and the signer has paid
// 1,000 USDC while the WETH stays in the router, where anybody can take it.
const toRouter = v3(path(USDC, 500, WETH), { recipient: '0x0000000000000000000000000000000000000002', amount: 1000n * 10n ** 6n, min: 0n });
const sweepAll = c.encode(['address', 'address', 'uint256'], [WETH, FLAG_ME, 10n ** 18n]), subPlan = c.encode(['bytes', 'bytes[]'], ['0x04', [sweepAll]]);
it('a minimum inside a sub-plan that may fail comes with a warning', () => {
  const l = shown(D20, tx('0x00a1', [toRouter, subPlan]));
  assert.equal(l[l.indexOf('Collect at Least: 1 WETH') - 1], MAY_FAIL);
  assert.ok(!shown(D20, tx('0x0021', [toRouter, subPlan])).includes(MAY_FAIL));
});
it('a balance check that may fail comes with a warning', () => {
  const check = c.encode(['address', 'address', 'uint256'], [ME, WETH, 10n ** 18n]);
  const l = shown(D20, tx('0x008e', [toRouter, check]));
  assert.equal(l[l.indexOf('Require Balance of: 1 WETH') - 1], MAY_FAIL);
});
it('inside a sub-plan, a step that may fail is shown too', () => {
  const l = shown(D20, tx('0x0021', [toRouter, c.encode(['bytes', 'bytes[]'], ['0xa1', [subPlan]])]));
  assert.equal(l[l.indexOf('Collect at Least: 1 WETH') - 1], MAY_FAIL);
});
it('v4: an action without a label is refused', () => refused(D20, v4('0x0614', [single20(true), '0x']), /no case for 0x14/));

// The same multi-hop swap, encoded for 2.1 and read with the tuple of 2.0: no error, wrong amounts.
it('v4: a 2.1 multi-hop swap read with the 2.0 tuple', () => {
  const swap = c.encode([`(address,${PATH},uint256[],uint128,uint128)`], [[ZERO, [[DAI, 500, 10, ZERO, '0x'], [USDC, 100, 1, ZERO, '0x']], [], 10n ** 18n, 3900n * 10n ** 6n]]);
  const t = v4('0x07', [swap], { to: R21 });
  assert.deepEqual(shown(D21, t).slice(0, 2), ['Send: 1 ETH', 'Minimum Output: 3900 USDC']);
  const wrong = shown(D20, t).slice(0, 2);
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
  for (const [d, to] of [[D12, R12], [D20, R20], [D21, R21]]) {
    const sub = c.encode(['bytes', 'bytes[]'], ['0x00', [v3(path(DAI, 500, USDC), { v21: d === D21 })]]);
    assert.ok(shown(d, tx('0x21', [sub], { to })).includes('Recipient: You'));
  }
});
it('sub-plans nested too deep are refused', () => {
  let sub = c.encode(['bytes', 'bytes[]'], ['0x00', [v3(path(DAI, 500, USDC))]]);
  for (let i = 0; i < 5; i++) sub = c.encode(['bytes', 'bytes[]'], ['0x21', [sub]]);
  refused(D20, tx('0x21', [sub]), /nested too deep/);
});
it('a batch permit shows every token and the spender', () => {
  const p = c.encode(['((address,uint160,uint48,uint48)[],address,uint256)', 'bytes'], [[[[USDC, (1n << 160n) - 1n, 1795600000, 0], [DAI, 5n * 10n ** 18n, 1795600000, 0]], BAD, 0], '0x']);
  const l = shown(D20, tx('0x03', [p]));
  assert.ok(l.includes('Allow Spending: Unlimited USDC') && l.includes('Allow Spending: 5 DAI') && l.some(isBad('Spender')));
});
it('a batch transfer shows every recipient', () => {
  const p = c.encode(['(address,address,uint160,address)[]'], [[[ME, BAD, 7n * 10n ** 6n, USDC], [ME, FLAG_ME, 10n ** 18n, DAI]]]);
  const l = shown(D20, tx('0x0d', [p]));
  assert.ok(l.includes('Send: 7 USDC') && l.includes('Send: 1 DAI') && l.some(isBad('Recipient')));
});
it('2.1: a signed route shows the same plan', () => {
  const v = v3(path(DAI, 500, USDC), { recipient: BAD, v21: true });
  const input = '0x' + 'XXXXXXXX' + strip(c.encode(['bytes', 'bytes[]', 'bytes32', 'bytes32', 'bool', 'bytes32', 'bytes', 'uint256'], ['0x00', [v], '0x' + '11'.repeat(32), '0x' + '22'.repeat(32), true, '0x' + '33'.repeat(32), '0x' + '44'.repeat(65), 1795600000n]));
  const sel = id('executeSigned(bytes,bytes[],bytes32,bytes32,bool,bytes32,bytes,uint256)').slice(2, 10);
  const l = shown(D21, { from: ME, to: R21, value: 0n, input: input.replace('XXXXXXXX', sel) });
  assert.ok(l.includes('Send: 1000 DAI') && l.some(isBad('Recipient')) && l.at(-1).startsWith('Valid Until'));
  refused(D20, { from: ME, to: R20, value: 0n, input: input.replace('XXXXXXXX', sel) }, /unknown selector/);
});

// --- the rules of the draft that its JSON schema does not check ---
test('the descriptors follow the rules that the schema cannot check', () => {
  for (const [name, d] of [['1.0', D10], ['1.2', D12], ['2.0', D20], ['2.1', D21], ['positions', DPM]]) assert.deepEqual(problems(d), [], name);
});
test('a descriptor that breaks one of these rules is found', () => {
  const change = (d, from, to) => { const s = JSON.stringify(d); assert.ok(s.includes(from), from); return problems(JSON.parse(s.replaceAll(from, to))); };
  assert.match(change(D20, '"#.commands.[]"', '"#.commands.[$index]"')[0], /\$index is used/);
  assert.match(change(D20, '"name":"fee","visible":"never"', '"name":"fee"')[0], /fee is neither shown nor hidden/);
  assert.match(change(DPM, '"path":"~.params.[]"', '"path":"~.params"')[0], /~\.actions\.\[\] is read outside a list/);
  assert.match(change(D20, '"0x01":{"(address recipient', '"0x0000":{"(address recipient')[0], /two keys match the same value/);
  // the entry `first` gets a field that shows it, and keeps its own `visible`
  const twice = JSON.parse(JSON.stringify(D20));
  for (const f of Object.values(twice.display.formats)) Object.values(f.fields.find((x) => x.iteration).fields[1].switch.cases['0x00'])[0].fields.push({ path: '~.path.first', label: 'Token' });
  assert.match(problems(twice)[0], /path\.first is shown by a field, and carries its own display/);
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
      routers: { '1.0': R10, '1.2': R12, '2.0': R20, '2.1': R21 },
    },
    cases: numbered,
  }, null, 1) + '\n');
});
