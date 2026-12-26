// The calls in the registry tests of each descriptor. The real ones are those that cover most of what the sampled calls
// show. The others are built here, for what those do not show: a value that stands for something else, a function that
// nobody called. registry-tests.mjs turns both into test files.
import { AbiCoder, Interface } from 'ethers';
import { CHAINS, ROUTERS } from './gen.mjs';

// [chain, transaction]
export const REAL = {
  'universal-router-1.0': [
    [56, '0x753a001f0872e24f34358c0b9c27559a1800aa5b5cde1da4af23c8c53b71b425'],
  ],
  'universal-router-1.2': [
    [137, '0xa3b8b100b0bf8379aa5206c9399e625a42e9c957317e90b13fe69e9efa57da83'], [56, '0x2a9573456e19306910b059156103adc0700fc5a6c7f1a16820f483eb1c9a9b56'],
    [137, '0x0784ddadb9ef95cef23bc8b71d1a1887c26699b91e67627c65af3962c685e946'],
  ],
  'universal-router-2.0': [
    [57073, '0x334a40c067bb2503bb68f31e25423adf3ad52e26a8bdb96b8369335bc77d250b'], [57073, '0x1ddc6a425af1182d6073969d34234a78d640b1217d237fc40f274423a64dd515'],
    [1, '0xb954ebf2bbd37b0e1d8968a51cae7000c9646a4d19092c9303869c2bf7d3991c'], [42161, '0x8e1941dc3b8b1ee0e99d88eb2a419b549ddfdf8459203703fb339597e3dd1864'],
    [1, '0x42377d3c78f8b0e4c206c8633bd61559e06172976ed1eea13367a367fe883793'], [57073, '0xb9f528b8a262f684be515193d2340a6253edb09aa7d2433edf500d2d45b4fdf6'],
    [137, '0xb69f180c785c1c8c38f4ab2ae62d4194a0c4b44b93d8a5a540b68d3c8b3bf0e9'], [8453, '0xc2389bf91052a4149e41ab3ba5da1b3fe7ad9497c2a5d04fa6dac05b15800546'],
    [137, '0x1eb61fd50382e63d2834d3909e15be207b4904dda7afe17447d7395310dd98a3'], [1868, '0x5ae4491fe37116eddb744b82dae7ad79c14c896c3ce8d17823cdc2148ac1d177'],
    [8453, '0xa5cb43b59786ec4ece2522405ab912dcccb637860141dfb557290dbf14b393a4'],
  ],
  'universal-router-2.1': [
    [1, '0x48ba1135a20a0399b1edb577d7f0a30e198a846cecd2526c67233032af62133f'], [1, '0xdc64dd52ff3931e553b893ddaef63da50415b364cde0c03b10aeeb2d8c38ca97'],
    [1, '0xc6b7d235f9a76a79e67d49719101a360100bc95a093d356990beed7819f58b0d'], [8453, '0xbc95786c9dda18950844ddf62d329d71182292f318fd45b93421e654682fae7e'],
    [1, '0x50b04f583f57b127650661f8929fd2fb185c6fda6e5850a4e014498abb1f401a'], [1, '0x1d386e11fd3314ef1a349f39e1c67bad231af6719b9cbe08d16265319ebfd4df'],
    [137, '0x35e89f366225743b84029667938b949aa487c10a107ecb5c0590e254405a0716'], [42161, '0x84f54317adcbace99611258f2139403c036dcbd8446fb415f9f2dd38d01f0b99'],
    [1, '0x401eee839568820f52846ce86eb366748f89b5ed73a065ec3b8ee25efd78d909'], [1, '0xa8210242370b8a6888915c2fb90590422cb7c6bbfaf0b2dbb4625fdb8187a6b1'],
    [1, '0xabeef7d326661edba3d941df89036d219ed85aa90852e85898928e23baebd8b7'], [99901, '0x097d0a2e8beb873bfd5a7a9215a4ee41b29d2114456bf88ec2b380698d637c1a'],
    [480, '0xcbf61922571808d823a1d43765b76ec3cfb9bd1d288818dd2e75ac42fde35adf'], [57073, '0x7059a302591330292186c7c83ddc5850dd3b5c4bd36ba4ae5d57877535cfb8b1'],
  ],
  'universal-router-2.3': [], // no call was sent straight to it up to 24 December
  'v4-position-manager': [
    [57073, '0x454a49339407a5c8da9ace0d96733e952e832764a8185cc93bf61c714f99833a'], [1, '0x8eca0291e46217ac415b6ea4d583a8703d71316fbc868df964ac05377708a53e'],
    [8453, '0x90318aa622412837e685b910413aa29bfcc54a16dd55f17c7ca7585b5d9a8b22'], [1, '0x4a4e5e7a2c6c8ce46c3ccaac4caf351b33057fb25f1ae7fedfe7e2bb412bbdb1'],
    [1, '0xafe354d8b8d263d223b003350ac33f6c7255031fba0fd5294b71a4200e471a5b'], [1, '0xd2efcfc831c43cebc3d04baa2a3e6f9731783d9cb9ea081d7edcd795ea57b1d9'],
    [1, '0x0ef964fdadef3025f302917b637f360c8ee6bfe2f0b8a1d8f4d938ad3d92cd50'], [57073, '0xa107c1060f255f7f490c0d1f5343ea51d0b8cd1dbc824a0508cc95a45ad3a6cb'],
    [1, '0xcd7f577489c50e67b6b5707b7cf56647826cbc58ffa186824d1a59d97776dc8e'], [1, '0x3d7feb24d217fe9a9369eb53d73f335fabb6077d0c40511f082f604c5490e3ea'],
    [1, '0x4361aaf63dc12f2dbdce713e2c4e52c09993f335520a3f02e8a107996cd31f75'], [1, '0xa40fef2e2610b56ac05c11ff4c3237410b066665b4f7f297d97a6e3853e06bbb'],
    [57073, '0x2c508f4418d9edc7a03ba27c394c81bde267d9dee607c75efb5ef21beaca9a66'],
  ],
};

