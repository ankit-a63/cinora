import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  orderBy,
  query,
  updateDoc,
  type Unsubscribe,
} from 'firebase/firestore';
import { extractYouTubeId, type MediaState, type RoomSnapshot } from '@shared/index';
import {
  fetchFirebaseMessages,
  fetchFirebaseRoomSnapshot,
  getFirebaseAuth,
  getFirebaseDb,
  mapFbMessage,
} from './firebaseClient';

type Listener = (...args: any[]) => void;

/**
 * Drop-in Socket.IO-compatible Realtime adapter backed by Cloud Firestore listeners.
 * Uses:
 *   - rooms/{code} for authoritative media playback & room status
 *   - rooms/{code}/participants for live seat presence, ready status, cam/mic flags
 *   - rooms/{code}/messages for real-time chat & system messages
 *   - rooms/{code}/events for ephemeral WebRTC signaling, screen-mirroring, typing & reactions
 */
export class FirebaseRealtimeAdapter {
  private listeners = new Map<string, Set<Listener>>();
  private unsubs: Unsubscribe[] = [];
  private roomCode = '';
  private uid = '';
  private displayName = 'Guest';
  private avatarId = 'violet';
  private connectedFlag = true;
  private localSeq = 0;
  private countdownTimer: number | null = null;
  private heartbeatTimer: number | null = null;
  private joinedAtMs = Date.now();
  private seenEvents = new Set<string>();
  private seenMessages = new Set<string>();

  get connected(): boolean {
    return this.connectedFlag;
  }

