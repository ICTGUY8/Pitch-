import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { PlayerAttackerPrediction, PlayerCardPrediction } from '../types/pitch';
import { selectStrongestCardTabContenders, sortMajorLeaguesFirst } from './cardContenderScreener';
import {
  PUBLIC_ACCOUNTING_START_DATE,
  computeGroundedBookingProbability,
  getYellowCardRoleTier,
  hasStrictCardDisciplinaryEvidence,
  isAllowedYellowCardCompetition,
  isStrictCardContenderPosition,
} from './dailyWindowAndCardRules';
import {
  parseFotMobMatchHeatmaps,
  resolveFotMobLeagueEntry,
  resolveFotMobLineupTacticalSlots,
} from './fotmobParser';
import { filterPublicAccountingRecords } from './performanceEvaluator';

function makeCard(overrides: Partial<PlayerCardPrediction>): PlayerCardPrediction {
  return {
    id: overrides.id ?? 'c1',
    fixtureId: overrides.fixtureId ?? 'fx1',
    homeTeam: overrides.homeTeam ?? 'Arsenal',
    awayTeam: overrides.awayTeam ?? 'Chelsea',
    competition: overrides.competition ?? 'ENGLAND: Premier League',
    kickoffIso: overrides.kickoffIso ?? '2026-12-27T16:30:00Z',
    matchDateUtc3: overrides.matchDateUtc3 ?? '2026-12-27',
    playerName: overrides.playerName ?? 'Player A',
    playerTeam: overrides.playerTeam ?? 'Arsenal',
    position: overrides.position ?? 'RCM',
    confirmedStarter: true,
    lineupStatus: 'CONFIRMED',
    bookingAngle: 'Averages 2.1 fouls/game and 5 yellow cards in league play this season.',
    bookingProbability: 0.49,
    confidenceScore: 0.72,
    yellowCardsSeason: 5,
    foulsAvg: 2.1,
    verificationStatus: 'VERIFIED',
    settlementStatus: 'PENDING',
    createdAt: '2026-12-27T00:00:00Z',
    updatedAt: '2026-12-27T00:00:00Z',
    ...overrides,
  };
}

function makeShot(overrides: Partial<PlayerAttackerPrediction>): PlayerAttackerPrediction {
  return {
    id: overrides.id ?? 's1',
    fixtureId: overrides.fixtureId ?? 'fx1',
    homeTeam: overrides.homeTeam ?? 'Arsenal',
    awayTeam: overrides.awayTeam ?? 'Chelsea',
    competition: overrides.competition ?? 'ENGLAND: Premier League',
    kickoffIso: overrides.kickoffIso ?? '2026-12-27T16:30:00Z',
    matchDateUtc3: overrides.matchDateUtc3 ?? '2026-12-27',
    playerName: overrides.playerName ?? 'Shooter A',
    playerTeam: overrides.playerTeam ?? 'Arsenal',
    position: overrides.position ?? 'Winger',
    marketType: 'SHOTS_ON_TARGET_2_PLUS',
    confirmedStarter: true,
    lineupStatus: 'CONFIRMED',
    flairAngle: 'Averages 1.5 shots on target per match in league play.',
    goalAssistProbability: 0.55,
    confidenceScore: 0.7,
    seasonGoals: 7,
    seasonAssists: 4,
    shotsOnTargetAvg: 1.5,
    verificationStatus: 'VERIFIED',
    settlementStatus: 'PENDING',
    createdAt: '2026-12-27T00:00:00Z',
    updatedAt: '2026-12-27T00:00:00Z',
    ...overrides,
  };
}

