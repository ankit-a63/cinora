import React from 'react';
import { getAvatarMeta } from '@shared/index';

interface AvatarBadgeProps {
  avatarId: string;
  name?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  online?: boolean;
  showDot?: boolean;
  className?: string;
}

const SIZE_MAP = {
  xs: 'h-6 w-6 text-[10px]',
  sm: 'h-8 w-8 text-xs',
  md: 'h-10 w-10 text-sm',
  lg: 'h-14 w-14 text-lg',
  xl: 'h-20 w-20 text-2xl',
};

export const AvatarBadge: React.FC<AvatarBadgeProps> = ({
  avatarId,
  name,
  size = 'md',
  online,
  showDot = false,
  className = '',
}) => {
  const avatar = getAvatarMeta(avatarId);
  const displayChar = name?.trim() ? name.trim()[0].toUpperCase() : avatar.initials;

  return (
    <div className={`relative inline-flex shrink-0 ${className}`}>
      <div
        className={`${SIZE_MAP[size]} rounded-full bg-gradient-to-br ${avatar.gradient} flex items-center justify-center font-display font-semibold text-white ring-1 ring-white/20 shadow-lg select-none`}
        title={name || avatar.label}
      >
        {displayChar}
      </div>
      {showDot && (
        <span
          className={`absolute -bottom-0.5 -right-0.5 block rounded-full border-2 border-[#0c0d14] ${
            size === 'xs' || size === 'sm' ? 'h-2.5 w-2.5' : 'h-3.5 w-3.5'
          } ${online ? 'bg-emerald-400' : 'bg-zinc-500'}`}
        />
      )}
    </div>
  );
};
