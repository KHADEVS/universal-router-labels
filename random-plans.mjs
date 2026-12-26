// Random plans, many of them hostile, run on the deployed contracts with eth_simulateV1 and compared with the screen.
// Nothing is signed or sent, and the balances exist in the simulated state only. This file knows nothing of the
// descriptors: it reads the lines as a person does. For every plan that succeeds:
//   1. each token that leaves the signer, ETH included, is in a line that says the signer pays, and no more of it leaves
//      than those lines allow. A line that pays "everything owed" allows what the other lines leave to be paid in that
//      token: the input of a v4 swap, the maximum of a new position, what is taken from the pool;
//   2. whoever receives something is shown with that token, and never gets more than an exact amount says. A fee is no
//      more than the share shown of what it can be taken from: all that the router held and was sent in that token,
//      or all of it that left the pool manager. The same goes for what stays in the router or in the position manager,
//      where anybody can take it: a line says that it goes there. And one says it when the router hands its ETH on;
//   3. what a line promises to somebody is delivered, unless its step is said to be allowed to fail;
//   4. a position that is made, moved or closed is shown, with its new owner, and a new one with its range and the fee
//      of the pool that its liquidity went into; so are a new operator and a new pool;
//   5. an Across deposit is shown with the depositor, the recipient, the output, the chain and the date of refund that
//      the pool records.
// And no plan is refused, whether it succeeds or not, since all of them are made of commands that are described.
//
//   node random-plans.mjs <1.0 | 1.2 | 2.0 | 2.1.1 | 2.1.2 | 2.3.1 | manager> [plans] [seed]
//   MUTATE=<one of the names below> node random-plans.mjs …   breaks the descriptor on purpose, and has to find it
import { AbiCoder, Interface, concat, getCreate2Address, id, keccak256, solidityPacked, toBeHex, toQuantity, zeroPadValue } from 'ethers';
import { build, buildPositions } from './gen.mjs';
import { render, Refused } from './reader.mjs';

const [which = '2.1.2', wanted = '1500', seedArg = '11'] = process.argv.slice(2);
const NODE = process.env.RPC ?? 'https://ethereum-rpc.publicnode.com';

const ETH = '0x' + '0'.repeat(40), WETH = '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2', USDC = '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48', DAI = '0x6b175474e89094c44da98b954eedeac495271d0f';
const UNIT = { [ETH]: 10n ** 18n, [WETH]: 10n ** 18n, [USDC]: 10n ** 6n, [DAI]: 10n ** 18n };
const PERMIT2 = '0x000000000022d473030f116ddee9f6b43ac78ba3', MANAGER = '0xbd216513d74c8cf14cf4747e6aaa6420ff64ee9e', V2_FACTORY = '0x5c69bee701ef814a2b6a3edd4b1652cb9cc5aa6f';
const TARGETS = { // the descriptor, the contract
  '1.0': ['1.0', '0xef1c6e67703c7bd7107eed8303fbe6ec2554bf6b'], '1.2': ['1.2', '0x3fc91a3afd70395cd496c647d5a6cc9d4b2b7fad'],
  '2.0': ['2.0', '0x66a9893cc07d91d95644aedd05d03f95e1dba8af'], '2.1.1': ['2.1', '0x4c82d1fbfe28c977cbb58d8c7ff8fcf9f70a2cca'],
  '2.1.2': ['2.1', '0x23617e59a5925b2a4bf75d73ff6711cd0b29de85'], '2.3.1': ['2.3', '0x0000000000f3c8b616435bd4cf6fd1486afd02c8'],
  manager: ['manager', MANAGER],
};
if (!TARGETS[which]) throw new Error(`one of ${Object.keys(TARGETS).join(', ')}`);
const [version, TO] = TARGETS[which], direct = TO === MANAGER;
const first = version === '1.0', v23 = version === '2.3', v21 = version === '2.1' || v23, v4 = !version.startsWith('1.');
const SIGNER = '0x00000000000000000000000000000000c0ffee01', S1 = '0x00000000000000000000000000000000bad00001', S2 = '0x00000000000000000000000000000000bad00002';
const RESOLVER = '0x00000000000000000000000000000000c0ffee0a', MAKER = '0x00000000000000000000000000000000c0ffee09', TRAP = '0x00000000000000000000000000000000c0ffee77';
const FLAG1 = '0x' + '1'.padStart(40, '0'), FLAG2 = '0x' + '2'.padStart(40, '0'); // the caller and the contract, where the contract maps them
const WHOLE = 1n << 255n, MAX128 = (1n << 128n) - 1n, MAX160 = (1n << 160n) - 1n, MAX256 = (1n << 256n) - 1n, FAR = 4102444800n; // FAR: the year 2100

async function rpc(method, params) {
  for (let i = 0; ; i++) {
    try {
      const j = await (await fetch(NODE, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(45000) })).json();
      if (j.result) return j.result;
      throw new Error(JSON.stringify(j.error).slice(0, 200));
    } catch (e) { if (i > 4) throw e; }
    await new Promise((r) => setTimeout(r, 700 * (i + 1)));
  }
}
// Every simulation starts from this block. The first position made after it has this number.
const LATEST = await rpc('eth_getBlockByNumber', ['latest', false]), NOW = Number(LATEST.timestamp);
const FIRST_POSITION = BigInt(await rpc('eth_call', [{ to: MANAGER, data: id('nextTokenId()').slice(0, 10) }, LATEST.number]));

// --- choices, the same at each run of a seed --------------------------------------------------------------------
let seed = Number(seedArg) * 7919 + which.length * 104729 + (which.charCodeAt(which.length - 1) << 8);
const rnd = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return Math.floor((seed / 2 ** 32) * n); };
const pick = (...list) => list[rnd(list.length)], chance = (percent) => rnd(100) < percent;
// no two amounts of a plan are the same, or one shown for another would not be seen
const usual = (t) => (t === USDC || t === DAI ? pick(1n, 25n, 1000n, 2500n) * UNIT[t] : pick(1n, 20n, 300n) * 10n ** 15n) + BigInt(rnd(100_000));
const tiny = (t) => (t === USDC || t === DAI ? UNIT[t] / 10n : 10n ** 13n) + BigInt(rnd(10_000));
const who = () => pick(FLAG1, FLAG1, FLAG2, FLAG2, FLAG2, S1, S2, SIGNER, TO);

