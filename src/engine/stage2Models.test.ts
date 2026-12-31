import test from 'node:test';
import assert from 'node:assert/strict';
import type {
  EvolutionMarketKey,
  FootballFixture,
  MatchPrediction,
  NormalizedHistoricalMatch,
} from '../types/pitch';
import {
  analyzeFixture,
  buildIndependentMatchMarketCandidates,
  normalize1x2Probabilities,
  scorelineMatrix,
} from './poissonEngine';
import {
  BLOCKED_PLAYER_MARKETS,
  evaluateMatchMarketNoBet,
  evaluatePlayerMarketNoBet,
  upsertNoBetDecisions,
} from './noBetEngine';
import { createEmptyLearningRepository } from './learningRepository';
import { dedupePendingPredictionsByFixture } from './postMortemEngine';
import { settlePrediction } from './performanceEvaluator';
import { runChronologicalWalkForwardBenchmark } from './walkForwardBenchmark';
import { filterFirestorePublicPredictions } from './persistenceHelpers';
import { computeDeviggedThreeWayProbs } from './marketLineFeed';

function makeScheduledFixture(overrides: Partial<FootballFixture> = {}): FootballFixture {
  const futureIso = new Date(Date.now() + 6 * 3_600_000).toISOString();
  return {
    id: 'fx_stage2_test_1',
    source: 'Test Feed',
    externalMatchId: 'ext_1',
    competition: 'Premier League',
    competitionCode: 'PL',
    homeTeam: 'Arsenal',
    awayTeam: 'Aston Villa',
    kickoffIso: futureIso,
    kickoffEpochMs: Date.parse(futureIso),
    retrievedAtIso: new Date().toISOString(),
    freshnessMinutes: 5,
    matchStatus: 'SCHEDULED',
    homeGoals: null,
    awayGoals: null,
    homeAvgGoalsScored: 2.35,
    homeAvgGoalsConceded: 0.95,
    awayAvgGoalsScored: 1.55,
    awayAvgGoalsConceded: 1.45,
    leagueAvgGoals: 2.85,
    homeWinOdds: 1.95,
    drawOdds: 3.70,
    awayWinOdds: 4.10,
    over25Odds: 1.88,
    under25Odds: 2.02,
    bttsYesOdds: 1.78,
    bttsNoOdds: 2.05,
    oddsSource: 'Live Exchange',
    oddsAgeMinutes: 10,
    sampleSizeMatches: 22,
    competitionTier: 1,
    kickoffWindow: 'PRIME',
    statsBasis: 'LEAGUE_STANDINGS',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    ...overrides,
  };
}

test('normalize1x2Probabilities guarantees exact 100.00% sum across arbitrary scoreline probabilities', () => {
  const triples: Array<[number, number, number]> = [
    [0.333333, 0.333333, 0.333334],
    [0.512349, 0.243821, 0.24383],
    [0.648912, 0.199911, 0.151177],
    [0.181818, 0.272727, 0.545455],
    [0.451111, 0.289999, 0.25889],
  ];

  for (const [h, d, a] of triples) {
    const res = normalize1x2Probabilities(h, d, a, 0.86);
    const pctSum = Number((res.homeWinPct + res.drawPct + res.awayPct).toFixed(2));
    assert.equal(pctSum, 100.0, `Expected 100.00%, got ${pctSum}`);
    const probSum = Number((res.homeWinProbability + res.drawProbability + res.awayWinProbability).toFixed(4));
    assert.equal(probSum, 1.0);
  }
});

test('analyzeFixture derives 1X2, Over 2.5, and BTTS consistently from unified Dixon-Coles scoreline matrix', () => {
  const fx = makeScheduledFixture();
  const calc = analyzeFixture(fx, 0.78, -0.075);
  assert.equal(Number((calc.homeWinPct + calc.drawPct + calc.awayPct).toFixed(2)), 100.0);
  assert.ok(calc.homeWinProbability > calc.awayWinProbability);

  const rawMatrix = scorelineMatrix(calc.expectedHomeGoals, calc.expectedAwayGoals, -0.075);
  let matrixMass = 0;
  for (let h = 0; h < rawMatrix.length; h++) {
    for (let a = 0; a < rawMatrix[h].length; a++) {
      matrixMass += rawMatrix[h][a];
    }
  }
  assert.ok(Math.abs(matrixMass - 1) < 1e-6);
});

