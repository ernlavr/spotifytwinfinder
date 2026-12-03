import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server/app.js';
import { openDatabase } from '../server/db.js';

let server;
let base;

before(async () => {
  const app = createApp(openDatabase(':memory:'), {});
  await new Promise((resolve) => { server = app.listen(0, resolve); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

const call = async (path, { method = 'GET', body, token } = {}) => {
  const res = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
    body: body && JSON.stringify(body),
  });
  return { status: res.status, data: res.status === 204 ? null : await res.json() };
};

const ana = {
  displayName: 'Ana', contact: '@ana',
  self: { place: 'Copenhagen, Denmark', age: 29, starSign: 'Leo' },
  twin: {
    place: 'Aachen, Germany', age: 26, starSign: 'Scorpio', joined: '2023-07', listens: 'Afternoon',
    artists: ['Nice Guys', 'Brenk Sinatra'], genre: 'Neo-Psychedelic', topPercent: 2,
    song: { title: 'Make Way For The Sun', artist: 'O & The Mo', plays: 33 },
  },
};
const ben = {
  displayName: 'Ben', contact: '@ben',
  self: { place: 'Aachen, Germany', age: 26, starSign: 'Scorpio', joined: '2023-07' },
  twin: { place: 'Copenhagen, Denmark', age: 29, starSign: 'Leo', artists: ['Brenk Sinatra', 'Nice Guys'], genre: 'Neo-Psychedelic', topPercent: 2 },
};
const cy = {
  displayName: 'Cy', contact: '@cy',
  self: { place: 'Lisbon, Portugal', age: 40, starSign: 'Aries' },
  twin: { place: 'Oslo, Norway', age: 22, starSign: 'Virgo' },
};

test('twins find each other and confirm mutually', async () => {
  const a = await call('/api/profiles', { method: 'POST', body: ana });
  assert.equal(a.status, 201);
  const b = await call('/api/profiles', { method: 'POST', body: ben });
  const c = await call('/api/profiles', { method: 'POST', body: cy });
  const A = { id: a.data.profile.id, token: a.data.editToken };
  const B = { id: b.data.profile.id, token: b.data.editToken };
  const C = { id: c.data.profile.id, token: c.data.editToken };

  let m = await call(`/api/profiles/${A.id}/matches`, { token: A.token });
  assert.equal(m.status, 200);
  assert.equal(m.data.candidates.length, 1);
  const cand = m.data.candidates[0];
  assert.equal(cand.id, B.id);
  assert.ok(cand.confidence >= 95);
  assert.equal(cand.twin, null, 'identity hidden before confirmation');
  // own-input check: Ana didn't say when she joined Spotify or usually listens
  assert.ok(Array.isArray(m.data.warnings));
  assert.deepEqual(m.data.warnings.map((w) => w.field), ['self']);
  assert.equal(JSON.stringify(cand).includes('Ben'), false);

  // Cy doesn't match and can't send a request to Ana
  assert.equal((await call(`/api/profiles/${C.id}/matches`, { token: C.token })).data.candidates.length, 0);
  assert.equal((await call(`/api/profiles/${C.id}/requests`, { method: 'POST', token: C.token, body: { to: A.id } })).status, 400);

  // Ana says "that's my twin"
  const r = await call(`/api/profiles/${A.id}/requests`, { method: 'POST', token: A.token, body: { to: B.id } });
  assert.equal(r.status, 201);
  assert.equal(r.data.confirmed, false);

  // Ben sees the request and the song clue to verify
  m = await call(`/api/profiles/${B.id}/matches`, { token: B.token });
  assert.equal(m.data.candidates[0].theyAsked, true);
  assert.equal(m.data.candidates[0].songClue.title, 'Make Way For The Sun');
  assert.equal(m.data.candidates[0].twin, null);

  // Ben confirms -> both see each other
  const r2 = await call(`/api/profiles/${B.id}/requests`, { method: 'POST', token: B.token, body: { to: A.id } });
  assert.equal(r2.data.confirmed, true);
  m = await call(`/api/profiles/${A.id}/matches`, { token: A.token });
  assert.deepEqual(m.data.candidates[0].twin, { displayName: 'Ben', contact: '@ben' });

  // auth
  assert.equal((await call(`/api/profiles/${A.id}/matches`, { token: B.token })).status, 403);
  assert.equal((await call(`/api/profiles/${A.id}/matches`)).status, 403);

  // delete cascades
  assert.equal((await call(`/api/profiles/${B.id}`, { method: 'DELETE', token: B.token })).status, 204);
  m = await call(`/api/profiles/${A.id}/matches`, { token: A.token });
  assert.equal(m.data.candidates.length, 0);
});

test('validation', async () => {
  const bad = async (body) => (await call('/api/profiles', { method: 'POST', body })).status;
  assert.equal(await bad({ ...ana, displayName: '' }), 400);
  assert.equal(await bad({ ...ana, self: { place: 'X, Y', age: 20 } }), 400);
  assert.equal(await bad({ ...ana, twin: { place: 'Aachen, Germany' } }), 400);
  assert.equal(await bad({ ...ana, twin: { ...ana.twin, joined: 'July 2023' } }), 400);
  assert.equal(await bad({ ...ana, self: { ...ana.self, age: 5 } }), 400);
});

test('admin diagnostics is hidden without the token', async () => {
  assert.equal((await call('/api/admin/diagnostics')).status, 404);
  assert.equal((await call('/api/admin/diagnostics', { token: 'guess' })).status, 404);
});

test('admin diagnostics returns aggregates with the token', async () => {
  const app = createApp(openDatabase(':memory:'), { ADMIN_TOKEN: 'secret-token-123' });
  const srv = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
  const url = `http://127.0.0.1:${srv.address().port}`;
  await fetch(url + '/api/profiles', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(ana) });
  await fetch(url + '/api/profiles', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(ben) });
  const res = await fetch(url + '/api/admin/diagnostics', { headers: { Authorization: 'Bearer secret-token-123' } });
  const d = await res.json();
  srv.close();
  assert.equal(res.status, 200);
  assert.equal(d.total, 2);
  assert.equal(d.mutualBestStrongPairs, 1);
  assert.equal(d.peopleWithAShownCandidate.count, 2);
  assert.ok(!JSON.stringify(d).includes('Ana'), 'no names');
});

