import React, { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowRight,
  Check,
  Copy,
  Loader2,
  Mic,
  MicOff,
  RefreshCw,
  Ticket,
  Video,
  VideoOff,
  Wifi,
} from 'lucide-react';
import { getThemeMeta, type RoomSnapshot } from '@shared/index';
import { usePreferences } from '../contexts/PreferencesContext';
import { getSocket } from '../services/socket';
import { getRoomSession } from '../utils/storage';
import { AvatarBadge } from '../components/AvatarBadge';
import { CinemaTicket } from '../components/CinemaTicket';
import { LudoGame } from '../components/LudoGame';
import { NativeModal } from '../components/NativeModal';

const CinemaBackdrop = lazy(() => import('../three/CinemaBackdrop'));

export const WaitingLoungePage: React.FC = () => {
  const { code = '' } = useParams();
  const normalizedCode = code.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const navigate = useNavigate();
  const { prefs, playSound } = usePreferences();

  const session = getRoomSession(normalizedCode);
  const [room, setRoom] = useState<RoomSnapshot | null>(null);
  const [myId, setMyId] = useState<string>(session?.participantId || '');
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [pingMs, setPingMs] = useState<number | null>(null);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [ticketOpen, setTicketOpen] = useState(false);
  const [ludoOpen, setLudoOpen] = useState(false);
  const enteredRef = useRef(false);
  const countdownIntervalRef = useRef<number | null>(null);
  const enterTimerRef = useRef<number | null>(null);

  // Real local device preview (released before navigating to Cinema room)
  const previewVideoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [camOn, setCamOn] = useState(false);
  const [micOn, setMicOn] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number>(0);

  // Redirect to join if no session token stored
  useEffect(() => {
    if (!session?.sessionToken) {
      navigate(`/join/${normalizedCode}`, { replace: true });
    }
  }, [session?.sessionToken, normalizedCode, navigate]);

  // Connect Socket.IO & join lounge
  useEffect(() => {
    if (!session?.sessionToken) return;
    const socket = getSocket();

    const doJoin = () => {
      socket.emit(
        'room:join',
        { roomCode: normalizedCode, sessionToken: session.sessionToken },
        (res: any) => {
          if (!res?.ok) {
            setError(res?.error || 'Could not enter this waiting lounge.');
            return;
          }
          setRoom(res.room);
          setMyId(res.participantId);
          setError(null);
        }
      );

      // Measure round-trip server latency
      const sentAt = Date.now();
      socket.emit('time:ping', { clientSentAt: sentAt }, (pong: any) => {
        if (pong) {
          setPingMs(Math.max(1, Date.now() - sentAt));
        }
      });
    };

    if (socket.connected) doJoin();
    socket.on('connect', doJoin);

    const clearCountdownTimers = () => {
      if (countdownIntervalRef.current) {
        window.clearInterval(countdownIntervalRef.current);
        countdownIntervalRef.current = null;
      }
      if (enterTimerRef.current) {
        window.clearTimeout(enterTimerRef.current);
        enterTimerRef.current = null;
      }
    };

    const goToCinema = () => {
      if (enteredRef.current) return;
      enteredRef.current = true;
      clearCountdownTimers();
      playSound('enter');
      stopLocalPreview();
      navigate(`/room/${normalizedCode}`);
    };

    const onState = (nextRoom: RoomSnapshot) => {
      setRoom(nextRoom);
      // Guaranteed transition if room doc flips to 'playing'
      if (nextRoom?.status === 'playing') {
        goToCinema();
      }
    };
    const onCountdown = (payload: { seconds: number }) => {
      if (countdownIntervalRef.current) return;
      let remaining = payload.seconds || 3;
      setCountdown(remaining);
      playSound('countdown');
      countdownIntervalRef.current = window.setInterval(() => {
        remaining -= 1;
        if (remaining > 0) {
          setCountdown(remaining);
          playSound('countdown');
        } else {
          setCountdown(0);
          if (countdownIntervalRef.current) {
            window.clearInterval(countdownIntervalRef.current);
            countdownIntervalRef.current = null;
          }
          // Guaranteed auto-enter so the user can NEVER get stuck on "PLAY"!
          enterTimerRef.current = window.setTimeout(() => goToCinema(), 450);
        }
      }, 950);
    };
    const onCountdownCancelled = () => {
      clearCountdownTimers();
      setCountdown(null);
    };
    const onEnterCinema = () => goToCinema();

    socket.on('room:state', onState);
    socket.on('room:countdown', onCountdown);
    socket.on('room:countdown_cancelled', onCountdownCancelled);
    socket.on('room:enter_cinema', onEnterCinema);

    return () => {
      clearCountdownTimers();
      socket.off('connect', doJoin);
      socket.off('room:state', onState);
      socket.off('room:countdown', onCountdown);
      socket.off('room:countdown_cancelled', onCountdownCancelled);
      socket.off('room:enter_cinema', onEnterCinema);
      stopLocalPreview();
    };
  }, [normalizedCode, session?.sessionToken, navigate, playSound]);

  const stopLocalPreview = () => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setMicLevel(0);
  };

  const attachAudioMeter = (stream: MediaStream) => {
    try {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      if (audioCtxRef.current) audioCtxRef.current.close().catch(() => {});
      const Ctx = window.AudioContext || (window as any).webkitAudioContext;
      const ctx = new Ctx();
      audioCtxRef.current = ctx;
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      src.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      const tick = () => {
        analyser.getByteFrequencyData(data);
        const avg = data.reduce((sum, v) => sum + v, 0) / data.length;
        setMicLevel(Math.min(100, Math.round((avg / 90) * 100)));
        rafRef.current = requestAnimationFrame(tick);
      };
      tick();
    } catch {
      // ignore if audio meter unsupported
    }
  };

  const toggleCamPreview = async () => {
    setMediaError(null);
    try {
      if (camOn && streamRef.current) {
        streamRef.current.getVideoTracks().forEach((t) => {
          t.stop();
          streamRef.current!.removeTrack(t);
        });
        setCamOn(false);
        return;
      }
      const vid = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 360 } });
      if (!streamRef.current) {
        streamRef.current = vid;
      } else {
        vid.getVideoTracks().forEach((t) => streamRef.current!.addTrack(t));
      }
      if (previewVideoRef.current) {
        previewVideoRef.current.srcObject = streamRef.current;
        previewVideoRef.current.play().catch(() => {});
      }
      setCamOn(true);
    } catch (err: any) {
      setMediaError(
        err?.name === 'NotAllowedError'
          ? 'Camera permission denied. Allow access in your browser bar.'
          : err?.message || 'Unable to access camera.'
      );
    }
  };

  const toggleMicPreview = async () => {
    setMediaError(null);
    try {
      if (micOn && streamRef.current) {
        streamRef.current.getAudioTracks().forEach((t) => {
          t.stop();
          streamRef.current!.removeTrack(t);
        });
        if (rafRef.current) cancelAnimationFrame(rafRef.current);
        setMicLevel(0);
        setMicOn(false);
        return;
      }
      const aud = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
      });
      if (!streamRef.current) {
        streamRef.current = aud;
      } else {
        aud.getAudioTracks().forEach((t) => streamRef.current!.addTrack(t));
      }
      attachAudioMeter(aud);
      setMicOn(true);
    } catch (err: any) {
      setMediaError(
        err?.name === 'NotAllowedError'
          ? 'Microphone permission denied. Allow access in your browser bar.'
          : err?.message || 'Unable to access microphone.'
      );
    }
  };

  const runPingTest = () => {
    const socket = getSocket();
    const sentAt = Date.now();
    socket.emit('time:ping', { clientSentAt: sentAt }, () => {
      setPingMs(Math.max(1, Date.now() - sentAt));
      playSound('click');
    });
  };

  const inviteUrl = `${window.location.origin}/join/${normalizedCode}`;

  const copyInvite = async () => {
    await navigator.clipboard.writeText(inviteUrl).catch(() => {});
    setCopied(true);
    playSound('click');
    setTimeout(() => setCopied(false), 2000);
  };

  const me = room?.participants.find((p) => p.id === myId) ?? null;
  const partner = room?.participants.find((p) => p.id !== myId) ?? null;
  const host = room?.participants.find((p) => p.isHost) ?? room?.participants[0];
  const guest = room?.participants.find((p) => !p.isHost);
  const theme = getThemeMeta(room?.theme || session?.theme || 'classic');

  const toggleReady = () => {
    if (!me) return;
    playSound('ready');
    getSocket().emit('room:ready', { ready: !me.isReady });
  };

  const enterSoloOrNow = () => {
    stopLocalPreview();
    playSound('enter');
    getSocket().emit('room:enter_solo');
    navigate(`/room/${normalizedCode}`);
  };

  if (error) {
    return (
      <div className="min-h-screen flex items-center justify-center px-4">
        <div className="glass-panel max-w-md rounded-3xl p-8 text-center space-y-4">
          <h1 className="font-display text-2xl font-semibold text-white">Unable to Enter Lounge</h1>
          <p className="text-sm text-zinc-400">{error}</p>
          <div className="flex justify-center gap-3 pt-2">
            <Link to={`/join/${normalizedCode}`} className="btn-primary">Join Room</Link>
            <Link to="/" className="btn-secondary">Home</Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="relative min-h-screen pt-24 pb-16 px-4 sm:px-6 lg:px-8 overflow-hidden">
      {/* Themed 3D ambient backdrop */}
      <div className="fixed inset-0 -z-10 opacity-40">
        <Suspense fallback={null}>
          <CinemaBackdrop
            themeId={theme.id}
            quality={prefs.graphicsQuality}
            reducedMotion={prefs.reducedMotion}
            interactiveParallax={false}
            showScreen={false}
          />
        </Suspense>
        <div className="absolute inset-0 bg-gradient-to-b from-[#07070b]/70 via-[#07070b]/80 to-[#07070b]" />
      </div>

      {/* Animated Countdown Overlay when both participants are ready */}
      <AnimatePresence>
        {countdown !== null && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={enterSoloOrNow}
            className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#05050a]/92 backdrop-blur-xl cursor-pointer"
          >
            <p className="font-mono text-xs uppercase tracking-[0.35em] text-violet-300 mb-4">
              Dimming the lights
            </p>
            <motion.div
              key={countdown}
              initial={{ scale: 0.55, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 1.35, opacity: 0 }}
              transition={{ duration: 0.45 }}
              className="font-display text-8xl sm:text-9xl font-bold text-gradient-cinema"
            >
              {countdown === 0 ? 'PLAY' : countdown}
            </motion.div>
            <p className="mt-6 text-sm text-zinc-400">
              Entering {room?.title || 'Virtual Cinema'}…
            </p>
            {countdown === 0 && (
              <button
                type="button"
                onClick={enterSoloOrNow}
                className="mt-5 btn-secondary !py-2 !px-5 text-xs"
              >
                Enter Now →
              </button>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      <div className="mx-auto max-w-5xl space-y-6">
        {/* Lounge header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-[0.22em] text-violet-400">
              Waiting Lounge • {theme.name}
            </p>
            <h1 className="mt-1 font-display text-2xl sm:text-3xl font-semibold text-white">
              {room?.title || 'Loading room…'}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="glass-pill rounded-full px-4 py-2 flex items-center gap-2 font-mono text-sm">
              <span className="text-zinc-500 text-[10px]">CODE</span>
              <span className="font-bold tracking-[0.16em] text-white">{normalizedCode}</span>
            </div>
            <button type="button" onClick={copyInvite} className="btn-secondary !py-2 !px-4 text-xs">
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'Link Copied' : 'Copy Invite'}
            </button>
            <button
              type="button"
              onClick={() => setLudoOpen(true)}
              className="btn-secondary !py-2 !px-3.5 text-xs border-violet-400/35 bg-violet-500/10 text-violet-200 hover:bg-violet-500/20"
              title="Play Ludo together while waiting!"
            >
              🎲 Ludo
            </button>
            <button
              type="button"
              onClick={() => setTicketOpen(true)}
              className="btn-secondary !py-2 !px-3.5 text-xs"
              title="View downloadable cinema ticket"
            >
              <Ticket className="h-3.5 w-3.5 text-violet-300" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left: Real camera & mic test */}
          <div className="lg:col-span-7 glass-panel rounded-3xl p-5 sm:p-6 space-y-5">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-white">
                Camera & Microphone Check
              </h2>
              <button
                type="button"
                onClick={runPingTest}
                className="inline-flex items-center gap-1.5 rounded-full bg-white/5 px-3 py-1 text-[11px] font-mono text-zinc-300 hover:bg-white/10 transition-colors"
              >
                <Wifi className={`h-3 w-3 ${pingMs !== null && pingMs < 150 ? 'text-emerald-400' : 'text-sky-400'}`} />
                {pingMs !== null ? `${pingMs} ms ping` : 'Test ping'}
                <RefreshCw className="h-2.5 w-2.5 text-zinc-500" />
              </button>
            </div>

            <div className="relative aspect-video overflow-hidden rounded-2xl border border-white/10 bg-[#080912]">
              <video
                ref={previewVideoRef}
                autoPlay
                playsInline
                muted
                className={`h-full w-full object-cover -scale-x-100 transition-opacity ${
                  camOn ? 'opacity-100' : 'opacity-0'
                }`}
              />
              {!camOn && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-center px-6">
                  <AvatarBadge avatarId={me?.avatarId || prefs.avatarId} name={me?.displayName || prefs.displayName} size="xl" />
                  <p className="text-xs text-zinc-400">
                    Camera preview is off. Toggle below to verify framing before entering.
                  </p>
                </div>
              )}
            </div>

            {/* Live microphone meter */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-zinc-400">
                <span className="inline-flex items-center gap-1.5">
                  {micOn ? <Mic className="h-3.5 w-3.5 text-emerald-400" /> : <MicOff className="h-3.5 w-3.5 text-zinc-500" />}
                  Microphone Input Test
                </span>
                <span className="font-mono text-[11px]">{micOn ? `${micLevel}%` : 'Muted'}</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-emerald-400 via-sky-400 to-violet-400 transition-all duration-75"
                  style={{ width: `${micOn ? micLevel : 0}%` }}
                />
              </div>
            </div>

            {mediaError && (
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200">
                {mediaError}
              </div>
            )}

            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={toggleCamPreview}
                className={camOn ? 'btn-primary !py-2.5 !px-5 text-xs' : 'btn-secondary !py-2.5 !px-5 text-xs'}
              >
                {camOn ? <Video className="h-4 w-4" /> : <VideoOff className="h-4 w-4" />}
                {camOn ? 'Camera On' : 'Test Camera'}
              </button>
              <button
                type="button"
                onClick={toggleMicPreview}
                className={micOn ? 'btn-primary !py-2.5 !px-5 text-xs' : 'btn-secondary !py-2.5 !px-5 text-xs'}
              >
                {micOn ? <Mic className="h-4 w-4" /> : <MicOff className="h-4 w-4" />}
                {micOn ? 'Microphone On' : 'Test Microphone'}
              </button>
            </div>
          </div>

          {/* Right: Seats & Ready Status */}
          <div className="lg:col-span-5 glass-panel rounded-3xl p-5 sm:p-6 flex flex-col justify-between gap-6">
            <div className="space-y-4">
              <h2 className="font-display text-base font-semibold text-white">
                Private Screening Seats ({room?.participants.length || 0}/2)
              </h2>

              {/* Seat A1 (You) */}
              <div className="flex items-center justify-between rounded-2xl border border-white/10 bg-white/[0.03] p-4">
                <div className="flex items-center gap-3 min-w-0">
                  <AvatarBadge
                    avatarId={me?.avatarId || prefs.avatarId}
                    name={me?.displayName || prefs.displayName}
                    size="lg"
                    online
                    showDot
                  />
                  <div className="min-w-0">
                    <p className="font-medium text-white truncate">
                      {me?.displayName || 'You'} <span className="text-xs text-zinc-500">(You)</span>
                    </p>
                    <p className="text-xs text-zinc-400">
                      Seat A1 • {me?.isHost ? 'Host' : 'Guest'}
                    </p>
                  </div>
                </div>
                <span
                  className={`rounded-full px-3 py-1 text-[11px] font-medium ${
                    me?.isReady
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30'
                      : 'bg-white/5 text-zinc-400 border border-white/10'
                  }`}
                >
                  {me?.isReady ? 'Ready' : 'Not Ready'}
                </span>
              </div>

              {/* Seat A2 (Partner) */}
              <div className="flex items-center justify-between rounded-2xl border border-dashed border-white/15 bg-white/[0.015] p-4">
                {partner ? (
                  <>
                    <div className="flex items-center gap-3 min-w-0">
                      <AvatarBadge
                        avatarId={partner.avatarId}
                        name={partner.displayName}
                        size="lg"
                        online={partner.isOnline}
                        showDot
                      />
                      <div className="min-w-0">
                        <p className="font-medium text-white truncate">{partner.displayName}</p>
                        <p className="text-xs text-zinc-400">
                          Seat A2 • {partner.isOnline ? 'Connected' : 'Reconnecting…'}
                        </p>
                      </div>
                    </div>
                    <span
                      className={`rounded-full px-3 py-1 text-[11px] font-medium ${
                        partner.isReady
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30'
                          : 'bg-white/5 text-zinc-400 border border-white/10'
                      }`}
                    >
                      {partner.isReady ? 'Ready' : 'Waiting'}
                    </span>
                  </>
                ) : (
                  <div className="flex items-center gap-3 w-full">
                    <div className="flex h-14 w-14 items-center justify-center rounded-full border border-dashed border-white/20 bg-white/[0.02] text-zinc-500">
                      <Loader2 className="h-5 w-5 animate-spin" />
                    </div>
                    <div>
                      <p className="text-sm font-medium text-zinc-300">Waiting for your partner…</p>
                      <p className="text-xs text-zinc-500">Share code {normalizedCode} to fill Seat A2.</p>
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="space-y-3 pt-4 border-t border-white/10">
              <button
                type="button"
                onClick={toggleReady}
                disabled={!me}
                className={`w-full rounded-full py-3.5 text-sm font-semibold transition-all ${
                  me?.isReady
                    ? 'bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 hover:bg-emerald-500/30'
                    : 'btn-primary'
                }`}
              >
                {me?.isReady ? '✓ Ready — Waiting for Partner' : "I'm Ready to Watch"}
              </button>

              <button
                type="button"
                onClick={enterSoloOrNow}
                className="btn-secondary w-full !py-2.5 text-xs"
              >
                Enter Cinema Now
                <ArrowRight className="h-3.5 w-3.5" />
              </button>

              <p className="text-center text-[11px] text-zinc-500">
                When both seats are ready, a synchronized 3-second countdown launches the auditorium.
              </p>
            </div>
          </div>
        </div>
      </div>

      <NativeModal open={ticketOpen} onClose={() => setTicketOpen(false)} title="Your Cinema Ticket">
        <CinemaTicket
          roomCode={normalizedCode}
          title={room?.title || 'Private Screening'}
          themeId={theme.id}
          hostName={host?.displayName || 'Host'}
          guestName={guest?.displayName || 'Awaiting Guest'}
        />
      </NativeModal>

      {/* Live 2-player Ludo Modal */}
      {ludoOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-md p-3">
          <LudoGame
            socket={getSocket()}
            myColor={me?.isHost ? 'red' : 'blue'}
            myName={me?.displayName || prefs.displayName || 'You'}
            partnerName={partner?.displayName || 'Partner'}
            onClose={() => setLudoOpen(false)}
          />
        </div>
      )}
    </div>
  );
};
