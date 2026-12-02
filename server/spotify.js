// Optional "Import from Spotify" flow (OAuth authorization code flow).
//
// Spotify has no Wrapped API. The closest data is the user's top artists and
// tracks over `long_term` (roughly the last year). We fetch them once, keep
// the result in memory for a few minutes so the browser can pre-fill the form,
// and then drop the access token. Nothing from Spotify is stored unless the
// user saves the form.
//
// Development Mode apps can only authorize a few allowlisted users (5 as of
// Feb 2026), so this path is a convenience on top of manual entry.

import crypto from 'node:crypto';

const AUTH_URL = 'https://accounts.spotify.com/authorize';
const TOKEN_URL = 'https://accounts.spotify.com/api/token';
const API = 'https://api.spotify.com/v1';
const IMPORT_TTL_MS = 10 * 60 * 1000;

export function spotifyConfig(env = process.env) {
  const clientId = env.SPOTIFY_CLIENT_ID;
  const clientSecret = env.SPOTIFY_CLIENT_SECRET;
  const baseUrl = (env.PUBLIC_BASE_URL || '').replace(/\/$/, '');
  if (!clientId || !clientSecret || !baseUrl) return null;
  return { clientId, clientSecret, redirectUri: `${baseUrl}/auth/spotify/callback` };
}

const imports = new Map(); // importId -> { data, expires }

function sweep() {
  const now = Date.now();
  for (const [id, entry] of imports) if (entry.expires < now) imports.delete(id);
}

export function takeImport(id) {
  sweep();
  const entry = imports.get(id);
  if (!entry) return null;
  imports.delete(id); // one-time use
  return entry.data;
}

function parseCookies(header = '') {
  return Object.fromEntries(
    header
      .split(';')
      .map((c) => c.trim().split('='))
      .filter(([k]) => k)
      .map(([k, ...v]) => [k, decodeURIComponent(v.join('='))]),
  );
}

async function spotifyGet(path, token) {
  const res = await fetch(`${API}${path}`, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`Spotify API ${path} failed: ${res.status}`);
  return res.json();
}

async function fetchTop(token) {
  // long_term first; fall back to medium_term for newer accounts.
  for (const range of ['long_term', 'medium_term', 'short_term']) {
    const [artists, tracks] = await Promise.all([
      spotifyGet(`/me/top/artists?time_range=${range}&limit=10`, token),
      spotifyGet(`/me/top/tracks?time_range=${range}&limit=10`, token),
    ]);
    if (artists.items?.length || tracks.items?.length) return { artists, tracks };
  }
  return { artists: { items: [] }, tracks: { items: [] } };
}

function topGenres(artistItems) {
  // Not every app gets the `genres` field any more, so this can come back empty.
  const counts = new Map();
  artistItems.forEach((a, rank) => {
    for (const g of a.genres ?? []) counts.set(g, (counts.get(g) ?? 0) + (10 - rank));
  });
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([g]) => g);
}

export function registerSpotifyRoutes(app, config) {
  const secure = config.redirectUri.startsWith('https://');

  app.get('/auth/spotify/login', (req, res) => {
    const state = crypto.randomBytes(16).toString('hex');
    res.setHeader(
      'Set-Cookie',
      `sp_state=${state}; HttpOnly; SameSite=Lax; Path=/auth/spotify; Max-Age=600${secure ? '; Secure' : ''}`,
    );
    const params = new URLSearchParams({
      response_type: 'code',
      client_id: config.clientId,
      scope: 'user-top-read',
      redirect_uri: config.redirectUri,
      state,
    });
    res.redirect(`${AUTH_URL}?${params}`);
  });

  app.get('/auth/spotify/callback', async (req, res) => {
    const { code, state, error } = req.query;
    const cookieState = parseCookies(req.headers.cookie).sp_state;
    res.setHeader('Set-Cookie', 'sp_state=; Path=/auth/spotify; Max-Age=0');

    if (error) return res.redirect(`/?spotify_error=${encodeURIComponent(String(error))}`);
    if (!code || !state || state !== cookieState) return res.redirect('/?spotify_error=state_mismatch');

    try {
      const tokenRes = await fetch(TOKEN_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Authorization:
            'Basic ' + Buffer.from(`${config.clientId}:${config.clientSecret}`).toString('base64'),
        },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          code: String(code),
          redirect_uri: config.redirectUri,
        }),
      });
      if (!tokenRes.ok) throw new Error(`token exchange failed: ${tokenRes.status}`);
      const { access_token: token } = await tokenRes.json();

      const { artists, tracks } = await fetchTop(token);
      const data = {
        artists: artists.items.map((a) => a.name),
        tracks: tracks.items.map((t) => ({ title: t.name, artist: t.artists?.[0]?.name ?? '' })),
        genres: topGenres(artists.items),
      };

      sweep();
      const importId = crypto.randomBytes(16).toString('hex');
      imports.set(importId, { data, expires: Date.now() + IMPORT_TTL_MS });
      res.redirect(`/?import=${importId}`);
    } catch (err) {
      console.error('[spotify]', err.message);
      // 403 here usually means the user isn't on the app's allowlist (Development Mode).
      res.redirect('/?spotify_error=import_failed');
    }
  });
}
