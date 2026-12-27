import React from 'react';

interface IconProps {
  className?: string;
}

/**
 * Bespoke architectural crest emblem for PitchIQ (replaces generic letter boxes & AI icons).
 */
export const PitchBrandCrest: React.FC<IconProps> = ({ className = 'w-9 h-9' }) => (
  <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
    <path
      d="M20 2.5L34.5 8.5V19.8C34.5 28.4 28.2 34.9 20 37.5C11.8 34.9 5.5 28.4 5.5 19.8V8.5L20 2.5Z"
      fill="var(--accent)"
    />
    <path
      d="M20 5.4L31.6 10.2V19.6C31.6 26.7 26.5 31.9 20 34.2C13.5 31.9 8.4 26.7 8.4 19.6V10.2L20 5.4Z"
      stroke="var(--accent-contrast)"
      strokeOpacity="0.35"
      strokeWidth="1.2"
    />
    {/* Tactical pitch half-way line & centre ring */}
    <path
      d="M11 20H29"
      stroke="var(--accent-contrast)"
      strokeOpacity="0.45"
      strokeWidth="1.2"
      strokeLinecap="round"
    />
    <circle
      cx="20"
      cy="20"
      r="5.2"
      stroke="var(--accent-contrast)"
      strokeWidth="1.8"
    />
    <circle cx="20" cy="20" r="1.8" fill="var(--accent-contrast)" />
    {/* Corner box brackets */}
    <path
      d="M16 11H24M16 29H24"
      stroke="var(--accent-contrast)"
      strokeOpacity="0.7"
      strokeWidth="1.4"
      strokeLinecap="round"
    />
  </svg>
);

/**
 * Tactical matchday pitch layout icon for Today tab.
 */
export const MatchdayPitchIcon: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <rect x="3" y="4" width="18" height="16" rx="2" stroke="currentColor" strokeWidth="1.8" />
    <line x1="12" y1="4" x2="12" y2="20" stroke="currentColor" strokeWidth="1.5" />
    <circle cx="12" cy="12" r="2.75" stroke="currentColor" strokeWidth="1.5" />
    <path d="M3 8.5H6V15.5H3" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
    <path d="M21 8.5H18V15.5H21" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
  </svg>
);

/**
 * Goalpost + parabolic ball trajectory icon for Over 2.5 Goals (replaces Flame).
 */
export const GoalpostOverIcon: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path
      d="M4 19V7.5C4 6.67 4.67 6 5.5 6H18.5C19.33 6 20 6.67 20 7.5V19"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
    />
    <path
      d="M7 10L9 19M17 10L15 19"
      stroke="currentColor"
      strokeOpacity="0.45"
      strokeWidth="1.3"
      strokeLinecap="round"
    />
    <path
      d="M7.5 17C9.5 12.2 13 10.5 17.5 10.5"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
    />
    <path
      d="M15 8.5L17.8 10.5L15.4 12.8"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

/**
 * Twin opposing strike vectors icon for BTTS Yes (replaces Repeat).
 */
export const MutualStrikeBttsIcon: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path d="M4 6V18M20 6V18" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
    <path
      d="M7.5 9.5H16.5M14 7L16.8 9.5L14 12"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M16.5 14.5H7.5M10 12L7.2 14.5L10 17"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

/**
 * Perforated physical matchday accumulator coupon icon (replaces Layers/Sparkles).
 */
export const CouponTicketIcon: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path
      d="M5 4.5C5 3.67 5.67 3 6.5 3H17.5C18.33 3 19 3.67 19 4.5V9.2C17.9 9.5 17.1 10.5 17.1 11.75C17.1 13 17.9 14 19 14.3V19.5C19 20.33 18.33 21 17.5 21H6.5C5.67 21 5 20.33 5 19.5V14.3C6.1 14 6.9 13 6.9 11.75C6.9 10.5 6.1 9.5 5 9.2V4.5Z"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinejoin="round"
    />
    <path
      d="M9.5 8.5H14.5M9.5 12H14.5M9.5 15.5H12.5"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
    />
  </svg>
);

/**
 * Verified broadcast ledger / calibration bars icon for Results tab.
 */