test('serves frontend, OCR assets and config', async () => {
  assert.match(await (await fetch(base + '/')).text(), /Audio Twin Finder/);
  for (const p of ['/js/app.js', '/js/parse.js', '/vendor/tesseract/tesseract.min.js', '/vendor/tesseract/worker.min.js', '/vendor/tesseract-core/tesseract-core-simd-lstm.wasm.js', '/vendor/tessdata/eng.traineddata.gz']) {
    assert.equal((await fetch(base + p)).status, 200, p);
  }
  assert.equal(typeof (await call('/api/config')).data.totalProfiles, 'number');
});

test('a confirmed twin stays visible even if matching would no longer suggest them', async () => {
  // Confirmed pairs are stored as two requests, not recomputed from clues, so
  // later changes to scoring or place parsing can't hide an existing match.
  const a = await call('/api/profiles', { method: 'POST', body: { ...ana, displayName: 'Ana2', contact: '@ana2' } });
  const b = await call('/api/profiles', { method: 'POST', body: { ...ben, displayName: 'Ben2', contact: '@ben2' } });
  const A = { id: a.data.profile.id, token: a.data.editToken };
  const B = { id: b.data.profile.id, token: b.data.editToken };
  assert.equal((await call(`/api/profiles/${A.id}/requests`, { method: 'POST', token: A.token, body: { to: B.id } })).status, 201);
  assert.equal((await call(`/api/profiles/${B.id}/requests`, { method: 'POST', token: B.token, body: { to: A.id } })).status, 201);

  // Ana's clues now contradict Ben completely.
  const far = { ...ana, displayName: 'Ana2', contact: '@ana2', twin: { place: 'Lima, Peru', age: 60, starSign: 'Aries', artists: ['Someone Else', 'Nobody'] } };
  assert.equal((await call(`/api/profiles/${A.id}`, { method: 'PUT', token: A.token, body: far })).status, 200);

  for (const [me, other, contact] of [[A, B, '@ben2'], [B, A, '@ana2']]) {
    const m = await call(`/api/profiles/${me.id}/matches`, { token: me.token });
    const c = m.data.candidates.find((x) => x.id === other.id);
    assert.ok(c, 'confirmed twin still listed');
    assert.equal(c.confirmed, true);
    assert.equal(c.twin.contact, contact);
  }
});

test('share clicks are counted anonymously and show in diagnostics', async () => {
  const app = createApp(openDatabase(':memory:'), { ADMIN_TOKEN: 'secret-token-456' });
  const srv = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
  const url = `http://127.0.0.1:${srv.address().port}`;
  const send = (body) => fetch(url + '/api/share-events', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  try {
    assert.equal((await send({ platform: 'whatsapp', placement: 'no-match' })).status, 204);
    assert.equal((await send({ platform: 'whatsapp', placement: 'results' })).status, 204);
    assert.equal((await send({ platform: 'x', placement: 'no-match' })).status, 204);
    assert.equal((await send({ platform: 'myspace', placement: 'no-match' })).status, 400);
    assert.equal((await send({ platform: 'x', placement: 'footer' })).status, 400);
    const d = await (await fetch(url + '/api/admin/diagnostics', { headers: { Authorization: 'Bearer secret-token-456' } })).json();
    assert.equal(d.shares.total, 3);
    assert.deepEqual(d.shares.byPlatform, { whatsapp: 2, x: 1 });
    assert.deepEqual(d.shares.byPlacement, { 'no-match': 2, results: 1 });
    assert.equal(d.shares.last24h, 3);
  } finally {
    srv.close();
  }
});

test('terms of use page is served at /terms', async () => {
  const res = await fetch(base + '/terms');
  assert.equal(res.status, 200);
  assert.match(await res.text(), /Terms of Use[\s\S]*as is/);
});

test('a place that is only symbols or emoji never breaks matching or stats', async () => {
  const odd = { ...cy, displayName: 'Odd', self: { place: '🇩🇰', age: 30, starSign: 'Leo' }, twin: { place: '—, Denmark', age: 30, starSign: 'Leo', listens: 'Morning' } };
  const r = await call('/api/profiles', { method: 'POST', body: odd });
  assert.equal(r.status, 201);
  const m = await call(`/api/profiles/${r.data.profile.id}/matches`, { token: r.data.editToken });
  assert.equal(m.status, 200);
  assert.equal((await call('/api/stats')).status, 200);
});
