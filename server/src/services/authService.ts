import crypto from 'node:crypto';
import { v4 as uuidv4 } from 'uuid';
import { getDb } from '../db/database.js';
import { sanitizeDisplayName } from '../utils/sanitize.js';

export interface PublicUser {
  id: string;
  name: string;
  email: string;
  createdAt: string;
}

interface UserRow {
  id: string;
  name: string;
  email: string;
  password_hash: string;
  created_at: string;
}

const SESSION_DAYS = 30;

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, stored: string): boolean {
  const [salt, keyHex] = stored.split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

function createSession(userId: string): string {
  const db = getDb();
  const token = crypto.randomBytes(32).toString('base64url');
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_DAYS * 86_400_000).toISOString();
  db.prepare(
    'INSERT INTO auth_sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)'
  ).run(token, userId, now.toISOString(), expiresAt);
  return token;
}

function toPublicUser(row: UserRow): PublicUser {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    createdAt: row.created_at,
  };
}

export const authService = {
  signup(input: { name: string; email: string; password: string }):
    | { ok: true; user: PublicUser; token: string }
    | { ok: false; status: number; error: string } {
    const db = getDb();
    const email = input.email.trim().toLowerCase();
    const name = sanitizeDisplayName(input.name);
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return { ok: false, status: 400, error: 'Please enter a valid email address.' };
    }
    if (input.password.length < 6) {
      return { ok: false, status: 400, error: 'Password must be at least 6 characters.' };
    }

    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (existing) {
      return { ok: false, status: 409, error: 'An account with this email already exists.' };
    }

    const id = uuidv4();
    const createdAt = new Date().toISOString();
    const passwordHash = hashPassword(input.password);

    db.prepare(
      'INSERT INTO users (id, name, email, password_hash, created_at) VALUES (?, ?, ?, ?, ?)'
    ).run(id, name, email, passwordHash, createdAt);

    const token = createSession(id);
    return {
      ok: true,
      user: { id, name, email, createdAt },
      token,
    };
  },

  signin(input: { email: string; password: string }):
    | { ok: true; user: PublicUser; token: string }
    | { ok: false; status: number; error: string } {
    const db = getDb();
    const email = input.email.trim().toLowerCase();
    const row = db.prepare('SELECT * FROM users WHERE email = ?').get(email) as UserRow | undefined;
    if (!row || !verifyPassword(input.password, row.password_hash)) {
      return { ok: false, status: 401, error: 'Invalid email or password.' };
    }

    const token = createSession(row.id);
    return { ok: true, user: toPublicUser(row), token };
  },

  getUserByToken(token: string | null | undefined): PublicUser | null {
    if (!token || token.length < 16) return null;
    const db = getDb();
    const row = db
      .prepare(
        `SELECT u.* FROM auth_sessions s
         JOIN users u ON u.id = s.user_id
         WHERE s.token = ? AND s.expires_at > ?`
      )
      .get(token, new Date().toISOString()) as UserRow | undefined;
    return row ? toPublicUser(row) : null;
  },

  signout(token: string | null | undefined): void {
    if (!token) return;
    const db = getDb();
    db.prepare('DELETE FROM auth_sessions WHERE token = ?').run(token);
  },
};
