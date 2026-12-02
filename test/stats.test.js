import { test } from 'node:test';
import assert from 'node:assert/strict';
import { locate } from '../server/geo.js';
import { computeStats } from '../server/app.js';
import { openDatabase } from '../server/db.js';

test('locates countries from "City, Country", including aliases', () => {
  assert.deepEqual(locate('Aachen, Germany'), { country: 'Germany', continent: 'Europe' });
  assert.deepEqual(locate('Aalborg, Danmark'), { country: 'Denmark', continent: 'Europe' });
  assert.deepEqual(locate('Austin, USA'), { country: 'United States', continent: 'North America' });
  assert.deepEqual(locate('São Paulo, Brasil'), { country: 'Brazil', continent: 'South America' });
  assert.deepEqual(locate('Austin, TX'), { country: 'United States', continent: 'North America' });
  assert.deepEqual(locate('Round Rock, Texas'), { country: 'United States', continent: 'North America' });
  assert.deepEqual(locate('Toronto, ON'), { country: 'Canada', continent: 'North America' });
  assert.deepEqual(locate('Leeds, England'), { country: 'United Kingdom', continent: 'Europe' });
  assert.deepEqual(locate('Aachen'), { country: 'Germany', continent: 'Europe' }); // from the city list
  assert.equal(locate('Somewhere, Atlantis'), null);
  assert.deepEqual(locate('Virginia, USA'), { country: 'United States', continent: 'North America' });
  assert.deepEqual(locate('Florida'), { country: 'United States', continent: 'North America' }); // not Florida, Cuba
  assert.deepEqual(locate('France'), { country: 'France', continent: 'Europe' }); // not Franca, Brazil
  assert.equal(locate('Georgia'), null); // the country or the US state: unknown
});

test('stats fold small countries into "Other" so nobody can be singled out', () => {
  const db = openDatabase(':memory:');
  const add = (id, place) => db.insertProfile({ id, editTokenHash: 'x', displayName: id, contact: '', self: { place, age: 30, starSign: 'Leo' }, twin: {} });
  ['a', 'b', 'c', 'd'].forEach((id) => add(id, 'Copenhagen, Denmark'));
  ['e', 'f', 'g'].forEach((id) => add(id, 'Berlin, Germany'));
  add('h', 'Reykjavik, Iceland'); // alone: must not be shown
  add('i', 'Tokyo, Japan'); // alone on its continent: must not be shown
  add('j', 'Nowhere');
  db.addRequest('a', 'e');
  db.addRequest('e', 'a');
  db.addRequest('b', 'f'); // one-sided, not a found pair

  const s = computeStats(db, 3);
  const loose = computeStats(db, 2);
  // continents are never suppressed; unrecognised places count as Unknown
  assert.deepEqual(loose.continents, [
    { name: 'Europe', count: 8 },
    { name: 'Asia', count: 1 },
    { name: 'Unknown', count: 1, other: true },
  ]);
  assert.ok(!JSON.stringify(loose.countries).includes('Iceland'), 'single-person country stays hidden');
  assert.equal(s.total, 10);
  assert.equal(s.twinsFound, 1);
  assert.deepEqual(s.countries, [
    { name: 'Denmark', count: 4 },
    { name: 'Germany', count: 3 },
    { name: 'Other countries', count: 3, other: true },
  ]);
  assert.ok(!JSON.stringify(s.countries).includes('Iceland'));
});
