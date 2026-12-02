// Builds data/cities.tsv.gz from the all-the-cities package (GeoNames, CC BY 4.0).
// Run: npm run build:cities. The output is committed so the server needs no extra deps.
import fs from 'node:fs';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const cities = require('all-the-cities');
const clean = (s) => String(s ?? '').replace(/[\t\n\r]/g, ' ').trim();
const rows = cities.map((c) => [
  clean(c.name),
  clean(c.altName !== c.name ? c.altName : ''),
  c.country,
  clean(c.adminCode),
  c.population,
  c.loc.coordinates[1].toFixed(4),
  c.loc.coordinates[0].toFixed(4),
].join('\t'));
// Places people entered that all-the-cities lacks (coordinates from GeoNames;
// populations approximate). Columns: name, alternate name, country, admin1,
// population, lat, lon.
const EXTRA = [
  ['León de los Aldama', 'León', 'MX', '11', 1579803, '21.1218', '-101.6825'],
  ['Parañaque', 'Paranaque City', 'PH', '00', 689992, '14.4793', '121.0198'],
  ['Kajang', '', 'MY', '12', 342657, '2.9942', '101.7888'],
  ['Chiayi City', 'Chiayi', 'TW', '04', 266005, '23.4792', '120.4489'],
  ['Nagaon', 'Nowgong', 'IN', '03', 147496, '26.3500', '92.6667'],
  ['Laferrere', 'Gregorio de Laferrere', 'AR', '01', 175670, '-34.7505', '-58.5846'],
  ['Isidro Casanova', '', 'AR', '01', 135000, '-34.7000', '-58.5875'],
  ['Ramos Mejía', '', 'AR', '01', 98000, '-34.6403', '-58.5628'],
  ['Villa Ballester', '', 'AR', '01', 82000, '-34.5480', '-58.5530'],
  ['Christiansted', '', 'VI', '010', 2600, '17.7468', '-64.7056'],
  ['Basking Ridge', '', 'US', 'NJ', 3500, '40.7062', '-74.5493'],
];
rows.push(...EXTRA.map((r) => r.join('\t')));

const out = new URL('../data/cities.tsv.gz', import.meta.url);
fs.writeFileSync(out, zlib.gzipSync(rows.join('\n') + '\n', { level: 9 }));
console.log(`${rows.length} cities -> ${fs.statSync(out).size} bytes`);
