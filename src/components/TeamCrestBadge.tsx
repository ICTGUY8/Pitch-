import React, { useEffect, useState } from 'react';
import { teamInitials } from '../utils/formatting';

interface TeamCrestBadgeProps {
  teamName: string;
  crestUrl?: string | null;
  size?: 'sm' | 'md' | 'lg';
}

export const TeamCrestBadge: React.FC<TeamCrestBadgeProps> = ({
  teamName,
  crestUrl,
  size = 'md',
}) => {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [crestUrl]);

  const safeUrl =
    typeof crestUrl === 'string' && crestUrl.startsWith('https://') && !imgFailed
      ? crestUrl
      : null;

  const badgeDims =
    size === 'sm' ? 'w-9 h-9 p-1' : size === 'lg' ? 'w-14 h-14 p-1.5' : 'w-11 h-11 p-1.5';

  if (safeUrl) {
    return (
      <div
        className={`relative ${badgeDims} shrink-0 rounded-full bg-white/95 shadow-xs flex items-center justify-center overflow-hidden select-none`}
        title={teamName}
      >
        <img
          src={safeUrl}
          alt={`${teamName} crest`}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="w-full h-full object-contain"
        />
      </div>
    );
  }

  // Honest flat typographic monogram when no verified official club crest is available yet
  // (No procedurally generated shield colors or stripes.)
  const initials = teamInitials(teamName);
  const textClass =
    size === 'sm' ? 'text-[10px]' : size === 'lg' ? 'text-[14px]' : 'text-[11px]';

  return (
    <div
      className={`relative ${badgeDims} shrink-0 rounded-full flex items-center justify-center select-none`}
      style={{
        background: 'var(--surface-inset, rgba(148, 163, 184, 0.14))',
        border: '1px solid var(--border-subtle, rgba(148, 163, 184, 0.28))',
      }}
      title={teamName}
      aria-label={`${teamName} monogram`}
    >
      <span
        className={`font-display font-bold tracking-tight leading-none text-[var(--text-secondary)] ${textClass}`}
      >
        {initials}
      </span>
    </div>
  );
};