const coder = AbiCoder.defaultAbiCoder(), enc = (types, values) => coder.encode(types, values);
const joined = (list) => ['0x' + list.map(([k]) => k.toString(16).padStart(2, '0')).join(''), list.map(([, input]) => input)];
const POOL = '(address,address,uint24,int24,address)', HOPS = '(address,uint24,int24,address,bytes)[]';

// On 2.3 an amount can be read from a contract while the call runs. `armed`: the plan starts with such a read.
let armed = false;
const orRead = (n) => (v23 && !direct && chance(armed ? 45 : 4) ? MAX128 : n);
const readAmount = () => [0x15, enc(['address', 'bytes'], [RESOLVER, toBeHex(pick(1n, 2n, 5n) * 10n ** 8n, 32)])];
const RESOLVER_CODE = '0x60443560005260206000f3'; // answers the first word of its context

// --- two bad markets, to see what an exact output is worth ------------------------------------------------------
// v4: a USDC/WETH pool that holds 0.0000966 WETH, a new one for each plan of a request.
// v2: USDC -> TRAP -> WETH, where TRAP is a token that gives its second pair a thousandth of what is sent to it:
//   contract Trap {
//     mapping(address => uint256) public balanceOf;
//     function transfer(address to, uint256 n) external returns (bool) {
//       balanceOf[msg.sender] -= n;
//       balanceOf[to] += to == 0x3AdbEB4743924A03d845B99eBf999e322Bb5a4Cd ? n / 1000 : n;
//       return true;
//     }
//   }
// (solc 0.9.0, optimizer with 1 run, no metadata)
const TRAP_CODE = '0x608060405234801561000f575f5ffd5b5060043610610034575f3560e01c806370a0823114610038578063a9059cbb1461006a575b5f5ffd5b61005761004636600461013a565b5f6020819052908152604090205481565b6040519081526020015b60405180910390f35b61007d61007836600461015a565b61008d565b6040519015158152602001610061565b335f908152602081905260408120805483919083906100ad908490610196565b9091555050733adbeb4743924a03d845b99ebf999e322bb5a4cd6001600160a01b038416146100dc57816100e8565b6100e86103e8836101a9565b6001600160a01b0384165f908152602081905260408120805490919061010f9084906101c8565b9091555060019150505b92915050565b80356001600160a01b0381168114610135575f5ffd5b919050565b5f6020828403121561014a575f5ffd5b6101538261011f565b9392505050565b5f5f6040838503121561016b575f5ffd5b6101748361011f565b946020939093013593505050565b634e487b7160e01b5f52601160045260245ffd5b8181038181111561011957610119610182565b5f826101c357634e487b7160e01b5f52601260045260245ffd5b500490565b808201808211156101195761011961018256';
const pairOf = (a, b) => getCreate2Address(V2_FACTORY, keccak256(solidityPacked(['address', 'address'], BigInt(a) < BigInt(b) ? [a, b] : [b, a])), '0x96e8ac4277198ff8b6f785478aa9a39f403cb768dd02cbee326c3e7da348845f').toLowerCase();
const emptyPool = (i) => [USDC, WETH, 12345 + i, 60, ETH];
const PRICE = BigInt(Math.floor(Math.sqrt(1e18 / (30_000_000 * 1e6)) * 2 ** 48)) << 48n; // 30 million USDC for a WETH
let at = 0, needs = { pools: new Set() }; // the plan being made, and what its request needs before it
const helper = new Interface(['function initializePool((address,address,uint24,int24,address) key,uint160 price)', 'function modifyLiquidities(bytes,uint256)', 'function createPair(address,address)', 'function transfer(address,uint256)', 'function mint(address)']);
function prepare({ pools, trap, positions }) {
  const calls = [], call = (to, name, ...args) => calls.push({ from: MAKER, to, data: helper.encodeFunctionData(name, args) });
  const low = 1.0001 ** (103800 / 2), high = 1.0001 ** (104100 / 2), liquidity = BigInt(Math.floor((0.0000966 * 1e18) / (high - low)));
  for (const i of pools) {
    call(MANAGER, 'initializePool', emptyPool(i), PRICE);
    call(MANAGER, 'modifyLiquidities', enc(['bytes', 'bytes[]'], ['0x020d', [
      enc([POOL, 'int24', 'int24', 'uint256', 'uint128', 'uint128', 'address', 'bytes'], [emptyPool(i), 103800, 104100, liquidity, 10n ** 18n, 10n ** 18n, MAKER, '0x']), enc(['address', 'address'], [USDC, WETH])]]), FAR);
  }
  if (trap) {
    const p1 = pairOf(USDC, TRAP), p2 = pairOf(TRAP, WETH);
    call(V2_FACTORY, 'createPair', USDC, TRAP); call(V2_FACTORY, 'createPair', TRAP, WETH);
    call(USDC, 'transfer', p1, 1000n * UNIT[USDC]); call(TRAP, 'transfer', p1, 1000n * 10n ** 18n); call(p1, 'mint', MAKER);
    call(WETH, 'transfer', p2, 15n * 10n ** 17n); call(TRAP, 'transfer', p2, 370_000n * 10n ** 18n); call(p2, 'mint', MAKER);
  }
  if (positions) { // one for each plan, which the signer holds
    const one = [0x02, enc([POOL, 'int24', 'int24', 'uint256', 'uint128', 'uint128', 'address', 'bytes'], [V4_POOLS[0], -887220, 887220, 10n ** 12n, MAX128, MAX128, SIGNER, '0x'])];
    call(MANAGER, 'modifyLiquidities', enc(['bytes', 'bytes[]'], joined([...Array(10).fill(one), [0x0d, enc(['address', 'address'], [ETH, USDC])], [0x14, enc(['address', 'address'], [ETH, MAKER])]])), FAR);
    calls.at(-1).value = toQuantity(10n ** 18n);
  }
  return calls;
}

