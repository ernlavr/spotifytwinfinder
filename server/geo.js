// Country name -> canonical name + continent, for the public statistics.
// People type their own country ("Denmark", "Danmark", "DK", "USA"...), so a
// few common aliases map onto one canonical English name.

import { normalizeName } from './normalize.js';
import { initGazetteer, lookupCity, levenshtein, hasCountryCode, hasKey } from './gazetteer.js';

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
  'russian federation': 'Russia', 'virgin islands': 'U.S. Virgin Islands', 'usvi': 'U.S. Virgin Islands', 'u k': 'United Kingdom', 'pr': 'Puerto Rico', 'england uk': 'United Kingdom', 'viet nam': 'Vietnam', 'macedonia': 'North Macedonia',
  // abbreviations and misspellings seen in real entries
  'eeuu': 'United States', 'ee uu': 'United States', 'phillipines': 'Philippines', 'philipines': 'Philippines',
  'phillippines': 'Philippines', 'philippine': 'Philippines',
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
  'sl', 'tr', 'id', 'ms', 'fil', 'vi', 'lv', 'lt', 'et', 'is', 'ga', 'ca', 'sq', 'ru', 'uk', 'be', 'bg', 'sr', 'mk',
  'el', 'ka', 'hy', 'he', 'ar', 'fa', 'hi', 'bn', 'th', 'zh', 'ja', 'ko'];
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
// ...so each keeps all its meanings, and the city decides: "Los Angeles, CA" is
// California, "Toronto, CA" is Canada, "Perth, WA" is Western Australia.
const AMBIG_REGIONS = {};
const AMBIG_COUNTRIES = { ca: 'Canada', de: 'Germany', nl: 'Netherlands', in: 'India', co: 'Colombia', ar: 'Argentina' };
// Countries whose city-list admin codes are these same abbreviations.
const ADMIN_BY_ABBR = new Set(['United States', 'United Kingdom']);

const REGION_LOOKUP = new Map();
for (const [country, regions] of Object.entries(REGIONS)) {
  for (const [abbr, name] of Object.entries(regions)) {
    const value = { region: name, country, admin: ADMIN_BY_ABBR.has(country) ? abbr : null };
    REGION_LOOKUP.set(normalizeName(name), value);
    REGION_LOOKUP.set(squash(normalizeName(name)), value);
    if (!AMBIGUOUS.has(abbr.toLowerCase())) REGION_LOOKUP.set(abbr.toLowerCase(), value);
    else (AMBIG_REGIONS[abbr.toLowerCase()] ??= []).push(value);
  }
}
// Old-style state abbreviations people still write: "Boston mass", "Prescott ariz".
const OLD_ABBR = {
  ala: 'AL', ariz: 'AZ', ark: 'AR', calif: 'CA', cali: 'CA', colo: 'CO', conn: 'CT', fla: 'FL', ill: 'IL', kan: 'KS',
  kans: 'KS', mass: 'MA', mich: 'MI', minn: 'MN', mont: 'MT', neb: 'NE', nebr: 'NE', nev: 'NV', okla: 'OK',
  ore: 'OR', oreg: 'OR', penn: 'PA', penna: 'PA', tenn: 'TN', tex: 'TX', wash: 'WA', wis: 'WI', wisc: 'WI', wyo: 'WY',
};
for (const [k, abbr] of Object.entries(OLD_ABBR)) {
  REGION_LOOKUP.set(k, REGION_LOOKUP.get(normalizeName(REGIONS['United States'][abbr])));
}
for (const k of ['washington dc', 'd c', 'washington d c']) REGION_LOOKUP.set(k, REGION_LOOKUP.get('district of columbia'));

