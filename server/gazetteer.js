// World city lookup (GeoNames cities with 1000+ people, CC BY 4.0, built by
// scripts/build-cities.mjs into data/cities.tsv.gz).
// Turns a city name into coordinates so "Round Rock, TX" can be recognized as
// close to "Austin, United States", and fills in the country when people
// leave it out ("Edinburgh" -> United Kingdom).

import fs from 'node:fs';
import zlib from 'node:zlib';

const DATA = new URL('../data/cities.tsv.gz', import.meta.url);

// Compact storage: one slot per city in typed arrays, names map to slot numbers.
let lat, lon, pop, cc, admin;
let index = null; // Map<key, slot | slot[]> sorted by population (one city = plain number)
let byCountry = null; // Map<cc, string[] keys> for fuzzy lookups
let bigKeys = []; // names of cities with 100k+ people, for typo lookups without a country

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
    pop[i] = Number(p);
    lat[i] = Number(la);
    lon[i] = Number(lo);
    add(name, i);
    add(alt, i);
  }
  for (const list of index.values()) if (typeof list !== 'number') list.sort((x, y) => pop[y] - pop[x]);
  for (const [c, keys] of country) byCountry.set(c, [...keys]);
  bigKeys = [...index].filter(([, v]) => pop[typeof v === 'number' ? v : v[0]] >= 100_000).map(([k]) => k);
}

const slots = (k) => {
  const v = index.get(k);
  return v === undefined ? [] : typeof v === 'number' ? [v] : v;
};
const rec = (i) => ({ cc: cc[i], admin: admin[i], pop: pop[i], lat: lat[i], lon: lon[i] });

function levenshtein(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (cur[j] < rowMin) rowMin = cur[j];
    }
    if (rowMin > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}
export { levenshtein };

const squash = (k) => k.replace(/ /g, '');

// Candidate cities for a name. `cc` (ISO code) and `admin` (state code) narrow
// it down when known. Tries, in order: exact name, same name without spaces,
// a cut-off name ("jaboatao dos" -> "jaboatao dos guararapes") and, inside a
// known country, small OCR typos ("santandeyr" -> "santander").
export function lookupCity(key, { cc = null, admin = null } = {}) {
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
  if (hits.length) return hits;

  // Without a country, only look among big cities ("Mineapolis", "San Deigo").
  const keys = cc ? byCountry.get(cc) ?? [] : bigKeys;
  const sq = squash(key);
  const found = [];
  for (const k of keys) {
    if (squash(k) === sq || (key.length >= 6 && k.startsWith(key + ' '))) found.push(k);
  }
  if (!found.length && key.length >= 5) {
    const max = key.length >= 9 ? 2 : 1;
    for (const k of keys) if (k[0] === key[0] && levenshtein(k, key, max) <= max) found.push(k);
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
