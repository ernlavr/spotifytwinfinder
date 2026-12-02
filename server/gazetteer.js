// World city lookup (GeoNames cities with 1000+ people, CC BY 4.0, built by
// scripts/build-cities.mjs into data/cities.tsv.gz).
// Turns a city name into coordinates so "Round Rock, TX" can be recognized as
// close to "Austin, United States", and fills in the country when people
// leave it out ("Edinburgh" -> United Kingdom).

import fs from 'node:fs';
import zlib from 'node:zlib';

const DATA = new URL('../data/cities.tsv.gz', import.meta.url);

// Compact storage: one slot per city in typed arrays, names map to slot numbers.
let lat, lon, pop, cc, admin, names;
let index = null; // Map<key, slot | slot[]> sorted by population (one city = plain number)
// Key lists for the inexact lookups. Built once so a lookup only touches the
// names it could match: each key's space-less form, positions grouped by that
// form's length (typos), and positions sorted by key and by space-less form
// (cut-off names are a prefix range found by binary search).
let byCountry = null; // per country code: Set of keys, replaced by its key list on first use
const EMPTY = keyList([]);
let bigKeys = EMPTY; // cities with 50k+ people: typo lookups when no country is known
let mediumKeys = EMPTY; // cities with 15k+ people: cut-off names when no country is known
const listFor = (code) => {
  let v = byCountry.get(code);
  if (!v) return EMPTY;
  if (v instanceof Set) byCountry.set(code, (v = keyList([...v])));
  return v;
};
const bigList = () => (Array.isArray(bigKeys) ? (bigKeys = keyList(bigKeys)) : bigKeys);
const mediumList = () => (Array.isArray(mediumKeys) ? (mediumKeys = keyList(mediumKeys)) : mediumKeys);

function keyList(keys) {
  const sq = keys.map((k) => (k.includes(' ') ? k.replace(/ /g, '') : k));
  const byLen = new Map();
  sq.forEach((k, i) => {
    let list = byLen.get(k.length);
    if (!list) byLen.set(k.length, (list = []));
    list.push(i);
  });
  const order = (arr) => Int32Array.from(arr.keys()).sort((x, y) => (arr[x] < arr[y] ? -1 : arr[x] > arr[y] ? 1 : 0));
  return { keys, sq, byLen, byKey: order(keys), bySq: order(sq) };
}

// Positions (via the sorted `order`) of entries in `arr` that start with `prefix`.
// With `exactOnly`, just the entries equal to `prefix`.
function* withPrefix(arr, order, prefix, exactOnly = false) {
  let lo = 0;
  let hi = order.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (arr[order[mid]] < prefix) lo = mid + 1;
    else hi = mid;
  }
  for (let i = lo; i < order.length && (exactOnly ? arr[order[i]] === prefix : arr[order[i]].startsWith(prefix)); i++) yield order[i];
}

export function initGazetteer(keyFn) {
  index = new Map();
  byCountry = new Map();
  let text;
  try {
    text = zlib.gunzipSync(fs.readFileSync(DATA)).toString('utf8');
  } catch {
    return; // no data: matching falls back to names only
  }
  const lines = text.split('\n').filter(Boolean);
  text = null;
  const n = lines.length;
  lat = new Float32Array(n);
  lon = new Float32Array(n);
  pop = new Uint32Array(n);
  cc = new Array(n);
  admin = new Array(n);
  names = new Array(n);
  const intern = new Map();
  const str = (v) => {
    let x = intern.get(v);
    if (x === undefined) intern.set(v, (x = v));
    return x;
  };
  const country = new Map();
  const add = (name, i) => {
    if (!name) return;
    const k = keyFn(name);
    if (!k) return;
    const cur = index.get(k);
    if (cur === undefined) index.set(k, i);
    else if (typeof cur === 'number') { if (cur !== i) index.set(k, [cur, i]); }
    else if (cur[cur.length - 1] !== i) cur.push(i);
    let keys = country.get(cc[i]);
    if (!keys) country.set(cc[i], (keys = new Set()));
    keys.add(k);
  };
  for (let i = 0; i < n; i++) {
    const [name, alt, c, a, p, la, lo] = lines[i].split('\t');
    cc[i] = str(c);
    admin[i] = str(a);
    names[i] = name.replace(/,/g, ''); // display name for suggestions ("Washington D.C.")
    pop[i] = Number(p);
    lat[i] = Number(la);
    lon[i] = Number(lo);
    add(name, i);
    add(alt, i);
  }
  for (const list of index.values()) if (typeof list !== 'number') list.sort((x, y) => pop[y] - pop[x]);
  // Lists are indexed on first use: most countries never need it.
  for (const [c, keys] of country) byCountry.set(c, keys);
  const topPop = (v) => pop[typeof v === 'number' ? v : v[0]];
  bigKeys = [...index].filter(([, v]) => topPop(v) >= 50_000).map(([k]) => k);
  mediumKeys = [...index].filter(([, v]) => topPop(v) >= 15_000).map(([k]) => k);
}

const slots = (k) => {
  const v = index.get(k);
  return v === undefined ? [] : typeof v === 'number' ? [v] : v;
};
const rec = (i) => ({ name: names[i], cc: cc[i], admin: admin[i], pop: pop[i], lat: lat[i], lon: lon[i] });

