// Puts a descriptor in the form it has for one transaction, before anything is shown. Each field that names a shared
// definition becomes that definition, and each reference to a map becomes the value of the map for the chain. A map that
// has no value for the chain makes the whole file unusable for the transaction, as the text of ERC-7730 asks.
const at = (descriptor, path) => path.slice(2).split('.').reduce((x, k) => x?.[k], descriptor);
const fail = (why) => { throw new Error(why); };
// goes through every value, and lets `change` replace an object
const walk = (x, change) => (Array.isArray(x) ? x.map((y) => walk(y, change)) : x === null || typeof x !== 'object' ? x
  : change(x) ?? Object.fromEntries(Object.entries(x).map(([k, y]) => [k, walk(y, change)])));

export function withoutDefinitions(descriptor, refuse = fail) {
  const { definitions, ...display } = descriptor.display;
  const replace = (inside) => ({ $ref, ...own }) => {
    if (typeof $ref !== 'string' || !$ref.startsWith('$.display.definitions.')) return undefined;
    if (inside.includes($ref)) refuse(`${$ref} contains itself`);
    const shared = at(descriptor, $ref) ?? refuse('no definition ' + $ref);
    // what the field says itself comes before what the definition says
    const params = shared.params || own.params ? { params: { ...shared.params, ...own.params } } : {};
    return walk({ ...shared, ...own, ...params }, replace([...inside, $ref]));
  };
  return { ...descriptor, display: walk(display, replace([])) };
}

export const isMap = (x) => typeof x.map === 'string' && typeof x.keyPath === 'string';
export function expand(descriptor, chainId, refuse = fail) {
  const plain = withoutDefinitions(descriptor, refuse);
  return { ...plain, display: walk(plain.display, (x) => {
    if (!isMap(x)) return undefined;
    if (x.keyPath !== '@.chainId' || x.mask !== undefined) refuse('a map with a key of this kind');
    return at(descriptor, x.map)?.values?.[chainId] ?? refuse(`no value for chain ${chainId} in ${x.map}`);
  }) };
}

// The chains for which a map has no value, though the descriptor says it is deployed there.
export function missingChains(descriptor) {
  const missing = new Set(), chains = new Set((descriptor.context?.contract?.deployments ?? []).map((d) => d.chainId));
  walk(descriptor.display, (x) => {
    if (isMap(x) && x.keyPath === '@.chainId') for (const id of chains) if (at(descriptor, x.map)?.values?.[id] === undefined) missing.add(`${x.map} has no value for chain ${id}`);
    return undefined;
  });
  return [...missing];
}
