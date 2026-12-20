import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';

let dbInstance: DatabaseSync | null = null;

export function getDb(): DatabaseSync {
  if (dbInstance) return dbInstance;

  const dir = path.dirname(config.dbPath);
  fs.mkdirSync(dir, { recursive: true });
  fs.mkdirSync(config.uploadDir, { recursive: true });

  const db = new DatabaseSync(config.dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS rooms (
      code TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      theme TEXT NOT NULL DEFAULT 'classic',
      status TEXT NOT NULL DEFAULT 'waiting',
      source_type TEXT NOT NULL DEFAULT 'none',
      media_url TEXT,
      media_name TEXT,
      media_mime TEXT,
      media_size INTEGER,
      subtitle_url TEXT,
      youtube_id TEXT,
      is_playing INTEGER NOT NULL DEFAULT 0,
      playback_time REAL NOT NULL DEFAULT 0,
      playback_rate REAL NOT NULL DEFAULT 1,
      last_state_at INTEGER NOT NULL,
      seq INTEGER NOT NULL DEFAULT 0,
      movie_started_at TEXT,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS participants (
      id TEXT PRIMARY KEY,
      room_code TEXT NOT NULL,
      session_token TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL,
      avatar_id TEXT NOT NULL DEFAULT 'violet',
      accent_color TEXT NOT NULL DEFAULT '#8b5cf6',
      is_host INTEGER NOT NULL DEFAULT 0,
      is_ready INTEGER NOT NULL DEFAULT 0,
      is_online INTEGER NOT NULL DEFAULT 0,
      socket_id TEXT,
      camera_on INTEGER NOT NULL DEFAULT 0,
      mic_on INTEGER NOT NULL DEFAULT 0,
      joined_at TEXT NOT NULL,
      last_seen_at TEXT NOT NULL,
      FOREIGN KEY (room_code) REFERENCES rooms(code) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_participants_room ON participants(room_code);
    CREATE INDEX IF NOT EXISTS idx_participants_token ON participants(session_token);

    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      room_code TEXT NOT NULL,
      participant_id TEXT,
      display_name TEXT NOT NULL,
      avatar_id TEXT NOT NULL DEFAULT 'violet',
      content TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'chat',
      created_at TEXT NOT NULL,
      FOREIGN KEY (room_code) REFERENCES rooms(code) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_messages_room ON messages(room_code, created_at);

    CREATE TABLE IF NOT EXISTS uploads (
      id TEXT PRIMARY KEY,
      room_code TEXT NOT NULL,
      filename TEXT NOT NULL UNIQUE,
      original_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      kind TEXT NOT NULL DEFAULT 'video',
      uploaded_by TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (room_code) REFERENCES rooms(code) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_uploads_room ON uploads(room_code);

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);

    CREATE TABLE IF NOT EXISTS auth_sessions (
      token TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_auth_sessions_user ON auth_sessions(user_id);
  `);

  // Reset online flags after server restart
  db.exec('UPDATE participants SET is_online = 0, socket_id = NULL;');

  dbInstance = db;
  return db;
}

export function closeDb(): void {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}
