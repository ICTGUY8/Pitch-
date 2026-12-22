import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMatchParticipants,
  classifyAttackerEventOutcome,
  classifyCardEventOutcome,
  didPlayerAppearInMatch,
  isKeyAttackingCandidate,
  matchPlayerIdentity,
  normalizePlayerToken,
  playerMentionedInCorpus,
  teamsMatchLoosely,
} from './playerMatching.ts';
import { evaluatePerformance, isEligibleVerifiedPlayerPick } from './performanceEvaluator.ts';
import type {
  MatchPrediction,
  OddsCombination,
  PlayerAttackerPrediction,
  PlayerCardPrediction,
} from '../types/pitch.ts';

test('normalizePlayerToken strips accents, punctuation, and extra spaces', () => {
  assert.equal(normalizePlayerToken('  M. Ødegaard! '), 'm odegaard');
  assert.equal(normalizePlayerToken('Vinícius   Júnior'), 'vinicius junior');
});

test('teamsMatchLoosely matches club variants and rejects unrelated clubs', () => {
  assert.equal(teamsMatchLoosely('Arsenal FC', 'Arsenal'), true);
  assert.equal(teamsMatchLoosely('Real Madrid CF', 'Real Madrid'), true);
  assert.equal(teamsMatchLoosely('Manchester United', 'Liverpool'), false);
});

test('matchPlayerIdentity enforces team & first-initial checks to avoid false surname collisions', () => {
  assert.equal(matchPlayerIdentity('B. Fernandes', 'Man Utd', 'Bruno Fernandes', 'Manchester United'), true);
  assert.equal(matchPlayerIdentity('G. Jesus', 'Arsenal', 'Gabriel Jesus', 'Arsenal FC'), true);
  assert.equal(matchPlayerIdentity('A. Silva', 'Liverpool', 'B. Silva', 'Liverpool'), false);
  assert.equal(matchPlayerIdentity('Bruno Fernandes', 'Arsenal', 'Bruno Fernandes', 'Manchester United'), false);
});

test('playerMentionedInCorpus finds full names and distinctive surnames', () => {
  assert.equal(
    playerMentionedInCorpus('Bruno Fernandes', 'Starting XI preview: Fernandes expected to dictate tempo.'),
    true
  );
  assert.equal(
    playerMentionedInCorpus('Bukayo Saka', 'Preview focuses on defensive solidity.'),
    false
  );
});

test('classifyCardEventOutcome handles yellow, second yellow, and straight red equally', () => {
  assert.equal(
    classifyCardEventOutcome(
      [{ type: 'Card', detail: 'Yellow Card', player: { name: 'D. Rice' }, team: { name: 'Arsenal' } }],
      'Declan Rice',
      'Arsenal FC'
    ),
    'YELLOW'
  );
  assert.equal(
    classifyCardEventOutcome(
      [
        { type: 'Card', detail: 'Yellow Card', player: { name: 'G. Xhaka' }, team: { name: 'Leverkusen' } },
        { type: 'Card', detail: 'Second Yellow card', player: { name: 'G. Xhaka' }, team: { name: 'Leverkusen' } },
      ],
      'Granit Xhaka',
      'Bayer Leverkusen'
    ),
    'SECOND_YELLOW'
  );
  assert.equal(
    classifyCardEventOutcome(
      [{ type: 'Card', detail: 'Red Card', player: { name: 'C. Romero' }, team: { name: 'Tottenham' } }],
      'Cristian Romero',
      'Tottenham Hotspur'
    ),
    'RED'
  );
  assert.equal(
    classifyCardEventOutcome(
      [{ type: 'Card', detail: 'Yellow Card', player: { name: 'C. Romero' }, team: { name: 'Other Club' } }],
      'Cristian Romero',
      'Tottenham Hotspur'
    ),
    'NONE'
  );
});

test('classifyAttackerEventOutcome grades goals, assists, both, and ignores own goals / missed penalties', () => {
  const events = [
    {
      type: 'Goal',
      detail: 'Normal Goal',
      team: { name: 'Arsenal' },
      player: { name: 'B. Saka' },
      assist: { name: 'M. Ødegaard' },
    },
    {
      type: 'Goal',
      detail: 'Penalty',
      team: { name: 'Arsenal' },
      player: { name: 'M. Ødegaard' },
      assist: { name: null },
    },
    {
      type: 'Goal',
      detail: 'Own Goal',
      team: { name: 'Arsenal' },
      player: { name: 'D. Rice' },
      assist: { name: null },
    },
    {
      type: 'Goal',
      detail: 'Missed Penalty',
      team: { name: 'Arsenal' },
      player: { name: 'G. Jesus' },
      assist: { name: null },
    },
  ];
  assert.equal(classifyAttackerEventOutcome(events, 'Bukayo Saka', 'Arsenal FC'), 'GOAL');
  assert.equal(classifyAttackerEventOutcome(events, 'Martin Odegaard', 'Arsenal FC'), 'GOAL_AND_ASSIST');
  assert.equal(classifyAttackerEventOutcome(events, 'Declan Rice', 'Arsenal FC'), 'NONE');
  assert.equal(classifyAttackerEventOutcome(events, 'Gabriel Jesus', 'Arsenal FC'), 'NONE');
});

