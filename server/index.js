import { createApp } from './app.js';
import { openDatabase } from './db.js';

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
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close(() => {
      db.raw.close();
      process.exit(0);
    });
  });
}
