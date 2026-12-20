import type { CinemaThemeId, GraphicsQuality } from '@shared/index';

export interface UserPreferences {
  displayName: string;
  avatarId: string;
  accentColor: string;
  preferredTheme: CinemaThemeId;
  graphicsQuality: GraphicsQuality;
  reducedMotion: boolean;
  customCursor: boolean;
  uiSounds: boolean;
  ambientSound: boolean;
  preferredVideoDeviceId: string;
  preferredAudioDeviceId: string;
}

export interface StoredRoomSession {
  roomCode: string;
  sessionToken: string;
  participantId: string;
  title: string;
  theme: CinemaThemeId;
  joinedAt: number;
}

const PREFS_KEY = 'cinesync_preferences_v1';
const SESSIONS_KEY = 'cinesync_room_sessions_v1';
const LAST_ROOM_KEY = 'cinesync_last_room_v1';

export const DEFAULT_PREFERENCES: UserPreferences = {
  displayName: '',
  avatarId: 'violet',
  accentColor: '#8b5cf6',
  preferredTheme: 'classic',
  graphicsQuality: 'balanced',
  reducedMotion:
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  customCursor: true,
  uiSounds: true,
  ambientSound: false,
  preferredVideoDeviceId: '',
  preferredAudioDeviceId: '',
};

export function loadPreferences(): UserPreferences {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_PREFERENCES;
    const parsed = JSON.parse(raw);
    return { ...DEFAULT_PREFERENCES, ...parsed };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

export function savePreferences(prefs: UserPreferences): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors
  }
}

export function getRoomSession(code: string): StoredRoomSession | null {
  try {
    const normalized = code.toUpperCase().replace(/[^A-Z0-9]/g, '');
    const raw = localStorage.getItem(SESSIONS_KEY);
    if (!raw) return null;
    const map = JSON.parse(raw) as Record<string, StoredRoomSession>;
    return map[normalized] ?? null;
  } catch {
    return null;
  }
}

export function saveRoomSession(session: StoredRoomSession): void {
  try {
    const normalized = session.roomCode.toUpperCase().replace(/[^A-Z0-9]/g, '');
    const raw = localStorage.getItem(SESSIONS_KEY);
    const map: Record<string, StoredRoomSession> = raw ? JSON.parse(raw) : {};
    map[normalized] = { ...session, roomCode: normalized };
    localStorage.setItem(SESSIONS_KEY, JSON.stringify(map));
    localStorage.setItem(LAST_ROOM_KEY, normalized);
  } catch {
    // Ignore storage errors
  }
}

export function removeRoomSession(code: string): void {
  try {
    const normalized = code.toUpperCase().replace(/[^A-Z0-9]/g, '');
    const raw = localStorage.getItem(SESSIONS_KEY);
    if (raw) {
      const map = JSON.parse(raw) as Record<string, StoredRoomSession>;
      delete map[normalized];
      localStorage.setItem(SESSIONS_KEY, JSON.stringify(map));
    }
    if (localStorage.getItem(LAST_ROOM_KEY) === normalized) {
      localStorage.removeItem(LAST_ROOM_KEY);
    }
  } catch {
    // Ignore
  }
}

export function getLastRoomSession(): StoredRoomSession | null {
  try {
    const code = localStorage.getItem(LAST_ROOM_KEY);
    if (!code) return null;
    return getRoomSession(code);
  } catch {
    return null;
  }
}

export function clearAllRoomSessions(): void {
  try {
    localStorage.removeItem(SESSIONS_KEY);
    localStorage.removeItem(LAST_ROOM_KEY);
  } catch {
    // Ignore
  }
}

export function clearAllLocalData(): void {
  try {
    localStorage.removeItem(PREFS_KEY);
    localStorage.removeItem(SESSIONS_KEY);
    localStorage.removeItem(LAST_ROOM_KEY);
  } catch {
    // Ignore
  }
}
