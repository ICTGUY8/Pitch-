import type { FootballFixture, MatchPrediction, ProviderConfig } from '../types/pitch';

export const AUTH_BACKOFF_COOLDOWN_MS = 6 * 60 * 60_000;
export const PLAYER_BACKFILL_SUPPRESS_AFTER_RUN_MS = 20 * 60_000;
export const LINEUP_WINDOW_REFRESH_COOLDOWN_MS = 20 * 60_000;
export const MAX_LINEUP_WINDOW_ATTEMPTS_PER_FIXTURE = 2;
export const DEFAULT_STALE_FIXTURE_HOURS = 18;

export interface LineupAttemptState {
  attempts: number;
  lastAttemptMs: number;
}

export function shouldRetryLineupFixture(
  attempt: LineupAttemptState | undefined,
  nowMs: number,
  cooldownMs: number = LINEUP_WINDOW_REFRESH_COOLDOWN_MS,
  maxAttempts: number = MAX_LINEUP_WINDOW_ATTEMPTS_PER_FIXTURE
): boolean {
  if (!attempt) return true;
  if (attempt.attempts >= maxAttempts) return false;
  return nowMs - attempt.lastAttemptMs >= cooldownMs;
}

export interface RunMetadataSnapshot {
  lastRunIso?: string | null;
  lastGoalsRunIso?: string | null;
  lastPlayerRunIso?: string | null;
  lastScheduledRunDateUtc3?: string | null;
}

export interface MissedSlateAlert {
  missedDateUtc3: string;
  fixtureCount: number;
  reason: string;
}

/**
 * Returns the previous UTC+3 calendar date string (YYYY-MM-DD).
 */
export function shiftUtcDateDays(dateUtc3: string, deltaDays: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateUtc3 || '').trim());
  if (!match) return dateUtc3;
  const dt = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + deltaDays));
  return dt.toISOString().slice(0, 10);
}

/**
 * Safely compares two ISO timestamps or YYYY-MM-DD dates and returns the newer non-empty value.
 */
export function pickNewerIsoOrDate(a?: string | null, b?: string | null): string | null {
  const cleanA = typeof a === 'string' && a.trim() ? a.trim() : null;
  const cleanB = typeof b === 'string' && b.trim() ? b.trim() : null;
  if (!cleanA) return cleanB;
  if (!cleanB) return cleanA;
  return cleanB > cleanA ? cleanB : cleanA;
}

/**
 * Merges run metadata across local disk state and cloud metadata without losing
 * newer checkpoint timestamps or scheduled slate dates on cold boot.
 */
export function mergeRunMetadata(
  local: RunMetadataSnapshot | null | undefined,
  incoming: RunMetadataSnapshot | null | undefined
): {
  merged: Required<{ [K in keyof RunMetadataSnapshot]: string | null }>;
  changed: boolean;
} {
  const next = {
    lastRunIso: pickNewerIsoOrDate(local?.lastRunIso, incoming?.lastRunIso),
    lastGoalsRunIso: pickNewerIsoOrDate(local?.lastGoalsRunIso, incoming?.lastGoalsRunIso),
    lastPlayerRunIso: pickNewerIsoOrDate(local?.lastPlayerRunIso, incoming?.lastPlayerRunIso),
    lastScheduledRunDateUtc3: pickNewerIsoOrDate(
      local?.lastScheduledRunDateUtc3,
      incoming?.lastScheduledRunDateUtc3
    ),
  };

  const changed =
    next.lastRunIso !== (local?.lastRunIso ?? null) ||
    next.lastGoalsRunIso !== (local?.lastGoalsRunIso ?? null) ||
    next.lastPlayerRunIso !== (local?.lastPlayerRunIso ?? null) ||
    next.lastScheduledRunDateUtc3 !== (local?.lastScheduledRunDateUtc3 ?? null);

  return { merged: next, changed };
}

/**
 * Prevents duplicate PLAYER_MARKETS_BACKFILL and runaway LINEUP_WINDOW_REFRESH loops.
 * Enforces a strict 20-minute cooldown across BOTH modes.
 */
export function shouldRunPlayerMarketsBackfill(input: {
  nowMs: number;
  lastGoalsRunIso?: string | null;
  lastRunIso?: string | null;
  lastPlayerRunIso?: string | null;
  lastPlayerRefreshMs: number;
  lineupWindowDue: boolean;
}): boolean {
  const cooldownMs = input.lineupWindowDue
    ? LINEUP_WINDOW_REFRESH_COOLDOWN_MS
    : PLAYER_BACKFILL_SUPPRESS_AFTER_RUN_MS;

  if (input.lastPlayerRefreshMs > 0 && input.nowMs - input.lastPlayerRefreshMs <= cooldownMs) {
    return false;
  }

  const recentCandidates = [input.lastGoalsRunIso, input.lastRunIso, input.lastPlayerRunIso]
    .filter((v): v is string => typeof v === 'string' && v.length > 0)
    .map((iso) => Date.parse(iso))
    .filter((ms) => Number.isFinite(ms) && ms > 0);
  const newestRunMs = recentCandidates.length > 0 ? Math.max(...recentCandidates) : 0;
  if (newestRunMs > 0 && input.nowMs - newestRunMs <= cooldownMs) {
    return false;
  }

  return true;
}

