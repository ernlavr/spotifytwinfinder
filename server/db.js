import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';

const DB_PATH = process.env.DATABASE_PATH || path.resolve('data', 'twins.db');

export function openDatabase(file = DB_PATH) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');

  db.exec(`
    CREATE TABLE IF NOT EXISTS twin_profiles (
      id               TEXT PRIMARY KEY,
      edit_token_hash  TEXT NOT NULL,
      display_name     TEXT NOT NULL,
      contact          TEXT NOT NULL DEFAULT '',
      self             TEXT NOT NULL,   -- JSON: facts about the person
      twin             TEXT NOT NULL,   -- JSON: clues Wrapped showed about their twin
      created_at       TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at       TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- "I think you're my twin". Two rows in opposite directions = confirmed.
    CREATE TABLE IF NOT EXISTS twin_requests (
      from_id     TEXT NOT NULL REFERENCES twin_profiles(id) ON DELETE CASCADE,
      to_id       TEXT NOT NULL REFERENCES twin_profiles(id) ON DELETE CASCADE,
      created_at  TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (from_id, to_id)
    );
    CREATE INDEX IF NOT EXISTS twin_requests_to ON twin_requests(to_id);

    -- Anonymous share-button clicks: which button, where on the page, when.
    -- Nothing about who clicked (no profile, IP or browser details).
    CREATE TABLE IF NOT EXISTS share_events (
      id          INTEGER PRIMARY KEY,
      platform    TEXT NOT NULL,   -- x, whatsapp, native, tiktok-instagram, copy-link, ...
      placement   TEXT NOT NULL,   -- no-match (in the "isn't here yet" card) or results
      created_at  TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- People who chose to see, and be seen by, others with similar music taste.
    CREATE TABLE IF NOT EXISTS taste_open (
      profile_id  TEXT PRIMARY KEY REFERENCES twin_profiles(id) ON DELETE CASCADE,
      created_at  TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- "Connect" between music friends. Two rows in opposite directions = connected.
    -- Kept apart from twin_requests so the twin counter only counts twins.
    CREATE TABLE IF NOT EXISTS friend_requests (
      from_id     TEXT NOT NULL REFERENCES twin_profiles(id) ON DELETE CASCADE,
      to_id       TEXT NOT NULL REFERENCES twin_profiles(id) ON DELETE CASCADE,
      created_at  TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (from_id, to_id)
    );
    CREATE INDEX IF NOT EXISTS friend_requests_to ON friend_requests(to_id);
  `);

  const stmt = {
    insert: db.prepare(`
      INSERT INTO twin_profiles (id, edit_token_hash, display_name, contact, self, twin)
      VALUES (@id, @edit_token_hash, @display_name, @contact, @self, @twin)
    `),
    update: db.prepare(`
      UPDATE twin_profiles SET display_name = @display_name, contact = @contact,
        self = @self, twin = @twin, updated_at = datetime('now')
      WHERE id = @id
    `),
    get: db.prepare('SELECT * FROM twin_profiles WHERE id = ?'),
    all: db.prepare('SELECT * FROM twin_profiles'),
    remove: db.prepare('DELETE FROM twin_profiles WHERE id = ?'),
    count: db.prepare('SELECT COUNT(*) AS n FROM twin_profiles'),
    purge: db.prepare("DELETE FROM twin_profiles WHERE updated_at < datetime('now', ?)"),
    addRequest: db.prepare('INSERT OR IGNORE INTO twin_requests (from_id, to_id) VALUES (?, ?)'),
    removeRequest: db.prepare('DELETE FROM twin_requests WHERE from_id = ? AND to_id = ?'),
    requestsFrom: db.prepare('SELECT to_id FROM twin_requests WHERE from_id = ?'),
    requestsTo: db.prepare('SELECT from_id FROM twin_requests WHERE to_id = ?'),
    addShare: db.prepare('INSERT INTO share_events (platform, placement) VALUES (?, ?)'),
    twinPairList: db.prepare(`
      SELECT a.from_id AS a, a.to_id AS b FROM twin_requests a
      JOIN twin_requests b ON a.from_id = b.to_id AND a.to_id = b.from_id
    `),
    tasteOpenAll: db.prepare('SELECT profile_id FROM taste_open'),
    tasteOn: db.prepare('INSERT OR IGNORE INTO taste_open (profile_id) VALUES (?)'),
    tasteOff: db.prepare('DELETE FROM taste_open WHERE profile_id = ?'),
    addFriend: db.prepare('INSERT OR IGNORE INTO friend_requests (from_id, to_id) VALUES (?, ?)'),
    removeFriend: db.prepare('DELETE FROM friend_requests WHERE from_id = ? AND to_id = ?'),
    removeAllFriends: db.prepare('DELETE FROM friend_requests WHERE from_id = @id OR to_id = @id'),
    friendsFrom: db.prepare('SELECT to_id FROM friend_requests WHERE from_id = ?'),
    friendsTo: db.prepare('SELECT from_id FROM friend_requests WHERE to_id = ?'),
    friendRequestCount: db.prepare('SELECT COUNT(*) AS n FROM friend_requests'),
    friendPairs: db.prepare(`
      SELECT COUNT(*) AS n FROM friend_requests a
      JOIN friend_requests b ON a.from_id = b.to_id AND a.to_id = b.from_id
      WHERE a.from_id < a.to_id
    `),
    mutualPairs: db.prepare(`
      SELECT COUNT(*) AS n FROM twin_requests a
      JOIN twin_requests b ON a.from_id = b.to_id AND a.to_id = b.from_id
      WHERE a.from_id < a.to_id
    `),
  };

  const toRow = (p) => ({
    id: p.id,
    edit_token_hash: p.editTokenHash,
    display_name: p.displayName,
    contact: p.contact,
    self: JSON.stringify(p.self),
    twin: JSON.stringify(p.twin),
  });

  const fromRow = (r) =>
    r && {
      id: r.id,
      editTokenHash: r.edit_token_hash,
      displayName: r.display_name,
      contact: r.contact,
      self: JSON.parse(r.self),
      twin: JSON.parse(r.twin),
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    };

  // Every results page scans everyone, so keep the parsed list in memory.
  // A write swaps just the one profile into a new list: the other profile
  // objects stay the same, so caches keyed by them (artist keys etc.) stay
  // warm. Callers must not modify the returned objects.
  let everyone = null;
  let tasteOpen = null; // Set of ids; deleting a profile removes its row too
  const reload = (result) => {
    everyone = null;
    tasteOpen = null;
    return result;
  };
  const swapIn = (id, result) => {
    if (everyone) {
      const fresh = fromRow(stmt.get.get(id));
      const rest = everyone.filter((p) => p.id !== id);
      everyone = fresh ? [...rest, fresh] : rest;
    }
    return result;
  };
  const dropOut = (id, result) => {
    if (everyone) everyone = everyone.filter((p) => p.id !== id);
    tasteOpen = null;
    return result;
  };

  return {
    raw: db,
    insertProfile: (p) => swapIn(p.id, stmt.insert.run(toRow(p))),
    updateProfile: (p) => swapIn(p.id, stmt.update.run(toRow(p))),
    getProfile: (id) => fromRow(stmt.get.get(id)),
    // Matching scans everyone in memory: fine up to ~100k profiles.
    allProfiles: () => (everyone ??= stmt.all.all().map(fromRow)),
    deleteProfile: (id) => dropOut(id, stmt.remove.run(id).changes > 0),
    countProfiles: () => stmt.count.get().n,
    purgeOlderThan: (days) => reload(stmt.purge.run(`-${Number(days)} days`).changes),
    addRequest: (from, to) => stmt.addRequest.run(from, to),
    removeRequest: (from, to) => stmt.removeRequest.run(from, to),
    requestsFrom: (id) => new Set(stmt.requestsFrom.all(id).map((r) => r.to_id)),
    requestsTo: (id) => new Set(stmt.requestsTo.all(id).map((r) => r.from_id)),
    countMutualPairs: () => stmt.mutualPairs.get().n,
    twinPairs: () => {
      const out = new Set();
      for (const r of stmt.twinPairList.all()) out.add(`${r.a}|${r.b}`);
      return out;
    },
    tasteOpenIds: () => (tasteOpen ??= new Set(stmt.tasteOpenAll.all().map((r) => r.profile_id))),
    // Turning it off also drops the person's music-friend requests and connections.
    setTasteOpen: db.transaction((id, open) => {
      tasteOpen = null;
      if (open) stmt.tasteOn.run(id);
      else {
        stmt.tasteOff.run(id);
        stmt.removeAllFriends.run({ id });
      }
    }),
    addFriend: (from, to) => stmt.addFriend.run(from, to),
    removeFriend: (from, to) => stmt.removeFriend.run(from, to),
    friendsFrom: (id) => new Set(stmt.friendsFrom.all(id).map((r) => r.to_id)),
    friendsTo: (id) => new Set(stmt.friendsTo.all(id).map((r) => r.from_id)),
    countFriendRequests: () => stmt.friendRequestCount.get().n,
    countFriendPairs: () => stmt.friendPairs.get().n,
    addShareEvent: (platform, placement) => stmt.addShare.run(platform, placement),
    shareStats: () => ({
      total: db.prepare('SELECT COUNT(*) AS n FROM share_events').get().n,
      last24h: db.prepare("SELECT COUNT(*) AS n FROM share_events WHERE created_at > datetime('now', '-1 day')").get().n,
      byPlatform: Object.fromEntries(db.prepare('SELECT platform, COUNT(*) AS n FROM share_events GROUP BY platform ORDER BY n DESC').all().map((r) => [r.platform, r.n])),
      byPlacement: Object.fromEntries(db.prepare('SELECT placement, COUNT(*) AS n FROM share_events GROUP BY placement ORDER BY n DESC').all().map((r) => [r.placement, r.n])),
      perHourLast48h: db.prepare(`SELECT strftime('%Y-%m-%d %H:00', created_at) AS hour, COUNT(*) AS n FROM share_events
        WHERE created_at > datetime('now', '-2 days') GROUP BY hour ORDER BY hour`).all(),
    }),
  };
}
