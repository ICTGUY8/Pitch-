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
    .replace(/\bdixon[\s-]+coles\s+qa\s+check\b/gi, 'Market Quality Audit')
    .replace(/\bdixon[\s-]+coles\s+calibration\b/gi, 'goal-tempo calibration')
    .replace(/\bdixon[\s-]+coles\b/gi, 'scoring-tempo')
    .replace(/\bpoisson\s+value\s+screening\b/gi, 'expected-value screening')
    .replace(/\bpoisson\b/gi, 'goal-rate')
    .replace(/\bbivariate\b/gi, 'joint-scoring')
    .replace(/λH\s*=/gi, 'Home xG ')
    .replace(/λA\s*=/gi, 'Away xG ')
    .replace(/\bλH\b/gi, 'Home xG')
    .replace(/\bλA\b/gi, 'Away xG')
    .replace(/λ/g, 'xG')
    .replace(/\b12\s+agents?\b/gi, 'multi-desk consensus')
    .replace(/\b11\s+agents?\b/gi, 'senior analysts')
    .replace(/\bagents\b/gi, 'analysts')
    .replace(/\bagent\b/gi, 'analyst')
    .replace(/\bcritics\b/gi, 'risk reviewers')
    .replace(/\bcritic\b/gi, 'risk review')
    .replace(/\(fair\s+model\)/gi, '')
    .replace(/\bfootball-data\.org\b/gi, 'Matchday Data')
    .replace(/\bguarantees?\b/gi, 'probability')
    .replace(/\bguaranteed\b/gi, 'statistically favored')
    .replace(/\bsure\b/gi, 'high-confidence')
    .replace(/\bcertainty\b/gi, 'probability')
    .replace(/\bcertainly\b/gi, 'likely')
    .replace(/\bcertain\b/gi, 'projected')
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

// Strict no-green team crest palette
const CREST_PALETTE = [
  'bg-blue-500/15 text-blue-600 dark:text-blue-300 border-blue-500/30',
  'bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 border-indigo-500/30',
  'bg-violet-500/15 text-violet-600 dark:text-violet-300 border-violet-500/30',
  'bg-rose-500/15 text-rose-600 dark:text-rose-300 border-rose-500/30',
  'bg-amber-500/15 text-amber-600 dark:text-amber-300 border-amber-500/30',
  'bg-sky-500/15 text-sky-600 dark:text-sky-300 border-sky-500/30',
];

export function teamBadgeClasses(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) | 0;
  }
  return CREST_PALETTE[Math.abs(hash) % CREST_PALETTE.length];
}
