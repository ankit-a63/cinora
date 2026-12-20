import express, { type Request, type Response } from 'express';
import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import { v4 as uuidv4 } from 'uuid';
import { z } from 'zod';
import type { Server as SocketIOServer } from 'socket.io';
import { config } from '../config.js';
import { authService } from '../services/authService.js';
import { ALLOWED_THEMES, roomService } from '../services/roomService.js';
import {
  isValidUploadFilename,
  normalizeRoomCode,
  sanitizeFileNameDisplay,
  srtToVtt,
} from '../utils/sanitize.js';
import { roomCreateLimiter, uploadLimiter } from '../middleware/rateLimit.js';

const signupSchema = z.object({
  name: z.string().min(1).max(32),
  email: z.string().email().max(120),
  password: z.string().min(6).max(128),
});

const signinSchema = z.object({
  email: z.string().email().max(120),
  password: z.string().min(1).max(128),
});

function getAuthToken(req: Request): string {
  const auth = req.headers.authorization;
  if (typeof auth === 'string' && auth.startsWith('Bearer ')) {
    return auth.slice(7).trim();
  }
  return '';
}

const createRoomSchema = z.object({
  displayName: z.string().min(1).max(32),
  avatarId: z.string().max(24).optional(),
  accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  title: z.string().max(60).optional(),
  theme: z.enum(ALLOWED_THEMES as [string, ...string[]]).optional(),
});

const joinRoomSchema = z.object({
  displayName: z.string().min(1).max(32),
  avatarId: z.string().max(24).optional(),
  accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  sessionToken: z.string().max(128).optional().nullable(),
});

const ALLOWED_VIDEO_EXTS = new Set(['.mp4', '.webm', '.mov', '.m4v', '.mkv', '.ogg']);
const ALLOWED_VIDEO_MIMES = new Set([
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'video/x-m4v',
  'video/x-matroska',
  'video/ogg',
  'application/octet-stream', // fallback when browser omits mime for mkv/m4v
]);

const MIME_BY_EXT: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.mkv': 'video/x-matroska',
  '.ogg': 'video/ogg',
  '.vtt': 'text/vtt; charset=utf-8',
};

const videoStorage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    fs.mkdirSync(config.uploadDir, { recursive: true });
    cb(null, config.uploadDir);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const safeExt = ALLOWED_VIDEO_EXTS.has(ext) ? ext : '.mp4';
    cb(null, `${uuidv4()}${safeExt}`);
  },
});

const videoUpload = multer({
  storage: videoStorage,
  limits: {
    fileSize: config.maxUploadBytes,
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED_VIDEO_EXTS.has(ext)) {
      cb(new Error('Unsupported video format. Use MP4, WebM, MOV, M4V, MKV, or OGG.'));
      return;
    }
    if (file.mimetype && !ALLOWED_VIDEO_MIMES.has(file.mimetype.toLowerCase())) {
      cb(new Error('Invalid video MIME type.'));
      return;
    }
    cb(null, true);
  },
});

const subtitleUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 5 * 1024 * 1024, // 5 MB max for subtitles
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (ext !== '.vtt' && ext !== '.srt') {
      cb(new Error('Only .vtt and .srt subtitle files are supported.'));
      return;
    }
    cb(null, true);
  },
});

function getSessionToken(req: Request): string {
  const header = req.headers['x-session-token'];
  if (typeof header === 'string' && header.trim()) return header.trim();
  if (typeof req.query.token === 'string' && req.query.token.trim()) return req.query.token.trim();
  return '';
}