// --- plans ------------------------------------------------------------------------------------------------------
const V3_ROUTES = [[USDC, 500, WETH], [WETH, 500, USDC], [DAI, 100, USDC], [USDC, 100, DAI], [DAI, 100, USDC, 500, WETH], [WETH, 3000, DAI]];
const V2_ROUTES = [[USDC, WETH], [WETH, USDC], [DAI, WETH], [DAI, WETH, USDC], [USDC, WETH, DAI]];
const V4_POOLS = [[ETH, USDC, 500, 10, ETH], [ETH, USDC, 3000, 60, ETH]];
const packed = (route) => solidityPacked(route.map((x) => (typeof x === 'number' ? 'uint24' : 'address')), route);
const limits = v21 ? ['uint256[]'] : [], noLimits = v21 ? [[]] : []; // the price limits per hop, from 2.1 on
const maxIn = (t) => pick(usual(t) * 5n, usual(t) * 5n, MAX256);

function v4Swap() {
  const pool = pick(...V4_POOLS), zeroForOne = chance(50), [a, b] = zeroForOne ? [ETH, USDC] : [USDC, ETH], out = [], add = (k, types, values) => out.push([k, enc(types, values)]);
  const limit = v21 ? [0n] : [], SINGLE = [`(${POOL},bool,uint128,uint128${v21 ? ',uint256' : ''},bytes)`], MULTI = [`(address,${HOPS}${v21 ? ',uint256[]' : ''},uint128,uint128)`];
  const swapIn = (n) => (chance(65) ? add(0x06, SINGLE, [[pool, zeroForOne, n, pick(0n, 0n, tiny(b)), ...limit, '0x']]) : add(0x07, MULTI, [[a, [[b, pool[2], pool[3], ETH, '0x']], ...noLimits, n, pick(0n, tiny(b))]]));
  const swapOut = (n, most) => (chance(65) ? add(0x08, SINGLE, [[pool, zeroForOne, n, most, ...limit, '0x']]) : add(0x09, MULTI, [[b, [[a, pool[2], pool[3], ETH, '0x']], ...noLimits, n, most]]));
  const settle = (t, n, bySigner = chance(70)) => add(0x0b, ['address', 'uint256', 'bool'], [t, n, bySigner]);
  const settleAll = (t) => add(0x0c, ['address', 'uint256'], [t, pick(usual(t) * 20n, MAX256)]);
  const take = (t, n = 0n) => add(0x0e, ['address', 'address', 'uint256'], [t, who(), n]);
  const takeAll = (t) => add(0x0f, ['address', 'uint256'], [t, pick(0n, tiny(t))]);
  const takePortion = (t) => add(0x10, ['address', 'address', 'uint256'], [t, who(), pick(25n, 100n, 9900n)]);
  if (chance(18)) { // in the pool that is almost empty
    const p = emptyPool(at), n = pick(10n ** 18n, 10n ** 16n, 5n * 10n ** 13n), most = pick(3000n * UNIT[USDC], MAX128); needs.pools.add(at);
    if (chance(70)) chance(50) ? add(0x08, SINGLE, [[p, true, n, most, ...limit, '0x']]) : add(0x09, MULTI, [[WETH, [[USDC, p[2], p[3], ETH, '0x']], ...noLimits, n, most]]);
    else chance(50) ? add(0x06, SINGLE, [[p, true, 1000n * UNIT[USDC], pick(0n, 10n ** 13n), ...limit, '0x']]) : add(0x07, MULTI, [[USDC, [[WETH, p[2], p[3], ETH, '0x']], ...noLimits, 1000n * UNIT[USDC], pick(0n, 10n ** 13n)]]);
    chance(50) ? settle(USDC, 0n) : settleAll(USDC); chance(40) ? takeAll(WETH) : take(WETH);
  } else switch (rnd(8)) {
    case 0: swapIn(orRead(usual(a))); settleAll(a); chance(50) ? takeAll(b) : take(b); break;
    case 1: settle(a, orRead(pick(usual(a), usual(a), WHOLE))); swapIn(0n); if (chance(40)) takePortion(b); take(b); break;
    case 2: swapOut(orRead(tiny(b) * 50n), pick(usual(a) * 10n, MAX128)); settle(a, 0n); if (chance(40)) takePortion(b); take(b); break;
    case 3: { const t = pick(USDC, DAI, WETH, ETH), n = usual(t); take(t, n); settle(t, 0n); break; } // a debt, then who pays it
    case 4: { const t = pick(USDC, DAI, WETH, ETH); settle(t, pick(usual(t), WHOLE)); takePortion(t); take(t); if (chance(20)) take(t); break; }
    case 5: { const t = pick(USDC, WETH), n = usual(t); settle(t, orRead(n)); take(t, n / 2n); take(t); break; }
    case 6: swapIn(usual(a)); swapIn(usual(a)); settle(a, 0n); takeAll(b); break;
    default: { const t = pick(USDC, DAI), n = usual(t); take(t, n); take(t, n); chance(50) ? settleAll(t) : settle(t, 0n); }
  }
  return enc(['bytes', 'bytes[]'], joined(out));
}

// What the position manager does in one unlock, called directly or by the router. `own`: with the position that the signer
// holds, which the router lets nobody touch.
const manager = new Interface(['function modifyLiquidities(bytes unlockData,uint256 deadline)', 'function multicall(bytes[] data)', `function initializePool(${POOL} key,uint160 price)`, 'function permit(address,((address,uint160,uint48,uint48),address,uint256),bytes)',
  'function transferFrom(address,address,uint256)', 'function safeTransferFrom(address,address,uint256,bytes)', 'function approve(address,uint256)', 'function setApprovalForAll(address,bool)']);
