// Country name -> canonical name + continent, for the public statistics.
// People type their own country ("Denmark", "Danmark", "DK", "USA"...), so a
// few common aliases map onto one canonical English name.

import { normalizeName } from './normalize.js';
import { initGazetteer, lookupCity, levenshtein, hasCountryCode } from './gazetteer.js';

const CONTINENTS = {
  Europe: [
    'Albania', 'Andorra', 'Austria', 'Belarus', 'Belgium', 'Bosnia and Herzegovina', 'Bulgaria', 'Croatia',
    'Cyprus', 'Czechia', 'Denmark', 'Estonia', 'Faroe Islands', 'Finland', 'France', 'Germany', 'Greece',
    'Greenland', 'Hungary', 'Iceland', 'Ireland', 'Italy', 'Kosovo', 'Latvia', 'Liechtenstein', 'Lithuania',
    'Luxembourg', 'Malta', 'Moldova', 'Monaco', 'Montenegro', 'Netherlands', 'North Macedonia', 'Norway',
    'Poland', 'Portugal', 'Romania', 'Russia', 'San Marino', 'Serbia', 'Slovakia', 'Slovenia', 'Spain',
    'Sweden', 'Switzerland', 'Ukraine', 'United Kingdom',
  ],
  Asia: [
    'Afghanistan', 'Armenia', 'Azerbaijan', 'Bahrain', 'Bangladesh', 'Bhutan', 'Brunei', 'Cambodia', 'China',
    'Georgia', 'Hong Kong', 'India', 'Indonesia', 'Iran', 'Iraq', 'Israel', 'Japan', 'Jordan', 'Kazakhstan',
    'Kuwait', 'Kyrgyzstan', 'Laos', 'Lebanon', 'Macao', 'Malaysia', 'Maldives', 'Mongolia', 'Myanmar', 'Nepal',
    'Oman', 'Pakistan', 'Palestine', 'Philippines', 'Qatar', 'Saudi Arabia', 'Singapore', 'South Korea',
    'Sri Lanka', 'Taiwan', 'Tajikistan', 'Thailand', 'Timor-Leste', 'Turkey', 'Turkmenistan',
    'United Arab Emirates', 'Uzbekistan', 'Vietnam', 'Yemen',
  ],
  Africa: [
    'Algeria', 'Angola', 'Benin', 'Botswana', 'Burkina Faso', 'Burundi', 'Cabo Verde', 'Cameroon',
    'Central African Republic', 'Chad', 'Comoros', 'Congo', 'DR Congo', "Côte d'Ivoire", 'Djibouti', 'Egypt',
    'Equatorial Guinea', 'Eritrea', 'Eswatini', 'Ethiopia', 'Gabon', 'Gambia', 'Ghana', 'Guinea',
    'Guinea-Bissau', 'Kenya', 'Lesotho', 'Liberia', 'Libya', 'Madagascar', 'Malawi', 'Mali', 'Mauritania',
    'Mauritius', 'Morocco', 'Mozambique', 'Namibia', 'Niger', 'Nigeria', 'Rwanda', 'Senegal', 'Seychelles',
    'Sierra Leone', 'Somalia', 'South Africa', 'South Sudan', 'Sudan', 'Tanzania', 'Togo', 'Tunisia', 'Uganda',
    'Zambia', 'Zimbabwe',
  ],
  'North America': [
    'Antigua and Barbuda', 'Bahamas', 'Barbados', 'Belize', 'Canada', 'Costa Rica', 'Cuba', 'Dominica',
    'Dominican Republic', 'El Salvador', 'Grenada', 'Guatemala', 'Haiti', 'Honduras', 'Jamaica', 'Mexico',
    'Nicaragua', 'Panama', 'Puerto Rico', 'Saint Lucia', 'Trinidad and Tobago', 'United States',
  ],
  'South America': [
    'Argentina', 'Bolivia', 'Brazil', 'Chile', 'Colombia', 'Ecuador', 'Guyana', 'Paraguay', 'Peru', 'Suriname',
    'Uruguay', 'Venezuela',
  ],
  Oceania: ['Australia', 'Fiji', 'New Zealand', 'Papua New Guinea', 'Samoa', 'Tonga', 'Vanuatu'],
};

