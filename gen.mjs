// Writes one descriptor per router generation, in the syntax of ERC-7730 2.2.0 as drafted in ethereum/ERCs#1925,
// which brings custom encoding layouts into ERC-7730 itself. 2.0 and 2.1+ need separate files: 2.1 widened the
// command mask and added per-hop price limits in the middle of several tuples. So do 2.1 and 2.3: 2.3 gave a meaning
// to an amount of type(uint128).max, and maps recipients in two commands that did not.
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

// The routers on each chain, and the position managers they are deployed with. check-deployments.mjs compares all of it
// with the code on the chains.
export const { chains: CHAINS, routers: ROUTERS, withoutV3: WITHOUT_V3 } = JSON.parse(fs.readFileSync(new URL('deployments.json', import.meta.url)));
export const VERSIONS = Object.keys(ROUTERS);
const deployments = (byChain) => ({ deployments: Object.entries(byChain).flatMap(([id, list]) => [list].flat().map((address) => ({ chainId: Number(id), address }))) });
// One file serves every chain: a value that depends on the chain is in a map, whose key is the chain id.
const map = (ids, value) => ({ $keyType: 'Chain ID', values: Object.fromEntries(ids.map((id) => [id, value(id)])) });
const onThisChain = (name) => ({ map: `$.metadata.maps.${name}`, keyPath: '@.chainId' });

const EXECUTE = '0x24856bc3'; // the selector of execute(bytes,bytes[])
const FLAG_SENDER = '0x0000000000000000000000000000000000000001'; // ActionConstants.MSG_SENDER
const NATIVE = '0x0000000000000000000000000000000000000000'; // Constants.ETH, Currency.wrap(address(0))
const WHOLE_BALANCE = '0x8000000000000000000000000000000000000000000000000000000000000000'; // ActionConstants.CONTRACT_BALANCE
const MAX_U160 = '0xffffffffffffffffffffffffffffffffffffffff', MAX_U128 = '0xffffffffffffffffffffffffffffffff', MAX_U48 = '0xffffffffffff';

const inToken = (tokenPath, extra = {}) => ({ format: 'tokenAmount', params: { tokenPath, nativeCurrencyAddress: NATIVE, ...extra } });
const inNative = (extra = {}) => ({ format: 'tokenAmount', params: { token: NATIVE, nativeCurrencyAddress: NATIVE, ...extra } });
const amount = (path, label, tokenPath, extra) => ({ path, label, ...inToken(tokenPath, extra) });
const on = (path, cases) => ({ switch: { expression: { path }, cases } });

// Amounts that stand for something else. The wallet puts the token after the message, and a threshold of 0 is always
// reached: in the case of one value, it says that value in words. No amount is hidden, since a payment or a token that
// is not shown is one the signer does not know of (README, point 4).
const whole = { threshold: WHOLE_BALANCE, message: 'Entire router balance' };
const unlimited = (from = WHOLE_BALANCE) => ({ threshold: from, message: 'Unlimited' });
const words = (message) => ({ threshold: '0x00', message });
// An action that names a token and no amount. The constant 0 is not shown: it reaches the threshold, so the line is the
// message and the token, which can then be the native currency (README, point 9).
const all = (label, message, tokenPath) => ({ value: 0, label, ...inToken(tokenPath, words(message)) });
// ActionConstants.OPEN_DELTA, in v4: all that the pool manager owes the router, or all that the router owes it. For a
// v2 swap, 0 is Constants.ALREADY_PAID: what the pair was sent before.
const EARLIER = 'All from earlier steps in', AVAILABLE = 'All available', OWED = 'Everything owed in';
// Constants.USE_RESOLVED_AMOUNT, from 2.3 on: the amount that a contract named by the plan gave to an earlier step.
const RESOLVED = 'Any amount read on chain, in';
// 2^255 is what the contract holds, whoever pays. The contract pays with all of it. The signer pays as much, and anybody
// can raise that by sending tokens to the contract, so for the signer it is no limit (README, point 11).
const paid = (tokenPath, held = whole.message) => on('~.payerIsUser', {
  '0x00': inToken(tokenPath, { threshold: WHOLE_BALANCE, message: held }), '0x01': inToken(tokenPath, unlimited()) });
const ACCOUNT = { types: ['eoa', 'contract'], sources: ['local', 'ens'] };
const address = (path, label) => ({ path, label, format: 'addressName', params: ACCOUNT });
// An address that the contract maps: 0x…01 is its caller, 0x…02 itself. Where a contract uses the address as it is, the
// field is an `address`: 0x…01 is then nobody, and what is sent there is lost (README, point 5).
const mapped = (self) => (path = '~.recipient', label = 'Recipient') => ({ path, label, ...on(path, {
  '0x02': { label: self }, $default: { format: 'addressName', params: { ...ACCOUNT, senderAddress: [FLAG_SENDER] } } }) });
// Only shown when the tokens come from what the router already holds.
const payer = { path: '~.payerIsUser', label: 'Paid by you', format: 'raw', visible: { ifNotIn: [true] } };
const percent = (path, label, decimals) => ({ path, label, format: 'unit', params: { base: '%', decimals, prefix: false } });
// Permit2 stores an expiration of 0 as the time of the block: the approval is good until the block ends.
const expiry = (path) => ({ path, label: 'Approval Expires', ...on(path, {
  '0x00': { label: 'After this block' }, [MAX_U48]: { label: 'Never' }, $default: { format: 'date', params: { encoding: 'timestamp' } } }) });
