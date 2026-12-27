import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { PlayerAttackerPrediction, PlayerCardPrediction } from '../types/pitch';
import { selectStrongestCardTabContenders, sortMajorLeaguesFirst } from './cardContenderScreener';

function makeCard(overrides: Partial<PlayerCardPrediction>): PlayerCardPrediction {
  return {
    id: overrides.id ?? 'c1',
    fixtureId: 'fx1',
    homeTeam: 'Arsenal',
    awayTeam: 'Chelsea',
    competition: 'England: Premier League',
    kickoffIso: '2026-12-27T16:30:00Z',
    matchDateUtc3: '2026-12-27',
    playerName: 'Player A',
    playerTeam: 'Arsenal',
    position: 'Midfielder',
    confirmedStarter: true,
    lineupStatus: 'CONFIRMED',
    bookingAngle: 'Averages 2.1 fouls/game and 5 yellow cards in league play this season.',
    bookingProbability: 0.56,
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

function makeAtt(overrides: Partial<PlayerAttackerPrediction>): PlayerAttackerPrediction {
  return {
    id: overrides.id ?? 'a1',
    fixtureId: 'fx1',
    homeTeam: 'Arsenal',
    awayTeam: 'Chelsea',
    competition: 'England: Premier League',
    kickoffIso: '2026-12-27T16:30:00Z',
    matchDateUtc3: '2026-12-27',
    playerName: 'Attacker A',
    playerTeam: 'Arsenal',
    position: 'Winger',
    marketType: 'SCORE_OR_ASSIST',
    confirmedStarter: true,
    lineupStatus: 'CONFIRMED',
    flairAngle: 'Scored 7 goals and 4 assists this season with high xG.',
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

describe('Strict Cards-Tab Contender Screener', () => {
  it('enforces max 1 strongest contender per team per matchday across Cards, G/A, and 2+ SoT', () => {
    const cards = [
      makeCard({ id: 'c_ars_1', playerName: 'Declan Rice', playerTeam: 'Arsenal', bookingProbability: 0.52 }),
      makeCard({ id: 'c_ars_2', playerName: 'Ben White', playerTeam: 'Arsenal', bookingProbability: 0.62, foulsAvg: 2.6 }),
      makeCard({ id: 'c_che_1', playerName: 'Moises Caicedo', playerTeam: 'Chelsea', bookingProbability: 0.60 }),
    ];
    const atts = [
      makeAtt({ id: 'a_ars_1', playerName: 'Bukayo Saka', playerTeam: 'Arsenal', goalAssistProbability: 0.50 }),
    ];
    const res = selectStrongestCardTabContenders(cards, atts, {
      todayUtc3: '2026-12-27',
      maxPerTeamPerMatchday: 1,
    });
    assert.equal(res.cards.length, 2);
    assert.equal(res.scoreAssist.length, 0);
    assert.equal(res.cards.find((c) => c.playerTeam === 'Arsenal')?.id, 'c_ars_2');
    assert.equal(res.cards.find((c) => c.playerTeam === 'Chelsea')?.id, 'c_che_1');
  });

  it('rejects minor leagues, second-tier Liga Portugal 2, early 00:00-13:59 kickoffs, and disallowed Card positions', () => {
    const cards = [
      makeCard({ id: 'minor', competition: 'THAILAND: Thai League 1' }),
      makeCard({ id: 'lp2', competition: 'PORTUGAL: Liga Portugal 2' }),
      makeCard({ id: 'early', kickoffIso: '2026-12-27T08:00:00Z' }),
      makeCard({ id: 'striker', position: 'ST' }),
      makeCard({ id: 'valid', competition: 'PORTUGAL: Liga Portugal', playerTeam: 'Benfica', homeTeam: 'Benfica', awayTeam: 'Porto' }),
    ];
    const res = selectStrongestCardTabContenders(cards, [], {
      todayUtc3: '2026-12-27',
      maxPerTeamPerMatchday: 1,
    });
    assert.equal(res.cards.length, 1);
    assert.equal(res.cards[0].id, 'valid');
    assert.equal(res.rejectedCount, 4);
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