const c = AbiCoder.defaultAbiCoder(), encode = (types, ...values) => c.encode(types, values);
const ETH = '0x' + '0'.repeat(40), WETH = '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2', USDC = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48', DAI = '0x6B175474E89094C44Da98b954EedeAC495271d0F';
const USDC_ON_BASE = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', WETH_ON_BASE = '0x4200000000000000000000000000000000000006';
const SENDER = '0x' + '1'.padStart(40, '0'), SELF = '0x' + '2'.padStart(40, '0'); // what a contract maps to its caller and to itself
const [ME, OTHER, FEES, CONTRACT] = ['1', '2', '3', '4'].map((x) => '0x' + x.repeat(40)); // the signer, then three others
export const NAMES = { [ME]: 'My wallet', [OTHER]: 'Savings', [FEES]: 'Fee collector', [CONTRACT]: 'Example contract' }; // as in the wallet's own address book
const HELD = 1n << 255n, MAX160 = (1n << 160n) - 1n, MAX128 = (1n << 128n) - 1n, MAX48 = (1n << 48n) - 1n;
const DEADLINE = Date.UTC(2027, 0, 1) / 1000, LATER = Date.UTC(2027, 1, 1) / 1000;
const usdc = (n) => BigInt(n * 1e6), eth = (n) => usdc(n) * 10n ** 12n, dai = eth;
const HASH = '0x' + '11'.repeat(32), SIGNATURE = '0x' + '11'.repeat(65);

const POOL = '(address,address,uint24,int24,address)', HOPS = '(address,uint24,int24,address,bytes)[]', DETAILS = '(address,uint160,uint48,uint48)';
const hex = (codes) => '0x' + Buffer.from(codes).toString('hex');
const both = (list) => [hex(list.map(([code]) => code)), list.map(([, input]) => input)]; // the codes in one byte string, then the inputs
const packed = (route) => '0x' + route.map((x) => (typeof x === 'number' ? x.toString(16).padStart(6, '0') : x.slice(2))).join('');
const pool = (a, b, fee, hooks = ETH, spacing = 10) => [a, b, fee, spacing, hooks], hop = (token, fee, hooks = ETH, data = '0x') => [token, fee, 10, hooks, data];
const PRICE = (1n << 96n) / 24618n; // of ETH in USDC, about 1,650, as the square root that a pool wants

