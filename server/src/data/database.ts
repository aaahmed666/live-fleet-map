import { DatabaseSync } from "node:sqlite";

export type Database = DatabaseSync;

export function openDatabase(path: string): Database {
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('dispatcher', 'viewer')),
      salt BLOB NOT NULL,
      password_hash BLOB NOT NULL
    ) STRICT;

    CREATE TABLE IF NOT EXISTS sessions (
      key TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      csrf_token TEXT NOT NULL,
      expires_at INTEGER NOT NULL
    ) STRICT;

    CREATE TABLE IF NOT EXISTS drivers (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      plate TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('available', 'to_pickup', 'on_trip')),
      version INTEGER NOT NULL,
      lat REAL NOT NULL,
      lng REAL NOT NULL
    ) STRICT;

    CREATE TABLE IF NOT EXISTS ride_audit (
      id INTEGER PRIMARY KEY,
      at INTEGER NOT NULL,
      actor TEXT NOT NULL,
      driver_id TEXT NOT NULL REFERENCES drivers(id),
      from_status TEXT NOT NULL,
      to_status TEXT NOT NULL,
      version INTEGER NOT NULL
    ) STRICT;
  `);
  return db;
}

export function transaction<T>(db: Database, work: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = work();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
