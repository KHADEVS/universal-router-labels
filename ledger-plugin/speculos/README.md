# Ledger's Uniswap plugin on Speculos

The [harness](..) runs the plugin's code on its own. This folder sends 12 of the same router calls to Ledger's Ethereum app with the plugin, on Speculos (Nano S Plus), and records what the app does with each one: the status word, every screen, and whether the signature recovers to the signer.

## Calls

[`select-cases.mjs`](select-cases.mjs) picks them from the Mainnet sample and the harness output, by command shape ([`cases.json`](cases.json)):

| call | router | commands | in the harness |
|---|---|---|---|
| A1–A4 | 2.0 | the four most common shapes among the 44 calls the plugin shows | shown |
| V1–V4 | 2.0 | the four most common shapes with a `V4_SWAP` | stops at `V4_SWAP` |
| B1, B2 | 2.1.1, 2.1.2 | `V3_SWAP_EXACT_IN`; `TRANSFER` | stops at the router address |
| D1 | 2.0 | `execute` without a deadline (`0x24856bc3`) | answers that it does not handle the selector |
| S1 | 1.2 | A1's calldata sent to router 1.2 (synthetic) | not run |

## How the app gets the plugin entry

Before the signing request, a wallet sends the app a plugin entry signed by Ledger (`SET_EXTERNAL_PLUGIN`: plugin name, contract, selector). Without one, the app does not call the plugin. Two sources were tried:

- `public`: what Ledger's JavaScript library, `@ledgerhq/hw-app-eth` 7.14.0, sends with its default configuration (`ledgerService.resolveTransaction`). For routers 2.0 and 2.1 it sends nothing. Its Uniswap module carries one signed entry, for router 1.2 (`0x3fc91a3a…7fad`). Its other source, `https://cdn.live.ledger.com/plugins/ethereum.json`, answered 404 on 10 December 2026. Version 7.14.2, the latest, has the same code in these parts. Run against the app built with Ledger's production key.
- `testkey`: an entry for each call's own router and selector, signed with Ledger's CAL test key, as the plugin's own tests do (its CI builds the Ethereum app with `CAL_TEST_KEY=1`). This is what the app receives if Ledger's backend serves an entry for that router. Whether it does for routers 2.0 and 2.1 was not checked: its API needs a client token. Run against the app built with `CAL_TEST_KEY=1`. With `--tokens ledger`, the ticker and decimals of the call's tokens are sent too, taken from Ledger's public ERC-20 list and signed again with the test key.

Each source was run with blind signing off (the app's default) and on.

## Result

| call | `public`, blind signing off | `public`, on | `testkey`, off | `testkey`, on |
|---|---|---|---|---|
| A1–A4 | refused¹ | blind-signed² | plugin's review, signed | plugin's review, signed |
| V1–V4 | refused¹ | blind-signed² | `0x6a80`, no screen | `0x6a80`, no screen |
| B1, B2 | refused¹ | blind-signed² | `0x6a80`, no screen | `0x6a80`, no screen |
| D1 | refused¹ | blind-signed² | refused¹ | blind-signed² |
| S1 | `0x6a80`, no screen | `0x6a80`, no screen | `0x6a80`, no screen | `0x6a80`, no screen |

¹ "Blind signing must be enabled in settings", then `0x6a80`.
² "Blind signing ahead", then From, Amount (when the call sends ETH), To, Max fees and the transaction hash. Nothing about the tokens.

All 60 outcomes are the expected ones ([`results/summary.md`](results/summary.md); the rule for each is in [`compare-spot.mjs`](compare-spot.mjs)). With a plugin entry, that is what the harness output predicts. Without one, it is the app's path for a call it cannot clear-sign.

- **Same screens as the harness.** On A1–A4, with no token information, the plugin's label and value pairs on Speculos are the ones the harness printed, in the same order. A2 and A3 show one more, "Swap Recipient:", with the call's own sender. Speculos signs with another key, and the plugin shows the recipient when it is not the signer. With Ledger's token list, A3 reads "Send 6300 NAORIS" and "Get minimum 195.406038 USDT", with no warning.
- **When the plugin refuses a call, the app ends it.** V1–V4 stop at `V4_SWAP`, B1 and B2 at the router address, and S1 at the router address too (its calldata is A1's, which the plugin accepts on router 2.0). In each case the app answers `0x6a80` and shows nothing, even with blind signing on: the call cannot be signed while the entry is loaded. Whether a wallet then tries again without the entry is up to the wallet; no wallet was run here. hw-app-eth reports that `0x6a80` as "Please enable Blind signing or Contract data in the Ethereum app Settings", even when blind signing is already on.
- **When the plugin does not handle the selector** (D1), the app goes on as if there were no plugin.
- **Router 1.2** (S1). The app accepts the library's entry for router 1.2 (`9000`), and plugin 1.5.1 refuses that router. A router 1.2 call that the library's Uniswap module accepts therefore cannot be signed while the plugin is installed, with blind signing on or off.

The times in `results/` are Speculos times with automatic button presses, not device times.

## Run it

```
# LedgerHQ/app-ethereum 96b5d73 (1.22.5) built twice for the Nano S Plus: by default, and with `make CAL_TEST_KEY=1`;
# LedgerHQ/app-plugin-uniswap 653ecf3 (1.5.1); ledger-secure-sdk 41212afe; Speculos 0.27.8
speculos --model nanosp --display headless --api-port 5000 <app-ethereum>/build/nanos2/bin/app.elf \
  -l Uniswap:<app-plugin-uniswap>/build/nanos2/bin/app.elf
cd ledger-plugin/speculos
npm ci --ignore-scripts
node select-cases.mjs > cases.json                  # needs survey/sample.json: node survey/unpack.mjs
node spotcheck.cjs --mode public                    # default build
node spotcheck.cjs --mode testkey --tokens none     # CAL_TEST_KEY=1 build
node spotcheck.cjs --mode testkey --tokens ledger
node nav-probe.mjs right both both right right right right right right both left   # blind signing on, then run again
node compare-spot.mjs results/*.jsonl > results/summary.md
```

`--mode testkey` reads the test key from `testkeys/cal-test.pem`. Copy `client/src/ledger_app_clients/ethereum/keychain/cal.pem` from the app-ethereum checkout there; the script checks that it is the CAL test key. `--tokens ledger` reads `cal/erc20-signatures-1.json`, from `https://cdn.live.ledger.com/cryptoassets/evm/1/erc20-signatures.json`. Neither file is in the repository.

`spotcheck.cjs` also has a device mode (`--device --expect <address>`), not used for these results. It runs only if exactly one Ledger is connected, its USB product id says Nano S Plus (checked before the device is opened), the Ethereum app answers, and the address at `m/44'/60'/0'/0/0` is the expected one. The person at the device approves or rejects each call. The script never broadcasts anything: it does not connect to any chain.

## What this does not cover

- Speculos is not a device. These builds use ledger-secure-sdk `41212afe`. Ledger released 1.22.5 for the Nano S Plus with SDK v26.6.2 (OS 1.6.1) and v27.1.1 (OS 1.7.0).
- Ledger Live was not run, and Ledger's backend was not queried. It is not known here whether the backend serves an entry for routers 2.0 or 2.1, or what Ledger Live does after `0x6a80`.
- The 12 calls were chosen by shape, not at random.
- S1 is synthetic: real calldata, another router address.
