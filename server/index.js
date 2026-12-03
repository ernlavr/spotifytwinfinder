import { createApp } from './app.js';
import { openDatabase } from './db.js';
import { parsePlace } from './geo.js';

const db = openDatabase();
const app = createApp(db);
const port = Number(process.env.PORT) || 3000;

// Personal data shouldn't live forever: drop profiles nobody has touched in a while.
const purgeDays = Number(process.env.PURGE_AFTER_DAYS) || 180;
const purge = () => {
  const n = db.purgeOlderThan(purgeDays);
  if (n) console.log(`Purged ${n} profiles older than ${purgeDays} days`);
};
purge();
setInterval(purge, 24 * 60 * 60 * 1000).unref();

const server = app.listen(port, () => {
  console.log(`Audio Twin Finder listening on http://localhost:${port}`);
  warmPlaceCache();
});

// Reading every typed place against the city list takes a second or more of CPU
// for a few thousand profiles: far longer on a small shared machine. Do it in
// small slices right after start, so requests (and Fly's health check) are
// answered in between instead of the first visitors waiting for all of it.
function warmPlaceCache() {
  const profiles = db.allProfiles();
  const started = Date.now();
  let i = 0;
  const slice = () => {
    const end = Math.min(i + 20, profiles.length);
    for (; i < end; i++) {
      try {
        parsePlace(profiles[i].self?.place);
        parsePlace(profiles[i].twin?.place, { cityFirst: true });
      } catch (err) {
        console.error('Warm-up skipped a profile:', err); // never crash the server over one entry
      }
    }
    if (i < profiles.length) setImmediate(slice);
    else console.log(`Read ${profiles.length} profiles' places in ${Date.now() - started} ms`);
  };
  setImmediate(slice);
}

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close(() => {
      db.raw.close();
      process.exit(0);
    });
  });
}
