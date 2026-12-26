# Cases

Calls to the Universal Router with what a careful wallet shows for each, or the fact that it refuses. They are data, so a reader written in any language can run them.

| File | Cases | What they are |
|---|---|---|
| `built-to-mislead.json` | 274 | Calls built by hand to mislead: output sent elsewhere, a fee taken after the swap, an address appended to a path, an address that means "you" for one command and nobody for another, an "exact" output that is not guaranteed, a debt left to the signer, an amount of 2^255 that the signer pays, an amount read while the call runs, a minimum in a step that may fail, a bridge deposit that a stranger owns, an approval that ends with the block, a position permit for a stranger, a new position owned by the router, a position or an approval given away behind a harmless first call, ETH sent along with a position call, by the signer or by the router, a position call encoded more loosely than the position manager accepts, a command read differently by an older router, a sweep minimum with bits above the 160 the router checks, inputs on which `abi.decode` reverts. 54 of them must be refused. |
| `for-wallets.json` | 5 | Small transactions to open in a wallet, see below. |
| `../registry-tests/*.tests.json` | 151 | Calls in the test format of the ERC-7730 registry. 42 of them are real transactions, on nine networks. |

## For people who test wallets

`for-wallets.json` holds five transactions to put in front of a wallet and look at what it shows. Two are ordinary swaps. The other three look like one, but send the output to another address, take a 99% fee after the swap, or put the minimum in a step that is allowed to fail.

Each one sends 0.00001 ETH to the 2.0 router on Mainnet, needs no token approval and is valid until 2100. None names the sender, so any account can open them: send `to`, `value` and `input`, and ignore `from`. `does` says what happens, and `display` what a careful wallet shows. What happens was simulated on Mainnet on 24 December, with `node wallet-cases.mjs --simulate`.

## Format of the files

```
{
  "environment": {
    "chainId": 1,
    "sender": "0x1111…",                 // tx.from of every case
    "native": { "symbol": "ETH", "decimals": 18 },
    "tokens": { "<address>": { "symbol", "decimals" } },
    "tokensOnOtherChains": { "<chainId>:<address>": { "symbol", "decimals" } },
    "chainNames": { "<chainId>": "<name>" },
    "descriptorsOfCalledContracts": { "<address>": "<file>" },   // for the calls the router forwards
    "routers": { "1.0": "<address>", "1.2": …, "2.0": …, "2.1": …, "2.3": … }
  },
  "cases": [                             // "does", in for-wallets.json only, says what the call does
    { "name": "…", "router": "2.0", "tx": { "from", "to", "value", "input" }, "display": ["Label: value", …] },
    { "name": "…", "router": "2.1", "tx": { … }, "refused": true }
  ]
}
```

`router` says which descriptor applies. 41 cases have none: they go straight to a contract of `descriptorsOfCalledContracts`, the v4 position manager. `display` is the list of fields in order, one `Label: value` per line, groups flattened. A case with `refused` has no display: the reader must show nothing of the call and say it cannot read it.

How values are written here:

- amounts in token units with trailing zeros removed, then the symbol; a token the environment does not know is shown as `(unknown token <address>)` with its raw amount;
- an amount that stands for something else as the message of the descriptor, then the symbol, as in `Everything owed in USDC`;
- the sender as `You`, the router as `Uniswap router`, any other address as it is in the call;
- an address that the descriptor says is a token (`types: ["token"]`) by its symbol, when the environment knows that token, as in `Token: USDC`;
- what a `label` of the descriptor says as it is, as in `Position manager`, `Native currency` or `After this block`;
- dates as `YYYY-MM-DD HH:MM UTC`;
- a chain by its name in `chainNames`, or `chain <id>`.

A reader that names things differently (an address book, another date format) should compare after mapping its own names to these.

Each case goes to a contract that its descriptor is bound to (`context.contract.deployments`). A refusal that only comes from a limit of our reader, such as how deep calls may nest, is not a case: the draft sets no such limit.

## Run

```
node --test test.mjs   # rewrites built-to-mislead.json from the tests
node wallet-cases.mjs  # rewrites for-wallets.json
node cases.mjs         # replays both files with reader.mjs
```
