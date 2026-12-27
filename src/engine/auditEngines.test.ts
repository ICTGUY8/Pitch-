import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  fuseFixturesWithStatsAndOdds,
  normalizeTeamName,
  teamsEquivalent,
} from './fixtureFusion.ts';
import {
  MAX_PUBLIC_ODDS,
  MIN_PUBLIC_ODDS,
  buildCandidatePredictions,
  isWithinOddsBand,
} from './poissonEngine.ts';
import {
  evaluateHighlyRecommendedPick,
  generateSpecialCombinations,
  getSpecialCriticTier,
  isHighlyRecommendedPick,
  isSpecialsQualifiedPick,
} from './oddsCombinationEngine.ts';
import {
  buildSafeFootballDataWindow,
  cleanSecretToken,
  isSpecialCombination,
  mergeByIdPreferSettled,
  mergePostMortemLessons,
  mergePostMortemMemory,
} from './footballDataHelpers.ts';
import {
  evaluatePerformance,
  settleCombination,
  settlePrediction,
} from './performanceEvaluator.ts';
import { sanitizePublicCopy } from '../utils/formatting.ts';
import type {
  FootballFixture,
  MatchPrediction,
  PlayerAttackerPrediction,
  PlayerCardPrediction,
} from '../types/pitch.ts';

function makeFixture(overrides: Partial<FootballFixture> = {}): FootballFixture {
  const kickoffIso = '2026-12-25T15:00:00Z';
  return {
    id: 'fx_1',
    source: 'TestFeed',
    externalMatchId: 'ext_1',
    competition: 'Premier League',
    homeTeam: 'Arsenal',
    awayTeam: 'Chelsea',
    kickoffIso,
    kickoffEpochMs: Date.parse(kickoffIso),
    retrievedAtIso: kickoffIso,
    freshnessMinutes: 5,
    matchStatus: 'SCHEDULED',
    homeGoals: null,
    awayGoals: null,
    homeAvgGoalsScored: 2.4,
    homeAvgGoalsConceded: 1.4,
    awayAvgGoalsScored: 1.9,
    awayAvgGoalsConceded: 1.7,
    leagueAvgGoals: 2.8,
    homeXg: null,
    awayXg: null,
    over25Odds: null,
    bttsYesOdds: null,
    oddsSource: null,
    oddsAgeMinutes: 5,
    sampleSizeMatches: 18,
    createdAt: kickoffIso,
    updatedAt: kickoffIso,
    ...overrides,
  };
}

describe('fixtureFusion', () => {
  it('transliterates non-decomposing Latin letters consistently', () => {
    assert.equal(normalizeTeamName('Bodø/Glimt'), normalizeTeamName('Bodo Glimt'));
    assert.equal(normalizeTeamName('ŁKS Łódź'), normalizeTeamName('LKS Lodz'));
    assert.equal(normalizeTeamName('FC København'), normalizeTeamName('FC Kobenhavn'));
  });

  it('rejects reserve/youth/women false matches while keeping valid aliases', () => {
    assert.equal(teamsEquivalent('Real Madrid', 'Real Madrid Castilla'), false);
    assert.equal(teamsEquivalent('Arsenal', 'Arsenal Women'), false);
    assert.equal(teamsEquivalent('Manchester United', 'Man Utd'), true);
    assert.equal(teamsEquivalent('FC Internazionale', 'Inter Milan'), true);
    assert.equal(teamsEquivalent('Coventry City', 'Coventry'), true);
    assert.equal(teamsEquivalent('Heart of Midlothian', 'Hearts'), true);
    assert.equal(teamsEquivalent('Manchester City', 'Manchester United'), false);
  });

  it('never regresses FINISHED fixtures back to LIVE or SCHEDULED and merges form', () => {
    const finished = makeFixture({
      matchStatus: 'FINISHED',
      homeGoals: 3,
      awayGoals: 1,
      homeForm: 'WWWWW',
    });
    const staleLive = makeFixture({
      matchStatus: 'LIVE',
      homeGoals: 1,
      awayGoals: 0,
      awayForm: 'LDWLL',
    });
    const fused = fuseFixturesWithStatsAndOdds([finished], [staleLive]);
    assert.equal(fused[0].matchStatus, 'FINISHED');
    assert.equal(fused[0].homeForm, 'WWWWW');
    assert.equal(fused[0].awayForm, 'LDWLL');
  });
});