// The commands of a router, each as [code, input]. From 2.1 on, a swap also carries a price limit for each hop.
function commands(version) {
  const limits = version === '2.1' || version === '2.3', more = limits ? ['uint256[]'] : [], none = limits ? [[]] : [];
  const swap = (code, route) => (to, a, b, path, byUser = true) => [code, encode(['address', 'uint256', 'uint256', route, 'bool', ...more], to, a, b, route === 'bytes' ? packed(path) : path, byUser, ...none)];
  const three = (code, type = 'uint256') => (token, to, n) => [code, encode(['address', 'address', type], token, to, n)], two = (code) => (to, n) => [code, encode(['address', 'uint256'], to, n)];
  const single = `(${POOL},bool,uint128,uint128${limits ? ',uint256' : ''},bytes)`, multi = `(address,${HOPS}${limits ? ',uint256[]' : ''},uint128,uint128)`;
  const inOnePool = (code) => (key, zeroForOne, a, b, data = '0x') => [code, encode([single], [key, zeroForOne, a, b, ...(limits ? [0n] : []), data])], inMany = (code) => (token, path, a, b) => [code, encode([multi], [token, path, ...none, a, b])];
  const spender = ROUTERS[version][1][0], permitted = (token, amount, expiration) => [token, amount, expiration, 0];
  return {
    v3In: swap(0x00, 'bytes'), v3Out: swap(0x01, 'bytes'), v2In: swap(0x08, 'address[]'), v2Out: swap(0x09, 'address[]'),
    transferFrom: three(0x02, 'uint160'), sweep: three(0x04), transfer: three(0x05), portion: three(0x06), precisePortion: three(0x07), wrap: two(0x0b), unwrap: two(0x0c), unwrapExact: two(0x0f),
    balance: (owner, token, n) => [0x0e, encode(['address', 'address', 'uint256'], owner, token, n)],
    permit: (...one) => [0x0a, encode([`(${DETAILS},address,uint256)`, 'bytes'], [permitted(...one), spender, DEADLINE], SIGNATURE)],
    permitBatch: (...many) => [0x03, encode([`(${DETAILS}[],address,uint256)`, 'bytes'], [many.map((x) => permitted(...x)), spender, DEADLINE], SIGNATURE)],
    transferBatch: (...many) => [0x0d, encode(['(address,address,uint160,address)[]'], many.map(([to, n, token]) => [ME, to, n, token]))],
    subPlan: (...list) => [0x21, encode(['bytes', 'bytes[]'], ...both(list))], mayFail: ([code, input]) => [code | 0x80, input],
    ignoredBit: ([code, input]) => [code | (version === '1.0' ? 0x20 : 0x40), input], // up to 2.0, a bit of the command that the router does not read
    // inside V4_SWAP
    v4: (...actions) => [0x10, encode(['bytes', 'bytes[]'], ...both(actions))],
    exactIn: inOnePool(0x06), exactInMany: inMany(0x07), exactOut: inOnePool(0x08), exactOutMany: inMany(0x09),
    settle: (token, n, byUser = true) => [0x0b, encode(['address', 'uint256', 'bool'], token, n, byUser)], settleAll: two(0x0c), take: three(0x0e), takeAll: two(0x0f), takePortion: three(0x10),
    newPool: (key, price) => [0x13, encode([POOL, 'uint160'], key, price)],
    deposit: (o) => [0x40, encode(['(address,address,address,address,uint256,uint256,uint256,address,uint32,uint32,uint32,bytes,bool)'],
      [o.owner ?? ME, o.to ?? ME, o.token, o.arrives, o.amount, o.least, 8453n, ETH, DEADLINE - 1200, DEADLINE + 3600, 0, o.message ?? '0x', o.native ?? false])],
    resolve: (from, context) => [0x15, encode(['address', 'bytes'], from, context)], v4Fee: (key) => [0x16, encode([POOL], key)], v3Fee: (address) => [0x17, encode(['address'], address)],
  };
}

// --- the position managers ---------------------------------------------------------------------------------------
const v3Positions = new Interface(['function permit(address,uint256,uint256,uint8,bytes32,bytes32)', 'function decreaseLiquidity((uint256,uint128,uint256,uint256,uint256))', 'function collect((uint256,address,uint128,uint128))', 'function burn(uint256)']);
const v4Positions = new Interface(['function modifyLiquidities(bytes,uint256)', 'function multicall(bytes[])', `function initializePool(${POOL},uint160)`,
  `function permit(address,(${DETAILS},address,uint256),bytes)`, `function permitBatch(address,(${DETAILS}[],address,uint256),bytes)`, 'function permit(address,uint256,uint256,uint256,bytes)', 'function permitForAll(address,address,bool,uint256,uint256,bytes)',
  'function approve(address,uint256)', 'function setApprovalForAll(address,bool)', 'function transferFrom(address,address,uint256)', 'function safeTransferFrom(address,address,uint256)', 'function safeTransferFrom(address,address,uint256,bytes)', 'function revokeNonce(uint256)', 'function subscribe(uint256,address,bytes)', 'function unsubscribe(uint256)']);
