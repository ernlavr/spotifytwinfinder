# Audio Twin Finder

Find your **Spotify Wrapped 2026 audio twin**: the person whose year in music sounds most like yours.

People enter their Wrapped card (top artists, top songs, top genres, minutes listened). The app compares them with everyone else in the same pool and shows a twin score and the artists and songs they share. They can match with everyone (public pool) or create a **private group** with a 6-character code to share with friends, a class or an office.

> Not affiliated with Spotify. "Spotify" and "Wrapped" are Spotify AB trademarks, used here only to describe the app.

## Why manual entry is the main path

- Spotify has **no Wrapped API**. The closest data is `GET /me/top/artists|tracks?time_range=long_term`, which covers roughly the last 12 months. That is close to Wrapped, but not identical.
- Since February 2026, Spotify Web API apps in **Development Mode can only authorize 5 allowlisted users**, and the app owner needs Premium. Extended Quota Mode, which lifts the cap, is only granted to large, established services. So you can't build a public "log in with Spotify" app this way.

So entering your Wrapped by hand works for everyone. **Import from Spotify** is an optional button: it pre-fills the form and only works for the accounts you allowlist in the Spotify dashboard. It is hidden unless you configure it.

## Stack

| Part | What |
| --- | --- |
| Backend | Node.js 22 + Express 5 (`server/`) |
| Database | SQLite via `better-sqlite3`, one file (`DATABASE_PATH`) |
| Frontend | Plain HTML/CSS/JS, no build step (`public/`), served by the same server |
| Tests | `node --test` (`test/`) |

One process, one port, one SQLite file. That is all you need to host.

### How matching works (`server/matching.js`)

- Names are normalized: accents, case, punctuation, a leading "The", and "(feat. …)" or "- Remaster" suffixes on song titles.
- Artists, songs and genres are each compared with a **rank-weighted cosine similarity**, so sharing your #1 artist counts more than sharing your #5.
- A song only matches if the primary artist also matches, when both people filled in an artist.
- Minutes listened adds a small "similar listening volume" bonus.
- Weights: artists 45%, songs 30%, genres 15%, minutes 10%. If one person skipped a part, it is left out and the other weights are rescaled.
- The score is shown on a square-root curve and labeled: *Audio Twin* (85+), *Musical Sibling* (65+), *Kindred Ears* (40+), *Distant Cousin* (15+).

### Privacy model

- No accounts. Creating a profile returns a secret **edit token**, which the browser keeps in `localStorage`. Only its SHA-256 hash is stored on the server. You need the token to view matches, edit or delete.
- Only people who have entered their own Wrapped can see matches, and only within their own pool. Matches show the display name, the optional contact field and the shared items.
- Spotify import: the access token is used once to read top artists and tracks and is then thrown away. Nothing is stored until the user saves the form.

## Run locally

```bash
npm install
```

```bash
npm run dev
```

Open http://localhost:3000. Data goes to `./data/twins.db`.

```bash
npm test
```

### API

| Method | Path | Auth | |
| --- | --- | --- | --- |
| GET | `/api/config` | none | `{ spotifyEnabled, totalProfiles }` |
| POST | `/api/profiles` | none | create; returns `{ profile, editToken }` |
| GET/PUT/DELETE | `/api/profiles/:id` | `Bearer <editToken>` | read / update / delete own profile |
| GET | `/api/profiles/:id/matches` | `Bearer <editToken>` | top 10 matches in your pool |
| POST | `/api/groups` | none | `{ name }`; returns `{ code }` |
| GET | `/api/groups/:code` | none | group name + member count |
| GET | `/auth/spotify/login` | none | optional Spotify import |

## Configuration

