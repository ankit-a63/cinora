import type { Server as SocketIOServer, Socket } from 'socket.io';
import { v4 as uuidv4 } from 'uuid';
import { z } from 'zod';
import { ALLOWED_THEMES, roomService } from '../services/roomService.js';
import { SocketRateLimiter } from '../middleware/rateLimit.js';
import { extractYouTubeId, normalizeRoomCode, sanitizeText } from '../utils/sanitize.js';

const joinSchema = z.object({
  roomCode: z.string().min(4).max(16),
  sessionToken: z.string().min(8).max(128),
});

const readySchema = z.object({
  ready: z.boolean(),
});

const themeSchema = z.object({
  theme: z.enum(ALLOWED_THEMES as [string, ...string[]]),
});

const profileSchema = z.object({
  displayName: z.string().min(1).max(32).optional(),
  avatarId: z.string().max(24).optional(),
  accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
});

const youtubeSchema = z.object({
  urlOrId: z.string().min(1).max(500),
  title: z.string().max(120).optional(),
});

const mediaActionSchema = z.object({
  action: z.enum(['play', 'pause', 'seek', 'rate', 'sync_request']),
  playbackTime: z.number().finite().min(0).max(86_400).optional(),
  playbackRate: z.number().finite().min(0.25).max(2.5).optional(),
});

const chatSchema = z.object({
  content: z.string().min(1).max(600),
});

const typingSchema = z.object({
  isTyping: z.boolean(),
});

const reactionSchema = z.object({
  emoji: z.string().min(1).max(12),
  effect: z.enum(['float', 'popcorn', 'confetti']).optional(),
});

const mediaFlagsSchema = z.object({
  cameraOn: z.boolean(),
  micOn: z.boolean(),
});

interface SocketMeta {
  roomCode: string;
  participantId: string;
  displayName: string;
  avatarId: string;
  isHost: boolean;
}

