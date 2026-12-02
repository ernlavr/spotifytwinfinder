import express from 'express';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findMatches } from './matching.js';
import { registerSpotifyRoutes, spotifyConfig, takeImport } from './spotify.js';

const PUBLIC_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');

const LIMITS = { artists: 10, tracks: 10, genres: 5, text: 80, name: 40, contact: 80 };
const GROUP_CODE = /^[A-Z0-9]{6}$/;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const newId = () => crypto.randomBytes(9).toString('base64url');
const newToken = () => crypto.randomBytes(32).toString('base64url');
const newGroupCode = () => {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I
  return Array.from(crypto.randomBytes(6), (b) => alphabet[b % alphabet.length]).join('');
};

function cleanText(value, max) {
  return String(value ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, max);
}

function cleanList(value, max, mapFn) {
  if (!Array.isArray(value)) return [];
  return value.map(mapFn).filter(Boolean).slice(0, max);
}

// Validates and cleans a profile payload from the client.
export function parseProfileInput(body, db) {
  const displayName = cleanText(body.displayName, LIMITS.name);
  if (!displayName) throw new HttpError(400, 'Please enter a display name.');

  const artists = cleanList(body.artists, LIMITS.artists, (a) => cleanText(a, LIMITS.text));
  const tracks = cleanList(body.tracks, LIMITS.tracks, (t) => {
    const title = cleanText(t?.title, LIMITS.text);
    return title ? { title, artist: cleanText(t?.artist, LIMITS.text) } : null;
  });
  const genres = cleanList(body.genres, LIMITS.genres, (g) => cleanText(g, LIMITS.text));
  if (artists.length + tracks.length < 3) {
    throw new HttpError(400, 'Add at least 3 top artists or songs so we have something to match on.');
  }

  let minutes = null;
  if (body.minutes !== undefined && body.minutes !== null && body.minutes !== '') {
    minutes = Math.round(Number(body.minutes));
    if (!Number.isFinite(minutes) || minutes < 1 || minutes > 525600) {
      throw new HttpError(400, 'Minutes listened must be between 1 and 525,600.');
    }
  }

  let pool = '';
  if (body.groupCode) {
    pool = String(body.groupCode).toUpperCase().trim();
    if (!GROUP_CODE.test(pool) || !db.getGroup(pool)) throw new HttpError(404, 'That group code does not exist.');
  }

  return {
    displayName,
    contact: cleanText(body.contact, LIMITS.contact),
    pool,
    artists,
    tracks,
    genres,
    minutes,
    source: body.source === 'spotify' ? 'spotify' : 'manual',
  };
}

// What everyone may see about a profile. Never includes the token hash.
const publicProfile = (p) => ({
  id: p.id,
  displayName: p.displayName,
  contact: p.contact,
  artists: p.artists,
  tracks: p.tracks,
  genres: p.genres,
  minutes: p.minutes,
});

const ownProfile = (p) => ({ ...publicProfile(p), groupCode: p.pool || null, source: p.source });

// Very small fixed-window rate limiter, per IP. Fine for a single instance.
function rateLimit({ windowMs, max }) {
  const hits = new Map();
  setInterval(() => hits.clear(), windowMs).unref();
  return (req, res, next) => {
    const n = (hits.get(req.ip) ?? 0) + 1;
    hits.set(req.ip, n);
    if (n > max) return next(new HttpError(429, 'Too many requests, slow down a little.'));
    next();
  };
}

