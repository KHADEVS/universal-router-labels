
## public, tokens none, blind signing off (as the screens show) — speculos http://127.0.0.1:5000, Ethereum app 1.22.5, @ledgerhq/hw-app-eth 7.14.0

File: `results/speculos-public-none.jsonl`

| call | shape | setup sent (status) | expected | observed | ms | screen check |
|---|---|---|---|---|---|---|
| A1 | PERMIT2_PERMIT+V3_SWAP_EXACT_IN | none | blind-signing refused | blind-signing refused | 15 |  |
| A2 | PERMIT2_PERMIT+V2_SWAP_EXACT_IN | none | blind-signing refused | blind-signing refused | 10 |  |
| A3 | V3_SWAP_EXACT_IN | none | blind-signing refused | blind-signing refused | 11 |  |
| A4 | PERMIT2_PERMIT+V2_SWAP_EXACT_IN+UNWRAP_WETH | none | blind-signing refused | blind-signing refused | 10 |  |
| V1 | V4_SWAP | none | blind-signing refused | blind-signing refused | 9 |  |
| V2 | V4_SWAP+SWEEP | none | blind-signing refused | blind-signing refused | 11 |  |
| V3 | PERMIT2_PERMIT+V4_SWAP | none | blind-signing refused | blind-signing refused | 11 |  |
| V4 | V4_SWAP+WRAP_ETH | none | blind-signing refused | blind-signing refused | 10 |  |
| B1 | V3_SWAP_EXACT_IN | none | blind-signing refused | blind-signing refused | 11 |  |
| B2 | TRANSFER | none | blind-signing refused | blind-signing refused | 10 |  |
| D1 | V3_SWAP_EXACT_OUT | none | blind-signing refused | blind-signing refused | 9 |  |
| S1 (synthetic) | PERMIT2_PERMIT+V3_SWAP_EXACT_IN | SET_EXTERNAL_PLUGIN 9000, PROVIDE_ERC20_TOKEN_INFORMATION 9000 | plugin error | plugin error | 13 |  |

12 of 12 as expected.

## public, tokens none, blind signing on (as the screens show) — speculos http://127.0.0.1:5000, Ethereum app 1.22.5, @ledgerhq/hw-app-eth 7.14.0

File: `results/speculos-public-none-blindsigning-on.jsonl`

| call | shape | setup sent (status) | expected | observed | ms | screen check |
|---|---|---|---|---|---|---|
| A1 | PERMIT2_PERMIT+V3_SWAP_EXACT_IN | none | blind-signed | blind-signed | 2270 |  |
| A2 | PERMIT2_PERMIT+V2_SWAP_EXACT_IN | none | blind-signed | blind-signed | 2361 |  |
| A3 | V3_SWAP_EXACT_IN | none | blind-signed | blind-signed | 2256 |  |
| A4 | PERMIT2_PERMIT+V2_SWAP_EXACT_IN+UNWRAP_WETH | none | blind-signed | blind-signed | 2244 |  |
| V1 | V4_SWAP | none | blind-signed | blind-signed | 2529 |  |
| V2 | V4_SWAP+SWEEP | none | blind-signed | blind-signed | 2529 |  |
| V3 | PERMIT2_PERMIT+V4_SWAP | none | blind-signed | blind-signed | 2255 |  |
| V4 | V4_SWAP+WRAP_ETH | none | blind-signed | blind-signed | 2246 |  |
| B1 | V3_SWAP_EXACT_IN | none | blind-signed | blind-signed | 2252 |  |
| B2 | TRANSFER | none | blind-signed | blind-signed | 2518 |  |
| D1 | V3_SWAP_EXACT_OUT | none | blind-signed | blind-signed | 2252 |  |
| S1 (synthetic) | PERMIT2_PERMIT+V3_SWAP_EXACT_IN | SET_EXTERNAL_PLUGIN 9000, PROVIDE_ERC20_TOKEN_INFORMATION 9000 | plugin error | plugin error | 14 |  |

12 of 12 as expected.

## testkey, tokens none, blind signing off (as the screens show) — speculos http://127.0.0.1:5000, Ethereum app 1.22.5, @ledgerhq/hw-app-eth 7.14.0

File: `results/speculos-testkey-none.jsonl`