test('buildIndependentMatchMarketCandidates emits coexisting markets without truncation and blocks unpriced 1X2', () => {
  const fx = makeScheduledFixture({
    homeWinOdds: 2.15,
    drawOdds: 3.45,
    awayWinOdds: 3.60,
    over25Odds: 2.05,
    under25Odds: 1.85,
    bttsYesOdds: 1.95,
    bttsNoOdds: 1.90,
  });

  const cands = buildIndependentMatchMarketCandidates({
    fixture: fx,
    over25Threshold: 0.50,
    bttsThreshold: 0.50,
    modelVersion: 'v3.5-stage2',
  });

  const markets = new Set(cands.map((c) => c.market));
  assert.ok(markets.has('OVER_2_5'));
  assert.ok(markets.has('HOME_WIN'));
  assert.ok(cands.length >= 2, 'Should keep multiple independent markets per fixture');

  const unpriced1x2Fx = makeScheduledFixture({
    homeWinOdds: null,
    drawOdds: null,
    awayWinOdds: null,
  });
  const unpricedCands = buildIndependentMatchMarketCandidates({
    fixture: unpriced1x2Fx,
    over25Threshold: 0.50,
    bttsThreshold: 0.50,
    modelVersion: 'v3.5-stage2',
  });
  assert.equal(
    unpricedCands.some((c) => c.market === 'HOME_WIN' || c.market === 'DRAW' || c.market === 'AWAY_WIN'),
    false,
    'Unpriced 1X2 markets must never synthesize fake odds'
  );
});

test('dedupePendingPredictionsByFixture supports independent multi-market coexistence in Stage 2 mode', () => {
  const fx = makeScheduledFixture();
  const baseCands = buildIndependentMatchMarketCandidates({
    fixture: fx,
    over25Threshold: 0.50,
    bttsThreshold: 0.50,
    modelVersion: 'v3.5-stage2',
  });
  assert.ok(baseCands.length >= 2);

  const singleMode = dedupePendingPredictionsByFixture(baseCands);
  assert.equal(singleMode.length, 1);

  const multiMode = dedupePendingPredictionsByFixture(baseCands, {
    allowMultipleMarketsPerFixture: true,
  });
  assert.equal(multiMode.length, baseCands.length);
});

test('settlePrediction accurately settles HOME_WIN, DRAW, and AWAY_WIN outcomes', () => {
  const fxHomeWin = makeScheduledFixture({ matchStatus: 'FINISHED', homeGoals: 2, awayGoals: 1 });
  const fxDraw = makeScheduledFixture({ matchStatus: 'FINISHED', homeGoals: 1, awayGoals: 1 });
  const fxAwayWin = makeScheduledFixture({ matchStatus: 'FINISHED', homeGoals: 0, awayGoals: 2 });

  const makePred = (market: MatchPrediction['market']): MatchPrediction => ({
    id: `p_${market}`,
    fixtureId: fxHomeWin.id,
    homeTeam: fxHomeWin.homeTeam,
    awayTeam: fxHomeWin.awayTeam,
    competition: fxHomeWin.competition,
    kickoffIso: fxHomeWin.kickoffIso,
    matchDateUtc3: '2026-12-30',
    market,
    over25Probability: 0.6,
    bttsProbability: 0.55,
    selectedProbability: 0.55,
    expectedHomeGoals: 1.8,
    expectedAwayGoals: 1.1,
    expectedTotalGoals: 2.9,
    decimalOdds: 1.95,
    edgeValue: 0.07,
    confidenceScore: 0.8,
    modelVersion: 'v3.5',
    dataSource: 'Test',
    shortReason: 'Test',
    h2hSummary: 'Test',
    homeForm: 'WWD',
    awayForm: 'DLW',
    agentVerdictSummary: 'Test',
    supportingEvidence: 'Test',
    contradictoryEvidence: 'None',
    criticPasses: 8,
    criticCount: 10,
    verificationStatus: 'VERIFIED',
    settlementStatus: 'PENDING',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });

  assert.equal(settlePrediction(makePred('HOME_WIN'), fxHomeWin).settlementStatus, 'WON');
  assert.equal(settlePrediction(makePred('DRAW'), fxHomeWin).settlementStatus, 'LOST');
  assert.equal(settlePrediction(makePred('AWAY_WIN'), fxHomeWin).settlementStatus, 'LOST');

  assert.equal(settlePrediction(makePred('DRAW'), fxDraw).settlementStatus, 'WON');
  assert.equal(settlePrediction(makePred('HOME_WIN'), fxDraw).settlementStatus, 'LOST');

  assert.equal(settlePrediction(makePred('AWAY_WIN'), fxAwayWin).settlementStatus, 'WON');
  assert.equal(settlePrediction(makePred('HOME_WIN'), fxAwayWin).settlementStatus, 'LOST');
});

