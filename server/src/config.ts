import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverRoot = path.resolve(__dirname, '..');

function parseList(value: string | undefined, fallback: string[]): string[] {
  if (!value || !value.trim()) return fallback;
  return value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

const stunUrls = parseList(process.env.STUN_URLS, [
  'stun:stun.l.google.com:19302',
  'stun:stun1.l.google.com:19302',
]);
const turnUrls = parseList(process.env.TURN_URLS, []);
const turnUsername = process.env.TURN_USERNAME?.trim() || '';
const turnCredential = process.env.TURN_CREDENTIAL?.trim() || '';

export interface ServerIceServer {
  urls: string | string[];
  username?: string;
  credential?: string;
}

const iceServers: ServerIceServer[] = [];
if (stunUrls.length > 0) {
  iceServers.push({ urls: stunUrls });
}
const turnConfigured = Boolean(turnUrls.length > 0 && turnUsername && turnCredential);
if (turnConfigured) {
  iceServers.push({
    urls: turnUrls,
    username: turnUsername,
    credential: turnCredential,
  });
}

const maxUploadMb = Math.max(10, Math.min(2048, Number(process.env.MAX_UPLOAD_MB) || 500));

export const config = {
  port: Number(process.env.PORT) || 4000,
  nodeEnv: process.env.NODE_ENV || 'development',
  isDev: (process.env.NODE_ENV || 'development') !== 'production',
  clientOrigins: parseList(process.env.CLIENT_ORIGIN, ['http://localhost:5173', 'http://127.0.0.1:5173']),
  dbPath: path.resolve(serverRoot, process.env.DATABASE_PATH || './data/cinesync.db'),
  uploadDir: path.resolve(serverRoot, './uploads'),
  clientDistDir: path.resolve(serverRoot, '../client/dist'),
  roomExpiryHours: Math.max(1, Math.min(72, Number(process.env.ROOM_EXPIRY_HOURS) || 12)),
  maxUploadMb,
  maxUploadBytes: maxUploadMb * 1024 * 1024,
  rateLimitWindowMs: Math.max(1000, Number(process.env.RATE_LIMIT_WINDOW_MS) || 60000),
  rateLimitMaxRequests: Math.max(20, Number(process.env.RATE_LIMIT_MAX_REQUESTS) || 180),
  iceServers,
  turnConfigured,
};