const ALIASES = {
  'usa': 'United States', 'us': 'United States', 'u s': 'United States', 'u s a': 'United States', 'united states of america': 'United States', 'america': 'United States',
  'uk': 'United Kingdom', 'great britain': 'United Kingdom', 'britain': 'United Kingdom', 'gb': 'United Kingdom',
  'czech republic': 'Czechia', 'holland': 'Netherlands', 'netherlands the': 'Netherlands',
  'korea': 'South Korea', 'republic of korea': 'South Korea', 'uae': 'United Arab Emirates',
  'turkiye': 'Turkey', 'ivory coast': "Côte d'Ivoire", 'cote d ivoire': "Côte d'Ivoire",
  'democratic republic of the congo': 'DR Congo', 'drc': 'DR Congo', 'cape verde': 'Cabo Verde',
  'swaziland': 'Eswatini', 'burma': 'Myanmar', 'macau': 'Macao', 'east timor': 'Timor-Leste',
  'russian federation': 'Russia', 'u k': 'United Kingdom', 'pr': 'Puerto Rico', 'england uk': 'United Kingdom', 'viet nam': 'Vietnam', 'macedonia': 'North Macedonia',
  // a few local spellings
  'danmark': 'Denmark', 'deutschland': 'Germany', 'sverige': 'Sweden', 'norge': 'Norway', 'suomi': 'Finland',
  'espana': 'Spain', 'italia': 'Italy', 'nederland': 'Netherlands', 'polska': 'Poland', 'osterreich': 'Austria',
  'schweiz': 'Switzerland', 'suisse': 'Switzerland', 'belgie': 'Belgium', 'belgique': 'Belgium', 'brasil': 'Brazil',
  'mexico': 'Mexico', 'island': 'Iceland', 'eesti': 'Estonia', 'latvija': 'Latvia', 'lietuva': 'Lithuania',
  // ISO-style codes people sometimes type
  'dk': 'Denmark', 'de': 'Germany', 'se': 'Sweden', 'no': 'Norway', 'fi': 'Finland', 'fr': 'France', 'es': 'Spain',
  'it': 'Italy', 'nl': 'Netherlands', 'pl': 'Poland', 'lv': 'Latvia', 'lt': 'Lithuania', 'ee': 'Estonia',
};


// Territories and smaller countries, so every place in the city list has a home.
const EXTRA = {
  'North America': ['Anguilla', 'Aruba', 'Bermuda', 'Caribbean Netherlands', 'Cayman Islands', 'Curaçao', 'Guadeloupe',
    'Martinique', 'Montserrat', 'Saint Barthélemy', 'Saint Kitts and Nevis', 'Saint Lucia', 'Saint Martin',
    'Saint Pierre and Miquelon', 'Saint Vincent and the Grenadines', 'Sint Maarten', 'Turks and Caicos Islands',
    'British Virgin Islands', 'U.S. Virgin Islands'],
  Europe: ['Åland Islands', 'Gibraltar', 'Guernsey', 'Isle of Man', 'Jersey', 'Svalbard and Jan Mayen', 'Vatican City'],
  Africa: ['Western Sahara', 'Réunion', 'Mayotte', 'Saint Helena', 'São Tomé and Príncipe', 'Republic of the Congo'],
  Asia: ['Hong Kong', 'Macao', 'North Korea', 'Palestine', 'Syria', 'Myanmar'],
  Oceania: ['American Samoa', 'Cook Islands', 'Micronesia', 'Guam', 'Kiribati', 'Marshall Islands', 'Nauru', 'Niue',
    'New Caledonia', 'Norfolk Island', 'Northern Mariana Islands', 'Palau', 'French Polynesia', 'Pitcairn Islands',
    'Solomon Islands', 'Tokelau', 'Tuvalu', 'Wallis and Futuna', 'Christmas Island', 'Cocos Islands'],
  'South America': ['French Guiana', 'Falkland Islands'],
};