// Common city nicknames / local spellings -> one key.
const CITY_ALIASES = {
  'nyc': 'new york', 'new york city': 'new york', 'ny': 'new york', 'manhattan': 'new york', 'brooklyn': 'new york',
  'queens': 'new york', 'bronx': 'new york', 'the bronx': 'new york', 'staten island': 'new york',
  'la': 'los angeles', 'l a': 'los angeles', 'sf': 'san francisco', 'san fran': 'san francisco',
  'dc': 'washington', 'washington dc': 'washington', 'washington d c': 'washington', 'd c': 'washington',
  'philly': 'philadelphia', 'vegas': 'las vegas', 'nola': 'new orleans', 'atl': 'atlanta', 'chi town': 'chicago',
  'slc': 'salt lake city', 'stl': 'saint louis', 'okc': 'oklahoma city', 'phx': 'phoenix', 'pdx': 'portland',
  'abq': 'albuquerque', 'dfw': 'dallas', 'kc': 'kansas city', 'htx': 'houston', 'atx': 'austin', 'bmore': 'baltimore',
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
  'nur sultan': 'astana', 'palma de mallorca': 'palma', 'hull': 'kingston upon hull', 'gurugram': 'gurgaon',
  'nuremburg': 'nurnberg', 'port montt': 'puerto montt', 'leamington spa': 'royal leamington spa',
  // Spanish / Portuguese / French / German / Italian / Dutch / Polish / Nordic names of big cities
  'londres': 'london', 'londra': 'london', 'londen': 'london', 'londyn': 'london', 'nueva york': 'new york',
  'nova iorque': 'new york', 'nuova york': 'new york', 'nowy jork': 'new york', 'nueva orleans': 'new orleans',
  'filadelfia': 'philadelphia', 'estocolmo': 'stockholm', 'stoccolma': 'stockholm', 'sztokholm': 'stockholm',
  'ciudad del cabo': 'cape town', 'cidade do cabo': 'cape town', 'le cap': 'cape town', 'kapstadt': 'cape town',
  'kaapstad': 'cape town', 'citta del capo': 'cape town', 'pekin': 'beijing', 'pequim': 'beijing', 'peking': 'beijing',
  'pechino': 'beijing', 'moscu': 'moscow', 'moscou': 'moscow', 'moskau': 'moscow', 'mosca': 'moscow', 'moskou': 'moscow',
  'moskwa': 'moscow', 'varsovia': 'warsaw', 'varsovie': 'warsaw', 'varsavia': 'warsaw', 'warschau': 'warsaw',
  'praga': 'prague', 'prag': 'prague', 'praag': 'prague', 'atenas': 'athens', 'athenes': 'athens', 'atene': 'athens',
  'athen': 'athens', 'ateny': 'athens', 'copenhague': 'copenhagen', 'copenhaga': 'copenhagen', 'kopenhagen': 'copenhagen',
  'copenaghen': 'copenhagen', 'kopenhaga': 'copenhagen', 'kopenhamn': 'copenhagen', 'ginebra': 'geneva',
  'genebra': 'geneva', 'genf': 'geneva', 'ginevra': 'geneva', 'edimburgo': 'edinburgh', 'edimbourg': 'edinburgh',
  'tokio': 'tokyo', 'toquio': 'tokyo', 'seul': 'seoul', 'el cairo': 'cairo', 'le caire': 'cairo', 'estambul': 'istanbul',
  'istambul': 'istanbul', 'munique': 'munich', 'monaco di baviera': 'munich', 'monachium': 'munich',
  'viena': 'vienna', 'wenen': 'vienna', 'wieden': 'vienna', 'bruselas': 'brussels', 'bruxelas': 'brussels',
  'bruksela': 'brussels', 'bryssel': 'brussels', 'milan': 'milan', 'milao': 'milan', 'mailand': 'milan',
  'mediolan': 'milan', 'napoles': 'naples', 'neapel': 'naples', 'napels': 'naples', 'neapol': 'naples',
  'venecia': 'venice', 'veneza': 'venice', 'venise': 'venice', 'venedig': 'venice', 'venetie': 'venice', 'wenecja': 'venice',
  'florenz': 'florence', 'firenca': 'florence', 'florenca': 'florence', 'rom': 'rome', 'rzym': 'rome',
  'hamburgo': 'hamburg', 'hambourg': 'hamburg', 'francfort': 'frankfurt am main', 'frankfurt del meno': 'frankfurt am main',
  'lisbonne': 'lisbon', 'lissabon': 'lisbon', 'lisbona': 'lisbon', 'lizbona': 'lisbon', 'anvers': 'antwerp',
  'amberes': 'antwerp', 'anversa': 'antwerp', 'la haya': 'the hague', 'la haye': 'the hague', 'l aia': 'the hague',
  'marsella': 'marseille', 'marselha': 'marseille', 'burdeos': 'bordeaux', 'estrasburgo': 'strasbourg', 'niza': 'nice',
  'gotemburgo': 'gothenburg', 'cracovia': 'krakow', 'cracovie': 'krakow', 'krakau': 'krakow', 'bucarest': 'bucharest',
  'bukarest': 'bucharest', 'belgrado': 'belgrade', 'singapur': 'singapore', 'singapura': 'singapore',
  'sidney': 'sydney', 'reikiavik': 'reykjavik', 'nueva delhi': 'new delhi', 'yakarta': 'jakarta', 'hanoi': 'hanoi',
  'kioto': 'kyoto', 'san petersburgo': 'saint petersburg', 'sao petersburgo': 'saint petersburg',
  'jerusalen': 'jerusalem', 'dubai': 'dubai', 'riad': 'riyadh', 'teheran': 'tehran', 'damasco': 'damascus',
  // names the city list keeps in another form (seen in real entries)
  'kochi': 'cochin', 'heraklion': 'irakleion', 'iraklion': 'irakleion', 'iraklio': 'irakleion', 'corinth': 'korinthos',
  'freiburg im breisgau': 'freiburg', 'tarrasa': 'terrassa', 'courtrai': 'kortrijk', 'cortrique': 'kortrijk',
  'luxemburgo': 'luxembourg', 'luxemburg': 'luxembourg',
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

// --- country / state words -------------------------------------------------

// Fuzzy only for longer names: "Untied States", "flordia", "arizon".
// Names are grouped by length once per map so a word is only compared with
// names it could be within `max` edits of; ties go to the earlier name, as before.
const byLength = new WeakMap();
function lengthGroups(map) {
  let groups = byLength.get(map);
  if (!groups) {
    groups = new Map();
    let i = 0;
    for (const [key, val] of map) {
      const pos = i++;
      if (key.length < 5) continue;
      let g = groups.get(key.length);
      if (!g) groups.set(key.length, (g = []));
      g.push({ key, val, pos });
    }
    byLength.set(map, groups);
  }
  return groups;
}
function fuzzy(map, k) {
  if (k.length < 6) return null;
  const max = k.length >= 7 ? 2 : 1;
  const groups = lengthGroups(map);
  let best = null;
  let bestD = max + 1;
  let bestPos = Infinity;
  for (let len = k.length - max; len <= k.length + max; len++) {
    for (const e of groups.get(len) ?? []) {
      const d = levenshtein(e.key, k, max);
      if (d < bestD || (d === bestD && d <= max && e.pos < bestPos)) { best = e.val; bestD = d; bestPos = e.pos; }
    }
  }
  return best;
}
const fuzzyCache = new Map();
const cachedFuzzy = (kind, map, k) => {
  const ck = kind + k;
  if (!fuzzyCache.has(ck)) {
    if (fuzzyCache.size > 50_000) fuzzyCache.clear();
    fuzzyCache.set(ck, fuzzy(map, k));
  }
  return fuzzyCache.get(ck);
};

const countryRec = (name) => LOOKUP.get(normalizeName(name)) ?? null;
const regionOpt = (r, fuzzyHit = false) => ({ country: countryRec(r.country), region: r, fuzzy: fuzzyHit });

// Every meaning a word can have as a country or state. "Georgia" -> [the
// country, the US state]; "CA" -> [California, Canada]; "flordia" (loose) -> [Florida].
function qualOptions(text, loose = false) {
  const k = normalizeName(text);
  if (!k) return [];
  if (AMBIGUOUS.has(k)) {
    const opts = (AMBIG_REGIONS[k] ?? []).map((r) => regionOpt(r));
    if (AMBIG_COUNTRIES[k]) opts.push({ country: countryRec(AMBIG_COUNTRIES[k]), region: null, fuzzy: false });
    return opts;
  }
  const opts = [];
  const c = LOOKUP.get(k) ?? LOOKUP.get(squash(k));
  if (c) opts.push({ country: c, region: null, fuzzy: false });
  const r = REGION_LOOKUP.get(k) ?? REGION_LOOKUP.get(squash(k));
  if (r) opts.push(regionOpt(r));
  if (opts.length || !loose) return opts;
  const fc = cachedFuzzy('c', LOOKUP, k);
  if (fc) opts.push({ country: fc, region: null, fuzzy: true });
  const fr = cachedFuzzy('r', REGION_LOOKUP, k);
  if (fr) opts.push(regionOpt(fr, true));
  return opts;
}
const isQual = (text) => qualOptions(text).length > 0;

// --- city names ----------------------------------------------------------------

const CYRILLIC = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm',
  н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch',
  ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya', і: 'i', ї: 'yi', є: 'ye', ґ: 'g',
};
const translit = (s) => s.toLowerCase().replace(/[\u0400-\u04ff]/g, (ch) => CYRILLIC[ch] ?? ch);