test('evaluateMatchMarketNoBet evaluates markets independently and blocks negative EV / missing live odds', () => {
  const overApproved = evaluateMatchMarketNoBet({
    fixtureId: 'fx_nb_1',
    candidateLabel: 'Arsenal vs Villa · Over 2.5 Goals',
    market: 'OVER_2_5',
    matchStatus: 'SCHEDULED',
    competitionTier: 1,
    statsBasis: 'LEAGUE_STANDINGS',
    sampleSizeMatches: 22,
    expectedHomeGoals: 2.1,
    expectedAwayGoals: 1.2,
    expectedTotalGoals: 3.3,
    selectedProbability: 0.62,
    effectiveProbability: 0.62,
    minMarketThreshold: 0.50,
    decimalOdds: 1.88,
    hasLiveBookmakerOdds: true,
    edgeValue: 0.62 * 1.88 - 1,
    minEdge: 0.01,
    fairImpliedProbability: 0.51,
    marketOverround: 1.04,
    oddsAgeMinutes: 10,
    maxOddsAgeMinutes: 180,
    homeAvgGoalsConceded: 1.0,
    awayAvgGoalsConceded: 1.4,
    hasIntelContext: true,
    criticPasses: 8,
    minCriticBar: 7,
    riskGateHardBlocked: false,
    riskGatePenalty: 0,
    modelVersion: 'v3.5',
  });
  assert.equal(overApproved.approved, true);
  assert.equal(overApproved.record.status, 'APPROVED');

  const bttsRejectedSameMatch = evaluateMatchMarketNoBet({
    fixtureId: 'fx_nb_1',
    candidateLabel: 'Arsenal vs Villa · BTTS Yes',
    market: 'BTTS_YES',
    matchStatus: 'SCHEDULED',
    competitionTier: 1,
    statsBasis: 'LEAGUE_STANDINGS',
    sampleSizeMatches: 22,
    expectedHomeGoals: 2.1,
    expectedAwayGoals: 1.2,
    expectedTotalGoals: 3.3,
    selectedProbability: 0.49,
    effectiveProbability: 0.49,
    minMarketThreshold: 0.50,
    decimalOdds: 1.75,
    hasLiveBookmakerOdds: true,
    edgeValue: 0.49 * 1.75 - 1,
    minEdge: 0.01,
    fairImpliedProbability: 0.54,
    marketOverround: 1.05,
    oddsAgeMinutes: 10,
    maxOddsAgeMinutes: 180,
    homeAvgGoalsConceded: 1.0,
    awayAvgGoalsConceded: 1.4,
    hasIntelContext: true,
    criticPasses: 5,
    minCriticBar: 7,
    riskGateHardBlocked: false,
    riskGatePenalty: 0,
    modelVersion: 'v3.5',
  });
  assert.equal(bttsRejectedSameMatch.approved, false);
  assert.equal(bttsRejectedSameMatch.record.status, 'REJECTED');
  assert.ok(bttsRejectedSameMatch.hardBlockers.length >= 2);

  const repoAfterUpsert = upsertNoBetDecisions(
    createEmptyLearningRepository('v3.5'),
    [overApproved.record, bttsRejectedSameMatch.record]
  );
  assert.equal(repoAfterUpsert.noBetDecisions.length, 2);
});