describe('poissonEngine', () => {
  it('keeps high-probability model-only candidates inside the public odds band', () => {
    const highScoring = makeFixture({
      homeAvgGoalsScored: 3.4,
      homeAvgGoalsConceded: 2.2,
      awayAvgGoalsScored: 2.8,
      awayAvgGoalsConceded: 2.5,
      leagueAvgGoals: 3.2,
      over25Odds: null,
      bttsYesOdds: null,
    });
    const candidates = buildCandidatePredictions(highScoring, 0.5, 0.5, 'v-test');
    assert.ok(candidates.length >= 1, 'Expected at least one strong model-only candidate');
    for (const c of candidates) {
      assert.equal(isWithinOddsBand(c.decimalOdds), true);
      assert.ok(c.decimalOdds >= MIN_PUBLIC_ODDS && c.decimalOdds <= MAX_PUBLIC_ODDS);
    }
  });
});

describe('oddsCombinationEngine', () => {
  it('generates unique combination IDs even on rapid consecutive runs', () => {
    const basePred = (i: number): MatchPrediction => ({
      id: `pred_${i}`,
      fixtureId: `fx_${i}`,
      homeTeam: `Home ${i}`,
      awayTeam: `Away ${i}`,
      competition: `League ${i}`,
      kickoffIso: '2026-12-25T15:00:00Z',
      matchDateUtc3: '2026-12-25',
      market: i % 2 === 0 ? 'OVER_2_5' : 'BTTS_YES',
      over25Probability: 0.62,
      bttsProbability: 0.61,
      selectedProbability: 0.62,
      expectedHomeGoals: 1.8,
      expectedAwayGoals: 1.3,
      expectedTotalGoals: 3.1,
      decimalOdds: 1.75,
      hasLiveBookmakerOdds: true,
      edgeValue: 0.085,
      confidenceScore: 0.78,
      modelVersion: 'v-test',
      dataSource: 'Test',
      shortReason: 'Strong attacking splits.',
      h2hSummary: 'High scoring history.',
      homeForm: 'WWDWW',
      awayForm: 'WLWDW',
      agentVerdictSummary: 'Verified.',
      supportingEvidence: 'Verified league standings across 18 matches and live bookmaker pricing.',
      supportingClaims: [
        { claim: 'Home averages 2.1 GF/g across 18 matches.', source: 'League Standings' },
        { claim: 'Live bookmaker line confirms +8.5% expected value.', source: 'Market Line Feed' },
      ],
      contradictoryEvidence: 'Minor risk',
      criticPasses: 10,
      criticCount: 10,
      statsBasis: 'LEAGUE_STANDINGS',
      verificationStatus: 'VERIFIED',
      settlementStatus: 'PENDING',
      isAboveThreshold: true,
      thresholdMargin: 0.1,
      createdAt: '2026-12-25T10:00:00Z',
      updatedAt: '2026-12-25T10:00:00Z',
    });
    const preds = [1, 2, 3, 4, 5].map(basePred);
    const specA = generateSpecialCombinations(preds);
    const specB = generateSpecialCombinations(preds);
    const allIds = [...specA, ...specB].map((c) => c.id);
    assert.ok(allIds.length > 0);
    assert.equal(new Set(allIds).size, allIds.length);
    for (const slip of specA) {
      assert.equal(isSpecialCombination(slip), true);
    }

    // Specials eligibility & tier grouping: <7/10 rejected, 7/10 accepted in STANDARD, 8-10/10 in ELITE
    assert.equal(isSpecialsQualifiedPick({ ...basePred(9), criticPasses: 6 }), false);
    assert.equal(isSpecialsQualifiedPick({ ...basePred(9), criticPasses: 7 }), true);
    assert.equal(isSpecialsQualifiedPick({ ...basePred(9), criticPasses: 9 }), true);
    assert.equal(getSpecialCriticTier({ ...basePred(9), criticPasses: 6 }), 'EXCLUDED');
    assert.equal(getSpecialCriticTier({ ...basePred(9), criticPasses: 7 }), 'STANDARD');
    assert.equal(getSpecialCriticTier({ ...basePred(9), criticPasses: 8 }), 'ELITE');
    assert.equal(getSpecialCriticTier({ ...basePred(9), criticPasses: 10 }), 'ELITE');

    assert.equal(isSpecialsQualifiedPick({ ...basePred(10), edgeValue: -0.02 }), false);
    assert.equal(isSpecialsQualifiedPick({ ...basePred(11), hasLiveBookmakerOdds: false }), false);
    assert.equal(isSpecialsQualifiedPick({ ...basePred(12), statsBasis: 'LEAGUE_PRIOR_WITH_NEWS' }), false);
    assert.equal(isSpecialsQualifiedPick(basePred(13)), true);

    // Multi-signal Highly Recommended: 7/10 pick backed by real data + devigged +EV + judge confidence + voters earns Highly Recommended
    const sevenTenRecommended: MatchPrediction = {
      ...basePred(20),
      criticPasses: 7,
      criticCount: 10,
      dataSampleSize: 14,
      edgeValue: 0.068,
      fairEdgeValue: 0.065,
      confidenceScore: 0.79,
      voterSummary: { approvals: 7, cautions: 1, rejections: 0, totalVotes: 8 },
    };
    const recOk = evaluateHighlyRecommendedPick(sevenTenRecommended);
    assert.equal(recOk.isRecommended, true);
    assert.equal(isHighlyRecommendedPick(sevenTenRecommended), true);
    assert.ok(recOk.reasons.some((r) => r.includes('Voters 7/8 approved')));

    // Voter rejection or weak/thin data must block Highly Recommended even on an 8-10/10 pick
    assert.equal(
      isHighlyRecommendedPick({
        ...sevenTenRecommended,
        criticPasses: 9,
        voterSummary: { approvals: 5, cautions: 2, rejections: 1, totalVotes: 8 },
      }),
      false
    );
    assert.equal(
      isHighlyRecommendedPick({
        ...sevenTenRecommended,
        criticPasses: 10,
        dataSampleSize: 2,
      }),
      false
    );
    assert.equal(
      isHighlyRecommendedPick({
        ...sevenTenRecommended,
        criticPasses: 10,
        edgeValue: 0.01,
      }),
      false
    );

    const comboTestList = generateSpecialCombinations([
      { ...basePred(14), criticPasses: 7 },
      { ...basePred(15), criticPasses: 9 },
    ]);
    assert.ok(comboTestList.length > 0);
  });
});

