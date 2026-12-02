// Country name -> canonical name + continent, for the public statistics.
// People type their own country ("Denmark", "Danmark", "DK", "USA"...), so a
// few common aliases map onto one canonical English name.

import { normalizeName } from './normalize.js';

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
  'russian federation': 'Russia', 'viet nam': 'Vietnam', 'macedonia': 'North Macedonia',
  // a few local spellings
  'danmark': 'Denmark', 'deutschland': 'Germany', 'sverige': 'Sweden', 'norge': 'Norway', 'suomi': 'Finland',
  'espana': 'Spain', 'italia': 'Italy', 'nederland': 'Netherlands', 'polska': 'Poland', 'osterreich': 'Austria',
  'schweiz': 'Switzerland', 'suisse': 'Switzerland', 'belgie': 'Belgium', 'belgique': 'Belgium', 'brasil': 'Brazil',
  'mexico': 'Mexico', 'island': 'Iceland', 'eesti': 'Estonia', 'latvija': 'Latvia', 'lietuva': 'Lithuania',
  // ISO-style codes people sometimes type
  'dk': 'Denmark', 'de': 'Germany', 'se': 'Sweden', 'no': 'Norway', 'fi': 'Finland', 'fr': 'France', 'es': 'Spain',
  'it': 'Italy', 'nl': 'Netherlands', 'pl': 'Poland', 'lv': 'Latvia', 'lt': 'Lithuania', 'ee': 'Estonia',
};

const LOOKUP = new Map();
for (const [continent, countries] of Object.entries(CONTINENTS)) {
  for (const name of countries) LOOKUP.set(normalizeName(name), { country: name, continent });
}
for (const [alias, name] of Object.entries(ALIASES)) {
  LOOKUP.set(normalizeName(alias), LOOKUP.get(normalizeName(name)));
}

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

const REGION_LOOKUP = new Map();
for (const [country, regions] of Object.entries(REGIONS)) {
  for (const [abbr, name] of Object.entries(regions)) {
    const value = { region: name, country };
    REGION_LOOKUP.set(normalizeName(name), value);
    if (!AMBIGUOUS.has(abbr.toLowerCase())) REGION_LOOKUP.set(abbr.toLowerCase(), value);
  }
}
REGION_LOOKUP.set('washington dc', REGION_LOOKUP.get('district of columbia'));

// Common city nicknames / local spellings -> one key.
const CITY_ALIASES = {
  'nyc': 'new york', 'new york city': 'new york', 'ny': 'new york', 'manhattan': 'new york',
  'la': 'los angeles', 'l a': 'los angeles', 'sf': 'san francisco', 'san fran': 'san francisco',
  'dc': 'washington', 'washington dc': 'washington', 'philly': 'philadelphia', 'vegas': 'las vegas',
  'kobenhavn': 'copenhagen', 'munchen': 'munich', 'koln': 'cologne', 'wien': 'vienna', 'praha': 'prague',
  'roma': 'rome', 'milano': 'milan', 'napoli': 'naples', 'lisboa': 'lisbon', 'warszawa': 'warsaw',
  'krakow': 'krakow', 'bruxelles': 'brussels', 'brussel': 'brussels', 'den haag': 'the hague', 'hague': 'the hague',
  'goteborg': 'gothenburg', 'zurich': 'zurich', 'geneve': 'geneva', 'antwerpen': 'antwerp', 'firenze': 'florence',
  'sao paulo': 'sao paulo', 'mexico city': 'mexico city', 'cdmx': 'mexico city', 'bombay': 'mumbai',
};

export function cityKey(city) {
  const k = normalizeName(city);
  return CITY_ALIASES[k] ?? k;
}

const asCountry = (s) => {
  const k = normalizeName(s);
  return AMBIGUOUS.has(k) ? null : LOOKUP.get(k) ?? null;
};
const asRegion = (s) => REGION_LOOKUP.get(normalizeName(s)) ?? null;

// "Austin, TX" / "Austin, Texas, USA" / "Austin TX" / "Aachen, Germany"
//   -> { city, region, country, continent } (any of them may be null)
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
  let parts = String(place ?? '').split(',').map((p) => p.trim()).filter(Boolean);
  if (!parts.length) return { city: '', region: null, country: null, continent: null };

  // No comma: peel a trailing country or state off the words ("Austin TX", "Berlin Germany").
  if (parts.length === 1) {
    const words = parts[0].split(/\s+/);
    for (const n of [3, 2, 1]) {
      if (words.length <= n) continue;
      const tail = words.slice(-n).join(' ');
      if (asCountry(tail) || asRegion(tail)) {
        parts = [words.slice(0, -n).join(' '), tail];
        break;
      }
    }
  }

  let country = null;
  let region = null;
  for (const part of parts.slice(1).reverse()) {
    const c = asCountry(part);
    if (c && !country) { country = c; continue; }
    const r = asRegion(part);
    if (r && !region) region = r;
  }
  if (region && !country) country = LOOKUP.get(normalizeName(region.country));
  // A region that contradicts an explicit country is ignored.
  if (region && country && region.country !== country.country) region = null;

  return {
    city: cityKey(parts[0]),
    region: region?.region ?? null,
    country: country?.country ?? null,
    continent: country?.continent ?? null,
  };
}

// For the stats: { country, continent } or null.
export function locate(place) {
  const p = parsePlace(place);
  return p.country ? { country: p.country, continent: p.continent } : null;
}