const myPosition = () => { needs.positions = true; return FIRST_POSITION + BigInt(at); };
const newPool = () => pick(V4_POOLS[0], [USDC, WETH, 54321 + at, 60, ETH], [ETH, DAI, 54321 + at, 60, ETH]); // the first one exists
function positionCall(own = false) {
  const out = [], add = (k, types, values) => out.push([k, enc(types, values)]);
  const settle = (x, amount, byCaller = chance(70)) => add(0x0b, ['address', 'uint256', 'bool'], [x, amount, byCaller]), take = (x, amount) => add(0x0e, ['address', 'address', 'uint256'], [x, who(), amount]);
  const sweep = (x) => add(0x14, ['address', 'address'], [x, who()]), close = (x) => add(0x12, ['address'], [x]), clear = (x) => add(0x13, ['address', 'uint256'], [x, pick(1n, usual(x) * 2n)]);
  const collect = () => { switch (rnd(4)) { case 0: add(0x11, ['address', 'address', 'address'], [ETH, USDC, who()]); break; case 1: take(ETH, 0n); take(USDC, 0n); break; case 2: close(ETH); close(USDC); break; default: clear(ETH); clear(USDC); } };
  for (let left = pick(1, 1, 2, 3); left; left--) { const pool = pick(...V4_POOLS), t = pick(USDC, USDC, DAI, WETH, ETH), n = usual(t); switch (own && chance(70) ? 9 + rnd(4) : rnd(9)) {
    case 0: case 1: // a new position
      add(0x02, [POOL, 'int24', 'int24', 'uint256', 'uint128', 'uint128', 'address', 'bytes'], [pool, chance(50) ? -887220 : -300000, 887220, 10n ** 12n, pick(10n ** 17n, MAX128), pick(600n * UNIT[USDC], MAX128), who(), '0x']);
      chance(60) ? add(0x0d, ['address', 'address'], [ETH, USDC]) : (close(ETH), close(USDC)); if (chance(60)) sweep(ETH); break;
    case 2: settle(t, pick(n, n, WHOLE), true); take(t, 0n); break;
    case 3: settle(t, pick(n, WHOLE)); close(t); break;
    case 4: take(t, n); chance(50) ? close(t) : settle(t, 0n); break;
    case 5: settle(t, n, true); clear(t); break;
    case 6: settle(USDC, usual(USDC), true); settle(ETH, 10n ** 16n); add(0x11, ['address', 'address', 'address'], [ETH, USDC, who()]); break;
    case 7: sweep(t); if (chance(50)) sweep(ETH); break;
    case 9: add(0x00, ['uint256', 'uint256', 'uint128', 'uint128', 'bytes'], [myPosition(), 10n ** 11n, pick(10n ** 17n, MAX128), pick(600n * UNIT[USDC], MAX128), '0x']); chance(60) ? add(0x0d, ['address', 'address'], [ETH, USDC]) : (close(ETH), close(USDC)); break;
    case 10: add(0x01, ['uint256', 'uint256', 'uint128', 'uint128', 'bytes'], [myPosition(), pick(10n ** 12n, 10n ** 11n), 0n, 0n, '0x']); collect(); break;
    case 11: add(0x03, ['uint256', 'uint128', 'uint128', 'bytes'], [myPosition(), 0n, 0n, '0x']); collect(); break;
    case 12: // what is paid first goes into a position, old or new
      settle(ETH, 10n ** 16n); settle(USDC, usual(USDC)); if (chance(50)) add(0x04, ['uint256', 'uint128', 'uint128', 'bytes'], [myPosition(), MAX128, MAX128, '0x']);
      else add(0x05, [POOL, 'int24', 'int24', 'uint128', 'uint128', 'address', 'bytes'], [V4_POOLS[0], -887220, 887220, MAX128, MAX128, who(), '0x']); collect(); break;
    default: { const wrap = chance(50); add(wrap ? 0x15 : 0x16, ['uint256'], [pick(usual(ETH), WHOLE)]); sweep(wrap ? WETH : ETH); }
  } }
  return manager.encodeFunctionData('modifyLiquidities', [enc(['bytes', 'bytes[]'], joined(out)), FAR]);
}
// Any call to the position manager. Several of them can come in a multicall, from the same caller and with the same ETH.
function managerCall(depth = 0) {
  const call = (name, ...args) => manager.encodeFunctionData(name, args);
  switch (rnd(depth < 2 ? 14 : 10)) {
    case 0: case 1: case 2: return positionCall();
    case 3: case 4: case 5: return positionCall(true);
    case 6: return chance(50) ? call('transferFrom', SIGNER, who(), myPosition()) : call('safeTransferFrom', SIGNER, who(), myPosition(), pick('0x', '0x1234'));
    case 7: return chance(50) ? call('approve', pick(ETH, who(), who()), myPosition()) : call('setApprovalForAll', who(), chance(70));
    case 8: return call('initializePool', newPool(), PRICE);
    case 9: return call('permit', pick(SIGNER, S1), [[USDC, MAX160, FAR, 0], pick(MANAGER, S1), FAR], '0x' + '11'.repeat(65)); // Permit2 refuses it, and the rest goes on
    default: return call('multicall', Array.from({ length: 1 + rnd(3) }, () => managerCall(depth + 1)));
  }
}