const SUFFIX = / (charter township|township|twp|county|city|borough|boro|village|district|municipality|parish|town|si|shi|gu|gun)$/;
const PREFIX = /^(city of|ciudad de|ciudad del|ciudad|cidade de|cidade do|ville de|municipio de) /;

// Spellings to try for a city, most literal first. `core` are the ones worth
// a typo search; the rest are extra forms ("Apodaca" -> "Ciudad Apodaca").
const variantCache = new Map();
function cityVariants(text) {
  let v = variantCache.get(text);
  if (v) return v;
  const core = [];
  const add = (list, x) => { const k = cityKey(x); if (k && !list.includes(k)) list.push(k); };
  const base = cityKey(text);
  add(core, base);
  if (SUFFIX.test(base)) add(core, base.replace(SUFFIX, ''));
  if (PREFIX.test(base)) add(core, base.replace(PREFIX, ''));
  if (/^port /.test(base)) add(core, base.replace(/^port /, 'puerto '));
  if (/[\u0400-\u04ff]/.test(text)) add(core, translit(text));
  const all = [...core];
  for (const k of core) { add(all, `ciudad ${k}`); add(all, `${k} city`); }
  v = { core, all };
  if (variantCache.size > 50_000) variantCache.clear();
  variantCache.set(text, v);
  return v;
}
const cityExists = (text) => cityVariants(text).all.some((k) => hasKey(k));

