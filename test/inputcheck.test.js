import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkProfile } from '../server/inputcheck.js';

const full = { joined: '2020-01', listens: 'Night' };
const clues = { age: 25, starSign: 'Leo', joined: '2019-03', listens: 'Night', genre: 'Pop', artists: ['Adele', 'Drake'] };
const own = (place) => checkProfile({ self: { place, ...full }, twin: { place: 'Aachen, Germany', ...clues } }).find((w) => w.field === 'self.place');
const twin = (place) => checkProfile({ self: { place: 'Austin, United States', ...full }, twin: { ...clues, place } }).find((w) => w.field === 'twin.place');

test('input check: own place', () => {
  // fine as it is
  assert.equal(own('Austin, United States'), undefined);
  assert.equal(own('Austin, TX, USA'), undefined);
  assert.equal(own('Leeds, England, United Kingdom'), undefined);
  // no city at all
  assert.equal(own('United States').level, 'warn');
  assert.equal(own('Vermont usa').level, 'warn');
  assert.deepEqual(own('United States').suggestions, []);
  // several places
  const many = own('Lafayette, United States or Houston, United States?');
  assert.equal(many.level, 'warn');
  assert.deepEqual(many.suggestions, ['Lafayette, United States']);
  // a typo we corrected
  assert.equal(own('Mineapolis').level, 'warn');
  assert.deepEqual(own('Mineapolis').suggestions, ['Minneapolis, United States']);
  // a name in several countries: one suggestion per country
  const richmond = own('Richmond');
  assert.equal(richmond.level, 'warn');
  assert.ok(richmond.suggestions.includes('Richmond, United States') && richmond.suggestions.includes('Richmond, Canada'));
  // missing country: a tip with the Spotify format
  assert.equal(own('Chicago').level, 'tip');
  assert.deepEqual(own('Chicago').suggestions, ['Chicago, United States']);
  assert.deepEqual(own('Orlando, Florida').suggestions, ['Orlando, Florida, United States']);
  assert.deepEqual(own('houston, texas').suggestions, ['Houston, Texas, United States']);
  // understood, but not written like Spotify
  assert.deepEqual(own('Augusta United States').suggestions, ['Augusta, United States']);
  assert.deepEqual(own('Austria, Vienna').suggestions, ['Vienna, Austria']);
  // a longer official name is not a typo: keep the person's spelling
  assert.equal(own('Almere, Netherlands'), undefined);
});

test('input check: twin place from Wrapped', () => {
  assert.equal(twin('Aachen, Germany'), undefined);
  assert.equal(twin('London, England'), undefined); // that's how Spotify writes it
  assert.equal(twin('Seoul, South').level, 'tip'); // cut off by the screenshot reader
  assert.deepEqual(twin('Seoul, South').suggestions, ['Seoul, South Korea']);
  assert.deepEqual(twin('Copenhagen,').suggestions, ['Copenhagen, Denmark']);
  assert.deepEqual(twin('Tokyo Japan').suggestions, ['Tokyo, Japan']);
  assert.equal(twin('Aarhus, Denmark').level, 'tip'); // spelling differs from our list: just say what we matched
  assert.deepEqual(twin('Aarhus, Denmark').suggestions, []);
  assert.equal(twin('Slovenia').level, 'warn');
  assert.ok(twin('San José,').suggestions.includes('San José, Costa Rica'));
});

test('input check: artists and missing clues', () => {
  const check = (artists, self = full, extra = {}) => checkProfile({ self: { place: 'Austin, United States', ...self }, twin: { ...clues, place: 'Aachen, Germany', artists, ...extra } });
  const bar = check(['| Prevail', 'Bring Me The Horizon']).find((w) => w.field === 'twin.artists');
  assert.equal(bar.level, 'warn');
  assert.deepEqual(bar.suggestions, ['I Prevail']);
  assert.equal(check(['V', 'Jungkook']).find((w) => w.field === 'twin.artists'), undefined); // "V" is a real artist
  assert.equal(check(['(K)NoW_NAME', 'Aimer']).find((w) => w.field === 'twin.artists'), undefined);
  assert.equal(check(['Adele']).find((w) => w.field === 'twin.artists').level, 'tip');
  assert.equal(check(['Adele', 'adele']).find((w) => w.field === 'twin.artists').level, 'warn');
  // nothing to say about a complete, clean profile
  assert.deepEqual(check(['Adele', 'Drake']), []);
  // missing details are tips
  const missing = check(['Adele', 'Drake'], {}, { age: undefined, genre: undefined });
  assert.deepEqual(missing.map((w) => [w.field, w.level]), [['self', 'tip'], ['twin', 'tip']]);
  assert.match(missing[0].message, /when you joined Spotify and when you usually listen/);
  assert.match(missing[1].message, /their age and the shared genre/);
});
