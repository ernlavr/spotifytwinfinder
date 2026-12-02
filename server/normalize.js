// Text normalization so "Düsseldorf", "dusseldorf" and "DÜSSELDORF " compare equal.

const cache = new Map();

export function normalizeName(value) {
  const key = String(value ?? '');
  let hit = cache.get(key);
  if (hit === undefined) {
    if (cache.size > 50_000) cache.clear();
    hit = normalizeUncached(key);
    cache.set(key, hit);
  }
  return hit;
}

function normalizeUncached(value) {
  return value
    .normalize('NFKD')
    .replace(/\p{M}/gu, '') // strip diacritics / combining marks
    .normalize('NFC')
    .toLowerCase()
    // letters that aren't accented forms and so survive NFKD: Ø→o, Æ→ae, ß→ss, Ł→l ...
    .replace(/[øœ]/g, (c) => (c === 'ø' ? 'o' : 'oe'))
    .replace(/æ/g, 'ae')
    .replace(/ß/g, 'ss')
    .replace(/[łđ]/g, (c) => (c === 'ł' ? 'l' : 'd'))
    .replace(/þ/g, 'th')
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ') // punctuation -> space (keeps non-latin scripts)
    .trim()
    .replace(/^the /, '')
    .replace(/\s+/g, ' ');
}
