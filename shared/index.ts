export type CinemaThemeId =
  | 'classic'
  | 'luxury'
  | 'space'
  | 'cyberpunk'
  | 'romantic'
  | 'minimal';

export type RoomStatus = 'waiting' | 'countdown' | 'playing' | 'closed';

export type MediaSourceType = 'none' | 'upload' | 'youtube';

export type ConnectionQuality = 'good' | 'fair' | 'poor' | 'connecting' | 'disconnected';

export type GraphicsQuality = 'high' | 'balanced' | 'lite';

export interface CinemaThemeMeta {
  id: CinemaThemeId;
  name: string;
  tagline: string;
  description: string;
  accentHex: string;
  secondaryHex: string;
  bgHex: string;
  seatColor: string;
  wallColor: string;
  floorColor: string;
  ambientIntensity: number;
  fogColor: string;
  moodTags: string[];
}

export const CINEMA_THEMES: CinemaThemeMeta[] = [
  {
    id: 'classic',
    name: 'Classic Cinema',
    tagline: 'Velvet seats, warm sconces, timeless projection',
    description:
      'An intimate boutique auditorium with deep crimson velvet seating, brass aisle runners, and a gentle projector beam cutting through floating dust motes.',
    accentHex: '#8b5cf6',
    secondaryHex: '#f59e0b',
    bgHex: '#07060a',
    seatColor: '#4c1122',
    wallColor: '#120d14',
    floorColor: '#0c090e',
    ambientIntensity: 0.45,
    fogColor: '#0a070d',
    moodTags: ['Warm', 'Nostalgic', 'Boutique'],
  },
  {
    id: 'luxury',
    name: 'Luxury Cinema',
    tagline: 'Obsidian architecture and champagne-gold lighting',
    description:
      'Private VIP screening suite featuring matte obsidian acoustic ribs, midnight leather recliners, subtle cove uplighting, and refined golden floor strips.',
    accentHex: '#d4a359',
    secondaryHex: '#7c3aed',
    bgHex: '#060608',
    seatColor: '#16161d',
    wallColor: '#111015',
    floorColor: '#0a090d',
    ambientIntensity: 0.42,
    fogColor: '#09080c',
    moodTags: ['VIP Suite', 'Opulent', 'Quiet'],
  },
  {
    id: 'space',
    name: 'Space Cinema',
    tagline: 'Watch beneath a slow-drifting starfield',
    description:
      'An orbital viewing deck wrapped in a serene nebula dome with a distant ringed planet, floating glass pods, and cool electric-blue rim illumination.',
    accentHex: '#38bdf8',
    secondaryHex: '#7c3aed',
    bgHex: '#03050d',
    seatColor: '#131c2e',
    wallColor: '#0a1020',
    floorColor: '#070b16',
    ambientIntensity: 0.48,
    fogColor: '#050814',
    moodTags: ['Cosmic', 'Expansive', 'Dreamy'],
  },
  {
    id: 'cyberpunk',
    name: 'Cyberpunk Cinema',
    tagline: 'Rain-dark concrete and crisp ultraviolet lines',
    description:
      'A sleek neo-industrial loft theater with brushed charcoal trusses, restrained electric-blue and violet edge strips, and atmospheric low haze.',
    accentHex: '#6366f1',
    secondaryHex: '#22d3ee',
    bgHex: '#05060c',
    seatColor: '#18182b',
    wallColor: '#0f1020',
    floorColor: '#090a14',
    ambientIntensity: 0.46,
    fogColor: '#080917',
    moodTags: ['Futuristic', 'Moody', 'Sharp'],
  },
  {
    id: 'romantic',
    name: 'Romantic Ambient',
    tagline: 'Candlelit orbs and soft twilight warmth',
    description:
      'A cozy two-seat sanctuary bathed in muted plum and warm amber lantern glow, drifting bokeh particles, and gentle twilight reflections.',
    accentHex: '#c084fc',
    secondaryHex: '#fb7185',
    bgHex: '#09050b',
    seatColor: '#2d152a',
    wallColor: '#160c18',
    floorColor: '#0e0810',
    ambientIntensity: 0.5,
    fogColor: '#0e0711',
    moodTags: ['Cozy', 'Date Night', 'Soft'],
  },
  {
    id: 'minimal',
    name: 'Minimal Private Theater',
    tagline: 'Zero distractions, pure architectural calm',
    description:
      'Dark oak slats, acoustic matte slate walls, and whisper-soft indirect cove illumination crafted so nothing competes with the film.',
    accentHex: '#818cf8',
    secondaryHex: '#94a3b8',
    bgHex: '#07080a',
    seatColor: '#1b1d24',
    wallColor: '#14161b',
    floorColor: '#0c0d10',
    ambientIntensity: 0.44,
    fogColor: '#090a0d',
    moodTags: ['Minimal', 'Focused', 'Editorial'],
  },
];

