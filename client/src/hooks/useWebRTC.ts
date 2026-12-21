import { useCallback, useEffect, useRef, useState } from 'react';
import type { ConnectionQuality } from '@shared/index';
import { api } from '../services/api';

interface UseWebRTCOptions {
  socket: any;
  roomCode: string;
  isHost: boolean;
  enabled: boolean;
  preferredVideoDeviceId?: string;
  preferredAudioDeviceId?: string;
}

export interface ScreenMirrorState {
  isSharingLocal: boolean;
  isReceivingRemote: boolean;
  presenterName: string | null;
  localScreenStream: MediaStream | null;
  remoteScreenStream: MediaStream | null;
  screenError: string | null;
  startScreenShare: () => Promise<void>;
  stopScreenShare: () => void;
}

export interface WebRTCState extends ScreenMirrorState {
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  cameraOn: boolean;
  micOn: boolean;
  permissionError: string | null;
  connectionQuality: ConnectionQuality;
  rttMs: number | null;
  turnConfigured: boolean;
  hasMultipleCameras: boolean;
  facingMode: 'user' | 'environment';
  toggleCamera: () => Promise<void>;
  toggleMic: () => Promise<void>;
  switchCamera: () => Promise<void>;
  startMedia: (opts?: { video?: boolean; audio?: boolean }) => Promise<void>;
  stopMedia: () => void;
  reconnectPeer: () => Promise<void>;
}

const DEFAULT_ICE_SERVERS: RTCIceServer[] = [
  {
    urls: [
      'stun:stun.l.google.com:19302',
      'stun:stun1.l.google.com:19302',
      'stun:stun2.l.google.com:19302',
      'stun:stun.cloudflare.com:3478',
      'stun:global.stun.twilio.com:3478',
    ],
  },
];

async function boostVideoSenderBitrate(sender: RTCRtpSender, maxBitrateBps: number, maxFramerate = 30) {
  try {
    const params = sender.getParameters();
    if (!params.encodings || params.encodings.length === 0) {
      params.encodings = [{}];
    }
    params.encodings[0].maxBitrate = maxBitrateBps;
    params.encodings[0].maxFramerate = maxFramerate;
    // Prefer sharp resolution/detail for screen share & HD cam
    (params as any).degradationPreference = 'maintain-resolution';
    await sender.setParameters(params);
  } catch {
    // Some browsers restrict setParameters before connection settles — safe to ignore
  }
}