// Find the city, exact spellings first, then typos / cut-off names / alias typos.
function resolveCity(text, cc, admin) {
  const { core, all } = cityVariants(text);
  if (!core.length) return { key: '', hits: [], exact: false }; // only symbols, e.g. "🇩🇰" or "—"
  for (const k of all) {
    const hits = lookupCity(k, { cc, admin, exact: true });
    if (hits.length) return { key: k, hits, exact: true };
  }
  for (const k of core) {
    let hits = lookupCity(k, { cc, admin });
    // A cut-off name can also be the start of an alias ("palmade" -> "palma de
    // mallorca" -> Palma): keep whichever city is bigger.
    let key = k;
    const sq = k.replace(/ /g, '');
    if (sq.length >= 7) {
      for (const target of aliasPrefixTargets(sq)) {
        const h = lookupCity(target, { cc, admin, exact: true });
        if (h.length && (!hits.length || h[0].pop > hits[0].pop)) { hits = h; key = target; }
      }
    }
    if (hits.length) return { key, hits, exact: false };
  }
  const k = core[0];
  if (k.length >= 6) {
    for (const alias of Object.keys(CITY_ALIASES)) {
      if (alias.length >= 6 && levenshtein(alias, k, 1) <= 1) {
        const target = CITY_ALIASES[alias];
        const h = lookupCity(target, { cc, admin, exact: true });
        if (h.length) return { key: target, hits: h, exact: false };
      }
    }
  }
  // Screenshot-reader mix-ups in Spotify's clue, tried only inside a known
  // country and only as exact names: a capital I read as "l" ("lasi" -> Iasi,
  // "lligan" -> Iligan), "ü" read as "ii" ("miilheim"), and in short names an
  // "ó" read as "é" or "d" ("leen", "ledn" -> Leon).
  if (cc) {
    for (const v of ocrVariants(k)) {
      const h = lookupCity(v, { cc, admin, exact: true });
      if (h.length) return { key: v, hits: h, exact: false };
    }
  }
  return { key: k, hits: [], exact: false };
}

const ALIAS_SQUASHED = Object.entries(CITY_ALIASES).map(([alias, target]) => [alias.replace(/ /g, ''), target]);
function aliasPrefixTargets(sq) {
  const out = new Set();
  for (const [alias, target] of ALIAS_SQUASHED) if (alias.length > sq.length && alias.startsWith(sq)) out.add(target);
  return out;
}

