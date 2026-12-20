import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { v4 as uuidv4 } from 'uuid';
import { config } from '../config.js';
import { getDb } from '../db/database.js';
import {
  generateRoomCode,
  isValidUploadFilename,
  normalizeRoomCode,
  sanitizeDisplayName,
  sanitizeText,
} from '../utils/sanitize.js';

export type CinemaThemeId =
  | 'classic'
  | 'luxury'
  | 'space'
  | 'cyberpunk'
  | 'romantic'
  | 'minimal';

export const ALLOWED_THEMES: CinemaThemeId[] = [
  'classic',
  'luxury',
  'space',
  'cyberpunk',
  'romantic',
  'minimal',
];

export type RoomStatus = 'waiting' | 'countdown' | 'playing' | 'closed';
export type MediaSourceType = 'none' | 'upload' | 'youtube';

export interface ParticipantRecord {
  id: string;
  displayName: string;
  avatarId: string;
  accentColor: string;
  isHost: boolean;
  isReady: boolean;
  isOnline: boolean;
  cameraOn: boolean;
  micOn: boolean;
  joinedAt: string;
}

export interface MediaRecord {
  sourceType: MediaSourceType;
  mediaUrl: string | null;
  mediaName: string | null;
  mediaMime: string | null;
  mediaSize: number | null;
  subtitleUrl: string | null;
  youtubeId: string | null;
  isPlaying: boolean;
  playbackTime: number;
  playbackRate: number;
  lastStateAt: number;
  seq: number;
}

export interface RoomSnapshot {
  code: string;
  title: string;
  theme: CinemaThemeId;
  status: RoomStatus;
  createdAt: string;
  expiresAt: string;
  movieStartedAt: string | null;
  maxParticipants: 2;
  participants: ParticipantRecord[];
  media: MediaRecord;
  serverTime: number;
}

export interface ChatMessageRecord {
  id: string;
  roomCode: string;
  participantId: string | null;
  displayName: string;
  avatarId: string;
  content: string;
  kind: 'chat' | 'system' | 'reaction';
  createdAt: string;
}

interface RoomRow {
  code: string;
  title: string;
  theme: CinemaThemeId;
  status: RoomStatus;
  source_type: MediaSourceType;
  media_url: string | null;
  media_name: string | null;
  media_mime: string | null;
  media_size: number | null;
  subtitle_url: string | null;
  youtube_id: string | null;
  is_playing: number;
  playback_time: number;
  playback_rate: number;
  last_state_at: number;
  seq: number;
  movie_started_at: string | null;
  created_at: string;
  expires_at: string;
  updated_at: string;
}

interface ParticipantRow {
  id: string;
  room_code: string;
  session_token: string;
  display_name: string;
  avatar_id: string;
  accent_color: string;
  is_host: number;
  is_ready: number;
  is_online: number;
  socket_id: string | null;
  camera_on: number;
  mic_on: number;
  joined_at: string;
  last_seen_at: string;
}

interface MessageRow {
  id: string;
  room_code: string;
  participant_id: string | null;
  display_name: string;
  avatar_id: string;
  content: string;
  kind: 'chat' | 'system' | 'reaction';
  created_at: string;
}

function mapParticipant(row: ParticipantRow): ParticipantRecord {
  return {
    id: row.id,
    displayName: row.display_name,
    avatarId: row.avatar_id,
    accentColor: row.accent_color,
    isHost: Boolean(row.is_host),
    isReady: Boolean(row.is_ready),
    isOnline: Boolean(row.is_online),
    cameraOn: Boolean(row.camera_on),
    micOn: Boolean(row.mic_on),
    joinedAt: row.joined_at,
  };
}

function getEffectivePlaybackTime(row: RoomRow, nowMs: number): number {
  if (!row.is_playing) return row.playback_time;
  const elapsedSec = Math.max(0, (nowMs - row.last_state_at) / 1000);
  return row.playback_time + elapsedSec * row.playback_rate;
}