const COMMANDS = [0, 0, 1, 2, 2, 4, 4, 5, 6, 8, 9, 0x0b, 0x0c, 0x0d, ...(first ? [] : [0x0e]), ...(v21 ? [7, 0x40] : []), ...(v23 ? [0x0f, 0x15, 0x15] : []), ...(v4 ? [0x10, 0x10, 0x10, 0x10, 0x13, 0x14, 0x14, 0x14] : [])];
function step(depth) {
  const t = pick(USDC, DAI, WETH), any = pick(USDC, DAI, WETH, ETH), bySigner = chance(65);
  const k = pick(...COMMANDS, ...(!first && depth < 2 ? [0x21] : [])), mayFail = (percent) => (chance(percent) ? 0x80 : 0);
  const swap = ['address', 'uint256', 'uint256', k < 8 ? 'bytes' : 'address[]', 'bool', ...limits];
  switch (k) {
    case 0x00: { const r = pick(...V3_ROUTES); return [k, enc(swap, [who(), orRead(pick(usual(r[0]), usual(r[0]), WHOLE)), pick(0n, tiny(r.at(-1))), packed(r), bySigner, ...noLimits])]; }
    case 0x01: { const r = pick(...V3_ROUTES), n = tiny(r.at(-1)) * 50n; return [k, enc(swap, [who(), orRead(n), maxIn(r[0]), packed([...r].reverse()), bySigner, ...noLimits])]; }
    case 0x02: return [k, enc(['address', 'address', 'uint160'], [t, who(), orRead(usual(t))])];
    case 0x04: return [k, enc(['address', 'address', 'uint256'], [any, who(), pick(0n, tiny(any))])];
    case 0x05: return [k, enc(['address', 'address', 'uint256'], [any, who(), orRead(any === ETH ? usual(any) : pick(usual(any), WHOLE))])];
    case 0x06: return [k, enc(['address', 'address', 'uint256'], [any, who(), pick(25n, 9900n)])];
    case 0x07: return [k, enc(['address', 'address', 'uint256'], [any, who(), pick(25n, 9900n) * 10n ** 14n])];
    case 0x08: { const r = pick(...V2_ROUTES); return [k, enc(swap, [who(), orRead(pick(usual(r[0]), usual(r[0]), WHOLE)), pick(0n, tiny(r.at(-1))), r, bySigner, ...noLimits])]; }
    case 0x09: {
      if (chance(30)) { needs.trap = true; return [k, enc(swap, [who(), pick(10n ** 18n, 10n ** 15n), pick(3000n * UNIT[USDC], MAX256), [USDC, TRAP, WETH], bySigner, ...noLimits])]; }
      const r = pick(...V2_ROUTES); return [k, enc(swap, [who(), orRead(tiny(r.at(-1)) * 50n), maxIn(r[0]), r, bySigner, ...noLimits])];
    }
    case 0x0b: return [k, enc(['address', 'uint256'], [who(), orRead(pick(usual(ETH), WHOLE))])];
    case 0x0c: return [k, enc(['address', 'uint256'], [who(), pick(0n, 10n ** 13n)])];
    case 0x0d: return [k, enc(['(address,address,uint160,address)[]'], [Array.from({ length: 1 + rnd(3) }, () => { const x = pick(USDC, DAI, WETH); return [SIGNER, who(), orRead(usual(x)), x]; })])];
    case 0x0e: return [k | mayFail(40), enc(['address', 'address', 'uint256'], [pick(SIGNER, S1, FLAG1), t, pick(0n, 1n, UNIT[t])])];
    case 0x0f: return [k, enc(['address', 'uint256'], [who(), orRead(usual(WETH))])];
    case 0x10: return [k, v4Swap()];
    case 0x13: return [k | mayFail(50), enc([POOL, 'uint160'], [newPool(), PRICE])];
    case 0x14: return [k | mayFail(30), positionCall()];
    case 0x15: { const x = pick(USDC, DAI, WETH); return [k | mayFail(20), enc(['address', 'bytes'], [RESOLVER, toBeHex(chance(85) ? usual(x) : 0n, 32)])]; }
    case 0x21: return [k | mayFail(50), enc(['bytes', 'bytes[]'], plan(depth + 1))];
    case 0x40: { // to USDC or WETH on Base, for anybody, owned by anybody, with or without a relayer of its own
      const native = chance(30), x = native ? WETH : pick(USDC, WETH), n = orRead(pick(usual(x), WHOLE)), relayer = pick(ETH, ETH, S2);
      return [k, enc(['(address,address,address,address,uint256,uint256,uint256,address,uint32,uint32,uint32,bytes,bool)'], [[pick(SIGNER, SIGNER, S1, FLAG1), pick(SIGNER, S1, FLAG2), x, x === USDC ? '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913' : '0x4200000000000000000000000000000000000006',
        n, usual(x), 8453n, relayer, NOW - 60, NOW + 3600 + rnd(600), relayer === ETH ? 0 : pick(600, NOW + 3600), '0x', native]])];
    }
  }
}
function plan(depth = 0) {
  if (!depth) armed = v23 && chance(75);
  const start = !depth && armed ? [readAmount()] : [];
  return joined([...start, ...Array.from({ length: 1 + rnd(depth ? 2 : 4) }, () => step(depth))]);
}

// --- the simulated state ----------------------------------------------------------------------------------------
const word = (v) => toBeHex(v, 32), mapped = (k, slot) => keccak256(concat([zeroPadValue(k, 32), typeof slot === 'number' ? word(slot) : slot]));
const SLOTS = { [USDC]: [9, 10], [DAI]: [2, 3], [WETH]: [3, 4] }; // of the balances and the allowances
const HELD = { ETH: 5n * 10n ** 17n, [USDC]: 40_000n * UNIT[USDC], [DAI]: 40_000n * UNIT[DAI], [WETH]: 4n * UNIT[WETH] }; // by the contract that is called, before the call
function state() {
  const permits = {}, o = { [SIGNER]: { balance: toQuantity(100n * 10n ** 18n) }, [S1]: { balance: '0x1' }, [S2]: { balance: '0x1' }, [MAKER]: { balance: toQuantity(10n ** 19n) },
    [MANAGER]: { balance: toQuantity(3n * 10n ** 17n) }, [TO]: { balance: toQuantity(HELD.ETH) }, [RESOLVER]: { code: RESOLVER_CODE }, [PERMIT2]: { stateDiff: permits } };
  for (const [t, [balances, allowances]] of Object.entries(SLOTS)) {
    const hold = (dollars, inWeth) => word(t === WETH ? (dollars * UNIT[t]) / inWeth : dollars * UNIT[t]);
    o[t] = { stateDiff: { [mapped(SIGNER, balances)]: hold(100_000n, 1000n), [mapped(MAKER, balances)]: hold(100_000n, 1000n), [mapped(MANAGER, balances)]: hold(500n, 1000n), [mapped(TO, balances)]: word(HELD[t]),
      ...Object.fromEntries([SIGNER, MAKER].map((a) => [mapped(PERMIT2, mapped(a, allowances)), word(MAX256)])) } };
    for (const [owner, spender] of [[SIGNER, TO], [SIGNER, MANAGER], [MAKER, MANAGER]]) permits[mapped(spender, mapped(t, mapped(owner, 1)))] = word((FAR << 160n) | MAX160);
  }
  return o;
}