const PERMIT_TOKEN = v4Positions.fragments[3].format('sighash'), PERMIT_POSITION = v4Positions.fragments[5].format('sighash');
const [SAFE_TRANSFER, SAFE_TRANSFER_WITH_DATA] = v4Positions.fragments.filter((f) => f.name === 'safeTransferFrom').map((f) => f.format('sighash'));
const V4_POSITIONS = CHAINS[1].v4PositionManager;
const position = (name, ...args) => v4Positions.encodeFunctionData(name, args), liquidity = (...actions) => position('modifyLiquidities', encode(['bytes', 'bytes[]'], ...both(actions)), DEADLINE);
// The actions of modifyLiquidities, each as [code, input].
const m = {
  mint: (key, max0, max1, owner, data = '0x') => [0x02, encode([POOL, 'int24', 'int24', 'uint256', 'uint128', 'uint128', 'address', 'bytes'], key, -204000, -200000, 10n ** 15n, max0, max1, owner, data)],
  add: (id, n, max0, max1, data = '0x') => [0x00, encode(['uint256', 'uint256', 'uint128', 'uint128', 'bytes'], id, n, max0, max1, data)], remove: (id, n, min0, min1, data = '0x') => [0x01, encode(['uint256', 'uint256', 'uint128', 'uint128', 'bytes'], id, n, min0, min1, data)],
  burn: (id, min0, min1, data = '0x') => [0x03, encode(['uint256', 'uint128', 'uint128', 'bytes'], id, min0, min1, data)], addOpen: (id, max0, max1, data = '0x') => [0x04, encode(['uint256', 'uint128', 'uint128', 'bytes'], id, max0, max1, data)],
  mintOpen: (key, max0, max1, owner, data = '0x') => [0x05, encode([POOL, 'int24', 'int24', 'uint128', 'uint128', 'address', 'bytes'], key, -204000, -200000, max0, max1, owner, data)],
  settle: (token, n, byUser = true) => [0x0b, encode(['address', 'uint256', 'bool'], token, n, byUser)], settlePair: (a, b) => [0x0d, encode(['address', 'address'], a, b)],
  take: (token, to, n) => [0x0e, encode(['address', 'address', 'uint256'], token, to, n)], takePair: (a, b, to) => [0x11, encode(['address', 'address', 'address'], a, b, to)],
  closeCurrency: (token) => [0x12, encode(['address'], token)], clear: (token, n) => [0x13, encode(['address', 'uint256'], token, n)], sweep: (token, to) => [0x14, encode(['address', 'address'], token, to)],
  wrap: (n) => [0x15, encode(['uint256'], n)], unwrap: (n) => [0x16, encode(['uint256'], n)],
};