describe('Strict Yellow-Card 9-Competition Allowlist & Super-Screener', () => {
  it('enforces exact 9-competition allowlist and excludes Portugal, France, Germany, Netherlands, and Championship', () => {
    const allowed = [
      'ENGLAND: Premier League',
      'Premier League',
      'SPAIN: LaLiga',
      'La Liga',
      'ITALY: Serie A',
      'Serie A',
      'UEFA Champions League',
      'UEFA Europa League',
      'UEFA Conference League',
      'UEFA Europa Conference League',
      'ENGLAND: FA Cup',
      'ENGLAND: Carabao Cup',
      'EFL Cup',
      'FIFA World Cup',
      'World Cup',
    ];
    for (const comp of allowed) {
      assert.equal(isAllowedYellowCardCompetition(comp), true, `Expected allowed: ${comp}`);
    }

    const rejected = [
      'PORTUGAL: Liga Portugal',
      'PORTUGAL: Primeira Liga',
      'PORTUGAL: Liga Portugal 2',
      'FRANCE: Ligue 1',
      'FRANCE: Ligue 2',
      'FRANCE: Coupe de France',
      'GERMANY: Bundesliga',
      'GERMANY: 2. Bundesliga',
      'NETHERLANDS: Eredivisie',
      'ENGLAND: Championship',
      'EFL Championship',
      'SPAIN: LaLiga 2',
      'ITALY: Serie B',
      'BRAZIL: Serie A',
      'ITALY: Coppa Italia',
      'SPAIN: Copa del Rey',
      'EGYPT: Premier League',
      'AFC Champions League',
      'FIFA Club World Cup',
      'ENGLAND: Premier League U21',
      'Women World Cup',
    ];
    for (const comp of rejected) {
      assert.equal(isAllowedYellowCardCompetition(comp), false, `Expected rejected: ${comp}`);
    }

    // World Cup resolves cleanly in FotMob league catalog (id: 77)
    const wcEntry = resolveFotMobLeagueEntry('FIFA World Cup');
    assert.equal(wcEntry?.id, 77);
  });

  it('enforces max 1 pick per fixture and max 5 picks/day across matchday contenders while keeping 2+ SoT independent', () => {
    const cards = [
      makeCard({ id: 'fx1_rcm', fixtureId: 'fx1', playerTeam: 'Arsenal', position: 'RCM', bookingProbability: 0.49, yellowCardsSeason: 6, foulsAvg: 2.2 }),
      makeCard({ id: 'fx1_lb', fixtureId: 'fx1', playerTeam: 'Chelsea', position: 'LB', bookingProbability: 0.42, yellowCardsSeason: 4, foulsAvg: 1.8 }),
      makeCard({ id: 'fx2_lcb', fixtureId: 'fx2', homeTeam: 'Barcelona', awayTeam: 'Sevilla', competition: 'SPAIN: LaLiga', playerTeam: 'Barcelona', position: 'LCB', yellowCardsSeason: 5, foulsAvg: 1.9 }),
      makeCard({ id: 'fx3_rb', fixtureId: 'fx3', homeTeam: 'Inter', awayTeam: 'Milan', competition: 'ITALY: Serie A', playerTeam: 'Inter', position: 'RB', yellowCardsSeason: 6, foulsAvg: 2.1 }),
      makeCard({ id: 'fx4_cam', fixtureId: 'fx4', homeTeam: 'Real Madrid', awayTeam: 'Real Sociedad', competition: 'SPAIN: LaLiga', playerTeam: 'Real Madrid', position: 'CAM', yellowCardsSeason: 5, foulsAvg: 1.8 }),
      makeCard({ id: 'fx5_rcb', fixtureId: 'fx5', homeTeam: 'Liverpool', awayTeam: 'Everton', competition: 'ENGLAND: FA Cup', playerTeam: 'Liverpool', position: 'RCB', yellowCardsSeason: 5, foulsAvg: 1.7 }),
      makeCard({ id: 'fx6_cdm', fixtureId: 'fx6', homeTeam: 'Atletico', awayTeam: 'Real Betis', competition: 'SPAIN: LaLiga', playerTeam: 'Atletico', position: 'CDM', yellowCardsSeason: 4, foulsAvg: 1.5, bookingProbability: 0.36 }),
    ];
    const shots = [
      makeShot({ id: 's_por', competition: 'PORTUGAL: Liga Portugal', playerName: 'Dawda Camara', playerTeam: 'Alverca', shotsOnTargetAvg: null }),
    ];
    const res = selectStrongestCardTabContenders(cards, shots, {
      todayUtc3: '2026-12-27',
      maxPerTeamPerMatchday: 1,
      maxCardsPerDay: 5,
      maxCardsPerFixture: 1,
    });
    assert.equal(res.cards.length, 5);
    assert.equal(new Set(res.cards.map((c) => c.fixtureId)).size, 5);
    assert.ok(!res.cards.some((c) => c.id === 'fx1_lb'), 'Second player from fx1 must be dropped');
    assert.ok(!res.cards.some((c) => c.id === 'fx6_cdm'), '6th weaker Tier B card must be dropped');
    assert.equal(res.shots.length, 1);
    assert.equal(res.shots[0].id, 's_por');
  });

  it('rejects excluded leagues, vague/unsided labels, wingers, strikers, and thin stats', () => {
    const cards = [
      makeCard({ id: 'portugal', competition: 'PORTUGAL: Liga Portugal' }),
      makeCard({ id: 'france', competition: 'FRANCE: Ligue 1' }),
      makeCard({ id: 'germany', competition: 'GERMANY: Bundesliga' }),
      makeCard({ id: 'eredivisie', competition: 'NETHERLANDS: Eredivisie' }),
      makeCard({ id: 'champ', competition: 'ENGLAND: Championship' }),
      makeCard({ id: 'striker', position: 'ST' }),
      makeCard({ id: 'winger', position: 'RW' }),
      makeCard({ id: 'generic_mid', position: 'Midfielder' }),
      makeCard({ id: 'generic_cb', position: 'CB' }),
      makeCard({ id: 'thin_stats', position: 'LCB', yellowCardsSeason: 1, foulsAvg: null }),
      makeCard({ id: 'valid_serie_a', competition: 'ITALY: Serie A', playerTeam: 'Roma', homeTeam: 'Roma', awayTeam: 'Lazio', position: 'RCM', yellowCardsSeason: 5, foulsAvg: 1.9 }),
    ];
    const res = selectStrongestCardTabContenders(cards, [], {
      todayUtc3: '2026-12-27',
    });
    assert.equal(res.cards.length, 1);
    assert.equal(res.cards[0].id, 'valid_serie_a');
    assert.equal(res.rejectedCount, 10);
  });

  it('keeps verified 2+ Shots on Target picks when shotsOnTargetAvg is null while rejecting explicitly low (<0.6) averages', () => {
    const shots = [
      makeShot({ id: 'sot_null', playerTeam: 'Estoril', homeTeam: 'Estoril', awayTeam: 'Alverca', competition: 'PORTUGAL: Liga Portugal', shotsOnTargetAvg: null }),
      makeShot({ id: 'sot_low', playerTeam: 'Alverca', homeTeam: 'Estoril', awayTeam: 'Alverca', competition: 'PORTUGAL: Liga Portugal', shotsOnTargetAvg: 0.3 }),
    ];
    const res = selectStrongestCardTabContenders([], shots, {
      todayUtc3: '2026-12-27',
      maxPerTeamPerMatchday: 1,
      requireStrictStats: true,
    });
    assert.deepEqual(res.shots.map((s) => s.id), ['sot_null']);
    assert.equal(res.rejectedCount, 1);
  });

  it('classifies Primary (Tier A) vs Secondary (Tier B) exact roles and computes grounded booking probabilities', () => {
    for (const primary of ['RCM', 'LCB', 'RCB', 'LB', 'RB', 'LWB', 'RWB', 'CAM', 'AM', 'Attacking Midfielder']) {
      assert.equal(getYellowCardRoleTier(primary), 'PRIMARY', `Expected PRIMARY: ${primary}`);
      assert.equal(isStrictCardContenderPosition(primary), true);
    }
    for (const secondary of ['CDM', 'DM', 'RDM', 'LDM', 'LCM', 'Defensive Midfielder']) {
      assert.equal(getYellowCardRoleTier(secondary), 'SECONDARY', `Expected SECONDARY: ${secondary}`);
      assert.equal(isStrictCardContenderPosition(secondary), true);
    }
    for (const excluded of ['GK', 'ST', 'CF', 'RW', 'LW', 'RM', 'LM', 'Midfielder', 'Defender', 'CB', 'CM', 'Starter']) {
      assert.equal(getYellowCardRoleTier(excluded), null, `Expected excluded: ${excluded}`);
      assert.equal(isStrictCardContenderPosition(excluded), false);
    }

    assert.equal(hasStrictCardDisciplinaryEvidence({ yellowCardsSeason: 1, foulsAvg: null }), false);
    assert.equal(hasStrictCardDisciplinaryEvidence({ yellowCardsSeason: 3, foulsAvg: null }), true);
    assert.equal(hasStrictCardDisciplinaryEvidence({ yellowCardsSeason: 2, foulsAvg: 1.5 }), true);

    assert.equal(computeGroundedBookingProbability({ position: 'Midfielder', yellowCardsSeason: 5, foulsAvg: 2.0 }), null);
    assert.equal(computeGroundedBookingProbability({ position: 'LCB', yellowCardsSeason: 1, foulsAvg: null }), null);
    const prob = computeGroundedBookingProbability({ position: 'RCM', yellowCardsSeason: 4, foulsAvg: 1.6, tacklesAvg: 2.1, confirmedStarter: true });
    assert.ok(prob != null && prob >= 0.22 && prob < 0.65, `Expected realistic uninflated prob, got ${prob}`);
  });

  it('resolves FotMob formation geometry into exact sided slots and parses heatmap zone labels', () => {
    const xi = [
      { id: 1, name: 'GK', positionId: 11, verticalLayout: 0, horizontalLayout: 50, rating: null },
      { id: 2, name: 'Left Back', positionId: 38, verticalLayout: 25, horizontalLayout: 15, rating: null },
      { id: 3, name: 'Left CB', positionId: 36, verticalLayout: 22, horizontalLayout: 38, rating: null },
      { id: 4, name: 'Right CB', positionId: 34, verticalLayout: 22, horizontalLayout: 62, rating: null },
      { id: 5, name: 'Right Back', positionId: 32, verticalLayout: 25, horizontalLayout: 85, rating: null },
      { id: 6, name: 'Left CM', positionId: 66, verticalLayout: 52, horizontalLayout: 30, rating: null },
      { id: 7, name: 'Pivot DM', positionId: 64, verticalLayout: 48, horizontalLayout: 50, rating: null },
      { id: 8, name: 'Right CM', positionId: 62, verticalLayout: 52, horizontalLayout: 70, rating: null },
      { id: 9, name: 'Left Wing', positionId: 86, verticalLayout: 82, horizontalLayout: 18, rating: null },
      { id: 10, name: 'Striker', positionId: 99, verticalLayout: 88, horizontalLayout: 50, rating: null },
      { id: 11, name: 'Right Wing', positionId: 82, verticalLayout: 82, horizontalLayout: 82, rating: null },
    ];
    const resolved = resolveFotMobLineupTacticalSlots(xi, '4-3-3');
    const slotOf = (name: string) => resolved.find((p) => p.name === name)?.tacticalSlot;
    assert.equal(slotOf('GK'), 'GK');
    assert.equal(slotOf('Left Back'), 'LB');
    assert.equal(slotOf('Left CB'), 'LCB');
    assert.equal(slotOf('Right CB'), 'RCB');
    assert.equal(slotOf('Right Back'), 'RB');
    assert.equal(slotOf('Left CM'), 'LCM');
    assert.equal(slotOf('Pivot DM'), 'CDM');
    assert.equal(slotOf('Right CM'), 'RCM');
    assert.equal(slotOf('Left Wing'), 'LW');
    assert.equal(slotOf('Striker'), 'ST');
    assert.equal(slotOf('Right Wing'), 'RW');

    const zones = parseFotMobMatchHeatmaps({
      heatmaps: [
        { playerId: 8, points: [{ x: 48, y: 78 }, { x: 52, y: 80 }, { x: 55, y: 74 }] },
        { playerId: 3, points: [{ x: 24, y: 45 }, { x: 28, y: 50 }, { x: 26, y: 48 }] },
      ],
    });
    assert.equal(zones.get(8), 'Right flank (midfield zone)');
    assert.equal(zones.get(3), 'Central defensive third');
  });

  it('filterPublicAccountingRecords enforces Dec 27+ epoch AND retroactively hides Portugal/France yellow cards while preserving 2+ SoT', () => {
    const filtered = filterPublicAccountingRecords(
      {
        predictions: [
          { id: 'old', matchDateUtc3: '2026-12-26', kickoffIso: '2026-12-26T18:00:00Z' },
          { id: 'new', matchDateUtc3: '2026-12-27', kickoffIso: '2026-12-27T18:00:00Z' },
        ] as any[],
        combinations: [
          { id: 'c_old', createdAt: '2026-12-26T10:00:00Z', selections: [{ kickoffIso: '2026-12-26T18:00:00Z' }] },
          { id: 'c_new', createdAt: '2026-12-27T10:00:00Z', selections: [{ kickoffIso: '2026-12-28T18:00:00Z' }] },
        ] as any[],
        cardPredictions: [
          makeCard({ id: 'card_old', matchDateUtc3: '2026-12-26', kickoffIso: '2026-12-26T18:00:00Z' }),
          makeCard({ id: 'card_por', matchDateUtc3: '2026-12-28', competition: 'PORTUGAL: Liga Portugal', kickoffIso: '2026-12-28T18:00:00Z' }),
          makeCard({ id: 'card_fra', matchDateUtc3: '2026-12-28', competition: 'FRANCE: Ligue 1', kickoffIso: '2026-12-28T18:00:00Z' }),
          makeCard({ id: 'card_epl', matchDateUtc3: '2026-12-27', competition: 'ENGLAND: Premier League', kickoffIso: '2026-12-27T18:00:00Z' }),
        ],
        attackerPredictions: [
          makeShot({ id: 'shot_old', matchDateUtc3: '2026-12-25', kickoffIso: '2026-12-25T18:00:00Z' }),
          makeShot({ id: 'shot_por_mon', matchDateUtc3: '2026-12-28', competition: 'PORTUGAL: Liga Portugal', kickoffIso: '2026-12-28T18:00:00Z' }),
          { ...makeShot({ id: 'legacy_ga', matchDateUtc3: '2026-12-28' }), marketType: 'SCORE_OR_ASSIST' as any },
        ],
      },
      PUBLIC_ACCOUNTING_START_DATE
    );
    assert.deepEqual(filtered.predictions.map((p) => p.id), ['new']);
    assert.deepEqual(filtered.combinations.map((c) => c.id), ['c_new']);
    assert.deepEqual(filtered.cardPredictions.map((c) => c.id), ['card_epl']);
    assert.deepEqual(filtered.attackerPredictions.map((a) => a.id), ['shot_por_mon']);
  });

  it('sorts matchday lists strictly major-league tier first', () => {
    const sorted = sortMajorLeaguesFirst([
      { id: 'minor', competition: 'THAILAND: Thai League 1', kickoffIso: '2026-12-27T11:00:00Z', selectedProbability: 0.65 },
      { id: 'epl', competition: 'England: Premier League', kickoffIso: '2026-12-27T19:00:00Z', selectedProbability: 0.56 },
    ]);
    assert.equal(sorted[0].id, 'epl');
    assert.equal(sorted[1].id, 'minor');
  });
});