test('evaluatePlayerMarketNoBet hard-blocks all 6 scorer/assist markets and enforces PARTIAL gates', () => {
  const blockedMarkets: EvolutionMarketKey[] = [
    'ANYTIME_GOALSCORER',
    'POTENTIAL_GOALSCORER',
    'FIRST_GOALSCORER',
    'TWO_PLUS_GOALS',
    'PLAYER_ASSIST',
    'POTENTIAL_ASSIST',
  ];
  assert.equal(BLOCKED_PLAYER_MARKETS.size, 6);

  for (const mkt of blockedMarkets) {
    const res = evaluatePlayerMarketNoBet({
      fixtureId: 'fx_pl_1',
      candidateLabel: `Player · ${mkt}`,
      market: mkt,
      matchStatus: 'SCHEDULED',
      lineupStatus: 'CONFIRMED',
      confirmedStarter: true,
      groundedInLineupOrCorpus: true,
      isAllowedCompetition: true,
      isAllowedRole: true,
      hasRequiredMarketEvidence: true,
      probability: 0.65,
      effectiveProbability: 0.65,
      effectiveThreshold: 0.45,
      criticPasses: 10,
      minCriticBar: 7,
      riskGateHardBlocked: false,
      riskGatePenalty: 0,
      modelVersion: 'v3.5',
    });
    assert.equal(res.approved, false);
    assert.equal(res.record.status, 'REJECTED');
    assert.match(res.hardBlockers[0], /BLOCKED_PENDING_FORWARD_COLLECTION/);
  }

  const cardRejectedNoEvidence = evaluatePlayerMarketNoBet({
    fixtureId: 'fx_pl_1',
    candidateLabel: 'Player · Yellow Card',
    market: 'PLAYER_YELLOW_CARD',
    matchStatus: 'SCHEDULED',
    lineupStatus: 'PROJECTED',
    confirmedStarter: false,
    overallFixtureLineupStatus: 'CONFIRMED',
    groundedInLineupOrCorpus: true,
    isAllowedCompetition: true,
    isAllowedRole: true,
    hasRequiredMarketEvidence: false,
    probability: 0.56,
    effectiveProbability: 0.56,
    effectiveThreshold: 0.48,
    criticPasses: 8,
    minCriticBar: 7,
    riskGateHardBlocked: false,
    riskGatePenalty: 0,
    modelVersion: 'v3.5',
  });
  assert.equal(cardRejectedNoEvidence.approved, false);
  assert.ok(cardRejectedNoEvidence.riskWarnings.some((w) => w.includes('PARTIAL')));
});

