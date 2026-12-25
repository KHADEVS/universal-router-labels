// An Across deposit whose `depositor` is somebody else: what the screen shows, and what the deployed pools do with it.
// Nothing is sent. Mainnet is simulated with eth_simulateV1, and Base, where the deposit is filled, with eth_call. The
// stranger is a key made here: it signs one message in memory and holds nothing.
//
//   node across-owner.mjs [2.1.2 | 2.3.1]
//
// The deposit: 1 ETH from the signer, for 0.999 WETH to the signer on Base. Three plans show the same lines but one:
//   A. the depositor is the stranger, who is also the only relayer allowed until the fill deadline;
//   B. the depositor is the signer, with the same relayer;
//   C. the depositor is the stranger, and anybody may relay.
// Then D, a deposit that names no output token. The script ends with an error if a pool no longer answers as the
// README says (point 18).
import fs from 'node:fs';
import { AbiCoder, Interface, Wallet, concat, keccak256, toBeHex, toQuantity, zeroPadValue } from 'ethers';
import { render, Refused } from './reader.mjs';

const MAINNET = process.env.RPC ?? 'https://ethereum-rpc.publicnode.com', BASE = process.env.BASE_RPC ?? 'https://base-rpc.publicnode.com';
const ROUTERS = { '2.1.2': ['2.1', '0x23617e59a5925b2a4bf75d73ff6711cd0b29de85'], '2.3.1': ['2.3', '0x0000000000f3c8b616435bd4cf6fd1486afd02c8'] };
const which = process.argv[2] ?? '2.1.2';
if (!ROUTERS[which]) throw new Error(`one of ${Object.keys(ROUTERS).join(', ')}`);
const [version, ROUTER] = ROUTERS[which];
const WETH = '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2', WETH_BASE = '0x4200000000000000000000000000000000000006', NOBODY = '0x' + '0'.repeat(40);
const SIGNER = '0x00000000000000000000000000000000c0ffee01', OTHER = '0x00000000000000000000000000000000c0ffee02', stranger = Wallet.createRandom();
const ONE = 10n ** 18n, OUT = 999n * 10n ** 15n;

async function rpc(url, method, params) {
  const j = await (await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(45000) })).json();
  if (j.error) throw Object.assign(new Error(j.error.message), { data: j.error.data });
  return j.result;
}
const coder = AbiCoder.defaultAbiCoder(), b32 = (a) => zeroPadValue(a, 32), short = (word) => '0x' + word.slice(26);
const DEPOSIT = '(address depositor,address recipient,address inputToken,address outputToken,uint256 inputAmount,uint256 outputAmount,uint256 destinationChainId,address exclusiveRelayer,uint32 quoteTimestamp,uint32 fillDeadline,uint32 exclusivityDeadline,bytes message,bool useNative)';
const RELAY = '(bytes32 depositor,bytes32 recipient,bytes32 exclusiveRelayer,bytes32 inputToken,bytes32 outputToken,uint256 inputAmount,uint256 outputAmount,uint256 originChainId,uint256 depositId,uint32 fillDeadline,uint32 exclusivityDeadline,bytes message)';
const router = new Interface(['function execute(bytes commands,bytes[] inputs,uint256 deadline)', 'function SPOKE_POOL() view returns (address)']);
const pool = new Interface([
  'event FundsDeposited(bytes32 inputToken,bytes32 outputToken,uint256 inputAmount,uint256 outputAmount,uint256 indexed destinationChainId,uint256 indexed depositId,uint32 quoteTimestamp,uint32 fillDeadline,uint32 exclusivityDeadline,bytes32 indexed depositor,bytes32 recipient,bytes32 exclusiveRelayer,bytes message)',
  `function fillRelay(${RELAY} relayData,uint256 repaymentChainId,bytes32 repaymentAddress)`, `function requestSlowFill(${RELAY} relayData)`,
  `function fillRelayWithUpdatedDeposit(${RELAY} relayData,uint256 repaymentChainId,bytes32 repaymentAddress,uint256 updatedOutputAmount,bytes32 updatedRecipient,bytes updatedMessage,bytes depositorSignature)`,
  'function fillDeadlineBuffer() view returns (uint32)', 'error InvalidDepositorSignature()', 'error NotExclusiveRelayer()', 'error NoSlowFillsInExclusivityWindow()']);
