import React, { useEffect, useState } from 'react';
import { TeamCrestBadge } from './TeamCrestBadge';

export interface PlayerAvatarProps {
  playerName: string;
  playerTeam?: string;
  photoUrl?: string | null;
  crestUrl?: string | null;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_CLASSES: Record<'sm' | 'md' | 'lg', { box: string; text: string; crest: string }> = {
  sm: { box: 'w-11 h-11 rounded-2xl', text: 'text-xs', crest: 'w-[18px] h-[18px] -bottom-1 -right-1' },
  md: { box: 'w-14 h-14 rounded-2xl', text: 'text-sm', crest: 'w-5 h-5 -bottom-1 -right-1' },
  lg: { box: 'w-20 h-20 rounded-3xl', text: 'text-lg', crest: 'w-7 h-7 -bottom-1 -right-1' },
};

function computeInitials(name: string): string {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'PL';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ''}${parts[parts.length - 1][0] || ''}`.toUpperCase();
}

export const PlayerAvatar: React.FC<PlayerAvatarProps> = ({
  playerName,
  playerTeam,
  photoUrl,
  crestUrl,
  size = 'md',
  className = '',
}) => {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [photoUrl]);

  const cleanPhoto =
    typeof photoUrl === 'string' && /^https?:\/\//i.test(photoUrl.trim()) ? photoUrl.trim() : null;
  const showRealPhoto = Boolean(cleanPhoto && !imgFailed);
  const dims = SIZE_CLASSES[size];
  const initials = computeInitials(playerName);

  return (
    <div className={`relative shrink-0 ${dims.box.split(' ').slice(0, 2).join(' ')} ${className}`}>
      <div
        className={`${dims.box} overflow-hidden flex items-center justify-center relative select-none`}
        style={{
          background: showRealPhoto ? 'var(--surface-inset)' : 'var(--accent-soft)',
          border: '1px solid var(--border-subtle, rgba(148, 163, 184, 0.22))',
        }}
      >
        {showRealPhoto ? (
          <img
            src={cleanPhoto!}
            alt={`${playerName} portrait`}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-cover object-top"
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center relative">
            <svg
              viewBox="0 0 64 64"
              aria-hidden="true"
              className="absolute inset-0 w-full h-full opacity-25 text-[var(--accent)]"
            >
              <circle cx="32" cy="22" r="10" fill="currentColor" />
              <path
                d="M14 56c0-10.5 8-17 18-17s18 6.5 18 17"
                fill="currentColor"
              />
            </svg>
            <span
              className={`relative z-10 font-display font-extrabold tracking-tight text-[var(--accent)] ${dims.text}`}
            >
              {initials}
            </span>
          </div>
        )}
      </div>

      {playerTeam && (
        <div
          className={`absolute ${dims.crest} rounded-full overflow-hidden shadow-xs flex items-center justify-center p-[1px]`}
          style={{ background: 'var(--card-bg)' }}
        >
          <div className="w-full h-full flex items-center justify-center scale-[0.54] origin-center">
            <TeamCrestBadge teamName={playerTeam} crestUrl={crestUrl} size="sm" />
          </div>
        </div>
      )}
    </div>
  );
};
