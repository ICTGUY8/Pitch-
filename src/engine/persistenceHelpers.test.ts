import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRecordSyncFingerprint,
  compactPostMortemLessonsBalanced,
  decodeFirestoreDocument,
  decodeFirestoreValue,
  mergePublicCollectionsPreferSettled,
  prioritizeFixturesForPersistence,
  prioritizePlayerPicksUnlimitedSettled,
  prioritizePredictionsUnlimitedSettled,
  selectDeltaRecordsForCloudSync,
} from './persistenceHelpers.ts';
import type {
  FootballFixture,
  MatchPrediction,
  PlayerAttackerPrediction,
  PlayerCardPrediction,
  PostMortemLesson,
  PostMortemMarket,
} from '../types/pitch.ts';

function makePred(id: string, settlementStatus: MatchPrediction['settlementStatus'], daysAgo: number): MatchPrediction {
  const ko = new Date(Date.UTC(2026, 11, 22 - (daysAgo % 20)) - daysAgo * 86_400_000).toISOString();
  return {
    id,
    fixtureId: `fx_${id}`,
    homeTeam: 'Home FC',
    awayTeam: 'Away FC',
    competition: 'Premier League',
    kickoffIso: ko,
    matchDateUtc3: ko.slice(0, 10),
    market: 'OVER_2_5',
    over25Probability: 0.65,
    bttsProbability: 0.58,
    selectedProbability: 0.65,
    expectedHomeGoals: 1.9,
    expectedAwayGoals: 1.2,
    expectedTotalGoals: 3.1,
    decimalOdds: 1.8,
    edgeValue: 0.1,
    confidenceScore: 0.78,
    modelVersion: 'v3.3-auto',
    dataSource: 'Test',
    shortReason: 'Test reason',
    h2hSummary: 'H2H',
    homeForm: 'WWW',
    awayForm: 'WLD',
    agentVerdictSummary: 'Verified',
    supportingEvidence: 'Support',
    contradictoryEvidence: 'Risk',
    verificationStatus: 'VERIFIED',
    settlementStatus,
    actualHomeGoals: settlementStatus === 'PENDING' ? null : 2,
    actualAwayGoals: settlementStatus === 'PENDING' ? null : 1,
    createdAt: ko,
    updatedAt: ko,
  };
}

