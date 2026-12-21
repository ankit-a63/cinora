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
import { extractYouTubeId, type MediaState, type ParticipantState, type RoomSnapshot } from '@shared/index';
import {
  fetchFirebaseMessages,
  fetchFirebaseRoomSnapshot,
  getFirebaseAuth,
  getFirebaseDb,
  mapFbMessage,
  mapFbParticipant,
} from './firebaseClient';

type Listener = (...args: any[]) => void;

/**
 * High-speed Socket.IO-compatible Realtime adapter backed by Cloud Firestore listeners.
 * Uses local snapshot caches (roomDataCache + participantsCache) so every onSnapshot
 * pushes updates to the UI instantaneously with ZERO extra getDoc/getDocs round-trips!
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

  // In-memory snapshot cache for instant zero-latency room:state updates
  private roomDataCache: any = null;
  private participantsCache: ParticipantState[] = [];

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

  private buildCachedSnapshot(): RoomSnapshot | null {
    const r = this.roomDataCache;
    if (!r || !this.roomCode) return null;
    const nowMs = Date.now();
    const elapsedSec = r.isPlaying
      ? Math.max(0, (nowMs - Number(r.lastStateAt || nowMs)) / 1000) * (Number(r.playbackRate) || 1)
      : 0;

    return {
      code: r.code || this.roomCode,
      title: r.title || 'Private Screening',
      theme: r.theme || 'classic',
      status: r.status || 'waiting',
      createdAt: r.createdAt || new Date(nowMs).toISOString(),
      expiresAt: r.expiresAt || new Date(nowMs + 12 * 3600_000).toISOString(),
      movieStartedAt: r.movieStartedAt ?? null,
      maxParticipants: 2,
      participants: this.participantsCache,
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

  private emitCachedState(): void {
    const snap = this.buildCachedSnapshot();
    if (snap) this.dispatch('room:state', snap);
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
    // Generous 60s skew window so minor clock differences between phone & laptop NEVER drop events!
    this.joinedAtMs = Date.now() - 60_000;
    this.seenEvents.clear();
    this.seenMessages.clear();

    // 1. Live room document listener (zero extra reads + guaranteed media:sync bridge!)
    this.unsubs.push(
      onSnapshot(doc(db, 'rooms', code), (docSnap) => {
        if (!docSnap.exists()) return;
        const prevStatus = this.roomDataCache?.status;
        const prevSeq = Number(this.roomDataCache?.seq ?? -1);
        const nextData = docSnap.data();
        const nextSeq = Number(nextData.seq ?? 0);
        this.roomDataCache = nextData;

        // If another participant updated playback (higher seq than our last local emit),
        // IMMEDIATELY fire media:sync so YouTube/MP4 play/pause/seek NEVER misses a beat!
        if (nextSeq > prevSeq && nextSeq > this.localSeq) {
          this.localSeq = nextSeq;
          const snap = this.buildCachedSnapshot();
          if (snap) {
            this.dispatch('media:sync', {
              ...snap.media,
              actorId: 'remote',
              action: snap.media.isPlaying ? 'play' : 'pause',
              serverTime: Date.now(),
            });
          }
        } else if (nextSeq > this.localSeq) {
          this.localSeq = nextSeq;
        }

        this.emitCachedState();

        // Instant enter trigger when room status flips to 'playing'
        if (prevStatus && prevStatus !== 'playing' && nextData.status === 'playing') {
          this.dispatch('room:enter_cinema', { code });
        }
      })
    );

    // 2. Live participants listener (zero extra reads!)
    this.unsubs.push(
      onSnapshot(collection(db, 'rooms', code, 'participants'), (colSnap) => {
        const list = colSnap.docs
          .map((d) => mapFbParticipant(d.id, d.data()))
          .sort((a, b) => a.joinedAt.localeCompare(b.joinedAt));
        this.participantsCache = list;
        this.emitCachedState();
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

    // 4. Ephemeral real-time signaling, sync, reactions & Ludo game events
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

            const broadcastToSelf =
              type === 'reaction:broadcast' ||
              type === 'room:countdown' ||
              type === 'room:countdown_cancelled' ||
              type === 'room:enter_cinema' ||
              type === 'ludo:state';

            if (!broadcastToSelf && senderUid === this.uid) return;

            const decodedPayload = { ...payload };
            if (typeof decodedPayload.sdpJson === 'string') {
              try {
                decodedPayload.sdp = JSON.parse(decodedPayload.sdpJson);
              } catch {}
              delete decodedPayload.sdpJson;
            }
            if (typeof decodedPayload.candidateJson === 'string') {
              try {
                decodedPayload.candidate = JSON.parse(decodedPayload.candidateJson);
              } catch {}
              delete decodedPayload.candidateJson;
            }
            if (typeof decodedPayload.stateJson === 'string') {
              try {
                decodedPayload.state = JSON.parse(decodedPayload.stateJson);
              } catch {}
              delete decodedPayload.stateJson;
            }

            this.dispatch(type, decodedPayload);

            // Auto-clean consumed peer-specific WebRTC signals to keep subcollection fast & tiny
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
      this.participantsCache = snap.participants;
      this.roomDataCache = {
        ...snap,
        ...snap.media,
      };

      const messages = await fetchFirebaseMessages(code);
      this.subscribeRoom(code);
      messages.forEach((m) => this.seenMessages.add(m.id));

      void updateDoc(doc(db, 'rooms', code, 'participants', user.uid), {
        isOnline: true,
        lastSeenAt: new Date().toISOString(),
      }).catch(() => {});

      ack?.({
        ok: true,
        room: snap,
        participantId: user.uid,
        messages,
        serverTime: Date.now(),
      });

      void this.emitEvent('peer:joined', {
        participantId: user.uid,
        displayName: me.displayName,
      });

      // Fast sync heartbeat directly from memory cache (zero extra Firestore read!)
      if (me.isHost) {
        this.heartbeatTimer = window.setInterval(() => {
          const cur = this.buildCachedSnapshot();
          if (cur?.media.isPlaying) {
            void this.emitEvent('media:heartbeat', { ...cur.media, serverTime: Date.now() });
          }
        }, 3500);
      }
      return;
    }

    if (!this.roomCode || !this.uid) return;

    switch (event) {
      case 'room:ready': {
        const nextReady = Boolean(payload?.ready);
        // Optimistic instant local update!
        this.participantsCache = this.participantsCache.map((p) =>
          p.id === this.uid ? { ...p, isReady: nextReady } : p
        );
        this.emitCachedState();

        await updateDoc(doc(db, 'rooms', this.roomCode, 'participants', this.uid), {
          isReady: nextReady,
          lastSeenAt: new Date().toISOString(),
        });

        const snap = this.buildCachedSnapshot();
        if (
          snap &&
          snap.status === 'waiting' &&
          snap.participants.length === 2 &&
          snap.participants.every((p) => p.isReady)
        ) {
          await this.triggerCountdown();
        } else if (!nextReady && snap?.status === 'countdown') {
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
        this.dispatch('room:enter_cinema', { code: this.roomCode });
        await updateDoc(doc(db, 'rooms', this.roomCode), {
          status: 'playing',
          movieStartedAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        });
        await this.emitEvent('room:enter_cinema', { code: this.roomCode });
        break;
      }

      case 'room:update_theme': {
        if (this.roomDataCache) {
          this.roomDataCache = { ...this.roomDataCache, theme: payload.theme };
          this.emitCachedState();
        }
        await updateDoc(doc(db, 'rooms', this.roomCode), {
          theme: payload.theme,
          updatedAt: new Date().toISOString(),
        });
        void this.addSystemMessage(`${this.displayName} switched theater theme to ${payload.theme}.`);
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
        const patch = {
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
        };
        this.roomDataCache = { ...(this.roomDataCache || {}), ...patch };
        this.emitCachedState();
        const mediaSnap = this.buildCachedSnapshot()!.media;
        this.dispatch('media:sync', mediaSnap);
        ack?.({ ok: true, media: mediaSnap });

        await updateDoc(doc(db, 'rooms', this.roomCode), patch);
        void this.emitEvent('media:sync', mediaSnap);
        void this.addSystemMessage(`${this.displayName} queued a YouTube video (${ytId}).`);
        break;
      }

      case 'room:clear_media': {
        const nowMs = Date.now();
        this.localSeq += 1;
        const patch = {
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
        };
        this.roomDataCache = { ...(this.roomDataCache || {}), ...patch };
        this.emitCachedState();
        const mediaSnap = this.buildCachedSnapshot()!.media;
        this.dispatch('media:sync', mediaSnap);
        await updateDoc(doc(db, 'rooms', this.roomCode), patch);
        void this.emitEvent('media:sync', mediaSnap);
        break;
      }

      case 'media:action': {
        const action = payload?.action;
        if (action === 'sync_request') {
          const snap = this.buildCachedSnapshot() || (await fetchFirebaseRoomSnapshot(this.roomCode));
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
        this.roomDataCache = { ...(this.roomDataCache || {}), ...patch };
        const mediaSnap: MediaState & { actorId: string; actorName: string; action: string; serverTime: number } = {
          ...(this.buildCachedSnapshot()!.media),
          actorId: this.uid,
          actorName: this.displayName,
          action,
          serverTime: nowMs,
        };
        // Emit peer event FIRST for lowest possible latency!
        void this.emitEvent('media:sync', mediaSnap);
        void updateDoc(doc(db, 'rooms', this.roomCode), patch);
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
        void this.emitEvent('chat:typing', {
          participantId: this.uid,
          displayName: this.displayName,
          isTyping: Boolean(payload?.isTyping),
        });
        break;
      }

      case 'reaction:send': {
        const ev = {
          id: crypto.randomUUID(),
          participantId: this.uid,
          displayName: this.displayName,
          emoji: String(payload?.emoji || '❤️').slice(0, 12),
          effect: payload?.effect || 'float',
          createdAt: Date.now(),
        };
        // Instant local feedback!
        this.dispatch('reaction:broadcast', ev);
        void this.emitEvent('reaction:broadcast', ev);
        break;
      }

      case 'ludo:state': {
        // Instant local apply + broadcast live to partner!
        this.dispatch('ludo:state', { state: payload?.state, senderUid: this.uid });
        void this.emitEvent('ludo:state', {
          stateJson: JSON.stringify(payload?.state ?? {}),
          senderUid: this.uid,
        });
        break;
      }

      case 'webrtc:media-state': {
        this.participantsCache = this.participantsCache.map((p) =>
          p.id === this.uid
            ? { ...p, cameraOn: Boolean(payload?.cameraOn), micOn: Boolean(payload?.micOn) }
            : p
        );
        this.emitCachedState();
        void updateDoc(doc(db, 'rooms', this.roomCode, 'participants', this.uid), {
          cameraOn: Boolean(payload?.cameraOn),
          micOn: Boolean(payload?.micOn),
          lastSeenAt: new Date().toISOString(),
        }).catch(() => {});
        break;
      }

      case 'webrtc:ready':
        void this.emitEvent('webrtc:peer_ready', {
          participantId: this.uid,
          displayName: this.displayName,
        });
        break;

      case 'webrtc:offer':
      case 'webrtc:answer': {
        const rawSdp = payload?.sdp;
        const sdpJson = rawSdp ? JSON.stringify({ type: rawSdp.type, sdp: rawSdp.sdp }) : '';
        void this.emitEvent(event, { fromId: this.uid, sdpJson });
        break;
      }
      case 'webrtc:ice-candidate': {
        const cand = payload?.candidate;
        const candidateJson = cand ? JSON.stringify(cand) : '';
        void this.emitEvent(event, { fromId: this.uid, candidateJson });
        break;
      }
      case 'webrtc:ice-restart':
        void this.emitEvent(event, { fromId: this.uid });
        break;

      case 'webrtc:screen-state':
        void this.emitEvent('webrtc:screen-state', {
          active: Boolean(payload?.active),
          presenterId: this.uid,
          presenterName: this.displayName,
          videoTrackId: payload?.videoTrackId ?? null,
          audioTrackId: payload?.audioTrackId ?? null,
        });
        void this.addSystemMessage(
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
    const code = this.roomCode;
    // Dispatch immediately locally AND broadcast lightweight event
    this.dispatch('room:countdown', { seconds: 3, startsAt: Date.now() + 3000 });
    void updateDoc(doc(db, 'rooms', code), { status: 'countdown' }).catch(() => {});
    void this.emitEvent('room:countdown', { seconds: 3, startsAt: Date.now() + 3000 });

    this.countdownTimer = window.setTimeout(async () => {
      this.countdownTimer = null;
      await updateDoc(doc(db, 'rooms', code), {
        status: 'playing',
        movieStartedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      }).catch(() => {});
      // Minimal payload — guaranteed to pass strict rules & never stall!
      this.dispatch('room:enter_cinema', { code });
      void this.emitEvent('room:enter_cinema', { code });
    }, 3100);
  }

  notifyMediaUpdated(room: RoomSnapshot): void {
    this.roomDataCache = { ...room, ...room.media };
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
