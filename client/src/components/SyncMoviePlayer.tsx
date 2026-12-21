import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { Socket } from 'socket.io-client';
import {
  AlertCircle,
  Captions,
  ExternalLink,
  Loader2,
  Maximize,
  Minimize,
  MonitorUp,
  Pause,
  PictureInPicture2,
  Play,
  RefreshCw,
  Square,
  Upload,
  Volume2,
  VolumeX,
  Youtube,
} from 'lucide-react';
import { formatTimecode, type MediaState } from '@shared/index';
import { resolveMediaUrl } from '../services/api';

declare global {
  interface Window {
    YT?: any;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let ytApiPromise: Promise<void> | null = null;
function loadYouTubeApi(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (window.YT && window.YT.Player) return Promise.resolve();
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise((resolve) => {
    const existing = document.querySelector('script[src="https://www.youtube.com/iframe_api"]');
    const prevCallback = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prevCallback?.();
      resolve();
    };
    if (!existing) {
      const script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      document.head.appendChild(script);
    }
  });
  return ytApiPromise;
}

export interface ScreenMirrorProps {
  isSharingLocal: boolean;
  isReceivingRemote: boolean;
  presenterName: string | null;
  localScreenStream: MediaStream | null;
  remoteScreenStream: MediaStream | null;
  onStartMirror: () => void;
  onStopMirror: () => void;
}

interface SyncMoviePlayerProps {
  media: MediaState;
  socket: Socket | null;
  clockOffsetMs: number;
  screenMirror: ScreenMirrorProps;
  onOpenMediaPanel: () => void;
  onSyncNotice?: (msg: string) => void;
  containerRef?: React.RefObject<HTMLDivElement | null>;
}

const SPEED_OPTIONS = [0.5, 0.75, 1, 1.25, 1.5, 2];

const SyncMoviePlayerInner: React.FC<SyncMoviePlayerProps> = ({
  media,
  socket,
  clockOffsetMs,
  screenMirror,
  onOpenMediaPanel,
  onSyncNotice,
  containerRef,
}) => {
  const localWrapRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const mirrorVideoRef = useRef<HTMLVideoElement>(null);
  const ytContainerRef = useRef<HTMLDivElement>(null);
  const ytPlayerRef = useRef<any>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(0.9);
  const [muted, setMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [buffering, setBuffering] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showControls, setShowControls] = useState(true);
  const [captionsOn, setCaptionsOn] = useState(true);
  const [ytError, setYtError] = useState<string | null>(null);
  const [videoError, setVideoError] = useState<string | null>(null);
  const [driftMs, setDriftMs] = useState<number>(0);

  const suppressUntilRef = useRef<number>(0);
  const lastSeqRef = useRef<number>(-1);
  const pendingRemoteSyncRef = useRef<(MediaState & { serverTime?: number; actorName?: string; action?: string }) | null>(null);
  const hideControlsTimer = useRef<number | null>(null);
  const isSeekingRef = useRef(false);

  const suppress = (ms = 420) => {
    suppressUntilRef.current = Math.max(suppressUntilRef.current, Date.now() + ms);
  };
  const isSuppressed = () => Date.now() < suppressUntilRef.current;

  const isMirrorActive = screenMirror.isSharingLocal || screenMirror.isReceivingRemote;
  const activeMirrorStream = screenMirror.isReceivingRemote
    ? screenMirror.remoteScreenStream
    : screenMirror.localScreenStream;

  // Bind live Screen Mirror stream to main video element
  useEffect(() => {
    const el = mirrorVideoRef.current;
    if (!el || !isMirrorActive) return;
    if (el.srcObject !== activeMirrorStream) {
      el.srcObject = activeMirrorStream;
    }
    if (activeMirrorStream) {
      el.play().catch(() => {});
    }
  }, [isMirrorActive, activeMirrorStream]);

  const estimateTargetTime = useCallback(
    (incoming: MediaState & { serverTime?: number }) => {
      if (!incoming.isPlaying) return incoming.playbackTime;
      const serverNow = Date.now() + clockOffsetMs;
      const refTime = incoming.serverTime ?? incoming.lastStateAt;
      const elapsedSec = Math.max(0, (serverNow - refTime) / 1000);
      return incoming.playbackTime + elapsedSec * (incoming.playbackRate || 1);
    },
    [clockOffsetMs]
  );

  const emitAction = useCallback(
    (action: 'play' | 'pause' | 'seek' | 'rate' | 'sync_request', time?: number, rate?: number) => {
      if (!socket) return;
      socket.emit('media:action', {
        action,
        playbackTime: time,
        playbackRate: rate,
      });
    },
    [socket]
  );

  const applyRemoteState = useCallback(
    (incoming: MediaState & { serverTime?: number; actorName?: string; action?: string }, isHeartbeat = false) => {
      if (!incoming || isMirrorActive) return;
      if (!isHeartbeat && incoming.seq < lastSeqRef.current) return;
      if (incoming.seq > lastSeqRef.current) lastSeqRef.current = incoming.seq;

      const targetTime = estimateTargetTime(incoming);

      if (media.sourceType === 'upload' && videoRef.current) {
        const video = videoRef.current;
        const delta = targetTime - video.currentTime;
        setDriftMs(Math.round(delta * 1000));

        if (isHeartbeat) {
          if (Math.abs(delta) < 0.25) {
            if (video.playbackRate !== incoming.playbackRate) {
              video.playbackRate = incoming.playbackRate || 1;
            }
            return;
          }
          if (Math.abs(delta) < 1.2 && incoming.isPlaying) {
            video.playbackRate = (incoming.playbackRate || 1) * (delta > 0 ? 1.05 : 0.95);
            return;
          }
        }

        suppress(480);
        if (Math.abs(delta) >= 0.35 || incoming.action === 'seek') {
          try {
            video.currentTime = Math.max(0, targetTime);
          } catch {
            // metadata loading
          }
        }
        if (video.playbackRate !== incoming.playbackRate) {
          video.playbackRate = incoming.playbackRate || 1;
          setPlaybackRate(incoming.playbackRate || 1);
        }
        if (incoming.isPlaying) {
          video.play().catch(() => {});
          setIsPlaying(true);
        } else {
          video.pause();
          setIsPlaying(false);
        }
      } else if (media.sourceType === 'youtube' && !ytPlayerRef.current?.getCurrentTime) {
        // Player still loading — queue sync and execute the moment onReady fires!
        pendingRemoteSyncRef.current = incoming;
        return;
      } else if (media.sourceType === 'youtube' && ytPlayerRef.current?.getCurrentTime) {
        const player = ytPlayerRef.current;
        const nowTime = Number(player.getCurrentTime()) || 0;
        const delta = targetTime - nowTime;
        setDriftMs(Math.round(delta * 1000));

        if (isHeartbeat && Math.abs(delta) < 0.9) return;

        suppress(650);
        try {
          if (Math.abs(delta) > 0.7 || incoming.action === 'seek') {
            player.seekTo(Math.max(0, targetTime), true);
          }
          if (incoming.playbackRate && player.setPlaybackRate) {
            player.setPlaybackRate(incoming.playbackRate);
            setPlaybackRate(incoming.playbackRate);
          }
          if (incoming.isPlaying) {
            player.playVideo();
            setIsPlaying(true);
          } else {
            player.pauseVideo();
            setIsPlaying(false);
          }
        } catch {
          pendingRemoteSyncRef.current = incoming;
        }
      }

      if (!isHeartbeat && incoming.actorName && incoming.action) {
        const verb =
          incoming.action === 'play'
            ? 'resumed'
            : incoming.action === 'pause'
            ? 'paused'
            : incoming.action === 'seek'
            ? `jumped to ${formatTimecode(targetTime)}`
            : `set speed ${incoming.playbackRate}x`;
        onSyncNotice?.(`${incoming.actorName} ${verb}`);
      }
    },
    [media.sourceType, isMirrorActive, estimateTargetTime, onSyncNotice]
  );

  // Fallback: also react directly when authoritative room media.seq advances via Firestore/prop
  useEffect(() => {
    if (isMirrorActive || media.sourceType === 'none') return;
    if (media.seq > lastSeqRef.current) {
      applyRemoteState(media, false);
    }
  }, [media, isMirrorActive, applyRemoteState]);

  useEffect(() => {
    if (!socket) return;
    const handleSync = (payload: any) => applyRemoteState(payload, false);
    const handleHeartbeat = (payload: any) => applyRemoteState(payload, true);
    socket.on('media:sync', handleSync);
    socket.on('media:heartbeat', handleHeartbeat);
    return () => {
      socket.off('media:sync', handleSync);
      socket.off('media:heartbeat', handleHeartbeat);
    };
  }, [socket, applyRemoteState]);

  // YouTube IFrame API setup
  useEffect(() => {
    if (isMirrorActive || media.sourceType !== 'youtube' || !media.youtubeId) {
      if (ytPlayerRef.current) {
        try {
          ytPlayerRef.current.destroy();
        } catch {}
        ytPlayerRef.current = null;
      }
      setYtError(null);
      return;
    }

    let cancelled = false;
    setYtError(null);
    setVideoError(null);
    setBuffering(true);

    loadYouTubeApi().then(() => {
      if (cancelled || !ytContainerRef.current) return;
      if (ytPlayerRef.current) {
        try {
          ytPlayerRef.current.destroy();
        } catch {}
      }
      const mount = document.createElement('div');
      ytContainerRef.current.innerHTML = '';
      ytContainerRef.current.appendChild(mount);

      ytPlayerRef.current = new window.YT.Player(mount, {
        videoId: media.youtubeId,
        width: '100%',
        height: '100%',
        playerVars: {
          autoplay: 0,
          controls: 0,
          disablekb: 1,
          modestbranding: 1,
          rel: 0,
          playsinline: 1,
          iv_load_policy: 3,
          origin: window.location.origin,
        },
        events: {
          onReady: (e: any) => {
            if (cancelled) return;
            setBuffering(false);
            setDuration(Number(e.target.getDuration()) || 0);
            e.target.setVolume(Math.round(volume * 100));
            if (muted) e.target.mute();
            if (pendingRemoteSyncRef.current) {
              const queued = pendingRemoteSyncRef.current;
              pendingRemoteSyncRef.current = null;
              applyRemoteState(queued, false);
            } else {
              emitAction('sync_request');
            }
          },
          onStateChange: (e: any) => {
            if (cancelled) return;
            const state = e.data;
            const t = Number(e.target.getCurrentTime()) || 0;
            setBuffering(state === 3);
            if (state === 1) {
              setIsPlaying(true);
              if (!isSuppressed()) emitAction('play', t, playbackRate);
            } else if (state === 2) {
              setIsPlaying(false);
              if (!isSuppressed()) emitAction('pause', t);
            } else if (state === 0) {
              setIsPlaying(false);
            }
          },
          onPlaybackRateChange: (e: any) => {
            const rate = Number(e.data) || 1;
            setPlaybackRate(rate);
            if (!isSuppressed()) {
              emitAction('rate', Number(e.target.getCurrentTime()) || 0, rate);
            }
          },
          onError: (e: any) => {
            setBuffering(false);
            if (e.data === 101 || e.data === 150) {
              setYtError(
                'Is YouTube video ke owner ne embedding disable ki hai. Dusri video try karo ya Screen Mirroring use karo!'
              );
            } else if (e.data === 100) {
              setYtError('This YouTube video was removed or is private.');
            } else {
              setYtError(`Unable to load this YouTube video (code ${e.data}).`);
            }
          },
        },
      });
    });

    return () => {
      cancelled = true;
      if (ytPlayerRef.current) {
        try {
          ytPlayerRef.current.destroy();
        } catch {}
        ytPlayerRef.current = null;
      }
    };
  }, [media.sourceType, media.youtubeId, isMirrorActive]);

  useEffect(() => {
    if (isMirrorActive || media.sourceType !== 'youtube') return;
    const id = setInterval(() => {
      const p = ytPlayerRef.current;
      if (!p || !p.getCurrentTime || isSeekingRef.current) return;
      const t = Number(p.getCurrentTime()) || 0;
      const d = Number(p.getDuration()) || 0;
      setCurrentTime(t);
      if (d > 0) setDuration(d);
    }, 300);
    return () => clearInterval(id);
  }, [media.sourceType, isMirrorActive]);

  useEffect(() => {
    if (media.sourceType === 'upload') {
      setYtError(null);
      setVideoError(null);
      setBuffering(true);
      lastSeqRef.current = -1;
    }
  }, [media.sourceType, media.mediaUrl]);

  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  useEffect(() => {
    const v = videoRef.current;
    if (!v || !v.textTracks) return;
    for (let i = 0; i < v.textTracks.length; i++) {
      v.textTracks[i].mode = captionsOn ? 'showing' : 'hidden';
    }
  }, [captionsOn, media.subtitleUrl]);

  const togglePlay = useCallback(() => {
    if (isMirrorActive) return;
    if (media.sourceType === 'upload' && videoRef.current) {
      const v = videoRef.current;
      if (v.paused) {
        suppress(360);
        v.play().catch((err) => {
          setVideoError(err?.message || 'Browser blocked playback. Click play again.');
        });
        setIsPlaying(true);
        emitAction('play', v.currentTime, playbackRate);
      } else {
        suppress(360);
        v.pause();
        setIsPlaying(false);
        emitAction('pause', v.currentTime);
      }
    } else if (media.sourceType === 'youtube' && ytPlayerRef.current) {
      const p = ytPlayerRef.current;
      const t = Number(p.getCurrentTime?.()) || 0;
      if (isPlaying) {
        suppress(550);
        p.pauseVideo();
        setIsPlaying(false);
        emitAction('pause', t);
      } else {
        suppress(550);
        p.playVideo();
        setIsPlaying(true);
        emitAction('play', t, playbackRate);
      }
    }
  }, [isMirrorActive, media.sourceType, isPlaying, playbackRate, emitAction]);

  const handleSeek = useCallback(
    (nextTime: number) => {
      const clamped = Math.max(0, Math.min(duration || 0, nextTime));
      setCurrentTime(clamped);
      suppress(480);
      if (media.sourceType === 'upload' && videoRef.current) {
        videoRef.current.currentTime = clamped;
      } else if (media.sourceType === 'youtube' && ytPlayerRef.current?.seekTo) {
        ytPlayerRef.current.seekTo(clamped, true);
      }
      emitAction('seek', clamped);
    },
    [duration, media.sourceType, emitAction]
  );

  const handleVolumeChange = (nextVol: number) => {
    setVolume(nextVol);
    const shouldMute = nextVol === 0;
    setMuted(shouldMute);
    if (videoRef.current) {
      videoRef.current.volume = nextVol;
      videoRef.current.muted = shouldMute;
    }
    if (mirrorVideoRef.current && screenMirror.isReceivingRemote) {
      mirrorVideoRef.current.volume = nextVol;
      mirrorVideoRef.current.muted = shouldMute;
    }
    if (ytPlayerRef.current?.setVolume) {
      ytPlayerRef.current.setVolume(Math.round(nextVol * 100));
      if (shouldMute) ytPlayerRef.current.mute();
      else ytPlayerRef.current.unMute();
    }
  };

  const toggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      if (videoRef.current) videoRef.current.muted = next;
      if (mirrorVideoRef.current && screenMirror.isReceivingRemote) {
        mirrorVideoRef.current.muted = next;
      }
      if (ytPlayerRef.current) {
        if (next) ytPlayerRef.current.mute();
        else ytPlayerRef.current.unMute();
      }
      return next;
    });
  }, [screenMirror.isReceivingRemote]);

  const handleSpeedChange = (rate: number) => {
    setPlaybackRate(rate);
    suppress(420);
    if (media.sourceType === 'upload' && videoRef.current) {
      videoRef.current.playbackRate = rate;
      emitAction('rate', videoRef.current.currentTime, rate);
    } else if (media.sourceType === 'youtube' && ytPlayerRef.current?.setPlaybackRate) {
      ytPlayerRef.current.setPlaybackRate(rate);
      emitAction('rate', Number(ytPlayerRef.current.getCurrentTime?.()) || 0, rate);
    }
  };

  const toggleFullscreen = useCallback(async () => {
    const target = containerRef?.current || localWrapRef.current;
    if (!target) return;
    if (document.fullscreenElement) {
      await document.exitFullscreen().catch(() => {});
    } else {
      await target.requestFullscreen().catch(() => {});
    }
  }, [containerRef]);

  const togglePiP = async () => {
    const target = isMirrorActive ? mirrorVideoRef.current : videoRef.current;
    if (target && document.pictureInPictureEnabled) {
      try {
        if (document.pictureInPictureElement) await document.exitPictureInPicture();
        else await target.requestPictureInPicture();
      } catch {}
    }
  };

  useEffect(() => {
    if (media.sourceType === 'none' && !isMirrorActive) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.code === 'Space' && !isMirrorActive) {
        e.preventDefault();
        togglePlay();
      } else if (e.key.toLowerCase() === 'm') {
        toggleMute();
      } else if (e.key.toLowerCase() === 'f') {
        toggleFullscreen();
      } else if (e.key === 'ArrowRight' && !isMirrorActive) {
        handleSeek(currentTime + 10);
      } else if (e.key === 'ArrowLeft' && !isMirrorActive) {
        handleSeek(currentTime - 10);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [media.sourceType, isMirrorActive, togglePlay, toggleMute, toggleFullscreen, handleSeek, currentTime]);

  const pingControls = () => {
    setShowControls(true);
    if (hideControlsTimer.current) window.clearTimeout(hideControlsTimer.current);
    if (isPlaying || isMirrorActive) {
      hideControlsTimer.current = window.setTimeout(() => setShowControls(false), 3000);
    }
  };

  const resolvedMediaUrl = resolveMediaUrl(media.mediaUrl);
  const isCrossOriginMedia = Boolean(
    resolvedMediaUrl && !resolvedMediaUrl.startsWith(window.location.origin) && /^https?:\/\//i.test(resolvedMediaUrl)
  );

  // ─── 1. LIVE SCREEN MIRROR MODE ──────────────────────────────────
  if (isMirrorActive) {
    return (
      <div
        ref={localWrapRef}
        onMouseMove={pingControls}
        className="group relative aspect-video mx-auto overflow-hidden rounded-2xl border border-sky-400/30 bg-black shadow-[0_30px_90px_-20px_rgba(0,0,0,0.95)] select-none"
        style={{ width: 'min(100%, calc((100svh - 138px) * 16 / 9))' }}
      >
        <video
          ref={mirrorVideoRef}
          autoPlay
          playsInline
          muted={screenMirror.isSharingLocal ? true : muted}
          className="h-full w-full object-contain bg-black"
        />

        {!activeMirrorStream && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#090a12]/95 gap-3">
            <Loader2 className="h-8 w-8 animate-spin text-sky-400" />
            <p className="text-sm text-zinc-300">
              Connecting to {screenMirror.presenterName || 'partner'}’s mirrored screen…
            </p>
          </div>
        )}

        {/* Top Live Mirror Badge */}
        <div className="absolute inset-x-0 top-0 flex items-center justify-between gap-2 px-3 py-2 bg-gradient-to-b from-black/75 to-transparent">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-600/85 px-2.5 py-0.5 text-[10px] font-mono font-semibold text-white backdrop-blur">
            <span className="h-1.5 w-1.5 rounded-full bg-white animate-pulse" />
            {screenMirror.isSharingLocal
              ? 'MIRRORING YOUR SCREEN'
              : `LIVE MIRROR • ${screenMirror.presenterName || 'PARTNER'}`}
          </span>

          {screenMirror.isSharingLocal && (
            <button
              type="button"
              onClick={screenMirror.onStopMirror}
              className="inline-flex items-center gap-1 rounded-full bg-rose-600 hover:bg-rose-500 px-3 py-1 text-[11px] font-medium text-white shadow transition-colors"
            >
              <Square className="h-2.5 w-2.5 fill-current" />
              Stop Mirroring
            </button>
          )}
        </div>

        {/* Bottom Mirror Controls */}
        <div
          className={`absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 px-3 py-2 bg-gradient-to-t from-black/85 to-transparent transition-opacity ${
            showControls ? 'opacity-100' : 'opacity-0'
          }`}
        >
          <div className="flex items-center gap-2">
            {screenMirror.isReceivingRemote ? (
              <>
                <button
                  type="button"
                  onClick={toggleMute}
                  className="flex h-7 w-7 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20"
                  aria-label={muted ? 'Unmute mirror audio' : 'Mute mirror audio'}
                >
                  {muted || volume === 0 ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
                </button>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.02}
                  value={muted ? 0 : volume}
                  onChange={(e) => handleVolumeChange(Number(e.target.value))}
                  className="cinema-slider w-20"
                />
              </>
            ) : (
              <span className="text-[11px] text-zinc-300">
                Your partner sees & hears this live (preview muted locally).
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            {typeof document !== 'undefined' && document.pictureInPictureEnabled && (
              <button
                type="button"
                onClick={togglePiP}
                className="flex h-7 w-7 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20"
                title="Picture in Picture"
              >
                <PictureInPicture2 className="h-3.5 w-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={toggleFullscreen}
              className="flex h-7 w-7 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20"
              title="Fullscreen (F)"
            >
              {isFullscreen ? <Minimize className="h-3.5 w-3.5" /> : <Maximize className="h-3.5 w-3.5" />}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ─── 2. EMPTY SCREEN STATE ───────────────────────────────────────
  if (media.sourceType === 'none') {
    return (
      <div
        className="relative aspect-video mx-auto overflow-hidden rounded-2xl border border-white/10 bg-[#090a12]/90 shadow-2xl flex flex-col items-center justify-center px-5 text-center"
        style={{ width: 'min(100%, calc((100svh - 138px) * 16 / 9))' }}
      >
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(124,58,237,0.22),transparent_65%)]" />
        <div className="relative z-10 max-w-lg space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-white/10 bg-white/5 text-violet-300 shadow-lg">
            <Play className="h-5 w-5 fill-current ml-0.5" />
          </div>
          <h2 className="font-display text-lg sm:text-2xl font-semibold text-white">
            Your Private CINORA Screen Is Ready
          </h2>
          <p className="text-xs sm:text-sm text-zinc-400 leading-relaxed">
            Upload an MP4/WebM video, paste a YouTube link, or <strong className="text-sky-300">mirror your screen</strong> to watch any movie directly from VLC or a browser tab.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            <button type="button" onClick={screenMirror.onStartMirror} className="btn-primary !py-2 !px-4 text-xs sm:text-sm">
              <MonitorUp className="h-4 w-4" />
              Mirror Screen
            </button>
            <button type="button" onClick={onOpenMediaPanel} className="btn-secondary !py-2 !px-4 text-xs sm:text-sm">
              <Upload className="h-4 w-4 text-violet-300" />
              Upload Video
            </button>
            <button type="button" onClick={onOpenMediaPanel} className="btn-secondary !py-2 !px-4 text-xs sm:text-sm">
              <Youtube className="h-4 w-4 text-rose-400" />
              YouTube
            </button>
          </div>
          <p className="pt-1 text-[10px] text-zinc-500">
            Tip: For MKV/HEVC movies that won’t play in browser, open in VLC and click <span className="text-zinc-300">Mirror Screen</span> with audio enabled.
          </p>
        </div>
      </div>
    );
  }

  // ─── 3. UPLOADED VIDEO OR YOUTUBE PLAYER ─────────────────────────
  return (
    <div
      ref={localWrapRef}
      onMouseMove={pingControls}
      onMouseLeave={() => isPlaying && setShowControls(false)}
      className="group relative aspect-video mx-auto overflow-hidden rounded-2xl border border-white/12 bg-black shadow-[0_30px_90px_-20px_rgba(0,0,0,0.95)] select-none"
      style={{ width: 'min(100%, calc((100svh - 138px) * 16 / 9))' }}
    >
      {/* Uploaded HTML5 Video */}
      {media.sourceType === 'upload' && media.mediaUrl && (
        <>
          <video
            ref={videoRef}
            src={resolvedMediaUrl}
            className="h-full w-full object-contain bg-black"
            playsInline
            preload="auto"
            {...(isCrossOriginMedia ? { crossOrigin: 'anonymous' as const } : {})}
            onClick={togglePlay}
            onLoadedMetadata={(e) => {
              const v = e.currentTarget;
              setDuration(v.duration || 0);
              setVideoError(null);
              v.volume = volume;
              v.muted = muted;
              emitAction('sync_request');
            }}
            onLoadedData={() => {
              setBuffering(false);
              setVideoError(null);
            }}
            onTimeUpdate={(e) => {
              if (!isSeekingRef.current) setCurrentTime(e.currentTarget.currentTime);
            }}
            onPlay={() => {
              setIsPlaying(true);
              setBuffering(false);
              if (!isSuppressed() && videoRef.current) {
                emitAction('play', videoRef.current.currentTime, playbackRate);
              }
            }}
            onPause={() => {
              setIsPlaying(false);
              if (!isSuppressed() && videoRef.current) {
                emitAction('pause', videoRef.current.currentTime);
              }
            }}
            onWaiting={() => setBuffering(true)}
            onPlaying={() => {
              setBuffering(false);
              setVideoError(null);
            }}
            onCanPlay={() => setBuffering(false)}
            onError={(e) => {
              setBuffering(false);
              const code = e.currentTarget.error?.code;
              if (code === 4) {
                setVideoError(
                  'Is file ka video/audio codec browser support nahi karta (jaise MKV/HEVC/AC3). Best format MP4 (H.264 + AAC) hai — ya abhi "Mirror Screen" se VLC/player live dikha do!'
                );
              } else if (code === 2) {
                setVideoError('Network error while streaming uploaded video. Check server connection and retry.');
              } else if (code === 3) {
                setVideoError('Browser decode error on this file. Try MP4 (H.264) or use Screen Mirroring.');
              } else {
                setVideoError('Could not play this uploaded video file. Try Screen Mirroring instead.');
              }
            }}
          >
            {media.subtitleUrl && (
              <track
                kind="subtitles"
                label="Subtitles"
                src={resolveMediaUrl(media.subtitleUrl)}
                default
              />
            )}
          </video>

          {videoError && (
            <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-[#090a12]/96 px-6 text-center">
              <AlertCircle className="h-9 w-9 text-amber-400 mb-3" />
              <h3 className="font-display text-lg font-semibold text-white">
                Video Format Not Supported in Browser
              </h3>
              <p className="mt-2 max-w-md text-xs sm:text-sm text-zinc-300 leading-relaxed">
                {videoError}
              </p>
              <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                <button type="button" onClick={screenMirror.onStartMirror} className="btn-primary !py-2 !px-4 text-xs">
                  <MonitorUp className="h-3.5 w-3.5" />
                  Mirror Screen Instead
                </button>
                <button type="button" onClick={onOpenMediaPanel} className="btn-secondary !py-2 !px-4 text-xs">
                  Choose Another File
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {/* Official YouTube IFrame API player */}
      {media.sourceType === 'youtube' && (
        <div className="relative h-full w-full">
          <div ref={ytContainerRef} className="yt-frame-wrap pointer-events-none" />
          {!ytError && (
            <button
              type="button"
              onClick={togglePlay}
              className="absolute inset-0 cursor-pointer bg-transparent"
              aria-label={isPlaying ? 'Pause video' : 'Play video'}
            />
          )}
          {ytError && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#090a12] px-6 text-center">
              <AlertCircle className="h-9 w-9 text-amber-400 mb-3" />
              <h3 className="font-display text-lg font-semibold text-white">Embedding Restricted</h3>
              <p className="mt-2 max-w-md text-xs sm:text-sm text-zinc-300">{ytError}</p>
              <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                <button type="button" onClick={screenMirror.onStartMirror} className="btn-primary !py-2 !px-4 text-xs">
                  <MonitorUp className="h-3.5 w-3.5" />
                  Mirror Screen
                </button>
                {media.youtubeId && (
                  <a
                    href={`https://www.youtube.com/watch?v=${media.youtubeId}`}
                    target="_blank"
                    rel="noreferrer"
                    className="btn-secondary !py-2 !px-4 text-xs"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Open on YouTube
                  </a>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Buffering indicator */}
      {buffering && !ytError && !videoError && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/30">
          <div className="flex items-center gap-2 rounded-full bg-black/75 px-3.5 py-1.5 text-xs text-zinc-200 backdrop-blur border border-white/10">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-violet-400" />
            Buffering…
          </div>
        </div>
      )}

      {/* Slim Top Now Watching Pill */}
      <div
        className={`pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between gap-2 px-3 py-2 bg-gradient-to-b from-black/70 via-black/20 to-transparent transition-opacity duration-200 ${
          showControls || !isPlaying ? 'opacity-100' : 'opacity-0'
        }`}
      >
        <div className="inline-flex min-w-0 items-center gap-1.5 rounded-full bg-black/55 px-2.5 py-0.5 backdrop-blur border border-white/10">
          <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${isPlaying ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'}`} />
          <span className="truncate text-[10px] font-medium text-zinc-100">
            {media.mediaName || (media.sourceType === 'youtube' ? `YouTube • ${media.youtubeId}` : 'Loaded Media')}
          </span>
        </div>

        <button
          type="button"
          onClick={() => emitAction('sync_request')}
          className="pointer-events-auto inline-flex items-center gap-1 rounded-full bg-black/55 px-2 py-0.5 text-[10px] font-mono text-zinc-300 hover:text-white border border-white/10 backdrop-blur transition-colors"
          title="Force re-sync with partner"
        >
          <RefreshCw className="h-2.5 w-2.5 text-sky-400" />
          Sync {Math.abs(driftMs) < 1500 ? `${Math.abs(driftMs)}ms` : '↻'}
        </button>
      </div>

      {/* Slim Bottom Synchronized Control Bar */}
      <div
        className={`absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/88 via-black/50 to-transparent px-3 sm:px-4 pb-2 pt-6 transition-opacity duration-200 ${
          showControls || !isPlaying ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
        <div className="mb-1.5 flex items-center gap-2.5">
          <span className="w-10 text-[10px] font-mono text-zinc-300 tabular-nums">
            {formatTimecode(currentTime)}
          </span>
          <input
            type="range"
            min={0}
            max={Math.max(1, duration)}
            step={0.1}
            value={Math.min(currentTime, Math.max(1, duration))}
            onPointerDown={() => {
              isSeekingRef.current = true;
            }}
            onChange={(e) => setCurrentTime(Number(e.target.value))}
            onPointerUp={(e) => {
              isSeekingRef.current = false;
              handleSeek(Number(e.currentTarget.value));
            }}
            onKeyUp={(e) => handleSeek(Number((e.currentTarget as HTMLInputElement).value))}
            aria-label="Video playback progress"
            className="cinema-slider flex-1"
          />
          <span className="w-10 text-right text-[10px] font-mono text-zinc-400 tabular-nums">
            {formatTimecode(duration)}
          </span>
        </div>

        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={togglePlay}
              className="flex h-7 w-7 sm:h-8 sm:w-8 items-center justify-center rounded-full bg-white text-black hover:scale-105 transition-transform"
              aria-label={isPlaying ? 'Pause' : 'Play'}
            >
              {isPlaying ? <Pause className="h-3.5 w-3.5 fill-current" /> : <Play className="h-3.5 w-3.5 fill-current ml-0.5" />}
            </button>
            <button
              type="button"
              onClick={toggleMute}
              className="flex h-7 w-7 items-center justify-center rounded-full text-zinc-200 hover:bg-white/10"
              aria-label={muted ? 'Unmute' : 'Mute'}
            >
              {muted || volume === 0 ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.02}
              value={muted ? 0 : volume}
              onChange={(e) => handleVolumeChange(Number(e.target.value))}
              aria-label="Volume"
              className="cinema-slider hidden sm:block w-16"
            />
          </div>

          <div className="flex items-center gap-1 sm:gap-1.5">
            <select
              value={playbackRate}
              onChange={(e) => handleSpeedChange(Number(e.target.value))}
              className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-mono text-zinc-100 border border-white/10 focus:outline-none cursor-pointer"
              title="Synchronized playback speed"
            >
              {SPEED_OPTIONS.map((r) => (
                <option key={r} value={r} className="bg-[#0e0f17] text-white">
                  {r}x
                </option>
              ))}
            </select>

            {media.sourceType === 'upload' && media.subtitleUrl && (
              <button
                type="button"
                onClick={() => setCaptionsOn((v) => !v)}
                className={`flex h-7 w-7 items-center justify-center rounded-full transition-colors ${
                  captionsOn ? 'bg-violet-500/30 text-violet-200' : 'text-zinc-400 hover:bg-white/10'
                }`}
                title={captionsOn ? 'Subtitles ON' : 'Subtitles OFF'}
              >
                <Captions className="h-3.5 w-3.5" />
              </button>
            )}

            {media.sourceType === 'upload' && typeof document !== 'undefined' && document.pictureInPictureEnabled && (
              <button
                type="button"
                onClick={togglePiP}
                className="hidden sm:flex h-7 w-7 items-center justify-center rounded-full text-zinc-200 hover:bg-white/10"
                title="Picture in Picture"
              >
                <PictureInPicture2 className="h-3.5 w-3.5" />
              </button>
            )}

            <button
              type="button"
              onClick={toggleFullscreen}
              className="flex h-7 w-7 items-center justify-center rounded-full text-zinc-200 hover:bg-white/10"
              title={isFullscreen ? 'Exit fullscreen (F)' : 'Fullscreen (F)'}
            >
              {isFullscreen ? <Minimize className="h-3.5 w-3.5" /> : <Maximize className="h-3.5 w-3.5" />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export const SyncMoviePlayer = React.memo(SyncMoviePlayerInner);
