import React, { useRef } from 'react';
import { Download, Sparkles } from 'lucide-react';
import { getThemeMeta, type CinemaThemeId } from '@shared/index';

interface CinemaTicketProps {
  roomCode: string;
  title: string;
  themeId: CinemaThemeId;
  hostName?: string;
  guestName?: string;
  dateLabel?: string;
  compact?: boolean;
}

export const CinemaTicket: React.FC<CinemaTicketProps> = ({
  roomCode,
  title,
  themeId,
  hostName = 'Host',
  guestName = 'Awaiting Guest',
  dateLabel,
  compact = false,
}) => {
  const theme = getThemeMeta(themeId);
  const ticketDate =
    dateLabel ||
    new Date().toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  const downloadingRef = useRef(false);

  const handleDownloadTicket = () => {
    if (downloadingRef.current) return;
    downloadingRef.current = true;
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 1000;
      canvas.height = 420;
      const ctx = canvas.getContext('2d')!;

      // Background
      const bg = ctx.createLinearGradient(0, 0, 1000, 420);
      bg.addColorStop(0, '#0d0d16');
      bg.addColorStop(0.55, '#131224');
      bg.addColorStop(1, '#090b16');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, 1000, 420);

      // Accent glow
      const glow = ctx.createRadialGradient(220, 120, 10, 220, 120, 380);
      glow.addColorStop(0, theme.accentHex + '44');
      glow.addColorStop(1, 'transparent');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, 1000, 420);

      // Outer border
      ctx.strokeStyle = 'rgba(255,255,255,0.16)';
      ctx.lineWidth = 3;
      ctx.strokeRect(20, 20, 960, 380);

      // Perforation divider
      ctx.save();
      ctx.setLineDash([10, 10]);
      ctx.strokeStyle = 'rgba(255,255,255,0.22)';
      ctx.beginPath();
      ctx.moveTo(710, 20);
      ctx.lineTo(710, 400);
      ctx.stroke();
      ctx.restore();

      // Left section
      ctx.fillStyle = theme.accentHex;
      ctx.font = '600 18px "JetBrains Mono", monospace';
      ctx.fillText('CINORA  •  ADMIT TWO', 64, 82);

      ctx.fillStyle = '#ffffff';
      ctx.font = '700 44px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.fillText(title.slice(0, 24), 64, 152);

      ctx.fillStyle = 'rgba(212,212,216,0.75)';
      ctx.font = '500 22px "Inter", system-ui, sans-serif';
      ctx.fillText(`${theme.name}  •  ${ticketDate}`, 64, 198);

      ctx.fillStyle = 'rgba(161,161,170,0.9)';
      ctx.font = '500 15px "JetBrains Mono", monospace';
      ctx.fillText('SEAT A1', 64, 286);
      ctx.fillText('SEAT A2', 310, 286);

      ctx.fillStyle = '#f4f4f5';
      ctx.font = '600 24px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.fillText(hostName.slice(0, 16), 64, 322);
      ctx.fillText(guestName.slice(0, 16), 310, 322);

      // Right stub
      ctx.fillStyle = 'rgba(161,161,170,0.9)';
      ctx.font = '500 15px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText('ROOM CODE', 845, 130);

      ctx.fillStyle = '#ffffff';
      ctx.font = '700 48px "JetBrains Mono", monospace';
      ctx.fillText(roomCode, 845, 195);

      ctx.fillStyle = theme.accentHex;
      ctx.font = '600 15px "JetBrains Mono", monospace';
      ctx.fillText('PRIVATE SCREENING', 845, 250);

      // Simple barcode graphic
      ctx.fillStyle = 'rgba(255,255,255,0.65)';
      for (let i = 0; i < 28; i++) {
        const w = (i * 7 + roomCode.charCodeAt(i % roomCode.length)) % 3 === 0 ? 4 : 2;
        ctx.fillRect(765 + i * 5.8, 290, w, 52);
      }

      const link = document.createElement('a');
      link.download = `CINORA-Ticket-${roomCode}.png`;
      link.href = canvas.toDataURL('image/png');
      link.click();
    } finally {
      downloadingRef.current = false;
    }
  };

  return (
    <div className="relative overflow-hidden rounded-2xl border border-white/15 bg-gradient-to-br from-[#12121f] via-[#0e0f19] to-[#0a0c15] shadow-glass">
      <div
        className="pointer-events-none absolute -top-20 -left-20 h-48 w-48 rounded-full blur-[70px] opacity-40"
        style={{ backgroundColor: theme.accentHex }}
      />
      <div className={`relative flex flex-col sm:flex-row ${compact ? '' : 'min-h-[150px]'}`}>
        {/* Main stub */}
        <div className={`flex-1 ${compact ? 'p-4' : 'p-6'} flex flex-col justify-between`}>
          <div>
            <div className="flex items-center gap-2 text-[10px] font-mono uppercase tracking-[0.22em] text-violet-300">
              <Sparkles className="h-3 w-3" />
              Admit Two • {theme.name}
            </div>
            <h3 className={`mt-2 font-display font-bold text-white truncate ${compact ? 'text-lg' : 'text-2xl'}`}>
              {title}
            </h3>
            <p className="mt-1 text-xs text-zinc-400">{ticketDate}</p>
          </div>

          <div className="mt-5 grid grid-cols-2 gap-4 text-xs">
            <div>
              <span className="block font-mono text-[10px] uppercase tracking-wider text-zinc-500">
                Seat A1
              </span>
              <span className="mt-0.5 block font-medium text-zinc-100 truncate">{hostName}</span>
            </div>
            <div>
              <span className="block font-mono text-[10px] uppercase tracking-wider text-zinc-500">
                Seat A2
              </span>
              <span className="mt-0.5 block font-medium text-zinc-300 truncate">{guestName}</span>
            </div>
          </div>
        </div>

        {/* Perforation */}
        <div className="relative flex sm:flex-col items-center justify-center">
          <div className="h-px w-full sm:h-full sm:w-px border-t sm:border-t-0 sm:border-l border-dashed border-white/15" />
          <span className="absolute -left-2.5 sm:left-auto sm:-top-2.5 h-5 w-5 rounded-full bg-[#07070b] border border-white/10" />
          <span className="absolute -right-2.5 sm:right-auto sm:-bottom-2.5 h-5 w-5 rounded-full bg-[#07070b] border border-white/10" />
        </div>

        {/* Code stub */}
        <div
          className={`${
            compact ? 'p-4 sm:w-36' : 'p-6 sm:w-44'
          } flex flex-row sm:flex-col items-center justify-between sm:justify-center gap-2 bg-white/[0.02]`}
        >
          <div className="text-left sm:text-center">
            <span className="block font-mono text-[10px] uppercase tracking-widest text-zinc-500">
              Room Code
            </span>
            <span className="mt-1 block font-mono text-2xl font-bold tracking-[0.14em] text-white">
              {roomCode}
            </span>
          </div>
          <button
            type="button"
            onClick={handleDownloadTicket}
            className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-3 py-1.5 text-[11px] font-medium text-zinc-200 hover:bg-white/10 transition-colors"
          >
            <Download className="h-3 w-3" />
            Save PNG
          </button>
        </div>
      </div>
    </div>
  );
};
