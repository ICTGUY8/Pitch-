import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildActiveCompetitionCatalog,
  canSpendCrest,
  canSpendFormFallback,
  canSpendStandings,
  classifyCompetitionTier,
  classifyKickoffWindow,
  createApiFootballQuotaLedger,
  deriveRecentFormFromApiMatches,
  deriveTeamFormStatsFromFixtures,
  expandLeagueToOddsSportKey,
  getDefaultLeaguePrior,
  selectBalancedPlayerFixtures,
  selectBalancedShortlist,
} from './coordinatorEngine.ts';
import { buildCandidatePredictions } from './poissonEngine.ts';
import type { FootballFixture, MatchPrediction } from '../types/pitch.ts';

function makeFx(overrides: Partial<FootballFixture> = {}): FootballFixture {
  const ko = overrides.kickoffIso ?? '2026-12-23T15:00:00Z';
  return {
    id: 'fx_1',
    source: 'API-Football',
    externalMatchId: 'fx_1',
    competition: 'Premier League',
    homeTeam: 'Alpha FC',
    awayTeam: 'Beta FC',
    kickoffIso: ko,
    kickoffEpochMs: Date.parse(ko),
    retrievedAtIso: ko,
    freshnessMinutes: 5,
    matchStatus: 'SCHEDULED',
    homeGoals: null,
    awayGoals: null,
    homeAvgGoalsScored: 1.8,
    homeAvgGoalsConceded: 1.2,
    awayAvgGoalsScored: 1.5,
    awayAvgGoalsConceded: 1.4,
    leagueAvgGoals: 2.75,
    homeXg: null,
    awayXg: null,
    over25Odds: null,
    bttsYesOdds: null,
    oddsSource: null,
    oddsAgeMinutes: 0,
    sampleSizeMatches: 10,
    createdAt: ko,
    updatedAt: ko,
    ...overrides,
  };
}

function makePred(overrides: Partial<MatchPrediction> = {}): MatchPrediction {
  return {
    id: 'p_1',
    fixtureId: 'fx_1',
    homeTeam: 'Alpha FC',
    awayTeam: 'Beta FC',
    competition: 'Premier League',
    kickoffIso: '2026-12-23T15:00:00Z',
    matchDateUtc3: '2026-12-23',
    market: 'OVER_2_5',
    over25Probability: 0.62,
    bttsProbability: 0.58,
    selectedProbability: 0.62,
    expectedHomeGoals: 1.7,
    expectedAwayGoals: 1.3,
    expectedTotalGoals: 3.0,
    decimalOdds: 1.75,
    hasLiveBookmakerOdds: false,
    edgeValue: 0.08,
    confidenceScore: 0.72,
    modelVersion: 'v-test',
    dataSource: 'Test',
    shortReason: 'Test',
    h2hSummary: 'Test',
    homeForm: 'WWDWW',
    awayForm: 'WDLWW',
    agentVerdictSummary: 'Test',
    supportingEvidence: 'Test',
    contradictoryEvidence: 'Test',
    verificationStatus: 'PENDING_REVIEW',
    settlementStatus: 'PENDING',
    createdAt: '2026-12-23T10:00:00Z',
    updatedAt: '2026-12-23T10:00:00Z',
    ...overrides,
  };
}

