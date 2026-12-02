import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeName, normalizeTitle, primaryArtist } from '../server/normalize.js';
import { compare, prepare, findMatches } from '../server/matching.js';

test('normalizes names', () => {
  assert.equal(normalizeName('  Beyoncé '), 'beyonce');
  assert.equal(normalizeName('The Weeknd'), 'weeknd');
  assert.equal(normalizeName('Simon & Garfunkel'), 'simon and garfunkel');
  assert.equal(normalizeName('BTS (방탄소년단)'), 'bts 방탄소년단');
});

test('normalizes track titles', () => {
  assert.equal(normalizeTitle('Espresso (feat. Someone)'), 'espresso');
  assert.equal(normalizeTitle('Heroes - 2017 Remaster'), 'heroes');
  assert.equal(normalizeTitle('Song [Live Version]'), 'song');
  assert.equal(primaryArtist('Artist A, Artist B'), 'artist a');
});

const base = {
  artists: ['Sabrina Carpenter', 'Chappell Roan', 'Charli xcx', 'Taylor Swift', 'Olivia Rodrigo'],
  tracks: [{ title: 'Espresso', artist: 'Sabrina Carpenter' }, { title: 'Good Luck, Babe!', artist: 'Chappell Roan' }],
  genres: ['pop'],
  minutes: 40000,
};

test('identical profiles score 100', () => {
  const r = compare(prepare(base), prepare(base));
  assert.equal(r.score, 100);
  assert.equal(r.label, 'Audio Twin');
  assert.equal(r.shared.artists.length, 5);
});

test('disjoint profiles score low', () => {
  const other = { artists: ['Metallica', 'Slayer', 'Megadeth'], tracks: [], genres: ['metal'], minutes: 2000 };
  const r = compare(prepare(base), prepare(other));
  assert.equal(r.score, 0);
});

test('rank matters: sharing #1 beats sharing #5', () => {
  const top = compare(prepare(base), prepare({ artists: ['Sabrina Carpenter', 'X', 'Y'] }));
  const bottom = compare(prepare(base), prepare({ artists: ['Olivia Rodrigo', 'X', 'Y'] }));
  assert.ok(top.score > bottom.score);
});

test('tracks need the same artist when both are given', () => {
  const a = prepare({ tracks: [{ title: 'Home', artist: 'Artist One' }] });
  const b = prepare({ tracks: [{ title: 'Home', artist: 'Artist Two' }] });
  const c = prepare({ tracks: [{ title: 'Home', artist: '' }] });
  assert.equal(compare(a, b).shared.tracks.length, 0);
  assert.equal(compare(a, c).shared.tracks.length, 1);
});

test('findMatches ranks and excludes self', () => {
  const me = { id: 'me', ...base };
  const others = [
    me,
    { id: 'close', ...base, minutes: 39000 },
    { id: 'some', artists: ['Taylor Swift', 'Noah Kahan'], tracks: [], genres: ['pop'] },
    { id: 'none', artists: ['Metallica'], tracks: [], genres: ['metal'] },
  ];
  const m = findMatches(me, others);
  assert.deepEqual(m.map((x) => x.profile.id), ['close', 'some']);
});