  on(event: string, listener: Listener): this {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set());
    this.listeners.get(event)!.add(listener);
    return this;
  }

  off(event: string, listener?: Listener): this {
    if (!listener) this.listeners.delete(event);
    else this.listeners.get(event)?.delete(listener);
    return this;
  }

  private dispatch(event: string, ...args: any[]): void {
    this.listeners.get(event)?.forEach((fn) => {
      try {
        fn(...args);
      } catch (err) {
        console.warn(`[firebase-rt] listener error on ${event}:`, err);
      }
    });
  }

  private async emitEvent(type: string, payload: Record<string, any> = {}): Promise<void> {
    if (!this.roomCode || !this.uid) return;
    const db = getFirebaseDb();
    try {
      await addDoc(collection(db, 'rooms', this.roomCode, 'events'), {
        type,
        senderUid: this.uid,
        payload,
        createdAt: Date.now(),
      });
    } catch (err) {
      console.warn(`[firebase-rt] failed emitting ${type}:`, err);
    }
  }

  private async addSystemMessage(content: string): Promise<void> {
    if (!this.roomCode) return;
    const db = getFirebaseDb();
    try {
      await addDoc(collection(db, 'rooms', this.roomCode, 'messages'), {
        roomCode: this.roomCode,
        participantId: null,
        displayName: 'CINORA',
        avatarId: this.avatarId,
        content: content.slice(0, 600),
        kind: 'system',
        createdAt: new Date().toISOString(),
      });
    } catch {
      // ignore
    }
  }

  private cleanupSubscriptions(): void {
    this.unsubs.forEach((u) => {
      try {
        u();
      } catch {}
    });
    this.unsubs = [];
    if (this.heartbeatTimer) {
      window.clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.countdownTimer) {
      window.clearTimeout(this.countdownTimer);
      this.countdownTimer = null;
    }
  }

  private subscribeRoom(code: string): void {
    this.cleanupSubscriptions();
    const db = getFirebaseDb();
    this.joinedAtMs = Date.now() - 2000;
    this.seenEvents.clear();
    this.seenMessages.clear();

    // 1. Live room document listener
    this.unsubs.push(
      onSnapshot(doc(db, 'rooms', code), async () => {
        const snap = await fetchFirebaseRoomSnapshot(code);
        if (snap) this.dispatch('room:state', snap);
      })
    );

    // 2. Live participants listener
    this.unsubs.push(
      onSnapshot(collection(db, 'rooms', code, 'participants'), async () => {
        const snap = await fetchFirebaseRoomSnapshot(code);
        if (snap) this.dispatch('room:state', snap);
      })
    );

    // 3. Live messages listener
    this.unsubs.push(
      onSnapshot(
        query(collection(db, 'rooms', code, 'messages'), orderBy('createdAt', 'asc')),
        (snap) => {
          snap.docChanges().forEach((change) => {
            if (change.type === 'added' && !this.seenMessages.has(change.doc.id)) {
              this.seenMessages.add(change.doc.id);
              const msg = mapFbMessage(change.doc.id, change.doc.data());
              this.dispatch('chat:message', msg);
            }
          });
        }
      )
    );

    // 4. Ephemeral real-time signaling & sync events
    this.unsubs.push(
      onSnapshot(
        query(collection(db, 'rooms', code, 'events'), orderBy('createdAt', 'asc')),
        (snap) => {
          snap.docChanges().forEach((change) => {
            if (change.type !== 'added') return;
            const id = change.doc.id;
            if (this.seenEvents.has(id)) return;
            this.seenEvents.add(id);

            const data = change.doc.data();
            const createdAt = Number(data.createdAt || 0);
            if (createdAt < this.joinedAtMs) return;

            const type = String(data.type || '');
            const senderUid = String(data.senderUid || '');
            const payload = data.payload || {};

            // Echo reactions and countdown to everyone; skip self for peer-to-peer signals
            const broadcastToSelf =
              type === 'reaction:broadcast' ||
              type === 'room:countdown' ||
              type === 'room:countdown_cancelled' ||
              type === 'room:enter_cinema';

            if (!broadcastToSelf && senderUid === this.uid) return;

            // Reconstruct plain RTCSessionDescription / RTCIceCandidate objects from JSON strings
            const decodedPayload = { ...payload };
            if (typeof decodedPayload.sdpJson === 'string') {
              try {
                decodedPayload.sdp = JSON.parse(decodedPayload.sdpJson);
              } catch {
                // ignore
              }
              delete decodedPayload.sdpJson;
            }
            if (typeof decodedPayload.candidateJson === 'string') {
              try {
                decodedPayload.candidate = JSON.parse(decodedPayload.candidateJson);
              } catch {
                // ignore
              }
              delete decodedPayload.candidateJson;
            }

            this.dispatch(type, decodedPayload);

            // Best-effort cleanup of consumed ephemeral signals older than 8s or peer-specific WebRTC
            if (senderUid !== this.uid && type.startsWith('webrtc:')) {
              deleteDoc(doc(db, 'rooms', code, 'events', id)).catch(() => {});
            }
          });
        }
      )
    );
  }

  emit(event: string, payload?: any, ack?: (res: any) => void): this {
    void this.handleEmit(event, payload, ack);
    return this;
  }

  private async handleEmit(event: string, payload: any, ack?: (res: any) => void): Promise<void> {
    const db = getFirebaseDb();
    const user = getFirebaseAuth().currentUser;

    if (event === 'time:ping') {
      ack?.({ clientSentAt: payload?.clientSentAt ?? Date.now(), serverTime: Date.now() });
      return;
    }

    if (event === 'room:join') {
      const code = String(payload?.roomCode || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (!user) {
        ack?.({ ok: false, code: 'UNAUTHORIZED', error: 'Please sign in first.' });
        return;
      }

      const snap = await fetchFirebaseRoomSnapshot(code);
      if (!snap) {
        ack?.({ ok: false, code: 'ROOM_NOT_FOUND', error: 'Room not found or expired.' });
        return;
      }
      const me = snap.participants.find((p) => p.id === user.uid);
      if (!me) {
        ack?.({ ok: false, code: 'UNAUTHORIZED', error: 'Could not verify your seat in this room.' });
        return;
      }

      this.uid = user.uid;
      this.displayName = me.displayName;
      this.avatarId = me.avatarId;
      this.roomCode = code;
      this.localSeq = snap.media.seq || 0;
      this.connectedFlag = true;

      await updateDoc(doc(db, 'rooms', code, 'participants', user.uid), {
        isOnline: true,
        lastSeenAt: new Date().toISOString(),
      }).catch(() => {});

      const messages = await fetchFirebaseMessages(code);
      this.subscribeRoom(code);
      messages.forEach((m) => this.seenMessages.add(m.id));

      ack?.({
        ok: true,
        room: snap,
        participantId: user.uid,
        messages,
        serverTime: Date.now(),
      });

      await this.emitEvent('peer:joined', {
        participantId: user.uid,
        displayName: me.displayName,
      });

      if (me.isHost) {
        this.heartbeatTimer = window.setInterval(async () => {
          if (!this.roomCode) return;
          const cur = await fetchFirebaseRoomSnapshot(this.roomCode);
          if (cur?.media.isPlaying) {
            await this.emitEvent('media:heartbeat', { ...cur.media, serverTime: Date.now() });
          }
        }, 4000);
      }
      return;
    }

    if (!this.roomCode || !this.uid) return;

    switch (event) {
      case 'room:ready': {
        await updateDoc(doc(db, 'rooms', this.roomCode, 'participants', this.uid), {
          isReady: Boolean(payload?.ready),
          lastSeenAt: new Date().toISOString(),
        });
        const snap = await fetchFirebaseRoomSnapshot(this.roomCode);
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
          await updateDoc(doc(db, 'rooms', this.roomCode), { status: 'waiting' });
          await this.emitEvent('room:countdown_cancelled', {});
        }
        break;
      }

      case 'room:start_countdown': {
        await this.triggerCountdown();
        break;
      }

      case 'room:enter_solo': {
        await updateDoc(doc(db, 'rooms', this.roomCode), {
          status: 'playing',
          movieStartedAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        });
        const snap = await fetchFirebaseRoomSnapshot(this.roomCode);
        await this.emitEvent('room:enter_cinema', { room: snap });
        break;
      }

      case 'room:update_theme': {
        await updateDoc(doc(db, 'rooms', this.roomCode), {
          theme: payload.theme,
          updatedAt: new Date().toISOString(),
        });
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
        await updateDoc(doc(db, 'rooms', this.roomCode), {
          sourceType: 'youtube',
          mediaUrl: null,
          mediaName: payload?.title || `YouTube • ${ytId}`,
          mediaMime: null,
          mediaSize: null,
          subtitleUrl: null,
          youtubeId: ytId,
          isPlaying: false,
          playbackTime: 0,
          playbackRate: 1,
          lastStateAt: nowMs,
          seq: this.localSeq,
          updatedAt: new Date(nowMs).toISOString(),
        });
        const snap = await fetchFirebaseRoomSnapshot(this.roomCode);
        if (snap) {
          this.dispatch('media:sync', snap.media);
          await this.emitEvent('media:sync', snap.media);
          await this.addSystemMessage(`${this.displayName} queued a YouTube video (${ytId}).`);
          ack?.({ ok: true, media: snap.media });
        }
        break;
      }

      case 'room:clear_media': {
        const nowMs = Date.now();
        this.localSeq += 1;
        await updateDoc(doc(db, 'rooms', this.roomCode), {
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
          seq: this.localSeq,
          updatedAt: new Date(nowMs).toISOString(),
        });
        const snap = await fetchFirebaseRoomSnapshot(this.roomCode);
        if (snap) {
          this.dispatch('media:sync', snap.media);
          await this.emitEvent('media:sync', snap.media);
        }
        break;
      }

      case 'media:action': {
        const action = payload?.action;
        if (action === 'sync_request') {
          const snap = await fetchFirebaseRoomSnapshot(this.roomCode);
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
          lastStateAt: nowMs,
          seq: this.localSeq,
          updatedAt: new Date(nowMs).toISOString(),
        };
        if (action === 'play') {
          patch.isPlaying = true;
          if (typeof payload.playbackTime === 'number') patch.playbackTime = payload.playbackTime;
          if (typeof payload.playbackRate === 'number') patch.playbackRate = payload.playbackRate;
        } else if (action === 'pause') {
          patch.isPlaying = false;
          if (typeof payload.playbackTime === 'number') patch.playbackTime = payload.playbackTime;
        } else if (action === 'seek') {
          if (typeof payload.playbackTime === 'number') patch.playbackTime = payload.playbackTime;
        } else if (action === 'rate') {
          if (typeof payload.playbackRate === 'number') patch.playbackRate = payload.playbackRate;
          if (typeof payload.playbackTime === 'number') patch.playbackTime = payload.playbackTime;
        }
        await updateDoc(doc(db, 'rooms', this.roomCode), patch);
        const snap = await fetchFirebaseRoomSnapshot(this.roomCode);
        if (snap) {
          const mediaPayload: MediaState & { actorId: string; actorName: string; action: string; serverTime: number } = {
            ...snap.media,
            actorId: this.uid,
            actorName: this.displayName,
            action,
            serverTime: nowMs,
          };
          await this.emitEvent('media:sync', mediaPayload);
        }
        break;
      }

      case 'chat:send': {
        const content = String(payload?.content || '').trim().slice(0, 600);
        if (!content) return;
        const ref = await addDoc(collection(db, 'rooms', this.roomCode, 'messages'), {
          roomCode: this.roomCode,
          participantId: this.uid,
          displayName: this.displayName,
          avatarId: this.avatarId,
          content,
          kind: 'chat',
          createdAt: new Date().toISOString(),
        });
        ack?.({ ok: true, id: ref.id });
        break;
      }

      case 'chat:typing': {
        await this.emitEvent('chat:typing', {
          participantId: this.uid,
          displayName: this.displayName,
          isTyping: Boolean(payload?.isTyping),
        });
        break;
      }

      case 'reaction:send': {
        await this.emitEvent('reaction:broadcast', {
          id: crypto.randomUUID(),
          participantId: this.uid,
          displayName: this.displayName,
          emoji: String(payload?.emoji || '❤️').slice(0, 12),
          effect: payload?.effect || 'float',
          createdAt: Date.now(),
        });
        break;
      }

      case 'webrtc:media-state': {
        await updateDoc(doc(db, 'rooms', this.roomCode, 'participants', this.uid), {
          cameraOn: Boolean(payload?.cameraOn),
          micOn: Boolean(payload?.micOn),
          lastSeenAt: new Date().toISOString(),
        }).catch(() => {});
        break;
      }

      case 'webrtc:ready':
        await this.emitEvent('webrtc:peer_ready', {
          participantId: this.uid,
          displayName: this.displayName,
        });
        break;

      case 'webrtc:offer':
      case 'webrtc:answer': {
        const rawSdp = payload?.sdp;
        const sdpJson = rawSdp
          ? JSON.stringify({ type: rawSdp.type, sdp: rawSdp.sdp })
          : '';
        await this.emitEvent(event, { fromId: this.uid, sdpJson });
        break;
      }
      case 'webrtc:ice-candidate': {
        const cand = payload?.candidate;
        const candidateJson = cand ? JSON.stringify(cand) : '';
        await this.emitEvent(event, { fromId: this.uid, candidateJson });
        break;
      }
      case 'webrtc:ice-restart':
        await this.emitEvent(event, { fromId: this.uid });
        break;

      case 'webrtc:screen-state':
        await this.emitEvent('webrtc:screen-state', {
          active: Boolean(payload?.active),
          presenterId: this.uid,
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
        const leavingCode = this.roomCode;
        const leavingName = this.displayName;
        this.cleanupSubscriptions();
        await deleteDoc(doc(db, 'rooms', leavingCode, 'participants', this.uid)).catch(() => {});
        await this.emitEvent('peer:left', { participantId: this.uid, displayName: leavingName });
        await this.addSystemMessage(`${leavingName} left the room.`);
        break;
      }
    }
  }

  private async triggerCountdown(): Promise<void> {
    if (this.countdownTimer) return;
    const db = getFirebaseDb();
    await updateDoc(doc(db, 'rooms', this.roomCode), { status: 'countdown' });
    await this.emitEvent('room:countdown', { seconds: 3, startsAt: Date.now() + 3000 });

    this.countdownTimer = window.setTimeout(async () => {
      this.countdownTimer = null;
      await updateDoc(doc(db, 'rooms', this.roomCode), {
        status: 'playing',
        movieStartedAt: new Date().toISOString(),
      });
      const snap = await fetchFirebaseRoomSnapshot(this.roomCode);
      await this.emitEvent('room:enter_cinema', { room: snap });
    }, 3250);
  }

  notifyMediaUpdated(room: RoomSnapshot): void {
    this.dispatch('room:state', room);
    this.dispatch('media:sync', room.media);
    void this.emitEvent('media:sync', room.media);
  }

  disconnect(): void {
    this.cleanupSubscriptions();
    this.roomCode = '';
    this.connectedFlag = false;
  }
}