// A token of a pool, which can be the native currency. No amount goes with it.
const poolToken = (path) => ({ path, label: 'Token', ...on(path, { '0x00': { label: 'Native currency' }, $default: { format: 'addressName', params: { types: ['token'] } } }) });
// What a pool charges. With this one value of the fee, its hook decides (LPFeeLibrary.DYNAMIC_FEE_FLAG).
const poolFee = (path) => ({ path, label: 'Pool Fee', ...on(path, { '0x800000': { label: 'Chosen by the pool hook' }, $default: { format: 'unit', params: { base: '%', decimals: 4, prefix: false } } }) });
const newPool = (key, price) => [ poolToken(`${key}.currency0`), poolToken(`${key}.currency1`), poolFee(`${key}.fee`), hook(`${key}.hooks`),
  { path: price, label: 'Starting Price (sqrt, Q96)', format: 'raw' } ];
const NATIVE_AMOUNT = { path: '@.value', label: 'Native Amount', format: 'amount', visible: { ifNotIn: [0] } };
// Arguments that are read and not shown. They are listed, as in the registry's own files, so that nobody takes them for
// forgotten: a nonce, a signature, and until when that signature could be used, which is now.
const unseen = (byPath) => Object.entries(byPath).map(([path, label]) => ({ path, label, visible: 'never' }));

// token (20) | fee (3) | token (20) | fee (3) | token (20) ... A length other than 20 + 23n is an error, which is
// what stops an appended address from being shown as the output token (registry#3136). The entries are only read, by
// the `tokenPath` of the amounts, and an entry that is not shown has to say so.
const hidden = (name, type, length) => ({ name, visible: 'never', schema: { type, length } });
const packedPath = {
  path: '~.path', format: 'customEncoding',
  params: {
    type: 'object',
    entries: [
      hidden('first', 'packed_address', 20),
      { name: 'hops', schema: { type: 'sequence', element: { type: 'object', entries: [hidden('fee', 'packed_uint', 3), hidden('token', 'packed_address', 20)] } } },
    ],
  },
};
const SCHEMA = 'https://eips.ethereum.org/assets/eip-7730/erc7730-v2.2.0.schema.json';
const V3_FIRST = '~.path.first', V3_LAST = '~.path.hops.[-1].token';

const POOL = '(address currency0,address currency1,uint24 fee,int24 tickSpacing,address hooks) poolKey';
const PATH_KEYS = '(address intermediateCurrency,uint24 fee,int24 tickSpacing,address hooks,bytes hookData)[] path';

// The token of an amount depends on the swap direction.
const byDirection = (ifZeroForOne, otherwise, extra) => on('~.swap.zeroForOne', {
  '0x01': inToken(`~.swap.poolKey.${ifZeroForOne}`, extra), '0x00': inToken(`~.swap.poolKey.${otherwise}`, extra) });
const SENT = ['currency0', 'currency1'], RECEIVED = ['currency1', 'currency0'];
// 'Minimum Output' is what a swap must produce. It can go to the router first, with a fee taken after it, so it is
// not what the user gets. 'Receive' is kept for the one step that can pay nobody but the signer (README, point 3).
const hook = (path) => ({ path, label: 'Pool hook', format: 'addressName', params: { types: ['contract'] }, visible: { ifNotIn: [NATIVE] } });
const hookData = (path) => ({ path, label: 'Hook data', format: 'raw', visible: { ifNotIn: ['0x'] } });