function ocrVariants(k) {
  const out = new Set();
  if (/^l[^aeiouy ]|^la/.test(k)) out.add(`i${k.slice(1)}`);
  if (k.includes('ii')) out.add(k.replace(/ii/g, 'u'));
  if (k.length <= 5) {
    for (let i = 1; i < k.length; i++) {
      if (k[i] === 'e' || k[i] === 'd') out.add(k.slice(0, i) + 'o' + k.slice(i + 1));
    }
  }
  out.delete(k);
  return [...out];
}

// --- cleaning ------------------------------------------------------------------

const CONTINENTS_NOISE = /\s*\b(north america|south america|central america|latin america|europe|asia|oceania|earth|the world)\s*$/i;
const LEAD_NOISE = /^\s*(near|nearby|around|outside of|outside|just outside of|just outside|close to|suburbs? of|greater|metro)\s+/i;
const TAIL_NOISE = /\s+(area|metro area|metro|metroplex|suburbs?|region|surroundings)\s*$/i;

function preclean(raw) {
  return String(raw ?? '')
    .replace(/\(.*?\)|\[.*?\]/g, ' ') // "(maybe somewhere else)"
    .replace(/[?¿!]/g, ' ')
    .split(/\s+or\s+/i)[0] // "Lafayette, US or Houston, US"
    .replace(/(\p{L}{3,})\.(?=\s*\p{L})/gu, '$1,') // "Ceiba.Puerto Rico", "Doha. Qatar" (keeps "St. Louis", "D.C.")
    .replace(/\.+\s*$/, '');
}

function cleanPart(part) {
  let p = part.trim().replace(LEAD_NOISE, '').replace(TAIL_NOISE, '');
  if (!/south africa$/i.test(p)) p = p.replace(CONTINENTS_NOISE, '');
  return p.trim();
}

// Take country / state words off the end (and then the start) of a run of words:
// "tampa florida united states" -> city "tampa", quals ["united states", "florida"];
// "Bangladesh dhaka" -> city "dhaka", quals ["Bangladesh"].
// Longest country/state names, in words: "United States of America",
// "Democratic Republic of the Congo".
const QUAL_WORDS = [5, 4, 3, 2, 1];

function splitWords(text, loose, stopAtCity = true) {
  let words = text.split(/\s+/).filter(Boolean);
  const quals = [];
  const take = (fromEnd) => {
    for (const n of QUAL_WORDS) {
      if (words.length <= n) continue;
      const piece = fromEnd ? words.slice(-n).join(' ') : words.slice(0, n).join(' ');
      if (qualOptions(piece, loose && piece.length >= 4).length) {
        quals.push(piece);
        words = fromEnd ? words.slice(0, -n) : words.slice(n);
        return true;
      }
    }
    return false;
  };
  const done = () => stopAtCity && cityExists(words.join(' '));
  while (words.length > 1 && !done() && take(true));
  if (words.length > 1 && !done()) take(false);
  // What's left is itself a country/state ("Connecticut usa", "United States oklahoma").
  const rest = words.join(' ');
  if (rest && quals.length && !(stopAtCity && cityExists(rest)) && qualOptions(rest, loose && rest.length >= 4).length) {
    quals.push(rest);
    words = [];
  } else if (!stopAtCity && words.length === 1 && qualOptions(rest, loose && rest.length >= 4).length) {
    quals.push(rest);
    words = [];
  }
  return { city: words.join(' '), quals };
}

// "San Antonio Texas" is a village in Mexico, but far more likely San Antonio in
// Texas: when splitting off a state/country gives a bigger city, use the split.
function betterSplit(part) {
  const words = part.split(/\s+/).filter(Boolean);
  const whole = resolveCity(part, null, null).hits[0]?.pop ?? 0;
  for (const n of QUAL_WORDS) {
    if (words.length <= n) continue;
    const tail = words.slice(-n).join(' ');
    const city = words.slice(0, -n).join(' ');
    for (const o of qualOptions(tail)) {
      const cc = o.country ? CODE_OF.get(o.country.country) : null;
      const hit = resolveCity(city, cc, o.region?.admin ?? null);
      if (hit.exact && (hit.hits[0]?.pop ?? 0) > whole) return { city, quals: [tail] };
    }
  }
  return null;
}

// --- parsing -------------------------------------------------------------------

const NO_PLACE = Object.freeze({
  city: '', region: null, country: null, continent: null, countryGiven: false, points: [],
  cityName: null, exact: false, ambiguous: false, countries: [],
});

