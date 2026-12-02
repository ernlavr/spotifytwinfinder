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

const wrapped = (name, artists, extra = {}) => ({
  displayName: name,
  artists,
  tracks: [{ title: 'Espresso', artist: 'Sabrina Carpenter' }],
  genres: ['pop'],
  minutes: 30000,
  ...extra,
});

test('full flow: create, match, edit, groups, delete', async () => {
  const a = await call('/api/profiles', { method: 'POST', body: wrapped('Ana', ['Sabrina Carpenter', 'Chappell Roan', 'Lorde']) });
  assert.equal(a.status, 201);
  assert.ok(a.data.editToken);
  assert.equal(a.data.profile.editTokenHash, undefined);

  const b = await call('/api/profiles', { method: 'POST', body: wrapped('Bo', ['Chappell Roan', 'Sabrina Carpenter', 'Lorde']) });
  const c = await call('/api/profiles', { method: 'POST', body: wrapped('Cy', ['Metallica', 'Slayer', 'Tool'], { tracks: [], genres: ['metal'], minutes: 900 }) });

  const m = await call(`/api/profiles/${a.data.profile.id}/matches`, { token: a.data.editToken });
  assert.equal(m.status, 200);
  assert.equal(m.data.matches[0].profile.displayName, 'Bo');
  assert.ok(m.data.matches[0].score > 80);
  assert.ok(!m.data.matches.some((x) => x.profile.displayName === 'Cy'));

  // auth required
  assert.equal((await call(`/api/profiles/${a.data.profile.id}/matches`, { token: 'nope' })).status, 403);
  assert.equal((await call(`/api/profiles/${a.data.profile.id}/matches`)).status, 403);

  // groups isolate matching
  const g = await call('/api/groups', { method: 'POST', body: { name: 'Crew' } });
  assert.match(g.data.code, /^[A-Z0-9]{6}$/);
  const moved = await call(`/api/profiles/${a.data.profile.id}`, {
    method: 'PUT', token: a.data.editToken, body: wrapped('Ana', ['Sabrina Carpenter', 'Chappell Roan', 'Lorde'], { groupCode: g.data.code }),
  });
  assert.equal(moved.data.profile.groupCode, g.data.code);
  const m2 = await call(`/api/profiles/${a.data.profile.id}/matches`, { token: a.data.editToken });
  assert.equal(m2.data.matches.length, 0);
  assert.equal(m2.data.pool.name, 'Crew');
  assert.equal((await call(`/api/groups/${g.data.code}`)).data.memberCount, 1);

  // validation
  assert.equal((await call('/api/profiles', { method: 'POST', body: { displayName: 'x', artists: ['a'] } })).status, 400);
  assert.equal((await call('/api/profiles', { method: 'POST', body: wrapped('x', ['a', 'b', 'c'], { groupCode: 'ZZZZZZ' }) })).status, 404);

  // delete
  assert.equal((await call(`/api/profiles/${b.data.profile.id}`, { method: 'DELETE', token: b.data.editToken })).status, 204);
  assert.equal((await call(`/api/profiles/${b.data.profile.id}`, { token: b.data.editToken })).status, 404);
  assert.ok(c.data.profile.id);
});

test('serves the frontend and config', async () => {
  const res = await fetch(base + '/');
  assert.equal(res.status, 200);
  assert.match(await res.text(), /Audio Twin Finder/);
  assert.equal((await call('/api/config')).data.spotifyEnabled, false);
  assert.equal((await call('/api/nope')).status, 404);
});
