import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp, computeStats } from '../server/app.js';
import { openDatabase } from '../server/db.js';
import { buildTasteIndex, countPossibleMatches, similarPeople, tasteMatch } from '../server/taste.js';

const person = (id, artists, genre) => ({ id, twin: { artists, genre } });

test('taste match: both artists, or one artist and the same genre; typos count', () => {
  const a = person('a', ['HUNTR/X', 'Nice Guys'], 'Indie Pop');
  assert.equal(tasteMatch(a, person('b', ['Huntrx', 'Someone Else'], 'indie-pop')), true); // one + genre
  assert.equal(tasteMatch(a, person('c', ['Nice Guys', 'Huntrix'], 'Metal')), true); // both (one is a typo)
  assert.equal(tasteMatch(a, person('d', ['Nice Guys', 'Other'], 'Metal')), false); // one, different genre
  assert.equal(tasteMatch(a, person('e', [], 'Indie Pop')), false); // genre alone isn't enough

  const idx = buildTasteIndex([a, person('b', ['Huntrx', 'X'], 'Indie Pop'), person('c', ['Nice Guys', 'Huntrix'], 'Metal'), person('d', ['Nice Guys', 'Other'], 'Metal')]);
  const found = similarPeople(idx, a).map((s) => [s.profile.id, s.artists]);
  assert.deepEqual(found, [['c', ['HUNTR/X', 'Nice Guys']], ['b', ['HUNTR/X']]]); // best first, in a's own spelling
});

test('possible matches leave out confirmed twins', () => {
  const people = [person('a', ['A1', 'A2'], 'Pop'), person('b', ['A1', 'A2'], 'Pop'), person('c', ['Z1', 'Z2'], 'Pop')];
  const idx = buildTasteIndex(people);
  assert.equal(countPossibleMatches(idx), 2);
  assert.equal(countPossibleMatches(idx, new Set(['a|b', 'b|a'])), 0); // their only match is each other, their twin
});

