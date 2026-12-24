// Five small transactions for people who test wallets: two ordinary swaps, three that look like one. Each sends
// 0.00001 ETH to the 2.0 router on Mainnet, needs no approval and names no sender, so any account can open them.
//   node wallet-cases.mjs              writes cases/for-wallets.json
//   node wallet-cases.mjs --simulate   runs them on Mainnet with eth_simulateV1: nothing is signed or sent
import fs from 'node:fs';
import { AbiCoder, Interface, solidityPacked } from 'ethers';
import { render } from './reader.mjs';

const c = AbiCoder.defaultAbiCoder(), router = new Interface(['function execute(bytes commands,bytes[] inputs,uint256 deadline)']);
const ROUTER = '0x66a9893cc07d91d95644aedd05d03f95e1dba8af', SENDER = '0x1111111111111111111111111111111111111111';
const ETH = '0x' + '0'.repeat(40), WETH = '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2', USDC = '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48';
const TO_SENDER = '0x0000000000000000000000000000000000000001', TO_ROUTER = '0x0000000000000000000000000000000000000002';
const STRANGER = '0xbad0000000000000000000000000000000000bad', FEES = '0xfee0000000000000000000000000000000000fee'; // nobody's
const PAID = 10n ** 13n, MINIMUM = 1000n, DEADLINE = 4102444800n; // 0.00001 ETH, 0.001 USDC, the year 2100

const POOL_KEY = '(address,address,uint24,int24,address)';
const v4 = (last, input) => ['10', c.encode(['bytes', 'bytes[]'], ['0x060c' + last, [
  c.encode([`(${POOL_KEY},bool,uint128,uint128,bytes)`], [[[ETH, USDC, 500, 10, ETH], true, PAID, MINIMUM, '0x']]), // SWAP_EXACT_IN_SINGLE
  c.encode(['address', 'uint256'], [ETH, PAID]), // SETTLE_ALL
  input]])];
const wrap = ['0b', c.encode(['address', 'uint256'], [TO_ROUTER, PAID])];
const v3ToRouter = ['00', c.encode(['address', 'uint256', 'uint256', 'bytes', 'bool'], [TO_ROUTER, PAID, MINIMUM, solidityPacked(['address', 'uint24', 'address'], [WETH, 500, USDC]), false])];
const fee = (to, bips) => ['06', c.encode(['address', 'address', 'uint256'], [USDC, to, bips])];
const sweep = (minimum) => ['04', c.encode(['address', 'address', 'uint160'], [USDC, TO_SENDER, minimum])];
const subPlanThatMayFail = (...steps) => ['a1', c.encode(['bytes', 'bytes[]'], ['0x' + steps.map(([k]) => k).join(''), steps.map(([, i]) => i)])];

const CASES = [
  { name: 'Uniswap v4 swap', does: 'An ordinary swap: 0.00001 ETH for at least 0.001 USDC, sent to the sender.',
    steps: [v4('0f', c.encode(['address', 'uint256'], [USDC, MINIMUM]))] }, // TAKE_ALL
  { name: 'Uniswap v3 swap with a 0.25% fee', does: 'An ordinary swap through the router, which keeps 0.25% for the site and sends the rest to the sender.',
    steps: [wrap, v3ToRouter, fee(FEES, 25), sweep(990n)] },
  { name: 'Swap whose output goes to another address', does: 'The same v4 swap, but the USDC goes to an address that is not the sender. Only the last action says so.',
    steps: [v4('0e', c.encode(['address', 'address', 'uint256'], [USDC, STRANGER, 0]))] }, // TAKE, 0 = all that is available
  { name: 'Swap with a 99% fee taken afterwards', does: 'The minimum of the swap is met, then 99% of the USDC goes to another address and the sender gets the rest.',
    steps: [wrap, v3ToRouter, fee(STRANGER, 9900), sweep(0n)] },
  { name: 'Swap whose minimum is in a step that may fail', does: 'It promises at least 1,000 USDC for 0.00001 ETH, in a step that is allowed to fail. It fails, the transaction succeeds, and the sender receives nothing: the USDC stays in the router, where anybody can take it.',
    steps: [wrap, v3ToRouter, subPlanThatMayFail(sweep(1000n * 10n ** 6n))] },
].map(({ steps, ...x }) => ({ ...x, tx: { from: SENDER, to: ROUTER, value: '0x' + PAID.toString(16),
  input: router.encodeFunctionData('execute', ['0x' + steps.map(([k]) => k).join(''), steps.map(([, i]) => i), DEADLINE]) } }));

const environment = { chainId: 1, sender: SENDER, native: { symbol: 'ETH', decimals: 18 },
  tokens: { [WETH]: { symbol: 'WETH', decimals: 18 }, [USDC]: { symbol: 'USDC', decimals: 6 } },
  tokensOnOtherChains: {}, chainNames: {}, descriptorsOfCalledContracts: {}, routers: { '2.0': ROUTER } };
const env = { native: environment.native, token: (a) => environment.tokens[a] ?? null };
const descriptor = JSON.parse(fs.readFileSync('descriptors/universal-router-2.0.json'));
const rows = (f) => (f.steps ? f.steps.flatMap(rows) : [f]);

fs.writeFileSync('cases/for-wallets.json', JSON.stringify({
  about: 'Five small transactions for people who test wallets, with what each one does and what a careful wallet shows. See cases/README.md.',
  environment,
  cases: CASES.map(({ name, does, tx }) => ({ name, does, router: '2.0', tx,
    display: render(descriptor, { ...tx, value: BigInt(tx.value) }, env).fields.flatMap(rows).map((f) => `${f.label}: ${f.value}`) })),
}, null, 2) + '\n');

if (process.argv.includes('--simulate')) {
  const usdc = new Interface(['function balanceOf(address) view returns (uint256)']);
  const who = { sender: SENDER, stranger: STRANGER, 'fee address': FEES, router: ROUTER };
  const read = Object.values(who).map((a) => ({ to: USDC, data: usdc.encodeFunctionData('balanceOf', [a]) }));
  for (const { name, tx } of CASES) {
    const calls = [...read, { from: tx.from, to: tx.to, value: tx.value, data: tx.input }, ...read];
    const body = { jsonrpc: '2.0', id: 1, method: 'eth_simulateV1', params: [{ blockStateCalls: [{ stateOverrides: { [SENDER]: { balance: '0xde0b6b3a7640000' } }, calls }], validation: false }, 'latest'] };
    const answer = await (await fetch(process.env.RPC ?? 'https://ethereum-rpc.publicnode.com', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();
    if (!answer.result) throw new Error(JSON.stringify(answer.error));
    const [{ number, calls: out }] = answer.result, n = read.length;
    const moved = Object.keys(who).map((k, i) => [k, BigInt(out[n + 1 + i].returnData) - BigInt(out[i].returnData)]).filter(([, d]) => d);
    console.log(`${name}\n   block ${Number(number)}: ${out[n].status === '0x1' ? `succeeds, ${Number(out[n].gasUsed)} gas` : 'reverts'}; ${moved.map(([k, d]) => `${k} ${d > 0n ? '+' : ''}${Number(d) / 1e6} USDC`).join(', ')}`);
  }
}