const weth = new Interface(['function balanceOf(address) view returns (uint256)', 'function allowance(address,address) view returns (uint256)']);
const read = async (url, to, abi, name, args = [], ...more) => abi.decodeFunctionResult(name, await rpc(url, 'eth_call', [{ to, data: abi.encodeFunctionData(name, args) }, 'latest', ...more]))[0];

// The pools are those the routers name. Router 2.3.1 has the same address on Base.
const head = await rpc(MAINNET, 'eth_getBlockByNumber', ['latest', false]), NOW = Number(head.timestamp);
const poolMainnet = (await read(MAINNET, ROUTER, router, 'SPOKE_POOL')).toLowerCase(), poolBase = (await read(BASE, ROUTERS['2.3.1'][1], router, 'SPOKE_POOL')).toLowerCase();
const DEADLINE = NOW + Math.min(Number(await read(MAINNET, poolMainnet, pool, 'fillDeadlineBuffer')), 3 * 3600) - 600; // the pool refuses one too far ahead
console.log(`router ${which}, Mainnet block ${Number(head.number)}; its pool ${poolMainnet}, the pool on Base ${poolBase}; the stranger ${stranger.address}`);

// --- the screen, and Mainnet --------------------------------------------------------------------------------------
const descriptor = JSON.parse(fs.readFileSync(new URL(`descriptors/universal-router-${version}.json`, import.meta.url)));
const env = { native: { symbol: 'ETH', decimals: 18 }, token: (a, chain) => (chain !== undefined && a === WETH_BASE ? { symbol: 'WETH', decimals: 18 } : null), chain: (n) => ({ 8453: 'Base' })[n] };
const rows = (f) => (f.steps ? f.steps.flatMap(rows) : [f]);
const plan = (depositor, relayer, output = WETH_BASE) => router.encodeFunctionData('execute', ['0x40', [coder.encode([DEPOSIT], [[depositor, SIGNER, WETH, output, ONE, OUT, 8453n, relayer, NOW - 12, DEADLINE, relayer === NOBODY ? 0 : DEADLINE, '0x', true]])], BigInt(NOW + 1800)]);
const screen = (input) => render(descriptor, { from: SIGNER, to: ROUTER, value: ONE, input }, env).fields.flatMap(rows).map((f) => `${f.label}: ${f.value}`).join(' · ');
const onMainnet = async (input) => (await rpc(MAINNET, 'eth_simulateV1', [{ blockStateCalls: [{ stateOverrides: { [SIGNER]: { balance: toQuantity(10n * ONE) } }, calls: [{ from: SIGNER, to: ROUTER, value: toQuantity(ONE), data: input }] }], validation: false }, head.number]))[0].calls[0];
async function deposit(title, depositor, relayer) {
  const input = plan(depositor, relayer);
  console.log(`\n${title}\n   the screen   ${screen(input)}`);
  const r = await onMainnet(input);
  const log = r.status === '0x1' && r.logs.find((l) => l.address.toLowerCase() === poolMainnet && l.topics[0] === pool.getEvent('FundsDeposited').topicHash);
  if (!log) throw new Error('Mainnet does not take this deposit');
  const a = pool.parseLog(log).args;
  console.log(`   Mainnet      the pool takes the ETH: deposit ${a.depositId}, depositor ${short(a.depositor)}, recipient ${short(a.recipient)}`);
  return [a.depositor, a.recipient, a.exclusiveRelayer, a.inputToken, a.outputToken, a.inputAmount, a.outputAmount, 1n, a.depositId, a.fillDeadline, a.exclusivityDeadline, a.message];
}