test('music friends: opt-in, no early twin reveal, contacts only after both connect, own counter', async () => {
  const db = openDatabase(':memory:');
  const app = createApp(db, {});
  const srv = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
  const base = `http://127.0.0.1:${srv.address().port}`;
  const call = async (path, { method = 'GET', body, token } = {}) => {
    const res = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) }, body: body && JSON.stringify(body) });
    return { status: res.status, data: res.status === 204 ? null : await res.json() };
  };
  const make = async (name, self, twin) => {
    const r = await call('/api/profiles', { method: 'POST', body: { displayName: name, contact: `@${name.toLowerCase()}`, self, twin } });
    assert.equal(r.status, 201, JSON.stringify(r.data));
    return { id: r.data.profile.id, token: r.data.editToken };
  };
  const far = { age: 60, starSign: 'Aries', joined: '2010-01', listens: 'Morning' };
  try {
    const ana = await make('Ana', { place: 'Copenhagen, Denmark', age: 29, starSign: 'Leo' },
      { place: 'Aachen, Germany', age: 26, starSign: 'Scorpio', artists: ['Nice Guys', 'Brenk Sinatra'], genre: 'Neo-Psychedelic' });
    const ben = await make('Ben', { place: 'Aachen, Germany', age: 26, starSign: 'Scorpio' }, // Ana's twin
      { place: 'Copenhagen, Denmark', age: 29, starSign: 'Leo', artists: ['Brenk Sinatra', 'Nice Guys'], genre: 'Neo-Psychedelic' });
    const dee = await make('Dee', { place: 'Lisbon, Portugal', ...far }, { place: 'Oslo, Norway', ...far, artists: ['Nice Guys', 'Tame Impala'], genre: 'Neo-Psychedelic' });
    const eve = await make('Eve', { place: 'Lima, Peru', ...far }, { place: 'Quito, Ecuador', ...far, artists: ['Brenk Sinatra', 'Nice Guys'], genre: 'Rock' });
    const fay = await make('Fay', { place: 'Tokyo, Japan', ...far }, { place: 'Seoul, South Korea', ...far, artists: ['Nice Guys', 'Adele'], genre: 'Pop' });
    const tasteOf = async (who) => (await call(`/api/profiles/${who.id}/matches`, { token: who.token })).data.taste;
    const open = (who, on = true) => call(`/api/profiles/${who.id}/taste`, { method: 'PUT', token: who.token, body: { open: on } });
    const connect = (who, to) => call(`/api/profiles/${who.id}/friends`, { method: 'POST', token: who.token, body: { to: to.id } });

    let stats = (await call('/api/stats')).data;
    assert.deepEqual(stats.musicFriends, { open: 0, connected: 0 });

    assert.deepEqual(await tasteOf(ana), { open: false, hasTaste: true, available: 0 });
    for (const p of [ben, dee, eve, fay]) assert.equal((await open(p)).status, 200);
    assert.equal((await tasteOf(ana)).available, 2, 'Dee and Eve; Ben is a twin candidate, Fay no match');
    assert.equal(JSON.stringify(await tasteOf(ana)).includes('Dee'), false, 'no names before opting in');
    assert.equal((await connect(ana, dee)).status, 400, 'must opt in first');

    await open(ana);
    let t = await tasteOf(ana);
    assert.deepEqual(t.people.map((p) => p.displayName).sort(), ['Dee', 'Eve']);
    assert.ok(t.people.every((p) => p.contact === null));
    assert.deepEqual(t.people.find((p) => p.displayName === 'Eve').artists, ['Nice Guys', 'Brenk Sinatra']);
    assert.equal((await connect(ana, fay)).status, 400, 'taste does not match');
    assert.equal((await connect(ana, ben)).status, 400, 'a possible twin can’t be reached this way'); // would reveal names early

    assert.equal((await connect(ana, dee)).data.connected, false);
    const deeSees = (await tasteOf(dee)).people.find((p) => p.displayName === 'Ana');
    assert.equal(deeSees.theyAsked, true);
    assert.equal(deeSees.contact, null);
    assert.equal((await connect(dee, ana)).data.connected, true);
    t = await tasteOf(ana);
    assert.equal(t.people.find((p) => p.displayName === 'Dee').contact, '@dee');

    // Separate counter: the twin counter doesn't move.
    stats = computeStats(db); // the endpoint caches for a minute
    assert.deepEqual(stats.musicFriends, { open: 5, connected: 1 });
    assert.equal(stats.twinsFound, 0);
    await open(ana, false);
    assert.equal((await tasteOf(dee)).people.some((p) => p.displayName === 'Ana'), false, 'hidden after turning off');
    assert.equal((await connect(dee, ana)).status, 404);
    assert.deepEqual(computeStats(db).musicFriends, { open: 4, connected: 0 });
  } finally {
    srv.close();
  }
});

test('potential matches: likely twin pairs that have not both confirmed', async () => {
  const { countPotentialPairs } = await import('../server/potential.js');
  const twin = (id, self, clue, artists) => ({ id, self, twin: { ...clue, artists, genre: 'Pop' } });
  const a = { place: 'Aachen, Germany', age: 26, starSign: 'Scorpio', joined: '2023-07', listens: 'Afternoon' };
  const b = { place: 'Copenhagen, Denmark', age: 29, starSign: 'Leo', joined: '2019-03', listens: 'Evening' };
  const people = [
    twin('ana', b, a, ['Nice Guys', 'Brenk Sinatra']),
    twin('ben', a, b, ['Brenk Sinatra', 'Nice Guys']),
    twin('cy', { place: 'Lima, Peru', age: 50, starSign: 'Aries' }, { place: 'Oslo, Norway', age: 20 }, ['Nice Guys', 'Adele']),
  ];
  assert.equal(countPotentialPairs(people), 1);
  assert.equal(countPotentialPairs(people, new Set(['ana|ben', 'ben|ana'])), 0, 'confirmed pairs are counted as matches instead');
});