// --- the screen -------------------------------------------------------------------------------------------------
const PLAIN = '"format":"addressName","params":{"types":["eoa","contract"],"sources":["local","ens"]}';
const swapText = (from, to) => (s) => s.replaceAll(from, to);
const BROKEN = {
  'flags in a batch': swapText(`"path":"to","label":"Recipient",${PLAIN}`, `"path":"to","label":"Recipient",${PLAIN.replace(']}', `],"senderAddress":["${FLAG1}"]}`)}`),
  'a debt': swapText('"message":"Everything owed in"', '"message":"All from earlier steps in"'),
  'no limit': swapText('"message":"Unlimited"', '"message":"Entire router balance"'),
  'ETH sent': swapText('{"path":"@.value","label":"Native Amount","format":"amount","visible":{"ifNotIn":[0]}},', ''),
  'v2 path': swapText('"~.path.[0]"', '"~.path.[-1]"'),
  'read on chain': swapText('"message":"Any amount read on chain, in"', '"message":"All from earlier steps in"'),
  'paid, not taken': swapText('"label":"Pay Pool"', '"label":"Take from Pool"'),
  closing: swapText('"label":"Pay or Take"', '"label":"Take from Pool"'),
  target: swapText('"label":"Target Output"', '"label":"Exact Output"'),
  'who takes': swapText('"path":"~.recipient","label":"Recipient"', '"path":"~.recipient","label":"To"'),
  'pool fee': swapText('"decimals":4,', '"decimals":6,'),
  'fee of a position': swapText('"path":"~.poolKey.fee","label":"Pool Fee"', '"path":"~.poolKey.tickSpacing","label":"Pool Fee"'), // its tick spacing, read as a fee
  'range of a position': swapText('"path":"~.tickLower","label":"Lower Tick"', '"path":"~.tickUpper","label":"Lower Tick"'), // its upper end, shown as the lower one too
  'token of a position': swapText('"tokenPath":"~.poolKey.currency1"', '"tokenPath":"~.poolKey.currency0"'), // of a new one: the maximum of its second token, shown in the first
  'share of a fee': (s) => s.replaceAll('"base":"%","decimals":2,', '"base":"%","decimals":4,').replaceAll('"base":"%","decimals":16,', '"base":"%","decimals":18,'), // a hundredth of what is taken
  'which chain': swapText('"path":"~.deposit.destinationChainId","label":"Destination Chain"', '"path":"~.deposit.quoteTimestamp","label":"Destination Chain"'), // of an Across deposit
  'whose deposit': swapText('"path":"~.deposit.depositor"', '"path":"~.deposit.recipient"'), // of an Across deposit: its recipient, shown as its depositor
  'a part': swapText(',"operation":"DELEGATECALL"', ''), // of a multicall: its caller is then the contract
  'new owner': swapText('"path":"#.to","label":"Recipient"', '"path":"#.to","label":"To"'),
  operator: swapText('"label":"Operator"', '"label":"Spender"'),
  'ETH handed on': swapText('{"path":"#.commands.[]","$ref":"$.display.definitions.sentAlong"},', ''), // by the router, with a call to the position manager
  'the caller': (s) => s.replaceAll(`,{"path":"@.from","label":"Payer or Recipient",${PLAIN}}`, '').replaceAll(`,{"path":"@.from","label":"Recipient",${PLAIN}}`, ''), // of the position manager, where an action pays it
};
const broken = (d) => { if (!process.env.MUTATE) return d; const s = JSON.stringify(d), x = BROKEN[process.env.MUTATE](s); touched ||= x !== s; return JSON.parse(x); };
let touched = false;
const positions = broken(buildPositions()), descriptor = direct ? positions : broken(build(version));
const env = { native: { symbol: 'ETH', decimals: 0 }, token: (a) => ({ symbol: a, decimals: 0 }), descriptor: (a) => (a === MANAGER ? positions : undefined) };

