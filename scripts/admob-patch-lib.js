/**
 * Scope helpers shared by the AdMob patches and their verifier. A plain
 * `source.replace(anchor, …)` patches the FIRST match, which may be another
 * method than the one intended (that is how a banner diagnostic once landed in
 * removeBanner). These helpers confine an edit to one declaration's body.
 */
export const count = (source, text) => source.split(text).length - 1;

/** [from, to) of a declaration: from its unique signature to its closing brace. */
export function scope(source, signature, label = '') {
  if (count(source, signature) !== 1) {
    throw new Error(`AdMob patch scope missing or ambiguous: ${label}: ${signature.trim()}`);
  }
  const from = source.indexOf(signature);
  let depth = 0;
  for (let i = source.indexOf('{', from); i >= 0 && i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}' && --depth === 0) return [from, i + 1];
  }
  throw new Error(`AdMob patch scope has no closing brace: ${label}: ${signature.trim()}`);
}

export function scopeText(source, signature, label) {
  const [from, to] = scope(source, signature, label);
  return source.slice(from, to);
}

/** Replace `anchor` inside one declaration, only if it occurs exactly `expected` times there. */
export function replaceWithin(source, signature, anchor, value, label = '', expected = 1) {
  const [from, to] = scope(source, signature, label);
  const body = source.slice(from, to);
  const found = count(body, anchor);
  if (found !== expected) {
    throw new Error(`AdMob patch anchor found ${found}x, expected ${expected}x in ${signature.trim()}: ${label}: ${anchor.trim()}`);
  }
  return source.slice(0, from) + body.split(anchor).join(value) + source.slice(to);
}
