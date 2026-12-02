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
  'usa': 'United States', 'us': 'United States', 'united states of america': 'United States', 'america': 'United States',
  'uk': 'United Kingdom', 'great britain': 'United Kingdom', 'britain': 'United Kingdom', 'england': 'United Kingdom',
  'scotland': 'United Kingdom', 'wales': 'United Kingdom', 'northern ireland': 'United Kingdom',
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

// "Aachen, Germany" -> { country: 'Germany', continent: 'Europe' }, or null.
export function locate(place) {
  const s = String(place ?? '');
  const i = s.lastIndexOf(',');
  if (i === -1) return null;
  return LOOKUP.get(normalizeName(s.slice(i + 1))) ?? null;
}
