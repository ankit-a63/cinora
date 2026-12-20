import cors from 'cors';
import express from 'express';
import fs from 'node:fs';
import helmet from 'helmet';
import http from 'node:http';
import path from 'node:path';
import { Server as SocketIOServer } from 'socket.io';
import { config } from './config.js';
import { closeDb, getDb } from './db/database.js';
import { apiLimiter } from './middleware/rateLimit.js';
import { createApiRouter, streamUploadedFile } from './routes/api.js';
import { roomService } from './services/roomService.js';
import { registerSocketHandlers } from './socket/registerSocketHandlers.js';

// Initialize SQLite database & ensure uploads dir exists
getDb();

const app = express();
const httpServer = http.createServer(app);

const isAllowedOrigin = (origin: string | undefined): boolean => {
  if (!origin) return true; // same-origin / curl / health checks
  if (config.clientOrigins.includes(origin)) return true;
  // In local dev, allow LAN devices (e.g. phone testing on http://192.168.x.x:5173)
  if (
    config.isDev &&
    /^https?:\/\/(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)(:\d+)?$/.test(
      origin
    )
  ) {
    return true;
  }
  return false;
};

const io = new SocketIOServer(httpServer, {
  cors: {
    origin: (origin, cb) => {
      cb(null, isAllowedOrigin(origin));
    },
    methods: ['GET', 'POST'],
    credentials: true,
  },
  maxHttpBufferSize: 1e6,
  pingTimeout: 20_000,
  pingInterval: 10_000,
});

app.set('trust proxy', 1);

app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    crossOriginEmbedderPolicy: false,
    contentSecurityPolicy: false, // managed by hosting/vite so YouTube IFrame & WebRTC work cleanly
  })
);

app.use(
  cors({
    origin: (origin, cb) => {
      if (isAllowedOrigin(origin)) {
        cb(null, true);
      } else {
        cb(new Error('Origin not allowed by CORS'));
      }
    },
    credentials: true,
  })
);

app.use(express.json({ limit: '1mb' }));
app.use('/api', apiLimiter, createApiRouter(io));

// Safe HTTP Range streaming for uploaded movies and subtitles
app.get('/uploads/:filename', streamUploadedFile);

// Serve built React frontend in production if present
if (fs.existsSync(config.clientDistDir)) {
  app.use(express.static(config.clientDistDir));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/uploads') || req.path.startsWith('/socket.io')) {
      next();
      return;
    }
    res.sendFile(path.join(config.clientDistDir, 'index.html'));
  });
}

// Register Socket.IO signaling & sync handlers
registerSocketHandlers(io);

// Periodic cleanup of expired rooms & orphaned video uploads (every 5 minutes)
const cleanupTimer = setInterval(() => {
  try {
    const stats = roomService.cleanupExpiredRooms();
    if (stats.removedRooms > 0 || stats.removedFiles > 0) {
      console.log(
        `[cleanup] Removed ${stats.removedRooms} expired rooms and ${stats.removedFiles} media files.`
      );
    }
  } catch (err) {
    console.error('[cleanup] Error:', err);
  }
}, 5 * 60_000);

// Run an initial cleanup on startup
roomService.cleanupExpiredRooms();

httpServer.listen(config.port, '0.0.0.0', () => {
  console.log(`\n  CINORA server running on http://localhost:${config.port}`);
  console.log(`  SQLite DB: ${config.dbPath}`);
  console.log(`  Uploads:   ${config.uploadDir} (max ${config.maxUploadMb} MB)`);
  console.log(`  TURN:      ${config.turnConfigured ? 'Configured' : 'STUN only (set TURN_* in .env for strict NATs)'}`);
  console.log(`  Designed & Developed by Ankit Singh\n`);
});

const shutdown = () => {
  clearInterval(cleanupTimer);
  io.close();
  httpServer.close(() => {
    closeDb();
    process.exit(0);
  });
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
