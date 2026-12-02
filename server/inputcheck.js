// Friendly checks on a person's own profile, shown on their results page.
// Matching already copes with messy input, but some things still hurt it (a
// missing city, a name we can't find, a city that exists in several countries),
// and the closer people stay to Spotify's own wording ("City, Country"), the
// better. Each issue says what we read and, where we can, offers corrected
// values to use with one click.
//
//   level 'warn' – likely to stop the right twin from matching
//   level 'tip'  – we understood it, but it doesn't look like Spotify's format

import { parsePlace, cityKey, exactCountry, exactRegion } from './geo.js';
import { normalizeName } from './normalize.js';

const has = (v) => v !== undefined && v !== null && v !== '';
const squash = (s) => s.replace(/ /g, '');
const firstPart = (raw) => (raw.split(/[,;/|]|\s+or\s+/i)[0] ?? '').trim();

const titleCase = (s) => (s === s.toLowerCase() ? s.replace(/(^|[\s-])\p{L}/gu, (m) => m.toUpperCase()) : s);

// How the found city relates to what was typed: 'exact', 'longer' (the city
// list's name just has more words: "Almere" -> "Almere Stad", or a cut-off clue)
// or 'typo' ("Mineapolis" -> "Minneapolis").
function matchKind(p) {
  if (p.exact) return 'exact';
  const found = p.cityName ? cityKey(p.cityName) : '';
  if (found && (found.startsWith(`${p.city} `) || squash(found).startsWith(squash(p.city)))) return 'longer';
  return 'typo';
}

// The city as we'd write it back: the person's own spelling when it matched,
// the city list's spelling when we corrected it.
function cityLabel(raw, p, kind) {
  const own = firstPart(raw);
  const ownWorks = kind !== 'typo' && cityKey(own) === p.city && normalizeName(own) === cityKey(own);
  return ownWorks ? titleCase(own) : p.cityName ?? titleCase(own);
}

// "City, Country" (Spotify's format) or "City, State, Country".
function placeText(city, p, { withRegion, country = p.country }) {
  const parts = [city];
  if (withRegion && p.region) parts.push(p.region);
  parts.push(country);
  return parts.join(', ');
}

// Does the text already read "City, Country" (or "City, State, Country")?
// `countryCanBeRegion`: Spotify itself writes "London, England".
function looksLikeSpotify(raw, p, { allowRegion, countryCanBeRegion }) {
  const parts = raw.split(',').map((x) => x.trim()).filter(Boolean);
  if (parts.length < 2 || parts.length > (allowRegion ? 3 : 2)) return false;
  const last = parts.at(-1);
  const lastOk = exactCountry(last) === p.country || (countryCanBeRegion && exactRegion(last) && exactRegion(last) === p.region);
  if (!lastOk) return false;
  if (parts.length === 3 && exactRegion(parts[1]) !== p.region) return false;
  return !exactCountry(parts[0]) && !exactRegion(parts[0]); // a city first, however it's spelled
}

// Is the country itself written somewhere ("…, USA", "Tulsa U.S.A"), not just implied by a state?
function mentionsCountry(raw, country) {
  return raw.split(/[,;/|]/).some((part) => {
    const words = part.trim().split(/\s+/);
    return [1, 2, 3, 4].some((n) => words.length >= n && exactCountry(words.slice(-n).join(' ')) === country)
      || [1, 2, 3, 4].some((n) => words.length >= n && exactCountry(words.slice(0, n).join(' ')) === country);
  });
}

const MULTIPLE = /\s(or|and)\s|[/?()|]/i;
const listCountries = (cs) => (cs.length > 2 ? `${cs.slice(0, -1).join(', ')} and ${cs.at(-1)}` : cs.join(' and '));
const THE = new Set(['United States', 'United Kingdom', 'Netherlands', 'Philippines', 'Dominican Republic', 'United Arab Emirates', 'Bahamas', 'Czech Republic']);
const inCountries = (cs) => listCountries(cs.map((c) => (THE.has(c) ? `the ${c}` : c)));

function checkOwnPlace(raw) {
  if (!has(raw)) return null;
  const p = parsePlace(raw);
  const kind = matchKind(p);
  const city = p.city ? cityLabel(raw, p, kind) : '';
  const suggestion = p.city && p.country ? placeText(city, p, { withRegion: true }) : null;
  const issue = (level, message, suggestions = suggestion ? [suggestion] : []) =>
    ({ field: 'self.place', label: 'Your nearest city', level, value: raw, message, suggestions });
  const typed = `“${raw.trim()}”`;

  if (!p.city || (!p.points.length && (exactRegion(p.city) || exactCountry(p.city)))) { // "United States", "Vermont usa"
    return issue('warn', `${typed} has no city. Your twin's Wrapped names a city near you, like “Austin, United States”: add the city you live in or near.`, []);
  }
  if (MULTIPLE.test(raw)) {
    return issue('warn', `Enter one place only: the city you live in or nearest to, then the country.${suggestion ? ` We read ${typed} as “${suggestion}”.` : ''}`);
  }
  if (!p.points.length) {
    return issue('warn', `We couldn't find ${typed} on the map. Check the spelling, or use the nearest bigger town: Spotify names a city near your twin, not a neighbourhood.`, []);
  }
  if (p.ambiguous) {
    return issue('warn', `There are places called ${city} in ${inCountries(p.countries)}. Add your country so the right twin finds you.`,
      p.countries.slice(0, 3).map((c) => placeText(city, p, { withRegion: false, country: c })));
  }
  if (kind === 'typo') {
    return issue('warn', `We couldn't find ${typed} exactly and matched it to “${suggestion}”. If that's right, use the corrected spelling.`);
  }
  if (!mentionsCountry(raw, p.country)) { // "Chicago", "Orlando, Florida"
    return issue('tip', `Add the country so it reads like Spotify's card: “${suggestion}”.`);
  }
  if (!looksLikeSpotify(raw, p, { allowRegion: true })) { // "Austin Texas USA", "Austria, Vienna"
    return issue('tip', `We read this as “${suggestion}”. Spotify writes places as City, Country (City, State, Country works too).`);
  }
  return null;
}