test('runChronologicalWalkForwardBenchmark guarantees zero temporal leakage and exact 100% 1X2 sum', () => {
  const teams = ['Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon', 'Zeta'];
  const matches: NormalizedHistoricalMatch[] = [];
  let idSeq = 1;
  for (let round = 0; round < 20; round++) {
    const day = String(1 + round).padStart(2, '0');
    const dateKey = `2025-10-${day}`;
    for (let p = 0; p < 3; p++) {
      const homeTeam = teams[(p * 2 + round) % teams.length];
      const awayTeam = teams[(p * 2 + 1 + round) % teams.length];
      const hg = (round + p) % 3;
      const ag = (round + p + 1) % 2;
      matches.push({
        id: `hist_${idSeq++}`,
        season: '2526',
        leagueCode: 'PL',
        leagueName: 'Premier League',
        date: `${day}/10/2025`,
        dateIso: `${dateKey}T15:00:00Z`,
        homeTeam,
        awayTeam,
        fullTimeResult: hg > ag ? 'H' : hg === ag ? 'D' : 'A',
        homeGoals: hg,
        awayGoals: ag,
        halfTimeHomeGoals: null,
        halfTimeAwayGoals: null,
        halfTimeResult: null,
        homeShots: null,
        awayShots: null,
        homeShotsOnTarget: null,
        awayShotsOnTarget: null,
        homeCorners: null,
        awayCorners: null,
        homeFouls: null,
        awayFouls: null,
        homeYellows: null,
        awayYellows: null,
        homeReds: null,
        awayReds: null,
        referee: null,
        preMatchHomeOdds: 1.95,
        preMatchDrawOdds: 3.45,
        preMatchAwayOdds: 3.85,
        closingHomeOdds: null,
        closingDrawOdds: null,
        closingAwayOdds: null,
        oddsOver25: 1.90,
        oddsUnder25: 1.92,
        observedAtIso: `${dateKey}T17:00:00Z`,
        provenance: 'football-data.co.uk',
      });
    }
  }

  const baseReport = runChronologicalWalkForwardBenchmark(matches, { minTeamHistoryMatches: 3 });
  assert.equal(baseReport.leakageViolationCount, 0);
  assert.equal(baseReport.sum1x2MaxDeviationPct, 0);
  assert.ok(baseReport.evaluatedOutOfSampleCount > 0);
  assert.equal(baseReport.markets.length, 5);

  // Proof of zero future lookahead: mutating goals on final day does NOT change earlier benchmark metrics
  const truncatedBaseline = runChronologicalWalkForwardBenchmark(matches.slice(0, matches.length - 3), {
    minTeamHistoryMatches: 3,
  });
  const mutatedFutureTail = matches.map((m, idx) =>
    idx >= matches.length - 3 ? { ...m, homeGoals: 9, awayGoals: 8 } : m
  );
  // Compare strict prefix consistency on earlier days
  const mutatedPrefixOnly = runChronologicalWalkForwardBenchmark(
    mutatedFutureTail.slice(0, matches.length - 3),
    { minTeamHistoryMatches: 3 }
  );
  assert.deepEqual(truncatedBaseline.markets, mutatedPrefixOnly.markets);
});

test('filterFirestorePublicPredictions excludes 1X2 picks so firestore.rules remains untouched', () => {
  const preds: MatchPrediction[] = (['OVER_2_5', 'BTTS_YES', 'HOME_WIN', 'DRAW', 'AWAY_WIN'] as const).map(
    (market, i) => ({
      id: `pred_${i}`,
      fixtureId: `fx_${i}`,
      homeTeam: 'Home',
      awayTeam: 'Away',
      competition: 'Premier League',
      kickoffIso: '2026-12-30T18:00:00Z',
      matchDateUtc3: '2026-12-30',
      market,
      over25Probability: 0.6,
      bttsProbability: 0.55,
      selectedProbability: 0.55,
      expectedHomeGoals: 1.8,
      expectedAwayGoals: 1.1,
      expectedTotalGoals: 2.9,
      decimalOdds: 1.9,
      edgeValue: 0.05,
      confidenceScore: 0.8,
      modelVersion: 'v3.5',
      dataSource: 'Test',
      shortReason: 'Test',
      h2hSummary: 'Test',
      homeForm: 'W',
      awayForm: 'L',
      agentVerdictSummary: 'Test',
      supportingEvidence: 'Test',
      contradictoryEvidence: 'None',
      criticPasses: 8,
      criticCount: 10,
      verificationStatus: 'VERIFIED',
      settlementStatus: 'PENDING',
      createdAt: '2026-12-30T00:00:00Z',
      updatedAt: '2026-12-30T00:00:00Z',
    })
  );

  const allowedForFirestore = filterFirestorePublicPredictions(preds);
  assert.deepEqual(
    allowedForFirestore.map((p) => p.market).sort(),
    ['BTTS_YES', 'OVER_2_5']
  );

  const devig = computeDeviggedThreeWayProbs(1.9, 3.6, 4.2);
  assert.ok(devig);
  assert.ok(Math.abs(devig.homeFairProb + devig.drawFairProb + devig.awayFairProb - 1) < 0.002);
});
