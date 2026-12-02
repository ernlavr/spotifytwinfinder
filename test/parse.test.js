import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseScreens, parseProfile, parseConnection, parseSong, detectScreen } from '../public/js/parse.js';

// Real Tesseract output from Wrapped 2026 audio twin screenshots.
const read = (name) => fs.readFileSync(new URL(`./fixtures/${name}.txt`, import.meta.url), 'utf8');
const fixture = (n) => read(`ocr-${n}`);

test('detects screen types', () => {
  assert.equal(detectScreen(fixture('profile')), 'profile');
  assert.equal(detectScreen(fixture('connection')), 'connection');
  assert.equal(detectScreen(fixture('song')), 'song');
  assert.equal(detectScreen('just some random text'), null);
});

test('parses the real screenshots', () => {
  const clues = parseScreens([fixture('song'), fixture('connection'), fixture('profile')]);
  assert.deepEqual(clues.found.sort(), ['connection', 'profile', 'song']);
  assert.equal(clues.place, 'Aachen, Germany');
  assert.equal(clues.age, 26);
  assert.equal(clues.starSign, 'Scorpio');
  assert.equal(clues.listens, 'Afternoon');
  assert.equal(clues.joined, '2023-07');
  assert.deepEqual(clues.artists, ['Nice Guys', 'Brenk Sinatra']);
  assert.equal(clues.topPercent, 2);
  assert.equal(clues.genre, 'Neo-Psychedelic');
  assert.deepEqual(clues.song, { title: 'Make Way For The Sun', artist: 'O & The Mo', plays: 33 });
});

test('parses the in-browser OCR output too (grayscale canvas)', () => {
  const clues = parseScreens(['song', 'connection', 'profile'].map((n) => read(`browser-ocr-${n}`)));
  assert.equal(clues.place, 'Aachen, Germany');
  assert.equal(clues.starSign, 'Scorpio');
  assert.deepEqual(clues.artists, ['Nice Guys', 'Brenk Sinatra']);
  assert.deepEqual(clues.song, { title: 'Make Way For The Sun', artist: 'O & The Mo', plays: 33 });
});

test('tolerates OCR noise', () => {
  const p = parseProfile('Your audio twin is close to\nSão Paulo, Brazil\nAge Star sign\n31 Sagitarius\nUsually listens Joined Spotify\nLate night March 2015');
  assert.deepEqual(p, { place: 'São Paulo, Brazil', age: 31, starSign: 'Sagittarius', joined: '2015-03', listens: 'Late night' });
  const c = parseConnection('You two hop from Björk\nto Sigur Rós without missing a beat. You’re each in the top 0,5% of Spotify listeners. And you share Art Pop as a top genre.');
  assert.deepEqual(c, { artists: ['Björk', 'Sigur Rós'], topPercent: 0.5, genre: 'Art Pop' });
  const s = parseSong('From your twin’s library\nHello\nAdele\nThey’ve played it 120 times.');
  assert.deepEqual(s, { plays: 120, artist: 'Adele', title: 'Hello' });
});