function buildSnapshot(row: RoomRow, participants: ParticipantRow[]): RoomSnapshot {
  const nowMs = Date.now();
  return {
    code: row.code,
    title: row.title,
    theme: row.theme,
    status: row.status,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    movieStartedAt: row.movie_started_at,
    maxParticipants: 2,
    participants: participants.map(mapParticipant),
    media: {
      sourceType: row.source_type,
      mediaUrl: row.media_url,
      mediaName: row.media_name,
      mediaMime: row.media_mime,
      mediaSize: row.media_size,
      subtitleUrl: row.subtitle_url,
      youtubeId: row.youtube_id,
      isPlaying: Boolean(row.is_playing),
      playbackTime: getEffectivePlaybackTime(row, nowMs),
      playbackRate: row.playback_rate,
      lastStateAt: nowMs,
      seq: row.seq,
    },
    serverTime: nowMs,
  };
}

function isExpired(expiresAt: string): boolean {
  return new Date(expiresAt).getTime() <= Date.now();
}

function createUniqueRoomCode(): string {
  const db = getDb();
  const stmt = db.prepare('SELECT 1 FROM rooms WHERE code = ?');
  for (let attempt = 0; attempt < 15; attempt++) {
    const code = generateRoomCode(6);
    if (!stmt.get(code)) return code;
  }
  return generateRoomCode(8);
}

function generateSessionToken(): string {
  return crypto.randomBytes(24).toString('base64url');
}

function deleteUploadFileSafe(filename: string): void {
  if (!isValidUploadFilename(filename)) return;
  const resolved = path.resolve(config.uploadDir, filename);
  if (!resolved.startsWith(config.uploadDir + path.sep)) return;
  try {
    if (fs.existsSync(resolved)) {
      fs.unlinkSync(resolved);
    }
  } catch (err) {
    console.warn(`[cleanup] Could not remove ${filename}:`, (err as Error).message);
  }
}

