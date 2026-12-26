// Finds a descriptor as a wallet does: by the chain and the address of the contract that is called.
import fs from 'node:fs';
import { CHAINS } from './gen.mjs';
const json = (path) => JSON.parse(fs.readFileSync(new URL(path, import.meta.url)));
const key = (chainId, address) => `${chainId}:${address.toLowerCase()}`;
export function byContract(descriptors) {
  const known = new Map();
  for (const descriptor of descriptors) for (const d of descriptor.context.contract.deployments) {
    if (known.has(key(d.chainId, d.address))) throw new Error('two descriptors for ' + key(d.chainId, d.address));
    known.set(key(d.chainId, d.address), descriptor);
  }
  return known;
}
const known = byContract(fs.readdirSync(new URL('descriptors', import.meta.url)).map((f) => json('descriptors/' + f)));
// The registry's file for the v3 position manager lists Mainnet only. The contract is the same on the other chains, so
// the file stands in for theirs here. Its WETH9 is Mainnet's: only that amount would be read wrong.
const v3Positions = json('vendor/registry/calldata-UniswapV3NonfungiblePositionManager.json');
for (const [id, chain] of Object.entries(CHAINS)) known.set(key(id, chain.v3PositionManager), v3Positions);
export const find = (chainId, address) => known.get(key(chainId, address));