const calls = new Interface(['function execute(bytes,bytes[])', 'function execute(bytes,bytes[],uint256)', 'function executeSigned(bytes,bytes[],bytes32,bytes32,bool,bytes32,bytes,uint256)']);
const [PLAIN, WITH_DEADLINE, SIGNED] = calls.fragments.map((f) => ({ f, after: { 2: [], 3: [DEADLINE], 8: [HASH, HASH, true, HASH, SIGNATURE, DEADLINE] }[f.inputs.length] }));
function routerCalls(version) {
  const to = ROUTERS[version][1][0], first = version === '1.0', withV4 = version >= '2', from21 = version >= '2.1', from23 = version === '2.3', out = [];
  const x = commands(version);
  // `content`: what the description says is in the plan, when it is too long to list
  const add = (list, { value = 0n, form = WITH_DEADLINE, note, content } = {}) => out.push({ chainId: 1, from: ME, to, value, note, content, input: calls.encodeFunctionData(form.f, [...both(list), ...form.after]) });

  add([x.wrap(SELF, eth(0.5)), x.v3Out(SENDER, usdc(750), eth(0.5), [USDC, 500, WETH], false), x.unwrap(SENDER, 0n)], { value: eth(0.5), form: PLAIN });
  add([x.mayFail(x.permit(USDC, MAX160, MAX48)), x.v3In(SELF, usdc(1600), 0n, [USDC, 500, WETH, 3000, DAI]), x.portion(DAI, FEES, 25n), x.sweep(DAI, SENDER, dai(1580))]);
  add([x.mayFail(x.permit(USDC, usdc(5000), LATER)), x.permit(DAI, dai(100), 0n), x.v2In(OTHER, dai(100), usdc(99), [DAI, USDC])], { form: PLAIN });
  add([x.permitBatch([USDC, usdc(5000), LATER], [DAI, MAX160, 0], [WETH, eth(2), MAX48]), x.v2In(SELF, dai(1600), eth(0.95), [DAI, WETH]), x.v2Out(SENDER, usdc(500), eth(0.31), [WETH, USDC]), x.unwrap(OTHER, eth(0.95))]);
  add([x.transferFrom(USDC, first ? to : SELF, usdc(1600)), x.v3In(SELF, HELD, eth(0.95), [USDC, 500, WETH], false), x.v2In(SELF, 0n, dai(1500), [WETH, DAI], false), x.v2In(SENDER, HELD, usdc(1490), [DAI, USDC], false),
    x.transfer(WETH, OTHER, HELD), x.transfer(ETH, OTHER, eth(0.1)), x.wrap(SENDER, HELD)], { value: eth(0.2), note: 'amounts that stand for a balance' });
  add([x.v3In(SENDER, HELD, eth(0.95), [USDC, 500, WETH]), x.v2In(SENDER, HELD, dai(1500), [WETH, DAI]), x.v3Out(SENDER, eth(1), HELD, [WETH, 500, USDC]), x.v2Out(SENDER, eth(1), HELD, [USDC, WETH])], { note: 'nothing limits what the signer pays' });
  add([x.transferFrom(USDC, SENDER, usdc(100)), x.transferFrom(USDC, OTHER, usdc(100)), x.transferBatch([OTHER, usdc(100), USDC], [SENDER, dai(50), DAI], [SELF, dai(50), DAI])],
    { note: from23 ? undefined : `0x...01 is an address like any other ${first ? 'here' : 'in the batch'}` });
  add([x.v3Out(SELF, eth(0.5), usdc(850), [WETH, 500, USDC]), x.v2Out(SELF, eth(0.5), usdc(850), [USDC, WETH], false), x.unwrap(SELF, eth(1)), x.portion(ETH, SELF, 25n), x.portion(ETH, SENDER, 25n),
    ...(from21 ? [x.precisePortion(ETH, SELF, 25n * 10n ** 14n), x.precisePortion(ETH, SENDER, 25n * 10n ** 14n)] : []), x.transfer(ETH, SELF, eth(0.1)), x.transfer(ETH, SENDER, eth(0.1)), x.sweep(ETH, SELF, eth(0.8))], { note: 'each to the router or to the signer' });
  if (!withV4) add([x.ignoredBit(x.v3In(SENDER, usdc(1600), eth(0.95), [USDC, 500, WETH]))], { note: 'with a bit that the router ignores' });
  if (!first) {
    add([x.mayFail(x.balance(from23 ? SENDER : ME, USDC, usdc(100))), x.balance(SELF, DAI, dai(1)), x.subPlan(x.v3In(SENDER, usdc(1600), eth(0.95), [USDC, 500, WETH])),
      x.mayFail(x.subPlan(x.v2In(SELF, dai(1600), 0n, [DAI, WETH]), x.mayFail(x.balance(OTHER, WETH, eth(1))), x.sweep(WETH, SENDER, eth(0.95))))]);
  }
  if (withV4) {
    add([x.v4(x.exactIn(pool(ETH, USDC, 500, CONTRACT), true, eth(0.5), usdc(800), '0x1234'), x.settleAll(ETH, eth(0.5)), x.takePortion(USDC, FEES, 25n), x.takeAll(USDC, usdc(798)))], { value: eth(0.5) });
    add([x.v4(x.exactInMany(DAI, [hop(USDC, 100), hop(ETH, 500, CONTRACT, '0x1234')], dai(1600), eth(0.95)), x.settle(DAI, 0n), x.take(ETH, SENDER, 0n))]);
    add([x.v4(x.exactOut(pool(DAI, USDC, 100, CONTRACT), false, dai(500), usdc(502), '0x1234'), x.settle(USDC, usdc(502)), x.take(DAI, OTHER, dai(500)))]);
    add([x.v4(x.exactOutMany(USDC, [hop(DAI, 3000), hop(ETH, 100, CONTRACT, '0x1234')], usdc(500), dai(505)), x.settleAll(DAI, dai(505)), x.takeAll(USDC, usdc(500)))]);
    add([x.v4(x.settle(USDC, HELD, false), x.settle(DAI, HELD), x.exactIn(pool(ETH, USDC, 500), false, 0n, eth(0.95)), x.exactInMany(ETH, [hop(USDC, 500), hop(DAI, 100)], 0n, dai(1500)), x.exactOut(pool(ETH, USDC, 500), true, 0n, MAX128),
      x.exactOutMany(DAI, [hop(USDC, 100)], 0n, MAX128), x.settleAll(USDC, HELD), x.take(DAI, SELF, 0n))], { note: 'amounts that stand for what is open, and maximums that limit nothing' });
    add([x.v4(x.exactIn(pool(ETH, USDC, 500), true, 0n, usdc(1500)), x.exactIn(pool(ETH, USDC, 500), false, usdc(1600), eth(0.95)), x.exactOut(pool(ETH, USDC, 500), false, 0n, MAX128), x.exactOut(pool(ETH, USDC, 500), false, eth(1), usdc(1700)),
      x.exactOut(pool(ETH, USDC, 500), true, usdc(1600), eth(1)))], { note: 'both directions of a pool' });
    add([x.v4(x.settle(ETH, 0n), x.settle(ETH, eth(0.5)), x.settle(ETH, eth(0.5), false), x.exactInMany(ETH, [hop(USDC, 500)], eth(0.5), usdc(800)), x.exactOutMany(USDC, [hop(ETH, 500)], usdc(800), eth(0.5)), x.exactOutMany(ETH, [hop(USDC, 500)], 0n, usdc(1700)),
      x.exactOutMany(ETH, [hop(USDC, 500)], eth(1), usdc(1700)), x.take(ETH, SELF, eth(0.5)), x.takePortion(ETH, SELF, 25n), x.takePortion(USDC, SENDER, 25n), x.takeAll(ETH, eth(0.5)))], { value: eth(1), note: 'in the native currency' });
    add([x.newPool(pool(ETH, USDC, 0x800000, CONTRACT, 60), PRICE), x.mayFail(x.newPool(pool(DAI, USDC, 100), (1n << 96n) / 1000000n))]);
    // a v3 position becomes one of v4
    const ID = 1234567n, position = (name, ...args) => v3Positions.encodeFunctionData(name, args);
    add([[0x11, position('permit', to, ID, DEADLINE, 27, HASH, HASH)], [0x12, position('decreaseLiquidity', [ID, 10n ** 15n, eth(0.49), usdc(790), DEADLINE])], [0x12, position('collect', [ID, V4_POSITIONS, MAX128, MAX128])], [0x12, position('burn', ID)],
      [0x14, liquidity(m.mint(pool(USDC, WETH, 500), usdc(800), eth(0.5), ME), m.settle(USDC, HELD, false), m.settle(WETH, HELD, false), m.sweep(USDC, ME), m.sweep(WETH, ME))]]);
    add([x.transferFrom(USDC, V4_POSITIONS, usdc(1000)), [0x14, liquidity(m.settle(USDC, usdc(500), false), m.clear(USDC, usdc(1)), m.settle(USDC, HELD, false), m.closeCurrency(USDC))]], { form: PLAIN, note: 'the caller of the position manager is the router' });
    // Before 0x14 comes a line that no other command has, and it depends on the whole byte of the command: so each of them, with each
    // of the bits that change nothing in what the step does.
    const every = [x.v3In(SENDER, usdc(1600), eth(0.95), [USDC, 500, WETH]), x.v3Out(SENDER, eth(0.5), usdc(850), [WETH, 500, USDC]), x.transferFrom(USDC, SELF, usdc(100)), x.permitBatch([USDC, usdc(5000), LATER]), x.sweep(USDC, SENDER, 0n), x.transfer(USDC, SENDER, usdc(100)),
      x.portion(USDC, FEES, 25n), x.v2In(SENDER, dai(1600), eth(0.95), [DAI, WETH]), x.v2Out(SENDER, eth(0.5), dai(850), [DAI, WETH]), x.permit(USDC, usdc(5000), LATER), x.wrap(SELF, eth(0.5)), x.unwrap(SENDER, eth(0.5)), x.transferBatch([SELF, usdc(100), USDC]), x.balance(ME, USDC, usdc(100)),
      x.v4(x.settleAll(USDC, usdc(100))), [0x11, position('permit', to, ID, DEADLINE, 27, HASH, HASH)], [0x12, position('burn', ID)], x.newPool(pool(DAI, USDC, 100), (1n << 96n) / 1000000n), [0x14, liquidity(m.sweep(ETH, ME))], x.subPlan(x.sweep(ETH, SENDER, 0n)),
      ...(from21 ? [x.precisePortion(USDC, FEES, 25n * 10n ** 14n), x.deposit({ token: USDC, arrives: USDC_ON_BASE, amount: usdc(1000), least: usdc(999) })] : []), ...(from23 ? [x.unwrapExact(SENDER, eth(0.25)), x.resolve(CONTRACT, '0x'), x.v4Fee(pool(ETH, USDC, 500)), x.v3Fee(CONTRACT)] : [])];
    add(every.map(x.mayFail), { form: from21 ? SIGNED : PLAIN, content: 'every command, allowed to fail' });
    if (!from21) for (const [bits, content] of [[x.ignoredBit, 'every command, with a bit that the router ignores'], [(step) => x.mayFail(x.ignoredBit(step)), 'every command, allowed to fail, with a bit that the router ignores']]) add(every.map(bits), { content });
  }
  if (from21) {
    add([x.v3In(SELF, usdc(1600), 0n, [USDC, 500, WETH]), x.mayFail(x.precisePortion(WETH, FEES, 25n * 10n ** 14n)), x.sweep(WETH, SENDER, eth(0.95))], { form: SIGNED });
    add([x.deposit({ token: USDC, arrives: USDC_ON_BASE, amount: usdc(1000), least: usdc(999) })]);
    add([x.deposit({ token: WETH, arrives: WETH_ON_BASE, amount: eth(0.5), least: eth(0.4995), native: true })], { value: eth(0.5), form: SIGNED, note: 'the native currency' });
    add([x.deposit({ token: USDC, arrives: USDC_ON_BASE, amount: HELD, least: usdc(999), to: CONTRACT, owner: OTHER, message: '0x1234' }), x.deposit({ token: WETH, arrives: WETH_ON_BASE, amount: HELD, least: eth(0.4995), native: true })], { note: 'all that the router holds, and another depositor' });
  }
  if (from23) {
    add([x.resolve(CONTRACT, '0x1234'), x.transferFrom(USDC, SELF, MAX128), x.v3In(SELF, MAX128, eth(0.95), [USDC, 500, WETH], false), x.v3Out(SENDER, MAX128, dai(1000), [USDC, 100, DAI]), x.v2In(SENDER, MAX128, dai(1500), [WETH, DAI]),
      x.v2Out(SENDER, MAX128, dai(1000), [DAI, USDC]), x.transfer(ETH, OTHER, MAX128), x.transferBatch([SELF, MAX128, USDC]), x.wrap(SELF, MAX128), x.unwrapExact(SENDER, MAX128)], { note: 'an amount read while the call runs' });
    add([x.resolve(CONTRACT, '0x'), x.v4(x.settle(USDC, MAX128), x.settle(ETH, MAX128, false), x.exactIn(pool(ETH, USDC, 500), false, MAX128, eth(0.95)), x.exactIn(pool(ETH, USDC, 500), true, MAX128, usdc(1500)), x.exactInMany(ETH, [hop(DAI, 100)], MAX128, dai(1500)),
      x.exactOut(pool(ETH, USDC, 500), true, MAX128, eth(1)), x.exactOut(pool(ETH, USDC, 500), false, MAX128, usdc(1700)), x.exactOutMany(ETH, [hop(USDC, 100)], MAX128, usdc(1700)), x.take(ETH, SENDER, MAX128)),
      x.deposit({ token: USDC, arrives: USDC_ON_BASE, amount: MAX128, least: usdc(999) }), x.deposit({ token: WETH, arrives: WETH_ON_BASE, amount: MAX128, least: eth(0.4995), native: true })], { note: 'an amount read while the call runs' });
    add([x.unwrapExact(SENDER, eth(0.25)), x.unwrapExact(OTHER, eth(0.25)), x.unwrapExact(SELF, eth(0.25))]);
    add([x.v4Fee(pool(ETH, USDC, 500, CONTRACT)), x.v4Fee(pool(DAI, USDC, 100)), x.v3Fee(CONTRACT)]);
  }
  return out;
}

