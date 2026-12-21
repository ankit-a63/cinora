import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  Check,
  Copy,
  Eye,
  EyeOff,
  Loader2,
  LogOut,
  MessageSquare,
  Mic,
  MicOff,
  MonitorOff,
  MonitorUp,
  Palette,
  PanelRightClose,
  PanelRightOpen,
  PartyPopper,
  Send,
  SwitchCamera,
  Ticket,
  Upload,
  Video,
  VideoOff,
  Wifi,
  X,
  Youtube,
} from 'lucide-react';
import {
  CINEMA_THEMES,
  extractYouTubeId,
  getThemeMeta,
  QUICK_REACTIONS,
  type ChatMessage,
  type CinemaThemeId,
  type MediaState,
  type ReactionEvent,
  type RoomSnapshot,
} from '@shared/index';
import { usePreferences } from '../contexts/PreferencesContext';
import { useWebRTC } from '../hooks/useWebRTC';
import { api } from '../services/api';
import { getSocket } from '../services/socket';
import { getRoomSession, removeRoomSession } from '../utils/storage';
import { AvatarBadge } from '../components/AvatarBadge';
import { CinemaTicket } from '../components/CinemaTicket';
import { CinoraLogo } from '../components/CinoraLogo';
import { DraggableCameraWindow } from '../components/DraggableCameraWindow';
import { FloatingReactions } from '../components/FloatingReactions';
import { LudoGame } from '../components/LudoGame';
import { NativeModal } from '../components/NativeModal';
import { SessionTimer } from '../components/SessionTimer';
import { SyncMoviePlayer } from '../components/SyncMoviePlayer';

const CinemaBackdrop = lazy(() => import('../three/CinemaBackdrop'));

const EMPTY_MEDIA: MediaState = {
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
  lastStateAt: Date.now(),
  seq: 0,
};

type DrawerTab = 'chat' | 'media' | 'vibe';

