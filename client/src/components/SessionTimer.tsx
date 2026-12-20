import React, { useEffect, useState } from 'react';
import { formatTimecode } from '@shared/index';

/**
 * Isolated session timer component so ticking every second NEVER re-renders the movie player,
 * 3D scene, WebRTC windows, or chat drawer!
 */
export const SessionTimer: React.FC<{ startIso: string | undefined }> = React.memo(({ startIso }) => {
  const [elapsedSec, setElapsedSec] = useState(0);

  useEffect(() => {
    if (!startIso) return;
    const startMs = new Date(startIso).getTime();
    const tick = () => setElapsedSec(Math.max(0, Math.floor((Date.now() - startMs) / 1000)));
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [startIso]);

  return <span>{formatTimecode(elapsedSec)}</span>;
});
