import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AUTH_BACKOFF_COOLDOWN_MS,
  classifyProviderAuthWarning,
  computeAuthBackoffCooldownMs,
  detectMissedSlateAlert,
  findStaleScheduledFixtures,
  isProviderAuthFailureStatus,
  mergeRunMetadata,
  pickNewerIsoOrDate,
  shiftUtcDateDays,
  shouldRetryLineupFixture,
  shouldRunPlayerMarketsBackfill,
} from './pipelineReliability';

test('shiftUtcDateDays handles month and year boundaries cleanly', () => {
  assert.equal(shiftUtcDateDays('2026-12-30', -1), '2026-12-29');
  assert.equal(shiftUtcDateDays('2026-01-01', -1), '2025-12-31');
  assert.equal(shiftUtcDateDays('2026-03-01', -1), '2026-02-28');
});

test('mergeRunMetadata restores newer cloud timestamps and scheduled run date on cold boot', () => {
  const local = {
    lastRunIso: '2026-12-27T23:10:00.000Z',
    lastGoalsRunIso: null,
    lastPlayerRunIso: null,
    lastScheduledRunDateUtc3: null,
  };
  const cloud = {
    lastRunIso: '2026-12-30T00:50:42.190Z',
    lastGoalsRunIso: '2026-12-30T00:50:42.190Z',
    lastPlayerRunIso: '2026-12-30T00:53:01.000Z',
    lastScheduledRunDateUtc3: '2026-12-30',
  };
  const res = mergeRunMetadata(local, cloud);
  assert.equal(res.changed, true);
  assert.deepEqual(res.merged, cloud);

  // Never downgrades newer local metadata with older cloud snapshot
  const reverse = mergeRunMetadata(cloud, local);
  assert.equal(reverse.changed, false);
  assert.deepEqual(reverse.merged, cloud);
  assert.equal(pickNewerIsoOrDate(null, '2026-12-30'), '2026-12-30');
});

test('shouldRunPlayerMarketsBackfill suppresses duplicate backfill right after full run', () => {
  const now = Date.parse('2026-12-30T00:53:27.000Z');
  assert.equal(
    shouldRunPlayerMarketsBackfill({
      nowMs: now,
      lastGoalsRunIso: '2026-12-30T00:50:42.190Z',
      lastRunIso: '2026-12-30T00:50:42.190Z',
      lastPlayerRunIso: '2026-12-30T00:53:00.000Z',
      lastPlayerRefreshMs: 0,
      lineupWindowDue: false,
    }),
    false
  );

  // Allows backfill once 20 minutes have passed since full run and last player refresh
  assert.equal(
    shouldRunPlayerMarketsBackfill({
      nowMs: now + 16 * 60_000,
      lastGoalsRunIso: '2026-12-30T00:50:42.190Z',
      lastRunIso: '2026-12-30T00:50:42.190Z',
      lastPlayerRunIso: '2026-12-30T00:53:00.000Z',
      lastPlayerRefreshMs: 0,
      lineupWindowDue: false,
    }),
    false
  );
  assert.equal(
    shouldRunPlayerMarketsBackfill({
      nowMs: now + 21 * 60_000,
      lastGoalsRunIso: '2026-12-30T00:50:42.190Z',
      lastRunIso: '2026-12-30T00:50:42.190Z',
      lastPlayerRunIso: '2026-12-30T00:53:00.000Z',
      lastPlayerRefreshMs: 0,
      lineupWindowDue: false,
    }),
    true
  );

  // Pre-kickoff lineup window also enforces 20-minute cooldown (no 5-minute refresh loops)
  assert.equal(
    shouldRunPlayerMarketsBackfill({
      nowMs: now,
      lastGoalsRunIso: '2026-12-30T00:50:42.190Z',
      lastPlayerRefreshMs: now - 6 * 60_000,
      lineupWindowDue: true,
    }),
    false
  );
  assert.equal(
    shouldRunPlayerMarketsBackfill({
      nowMs: now,
      lastGoalsRunIso: '2026-12-30T00:25:00.000Z',
      lastPlayerRefreshMs: now - 21 * 60_000,
      lineupWindowDue: true,
    }),
    true
  );
});

test('shouldRetryLineupFixture caps lineup retries at 2 attempts with 20-minute cooldown', () => {
  const t0 = Date.parse('2026-12-30T15:00:00.000Z');
  assert.equal(shouldRetryLineupFixture(undefined, t0), true);
  assert.equal(shouldRetryLineupFixture({ attempts: 1, lastAttemptMs: t0 }, t0 + 5 * 60_000), false);
  assert.equal(shouldRetryLineupFixture({ attempts: 1, lastAttemptMs: t0 }, t0 + 21 * 60_000), true);
  assert.equal(shouldRetryLineupFixture({ attempts: 2, lastAttemptMs: t0 }, t0 + 60 * 60_000), false);
});

