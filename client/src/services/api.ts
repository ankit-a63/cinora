import {
  addDoc,
  collection,
  doc,
  getDoc,
  runTransaction,
  setDoc,
} from 'firebase/firestore';
import type {
  ChatMessage,
  CinemaThemeId,
  CreateRoomResponse,
  IceServerConfig,
  JoinRoomResponse,
  MediaState,
  RoomSnapshot,
  RoomValidationResponse,
} from '@shared/index';
import {
  fetchFirebaseMessages,
  fetchFirebaseRoomSnapshot,
  getFirebaseAuth,
  getFirebaseDb,
  isFirebaseConfigured,
} from './firebaseClient';
import {
  fetchSupabaseMessages,
  fetchSupabaseRoomSnapshot,
  generateRoomCode,
  generateSessionToken,
  getSupabase,
  isSupabaseConfigured,
  mapParticipantRow,
  srtToVttClient,
} from './supabaseClient';
import { getSupabaseAdapter } from './socket';

const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

const DEFAULT_STUN_ICE: IceServerConfig = {
  iceServers: [
    {
      urls: [
        'stun:stun.l.google.com:19302',
        'stun:stun1.l.google.com:19302',
      ],
    },
  ],
  turnConfigured: false,
};

export function resolveMediaUrl(pathOrUrl: string | null | undefined): string {
  if (!pathOrUrl) return '';
  if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl;
  return `${API_BASE}${pathOrUrl}`;
}

async function requestJson<T>(url: string, options: RequestInit = {}): Promise<T> {
  let authHeader: Record<string, string> = {};
  try {
    const token = localStorage.getItem('cinora_auth_token_v1');
    if (token) authHeader = { Authorization: `Bearer ${token}` };
  } catch {
    // ignore
  }
  const res = await fetch(`${API_BASE}${url}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...authHeader,
      ...(options.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`) as Error & {
      status?: number;
      code?: string;
    };
    err.status = res.status;
    err.code = data.code;
    throw err;
  }
  return data as T;
}

