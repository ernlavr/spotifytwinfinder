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
    CREATE TABLE IF NOT EXISTS groups (
      code        TEXT PRIMARY KEY,
      name        TEXT NOT NULL,
      created_at  TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS profiles (
      id               TEXT PRIMARY KEY,
      edit_token_hash  TEXT NOT NULL,
      display_name     TEXT NOT NULL,
      contact          TEXT NOT NULL DEFAULT '',
      pool             TEXT NOT NULL DEFAULT '',  -- '' = public pool, otherwise a group code
      artists          TEXT NOT NULL DEFAULT '[]',
      tracks           TEXT NOT NULL DEFAULT '[]',
      genres           TEXT NOT NULL DEFAULT '[]',
      minutes          INTEGER,
      source           TEXT NOT NULL DEFAULT 'manual',
      created_at       TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at       TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS profiles_pool ON profiles(pool);
  `);

  const stmt = {
    insertProfile: db.prepare(`
      INSERT INTO profiles (id, edit_token_hash, display_name, contact, pool, artists, tracks, genres, minutes, source)
      VALUES (@id, @edit_token_hash, @display_name, @contact, @pool, @artists, @tracks, @genres, @minutes, @source)
    `),
    updateProfile: db.prepare(`
      UPDATE profiles SET display_name = @display_name, contact = @contact, pool = @pool,
        artists = @artists, tracks = @tracks, genres = @genres, minutes = @minutes,
        source = @source, updated_at = datetime('now')
      WHERE id = @id
    `),
    getProfile: db.prepare('SELECT * FROM profiles WHERE id = ?'),
    deleteProfile: db.prepare('DELETE FROM profiles WHERE id = ?'),
    profilesInPool: db.prepare('SELECT * FROM profiles WHERE pool = ? ORDER BY updated_at DESC LIMIT ?'),
    countPool: db.prepare('SELECT COUNT(*) AS n FROM profiles WHERE pool = ?'),
    countAll: db.prepare('SELECT COUNT(*) AS n FROM profiles'),
    insertGroup: db.prepare('INSERT INTO groups (code, name) VALUES (?, ?)'),
    getGroup: db.prepare('SELECT * FROM groups WHERE code = ?'),
  };

  const toRow = (p) => ({
    id: p.id,
    edit_token_hash: p.editTokenHash,
    display_name: p.displayName,
    contact: p.contact,
    pool: p.pool,
    artists: JSON.stringify(p.artists),
    tracks: JSON.stringify(p.tracks),
    genres: JSON.stringify(p.genres),
    minutes: p.minutes,
    source: p.source,
  });

  const fromRow = (r) =>
    r && {
      id: r.id,
      editTokenHash: r.edit_token_hash,
      displayName: r.display_name,
      contact: r.contact,
      pool: r.pool,
      artists: JSON.parse(r.artists),
      tracks: JSON.parse(r.tracks),
      genres: JSON.parse(r.genres),
      minutes: r.minutes,
      source: r.source,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    };

  return {
    raw: db,
    insertProfile: (p) => stmt.insertProfile.run(toRow(p)),
    updateProfile: (p) => stmt.updateProfile.run(toRow(p)),
    getProfile: (id) => fromRow(stmt.getProfile.get(id)),
    deleteProfile: (id) => stmt.deleteProfile.run(id).changes > 0,
    // Matching is done in memory. Fine up to tens of thousands of profiles per pool.
    profilesInPool: (pool, limit = 50000) => stmt.profilesInPool.all(pool, limit).map(fromRow),
    countPool: (pool) => stmt.countPool.get(pool).n,
    countAll: () => stmt.countAll.get().n,
    insertGroup: (code, name) => stmt.insertGroup.run(code, name),
    getGroup: (code) => stmt.getGroup.get(code),
  };
}
