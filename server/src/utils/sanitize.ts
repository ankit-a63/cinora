import crypto from 'node:crypto';
import path from 'node:path';

// Unambiguous alphanumeric alphabet (no 0/O, 1/I/L)
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export function generateRoomCode(length = 6): string {
  const bytes = crypto.randomBytes(length);
  let code = '';
  for (let i = 0; i < length; i++) {
    code += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return code;
}

export function normalizeRoomCode(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 12);
}

export function sanitizeText(raw: string, maxLength = 500): string {
  return raw
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/[<>]/g, '')
    .trim()
    .slice(0, maxLength);
}

export function sanitizeDisplayName(raw: string): string {
  const cleaned = sanitizeText(raw, 32);
  return cleaned.length >= 1 ? cleaned : 'Guest';
}

export function sanitizeFileNameDisplay(raw: string): string {
  const base = path.basename(raw);
  return sanitizeText(base, 140) || 'video.mp4';
}

export function isValidUploadFilename(filename: string): boolean {
  // Server-generated filenames strictly follow UUID + allowed extension
  return /^[a-f0-9-]{36}\.(mp4|webm|mov|m4v|mkv|ogg|vtt)$/i.test(filename);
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
    if (
      host === 'youtube.com' ||
      host === 'm.youtube.com' ||
      host === 'music.youtube.com' ||
      host === 'youtube-nocookie.com'
    ) {
      const v = url.searchParams.get('v');
      if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
      const parts = url.pathname.split('/').filter(Boolean);
      const markerIdx = parts.findIndex(
        (p) => p === 'embed' || p === 'shorts' || p === 'live' || p === 'v'
      );
      if (
        markerIdx !== -1 &&
        parts[markerIdx + 1] &&
        /^[a-zA-Z0-9_-]{11}$/.test(parts[markerIdx + 1])
      ) {
        return parts[markerIdx + 1];
      }
    }
  } catch {
    return null;
  }
  return null;
}

export function srtToVtt(srtContent: string): string {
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