function positionCalls() {
  const out = [], ID = 123456n, key = pool(ETH, USDC, 500), add = (input, { value = 0n, note } = {}) => out.push({ chainId: 1, from: ME, to: V4_POSITIONS, value, input, note });
  const allow = (token, amount, expiration) => position(PERMIT_TOKEN, ME, [[token, amount, expiration, 0], V4_POSITIONS, DEADLINE], SIGNATURE), batch = position('permitBatch', ME, [[[USDC, usdc(1600), 0, 0], [DAI, MAX160, MAX48, 0]], V4_POSITIONS, DEADLINE], SIGNATURE);
  const alone = [position('initializePool', pool(ETH, USDC, 0x800000, CONTRACT, 60), PRICE), allow(USDC, usdc(1600), LATER), batch, position(PERMIT_POSITION, OTHER, ID, DEADLINE, 5n, SIGNATURE), position('permitForAll', ME, OTHER, true, DEADLINE, 5n, SIGNATURE),
    position('revokeNonce', 5n), position('subscribe', ID, CONTRACT, '0x1234'), position('unsubscribe', ID)];
  for (const input of alone) add(input);
  add(position('multicall', alone), { value: eth(0.1), note: 'each call shows the ETH' });
  add(position('multicall', [position('initializePool', pool(DAI, USDC, 100), (1n << 96n) / 1000000n), allow(DAI, MAX160, MAX48), allow(USDC, usdc(1600), 0), position(PERMIT_POSITION, ETH, ID, DEADLINE, 5n, SIGNATURE), position('approve', OTHER, ID), position('setApprovalForAll', OTHER, true),
    position('transferFrom', ME, OTHER, ID), position(SAFE_TRANSFER, ME, OTHER, ID), position(SAFE_TRANSFER_WITH_DATA, ME, OTHER, ID, '0x')]), { note: 'no ETH' });
  add(position('approve', ETH, ID), { note: 'nobody' });
  add(position('setApprovalForAll', OTHER, false));
  add(liquidity(m.add(ID, 10n ** 15n, eth(0.5), usdc(800), '0x1234'), m.addOpen(ID, eth(0.5), usdc(800), '0x1234'), m.addOpen(ID, eth(0.5), usdc(800)), m.closeCurrency(ETH), m.clear(USDC, usdc(1)), m.clear(ETH, HELD), m.sweep(ETH, SENDER), m.sweep(USDC, SELF)), { value: eth(0.5) });
  add(liquidity(m.wrap(0n), m.wrap(HELD), m.wrap(eth(0.5)), m.unwrap(0n), m.unwrap(HELD), m.unwrap(eth(0.5)), m.settle(USDC, HELD, false), m.settle(USDC, HELD), m.settle(USDC, 0n), m.settle(ETH, 0n), m.settle(ETH, eth(0.5)), m.settle(ETH, eth(0.5), false), m.take(ETH, SENDER, 0n), m.take(ETH, SELF, eth(0.5))), { value: eth(0.5), note: 'amounts that stand for what is owed or held' });
  add(liquidity(m.mint(pool(DAI, USDC, 100, CONTRACT), dai(800), usdc(800), SENDER, '0x1234'), m.mint(key, MAX128, MAX128, SELF), m.mintOpen(pool(ETH, USDC, 0x800000, CONTRACT), MAX128, MAX128, OTHER, '0x1234'), m.mintOpen(key, eth(0.5), usdc(800), SELF), m.mintOpen(key, eth(0.5), usdc(800), SENDER), m.settlePair(ETH, USDC), m.settlePair(USDC, ETH)), { value: eth(0.5) });
  add(liquidity(m.remove(ID, 10n ** 15n, eth(0.49), usdc(790), '0x1234'), m.burn(ID, eth(0.49), usdc(790), '0x1234'), m.takePair(ETH, USDC, OTHER), m.takePair(ETH, USDC, SENDER), m.takePair(USDC, ETH, SELF)));
  return out;
}

export const BUILT = {
  ...Object.fromEntries(Object.keys(ROUTERS).map((v) => [`universal-router-${v}`, routerCalls(v)])),
  'v4-position-manager': positionCalls(),
};