const LOOKUP = new Map();
const squash = (k) => k.replace(/ /g, '');
const setCountry = (key, rec) => {
  if (!key || !rec) return;
  if (!LOOKUP.has(key)) LOOKUP.set(key, rec);
  if (!LOOKUP.has(squash(key))) LOOKUP.set(squash(key), rec); // "SriLanka"
};
for (const list of [CONTINENTS, EXTRA]) {
  for (const [continent, countries] of Object.entries(list)) {
    for (const name of countries) {
      if (!LOOKUP.has(normalizeName(name))) setCountry(normalizeName(name), { country: name, continent });
    }
  }
}
for (const [alias, name] of Object.entries(ALIASES)) setCountry(normalizeName(alias), LOOKUP.get(normalizeName(name)));

// ISO code (as used by the city list) -> country record.
const CC = new Map();
const CC_FIX = {
  CD: 'DR Congo', CG: 'Republic of the Congo', CV: 'Cabo Verde', TR: 'Turkey', PS: 'Palestine', MM: 'Myanmar',
  VC: 'Saint Vincent and the Grenadines', CC: 'Cocos Islands', HK: 'Hong Kong', MO: 'Macao',
};
const english = new Intl.DisplayNames(['en'], { type: 'region' });
const cleanIntl = (n) => n.replace(/\s*SAR China$/, '').replace(/\s*\(.*\)$/, '').replace(/\bSt\.\s/g, 'Saint ');
const ALL_CODES = [];
for (let a = 65; a <= 90; a++) {
  for (let b = 65; b <= 90; b++) {
    const code = String.fromCharCode(a, b);
    let name;
    try { name = english.of(code); } catch { continue; }
    if (!name || name === code) continue;
    const rec = LOOKUP.get(normalizeName(CC_FIX[code] ?? cleanIntl(name)));
    if (rec) { CC.set(code, rec); ALL_CODES.push(code); }
  }
}
// Country names in other languages: "Österreich", "Egipto", "Česko", "Magyarország" ...
const LOCALES = ['de', 'fr', 'es', 'it', 'pt', 'nl', 'sv', 'da', 'nb', 'fi', 'pl', 'cs', 'sk', 'hu', 'ro', 'hr',
  'sl', 'tr', 'id', 'ms', 'fil', 'vi', 'lv', 'lt', 'et', 'is', 'ga', 'ca'];
for (const loc of LOCALES) {
  let dn;
  try { dn = new Intl.DisplayNames([loc], { type: 'region' }); } catch { continue; }
  for (const code of ALL_CODES) {
    const local = dn.of(code);
    if (local) setCountry(normalizeName(cleanIntl(local)), CC.get(code));
  }
}
// The code the city list uses wins (GB, not the reserved "UK"; DE, not "DD").
const CODE_OF = new Map();

