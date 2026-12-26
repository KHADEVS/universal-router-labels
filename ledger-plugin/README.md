# Ledger's Uniswap plugin on the same calls

Ledger devices show Universal Router calls with a plugin of their own, [LedgerHQ/app-plugin-uniswap](https://github.com/LedgerHQ/app-plugin-uniswap). In the working group's call of 9 December 2026 ([notes](https://github.com/ethereum/clear-signing-erc7730-registry/issues/3286)), Ledger said it would check whether its devices can support the custom encoding extension, and that it could drop this plugin if they can.

This folder runs the plugin's own code on the router calls of [`survey/`](../survey), so that the two ways of showing a swap can be compared on the same transactions.

## Result

| 24 hours of router calls | reach the plugin's review screens | shown by the descriptors of this repository |
|---|---|---|
| Mainnet, all 1,994 | 44 (2.2%) | 1,994 |
| Mainnet, the 681 that set a price limit | 44 (6.5%) | 681 |
| Mainnet, the 1,563 to router 2.0 | 44 (2.8%) | 1,563 |
| Six other chains, 1,831 | 0 | 1,831 |

Where the plugin stops on Mainnet, first reason only:

| reason | calls |
|---|---|
| a `V4_SWAP` command, which it does not read | 1,514 |
| a router other than 2.0: the plugin accepts only `0x66a9893c…a8af` | 431 |
| a `PERMIT2_TRANSFER_FROM` command | 2 |
| a `TRANSFER` command | 2 |
| `execute` without a deadline (selector `0x24856bc3`) | 1 |

On the six other chains every call stops at the start, at the same address check.

## On Speculos

Twelve of these calls were also sent to Ledger's Ethereum app 1.22.5 with the plugin, on Speculos ([`speculos/`](speculos)). With a plugin entry for the call, each outcome is the one the harness predicts. The four calls the plugin accepts show the same label and value pairs as here and are signed. Where the plugin stops, the app answers `0x6a80` with no screen, even with blind signing on. Ledger's JavaScript library (`@ledgerhq/hw-app-eth` 7.14) sends no plugin entry for routers 2.0 and 2.1, so a call resolved by it goes to blind signing.

## What a device has to handle

The same calls, measured for any wallet that shows them in full:

| per call | median | 90th percentile | 99th percentile | max |
|---|---|---|---|---|
| Mainnet: calldata, bytes | 1,124 | 1,540 | 3,514 | 10,682 |
| Mainnet: commands | 1 | 2 | 5 | 43 |
| Mainnet: v4 actions, all `V4_SWAP` commands together | 3 | 3 | 6 | 21 |
| Mainnet: v4 actions in one `V4_SWAP` | 3 | 3 | 5 | 10 |
| Mainnet: label and value pairs these descriptors show | 7 | 9 | 23 | 87 |
| Other chains: calldata, bytes | 1,092 | 1,412 | 2,254 | 5,018 |
| Other chains: label and value pairs these descriptors show | 5 | 13 | 18 | 30 |

On these calls the display never goes deeper than two levels: a command, and the v4 actions inside it. None of them holds a sub-plan. Five Mainnet calls (0.3%) have more than 8 commands, the plugin's limit (`MAX_COMMANDS_HANDLED`).

The 2,175 router calls sampled in December on eleven more chains were not run through the plugin. They ask for more: up to 15,492 bytes and 114 label and value pairs, and three levels for the 620 that hold sub-plans, up to 11 of them in one call.

## How

- Plugin at [`653ecf3`](https://github.com/LedgerHQ/app-plugin-uniswap/commit/653ecf31e620d8aec1517d7ed95ad7e02123b375), version 1.5.1: the commit its device release tags point to (for example `nanox_2.7.0_1.5.1_sdk_v26.0.2`). Its `src/` is the same on `master` (`e493b4e`), and differs only in formatting on `develop` (`887d7fb`). Plugin SDK at `b2a2fec`, the submodule of that commit; [ledger-secure-sdk](https://github.com/LedgerHQ/ledger-secure-sdk) at `41212afe` (two commits after v26.6.5); clang 18.
- [`replay.c`](replay.c) is the driver of the plugin's own fuzzing harness (`fuzzing/fuzz_plugin.c`), fed with transactions instead of random bytes, and built with the harness's mocks (`fuzzing/mocks.c`) by [`build.sh`](build.sh). It calls the plugin in the Ethereum app's order: `init_contract`, one `provide_parameter` per 32-byte word, `finalize`, `provide_token`, `query_contract_id`, then every screen.
- The mocks derive a placeholder key, so after `init_contract` the plugin's own address is set to the signer of the call.
- Built with AddressSanitizer and UndefinedBehaviorSanitizer: no report on these 3,825 calls.
- [`compare.mjs`](compare.mjs) reads which word the plugin stopped at and names the command being read at that point.

```
node survey/unpack.mjs
node ledger-plugin/lines.mjs mainnet > mainnet.txt
node ledger-plugin/lines.mjs chains > chains.txt
# with a checkout of LedgerHQ/app-plugin-uniswap at 653ecf3 (submodule included) and the Ledger C SDK
bash ledger-plugin/build.sh <app-plugin-uniswap> <C SDK> ./replay
./replay < mainnet.txt | gzip -9n > ledger-plugin/replay-mainnet.jsonl.gz
./replay < chains.txt | gzip -9n > ledger-plugin/replay-chains.jsonl.gz
node ledger-plugin/compare.mjs ledger-plugin/replay-mainnet.jsonl.gz ledger-plugin/replay-chains.jsonl.gz
```

## What this does not cover

- It is not a device. The Ethereum app's own steps before the plugin are not run here, in particular the CAL data that routes a contract and a selector to the plugin. [`speculos/`](speculos) runs them on Speculos for 12 calls.
- Every token is given to the plugin as unknown, so the 44 calls it accepts show a warning and amounts without decimals. On a device the CAL knows most tokens: that changes what the screens say, not whether the plugin accepts the call.
- Open pull requests [#38](https://github.com/LedgerHQ/app-plugin-uniswap/pull/38), [#39](https://github.com/LedgerHQ/app-plugin-uniswap/pull/39) and [#40](https://github.com/LedgerHQ/app-plugin-uniswap/pull/40) (July 2026) add other chains, longer routes, `V4_SWAP` and the 2.1 layout. They are not merged and were not run here. Their description measures 9.1% of production Uniswap traffic for version 1.5.1, on a sample of its own.
