// Runs slow everyone-against-everyone jobs in a separate thread with its own
// database connection, so they use a spare CPU core instead of stalling the
// server for visitors. workerData.task picks the job.
import { parentPort, workerData } from 'node:worker_threads';
import { openDatabase } from './db.js';
import { computeDiagnostics } from './diagnostics.js';
import { countPotentialPairs } from './potential.js';

const db = openDatabase(workerData.file);
try {
  const data = workerData.task === 'potential'
    ? countPotentialPairs(db.allProfiles(), db.twinPairs())
    : computeDiagnostics(db);
  parentPort.postMessage({ data });
} finally {
  db.raw.close();
}
