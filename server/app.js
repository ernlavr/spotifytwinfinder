import express from 'express';
import crypto from 'node:crypto';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { compareProfiles, findCandidates, MIN_BITS } from './twins.js';
import { locate } from './geo.js';
import { computeDiagnostics } from './diagnostics.js';
import { Worker } from 'node:worker_threads';
import { checkProfile } from './inputcheck.js';
import { buildTasteIndex, similarPeople, tasteMatch } from './taste.js';
import { potentialPairSteps } from './potential.js';
import { STAR_SIGNS, LISTEN_TIMES } from '../public/js/parse.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC_DIR = path.join(ROOT, 'public');
const require = createRequire(import.meta.url);
const pkgDir = (name) => path.dirname(require.resolve(`${name}/package.json`));

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const newId = () => crypto.randomBytes(9).toString('base64url');
const newToken = () => crypto.randomBytes(32).toString('base64url');

const text = (value, max = 80) =>
  String(value ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, max);

const oneOf = (value, options) => options.find((o) => o.toLowerCase() === text(value).toLowerCase());

function intIn(value, min, max, message) {
  if (value === undefined || value === null || value === '') return undefined;
  const n = Number(value);
  if (!Number.isFinite(n) || n < min || n > max) throw new HttpError(400, message);
  return n;
}

function joinedMonth(value) {
  const v = text(value, 7);
  if (!v) return undefined;
  if (!/^(19|20)\d\d-(0[1-9]|1[0-2])$/.test(v)) throw new HttpError(400, 'Joined Spotify must look like 2023-07.');
  return v;
}

// Shared by self and twin: the "person" facts.
function parsePerson(src = {}) {
  const out = {
    place: text(src.place) || undefined,
    age: intIn(src.age, 13, 110, 'Age must be between 13 and 110.'),
    starSign: oneOf(src.starSign, STAR_SIGNS),
    joined: joinedMonth(src.joined),
    listens: oneOf(src.listens, LISTEN_TIMES),
  };
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v !== undefined));
}

export function parseProfileInput(body = {}) {
  const displayName = text(body.displayName, 40);
  if (!displayName) throw new HttpError(400, 'Please enter a name your twin will see.');

  const self = parsePerson(body.self);
  if (!self.place || !self.age || !self.starSign) {
    throw new HttpError(400, 'Tell us your nearest city, age and star sign so your twin can find you.');
  }

  const t = body.twin ?? {};
  const twin = parsePerson(t);
  const artists = (Array.isArray(t.artists) ? t.artists : []).map((a) => text(a)).filter(Boolean).slice(0, 2);
  if (artists.length) twin.artists = artists;
  if (text(t.genre)) twin.genre = text(t.genre);
  const pct = t.topPercent === '' || t.topPercent == null ? undefined : Number(t.topPercent);
  if (pct !== undefined) {
    if (!Number.isFinite(pct) || pct <= 0 || pct > 100) throw new HttpError(400, 'Top % must be between 0 and 100.');
    twin.topPercent = pct;
  }
  if (t.song && text(t.song.title)) {
    twin.song = {
      title: text(t.song.title),
      artist: text(t.song.artist),
      plays: intIn(t.song.plays, 0, 1e6, 'Play count looks wrong.'),
    };
  }

  const clueCount = ['place', 'age', 'starSign', 'joined', 'listens', 'artists', 'genre', 'topPercent']
    .filter((k) => twin[k] !== undefined).length;
  if (clueCount < 3) {
    throw new HttpError(400, 'Add at least 3 clues about your twin (upload the screenshots or type them in).');
  }

  return { displayName, contact: text(body.contact, 100), self, twin };
}

const ownProfile = (p) => ({
  id: p.id,
  displayName: p.displayName,
  contact: p.contact,
  self: p.self,
  twin: p.twin,
});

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

// Aggregate counts for the public stats panel. Continents are always shown;
// a country with fewer than `minCount` people is folded into "Other countries"
// so a lone user in a country can't be singled out.
export function computeStats(db, minCount = 2) {
  const profiles = db.allProfiles();
  const byCountry = new Map();
  const byContinent = new Map();
  for (const p of profiles) {
    const loc = locate(p.self?.place);
    const country = loc?.country ?? null;
    const continent = loc?.continent ?? null;
    byCountry.set(country, (byCountry.get(country) ?? 0) + 1);
    byContinent.set(continent, (byContinent.get(continent) ?? 0) + 1);
  }
  const rank = (map, otherLabel, limit, min) => {
    const shown = [...map.entries()]
      .filter(([name, n]) => name && n >= min)
      .sort((a, b) => b[1] - a[1])
      .slice(0, limit)
      .map(([name, count]) => ({ name, count }));
    const other = profiles.length - shown.reduce((s, r) => s + r.count, 0);
    return other > 0 ? [...shown, { name: otherLabel, count: other, other: true }] : shown;
  };
  return {
    total: profiles.length,
    twinsFound: db.countMutualPairs(),
    musicFriends: { open: db.tasteOpenIds().size, connected: db.countFriendPairs() },
    continents: rank(byContinent, 'Unknown', 10, 1),
    countries: rank(byCountry, 'Other countries', 10, minCount),
    minCount,
  };
}

