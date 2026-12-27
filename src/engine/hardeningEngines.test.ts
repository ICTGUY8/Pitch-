import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  backfillPredictionMetadata,
  evaluateTenDistinctCritics,
  fitCalibrationLogitScale,
  hasUnanalyzedSettledPicks,
  selectContextualLessons,
  shrinkRateTowardPrior,
} from './hardeningEngines.ts';
import { parseFlashscoreStatsHtml } from './flashscoreParser.ts';
import type { MatchPrediction, PostMortemLesson } from '../types/pitch.ts';

function makePrediction(overrides: Partial<MatchPrediction> = {}): MatchPrediction {
  return {
    id: overrides.id ?? 'pred-1',
    fixtureId: overrides.fixtureId ?? 'fix-1',
    homeTeam: overrides.homeTeam ?? 'Arsenal',
    awayTeam: overrides.awayTeam ?? 'Chelsea',
    competition: overrides.competition ?? 'England: Premier League',
    kickoffIso: overrides.kickoffIso ?? '2026-12-25T15:00:00Z',
    matchDateUtc3: overrides.matchDateUtc3 ?? '2026-12-25',
    market: overrides.market ?? 'OVER_2_5',
    over25Probability: overrides.over25Probability ?? 0.68,
    bttsProbability: overrides.bttsProbability ?? 0.61,
    selectedProbability: overrides.selectedProbability ?? 0.68,
    decimalOdds: overrides.decimalOdds ?? 1.75,
    hasLiveBookmakerOdds: overrides.hasLiveBookmakerOdds ?? true,
    edgeValue: overrides.edgeValue ?? 0.11,
    confidenceScore: overrides.confidenceScore ?? 0.74,
    expectedHomeGoals: overrides.expectedHomeGoals ?? 1.7,
    expectedAwayGoals: overrides.expectedAwayGoals ?? 1.3,
    expectedTotalGoals: overrides.expectedTotalGoals ?? 3.0,
    homeForm: overrides.homeForm ?? 'WWDWW',
    awayForm: overrides.awayForm ?? 'WDLWW',
    h2hSummary: overrides.h2hSummary ?? '',
    modelVersion: overrides.modelVersion ?? 'v2',
    supportingEvidence: overrides.supportingEvidence ?? 'Computed from league standings table.',
    contradictoryEvidence: overrides.contradictoryEvidence ?? '',
    agentVerdictSummary: overrides.agentVerdictSummary ?? '',
    shortReason: overrides.shortReason ?? '',
    dataSource: overrides.dataSource ?? 'flashscore-mobi',
    verificationStatus: overrides.verificationStatus ?? 'VERIFIED',
    rejectionReason: overrides.rejectionReason ?? null,
    settlementStatus: overrides.settlementStatus ?? 'WON',
    actualHomeGoals: overrides.actualHomeGoals ?? null,
    actualAwayGoals: overrides.actualAwayGoals ?? null,
    publishedBeforeKickoff: overrides.publishedBeforeKickoff ?? true,
    wasRetroactiveReplay: overrides.wasRetroactiveReplay ?? false,
    createdAt: overrides.createdAt ?? '2026-12-25T00:00:00Z',
    updatedAt: overrides.updatedAt ?? '2026-12-25T00:00:00Z',
    ...overrides,
  };
}