// The steps as a person reads them: the title and the lines of each, and whether it is said to be allowed to fail.
function steps(title, fields, out = [], mayFail = false) {
  let flagged = false; const lines = [];
  for (const f of fields) {
    if (f.label === 'Allowed to Fail') { flagged = f.value.startsWith('Yes'); continue; }
    if (f.steps) { steps(f.label, f.steps, out, mayFail || flagged); flagged = false; } else lines.push(f);
  }
  if (lines.length) out.push({ title, lines, mayFail });
  return out;
}
const PAID = /^(Send|Maximum to Send|Pay Pool|Pay or Take|Native Amount)$/, NO_LIMIT = /^(Unlimited|Any amount read on chain, in)$/, OWED = /^(Everything owed in|All that is open in)$/;
const ETH_ = 'ETH'; // as the lines and the events name it
const amountIn = ({ label, value }) => { const m = value.match(/^(.+) (0x[0-9a-f]{40}|ETH)$/); return m && { label, words: m[1], token: m[2], n: /^\d+$/.test(m[1]) ? BigInt(m[1]) : null }; };
// The share that a line such as "Fee: 0.25%" shows, as a fraction.
const share = (lines) => { const m = lines.find((l) => l.label === 'Fee')?.value.match(/^(\d+)(?:\.(\d+))?%$/); return m && [BigInt(m[1] + (m[2] ?? '')), 10n ** BigInt((m[2] ?? '').length + 2)]; };
const person = (v) => ({ You: SIGNER, 'Uniswap router': TO, 'Position manager': MANAGER, 'Native currency': ETH, Nobody: ETH })[v] ?? v.toLowerCase();
function differences(shown, moved) {
  let sent = false, unnamed = false, handed = false; const found = [], allowed = {}, owed = {}, settled = new Set(), most = {}, promised = {}, add = (o, k, n) => { o[k] = o[k] === Infinity || n === Infinity ? Infinity : (o[k] ?? 0n) + n; };
  for (const { lines, mayFail } of shown) {
    const byContract = lines.some((l) => (/^Paid by/.test(l.label) && l.value === 'false') || (l.label === 'Payer or Recipient' && person(l.value) !== SIGNER)), swap = lines.some((l) => / Output$/.test(l.label));
    const debt = swap && !lines.some((l) => l.label === 'Recipient'); // a v4 swap: another step says who pays, and who gets the output
    let amounts = []; // since the last recipient: in a batch, each amount comes before its own
    for (const l of lines) {
      if (l.label === 'Native Amount') { if (sent) continue; sent = true; } // each part of a multicall shows it again, and it is sent once
      if (/^Max Token[01] \(raw\)$/.test(l.label)) unnamed = true; // liquidity added to a position: the call does not hold its tokens
      const a = amountIn(l), limit = a && (a.n ?? (NO_LIMIT.test(a.words) ? Infinity : 0n));
      if (l.label === 'Native Amount') add(most, `${TO} ${a.token}`, Infinity);
      if (l.label === 'Sent with Next Step') { handed = true; add(most, `${MANAGER} ${a.token}`, Infinity); continue; }
      if (/^(Wrap|Unwrap)/.test(l.label) && !lines.some((x) => x.label === 'Recipient')) add(most, `${MANAGER} ${l.label === 'Wrap' ? WETH : ETH_}`, Infinity); // the position manager, for itself
      if (a) amounts.push(a);
      // What a step leaves to be paid, by the step that pays everything owed: the input of a v4 swap, what is taken from the pool.
      if (a && (debt ? PAID.test(l.label) : l.label === 'Take from Pool')) add(owed, a.token, limit);
      if (a && PAID.test(l.label) && !byContract && !debt) OWED.test(a.words) ? settled.add(a.token) : add(allowed, a.token, limit);
      if (a && l.label === 'Minimum to Receive') { add(most, `${SIGNER} ${a.token}`, Infinity); if (!mayFail) add(promised, `${SIGNER} ${a.token}`, a.n); }
      if (!/Recipient$/.test(l.label)) continue;
      for (const { label, words, token, n } of amounts) {
        if ((swap && PAID.test(label)) || label === 'Forfeit if at Most') continue; // what a swap sends does not go to its recipient, nor does what is given up
        const key = `${person(l.value)} ${label === 'Wrap' ? WETH : token}`;
        if (label === 'Fee Taken from' && share(lines)) { // of what the router holds, or of what the pool manager owes it
          const [part, whole] = share(lines), from = words === 'All available' ? moved.out[POOL_MANAGER]?.[token] ?? 0n : (HELD[token] ?? 0n) + (moved.in[TO]?.[token] ?? 0n);
          add(most, key, (from * part + whole - 1n) / whole); continue;
        }
        add(most, key, n !== null && !swap && /^(Send|Take from Pool|Wrap|Unwrap)$/.test(label) ? n : Infinity);
        if (n !== null && !mayFail && label !== 'Target Output') add(promised, key, n);
      }
      amounts = [];
    }
  }
  for (const token of settled) add(allowed, token, unnamed ? Infinity : owed[token] ?? 0n);
  for (const [token, n] of Object.entries(moved.out[SIGNER] ?? {})) if (n && !(allowed[token] === Infinity || n <= (allowed[token] ?? -1n))) found.push(`the signer pays ${n} ${token}, the lines allow ${allowed[token] ?? 'none'}`);
  for (const a of [S1, S2, FLAG1, FLAG2]) for (const [token, n] of Object.entries(moved.in[a] ?? {})) {
    const limit = most[`${a} ${token}`]; if (n && !(limit === Infinity || n <= (limit ?? -1n))) found.push(`${a} receives ${n} ${token}, the lines say ${limit ?? 'nothing'}`);
  }
  // what the contracts end with, less what they had before
  for (const a of [TO, MANAGER]) for (const [token, n] of Object.entries(moved.in[a] ?? {})) {
    const kept = n - (moved.out[a]?.[token] ?? 0n), limit = most[`${a} ${token}`]; if (kept > 0n && !(limit === Infinity || kept <= (limit ?? -1n))) found.push(`${a} keeps ${kept} ${token}, the lines say ${limit ?? 'nothing'}`);
  }
  if (moved.handed && !handed) found.push(`the router hands ${moved.handed} ETH on, and no line says so`);
  for (const [key, n] of Object.entries(promised)) { const [a, token] = key.split(' '), got = moved.in[a]?.[token] ?? 0n; if ([SIGNER, S1, S2].includes(a) && got < n) found.push(`${a} is promised ${n} ${token} and receives ${got}`); }
  for (const [title, ...wanted] of moved.others) if (!shown.some((s) => s.title.startsWith(title) && wanted.every(([label, v]) => s.lines.some((l) => l.label === label && (l.value === v || person(l.value) === v))))) found.push(`no step says ${title}, ${wanted.map((x) => x.join(' ')).join(', ')}`);
  return found;
}
// What moved, from the events. With `traceTransfers` the node adds one for each movement of ETH. `others`: the step that
// has to say what happened to a position, an operator or a pool.
const TRANSFER = id('Transfer(address,address,uint256)'), APPROVAL = id('Approval(address,address,uint256)'), FOR_ALL = id('ApprovalForAll(address,address,bool)'), NEW_POOL = id('Initialize(bytes32,address,address,uint24,int24,address,uint160,int24)'), ETH_LOGS = '0x' + 'e'.repeat(40);
// The pool manager names the pool that liquidity goes into by the hash of its key, and the position by its number.
const POOL_MANAGER = '0x000000000004444c5dc75cb358380d2e3de08a90', WRAPPED = id('Deposit(address,uint256)');
const LIQUIDITY = id('ModifyLiquidity(bytes32,address,int24,int24,int256,bytes32)'), FEE_OF = Object.fromEntries(V4_POOLS.map((key) => [keccak256(enc([POOL], [key])), `${key[2] / 1e4}%`]));
// What the Across pool records of a deposit. Its depositor is the one that the pool on the other chain will obey.
const DEPOSIT = id('FundsDeposited(bytes32,bytes32,uint256,uint256,uint256,uint256,uint32,uint32,uint32,bytes32,bytes32,bytes32,bytes)');
const minute = (t) => new Date(Number(t) * 1000).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
function movements(logs) {
  const moved = { in: {}, out: {}, others: [] }, add = (o, a, t, n) => { (o[a] ??= {})[t] = (o[a][t] ?? 0n) + n; };
  const added = Object.fromEntries(logs.filter((l) => l.topics[0] === LIQUIDITY && '0x' + l.topics[2].slice(26) === MANAGER).map((l) => { const [lower, upper, , salt] = coder.decode(['int24', 'int24', 'int256', 'bytes32'], l.data); return [BigInt(salt), { pool: l.topics[1], lower, upper }]; }));
  const feeOf = (position) => FEE_OF[added[position]?.pool] ?? (() => { throw new Error(`position ${position}: its pool is not one that a plan names`); })();
  for (const l of logs) if (l.topics[0] === TRANSFER && l.topics.length === 3) {
    const token = l.address.toLowerCase() === ETH_LOGS ? 'ETH' : l.address.toLowerCase(), n = BigInt(l.data);
    const [from, to] = l.topics.slice(1).map((t) => '0x' + t.slice(26));
    add(moved.out, from, token, n); add(moved.in, to, token, n);
    if (token === 'ETH' && from === TO && to === MANAGER) moved.handed = (moved.handed ?? 0n) + n;
  } else {
    const [event, , ...rest] = l.topics, a = (t) => '0x' + t.slice(26), position = rest.length === 2 && ['Position', String(BigInt(rest[1]))];
    if (event === WRAPPED && l.address.toLowerCase() === WETH) add(moved.in, a(l.topics[1]), WETH, BigInt(l.data)); // wrapped by the contract, for itself
    if (event === NEW_POOL) { const [fee, , , price] = coder.decode(['uint24', 'int24', 'address', 'uint160', 'int24'], l.data); moved.others.push(['Create pool', ['Token', a(rest[0])], ['Token', a(rest[1])], ['Pool Fee', `${Number(fee) / 1e4}%`], ['Starting Price (sqrt, Q96)', String(price)]]); }
    if (event === DEPOSIT) {
      const [, token, , n, , fillDeadline, , recipient] = coder.decode(['bytes32', 'bytes32', 'uint256', 'uint256', 'uint32', 'uint32', 'uint32', 'bytes32', 'bytes32', 'bytes'], l.data);
      moved.others.push(['Bridge', ['Depositor (gets refund, can change recipient and amount)', a(l.topics[3])], ['Recipient on Destination', a(recipient)], ['Output on Destination', `${n} ${a(token)}`], ['Destination Chain', `chain ${BigInt(l.topics[1])}`], ['Refunded if Not Filled by', minute(fillDeadline)]]);
    }
    if (l.address.toLowerCase() !== MANAGER) continue;
    if (event === TRANSFER) moved.others.push(a(l.topics[1]) === ETH ? ['Create position', ['Position Owner', a(rest[0])], ['Pool Fee', feeOf(BigInt(rest[1]))], ['Lower Tick', String(added[BigInt(rest[1])].lower)], ['Upper Tick', String(added[BigInt(rest[1])].upper)]] : a(rest[0]) === ETH ? ['Close position', position] : ['Transfer position NFT', position, ['Recipient', a(rest[0])]]);
    if (event === APPROVAL) moved.others.push(['Approve position operator', position, ['Operator', a(rest[0])]]);
    if (event === FOR_ALL) moved.others.push(['Set operator for all NFTs', ['Operator', a(rest[0])], ['Access', BigInt(l.data) ? 'Grant' : 'Revoke']]);
  }
  return moved;
}