export function registerSocketHandlers(io: SocketIOServer): void {
  const limiter = new SocketRateLimiter();
  const socketMeta = new Map<string, SocketMeta>();
  const countdownTimers = new Map<string, NodeJS.Timeout>();

  const cancelCountdown = (roomCode: string) => {
    const existing = countdownTimers.get(roomCode);
    if (existing) {
      clearTimeout(existing);
      countdownTimers.delete(roomCode);
    }
  };

  const triggerCountdown = (roomCode: string) => {
    if (countdownTimers.has(roomCode)) return;
    const durationSec = 3;
    const startsAt = Date.now() + durationSec * 1000;
    roomService.updateRoomStatus(roomCode, 'countdown');
    io.to(roomCode).emit('room:countdown', { seconds: durationSec, startsAt });
    const snap = roomService.getRoomSnapshot(roomCode);
    if (snap) io.to(roomCode).emit('room:state', snap);

    const timer = setTimeout(() => {
      countdownTimers.delete(roomCode);
      roomService.updateRoomStatus(roomCode, 'playing');
      const nextSnap = roomService.getRoomSnapshot(roomCode);
      if (nextSnap) {
        io.to(roomCode).emit('room:enter_cinema', { room: nextSnap });
        io.to(roomCode).emit('room:state', nextSnap);
      }
    }, durationSec * 1000 + 250);
    countdownTimers.set(roomCode, timer);
  };

  // Periodic drift-sync heartbeat for actively playing rooms (snappy 2.5s cadence)
  const heartbeatInterval = setInterval(() => {
    const activeCodes = roomService.listActiveRoomCodesWithPlayingMedia();
    for (const code of activeCodes) {
      const snap = roomService.getRoomSnapshot(code);
      if (snap && snap.media.isPlaying) {
        io.to(code).emit('media:heartbeat', {
          ...snap.media,
          serverTime: Date.now(),
        });
      }
    }
  }, 2500);

  io.on('close', () => {
    clearInterval(heartbeatInterval);
    for (const t of countdownTimers.values()) clearTimeout(t);
    countdownTimers.clear();
  });

  io.on('connection', (socket: Socket) => {
    // NTP-style latency / clock offset ping
    socket.on('time:ping', (payload: { clientSentAt?: number }, ack?: (res: any) => void) => {
      if (typeof ack === 'function') {
        ack({
          clientSentAt: typeof payload?.clientSentAt === 'number' ? payload.clientSentAt : Date.now(),
          serverTime: Date.now(),
        });
      }
    });

    socket.on('room:join', (payload: unknown, ack?: (res: any) => void) => {
      const parsed = joinSchema.safeParse(payload);
      if (!parsed.success) {
        ack?.({ ok: false, error: 'Invalid join payload.' });
        return;
      }

      const code = normalizeRoomCode(parsed.data.roomCode);
      const participant = roomService.authenticateParticipant(code, parsed.data.sessionToken);
      if (!participant) {
        ack?.({
          ok: false,
          code: 'UNAUTHORIZED',
          error: 'Could not verify your seat in this room. Please join with the room code.',
        });
        return;
      }

      // If this socket was previously in another room, clean up
      const previous = socketMeta.get(socket.id);
      if (previous && previous.roomCode !== code) {
        socket.leave(previous.roomCode);
      }

      // Verify room won't exceed 2 live participants
      const snapshotBefore = roomService.getRoomSnapshot(code);
      if (!snapshotBefore) {
        ack?.({ ok: false, code: 'ROOM_NOT_FOUND', error: 'Room not found or expired.' });
        return;
      }

      socket.join(code);
      roomService.setParticipantSocket(participant.id, socket.id, true);

      socketMeta.set(socket.id, {
        roomCode: code,
        participantId: participant.id,
        displayName: participant.display_name,
        avatarId: participant.avatar_id,
        isHost: Boolean(participant.is_host),
      });

      const snapshot = roomService.getRoomSnapshot(code)!;
      const messages = roomService.getMessages(code);

      ack?.({
        ok: true,
        room: snapshot,
        participantId: participant.id,
        messages,
        serverTime: Date.now(),
      });

      io.to(code).emit('room:state', snapshot);
      socket.to(code).emit('peer:joined', {
        participantId: participant.id,
        displayName: participant.display_name,
      });
    });

    socket.on('room:ready', (payload: unknown) => {
      const meta = socketMeta.get(socket.id);
      if (!meta) return;
      const parsed = readySchema.safeParse(payload);
      if (!parsed.success) return;

      roomService.setParticipantReady(meta.participantId, parsed.data.ready);
      const snap = roomService.getRoomSnapshot(meta.roomCode);
      if (!snap) return;
      io.to(meta.roomCode).emit('room:state', snap);

      // When both seats are filled and both are ready, launch synchronized countdown!
      if (
        snap.status === 'waiting' &&
        snap.participants.length === 2 &&
        snap.participants.every((p) => p.isReady)
      ) {
        triggerCountdown(meta.roomCode);
      } else if (!parsed.data.ready && snap.status === 'countdown') {
        cancelCountdown(meta.roomCode);
        roomService.updateRoomStatus(meta.roomCode, 'waiting');
        io.to(meta.roomCode).emit('room:countdown_cancelled');
        const resetSnap = roomService.getRoomSnapshot(meta.roomCode);
        if (resetSnap) io.to(meta.roomCode).emit('room:state', resetSnap);
      }
    });

    socket.on('room:start_countdown', () => {
      const meta = socketMeta.get(socket.id);
      if (!meta) return;
      const snap = roomService.getRoomSnapshot(meta.roomCode);
      if (!snap) return;
      if (snap.status === 'playing') {
        socket.emit('room:enter_cinema', { room: snap });
        return;
      }
      triggerCountdown(meta.roomCode);
    });

    socket.on('room:enter_solo', () => {
      const meta = socketMeta.get(socket.id);
      if (!meta) return;
      roomService.updateRoomStatus(meta.roomCode, 'playing');
      const snap = roomService.getRoomSnapshot(meta.roomCode);
      if (snap) {
        io.to(meta.roomCode).emit('room:enter_cinema', { room: snap });
        io.to(meta.roomCode).emit('room:state', snap);
      }
    });

    socket.on('room:update_theme', (payload: unknown) => {
      const meta = socketMeta.get(socket.id);
      if (!meta) return;
      const parsed = themeSchema.safeParse(payload);
      if (!parsed.success) return;
      if (!limiter.allow(`${socket.id}:theme`, 10, 5000)) return;

      const snap = roomService.updateRoomTheme(meta.roomCode, parsed.data.theme as any);
      if (!snap) return;
      io.to(meta.roomCode).emit('room:state', snap);
      const sysMsg = roomService.addMessage({
        roomCode: meta.roomCode,
        participantId: null,
        displayName: 'CINORA',
        avatarId: meta.avatarId,
        content: `${meta.displayName} switched theater theme to ${parsed.data.theme}.`,
        kind: 'system',
      });
      io.to(meta.roomCode).emit('chat:message', sysMsg);
    });

    socket.on('room:update_profile', (payload: unknown) => {
      const meta = socketMeta.get(socket.id);
      if (!meta) return;
      const parsed = profileSchema.safeParse(payload);
      if (!parsed.success) return;

      roomService.updateParticipantProfile(meta.participantId, parsed.data);
      const snap = roomService.getRoomSnapshot(meta.roomCode);
      if (!snap) return;
      const updated = snap.participants.find((p) => p.id === meta.participantId);
      if (updated) {
        meta.displayName = updated.displayName;
        meta.avatarId = updated.avatarId;
      }
      io.to(meta.roomCode).emit('room:state', snap);
    });

    socket.on('room:set_youtube', (payload: unknown, ack?: (res: any) => void) => {
      const meta = socketMeta.get(socket.id);
      if (!meta) {
        ack?.({ ok: false, error: 'Not in a room.' });
        return;
      }
      const parsed = youtubeSchema.safeParse(payload);
      if (!parsed.success) {
        ack?.({ ok: false, error: 'Invalid YouTube URL or ID.' });
        return;
      }
      const youtubeId = extractYouTubeId(parsed.data.urlOrId);
      if (!youtubeId) {
        ack?.({ ok: false, error: 'Please paste a valid YouTube link or 11-character video ID.' });
        return;
      }

      const snap = roomService.setYouTubeMedia(meta.roomCode, youtubeId, parsed.data.title);
      if (!snap) {
        ack?.({ ok: false, error: 'Room not found.' });
        return;
      }
      const sysMsg = roomService.addMessage({
        roomCode: meta.roomCode,
        participantId: null,
        displayName: 'CINORA',
        avatarId: meta.avatarId,
        content: `${meta.displayName} queued a YouTube video (${youtubeId}).`,
        kind: 'system',
      });
      io.to(meta.roomCode).emit('room:state', snap);
      io.to(meta.roomCode).emit('media:sync', snap.media);
      io.to(meta.roomCode).emit('chat:message', sysMsg);
      ack?.({ ok: true, media: snap.media });
    });

    socket.on('room:clear_media', () => {
      const meta = socketMeta.get(socket.id);
      if (!meta) return;
      const snap = roomService.clearMedia(meta.roomCode);
      if (!snap) return;
      io.to(meta.roomCode).emit('room:state', snap);
      io.to(meta.roomCode).emit('media:sync', snap.media);
    });

    // Synchronized media actions (play, pause, seek, speed, sync_request)
    socket.on('media:action', (payload: unknown) => {
      const meta = socketMeta.get(socket.id);
      if (!meta) return;
      const parsed = mediaActionSchema.safeParse(payload);
      if (!parsed.success) return;
      if (!limiter.allow(`${socket.id}:media`, 40, 5000)) return;

      const { action, playbackTime, playbackRate } = parsed.data;

      if (action === 'sync_request') {
        const snap = roomService.getRoomSnapshot(meta.roomCode);
        if (snap) {
          socket.emit('media:sync', {
            ...snap.media,
            actorId: null,
            action: 'sync_request',
            serverTime: Date.now(),
          });
        }
        return;
      }

      const update: { isPlaying?: boolean; playbackTime?: number; playbackRate?: number } = {};
      if (action === 'play') {
        update.isPlaying = true;
        if (typeof playbackTime === 'number') update.playbackTime = playbackTime;
        if (typeof playbackRate === 'number') update.playbackRate = playbackRate;
      } else if (action === 'pause') {
        update.isPlaying = false;
        if (typeof playbackTime === 'number') update.playbackTime = playbackTime;
      } else if (action === 'seek') {
        if (typeof playbackTime === 'number') update.playbackTime = playbackTime;
      } else if (action === 'rate') {
        if (typeof playbackRate === 'number') update.playbackRate = playbackRate;
        if (typeof playbackTime === 'number') update.playbackTime = playbackTime;
      }

      const nextMedia = roomService.updatePlayback(meta.roomCode, update);
      if (!nextMedia) return;

      // Broadcast authoritative update to everyone EXCEPT sender (sender gets acked via seq)
      socket.to(meta.roomCode).emit('media:sync', {
        ...nextMedia,
        actorId: meta.participantId,
        actorName: meta.displayName,
        action,
        serverTime: Date.now(),
      });
      socket.emit('media:ack', {
        seq: nextMedia.seq,
        serverTime: Date.now(),
      });
    });

    // Live chat
    socket.on('chat:send', (payload: unknown, ack?: (res: any) => void) => {
      const meta = socketMeta.get(socket.id);
      if (!meta) return;
      const parsed = chatSchema.safeParse(payload);
      if (!parsed.success) return;
      if (!limiter.allow(`${socket.id}:chat`, 15, 5000)) {
        ack?.({ ok: false, error: 'Sending messages too quickly.' });
        return;
      }
      const clean = sanitizeText(parsed.data.content, 600);
      if (!clean) return;

      const msg = roomService.addMessage({
        roomCode: meta.roomCode,
        participantId: meta.participantId,
        displayName: meta.displayName,
        avatarId: meta.avatarId,
        content: clean,
        kind: 'chat',
      });
      io.to(meta.roomCode).emit('chat:message', msg);
      ack?.({ ok: true, message: msg });
    });

    socket.on('chat:typing', (payload: unknown) => {
      const meta = socketMeta.get(socket.id);
      if (!meta) return;
      const parsed = typingSchema.safeParse(payload);
      if (!parsed.success) return;
      socket.to(meta.roomCode).emit('chat:typing', {
        participantId: meta.participantId,
        displayName: meta.displayName,
        isTyping: parsed.data.isTyping,
      });
    });

    // Real-time 2-player Ludo game state sync
    socket.on('ludo:state', (payload: unknown) => {
      const meta = socketMeta.get(socket.id);
      if (!meta) return;
      io.to(meta.roomCode).emit('ludo:state', payload);
    });

    // Emoji reactions, virtual popcorn, confetti
    socket.on('reaction:send', (payload: unknown) => {
      const meta = socketMeta.get(socket.id);
      if (!meta) return;
      const parsed = reactionSchema.safeParse(payload);
      if (!parsed.success) return;
      if (!limiter.allow(`${socket.id}:reaction`, 18, 4000)) return;

      io.to(meta.roomCode).emit('reaction:broadcast', {
        id: uuidv4(),
        participantId: meta.participantId,
        displayName: meta.displayName,
        emoji: sanitizeText(parsed.data.emoji, 12),
        effect: parsed.data.effect ?? 'float',
        createdAt: Date.now(),
      });
    });

    // ─── WebRTC Signaling (2-peer room relay) ────────────────────
    socket.on('webrtc:ready', () => {
      const meta = socketMeta.get(socket.id);
      if (!meta) return;
      socket.to(meta.roomCode).emit('webrtc:peer_ready', {
        participantId: meta.participantId,
        displayName: meta.displayName,
      });
    });

    socket.on('webrtc:offer', (payload: { sdp: RTCSessionDescriptionInit }) => {
      const meta = socketMeta.get(socket.id);
      if (!meta || !payload?.sdp) return;
      socket.to(meta.roomCode).emit('webrtc:offer', {
        fromId: meta.participantId,
        sdp: payload.sdp,
      });
    });

    socket.on('webrtc:answer', (payload: { sdp: RTCSessionDescriptionInit }) => {
      const meta = socketMeta.get(socket.id);
      if (!meta || !payload?.sdp) return;
      socket.to(meta.roomCode).emit('webrtc:answer', {
        fromId: meta.participantId,
        sdp: payload.sdp,
      });
    });

    socket.on('webrtc:ice-candidate', (payload: { candidate: RTCIceCandidateInit }) => {
      const meta = socketMeta.get(socket.id);
      if (!meta || !payload?.candidate) return;
      socket.to(meta.roomCode).emit('webrtc:ice-candidate', {
        fromId: meta.participantId,
        candidate: payload.candidate,
      });
    });

    socket.on('webrtc:ice-restart', () => {
      const meta = socketMeta.get(socket.id);
      if (!meta) return;
      socket.to(meta.roomCode).emit('webrtc:ice-restart', {
        fromId: meta.participantId,
      });
    });

    socket.on('webrtc:media-state', (payload: unknown) => {
      const meta = socketMeta.get(socket.id);
      if (!meta) return;
      const parsed = mediaFlagsSchema.safeParse(payload);
      if (!parsed.success) return;
      roomService.setParticipantMediaFlags(
        meta.participantId,
        parsed.data.cameraOn,
        parsed.data.micOn
      );
      const snap = roomService.getRoomSnapshot(meta.roomCode);
      if (snap) {
        io.to(meta.roomCode).emit('room:state', snap);
      }
    });

    // Screen Mirroring signaling state so partner separates screen track from camera track
    socket.on(
      'webrtc:screen-state',
      (payload: { active?: boolean; videoTrackId?: string | null; audioTrackId?: string | null }) => {
        const meta = socketMeta.get(socket.id);
        if (!meta) return;
        const active = Boolean(payload?.active);
        socket.to(meta.roomCode).emit('webrtc:screen-state', {
          active,
          presenterId: meta.participantId,
          presenterName: meta.displayName,
          videoTrackId: typeof payload?.videoTrackId === 'string' ? payload.videoTrackId : null,
          audioTrackId: typeof payload?.audioTrackId === 'string' ? payload.audioTrackId : null,
        });
        const sysMsg = roomService.addMessage({
          roomCode: meta.roomCode,
          participantId: null,
          displayName: 'CINORA',
          avatarId: meta.avatarId,
          content: active
            ? `${meta.displayName} started screen mirroring.`
            : `${meta.displayName} stopped screen mirroring.`,
          kind: 'system',
        });
        io.to(meta.roomCode).emit('chat:message', sysMsg);
      }
    );

    socket.on('room:leave', () => {
      const meta = socketMeta.get(socket.id);
      if (!meta) return;
      socket.leave(meta.roomCode);
      socketMeta.delete(socket.id);
      limiter.clearPrefix(`${socket.id}:`);
      cancelCountdown(meta.roomCode);

      roomService.removeParticipant(meta.roomCode, meta.participantId);
      const snap = roomService.getRoomSnapshot(meta.roomCode);
      if (snap) {
        const sysMsg = roomService.addMessage({
          roomCode: meta.roomCode,
          participantId: null,
          displayName: 'CINORA',
          avatarId: meta.avatarId,
          content: `${meta.displayName} left the room.`,
          kind: 'system',
        });
        io.to(meta.roomCode).emit('room:state', snap);
        io.to(meta.roomCode).emit('chat:message', sysMsg);
      }
      socket.to(meta.roomCode).emit('peer:left', {
        participantId: meta.participantId,
        displayName: meta.displayName,
      });
    });

    socket.on('disconnect', () => {
      const meta = socketMeta.get(socket.id);
      limiter.clearPrefix(`${socket.id}:`);
      if (!meta) return;
      socketMeta.delete(socket.id);

      // Keep seat reserved so participant can seamlessly reconnect/rejoin!
      roomService.setParticipantSocket(meta.participantId, null, false);
      const snap = roomService.getRoomSnapshot(meta.roomCode);
      if (snap) {
        io.to(meta.roomCode).emit('room:state', snap);
        socket.to(meta.roomCode).emit('peer:disconnected', {
          participantId: meta.participantId,
          displayName: meta.displayName,
        });
      }
    });
  });
}