describe('performanceEvaluator', () => {
  it('computes calibrationError strictly over picks with probabilities and excludes retroactive replays', () => {
    const matchFx = makeFixture({ matchStatus: 'FINISHED', homeGoals: 2, awayGoals: 1 });
    const pendingMatch: MatchPrediction = {
      id: 'p1',
      fixtureId: 'fx_1',
      homeTeam: 'Arsenal',
      awayTeam: 'Chelsea',
      competition: 'Premier League',
      kickoffIso: '2026-12-25T15:00:00Z',
      matchDateUtc3: '2026-12-25',
      market: 'OVER_2_5',
      over25Probability: 0.8,
      bttsProbability: 0.6,
      selectedProbability: 0.8,
      expectedHomeGoals: 1.9,
      expectedAwayGoals: 1.2,
      expectedTotalGoals: 3.1,
      decimalOdds: 1.8,
      edgeValue: 0.44,
      confidenceScore: 0.8,
      modelVersion: 'v-test',
      dataSource: 'Test',
      shortReason: 'Test',
      h2hSummary: 'Test',
      homeForm: 'WWW',
      awayForm: 'WDW',
      agentVerdictSummary: 'Test',
      supportingEvidence: 'Test',
      contradictoryEvidence: 'Test',
      verificationStatus: 'VERIFIED',
      settlementStatus: 'PENDING',
      createdAt: '2026-12-25T10:00:00Z',
      updatedAt: '2026-12-25T10:00:00Z',
    };
    const settledMatch = settlePrediction(pendingMatch, matchFx);
    assert.equal(settledMatch.settlementStatus, 'WON');

    const cardNoProb = {
      id: 'c1',
      fixtureId: 'fx_1',
      homeTeam: 'Arsenal',
      awayTeam: 'Chelsea',
      competition: 'Premier League',
      kickoffIso: '2026-12-25T15:00:00Z',
      matchDateUtc3: '2026-12-25',
      playerName: 'Declan Rice',
      playerTeam: 'Arsenal',
      position: 'Midfielder',
      confirmedStarter: true,
      lineupStatus: 'CONFIRMED',
      bookingAngle: 'High duel volume in midfield.',
      verificationStatus: 'VERIFIED',
      settlementStatus: 'LOST',
      publishedBeforeKickoff: true,
      createdAt: '2026-12-25T10:00:00Z',
      updatedAt: '2026-12-25T17:00:00Z',
    } as PlayerCardPrediction;

    const retroactiveAttacker = {
      id: 'a1',
      fixtureId: 'fx_1',
      homeTeam: 'Arsenal',
      awayTeam: 'Chelsea',
      competition: 'Premier League',
      kickoffIso: '2026-12-25T15:00:00Z',
      matchDateUtc3: '2026-12-25',
      playerName: 'Bukayo Saka',
      playerTeam: 'Arsenal',
      position: 'Forward',
      marketType: 'SCORE_OR_ASSIST',
      confirmedStarter: true,
      lineupStatus: 'CONFIRMED',
      flairAngle: 'Key winger involvement.',
      goalAssistProbability: 0.65,
      verificationStatus: 'VERIFIED',
      settlementStatus: 'WON',
      publishedBeforeKickoff: true,
      wasRetroactiveReplay: true,
      createdAt: '2026-12-25T10:00:00Z',
      updatedAt: '2026-12-25T17:00:00Z',
    } as PlayerAttackerPrediction & { wasRetroactiveReplay?: boolean };

    const perf = evaluatePerformance([settledMatch], [], [cardNoProb], [retroactiveAttacker]);
    assert.equal(perf.attackerSettledCount, 0, 'Retroactive attacker replay must be excluded');
    // Only settledMatch (prob 0.8, outcome 1.0) contributes to Brier/calibrationError -> |0.8 - 1.0| = 0.2
    assert.ok(Math.abs(perf.calibrationError - 0.2) < 1e-6);

    const settledCombo = settleCombination(
      {
        id: 'combo_1',
        targetGroup: '3',
        rangeGroup: '3x',
        combinedOdds: 1.8,
        jointProbability: 0.8,
        riskRating: 'LOW',
        verificationStatus: 'VERIFIED',
        settlementStatus: 'PENDING',
        selectionCount: 1,
        selections: [
          {
            predictionId: 'p1',
            fixtureId: 'fx_1',
            matchLabel: 'Arsenal vs Chelsea',
            competition: 'Premier League',
            kickoffIso: '2026-12-25T15:00:00Z',
            market: 'OVER_2_5',
            decimalOdds: 1.8,
            probability: 0.8,
          },
        ],
        bookmakerSource: 'Test',
        oddsTimestampIso: '2026-12-25T15:00:00Z',
        createdAt: '2026-12-25T10:00:00Z',
        updatedAt: '2026-12-25T10:00:00Z',
      },
      new Map([[settledMatch.id, settledMatch]])
    );
    assert.equal(settledCombo.settlementStatus, 'WON');
  });
});