describe('coordinatorEngine', () => {
  it('tiers global competitions T1–T5 accurately without misclassifying regional leagues', () => {
    assert.equal(classifyCompetitionTier('Premier League').tier, 1);
    assert.equal(classifyCompetitionTier('UEFA Champions League').tier, 1);
    assert.equal(classifyCompetitionTier('La Liga').tier, 1);
    assert.equal(classifyCompetitionTier('Premier League Egypt').tier, 4);
    assert.equal(classifyCompetitionTier('ALGERIA: Ligue 1').tier, 4);
    assert.equal(classifyCompetitionTier('MAURITANIA: Ligue 1').tier, 4);
    assert.equal(classifyCompetitionTier('DR CONGO: Ligue 1').tier, 4);
    assert.equal(classifyCompetitionTier('BENIN: Ligue 1').tier, 4);
    assert.equal(classifyCompetitionTier('SENEGAL: Ligue 1').tier, 4);
    assert.equal(classifyCompetitionTier('SIERRA LEONE: Premier League').tier, 4);
    assert.equal(classifyCompetitionTier('ENGLAND: Premier League').tier, 1);
    assert.equal(classifyCompetitionTier('FRANCE: Ligue 1').tier, 1);
    assert.equal(classifyCompetitionTier('Eredivisie').tier, 2);
    assert.equal(classifyCompetitionTier('2. Bundesliga').tier, 2);
    assert.equal(classifyCompetitionTier('FA Cup', 'Cup').tier, 3);
    assert.equal(classifyCompetitionTier('Copa Libertadores').tier, 3);
    assert.equal(classifyCompetitionTier('Major League Soccer').tier, 3);
    assert.equal(classifyCompetitionTier('Albanian Superliga').tier, 2);
    assert.equal(classifyCompetitionTier('UEFA Conference League').tier, 2);
    assert.equal(classifyCompetitionTier('BELGIUM: Jupiler Pro League').tier, 2);
    assert.equal(classifyCompetitionTier('PORTUGAL: Liga Portugal').tier, 2);
    assert.equal(classifyCompetitionTier('SCOTLAND: Premiership').tier, 2);
    assert.equal(classifyCompetitionTier('MALAYSIA: Super League').tier, 4);
    assert.equal(classifyCompetitionTier('ZAMBIA: Super League').tier, 4);
    assert.equal(classifyCompetitionTier('INDONESIA: Super League').tier, 4);
    assert.equal(classifyCompetitionTier('SRI LANKA: Super League - Championship Group').tier, 4);
    assert.equal(classifyCompetitionTier('NORTHERN IRELAND: NIFL Championship').tier, 4);
    assert.equal(classifyCompetitionTier('SCOTLAND: Championship').tier, 4);
    assert.equal(classifyCompetitionTier('PORTUGAL: Liga Portugal 2').tier, 4);
    assert.equal(classifyCompetitionTier('Lithuanian A Lyga').tier, 4);
    assert.equal(classifyCompetitionTier('Premier League U21').tier, 5);
    assert.equal(classifyCompetitionTier('Club Friendlies').tier, 5);
  });

  it('buckets fixtures into UTC+3 kickoff windows accurately', () => {
    const today = '2026-12-23';
    assert.equal(classifyKickoffWindow('2026-12-23T06:00:00Z', today), 'EARLY'); // 09:00 UTC+3
    assert.equal(classifyKickoffWindow('2026-12-23T09:30:00Z', today), 'EARLY'); // 12:30 UTC+3 (<14:00 excluded)
    assert.equal(classifyKickoffWindow('2026-12-23T10:00:00Z', today), 'EARLY'); // 13:00 UTC+3 (<14:00 excluded)
    assert.equal(classifyKickoffWindow('2026-12-23T11:00:00Z', today), 'MIDDAY'); // 14:00 UTC+3
    assert.equal(classifyKickoffWindow('2026-12-23T11:30:00Z', today), 'MIDDAY'); // 14:30 UTC+3
    assert.equal(classifyKickoffWindow('2026-12-23T16:00:00Z', today), 'PRIME'); // 19:00 UTC+3
    assert.equal(classifyKickoffWindow('2026-12-23T19:30:00Z', today), 'LATE'); // 22:30 UTC+3
    assert.equal(classifyKickoffWindow('2026-12-23T20:59:00Z', today), 'LATE'); // 23:59 UTC+3
    assert.equal(classifyKickoffWindow('2026-12-23T22:00:00Z', today), 'HORIZON'); // 2026-12-24 01:00 UTC+3
  });

  it('protects reserved player-market quota floors on the 100/day free tier', () => {
    const ledger = createApiFootballQuotaLedger(99);
    assert.ok(ledger.standingsBudget > 0 && ledger.standingsBudget <= 3);
    assert.ok(ledger.formFallbackBudget > 0 && ledger.formFallbackBudget <= 2);
    assert.ok(ledger.crestBudget <= 1);
    assert.equal(ledger.playerLineupsFloor, 28);
    assert.equal(canSpendStandings(ledger, 28), false);
    assert.equal(canSpendFormFallback(ledger, 28), false);
    assert.equal(canSpendCrest(ledger, 33), false);
    assert.equal(canSpendStandings(ledger, 50), true);
  });

  it('derives real recent-form splits from local fixtures and API-Football match lists', () => {
    const history: FootballFixture[] = [
      makeFx({ id: 'h1', matchStatus: 'FINISHED', homeTeam: 'Alpha FC', awayTeam: 'X FC', homeGoals: 3, awayGoals: 1, kickoffIso: '2026-12-20T15:00:00Z' }),
      makeFx({ id: 'h2', matchStatus: 'FINISHED', homeTeam: 'Y FC', awayTeam: 'Alpha FC', homeGoals: 1, awayGoals: 2, kickoffIso: '2026-12-16T15:00:00Z' }),
      makeFx({ id: 'h3', matchStatus: 'FINISHED', homeTeam: 'Alpha FC', awayTeam: 'Z FC', homeGoals: 1, awayGoals: 1, kickoffIso: '2026-12-12T15:00:00Z' }),
    ];
    const localStats = deriveTeamFormStatsFromFixtures('Alpha FC', history);
    assert.ok(localStats);
    assert.equal(localStats.totalPlayed, 3);
    assert.equal(localStats.homeScoredAvg, 2); // (3 + 1) / 2
    assert.equal(localStats.awayScoredAvg, 2);
    assert.equal(localStats.form, 'DWW');

    const apiStats = deriveRecentFormFromApiMatches(10, [
      { teams: { home: { id: 10 }, away: { id: 20 } }, goals: { home: 2, away: 0 } },
      { teams: { home: { id: 30 }, away: { id: 10 } }, goals: { home: 2, away: 1 } },
    ]);
    assert.ok(apiStats);
    assert.equal(apiStats.totalPlayed, 2);
    assert.equal(apiStats.homeScoredAvg, 2);
    assert.equal(apiStats.awayConcededAvg, 2);
  });

  it('selects balanced 1 & 2 shortlist across kickoff windows and tiers before confidence fill', () => {
    const cands: MatchPrediction[] = [
      makePred({ id: 'e1', fixtureId: 'fx_e1', kickoffWindow: 'EARLY', competitionTier: 4, competition: 'J1 League', confidenceScore: 0.65, selectedProbability: 0.56 }),
      makePred({ id: 'e1_dup', fixtureId: 'fx_e1', market: 'BTTS_YES', kickoffWindow: 'EARLY', competitionTier: 4, competition: 'J1 League', confidenceScore: 0.55, selectedProbability: 0.52 }),
      makePred({ id: 'm1', fixtureId: 'fx_m1', kickoffWindow: 'MIDDAY', competitionTier: 3, competition: 'FA Cup', confidenceScore: 0.67, selectedProbability: 0.57 }),
      makePred({ id: 'l1', fixtureId: 'fx_l1', kickoffWindow: 'LATE', competitionTier: 2, competition: 'Primeira Liga', confidenceScore: 0.68, selectedProbability: 0.58 }),
      ...Array.from({ length: 12 }, (_, i) =>
        makePred({
          id: `p_${i}`,
          fixtureId: `fx_p_${i}`,
          kickoffWindow: 'PRIME',
          competitionTier: 1,
          competition: 'Premier League',
          confidenceScore: 0.85 - i * 0.005,
          selectedProbability: 0.66 - i * 0.005,
        })
      ),
    ];
    const picked = selectBalancedShortlist(cands, { maxShortlist: 10, perWindowGuarantee: 2, perTierGuarantee: 2, softPerLeagueOnPass1: 3 });
    const ids = new Set(picked.map((x) => x.id));
    assert.equal(picked.length, 10);
    assert.equal(ids.has('e1'), true, 'EARLY window pick guaranteed');
    assert.equal(ids.has('e1_dup'), false, 'Duplicate fixture market excluded');
    assert.equal(ids.has('m1'), true, 'MIDDAY window pick guaranteed');
    assert.equal(ids.has('l1'), true, 'LATE window pick guaranteed');
    assert.equal(ids.has('p_0'), true, 'Top confidence PRIME pick guaranteed');
  });

  it('balances player pipeline fixtures across windows up to 40', () => {
    const fixtures = [
      makeFx({ id: 'short_1', kickoffWindow: 'PRIME', competition: 'Premier League' }),
      makeFx({ id: 'early_1', kickoffWindow: 'EARLY', competition: 'J1 League' }),
      makeFx({ id: 'late_1', kickoffWindow: 'LATE', competition: 'Liga MX' }),
    ];
    const picked = selectBalancedPlayerFixtures(fixtures, new Set(['short_1']), Date.parse('2026-12-23T00:00:00Z'), 40);
    assert.equal(picked[0].id, 'short_1');
    assert.equal(picked.length, 3);
  });

  it('maps expanded global and cup leagues to The Odds API sport keys accurately', () => {
    assert.equal(expandLeagueToOddsSportKey('FA Cup'), 'soccer_fa_cup');
    assert.equal(expandLeagueToOddsSportKey('Copa del Rey'), 'soccer_spain_copa_del_rey');
    assert.equal(expandLeagueToOddsSportKey('2. Bundesliga'), 'soccer_germany_bundesliga2');
    assert.equal(expandLeagueToOddsSportKey('Bundesliga'), 'soccer_germany_bundesliga');
    assert.equal(expandLeagueToOddsSportKey('Serie A Brazil'), 'soccer_brazil_campeonato');
    assert.equal(expandLeagueToOddsSportKey('Serie A'), 'soccer_italy_serie_a');
    assert.equal(expandLeagueToOddsSportKey('UEFA Europa Conference League'), 'soccer_uefa_europa_conference_league');
  });

  it('rejects fabricated LEAGUE_PRIOR_WITH_NEWS fixtures while keeping real RECENT_FORM active', () => {
    const prior = getDefaultLeaguePrior(3);
    const cupFxNoStats = makeFx({
      competition: 'Copa del Rey',
      sampleSizeMatches: 0,
      statsBasis: 'LEAGUE_PRIOR_WITH_NEWS',
      ...prior,
    });
    assert.deepEqual(buildCandidatePredictions(cupFxNoStats, 0.50, 0.48, 'v-test'), []);

    const cupFxRealForm = makeFx({
      competition: 'Copa del Rey',
      sampleSizeMatches: 5,
      statsBasis: 'RECENT_FORM',
      homeAvgGoalsScored: 1.8,
      homeAvgGoalsConceded: 1.1,
      awayAvgGoalsScored: 1.4,
      awayAvgGoalsConceded: 1.5,
    });
    const cands = buildCandidatePredictions(cupFxRealForm, 0.50, 0.48, 'v-test');
    assert.ok(cands.length >= 1);
    assert.equal(cands[0].statsBasis, 'RECENT_FORM');
  });

  it('builds dynamic active competition catalog preserving flagships and ordering active cups/minor leagues', () => {
    const catalog = buildActiveCompetitionCatalog(
      ['Premier League (PL)', 'La Liga (PD)', 'Bundesliga (BL1)', 'Serie A (SA)', 'Ligue 1 (FL1)', 'UEFA Champions League (CL)'],
      [makeFx({ competition: 'Copa del Rey' }), makeFx({ competition: 'Lithuanian A Lyga' }), makeFx({ competition: 'Premier League' })],
      [makePred({ competition: 'Copa del Rey', verificationStatus: 'VERIFIED' })]
    );
    assert.ok(catalog.includes('Copa del Rey'));
    assert.ok(catalog.includes('Lithuanian A Lyga'));
    assert.equal(catalog.filter((c) => /premier league/i.test(c)).length, 1, 'Must deduplicate flagship competition');
    assert.ok(catalog.indexOf('Copa del Rey') < catalog.indexOf('Lithuanian A Lyga'), 'Verified pick competition should precede scheduled-only league');
  });
});
