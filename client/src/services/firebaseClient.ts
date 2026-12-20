import { initializeApp, type FirebaseApp } from 'firebase/app';
import { getAuth, type Auth } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  orderBy,
  query,
  type Firestore,
} from 'firebase/firestore';
import type { ChatMessage, CinemaThemeId, ParticipantState, RoomSnapshot } from '@shared/index';

// Public Firebase Web SDK config (safe in client bundles; protected by Auth & deployed firestore.rules).
// Override any field via VITE_FIREBASE_* environment variables in Vercel or client/.env.
const firebaseConfig = {
  apiKey: (import.meta.env.VITE_FIREBASE_API_KEY || 'AIzaSyByRDBEslefN8FAudD5Ox1TLE5LCJj3OHs').trim(),
  authDomain: (import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || 'cinora-fa8d1.firebaseapp.com').trim(),
  projectId: (import.meta.env.VITE_FIREBASE_PROJECT_ID || 'cinora-fa8d1').trim(),
  storageBucket: (import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || 'cinora-fa8d1.firebasestorage.app').trim(),
  messagingSenderId: (import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '384023977635').trim(),
  appId: (import.meta.env.VITE_FIREBASE_APP_ID || '1:384023977635:web:ce6ef506df370b7a7f2916').trim(),
};

export const isFirebaseConfigured = Boolean(
  firebaseConfig.apiKey && firebaseConfig.projectId && firebaseConfig.appId
);

let appInstance: FirebaseApp | null = null;
let authInstance: Auth | null = null;
let dbInstance: Firestore | null = null;

export function getFirebaseApp(): FirebaseApp {
  if (!appInstance) {
    if (!isFirebaseConfigured) {
      throw new Error('Firebase environment variables are not configured.');
    }
    appInstance = initializeApp(firebaseConfig);
  }
  return appInstance;
}

export function getFirebaseAuth(): Auth {
  if (!authInstance) {
    authInstance = getAuth(getFirebaseApp());
  }
  return authInstance;
}

export function getFirebaseDb(): Firestore {
  if (!dbInstance) {
    dbInstance = getFirestore(getFirebaseApp());
  }
  return dbInstance;
}

export function mapFbParticipant(uid: string, data: any): ParticipantState {
  return {
    id: uid,
    displayName: data.displayName || 'Guest',
    avatarId: data.avatarId || 'violet',
    accentColor: data.accentColor || '#8b5cf6',
    isHost: Boolean(data.isHost),
    isReady: Boolean(data.isReady),
    isOnline: Boolean(data.isOnline),
    cameraOn: Boolean(data.cameraOn),
    micOn: Boolean(data.micOn),
    joinedAt: data.joinedAt || new Date().toISOString(),
  };
}

export function mapFbMessage(id: string, data: any): ChatMessage {
  return {
    id,
    roomCode: data.roomCode,
    participantId: data.participantId ?? null,
    displayName: data.displayName || 'CINORA',
    avatarId: data.avatarId || 'violet',
    content: data.content || '',
    kind: data.kind || 'chat',
    createdAt: data.createdAt || new Date().toISOString(),
  };
}

export async function fetchFirebaseRoomSnapshot(rawCode: string): Promise<RoomSnapshot | null> {
  const db = getFirebaseDb();
  const code = rawCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!code) return null;

  const roomSnap = await getDoc(doc(db, 'rooms', code));
  if (!roomSnap.exists()) return null;
  const r = roomSnap.data();
  if (r.status === 'closed' || (r.expiresAt && new Date(r.expiresAt).getTime() <= Date.now())) {
    return null;
  }

  const pSnap = await getDocs(
    query(collection(db, 'rooms', code, 'participants'), orderBy('joinedAt', 'asc'))
  );
  const participants = pSnap.docs.map((d) => mapFbParticipant(d.id, d.data()));

  const nowMs = Date.now();
  const elapsedSec = r.isPlaying
    ? Math.max(0, (nowMs - Number(r.lastStateAt || nowMs)) / 1000) * (Number(r.playbackRate) || 1)
    : 0;

  return {
    code: r.code || code,
    title: r.title || 'Private Screening',
    theme: (r.theme || 'classic') as CinemaThemeId,
    status: r.status || 'waiting',
    createdAt: r.createdAt || new Date(nowMs).toISOString(),
    expiresAt: r.expiresAt || new Date(nowMs + 12 * 3600_000).toISOString(),
    movieStartedAt: r.movieStartedAt ?? null,
    maxParticipants: 2,
    participants,
    media: {
      sourceType: r.sourceType || 'none',
      mediaUrl: r.mediaUrl ?? null,
      mediaName: r.mediaName ?? null,
      mediaMime: r.mediaMime ?? null,
      mediaSize: r.mediaSize ?? null,
      subtitleUrl: r.subtitleUrl ?? null,
      youtubeId: r.youtubeId ?? null,
      isPlaying: Boolean(r.isPlaying),
      playbackTime: Number(r.playbackTime || 0) + elapsedSec,
      playbackRate: Number(r.playbackRate || 1),
      lastStateAt: nowMs,
      seq: Number(r.seq || 0),
    },
    serverTime: nowMs,
  };
}

export async function fetchFirebaseMessages(rawCode: string): Promise<ChatMessage[]> {
  const db = getFirebaseDb();
  const code = rawCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  const snap = await getDocs(
    query(collection(db, 'rooms', code, 'messages'), orderBy('createdAt', 'asc'))
  );
  return snap.docs.map((d) => mapFbMessage(d.id, d.data()));
}