export const VerifiedLedgerIcon: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <rect x="3.5" y="4" width="17" height="16" rx="2.5" stroke="currentColor" strokeWidth="1.8" />
    <path
      d="M8 15.5V12.5M12 15.5V8.5M16 15.5V11"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
    />
  </svg>
);

/**
 * Geometric precision shield for analytical consensus & vault status.
 */
export const TacticalShieldIcon: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path
      d="M12 2.8L19.5 6V11.8C19.5 16.5 16.3 20.1 12 21.6C7.7 20.1 4.5 16.5 4.5 11.8V6L12 2.8Z"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinejoin="round"
    />
    <path
      d="M9 12.2L11.2 14.3L15.3 9.8"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

/**
 * Precision radar/telemetry dial icon for Panther Black / Theme selector.
 */
export const PrecisionGemIcon: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path
      d="M12 3L20 9.2L12 21L4 9.2L12 3Z"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinejoin="round"
    />
    <path
      d="M4.5 9.4H19.5M12 3V21"
      stroke="currentColor"
      strokeOpacity="0.6"
      strokeWidth="1.4"
      strokeLinecap="round"
    />
  </svg>
);

/**
 * Geometric crown/diamond emblem for Special above-threshold accumulator tab.
 */
export const SpecialPickIcon: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path
      d="M3.5 17.5L5.5 7.5L9.8 11.4L12 5.5L14.2 11.4L18.5 7.5L20.5 17.5H3.5Z"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinejoin="round"
    />
    <path
      d="M5 20H19"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
    />
  </svg>
);

/**
 * Angled referee booking card emblem for Player Cards tab.
 */
export const PlayerCardIcon: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <rect
      x="6.5"
      y="4"
      width="11"
      height="15.5"
      rx="2"
      transform="rotate(-9 12 11.75)"
      stroke="currentColor"
      strokeWidth="1.8"
    />
    <path
      d="M11 8.5L13 14.5"
      stroke="currentColor"
      strokeOpacity="0.35"
      strokeWidth="1.5"
      strokeLinecap="round"
    />
  </svg>
);

/**
 * Curving assist pass arc into target strike circle for Score or Assist tab.
 */
export const ScoreAssistIcon: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <circle cx="17" cy="8" r="3.2" stroke="currentColor" strokeWidth="1.8" />
    <circle cx="17" cy="8" r="1" fill="currentColor" />
    <path
      d="M4 18.5C6.5 12 10 9.5 13.5 8.5"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
    />
    <path
      d="M10.8 6.8L13.8 8.4L12 11.2"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M4 19.5H19.5"
      stroke="currentColor"
      strokeOpacity="0.35"
      strokeWidth="1.4"
      strokeLinecap="round"
    />
  </svg>
);

/**
 * Target reticle icon for 2+ Shots on Target picks & outcomes.
 */
export const ShotsOnTargetIcon: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="7.5" stroke="currentColor" strokeWidth="1.8" />
    <circle cx="12" cy="12" r="3.5" stroke="currentColor" strokeWidth="1.6" />
    <circle cx="12" cy="12" r="1.2" fill="currentColor" />
    <path
      d="M12 2.5V5.2M12 18.8V21.5M2.5 12H5.2M18.8 12H21.5"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
    />
  </svg>
);

/**
 * Precision verdict tag icon for Highly Recommended predictions backed by data, judges, critics & voters.
 */
export const HighlyRecommendedTagIcon: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg
    data-testid="highly-recommended-tag-icon"
    viewBox="0 0 24 24"
    fill="none"
    className={className}
    aria-hidden="true"
  >
    <path
      d="M11.6 3.2H5.4C4.2 3.2 3.2 4.2 3.2 5.4V11.6C3.2 12.2 3.45 12.8 3.9 13.25L10.75 20.1C11.65 21 13.1 21 14 20.1L20.1 14C21 13.1 21 11.65 20.1 10.75L13.25 3.9C12.8 3.45 12.2 3.2 11.6 3.2Z"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinejoin="round"
    />
    <circle cx="7.4" cy="7.4" r="1.25" fill="currentColor" />
    <path
      d="M10.4 13.4L12.1 15.1L15.8 11.4"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);
