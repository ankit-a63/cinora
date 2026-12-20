import React, { useEffect, useRef, useState } from 'react';
import { usePreferences } from '../contexts/PreferencesContext';

/**
 * GPU-accelerated custom cursor using direct DOM transforms (zero React re-renders on mousemove!).
 */
export const CustomCursor: React.FC = () => {
  const { prefs } = usePreferences();
  const dotRef = useRef<HTMLDivElement>(null);
  const ringRef = useRef<HTMLDivElement>(null);
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    const canHover = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
    setEnabled(canHover && prefs.customCursor && !prefs.reducedMotion);
  }, [prefs.customCursor, prefs.reducedMotion]);

  useEffect(() => {
    if (!enabled) return;

    let rafId = 0;
    let mx = -100;
    let my = -100;
    let hidden = true;
    let hovered = false;

    const flush = () => {
      rafId = 0;
      const dot = dotRef.current;
      const ring = ringRef.current;
      if (!dot || !ring) return;
      const op = hidden ? '0' : '1';
      dot.style.opacity = op;
      ring.style.opacity = op;
      if (!hidden) {
        dot.style.transform = `translate3d(${mx - 3.5}px, ${my - 3.5}px, 0)`;
        const size = hovered ? 40 : 26;
        ring.style.width = `${size}px`;
        ring.style.height = `${size}px`;
        ring.style.transform = `translate3d(${mx - size / 2}px, ${my - size / 2}px, 0)`;
        ring.style.borderColor = hovered ? 'rgba(56, 189, 248, 0.72)' : 'rgba(167, 139, 250, 0.48)';
        ring.style.backgroundColor = hovered ? 'rgba(124, 58, 237, 0.1)' : 'transparent';
      }
    };

    const handleMove = (e: MouseEvent) => {
      mx = e.clientX;
      my = e.clientY;
      const target = e.target as HTMLElement | null;
      hidden = Boolean(target?.closest('iframe, video, input, textarea, select'));
      hovered = Boolean(target?.closest('a, button, [role="button"], label'));
      if (!rafId) rafId = requestAnimationFrame(flush);
    };

    const handleLeave = () => {
      hidden = true;
      if (!rafId) rafId = requestAnimationFrame(flush);
    };

    window.addEventListener('mousemove', handleMove, { passive: true });
    document.addEventListener('mouseleave', handleLeave);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      window.removeEventListener('mousemove', handleMove);
      document.removeEventListener('mouseleave', handleLeave);
    };
  }, [enabled]);

  if (!enabled) return null;

  return (
    <div className="custom-cursor-layer pointer-events-none fixed inset-0 z-[90]" aria-hidden="true">
      <div
        ref={dotRef}
        className="fixed top-0 left-0 h-[7px] w-[7px] rounded-full bg-violet-300 mix-blend-screen will-change-transform"
        style={{ opacity: 0, transition: 'opacity 120ms ease' }}
      />
      <div
        ref={ringRef}
        className="fixed top-0 left-0 h-[26px] w-[26px] rounded-full border border-violet-400/50 will-change-transform"
        style={{
          opacity: 0,
          transition: 'opacity 120ms ease, width 150ms ease, height 150ms ease, border-color 150ms ease, background-color 150ms ease',
        }}
      />
    </div>
  );
};