export function createApp(db, env = process.env) {
  const app = express();
  app.disable('x-powered-by');
  if (env.TRUST_PROXY) app.set('trust proxy', Number(env.TRUST_PROXY) || env.TRUST_PROXY);

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; img-src 'self' data:; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; script-src 'self'; connect-src 'self'; frame-ancestors 'none'",
    );
    next();
  });
  app.use(express.json({ limit: '20kb' }));

  const writeLimiter = rateLimit({ windowMs: 60_000, max: 20 });
  const readLimiter = rateLimit({ windowMs: 60_000, max: 120 });

  const requireOwner = (req) => {
    const profile = db.getProfile(req.params.id);
    if (!profile) throw new HttpError(404, 'Profile not found.');
    const token = (req.get('authorization') || '').replace(/^Bearer\s+/i, '');
    const given = Buffer.from(sha256(token));
    const expected = Buffer.from(profile.editTokenHash);
    if (!token || !crypto.timingSafeEqual(given, expected)) throw new HttpError(403, 'Not your profile.');
    return profile;
  };

  const spotify = spotifyConfig(env);
  if (spotify) registerSpotifyRoutes(app, spotify);

  app.get('/api/health', (req, res) => res.json({ ok: true }));

  app.get('/api/config', (req, res) => {
    res.json({ spotifyEnabled: Boolean(spotify), totalProfiles: db.countAll() });
  });

  app.get('/api/import/:id', readLimiter, (req, res) => {
    const data = takeImport(req.params.id);
    if (!data) throw new HttpError(404, 'Import expired. Please connect Spotify again.');
    res.json(data);
  });

  app.post('/api/groups', writeLimiter, (req, res) => {
    const name = cleanText(req.body?.name, LIMITS.name) || 'Our group';
    let code;
    for (let i = 0; i < 5; i++) {
      code = newGroupCode();
      if (!db.getGroup(code)) break;
    }
    db.insertGroup(code, name);
    res.status(201).json({ code, name, memberCount: 0 });
  });

  app.get('/api/groups/:code', readLimiter, (req, res) => {
    const code = req.params.code.toUpperCase();
    const group = GROUP_CODE.test(code) && db.getGroup(code);
    if (!group) throw new HttpError(404, 'That group code does not exist.');
    res.json({ code: group.code, name: group.name, memberCount: db.countPool(group.code) });
  });

  app.post('/api/profiles', writeLimiter, (req, res) => {
    const input = parseProfileInput(req.body ?? {}, db);
    const editToken = newToken();
    const profile = { ...input, id: newId(), editTokenHash: sha256(editToken) };
    db.insertProfile(profile);
    res.status(201).json({ profile: ownProfile(profile), editToken });
  });

  app.get('/api/profiles/:id', readLimiter, (req, res) => {
    res.json({ profile: ownProfile(requireOwner(req)) });
  });

  app.put('/api/profiles/:id', writeLimiter, (req, res) => {
    const existing = requireOwner(req);
    const input = parseProfileInput(req.body ?? {}, db);
    const profile = { ...existing, ...input };
    db.updateProfile(profile);
    res.json({ profile: ownProfile(profile) });
  });

  app.delete('/api/profiles/:id', writeLimiter, (req, res) => {
    requireOwner(req);
    db.deleteProfile(req.params.id);
    res.status(204).end();
  });

  // Only someone with a profile can see matches, and only within their pool.
  app.get('/api/profiles/:id/matches', readLimiter, (req, res) => {
    const me = requireOwner(req);
    const pool = db.profilesInPool(me.pool);
    const group = me.pool ? db.getGroup(me.pool) : null;
    const matches = findMatches(me, pool, 10).map((m) => ({
      score: m.score,
      label: m.label,
      breakdown: m.breakdown,
      shared: m.shared,
      profile: publicProfile(m.profile),
    }));
    res.json({
      pool: group ? { code: group.code, name: group.name } : null,
      poolSize: pool.length,
      matches,
    });
  });

  app.use('/api', (req, res, next) => next(new HttpError(404, 'Not found.')));

  app.use(express.static(PUBLIC_DIR, { maxAge: '1h', index: 'index.html' }));
  app.get('/{*splat}', (req, res) => res.sendFile(path.join(PUBLIC_DIR, 'index.html')));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const status = err.status || err.statusCode || 500;
    if (status >= 500) console.error(err);
    res.status(status).json({ error: status >= 500 ? 'Something went wrong.' : err.message });
  });

  return app;
}
