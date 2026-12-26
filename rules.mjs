// What the text of ERC-7730 2.2.0 asks of a descriptor, and its JSON schema cannot check. A file that breaks one of
// these rules is valid for the schema, and a wallet that follows the text refuses it:
//   - a decoded entry is shown or explicitly hidden, and it is not shown in two ways;
//   - `.[]` in `params`, `switch` or `interaction` is the element at the position being shown, so the field, or one
//     that contains it, has to show a list;
//   - a bundle contains no other bundle;
//   - two keys of a `switch` do not match the same value;
//   - a map whose key is the chain has a value for every chain of the file, which is unusable on the others;
//   - `$index` does not exist any more.

import { missingChains, withoutDefinitions } from './expand.mjs';

const plain = (path) => path.replace(/^[#~]\./, '');
const anyElement = (path) => plain(path).replace(/\.\[[^\]]*\]/g, '.[]');
const strings = (x) => (typeof x === 'string' ? [x] : x && typeof x === 'object' ? Object.values(x).flatMap(strings) : []);
const isComplex = (node) => node?.type === 'object' || node?.type === 'sequence';

export function problems(descriptor) {
  const found = [];
  if (JSON.stringify(descriptor).includes('$index')) found.push('$index is used');

  // paths of the fields that show something, in a list of fields and in its groups
  const shownPaths = (fields, base = '') => fields.flatMap((f) => {
    const path = f.path === undefined ? base : base ? `${base}.${plain(f.path)}` : f.path;
    if (f.fields) return shownPaths(f.fields, path);
    return f.path === undefined || f.format === 'customEncoding' ? [] : [anyElement(path)];
  });

  function entries(node, path, hidden, shown, where) {
    const check = (at, e) => {
      const itself = 'label' in e || 'format' in e, silent = hidden || e.visible === 'never' || e.visible?.mustMatch !== undefined;
      const addressed = shown.includes(at);
      if (!itself && !silent && !addressed) found.push(`${where}: ${at} is neither shown nor hidden`);
      if (addressed && ['label', 'format', 'params', 'visible'].some((k) => k in e)) found.push(`${where}: ${at} is shown by a field, and carries its own display`);
    };
    if (node.type === 'object') {
      for (const e of node.entries) {
        const at = `${path}.${e.name}`;
        if (!isComplex(e.schema)) { check(at, e); continue; }
        if ('format' in e || 'params' in e) found.push(`${where}: ${at} is a structure, and carries a format`);
        entries(e.schema, at, false, shown, where);
        // the elements of a list of plain values have nothing of their own to be hidden with
        if (e.schema.type === 'sequence' && !isComplex(e.schema.element) && e.visible !== 'never' && !shown.includes(`${at}.[]`)) found.push(`${where}: ${at}.[] is neither shown nor hidden`);
      }
    } else if (node.type === 'sequence' && isComplex(node.element)) entries(node.element, `${path}.[]`, false, shown, where);
  }

  function dispatch(sw, where, inList, inBundle = false) {
    const e = sw.expression, path = typeof e === 'string' ? e : e.path;
    if (path?.includes('.[]') && !inList) found.push(`${where}: ${path} is read outside a list`);
    const bytes = /:\d*\]$/.test(path ?? '');
    const values = Object.keys(sw.cases).filter((k) => k !== '$default').map((k) => (!bytes && /^0x[0-9a-f]+$/i.test(k) ? String(BigInt(k)) : k.toLowerCase()));
    if (new Set(values).size !== values.length) found.push(`${where}: two keys match the same value`);
    for (const [k, c] of Object.entries(sw.cases)) {
      const at = `${where} > ${k}`;
      if (typeof c === 'string') continue;
      if (c.switch) dispatch(c.switch, at, inList, inBundle);
      else if (c.format === 'customEncoding') entries(c.params, '', false, [], at);
      else if (c.format) params(c.params, at, inList);
      else for (const spec of Object.values(c)) if (spec?.fields) walk(spec.fields, at, inList, inBundle);
    }
  }
  const params = (p, where, inList) => { if (!inList) for (const s of strings(p)) if (s.includes('.[]')) found.push(`${where}: ${s} is read outside a list`); };

  function walk(fields, where, inList, inBundle = false) {
    const shown = shownPaths(fields);
    for (const f of fields) {
      const at = `${where} > ${f.path ?? f.label ?? 'field'}`, bundle = f.iteration === 'bundled', here = inList || bundle || !!f.path?.includes('.[]');
      if (bundle && inBundle) found.push(`${at}: a bundle inside a bundle`);
      if (f.format === 'customEncoding') {
        entries(f.params, anyElement(f.path), false, shown, where);
        if (f.params.type === 'sequence' && !isComplex(f.params.element) && f.visible !== 'never' && !shown.includes(`${anyElement(f.path)}.[]`)) found.push(`${at}: its elements are neither shown nor hidden`);
      } else params(f.params, at, here);
      params(f.interaction, at, here);
      if (f.switch) dispatch(f.switch, at, here, inBundle || bundle);
      if (f.fields) walk(f.fields, at, here, inBundle || bundle);
    }
  }
  found.push(...missingChains(descriptor));
  // a shared definition is checked in each place that names it
  for (const [signature, spec] of Object.entries(withoutDefinitions(descriptor).display.formats)) {
    if (spec.switch) dispatch(spec.switch, signature, false);
    if (spec.fields) walk(spec.fields, signature, false);
  }
  return found;
}