// "Austin, TX" / "Austin, Texas, USA" / "Austin TX" / "Aachen, Germany" / "Seoul, South"
//   -> { city, region, country, continent, countryGiven, points: [{lat, lon}] }
// `cityFirst`: the text comes from Spotify's "close to <City, Country>", so the
// first part is always a city ("Washington, United States" is D.C., not the state).
// Cached by the text itself (no key building: this runs for every pair compared).
const placeCache = [new Map(), new Map()]; // [as typed, Spotify's city-first clue]
export function parsePlace(place, { cityFirst = false } = {}) {
  const text = typeof place === 'string' ? place : String(place ?? '');
  const cache = placeCache[cityFirst ? 1 : 0];
  let hit = cache.get(text);
  if (!hit) {
    if (cache.size > 50_000) cache.clear();
    hit = Object.freeze(safeParse(text, cityFirst));
    cache.set(text, hit);
  }
  return hit;
}

// Every page reads everyone's places, so one odd entry must never take the
// server down: an unreadable place counts as "no place given".
function safeParse(text, cityFirst) {
  try {
    return parsePlaceUncached(text, cityFirst);
  } catch (err) {
    console.error(`Could not read place ${JSON.stringify(text.slice(0, 80))}:`, err);
    return parsePlaceUncached('', cityFirst);
  }
}

function bigCityIn(text, opts) {
  // "Singapore", "New York", "Panama", "Luxembourg": a country/state name that
  // is also a big city in that same country.
  const r = resolveCity(text, null, null);
  if (!r.exact) return false;
  return r.hits.some((h) => h.pop >= 50_000 && opts.some((o) => CODE_OF.get(o.country?.country) === h.cc
    && (!o.region?.admin || o.region.admin === h.admin || h.pop >= 1_000_000)));
}