See `.env.example`. `npm start` and `npm run dev` read a `.env` file automatically.

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | HTTP port |
| `DATABASE_PATH` | `./data/twins.db` | SQLite file. **Must be on persistent storage in production.** |
| `TRUST_PROXY` | unset | Set to `1` behind a platform proxy (Fly, Render, Railway, nginx) so rate limiting sees real client IPs |
| `PUBLIC_BASE_URL` | unset | e.g. `https://twins.example.com`, used for the Spotify redirect URI |
| `SPOTIFY_CLIENT_ID` / `SPOTIFY_CLIENT_SECRET` | unset | Turns on the optional Import from Spotify button |

## Hosting

The app is a single stateful container (because of SQLite), so pick a host that gives you a **persistent disk**. Three good options:

### Option A: Fly.io (recommended)

Cheap, has persistent volumes, scales to zero when idle, and `fly.toml` is already in this repo.

1. Install `flyctl`, then run `fly auth login`.
2. Edit `fly.toml`: give `app` a unique name and set `primary_region` near your users (`arn` = Stockholm, `ams` = Amsterdam, `fra` = Frankfurt).
3. Create the app and its volume:
   ```bash
   fly launch --no-deploy --copy-config
   ```
   ```bash
   fly volumes create twin_data --size 1 --region arn
   ```
4. Deploy:
   ```bash
   fly deploy
   ```
5. Optional custom domain:
   ```bash
   fly certs add twins.example.com
   ```
   Then point a DNS CNAME at `<app>.fly.dev`.

Keep it to **one machine**. SQLite on a volume can't be shared between machines. One small machine easily handles a Wrapped-season spike for a hobby app (matching is in memory, in milliseconds, up to tens of thousands of profiles per pool).

Backups:
```bash
fly ssh sftp get /data/twins.db ./backup.db
```
Volume snapshots are also taken daily.

### Option B: Render or Railway

- **Render**: create a Web Service from this repo with the Docker runtime. Add a **Persistent Disk** mounted at `/data` (paid instance types only), and set `TRUST_PROXY=1`.
- **Railway**: deploy from GitHub (it detects the Dockerfile). Add a **Volume** mounted at `/data`, and set `TRUST_PROXY=1`.

### Option C: Your own VPS or a university server

Any Linux box with Docker:

```bash
docker build -t audio-twin-finder .
```

```bash
docker run -d --name twins --restart unless-stopped -p 3000:3000 -v twin_data:/data -e TRUST_PROXY=1 audio-twin-finder
```

Put Caddy (automatic HTTPS) or nginx in front. Caddyfile:

```
twins.example.com {
  reverse_proxy localhost:3000
}
```

Without Docker: run `npm ci --omit=dev && npm start` under systemd or pm2, with `DATABASE_PATH` set.

### Not a good fit

Vercel, Netlify and Cloudflare Workers are serverless, with no persistent local disk, so SQLite won't survive there. You'd have to swap `server/db.js` for a hosted database (Postgres, Turso/libSQL, Cloudflare D1). The data layer is small and kept in one file to make that easy.

### Optional: enable Import from Spotify

1. Go to https://developer.spotify.com/dashboard and create an app (Web API). This needs a Premium account.
2. Add the redirect URI `https://<your-domain>/auth/spotify/callback`. For local testing use `http://127.0.0.1:3000/auth/spotify/callback`: Spotify no longer accepts `localhost`, only the loopback IP. Set `PUBLIC_BASE_URL=http://127.0.0.1:3000` to match.
3. Under **User Management**, add the Spotify accounts allowed to connect (max 5 in Development Mode).
4. Set the secrets. On Fly:
   ```bash
   fly secrets set SPOTIFY_CLIENT_ID=... SPOTIFY_CLIENT_SECRET=... PUBLIC_BASE_URL=https://<your-domain>
   ```

Anyone not on the allowlist gets a friendly message to enter their Wrapped by hand.

## Ideas for later

- Shareable result image (an Instagram story card) rendered with `<canvas>`.
- Parse a screenshot of the Wrapped card (OCR) to skip typing.
- Moderation and reporting of display names and contact fields if the public pool gets big.
