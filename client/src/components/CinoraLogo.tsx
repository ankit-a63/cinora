import React from 'react';

interface CinoraLogoProps {
  size?: 'sm' | 'md' | 'lg';
  showWordmark?: boolean;
  className?: string;
}

const ICON_SIZE = {
  sm: 'h-7 w-7',
  md: 'h-9 w-9',
  lg: 'h-12 w-12',
};

const TEXT_SIZE = {
  sm: 'text-base',
  md: 'text-lg',
  lg: 'text-2xl',
};

/**
 * Custom CINORA geometric monogram:
 * A stylized dual-aperture "C" frame symbolizing two viewers synced around one glowing play prism.
 */
export const CinoraLogo: React.FC<CinoraLogoProps> = ({
  size = 'md',
  showWordmark = true,
  className = '',
}) => {
  return (
    <span className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      <svg
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={`${ICON_SIZE[size]} shrink-0 drop-shadow-[0_6px_18px_rgba(124,58,237,0.45)]`}
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="cinora-bg" x1="4" y1="4" x2="60" y2="60" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#141124" />
            <stop offset="55%" stopColor="#1b1335" />
            <stop offset="100%" stopColor="#0d1729" />
          </linearGradient>
          <linearGradient id="cinora-arc" x1="10" y1="10" x2="54" y2="54" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#c4b5fd" />
            <stop offset="45%" stopColor="#7c3aed" />
            <stop offset="100%" stopColor="#38bdf8" />
          </linearGradient>
          <linearGradient id="cinora-play" x1="26" y1="20" x2="46" y2="44" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="100%" stopColor="#bfdbfe" />
          </linearGradient>
        </defs>

        {/* Rounded cinema lens container */}
        <rect x="2" y="2" width="60" height="60" rx="18" fill="url(#cinora-bg)" />
        <rect x="2.75" y="2.75" width="58.5" height="58.5" rx="17.25" stroke="url(#cinora-arc)" strokeWidth="1.5" strokeOpacity="0.65" />

        {/* Outer C-aperture arc */}
        <path
          d="M44.5 19.5A17.5 17.5 0 1 0 44.5 44.5"
          stroke="url(#cinora-arc)"
          strokeWidth="4.6"
          strokeLinecap="round"
        />

        {/* Inner sync dot (partner glow) */}
        <circle cx="46.5" cy="32" r="2.8" fill="#38bdf8" />

        {/* Sleek play prism */}
        <path
          d="M27.5 23.2L41.5 32L27.5 40.8V23.2Z"
          fill="url(#cinora-play)"
        />
      </svg>

      {showWordmark && (
        <span className={`font-display ${TEXT_SIZE[size]} font-bold tracking-[0.06em] text-white uppercase leading-none`}>
          CIN<span className="bg-gradient-to-r from-violet-300 to-sky-300 bg-clip-text text-transparent">ORA</span>
        </span>
      )}
    </span>
  );
};
