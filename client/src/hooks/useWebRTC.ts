import { useCallback, useEffect, useRef, useState } from 'react';
import type { Socket } from 'socket.io-client';
import type { ConnectionQuality } from '@shared/index';
import { api } from '../services/api';

interface UseWebRTCOptions {
  socket: Socket | null;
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
  const [connectionQuality, setConnectionQuality] = useState<ConnectionQuality>('disconnected');
  const [rttMs, setRttMs] = useState<number | null>(null);
  const [turnConfigured, setTurnConfigured] = useState(false);
  const [hasMultipleCameras, setHasMultipleCameras] = useState(false);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteCamStreamRef = useRef<MediaStream | null>(null);
  const localScreenRef = useRef<MediaStream | null>(null);
  const remoteScreenRef = useRef<MediaStream | null>(null);
  const screenSendersRef = useRef<RTCRtpSender[]>([]);
  const remoteScreenTrackIdsRef = useRef<Set<string>>(new Set());
  const remoteAllTracksRef = useRef<Map<string, MediaStreamTrack>>(new Map());

  const iceServersRef = useRef<RTCIceServer[]>([
    { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
  ]);
  const pendingCandidatesRef = useRef<RTCIceCandidateInit[]>([]);
  const makingOfferRef = useRef(false);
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

    const nextCam = new MediaStream(camTracks);
    remoteCamStreamRef.current = nextCam;
    setRemoteStream(nextCam);

    if (scrTracks.length > 0) {
      const nextScr = new MediaStream(scrTracks);
      remoteScreenRef.current = nextScr;
      setRemoteScreenStream(nextScr);
      setIsReceivingRemote(true);
    } else if (remoteScreenTrackIdsRef.current.size === 0) {
      remoteScreenRef.current = null;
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

  useEffect(() => {
    let mounted = true;
    api
      .fetchIceServers()
      .then((cfg) => {
        if (!mounted) return;
        if (cfg.iceServers?.length) {
          iceServersRef.current = cfg.iceServers;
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
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    refreshCameraCount();
  }, [refreshCameraCount]);

  const createOffer = useCallback(
    async (iceRestart = false) => {
      const pc = pcRef.current;
      if (!pc || !socket) return;
      try {
        makingOfferRef.current = true;
        const offer = await pc.createOffer({ iceRestart });
        if (pc.signalingState !== 'stable' && !iceRestart) return;
        await pc.setLocalDescription(offer);
        if (pc.localDescription) {
          socket.emit('webrtc:offer', { sdp: pc.localDescription });
        }
      } catch (err) {
        console.warn('[webrtc] Offer error:', err);
      } finally {
        makingOfferRef.current = false;
      }
    },
    [socket]
  );

  const ensurePeerConnection = useCallback(() => {
    if (pcRef.current) return pcRef.current;
    if (typeof RTCPeerConnection === 'undefined') return null;

    const pc = new RTCPeerConnection({
      iceServers: iceServersRef.current,
      iceCandidatePoolSize: 4,
    });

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
      if (state === 'connected') setConnectionQuality('good');
      else if (state === 'connecting' || state === 'new') setConnectionQuality('connecting');
      else if (state === 'disconnected') setConnectionQuality('poor');
      else if (state === 'failed') {
        setConnectionQuality('disconnected');
        if (isHost) createOffer(true);
        else if (socket) socket.emit('webrtc:ice-restart');
      } else if (state === 'closed') setConnectionQuality('disconnected');
    };

    pc.oniceconnectionstatechange = () => {
      if (pc.iceConnectionState === 'failed' && isHost) createOffer(true);
    };

    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((track) => {
        pc.addTrack(track, localStreamRef.current!);
      });
    }

    if (localScreenRef.current) {
      localScreenRef.current.getTracks().forEach((track) => {
        const sender = pc.addTrack(track, localScreenRef.current!);
        screenSendersRef.current.push(sender);
      });
    }

    pcRef.current = pc;
    return pc;
  }, [socket, isHost, createOffer, rebuildRemoteStreams]);

  const attachOrReplaceLocalTracks = useCallback(
    async (stream: MediaStream) => {
      const pc = ensurePeerConnection();
      if (!pc) return;
      const screenIds = new Set(localScreenRef.current?.getTracks().map((t) => t.id) ?? []);
      const senders = pc.getSenders().filter((s) => !s.track || !screenIds.has(s.track.id));
      let renegotiate = false;

      for (const track of stream.getTracks()) {
        const existingSender = senders.find((s) => s.track?.kind === track.kind);
        if (existingSender) {
          await existingSender.replaceTrack(track);
        } else {
          pc.addTrack(track, stream);
          renegotiate = true;
        }
      }

      if (renegotiate && socket) {
        await createOffer(false);
      }
    },
    [ensurePeerConnection, socket, createOffer]
  );

  // ─── Screen Mirroring (getDisplayMedia with system/tab audio) ────
  const stopScreenShare = useCallback(() => {
    const pc = pcRef.current;
    if (pc && screenSendersRef.current.length > 0) {
      screenSendersRef.current.forEach((sender) => {
        try {
          pc.removeTrack(sender);
        } catch {
          // ignore
        }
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
      createOffer(false);
    }
  }, [socket, roomCode, createOffer]);

  const startScreenShare = useCallback(async () => {
    setScreenError(null);
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setScreenError('Screen mirroring is not supported in this browser (use Chrome/Edge/Firefox on desktop).');
      return;
    }

    try {
      const displayStream = await navigator.mediaDevices.getDisplayMedia({
        video: {
          frameRate: { ideal: 30, max: 60 },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        } as any,
      });

      // Optimize encoding for smooth movie motion
      const vTrack = displayStream.getVideoTracks()[0];
      const aTrack = displayStream.getAudioTracks()[0];
      if (vTrack && 'contentHint' in vTrack) {
        try {
          vTrack.contentHint = 'motion';
        } catch {
          // ignore
        }
      }

      // Stop any previous screen share cleanly
      if (localScreenRef.current) {
        localScreenRef.current.getTracks().forEach((t) => t.stop());
      }

      localScreenRef.current = displayStream;
      setLocalScreenStream(displayStream);
      setIsSharingLocal(true);

      // Handle user clicking browser's native "Stop sharing" banner
      if (vTrack) {
        vTrack.onended = () => {
          stopScreenShare();
        };
      }

      // Notify partner FIRST so their player routes these exact track IDs to the main screen!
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
        });
        await createOffer(false);
      }
    } catch (err: any) {
      if (err?.name === 'NotAllowedError' || err?.name === 'AbortError') {
        // User canceled share picker — keep UI quiet
        return;
      }
      setScreenError(err?.message || 'Could not start screen mirroring.');
    }
  }, [socket, roomCode, ensurePeerConnection, createOffer, stopScreenShare]);

  // ─── Camera & Microphone ─────────────────────────────────────────
  const startMedia = useCallback(
    async (opts: { video?: boolean; audio?: boolean } = { video: true, audio: true }) => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setPermissionError('Your browser does not support camera/microphone access (or requires HTTPS).');
        return;
      }
      setPermissionError(null);

      try {
        const constraints: MediaStreamConstraints = {
          video: opts.video
            ? {
                width: { ideal: 480 },
                height: { ideal: 270 },
                frameRate: { ideal: 24, max: 30 },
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
          setPermissionError('Permission denied. Allow camera/microphone access in your browser address bar.');
        } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          setPermissionError('No camera or microphone was detected on this device.');
        } else if (name === 'NotReadableError' || name === 'TrackStartError') {
          setPermissionError('Camera or microphone is currently in use by another app.');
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

      let constraints: MediaTrackConstraints = { facingMode: nextFacing };
      if (videoInputs.length > 1 && currentDeviceId) {
        const idx = videoInputs.findIndex((d) => d.deviceId === currentDeviceId);
        const nextDevice = videoInputs[(idx + 1) % videoInputs.length];
        if (nextDevice) constraints = { deviceId: { exact: nextDevice.deviceId } };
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
      } else if (pc && localStreamRef.current) {
        pc.addTrack(newTrack, localStreamRef.current);
        await createOffer(false);
      }

      setCameraOn(true);
      emitMediaState(true, micOnRef.current);
    } catch (err: any) {
      setPermissionError(err?.message || 'Unable to switch camera.');
    }
  }, [facingMode, createOffer, emitMediaState]);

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
    if (isHost) {
      await createOffer(true);
    } else if (socket) {
      socket.emit('webrtc:ice-restart');
    }
  }, [ensurePeerConnection, isHost, createOffer, socket]);

  // Socket signaling listeners
  useEffect(() => {
    if (!socket || !enabled || !roomCode) return;

    ensurePeerConnection();
    socket.emit('webrtc:ready');

    const handlePeerReady = () => {
      ensurePeerConnection();
      if (isHost) createOffer(false);
      // If we are currently mirroring our screen when partner reconnects, resend track map!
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
      if (isHost) setTimeout(() => createOffer(false), 300);
    };

    const handleScreenState = (payload: {
      active: boolean;
      presenterName?: string;
      videoTrackId?: string | null;
      audioTrackId?: string | null;
    }) => {
      if (payload.active) {
        remoteScreenTrackIdsRef.current = new Set(
          [payload.videoTrackId, payload.audioTrackId].filter(Boolean) as string[]
        );
        setPresenterName(payload.presenterName || 'Partner');
        setIsReceivingRemote(true);
      } else {
        remoteScreenTrackIdsRef.current.clear();
        setPresenterName(null);
        setRemoteScreenStream(null);
        setIsReceivingRemote(false);
      }
      rebuildRemoteStreams();
    };

    const handleOffer = async ({ sdp }: { sdp: RTCSessionDescriptionInit }) => {
      const pc = ensurePeerConnection();
      if (!pc) return;
      try {
        const offerCollision = makingOfferRef.current || pc.signalingState !== 'stable';
        if (!polite && offerCollision) return;

        await pc.setRemoteDescription(new RTCSessionDescription(sdp));
        while (pendingCandidatesRef.current.length > 0) {
          const cand = pendingCandidatesRef.current.shift()!;
          await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
        }
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        if (pc.localDescription) {
          socket.emit('webrtc:answer', { sdp: pc.localDescription });
        }
      } catch (err) {
        console.warn('[webrtc] handleOffer failed:', err);
      }
    };

    const handleAnswer = async ({ sdp }: { sdp: RTCSessionDescriptionInit }) => {
      const pc = pcRef.current;
      if (!pc) return;
      try {
        if (pc.signalingState !== 'have-local-offer') return;
        await pc.setRemoteDescription(new RTCSessionDescription(sdp));
        while (pendingCandidatesRef.current.length > 0) {
          const cand = pendingCandidatesRef.current.shift()!;
          await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
        }
      } catch (err) {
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
        // Ignore stale candidate
      }
    };

    const handleIceRestart = () => {
      if (isHost) createOffer(true);
    };

    const handlePeerLeft = () => {
      remoteAllTracksRef.current.clear();
      remoteScreenTrackIdsRef.current.clear();
      remoteCamStreamRef.current = new MediaStream();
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
  }, [socket, enabled, roomCode, isHost, polite, ensurePeerConnection, createOffer, rebuildRemoteStreams]);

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
      } catch {
        // Ignore
      }
    }, 3000);
    return () => clearInterval(interval);
  }, [enabled]);

  // Teardown on unmount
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
