# Labels for the Uniswap Universal Router

What a wallet should show when someone signs a Universal Router call, written as ERC-7730 2.2.0 descriptors and checked against real Mainnet transactions. 2.2.0 is the draft of [ethereum/ERCs#1925](https://github.com/ethereum/ERCs/pull/1925), read at commit `3eda415` of 2026-12-24: it brings custom encoding layouts into ERC-7730 itself. The descriptors were first written for the separate draft that preceded it (commit `886bdb5` of 2026-12-06), and have followed the text since. The labels themselves changed once, on 24 December, where they could mislead: points 4, 11 and 12 below.

This is a proposal, not a registry entry: the draft is not merged, and no wallet supports it yet.

| Where it stands | |
|---|---|
| Router generations described | 4: the first one, 1.2, 2.0, and 2.1 with 2.2 |
| Mainnet calls that render | 1,994 of 1,994 sampled |
| Calls on six other chains | 1,831 of 1,831 sampled |
| Cases published as data | 144; a wallet must refuse 42 of them |
| Already in front of the registry | a fix for its UniswapX descriptors, [pull request 3293](https://github.com/ethereum/clear-signing-erc7730-registry/pull/3293) |
| Wallets that read these files | none yet: 2.2.0 is a draft |

## Why

Most Uniswap swaps reach the chain as one call to a Universal Router: `execute(commands, inputs, deadline)`. The swap, its recipient, its minimum and its fees are packed inside `commands` and `inputs`, which are not plain ABI data. A wallet that reads ERC-7730 descriptors can show the deadline and the native amount, and nothing else. On a hardware wallet that means signing the swap blind, unless the vendor wrote a decoder of its own. Ledger's, run on the calls sampled here, reaches its review screens for 44 of 1,994 on Mainnet and none on six other chains: see [`ledger-plugin/`](ledger-plugin).

The Ethereum clear-signing working group is extending ERC-7730 for calls like this one. Its [notes of 11 November 2026](https://github.com/ethereum/clear-signing-erc7730-registry/issues/3132) say that the Universal Routers can't be described until that extension merges, and that "the Uniswap labels still need an author: what the user actually reads". This repository is a first version of those labels, [offered to the group](https://github.com/ethereum/clear-signing-erc7730-registry/issues/3286#issuecomment-7184389602) for its call of 9 December.

With them, a swap reads like this ([`0x39f46d43…`](https://etherscan.io/tx/0x39f46d432633bcb3d2c765269bebec88c660c2d6c8002c74f715971135d33980), router 2.1.2):

```
Uniswap trade
   Native Amount: 0.1833 ETH
   [Wrap]     Wrap: 0.1833 ETH · Recipient: Uniswap router
   [Swap]     Send: 0.1833 WETH · Minimum Output: 0 USDC · Recipient: Uniswap router · Paid by you: false
   [Fee]      Fee: 0.25% · Fee Token: USDC · Fee Recipient: 0xcD6b…9799
   [Collect]  Collect at Least: 303.471573 USDC · Recipient: You
   Valid Until: 2026-11-24 19:38 UTC
```

## What people sign

300 blocks, every 24th block of 2026-11-23 20:32 to 2026-11-24 20:30 UTC: 84,128 transactions, of which 1,994 (2.4%) call a Universal Router directly.

| | all 1,994 | the 681 with a price limit |
|---|---|---|
| contain a v4 swap | 93.2% | 80.6% |
| contain a v3 swap | 6.5% | 18.9% |
| contain a v2 swap | 3.1% | 9.1% |
| sent to router 2.0 / 2.1.1 / 2.1.2 | 78 / 1 / 21% | 52 / 3 / 45% |
| covered by the two commands of the draft's example | 0.7% | 1.9% |
| covered by the eight commands of its fuller rewrite ([forshtat/ERCs#14](https://github.com/forshtat/ERCs/pull/14)) | 6.0% | 17.5% |
| covered here | 100% | 100% |

1,313 of the 1,994 set no limit at all on what they receive. That suggests automated senders, so the second column is the one to read for people. One day of Mainnet only, direct calls only.

14 commands and 9 v4 actions were enough for the whole sample.

### Other chains

The same descriptors, built with each chain's own position managers, on calls sampled over the same 24 hours:

| chain | blocks | router calls | on 1.x / 2.0 / 2.1+ | rendered |
|---|---|---|---|---|
| Unichain | 5,000 | 963 | 0 / 951 / 12 | 963 |
| Base | 3,000 | 456 | 0 / 423 / 33 | 456 |
| BNB Chain | 1,500 | 267 | 5 / 223 / 39 | 267 |
| Arbitrum | 12,000 | 68 | 0 / 24 / 44 | 68 |
| Polygon | 1,488 | 72 | 17 / 10 / 45 | 72 |
| Optimism | 2,000 | 5 | 0 / 2 / 3 | 5 |

1,831 of 1,831. One of them creates a v4 position through the router (command `0x14`). 22 went to routers older than 2.0, which have two more descriptors here (`survey/older-routers.mjs` lists what those calls carry). Block counts differ because block times do; these samples are small.

### Four generations of routers

| Descriptor | Routers | Command bits read | What it adds |
|---|---|---|---|
| `universal-router-1.0.json` | the first one | 5 (`0x1f`) | v2 and v3 swaps, Permit2, payments, wrap and unwrap |
| `universal-router-1.2.json` | 1.2 | 6 (`0x3f`) | the balance check, sub-plans |
| `universal-router-2.0.json` | 2.0 | 6 (`0x3f`) | v4 swaps, pool creation, position manager calls |
| `universal-router-2.1.json` | 2.1 and 2.2 | 7 (`0x7f`) | per-hop price limits, the full-precision fee, signed routes, the Across deposit |

The command tables and masks of the two older generations were read in the verified source of the deployed routers (Sourcify, exact matches on Mainnet, BNB Chain and Polygon). Their NFT purchases are not described: a call that holds one is refused.

### Commands

Described: the two v2 and two v3 swaps, `V4_SWAP` with its 9 actions, Permit2 permits and transfers (single and batch), `SWEEP`, `TRANSFER`, both fee portions, wrap and unwrap, the balance check, pool creation, sub-plans, and on 2.1+ `executeSigned` and the Across deposit. The calls the router forwards to the position managers are shown with those contracts' own descriptors: the registry's for v3 (permit, then decreaseLiquidity, collect and burn), and `descriptors/v4-position-manager.json` for v4.

The v4 position manager's `unlockData` is bytes that hold an ABI-encoded tuple, `(bytes actions, bytes[] params)`. 2.2.0 has no layout node for ABI data inside bytes: only a `switch` case decodes its payload as a tuple. So the descriptor switches on the first word of `unlockData`, `#.unlockData.[0:32]`, with a single case, `0x00…40`. The contract requires that word (strict encoding, `CalldataDecoder.decodeActionsRouterParams`), so a looser encoding, which it would revert, is refused rather than shown. The descriptor covers every action of `modifyLiquidities`, for direct calls too.

## Checks

- The five descriptors are valid against the draft's 2.2.0 schema (`erc7730-v2.2.0.schema.json`), with its examples as a control: 11 of 12 are valid, and the twelfth, `example-include.json`, only adds to the file it includes, so it is skipped. The schema cannot check everything the text asks: our files of 12 December are still valid for it, and the text of 24 December refuses them. `rules.mjs` checks four of those rules, on our files and on the draft's examples.
- **The ports changed no label.** Every call of both samples (3,825) renders exactly as before each of them. The first one, to the draft of 12 December, was also checked on 390 recent direct `modifyLiquidities` calls to the v4 position manager on Mainnet, Optimism and Unichain, taken from Blockscout for that check and not kept here; three descriptors broken on purpose give 391, 281 and 281 differences on the same calls. After the second, to the draft of 24 December, 77 of the 80 earlier cases read the same and the other three are refused: a sweep minimum with bits above 160, on which `abi.decode` reverts.
- **The correction of 24 December, counted.** Of the 3,825 sampled calls, 2,704 read as they did. In the other 1,121, every line that changed is one of these: 1,101 `TAKE` and 365 `SETTLE` of amount 0 that were not shown and now are, 122 swaps of amount 0 and 13 maximums without a limit now said in words, 33 flagged permits, and one token row that the amount made useless. The counts are those of a separate decoding of the calldata with ethers.
- **The v4 position manager on recent calls.** 464 direct `modifyLiquidities` calls and 133 found inside a `multicall`, on Mainnet and Base on 24 December, not kept here: none is refused. For the 464, every ERC-20 token that left or reached the signer is named, and no more left than shown. Two descriptors broken on purpose give 288 and 29 differences. The correction changed 78 of the 597: 54 with a `SETTLE` of amount 0, 24 with maximums that are no limit.
- **Inputs are read as `abi.decode` reads them in Solidity 0.9.0**, which the draft now asks for: an address with other bits set, a boolean that is neither 0 nor 1, an offset or a length that leaves the data are refused. No sampled call holds one. The decoder of the reader was compared with the compiler's in a local EVM ([`decode-check/`](decode-check)), on the 15,824 distinct inputs of the sampled calls, those of the cases, and 67,200 damaged copies: 28 types, no difference.
- **The types are those the contracts read.** A script, not kept here, compared every argument of every command and v4 action with the variable that receives it in the source of routers 1.0, 1.2, 2.0, 2.1.1, 2.1.2 and 2.2, and of the v4 periphery each one is built with.
- The 1,994 transactions render. The survey was decoded a second time with ethers.
- **Labels against receipts.** For the 681 transactions with a limit, 619 succeeded. In plans with a single swap, the token labelled as sent left the signer (259 of 259, never more than labelled) and the token labelled as received reached them (389 of 389, never less than labelled). ERC-20 legs only: native amounts are not in the logs. Three descriptors broken on purpose give 423, 56 and 9 differences.
- 63 tests with transactions built to mislead: an address appended to a packed path, output sent elsewhere, a 99% fee after the swap, a permit inside the plan, a hook, more commands than inputs, unknown commands, a recipient hidden in a sub-plan, `0x…01` inside a sub-plan, a bridge deposit whose recipient is `0x…01`, a v3 position permit for someone other than the router, a v4 position whose owner is `0x…01`, a position call encoded more loosely than the position manager accepts, a command byte that means a swap on one router and a sub-plan on the next, a sweep minimum with bits above the 160 the router checks, a recipient with other bits set, an offset that leaves the input, a debt left to the signer, a "router balance" that the signer pays, a minimum in a step that may fail.
- The tests that say "simulated on Mainnet" were run with `eth_simulateV1` on the published cases themselves, with a later deadline: nothing is signed or sent, and the balances exist in the simulation only.
- `registry-tests/` holds 24 of the real transactions in the test format of the ERC-7730 registry (raw transaction, token data, expected display), valid against its schema, for the day a runner supports 2.2.0.
- `cases/` holds the calls built to mislead as data: 115 cases, 42 of which must be refused, each with the call and what a careful wallet shows. With the 24 real transactions and five small ones for people who test wallets, that is 144 cases a reader in any language can run ([format](cases/README.md)).

## What we learned

**1. Routers 2.0 and 2.1+ need separate descriptors.** 2.1 widened the command mask from `0x3f` to `0x7f` and added `minHopPriceX36` in the middle of the v4 tuples. Of the 33 calls with a v4 multi-hop swap sent to 2.1 routers, 30 are accepted by the 2.0 descriptor, all with wrong amounts, and 3 are refused. The other way round, all 50 are refused (`survey/wrong-version.mjs`). A test shows 1 ETH displayed as 0.00000000000000064 ETH. With the `0x3f` mask on a 2.1 router, command `0x40` (Across deposit) is read as a v3 swap. The same holds further back: the first router reads five bits of a command, so the byte `0x21` is a v3 swap there and a sub-plan from 1.2 on.

**2. The token of a v4 amount depends on `zeroForOne`**, in 1,776 of the 1,994 transactions. A `switch` whose cases are `{format, params}` does it, one of the case forms the draft lists. Its `tokenPath` reads the pool key of the action, `~.swap.poolKey.currency0`: such a case decodes nothing, so `~` is what it is on the field that carries the `switch`, the decoded action. The draft says so since 24 December; before that it could be read as the amount itself, from where `tokenPath` could not reach the pool key.

**3. "Minimum to Receive" is wrong on a swap that pays the router first.** A fee can be taken afterwards ([example](https://etherscan.io/tx/0xa1b169fea59f5385f271d64b04fcc2c7685effc2751cdf0c96c5d977a6db3cdd): swap minimum 247.36 USDT, the signer received 244.63). Here the swap says "Minimum Output", and "Minimum to Receive" is kept for steps that pay the user.

**4. Zero often means "everything", and that has to be said.** In v4 an amount of 0 is all that is open: what the pool manager owes the router in a `TAKE` or as the input of a swap, what the router owes it in a `SETTLE`. On Mainnet that is 749 of 754 `TAKE`, 43 of 161 `SETTLE` and 75 swaps. Our first labels hid it in `TAKE` and `SETTLE`, for want of a special value ([wishlist item 7](https://github.com/ethereum/clear-signing-erc7730-registry/issues/3181)), and showed "0 USDC" on a swap. Hiding it was a mistake: with a `TAKE` of 1,000 USDC to a stranger, then a `SETTLE` of 0, the signer pays the 1,000 USDC (simulated), and no line said so. The draft can say it without a special value. A `switch` on the amount has a case for 0, whose `tokenAmount` has a threshold of 0: always reached, it shows its message, then the token. No amount is hidden any more. The call of point 3 now reads:

```
   [Swap]
      [Pay]      Pay Pool: Entire router balance USDC · Paid by you: false
      [Swap]     Send: All from earlier steps in USDC · Minimum Output: 247.359992 USDT
      [Receive]  Take from Pool: All available USDT · Recipient: Uniswap router
```

**5. Recipient `0x…02` is the router itself**, in 121 transactions. `senderAddress` covers `0x…01`, nothing covers "this contract". The reader here prints "Uniswap router" by hand.

**6. A sub-plan is an `interaction` with the router itself:** `execute(commands, inputs)` called with the decoded values, its `calleePath` being `@.to`. In the draft, the call an interaction makes carries no value and its `@.from` is the contract making it, unless the interaction names them. The router keeps its lock when it calls itself, so `0x…01` still means the signer in a sub-plan: the interaction sets `spenderPath` to `@.from`. Without it, a reader that follows the draft shows the router where the signer is paid. None of the 3,825 sampled calls holds a sub-plan, so this is checked on built cases only.

**7. `.[]` and `.[-1]`.** In the parameters of a field, `.[]` is the element at the position being shown, in a list as long as the one shown. It replaced `$index` on 24 December, and it settled a case we had left to the reader: a call with more commands than inputs, or the other way round, is now refused by the text, as the router does. In a nested iteration (v4 actions inside commands) the reader takes the position in the innermost one; the text used to say so and no longer does. A decoded sequence takes index and slice selectors, `.[-1]` included (the last hop of a packed v3 path). A position that does not exist makes the descriptor invalid for that call.

**8. A call the router forwards needs a file per chain, and a careful reader.** Commands `0x11`, `0x12` and `0x14` carry a whole call to a position manager, which ERC-7730's `calldata` format covers. Its `callee` is a constant, and the position managers differ from chain to chain, so the descriptors are built per chain (`build(version, chainId)` in `gen.mjs`; the two files here are Mainnet's). Inside that call the sender is the router: a reader that prints the signer as "you" has to keep that meaning when it goes one call down. The router checks that `0x11` is a permit, not who the permit is for, so the operator is what to read there. And in the v4 position manager `0x…01` is the caller: through the router, a position whose owner is `0x…01` belongs to the router, not to the signer.

**9. A token named without an amount cannot be the native currency.** `tokenAmount` has `nativeCurrencyAddress`; `tokenTicker` and `addressName` do not. In the position manager, `SETTLE_PAIR`, `TAKE_PAIR`, `CLOSE_CURRENCY` and `SWEEP` name a currency and carry no amount, so ETH is shown there as the zero address.

**10. From the 1.2 router on, `SWEEP` checks only 160 bits of its minimum.** The tags up to v1.2.2 decode the command with `abi.decode` as `(address, address, uint256)`. From v1.4.0 to 2.2.0 the minimum is read in assembly into a `uint160`, under a comment that still says `uint256`, and only its low 160 bits are checked. Simulated on Mainnet (`eth_call`, nothing signed) with a minimum of 2^160: the 1.0 router reverts; the 1.2 router, the 2.0 router and both 2.1 routers accept it as a minimum of 0. The 1.2 router behaves like the later code, not like the tag v1.2.2. Declared `uint256`, a minimum with high bits set showed a floor of 5.8 × 10^70 USDC where the router checked for 0.000001 USDC. The descriptors from 1.2 on declare `uint160`, on which `abi.decode` reverts when higher bits are set, so such a call is refused. None of the 638 sampled calls with a sweep has one. Since 24 December the draft has a rule for this: "A descriptor MUST NOT use a tuple case if the contract reads different values than `abi.decode` from a payload that `abi.decode` accepts". Its own example still declares `uint256`, for the 2.0 router.

**11. An amount of 2^255 is what the router holds, whoever pays.** When `payerIsUser` is true, the signer pays as much as the router holds, and anybody can raise that by sending it tokens. Simulated with 40,000 USDC or DAI in the router: the signer pays 40,000 and the router keeps its own, for a v3 swap on routers 1.0 to 2.1.2, for `SETTLE` on those that have v4, and in the v4 position manager. A single message, "Entire router balance", said the opposite. A `switch` on `payerIsUser` now keeps it for what the router pays, and says "Unlimited" when the signer does. All 160 uses in the sampled calls are paid by the router.

**12. A step can be allowed to fail, and then what it promises is not promised.** The high bit of a command lets it fail while the rest of the call goes on. Simulated on routers 1.2 to 2.1.2: a swap sends 1,000 USDC worth of WETH to the router, then a sub-plan collects at least 1 WETH for the signer. With the flag on the sub-plan the collection fails, the call succeeds, and the WETH stays in the router, where anybody can take it. A flagged balance check protects nothing either. Each command described here was tried on an input that makes it fail. From 2.0 on, the flag works on Permit2 permits, the balance check, pool creation, position calls and sub-plans; on 1.2, on the balance check and sub-plans only; on 1.0, on none. The other commands, such as a swap or a sweep, cancel the call whatever the flag says. The steps are now a bundle, as in the draft's example, with "Allowed to Fail" before a step whose flag is set. The draft forbids a bundle inside a bundle. We read that as a rule about the fields of a descriptor, not about a call shown inside a step, since a sub-plan is one. Uniswap's SDK allows the flag on sub-plans only; 33 sampled calls have it, all on a permit.

A packed v3 path decoded as `token | (fee | token)*` refuses the appended address of [registry#3136](https://github.com/ethereum/clear-signing-erc7730-registry/issues/3136).

The wording of every label, command by command, is in [LABELS.md](LABELS.md).

## Run

```
npm ci
npm test                                  # descriptors, traps, the cases as data, the registry tests, the whole sample
node schema-check.mjs <ERCs of #1925>/assets/erc-7730   # the schema, then the rules it cannot check
node controls.mjs survey/sample.json survey/limited.json   # reads receipts from a public node
node registry-tests.mjs survey/sample.json survey/limited.json <registry>/specs/erc7730-tests-v2.schema.json
cd decode-check && npm ci --ignore-scripts && node check.mjs   # the decoder against the compiler
```

`gen.mjs` writes the descriptors, `labels.mjs` the table of labels, `reader.mjs` is the reader (about 310 lines, it refuses instead of guessing), `rules.mjs` checks what the schema cannot, `survey/` holds the sample and how it was taken.

## Not done

NFT purchases on the routers before 2.0, receipts on other chains, hardware screens, translation. The reader is for checking the labels, not for a wallet.

MIT licence.