describe('persistenceHelpers', () => {
  it('decodes Firestore v1 REST typed values and full documents cleanly', () => {
    assert.equal(decodeFirestoreValue({ integerValue: '42' }), 42);
    assert.equal(decodeFirestoreValue({ doubleValue: 1.85 }), 1.85);
    assert.equal(decodeFirestoreValue({ booleanValue: true }), true);
    assert.equal(decodeFirestoreValue({ nullValue: null }), null);

    const decoded = decodeFirestoreDocument<MatchPrediction>({
      name: 'projects/p/databases/db/documents/public_predictions/pred_123',
      fields: {
        fixtureId: { stringValue: 'fx_1' },
        homeTeam: { stringValue: 'Arsenal' },
        awayTeam: { stringValue: 'Chelsea' },
        decimalOdds: { doubleValue: 1.91 },
        actualHomeGoals: { integerValue: '3' },
        supportingClaims: {
          arrayValue: {
            values: [
              {
                mapValue: {
                  fields: {
                    claim: { stringValue: 'High xG trend' },
                    source: { stringValue: 'Stats' },
                  },
                },
              },
            ],
          },
        },
        ownerUid: { stringValue: 'secret_uid' },
        syncedAt: { timestampValue: '2026-12-22T00:00:00Z' },
      },
    });

    assert.ok(decoded);
    assert.equal(decoded.id, 'pred_123');
    assert.equal(decoded.actualHomeGoals, 3);
    assert.equal(decoded.decimalOdds, 1.91);
    assert.equal(decoded.supportingClaims?.[0]?.claim, 'High xG trend');
    assert.equal('ownerUid' in decoded, false);
  });

  it('keeps ALL settled predictions and settled player picks without truncation caps', () => {
    const preds: MatchPrediction[] = [];
    for (let i = 0; i < 1500; i++) {
      preds.push(makePred(`settled_${i}`, i % 2 === 0 ? 'WON' : 'LOST', i));
    }
    for (let i = 0; i < 20; i++) {
      preds.push(makePred(`pending_${i}`, 'PENDING', 0));
    }

    const retainedPreds = prioritizePredictionsUnlimitedSettled(preds);
    const retainedSettledCount = retainedPreds.filter((p) => p.settlementStatus !== 'PENDING').length;
    assert.equal(retainedSettledCount, 1500);

    const cards: PlayerCardPrediction[] = [];
    for (let i = 0; i < 260; i++) {
      cards.push({
        id: `card_${i}`,
        fixtureId: `fx_${i}`,
        homeTeam: 'A',
        awayTeam: 'B',
        competition: 'La Liga',
        kickoffIso: `2026-10-${String((i % 28) + 1).padStart(2, '0')}T18:00:00Z`,
        matchDateUtc3: '2026-10-01',
        playerName: `Player ${i}`,
        playerTeam: 'A',
        position: 'Midfielder',
        confirmedStarter: true,
        lineupStatus: 'CONFIRMED',
        bookingAngle: 'High fouls',
        verificationStatus: 'VERIFIED',
        settlementStatus: i % 3 === 0 ? 'WON' : 'LOST',
        createdAt: '2026-10-01T12:00:00Z',
        updatedAt: '2026-10-01T21:00:00Z',
      });
    }
    const retainedCards = prioritizePlayerPicksUnlimitedSettled(cards);
    assert.equal(retainedCards.length, 260);
  });

  it('preserves fixtures referenced by settled predictions even when hundreds of newer unreferenced fixtures exist', () => {
    const fixtures: FootballFixture[] = [
      {
        id: 'fx_old_settled',
        source: 'Test',
        externalMatchId: 'old',
        competition: 'Serie A',
        homeTeam: 'Inter',
        awayTeam: 'Milan',
        kickoffIso: '2026-01-10T18:00:00Z',
        kickoffEpochMs: 1,
        retrievedAtIso: '2026-01-10T18:00:00Z',
        freshnessMinutes: 0,
        matchStatus: 'FINISHED',
        homeGoals: 2,
        awayGoals: 2,
        homeAvgGoalsScored: 2,
        homeAvgGoalsConceded: 1,
        awayAvgGoalsScored: 2,
        awayAvgGoalsConceded: 1,
        leagueAvgGoals: 2.7,
        oddsAgeMinutes: 0,
        sampleSizeMatches: 20,
        createdAt: '2026-01-10T10:00:00Z',
        updatedAt: '2026-01-10T20:00:00Z',
      },
    ];
    for (let i = 0; i < 450; i++) {
      fixtures.push({
        ...fixtures[0],
        id: `fx_new_${i}`,
        kickoffIso: '2026-12-22T18:00:00Z',
        matchStatus: 'SCHEDULED',
        homeGoals: null,
        awayGoals: null,
      });
    }
    const kept = prioritizeFixturesForPersistence(fixtures, new Set(['fx_old_settled']), 350);
    assert.equal(kept.some((f) => f.id === 'fx_old_settled'), true);
    assert.equal(kept.length, 351);
  });

  it('compacts Post-Mortem lessons evenly across all 5 markets including Cards and Shots', () => {
    const markets: PostMortemMarket[] = [
      'OVER_2_5',
      'BTTS_YES',
      'PLAYER_CARD',
      'SCORE_OR_ASSIST',
      'SHOTS_ON_TARGET_2_PLUS',
    ];
    const allLessons: PostMortemLesson[] = [];
    // Flood OVER_2_5 with newer lessons and ensure older Shots/Cards lessons still keep reserved quota
    for (let i = 0; i < 200; i++) {
      allLessons.push({
        id: `over_${i}`,
        market: 'OVER_2_5',
        outcomeType: 'WIN_SIGNAL',
        summary: `Over lesson ${i}`,
        sourcePredictionId: `p_${i}`,
        modelUsed: 'gemini-2.5-pro',
        createdAt: `2026-12-22T10:${String(i % 60).padStart(2, '0')}:00Z`,
      });
    }
    for (const mkt of markets.slice(1)) {
      for (let i = 0; i < 30; i++) {
        allLessons.push({
          id: `${mkt}_${i}`,
          market: mkt,
          outcomeType: 'LOSS_WARNING',
          summary: `${mkt} lesson ${i}`,
          sourcePredictionId: `${mkt}_src_${i}`,
          modelUsed: 'gemini-2.5-pro',
          createdAt: `2026-12-01T10:${String(i % 60).padStart(2, '0')}:00Z`,
        });
      }
    }

    const compacted = compactPostMortemLessonsBalanced(allLessons, [], 150, 22);
    assert.equal(compacted.length, 150);
    for (const mkt of markets) {
      const mktCount = compacted.filter((l) => l.market === mkt).length;
      assert.ok(mktCount >= 22, `Expected >=22 retained lessons for ${mkt}, got ${mktCount}`);
    }
  });

  it('skips unchanged settled records on incremental cloud sync and prefers settled on collection merge', () => {
    const pWon = makePred('p1', 'WON', 2);
    const pPending = makePred('p2', 'PENDING', 0);
    const manifest: Record<string, string> = {
      [`pred:${pWon.id}`]: buildRecordSyncFingerprint('pred', pWon as unknown as Record<string, unknown>),
    };

    const delta = selectDeltaRecordsForCloudSync('pred', [pWon, pPending], manifest, false);
    assert.equal(delta.skippedCount, 1);
    assert.deepEqual(
      delta.toSync.map((p) => p.id),
      ['p2']
    );

    const stalePendingP1 = makePred('p1', 'PENDING', 2);
    const cloudAtt: PlayerAttackerPrediction = {
      id: 'att_1',
      fixtureId: 'fx_p1',
      homeTeam: 'Home FC',
      awayTeam: 'Away FC',
      competition: 'Premier League',
      kickoffIso: '2026-12-20T15:00:00Z',
      matchDateUtc3: '2026-12-20',
      playerName: 'Striker X',
      playerTeam: 'Home FC',
      position: 'Forward',
      marketType: 'SHOTS_ON_TARGET_2_PLUS',
      confirmedStarter: true,
      lineupStatus: 'CONFIRMED',
      flairAngle: 'High SoT avg',
      actualShotsOnTarget: 3,
      verificationStatus: 'VERIFIED',
      settlementStatus: 'WON',
      settledOutcomeType: 'TWO_PLUS_SOT',
      createdAt: '2026-12-20T10:00:00Z',
      updatedAt: '2026-12-20T17:30:00Z',
    };

    const merged = mergePublicCollectionsPreferSettled({
      localFixtures: [],
      incomingFixtures: [],
      localPredictions: [stalePendingP1],
      incomingPredictions: [pWon],
      localCards: [],
      incomingCards: [],
      localAttackers: [],
      incomingAttackers: [cloudAtt],
      localCombinations: [],
      incomingCombinations: [],
    });
    assert.equal(merged.predictions[0]?.settlementStatus, 'WON');
    assert.equal(merged.attackerPredictions[0]?.settlementStatus, 'WON');
    assert.equal(merged.attackerPredictions[0]?.actualShotsOnTarget, 3);
  });
});
