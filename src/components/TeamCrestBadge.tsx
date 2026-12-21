import React, { useEffect, useState } from 'react';
import { teamInitials } from '../utils/formatting';

interface TeamCrestBadgeProps {
  teamName: string;
  crestUrl?: string | null;
  size?: 'sm' | 'md' | 'lg';
}

interface ClubPalette {
  primary: string;
  secondary: string;
  trim: string;
}

// Strictly non-green athletic kit palettes
const CLUB_PALETTES: ClubPalette[] = [
  { primary: '#1d4ed8', secondary: '#0f2966', trim: '#dbeafe' }, // Royal Blue
  { primary: '#be123c', secondary: '#700826', trim: '#ffe4e6' }, // Crimson Claret
  { primary: '#1e293b', secondary: '#090d16', trim: '#f8fafc' }, // Obsidian Slate
  { primary: '#b45309', secondary: '#5c2804', trim: '#fef3c7' }, // Burnished Amber
  { primary: '#6d28d9', secondary: '#361273', trim: '#ede9fe' }, // Deep Violet
  { primary: '#0e7490', secondary: '#073c4d', trim: '#cffafe' }, // Aegean Teal
  { primary: '#9f1239', secondary: '#1e293b', trim: '#f1f5f9' }, // Burgundy & Navy
  { primary: '#3730a3', secondary: '#1b1654', trim: '#e0e7ff' }, // Indigo Night
];

function hashClub(name: string): number {
  let h = 2166136261;
  for (let i = 0; i < name.length; i++) {
    h ^= name.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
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

  if (safeUrl) {
    const badgeDims = size === 'sm' ? 'w-9 h-9 p-1' : size === 'lg' ? 'w-14 h-14 p-1.5' : 'w-11 h-11 p-1.5';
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

  const hash = hashClub(teamName.toLowerCase());
  const palette = CLUB_PALETTES[hash % CLUB_PALETTES.length];
  const pattern = (hash >> 3) % 4;
  const initials = teamInitials(teamName);
  const clipId = `shield_${hash}_${size}`;

  const pxSize = size === 'sm' ? 'w-9 h-10' : size === 'lg' ? 'w-14 h-15' : 'w-11 h-12';
  const textClass =
    size === 'sm'
      ? 'text-[9.5px]'
      : size === 'lg'
        ? 'text-[13px]'
        : 'text-[11px]';

  return (
    <div
      className={`relative ${pxSize} shrink-0 flex items-center justify-center select-none drop-shadow-xs`}
      title={teamName}
    >
      <svg viewBox="0 0 40 44" fill="none" className="w-full h-full" aria-hidden="true">
        <defs>
          <clipPath id={clipId}>
            <path d="M20 2.5L36 8.2V21.5C36 30.8 29.3 37.9 20 41.2C10.7 37.9 4 30.8 4 21.5V8.2L20 2.5Z" />
          </clipPath>
        </defs>

        <g clipPath={`url(#${clipId})`}>
          <rect x="0" y="0" width="40" height="44" fill={palette.secondary} />

          {pattern === 0 && (
            <polygon points="-4,34 34,-4 46,8 8,46" fill={palette.primary} />
          )}
          {pattern === 1 && (
            <>
              <rect x="7" y="0" width="6.5" height="44" fill={palette.primary} />
              <rect x="20" y="0" width="6.5" height="44" fill={palette.primary} />
              <rect x="33" y="0" width="6.5" height="44" fill={palette.primary} />
            </>
          )}
          {pattern === 2 && (
            <rect x="0" y="14" width="40" height="14" fill={palette.primary} />
          )}
          {pattern === 3 && (
            <rect x="20" y="0" width="20" height="44" fill={palette.primary} />
          )}

          <rect x="0" y="0" width="40" height="14" fill="#ffffff" fillOpacity="0.1" />
          <rect x="4" y="14.5" width="32" height="13.5" fill="#071124" fillOpacity="0.72" />
          <line x1="4" y1="14.5" x2="36" y2="14.5" stroke={palette.trim} strokeOpacity="0.65" strokeWidth="0.9" />
          <line x1="4" y1="28" x2="36" y2="28" stroke={palette.trim} strokeOpacity="0.65" strokeWidth="0.9" />
        </g>

        <path
          d="M20 2.5L36 8.2V21.5C36 30.8 29.3 37.9 20 41.2C10.7 37.9 4 30.8 4 21.5V8.2L20 2.5Z"
          stroke={palette.trim}
          strokeOpacity="0.78"
          strokeWidth="1.5"
        />
      </svg>

      <span
        className={`absolute font-display font-extrabold tracking-tight leading-none text-white ${textClass}`}
        style={{ textShadow: '0 1px 2px rgba(0,0,0,0.65)', transform: 'translateY(-1px)' }}
      >
        {initials}
      </span>
    </div>
  );
};