/**
 * Detects invalid credential / authentication HTTP responses that should enter
 * fast cooldown backoff rather than hammering dead API endpoints every tick.
 */
export function isProviderAuthFailureStatus(status: number, bodyText = ''): boolean {
  if (status === 401 || status === 403) return true;
  if (status === 400) {
    return /token is invalid|invalid token|api token|invalid api key|incorrect api key|unauthorized|restricted|missing.*key/i.test(
      bodyText
    );
  }
  return false;
}

export function computeAuthBackoffCooldownMs(status: number, bodyText = ''): number {
  return isProviderAuthFailureStatus(status, bodyText) ? AUTH_BACKOFF_COOLDOWN_MS : 0;
}

/**
 * Classifies human-readable auth/key mismatch warnings for Hidden Admin provider cards.
 */
export function classifyProviderAuthWarning(provider: Pick<ProviderConfig, 'providerType' | 'status' | 'lastError'>): string | null {
  if (provider.status === 'MISSING_KEY') {
    return 'No valid API key configured.';
  }
  const err = String(provider.lastError || '');
  if (!err) return null;
  if (provider.providerType === 'OPENAI' && /\b401\b/i.test(err) && /sk-or-/i.test(err)) {
    return 'OpenRouter key detected in OpenAI slot — move it to OpenRouter or enter an OpenAI key.';
  }
  if (/\bHTTP\s*(401|403)\b/i.test(err) || (/\bHTTP\s*400\b/i.test(err) && /invalid|token|key|restricted/i.test(err))) {
    return 'Credential rejected by provider — auto-skipped until key is updated or re-tested.';
  }
  return null;
}

/**
 * Detects if yesterday's UTC+3 slate had zero verified goal picks despite fixtures
 * existing or the scheduled midnight run never recording completion for that date.
 */
export function detectMissedSlateAlert(input: {
  todayUtc3: string;
  predictions: Array<Pick<MatchPrediction, 'verificationStatus' | 'matchDateUtc3' | 'kickoffIso'>>;
  fixtures: Array<Pick<FootballFixture, 'kickoffIso' | 'kickoffEpochMs'>>;
  lastScheduledRunDateUtc3?: string | null;
  lastGoalsRunIso?: string | null;
}): MissedSlateAlert | null {
  const yesterdayUtc3 = shiftUtcDateDays(input.todayUtc3, -1);
  const utc3DateFromIso = (iso: string, epochFallback = 0): string => {
    const ms = epochFallback > 0 ? epochFallback : Date.parse(iso || '');
    if (!Number.isFinite(ms) || ms <= 0) return '';
    return new Date(ms + 3 * 3_600_000).toISOString().slice(0, 10);
  };

  const verifiedYesterdayCount = input.predictions.filter((p) => {
    if (p.verificationStatus !== 'VERIFIED') return false;
    const d = p.matchDateUtc3 || utc3DateFromIso(p.kickoffIso);
    return d === yesterdayUtc3;
  }).length;

  if (verifiedYesterdayCount > 0) return null;

  const yesterdayFixturesCount = input.fixtures.filter(
    (f) => utc3DateFromIso(f.kickoffIso, f.kickoffEpochMs) === yesterdayUtc3
  ).length;

  const scheduledDateMissed =
    !input.lastScheduledRunDateUtc3 || input.lastScheduledRunDateUtc3 < yesterdayUtc3;

  if (yesterdayFixturesCount > 0) {
    return {
      missedDateUtc3: yesterdayUtc3,
      fixtureCount: yesterdayFixturesCount,
      reason: scheduledDateMissed
        ? `No verified goal picks saved for ${yesterdayUtc3} across ${yesterdayFixturesCount} stored fixtures and midnight run did not record completion.`
        : `No verified goal picks saved for ${yesterdayUtc3} despite ${yesterdayFixturesCount} stored fixtures. Check provider health or funnel drop-offs.`,
    };
  }

  if (scheduledDateMissed) {
    return {
      missedDateUtc3: yesterdayUtc3,
      fixtureCount: 0,
      reason: `No scheduled run completed for ${yesterdayUtc3}. Configure PITCHIQ_PIPELINE_WEBHOOK_URL and CRON_SECRET for unattended midnight runs.`,
    };
  }

  return null;
}

/**
 * Counts prior-day fixtures still stuck in SCHEDULED well past normal full-time window.
 * Never fabricates scores or statuses — strictly used for honest Admin visibility and settlement targeting.
 */
export function findStaleScheduledFixtures<
  T extends Pick<FootballFixture, 'matchStatus' | 'kickoffIso' | 'kickoffEpochMs'>,
>(fixtures: T[], nowMs: number, staleAfterHours = DEFAULT_STALE_FIXTURE_HOURS): T[] {
  const cutoffMs = nowMs - staleAfterHours * 3_600_000;
  return fixtures.filter((f) => {
    if (f.matchStatus !== 'SCHEDULED') return false;
    const koMs = f.kickoffEpochMs > 0 ? f.kickoffEpochMs : Date.parse(f.kickoffIso || '');
    return Number.isFinite(koMs) && koMs > 0 && koMs < cutoffMs;
  });
}
