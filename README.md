# Audio Twin Finder

Spotify Wrapped 2026 gives everyone an **audio twin**, a listener with very similar taste, and shows clues about them: roughly where they live, their age, star sign, when they usually listen, when they joined Spotify, the artists that connect you, a shared top genre and a song from their library. It never says **who** they are.

This app finds them. You upload your 3 audio twin screenshots and add a few facts about yourself. When your twin does the same, the app matches you and, once you **both** confirm, shows each of you the other's name and contact.

> Not affiliated with Spotify. "Spotify" and "Wrapped" are Spotify AB trademarks, used here only to describe the app.

## How it works

1. **Screenshots → clues.** The browser reads the screenshots with [Tesseract](https://github.com/naptha/tesseract.js) (WebAssembly OCR). **The images never leave the phone**; only the extracted text fills the form, and the user can correct it. All three screens take about 2 s. The three screens:
   - *Your audio twin is close to…*: city, age, star sign, usually listens, joined Spotify
   - *How you're connected*: "hop from **A** to **B**", "top **N** %", shared **genre**
   - *From your twin's library*: song, artist, play count
2. **About you.** Your twin got the same kind of card about you, so you add your own nearest city, age and star sign (required), plus when you listen and when you joined (optional). That way your twin can recognize you.
3. **Two-way matching** (`server/twins.js`). For people A and B:
   - **A's clues → B's facts**, and **B's clues → A's facts**
   - **A's and B's "connected" stories** should be the same: artists, genre, top %

   Each agreeing field adds evidence, measured in bits (≈ log₂ of how unlikely the coincidence is). For example, same city +10, same join month +7, both connecting artists +14. Each contradiction subtracts bits: different country, star sign or age. The total becomes a confidence that this person is *the* twin among everyone in the database: `1 / (1 + (N−1)·2^−bits)`. Real twins score 40+ bits, which works out to 99% even with 100k users.
4. **Mutual confirmation.** Before both people confirm, a candidate shows only a confidence and ✓/✗ checks against your own clues: no name, no contact. When the other person reaches out first, you see the song they saw "from your library", so you can check it's really you. Once both say "that's my twin", names and contact details are revealed to the two of them.

### Why not just "Log in with Spotify"?

- The Spotify Web API has **no Wrapped or audio-twin data**. Logging in couldn't fetch any of these clues.
- Since February 2026, apps in Spotify's **Development Mode can only authorize 5 allowlisted users**. Extended Quota Mode is only granted to large services.

Screenshots are what every user already has, and reading them on-device is both easier and more private than an OAuth flow.

### Privacy

- No accounts. Creating a profile returns a secret **edit token** (kept in `localStorage`; only its SHA-256 hash is stored). There's also a **private link** (`/#k=<id>.<token>`) for opening the profile on another device. It sits in the URL fragment, so it never reaches the server logs.
- Only the form's fields are stored, never screenshots. Users can delete their profile at any time. Profiles untouched for `PURGE_AFTER_DAYS` (default 180) are deleted automatically.
- You can only send a "that's my twin" request to profiles that actually match your clues, so nobody can contact the whole database.
- The public stats (twin matches made, people per continent and country; shown at the bottom of the main page and on the results page) only count the country part of "your nearest city". Any country with fewer than `STATS_MIN_COUNT` people (default 2) is folded into "Other countries"; continents are always shown.
- You should still add a short privacy notice for your deployment (GDPR: age, approximate location and contact handle are personal data).

## Stack

| Part | What |
| --- | --- |
| Backend | Node.js 22 + Express 5 (`server/`) |
| Database | SQLite via `better-sqlite3`, one file |
| Frontend | Plain HTML/CSS/JS modules, no build step (`public/`) |
| OCR | `tesseract.js` 7 + English model, served from the app itself (`/vendor/...`) |
| Tests | `node --test`: parser against real screenshot OCR output, matching, API |

## Run locally

```bash
npm install
```

```bash
npm run dev
```

Open http://localhost:3000.

```bash
npm test
```

### API

| Method | Path | Auth | |
| --- | --- | --- | --- |
| POST | `/api/profiles` | none | `{ displayName, contact, self, twin }`; returns `{ profile, editToken }` |
| GET/PUT/DELETE | `/api/profiles/:id` | `Bearer <editToken>` | own profile |
| GET | `/api/profiles/:id/matches` | `Bearer` | candidates with confidence, checks and request state |
| POST | `/api/profiles/:id/requests` | `Bearer` | `{ to }`: "that's my twin" |
| DELETE | `/api/profiles/:id/requests/:to` | `Bearer` | undo |
| GET | `/api/config` | none | `{ totalProfiles }` |
| GET | `/api/stats` | none | totals, found pairs, people per continent and country (small groups folded into "Other"; cached 60 s) |

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | HTTP port |
| `DATABASE_PATH` | `./data/twins.db` | SQLite file. **Must be on persistent storage in production.** |
| `TRUST_PROXY` | unset | `1` behind a platform proxy (Fly, Render, Railway, nginx), so rate limiting sees real IPs |
| `PURGE_AFTER_DAYS` | `180` | Delete profiles not updated for this long |
| `STATS_MIN_COUNT` | `2` | In the public stats, countries with fewer people than this are grouped under "Other countries" (continents are always shown) |
| `ADMIN_TOKEN` | – | If set, enables `GET /api/admin/diagnostics` (send `Authorization: Bearer <token>`): aggregate matching health only (fill rates, place formats, best-candidate score histogram, request counts). Unset = endpoint returns 404 |

`npm start` and `npm run dev` read a `.env` file automatically (see `.env.example`).

## Hosting

It's one stateful container (SQLite), so you need a host with a **persistent disk**. The heavy OCR runs in users' browsers, so the server stays tiny.

### Option A: Fly.io (what this repo uses)

Live at **https://spotifytwin.fly.dev**: app `spotifytwin` in the personal org, region `arn` (Stockholm), with a 1 GB volume `twin_data` mounted at `/data`.

**Deploys are automatic:** `.github/workflows/fly-deploy.yml` runs the tests and then `flyctl deploy --remote-only` on every push to `main`. You can also run it by hand from the Actions tab ("Run workflow"). It needs one repo secret, `FLY_API_TOKEN`:

1. Create a deploy token for the app at https://fly.io/apps/spotifytwin/tokens, or with:
   ```bash
   fly tokens create deploy -a spotifytwin
   ```
2. Add it at GitHub → repo **Settings → Secrets and variables → Actions → New repository secret**, named `FLY_API_TOKEN`.

Manual deploy from a machine with flyctl:
```bash
fly deploy
```

Keep it to **one machine**: SQLite on a volume can't be shared between machines. One small machine handles a Wrapped-week spike fine for this workload. Matching is an in-memory scan of all profiles, which is fast up to ~100k.

Backups:
```bash
fly ssh sftp get /data/twins.db ./backup.db -a spotifytwin
```
Fly also takes daily volume snapshots (kept 5 days).

Setting it up from scratch elsewhere: `fly apps create <name>`, then `fly volumes create twin_data --size 1 --region <region> -a <name>`, then set `app` in `fly.toml` and deploy.

### Option B: Render or Railway

- **Render**: create a Web Service with the Docker runtime and a **Persistent Disk** at `/data` (paid instances only). Set `TRUST_PROXY=1`.
- **Railway**: deploy from GitHub (it uses the Dockerfile), add a **Volume** at `/data`, and set `TRUST_PROXY=1`.

### Option C: Your own VPS or a university server

```bash
docker build -t audio-twin-finder .
```

```bash
docker run -d --name twins --restart unless-stopped -p 3000:3000 -v twin_data:/data -e TRUST_PROXY=1 audio-twin-finder
```

Put Caddy in front for automatic HTTPS:

```
twins.example.com {
  reverse_proxy localhost:3000
}
```

### Not a good fit as-is

Vercel, Netlify and Cloudflare Workers have no persistent disk. You'd need to swap `server/db.js` for a hosted database (Postgres, Turso/libSQL, D1). The data layer is one small file to make that easy.

## Ideas for later

- Email or push notifications when your twin shows up (currently you check back via the private link).
- More OCR languages: Wrapped is localized, so add `@tesseract.js-data/<lang>` models and translated regexes in `public/js/parse.js`.
- A shareable "we found each other" story card.

## Location matching

Twin clues say the twin is "close to" a city, while people type their own location however they like ("Round Rock, TX", "st louis", "Jacksonville flordia", "Colombo, SriLanka"). Both are looked up in a world city list (`data/cities.tsv.gz`: GeoNames cities with 1,000+ people, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), via the `all-the-cities` package) and compared by distance: within 30 km counts as a match, within 80 km as nearby. The parser also handles US states, Canadian provinces, Australian states and UK nations; country names in ~30 languages; small typos; and twin clues cut off by line wrapping in the screenshot ("Seoul, South"). A country guessed from a bare city name counts less than one the person wrote.

Rebuild the city file with `npm run build:cities`.