export function build(version) {
  const v23 = version === '2.3', v21 = version === '2.1' || v23; // 2.3 reads the tuples of 2.1
  const recipient = mapped('Uniswap router');
  // An exact amount that the router moves. `form` shows it with its token, or says one of its values in words: 0 where it
  // stands for something else, and from 2.3 on type(uint128).max. Minimums and caps are never read that way.
  const moved = (path, label, form, zero, otherwise = form()) => {
    const special = { ...(zero ? { '0x00': form(words(zero)) } : {}), ...(v23 ? { [MAX_U128]: form(words(RESOLVED)) } : {}) };
    return { path, label, ...(Object.keys(special).length ? on(path, { ...special, $default: otherwise }) : otherwise) };
  };
  const of = (tokenPath) => (extra) => inToken(tokenPath, extra);
  // What an exact-output swap asks for. A v3 swap delivers it or fails, on every router. A v2 or v4 swap may deliver
  // less and go through, until 2.3 (README, point 13).
  const output = v23 ? 'Exact Output' : 'Target Output';
  // The input of these commands is a whole call, selector included, that the router forwards to a position manager. The
  // descriptors of both managers show the ETH sent with the call, `@.value`, and in a call inside a call that has a value
  // only if the field gives one. The router sends none with 0x11 and 0x12. With 0x14 it sends all that it holds, which no
  // argument says: the amount stays 0, and the line before the call says it (README, point 8).
  const forwarded = (manager) => ({ format: 'calldata', params: { callee: onThisChain(manager), amount: 0 } });
  const hop = v21 ? ',uint256[] minHopPriceX36' : '';
  const single = v21 ? ',uint256 minHopPriceX36' : '';
  const multi = v21 ? ',uint256[] minHopPriceX36' : '';
  // The minimum of SWEEP. The first router decodes it with abi.decode as a uint256. From 1.2 on, the router reads it
  // in assembly into a uint160 and checks only those 160 bits. Declared as a uint256, a word with higher bits set would
  // decode, and show a floor the router does not apply. As a uint160 it does not decode (README, point 10). 2.3 checks
  // the whole word again.
  const sweepMinimum = version === '1.0' || v23 ? 'uint256' : 'uint160';

  const actions = {
    '0x06': { [`((${POOL},bool zeroForOne,uint128 amountIn,uint128 amountOutMinimum${single},bytes hookData) swap)`]: {
      intent: 'Swap', fields: [
        moved('~.swap.amountIn', 'Send', (x) => byDirection(...SENT, x), EARLIER),
        { path: '~.swap.amountOutMinimum', label: 'Minimum Output', ...byDirection(...RECEIVED) },
        hook('~.swap.poolKey.hooks'), hookData('~.swap.hookData'),
      ] } },
    '0x07': { [`((address currencyIn,${PATH_KEYS}${multi},uint128 amountIn,uint128 amountOutMinimum) swap)`]: {
      intent: 'Swap', fields: [
        moved('~.swap.amountIn', 'Send', of('~.swap.currencyIn'), EARLIER),
        amount('~.swap.amountOutMinimum', 'Minimum Output', '~.swap.path.[-1].intermediateCurrency'),
        hook('~.swap.path.[].hooks'), hookData('~.swap.path.[].hookData'),
      ] } },
    '0x08': { [`((${POOL},bool zeroForOne,uint128 amountOut,uint128 amountInMaximum${single},bytes hookData) swap)`]: {
      intent: 'Swap', fields: [
        { path: '~.swap.amountInMaximum', label: 'Maximum to Send', ...byDirection(...SENT, unlimited(MAX_U128)) },
        moved('~.swap.amountOut', output, (x) => byDirection(...RECEIVED, x), OWED),
        hook('~.swap.poolKey.hooks'), hookData('~.swap.hookData'),
      ] } },
    '0x09': { [`((address currencyOut,${PATH_KEYS}${multi},uint128 amountOut,uint128 amountInMaximum) swap)`]: {
      intent: 'Swap', fields: [
        amount('~.swap.amountInMaximum', 'Maximum to Send', '~.swap.path.[0].intermediateCurrency', unlimited(MAX_U128)),
        moved('~.swap.amountOut', output, of('~.swap.currencyOut'), OWED),
        hook('~.swap.path.[].hooks'), hookData('~.swap.path.[].hookData'),
      ] } },
    '0x0b': { '(address currency,uint256 amount,bool payerIsUser)': { intent: 'Pay', fields: [
      moved('~.amount', 'Pay Pool', of('~.currency'), OWED, paid('~.currency')), payer ] } },
    '0x0c': { '(address currency,uint256 maxAmount)': { intent: 'Pay', fields: [ amount('~.maxAmount', 'Maximum to Send', '~.currency', unlimited()) ] } },
    '0x0e': { '(address currency,address recipient,uint256 amount)': { intent: 'Take', fields: [
      moved('~.amount', 'Take from Pool', of('~.currency'), AVAILABLE), recipient() ] } },
    '0x0f': { '(address currency,uint256 minAmount)': { intent: 'Receive', fields: [ amount('~.minAmount', 'Minimum to Receive', '~.currency') ] } },
    '0x10': { '(address currency,address recipient,uint256 bips)': { intent: 'Fee', fields: [
      percent('~.bips', 'Fee', 2), all('Fee Taken from', AVAILABLE, '~.currency'), recipient('~.recipient', 'Fee Recipient') ] } },
    $default: 'reject',
  };

  const deposited = (extra = {}) => on('~.deposit.useNative', {
    '0x01': inNative(extra), '0x00': { format: 'tokenAmount', params: { tokenPath: '~.deposit.inputToken', ...extra } } });
  const cases = {
    '0x00': { [`(address recipient,uint256 amountIn,uint256 amountOutMinimum,bytes path,bool payerIsUser${hop})`]: {
      intent: 'Swap', fields: [ packedPath,
        moved('~.amountIn', 'Send', of(V3_FIRST), undefined, paid(V3_FIRST)),
        amount('~.amountOutMinimum', 'Minimum Output', V3_LAST),
        recipient(), payer ] } },
    '0x01': { [`(address recipient,uint256 amountOut,uint256 amountInMaximum,bytes path,bool payerIsUser${hop})`]: {
      intent: 'Swap', fields: [ packedPath, // exact-output paths are reversed: the first token is the one received
        amount('~.amountInMaximum', 'Maximum to Send', V3_LAST, unlimited()),
        moved('~.amountOut', 'Exact Output', of(V3_FIRST)),
        recipient(), payer ] } },
    // the first router sends to the address as it is
    '0x02': { '(address token,address recipient,uint160 amount)': { intent: 'Send', fields: [
      moved('~.amount', 'Send', of('~.token')), version === '1.0' ? address('~.recipient', 'Recipient') : recipient() ] } },
    '0x04': { [`(address token,address recipient,${sweepMinimum} amountMinimum)`]: { intent: 'Collect', fields: [
      amount('~.amountMinimum', 'Collect All, at Least', '~.token'), recipient() ] } },
    '0x05': { '(address token,address recipient,uint256 value)': { intent: 'Send', fields: [ moved('~.value', 'Send', of('~.token'), undefined, inToken('~.token', whole)), recipient() ] } },
    '0x06': { '(address token,address recipient,uint256 bips)': { intent: 'Fee', fields: [
      percent('~.bips', 'Fee', 2), all('Fee Taken from', whole.message, '~.token'), recipient('~.recipient', 'Fee Recipient') ] } },
    '0x08': { [`(address recipient,uint256 amountIn,uint256 amountOutMinimum,address[] path,bool payerIsUser${hop})`]: {
      intent: 'Swap', fields: [
        moved('~.amountIn', 'Send', of('~.path.[0]'), EARLIER, paid('~.path.[0]')), amount('~.amountOutMinimum', 'Minimum Output', '~.path.[-1]'), recipient(), payer ] } },
    '0x09': { [`(address recipient,uint256 amountOut,uint256 amountInMaximum,address[] path,bool payerIsUser${hop})`]: {
      intent: 'Swap', fields: [
        amount('~.amountInMaximum', 'Maximum to Send', '~.path.[0]', unlimited()), moved('~.amountOut', output, of('~.path.[-1]')), recipient(), payer ] } },
    '0x0a': { '(((address token,uint160 amount,uint48 expiration,uint48 nonce) details,address spender,uint256 sigDeadline) permit,bytes signature)': {
      intent: 'Approve', fields: [
        amount('~.permit.details.amount', 'Allow Spending', '~.permit.details.token', unlimited(MAX_U160)),
        address('~.permit.spender', 'Spender'), expiry('~.permit.details.expiration'),
      ] } },
    '0x0b': { '(address recipient,uint256 amount)': { intent: 'Wrap', fields: [
      moved('~.amount', 'Wrap', inNative, undefined, inNative(whole)), recipient() ] } },
    '0x0c': { '(address recipient,uint256 amountMinimum)': { intent: 'Unwrap', fields: [
      { path: '~.amountMinimum', label: 'Unwrap All, at Least', format: 'amount' }, recipient() ] } },
    '0x0e': { '(address owner,address token,uint256 minBalance)': { intent: 'Check', fields: [
      amount('~.minBalance', 'Require Balance of', '~.token'), v23 ? recipient('~.owner', 'Owner') : address('~.owner', 'Owner') ] } },
    '0x10': { '(bytes actions,bytes[] params)': { intent: 'Swap', fields: [
      { path: '~.params.[]', label: 'Pool action', switch: { expression: { path: '~.actions.[]' }, cases: actions } },
    ] } },
    '0x03': { '(((address token,uint160 amount,uint48 expiration,uint48 nonce)[] details,address spender,uint256 sigDeadline) permit,bytes signature)': {
      intent: 'Approve', fields: [
        // for each token its amount, then when that ends
        { path: '~.permit.details.[]', fields: [ amount('amount', 'Allow Spending', 'token', unlimited(MAX_U160)), expiry('expiration') ] },
        address('~.permit.spender', 'Spender'),
      ] } },
    // Every `from` must be the caller, or the router reverts (FromAddressIsNotOwner). Until 2.3 each `to` goes to
    // Permit2 as it is.
    '0x0d': { '((address from,address to,uint160 amount,address token)[] transfers)': { intent: 'Send', fields: [
      { path: '~.transfers.[]', fields: [ moved('amount', 'Send', of('token')), v23 ? recipient('to') : address('to', 'Recipient') ] } ] } },
    '0x13': { [`(${POOL},uint160 sqrtPriceX96)`]: { intent: 'Create pool', fields: newPool('~.poolKey', '~.sqrtPriceX96') } },
    // Moving a v3 position to v4. The router only lets through permit (0x11), then decreaseLiquidity, collect and
    // burn for a position the signer may manage (0x12), and modifyLiquidities without increase, decrease or burn
    // (0x14). What is shown is what the position manager's own descriptor says of the call.
    '0x11': forwarded('v3PositionManager'),
    '0x12': forwarded('v3PositionManager'),
    '0x14': forwarded('v4PositionManager'),
    // A sub-plan is the router calling its own execute(commands, inputs): the input holds the arguments of that call, and
    // `selector` puts the function before them. The router keeps its lock through the call, so 0x…01 still means the
    // signer: `spenderPath` hands the signer on as the sender, which would otherwise be the router. It sends itself no ETH
    // with that call: what it holds is already there (README, point 6).
    '0x21': { format: 'calldata', params: { calleePath: '@.to', selector: EXECUTE, amount: 0, spenderPath: '@.from' } },
    ...(v21 ? { '0x07': { '(address token,address recipient,uint256 portion)': { intent: 'Fee', fields: [
      percent('~.portion', 'Fee', 16), all('Fee Taken from', whole.message, '~.token'), recipient('~.recipient', 'Fee Recipient') ] } } } : {}),
    // A deposit into the Across bridge. The router passes `depositor` and `recipient` to the pool as they are:
    // 0x…01 and 0x…02 are plain addresses here, not "the sender" and "the router". The depositor owns the deposit:
    // it is refunded if nobody fills it, and until then its signature gives the deposit another recipient and
    // another amount (SpokePool.fillRelayWithUpdatedDeposit). "Refund Address" said half of that. Its label is now
    // the one of the registry's file for the Across pool (registry/across/calldata-Ethereum_SpokePool.json).
    // Who relays, and from when, is not shown: when the signer is the depositor, a relayer can only make the deposit
    // wait until the date of the refund (README, point 18).
    ...(v21 ? { '0x40': { '((address depositor,address recipient,address inputToken,address outputToken,uint256 inputAmount,uint256 outputAmount,uint256 destinationChainId,address exclusiveRelayer,uint32 quoteTimestamp,uint32 fillDeadline,uint32 exclusivityDeadline,bytes message,bool useNative) deposit)': {
      intent: 'Bridge', fields: [
        moved('~.deposit.inputAmount', 'Send', deposited, undefined, deposited(whole)),
        // Without an output token a wallet cannot say what arrives: refused. The pool on Mainnet reverts such a deposit
        // (InvalidOutputToken, simulated), so no call that works is lost.
        { path: '~.deposit.outputAmount', label: 'Output on Destination', switch: { expression: { path: '~.deposit.outputToken' }, cases: {
          '0x00': 'reject',
          $default: { format: 'tokenAmount', params: { tokenPath: '~.deposit.outputToken', chainIdPath: '~.deposit.destinationChainId' } },
        } } },
        { path: '~.deposit.destinationChainId', label: 'Destination Chain', format: 'chainId' },
        address('~.deposit.recipient', 'Recipient on Destination'),
        address('~.deposit.depositor', 'Depositor (gets refund, can change recipient and amount)'),
        { path: '~.deposit.fillDeadline', label: 'Refunded if Not Filled by', format: 'date', params: { encoding: 'timestamp' } },
        { path: '~.deposit.message', label: 'Message for Recipient', format: 'raw', visible: { ifNotIn: ['0x'] } },
      ] } } } : {}),
    // 2.3 can take an amount from a contract while the call runs. The plan names that contract, so whoever wrote the plan
    // decides what it answers.
    ...(v23 ? {
      '0x0f': { '(address recipient,uint256 amount)': { intent: 'Unwrap', fields: [ moved('~.amount', 'Unwrap', inNative), recipient() ] } },
      '0x15': { '(address resolver,bytes context)': { intent: 'Read amount', fields: [
        { path: '~.resolver', label: 'Amount Set by', format: 'addressName', params: { types: ['contract'] } },
        { path: '~.context', label: 'Resolver data', format: 'raw', visible: { ifNotIn: ['0x'] } } ] } },
      '0x16': { [`(${POOL})`]: { intent: 'Update pool fee', fields: [ poolToken('~.poolKey.currency0'), poolToken('~.poolKey.currency1'), hook('~.poolKey.hooks') ] } },
      '0x17': { '(address pool)': { intent: 'Update pool fee', fields: [ { path: '~.pool', label: 'Pool', format: 'addressName', params: { types: ['contract'] } } ] } },
    } : {}),
    $default: 'reject',
  };
  // The routers before 2.0 have no v4 and no position commands. The first one also lacks the balance check and the
  // sub-plan, and reads five bits of a command where its successor reads six. Their NFT purchases are not
  // described: a call that holds one is refused.
  const older = version.startsWith('1.');
  if (older) for (const k of ['0x10', '0x11', '0x12', '0x13', '0x14']) delete cases[k];
  if (version === '1.0') for (const k of ['0x0e', '0x21']) delete cases[k];
  const mask = v21 ? '0x7f' : version === '1.0' ? '0x1f' : '0x3f';

  // Each byte of `commands` says how to read the input at the same position. The router requires as many of one as of
  // the other, and so does the format. The high bit of that byte allows the step to fail while the rest goes on. It is
  // shown when it is set, before the step it is about: what such a step promises may not happen (README, point 12).
  const plain = Object.keys(cases).filter((k) => k !== '$default').map(Number).sort((a, b) => a - b);
  // Command 0x14 gives the position manager all the native currency that the router holds, and no argument says so. A
  // line before the step does. Its value is the byte of the command, which is not shown: a threshold of 0 is always
  // reached. It is hidden for the other commands, with or without the high bit and the bits that the router ignores.
  // On Celo and Arc the native currency is an ERC-20 token too: this can be what a swap has just bought (README, point 8).
  const others = [...Array(256).keys()].filter((byte) => plain.includes(byte & mask) && (byte & mask) !== 0x14);
  const definitions = {
    allowedToFail: { label: 'Allowed to Fail', format: 'enum', params: { $ref: '$.metadata.enums.allowedToFail', mask: '0x80' }, visible: { ifNotIn: plain } },
    ...(older ? {} : { sentAlong: { label: 'Sent with Next Step', ...inNative(words(whole.message)), visible: { ifNotIn: others } } }),
    step: { label: 'Step', switch: { expression: { path: '#.commands.[]', mask }, cases } },
  };
  const shared = (path, name) => ({ path, $ref: `$.display.definitions.${name}` });
  const steps = { iteration: 'bundled', fields: [
    shared('#.commands.[]', 'allowedToFail'), ...(older ? [] : [shared('#.commands.[]', 'sentAlong')]), shared('#.inputs.[]', 'step') ] };
  const ids = Object.keys(ROUTERS[version]);
  return {
    $schema: SCHEMA,
    context: { $id: `Uniswap Universal Router ${version}`, contract: deployments(ROUTERS[version]) },
    metadata: { owner: 'Uniswap Labs', contractName: 'Universal Router', info: { url: 'https://uniswap.org/' },
      enums: { allowedToFail: { '0x00': 'No', '0x80': 'Yes, the rest may continue' } },
      ...(older ? {} : { maps: {
        v3PositionManager: map(ids, (id) => WITHOUT_V3[version]?.[id] ?? CHAINS[id].v3PositionManager), v4PositionManager: map(ids, (id) => CHAINS[id].v4PositionManager) } }) },
    display: { definitions, formats: {
      'execute(bytes commands,bytes[] inputs,uint256 deadline)': { $id: 'execute with deadline', intent: 'Uniswap trade',
        fields: [NATIVE_AMOUNT, steps, { path: '#.deadline', label: 'Valid Until', format: 'date', params: { encoding: 'timestamp' } }] },
      'execute(bytes commands,bytes[] inputs)': { $id: 'execute', intent: 'Uniswap trade', fields: [NATIVE_AMOUNT, steps] },
      // The route is also signed by a third party, for hooks that ask for it. That signature limits nothing for the user.
      ...(v21 ? { 'executeSigned(bytes commands,bytes[] inputs,bytes32 intent,bytes32 data,bool verifySender,bytes32 nonce,bytes signature,uint256 deadline)': {
        $id: 'execute signed', intent: 'Uniswap trade',
        fields: [NATIVE_AMOUNT, steps, { path: '#.deadline', label: 'Valid Until', format: 'date', params: { encoding: 'timestamp' } },
          ...unseen({ '#.intent': 'Intent', '#.data': 'Data', '#.verifySender': 'Verify Sender', '#.nonce': 'Nonce', '#.signature': 'Signature' })] } } : {}),
      // Not described: 2.3's executeNested, which is for a contract that holds the pool manager open, not for a person.
    } },
  };
}

