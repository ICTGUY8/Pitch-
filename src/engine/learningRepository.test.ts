import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { FootballFixture, NormalizedHistoricalMatch } from '../types/pitch';
import {
  assertNoTargetLeakage,
  buildPreMatchEvidenceSnapshot,
  computeDataCompletenessAudit,
  createEmptyLearningRepository,
  filterObservableHistoricalMatchesBefore,
  filterObservablePredictionsBefore,
  getObservableTeamRollingFeaturesBefore,
  mergeNormalizedHistoricalMatches,
  sanitizePreMatchFeatureInput,
  summarizeLearningRepository,
  upsertImmutableEvidenceSnapshot,
  upsertSettledOutcomeRecord,
  verifySnapshotIntegrity,
} from './learningRepository';

function makeHist(overrides: Partial<NormalizedHistoricalMatch>): NormalizedHistoricalMatch {
  return {
    id: 'hist_E0_202526_2026-01-10_arsenal_chelsea',
    season: '2025/26',
    leagueCode: 'E0',
    leagueName: 'England: Premier League',
    date: '10/01/2026',
    dateIso: '2026-01-10',
    homeTeam: 'Arsenal',
    awayTeam: 'Chelsea',
    fullTimeResult: 'H',
    homeGoals: 2,
    awayGoals: 1,
    halfTimeHomeGoals: 1,
    halfTimeAwayGoals: 0,
    halfTimeResult: 'H',
    homeShots: 14,
    awayShots: 9,
    homeShotsOnTarget: 6,
    awayShotsOnTarget: 3,
    homeCorners: 7,
    awayCorners: 4,
    homeFouls: 10,
    awayFouls: 12,
    homeYellows: 2,
    awayYellows: 3,
    homeReds: 0,
    awayReds: 0,
    referee: 'M Oliver',
    preMatchHomeOdds: 1.85,
    preMatchDrawOdds: 3.7,
    preMatchAwayOdds: 4.3,
    closingHomeOdds: 1.8,
    closingDrawOdds: 3.8,
    closingAwayOdds: 4.4,
    oddsOver25: 1.75,
    oddsUnder25: 2.1,
    observedAtIso: '2026-01-10T22:00:00.000Z',
    provenance: 'football-data.co.uk',
    ...overrides,
  };
}

function makeFixture(overrides: Partial<FootballFixture> = {}): FootballFixture {
  return {
    id: 'fx_arsenal_chelsea_20260201',
    source: 'FotMob',
    externalMatchId: 'fm_99001',
    competition: 'England: Premier League',
    competitionTier: 1,
    homeTeam: 'Arsenal',
    awayTeam: 'Chelsea',
    kickoffIso: '2026-02-01T16:30:00.000Z',
    kickoffEpochMs: Date.parse('2026-02-01T16:30:00.000Z'),
    retrievedAtIso: '2026-02-01T10:00:00.000Z',
    freshnessMinutes: 5,
    matchStatus: 'SCHEDULED',
    homeGoals: null,
    awayGoals: null,
    homeAvgGoalsScored: 2.1,
    homeAvgGoalsConceded: 0.8,
    awayAvgGoalsScored: 1.7,
    awayAvgGoalsConceded: 1.2,
    leagueAvgGoals: 2.75,
    sampleSizeMatches: 12,
    statsBasis: 'LEAGUE_STANDINGS',
    homeForm: 'WWDWW',
    awayForm: 'WDLWW',
    homeWinOdds: 1.82,
    drawOdds: 3.75,
    awayWinOdds: 4.35,
    over25Odds: 1.74,
    under25Odds: 2.12,
    bttsYesOdds: 1.72,
    bttsNoOdds: 2.14,
    oddsSource: 'Market Line Feed',
    oddsAgeMinutes: 0,
    createdAt: '2026-02-01T10:00:00.000Z',
    updatedAt: '2026-02-01T10:00:00.000Z',
    ...overrides,
  };
}