test('buildMatchParticipants & didPlayerAppearInMatch track starters and incoming subs (not outgoing)', () => {
  const lineups = [
    { team: { name: 'Arsenal' }, startXI: [{ player: { name: 'B. Saka' } }] },
    { team: { name: 'Chelsea' }, startXI: [{ player: { name: 'C. Palmer' } }] },
  ];
  const events = [
    {
      type: 'subst',
      team: { name: 'Arsenal' },
      player: { name: 'E. Nketiah' }, // outgoing — should not count solely from subst
      assist: { name: 'L. Trossard' }, // incoming
    },
  ];
  const participants = buildMatchParticipants(lineups, events);
  assert.equal(didPlayerAppearInMatch(participants, 'Bukayo Saka', 'Arsenal'), true);
  assert.equal(didPlayerAppearInMatch(participants, 'Leandro Trossard', 'Arsenal'), true);
  assert.equal(didPlayerAppearInMatch(participants, 'Eddie Nketiah', 'Arsenal'), false);
  assert.equal(didPlayerAppearInMatch(participants, 'Cole Palmer', 'Arsenal'), false);
});

test('isKeyAttackingCandidate rejects keepers and backs non-attackers only with real G/A output', () => {
  assert.equal(isKeyAttackingCandidate({ position: 'Goalkeeper', goals: 0, assists: 0 }), false);
  assert.equal(isKeyAttackingCandidate({ position: 'Center-Back', goals: 0, assists: 0 }), false);
  assert.equal(isKeyAttackingCandidate({ position: 'Striker', goals: 0, assists: 0 }), true);
  assert.equal(isKeyAttackingCandidate({ position: 'Attacking Midfielder', goals: 0, assists: 0 }), true);
  assert.equal(isKeyAttackingCandidate({ position: 'Central Midfielder', goals: 1, assists: 0 }), true);
  assert.equal(isKeyAttackingCandidate({ position: 'Wing-Back', goals: 1, assists: 2 }), true);
});

test('isEligibleVerifiedPlayerPick and evaluatePerformance include PROJECTED and CONFIRMED cards & attackers', () => {
  const card: PlayerCardPrediction = {
    id: 'card-1',
    fixtureId: 'fix-1',
    homeTeam: 'Arsenal',
    awayTeam: 'Chelsea',
    competition: 'Premier League',
    kickoffIso: '2026-12-22T19:00:00Z',
    matchDateUtc3: '2026-12-22',
    playerName: 'Declan Rice',
    playerTeam: 'Arsenal',
    position: 'Midfielder',
    confirmedStarter: false,
    lineupStatus: 'PROJECTED',
    bookingAngle: 'High midfield duel load.',
    bookingProbability: 0.45,
    verificationStatus: 'VERIFIED',
    settlementStatus: 'WON',
    settledCardType: 'YELLOW',
    publishedBeforeKickoff: true,
    createdAt: '2026-12-22T09:00:00Z',
    updatedAt: '2026-12-22T21:00:00Z',
  };

  const attacker: PlayerAttackerPrediction = {
    id: 'att-1',
    fixtureId: 'fix-1',
    homeTeam: 'Arsenal',
    awayTeam: 'Chelsea',
    competition: 'Premier League',
    kickoffIso: '2026-12-22T19:00:00Z',
    matchDateUtc3: '2026-12-22',
    playerName: 'Bukayo Saka',
    playerTeam: 'Arsenal',
    position: 'Winger',
    marketType: 'SCORE_OR_ASSIST',
    confirmedStarter: true,
    lineupStatus: 'CONFIRMED',
    flairAngle: 'Direct threat cutting inside on left foot.',
    goalAssistProbability: 0.55,
    verificationStatus: 'VERIFIED',
    settlementStatus: 'LOST',
    settledOutcomeType: 'NONE',
    publishedBeforeKickoff: true,
    createdAt: '2026-12-22T09:00:00Z',
    updatedAt: '2026-12-22T21:00:00Z',
  };

  const match: MatchPrediction[] = [];
  const combos: OddsCombination[] = [];

  assert.equal(isEligibleVerifiedPlayerPick(card), true);
  assert.equal(isEligibleVerifiedPlayerPick(attacker), true);

  const perf = evaluatePerformance(match, combos, [card], [attacker]);
  assert.equal(perf.settledCount, 2);
  assert.equal(perf.wonCount, 1);
  assert.equal(perf.lostCount, 1);
  assert.equal(perf.cardSettledCount, 1);
  assert.equal(perf.cardHitRate, 100);
  assert.equal(perf.attackerSettledCount, 1);
  assert.equal(perf.attackerHitRate, 0);
  assert.equal(perf.hitRatePercent, 50);
});
