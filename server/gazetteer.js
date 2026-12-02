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
// Key lists for the inexact lookups, with each key's space-less form worked out
// once here rather than on every lookup: { keys: string[], sq: string[] }.
let byCountry = null; // per country code
let bigKeys = { keys: [], sq: [] }; // cities with 50k+ people: typo lookups when no country is known
let mediumKeys = { keys: [], sq: [] }; // cities with 15k+ people: cut-off names when no country is known
const keyList = (keys) => ({ keys, sq: keys.map((k) => (k.includes(' ') ? k.replace(/ /g, '') : k)) });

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
  for (const [c, keys] of country) byCountry.set(c, keyList([...keys]));
  const topPop = (v) => pop[typeof v === 'number' ? v : v[0]];
  bigKeys = keyList([...index].filter(([, v]) => topPop(v) >= 50_000).map(([k]) => k));
  mediumKeys = keyList([...index].filter(([, v]) => topPop(v) >= 15_000).map(([k]) => k));
}

const slots = (k) => {
  const v = index.get(k);
  return v === undefined ? [] : typeof v === 'number' ? [v] : v;
};
const rec = (i) => ({ name: names[i], cc: cc[i], admin: admin[i], pop: pop[i], lat: lat[i], lon: lon[i] });

// Edit distance where swapping two neighbouring letters counts once ("bosie" ->
// "boise"). Gives up early once the distance must exceed `max`.
function levenshtein(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev2 = null;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (prev2 && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
      cur[j] = v;
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
    prev2 = prev;
    prev = cur;
  }
  return prev[b.length];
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
export function lookupCity(key, { cc = null, admin = null, exact = false } = {}) {
  if (!index || !key) return [];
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
  const none = { keys: [], sq: [] };
  const prefixList = cc ? byCountry.get(cc) ?? none : mediumKeys;
  const minPrefix = cc ? 4 : 7;
  const withSpace = key + ' ';
  let found = [];
  for (let i = 0; i < prefixList.keys.length; i++) {
    const k = prefixList.keys[i];
    const ks = prefixList.sq[i];
    if (ks === sq) found.push(k);
    else if (sq.length >= minPrefix && (k.startsWith(withSpace) || (sq.length >= 7 && ks.startsWith(sq)))) found.push(k);
  }
  if (!found.length) {
    const max = maxTypos(sq.length);
    if (max) {
      const typoList = cc ? byCountry.get(cc) ?? none : bigKeys;
      let best = max + 1;
      for (let i = 0; i < typoList.sq.length; i++) {
        const ks = typoList.sq[i];
        if (Math.abs(ks.length - sq.length) > max) continue;
        const d = levenshtein(ks, sq, max);
        if (d < best) { best = d; found = [typoList.keys[i]]; } else if (d === best && d <= max) found.push(typoList.keys[i]);
      }
      if (best > max) found = [];
    }
  }
  hits = filter([...new Set(found.flatMap(slots))].map(rec));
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