// States / provinces / nations people write instead of (or before) a country.
// "Austin, TX" and "Austin, Texas" must both mean the United States.
const REGIONS = {
  'United States': {
    AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado',
    CT: 'Connecticut', DE: 'Delaware', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho',
    IL: 'Illinois', IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine',
    MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri',
    MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico',
    NY: 'New York', NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon',
    PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee',
    TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia',
    WI: 'Wisconsin', WY: 'Wyoming', DC: 'District of Columbia',
  },
  Canada: {
    AB: 'Alberta', BC: 'British Columbia', MB: 'Manitoba', NB: 'New Brunswick', NL: 'Newfoundland and Labrador',
    NS: 'Nova Scotia', ON: 'Ontario', PE: 'Prince Edward Island', QC: 'Quebec', SK: 'Saskatchewan',
  },
  Australia: {
    NSW: 'New South Wales', VIC: 'Victoria', QLD: 'Queensland', WA: 'Western Australia', SA: 'South Australia',
    TAS: 'Tasmania', ACT: 'Australian Capital Territory', NT: 'Northern Territory',
  },
  'United Kingdom': { ENG: 'England', SCT: 'Scotland', WLS: 'Wales', NIR: 'Northern Ireland' },
};
// Abbreviations that mean different places in different countries: never guess.
const AMBIGUOUS = new Set(['wa', 'de', 'ca', 'nl', 'sa', 'nt', 'in', 'co', 'ar']);
// Countries whose city-list admin codes are these same abbreviations.
const ADMIN_BY_ABBR = new Set(['United States', 'United Kingdom']);

const REGION_LOOKUP = new Map();
for (const [country, regions] of Object.entries(REGIONS)) {
  for (const [abbr, name] of Object.entries(regions)) {
    const value = { region: name, country, admin: ADMIN_BY_ABBR.has(country) ? abbr : null };
    REGION_LOOKUP.set(normalizeName(name), value);
    REGION_LOOKUP.set(squash(normalizeName(name)), value);
    if (!AMBIGUOUS.has(abbr.toLowerCase())) REGION_LOOKUP.set(abbr.toLowerCase(), value);
  }
}
for (const k of ['washington dc', 'd c', 'washington d c']) REGION_LOOKUP.set(k, REGION_LOOKUP.get('district of columbia'));

// Common city nicknames / local spellings -> one key.
const CITY_ALIASES = {
  'nyc': 'new york', 'new york city': 'new york', 'ny': 'new york', 'manhattan': 'new york', 'brooklyn': 'new york',
  'queens': 'new york', 'bronx': 'new york', 'the bronx': 'new york', 'staten island': 'new york',
  'la': 'los angeles', 'l a': 'los angeles', 'sf': 'san francisco', 'san fran': 'san francisco',
  'dc': 'washington', 'washington dc': 'washington', 'washington d c': 'washington', 'd c': 'washington',
  'philly': 'philadelphia', 'vegas': 'las vegas', 'nola': 'new orleans', 'atl': 'atlanta', 'chi town': 'chicago',
  'kobenhavn': 'copenhagen', 'munchen': 'munich', 'koln': 'cologne', 'wien': 'vienna', 'praha': 'prague',
  'roma': 'rome', 'milano': 'milan', 'napoli': 'naples', 'torino': 'turin', 'lisboa': 'lisbon', 'warszawa': 'warsaw',
  'bruxelles': 'brussels', 'brussel': 'brussels', 'den haag': 'the hague', 'hague': 'the hague', 's gravenhage': 'the hague',
  'goteborg': 'gothenburg', 'geneve': 'geneva', 'antwerpen': 'antwerp', 'firenze': 'florence', 'sevilla': 'seville',
  'cdmx': 'mexico city', 'ciudad de mexico': 'mexico city', 'bombay': 'mumbai', 'kiev': 'kyiv', 'bogota dc': 'bogota',
  'frankfurt': 'frankfurt am main', 'ho chi minh': 'ho chi minh city', 'saigon': 'ho chi minh city',
  // English names that the city list keeps in the local form (or the other way round)
  'nuremberg': 'nurnberg', 'ulaanbaatar': 'ulan bator', 'ciudad juarez': 'juarez', 'bangalore': 'bengaluru',
  'hanover': 'hannover', 'lucerne': 'luzern', 'venezia': 'venice', 'genova': 'genoa', 'padova': 'padua',
  'oporto': 'porto', 'makkah': 'mecca', 'athina': 'athens', 'bucuresti': 'bucharest', 'beograd': 'belgrade',
  'moskva': 'moscow', 'panama city': 'panama', 'guatemala city': 'guatemala', 'san jose costa rica': 'san jose',
};

