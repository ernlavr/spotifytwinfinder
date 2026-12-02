// "People with your music taste": everyone's connecting artists and top genre.
//
// The artists Wrapped shows under "How you're connected" are ones both twins
// listen to, so they describe the person's own taste as well. Two people are a
// taste match when they share both connecting artists, or one artist and the
// same top genre. Genre alone is too common to mean much.

import { artistKeys, sameArtist, genreKey } from './twins.js';

export const isTasteMatch = (sharedArtists, sameGenre) => sharedArtists >= 2 || (sharedArtists >= 1 && sameGenre);

// Typo variants ("Huntrix" / "Huntrx") become one artist. Two names one edit
// apart always share a "one letter deleted" form, so only names that share one
// are compared.
function clusterKeys(keys) {
  const parent = new Map(keys.map((k) => [k, k]));
  const find = (k) => {
    while (parent.get(k) !== k) {
      parent.set(k, parent.get(parent.get(k)));
      k = parent.get(k);
    }
    return k;
  };
  const byForm = new Map();
  for (const k of keys) {
    if (k.length < 5) continue; // sameArtist never allows typos in short names
    const forms = new Set([k]);
    for (let i = 0; i < k.length; i++) forms.add(k.slice(0, i) + k.slice(i + 1));
    for (const f of forms) {
      const list = byForm.get(f);
      if (list) list.push(k);
      else byForm.set(f, [k]);
    }
  }
  for (const list of byForm.values()) {
    if (list.length < 2 || list.length > 50) continue;
    for (let i = 1; i < list.length; i++) {
      for (let j = 0; j < i; j++) {
        if (sameArtist(list[i], list[j])) parent.set(find(list[i]), find(list[j]));
      }
    }
  }
  return new Map(keys.map((k) => [k, find(k)]));
}

const artistsOf = (p) => (p.twin?.artists?.length ? artistKeys(p.twin.artists) : []);
const genreOf = (p) => (p.twin?.genre ? genreKey(p.twin.genre) : '');

export function buildTasteIndex(profiles) {
  const keys = new Set();
  for (const p of profiles) for (const k of artistsOf(p)) keys.add(k);
  const canon = clusterKeys([...keys]);
  const people = profiles.map((p) => ({
    profile: p,
    artists: [...new Set(artistsOf(p).map((k) => canon.get(k)))],
    genre: genreOf(p),
  }));
  const byArtist = new Map();
  people.forEach((person, i) => {
    for (const a of person.artists) {
      const list = byArtist.get(a);
      if (list) list.push(i);
      else byArtist.set(a, [i]);
    }
  });
  return { people, canon, byArtist, builtAt: Date.now() };
}

// One person's taste in the index's terms, read from their current profile (it
// may have changed since the index was built). Names keep the person's own spelling.
function tasteOf(index, profile) {
  const names = new Map();
  const list = profile.twin?.artists ?? [];
  const keys = artistKeys(list);
  keys.forEach((k) => {
    const root = index.canon.get(k) ?? k;
    if (!names.has(root)) names.set(root, list.find((n) => artistKeys([n])[0] === k) ?? k);
  });
  return { names, genre: genreOf(profile) };
}

// Everyone `me` is a taste match with, best first. `keep(profile)` filters (opt-ins etc.).
export function similarPeople(index, me, { keep = () => true } = {}) {
  const { names, genre } = tasteOf(index, me);
  const shared = new Map(); // person index -> shared artist roots
  for (const root of names.keys()) {
    for (const i of index.byArtist.get(root) ?? []) {
      const other = index.people[i].profile;
      if (other.id === me.id || !keep(other)) continue;
      const list = shared.get(i);
      if (list) list.push(root);
      else shared.set(i, [root]);
    }
  }
  const out = [];
  for (const [i, roots] of shared) {
    const sameGenre = Boolean(genre) && index.people[i].genre === genre;
    if (!isTasteMatch(roots.length, sameGenre)) continue;
    out.push({ profile: index.people[i].profile, artists: roots.map((r) => names.get(r)), sameGenre, genre: sameGenre ? me.twin.genre : null });
  }
  return out.sort((a, b) => b.artists.length - a.artists.length || b.sameGenre - a.sameGenre);
}

// How many people have at least one taste match with someone who isn't their
// confirmed twin. `twinPairs` holds "idA|idB" for confirmed twins (both orders).
// `bothArtists: true` counts only people sharing both artists with someone.
export function countPossibleMatches(index, twinPairs = new Set(), { bothArtists = false } = {}) {
  let count = 0;
  index.people.forEach((person, i) => {
    if (!person.artists.length) return;
    const id = person.profile.id;
    const seen = new Set();
    for (const a of person.artists) {
      for (const j of index.byArtist.get(a)) {
        if (j === i) continue;
        const other = index.people[j];
        if (twinPairs.has(`${id}|${other.profile.id}`)) continue;
        if (seen.has(j) || (!bothArtists && person.genre && other.genre === person.genre)) { count++; return; }
        seen.add(j);
      }
    }
  });
  return count;
}

// Direct check for one pair (used before accepting a "Connect").
export function tasteMatch(a, b) {
  const ka = artistsOf(a);
  const kb = artistsOf(b);
  let shared = 0;
  for (const x of ka) if (kb.some((y) => sameArtist(x, y))) shared++;
  const g = genreOf(a);
  return isTasteMatch(shared, Boolean(g) && g === genreOf(b));
}
