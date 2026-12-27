# Labels for the Uniswap Universal Router

What a wallet should show when someone signs a Universal Router call, written as ERC-7730 2.2.0 descriptors, and checked against real transactions and the deployed routers. 2.2.0 is the draft of [ethereum/ERCs#1925](https://github.com/ethereum/ERCs/pull/1925), which brings custom encoding layouts into ERC-7730 itself. It is read here at commit `115580f` of 2026-12-27.

This is a proposal, not a registry entry: the draft is not merged, and no wallet supports it yet. If you used these labels before 26 December, some of them could mislead: see [what changed](#what-changed-on-25-december).

| Where it stands | |
|---|---|
| Router generations described | 5: the first one, 1.2, 2.0, 2.1 with 2.2, and 2.3 |
| Networks | 22, with one file for each generation ([how](#one-file-for-22-networks)) |
| Mainnet calls that render | 1,994 of 1,994 sampled |
| Calls on 17 other chains | 4,603 of 4,603 sampled |
| Random plans run on the deployed contracts | 31,500: nothing paid or received that the screen does not say |
| Cases published as data | 430; a wallet must refuse 54 of them |
| Already in front of the registry | a fix for its UniswapX descriptors, [pull request 3293](https://github.com/ethereum/clear-signing-erc7730-registry/pull/3293) |
| Tests ready for the registry | [151](registry-tests), 42 of them real transactions, on nine networks |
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
   [Fee]      Fee: 0.25% · Fee Taken from: Entire router balance USDC · Fee Recipient: 0xcD6b…9799
   [Collect]  Collect All, at Least: 303.471573 USDC · Recipient: You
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

The same files, on calls sampled over the same 24 hours:

| chain | blocks | router calls | on 1.x / 2.0 / 2.1+ | rendered |
|---|---|---|---|---|
| Unichain | 5,000 | 963 | 0 / 951 / 12 | 963 |
| Base | 3,000 | 456 | 0 / 423 / 33 | 456 |
| BNB Chain | 1,500 | 267 | 5 / 223 / 39 | 267 |
| Arbitrum | 12,000 | 68 | 0 / 24 / 44 | 68 |
| Polygon | 1,488 | 72 | 17 / 10 / 45 | 72 |
| Optimism | 2,000 | 5 | 0 / 2 / 3 | 5 |

1,831 of 1,831. One of them creates a v4 position through the router (command `0x14`). 22 went to routers older than 2.0, which have two more descriptors here (`survey/older-routers.mjs` lists what those calls carry). Block counts differ because block times do; these samples are small.

Eleven more chains, in blocks spread over the five days before 26 December, with the calls to the v4 position manager this time:

| chain | blocks | router calls | on 2.0 / 2.1+ | position manager calls | rendered |
|---|---|---|---|---|---|
| Ink | 3,884 | 1,330 | 234 / 1,096 | 525 | 1,855 |
| Robinhood Chain | 3,667 | 590 | 0 / 590 | 50 | 640 |
| Arc | 4,405 | 199 | 0 / 199 | 4 | 203 |
| Elysium | 716 | 32 | 0 / 32 | 7 | 39 |
| Soneium | 2,000 | 8 | 1 / 7 | 2 | 10 |
| Linea | 3,541 | 2 | 0 / 2 | 6 | 8 |
| Avalanche | 3,202 | 5 | 0 / 5 | 1 | 6 |
| Celo | 2,652 | 4 | 0 / 4 | 0 | 4 |
| X Layer | 600 | 2 | 0 / 2 | 1 | 3 |
| World Chain | 1,038 | 3 | 0 / 3 | 0 | 3 |
| Monad | 1,275 | 0 | 0 / 0 | 1 | 1 |

2,772 of 2,772. 620 of them hold sub-plans, on Ink and Robinhood Chain (point 12). HyperEVM, MegaETH, Tempo and Zora were sampled too, and had no such call in 680 to 2,085 blocks each.

### One file for 22 networks

Each file lists the routers of its generation on every network where [Uniswap lists one](https://github.com/Uniswap/universal-router/tree/9df87d08054fe3e73e4096efaeb42a848020c694/deploy-addresses): 96 addresses on 22 networks. Each version is the same code wherever it is, apart from the values written into it when it was deployed. Of those, only the position managers matter to a label (point 8), and a map in each file gives them by chain.

[`deployments.json`](deployments.json) holds the routers and the position managers, and `node check-deployments.mjs` compares it with the chains in a few seconds: the code of these 96 routers and of the 44 position managers, and the managers that each router holds.

Left out: the test networks; Blast, where no public node answered; and the 2.1.1 router of Tempo, which is another build. The v4 position manager of HyperEVM and Elysium is a later build than the others. Its source was compared with theirs: the same actions, read the same way.

### Five generations of routers

| Descriptor | Routers | Command bits read | What it adds |
|---|---|---|---|
| `universal-router-1.0.json` | the first one | 5 (`0x1f`) | v2 and v3 swaps, Permit2, payments, wrap and unwrap |
| `universal-router-1.2.json` | 1.2 | 6 (`0x3f`) | the balance check, sub-plans |
| `universal-router-2.0.json` | 2.0 | 6 (`0x3f`) | v4 swaps, pool creation, position manager calls |
| `universal-router-2.1.json` | 2.1 and 2.2 | 7 (`0x7f`) | per-hop price limits, the full-precision fee, signed routes, the Across deposit |
| `universal-router-2.3.json` | 2.3 | 7 (`0x7f`) | amounts read while the call runs, an exact unwrap, pool fee updates |

The commands, masks and tuples were read in the verified source of the deployed routers. The two 2.2.0 routers are not verified on Sourcify: the tag `2.2.0`, compiled with the settings of Uniswap's repository, gives their code, but for the values written at deployment. The NFT purchases of the two older generations are not described: a call that holds one is refused.

2.3.1 has been live since 17 December, at the same address on 25 chains, test networks included. Up to the end of 24 December no wallet had sent it a swap directly on Mainnet: the 32 found there came through other contracts.

### Commands

Described: the two v2 and two v3 swaps, `V4_SWAP` with its 9 actions, Permit2 permits and transfers (single and batch), `SWEEP`, `TRANSFER`, both fee portions, wrap and unwrap, the balance check, pool creation, sub-plans, on 2.1+ `executeSigned` and the Across deposit, and on 2.3 its four new commands. The calls the router forwards to the position managers are shown with those contracts' own descriptors: the registry's for v3 (permit, then decreaseLiquidity, collect and burn), and `descriptors/v4-position-manager.json` for v4.

The v4 position manager's `unlockData` is bytes that hold an ABI-encoded tuple, `(bytes actions, bytes[] params)`. 2.2.0 has no layout node for ABI data inside bytes: only a `switch` case decodes its payload as a tuple. So the descriptor switches on the first word of `unlockData`, `#.unlockData.[0:32]`, with a single case, `0x00…40`. The contract requires that word (strict encoding, `CalldataDecoder.decodeActionsRouterParams`), so a looser encoding, which it would revert, is refused rather than shown. The descriptor covers every action of `modifyLiquidities`, for direct calls too.

The other functions of that contract are described as well: `multicall`, the creation of a pool, the approvals for Permit2, and the transfer, the operators, the permits and the subscriber of a position. Where the v3 position manager has the same function, the words are those of the registry's file for it.

## Checks

- **Schema and text.** The six descriptors are valid for the draft's 2.2.0 schema (`erc7730-v2.2.0.schema.json`). So are 11 of its 12 examples; the twelfth, `example-include.json`, only adds to the file it includes, so it is skipped. The schema cannot check everything the text asks: `rules.mjs` checks six more rules, on our files and on the draft's examples.
- **Real calls.** The 6,597 sampled calls render. The Mainnet survey was decoded a second time with ethers.
- **Labels against receipts.** For the 681 Mainnet transactions with a limit, 619 succeeded. In plans with a single swap, the token labelled as sent left the signer (259 of 259, never more than labelled) and the token labelled as received reached them (389 of 389, never less than labelled). ERC-20 legs only: native amounts are not in the logs. Three descriptors broken on purpose give 423, 56 and 9 differences. On ten of the chains sampled in December, 855 receipts, 833 of them of calls that succeeded: the 452 payments of the signers are all named, and none is above its lines. Of the 349 outputs that a single swap owed to the signer, 348 arrived in full; the other is a token that keeps a part of each transfer (point 13). Two more checks, not kept here: the 207 approvals that Permit2 recorded for the sampled Mainnet calls are on the screen as recorded (token, amount, spender and expiration), and of the 1,989 calls that carry a deadline, the 2 that were included after it reverted.
- **Random plans on the real contracts.** `random-plans.mjs` makes plans at random, many of them hostile, runs them on Mainnet with `eth_simulateV1`, and compares what moved with what the screen says. 31,500 plans, about 29,800 of them different, on six routers and the v4 position manager (1,500 for each of the seeds 1, 2 and 11); 23,534 succeed. No token and no ETH left the signer without a line that says so, or beyond what it says; a line that pays "everything owed" is held to what the other lines leave to be paid. Nobody was paid without being shown, and that goes for what stays in the router or in the position manager, where anybody can take it. A fee was never more than the share shown, and what a step promises was delivered, unless the screen says that the step may fail. Every position that was made, moved or closed is on the screen, with its new owner, and a new one with its range and the fee of its pool. So is every new operator, every new pool, and every Across deposit, with the depositor, the recipient, the output, the chain and the date of refund that the pool recorded. The labels broken on purpose in twenty-two ways are all found. No plan holds a permissions adapter (point 15). Nothing is signed or sent, and the balances exist in the simulation only.
- **Bytes that the screen does not show.** A script, not kept here, makes 400 more plans for each of the seven contracts and changes one 32-byte word of the call at a time, in six ways: 605,219 copies. 390,743 are refused and 176,174 show another screen. The 38,302 that show the same screen were simulated: 21,539 revert, and the 16,763 that succeed keep what the screen says, by the same checks. With the line of the fee recipient removed on purpose, the same run on router 2.1.2 finds 339 copies whose screen hides a payment.
- **A second reader**, written from the text of the draft and not kept here, refuses the same calls and shows the same lines as `reader.mjs`: for the 6,597 sampled calls, the 600 calls of the position manager below, the 279 cases built here and every one of these copies.
- **A third reader**, which we did not write: the prototype of 2.2.0 in Sourcify's library ([clear-signing#63](https://github.com/sourcifyeth/clear-signing/pull/63), at `30cad73`), on which the registry runs its tests. It shows the same lines for 7,226 real calls, these 7,197 among them, apart from a deadline in 137 of them, which is beyond the last date that JavaScript can hold and which each writes in its own way. On 80,000 damaged copies, wherever both show something, it is the same.
- **The v4 position manager on recent calls.** 600 transactions sent to it on Mainnet and Base on 24 December, not kept here: 464 `modifyLiquidities`, 133 `multicall` and 3 transfers of a position. None is refused, every ERC-20 token that left the signer is named, and no more left than shown. In the `multicall`, so are the 69 approvals, the 109 pools and the 137 positions they made. Four descriptors broken on purpose give 113, 153, 69 and 52 differences. Each of the 485 positions that these calls made is on the screen as the chain recorded it: its owner, its range, its liquidity and the fee of its pool. What the screen cannot say: the 3 transferred positions went to a contract that took tokens out of them, paid the signer and gave them back, on instructions in the data that comes with the transfer. That data is shown as bytes.
- **Router 2.3.1 in its first week.** 94 plans that other contracts sent to it, on Mainnet, Base, Optimism and Unichain, not kept here: all render, and none paid more than its screen says.
- **Inputs are read as `abi.decode` reads them in Solidity 0.9.0**, which the draft asks for: an address with other bits set, a boolean that is neither 0 nor 1, an offset or a length that leaves the data are refused. No sampled call holds one. The decoder of the reader was compared with the compiler's in a local EVM ([`decode-check/`](decode-check)): 42 types, 28,819 distinct inputs taken from the sampled calls and the cases, and 100,800 damaged copies, with no difference.
- **The types are those the contracts read.** A script, not kept here, compared every argument with the variable that receives it, in the source of routers 1.0, 1.2, 2.0, 2.1.1, 2.1.2, 2.2 and 2.3.1, and of the v4 periphery each one is built with: 185 commands and actions, no difference. So were the functions of each contract: all those that a person can call are described, apart from the ones listed under [Not done](#not-done).
- **Traps.** 106 tests, most of them with calls built to mislead: output sent elsewhere, a 99% fee after the swap, an address appended to a packed path, a recipient hidden in a sub-plan, a hook, a debt left to the signer, a minimum in a step that may fail, an "exact" output that is not, ETH sent along with a position call, a position given away behind a harmless first call, a bridge deposit that a stranger owns, two pools that differ by their fee alone, `0x…01` where it is nobody, inputs that do not decode, unknown commands. The others are on the maps, the shared definitions, the dates and the tests for the registry. When the labels, the maps or the reader are broken in 252 ways, one at a time, at least one test fails each time (that script is not kept here).
- Where a test says "simulated on Mainnet", the published case itself was run with `eth_simulateV1`, with a later deadline.
- **Tests for the registry.** `registry-tests/` holds 151 calls in the test format of the ERC-7730 registry (raw transaction, token data, expected display), at least one for each function. 42 of them are real transactions, on nine networks. All 151 pass in the registry's own test runner, once it uses the library of clear-signing#63. `registry-coverage.mjs` measures what they would let through: it breaks each text, amount limit, case, format and rule of visibility of a descriptor alone, in 3,362 ways, and a test fails each time, but for 274: 155 that this format cannot show, such as the name of a step or a call that is refused, and 119 that only a call without meaning would show, such as a v3 swap of the zero address.
- `cases/` holds the calls built to mislead as data: 274 cases, 54 of which must be refused, each with the call and what a careful wallet shows. With the 151 tests for the registry and five small transactions for people who test wallets, that is 430 cases a reader in any language can run ([format](cases/README.md)).

## What we learned

**1. Routers 2.0 and 2.1+ need separate descriptors.** 2.1 widened the command mask from `0x3f` to `0x7f` and added `minHopPriceX36` in the middle of the v4 tuples. Of the 33 calls with a v4 multi-hop swap sent to 2.1 routers, 30 are accepted by the 2.0 descriptor, all with wrong amounts, and 3 are refused. The other way round, all 50 are refused (`survey/wrong-version.mjs`). A test shows 1 ETH displayed as 0.00000000000000064 ETH. With the `0x3f` mask on a 2.1 router, command `0x40` (Across deposit) is read as a v3 swap. The same holds further back: the first router reads five bits of a command, so the byte `0x21` is a v3 swap there and a sub-plan from 1.2 on. 2.3 reads the tuples of 2.1, and gives some of their values another meaning (points 5 and 16).

**2. The token of a v4 amount depends on `zeroForOne`**, in 1,776 of the 1,994 transactions. A `switch` whose cases are `{format, params}` does it, one of the case forms the draft lists. Its `tokenPath` reads the pool key of the action, `~.swap.poolKey.currency0`: such a case decodes nothing, so `~` is what it is on the field that carries the `switch`, the decoded action.

**3. "Receive" is only true of a step that pays the signer.** On a swap that pays the router first, a fee can be taken afterwards ([example](https://etherscan.io/tx/0xa1b169fea59f5385f271d64b04fcc2c7685effc2751cdf0c96c5d977a6db3cdd): swap minimum 247.36 USDT, the signer received 244.63). So a swap says "Minimum Output". A `TAKE` says "Take": 2,788 of the 3,650 sampled pay the router or a third address. "Minimum to Receive" is kept for `TAKE_ALL`, which can pay nobody but the signer. `SWEEP` and `UNWRAP_WETH` say "Collect All, at Least" and "Unwrap All, at Least": they move all that the router holds, and most of their minimums are 0 (1,460 of 1,518 and 209 of 351).

**4. Zero often means "everything", and that has to be said.** In v4 an amount of 0 is all that is open: what the pool manager owes the router in a `TAKE` or as the input of a swap, what the router owes it in a `SETTLE`. On Mainnet that is 749 of 754 `TAKE`, 43 of 161 `SETTLE` and 75 swaps. Our first labels hid it in `TAKE` and `SETTLE`, for want of a special value ([wishlist item 7](https://github.com/ethereum/clear-signing-erc7730-registry/issues/3181)), and showed "0 USDC" on a swap. Hiding it was a mistake: with a `TAKE` of 1,000 USDC to a stranger, then a `SETTLE` of 0, the signer pays the 1,000 USDC (simulated), and no line said so. The draft can say it without a special value. A `switch` on the amount has a case for 0, whose `tokenAmount` has a threshold of 0: always reached, it shows its message, then the token. The call of point 3 now reads:

```
   [Swap]
      [Pay]   Pay Pool: Entire router balance USDC · Paid by you: false
      [Swap]  Send: All from earlier steps in USDC · Minimum Output: 247.359992 USDT
      [Take]  Take from Pool: All available USDT · Recipient: Uniswap router
```

Permit2 has a zero of its own. An approval whose expiration is 0 did not end in 1970: it is good until the block ends. Simulated: the spender takes 1,000 USDC in the same block, and is refused in the next one. Of 348 sampled permits, 4 have it, and 147 never end.

**5. `0x…01` is the signer and `0x…02` the router, but not everywhere.** `senderAddress` covers the first. For the second, in 121 of the Mainnet transactions, a `switch` on the address has a case with a `label`, "Uniswap router". Some commands use the address as it is: the batch transfer and the balance check before 2.3, `PERMIT2_TRANSFER_FROM` on the first router, the Across deposit. There `0x…01` belongs to nobody, and what is sent to it is lost (simulated), so it is shown as the address it is. Until 25 December our labels said "You" in both of these transfers. None of the sampled calls does it.

**6. A sub-plan is a call of the router to itself.** Its input holds the arguments of `execute(commands, inputs)`, without the four bytes that name the function. That is what `calldata` reads when it is given a `selector`, with `@.to` as its `calleePath`. In the draft, the `@.from` of such a call is the contract that makes it and its `@.value` has no value, unless the field gives them. The router keeps its lock when it calls itself, so `0x…01` still means the signer in a sub-plan: the field sets `spenderPath` to `@.from`. Without it, a reader that follows the draft shows the router where the signer is paid. No ETH goes with the call, and the field says so with an `amount` of 0: the first line of each file reads `@.value`. 620 sampled calls hold sub-plans (point 12), and none of them names `0x…01` there, so this is checked on built plans only.

**7. `.[]` and `.[-1]`.** In the parameters of a field, `.[]` is the element at the position being shown, in a list as long as the one shown. That settles a case we had left to the reader: a call with more commands than inputs, or the other way round, is refused by the text, as the router does. In a nested iteration (v4 actions inside commands) the reader takes the position in the innermost one; the text used to say so and no longer does. A decoded sequence takes index and slice selectors, `.[-1]` included (the last hop of a packed v3 path). A position that does not exist makes the descriptor invalid for that call.

**8. A call the router forwards needs a map, and a careful reader.** Commands `0x11`, `0x12` and `0x14` carry a whole call to a position manager, which ERC-7730's `calldata` format covers. The router has the address of that contract in its code, and it differs from chain to chain, so nothing in the call says it. A reference to a map (`metadata.maps`), read with `@.chainId`, can stand where a constant `callee` does. Until 26 December we had missed that, and wrote one file per chain. A map with no value for a chain makes the whole file unusable there, so `rules.mjs` checks that each of them has one for every chain of the file. The field also has an `amount` of 0, because the files of both position managers show the ETH sent with the call, `@.value`. Inside that call the sender is the router: a reader that prints the signer as "you" has to keep that meaning when it goes one call down. The router checks that `0x11` is a permit, not who the permit is for, so the operator is what to read there. In the v4 position manager `0x…01` is the caller: through the router, a position whose owner is `0x…01` belongs to the router, not to the signer. Two of its actions, `CLOSE_CURRENCY` and `CLEAR_OR_TAKE`, pay the caller without naming it, so a line does. Simulated on 2.1.2: 1,000 USDC of the signer go through the position manager and end in the router, where anybody can take them.

And `0x14` hands on all the ETH that the router holds. That is in no argument, and until 26 December we wrote that no label could say it. The amount cannot be said, but the fact can. "Sent with Next Step: Entire router balance ETH" now comes before the step, whose own `amount` stays 0 since nothing in the call gives another. The line is a field on the byte of the command, hidden for each byte that is another command: `visible` compares whole values, and a `switch` has no case that shows nothing. It matters most on Celo and Arc, where the native currency is an ERC-20 token too. Simulated on Celo, on routers 2.1.2 and 2.3.1: 100 USDC are swapped for at least 500 CELO, paid to the router; a `0x14` without any action takes them along; the last step collects 0 CELO for the signer; and a stranger takes 1,921 CELO out of the position manager. On Arc, 1,000 USDC that the signer sends to the router go the same way.

**9. A token named without an amount cannot be the native currency, unless a constant stands in.** `tokenAmount` has `nativeCurrencyAddress`; `tokenTicker` and `addressName` do not. In the position manager, `SETTLE_PAIR`, `TAKE_PAIR`, `CLOSE_CURRENCY` and `SWEEP` name a currency and carry no amount, and ETH was shown there as the zero address: in 152 of 166 recent `SWEEP`, for one. A field can hold a constant `value`. With 0 as the value and as the threshold, a `tokenAmount` shows its message and the token: "Everything owed in ETH", "Entire balance ETH".

**10. From 1.2 to 2.2, `SWEEP` checks only 160 bits of its minimum.** The tags up to v1.2.2 decode it with `abi.decode`, as a `uint256`. From v1.4.0 to 2.2.0 it is read in assembly into a `uint160`, under a comment that still says `uint256`. Simulated on Mainnet with a minimum of 2^160: 1.0 and 2.3.1 revert, while 1.2, 2.0, 2.1.1 and 2.1.2 accept it as a minimum of 0. (The deployed 1.2 router behaves like the later code, not like the tag v1.2.2.) Declared `uint256`, a minimum with high bits set showed a floor of 5.8 × 10^70 USDC where the router checked for 0.000001 USDC. So the descriptors from 1.2 to 2.1 declare `uint160`, on which `abi.decode` reverts when higher bits are set, and such a call is refused. None of the 1,510 sampled calls with a sweep has one. The draft has a rule for this: "A descriptor MUST NOT use a tuple case if the contract reads different values than `abi.decode` from a payload that `abi.decode` accepts". Its own example, for the 2.0 router, declares `uint160` since 26 December.

**11. An amount of 2^255 is what the router holds, whoever pays.** When `payerIsUser` is true, the signer pays as much as the router holds, and anybody can raise that by sending it tokens. Simulated with 40,000 USDC or DAI in the router: the signer pays 40,000 and the router keeps its own, for a v3 swap on every router, for `SETTLE` on those that have v4, and in the v4 position manager. A single message, "Entire router balance", said the opposite. A `switch` on `payerIsUser` now keeps it for what the router pays, and says "Unlimited" when the signer does. All 273 uses in the sampled calls are paid by the router.

**12. A step can be allowed to fail, and then what it promises is not promised.** The high bit of a command lets it fail while the rest of the call goes on. Simulated on routers 1.2 to 2.3.1: a swap sends 1,000 USDC worth of WETH to the router, then a sub-plan collects at least 1 WETH for the signer. With the flag on the sub-plan the collection fails, the call succeeds, and the WETH stays in the router, where anybody can take it. A flagged balance check protects nothing either. Each command described here was tried on an input meant to make it fail (the two fee updates of 2.3 never did). From 2.0 on, the flag works on Permit2 permits, the balance check, pool creation, position calls and sub-plans, and on 2.3 on `RESOLVE`; on 1.2, on the balance check and sub-plans only; on 1.0, on none. The other commands, such as a swap or a sweep, cancel the call whatever the flag says. The steps are a bundle, as in the draft's example, with "Allowed to Fail" before a step whose flag is set. The draft forbids a bundle inside a bundle, but for the descriptor of a nested call, and a sub-plan is one. Uniswap's SDK allows the flag on sub-plans only. 691 sampled calls have it: 71 on a permit, and 620 on sub-plans, sent by six accounts on Ink and Robinhood Chain. Each of these holds up to 11 sub-plans, and each sub-plan buys a token for another address, if some account still holds a given balance of it. All 620 calls succeeded, and none of their 2,022 sub-plans did: the receipts hold no event at all, and the last step sent the ETH back.

**13. An exact output is not always exact.** In a v3 swap the pool sends the amount asked for, or the swap fails, on every router. Before 2.3, a v2 or v4 swap can deliver less and go through. Simulated with a swap that asks for 1 WETH and pays at most 3,000 USDC: in a v4 pool that is almost empty, routers 2.0 and 2.1.1 pay 2,993 USDC for 0.0000966 WETH; on a v2 route through a token that keeps part of each transfer, every router up to 2.1.2 pays 2,888 USDC for 0.003 WETH. 2.1.2 refuses the first, 2.3.1 refuses both. Until 2.2 these swaps read "Target Output"; what is sure is the minimum of the step that pays the signer, if it has one. 602 sampled swaps are of this kind, 598 of them on v4. And no label covers a token that keeps a part of each transfer. The minimum of a v2 swap is compared with what reaches the recipient; every other one with what is sent. In a real v3 swap on Arc (`0xc0b5f5319710d6ae7940847316f87c8a999cd394ae0d625fb3ec8096c8185b2c`), the minimum was 172,072 tokens and the signer received 171,190: the token kept 3%.

**14. The ETH sent with a call is in no argument.** What no step uses or sends back stays in the contract, where anybody can take it. The router's descriptors showed it from the start. The position manager's did not, and 99 of the 464 recent direct calls send some. Simulated with 1 ETH: the position manager keeps it, or a `SWEEP` gives it to a stranger. Both now begin with "Native Amount".

**15. On 2.2 and 2.3, the token that a step names may not be the token that moves.** These routers know permissions adapters, which stand for another token in a permissioned pool. When a v4 step or a `SWEEP` names one, the router pays, or collects, the token behind it. Anybody can create an adapter, for any token. Simulated on 2.3.1, with an adapter made for USDC by a stranger. With a `SETTLE`, the screen says "Pay Pool: 1000000000 (unknown token 0x7f49…)", or "1000 v4USDC" if the wallet trusts the name a token gives itself, and the signer pays 1,000 USDC to the stranger. With a `SWEEP` after a swap of 1 ETH paid to the router, it says "Collect All, at Least: 0 (unknown token 0x7f49…)" and the stranger as the recipient, who receives all the USDC of the swap, about 1,580; the signer's own `SWEEP`, with a minimum of 0, then finds none. The same happens on 2.2.0 (HyperEVM, with WHYPE). A descriptor cannot see this. A wallet can: the router's `PERMISSIONS_ADAPTER_FACTORY()` gives the factory, and its `verifiedPermissionsAdapterOf(token)` the token behind. Or it can refuse a step that pays or collects a token it does not know.

**16. On 2.3, an amount can be read while the call runs.** `RESOLVE` (`0x15`) calls a contract that the plan names, and keeps the number it answers. After it, an amount of `type(uint128).max` stands for that number, in swaps, transfers, wraps, `SETTLE`, `TAKE` and the Across deposit. No screen can know it in advance. Ours says "Any amount read on chain, in USDC", and "Amount Set by" with the contract, which whoever wrote the plan has chosen. Minimums and maximums are never read that way: they still limit the swap.

**17. A `multicall` is a contract that calls itself.** More than one recent transaction in five to the v4 position manager is one (133 of 600): an approval or the creation of a pool, then `modifyLiquidities`. Each part is a whole call, so `calldata` covers it, with `@.to` as its `calleePath` and `DELEGATECALL` as its `operation`: the caller, the contract and the ETH are then those of the transaction. Without `operation` a reader takes the contract for the caller, and shows a position made for `0x…01` as the contract's when it is the signer's (simulated). The ETH is sent once and shown in each part, since any of them can use it. Until 25 December our file covered `modifyLiquidities` only, so a wallet could show nothing of these calls.

**18. The depositor of an Across deposit owns it.** The router hands `depositor` to the Across pool as it is. In [Across's source](https://github.com/across-protocol/contracts/blob/1cf673d8df1b8c5d46a15953e598010987028b54/contracts/spoke-pools/SpokePool.sol) that is the account that can speed a deposit up "by modifying the output amount, recipient, and message": it is refunded if nobody fills the deposit before its deadline, and until then its signature lets a relayer deliver another amount to another recipient (`fillRelayWithUpdatedDeposit`). Our labels called it "Refund Address", next to "Recipient on Destination: You". Simulated on routers 2.1.2 and 2.3.1, with 1 ETH for 0.999 WETH to the signer on Base: when the depositor is a stranger, who is also the only relayer allowed until the deadline, Mainnet takes the deposit, and on Base the pool refuses another relayer, refuses a request for a slow fill, and accepts the stranger's fill of 0 wei, paid to the stranger. By the rules of Across ([UMIP-179](https://github.com/UMAprotocol/UMIPs/blob/8f2c7101c3321b9e9365535290c94a44c4506992/UMIPs/umip-179.md)), a fill is valid when its relay data matches a deposit, and its relayer is repaid the input amount less a fee. When the signer is the depositor, the pool refuses that fill: the relayer can fill as agreed, or make the deposit wait for its refund, and no more. So the line now has the label of [the registry's own file for the Across pool](https://github.com/ethereum/clear-signing-erc7730-registry/blob/ecebaf089b5f4324edaccac321d2518867fc615a/registry/across/calldata-Ethereum_SpokePool.json), "Depositor (gets refund, can change recipient and amount)", which said it before we did. Who relays is still not shown. The pool checks the depositor's signature on the destination chain, at the depositor's address, so a contract account owns its deposit only if the same contract answers there (simulated). None of the sampled calls holds an Across deposit, and both examples of [Uniswap's SDK](https://github.com/Uniswap/sdks/blob/b53374dff015cf60f76d4a9b873e65761155325f/sdks/universal-router-sdk/README.md) name the user as depositor, so this is checked on built plans only: `node across-owner.mjs`.

A packed v3 path decoded as `token | (fee | token)*` refuses the appended address of [registry#3136](https://github.com/ethereum/clear-signing-erc7730-registry/issues/3136).

The wording of every label, command by command, is in [LABELS.md](LABELS.md).

## Run

```
npm ci
npm test                                  # descriptors, traps, the cases as data, the registry tests, the whole sample
node random-plans.mjs 2.1.2               # or 1.0, 1.2, 2.0, 2.1.1, 2.3.1, manager: simulates on a public node
node across-owner.mjs 2.1.2               # or 2.3.1: the Across deposit of point 18, simulated on Mainnet and Base
node schema-check.mjs <ERCs of #1925>/assets/erc-7730   # the schema, then the rules it cannot check
node controls.mjs survey/sample.json survey/limited.json   # reads receipts from a public node
node onchain-check.mjs survey/calls/57073.json.gz 300      # the same on another chain, here for 300 calls of Ink
node check-deployments.mjs                # the addresses of deployments.json, against the code on the 22 chains
node registry-tests.mjs                   # makes the tests for the registry again; --to <registry> puts all the files into a checkout of it
node registry-coverage.mjs                # what these tests would let through
cd decode-check && npm ci --ignore-scripts && node check.mjs   # the decoder against the compiler
```

`gen.mjs` writes the descriptors from `deployments.json`, `labels.mjs` the table of labels. `reader.mjs` is the reader (about 340 lines, it refuses instead of guessing); `expand.mjs` gives it a file in the form it has on one chain, and `lookup.mjs` finds the file of a contract. `rules.mjs` checks what the schema cannot. `registry-cases.mjs` holds the calls of the tests for the registry, and `registry.mjs` what is particular to their format. `survey/` holds the samples and how they were taken.

## What changed on 25 December

The labels published in November could mislead. If you copied them, this is what to look at:

- an amount of 0 in `TAKE` and `SETTLE`, which was hidden, and an amount of 0 or without a limit in a swap (4);
- "Entire router balance" where it is the signer who pays (11);
- the flag that lets a step fail, which was not shown (12);
- "Receive" on an output that is not guaranteed, or that goes to somebody else (3, 13);
- the ETH sent with a direct call to the position manager, which was not shown, and ETH named as the zero address (9, 14);
- "You" for `0x…01` in two commands that do not map it (5);
- "Refund Address" for the depositor of an Across deposit, who can also give it another recipient and another amount (18);
- approvals that end with the block, or never (4);
- the minimum of `SWEEP` (10), corrected on 12 December;
- router 2.3, live since 17 December, which had no descriptor (16);
- `multicall` and the other functions of the v4 position manager, which were not described (17);
- the fee of a new pool, and of the pool that a new position goes into, which were not shown.

### And on 26 December

The files went from Mainnet to 22 networks. What they say of a call changed in three places:

- the ETH that the router hands on with command `0x14`, which was not said (8);
- who is paid by `CLOSE_CURRENCY` and `CLEAR_OR_TAKE` in the v4 position manager, which was not said either (8);
- the heading of a sub-plan, now "Uniswap trade" instead of "Sub-plan": it went from an `interaction` to a `calldata` with a `selector`, and reads as the call it is (6).

### And on 27 December

What the screen shows did not change. The draft did ([115580f](https://github.com/ethereum/ERCs/pull/1925/commits/115580f53f400c0993738856f7c42c934d5f9421)): in a call inside a call, `@.value` was 0 when the field gave no `amount`, and now it has no value. So our fields give it (6, 8).

## Not done

- The NFT purchases of the routers before 2.0, and their `collectRewards`.
- `executeNested` on 2.3 and `modifyLiquiditiesWithoutUnlock` on the v4 position manager, which are for contracts.
- `SwapProxy`, the other entry contract of the router's repository.
- The v3 position manager on other chains. The registry's file for it lists Mainnet only, so elsewhere a wallet has to refuse a call that carries command `0x11` or `0x12`. An open [pull request](https://github.com/ethereum/clear-signing-erc7730-registry/pull/3184) adds four chains. The reader here uses that file for the other chains too: the contract is the same.
- The routers of the test networks.
- Native amounts in the receipts, hardware screens, translation.

The reader is for checking the labels, not for a wallet.

MIT licence.