export function createApp(db, env = process.env) {
  const app = express();
  app.disable('x-powered-by');
  if (env.TRUST_PROXY) app.set('trust proxy', Number(env.TRUST_PROXY) || env.TRUST_PROXY);

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader(
      'Content-Security-Policy',
      [
        "default-src 'self'",
        "img-src 'self' data: blob:",
        "style-src 'self' https://fonts.googleapis.com",
        'font-src https://fonts.gstatic.com',
        // OCR runs locally in a web worker using WebAssembly.
        "script-src 'self' 'wasm-unsafe-eval'",
        "worker-src 'self' blob:",
        "connect-src 'self' blob: data:",
        "frame-ancestors 'none'",
      ].join('; '),
    );
    next();
  });
  app.use(express.json({ limit: '20kb' }));

  // OCR engine + English model, served from our own origin (no CDN, screenshots stay on the device).
  const vendorOpts = { maxAge: '30d', immutable: true };
  app.use('/vendor/tesseract', express.static(path.join(pkgDir('tesseract.js'), 'dist'), vendorOpts));
  app.use('/vendor/tesseract-core', express.static(pkgDir('tesseract.js-core'), vendorOpts));
  app.use('/vendor/tessdata', express.static(path.join(pkgDir('@tesseract.js-data/eng'), '4.0.0_best_int'), vendorOpts));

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

  app.get('/api/health', (req, res) => res.json({ ok: true }));
  app.get('/api/config', (req, res) => res.json({ totalProfiles: db.countProfiles() }));

  // Everyone's artists and genres, indexed. Signups change the profile list all
  // the time, so a rebuilt index is reused for 5 minutes; the person asking is
  // always read from their current profile.
  let taste = null;
  const tasteIndex = () => {
    const everyone = db.allProfiles();
    if (!taste || (taste.list !== everyone && Date.now() - taste.index.builtAt > 5 * 60_000)) {
      taste = { list: everyone, index: buildTasteIndex(everyone) };
    }
    return taste.index;
  };

  // Likely twin pairs not confirmed yet (see potential.js). Runs on the main
  // thread, where places and artists are already read, in slices of a few
  // milliseconds so visitors are answered in between. A separate thread would
  // have to load the city list and read every place again each time.
  const POTENTIAL_EVERY = 30 * 60_000;
  let potential = { at: 0, value: null, running: false };
  const refreshPotential = () => {
    if (potential.running || Date.now() - potential.at < POTENTIAL_EVERY) return;
    potential.running = true;
    const steps = potentialPairSteps(db.allProfiles(), db.twinPairs(), tasteIndex());
    const slice = () => {
      try {
        const until = Date.now() + 8;
        let r;
        do r = steps.next(); while (!r.done && Date.now() < until);
        if (!r.done) return void setImmediate(slice);
        potential = { at: Date.now(), value: r.value, running: false };
      } catch (err) {
        console.error('Potential matches failed:', err);
        potential = { ...potential, at: Date.now(), running: false };
      }
    };
    if (db.raw.memory) { // tests: finish at once
      let r = steps.next();
      while (!r.done) r = steps.next();
      potential = { at: Date.now(), value: r.value, running: false };
    } else setImmediate(slice);
  };

  const statsMin = Number(env.STATS_MIN_COUNT) || 2;
  let statsCache = { at: 0, data: null };
  app.get('/api/stats', readLimiter, (req, res) => {
    refreshPotential();
    if (Date.now() - statsCache.at > 60_000) statsCache = { at: Date.now(), data: computeStats(db, statsMin) };
    res.json({ ...statsCache.data, potentialMatches: potential.value });
  });

  // Admin-only matching health report (aggregates only). Disabled unless ADMIN_TOKEN is set.
  // Comparing everyone with everyone takes a while, so it runs in a worker thread
  // and the endpoint answers straight away with the latest finished report.
  let diagCache = { at: 0, data: null };
  let diagRunning = false;
  const refreshDiagnostics = () => {
    if (diagRunning) return;
    if (db.raw.memory) { // tests: no file for a worker to open
      diagCache = { at: Date.now(), data: computeDiagnostics(db) };
      return;
    }
    diagRunning = true;
    const started = Date.now();
    const worker = new Worker(new URL('./diagnostics-worker.js', import.meta.url), { workerData: { file: db.raw.name } });
    worker.once('message', ({ data }) => { diagCache = { at: Date.now(), data, tookMs: Date.now() - started }; });
    worker.once('error', (err) => console.error('Diagnostics failed:', err));
    worker.once('exit', () => { diagRunning = false; });
  };
  app.get('/api/admin/diagnostics', readLimiter, (req, res) => {
    const expected = env.ADMIN_TOKEN;
    const given = (req.get('authorization') || '').replace(/^Bearer\s+/i, '');
    const ok = expected && given && given.length === expected.length
      && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected));
    if (!ok) throw new HttpError(404, 'Not found.');
    if (Date.now() - diagCache.at > 5 * 60_000) refreshDiagnostics();
    if (!diagCache.data) {
      return res.status(202).json({ status: 'computing', message: 'Comparing every pair of profiles; try again in a minute or two.' });
    }
    res.json({
      generatedAt: new Date(diagCache.at).toISOString(),
      computeMs: diagCache.tookMs,
      refreshing: diagRunning,
      ...diagCache.data,
    });
  });

  // Share-button clicks, counted anonymously (see share_events in db.js).
  const SHARE_PLATFORMS = new Set(['native', 'tiktok-instagram', 'x', 'threads', 'bluesky', 'facebook', 'whatsapp', 'reddit', 'copy-link']);
  const SHARE_PLACEMENTS = new Set(['no-match', 'results']);
  const shareLimiter = rateLimit({ windowMs: 60_000, max: 30 });
  app.post('/api/share-events', shareLimiter, (req, res) => {
    const platform = String(req.body?.platform ?? '');
    const placement = String(req.body?.placement ?? '');
    if (!SHARE_PLATFORMS.has(platform) || !SHARE_PLACEMENTS.has(placement)) throw new HttpError(400, 'Unknown share button.');
    db.addShareEvent(platform, placement);
    res.status(204).end();
  });

  app.post('/api/profiles', writeLimiter, (req, res) => {
    const input = parseProfileInput(req.body);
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
    const profile = { ...existing, ...parseProfileInput(req.body) };
    db.updateProfile(profile);
    res.json({ profile: ownProfile(profile) });
  });

  app.delete('/api/profiles/:id', writeLimiter, (req, res) => {
    requireOwner(req);
    db.deleteProfile(req.params.id);
    res.status(204).end();
  });

  // Candidates for "who is my twin". Names and contact details stay hidden
  // until both people have said "that's my twin".
  // Comparing against everyone is the costliest thing the server does, and people
  // reload their results a lot. Reuse a person's list for 10 minutes unless
  // their own clues or twin requests changed. A newcomer is compared with
  // everyone at once, so they see their twin straight away; the twin sees the
  // newcomer within 10 minutes.
  const matchCache = new Map();
  const MATCH_TTL = 10 * 60_000;
  const cachedCandidates = (me, always) => {
    const key = `${JSON.stringify([me.self, me.twin])}|${[...always].sort().join(',')}`;
    const now = Date.now();
    const hit = matchCache.get(me.id);
    if (hit && hit.key === key && now - hit.at < MATCH_TTL) return hit;
    if (matchCache.size > 20_000) for (const [id, v] of matchCache) if (now - v.at >= MATCH_TTL) matchCache.delete(id);
    const everyone = db.allProfiles();
    const entry = { key, at: now, poolSize: everyone.length, candidates: findCandidates(me, everyone, { limit: 5, always }) };
    matchCache.set(me.id, entry);
    return entry;
  };

  app.get('/api/profiles/:id/matches', readLimiter, (req, res) => {
    const me = requireOwner(req);
    const asked = db.requestsFrom(me.id);
    const askedMe = db.requestsTo(me.id);
    const { poolSize, candidates } = cachedCandidates(me, new Set([...asked, ...askedMe]));

    res.json({
      taste: tasteBlock(me, new Set(candidates.map((c) => c.profile.id))),
      poolSize,
      // Things in my own input that may stop my twin from matching (only I see these).
      warnings: checkProfile(me),
      candidates: candidates.map((c) => {
        const iAsked = asked.has(c.profile.id);
        const theyAsked = askedMe.has(c.profile.id);
        const confirmed = iAsked && theyAsked;
        return {
          id: c.profile.id,
          confidence: Math.round(c.confidence * 100),
          label: c.label,
          checks: c.checks,
          iAsked,
          theyAsked,
          confirmed,
          // Once they've reached out, show the song they saw "from your library"
          // so you can check it really is yours.
          songClue: theyAsked ? c.profile.twin.song ?? null : null,
          twin: confirmed ? { displayName: c.profile.displayName, contact: c.profile.contact } : null,
        };
      }),
    });
  });

  // People with similar taste who also opted in. Only names and the shared
  // artists show; contact details only once both pressed "Connect". Twin
  // candidates are left out so this never reveals a twin early.
  const MAX_SIMILAR = 20;
  const tasteBlock = (me, hide) => {
    const open = db.tasteOpenIds();
    const keep = (p) => open.has(p.id) && !hide.has(p.id);
    const hasTaste = Boolean(me.twin?.artists?.length);
    const matches = hasTaste ? similarPeople(tasteIndex(), me, { keep }) : [];
    if (!open.has(me.id)) return { open: false, hasTaste, available: matches.length };

    const asked = db.friendsFrom(me.id);
    const askedMe = db.friendsTo(me.id);
    const shown = matches.filter((m, i) => i < MAX_SIMILAR || asked.has(m.profile.id) || askedMe.has(m.profile.id));
    // Keep people you're talking to even if one of you changed their artists since.
    const listed = new Set(shown.map((m) => m.profile.id));
    for (const id of new Set([...asked, ...askedMe])) {
      const p = !listed.has(id) && keep({ id }) && db.getProfile(id);
      if (p) shown.push({ profile: p, artists: [], sameGenre: false, genre: null });
    }
    return {
      open: true,
      hasTaste,
      available: matches.length,
      people: shown.map(({ profile: p, artists, genre }) => {
        const iAsked = asked.has(p.id);
        const theyAsked = askedMe.has(p.id);
        const connected = iAsked && theyAsked;
        return { id: p.id, displayName: p.displayName, artists, genre, iAsked, theyAsked, connected, contact: connected ? p.contact : null };
      }),
    };
  };

  app.put('/api/profiles/:id/taste', writeLimiter, (req, res) => {
    const me = requireOwner(req);
    const open = req.body?.open === true;
    db.setTasteOpen(me.id, open);
    res.json({ open });
  });

  app.post('/api/profiles/:id/friends', writeLimiter, (req, res) => {
    const me = requireOwner(req);
    const open = db.tasteOpenIds();
    if (!open.has(me.id)) throw new HttpError(400, 'Turn on "people with your taste" first.');
    const other = db.getProfile(String(req.body?.to ?? ''));
    if (!other || other.id === me.id || !open.has(other.id)) throw new HttpError(404, 'Person not found.');
    // Possible twins go through "That's my twin", so names stay hidden until both confirm.
    if (compareProfiles(me, other, { withChecks: false }).bits >= MIN_BITS) {
      throw new HttpError(400, 'This person could be your twin: use “That’s my twin” instead.');
    }
    if (!db.friendsTo(me.id).has(other.id) && !tasteMatch(me, other)) {
      throw new HttpError(400, 'Your music taste doesn’t match theirs.');
    }
    db.addFriend(me.id, other.id);
    res.status(201).json({ connected: db.friendsFrom(other.id).has(me.id) });
  });

  app.delete('/api/profiles/:id/friends/:to', writeLimiter, (req, res) => {
    const me = requireOwner(req);
    db.removeFriend(me.id, req.params.to);
    res.status(204).end();
  });

  app.post('/api/profiles/:id/requests', writeLimiter, (req, res) => {
    const me = requireOwner(req);
    const other = db.getProfile(String(req.body?.to ?? ''));
    if (!other || other.id === me.id) throw new HttpError(404, 'Candidate not found.');
    const alreadyAskedMe = db.requestsTo(me.id).has(other.id);
    if (!alreadyAskedMe && compareProfiles(me, other).bits < MIN_BITS) {
      throw new HttpError(400, 'That profile does not match your clues.');
    }
    db.addRequest(me.id, other.id);
    res.status(201).json({ confirmed: db.requestsFrom(other.id).has(me.id) });
  });

  app.delete('/api/profiles/:id/requests/:to', writeLimiter, (req, res) => {
    const me = requireOwner(req);
    db.removeRequest(me.id, req.params.to);
    res.status(204).end();
  });

  app.use('/api', (req, res, next) => next(new HttpError(404, 'Not found.')));

  app.use(express.static(PUBLIC_DIR, { maxAge: 0, index: 'index.html' })); // revalidate each load so deploys show up at once
  app.get('/terms', (req, res) => res.sendFile(path.join(PUBLIC_DIR, 'terms.html')));
  app.get('/{*splat}', (req, res) => res.sendFile(path.join(PUBLIC_DIR, 'index.html')));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const status = err.status || err.statusCode || 500;
    if (status >= 500) console.error(err);
    res.status(status).json({ error: status >= 500 ? 'Something went wrong.' : err.message });
  });

  return app;
}