export function createApiRouter(io: SocketIOServer) {
  const router = express.Router();

  router.get('/health', (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      service: 'CINORA API',
      uptimeSec: Math.floor(process.uptime()),
      turnConfigured: config.turnConfigured,
      maxUploadMb: config.maxUploadMb,
      timestamp: Date.now(),
    });
  });

  // WebRTC ICE server config served from server environment variables
  router.get('/ice-servers', (_req: Request, res: Response) => {
    res.json({
      iceServers: config.iceServers,
      turnConfigured: config.turnConfigured,
    });
  });

  // ─── Guest/Email Auth Endpoints (Local SQLite mode) ────────────
  router.post('/auth/signup', roomCreateLimiter, (req: Request, res: Response) => {
    const parsed = signupSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Enter a valid name, email, and password (6+ characters).' });
      return;
    }
    const result = authService.signup(parsed.data);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.status(201).json({ user: result.user, token: result.token });
  });

  router.post('/auth/signin', roomCreateLimiter, (req: Request, res: Response) => {
    const parsed = signinSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Enter a valid email and password.' });
      return;
    }
    const result = authService.signin(parsed.data);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ user: result.user, token: result.token });
  });

  router.get('/auth/me', (req: Request, res: Response) => {
    const user = authService.getUserByToken(getAuthToken(req));
    if (!user) {
      res.status(401).json({ error: 'Not signed in.' });
      return;
    }
    res.json({ user });
  });

  router.post('/auth/signout', (req: Request, res: Response) => {
    authService.signout(getAuthToken(req));
    res.json({ ok: true });
  });

  router.post('/rooms', roomCreateLimiter, (req: Request, res: Response) => {
    const authUser = authService.getUserByToken(getAuthToken(req));
    if (!authUser) {
      res.status(401).json({ error: 'Please sign in to create a cinema room.' });
      return;
    }
    const parsed = createRoomSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid room details.', details: parsed.error.flatten() });
      return;
    }
    try {
      const result = roomService.createRoom({
        displayName: parsed.data.displayName,
        avatarId: parsed.data.avatarId,
        accentColor: parsed.data.accentColor,
        title: parsed.data.title,
        theme: parsed.data.theme as any,
      });
      res.status(201).json(result);
    } catch (err) {
      console.error('[api] createRoom failed:', err);
      res.status(500).json({ error: 'Failed to create room.' });
    }
  });

  router.get('/rooms/:code/validate', (req: Request, res: Response) => {
    const code = String(req.params.code || '');
    const token = getSessionToken(req);
    const result = roomService.validateRoom(code, token);
    res.json(result);
  });

  router.get('/rooms/:code', (req: Request, res: Response) => {
    const code = normalizeRoomCode(String(req.params.code || ''));
    const token = getSessionToken(req);
    const participant = roomService.authenticateParticipant(code, token);
    if (!participant) {
      res.status(403).json({ error: 'Valid room session token required.' });
      return;
    }
    const room = roomService.getRoomSnapshot(code);
    if (!room) {
      res.status(404).json({ error: 'Room not found or expired.' });
      return;
    }
    const messages = roomService.getMessages(code);
    res.json({ room, messages, participantId: participant.id });
  });

  router.post('/rooms/:code/join', roomCreateLimiter, (req: Request, res: Response) => {
    const authUser = authService.getUserByToken(getAuthToken(req));
    if (!authUser) {
      res.status(401).json({ error: 'Please sign in before joining a cinema room.' });
      return;
    }
    const code = String(req.params.code || '');
    const parsed = joinRoomSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid join request.', details: parsed.error.flatten() });
      return;
    }
    try {
      const result = roomService.joinRoom({
        code,
        displayName: parsed.data.displayName,
        avatarId: parsed.data.avatarId,
        accentColor: parsed.data.accentColor,
        sessionToken: parsed.data.sessionToken ?? getSessionToken(req),
      });
      if (!result.ok) {
        res.status(result.status).json({ error: result.error, code: result.code });
        return;
      }
      // Notify any peer already in the room
      io.to(result.room.code).emit('room:state', result.room);
      res.json({
        room: result.room,
        participant: result.participant,
        sessionToken: result.sessionToken,
        rejoined: result.rejoined,
      });
    } catch (err) {
      console.error('[api] joinRoom failed:', err);
      res.status(500).json({ error: 'Failed to join room.' });
    }
  });

  router.post(
    '/rooms/:code/upload',
    uploadLimiter,
    (req: Request, res: Response, next) => {
      const code = normalizeRoomCode(String(req.params.code || ''));
      const token = getSessionToken(req);
      const participant = roomService.authenticateParticipant(code, token);
      if (!participant) {
        res.status(403).json({ error: 'You must belong to this room to upload a video.' });
        return;
      }
      (req as any).cineParticipant = participant;
      (req as any).cineRoomCode = code;
      next();
    },
    (req: Request, res: Response) => {
      videoUpload.single('video')(req, res, (err) => {
        if (err) {
          const message =
            err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE'
              ? `File exceeds the ${config.maxUploadMb} MB upload limit.`
              : err.message || 'Upload failed.';
          res.status(400).json({ error: message });
          return;
        }
        const file = req.file;
        if (!file) {
          res.status(400).json({ error: 'No video file provided.' });
          return;
        }
        const code: string = (req as any).cineRoomCode;
        const participant = (req as any).cineParticipant;
        const ext = path.extname(file.filename).toLowerCase();
        const detectedMime = MIME_BY_EXT[ext] || file.mimetype || 'video/mp4';
        const originalName = sanitizeFileNameDisplay(file.originalname);

        const room = roomService.setUploadedMedia(code, {
          filename: file.filename,
          originalName,
          mimeType: detectedMime,
          sizeBytes: file.size,
          uploadedBy: participant?.id ?? null,
        });

        if (!room) {
          // Clean up if room vanished during upload
          try {
            fs.unlinkSync(file.path);
          } catch {
            // ignore
          }
          res.status(404).json({ error: 'Room no longer exists.' });
          return;
        }

        const sysMsg = roomService.addMessage({
          roomCode: code,
          participantId: null,
          displayName: 'CINORA',
          avatarId: participant?.avatar_id ?? 'violet',
          content: `${participant?.display_name ?? 'A guest'} loaded "${originalName}".`,
          kind: 'system',
        });

        io.to(code).emit('room:state', room);
        io.to(code).emit('chat:message', sysMsg);
        io.to(code).emit('media:sync', room.media);

        res.status(201).json({ room, media: room.media });
      });
    }
  );

  router.post(
    '/rooms/:code/subtitle',
    uploadLimiter,
    (req: Request, res: Response, next) => {
      const code = normalizeRoomCode(String(req.params.code || ''));
      const token = getSessionToken(req);
      const participant = roomService.authenticateParticipant(code, token);
      if (!participant) {
        res.status(403).json({ error: 'You must belong to this room to upload subtitles.' });
        return;
      }
      (req as any).cineParticipant = participant;
      (req as any).cineRoomCode = code;
      next();
    },
    (req: Request, res: Response) => {
      subtitleUpload.single('subtitle')(req, res, (err) => {
        if (err) {
          res.status(400).json({ error: err.message || 'Subtitle upload failed.' });
          return;
        }
        const file = req.file;
        if (!file) {
          res.status(400).json({ error: 'No subtitle file provided.' });
          return;
        }
        const code: string = (req as any).cineRoomCode;
        const participant = (req as any).cineParticipant;
        const ext = path.extname(file.originalname).toLowerCase();
        const rawText = file.buffer.toString('utf8');
        const vttText = ext === '.srt' ? srtToVtt(rawText) : rawText;

        const filename = `${uuidv4()}.vtt`;
        const outPath = path.resolve(config.uploadDir, filename);
        fs.mkdirSync(config.uploadDir, { recursive: true });
        fs.writeFileSync(outPath, vttText, 'utf8');

        const originalName = sanitizeFileNameDisplay(file.originalname);
        const room = roomService.setSubtitleTrack(code, {
          filename,
          originalName,
          sizeBytes: Buffer.byteLength(vttText, 'utf8'),
          uploadedBy: participant?.id ?? null,
        });

        if (!room) {
          res.status(404).json({ error: 'Room not found.' });
          return;
        }

        io.to(code).emit('room:state', room);
        io.to(code).emit('media:sync', room.media);
        res.status(201).json({ room, subtitleUrl: room.media.subtitleUrl });
      });
    }
  );

  return router;
}