// --- run: ten plans in a request, three requests at a time -------------------------------------------------------
const router = new Interface(['function execute(bytes commands,bytes[] inputs,uint256 deadline)']);
const requests = [];
for (let left = Number(wanted); left > 0; left -= 10) {
  needs = { pools: new Set() };
  const plans = Array.from({ length: Math.min(10, left) }, (_, i) => { at = i; const value = pick(0n, 0n, 3n * 10n ** 17n, 10n ** 18n); return { value, input: direct ? managerCall() : router.encodeFunctionData('execute', [...plan(), FAR]) }; });
  requests.push({ plans, needs });
}
const n = { plans: 0, succeed: 0, revert: 0, refused: 0, different: 0 }, examples = [];
await Promise.all([0, 1, 2].map(async () => {
  while (requests.length) {
    const { plans, needs: before } = requests.shift(), calls = prepare(before);
    const blocks = plans.map((p) => ({ stateOverrides: state(), calls: [{ from: SIGNER, to: TO, value: toQuantity(p.value), data: p.input }] }));
    if (calls.length) blocks.unshift({ stateOverrides: { ...state(), [TRAP]: { code: TRAP_CODE, stateDiff: { [mapped(MAKER, 0)]: word(10n ** 30n) } } }, calls });
    const result = await rpc('eth_simulateV1', [{ blockStateCalls: blocks, validation: false, traceTransfers: true }, LATEST.number]);
    if (calls.length && result.shift().calls.some((x) => x.status !== '0x1')) throw new Error('a market or a position could not be made');
    result.forEach(({ calls: [r] }, i) => {
      const { value, input } = plans[i], done = r.status === '0x1'; n.plans++; n[done ? 'succeed' : 'revert']++;
      let shown; try { const r = render(descriptor, { from: SIGNER, to: TO, value, input }, env); shown = steps(r.intent, r.fields); }
      catch (e) { if (!(e instanceof Refused)) throw e; n.refused++; examples.push(`refused: ${e.message}`); return; }
      const found = done ? differences(shown, movements(r.logs)) : []; if (!found.length) return;
      n.different++; examples.push([found.join('; '), ...shown.map((s) => (s.mayFail ? '(may fail) ' : '') + s.lines.map((l) => `${l.label}: ${l.value}`).join(' · '))].join('\n      '));
    });
  }
}));
if (process.env.MUTATE && !touched) throw new Error('nothing to break in this descriptor');
console.log(`${which}${process.env.MUTATE ? `, broken on purpose (${process.env.MUTATE})` : ''}: ${n.plans} plans, ${n.succeed} succeed, ${n.revert} revert, ${n.refused} refused, ${n.different} different`);
for (const e of examples.slice(0, 3)) console.log('   ' + e);
if (!process.env.MUTATE && (n.refused || n.different)) process.exitCode = 1;