describe('sanitizePublicCopy', () => {
  it('preserves free agent phrasing and produces clean guarantee wording', () => {
    assert.equal(sanitizePublicCopy('Signed as a free agent after review.'), 'Signed as a free agent after review.');
    assert.equal(sanitizePublicCopy('Internal agent approved this pick.'), 'Internal reviewer approved this pick.');
    assert.equal(sanitizePublicCopy('Nothing can guarantee goals.'), 'Nothing can confirm goals.');
    assert.equal(sanitizePublicCopy('A guaranteed win is unlikely.'), 'A strong lean is unlikely.');
  });
});

describe('footballDataHelpers', () => {
  it('cleans tokens consistently by stripping quotes, headers, and whitespace', () => {
    assert.equal(cleanSecretToken('  "Bearer abc123\r\n"  '), 'abc123');
    assert.equal(cleanSecretToken("X-Auth-Token: 'fd_token_99'"), 'fd_token_99');
    assert.equal(cleanSecretToken('x-apisports-key=xyz'), 'xyz');
    assert.equal(cleanSecretToken('   \n  '), null);
  });

  it('builds a safe inclusive football-data.org v4 window capped at today (UTC+3)', () => {
    const now = Date.parse('2026-12-22T12:00:00Z');
    const win = buildSafeFootballDataWindow(now);
    assert.equal(win.dateFrom, '2026-12-16');
    assert.equal(win.dateTo, '2026-12-22');
    const spanDays = (Date.parse(win.dateTo) - Date.parse(win.dateFrom)) / (24 * 3_600_000);
    assert.equal(spanDays, 6);
  });

  it('deduplicates Post-Mortem lessons and merges permanent memory without losing history', () => {
    const mergedLessons = mergePostMortemLessons(
      [
        {
          id: 'l2',
          market: 'OVER_2_5',
          outcomeType: 'WIN_SIGNAL',
          summary: 'High combined shot volume',
          sourcePredictionId: 'p1',
          modelUsed: 'gemini-2.5-pro',
          createdAt: '2026-12-22T12:00:00Z',
        },
      ],
      [
        {
          id: 'l1',
          market: 'OVER_2_5',
          outcomeType: 'WIN_SIGNAL',
          summary: 'Old phrasing',
          sourcePredictionId: 'p1',
          modelUsed: 'gemini-2.5-flash',
          createdAt: '2026-12-21T12:00:00Z',
        },
        {
          id: 'l3',
          market: 'BTTS_YES',
          outcomeType: 'LOSS_WARNING',
          summary: 'Low away xG trap',
          sourcePredictionId: 'p2',
          modelUsed: 'gpt-4.1',
          createdAt: '2026-12-20T12:00:00Z',
        },
      ]
    );
    assert.equal(mergedLessons.length, 2);
    assert.equal(mergedLessons[0].summary, 'High combined shot volume');

    const mem = mergePostMortemMemory(
      {
        lastAnalyzedIso: '2026-12-21T00:00:00Z',
        analyzedPredictionIds: ['p1'],
        over25WinSignals: [],
        over25LossWarnings: [],
        bttsWinSignals: [],
        bttsLossWarnings: [],
        cardsWinSignals: [],
        cardsLossWarnings: [],
        attackerWinSignals: [],
        attackerLossWarnings: [],
        lessons: [mergedLessons[1]],
        calibrationHistory: [],
        providerContributions: [],
        lastSummary: 'local',
      },
      {
        lastAnalyzedIso: '2026-12-22T00:00:00Z',
        analyzedPredictionIds: ['p2'],
        lessons: [mergedLessons[0]],
        lastSummary: 'cloud',
      }
    );
    assert.deepEqual(new Set(mem.analyzedPredictionIds), new Set(['p1', 'p2']));
    assert.equal(mem.lastSummary, 'cloud');
    assert.equal(mem.over25WinSignals[0], 'High combined shot volume');
    assert.equal(mem.bttsLossWarnings[0], 'Low away xG trap');
  });

  it('preserves settled results immutably and identifies Special combinations only', () => {
    const merged = mergeByIdPreferSettled(
      [
        { id: '1', settlementStatus: 'WON', updatedAt: '2026-12-20T10:00:00Z' },
        { id: '2', settlementStatus: 'PENDING', updatedAt: '2026-12-20T10:00:00Z' },
      ],
      [
        { id: '1', settlementStatus: 'PENDING', updatedAt: '2026-12-22T10:00:00Z' },
        { id: '2', settlementStatus: 'LOST', updatedAt: '2026-12-21T10:00:00Z' },
        { id: '3', settlementStatus: 'PENDING', updatedAt: '2026-12-22T10:00:00Z' },
      ]
    );
    const byId = new Map(merged.map((m) => [m.id, m]));
    assert.equal(byId.get('1')?.settlementStatus, 'WON');
    assert.equal(byId.get('2')?.settlementStatus, 'LOST');
    assert.equal(byId.get('3')?.settlementStatus, 'PENDING');
    assert.equal(isSpecialCombination({ id: 'special_1', combinationKind: 'SPECIAL' }), true);
    assert.equal(isSpecialCombination({ id: 'special_2' }), true);
    assert.equal(isSpecialCombination({ id: 'combo_1' }), false);
  });

  it('teamsEquivalent links UK Championship, Belgium, and Portugal short names without merging city rivals', async () => {
    const { teamsEquivalent } = await import('./fixtureFusion');
    const { resolveFotMobLeagueEntry } = await import('./fotmobParser');

    assert.equal(teamsEquivalent('Hull', 'Hull City'), true);
    assert.equal(teamsEquivalent('Ipswich', 'Ipswich Town'), true);
    assert.equal(teamsEquivalent('Cardiff', 'Cardiff City'), true);
    assert.equal(teamsEquivalent('Lincoln', 'Lincoln City'), true);
    assert.equal(teamsEquivalent('Bolton', 'Bolton Wanderers'), true);
    assert.equal(teamsEquivalent('Charlton', 'Charlton Athletic'), true);
    assert.equal(teamsEquivalent('QPR', 'Queens Park Rangers'), true);
    assert.equal(teamsEquivalent('Estrela', 'Estrela da Amadora'), true);
    assert.equal(teamsEquivalent('Sporting Clube de Portugal', 'Sporting CP'), true);
    assert.equal(teamsEquivalent('St. Liege', 'Standard Liege'), true);
    assert.equal(teamsEquivalent('Royale Union SG', 'Union St.Gilloise'), true);

    assert.equal(teamsEquivalent('Manchester United', 'Manchester City'), false);
    assert.equal(teamsEquivalent('Bristol City', 'Bristol Rovers'), false);
    assert.equal(teamsEquivalent('Sheffield United', 'Sheffield Wednesday'), false);
    assert.equal(teamsEquivalent('Dundee', 'Dundee United'), false);

    assert.equal(resolveFotMobLeagueEntry('PORTUGAL: Liga Portugal')?.id, 61);
    assert.equal(resolveFotMobLeagueEntry('PORTUGAL: Liga Portugal 2'), null);
  });
});