test('provider auth failure classification and backoff cooldown handle 400/401/403 correctly', () => {
  assert.equal(isProviderAuthFailureStatus(401), true);
  assert.equal(isProviderAuthFailureStatus(403), true);
  assert.equal(isProviderAuthFailureStatus(400, '{"message":"Your API token is invalid"}'), true);
  assert.equal(isProviderAuthFailureStatus(400, '{"message":"Invalid date range"}'), false);
  assert.equal(isProviderAuthFailureStatus(429, 'Too many requests'), false);

  assert.equal(computeAuthBackoffCooldownMs(401), AUTH_BACKOFF_COOLDOWN_MS);
  assert.equal(computeAuthBackoffCooldownMs(500), 0);

  assert.match(
    classifyProviderAuthWarning({
      providerType: 'OPENAI',
      status: 'ERROR',
      lastError: 'HTTP 401: Incorrect API key provided: sk-or-v1***',
    }) || '',
    /OpenRouter key detected/i
  );
  assert.match(
    classifyProviderAuthWarning({
      providerType: 'FOOTBALL_DATA',
      status: 'ERROR',
      lastError: 'football-data.org HTTP 400 (env secret): token is invalid',
    }) || '',
    /Credential rejected/i
  );
  assert.equal(
    classifyProviderAuthWarning({
      providerType: 'OPENROUTER',
      status: 'CONNECTED',
      lastError: null,
    }),
    null
  );
});

test('detectMissedSlateAlert flags blank yesterday slate and stays silent when picks exist', () => {
  const alertWithFixtures = detectMissedSlateAlert({
    todayUtc3: '2026-12-30',
    predictions: [],
    fixtures: [
      { kickoffIso: '2026-12-29T16:00:00.000Z', kickoffEpochMs: Date.parse('2026-12-29T16:00:00.000Z') },
    ],
    lastScheduledRunDateUtc3: '2026-12-28',
  });
  assert.ok(alertWithFixtures);
  assert.equal(alertWithFixtures?.missedDateUtc3, '2026-12-29');
  assert.equal(alertWithFixtures?.fixtureCount, 1);

  const alertNoFixturesNoRun = detectMissedSlateAlert({
    todayUtc3: '2026-12-30',
    predictions: [],
    fixtures: [],
    lastScheduledRunDateUtc3: null,
  });
  assert.ok(alertNoFixturesNoRun);
  assert.match(alertNoFixturesNoRun?.reason || '', /PITCHIQ_PIPELINE_WEBHOOK_URL.*CRON_SECRET/);

  const silentWhenVerified = detectMissedSlateAlert({
    todayUtc3: '2026-12-30',
    predictions: [
      {
        verificationStatus: 'VERIFIED',
        matchDateUtc3: '2026-12-29',
        kickoffIso: '2026-12-29T18:00:00.000Z',
      },
    ],
    fixtures: [
      { kickoffIso: '2026-12-29T18:00:00.000Z', kickoffEpochMs: Date.parse('2026-12-29T18:00:00.000Z') },
    ],
    lastScheduledRunDateUtc3: '2026-12-29',
  });
  assert.equal(silentWhenVerified, null);
});

test('findStaleScheduledFixtures identifies overdue SCHEDULED matches without mutating them', () => {
  const nowMs = Date.parse('2026-12-30T01:00:00.000Z');
  const stale = {
    matchStatus: 'SCHEDULED' as const,
    kickoffIso: '2026-12-28T14:00:00.000Z',
    kickoffEpochMs: Date.parse('2026-12-28T14:00:00.000Z'),
  };
  const finished = {
    matchStatus: 'FINISHED' as const,
    kickoffIso: '2026-12-28T14:00:00.000Z',
    kickoffEpochMs: Date.parse('2026-12-28T14:00:00.000Z'),
  };
  const upcoming = {
    matchStatus: 'SCHEDULED' as const,
    kickoffIso: '2026-12-30T15:00:00.000Z',
    kickoffEpochMs: Date.parse('2026-12-30T15:00:00.000Z'),
  };
  const found = findStaleScheduledFixtures([stale, finished, upcoming], nowMs, 18);
  assert.equal(found.length, 1);
  assert.equal(found[0].matchStatus, 'SCHEDULED');
  assert.equal(stale.matchStatus, 'SCHEDULED');
});
