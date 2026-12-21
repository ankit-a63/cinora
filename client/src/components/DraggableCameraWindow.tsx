import React, { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Move, VideoOff, Wifi } from 'lucide-react';
import type { ConnectionQuality } from '@shared/index';
import { AvatarBadge } from './AvatarBadge';

interface DraggableCameraWindowProps {
  stream: MediaStream | null;
  displayName: string;
  avatarId: string;
  isLocal?: boolean;
  cameraOn: boolean;
  micOn: boolean;
  online?: boolean;
  quality?: ConnectionQuality;
  rttMs?: number | null;
  initialPosition?: { x: number; y: number };
  initialWidth?: number;
  floating?: boolean;
}

const QUALITY_COLOR: Record<ConnectionQuality, string> = {
  good: 'text-emerald-400',
  fair: 'text-amber-400',
  poor: 'text-orange-400',
  connecting: 'text-sky-400',
  disconnected: 'text-zinc-500',
};

export const DraggableCameraWindow: React.FC<DraggableCameraWindowProps> = ({
  stream,
  displayName,
  avatarId,
  isLocal = false,
  cameraOn,
  micOn,
  online = true,
  quality = 'disconnected',
  rttMs = null,
  initialPosition = { x: 16, y: 72 },
  initialWidth = 148,
  floating = true,
}) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [pos, setPos] = useState(initialPosition);
  const [width, setWidth] = useState(initialWidth);
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);
  const resizeRef = useRef<{ startX: number; origW: number } | null>(null);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    if (el.srcObject !== stream) {
      el.srcObject = stream;
    }
    if (stream) {
      el.play().catch(() => {});
    }
  }, [stream, cameraOn]);

  // Clamp position inside viewport on resize
  useEffect(() => {
    if (!floating) return;
    const clamp = () => {
      setPos((prev) => ({
        x: Math.max(8, Math.min(prev.x, window.innerWidth - width - 10)),
        y: Math.max(52, Math.min(prev.y, window.innerHeight - Math.round(width * 0.625) - 64)),
      }));
    };
    clamp();
    window.addEventListener('resize', clamp);
    return () => window.removeEventListener('resize', clamp);
  }, [floating, width]);

  const handleDragStart = (e: React.PointerEvent) => {
    if (!floating) return;
    if ((e.target as HTMLElement).closest('button, [data-resize]')) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragRef.current = { startX: e.clientX, startY: e.clientY, origX: pos.x, origY: pos.y };
  };

  const handleDragMove = (e: React.PointerEvent) => {
    if (resizeRef.current) {
      const dx = e.clientX - resizeRef.current.startX;
      setWidth(Math.max(108, Math.min(280, resizeRef.current.origW + dx)));
      return;
    }
    if (!dragRef.current) return;
    const nextX = dragRef.current.origX + (e.clientX - dragRef.current.startX);
    const nextY = dragRef.current.origY + (e.clientY - dragRef.current.startY);
    setPos({
      x: Math.max(8, Math.min(nextX, window.innerWidth - width - 10)),
      y: Math.max(52, Math.min(nextY, window.innerHeight - Math.round(width * 0.625) - 16)),
    });
  };

  const handleDragEnd = () => {
    dragRef.current = null;
    resizeRef.current = null;
  };

  const handleResizeStart = (e: React.PointerEvent) => {
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    resizeRef.current = { startX: e.clientX, origW: width };
  };

  const hasLiveVideo =
    cameraOn && Boolean(stream?.getVideoTracks().some((t) => t.readyState === 'live' && t.enabled));

  return (
    <div
      onPointerDown={handleDragStart}
      onPointerMove={handleDragMove}
      onPointerUp={handleDragEnd}
      onPointerCancel={handleDragEnd}
      className={`group relative overflow-hidden rounded-xl border border-white/15 bg-[#0b0c14]/92 backdrop-blur-md shadow-xl select-none touch-none ${
        floating ? 'fixed z-30 cursor-grab active:cursor-grabbing' : 'w-full'
      }`}
      style={
        floating
          ? {
              left: `${pos.x}px`,
              top: `${pos.y}px`,
              width: `${width}px`,
              aspectRatio: '16 / 10',
            }
          : { aspectRatio: '16 / 10' }
      }
    >
      {/* Real WebRTC HD video feed (remote voice plays via dedicated always-on <audio> element) */}
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted
        onLoadedMetadata={(e) => e.currentTarget.play().catch(() => {})}
        className={`h-full w-full object-cover transition-opacity duration-300 ${
          isLocal ? '-scale-x-100' : ''
        } ${hasLiveVideo ? 'opacity-100' : 'opacity-0'}`}
      />

      {/* Compact avatar fallback when camera is off */}
      {!hasLiveVideo && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-gradient-to-br from-[#141423] via-[#0e0f1a] to-[#0a0b12]">
          <AvatarBadge avatarId={avatarId} name={displayName} size="sm" online={online} showDot />
          <span className="mt-1 inline-flex items-center gap-0.5 text-[9px] font-medium text-zinc-400">
            <VideoOff className="h-2.5 w-2.5" />
            {online ? 'Off' : 'Wait'}
          </span>
        </div>
      )}

      {/* Slim top overlay */}
      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between px-1.5 py-1 bg-gradient-to-b from-black/60 to-transparent">
        <span className="inline-flex items-center gap-1 rounded-full bg-black/55 px-1.5 py-0.5 text-[9px] font-medium text-zinc-100 backdrop-blur">
          {isLocal ? 'You' : 'Partner'}
          {floating && <Move className="h-2 w-2 text-zinc-400 opacity-0 group-hover:opacity-100 transition-opacity" />}
        </span>
        {!isLocal && (
          <span
            className={`inline-flex items-center gap-0.5 rounded-full bg-black/55 px-1 py-0.5 text-[8px] font-mono backdrop-blur ${QUALITY_COLOR[quality]}`}
            title={rttMs !== null ? `WebRTC RTT: ${rttMs} ms` : `Status: ${quality}`}
          >
            <Wifi className="h-2 w-2" />
            {rttMs !== null ? `${rttMs}` : ''}
          </span>
        )}
      </div>

      {/* Slim bottom participant label & mic badge */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between gap-1 px-1.5 py-1 bg-gradient-to-t from-black/75 via-black/25 to-transparent">
        <span className="truncate text-[9px] font-medium text-white drop-shadow">
          {displayName}
        </span>
        <span
          className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full ${
            micOn ? 'bg-white/15 text-emerald-300' : 'bg-rose-500/85 text-white'
          }`}
          aria-label={micOn ? 'Microphone on' : 'Microphone muted'}
        >
          {micOn ? <Mic className="h-2.5 w-2.5" /> : <MicOff className="h-2.5 w-2.5" />}
        </span>
      </div>

      {/* Desktop resize handle */}
      {floating && (
        <div
          data-resize="true"
          onPointerDown={handleResizeStart}
          onPointerMove={handleDragMove}
          onPointerUp={handleDragEnd}
          title="Drag to resize camera"
          className="absolute bottom-0 right-0 h-4 w-4 cursor-nwse-resize opacity-0 group-hover:opacity-100 transition-opacity"
        >
          <svg viewBox="0 0 16 16" className="h-full w-full text-white/70 p-0.5">
            <path d="M14 6L6 14M14 10L10 14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        </div>
      )}
    </div>
  );
};