export const api = {
  async health() {
    if (isFirebaseConfigured) {
      return { status: 'ok', service: 'CINORA Cloud (Firebase)', turnConfigured: false, maxUploadMb: 0 };
    }
    if (isSupabaseConfigured) {
      return { status: 'ok', service: 'CINORA Cloud (Supabase)', turnConfigured: false, maxUploadMb: 50 };
    }
    return requestJson<{ status: string; turnConfigured: boolean; maxUploadMb: number }>('/api/health');
  },

  async fetchIceServers(): Promise<IceServerConfig> {
    if (isFirebaseConfigured || isSupabaseConfigured) {
      return DEFAULT_STUN_ICE;
    }
    return requestJson<IceServerConfig>('/api/ice-servers');
  },

  async createRoom(payload: {
    displayName: string;
    avatarId: string;
    accentColor: string;
    title: string;
    theme: CinemaThemeId;
  }): Promise<CreateRoomResponse> {
    // 1. Firebase Firestore mode
    if (isFirebaseConfigured) {
      const user = getFirebaseAuth().currentUser;
      if (!user) throw new Error('Please sign in to create a cinema room.');
      const db = getFirebaseDb();

      let code = generateRoomCode(6);
      for (let i = 0; i < 6; i++) {
        const check = await getDoc(doc(db, 'rooms', code)).catch(() => null);
        if (!check || !check.exists()) break;
        code = generateRoomCode(6);
      }

      const nowIso = new Date().toISOString();
      const nowMs = Date.now();
      const expiresAt = new Date(nowMs + 12 * 3600_000).toISOString();
      const cleanName = (payload.displayName || user.displayName || 'Host').trim().slice(0, 32);
      const cleanTitle = (payload.title || 'Private Screening').trim().slice(0, 60);

      await setDoc(doc(db, 'rooms', code), {
        code,
        title: cleanTitle,
        theme: payload.theme,
        status: 'waiting',
        hostUid: user.uid,
        participantIds: [user.uid],
        maxParticipants: 2,
        sourceType: 'none',
        mediaUrl: null,
        mediaName: null,
        mediaMime: null,
        mediaSize: null,
        subtitleUrl: null,
        youtubeId: null,
        isPlaying: false,
        playbackTime: 0,
        playbackRate: 1,
        lastStateAt: nowMs,
        seq: 0,
        movieStartedAt: null,
        createdAt: nowIso,
        expiresAt,
        updatedAt: nowIso,
      });

      await setDoc(doc(db, 'rooms', code, 'participants', user.uid), {
        displayName: cleanName,
        avatarId: payload.avatarId || 'violet',
        accentColor: payload.accentColor || '#8b5cf6',
        isHost: true,
        isReady: false,
        isOnline: true,
        cameraOn: false,
        micOn: false,
        joinedAt: nowIso,
        lastSeenAt: nowIso,
      });

      await addDoc(collection(db, 'rooms', code, 'messages'), {
        roomCode: code,
        participantId: null,
        displayName: 'CINORA',
        avatarId: payload.avatarId || 'violet',
        content: `${cleanName} opened the screening room.`,
        kind: 'system',
        createdAt: nowIso,
      });

      const room = await fetchFirebaseRoomSnapshot(code);
      if (!room) throw new Error('Room created but could not be loaded.');
      const participant = room.participants.find((p) => p.id === user.uid) || room.participants[0];
      return {
        room,
        participant,
        sessionToken: user.uid,
      };
    }

    // 2. Supabase mode
    if (isSupabaseConfigured) {
      const sb = getSupabase();
      let code = generateRoomCode(6);
      for (let i = 0; i < 6; i++) {
        const { data: exists } = await sb
          .from('cinora_rooms')
          .select('code')
          .eq('code', code)
          .maybeSingle();
        if (!exists) break;
        code = generateRoomCode(6);
      }

      const cleanTitle = (payload.title || 'Private Screening').trim().slice(0, 60);
      const cleanName = (payload.displayName || 'Host').trim().slice(0, 32);
      const sessionToken = generateSessionToken();
      const nowMs = Date.now();
      const expiresAt = new Date(nowMs + 12 * 3600_000).toISOString();

      const { error: roomErr } = await sb.from('cinora_rooms').insert({
        code,
        title: cleanTitle,
        theme: payload.theme,
        status: 'waiting',
        source_type: 'none',
        is_playing: false,
        playback_time: 0,
        playback_rate: 1,
        last_state_at: nowMs,
        seq: 0,
        expires_at: expiresAt,
      });
      if (roomErr) throw new Error(roomErr.message);

      const { data: pRow, error: pErr } = await sb
        .from('cinora_participants')
        .insert({
          room_code: code,
          session_token: sessionToken,
          display_name: cleanName,
          avatar_id: payload.avatarId || 'violet',
          accent_color: payload.accentColor || '#8b5cf6',
          is_host: true,
          is_ready: false,
          is_online: true,
        })
        .select('*')
        .single();
      if (pErr) throw new Error(pErr.message);

      await sb.from('cinora_messages').insert({
        room_code: code,
        participant_id: null,
        display_name: 'CINORA',
        avatar_id: payload.avatarId || 'violet',
        content: `${cleanName} opened the screening room.`,
        kind: 'system',
      });

      const room = await fetchSupabaseRoomSnapshot(code);
      if (!room) throw new Error('Room created but could not be loaded.');
      return {
        room,
        participant: mapParticipantRow(pRow),
        sessionToken,
      };
    }

    return requestJson<CreateRoomResponse>('/api/rooms', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async validateRoom(code: string, sessionToken?: string | null): Promise<RoomValidationResponse> {
    const normalized = code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');

    if (isFirebaseConfigured) {
      const user = getFirebaseAuth().currentUser;
      const db = getFirebaseDb();
      const snap = await getDoc(doc(db, 'rooms', normalized));
      if (!snap.exists()) {
        return { exists: false, code: normalized, reason: 'Room not found. Double-check the code.' };
      }
      const r = snap.data();
      if (r.status === 'closed' || (r.expiresAt && new Date(r.expiresAt).getTime() <= Date.now())) {
        return { exists: false, code: normalized, reason: 'This room has expired or closed.' };
      }
      const ids: string[] = Array.isArray(r.participantIds) ? r.participantIds : [];
      const canRejoin = Boolean(user && ids.includes(user.uid));
      const isFull = ids.length >= 2 && !canRejoin;
      return {
        exists: true,
        code: normalized,
        title: r.title,
        theme: r.theme as CinemaThemeId,
        status: r.status,
        participantCount: ids.length,
        maxParticipants: 2,
        isFull,
        canRejoin,
        expiresAt: r.expiresAt,
        reason: isFull ? 'This private room is full (2/2 seats occupied).' : undefined,
      };
    }

    if (isSupabaseConfigured) {
      const sb = getSupabase();
      const { data: room } = await sb
        .from('cinora_rooms')
        .select('code, title, theme, status, expires_at')
        .eq('code', normalized)
        .maybeSingle();

      if (!room || room.status === 'closed' || new Date(room.expires_at).getTime() <= Date.now()) {
        return { exists: false, code: normalized, reason: 'Room not found or has expired.' };
      }

      const { data: participants } = await sb
        .from('cinora_participants')
        .select('session_token')
        .eq('room_code', normalized);

      const list = participants || [];
      const canRejoin = Boolean(sessionToken && list.some((p: any) => p.session_token === sessionToken));
      const isFull = list.length >= 2 && !canRejoin;

      return {
        exists: true,
        code: room.code,
        title: room.title,
        theme: room.theme as CinemaThemeId,
        status: room.status,
        participantCount: list.length,
        maxParticipants: 2,
        isFull,
        canRejoin,
        expiresAt: room.expires_at,
        reason: isFull ? 'This private room is full (2/2 seats occupied).' : undefined,
      };
    }

    return requestJson<RoomValidationResponse>(`/api/rooms/${encodeURIComponent(normalized)}/validate`, {
      headers: sessionToken ? { 'x-session-token': sessionToken } : {},
    });
  },

  async joinRoom(
    code: string,
    payload: {
      displayName: string;
      avatarId: string;
      accentColor: string;
      sessionToken?: string | null;
    }
  ): Promise<JoinRoomResponse & { rejoined?: boolean }> {
    const normalized = code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');

    if (isFirebaseConfigured) {
      const user = getFirebaseAuth().currentUser;
      if (!user) throw new Error('Please sign in before joining a cinema room.');
      const db = getFirebaseDb();
      const roomRef = doc(db, 'rooms', normalized);
      const pRef = doc(db, 'rooms', normalized, 'participants', user.uid);
      const cleanName = (payload.displayName || user.displayName || 'Guest').trim().slice(0, 32);
      const nowIso = new Date().toISOString();

      let rejoined = false;
      await runTransaction(db, async (tx) => {
        const snap = await tx.get(roomRef);
        if (!snap.exists()) {
          throw new Error('Room not found or has expired.');
        }
        const r = snap.data();
        if (r.status === 'closed' || (r.expiresAt && new Date(r.expiresAt).getTime() <= Date.now())) {
          throw new Error('This screening room has expired.');
        }
        const ids: string[] = Array.isArray(r.participantIds) ? [...r.participantIds] : [];
        if (ids.includes(user.uid)) {
          rejoined = true;
          tx.set(
            pRef,
            {
              displayName: cleanName,
              avatarId: payload.avatarId || 'azure',
              accentColor: payload.accentColor || '#38bdf8',
              isOnline: true,
              lastSeenAt: nowIso,
            },
            { merge: true }
          );
          return;
        }
        if (ids.length >= 2) {
          const err = new Error('This private cinema room is already full (maximum 2 participants).') as Error & { code?: string };
          err.code = 'ROOM_FULL';
          throw err;
        }
        ids.push(user.uid);
        tx.update(roomRef, { participantIds: ids, updatedAt: nowIso });
        tx.set(pRef, {
          displayName: cleanName,
          avatarId: payload.avatarId || 'azure',
          accentColor: payload.accentColor || '#38bdf8',
          isHost: false,
          isReady: false,
          isOnline: true,
          cameraOn: false,
          micOn: false,
          joinedAt: nowIso,
          lastSeenAt: nowIso,
        });
      });

      if (!rejoined) {
        await addDoc(collection(db, 'rooms', normalized, 'messages'), {
          roomCode: normalized,
          participantId: null,
          displayName: 'CINORA',
          avatarId: payload.avatarId || 'azure',
          content: `${cleanName} joined the room.`,
          kind: 'system',
          createdAt: nowIso,
        });
      }

      const room = await fetchFirebaseRoomSnapshot(normalized);
      if (!room) throw new Error('Room could not be loaded.');
      const participant = room.participants.find((p) => p.id === user.uid) || room.participants[0];
      return { room, participant, sessionToken: user.uid, rejoined };
    }

    if (isSupabaseConfigured) {
      const sb = getSupabase();
      const { data, error } = await sb.rpc('cinora_join_room', {
        p_code: normalized,
        p_display_name: payload.displayName.trim().slice(0, 32),
        p_avatar_id: payload.avatarId || 'azure',
        p_accent_color: payload.accentColor || '#38bdf8',
        p_session_token: payload.sessionToken || null,
      });
      if (error) throw new Error(error.message);
      if (!data?.ok) {
        const err = new Error(data?.error || 'Could not join room.') as Error & { code?: string };
        err.code = data?.code;
        throw err;
      }
      const room = await fetchSupabaseRoomSnapshot(normalized);
      if (!room) throw new Error('Room could not be loaded.');
      const participant = room.participants.find((p) => p.id === data.participant_id) || room.participants[0];
      return {
        room,
        participant,
        sessionToken: data.session_token,
        rejoined: Boolean(data.rejoined),
      };
    }

    return requestJson<JoinRoomResponse & { rejoined?: boolean }>(
      `/api/rooms/${encodeURIComponent(normalized)}/join`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },

  async fetchRoom(
    code: string,
    sessionToken: string
  ): Promise<{ room: RoomSnapshot; messages: ChatMessage[]; participantId: string }> {
    const normalized = code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');

    if (isFirebaseConfigured) {
      const user = getFirebaseAuth().currentUser;
      if (!user) throw new Error('Please sign in first.');
      const room = await fetchFirebaseRoomSnapshot(normalized);
      if (!room) throw new Error('Room not found or expired.');
      const messages = await fetchFirebaseMessages(normalized);
      return { room, messages, participantId: user.uid };
    }

    if (isSupabaseConfigured) {
      const sb = getSupabase();
      const { data: participant } = await sb
        .from('cinora_participants')
        .select('id')
        .eq('room_code', normalized)
        .eq('session_token', sessionToken)
        .maybeSingle();
      if (!participant) throw new Error('Valid room session token required.');
      const room = await fetchSupabaseRoomSnapshot(normalized);
      if (!room) throw new Error('Room not found or expired.');
      const messages = await fetchSupabaseMessages(normalized);
      return { room, messages, participantId: participant.id };
    }

    return requestJson(`/api/rooms/${encodeURIComponent(normalized)}`, {
      headers: { 'x-session-token': sessionToken },
    });
  },

  async uploadVideoWithProgress(
    code: string,
    sessionToken: string,
    file: File,
    onProgress: (percent: number) => void
  ): Promise<{ room: RoomSnapshot; media: MediaState }> {
    const normalized = code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');

    if (isFirebaseConfigured) {
      throw new Error(
        'Firebase free Spark plan does not include large video file storage without billing. Use "Mirror Screen" to watch any local movie directly from VLC or browser tab in HD with audio — 100% free with zero file size limit!'
      );
    }

    if (isSupabaseConfigured) {
      if (file.size > 50 * 1024 * 1024) {
        throw new Error(
          'Supabase Free plan supports uploads up to 50 MB. For full movies, click "Mirror Screen" to stream directly from VLC/player with zero size limit!'
        );
      }
      onProgress(20);
      const sb = getSupabase();
      const ext = file.name.split('.').pop()?.toLowerCase() || 'mp4';
      const storagePath = `${normalized}/${crypto.randomUUID()}.${ext}`;
      const { error: upErr } = await sb.storage.from('cinora-media').upload(storagePath, file, {
        cacheControl: '3600',
        contentType: file.type || 'video/mp4',
        upsert: false,
      });
      if (upErr) throw new Error(upErr.message);
      onProgress(85);

      const { data: pub } = sb.storage.from('cinora-media').getPublicUrl(storagePath);
      const nowMs = Date.now();
      await sb
        .from('cinora_rooms')
        .update({
          source_type: 'upload',
          media_url: pub.publicUrl,
          media_name: file.name.slice(0, 140),
          media_mime: file.type || 'video/mp4',
          media_size: file.size,
          youtube_id: null,
          is_playing: false,
          playback_time: 0,
          playback_rate: 1,
          last_state_at: nowMs,
          updated_at: new Date(nowMs).toISOString(),
        })
        .eq('code', normalized);

      const room = await fetchSupabaseRoomSnapshot(normalized);
      if (!room) throw new Error('Room not found.');
      getSupabaseAdapter()?.notifyMediaUpdated(room);
      onProgress(100);
      return { room, media: room.media };
    }

    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', `${API_BASE}/api/rooms/${encodeURIComponent(normalized)}/upload`);
      xhr.setRequestHeader('x-session-token', sessionToken);

      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable) {
          onProgress(Math.round((event.loaded / event.total) * 100));
        }
      };
      xhr.onload = () => {
        try {
          const data = JSON.parse(xhr.responseText || '{}');
          if (xhr.status >= 200 && xhr.status < 300) resolve(data);
          else reject(new Error(data.error || `Upload failed (${xhr.status})`));
        } catch {
          reject(new Error('Invalid server response during upload.'));
        }
      };
      xhr.onerror = () => reject(new Error('Network error while uploading video.'));
      xhr.onabort = () => reject(new Error('Upload canceled.'));

      const formData = new FormData();
      formData.append('video', file);
      xhr.send(formData);
    });
  },

  async uploadSubtitle(
    code: string,
    sessionToken: string,
    file: File
  ): Promise<{ room: RoomSnapshot; subtitleUrl: string }> {
    const normalized = code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');

    if (isFirebaseConfigured) {
      throw new Error('Subtitle uploads require a backend or Supabase Storage. Use VLC subtitles while screen mirroring!');
    }

    if (isSupabaseConfigured) {
      const sb = getSupabase();
      const rawText = await file.text();
      const vttText = file.name.toLowerCase().endsWith('.srt') ? srtToVttClient(rawText) : rawText;
      const blob = new Blob([vttText], { type: 'text/vtt' });
      const storagePath = `${normalized}/${crypto.randomUUID()}.vtt`;
      const { error } = await sb.storage.from('cinora-media').upload(storagePath, blob, {
        contentType: 'text/vtt',
        upsert: false,
      });
      if (error) throw new Error(error.message);
      const { data: pub } = sb.storage.from('cinora-media').getPublicUrl(storagePath);
      await sb.from('cinora_rooms').update({ subtitle_url: pub.publicUrl }).eq('code', normalized);
      const room = await fetchSupabaseRoomSnapshot(normalized);
      if (!room) throw new Error('Room not found.');
      getSupabaseAdapter()?.notifyMediaUpdated(room);
      return { room, subtitleUrl: pub.publicUrl };
    }

    const formData = new FormData();
    formData.append('subtitle', file);
    const res = await fetch(`${API_BASE}/api/rooms/${encodeURIComponent(normalized)}/subtitle`, {
      method: 'POST',
      headers: { 'x-session-token': sessionToken },
      body: formData,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Subtitle upload failed.');
    return data;
  },
};