// Secure video & subtitle streaming endpoint with full HTTP Range support
export function streamUploadedFile(req: Request, res: Response): void {
  const filename = String(req.params.filename || '');
  if (!isValidUploadFilename(filename)) {
    res.status(400).json({ error: 'Invalid file name.' });
    return;
  }

  const filePath = path.resolve(config.uploadDir, filename);
  if (!filePath.startsWith(config.uploadDir + path.sep)) {
    res.status(403).json({ error: 'Forbidden.' });
    return;
  }

  if (!fs.existsSync(filePath)) {
    res.status(404).json({ error: 'Media file not found or expired.' });
    return;
  }

  const stat = fs.statSync(filePath);
  const fileSize = stat.size;
  const ext = path.extname(filename).toLowerCase();
  const contentType = MIME_BY_EXT[ext] || 'application/octet-stream';

  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.setHeader('Access-Control-Allow-Origin', req.headers.origin || '*');
  res.setHeader('Access-Control-Expose-Headers', 'Content-Range, Content-Length, Accept-Ranges');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  const range = req.headers.range;
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (!match) {
      res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
      return;
    }
    const start = match[1] ? Number.parseInt(match[1], 10) : 0;
    const end = match[2] ? Math.min(Number.parseInt(match[2], 10), fileSize - 1) : fileSize - 1;
    if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= fileSize) {
      res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
      return;
    }
    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${fileSize}`);
    res.setHeader('Content-Length', String(end - start + 1));
    res.setHeader('Content-Type', contentType);
    const stream = fs.createReadStream(filePath, { start, end });
    stream.on('error', () => {
      if (!res.headersSent) res.status(500).end();
    });
    stream.pipe(res);
    return;
  }

  res.setHeader('Content-Length', String(fileSize));
  res.setHeader('Content-Type', contentType);
  const stream = fs.createReadStream(filePath);
  stream.on('error', () => {
    if (!res.headersSent) res.status(500).end();
  });
  stream.pipe(res);
}
