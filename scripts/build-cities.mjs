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
const out = new URL('../data/cities.tsv.gz', import.meta.url);
fs.writeFileSync(out, zlib.gzipSync(rows.join('\n') + '\n', { level: 9 }));
console.log(`${rows.length} cities -> ${fs.statSync(out).size} bytes`);