// Edit distance where swapping two neighbouring letters counts once ("bosie" ->
// "boise"). Gives up early once the distance must exceed `max`. Runs millions of
// times while reading places, so it reuses three rows instead of allocating.
let rowA = new Int32Array(64);
let rowB = new Int32Array(64);
let rowC = new Int32Array(64);
function levenshtein(a, b, max) {
  const n = a.length;
  const m = b.length;
  if (Math.abs(n - m) > max) return max + 1;
  if (m + 1 > rowA.length) {
    rowA = new Int32Array(m + 1);
    rowB = new Int32Array(m + 1);
    rowC = new Int32Array(m + 1);
  }
  let prev2 = rowA; // row i-2
  let prev = rowB; // row i-1
  let cur = rowC;
  for (let j = 0; j <= m; j++) prev[j] = j;
  for (let i = 1; i <= n; i++) {
    const ai = a.charCodeAt(i - 1);
    const aPrev = i > 1 ? a.charCodeAt(i - 2) : -1;
    cur[0] = i;
    let rowMin = i;
    for (let j = 1; j <= m; j++) {
      const bj = b.charCodeAt(j - 1);
      let v = prev[j - 1] + (ai === bj ? 0 : 1);
      const del = prev[j] + 1;
      if (del < v) v = del;
      const ins = cur[j - 1] + 1;
      if (ins < v) v = ins;
      if (i > 1 && j > 1 && ai === b.charCodeAt(j - 2) && aPrev === bj && prev2[j - 2] + 1 < v) v = prev2[j - 2] + 1;
      cur[j] = v;
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
    const t = prev2;
    prev2 = prev;
    prev = cur;
    cur = t;
  }
  return prev[m];
}
export { levenshtein };

const squash = (k) => k.replace(/ /g, '');
// No typo matching for names under 5 letters: "Lyon" must not become "Lynn".
const maxTypos = (len) => (len >= 9 ? 2 : len >= 5 ? 1 : 0);

export function hasKey(key) {
  return Boolean(index?.has(key));
}

// Candidate cities for a name. `cc` (ISO code) and `admin` (state code) narrow
// it down when known. Tries, in order: exact name; with `exact: false` also the
// same name without spaces ("capetown", "limass ol"), a cut-off name ("jaboatao
// dos", "cluj", "andorrala") and small typos ("santandeyr", "fortlaurdale").
// Without a country only bigger cities are considered for the inexact steps.
// The same few names come up again and again while reading places, so results
// are remembered (callers get a fresh array each time).
const lookupCache = new Map();
export function lookupCity(key, { cc = null, admin = null, exact = false } = {}) {
  if (!index || !key) return [];
  const ck = `${exact ? 1 : 0}${cc ?? ''}\t${admin ?? ''}\t${key}`;
  let hit = lookupCache.get(ck);
  if (!hit) {
    if (lookupCache.size > 50_000) lookupCache.clear();
    hit = lookupUncached(key, cc, admin, exact);
    lookupCache.set(ck, hit);
  }
  return hit.slice();
}

function lookupUncached(key, cc, admin, exact) {
  const filter = (list) => {
    let out = cc ? list.filter((r) => r.cc === cc) : list;
    if (admin) {
      const narrowed = out.filter((r) => r.admin === admin);
      if (narrowed.length) out = narrowed;
    }
    return out;
  };
  let hits = filter(slots(key).map(rec));
  if (hits.length || exact) return hits;

  const sq = squash(key);
  const prefixList = cc ? listFor(cc) : mediumList();
  const minPrefix = cc ? 4 : 7;
  let found = [];
  // Same name without spaces, or (long enough) a cut-off name.
  for (const i of withPrefix(prefixList.sq, prefixList.bySq, sq, sq.length < 7)) found.push(prefixList.keys[i]);
  if (sq.length >= minPrefix) for (const i of withPrefix(prefixList.keys, prefixList.byKey, key + ' ')) found.push(prefixList.keys[i]);
  if (!found.length) {
    const max = maxTypos(sq.length);
    if (max) {
      const typoList = cc ? listFor(cc) : bigList();
      let best = max + 1;
      for (let len = sq.length - max; len <= sq.length + max; len++) {
        for (const i of typoList.byLen.get(len) ?? []) {
          const d = levenshtein(typoList.sq[i], sq, max);
          if (d < best) { best = d; found = [typoList.keys[i]]; } else if (d === best && d <= max) found.push(typoList.keys[i]);
        }
      }
      if (best > max) found = [];
    }
  }
  // A guessed spelling must also be in the state the person wrote ("Berlin
  // heights, Ohio" is not Berwyn Heights, Maryland); exact names may fall back.
  hits = [...new Set(found.flatMap(slots))].map(rec).filter((r) => (!cc || r.cc === cc) && (!admin || r.admin === admin));
  return hits.sort((a, b) => b.pop - a.pop);
}

export function hasCountryCode(cc) {
  return Boolean(byCountry?.has(cc));
}

export function hasGazetteer() {
  return Boolean(index?.size);
}

export function distanceKm(a, b) {
  const R = 6371;
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