// One key per city spelling: "St. Louis" = "Saint Louis", "Ft Worth" = "Fort Worth".
export function cityKey(city) {
  const k = normalizeName(city)
    .replace(/^st /, 'saint ').replace(/^ste /, 'sainte ')
    .replace(/^ft /, 'fort ').replace(/^mt /, 'mount ');
  return CITY_ALIASES[k] ?? k;
}

initGazetteer(cityKey);
for (const [code, rec] of CC) {
  if (hasCountryCode(code) || !CODE_OF.has(rec.country)) CODE_OF.set(rec.country, code);
}

// Fuzzy only for longer names: "Untied States", "flordia", "arizon".
function fuzzy(map, k) {
  if (k.length < 6) return null;
  const max = k.length >= 7 ? 2 : 1;
  let best = null;
  let bestD = max + 1;
  for (const [key, val] of map) {
    if (key.length < 5 || key[0] !== k[0]) continue;
    const d = levenshtein(key, k, max);
    if (d < bestD) { best = val; bestD = d; }
  }
  return best;
}
const fuzzyCache = new Map();
const cachedFuzzy = (kind, map, k) => {
  const ck = kind + k;
  if (!fuzzyCache.has(ck)) fuzzyCache.set(ck, fuzzy(map, k));
  return fuzzyCache.get(ck);
};

const asCountry = (s, { loose = false } = {}) => {
  const k = normalizeName(s);
  if (!k || AMBIGUOUS.has(k)) return null;
  return LOOKUP.get(k) ?? LOOKUP.get(squash(k)) ?? (loose ? cachedFuzzy('c', LOOKUP, k) : null);
};
const asRegion = (s, { loose = false } = {}) => {
  const k = normalizeName(s);
  if (!k) return null;
  return REGION_LOOKUP.get(k) ?? (loose ? cachedFuzzy('r', REGION_LOOKUP, k) : null);
};

// Split a trailing country or region off a run of words: "Minnesota United States"
// -> ["Minnesota", country]. `loose` allows typos in the trailing words.
function peel(text, loose) {
  const words = text.split(/\s+/).filter(Boolean);
  for (const n of [3, 2, 1]) {
    if (words.length <= n) continue;
    const tail = words.slice(-n).join(' ');
    const hit = asCountry(tail, { loose }) ? 'country' : asRegion(tail, { loose }) ? 'region' : null;
    if (hit) return [words.slice(0, -n).join(' '), tail];
  }
  return null;
}

const NO_PLACE = Object.freeze({ city: '', region: null, country: null, continent: null, countryGiven: false, points: [] });

// "Austin, TX" / "Austin, Texas, USA" / "Austin TX" / "Aachen, Germany" / "Seoul, South"
//   -> { city, region, country, continent, points: [{lat, lon}] }
const placeCache = new Map();
export function parsePlace(place) {
  const key = String(place ?? '');
  let hit = placeCache.get(key);
  if (!hit) {
    if (placeCache.size > 50_000) placeCache.clear();
    hit = Object.freeze(parsePlaceUncached(key));
    placeCache.set(key, hit);
  }
  return hit;
}

