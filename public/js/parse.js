// Turns OCR text from Spotify Wrapped "audio twin" story screenshots into
// structured clues. Shared by the browser and the Node tests.
//
// Three screens are recognized:
//   profile    – "Your audio twin is close to <City, Country>", age, star sign,
//                usually listens, joined Spotify
//   connection – "You two hop from <A> to <B> ... top N % ... share <genre> as a top genre"
//   song       – "From your twin's library" <title> <artist> "They've played it N times"
//
// OCR is imperfect, so every parser is forgiving and returns only what it is
// sure about. The UI always lets people correct the result.

export const STAR_SIGNS = [
  'Aries', 'Taurus', 'Gemini', 'Cancer', 'Leo', 'Virgo',
  'Libra', 'Scorpio', 'Sagittarius', 'Capricorn', 'Aquarius', 'Pisces',
];
export const LISTEN_TIMES = ['Morning', 'Midday', 'Afternoon', 'Evening', 'Night', 'Late night'];
export const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const clean = (s) =>
  String(s ?? '')
    .replace(/[’‘`´]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\r/g, '');

const lines = (text) =>
  clean(text)
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

function levenshtein(a, b) {
  const dp = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return dp[b.length];
}

// Find a word from `options` in `text`, tolerating small OCR errors.
function fuzzyFind(text, options, maxDist = 1) {
  const words = clean(text).toLowerCase().split(/[^a-z]+/).filter(Boolean);
  // try two-word options ("Late night") first
  for (const opt of options.filter((o) => o.includes(' '))) {
    if (clean(text).toLowerCase().includes(opt.toLowerCase())) return opt;
  }
  for (const w of words) {
    for (const opt of options) {
      const o = opt.toLowerCase();
      if (o.includes(' ')) continue;
      if (w === o || (w.length >= 4 && levenshtein(w, o) <= maxDist)) return opt;
    }
  }
  return null;
}

export function detectScreen(text) {
  const t = clean(text).toLowerCase();
  if (/close to|star sign|joined spotify|usually listens/.test(t)) return 'profile';
  if (/hop from|you'?re connected|top genre/.test(t)) return 'connection';
  if (/twin'?s\s*library|played it\s*\d+/.test(t)) return 'song';
  return null;
}

export function parseProfile(text) {
  const ls = lines(text);
  const out = {};

  const closeIdx = ls.findIndex((l) => /close to/i.test(l));
  if (closeIdx !== -1) {
    // City is usually on the next line; sometimes on the same line. Long names
    // wrap ("Seoul, South" / "Korea"), so take every line up to the Age row.
    const sameLine = ls[closeIdx].split(/close to/i)[1]?.trim();
    const rest = [];
    for (const l of ls.slice(closeIdx + 1, closeIdx + 4)) {
      if (/\bage\b|star sign|usually|joined|^\d/i.test(l)) break;
      rest.push(l);
    }
    const place = [sameLine, ...rest].filter(Boolean).join(' ')
      .replace(/\s+,/g, ',').replace(/,(?=\S)/g, ', ').replace(/\s+/g, ' ').trim();
    const m = place.match(/^([\p{L}][\p{L} .'\-]*?),\s*([\p{L}][\p{L} .'\-]*)$/u);
    if (m) out.place = `${m[1].trim()}, ${m[2].trim()}`;
    else if (place && /^[\p{L} .,'\-]+$/u.test(place)) out.place = place.replace(/[\s,]+$/, '');
  }

  const ageIdx = ls.findIndex((l) => /\bage\b/i.test(l));
  const ageZone = ageIdx === -1 ? ls.join(' ') : ls.slice(ageIdx, ageIdx + 3).join(' ');
  const age = ageZone.match(/\b(1[3-9]|[2-9]\d)\b/);
  if (age) out.age = Number(age[1]);

  const sign = fuzzyFind(ls.join(' '), STAR_SIGNS);
  if (sign) out.starSign = sign;

  const joined = ls.join(' ').match(new RegExp(`\\b(${MONTHS.join('|')})\\s+((?:19|20)\\d\\d)\\b`, 'i'));
  if (joined) {
    const month = MONTHS.findIndex((m) => m.toLowerCase() === joined[1].toLowerCase()) + 1;
    out.joined = `${joined[2]}-${String(month).padStart(2, '0')}`;
  }

  const listensIdx = ls.findIndex((l) => /usually listens/i.test(l));
  const listensZone = listensIdx === -1 ? ls.join(' ') : ls.slice(listensIdx, listensIdx + 2).join(' ');
  const listens = fuzzyFind(listensZone.replace(/usually listens|joined spotify/gi, ''), LISTEN_TIMES);
  if (listens) out.listens = listens;

  return out;
}

export function parseConnection(text) {
  const flat = clean(text).replace(/\s+/g, ' ');
  const out = {};
  const hop = flat.match(/hop from (.+?) to (.+?) without/i);
  // OCR often reads a capital I as "|" ("| Prevail").
  const fixI = (a) => a.trim().replace(/^\|\s+/, 'I ');
  if (hop) out.artists = [fixI(hop[1]), fixI(hop[2])];
  const pct = flat.match(/top\s*(\d+(?:[.,]\d+)?)\s*%/i);
  if (pct) out.topPercent = Number(pct[1].replace(',', '.'));
  const genre = flat.match(/share (.+?) as\s*a\s*top genre/i);
  if (genre) out.genre = genre[1].trim();
  return out;
}

// Strip OCR debris like "\ —-" from the ends, keeping closing brackets/quotes.
const trimJunk = (s) => s.replace(/^[^\p{L}\p{N}("'¡¿]+/u, '').replace(/[^\p{L}\p{N})"'!?.]+$/u, '').trim();

const loose = (s) => clean(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

export function parseSong(text) {
  const ls = lines(text);
  const out = {};
  const playedIdx = ls.findIndex((l) => /played it\s*\d+/i.test(l));
  if (playedIdx === -1) return out;
  out.plays = Number(ls[playedIdx].match(/played it\s*(\d+)/i)[1]);

  const artistLine = ls[playedIdx - 1];
  const libIdx = ls.findIndex((l) => /library/i.test(l));
  if (!artistLine || playedIdx - 1 <= libIdx) return out;
  out.artist = trimJunk(artistLine);

  // Title can wrap over several lines and album art adds OCR junk above it.
  // The "now playing" bar at the top normally holds "Title - Artist", so we
  // take the longest run of lines just above the artist that appears there.
  const topBar = loose(ls.slice(0, Math.max(libIdx, 1)).join(' '));
  const above = ls.slice(libIdx + 1, playedIdx - 1).filter((l) => (l.match(/[\p{L}\p{N}]/gu) ?? []).length >= 2);
  let title = above.at(-1) ?? '';
  for (let k = 2; k <= Math.min(4, above.length); k++) {
    const candidate = above.slice(-k).join(' ');
    if (topBar.includes(loose(candidate))) title = candidate;
  }
  title = trimJunk(title);
  if (title) out.title = title;
  return out;
}

// Parse any number of screenshots and merge what was found.
export function parseScreens(texts) {
  const clues = { found: [] };
  for (const text of texts) {
    const type = detectScreen(text);
    if (type === 'profile') Object.assign(clues, parseProfile(text));
    if (type === 'connection') Object.assign(clues, parseConnection(text));
    if (type === 'song') clues.song = parseSong(text);
    if (type) clues.found.push(type);
  }
  return clues;
}