export const VirtualCinemaPage: React.FC = () => {
  const { code = '' } = useParams();
  const normalizedCode = code.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const navigate = useNavigate();
  const { prefs, playSound, refreshLastRoom } = usePreferences();

  const session = getRoomSession(normalizedCode);
  const [socket, setSocket] = useState(() => (session?.sessionToken ? getSocket() : null));
  const [connected, setConnected] = useState(false);
  const [room, setRoom] = useState<RoomSnapshot | null>(null);
  const [myId, setMyId] = useState(session?.participantId || '');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [reactions, setReactions] = useState<ReactionEvent[]>([]);
  const [typingUser, setTypingUser] = useState<string | null>(null);
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [entranceDone, setEntranceDone] = useState(prefs.reducedMotion);

  // Layout & UI state
  const [drawerOpen, setDrawerOpen] = useState(true);
  const [activeTab, setActiveTab] = useState<DrawerTab>('chat');
  const [showCams, setShowCams] = useState(true);
  const [theaterMode, setTheaterMode] = useState(false);
  const [use3DBackdrop, setUse3DBackdrop] = useState(false);
  const [isDesktop, setIsDesktop] = useState(
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );
  const [inviteOpen, setInviteOpen] = useState(false);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [ludoOpen, setLudoOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  // Chat composer
  const [chatInput, setChatInput] = useState('');
  const chatEndRef = useRef<HTMLDivElement>(null);
  const typingTimerRef = useRef<number | null>(null);

  // Media source loader state
  const [ytUrl, setYtUrl] = useState('');
  const [ytStatus, setYtStatus] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [subUploading, setSubUploading] = useState(false);
  const videoInputRef = useRef<HTMLInputElement>(null);
  const subtitleInputRef = useRef<HTMLInputElement>(null);
  const theaterContainerRef = useRef<HTMLDivElement>(null);

  // Guard: redirect if no session token
  useEffect(() => {
    if (!session?.sessionToken) {
      navigate(`/join/${normalizedCode}`, { replace: true });
    }
  }, [session?.sessionToken, normalizedCode, navigate]);

  // Responsive breakpoint tracker for draggable floating vs mobile docked cameras
  useEffect(() => {
    const onResize = () => setIsDesktop(window.innerWidth >= 1024);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Curtain entrance transition (quick & snappy)
  useEffect(() => {
    if (entranceDone) return;
    const t = window.setTimeout(() => setEntranceDone(true), 650);
    return () => window.clearTimeout(t);
  }, [entranceDone]);

  const showToast = useCallback((msg: string) => {
    setSyncNotice(msg);
    window.setTimeout(() => {
      setSyncNotice((prev) => (prev === msg ? null : prev));
    }, 2800);
  }, []);

  // Socket.IO connection, room join, clock offset calibration, chat & reactions
  useEffect(() => {
    if (!session?.sessionToken) return;
    const sock = getSocket();
    setSocket(sock);

    const joinAndSync = () => {
      setConnected(true);
      sock.emit(
        'room:join',
        { roomCode: normalizedCode, sessionToken: session.sessionToken },
        (res: any) => {
          if (!res?.ok) {
            setError(res?.error || 'Unable to connect to cinema room.');
            return;
          }
          setRoom(res.room);
          setMyId(res.participantId);
          setMessages(res.messages || []);
          setError(null);
        }
      );

      // NTP clock offset estimation
      const t0 = Date.now();
      sock.emit('time:ping', { clientSentAt: t0 }, (pong: any) => {
        if (pong?.serverTime) {
          const t1 = Date.now();
          const rtt = t1 - t0;
          const offset = pong.serverTime + rtt / 2 - t1;
          setClockOffsetMs(offset);
        }
      });
    };

    if (sock.connected) joinAndSync();
    sock.on('connect', joinAndSync);
    sock.on('disconnect', () => setConnected(false));

    const onState = (next: RoomSnapshot) => setRoom(next);
    const onMessage = (msg: ChatMessage) => {
      setMessages((prev) => {
        if (prev.some((m) => m.id === msg.id)) return prev;
        return [...prev.slice(-150), msg];
      });
      if (msg.kind === 'chat') playSound('message');
    };
    const onTyping = (payload: { participantId: string; displayName: string; isTyping: boolean }) => {
      setTypingUser(payload.isTyping ? payload.displayName : null);
    };
    const onReaction = (ev: ReactionEvent) => {
      setReactions((prev) => [...prev.slice(-16), ev]);
      playSound('reaction');
      window.setTimeout(() => {
        setReactions((prev) => prev.filter((item) => item.id !== ev.id));
      }, 2900);
    };
    const onPeerJoined = (p: { displayName: string }) => {
      showToast(`${p.displayName} entered the cinema`);
      playSound('join');
    };
    const onPeerDisconnected = (p: { displayName: string }) => {
      showToast(`${p.displayName} lost connection — waiting to rejoin…`);
    };

    sock.on('room:state', onState);
    sock.on('chat:message', onMessage);
    sock.on('chat:typing', onTyping);
    sock.on('reaction:broadcast', onReaction);
    sock.on('peer:joined', onPeerJoined);
    sock.on('peer:disconnected', onPeerDisconnected);

    return () => {
      sock.off('connect', joinAndSync);
      sock.off('disconnect');
      sock.off('room:state', onState);
      sock.off('chat:message', onMessage);
      sock.off('chat:typing', onTyping);
      sock.off('reaction:broadcast', onReaction);
      sock.off('peer:joined', onPeerJoined);
      sock.off('peer:disconnected', onPeerDisconnected);
    };
  }, [normalizedCode, session?.sessionToken, playSound, showToast]);

  // Auto-scroll chat
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, activeTab, drawerOpen]);

  const me = useMemo(() => room?.participants.find((p) => p.id === myId) ?? null, [room, myId]);
  const partner = useMemo(() => room?.participants.find((p) => p.id !== myId) ?? null, [room, myId]);
  const host = room?.participants.find((p) => p.isHost) ?? room?.participants[0];
  const guest = room?.participants.find((p) => !p.isHost);
  const theme = getThemeMeta(room?.theme || session?.theme || 'classic');

  // Real two-person WebRTC camera + voice + screen mirroring
  const webrtc = useWebRTC({
    socket,
    roomCode: normalizedCode,
    isHost: Boolean(me?.isHost),
    enabled: Boolean(room && socket && connected),
    preferredVideoDeviceId: prefs.preferredVideoDeviceId,
    preferredAudioDeviceId: prefs.preferredAudioDeviceId,
  });

  // Dedicated always-mounted remote audio element so partner voice ALWAYS plays even with camera off
  const remoteAudioRef = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    const el = remoteAudioRef.current;
    if (!el) return;
    const stream = webrtc.remoteStream;
    if (el.srcObject !== stream) {
      el.srcObject = stream;
    }
    if (stream && stream.getAudioTracks().length > 0) {
      el.play().catch(() => {});
    }
  }, [webrtc.remoteStream]);

  const screenMirrorProps = useMemo(
    () => ({
      isSharingLocal: webrtc.isSharingLocal,
      isReceivingRemote: webrtc.isReceivingRemote,
      presenterName: webrtc.presenterName,
      localScreenStream: webrtc.localScreenStream,
      remoteScreenStream: webrtc.remoteScreenStream,
      onStartMirror: webrtc.startScreenShare,
      onStopMirror: webrtc.stopScreenShare,
    }),
    [
      webrtc.isSharingLocal,
      webrtc.isReceivingRemote,
      webrtc.presenterName,
      webrtc.localScreenStream,
      webrtc.remoteScreenStream,
      webrtc.startScreenShare,
      webrtc.stopScreenShare,
    ]
  );

  // Actions
  const sendChat = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = chatInput.trim();
    if (!clean || !socket) return;
    socket.emit('chat:send', { content: clean });
    socket.emit('chat:typing', { isTyping: false });
    setChatInput('');
  };

  const handleTypingChange = (val: string) => {
    setChatInput(val);
    if (!socket) return;
    socket.emit('chat:typing', { isTyping: val.trim().length > 0 });
    if (typingTimerRef.current) window.clearTimeout(typingTimerRef.current);
    typingTimerRef.current = window.setTimeout(() => {
      socket.emit('chat:typing', { isTyping: false });
    }, 1800);
  };

  const sendReaction = (emoji: string, effect: 'float' | 'popcorn' | 'confetti' = 'float') => {
    if (!socket) return;
    socket.emit('reaction:send', { emoji, effect });
  };

  const handleThemeSwitch = (nextTheme: CinemaThemeId) => {
    if (!socket) return;
    playSound('click');
    socket.emit('room:update_theme', { theme: nextTheme });
  };

  const handleLoadYouTube = (e: React.FormEvent) => {
    e.preventDefault();
    if (!socket) return;
    const id = extractYouTubeId(ytUrl);
    if (!id) {
      setYtStatus('Paste a valid YouTube link or 11-character video ID.');
      return;
    }
    setYtStatus(null);
    socket.emit('room:set_youtube', { urlOrId: ytUrl }, (res: any) => {
      if (!res?.ok) {
        setYtStatus(res?.error || 'Could not load YouTube video.');
      } else {
        setYtUrl('');
        showToast('YouTube video loaded for both seats');
      }
    });
  };

  const handleVideoFileSelect = async (file: File | undefined) => {
    if (!file || !session?.sessionToken) return;
    setUploadError(null);
    setUploading(true);
    setUploadProgress(0);
    try {
      await api.uploadVideoWithProgress(
        normalizedCode,
        session.sessionToken,
        file,
        (pct) => setUploadProgress(pct)
      );
      showToast(`Uploaded "${file.name}"`);
    } catch (err: any) {
      setUploadError(err?.message || 'Upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const handleSubtitleSelect = async (file: File | undefined) => {
    if (!file || !session?.sessionToken) return;
    setSubUploading(true);
    try {
      await api.uploadSubtitle(normalizedCode, session.sessionToken, file);
      showToast('Subtitle track added');
    } catch (err: any) {
      setUploadError(err?.message || 'Subtitle upload failed.');
    } finally {
      setSubUploading(false);
    }
  };

  const inviteUrl = `${window.location.origin}/join/${normalizedCode}`;

  const copyInvite = async () => {
    await navigator.clipboard.writeText(inviteUrl).catch(() => {});
    setCopied(true);
    playSound('click');
    setTimeout(() => setCopied(false), 2000);
  };

  const confirmLeaveRoom = () => {
    webrtc.stopMedia();
    socket?.emit('room:leave');
    removeRoomSession(normalizedCode);
    refreshLastRoom();
    navigate('/');
  };

  if (error) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#07070b] px-4">
        <div className="glass-panel max-w-md rounded-3xl p-8 text-center space-y-4">
          <AlertTriangle className="mx-auto h-10 w-10 text-amber-400" />
          <h1 className="font-display text-2xl font-semibold text-white">Room Unavailable</h1>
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
    <div
      ref={theaterContainerRef}
      className="relative min-h-screen lg:h-screen lg:overflow-hidden bg-[#050509] text-zinc-100 overflow-x-clip flex flex-col"
    >
      {/* Ultra-smooth ambient cinema backdrop (toggle optional live 3D room for max FPS) */}
      <div
        className={`fixed inset-0 z-0 transition-opacity duration-500 ${
          theaterMode ? 'opacity-25' : 'opacity-100'
        }`}
        style={{ backgroundColor: theme.bgHex }}
      >
        {use3DBackdrop ? (
          <Suspense fallback={null}>
            <CinemaBackdrop
              themeId={theme.id}
              quality={prefs.graphicsQuality}
              reducedMotion={prefs.reducedMotion}
              interactiveParallax={false}
              showScreen={false}
            />
          </Suspense>
        ) : (
          <div className="absolute inset-0 overflow-hidden" aria-hidden="true">
            <div
              className="absolute -top-32 left-1/3 h-[520px] w-[780px] -translate-x-1/2 rounded-full blur-[130px] opacity-35"
              style={{
                background: `radial-gradient(circle, ${theme.accentHex}80 0%, ${theme.secondaryHex}30 50%, transparent 72%)`,
              }}
            />
            <div
              className="absolute -bottom-32 right-1/4 h-[380px] w-[620px] rounded-full blur-[120px] opacity-25"
              style={{
                background: `radial-gradient(circle, ${theme.secondaryHex}60 0%, transparent 70%)`,
              }}
            />
          </div>
        )}
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/65 via-black/30 to-black/80" />
      </div>

      {/* Animated cinema entrance curtain */}
      <AnimatePresence>
        {!entranceDone && (
          <motion.div
            initial={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.45 }}
            className="fixed inset-0 z-[70] flex flex-col items-center justify-center bg-[#05050a]"
          >
            <p className="font-mono text-xs uppercase tracking-[0.3em] text-violet-300">
              {theme.name}
            </p>
            <h1 className="mt-2 font-display text-3xl sm:text-5xl font-semibold text-gradient-cinema">
              {room?.title || 'Welcome to CINORA'}
            </h1>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Floating emoji reactions + virtual popcorn + confetti */}
      <FloatingReactions reactions={reactions} />

      {/* Always-on remote partner voice stream (works even when camera is off or hidden!) */}
      <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />

      {/* Top Cinema HUD */}
      <header className="relative z-30 shrink-0 flex items-center justify-between gap-2 px-3 sm:px-4 py-2 border-b border-white/[0.08] bg-black/65 backdrop-blur-xl">
        <div className="flex items-center gap-2.5 min-w-0">
          <Link to="/" title="CINORA Home" className="shrink-0">
            <CinoraLogo size="sm" showWordmark={false} />
          </Link>
          <div className="min-w-0">
            <h1 className="truncate font-display text-sm sm:text-base font-semibold text-white">
              {room?.title || 'CINORA Room'}
            </h1>
            <div className="flex items-center gap-2 text-[10px] sm:text-[11px] font-mono text-zinc-400">
              <span className={`inline-flex items-center gap-1 ${connected ? 'text-emerald-400' : 'text-amber-400'}`}>
                <span className={`h-1.5 w-1.5 rounded-full ${connected ? 'bg-emerald-400' : 'bg-amber-400 animate-pulse'}`} />
                {connected ? 'LIVE' : 'RECONNECTING'}
              </span>
              <span>•</span>
              <SessionTimer startIso={room?.movieStartedAt || room?.createdAt} />
              <span className="hidden sm:inline">•</span>
              <span className="hidden sm:inline">{room?.participants.length || 0}/2 seats</span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setLudoOpen((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1.5 text-xs font-medium transition-colors ${
              ludoOpen
                ? 'border-amber-400/60 bg-amber-500/20 text-amber-200'
                : 'border-white/12 bg-white/[0.06] text-zinc-100 hover:bg-white/12'
            }`}
            title="Play live 2-player Ludo together with dice sounds!"
          >
            <span>🎲</span>
            <span className="hidden sm:inline">Ludo</span>
          </button>

          <button
            type="button"
            onClick={() => setInviteOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.06] px-3 py-1.5 text-xs font-mono text-zinc-100 hover:bg-white/12 transition-colors"
            title="Share invite link or save ticket"
          >
            <Ticket className="h-3.5 w-3.5 text-violet-300" />
            <span className="hidden sm:inline">{normalizedCode}</span>
          </button>

          <button
            type="button"
            onClick={() => setUse3DBackdrop((v) => !v)}
            className={`hidden md:inline-flex items-center gap-1 rounded-full border px-2.5 py-1.5 text-[11px] font-medium transition-colors ${
              use3DBackdrop
                ? 'border-violet-400/50 bg-violet-500/20 text-violet-200'
                : 'border-white/10 bg-white/[0.05] text-zinc-400 hover:text-zinc-200 hover:bg-white/10'
            }`}
            title="Toggle live 3D room behind the player (Ambient CSS mode is fastest for smooth playback)"
          >
            3D {use3DBackdrop ? 'On' : 'Off'}
          </button>

          <button
            type="button"
            onClick={() => setTheaterMode((v) => !v)}
            className={`hidden lg:inline-flex items-center gap-1 rounded-full border px-2.5 py-1.5 text-[11px] font-medium transition-colors ${
              theaterMode
                ? 'border-sky-400/50 bg-sky-500/20 text-sky-200'
                : 'border-white/10 bg-white/[0.05] text-zinc-400 hover:text-zinc-200 hover:bg-white/10'
            }`}
            title="Dim background lights for pure movie focus"
          >
            {theaterMode ? 'Lights Off' : 'Dim'}
          </button>

          <button
            type="button"
            onClick={() => setDrawerOpen((v) => !v)}
            className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/12 bg-white/[0.06] text-zinc-200 hover:bg-white/12 transition-colors"
            aria-label={drawerOpen ? 'Hide side panel' : 'Show side panel'}
            title={drawerOpen ? 'Hide side panel' : 'Show chat & media'}
          >
            {drawerOpen ? <PanelRightClose className="h-4 w-4" /> : <PanelRightOpen className="h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={() => setLeaveOpen(true)}
            className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-rose-500/30 bg-rose-500/10 text-rose-300 hover:bg-rose-500/25 transition-colors"
            aria-label="Leave room"
            title="Leave room"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Transient sync toast */}
      <AnimatePresence>
        {syncNotice && (
          <motion.div
            initial={{ opacity: 0, y: -12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            className="fixed top-16 left-1/2 -translate-x-1/2 z-40 rounded-full border border-white/15 bg-black/75 px-4 py-1.5 text-xs text-zinc-100 backdrop-blur-xl shadow-lg"
          >
            {syncNotice}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Reconnection / permission / screen-mirror banner */}
      {(webrtc.permissionError || webrtc.screenError) && (
        <div className="relative z-30 bg-amber-500/15 border-b border-amber-400/25 px-4 py-1.5 text-center text-xs text-amber-200">
          {webrtc.screenError || webrtc.permissionError}
        </div>
      )}

      {/* Main Cinema Layout */}
      <main className="relative z-10 flex-1 min-h-0 flex flex-col lg:flex-row">
        {/* Movie Screen Stage */}
        <section className="flex-1 min-w-0 min-h-0 flex flex-col items-center justify-center p-2.5 sm:p-4 gap-2.5">
          <div className={`w-full transition-all duration-300 ${theaterMode || !drawerOpen ? 'max-w-[1440px]' : 'max-w-5xl'}`}>
            <SyncMoviePlayer
              media={room?.media || EMPTY_MEDIA}
              socket={socket}
              clockOffsetMs={clockOffsetMs}
              screenMirror={screenMirrorProps}
              onOpenMediaPanel={() => {
                setActiveTab('media');
                setDrawerOpen(true);
              }}
              onSyncNotice={showToast}
              containerRef={theaterContainerRef}
            />
          </div>

          {/* Mobile / Tablet compact camera strip */}
          {!isDesktop && showCams && (
            <div className="w-full grid grid-cols-2 gap-2 max-w-[340px]">
              <DraggableCameraWindow
                stream={webrtc.localStream}
                displayName={me?.displayName || prefs.displayName || 'You'}
                avatarId={me?.avatarId || prefs.avatarId}
                isLocal
                cameraOn={webrtc.cameraOn}
                micOn={webrtc.micOn}
                online
                floating={false}
              />
              <DraggableCameraWindow
                stream={webrtc.remoteStream}
                displayName={partner?.displayName || 'Awaiting Partner'}
                avatarId={partner?.avatarId || 'azure'}
                cameraOn={Boolean(partner?.cameraOn || webrtc.remoteStream?.getVideoTracks().length)}
                micOn={Boolean(partner?.micOn)}
                online={Boolean(partner?.isOnline)}
                quality={webrtc.connectionQuality}
                rttMs={webrtc.rttMs}
                floating={false}
              />
            </div>
          )}

          {/* Bottom floating single-row cinema control dock */}
          <div className="glass-panel rounded-full px-2.5 py-1.5 flex flex-nowrap items-center gap-1 sm:gap-1.5 shadow-2xl max-w-full overflow-x-auto no-scrollbar shrink-0">
            <button
              type="button"
              onClick={webrtc.toggleMic}
              className={`flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-full transition-all ${
                webrtc.micOn
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/35'
                  : 'bg-rose-500/20 text-rose-300 border border-rose-400/30 hover:bg-rose-500/30'
              }`}
              title={webrtc.micOn ? 'Mute microphone' : 'Unmute microphone'}
              aria-label={webrtc.micOn ? 'Mute microphone' : 'Unmute microphone'}
            >
              {webrtc.micOn ? <Mic className="h-3.5 w-3.5" /> : <MicOff className="h-3.5 w-3.5" />}
            </button>

            <button
              type="button"
              onClick={webrtc.toggleCamera}
              className={`flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-full transition-all ${
                webrtc.cameraOn
                  ? 'bg-violet-500/25 text-violet-200 border border-violet-400/40'
                  : 'bg-white/[0.06] text-zinc-300 border border-white/10 hover:bg-white/12'
              }`}
              title={webrtc.cameraOn ? 'Turn camera off' : 'Turn camera on'}
              aria-label={webrtc.cameraOn ? 'Turn camera off' : 'Turn camera on'}
            >
              {webrtc.cameraOn ? <Video className="h-3.5 w-3.5" /> : <VideoOff className="h-3.5 w-3.5" />}
            </button>

            {webrtc.hasMultipleCameras && (
              <button
                type="button"
                onClick={webrtc.switchCamera}
                className="flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-full bg-white/[0.06] border border-white/10 text-zinc-300 hover:bg-white/12 transition-colors"
                title="Switch camera"
                aria-label="Switch camera"
              >
                <SwitchCamera className="h-3.5 w-3.5" />
              </button>
            )}

            <button
              type="button"
              onClick={webrtc.isSharingLocal ? webrtc.stopScreenShare : webrtc.startScreenShare}
              className={`flex h-8 sm:h-9 shrink-0 items-center gap-1.5 rounded-full px-3 text-[11px] font-medium transition-all border ${
                webrtc.isSharingLocal
                  ? 'bg-rose-600/85 border-rose-400/60 text-white hover:bg-rose-500'
                  : 'bg-sky-500/15 border-sky-400/35 text-sky-200 hover:bg-sky-500/25'
              }`}
              title={webrtc.isSharingLocal ? 'Stop screen mirroring' : 'Mirror your screen or VLC movie live'}
            >
              {webrtc.isSharingLocal ? (
                <>
                  <MonitorOff className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Stop</span>
                </>
              ) : (
                <>
                  <MonitorUp className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Mirror</span>
                </>
              )}
            </button>

            <div className="h-5 w-px bg-white/10 mx-0.5 shrink-0" />

            {/* Quick reactions */}
            <div className="flex items-center gap-0.5 shrink-0">
              {QUICK_REACTIONS.slice(0, 5).map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => sendReaction(emoji, emoji === '🍿' ? 'popcorn' : 'float')}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-base hover:bg-white/10 hover:scale-110 transition-all"
                  title={`Send ${emoji}`}
                >
                  {emoji}
                </button>
              ))}
              <button
                type="button"
                onClick={() => sendReaction('🍿', 'popcorn')}
                className="flex h-8 px-2 shrink-0 items-center justify-center rounded-full bg-amber-500/15 border border-amber-400/25 text-sm hover:bg-amber-500/25 transition-colors"
                title="Toss virtual popcorn"
              >
                🍿
              </button>
              <button
                type="button"
                onClick={() => sendReaction('🎉', 'confetti')}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-violet-500/15 border border-violet-400/25 text-violet-200 hover:bg-violet-500/25 transition-colors"
                title="Celebrate with confetti"
              >
                <PartyPopper className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="h-5 w-px bg-white/10 mx-0.5 shrink-0" />

            <button
              type="button"
              onClick={() => setShowCams((v) => !v)}
              className="flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-full bg-white/[0.06] border border-white/10 text-zinc-300 hover:bg-white/12 transition-colors"
              title={showCams ? 'Hide camera windows' : 'Show camera windows'}
              aria-label={showCams ? 'Hide camera windows' : 'Show camera windows'}
            >
              {showCams ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
            </button>

            <button
              type="button"
              onClick={() => webrtc.reconnectPeer()}
              className="flex h-8 sm:h-9 shrink-0 items-center gap-1 rounded-full bg-white/[0.05] border border-white/10 px-2.5 text-[10px] font-mono text-zinc-300 hover:bg-white/10 transition-colors"
              title="Reconnect peer video/voice"
            >
              <Wifi
                className={`h-3 w-3 ${
                  webrtc.connectionQuality === 'good'
                    ? 'text-emerald-400'
                    : webrtc.connectionQuality === 'fair'
                    ? 'text-amber-400'
                    : webrtc.connectionQuality === 'connecting'
                    ? 'text-sky-400'
                    : 'text-zinc-500'
                }`}
              />
              {webrtc.rttMs !== null ? `${webrtc.rttMs}ms` : webrtc.turnConfigured ? 'TURN' : 'P2P'}
            </button>
          </div>
        </section>

        {/* Desktop compact floating PiP cameras when drawer is CLOSED (zero overlap with movie center) */}
        {isDesktop && showCams && !drawerOpen && (
          <>
            <DraggableCameraWindow
              stream={webrtc.localStream}
              displayName={me?.displayName || prefs.displayName || 'You'}
              avatarId={me?.avatarId || prefs.avatarId}
              isLocal
              cameraOn={webrtc.cameraOn}
              micOn={webrtc.micOn}
              online
              initialWidth={144}
              initialPosition={{ x: 16, y: typeof window !== 'undefined' ? window.innerHeight - 168 : 520 }}
              floating
            />
            <DraggableCameraWindow
              stream={webrtc.remoteStream}
              displayName={partner?.displayName || 'Awaiting Partner'}
              avatarId={partner?.avatarId || 'azure'}
              cameraOn={Boolean(partner?.cameraOn || webrtc.remoteStream?.getVideoTracks().length)}
              micOn={Boolean(partner?.micOn)}
              online={Boolean(partner?.isOnline)}
              quality={webrtc.connectionQuality}
              rttMs={webrtc.rttMs}
              initialWidth={144}
              initialPosition={{ x: 168, y: typeof window !== 'undefined' ? window.innerHeight - 168 : 520 }}
              floating
            />
          </>
        )}

        {/* Right Slide-Over Tabbed Side Drawer */}
        <AnimatePresence>
          {drawerOpen && (
            <motion.aside
              initial={{ opacity: 0, x: 28 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 28 }}
              transition={{ duration: 0.22 }}
              className="relative z-20 w-full lg:w-[320px] xl:w-[344px] shrink-0 border-t lg:border-t-0 lg:border-l border-white/10 bg-[#0b0c14]/90 backdrop-blur-2xl flex flex-col max-h-[55vh] lg:max-h-full lg:min-h-0"
            >
              {/* Docked compact camera pair on desktop so movie screen stays 100% unobstructed */}
              {isDesktop && showCams && (
                <div className="grid grid-cols-2 gap-2 p-2.5 border-b border-white/10 shrink-0 bg-black/25">
                  <DraggableCameraWindow
                    stream={webrtc.localStream}
                    displayName={me?.displayName || prefs.displayName || 'You'}
                    avatarId={me?.avatarId || prefs.avatarId}
                    isLocal
                    cameraOn={webrtc.cameraOn}
                    micOn={webrtc.micOn}
                    online
                    floating={false}
                  />
                  <DraggableCameraWindow
                    stream={webrtc.remoteStream}
                    displayName={partner?.displayName || 'Awaiting Partner'}
                    avatarId={partner?.avatarId || 'azure'}
                    cameraOn={Boolean(partner?.cameraOn || webrtc.remoteStream?.getVideoTracks().length)}
                    micOn={Boolean(partner?.micOn)}
                    online={Boolean(partner?.isOnline)}
                    quality={webrtc.connectionQuality}
                    rttMs={webrtc.rttMs}
                    floating={false}
                  />
                </div>
              )}

              {/* Tabs */}
              <div className="grid grid-cols-3 border-b border-white/10 p-1.5 gap-1">
                {(
                  [
                    { id: 'chat', label: 'Chat', icon: MessageSquare },
                    { id: 'media', label: 'Media', icon: Upload },
                    { id: 'vibe', label: 'Themes', icon: Palette },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`inline-flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-medium transition-colors ${
                      activeTab === tab.id
                        ? 'bg-white/12 text-white'
                        : 'text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.04]'
                    }`}
                  >
                    <tab.icon className="h-3.5 w-3.5" />
                    {tab.label}
                  </button>
                ))}
              </div>

              {/* Tab: Live Chat */}
              {activeTab === 'chat' && (
                <div className="flex-1 flex flex-col min-h-0">
                  <div className="flex-1 overflow-y-auto p-4 space-y-3">
                    {messages.length === 0 && (
                      <p className="text-center text-xs text-zinc-500 pt-10">
                        Say hello to start your screening conversation.
                      </p>
                    )}
                    {messages.map((m) => {
                      if (m.kind === 'system') {
                        return (
                          <div key={m.id} className="text-center">
                            <span className="inline-block rounded-full bg-white/[0.04] px-3 py-1 text-[10px] text-zinc-400 border border-white/[0.06]">
                              {m.content}
                            </span>
                          </div>
                        );
                      }
                      const mine = m.participantId === myId;
                      return (
                        <div key={m.id} className={`flex items-end gap-2 ${mine ? 'flex-row-reverse' : ''}`}>
                          <AvatarBadge avatarId={m.avatarId} name={m.displayName} size="xs" />
                          <div className={`max-w-[78%] space-y-0.5 ${mine ? 'items-end' : 'items-start'}`}>
                            <p className={`text-[10px] text-zinc-500 ${mine ? 'text-right' : ''}`}>
                              {mine ? 'You' : m.displayName}
                            </p>
                            <div
                              className={`rounded-2xl px-3.5 py-2 text-xs leading-relaxed break-words ${
                                mine
                                  ? 'bg-violet-600/80 text-white rounded-br-sm'
                                  : 'bg-white/[0.07] text-zinc-100 rounded-bl-sm border border-white/[0.06]'
                              }`}
                            >
                              {m.content}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                    {typingUser && (
                      <p className="text-[11px] italic text-zinc-400">{typingUser} is typing…</p>
                    )}
                    <div ref={chatEndRef} />
                  </div>

                  <form onSubmit={sendChat} className="border-t border-white/10 p-3 flex items-center gap-2">
                    <input
                      type="text"
                      value={chatInput}
                      onChange={(e) => handleTypingChange(e.target.value)}
                      placeholder="Write a message…"
                      maxLength={600}
                      className="cinema-input !py-2.5 !px-3.5 text-xs flex-1"
                    />
                    <button
                      type="submit"
                      disabled={!chatInput.trim()}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-violet-600 text-white hover:bg-violet-500 disabled:opacity-40 transition-colors"
                      aria-label="Send message"
                    >
                      <Send className="h-3.5 w-3.5" />
                    </button>
                  </form>
                </div>
              )}

              {/* Tab: Media Sources (Screen Mirror + Upload + YouTube + Subtitles) */}
              {activeTab === 'media' && (
                <div className="flex-1 overflow-y-auto p-4 space-y-5">
                  {/* Live Screen Mirroring (works with ANY movie / VLC / tab!) */}
                  <div className="rounded-2xl border border-sky-400/25 bg-sky-500/[0.06] p-3.5 space-y-2.5">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-sky-200 flex items-center gap-1.5">
                      <MonitorUp className="h-3.5 w-3.5 text-sky-400" />
                      Screen Mirroring (Recommended for MKV)
                    </h3>
                    <p className="text-[11px] leading-relaxed text-zinc-300">
                      Open any movie in VLC, browser tab, or media player and mirror it live with sound to your partner.
                    </p>
                    <button
                      type="button"
                      onClick={webrtc.isSharingLocal ? webrtc.stopScreenShare : webrtc.startScreenShare}
                      className={`w-full rounded-full py-2 text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors ${
                        webrtc.isSharingLocal
                          ? 'bg-rose-600 hover:bg-rose-500 text-white'
                          : 'btn-primary !py-2'
                      }`}
                    >
                      {webrtc.isSharingLocal ? (
                        <>
                          <MonitorOff className="h-3.5 w-3.5" />
                          Stop Screen Mirroring
                        </>
                      ) : (
                        <>
                          <MonitorUp className="h-3.5 w-3.5" />
                          Start Screen Mirroring
                        </>
                      )}
                    </button>
                    <p className="text-[10px] text-zinc-500">
                      Check <strong className="text-zinc-300">“Also share system/tab audio”</strong> in Chrome/Edge popup so your partner hears movie sound.
                    </p>
                  </div>

                  {/* Upload local video */}
                  <div className="space-y-3">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-300 flex items-center gap-1.5">
                      <Upload className="h-3.5 w-3.5 text-violet-400" />
                      Upload Video File
                    </h3>
                    <input
                      ref={videoInputRef}
                      type="file"
                      accept=".mp4,.webm,.mov,.m4v,.mkv,.ogg,video/*"
                      className="hidden"
                      onChange={(e) => handleVideoFileSelect(e.target.files?.[0])}
                    />
                    <button
                      type="button"
                      disabled={uploading}
                      onClick={() => videoInputRef.current?.click()}
                      className="w-full rounded-2xl border border-dashed border-white/20 bg-white/[0.025] hover:bg-white/[0.05] px-4 py-6 text-center transition-colors disabled:opacity-60"
                    >
                      {uploading ? (
                        <div className="space-y-2">
                          <Loader2 className="mx-auto h-6 w-6 animate-spin text-violet-400" />
                          <p className="text-xs text-zinc-200 font-mono">Uploading… {uploadProgress}%</p>
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                            <div
                              className="h-full bg-gradient-to-r from-violet-500 to-sky-400 transition-all duration-150"
                              style={{ width: `${uploadProgress}%` }}
                            />
                          </div>
                        </div>
                      ) : (
                        <>
                          <Upload className="mx-auto h-6 w-6 text-zinc-400 mb-2" />
                          <p className="text-xs font-medium text-zinc-200">
                            Click to choose MP4, WebM, MOV, MKV
                          </p>
                          <p className="mt-1 text-[10px] text-zinc-500">
                            Shared securely with both seats in this room
                          </p>
                        </>
                      )}
                    </button>

                    {/* Optional subtitle track */}
                    {room?.media.sourceType === 'upload' && (
                      <div>
                        <input
                          ref={subtitleInputRef}
                          type="file"
                          accept=".vtt,.srt"
                          className="hidden"
                          onChange={(e) => handleSubtitleSelect(e.target.files?.[0])}
                        />
                        <button
                          type="button"
                          disabled={subUploading}
                          onClick={() => subtitleInputRef.current?.click()}
                          className="btn-secondary w-full !py-2 text-xs"
                        >
                          {subUploading ? 'Adding subtitles…' : 'Add Subtitle File (.vtt / .srt)'}
                        </button>
                      </div>
                    )}

                    {uploadError && (
                      <p className="rounded-xl bg-rose-500/10 border border-rose-500/25 px-3 py-2 text-xs text-rose-200">
                        {uploadError}
                      </p>
                    )}
                  </div>

                  <div className="border-t border-white/10" />

                  {/* Official YouTube IFrame API */}
                  <form onSubmit={handleLoadYouTube} className="space-y-3">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-300 flex items-center gap-1.5">
                      <Youtube className="h-3.5 w-3.5 text-rose-400" />
                      YouTube Embed
                    </h3>
                    <input
                      type="text"
                      value={ytUrl}
                      onChange={(e) => setYtUrl(e.target.value)}
                      placeholder="https://youtube.com/watch?v=..."
                      className="cinema-input !py-2.5 text-xs"
                    />
                    <button type="submit" className="btn-primary w-full !py-2.5 text-xs">
                      Load YouTube Video
                    </button>
                    {ytStatus && <p className="text-xs text-amber-300">{ytStatus}</p>}
                    <p className="text-[10px] leading-relaxed text-zinc-500">
                      Only videos that allow embedding work via the official YouTube IFrame API.
                      DRM-protected services are never bypassed.
                    </p>
                  </form>

                  {room?.media.sourceType !== 'none' && (
                    <button
                      type="button"
                      onClick={() => socket?.emit('room:clear_media')}
                      className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-white/10 py-2 text-xs text-zinc-400 hover:text-white hover:bg-white/5 transition-colors"
                    >
                      <X className="h-3.5 w-3.5" />
                      Clear Screen
                    </button>
                  )}
                </div>
              )}

              {/* Tab: Themes & Experience */}
              {activeTab === 'vibe' && (
                <div className="flex-1 overflow-y-auto p-4 space-y-5">
                  <div>
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-300 mb-3">
                      Live 3D Room Theme
                    </h3>
                    <div className="space-y-2">
                      {CINEMA_THEMES.map((t) => {
                        const active = theme.id === t.id;
                        return (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => handleThemeSwitch(t.id)}
                            className={`w-full flex items-center justify-between rounded-2xl border px-3.5 py-3 text-left transition-all ${
                              active
                                ? 'border-violet-400/60 bg-white/10'
                                : 'border-white/10 bg-white/[0.02] hover:bg-white/[0.06]'
                            }`}
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <span
                                className="h-4 w-4 shrink-0 rounded-full ring-2 ring-white/20"
                                style={{
                                  background: `linear-gradient(135deg, ${t.accentHex}, ${t.secondaryHex})`,
                                }}
                              />
                              <div className="min-w-0">
                                <p className="text-xs font-medium text-white truncate">{t.name}</p>
                                <p className="text-[10px] text-zinc-500 truncate">{t.moodTags.join(' • ')}</p>
                              </div>
                            </div>
                            {active && <Check className="h-3.5 w-3.5 text-violet-300 shrink-0" />}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="border-t border-white/10 pt-4 space-y-2.5">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                      Quick Effects
                    </h3>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => sendReaction('🍿', 'popcorn')}
                        className="btn-secondary !py-2 text-xs"
                      >
                        🍿 Popcorn
                      </button>
                      <button
                        type="button"
                        onClick={() => sendReaction('🎉', 'confetti')}
                        className="btn-secondary !py-2 text-xs"
                      >
                        🎉 Confetti
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {QUICK_REACTIONS.map((e) => (
                        <button
                          key={e}
                          type="button"
                          onClick={() => sendReaction(e, 'float')}
                          className="h-8 w-8 rounded-full bg-white/[0.05] hover:bg-white/15 text-base transition-colors"
                        >
                          {e}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </motion.aside>
          )}
        </AnimatePresence>
      </main>

      {/* Live 2-Player Ludo Overlay (stays connected to voice/cam/chat while playing!) */}
      <AnimatePresence>
        {ludoOpen && (
          <motion.div
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.96 }}
            transition={{ duration: 0.18 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-md p-3 overflow-y-auto"
          >
            <LudoGame
              socket={socket}
              myColor={me?.isHost ? 'red' : 'blue'}
              myName={me?.displayName || prefs.displayName || 'You'}
              partnerName={partner?.displayName || 'Partner'}
              onClose={() => setLudoOpen(false)}
            />
          </motion.div>
        )}
      </AnimatePresence>

      {/* Invite & Ticket Modal */}
      <NativeModal open={inviteOpen} onClose={() => setInviteOpen(false)} title="Invite Your Partner">
        <div className="space-y-5">
          <CinemaTicket
            roomCode={normalizedCode}
            title={room?.title || 'Private Screening'}
            themeId={theme.id}
            hostName={host?.displayName || 'Host'}
            guestName={guest?.displayName || 'Awaiting Guest'}
            compact
          />
          <div className="flex gap-2">
            <input readOnly value={inviteUrl} className="cinema-input font-mono text-xs flex-1" />
            <button type="button" onClick={copyInvite} className="btn-primary !py-2 !px-4 text-xs shrink-0">
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
          <p className="text-xs text-zinc-400">
            This room is strictly limited to 2 participants. A third visitor will be blocked automatically.
          </p>
        </div>
      </NativeModal>

      {/* Leave Room Confirmation Modal */}
      <NativeModal open={leaveOpen} onClose={() => setLeaveOpen(false)} title="Leave Cinema Room?" maxWidthClass="max-w-sm">
        <p className="text-sm text-zinc-400">
          Leaving closes your active camera/voice stream and frees your seat in room{' '}
          <span className="font-mono text-white">{normalizedCode}</span>.
        </p>
        <div className="mt-6 flex items-center justify-end gap-2.5">
          <form method="dialog">
            <button type="submit" autoFocus className="btn-secondary !py-2 !px-4 text-xs">
              Stay in Room
            </button>
          </form>
          <button
            type="button"
            onClick={confirmLeaveRoom}
            className="rounded-full bg-rose-600 px-5 py-2 text-xs font-medium text-white hover:bg-rose-500 transition-colors"
          >
            Leave Room
          </button>
        </div>
      </NativeModal>
    </div>
  );
};