function parsePlaceUncached(place) {
  const cleaned = place.replace(/\?/g, '').split(/\bor\b/i)[0]; // "Lafayette, US or Houston, US?"
  let parts = cleaned.split(/[,;/|]/).map((p) => p.trim()).filter(Boolean);
  if (!parts.length) return NO_PLACE;

  // No comma: peel a trailing country or state off the words ("Austin TX", "Tulsa U.S.A").
  if (parts.length === 1) {
    const split = peel(parts[0], false);
    if (split) parts = split;
  } else {
    // "Rochester, Minnesota United States": a country hiding at the end of a later part.
    parts = [parts[0], ...parts.slice(1).flatMap((p) => (asCountry(p) || asRegion(p) ? [p] : peel(p, false) ?? [p]))];
  }

  let country = null;
  let region = null;
  const scan = (loose) => {
    for (const part of parts.slice(1).reverse()) {
      const c = asCountry(part, { loose });
      if (c && !country) { country = c; continue; }
      const r = asRegion(part, { loose });
      if (r && !region) region = r;
    }
  };
  scan(false);
  if (!country && !region) scan(true); // typos: "Untied States", "flordia"
  // "Georgia" is a country and a US state: pick the one that has this city.
  if (country && !region) {
    const both = parts.slice(1).map((p) => asRegion(p)).find((r) => r && normalizeName(r.region) === normalizeName(country.country));
    if (both) {
      const key = cityKey(parts[0]);
      const inCountry = lookupCity(key, { cc: CODE_OF.get(country.country) })[0]?.pop ?? 0;
      const inRegion = lookupCity(key, { cc: CODE_OF.get(both.country), admin: both.admin })
        .filter((c) => c.admin === both.admin)[0]?.pop ?? 0;
      if (inRegion > inCountry) { region = both; country = LOOKUP.get(normalizeName(both.country)); }
    }
  }
  if (region && !country) country = LOOKUP.get(normalizeName(region.country));
  if (region && country && region.country !== country.country) region = null;
  let countryGiven = Boolean(country);

  let city = cityKey(parts[0]);
  // Only a country or state given ("United States", "Virginia, USA").
  if (!city) return NO_PLACE;
  const firstAsCountry = asCountry(parts[0]);
  const firstAsRegion = asRegion(parts[0]);
  const cc = country ? CODE_OF.get(country.country) : null;
  let cities = lookupCity(city, { cc, admin: region?.admin ?? null });
  if (firstAsCountry || firstAsRegion) {
    // ...unless it is also a big city: Singapore, Luxembourg, New York, Panama.
    const big = cities.filter((c) => c.pop >= 50_000);
    if (!big.length) {
      if (firstAsCountry && !country) country = firstAsCountry;
      if (firstAsRegion && !region) {
        region = firstAsRegion;
        country ??= LOOKUP.get(normalizeName(region.country));
      }
      return { city: '', region: region?.region ?? null, country: country?.country ?? null, continent: country?.continent ?? null, countryGiven: Boolean(country), points: [] };
    }
    cities = big;
  }
  // No country given and an OCR typo or cut-off name: try once more within a guessed country.
  if (!cities.length && !country) {
    const split = peel(parts[0], true);
    if (split) {
      const c = asCountry(split[1], { loose: true });
      const r = c ? null : asRegion(split[1], { loose: true });
      const guess = c ?? (r ? LOOKUP.get(normalizeName(r.country)) : null);
      const found = guess ? lookupCity(cityKey(split[0]), { cc: CODE_OF.get(guess.country), admin: r?.admin ?? null }) : [];
      if (found.length) {
        city = cityKey(split[0]);
        cities = found;
        country = guess;
        countryGiven = true;
        if (r) region = r;
      }
    }
  }

  // Same name in several places ("Richmond", "Manchester"): keep every big enough one.
  const top = cities[0]?.pop ?? 0;
  const likely = cities.filter((c) => c.pop >= top * 0.25).slice(0, 5);
  if (!country && likely.length && likely.every((c) => c.cc === likely[0].cc)) country = CC.get(likely[0].cc) ?? null;

  return {
    city,
    region: region?.region ?? null,
    country: country?.country ?? null,
    continent: country?.continent ?? null,
    countryGiven,
    points: likely.map((c) => ({ lat: c.lat, lon: c.lon })),
  };
}

// For the stats: { country, continent } or null.
export function locate(place) {
  const p = parsePlace(place);
  return p.country ? { country: p.country, continent: p.continent } : null;
}
