// Runs the full admin diagnostics in a separate thread with its own database
// connection, so comparing everyone with everyone (millions of pairs) uses a
// spare CPU core instead of stalling the server for visitors.
import { parentPort, workerData } from 'node:worker_threads';
import { openDatabase } from './db.js';
import { computeDiagnostics } from './diagnostics.js';

const db = openDatabase(workerData.file);
try {
  parentPort.postMessage({ data: computeDiagnostics(db) });
} finally {
  db.raw.close();
}
