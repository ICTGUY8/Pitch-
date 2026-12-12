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
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return dateKey;
  const epoch = Date.parse(`${dateKey}T12:00:00Z`);
  if (!Number.isFinite(epoch)) return dateKey;
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'UTC',
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(new Date(epoch));
}

export function formatUtc3DateTime(iso: string): string {
  const epoch = parseIsoEpochOrZero(iso);
  if (!epoch) return iso;
  try {
    const formatted = new Intl.DateTimeFormat('en-GB', {
      timeZone: UTC3_TIMEZONE,
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(epoch));
    return `${formatted} UTC+3`;
  } catch {
    return `${new Date(epoch + 3 * 3_600_000).toISOString().slice(0, 16).replace('T', ' ')} UTC+3`;
  }
}

export function getTodayDateUtc3(nowMs = Date.now()): string {
  return formatUtc3Date(new Date(nowMs).toISOString());
}

export function sanitizePublicCopy(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(/\bguarantees?\b/gi, 'probability')
    .replace(/\bguaranteed\b/gi, 'statistically favored')
    .replace(/\bsure\b/gi, 'high-confidence')
    .replace(/\bcertainty\b/gi, 'probability')
    .replace(/\bcertainly\b/gi, 'likely')
    .replace(/\bcertain\b/gi, 'projected');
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