function checkTwinPlace(raw) {
  if (!has(raw)) return null;
  const p = parsePlace(raw, { cityFirst: true });
  const kind = matchKind(p);
  const city = p.city ? cityLabel(raw, p, kind) : '';
  const suggestion = p.city && p.country ? placeText(city, p, { withRegion: false }) : null;
  const issue = (level, message, suggestions = suggestion ? [suggestion] : []) =>
    ({ field: 'twin.place', label: 'Where your twin is (from Wrapped)', level, value: raw, message, suggestions });
  const typed = `“${raw.trim()}”`;

  if (!p.city || (!p.points.length && (exactRegion(p.city) || exactCountry(p.city)))) {
    return issue('warn', `${typed} has no city. Copy the place exactly as your Wrapped shows it after “close to”, like “Aachen, Germany”.`, []);
  }
  if (!p.points.length) {
    return issue('warn', `We couldn't find ${typed} on the map. Check it against your screenshot: it should read City, Country.`, []);
  }
  if (p.ambiguous) {
    return issue('warn', `There are places called ${city} in ${inCountries(p.countries)}. Add the country your Wrapped showed.`,
      p.countries.slice(0, 3).map((c) => placeText(city, p, { withRegion: false, country: c })));
  }
  if (!p.countryGiven) {
    return issue('tip', `This looks cut off: Wrapped shows City, Country. Did it say “${suggestion}”?`);
  }
  if (kind === 'typo') {
    // Spotify's spelling can differ from our city list's ("Aarhus" / "Århus"), so
    // just say what we matched; matching already uses it.
    return issue('tip', `We matched this to ${p.cityName}, ${p.country}. If that's not right, check the spelling against your screenshot.`, []);
  }
  if (!looksLikeSpotify(raw, p, { allowRegion: false, countryCanBeRegion: true })) {
    return issue('tip', `We read this as “${suggestion}”. Copy it as your Wrapped shows it: City, Country.`);
  }
  return null;
}

// Screenshot-reader debris: brackets, bars, dashes, or a stray symbol at either end.
const GARBLED = /^[^\p{L}\p{N}"'(¡¿$@]|[[\]{}|<>~—–]|[^\p{L}\p{N}.!?')"$_]$/u;

function checkArtists(artists = []) {
  const list = artists.filter(has);
  if (!list.length) return null;
  const issue = (level, value, message, suggestions = []) =>
    ({ field: 'twin.artists', label: 'Connecting artists', level, value, message, suggestions });
  const bad = list.find((a) => GARBLED.test(a.trim()) || !/[\p{L}\p{N}]/u.test(a));
  if (bad) {
    const fixed = bad.trim().replace(/^\|\s+/, 'I ').replace(/[,;:]+$/, '');
    return issue('warn', bad, `“${bad}” looks garbled by the screenshot reader. Check it against “You two hop from … to …” on your Wrapped.`,
      fixed && fixed !== bad.trim() ? [fixed] : []);
  }
  if (list.length === 2 && normalizeName(list[0]) === normalizeName(list[1])) {
    return issue('warn', list[1], 'Both artists are the same. Wrapped says “You two hop from A to B”: add both.');
  }
  if (list.length === 1) {
    return issue('tip', list[0], 'Add the second artist from “You two hop from A to B” too.');
  }
  return null;
}

const CLUE_NAMES = {
  place: 'where they are', age: 'their age', starSign: 'their star sign', joined: 'when they joined Spotify',
  listens: 'when they usually listen', artists: 'the connecting artists', genre: 'the shared genre',
};

function checkMissing(profile) {
  const out = [];
  const selfMissing = [];
  if (!has(profile.self?.joined)) selfMissing.push('when you joined Spotify');
  if (!has(profile.self?.listens)) selfMissing.push('when you usually listen');
  if (selfMissing.length) {
    out.push({ field: 'self', label: 'About you', level: 'tip', value: null, suggestions: [],
      message: `Add ${selfMissing.join(' and ')}. Your twin's card shows this about you, so it helps them find you.` });
  }
  const t = profile.twin ?? {};
  const twinMissing = Object.keys(CLUE_NAMES).filter((k) => (k === 'artists' ? !t.artists?.length : !has(t[k])));
  if (twinMissing.length) {
    const names = twinMissing.map((k) => CLUE_NAMES[k]);
    out.push({ field: 'twin', label: 'Clues about your twin', level: 'tip', value: null, suggestions: [],
      message: `Your Wrapped also shows ${listCountries(names)}. Adding them makes the match more certain: upload all three screenshots, or type them in.` });
  }
  return out;
}

export function checkProfile(profile) {
  return [
    checkOwnPlace(profile.self?.place),
    checkTwinPlace(profile.twin?.place),
    checkArtists(profile.twin?.artists),
    ...checkMissing(profile),
  ].filter(Boolean);
}