// --- Base -----------------------------------------------------------------------------------------------------------
// Whoever fills holds the WETH and has approved the pool: simulated state. Balances are in slot 3 of WETH9 and in slot 0
// of the newer contract of the OP chains, so both are set, and the balance is read back.
const slot = (key, at) => keccak256(concat([b32(key), typeof at === 'number' ? toBeHex(at, 32) : at]));
const funded = (a) => ({ [WETH_BASE]: { stateDiff: Object.fromEntries([[3, 4], [0, 1]].flatMap(([balances, allowances]) => [[slot(a, balances), toBeHex(ONE, 32)], [slot(poolBase, slot(a, allowances)), toBeHex(ONE, 32)]])) } });
for (const a of [OTHER, stranger.address]) if (await read(BASE, WETH_BASE, weth, 'balanceOf', [a], funded(a)) !== ONE || await read(BASE, WETH_BASE, weth, 'allowance', [a, poolBase], funded(a)) !== ONE) throw new Error('the WETH of Base keeps its balances elsewhere');
// A contract that answers every call with the value that says "this signature is mine" (EIP-1271): 0x1626ba7e.
const ANY_SIGNATURE = '0x631626ba7e60e01b60005260206000f3';
const TYPES = { UpdateDepositDetails: [{ name: 'depositId', type: 'uint256' }, { name: 'originChainId', type: 'uint256' }, { name: 'updatedOutputAmount', type: 'uint256' }, { name: 'updatedRecipient', type: 'bytes32' }, { name: 'updatedMessage', type: 'bytes' }] };
async function onBase(what, from, data, expected, state = {}) {
  let got = 'ACCEPTED';
  try { await rpc(BASE, 'eth_call', [{ from, to: poolBase, data }, 'latest', { ...funded(from), ...state }]); } catch (e) { got = `refused, ${(e.data && e.data !== '0x' && pool.parseError(e.data)?.name) || e.message}`; }
  console.log(`   Base         ${what}: ${got}${got.endsWith(expected) ? '' : `   <-- not "${expected}"`}`);
  if (!got.endsWith(expected)) process.exitCode = 1;
}
// What each of them can do with the deposit on Base, before its deadline. `expected`: one answer for each line.
async function fills(relay, expected) {
  const me = b32(stranger.address), update = { depositId: relay[8], originChainId: 1n, updatedOutputAmount: 0n, updatedRecipient: me, updatedMessage: '0x' };
  const signed = (key) => key.signTypedData({ name: 'ACROSS-V2', version: '1.0.0', chainId: 1 }, TYPES, update);
  const emptied = async (key) => pool.encodeFunctionData('fillRelayWithUpdatedDeposit', [relay, 8453n, me, 0n, me, '0x', await signed(key)]);
  const lines = [
    ['another relayer fills it as it is', OTHER, pool.encodeFunctionData('fillRelay', [relay, 8453n, b32(OTHER)])],
    ['another relayer asks the pool to fill it', OTHER, pool.encodeFunctionData('requestSlowFill', [relay])],
    ['the stranger fills it as it is', stranger.address, pool.encodeFunctionData('fillRelay', [relay, 8453n, me])],
    ['the stranger fills it with 0 wei, paid to the stranger, and signs the change', stranger.address, await emptied(stranger)],
    ['the same, signed by a key that is not the depositor', stranger.address, await emptied(Wallet.createRandom())],
    // The pool asks the depositor's address, on Base, whether a signature is good. A contract account is not always the same contract there.
    ['the same, if the address of the depositor holds on Base a contract of the stranger', stranger.address, await emptied(Wallet.createRandom()), { [short(relay[0])]: { code: ANY_SIGNATURE } }],
  ];
  for (const [i, answer] of expected.entries()) await onBase(lines[i][0], lines[i][1], lines[i][2], answer, lines[i][3]);
}

const no = { signature: 'InvalidDepositorSignature', relayer: 'NotExclusiveRelayer', slow: 'NoSlowFillsInExclusivityWindow' }, yes = 'ACCEPTED';
await fills(await deposit('A. The depositor is the stranger, who is also the only relayer allowed until the fill deadline', stranger.address, stranger.address), [no.relayer, no.slow, yes, yes, no.signature]);
await fills(await deposit('B. The depositor is the signer, with the same relayer', SIGNER, stranger.address), [no.relayer, no.slow, yes, no.signature, no.signature, yes]);
await fills(await deposit('C. The depositor is the stranger, and anybody may relay', stranger.address, NOBODY), [yes, yes, yes, yes, no.signature]);

// A deposit that names no output token has nothing to show for what arrives: the descriptor refuses it, and so does the pool.
const unnamed = plan(SIGNER, NOBODY, NOBODY), shown = (() => { try { return screen(unnamed); } catch (e) { if (!(e instanceof Refused)) throw e; } })(), taken = (await onMainnet(unnamed)).status === '0x1';
console.log(`\nD. No output token\n   the screen   ${shown ?? 'refused'}\n   Mainnet      ${taken ? 'the pool takes the ETH' : 'the call reverts'}`);
if (shown || taken) process.exitCode = 1;

console.log(process.exitCode ? '\nA pool no longer answers as the README says.'
  : '\nA: the stranger alone can fill, and the pool accepts its fill of nothing. B: it can only fill as agreed, or let the deposit wait for its refund. C: whoever fills first.');
