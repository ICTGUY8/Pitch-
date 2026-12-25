import type {
  PostMortemLesson,
  PostMortemState,
  ThresholdCalibrationEvent,
} from '../types/pitch';

/**
 * Normalizes a pasted API secret identically across tests and live calls:
 * strips surrounding quotes, header prefixes, CR/LF newlines, and whitespace.
 */
export function cleanSecretToken(raw: string | undefined | null): string | null {
  if (!raw) return null;
  let cleaned = String(raw)
    .replace(/[\r\n\t]+/g, '')
    .trim()
    .replace(/^['"]+|['"]+$/g, '')
    .trim();
  cleaned = cleaned
    .replace(/^(Bearer|X-Auth-Token|x-apisports-key|x-api-key)\s*[:=]?\s*/i, '')
    .trim()
    .replace(/^['"]+|['"]+$/g, '')
    .trim();
  return cleaned || null;
}

/**
 * Builds a strictly safe inclusive date window (today - 6d .. today in UTC+3)
 * compatible with football-data.org v4 `/matches` limits while avoiding next-day fixture burn.
 */
export function buildSafeFootballDataWindow(nowMs = Date.now()): {
  dateFrom: string;
  dateTo: string;
} {
  const dayMs = 24 * 3_600_000;
  const utc3OffsetMs = 3 * 3_600_000;
  const todayUtc3 = new Date(nowMs + utc3OffsetMs).toISOString().slice(0, 10);
  return {
    dateFrom: new Date(nowMs - 6 * dayMs).toISOString().slice(0, 10),
    dateTo: todayUtc3,
  };
}

/**
 * Deduplicates and merges Post-Mortem lessons by sourcePredictionId + market + outcomeType
 * (or normalized summary text) while keeping the newest/richest entries first.
 */
export function mergePostMortemLessons(
  incoming: PostMortemLesson[],
  existing: PostMortemLesson[],
  limit = 120
): PostMortemLesson[] {
  const seen = new Map<string, PostMortemLesson>();
  for (const l of [...incoming, ...existing]) {
    if (!l || typeof l.summary !== 'string' || !l.summary.trim()) continue;
    const normSummary = l.summary.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 96);
    const key = l.sourcePredictionId
      ? `${l.market}|${l.outcomeType}|${l.sourcePredictionId}`
      : `${l.market}|${l.outcomeType}|${normSummary}`;
    const prev = seen.get(key);
    if (!prev || (l.createdAt || '') > (prev.createdAt || '')) {
      seen.set(key, l);
    }
  }
  return Array.from(seen.values())
    .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
    .slice(0, limit);
}

/**
 * Merges two PostMortemState snapshots permanently without losing analyzed IDs,
 * lessons, calibration history, or winning/loss signal memory.
 */
export function mergePostMortemMemory(
  local: PostMortemState,
  cloud: Partial<PostMortemState> | null | undefined
): PostMortemState {
  if (!cloud) return local;
  const analyzedSet = new Set<string>([
    ...(local.analyzedPredictionIds || []),
    ...(Array.isArray(cloud.analyzedPredictionIds) ? cloud.analyzedPredictionIds : []),
  ]);
  const lessons = mergePostMortemLessons(
    Array.isArray(cloud.lessons) ? cloud.lessons : [],
    local.lessons || [],
    120
  );
  const calById = new Map<string, ThresholdCalibrationEvent>();
  for (const ev of [...(cloud.calibrationHistory || []), ...(local.calibrationHistory || [])]) {
    if (!ev?.id) continue;
    if (!calById.has(ev.id)) calById.set(ev.id, ev);
  }
  const pickSignals = (
    market: PostMortemLesson['market'],
    outcomeType: 'WIN_SIGNAL' | 'LOSS_WARNING'
  ) =>
    lessons
      .filter((l) => l.market === market && l.outcomeType === outcomeType)
      .map((l) => l.summary)
      .slice(0, 5);

  const cloudNewer = Boolean(
    cloud.lastAnalyzedIso &&
      (!local.lastAnalyzedIso || cloud.lastAnalyzedIso > local.lastAnalyzedIso)
  );
  const pickNewerStructured = () => {
    const loc = local.structuredMemory;
    const cld = cloud.structuredMemory;
    if (!cld) return loc;
    if (!loc) return cld;
    return (cld.updatedAt || '') >= (loc.updatedAt || '') ? cld : loc;
  };
  const pickNewerCalibration = () => {
    const loc = local.calibrationFit;
    const cld = cloud.calibrationFit;
    if (!cld) return loc;
    if (!loc) return cld;
    return (cld.updatedAt || '') >= (loc.updatedAt || '') ? cld : loc;
  };
  const structuredMemory = pickNewerStructured();
  const calibrationFit = pickNewerCalibration();

  return {
    lastAnalyzedIso: cloudNewer
      ? cloud.lastAnalyzedIso ?? local.lastAnalyzedIso
      : local.lastAnalyzedIso ?? cloud.lastAnalyzedIso ?? null,
    analyzedPredictionIds: Array.from(analyzedSet).slice(-1200),
    over25WinSignals: pickSignals('OVER_2_5', 'WIN_SIGNAL'),
    over25LossWarnings: pickSignals('OVER_2_5', 'LOSS_WARNING'),
    bttsWinSignals: pickSignals('BTTS_YES', 'WIN_SIGNAL'),
    bttsLossWarnings: pickSignals('BTTS_YES', 'LOSS_WARNING'),
    cardsWinSignals: pickSignals('PLAYER_CARD', 'WIN_SIGNAL'),
    cardsLossWarnings: pickSignals('PLAYER_CARD', 'LOSS_WARNING'),
    attackerWinSignals: pickSignals('SCORE_OR_ASSIST', 'WIN_SIGNAL'),
    attackerLossWarnings: pickSignals('SCORE_OR_ASSIST', 'LOSS_WARNING'),
    shotsWinSignals: pickSignals('SHOTS_ON_TARGET_2_PLUS', 'WIN_SIGNAL'),
    shotsLossWarnings: pickSignals('SHOTS_ON_TARGET_2_PLUS', 'LOSS_WARNING'),
    lessons,
    calibrationHistory: Array.from(calById.values())
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
      .slice(0, 60),
    providerContributions: cloudNewer
      ? cloud.providerContributions ?? local.providerContributions ?? []
      : local.providerContributions ?? cloud.providerContributions ?? [],
    ...(structuredMemory ? { structuredMemory } : {}),
    ...(calibrationFit ? { calibrationFit } : {}),
    lastSummary: cloudNewer
      ? cloud.lastSummary ?? local.lastSummary
      : local.lastSummary ?? cloud.lastSummary ?? null,
  };
}

/**
 * Immutable Results merge helper: settled outcomes (WON/LOST/VOID/POSTPONED)
 * are never overwritten by PENDING or empty snapshots.
 */
export function mergeByIdPreferSettled<
  T extends { id: string; settlementStatus?: string; updatedAt?: string },
>(existing: T[], incoming: T[]): T[] {
  const byId = new Map<string, T>();
  for (const item of existing) {
    if (item?.id) byId.set(item.id, item);
  }
  for (const next of incoming) {
    if (!next?.id) continue;
    const prev = byId.get(next.id);
    if (!prev) {
      byId.set(next.id, next);
      continue;
    }
    const prevSettled = Boolean(prev.settlementStatus && prev.settlementStatus !== 'PENDING');
    const nextSettled = Boolean(next.settlementStatus && next.settlementStatus !== 'PENDING');
    if (nextSettled && !prevSettled) {
      byId.set(next.id, next);
    } else if (!prevSettled && !nextSettled) {
      if ((next.updatedAt || '') >= (prev.updatedAt || '')) {
        byId.set(next.id, next);
      }
    }
    // If prev is already settled, keep it immutable against stale updates.
  }
  return Array.from(byId.values());
}

export function isSpecialCombination(c: { id?: string; combinationKind?: string }): boolean {
  return c.combinationKind === 'SPECIAL' || String(c.id || '').startsWith('special_');
}
