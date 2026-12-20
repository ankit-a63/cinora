import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { ChatMessage, CinemaThemeId, ParticipantState, RoomSnapshot } from '@shared/index';

const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL || '').trim();
const SUPABASE_ANON_KEY = (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();

export const isSupabaseConfigured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

let clientInstance: SupabaseClient | null = null;

export function getSupabase(): SupabaseClient {
  if (!clientInstance) {
    if (!isSupabaseConfigured) {
      throw new Error('Supabase environment variables are not configured.');
    }
    clientInstance = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      realtime: {
        params: {
          eventsPerSecond: 20,
        },
      },
    });
  }
  return clientInstance;
}

const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export function generateRoomCode(length = 6): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return out;
}

export function generateSessionToken(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function mapParticipantRow(row: any): ParticipantState {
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

export function mapMessageRow(row: any): ChatMessage {
  return {
    id: row.id,
    roomCode: row.room_code,
    participantId: row.participant_id ?? null,
    displayName: row.display_name,
    avatarId: row.avatar_id,
    content: row.content,
    kind: row.kind,
    createdAt: row.created_at,
  };
}

export async function fetchSupabaseRoomSnapshot(rawCode: string): Promise<RoomSnapshot | null> {
  const sb = getSupabase();
  const code = rawCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');

  const { data: room, error } = await sb
    .from('cinora_rooms')
    .select('*')
    .eq('code', code)
    .maybeSingle();

  if (error || !room) return null;
  if (room.status === 'closed' || new Date(room.expires_at).getTime() <= Date.now()) return null;

  const { data: participants } = await sb
    .from('cinora_participants')
    .select('*')
    .eq('room_code', code)
    .order('joined_at', { ascending: true });

  const nowMs = Date.now();
  const elapsedSec = room.is_playing
    ? Math.max(0, (nowMs - Number(room.last_state_at || nowMs)) / 1000) * (room.playback_rate || 1)
    : 0;

  return {
    code: room.code,
    title: room.title,
    theme: room.theme as CinemaThemeId,
    status: room.status,
    createdAt: room.created_at,
    expiresAt: room.expires_at,
    movieStartedAt: room.movie_started_at ?? null,
    maxParticipants: 2,
    participants: (participants || []).map(mapParticipantRow),
    media: {
      sourceType: room.source_type,
      mediaUrl: room.media_url ?? null,
      mediaName: room.media_name ?? null,
      mediaMime: room.media_mime ?? null,
      mediaSize: room.media_size ?? null,
      subtitleUrl: room.subtitle_url ?? null,
      youtubeId: room.youtube_id ?? null,
      isPlaying: Boolean(room.is_playing),
      playbackTime: Number(room.playback_time || 0) + elapsedSec,
      playbackRate: Number(room.playback_rate || 1),
      lastStateAt: nowMs,
      seq: Number(room.seq || 0),
    },
    serverTime: nowMs,
  };
}

export async function fetchSupabaseMessages(rawCode: string, limit = 100): Promise<ChatMessage[]> {
  const sb = getSupabase();
  const code = rawCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  const { data } = await sb
    .from('cinora_messages')
    .select('*')
    .eq('room_code', code)
    .order('created_at', { ascending: true })
    .limit(limit);
  return (data || []).map(mapMessageRow);
}

export function srtToVttClient(srtContent: string): string {
  const normalized = srtContent
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');
  const converted = normalized.replace(
    /(\d{2}:\d{2}:\d{2}),(\d{3})\s*-->\s*(\d{2}:\d{2}:\d{2}),(\d{3})/g,
    '$1.$2 --> $3.$4'
  );
  return `WEBVTT\n\n${converted.trim()}\n`;
}