describe('Learning Repository & Leakage Firewall', () => {
  it('filters out same-day, future, and self-match historical records strictly before kickoff cutoff', () => {
    const matches: NormalizedHistoricalMatch[] = [
      makeHist({ id: 'past_1', dateIso: '2026-01-10', homeGoals: 2, awayGoals: 0 }),
      makeHist({ id: 'past_2', dateIso: '2026-01-20', homeTeam: 'Arsenal', awayTeam: 'Wolves', homeGoals: 3, awayGoals: 1 }),
      makeHist({ id: 'same_day_csv', dateIso: '2026-02-01', homeTeam: 'Arsenal', awayTeam: 'Liverpool', homeGoals: 4, awayGoals: 2 }),
      makeHist({ id: 'self_match', dateIso: '2026-02-01', homeTeam: 'Arsenal', awayTeam: 'Chelsea', homeGoals: 5, awayGoals: 0 }),
      makeHist({ id: 'future_match', dateIso: '2026-02-14', homeTeam: 'Arsenal', awayTeam: 'Spurs', homeGoals: 2, awayGoals: 2 }),
      makeHist({
        id: 'same_day_live_settled',
        dateIso: '2026-02-01',
        homeTeam: 'Leeds',
        awayTeam: 'Everton',
        observedAtIso: '2026-02-01T14:25:00.000Z',
        provenance: 'live-settled',
      }),
    ];

    const observable = filterObservableHistoricalMatchesBefore(
      matches,
      '2026-02-01T16:30:00.000Z',
      { homeTeam: 'Arsenal', awayTeam: 'Chelsea', dateIso: '2026-02-01' }
    );
    assert.deepEqual(
      observable.map((m) => m.id),
      ['past_1', 'past_2', 'same_day_live_settled']
    );

    const rolling = getObservableTeamRollingFeaturesBefore(
      matches,
      'Arsenal',
      '2026-02-01T16:30:00.000Z',
      10,
      { homeTeam: 'Arsenal', awayTeam: 'Chelsea', dateIso: '2026-02-01' }
    );
    assert.equal(rolling.matchesSampled, 2);
    assert.equal(rolling.avgGoalsScored, 2.5);
    assert.equal(rolling.avgGoalsConceded, 0.5);
  });

  it('excludes unsettled or future predictions from chronological lookbacks', () => {
    const preds = [
      { fixtureId: 'f1', kickoffIso: '2026-01-10T15:00:00.000Z', settlementStatus: 'WON', updatedAt: '2026-01-10T17:15:00.000Z' },
      { fixtureId: 'f2', kickoffIso: '2026-02-01T15:30:00.000Z', settlementStatus: 'PENDING' },
      { fixtureId: 'f3', kickoffIso: '2026-02-01T16:30:00.000Z', settlementStatus: 'WON', updatedAt: '2026-02-01T18:45:00.000Z' },
      { fixtureId: 'f4', kickoffIso: '2026-02-05T19:00:00.000Z', settlementStatus: 'WON', updatedAt: '2026-02-05T21:15:00.000Z' },
    ];
    const ok = filterObservablePredictionsBefore(preds, '2026-02-01T16:30:00.000Z', 'f3');
    assert.deepEqual(ok.map((p) => p.fixtureId), ['f1']);
  });

  it('strips post-match target keys and detects temporal violations in pre-match features', () => {
    const dirty = {
      homeAvgGoalsScored: 1.9,
      homeGoals: 3,
      nested: {
        awayForm: 'WDW',
        fullTimeResult: 'H',
        actualShotsOnTarget: 4,
      },
      observedAtIso: '2026-02-01T18:00:00.000Z',
    };

    const sanitized = sanitizePreMatchFeatureInput(dirty, '2026-02-01T16:30:00.000Z');
    assert.deepEqual(sanitized.strippedKeys, [
      'homeGoals',
      'nested.fullTimeResult',
      'nested.actualShotsOnTarget',
    ]);
    assert.equal(sanitized.temporalViolation, true);
    assert.equal((sanitized.sanitized as Record<string, unknown>).homeGoals, undefined);

    const audit = assertNoTargetLeakage(dirty, 'fx_1', '2026-02-01T16:30:00.000Z');
    assert.equal(audit.valid, false);
    assert.equal(audit.issues.length, 2);

    const cleanAudit = assertNoTargetLeakage(
      { homeAvgGoalsScored: 1.9, observedAtIso: '2026-02-01T12:00:00.000Z' },
      'fx_1',
      '2026-02-01T16:30:00.000Z'
    );
    assert.equal(cleanAudit.valid, true);
  });

  it('captures immutable pre-match evidence snapshots, rejects overwrites and post-kickoff snapshots, and verifies integrity hashes', () => {
    let repo = createEmptyLearningRepository('v3.4-calibrated', '2026-02-01T09:00:00.000Z');
    const fx = makeFixture();
    const snap = buildPreMatchEvidenceSnapshot({
      fixture: fx,
      observedAtIso: '2026-02-01T10:00:00.000Z',
      homeFormation: '4-3-3',
      awayFormation: '4-2-3-1',
      refereeName: 'M Oliver',
      historicalSampleBeforeKickoff: 142,
    });

    assert.equal(verifySnapshotIntegrity(snap), true);
    const firstInsert = upsertImmutableEvidenceSnapshot(repo, snap, '2026-02-01T10:05:00.000Z');
    assert.equal(firstInsert.stored, true);
    repo = firstInsert.repo;

    // Attempt overwrite with modified market prices after kickoff / in same fixture
    const alteredSnap = buildPreMatchEvidenceSnapshot({
      fixture: makeFixture({ over25Odds: 2.05 }),
      observedAtIso: '2026-02-01T16:00:00.000Z',
    });
    const duplicateInsert = upsertImmutableEvidenceSnapshot(repo, alteredSnap, '2026-02-01T16:00:00.000Z');
    assert.equal(duplicateInsert.stored, false);
    assert.equal(duplicateInsert.reason, 'IMMUTABLE_SNAPSHOT_ALREADY_FROZEN');
    assert.equal(duplicateInsert.repo.evidenceSnapshots[0].marketPrices.over25Odds, 1.74);

    // Reject a snapshot captured after kickoff cutoff
    const lateFx = makeFixture({ id: 'fx_late', kickoffIso: '2026-02-01T14:00:00.000Z' });
    const lateSnap = buildPreMatchEvidenceSnapshot({ fixture: lateFx });
    const lateInsert = upsertImmutableEvidenceSnapshot(repo, lateSnap, '2026-02-01T14:05:00.000Z');
    assert.equal(lateInsert.stored, false);
    assert.equal(lateInsert.reason, 'KICKOFF_CUTOFF_PASSED');

    // Tampered snapshot fails hash check
    const tampered = {
      ...snap,
      teamFeatures: { ...snap.teamFeatures, homeAvgGoalsScored: 9.9 },
    };
    assert.equal(verifySnapshotIntegrity(tampered), false);
  });

  it('merges historical matches preferring richer football-data.co.uk provenance and deduplicates settled outcomes', () => {
    const openRow = makeHist({ provenance: 'openfootball', homeShots: null, oddsOver25: null });
    const fdRow = makeHist({ provenance: 'football-data.co.uk', homeShots: 16, oddsOver25: 1.78 });
    const merged = mergeNormalizedHistoricalMatches([openRow], [fdRow]);
    assert.equal(merged.length, 1);
    assert.equal(merged[0].provenance, 'football-data.co.uk');
    assert.equal(merged[0].homeShots, 16);

    let repo = createEmptyLearningRepository('v3.4-calibrated', '2026-02-01T09:00:00.000Z');
    repo = upsertSettledOutcomeRecord(repo, {
      id: 'set_pred_1',
      predictionId: 'pred_1',
      fixtureId: 'fx_1',
      snapshotId: 'ev_fx_1',
      market: 'OVER_2_5',
      kickoffIso: '2026-02-01T16:30:00.000Z',
      settledAtIso: '2026-02-01T18:30:00.000Z',
      predictedProbability: 0.61,
      decimalOdds: 1.74,
      settlementStatus: 'WON',
      actualHomeGoals: 2,
      actualAwayGoals: 2,
    });
    repo = upsertSettledOutcomeRecord(repo, {
      id: 'set_pred_1',
      predictionId: 'pred_1',
      fixtureId: 'fx_1',
      snapshotId: 'ev_fx_1',
      market: 'OVER_2_5',
      kickoffIso: '2026-02-01T16:30:00.000Z',
      settledAtIso: '2026-02-01T18:35:00.000Z',
      predictedProbability: 0.61,
      decimalOdds: 1.74,
      settlementStatus: 'WON',
      actualHomeGoals: 2,
      actualAwayGoals: 2,
    });
    assert.equal(repo.settledOutcomes.length, 1);
    const summary = summarizeLearningRepository(repo);
    assert.equal(summary.settledOutcomesCount, 1);
    assert.equal(summary.activeChampionVersion, 'v3.4-calibrated');
  });

  it('produces an honest data completeness audit across all 13 target markets without fabricating player metrics', () => {
    const histBatch = Array.from({ length: 500 }, (_, i) =>
      makeHist({
        id: `hist_${i}`,
        dateIso: `2025-11-${String((i % 28) + 1).padStart(2, '0')}`,
      })
    );
    const report = computeDataCompletenessAudit({
      historicalMatches: histBatch,
      fixtures: [makeFixture()],
      predictions: [],
      cardPredictions: [],
      attackerPredictions: [],
      evidenceSnapshots: [],
      nowIso: '2026-02-01T12:00:00.000Z',
    });

    assert.equal(report.historicalMatchesTotal, 500);
    assert.equal(report.historicalFieldCoverage.withPlayerLevelStats, 0);
    assert.equal(report.liveFieldCoverage.fixturesWith1x2Odds, 1);

    const byMarket = new Map(report.markets.map((m) => [m.market, m]));
    assert.equal(byMarket.get('OVER_2_5')?.status, 'READY');
    assert.equal(byMarket.get('HOME_WIN')?.status, 'READY');
    assert.equal(byMarket.get('DRAW')?.status, 'READY');
    assert.equal(byMarket.get('AWAY_WIN')?.status, 'READY');
    assert.equal(byMarket.get('ANYTIME_GOALSCORER')?.status, 'BLOCKED_PENDING_FORWARD_COLLECTION');
    assert.equal(byMarket.get('PLAYER_ASSIST')?.status, 'BLOCKED_PENDING_FORWARD_COLLECTION');
  });
});
