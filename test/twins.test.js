import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareProfiles, confidence, findCandidates, splitPlace } from '../server/twins.js';

// Two real twins: each one's clues describe the other.
const ana = {
  id: 'ana',
  self: { place: 'Copenhagen, Denmark', age: 29, starSign: 'Leo', joined: '2014-02', listens: 'Evening' },
  twin: {
    place: 'Aachen, Germany', age: 26, starSign: 'Scorpio', joined: '2023-07', listens: 'Afternoon',
    artists: ['Nice Guys', 'Brenk Sinatra'], genre: 'Neo-Psychedelic', topPercent: 2,
  },
};
const ben = {
  id: 'ben',
  self: { place: 'Aachen, Germany', age: 26, starSign: 'Scorpio' },
  twin: {
    place: 'Copenhagen, Denmark', age: 29, starSign: 'Leo', listens: 'Evening',
    artists: ['Brenk Sinatra', 'Nice Guys'], genre: 'Neo-Psychedelic', topPercent: 2,
  },
};

test('splits places', () => {
  assert.deepEqual(splitPlace('Aachen, Germany'), { city: 'aachen', country: 'Germany' });
  assert.deepEqual(splitPlace('Aachen'), { city: 'aachen', country: 'Germany' });
  assert.deepEqual(splitPlace('Somewhere'), { city: 'somewhere', country: '' });
});

// Regression: US states used to be read as countries, so "Round Rock, Texas"
// vs "Austin, TX" counted as a different country and hid real twins.
test('locations: states/regions are not mistaken for countries', () => {
  const placeStatus = (clue, self) => {
    const a = { id: 'a', self: { place: 'X', age: 30, starSign: 'Leo' }, twin: { place: clue } };
    const b = { id: 'b', self: { place: self, age: 26, starSign: 'Scorpio' }, twin: {} };
    return compareProfiles(a, b).checks.find((c) => c.field === 'place').status;
  };
  assert.equal(placeStatus('Austin, Texas', 'Austin, TX'), 'match');
  assert.equal(placeStatus('Austin, United States', 'Austin TX'), 'match');
  assert.equal(placeStatus('Austin, United States', 'Round Rock, TX'), 'match'); // suburb, 25 km
  assert.equal(placeStatus('Austin, United States', 'Georgetown, Texas'), 'close'); // ~40 km
  assert.equal(placeStatus('Round Rock, United States', 'Dallas, Texas'), 'close'); // same state, far
  assert.equal(placeStatus('New York, New York', 'New York City, NY'), 'match');
  assert.equal(placeStatus('Los Angeles, California', 'LA'), 'match');
  assert.equal(placeStatus('København, Denmark', 'Copenhagen, Denmark'), 'match');
  assert.equal(placeStatus('Manchester, England', 'London, UK'), 'close');
  assert.equal(placeStatus('Berlin, Germany', 'Berlin, DE'), 'match');
  assert.equal(placeStatus('Toronto, Ontario', 'Austin, TX'), 'mismatch');
  assert.equal(placeStatus('Perth, Australia', 'Seattle, WA'), 'mismatch'); // WA is ambiguous, Seattle is not
});

test('locations: messy real-world input is normalized', () => {
  const placeStatus = (clue, self) => {
    const a = { id: 'a', self: { place: 'X', age: 30, starSign: 'Leo' }, twin: { place: clue } };
    const b = { id: 'b', self: { place: self, age: 26, starSign: 'Scorpio' }, twin: {} };
    return compareProfiles(a, b).checks.find((c) => c.field === 'place').status;
  };
  // twin clues cut off by OCR line wrapping, or misread
  assert.equal(placeStatus('Seoul, South', 'Seoul, South Korea'), 'match');
  assert.equal(placeStatus('Copenhagen,', 'Frederiksberg, Denmark'), 'match');
  assert.equal(placeStatus('Santandeyr, Spain', 'Santander'), 'match');
  assert.equal(placeStatus('Giloucestey, England', 'Gloucester, UK'), 'match');
  // how people type their own place
  assert.equal(placeStatus('Minneapolis, United States', 'Mineapolis'), 'match');
  assert.equal(placeStatus('San Francisco, United States', 'San Francisco , Untied States'), 'match');
  assert.equal(placeStatus('Jacksonville, United States', 'Jacksonville flordia'), 'match');
  assert.equal(placeStatus('Rochester, United States', 'Rochester, Minnesota United States'), 'match');
  assert.equal(placeStatus('Washington, United States', 'Washington, D.C. United States'), 'match');
  assert.equal(placeStatus('St. Louis, United States', 'st louis, IL'), 'match');
  assert.equal(placeStatus('Tulsa, United States', 'Tulsa U.S.A'), 'match');
  assert.equal(placeStatus('Giza, Egypt', 'Guiza, Egipto'), 'match');
  assert.equal(placeStatus('Colombo, Sri Lanka', 'Colombo, SriLanka'), 'match');
  assert.equal(placeStatus('Nuremberg, Germany', 'Nürnberg'), 'match');
  assert.equal(placeStatus('New York, United States', 'Brooklyn'), 'match');
  assert.equal(placeStatus('Austin, United States', 'Virginia, USA'), 'close'); // state only
  assert.equal(placeStatus('Reykjavik, Iceland', 'United States'), 'mismatch'); // country only
  assert.equal(placeStatus('Atlanta, United States', 'Atlanta, Georgia'), 'match'); // state, not the country
  assert.equal(placeStatus('Tbilisi, Georgia', 'Batumi, Georgia'), 'close'); // the country
});

test('OCR: wrapped place names are joined', async () => {
  const { parseProfile } = await import('../public/js/parse.js');
  assert.equal(parseProfile('Your audio twin is close to\nSeoul, South\nKorea\nAge Star sign\n26 Scorpio').place, 'Seoul, South Korea');
  assert.equal(parseProfile('Your audio twin is close to\nCopenhagen,\nDenmark\nAge Star sign').place, 'Copenhagen, Denmark');
});

test('real twins score very high and symmetric', () => {
  const ab = compareProfiles(ana, ben);
  const ba = compareProfiles(ben, ana);
  assert.equal(ab.bits, ba.bits);
  assert.ok(ab.bits > 40, `bits ${ab.bits}`);
  assert.ok(confidence(ab.bits, 100000) > 0.98);
  assert.ok(ab.checks.every((c) => c.status === 'match'));
});

test('a lookalike in the same city with the wrong star sign loses', () => {
  const fake = { id: 'fake', self: { place: 'Aachen, Germany', age: 26, starSign: 'Leo' }, twin: { place: 'Berlin, Germany', age: 40, starSign: 'Aries' } };
  const [best, second] = findCandidates(ana, [ana, ben, fake]);
  assert.equal(best.profile.id, 'ben');
  assert.ok(!second || second.bits < best.bits - 20);
});

test('one-sided clue match still finds the twin', () => {
  const lazyBen = { id: 'lazy', self: { place: 'Aachen, Germany', age: 26, starSign: 'Scorpio' }, twin: { place: 'Odense, Denmark', age: 29, starSign: 'Leo' } };
  const [best] = findCandidates(ana, [ana, lazyBen]);
  assert.equal(best.profile.id, 'lazy');
  assert.ok(best.bits >= 18);
});

test('contradictions push confidence down', () => {
  const wrong = { id: 'w', self: { place: 'Paris, France', age: 50, starSign: 'Pisces' }, twin: { place: 'Rome, Italy', age: 20, starSign: 'Virgo' } };
  assert.equal(findCandidates(ana, [ana, wrong]).length, 0);
});