describe('hardeningEngines', () => {
  it('fitCalibrationLogitScale returns priorScale for tiny samples (< 8)', () => {
    const res = fitCalibrationLogitScale([
      { rawProb: 0.72, won: false },
      { rawProb: 0.68, won: true },
      { rawProb: 0.75, won: false },
    ]);
    assert.equal(res.logitScale, 0.78);
    assert.equal(res.sampleSize, 3);
  });

  it('fitCalibrationLogitScale lowers scale and improves Brier score on overconfident history', () => {
    const samples: Array<{ rawProb: number; won: boolean }> = [];
    for (let i = 0; i < 40; i++) {
      samples.push({ rawProb: 0.75, won: i < 18 }); // 45% actual vs 75% predicted
    }
    const res = fitCalibrationLogitScale(samples);
    assert.ok(res.logitScale < 0.78, `expected scale < 0.78, got ${res.logitScale}`);
    assert.ok(
      res.brierAfter < res.brierBefore,
      `expected brierAfter (${res.brierAfter}) < brierBefore (${res.brierBefore})`
    );
    assert.ok(res.meanPredictedAfter < res.meanPredictedBefore);
  });

  it('shrinkRateTowardPrior pulls small samples strongly toward the prior', () => {
    const small = shrinkRateTowardPrior(3.5, 1.35, 2, 6);
    const large = shrinkRateTowardPrior(3.5, 1.35, 30, 6);
    assert.ok(Math.abs(small - 1.35) < Math.abs(3.5 - small), 'small sample should stay closer to prior');
    assert.ok(large > 3.0, 'large sample should trust observed rate');
  });

  it('evaluateTenDistinctCritics hard-fails missing live bookmaker odds', () => {
    const res = evaluateTenDistinctCritics({
      market: 'OVER_2_5',
      expectedHomeGoals: 1.8,
      expectedAwayGoals: 1.4,
      expectedTotalGoals: 3.2,
      selectedProbability: 0.72,
      effectiveProbability: 0.72,
      minMarketThreshold: 0.64,
      decimalOdds: 1.65,
      hasLiveBookmakerOdds: false,
      edgeValue: 0.12,
      minEdge: 0.01,
      sampleSizeMatches: 12,
      statsBasis: 'LEAGUE_STANDINGS',
      competitionTier: 1,
      riskGateHardBlocked: false,
      riskGatePenalty: 0,
      homeAvgGoalsConceded: 1.3,
      awayAvgGoalsConceded: 1.4,
      homeAvgGoalsScored: 1.9,
      awayAvgGoalsScored: 1.5,
    });
    assert.equal(res.checks.length, 10);
    assert.equal(res.hardFailed, true);
    assert.ok(res.hardFailReasons.some((r) => r.toLowerCase().includes('live bookmaker odds')));
  });

  it('evaluateTenDistinctCritics hard-fails negative EV and Post-Mortem BLOCK rules', () => {
    const negEv = evaluateTenDistinctCritics({
      market: 'BTTS_YES',
      expectedHomeGoals: 1.5,
      expectedAwayGoals: 1.2,
      expectedTotalGoals: 2.7,
      selectedProbability: 0.66,
      effectiveProbability: 0.66,
      minMarketThreshold: 0.6,
      decimalOdds: 1.45,
      hasLiveBookmakerOdds: true,
      edgeValue: -0.03,
      minEdge: 0.01,
      sampleSizeMatches: 10,
      statsBasis: 'TEAM_STATS_API',
      competitionTier: 1,
      riskGateHardBlocked: true,
      riskGatePenalty: 0.12,
      homeAvgGoalsConceded: 1.2,
      awayAvgGoalsConceded: 1.2,
      homeAvgGoalsScored: 1.6,
      awayAvgGoalsScored: 1.3,
    });
    assert.equal(negEv.hardFailed, true);
    assert.ok(negEv.hardFailReasons.some((r) => r.toLowerCase().includes('edge')));
    assert.ok(negEv.hardFailReasons.some((r) => r.toLowerCase().includes('hard-blocked')));
  });

  it('evaluateTenDistinctCritics passes strong live-odds +EV major-league fixture cleanly', () => {
    const good = evaluateTenDistinctCritics({
      market: 'OVER_2_5',
      expectedHomeGoals: 1.85,
      expectedAwayGoals: 1.35,
      expectedTotalGoals: 3.2,
      selectedProbability: 0.71,
      effectiveProbability: 0.69,
      minMarketThreshold: 0.62,
      decimalOdds: 1.72,
      hasLiveBookmakerOdds: true,
      edgeValue: 0.108,
      minEdge: 0.01,
      sampleSizeMatches: 14,
      statsBasis: 'LEAGUE_STANDINGS',
      competitionTier: 1,
      riskGateHardBlocked: false,
      riskGatePenalty: 0.02,
      homeAvgGoalsConceded: 1.25,
      awayAvgGoalsConceded: 1.4,
      homeAvgGoalsScored: 1.9,
      awayAvgGoalsScored: 1.4,
    });
    assert.equal(good.hardFailed, false);
    assert.equal(good.passes, 10);
  });

  it('backfillPredictionMetadata infers competitionTier and statsBasis for legacy picks', () => {
    const legacy = makePrediction({
      competition: 'Spain: LaLiga',
      competitionTier: undefined,
      statsBasis: undefined,
      supportingEvidence: 'Computed from league standings table across 18 rounds.',
    });
    const fixed = backfillPredictionMetadata(legacy);
    assert.equal(fixed.competitionTier, 1);
    assert.equal(fixed.statsBasis, 'LEAGUE_STANDINGS');
  });

  it('selectContextualLessons prioritizes competition/team matches over newer unrelated lessons', () => {
    const lessons: PostMortemLesson[] = [
      {
        id: 'l1',
        sourcePredictionId: 'p1',
        market: 'OVER_2_5',
        outcomeType: 'LOSS_WARNING',
        summary: 'Brazil Serie C slow tempo trap between ABC and Botafogo.',
        modelUsed: 'test-model',
        createdAt: '2026-12-24T20:00:00Z',
      },
      {
        id: 'l2',
        sourcePredictionId: 'p2',
        market: 'OVER_2_5',
        outcomeType: 'LOSS_WARNING',
        summary: 'Arsenal away defensive block reduced shots inside box in England: Premier League.',
        modelUsed: 'test-model',
        createdAt: '2026-12-20T12:00:00Z',
      },
      {
        id: 'l3',
        sourcePredictionId: 'p3',
        market: 'BTTS_YES',
        outcomeType: 'LOSS_WARNING',
        summary: 'Arsenal BTTS lesson (different market).',
        modelUsed: 'test-model',
        createdAt: '2026-12-24T22:00:00Z',
      },
    ];
    const picked = selectContextualLessons(
      { market: 'OVER_2_5', competition: 'England: Premier League', homeTeam: 'Arsenal', awayTeam: 'Chelsea' },
      lessons,
      'LOSS_WARNING',
      2
    );
    assert.equal(picked.length, 2);
    assert.ok(picked[0].includes('Arsenal'), `expected contextual Arsenal lesson first, got: ${picked[0]}`);
  });

  it('hasUnanalyzedSettledPicks detects missing structuredMemory and unanalyzed settled IDs', () => {
    const settled = [makePrediction({ id: 's1' }), makePrediction({ id: 's2' })];
    assert.equal(
      hasUnanalyzedSettledPicks({ predictions: settled, analyzedIds: ['s1', 's2'], hasStructuredMemory: false }),
      true
    );
    assert.equal(
      hasUnanalyzedSettledPicks({ predictions: settled, analyzedIds: ['s1'], hasStructuredMemory: true }),
      true
    );
    assert.equal(
      hasUnanalyzedSettledPicks({ predictions: settled, analyzedIds: ['s1', 's2'], hasStructuredMemory: true }),
      false
    );
  });

  it('parseFlashscoreStatsHtml extracts total shots & possession without colliding with shots on target', () => {
    const html = `
      <div class="wcl-value_1">1.84</div><span class="wcl-name_1">Expected goals (xG)</span><div class="wcl-awayValue_1"><span>1.12</div>
      <div class="wcl-value_2">58%</div><span class="wcl-name_2">Ball possession</span><div class="wcl-awayValue_2"><span>42%</div>
      <div class="wcl-value_3">15</div><span class="wcl-name_3">Total shots</span><div class="wcl-awayValue_3"><span>9</div>
      <div class="wcl-value_4">6</div><span class="wcl-name_4">Shots on target</span><div class="wcl-awayValue_4"><span>3</div>
      <div class="wcl-value_5">2</div><span class="wcl-name_5">Yellow cards</span><div class="wcl-awayValue_5"><span>4</div>
      <div class="wcl-value_6">0</div><span class="wcl-name_6">Red cards</span><div class="wcl-awayValue_6"><span>0</div>
    `;
    const parsed = parseFlashscoreStatsHtml(html);
    assert.ok(parsed);
    assert.equal(parsed.homeXg, 1.84);
    assert.equal(parsed.awayXg, 1.12);
    assert.equal(parsed.homePossession, 58);
    assert.equal(parsed.awayPossession, 42);
    assert.equal(parsed.homeShotsTotal, 15);
    assert.equal(parsed.awayShotsTotal, 9);
    assert.equal(parsed.homeShotsOnTarget, 6);
    assert.equal(parsed.awayShotsOnTarget, 3);
    assert.equal(parsed.homeYellowCards, 2);
    assert.equal(parsed.awayYellowCards, 4);
  });

  it('evaluateTenDistinctCritics accepts genuine positive-EV live-odds picks even below 58% probability', () => {
    const valuePick = evaluateTenDistinctCritics({
      market: 'BTTS_YES',
      expectedHomeGoals: 1.45,
      expectedAwayGoals: 1.25,
      expectedTotalGoals: 2.7,
      selectedProbability: 0.55,
      effectiveProbability: 0.55,
      minMarketThreshold: 0.58,
      decimalOdds: 2.05,
      hasLiveBookmakerOdds: true,
      edgeValue: 0.1275,
      minEdge: 0.01,
      fairImpliedProbability: 0.465,
      sampleSizeMatches: 16,
      statsBasis: 'LEAGUE_STANDINGS',
      competitionTier: 1,
      riskGateHardBlocked: false,
      riskGatePenalty: 0,
      homeAvgGoalsConceded: 1.2,
      awayAvgGoalsConceded: 1.3,
      homeAvgGoalsScored: 1.5,
      awayAvgGoalsScored: 1.3,
    });
    assert.equal(valuePick.hardFailed, false);
    assert.equal(valuePick.passes, 10);
  });
});