// The v4 position manager: modifyLiquidities(unlockData, deadline), called directly or through the router's command
// 0x14. `unlockData` is bytes that hold abi.encode(bytes actions, bytes[] params). ERC-7730 2.2.0 has no layout node
// for ABI-encoded bytes: only a `switch` case decodes its payload as a tuple. The switch reads the first word of
// `unlockData`, which the contract requires to be 0x40 (strict encoding, CalldataDecoder.decodeActionsRouterParams),
// so its single case is also a check that the contract makes. Actions on an existing position name no pool, so
// their amounts stay raw, as in the registry's descriptor for the v3 position manager. In this contract 0x…01 is the
// caller and 0x…02 the position manager itself. The ETH sent with a call is in no argument: what no action uses or
// sends back stays in the contract, where anybody can take it (README, point 14).
// One call in five comes in a `multicall`, after the approval of a token or the creation of a pool. The contract
// delegatecalls itself for each part, so the caller and the ETH stay those of the whole call: each part shows the same
// ETH again. The contract is also the collection of the position NFTs. For those functions the words are the registry's,
// from its file for the v3 position manager.
const STRICT_HEAD = '0x' + '40'.padStart(64, '0');
export function buildPositions() {
  const raw = (path, label) => ({ path, label, format: 'raw' });
  const recipient = mapped('Position manager');
  const orZero = (path, label, zero, otherwise) => ({ path, label, ...on(path, { '0x00': zero, $default: otherwise }) });
  const nft = (path) => ({ path, label: 'Position', format: 'nftName', params: { collectionPath: '@.to' } }), position = nft('~.tokenId');
  const payer = { path: '~.payerIsUser', label: 'Paid by Caller', format: 'raw', visible: { ifNotIn: [true] } };
  const range = [raw('~.tickLower', 'Lower Tick'), raw('~.tickUpper', 'Upper Tick')];
  // 0: as much as the position manager owes the pool in the other form, wrapped or not
  const wrapped = (label) => orZero('~.amount', label, inNative(words('As much as is owed, in')), inNative({ threshold: WHOLE_BALANCE, message: 'Entire balance' }));
  // Two pools of the same pair can differ by their fee alone, and the fee is what the position earns: it is shown.
  const mint = (liquidity) => ({ intent: 'Create position', fields: [
    ...[0, 1].map((k) => amount(`~.amount${k}Max`, 'Maximum to Send', `~.poolKey.currency${k}`, unlimited(MAX_U128))),
    ...(liquidity ? [raw('~.liquidity', 'Liquidity')] : []), ...range,
    recipient('~.owner', 'Position Owner'), poolFee('~.poolKey.fee'), hook('~.poolKey.hooks'), hookData('~.hookData') ] });
  const actions = {
    '0x00': { '(uint256 tokenId,uint256 liquidity,uint128 amount0Max,uint128 amount1Max,bytes hookData)': { intent: 'Add liquidity', fields: [
      position, raw('~.liquidity', 'Liquidity to Add'), raw('~.amount0Max', 'Max Token0 (raw)'), raw('~.amount1Max', 'Max Token1 (raw)'), hookData('~.hookData') ] } },
    '0x01': { '(uint256 tokenId,uint256 liquidity,uint128 amount0Min,uint128 amount1Min,bytes hookData)': { intent: 'Remove liquidity', fields: [
      position, raw('~.liquidity', 'Liquidity to Remove'), raw('~.amount0Min', 'Min Token0 (raw)'), raw('~.amount1Min', 'Min Token1 (raw)'), hookData('~.hookData') ] } },
    '0x02': { [`(${POOL},int24 tickLower,int24 tickUpper,uint256 liquidity,uint128 amount0Max,uint128 amount1Max,address owner,bytes hookData)`]: mint(true) },
    '0x03': { '(uint256 tokenId,uint128 amount0Min,uint128 amount1Min,bytes hookData)': { intent: 'Close position', fields: [
      position, raw('~.amount0Min', 'Min Token0 (raw)'), raw('~.amount1Min', 'Min Token1 (raw)'), hookData('~.hookData') ] } },
    '0x04': { '(uint256 tokenId,uint128 amount0Max,uint128 amount1Max,bytes hookData)': { intent: 'Add liquidity', fields: [
      position, raw('~.amount0Max', 'Max Token0 (raw)'), raw('~.amount1Max', 'Max Token1 (raw)'), hookData('~.hookData') ] } },
    '0x05': { [`(${POOL},int24 tickLower,int24 tickUpper,uint128 amount0Max,uint128 amount1Max,address owner,bytes hookData)`]: mint(false) },
    '0x0b': { '(address currency,uint256 amount,bool payerIsUser)': { intent: 'Pay', fields: [
      orZero('~.amount', 'Pay Pool', inToken('~.currency', words(OWED)), paid('~.currency', 'Entire balance')), payer ] } },
    // the caller pays what is owed, whatever it is
    '0x0d': { '(address currency0,address currency1)': { intent: 'Pay', fields: [0, 1].map((k) => all('Pay Pool', OWED, `~.currency${k}`)) } },
    '0x0e': { '(address currency,address recipient,uint256 amount)': { intent: 'Take', fields: [
      orZero('~.amount', 'Take from Pool', inToken('~.currency', words(AVAILABLE)), inToken('~.currency')), recipient() ] } },
    '0x11': { '(address currency0,address currency1,address recipient)': { intent: 'Take', fields: [
      ...[0, 1].map((k) => all('Take from Pool', AVAILABLE, `~.currency${k}`)), recipient() ] } },
    // The caller pays, or is paid. Through the router that is the router, not the signer, so the caller is named.
    '0x12': { '(address currency)': { intent: 'Settle', fields: [all('Pay or Take', 'All that is open in', '~.currency'), address('@.from', 'Payer or Recipient')] } },
    // the caller is paid, unless it is this amount or less: it is then given up
    '0x13': { '(address currency,uint256 amountMax)': { intent: 'Take', fields: [
      all('Take from Pool', AVAILABLE, '~.currency'), amount('~.amountMax', 'Forfeit if at Most', '~.currency', unlimited()), address('@.from', 'Recipient')] } },
    '0x14': { '(address currency,address to)': { intent: 'Collect', fields: [all('Collect', 'Entire balance', '~.currency'), recipient('~.to')] } },
    '0x15': { '(uint256 amount)': { intent: 'Wrap', fields: [wrapped('Wrap')] } },
    '0x16': { '(uint256 amount)': { intent: 'Unwrap', fields: [wrapped('Unwrap')] } },
    $default: 'reject',
  };
  // the zero address leaves the position without an operator
  const operator = orZero('#.spender', 'Operator', { label: 'Nobody' }, { format: 'addressName', params: ACCOUNT });
  const access = { path: '#.approved', label: 'Access', format: 'enum', params: { $ref: '$.metadata.enums.operatorAccess' } };
  const given = (path, label) => ({ path, label, format: 'raw', visible: { ifNotIn: ['0x'] } }); // bytes for another contract
  const transfer = (...more) => ({ intent: 'Transfer position NFT', fields: [nft('#.id'), address('#.to', 'Recipient'), address('#.from', 'From'), ...more] });
  const DETAILS = '(address token,uint160 amount,uint48 expiration,uint48 nonce)';
  // Permit2 checks that `owner` signed. The position manager goes on when it refuses, and shows no error.
  const approval = (permit, nonce, details) => ({ intent: 'Approve', fields: [NATIVE_AMOUNT, ...details, address(`${permit}.spender`, 'Spender'), address('#.owner', 'Owner'),
    ...unseen({ [`${permit}.${nonce}`]: 'Nonce', [`${permit}.sigDeadline`]: 'Signature Deadline', '#.signature': 'Signature' })] });
  const signed = unseen({ '#.deadline': 'Signature Deadline', '#.nonce': 'Nonce', '#.signature': 'Signature' });
  return {
    $schema: SCHEMA,
    context: { $id: 'Uniswap v4 Position Manager', contract: deployments(Object.fromEntries(Object.entries(CHAINS).map(([id, chain]) => [id, chain.v4PositionManager]))) },
    metadata: { owner: 'Uniswap Labs', contractName: 'PositionManager', info: { url: 'https://uniswap.org/' }, enums: { operatorAccess: { true: 'Grant', false: 'Revoke' } } },
    display: { formats: {
      'modifyLiquidities(bytes unlockData,uint256 deadline)': { $id: 'modify liquidities', intent: 'Manage liquidity', fields: [
        NATIVE_AMOUNT,
        { path: '#.unlockData', switch: { expression: { path: '#.unlockData.[0:32]' }, cases: {
          [STRICT_HEAD]: { '(bytes actions,bytes[] params)': { fields: [
            { path: '~.params.[]', label: 'Step', switch: { expression: { path: '~.actions.[]' }, cases: actions } },
          ] } },
        } } },
        { path: '#.deadline', label: 'Valid Until', format: 'date', params: { encoding: 'timestamp' } },
      ] },
      'multicall(bytes[] data)': { $id: 'multicall', intent: 'Batch position actions', fields: [
        NATIVE_AMOUNT, { path: '#.data.[]', label: 'Action', format: 'calldata', params: { calleePath: '@.to', operation: 'DELEGATECALL' } } ] },
      // nothing happens when the pool exists: the price is then the pool's, not this one
      [`initializePool(${POOL.replace('poolKey', 'key')},uint160 sqrtPriceX96)`]: { $id: 'initialize pool', intent: 'Create pool if needed', fields: [NATIVE_AMOUNT, ...newPool('#.key', '#.sqrtPriceX96'), ...unseen({ '#.key.tickSpacing': 'Tick Spacing' })] },
      [`permit(address owner,(${DETAILS} details,address spender,uint256 sigDeadline) permitSingle,bytes signature)`]: { $id: 'permit2 permit',
        ...approval('#.permitSingle', 'details.nonce', [amount('#.permitSingle.details.amount', 'Allow Spending', '#.permitSingle.details.token', unlimited(MAX_U160)), expiry('#.permitSingle.details.expiration')]) },
      [`permitBatch(address owner,(${DETAILS}[] details,address spender,uint256 sigDeadline) _permitBatch,bytes signature)`]: { $id: 'permit2 permit batch',
        ...approval('#._permitBatch', 'details.[].nonce', [{ path: '#._permitBatch.details.[]', fields: [amount('amount', 'Allow Spending', 'token', unlimited(MAX_U160)), expiry('expiration')] }]) },
      'transferFrom(address from,address to,uint256 id)': { $id: 'transfer', ...transfer() },
      'safeTransferFrom(address from,address to,uint256 id)': { $id: 'safe transfer', ...transfer() },
      'safeTransferFrom(address from,address to,uint256 id,bytes data)': { $id: 'safe transfer with data', ...transfer(given('#.data', 'Data for Recipient')) },
      'approve(address spender,uint256 id)': { $id: 'approve', intent: 'Approve position operator', fields: [operator, nft('#.id')] },
      'setApprovalForAll(address operator,bool approved)': { $id: 'approve for all', intent: 'Set operator for all NFTs', fields: [access, address('#.operator', 'Operator')] },
      // two approvals that the owner of the position signed, for anybody to send
      'permit(address spender,uint256 tokenId,uint256 deadline,uint256 nonce,bytes signature)': { $id: 'permit', intent: 'Approve operator by permit', fields: [NATIVE_AMOUNT, operator, nft('#.tokenId'), ...signed] },
      'permitForAll(address owner,address operator,bool approved,uint256 deadline,uint256 nonce,bytes signature)': { $id: 'permit for all', intent: 'Set operator for all NFTs by permit', fields: [
        NATIVE_AMOUNT, access, address('#.operator', 'Operator'), address('#.owner', 'Owner'), ...signed] },
      'revokeNonce(uint256 nonce)': { $id: 'revoke nonce', intent: 'Cancel a signed permit', fields: [NATIVE_AMOUNT, raw('#.nonce', 'Permit Nonce')] },
      // a subscriber is a contract that is called when the position changes, for example to pay rewards
      'subscribe(uint256 tokenId,address newSubscriber,bytes data)': { $id: 'subscribe', intent: 'Subscribe position', fields: [
        NATIVE_AMOUNT, nft('#.tokenId'), { path: '#.newSubscriber', label: 'Subscriber', format: 'addressName', params: { types: ['contract'] } }, given('#.data', 'Data for Subscriber')] },
      'unsubscribe(uint256 tokenId)': { $id: 'unsubscribe', intent: 'Unsubscribe position', fields: [NATIVE_AMOUNT, nft('#.tokenId')] },
      // Not described: modifyLiquiditiesWithoutUnlock, which is for a contract that holds the pool manager open.
    } },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  fs.mkdirSync('descriptors', { recursive: true });
  for (const v of VERSIONS) fs.writeFileSync(`descriptors/universal-router-${v}.json`, JSON.stringify(build(v), null, 2) + '\n');
  fs.writeFileSync('descriptors/v4-position-manager.json', JSON.stringify(buildPositions(), null, 2) + '\n');
}