function parsePlaceUncached(raw, cityFirst) {
  const parts = preclean(raw).split(/[,;/|]/).map(cleanPart).filter(Boolean);
  if (!parts.length) return NO_PLACE;

  // Find the city part; everything else becomes country / state words.
  let cityText = '';
  let fallbackCity = ''; // a state/country name that is also a (small) city: "Victoria, Seychelles"
  const quals = [];
  for (const part of parts) {
    if (cityText) {
      if (isQual(part) || qualOptions(part, true).length) quals.push(part);
      else quals.push(...splitWords(part, true, false).quals);
      continue;
    }
    if (cityFirst && part === parts[0] && cityExists(part)) { cityText = part; continue; }
    const opts = qualOptions(part);
    if (opts.length) {
      if (bigCityIn(part, opts)) { cityText = part; quals.push(part); continue; }
      if (!fallbackCity && cityExists(part)) fallbackCity = part;
      quals.push(part);
      continue;
    }
    if (cityExists(part)) {
      const alt = betterSplit(part);
      if (alt) { cityText = alt.city; quals.push(...alt.quals); } else cityText = part;
      continue;
    }
    const split = splitWords(part, false);
    if (split.quals.length && cityExists(split.city)) { cityText = split.city; quals.push(...split.quals); continue; }
    if (resolveCity(part, null, null).hits.length) { cityText = part; continue; } // "Andorrala Vella", "fortlaurdale"
    if (qualOptions(part, true).length) { quals.push(part); continue; } // "United stated"
    const loose = splitWords(part, true);
    cityText = loose.city;
    quals.push(...loose.quals);
  }
  // A state/country name is the city only if reading it as a place name clashes
  // with the other words: "Holland, Michigan", "Victoria, Seychelles",
  // "Washington, D.C." -- but "Virginia, USA" and plain "Florida" are states.
  if (!cityText && fallbackCity && quals.length > 1) {
    const others = quals.filter((q) => q !== fallbackCity).map((q) => qualOptions(q, true)).filter((o) => o.length);
    const fits = (o) => others.every((list) => list.some((o2) => o2.country === o.country
      && !(o2.region && o.region && o2.region !== o.region)));
    if (others.length && !qualOptions(fallbackCity).some(fits)) {
      cityText = fallbackCity;
      quals.splice(quals.indexOf(fallbackCity), 1);
    }
  }

  // Every combination of meanings for the country/state words, e.g.
  // "Columbus, Georgia": [country Georgia] or [US state Georgia].
  let combos = [{ country: null, region: null, fuzzy: false, used: 0, skippedRegion: false }];
  for (const q of quals) {
    let opts = qualOptions(q);
    if (!opts.length) opts = qualOptions(q, true);
    if (!opts.length) continue;
    const isRegion = opts.some((o) => o.region && !o.fuzzy);
    const next = [];
    for (const c of combos) {
      for (const o of opts) {
        if (c.country && o.country && c.country !== o.country) continue;
        if (c.region && o.region && c.region !== o.region) continue; // one state at a time
        next.push({
          country: c.country ?? o.country,
          region: c.region ?? o.region,
          fuzzy: c.fuzzy || o.fuzzy,
          used: c.used + 1,
          skippedRegion: c.skippedRegion,
        });
      }
      next.push({ ...c, skippedRegion: c.skippedRegion || isRegion }); // or ignore this word
    }
    combos = next.slice(0, 32);
  }

  // Pick the reading where the city actually exists (bigger city wins), using
  // as many of the written words as possible; exact words beat typo guesses.
  const scored = combos.map((c) => {
    const cc = c.country ? CODE_OF.get(c.country.country) : null;
    const found = cityText ? resolveCity(cityText, cc, c.region?.admin ?? null) : { key: '', hits: [], exact: false };
    return { ...c, found };
  });
  // Ignoring a state the person wrote is only fine for an exact city name: a
  // guessed spelling elsewhere ("Berlin heights, Ohio" -> Berwyn Heights, MD) isn't.
  const rank = (x) => [
    x.found.hits.length && (x.found.exact || !x.skippedRegion) ? 1 : 0,
    !x.region?.admin || !x.found.hits.length || x.found.hits[0].admin === x.region.admin ? 1 : 0, // the city is really in that state
    x.used,
    x.fuzzy ? 0 : 1,
    x.found.exact ? 1 : 0,
    x.found.hits[0]?.pop ?? 0,
  ];
  scored.sort((a, b) => {
    const ra = rank(a);
    const rb = rank(b);
    for (let i = 0; i < ra.length; i++) if (ra[i] !== rb[i]) return rb[i] - ra[i];
    return 0;
  });
  let best = scored[0];
  // Written words beat a city-only reading: "Lyon, United States" stays in the US
  // (small town not in the list), but an unverified typo guess doesn't count.
  if (!best.used) {
    const stated = scored.filter((x) => x.used && !x.fuzzy && x.country);
    if (stated.length && stated.every((x) => x.country === stated[0].country)) best = stated[0];
  }
  // Two equally good readings in different countries ("Georgia" alone): don't guess.
  const tie = scored.find((x) => x !== best && x.country !== best.country && rank(x).every((v, i) => v === rank(best)[i]));
  if (tie && !best.found.hits.length) best = { ...best, country: null, region: null };

  const hits = best.found.hits;
  const top = hits[0]?.pop ?? 0;
  const likely = hits.filter((h) => h.pop >= top * 0.25).slice(0, 5);
  let country = best.country;
  let countryGiven = Boolean(country);
  if (!country && likely.length && likely.every((h) => h.cc === likely[0].cc)) {
    country = CC.get(likely[0].cc) ?? null;
    countryGiven = false;
  }
  return {
    city: cityText ? (best.found.hits.length ? best.found.key : cityKey(cityText)) : '',
    region: best.region?.region ?? null,
    country: country?.country ?? null,
    continent: country?.continent ?? null,
    countryGiven,
    points: likely.map((h) => ({ lat: h.lat, lon: h.lon })),
    cityName: hits[0]?.name ?? null, // how the city list spells it: "Minneapolis"
    exact: Boolean(best.found.exact), // false when we corrected a typo or cut-off name
    ambiguous: !country && new Set(likely.map((h) => h.cc)).size > 1, // "Richmond": several countries
    countries: [...new Set(likely.map((h) => CC.get(h.cc)?.country).filter(Boolean))], // where those cities are
  };
}

// The exact country / state a piece of text names, if any ("USA" -> "United
// States", "TX" -> "Texas"). Used to check whether input looks like Spotify's format.
export function exactCountry(text) {
  return qualOptions(text).find((o) => !o.region)?.country?.country ?? null;
}
export function exactRegion(text) {
  return qualOptions(text).find((o) => o.region)?.region.region ?? null;
}

// For the stats: { country, continent } or null.
export function locate(place) {
  const p = parsePlace(place);
  return p.country ? { country: p.country, continent: p.continent } : null;
}
