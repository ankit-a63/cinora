import type { RealtimeChannel } from '@supabase/supabase-js';
import { extractYouTubeId, type ChatMessage, type MediaState, type RoomSnapshot } from '@shared/index';
import {
  fetchSupabaseMessages,
  fetchSupabaseRoomSnapshot,
  getSupabase,
  mapMessageRow,
} from './supabaseClient';

type Listener = (...args: any[]) => void;

/**
 * Drop-in Socket.IO-compatible Realtime adapter powered by Supabase Broadcast + Postgres.
 * Allows CINORA to run 100% live on Vercel + Free Supabase with zero separate Node server!
 */
export class SupabaseRealtimeAdapter {
  private listeners = new Map<string, Set<Listener>>();
  private channel: RealtimeChannel | null = null;
  private roomCode = '';
  private participantId = '';
  private displayName = 'Guest';
  private avatarId = 'violet';
  private connectedFlag = true;
  private countdownTimer: number | null = null;
  private heartbeatTimer: number | null = null;
  private localSeq = 0;

  get connected(): boolean {
    return this.connectedFlag;
  }

  on(event: string, listener: Listener): this {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, new Set());
    }
    this.listeners.get(event)!.add(listener);
    return this;
  }

  off(event: string, listener?: Listener): this {
    if (!listener) {
      this.listeners.delete(event);
    } else {
      this.listeners.get(event)?.delete(listener);
    }
    return this;
  }

  private dispatch(event: string, ...args: any[]): void {
    const set = this.listeners.get(event);
    if (!set) return;
    set.forEach((fn) => {
      try {
        fn(...args);
      } catch (err) {
        console.warn(`[supabase-rt] listener error on ${event}:`, err);
      }
    });
  }

  private broadcast(event: string, payload: any): void {
    this.channel?.send({
      type: 'broadcast',
      event,
      payload,
    });
  }

  private async broadcastRoomState(): Promise<RoomSnapshot | null> {
    if (!this.roomCode) return null;
    const snap = await fetchSupabaseRoomSnapshot(this.roomCode);
    if (snap) {
      this.dispatch('room:state', snap);
      this.broadcast('room:state', snap);
    }
    return snap;
  }

  private async addSystemMessage(content: string): Promise<void> {
    if (!this.roomCode) return;
    const sb = getSupabase();
    const { data } = await sb
      .from('cinora_messages')
      .insert({
        room_code: this.roomCode,
        participant_id: null,
        display_name: 'CINORA',
        avatar_id: this.avatarId,
        content,
        kind: 'system',
      })
      .select('*')
      .single();
    if (data) {
      const msg = mapMessageRow(data);
      this.dispatch('chat:message', msg);
      this.broadcast('chat:message', msg);
    }
  }

  private ensureChannel(code: string): Promise<void> {
    if (this.channel && this.roomCode === code) {
      return Promise.resolve();
    }
    if (this.channel) {
      getSupabase().removeChannel(this.channel);
      this.channel = null;
    }

    const sb = getSupabase();
    const ch = sb.channel(`cinora-room:${code}`, {
      config: {
        broadcast: { self: false, ack: false },
      },
    });

    const forwardedEvents = [
      'room:state',
      'room:countdown',
      'room:countdown_cancelled',
      'room:enter_cinema',
      'media:sync',
      'media:heartbeat',
      'chat:message',
      'chat:typing',
      'reaction:broadcast',
      'ludo:state',
      'peer:joined',
      'peer:left',
      'peer:disconnected',
      'webrtc:peer_ready',
      'webrtc:offer',
      'webrtc:answer',
      'webrtc:ice-candidate',
      'webrtc:ice-restart',
      'webrtc:screen-state',
    ];

    forwardedEvents.forEach((evt) => {
      ch.on('broadcast', { event: evt }, ({ payload }) => {
        if (evt === 'room:countdown' && payload?.seconds) {
          this.dispatch(evt, payload);
        } else {
          this.dispatch(evt, payload);
        }
      });
    });

    this.channel = ch;
    this.roomCode = code;

    return new Promise((resolve) => {
      let initialResolved = false;
      ch.subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          const wasReconnect = initialResolved;
          initialResolved = true;
          this.connectedFlag = true;
          if (wasReconnect) {
            this.dispatch('connect');
          }
          resolve();
        } else if (status === 'CLOSED' || status === 'CHANNEL_ERROR') {
          this.connectedFlag = false;
          this.dispatch('disconnect');
          resolve();
        }
      });
    });
  }

  emit(event: string, payload?: any, ack?: (res: any) => void): this {
    void this.handleEmit(event, payload, ack);
    return this;
  }

  private async handleEmit(event: string, payload: any, ack?: (res: any) => void): Promise<void> {
    const sb = getSupabase();

    if (event === 'time:ping') {
      ack?.({
        clientSentAt: payload?.clientSentAt ?? Date.now(),
        serverTime: Date.now(),
      });
      return;
    }

    if (event === 'room:join') {
      const code = String(payload?.roomCode || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
      const token = String(payload?.sessionToken || '').trim();
      const { data: participant, error } = await sb
        .from('cinora_participants')
        .select('*')
        .eq('room_code', code)
        .eq('session_token', token)
        .maybeSingle();

      if (error || !participant) {
        ack?.({ ok: false, code: 'UNAUTHORIZED', error: 'Could not verify your seat in this room.' });
        return;
      }

      this.participantId = participant.id;
      this.displayName = participant.display_name;
      this.avatarId = participant.avatar_id;

      await sb
        .from('cinora_participants')
        .update({ is_online: true, last_seen_at: new Date().toISOString() })
        .eq('id', participant.id);

      await this.ensureChannel(code);

      const snapshot = await fetchSupabaseRoomSnapshot(code);
      if (!snapshot) {
        ack?.({ ok: false, code: 'ROOM_NOT_FOUND', error: 'Room not found or expired.' });
        return;
      }
      this.localSeq = snapshot.media.seq || 0;
      const messages = await fetchSupabaseMessages(code);

      ack?.({
        ok: true,
        room: snapshot,
        participantId: participant.id,
        messages,
        serverTime: Date.now(),
      });

      this.broadcast('room:state', snapshot);
      this.broadcast('peer:joined', {
        participantId: participant.id,
        displayName: participant.display_name,
      });

      // Lightweight periodic sync heartbeat from host
      if (this.heartbeatTimer) window.clearInterval(this.heartbeatTimer);
      if (participant.is_host) {
        this.heartbeatTimer = window.setInterval(async () => {
          if (!this.roomCode) return;
          const cur = await fetchSupabaseRoomSnapshot(this.roomCode);
          if (cur?.media.isPlaying) {
            this.broadcast('media:heartbeat', { ...cur.media, serverTime: Date.now() });
          }
        }, 3000);
      }
      return;
    }

    if (!this.roomCode) return;

    switch (event) {
      case 'room:ready': {
        await sb
          .from('cinora_participants')
          .update({ is_ready: Boolean(payload?.ready), last_seen_at: new Date().toISOString() })
          .eq('id', this.participantId);
        const snap = await this.broadcastRoomState();
        if (
          snap &&
          snap.status === 'waiting' &&
          snap.participants.length === 2 &&
          snap.participants.every((p) => p.isReady)
        ) {
          await this.triggerCountdown();
        } else if (!payload?.ready && snap?.status === 'countdown') {
          if (this.countdownTimer) {
            window.clearTimeout(this.countdownTimer);
            this.countdownTimer = null;
          }
          await sb.from('cinora_rooms').update({ status: 'waiting' }).eq('code', this.roomCode);
          this.dispatch('room:countdown_cancelled');
          this.broadcast('room:countdown_cancelled', {});
          await this.broadcastRoomState();
        }
        break;
      }

      case 'room:start_countdown': {
        await this.triggerCountdown();
        break;
      }

      case 'room:enter_solo': {
        await sb
          .from('cinora_rooms')
          .update({ status: 'playing', movie_started_at: new Date().toISOString() })
          .eq('code', this.roomCode);
        const snap = await this.broadcastRoomState();
        if (snap) {
          this.dispatch('room:enter_cinema', { room: snap });
          this.broadcast('room:enter_cinema', { room: snap });
        }
        break;
      }

      case 'room:update_theme': {
        await sb
          .from('cinora_rooms')
          .update({ theme: payload.theme, updated_at: new Date().toISOString() })
          .eq('code', this.roomCode);
        await this.broadcastRoomState();
        await this.addSystemMessage(`${this.displayName} switched theater theme to ${payload.theme}.`);
        break;
      }

      case 'room:set_youtube': {
        const ytId = extractYouTubeId(String(payload?.urlOrId || ''));
        if (!ytId) {
          ack?.({ ok: false, error: 'Please paste a valid YouTube link or 11-character video ID.' });
          return;
        }
        const nowMs = Date.now();
        this.localSeq += 1;
        await sb
          .from('cinora_rooms')
          .update({
            source_type: 'youtube',
            media_url: null,
            media_name: payload?.title || `YouTube • ${ytId}`,
            media_mime: null,
            media_size: null,
            subtitle_url: null,
            youtube_id: ytId,
            is_playing: false,
            playback_time: 0,
            playback_rate: 1,
            last_state_at: nowMs,
            seq: this.localSeq,
            updated_at: new Date(nowMs).toISOString(),
          })
          .eq('code', this.roomCode);

        const snap = await this.broadcastRoomState();
        if (snap) {
          this.dispatch('media:sync', snap.media);
          this.broadcast('media:sync', snap.media);
          await this.addSystemMessage(`${this.displayName} queued a YouTube video (${ytId}).`);
          ack?.({ ok: true, media: snap.media });
        }
        break;
      }

      case 'room:clear_media': {
        const nowMs = Date.now();
        this.localSeq += 1;
        await sb
          .from('cinora_rooms')
          .update({
            source_type: 'none',
            media_url: null,
            media_name: null,
            media_mime: null,
            media_size: null,
            subtitle_url: null,
            youtube_id: null,
            is_playing: false,
            playback_time: 0,
            playback_rate: 1,
            last_state_at: nowMs,
            seq: this.localSeq,
            updated_at: new Date(nowMs).toISOString(),
          })
          .eq('code', this.roomCode);
        const snap = await this.broadcastRoomState();
        if (snap) {
          this.dispatch('media:sync', snap.media);
          this.broadcast('media:sync', snap.media);
        }
        break;
      }

      case 'media:action': {
        const action = payload?.action;
        if (action === 'sync_request') {
          const snap = await fetchSupabaseRoomSnapshot(this.roomCode);
          if (snap) {
            this.dispatch('media:sync', {
              ...snap.media,
              actorId: null,
              action: 'sync_request',
              serverTime: Date.now(),
            });
          }
          return;
        }

        const nowMs = Date.now();
        this.localSeq += 1;
        const patch: Record<string, any> = {
          last_state_at: nowMs,
          seq: this.localSeq,
          updated_at: new Date(nowMs).toISOString(),
        };
        if (action === 'play') {
          patch.is_playing = true;
          if (typeof payload.playbackTime === 'number') patch.playback_time = payload.playbackTime;
          if (typeof payload.playbackRate === 'number') patch.playback_rate = payload.playbackRate;
        } else if (action === 'pause') {
          patch.is_playing = false;
          if (typeof payload.playbackTime === 'number') patch.playback_time = payload.playbackTime;
        } else if (action === 'seek') {
          if (typeof payload.playbackTime === 'number') patch.playback_time = payload.playbackTime;
        } else if (action === 'rate') {
          if (typeof payload.playbackRate === 'number') patch.playback_rate = payload.playbackRate;
          if (typeof payload.playbackTime === 'number') patch.playback_time = payload.playbackTime;
        }

        const { data: updated } = await sb
          .from('cinora_rooms')
          .update(patch)
          .eq('code', this.roomCode)
          .select('*')
          .maybeSingle();

        const mediaPayload: MediaState & { actorId: string; actorName: string; action: string; serverTime: number } = {
          sourceType: updated?.source_type ?? 'none',
          mediaUrl: updated?.media_url ?? null,
          mediaName: updated?.media_name ?? null,
          mediaMime: updated?.media_mime ?? null,
          mediaSize: updated?.media_size ?? null,
          subtitleUrl: updated?.subtitle_url ?? null,
          youtubeId: updated?.youtube_id ?? null,
          isPlaying: Boolean(updated?.is_playing ?? (action === 'play')),
          playbackTime: Number(updated?.playback_time ?? payload?.playbackTime ?? 0),
          playbackRate: Number(updated?.playback_rate ?? payload?.playbackRate ?? 1),
          lastStateAt: nowMs,
          seq: Number(updated?.seq ?? this.localSeq),
          actorId: this.participantId,
          actorName: this.displayName,
          action,
          serverTime: nowMs,
        };

        this.broadcast('media:sync', mediaPayload);
        break;
      }

      case 'chat:send': {
        const content = String(payload?.content || '').trim().slice(0, 600);
        if (!content) return;
        const { data } = await sb
          .from('cinora_messages')
          .insert({
            room_code: this.roomCode,
            participant_id: this.participantId || null,
            display_name: this.displayName,
            avatar_id: this.avatarId,
            content,
            kind: 'chat',
          })
          .select('*')
          .single();
        if (data) {
          const msg: ChatMessage = mapMessageRow(data);
          this.dispatch('chat:message', msg);
          this.broadcast('chat:message', msg);
          ack?.({ ok: true, message: msg });
        }
        break;
      }

      case 'chat:typing': {
        this.broadcast('chat:typing', {
          participantId: this.participantId,
          displayName: this.displayName,
          isTyping: Boolean(payload?.isTyping),
        });
        break;
      }

      case 'reaction:send': {
        const ev = {
          id: crypto.randomUUID(),
          participantId: this.participantId,
          displayName: this.displayName,
          emoji: String(payload?.emoji || '❤️').slice(0, 12),
          effect: payload?.effect || 'float',
          createdAt: Date.now(),
        };
        this.dispatch('reaction:broadcast', ev);
        this.broadcast('reaction:broadcast', ev);
        break;
      }

      case 'ludo:state': {
        this.dispatch('ludo:state', payload);
        this.broadcast('ludo:state', payload);
        break;
      }

      case 'webrtc:media-state': {
        await sb
          .from('cinora_participants')
          .update({
            camera_on: Boolean(payload?.cameraOn),
            mic_on: Boolean(payload?.micOn),
            last_seen_at: new Date().toISOString(),
          })
          .eq('id', this.participantId);
        await this.broadcastRoomState();
        break;
      }

      case 'webrtc:ready':
        this.broadcast('webrtc:peer_ready', {
          participantId: this.participantId,
          displayName: this.displayName,
        });
        break;

      case 'webrtc:offer':
      case 'webrtc:answer':
      case 'webrtc:ice-candidate':
      case 'webrtc:ice-restart':
        this.broadcast(event, { fromId: this.participantId, ...(payload || {}) });
        break;

      case 'webrtc:screen-state':
        this.broadcast('webrtc:screen-state', {
          active: Boolean(payload?.active),
          presenterId: this.participantId,
          presenterName: this.displayName,
          videoTrackId: payload?.videoTrackId ?? null,
          audioTrackId: payload?.audioTrackId ?? null,
        });
        await this.addSystemMessage(
          payload?.active
            ? `${this.displayName} started screen mirroring.`
            : `${this.displayName} stopped screen mirroring.`
        );
        break;

      case 'room:leave': {
        if (this.heartbeatTimer) {
          window.clearInterval(this.heartbeatTimer);
          this.heartbeatTimer = null;
        }
        if (this.countdownTimer) {
          window.clearTimeout(this.countdownTimer);
          this.countdownTimer = null;
        }
        await sb.from('cinora_participants').delete().eq('id', this.participantId);
        this.broadcast('peer:left', {
          participantId: this.participantId,
          displayName: this.displayName,
        });
        await this.addSystemMessage(`${this.displayName} left the room.`);
        await this.broadcastRoomState();
        break;
      }
    }
  }

  private async triggerCountdown(): Promise<void> {
    if (this.countdownTimer) return;
    const sb = getSupabase();
    await sb.from('cinora_rooms').update({ status: 'countdown' }).eq('code', this.roomCode);
    const cd = { seconds: 3, startsAt: Date.now() + 3000 };
    this.dispatch('room:countdown', cd);
    this.broadcast('room:countdown', cd);
    await this.broadcastRoomState();

    this.countdownTimer = window.setTimeout(async () => {
      this.countdownTimer = null;
      await sb
        .from('cinora_rooms')
        .update({ status: 'playing', movie_started_at: new Date().toISOString() })
        .eq('code', this.roomCode);
      const snap = await this.broadcastRoomState();
      if (snap) {
        this.dispatch('room:enter_cinema', { room: snap });
        this.broadcast('room:enter_cinema', { room: snap });
      }
    }, 3250);
  }

  notifyMediaUpdated(room: RoomSnapshot): void {
    this.dispatch('room:state', room);
    this.broadcast('room:state', room);
    this.dispatch('media:sync', room.media);
    this.broadcast('media:sync', room.media);
  }

  disconnect(): void {
    if (this.heartbeatTimer) {
      window.clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.countdownTimer) {
      window.clearTimeout(this.countdownTimer);
      this.countdownTimer = null;
    }
    if (this.channel) {
      getSupabase().removeChannel(this.channel);
      this.channel = null;
    }
    this.roomCode = '';
    this.connectedFlag = false;
  }
}
