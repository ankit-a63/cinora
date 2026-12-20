import React, { useEffect } from 'react';
import confetti from 'canvas-confetti';
import type { ReactionEvent } from '@shared/index';
import { usePreferences } from '../contexts/PreferencesContext';

interface FloatingReactionsProps {
  reactions: ReactionEvent[];
}

export const FloatingReactions: React.FC<FloatingReactionsProps> = ({ reactions }) => {
  const { prefs } = usePreferences();

  useEffect(() => {
    const latest = reactions[reactions.length - 1];
    if (!latest || prefs.reducedMotion) return;

    if (latest.effect === 'confetti') {
      confetti({
        particleCount: 55,
        spread: 68,
        origin: { y: 0.72 },
        colors: ['#8b5cf6', '#38bdf8', '#f472b6', '#fde68a'],
        disableForReducedMotion: true,
      });
    } else if (latest.effect === 'popcorn') {
      confetti({
        particleCount: 28,
        spread: 52,
        startVelocity: 40,
        gravity: 1.15,
        origin: { x: 0.5, y: 0.85 },
        shapes: ['circle'],
        colors: ['#fef3c7', '#fde68a', '#fcd34d', '#f59e0b'],
        scalar: 1.35,
        disableForReducedMotion: true,
      });
    }
  }, [reactions, prefs.reducedMotion]);

  if (reactions.length === 0) return null;

  return (
    <div
      className="pointer-events-none fixed inset-0 z-40 overflow-hidden"
      aria-live="polite"
      aria-label="Live reactions"
    >
      {reactions.map((r, index) => {
        // Deterministic horizontal slot per reaction ID
        const hash = r.id.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
        const leftPct = 15 + (hash % 70);
        const driftX = (hash % 40) - 20;
        const driftEnd = ((hash * 3) % 64) - 32;

        return (
          <div
            key={r.id}
            className="reaction-float absolute bottom-24 flex flex-col items-center select-none"
            style={{
              left: `${leftPct}%`,
              ['--drift-x' as any]: `${driftX}px`,
              ['--drift-x-end' as any]: `${driftEnd}px`,
              zIndex: 40 + (index % 10),
            }}
          >
            <span className={r.effect === 'popcorn' ? 'text-4xl drop-shadow-lg' : 'text-3xl drop-shadow-lg'}>
              {r.emoji}
            </span>
            <span className="mt-1 rounded-full bg-black/55 backdrop-blur px-2 py-0.5 text-[10px] font-medium text-zinc-200 border border-white/10">
              {r.displayName}
            </span>
          </div>
        );
      })}
    </div>
  );
};
