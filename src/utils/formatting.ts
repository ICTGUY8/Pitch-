import { parseIsoEpochOrZero } from '../engine/fixtureFusion';

export const UTC3_TIMEZONE = 'Africa/Kampala'; // Permanent UTC+3 (East Africa Time, no DST)

export function formatUtc3Time(iso: string): string {
  const epoch = parseIsoEpochOrZero(iso);
  if (!epoch) return '--:--';
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: UTC3_TIMEZONE,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(epoch));
  } catch {
    const shifted = new Date(epoch + 3 * 3_600_000);
    return shifted.toISOString().slice(11, 16);
  }
}

export function formatUtc3Date(iso: string): string {
  const epoch = parseIsoEpochOrZero(iso);
  if (!epoch) return iso;
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: UTC3_TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date(epoch));
  } catch {
    const shifted = new Date(epoch + 3 * 3_600_000);
    return shifted.toISOString().slice(0, 10);
  }
}

export function formatUtc3DateReadable(dateKey: string): string {
  return formatLocalDateReadable(dateKey);
}

export function formatUtc3DateTime(iso: string): string {
  return formatLocalDateTime(iso);
}

export function getTodayDateUtc3(nowMs = Date.now()): string {
  return formatUtc3Date(new Date(nowMs).toISOString());
}

/**
 * Visitor browser local calendar & clock formatting
 */
export function getLocalDateKey(nowMs = Date.now()): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date(nowMs));
  } catch {
    return new Date(nowMs).toISOString().slice(0, 10);
  }
}

export function formatLocalDate(iso: string): string {
  const epoch = parseIsoEpochOrZero(iso);
  if (!epoch) return /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso : '';
  try {
    return new Intl.DateTimeFormat('en-CA', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date(epoch));
  } catch {
    return new Date(epoch).toISOString().slice(0, 10);
  }
}

export function formatLocalTime(iso: string): string {
  const epoch = parseIsoEpochOrZero(iso);
  if (!epoch) return '--:--';
  try {
    return new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(epoch));
  } catch {
    return new Date(epoch).toISOString().slice(11, 16);
  }
}

export function formatLocalDateReadable(dateKey: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return dateKey;
  const epoch = Date.parse(`${dateKey}T12:00:00`);
  if (!Number.isFinite(epoch)) return dateKey;
  try {
    return new Intl.DateTimeFormat('en-GB', {
      weekday: 'short',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(new Date(epoch));
  } catch {
    return dateKey;
  }
}

export function formatLocalDateTime(iso: string): string {
  const epoch = parseIsoEpochOrZero(iso);
  if (!epoch) return iso;
  try {
    return new Intl.DateTimeFormat('en-GB', {
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(epoch));
  } catch {
    return new Date(epoch).toISOString().slice(0, 16).replace('T', ' ');
  }
}

/**
 * Strips proprietary mathematical model terms, internal formula symbols, and agent/critic
 * references from all public-facing matchday copy while preserving crisp analytical detail.
 */
export function sanitizePublicCopy(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(/\bbivariate\s+dixon[\s-]+coles\b/gi, 'Matchday Goal Index')
    .replace(/\bdixon[\s-]+coles\s+poisson\s+engine\b/gi, 'Matchday Goal Index')
    .replace(/\bdixon[\s-]+coles\s+qa\s+check\b/gi, 'Quality Review')
    .replace(/\bdixon[\s-]+coles\s+calibration\b/gi, 'scoring calibration')
    .replace(/\bdixon[\s-]+coles\b/gi, 'goal tempo')
    .replace(/\bpoisson\s+value\s+screening\b/gi, 'matchday screening')
    .replace(/\bpoisson\b/gi, 'goal-rate')
    .replace(/\bbivariate\b/gi, 'joint-scoring')
    .replace(/λH\s*=/gi, 'Home xG ')
    .replace(/λA\s*=/gi, 'Away xG ')
    .replace(/\bλH\b/gi, 'Home xG')
    .replace(/\bλA\b/gi, 'Away xG')
    .replace(/λ/g, 'xG')
    .replace(/\b\d+\s+agents?\b/gi, 'matchday review')
    .replace(/\bagents\b/gi, 'reviewers')
    .replace(/(?<!free\s)\bagent\b/gi, 'reviewer')
    .replace(/\bcritics\b/gi, 'risk checks')
    .replace(/\bcritic\b/gi, 'risk check')
    .replace(/\s*\(fair\s+model\)/gi, '')
    .replace(/\bfootball-data\.org\b/gi, 'Matchday Data')
    .replace(/\b(?:bet\s*pawa|pawa\s*win)(?:\.[a-z]{2,4})?\b/gi, 'Market Line Feed')
    .replace(/\b1\.44\s*[–-]\s*2\.(?:20|25)\b/gi, 'selected range')
    .replace(/\bcoupons?\b/gi, 'multi-picks')
    .replace(/\bvouchers?\b/gi, 'selections')
    .replace(/\bbooking\s+research\s+skill\b/gi, 'match review')
    .replace(/\bpost-mortem\b/gi, 'match review')
    .replace(/\bguaranteed\s+wins\b/gi, 'strong leans')
    .replace(/\bguaranteed\s+win\b/gi, 'strong lean')
    .replace(/\bguaranteed\b/gi, 'high-probability')
    .replace(/\bguarantees\b/gi, 'suggests')
    .replace(/\bguarantee\b/gi, 'confirm')
    .replace(/\s+[—–]\s+/g, ', ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function teamInitials(name: string): string {
  const words = name
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 0 && !['fc', 'cf', 'sc', 'afc', 'ac'].includes(w.toLowerCase()));
  if (words.length === 0) return name.slice(0, 2).toUpperCase() || 'FC';
  if (words.length === 1) return words[0].slice(0, 3).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

// Strict no-green borderless team crest palette
const CREST_PALETTE = [
  'bg-blue-500/15 text-blue-600 dark:text-blue-300',
  'bg-indigo-500/15 text-indigo-600 dark:text-indigo-300',
  'bg-violet-500/15 text-violet-600 dark:text-violet-300',
  'bg-rose-500/15 text-rose-600 dark:text-rose-300',
  'bg-amber-500/15 text-amber-600 dark:text-amber-300',
  'bg-sky-500/15 text-sky-600 dark:text-sky-300',
];

export function teamBadgeClasses(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) | 0;
  }
  return CREST_PALETTE[Math.abs(hash) % CREST_PALETTE.length];
}

export function formatMatchMarketLabel(market: string, compact = false): string {
  switch (market) {
    case 'OVER_2_5':
      return compact ? 'Over 2.5' : 'Over 2.5 Goals';
    case 'BTTS_YES':
      return 'BTTS Yes';
    case 'HOME_WIN':
      return compact ? 'Home Win' : 'Home Win (1)';
    case 'DRAW':
      return compact ? 'Draw' : 'Draw (X)';
    case 'AWAY_WIN':
      return compact ? 'Away Win' : 'Away Win (2)';
    case 'PLAYER_CARD':
    case 'PLAYER_YELLOW_CARD':
      return compact ? 'Cards' : 'Player Card';
    case 'SHOTS_ON_TARGET_2_PLUS':
      return '2+ Shots OT';
    default:
      return market.replace(/_/g, ' ');
  }
}