export const roomService = {
  createRoom(input: {
    displayName: string;
    avatarId?: string;
    accentColor?: string;
    title?: string;
    theme?: CinemaThemeId;
  }): { room: RoomSnapshot; participant: ParticipantRecord; sessionToken: string } {
    const db = getDb();
    const code = createUniqueRoomCode();
    const now = new Date();
    const nowIso = now.toISOString();
    const nowMs = now.getTime();
    const expiresAt = new Date(nowMs + config.roomExpiryHours * 3600_000).toISOString();

    const title = sanitizeText(input.title || 'Private Screening', 60) || 'Private Screening';
    const theme: CinemaThemeId =
      input.theme && ALLOWED_THEMES.includes(input.theme) ? input.theme : 'classic';
    const displayName = sanitizeDisplayName(input.displayName);
    const avatarId = sanitizeText(input.avatarId || 'violet', 24) || 'violet';
    const accentColor = /^#[0-9a-fA-F]{6}$/.test(input.accentColor || '')
      ? (input.accentColor as string)
      : '#8b5cf6';

    const participantId = uuidv4();
    const sessionToken = generateSessionToken();

    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare(
        `INSERT INTO rooms (code, title, theme, status, source_type, is_playing, playback_time, playback_rate, last_state_at, seq, created_at, expires_at, updated_at)
         VALUES (?, ?, ?, 'waiting', 'none', 0, 0, 1, ?, 0, ?, ?, ?)`
      ).run(code, title, theme, nowMs, nowIso, expiresAt, nowIso);

      db.prepare(
        `INSERT INTO participants (id, room_code, session_token, display_name, avatar_id, accent_color, is_host, is_ready, is_online, joined_at, last_seen_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, 0, 0, ?, ?)`
      ).run(participantId, code, sessionToken, displayName, avatarId, accentColor, nowIso, nowIso);

      db.prepare(
        `INSERT INTO messages (id, room_code, participant_id, display_name, avatar_id, content, kind, created_at)
         VALUES (?, ?, NULL, 'CINORA', 'violet', ?, 'system', ?)`
      ).run(uuidv4(), code, `${displayName} opened the screening room.`, nowIso);

      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    const room = this.getRoomSnapshot(code)!;
    const participant = room.participants.find((p) => p.id === participantId)!;
    return { room, participant, sessionToken };
  },

  validateRoom(rawCode: string, sessionToken?: string | null) {
    const db = getDb();
    const code = normalizeRoomCode(rawCode);
    if (!code || code.length < 4) {
      return { exists: false, code, reason: 'Invalid room code format.' };
    }

    const row = db.prepare('SELECT * FROM rooms WHERE code = ?').get(code) as RoomRow | undefined;
    if (!row) {
      return { exists: false, code, reason: 'Room not found. Double-check the code.' };
    }
    if (isExpired(row.expires_at) || row.status === 'closed') {
      return { exists: false, code, reason: 'This screening room has expired or closed.' };
    }

    const participants = db
      .prepare('SELECT * FROM participants WHERE room_code = ? ORDER BY joined_at ASC')
      .all(code) as unknown as ParticipantRow[];

    const canRejoin = Boolean(
      sessionToken && participants.some((p) => p.session_token === sessionToken)
    );
    const isFull = participants.length >= 2 && !canRejoin;

    return {
      exists: true,
      code: row.code,
      title: row.title,
      theme: row.theme,
      status: row.status,
      participantCount: participants.length,
      maxParticipants: 2 as const,
      isFull,
      canRejoin,
      expiresAt: row.expires_at,
      reason: isFull
        ? 'This private room is full (2/2 seats occupied).'
        : undefined,
    };
  },

  joinRoom(input: {
    code: string;
    displayName: string;
    avatarId?: string;
    accentColor?: string;
    sessionToken?: string | null;
  }):
    | { ok: true; room: RoomSnapshot; participant: ParticipantRecord; sessionToken: string; rejoined: boolean }
    | { ok: false; status: number; code: string; error: string } {
    const db = getDb();
    const code = normalizeRoomCode(input.code);
    if (!code || code.length < 4) {
      return { ok: false, status: 400, code: 'INVALID_CODE', error: 'Invalid room code.' };
    }

    const displayName = sanitizeDisplayName(input.displayName);
    const avatarId = sanitizeText(input.avatarId || 'azure', 24) || 'azure';
    const accentColor = /^#[0-9a-fA-F]{6}$/.test(input.accentColor || '')
      ? (input.accentColor as string)
      : '#38bdf8';
    const nowIso = new Date().toISOString();

    db.exec('BEGIN IMMEDIATE');
    try {
      const row = db.prepare('SELECT * FROM rooms WHERE code = ?').get(code) as RoomRow | undefined;
      if (!row || isExpired(row.expires_at) || row.status === 'closed') {
        db.exec('ROLLBACK');
        return {
          ok: false,
          status: 404,
          code: 'ROOM_NOT_FOUND',
          error: 'Room not found or has expired.',
        };
      }

      const participants = db
        .prepare('SELECT * FROM participants WHERE room_code = ? ORDER BY joined_at ASC')
        .all(code) as unknown as ParticipantRow[];

      // Allow seamless rejoin if presenting a valid existing participant token
      if (input.sessionToken) {
        const existing = participants.find((p) => p.session_token === input.sessionToken);
        if (existing) {
          db.prepare(
            'UPDATE participants SET display_name = ?, avatar_id = ?, accent_color = ?, last_seen_at = ? WHERE id = ?'
          ).run(displayName, avatarId, accentColor, nowIso, existing.id);
          db.exec('COMMIT');
          const room = this.getRoomSnapshot(code)!;
          const participant = room.participants.find((p) => p.id === existing.id)!;
          return {
            ok: true,
            room,
            participant,
            sessionToken: existing.session_token,
            rejoined: true,
          };
        }
      }

      // Strictly enforce two-person private cinema limit
      if (participants.length >= 2) {
        db.exec('ROLLBACK');
        return {
          ok: false,
          status: 409,
          code: 'ROOM_FULL',
          error: 'This private cinema room is already full (maximum 2 participants).',
        };
      }

      const participantId = uuidv4();
      const sessionToken = generateSessionToken();

      db.prepare(
        `INSERT INTO participants (id, room_code, session_token, display_name, avatar_id, accent_color, is_host, is_ready, is_online, joined_at, last_seen_at)
         VALUES (?, ?, ?, ?, ?, ?, 0, 0, 0, ?, ?)`
      ).run(participantId, code, sessionToken, displayName, avatarId, accentColor, nowIso, nowIso);

      db.prepare(
        `INSERT INTO messages (id, room_code, participant_id, display_name, avatar_id, content, kind, created_at)
         VALUES (?, ?, NULL, 'CINORA', 'azure', ?, 'system', ?)`
      ).run(uuidv4(), code, `${displayName} joined the room.`, nowIso);

      db.prepare('UPDATE rooms SET updated_at = ? WHERE code = ?').run(nowIso, code);
      db.exec('COMMIT');

      const room = this.getRoomSnapshot(code)!;
      const participant = room.participants.find((p) => p.id === participantId)!;
      return { ok: true, room, participant, sessionToken, rejoined: false };
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // Already rolled back
      }
      throw err;
    }
  },

  getRoomSnapshot(rawCode: string): RoomSnapshot | null {
    const db = getDb();
    const code = normalizeRoomCode(rawCode);
    const row = db.prepare('SELECT * FROM rooms WHERE code = ?').get(code) as RoomRow | undefined;
    if (!row || isExpired(row.expires_at) || row.status === 'closed') return null;

    const participants = db
      .prepare('SELECT * FROM participants WHERE room_code = ? ORDER BY joined_at ASC')
      .all(code) as unknown as ParticipantRow[];
    return buildSnapshot(row, participants);
  },

  authenticateParticipant(rawCode: string, sessionToken: string): ParticipantRow | null {
    if (!sessionToken) return null;
    const db = getDb();
    const code = normalizeRoomCode(rawCode);
    const row = db
      .prepare(
        `SELECT p.* FROM participants p
         JOIN rooms r ON r.code = p.room_code
         WHERE p.room_code = ? AND p.session_token = ? AND r.status != 'closed'`
      )
      .get(code, sessionToken) as ParticipantRow | undefined;
    return row ?? null;
  },

  setParticipantSocket(participantId: string, socketId: string | null, isOnline: boolean): void {
    const db = getDb();
    db.prepare(
      'UPDATE participants SET socket_id = ?, is_online = ?, last_seen_at = ? WHERE id = ?'
    ).run(socketId, isOnline ? 1 : 0, new Date().toISOString(), participantId);
  },

  setParticipantReady(participantId: string, isReady: boolean): void {
    const db = getDb();
    db.prepare('UPDATE participants SET is_ready = ?, last_seen_at = ? WHERE id = ?').run(
      isReady ? 1 : 0,
      new Date().toISOString(),
      participantId
    );
  },

  setParticipantMediaFlags(participantId: string, cameraOn: boolean, micOn: boolean): void {
    const db = getDb();
    db.prepare(
      'UPDATE participants SET camera_on = ?, mic_on = ?, last_seen_at = ? WHERE id = ?'
    ).run(cameraOn ? 1 : 0, micOn ? 1 : 0, new Date().toISOString(), participantId);
  },

  updateParticipantProfile(
    participantId: string,
    input: { displayName?: string; avatarId?: string; accentColor?: string }
  ): void {
    const db = getDb();
    const current = db
      .prepare('SELECT * FROM participants WHERE id = ?')
      .get(participantId) as ParticipantRow | undefined;
    if (!current) return;
    const displayName = input.displayName
      ? sanitizeDisplayName(input.displayName)
      : current.display_name;
    const avatarId = input.avatarId
      ? sanitizeText(input.avatarId, 24) || current.avatar_id
      : current.avatar_id;
    const accentColor =
      input.accentColor && /^#[0-9a-fA-F]{6}$/.test(input.accentColor)
        ? input.accentColor
        : current.accent_color;
    db.prepare(
      'UPDATE participants SET display_name = ?, avatar_id = ?, accent_color = ?, last_seen_at = ? WHERE id = ?'
    ).run(displayName, avatarId, accentColor, new Date().toISOString(), participantId);
  },

  removeParticipant(roomCode: string, participantId: string): { deletedRoom: boolean } {
    const db = getDb();
    const code = normalizeRoomCode(roomCode);
    const target = db
      .prepare('SELECT * FROM participants WHERE id = ? AND room_code = ?')
      .get(participantId, code) as ParticipantRow | undefined;
    if (!target) return { deletedRoom: false };

    db.prepare('DELETE FROM participants WHERE id = ?').run(participantId);

    const remaining = db
      .prepare('SELECT * FROM participants WHERE room_code = ? ORDER BY joined_at ASC')
      .all(code) as unknown as ParticipantRow[];

    if (remaining.length === 0) {
      // Mark room as waiting with extended grace window so user can rejoin or keep uploads briefly
      db.prepare("UPDATE rooms SET status = 'waiting', is_playing = 0, updated_at = ? WHERE code = ?").run(
        new Date().toISOString(),
        code
      );
      return { deletedRoom: false };
    }

    // Promote remaining participant to host if the host left
    if (target.is_host && remaining[0]) {
      db.prepare('UPDATE participants SET is_host = 1 WHERE id = ?').run(remaining[0].id);
    }
    return { deletedRoom: false };
  },

  updateRoomStatus(rawCode: string, status: RoomStatus): void {
    const db = getDb();
    const code = normalizeRoomCode(rawCode);
    const nowIso = new Date().toISOString();
    if (status === 'playing') {
      db.prepare(
        `UPDATE rooms SET status = ?, movie_started_at = COALESCE(movie_started_at, ?), updated_at = ? WHERE code = ?`
      ).run(status, nowIso, nowIso, code);
    } else {
      db.prepare('UPDATE rooms SET status = ?, updated_at = ? WHERE code = ?').run(
        status,
        nowIso,
        code
      );
    }
  },

  updateRoomTheme(rawCode: string, theme: CinemaThemeId): RoomSnapshot | null {
    if (!ALLOWED_THEMES.includes(theme)) return this.getRoomSnapshot(rawCode);
    const db = getDb();
    const code = normalizeRoomCode(rawCode);
    db.prepare('UPDATE rooms SET theme = ?, updated_at = ? WHERE code = ?').run(
      theme,
      new Date().toISOString(),
      code
    );
    return this.getRoomSnapshot(code);
  },

  setUploadedMedia(
    rawCode: string,
    input: {
      filename: string;
      originalName: string;
      mimeType: string;
      sizeBytes: number;
      uploadedBy: string | null;
    }
  ): RoomSnapshot | null {
    const db = getDb();
    const code = normalizeRoomCode(rawCode);
    const nowIso = new Date().toISOString();
    const nowMs = Date.now();
    const mediaUrl = `/uploads/${input.filename}`;

    db.prepare(
      `INSERT INTO uploads (id, room_code, filename, original_name, mime_type, size_bytes, kind, uploaded_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'video', ?, ?)`
    ).run(uuidv4(), code, input.filename, input.originalName, input.mimeType, input.sizeBytes, input.uploadedBy, nowIso);

    db.prepare(
      `UPDATE rooms
       SET source_type = 'upload', media_url = ?, media_name = ?, media_mime = ?, media_size = ?,
           youtube_id = NULL, is_playing = 0, playback_time = 0, playback_rate = 1,
           last_state_at = ?, seq = seq + 1, updated_at = ?
       WHERE code = ?`
    ).run(mediaUrl, input.originalName, input.mimeType, input.sizeBytes, nowMs, nowIso, code);

    return this.getRoomSnapshot(code);
  },

  setSubtitleTrack(
    rawCode: string,
    input: {
      filename: string;
      originalName: string;
      sizeBytes: number;
      uploadedBy: string | null;
    }
  ): RoomSnapshot | null {
    const db = getDb();
    const code = normalizeRoomCode(rawCode);
    const nowIso = new Date().toISOString();
    const subtitleUrl = `/uploads/${input.filename}`;

    db.prepare(
      `INSERT INTO uploads (id, room_code, filename, original_name, mime_type, size_bytes, kind, uploaded_by, created_at)
       VALUES (?, ?, ?, ?, 'text/vtt', ?, 'subtitle', ?, ?)`
    ).run(uuidv4(), code, input.filename, input.originalName, input.sizeBytes, input.uploadedBy, nowIso);

    db.prepare('UPDATE rooms SET subtitle_url = ?, updated_at = ? WHERE code = ?').run(
      subtitleUrl,
      nowIso,
      code
    );

    return this.getRoomSnapshot(code);
  },

  setYouTubeMedia(rawCode: string, youtubeId: string, title?: string): RoomSnapshot | null {
    const db = getDb();
    const code = normalizeRoomCode(rawCode);
    const nowIso = new Date().toISOString();
    const nowMs = Date.now();
    const label = sanitizeText(title || `YouTube • ${youtubeId}`, 120);

    db.prepare(
      `UPDATE rooms
       SET source_type = 'youtube', media_url = NULL, media_name = ?, media_mime = NULL, media_size = NULL,
           subtitle_url = NULL, youtube_id = ?, is_playing = 0, playback_time = 0, playback_rate = 1,
           last_state_at = ?, seq = seq + 1, updated_at = ?
       WHERE code = ?`
    ).run(label, youtubeId, nowMs, nowIso, code);

    return this.getRoomSnapshot(code);
  },

  clearMedia(rawCode: string): RoomSnapshot | null {
    const db = getDb();
    const code = normalizeRoomCode(rawCode);
    const nowIso = new Date().toISOString();
    const nowMs = Date.now();

    db.prepare(
      `UPDATE rooms
       SET source_type = 'none', media_url = NULL, media_name = NULL, media_mime = NULL, media_size = NULL,
           subtitle_url = NULL, youtube_id = NULL, is_playing = 0, playback_time = 0, playback_rate = 1,
           last_state_at = ?, seq = seq + 1, updated_at = ?
       WHERE code = ?`
    ).run(nowMs, nowIso, code);

    return this.getRoomSnapshot(code);
  },

  updatePlayback(
    rawCode: string,
    input: {
      isPlaying?: boolean;
      playbackTime?: number;
      playbackRate?: number;
    }
  ): MediaRecord | null {
    const db = getDb();
    const code = normalizeRoomCode(rawCode);
    const row = db.prepare('SELECT * FROM rooms WHERE code = ?').get(code) as RoomRow | undefined;
    if (!row) return null;

    const nowMs = Date.now();
    const currentEffectiveTime = getEffectivePlaybackTime(row, nowMs);
    const nextIsPlaying =
      typeof input.isPlaying === 'boolean' ? input.isPlaying : Boolean(row.is_playing);
    const nextTime =
      typeof input.playbackTime === 'number' && Number.isFinite(input.playbackTime)
        ? Math.max(0, input.playbackTime)
        : currentEffectiveTime;
    const nextRate =
      typeof input.playbackRate === 'number' &&
      Number.isFinite(input.playbackRate) &&
      input.playbackRate >= 0.25 &&
      input.playbackRate <= 2.5
        ? input.playbackRate
        : row.playback_rate;
    const nextSeq = row.seq + 1;

    db.prepare(
      `UPDATE rooms
       SET is_playing = ?, playback_time = ?, playback_rate = ?, last_state_at = ?, seq = ?, updated_at = ?
       WHERE code = ?`
    ).run(
      nextIsPlaying ? 1 : 0,
      nextTime,
      nextRate,
      nowMs,
      nextSeq,
      new Date(nowMs).toISOString(),
      code
    );

    return {
      sourceType: row.source_type,
      mediaUrl: row.media_url,
      mediaName: row.media_name,
      mediaMime: row.media_mime,
      mediaSize: row.media_size,
      subtitleUrl: row.subtitle_url,
      youtubeId: row.youtube_id,
      isPlaying: nextIsPlaying,
      playbackTime: nextTime,
      playbackRate: nextRate,
      lastStateAt: nowMs,
      seq: nextSeq,
    };
  },

  addMessage(input: {
    roomCode: string;
    participantId: string | null;
    displayName: string;
    avatarId: string;
    content: string;
    kind?: 'chat' | 'system' | 'reaction';
  }): ChatMessageRecord {
    const db = getDb();
    const code = normalizeRoomCode(input.roomCode);
    const id = uuidv4();
    const createdAt = new Date().toISOString();
    const content = sanitizeText(input.content, 600);
    const kind = input.kind ?? 'chat';

    db.prepare(
      `INSERT INTO messages (id, room_code, participant_id, display_name, avatar_id, content, kind, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(id, code, input.participantId, input.displayName, input.avatarId, content, kind, createdAt);

    return {
      id,
      roomCode: code,
      participantId: input.participantId,
      displayName: input.displayName,
      avatarId: input.avatarId,
      content,
      kind,
      createdAt,
    };
  },

  getMessages(rawCode: string, limit = 100): ChatMessageRecord[] {
    const db = getDb();
    const code = normalizeRoomCode(rawCode);
    const rows = db
      .prepare(
        `SELECT * FROM (
           SELECT * FROM messages WHERE room_code = ? ORDER BY created_at DESC LIMIT ?
         ) ORDER BY created_at ASC`
      )
      .all(code, Math.min(200, Math.max(1, limit))) as unknown as MessageRow[];

    return rows.map((r) => ({
      id: r.id,
      roomCode: r.room_code,
      participantId: r.participant_id,
      displayName: r.display_name,
      avatarId: r.avatar_id,
      content: r.content,
      kind: r.kind,
      createdAt: r.created_at,
    }));
  },

  cleanupExpiredRooms(): { removedRooms: number; removedFiles: number } {
    const db = getDb();
    const nowIso = new Date().toISOString();

    const expired = db
      .prepare('SELECT code FROM rooms WHERE expires_at <= ?')
      .all(nowIso) as unknown as { code: string }[];

    let removedFiles = 0;
    for (const room of expired) {
      const files = db
        .prepare('SELECT filename FROM uploads WHERE room_code = ?')
        .all(room.code) as unknown as { filename: string }[];
      for (const f of files) {
        deleteUploadFileSafe(f.filename);
        removedFiles++;
      }
      db.prepare('DELETE FROM rooms WHERE code = ?').run(room.code);
    }

    return { removedRooms: expired.length, removedFiles };
  },

  listActiveRoomCodesWithPlayingMedia(): string[] {
    const db = getDb();
    const nowIso = new Date().toISOString();
    const rows = db
      .prepare(
        `SELECT code FROM rooms WHERE expires_at > ? AND status != 'closed' AND is_playing = 1 AND source_type != 'none'`
      )
      .all(nowIso) as unknown as { code: string }[];
    return rows.map((r) => r.code);
  },
};