| call | shape | setup sent (status) | expected | observed | ms | screen check |
|---|---|---|---|---|---|---|
| A1 | PERMIT2_PERMIT+V3_SWAP_EXACT_IN | SET_EXTERNAL_PLUGIN 9000 | signed | signed | 2751 | same 5 pairs as the harness |
| A2 | PERMIT2_PERMIT+V2_SWAP_EXACT_IN | SET_EXTERNAL_PLUGIN 9000 | signed | signed | 3019 | same 5 pairs as the harness; plus "Swap Recipient: 0x9e28e3e9679c19f0c99bc3eccd8857e0808b7755" (the call's own sender, not the Speculos key) |
| A3 | V3_SWAP_EXACT_IN | SET_EXTERNAL_PLUGIN 9000 | signed | signed | 2911 | same 5 pairs as the harness; plus "Swap Recipient: 0x5618ec2a0accfe92ea6c2b77676dee7342225797" (the call's own sender, not the Speculos key) |
| A4 | PERMIT2_PERMIT+V2_SWAP_EXACT_IN+UNWRAP_WETH | SET_EXTERNAL_PLUGIN 9000 | signed | signed | 2740 | same 5 pairs as the harness |
| V1 | V4_SWAP | SET_EXTERNAL_PLUGIN 9000 | plugin error | plugin error | 103 |  |
| V2 | V4_SWAP+SWEEP | SET_EXTERNAL_PLUGIN 9000 | plugin error | plugin error | 103 |  |
| V3 | PERMIT2_PERMIT+V4_SWAP | SET_EXTERNAL_PLUGIN 9000 | plugin error | plugin error | 116 |  |
| V4 | V4_SWAP+WRAP_ETH | SET_EXTERNAL_PLUGIN 9000 | plugin error | plugin error | 101 |  |
| B1 | V3_SWAP_EXACT_IN | SET_EXTERNAL_PLUGIN 9000 | plugin error | plugin error | 13 |  |
| B2 | TRANSFER | SET_EXTERNAL_PLUGIN 9000 | plugin error | plugin error | 13 |  |
| D1 | V3_SWAP_EXACT_OUT | SET_EXTERNAL_PLUGIN 9000 | blind-signing refused | blind-signing refused | 93 |  |
| S1 (synthetic) | PERMIT2_PERMIT+V3_SWAP_EXACT_IN | SET_EXTERNAL_PLUGIN 9000 | plugin error | plugin error | 13 |  |

12 of 12 as expected.

## testkey, tokens none, blind signing on (as the screens show) — speculos http://127.0.0.1:5000, Ethereum app 1.22.5, @ledgerhq/hw-app-eth 7.14.0

File: `results/speculos-testkey-none-blindsigning-on.jsonl`

| call | shape | setup sent (status) | expected | observed | ms | screen check |
|---|---|---|---|---|---|---|
| A1 | PERMIT2_PERMIT+V3_SWAP_EXACT_IN | SET_EXTERNAL_PLUGIN 9000 | signed | signed | 2740 | same 5 pairs as the harness |
| A2 | PERMIT2_PERMIT+V2_SWAP_EXACT_IN | SET_EXTERNAL_PLUGIN 9000 | signed | signed | 2924 | same 5 pairs as the harness; plus "Swap Recipient: 0x9e28e3e9679c19f0c99bc3eccd8857e0808b7755" (the call's own sender, not the Speculos key) |
| A3 | V3_SWAP_EXACT_IN | SET_EXTERNAL_PLUGIN 9000 | signed | signed | 2923 | same 5 pairs as the harness; plus "Swap Recipient: 0x5618ec2a0accfe92ea6c2b77676dee7342225797" (the call's own sender, not the Speculos key) |
| A4 | PERMIT2_PERMIT+V2_SWAP_EXACT_IN+UNWRAP_WETH | SET_EXTERNAL_PLUGIN 9000 | signed | signed | 2745 | same 5 pairs as the harness |
| V1 | V4_SWAP | SET_EXTERNAL_PLUGIN 9000 | plugin error | plugin error | 104 |  |
| V2 | V4_SWAP+SWEEP | SET_EXTERNAL_PLUGIN 9000 | plugin error | plugin error | 102 |  |
| V3 | PERMIT2_PERMIT+V4_SWAP | SET_EXTERNAL_PLUGIN 9000 | plugin error | plugin error | 118 |  |
| V4 | V4_SWAP+WRAP_ETH | SET_EXTERNAL_PLUGIN 9000 | plugin error | plugin error | 105 |  |
| B1 | V3_SWAP_EXACT_IN | SET_EXTERNAL_PLUGIN 9000 | plugin error | plugin error | 12 |  |
| B2 | TRANSFER | SET_EXTERNAL_PLUGIN 9000 | plugin error | plugin error | 12 |  |
| D1 | V3_SWAP_EXACT_OUT | SET_EXTERNAL_PLUGIN 9000 | blind-signed | blind-signed | 2365 |  |
| S1 (synthetic) | PERMIT2_PERMIT+V3_SWAP_EXACT_IN | SET_EXTERNAL_PLUGIN 9000 | plugin error | plugin error | 13 |  |

12 of 12 as expected.

## testkey, tokens ledger, blind signing off (as the screens show) — speculos http://127.0.0.1:5000, Ethereum app 1.22.5, @ledgerhq/hw-app-eth 7.14.0

File: `results/speculos-testkey-ledger.jsonl`

| call | shape | setup sent (status) | expected | observed | ms | screen check |
|---|---|---|---|---|---|---|
| A1 | PERMIT2_PERMIT+V3_SWAP_EXACT_IN | SET_EXTERNAL_PLUGIN 9000, PROVIDE_ERC20_TOKEN_INFORMATION 9000 | signed | signed | 2735 | WARNING: Get unknown token; Send token: USDC; Get token: 0x7adbfd873084db714a57ed648ee69aa4627cb998; Send: 149.883366 USDC; Get minimum: 1215019483724291145266732 ??? |
| A2 | PERMIT2_PERMIT+V2_SWAP_EXACT_IN | SET_EXTERNAL_PLUGIN 9000, PROVIDE_ERC20_TOKEN_INFORMATION 9000 | signed | signed | 3029 | WARNING: Get unknown token; Send token: WETH; Get token: 0xbb771b20899eb7a95af2c8ffb70476b995feca47; Send: 0.25 WETH; Get minimum: 472343306331601660467728077 ???; plus "Swap Recipient: 0x9e28e3e9679c19f0c99bc3eccd8857e0808b7755" (the call's own sender, not the Speculos key) |
| A3 | V3_SWAP_EXACT_IN | SET_EXTERNAL_PLUGIN 9000, PROVIDE_ERC20_TOKEN_INFORMATION 9000, PROVIDE_ERC20_TOKEN_INFORMATION 9000 | signed | signed | 2077 | Send: 6300 NAORIS; Get minimum: 195.406038 USDT; plus "Swap Recipient: 0x5618ec2a0accfe92ea6c2b77676dee7342225797" (the call's own sender, not the Speculos key) |
| A4 | PERMIT2_PERMIT+V2_SWAP_EXACT_IN+UNWRAP_WETH | SET_EXTERNAL_PLUGIN 9000, PROVIDE_ERC20_TOKEN_INFORMATION 9000 | signed | signed | 2738 | WARNING: Send unknown token; Send token: 0x493da84a69005bccac84fc6ed872bef7b38abba1; Get token: Ethereum; Send: 7499999787500000000000000 ???; Get minimum: 0.058744050378540744 ETH |
| V1 | V4_SWAP | SET_EXTERNAL_PLUGIN 9000 | plugin error | plugin error | 117 |  |
| V2 | V4_SWAP+SWEEP | SET_EXTERNAL_PLUGIN 9000 | plugin error | plugin error | 105 |  |
| V3 | PERMIT2_PERMIT+V4_SWAP | SET_EXTERNAL_PLUGIN 9000 | plugin error | plugin error | 116 |  |
| V4 | V4_SWAP+WRAP_ETH | SET_EXTERNAL_PLUGIN 9000 | plugin error | plugin error | 103 |  |
| B1 | V3_SWAP_EXACT_IN | SET_EXTERNAL_PLUGIN 9000, PROVIDE_ERC20_TOKEN_INFORMATION 9000, PROVIDE_ERC20_TOKEN_INFORMATION 9000 | plugin error | plugin error | 13 |  |
| B2 | TRANSFER | SET_EXTERNAL_PLUGIN 9000 | plugin error | plugin error | 12 |  |
| D1 | V3_SWAP_EXACT_OUT | SET_EXTERNAL_PLUGIN 9000, PROVIDE_ERC20_TOKEN_INFORMATION 9000, PROVIDE_ERC20_TOKEN_INFORMATION 9000, PROVIDE_ERC20_TOKEN_INFORMATION 9000 | blind-signing refused | blind-signing refused | 91 |  |
| S1 (synthetic) | PERMIT2_PERMIT+V3_SWAP_EXACT_IN | SET_EXTERNAL_PLUGIN 9000, PROVIDE_ERC20_TOKEN_INFORMATION 9000 | plugin error | plugin error | 13 |  |

12 of 12 as expected.