export function useWebRTC({
  socket,
  roomCode,
  isHost,
  enabled,
  preferredVideoDeviceId,
  preferredAudioDeviceId,
}: UseWebRTCOptions): WebRTCState {
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [localScreenStream, setLocalScreenStream] = useState<MediaStream | null>(null);
  const [remoteScreenStream, setRemoteScreenStream] = useState<MediaStream | null>(null);
  const [isSharingLocal, setIsSharingLocal] = useState(false);
  const [isReceivingRemote, setIsReceivingRemote] = useState(false);
  const [presenterName, setPresenterName] = useState<string | null>(null);
  const [screenError, setScreenError] = useState<string | null>(null);

  const [cameraOn, setCameraOn] = useState(false);
  const [micOn, setMicOn] = useState(false);
  const [permissionError, setPermissionError] = useState<string | null>(null);
  const [connectionQuality, setConnectionQuality] = useState<ConnectionQuality>('connecting');
  const [rttMs, setRttMs] = useState<number | null>(null);
  const [turnConfigured, setTurnConfigured] = useState(false);
  const [hasMultipleCameras, setHasMultipleCameras] = useState(false);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const localScreenRef = useRef<MediaStream | null>(null);
  const screenSendersRef = useRef<RTCRtpSender[]>([]);
  const remoteScreenTrackIdsRef = useRef<Set<string>>(new Set());
  const remoteAllTracksRef = useRef<Map<string, MediaStreamTrack>>(new Map());
  const remoteScreenHintActiveRef = useRef(false);

  const iceServersRef = useRef<RTCIceServer[]>(DEFAULT_ICE_SERVERS);
  const pendingCandidatesRef = useRef<RTCIceCandidateInit[]>([]);

  // W3C Perfect Negotiation state
  const makingOfferRef = useRef(false);
  const ignoreOfferRef = useRef(false);
  const isSettingRemoteAnswerPendingRef = useRef(false);
  const polite = !isHost;

  const cameraOnRef = useRef(false);
  const micOnRef = useRef(false);
  cameraOnRef.current = cameraOn;
  micOnRef.current = micOn;

  const rebuildRemoteStreams = useCallback(() => {
    const camTracks: MediaStreamTrack[] = [];
    const scrTracks: MediaStreamTrack[] = [];

    remoteAllTracksRef.current.forEach((track, id) => {
      if (track.readyState === 'ended') {
        remoteAllTracksRef.current.delete(id);
        return;
      }
      if (remoteScreenTrackIdsRef.current.has(id)) {
        scrTracks.push(track);
      } else {
        camTracks.push(track);
      }
    });

    setRemoteStream(camTracks.length > 0 ? new MediaStream(camTracks) : null);

    if (scrTracks.length > 0) {
      setRemoteScreenStream(new MediaStream(scrTracks));
      setIsReceivingRemote(true);
    } else if (!remoteScreenHintActiveRef.current) {
      setRemoteScreenStream(null);
      setIsReceivingRemote(false);
    }
  }, []);

  const emitMediaState = useCallback(
    (cam: boolean, mic: boolean) => {
      if (socket && roomCode) {
        socket.emit('webrtc:media-state', { cameraOn: cam, micOn: mic });
      }
    },
    [socket, roomCode]
  );

  // Load ICE servers (uses server TURN credentials if available, else fast global STUN pool)
  useEffect(() => {
    let mounted = true;
    api
      .fetchIceServers()
      .then((cfg) => {
        if (!mounted) return;
        if (cfg.iceServers?.length) {
          iceServersRef.current = [...cfg.iceServers, ...DEFAULT_ICE_SERVERS];
        }
        setTurnConfigured(cfg.turnConfigured);
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, []);

  const refreshCameraCount = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      setHasMultipleCameras(devices.filter((d) => d.kind === 'videoinput').length > 1);
    } catch {}
  }, []);

  useEffect(() => {
    refreshCameraCount();
  }, [refreshCameraCount]);

  const sendIceRestartOffer = useCallback(async () => {
    const pc = pcRef.current;
    if (!pc || !socket) return;
    try {
      makingOfferRef.current = true;
      const offer = await pc.createOffer({ iceRestart: true });
      await pc.setLocalDescription(offer);
      if (pc.localDescription) {
        socket.emit('webrtc:offer', { sdp: pc.localDescription });
      }
    } catch (err) {
      console.warn('[webrtc] ICE restart error:', err);
    } finally {
      makingOfferRef.current = false;
    }
  }, [socket]);

  const ensurePeerConnection = useCallback(() => {
    if (pcRef.current) return pcRef.current;
    if (typeof RTCPeerConnection === 'undefined') return null;

    const pc = new RTCPeerConnection({
      iceServers: iceServersRef.current,
      iceCandidatePoolSize: 8,
      bundlePolicy: 'max-bundle',
      rtcpMuxPolicy: 'require',
    });

    // W3C Perfect Negotiation: automatically negotiates whenever ANY track is added/removed
    pc.onnegotiationneeded = async () => {
      if (!socket) return;
      try {
        makingOfferRef.current = true;
        await pc.setLocalDescription();
        if (pc.localDescription) {
          socket.emit('webrtc:offer', { sdp: pc.localDescription });
        }
      } catch (err) {
        console.warn('[webrtc] negotiationneeded error:', err);
      } finally {
        makingOfferRef.current = false;
      }
    };

    pc.ontrack = (event) => {
      const incomingTracks: MediaStreamTrack[] = [];
      if (event.streams && event.streams[0]) {
        event.streams[0].getTracks().forEach((t) => incomingTracks.push(t));
      } else if (event.track) {
        incomingTracks.push(event.track);
      }

      incomingTracks.forEach((track) => {
        remoteAllTracksRef.current.set(track.id, track);
        track.onended = () => {
          remoteAllTracksRef.current.delete(track.id);
          remoteScreenTrackIdsRef.current.delete(track.id);
          rebuildRemoteStreams();
        };
        track.onunmute = () => {
          rebuildRemoteStreams();
        };
      });
      rebuildRemoteStreams();
    };

    pc.onicecandidate = (event) => {
      if (event.candidate && socket) {
        socket.emit('webrtc:ice-candidate', { candidate: event.candidate.toJSON() });
      }
    };

    pc.onconnectionstatechange = () => {
      const state = pc.connectionState;
      if (state === 'connected') {
        setConnectionQuality('good');
        // Boost outbound bitrates once connected for crisp HD video & sharp screen sharing!
        const screenIds = new Set(localScreenRef.current?.getTracks().map((t) => t.id) ?? []);
        pc.getSenders().forEach((sender) => {
          if (sender.track?.kind === 'video') {
            if (screenIds.has(sender.track.id)) {
              void boostVideoSenderBitrate(sender, 4_500_000, 30);
            } else {
              void boostVideoSenderBitrate(sender, 1_500_000, 30);
            }
          }
        });
      } else if (state === 'connecting' || state === 'new') {
        setConnectionQuality('connecting');
      } else if (state === 'disconnected') {
        setConnectionQuality('poor');
      } else if (state === 'failed') {
        setConnectionQuality('disconnected');
        if (isHost) {
          void sendIceRestartOffer();
        } else if (socket) {
          socket.emit('webrtc:ice-restart');
        }
      } else if (state === 'closed') {
        setConnectionQuality('disconnected');
      }
    };

    pc.oniceconnectionstatechange = () => {
      if (pc.iceConnectionState === 'failed') {
        if (isHost) void sendIceRestartOffer();
        else if (socket) socket.emit('webrtc:ice-restart');
      }
    };

    // Attach existing local camera/mic tracks
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((track) => {
        const sender = pc.addTrack(track, localStreamRef.current!);
        if (track.kind === 'video') void boostVideoSenderBitrate(sender, 1_500_000, 30);
      });
    }

    // Attach existing local screen-mirror tracks
    if (localScreenRef.current) {
      localScreenRef.current.getTracks().forEach((track) => {
        const sender = pc.addTrack(track, localScreenRef.current!);
        screenSendersRef.current.push(sender);
        if (track.kind === 'video') void boostVideoSenderBitrate(sender, 4_500_000, 30);
      });
    }

    pcRef.current = pc;
    return pc;
  }, [socket, isHost, sendIceRestartOffer, rebuildRemoteStreams]);

  const attachOrReplaceLocalTracks = useCallback(
    async (stream: MediaStream) => {
      const pc = ensurePeerConnection();
      if (!pc) return;
      const screenIds = new Set(localScreenRef.current?.getTracks().map((t) => t.id) ?? []);
      const senders = pc.getSenders().filter((s) => !s.track || !screenIds.has(s.track.id));

      for (const track of stream.getTracks()) {
        const existingSender = senders.find((s) => s.track?.kind === track.kind);
        if (existingSender) {
          await existingSender.replaceTrack(track);
          if (track.kind === 'video') void boostVideoSenderBitrate(existingSender, 1_500_000, 30);
        } else {
          // Triggers onnegotiationneeded automatically!
          const sender = pc.addTrack(track, stream);
          if (track.kind === 'video') void boostVideoSenderBitrate(sender, 1_500_000, 30);
        }
      }
    },
    [ensurePeerConnection]
  );

  // ─── Screen Mirroring (1080p HD + System/Tab Audio) ───────────────
  const stopScreenShare = useCallback(() => {
    const pc = pcRef.current;
    if (pc && screenSendersRef.current.length > 0) {
      screenSendersRef.current.forEach((sender) => {
        try {
          pc.removeTrack(sender);
        } catch {}
      });
      screenSendersRef.current = [];
    }

    if (localScreenRef.current) {
      localScreenRef.current.getTracks().forEach((t) => {
        t.onended = null;
        t.stop();
      });
      localScreenRef.current = null;
    }

    setLocalScreenStream(null);
    setIsSharingLocal(false);
    setScreenError(null);

    if (socket && roomCode) {
      socket.emit('webrtc:screen-state', {
        active: false,
        videoTrackId: null,
        audioTrackId: null,
      });
    }
  }, [socket, roomCode]);

  const startScreenShare = useCallback(async () => {
    setScreenError(null);
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setScreenError('Screen mirroring requires Chrome, Edge, or Firefox on desktop.');
      return;
    }

    try {
      const displayStream = await navigator.mediaDevices.getDisplayMedia({
        video: {
          frameRate: { ideal: 30, max: 60 },
          width: { ideal: 1920, max: 1920 },
          height: { ideal: 1080, max: 1080 },
        },
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        } as any,
      });

      const vTrack = displayStream.getVideoTracks()[0];
      const aTrack = displayStream.getAudioTracks()[0];
      if (vTrack && 'contentHint' in vTrack) {
        try {
          vTrack.contentHint = 'motion';
        } catch {}
      }

      if (localScreenRef.current) {
        localScreenRef.current.getTracks().forEach((t) => t.stop());
      }

      localScreenRef.current = displayStream;
      setLocalScreenStream(displayStream);
      setIsSharingLocal(true);

      if (vTrack) {
        vTrack.onended = () => stopScreenShare();
      }

      // Send exact track IDs FIRST so receiver routes them directly to the big cinema screen!
      if (socket && roomCode) {
        socket.emit('webrtc:screen-state', {
          active: true,
          videoTrackId: vTrack?.id ?? null,
          audioTrackId: aTrack?.id ?? null,
        });
      }

      const pc = ensurePeerConnection();
      if (pc) {
        screenSendersRef.current.forEach((s) => {
          try {
            pc.removeTrack(s);
          } catch {}
        });
        screenSendersRef.current = [];
        displayStream.getTracks().forEach((track) => {
          const sender = pc.addTrack(track, displayStream);
          screenSendersRef.current.push(sender);
          if (track.kind === 'video') {
            void boostVideoSenderBitrate(sender, 4_500_000, 30);
          }
        });
        // Wait 80ms so screen-state message reaches peer before offer arrives
        window.setTimeout(() => {
          if (pc.signalingState === 'stable') {
            void sendIceRestartOffer();
          }
        }, 80);
      }
    } catch (err: any) {
      if (err?.name === 'NotAllowedError' || err?.name === 'AbortError') return;
      setScreenError(err?.message || 'Could not start screen mirroring.');
    }
  }, [socket, roomCode, ensurePeerConnection, stopScreenShare, sendIceRestartOffer]);

  // ─── Crisp HD Camera (720p) & Clear Microphone ────────────────────
  const startMedia = useCallback(
    async (opts: { video?: boolean; audio?: boolean } = { video: true, audio: true }) => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setPermissionError('Your browser does not support camera/microphone access (requires HTTPS).');
        return;
      }
      setPermissionError(null);

      try {
        const constraints: MediaStreamConstraints = {
          video: opts.video
            ? {
                width: { ideal: 1280, min: 640 },
                height: { ideal: 720, min: 360 },
                frameRate: { ideal: 30, max: 30 },
                ...(preferredVideoDeviceId
                  ? { deviceId: { ideal: preferredVideoDeviceId } }
                  : { facingMode }),
              }
            : false,
          audio: opts.audio
            ? {
                echoCancellation: true,
                noiseSuppression: true,
                autoGainControl: true,
                ...(preferredAudioDeviceId ? { deviceId: { ideal: preferredAudioDeviceId } } : {}),
              }
            : false,
        };

        const stream = await navigator.mediaDevices.getUserMedia(constraints);

        const current = localStreamRef.current;
        if (current) {
          for (const newTrack of stream.getTracks()) {
            current
              .getTracks()
              .filter((t) => t.kind === newTrack.kind)
              .forEach((t) => {
                t.stop();
                current.removeTrack(t);
              });
            current.addTrack(newTrack);
          }
          const merged = new MediaStream(current.getTracks());
          localStreamRef.current = merged;
          setLocalStream(merged);
          await attachOrReplaceLocalTracks(merged);
        } else {
          localStreamRef.current = stream;
          setLocalStream(stream);
          await attachOrReplaceLocalTracks(stream);
        }

        const hasVid = Boolean(
          localStreamRef.current?.getVideoTracks().some((t) => t.readyState === 'live' && t.enabled)
        );
        const hasAud = Boolean(
          localStreamRef.current?.getAudioTracks().some((t) => t.readyState === 'live' && t.enabled)
        );
        setCameraOn(hasVid);
        setMicOn(hasAud);
        emitMediaState(hasVid, hasAud);
        refreshCameraCount();
      } catch (err: any) {
        const name = err?.name || '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setPermissionError('Camera/Mic permission denied. Allow access in your browser address bar.');
        } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          setPermissionError('No camera or microphone detected on this device.');
        } else if (name === 'NotReadableError' || name === 'TrackStartError') {
          setPermissionError('Camera or microphone is already in use by another app.');
        } else {
          setPermissionError(err?.message || 'Unable to access camera/microphone.');
        }
      }
    },
    [preferredVideoDeviceId, preferredAudioDeviceId, facingMode, attachOrReplaceLocalTracks, emitMediaState, refreshCameraCount]
  );

  const toggleCamera = useCallback(async () => {
    const current = localStreamRef.current;
    const videoTracks = current?.getVideoTracks().filter((t) => t.readyState === 'live') ?? [];
    if (videoTracks.length === 0) {
      await startMedia({ video: true, audio: false });
      return;
    }
    const next = !cameraOnRef.current;
    videoTracks.forEach((t) => {
      t.enabled = next;
    });
    setCameraOn(next);
    emitMediaState(next, micOnRef.current);
  }, [startMedia, emitMediaState]);

  const toggleMic = useCallback(async () => {
    const current = localStreamRef.current;
    const audioTracks = current?.getAudioTracks().filter((t) => t.readyState === 'live') ?? [];
    if (audioTracks.length === 0) {
      await startMedia({ video: false, audio: true });
      return;
    }
    const next = !micOnRef.current;
    audioTracks.forEach((t) => {
      t.enabled = next;
    });
    setMicOn(next);
    emitMediaState(cameraOnRef.current, next);
  }, [startMedia, emitMediaState]);

  const switchCamera = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia) return;
    const nextFacing = facingMode === 'user' ? 'environment' : 'user';
    setFacingMode(nextFacing);
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const videoInputs = devices.filter((d) => d.kind === 'videoinput');
      const currentTrack = localStreamRef.current?.getVideoTracks()[0];
      const currentDeviceId = currentTrack?.getSettings()?.deviceId;

      let constraints: MediaTrackConstraints = { facingMode: nextFacing, width: { ideal: 1280 }, height: { ideal: 720 } };
      if (videoInputs.length > 1 && currentDeviceId) {
        const idx = videoInputs.findIndex((d) => d.deviceId === currentDeviceId);
        const nextDevice = videoInputs[(idx + 1) % videoInputs.length];
        if (nextDevice) constraints = { deviceId: { exact: nextDevice.deviceId }, width: { ideal: 1280 }, height: { ideal: 720 } };
      }

      const fresh = await navigator.mediaDevices.getUserMedia({ video: constraints });
      const newTrack = fresh.getVideoTracks()[0];
      if (!newTrack) return;

      const current = localStreamRef.current;
      if (current) {
        current.getVideoTracks().forEach((t) => {
          t.stop();
          current.removeTrack(t);
        });
        current.addTrack(newTrack);
        const updated = new MediaStream(current.getTracks());
        localStreamRef.current = updated;
        setLocalStream(updated);
      } else {
        localStreamRef.current = fresh;
        setLocalStream(fresh);
      }

      const pc = pcRef.current;
      const screenIds = new Set(localScreenRef.current?.getTracks().map((t) => t.id) ?? []);
      const sender = pc?.getSenders().find((s) => s.track?.kind === 'video' && !screenIds.has(s.track.id));
      if (sender) {
        await sender.replaceTrack(newTrack);
        void boostVideoSenderBitrate(sender, 1_500_000, 30);
      } else if (pc && localStreamRef.current) {
        const s = pc.addTrack(newTrack, localStreamRef.current);
        void boostVideoSenderBitrate(s, 1_500_000, 30);
      }

      setCameraOn(true);
      emitMediaState(true, micOnRef.current);
    } catch (err: any) {
      setPermissionError(err?.message || 'Unable to switch camera.');
    }
  }, [facingMode, emitMediaState]);

  const stopMedia = useCallback(() => {
    stopScreenShare();
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    setLocalStream(null);
    setCameraOn(false);
    setMicOn(false);
    emitMediaState(false, false);
  }, [emitMediaState, stopScreenShare]);

  const reconnectPeer = useCallback(async () => {
    setConnectionQuality('connecting');
    ensurePeerConnection();
    await sendIceRestartOffer();
    // Resend active screen share track IDs on reconnect!
    if (localScreenRef.current && socket) {
      socket.emit('webrtc:screen-state', {
        active: true,
        videoTrackId: localScreenRef.current.getVideoTracks()[0]?.id ?? null,
        audioTrackId: localScreenRef.current.getAudioTracks()[0]?.id ?? null,
      });
    }
  }, [ensurePeerConnection, sendIceRestartOffer, socket]);

  // Socket signaling listeners (W3C Perfect Negotiation!)
  useEffect(() => {
    if (!socket || !enabled || !roomCode) return;

    ensurePeerConnection();
    socket.emit('webrtc:ready');

    const handlePeerReady = () => {
      ensurePeerConnection();
      // Always trigger a fresh connection check when peer announces ready
      void sendIceRestartOffer();
      if (localScreenRef.current) {
        socket.emit('webrtc:screen-state', {
          active: true,
          videoTrackId: localScreenRef.current.getVideoTracks()[0]?.id ?? null,
          audioTrackId: localScreenRef.current.getAudioTracks()[0]?.id ?? null,
        });
      }
    };

    const handlePeerJoined = () => {
      ensurePeerConnection();
      if (isHost) {
        window.setTimeout(() => void sendIceRestartOffer(), 250);
      }
    };

    const handleScreenState = (payload: {
      active: boolean;
      presenterName?: string;
      videoTrackId?: string | null;
      audioTrackId?: string | null;
    }) => {
      if (payload.active) {
        remoteScreenHintActiveRef.current = true;
        remoteScreenTrackIdsRef.current = new Set(
          [payload.videoTrackId, payload.audioTrackId].filter(Boolean) as string[]
        );
        setPresenterName(payload.presenterName || 'Partner');
        setIsReceivingRemote(true);
      } else {
        remoteScreenHintActiveRef.current = false;
        remoteScreenTrackIdsRef.current.clear();
        setPresenterName(null);
        setRemoteScreenStream(null);
        setIsReceivingRemote(false);
      }
      rebuildRemoteStreams();
    };

    const handleOffer = async ({ sdp }: { sdp: RTCSessionDescriptionInit }) => {
      const pc = ensurePeerConnection();
      if (!pc || !sdp?.type || !sdp?.sdp) return;
      try {
        const readyForOffer =
          !makingOfferRef.current &&
          (pc.signalingState === 'stable' || isSettingRemoteAnswerPendingRef.current);
        const offerCollision = sdp.type === 'offer' && !readyForOffer;
        ignoreOfferRef.current = !polite && offerCollision;
        if (ignoreOfferRef.current) return;

        isSettingRemoteAnswerPendingRef.current = sdp.type === 'answer';
        await pc.setRemoteDescription(new RTCSessionDescription(sdp));
        isSettingRemoteAnswerPendingRef.current = false;

        // Flush queued ICE candidates
        while (pendingCandidatesRef.current.length > 0) {
          const cand = pendingCandidatesRef.current.shift()!;
          await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
        }

        if (sdp.type === 'offer') {
          await pc.setLocalDescription();
          if (pc.localDescription) {
            socket.emit('webrtc:answer', { sdp: pc.localDescription });
          }
        }
      } catch (err) {
        isSettingRemoteAnswerPendingRef.current = false;
        console.warn('[webrtc] handleOffer failed:', err);
      }
    };

    const handleAnswer = async ({ sdp }: { sdp: RTCSessionDescriptionInit }) => {
      const pc = pcRef.current;
      if (!pc || !sdp?.type || !sdp?.sdp) return;
      try {
        isSettingRemoteAnswerPendingRef.current = true;
        await pc.setRemoteDescription(new RTCSessionDescription(sdp));
        isSettingRemoteAnswerPendingRef.current = false;
        while (pendingCandidatesRef.current.length > 0) {
          const cand = pendingCandidatesRef.current.shift()!;
          await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
        }
      } catch (err) {
        isSettingRemoteAnswerPendingRef.current = false;
        console.warn('[webrtc] handleAnswer failed:', err);
      }
    };

    const handleIceCandidate = async ({ candidate }: { candidate: RTCIceCandidateInit }) => {
      const pc = pcRef.current;
      if (!pc || !pc.remoteDescription) {
        pendingCandidatesRef.current.push(candidate);
        return;
      }
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch {
        if (!ignoreOfferRef.current) {
          // safe ignore for stale candidate
        }
      }
    };

    const handleIceRestart = () => {
      void sendIceRestartOffer();
    };

    const handlePeerLeft = () => {
      remoteAllTracksRef.current.clear();
      remoteScreenTrackIdsRef.current.clear();
      remoteScreenHintActiveRef.current = false;
      setRemoteStream(null);
      setRemoteScreenStream(null);
      setIsReceivingRemote(false);
      setPresenterName(null);
      setConnectionQuality('disconnected');
      setRttMs(null);
    };

    socket.on('webrtc:peer_ready', handlePeerReady);
    socket.on('peer:joined', handlePeerJoined);
    socket.on('webrtc:screen-state', handleScreenState);
    socket.on('webrtc:offer', handleOffer);
    socket.on('webrtc:answer', handleAnswer);
    socket.on('webrtc:ice-candidate', handleIceCandidate);
    socket.on('webrtc:ice-restart', handleIceRestart);
    socket.on('peer:left', handlePeerLeft);

    return () => {
      socket.off('webrtc:peer_ready', handlePeerReady);
      socket.off('peer:joined', handlePeerJoined);
      socket.off('webrtc:screen-state', handleScreenState);
      socket.off('webrtc:offer', handleOffer);
      socket.off('webrtc:answer', handleAnswer);
      socket.off('webrtc:ice-candidate', handleIceCandidate);
      socket.off('webrtc:ice-restart', handleIceRestart);
      socket.off('peer:left', handlePeerLeft);
    };
  }, [socket, enabled, roomCode, isHost, polite, ensurePeerConnection, sendIceRestartOffer, rebuildRemoteStreams]);

  // Poll RTCPeerConnection stats for connection quality indicator
  useEffect(() => {
    if (!enabled) return;
    const interval = setInterval(async () => {
      const pc = pcRef.current;
      if (!pc || pc.connectionState !== 'connected') return;
      try {
        const stats = await pc.getStats();
        let bestRtt: number | null = null;
        stats.forEach((report: any) => {
          if (
            report.type === 'candidate-pair' &&
            report.state === 'succeeded' &&
            typeof report.currentRoundTripTime === 'number'
          ) {
            const ms = Math.round(report.currentRoundTripTime * 1000);
            if (bestRtt === null || ms < bestRtt) bestRtt = ms;
          }
        });
        if (bestRtt !== null) {
          setRttMs(bestRtt);
          if (bestRtt < 120) setConnectionQuality('good');
          else if (bestRtt < 280) setConnectionQuality('fair');
          else setConnectionQuality('poor');
        }
      } catch {}
    }, 3000);
    return () => clearInterval(interval);
  }, [enabled]);

  // Clean teardown
  useEffect(() => {
    return () => {
      if (localScreenRef.current) {
        localScreenRef.current.getTracks().forEach((t) => t.stop());
        localScreenRef.current = null;
      }
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((t) => t.stop());
        localStreamRef.current = null;
      }
      if (pcRef.current) {
        pcRef.current.close();
        pcRef.current = null;
      }
    };
  }, []);

  return {
    localStream,
    remoteStream,
    localScreenStream,
    remoteScreenStream,
    isSharingLocal,
    isReceivingRemote,
    presenterName,
    screenError,
    startScreenShare,
    stopScreenShare,
    cameraOn,
    micOn,
    permissionError,
    connectionQuality,
    rttMs,
    turnConfigured,
    hasMultipleCameras,
    facingMode,
    toggleCamera,
    toggleMic,
    switchCamera,
    startMedia,
    stopMedia,
    reconnectPeer,
  };
}