export interface AvatarOption {
  id: string;
  label: string;
  initials: string;
  gradient: string;
  accent: string;
}

export const AVATAR_OPTIONS: AvatarOption[] = [
  { id: 'violet', label: 'Nebula', initials: '✦', gradient: 'from-violet-600 to-indigo-500', accent: '#8b5cf6' },
  { id: 'azure', label: 'Cobalt', initials: '◈', gradient: 'from-sky-500 to-blue-600', accent: '#38bdf8' },
  { id: 'rose', label: 'Velvet', initials: '◉', gradient: 'from-fuchsia-500 to-rose-500', accent: '#e879f9' },
  { id: 'amber', label: 'Marquee', initials: '◆', gradient: 'from-amber-400 to-orange-500', accent: '#f59e0b' },
  { id: 'emerald', label: 'Aurora', initials: '✧', gradient: 'from-emerald-400 to-teal-500', accent: '#34d399' },
  { id: 'slate', label: 'Silver', initials: '◎', gradient: 'from-zinc-400 to-slate-600', accent: '#94a3b8' },
  { id: 'crimson', label: 'Premiere', initials: '▲', gradient: 'from-red-500 to-rose-700', accent: '#f43f5e' },
  { id: 'cyan', label: 'Prism', initials: '⬡', gradient: 'from-cyan-400 to-violet-500', accent: '#22d3ee' },
];

export const QUICK_REACTIONS = ['❤️', '😂', '😮', '👏', '🔥', '🥹', '🍿', '🎉'] as const;

export interface ParticipantState {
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

export interface MediaState {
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
  participants: ParticipantState[];
  media: MediaState;
  serverTime: number;
}

export interface ChatMessage {
  id: string;
  roomCode: string;
  participantId: string | null;
  displayName: string;
  avatarId: string;
  content: string;
  kind: 'chat' | 'system' | 'reaction';
  createdAt: string;
}

export interface ReactionEvent {
  id: string;
  participantId: string;
  displayName: string;
  emoji: string;
  effect: 'float' | 'popcorn' | 'confetti';
  createdAt: number;
}

export interface IceServerConfig {
  iceServers: RTCIceServer[];
  turnConfigured: boolean;
}

export interface RoomValidationResponse {
  exists: boolean;
  code: string;
  title?: string;
  theme?: CinemaThemeId;
  status?: RoomStatus;
  participantCount?: number;
  maxParticipants?: 2;
  isFull?: boolean;
  canRejoin?: boolean;
  expiresAt?: string;
  reason?: string;
}

export interface CreateRoomResponse {
  room: RoomSnapshot;
  participant: ParticipantState;
  sessionToken: string;
}

export interface JoinRoomResponse {
  room: RoomSnapshot;
  participant: ParticipantState;
  sessionToken: string;
}

export function getThemeMeta(id: CinemaThemeId | string | undefined): CinemaThemeMeta {
  return CINEMA_THEMES.find((t) => t.id === id) ?? CINEMA_THEMES[0];
}

export function getAvatarMeta(id: string | undefined): AvatarOption {
  return AVATAR_OPTIONS.find((a) => a.id === id) ?? AVATAR_OPTIONS[0];
}

export function extractYouTubeId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) return trimmed;
  try {
    const url = new URL(trimmed);
    const host = url.hostname.replace(/^www\./, '');
    if (host === 'youtu.be') {
      const id = url.pathname.slice(1).split('/')[0];
      return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com' || host === 'youtube-nocookie.com') {
      const v = url.searchParams.get('v');
      if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
      const parts = url.pathname.split('/').filter(Boolean);
      const markerIdx = parts.findIndex((p) => p === 'embed' || p === 'shorts' || p === 'live' || p === 'v');
      if (markerIdx !== -1 && parts[markerIdx + 1] && /^[a-zA-Z0-9_-]{11}$/.test(parts[markerIdx + 1])) {
        return parts[markerIdx + 1];
      }
    }
  } catch {
    return null;
  }
  return null;
}

export function formatTimecode(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}
