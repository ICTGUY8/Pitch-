import type {
  FootballFixture,
  MatchPrediction,
  OddsCombination,
  PerformanceSummary,
  PlayerAttackerPrediction,
  PlayerCardPrediction,
} from '../types/pitch';
import {
  isAllowedYellowCardCompetition,
  isEligiblePendingCardPosition,
  isOnOrAfterPublicEpoch,
  PUBLIC_ACCOUNTING_START_DATE,
} from './dailyWindowAndCardRules';

export function filterPublicAccountingRecords(
  input: {
    predictions: MatchPrediction[];
    combinations: OddsCombination[];
    cardPredictions?: PlayerCardPrediction[];
    attackerPredictions?: PlayerAttackerPrediction[];
  },
  startDateUtc3: string = PUBLIC_ACCOUNTING_START_DATE
) {
  return {
    predictions: input.predictions.filter((p) =>
      isOnOrAfterPublicEpoch(p.matchDateUtc3, p.kickoffIso, p.createdAt, startDateUtc3)
    ),
    cardPredictions: (input.cardPredictions ?? []).filter(
      (c) =>
        isOnOrAfterPublicEpoch(c.matchDateUtc3, c.kickoffIso, c.createdAt, startDateUtc3) &&
        isAllowedYellowCardCompetition(c.competition)
    ),
    attackerPredictions: (input.attackerPredictions ?? []).filter(
      (a) =>
        a.marketType === 'SHOTS_ON_TARGET_2_PLUS' &&
        isOnOrAfterPublicEpoch(a.matchDateUtc3, a.kickoffIso, a.createdAt, startDateUtc3)
    ),
    combinations: input.combinations.filter((c) => {
      const legs = Array.isArray(c.selections) ? c.selections : [];
      if (legs.length > 0 && legs.every((l) => l.kickoffIso)) {
        const latestLeg = legs.map((l) => l.kickoffIso).sort().slice(-1)[0];
        return isOnOrAfterPublicEpoch(null, latestLeg, c.createdAt, startDateUtc3);
      }
      return isOnOrAfterPublicEpoch(null, null, c.createdAt, startDateUtc3);
    }),
  };
}

export function settlePrediction(
  prediction: MatchPrediction,
  fixture: FootballFixture
): MatchPrediction {
  if (fixture.matchStatus === 'POSTPONED') {
    return { ...prediction, settlementStatus: 'POSTPONED', updatedAt: new Date().toISOString() };
  }
  if (fixture.matchStatus === 'CANCELLED') {
    return { ...prediction, settlementStatus: 'VOID', updatedAt: new Date().toISOString() };
  }
  if (fixture.matchStatus === 'FINISHED') {
    const hg = fixture.homeGoals;
    const ag = fixture.awayGoals;
    if (hg == null || ag == null) {
      return { ...prediction, settlementStatus: 'UNVERIFIED', updatedAt: new Date().toISOString() };
    }
    const won =
      prediction.market === 'OVER_2_5'
        ? hg + ag >= 3
        : prediction.market === 'BTTS_YES'
          ? hg >= 1 && ag >= 1
          : prediction.market === 'HOME_WIN'
            ? hg > ag
            : prediction.market === 'DRAW'
              ? hg === ag
              : prediction.market === 'AWAY_WIN'
                ? hg < ag
                : false;
    return {
      ...prediction,
      settlementStatus: won ? 'WON' : 'LOST',
      actualHomeGoals: hg,
      actualAwayGoals: ag,
      updatedAt: new Date().toISOString(),
    };
  }
  return prediction;
}

export function settleCombination(
  combo: OddsCombination,
  settledPredictionsById: Map<string, MatchPrediction>
): OddsCombination {
  const selections = combo.selections;
  if (!selections || selections.length === 0) return combo;

  const allPreds = Array.from(settledPredictionsById.values());
  const statuses = selections.map((sel) => {
    const direct = settledPredictionsById.get(sel.predictionId)?.settlementStatus;
    if (direct) return direct;
    const byMatch = allPreds.find(
      (p) => p.fixtureId === sel.fixtureId && p.market === sel.market
    )?.settlementStatus;
    return byMatch || 'PENDING';
  });

  let newStatus = combo.settlementStatus;
  if (statuses.some((s) => s === 'LOST')) {
    newStatus = 'LOST';
  } else if (
    statuses.some((s) => s === 'VOID' || s === 'POSTPONED') &&
    statuses.every((s) => s !== 'PENDING')
  ) {
    newStatus = 'VOID';
  } else if (statuses.every((s) => s === 'WON')) {
    newStatus = 'WON';
  } else if (
    statuses.some((s) => s === 'UNVERIFIED') &&
    statuses.every((s) => s !== 'PENDING')
  ) {
    newStatus = 'UNVERIFIED';
  } else {
    newStatus = 'PENDING';
  }

  return {
    ...combo,
    settlementStatus: newStatus,
    updatedAt: new Date().toISOString(),
  };
}

export function isEligibleVerifiedPlayerPick(pick: {
  verificationStatus: string;
  publishedBeforeKickoff?: boolean;
  wasRetroactiveReplay?: boolean;
  confirmedStarter?: boolean;
  lineupStatus?: 'CONFIRMED' | 'PROJECTED' | 'SUPERSEDED';
}): boolean {
  return (
    pick.verificationStatus === 'VERIFIED' &&
    pick.publishedBeforeKickoff !== false &&
    pick.wasRetroactiveReplay !== true &&
    pick.lineupStatus !== 'SUPERSEDED' &&
    (pick.confirmedStarter === true ||
      pick.lineupStatus === 'CONFIRMED' ||
      pick.lineupStatus === 'PROJECTED')
  );
}

export function evaluatePerformance(
  predictions: MatchPrediction[],
  combinations: OddsCombination[],
  cardPredictions: PlayerCardPrediction[] = [],
  attackerPredictions: PlayerAttackerPrediction[] = []
): PerformanceSummary {
  const verifiedMatches = predictions.filter(
    (p) =>
      p.verificationStatus === 'VERIFIED' &&
      p.publishedBeforeKickoff !== false &&
      p.wasRetroactiveReplay !== true
  );
  const settledMatches = verifiedMatches.filter(
    (p) => p.settlementStatus === 'WON' || p.settlementStatus === 'LOST'
  );
  const matchWonCount = settledMatches.filter((p) => p.settlementStatus === 'WON').length;
  const matchLostCount = settledMatches.filter((p) => p.settlementStatus === 'LOST').length;
  const matchVoidCount = verifiedMatches.filter(
    (p) => p.settlementStatus === 'VOID' || p.settlementStatus === 'POSTPONED'
  ).length;
  const matchPendingCount = verifiedMatches.filter(
    (p) => p.settlementStatus === 'PENDING' || p.settlementStatus === 'UNVERIFIED'
  ).length;

  const verifiedCards = cardPredictions.filter(
    (c) =>
      isEligibleVerifiedPlayerPick(c) &&
      isAllowedYellowCardCompetition(c.competition) &&
      (c.settlementStatus !== 'PENDING' || isEligiblePendingCardPosition(c.position))
  );
  const settledCards = verifiedCards.filter(
    (c) => c.settlementStatus === 'WON' || c.settlementStatus === 'LOST'
  );
  const cardWonCount = settledCards.filter((c) => c.settlementStatus === 'WON').length;
  const cardLostCount = settledCards.filter((c) => c.settlementStatus === 'LOST').length;
  const cardVoidCount = verifiedCards.filter(
    (c) => c.settlementStatus === 'VOID' || c.settlementStatus === 'POSTPONED'
  ).length;
  const cardPendingCount = verifiedCards.filter(
    (c) => c.settlementStatus === 'PENDING' || c.settlementStatus === 'UNVERIFIED'
  ).length;

  // Strictly 2+ Shots on Target only — Score or Assist has been completely removed
  const verifiedShots = attackerPredictions.filter(
    (a) => a.marketType === 'SHOTS_ON_TARGET_2_PLUS' && isEligibleVerifiedPlayerPick(a)
  );
  const settledShots = verifiedShots.filter(
    (a) => a.settlementStatus === 'WON' || a.settlementStatus === 'LOST'
  );
  const shotsVoidCount = verifiedShots.filter(
    (a) => a.settlementStatus === 'VOID' || a.settlementStatus === 'POSTPONED'
  ).length;
  const shotsPendingCount = verifiedShots.filter(
    (a) => a.settlementStatus === 'PENDING' || a.settlementStatus === 'UNVERIFIED'
  ).length;
  const shotsWonCount = settledShots.filter((a) => a.settlementStatus === 'WON').length;
  const shotsLostCount = settledShots.filter((a) => a.settlementStatus === 'LOST').length;

  const overSettled = settledMatches.filter((p) => p.market === 'OVER_2_5');
  const overWon = overSettled.filter((p) => p.settlementStatus === 'WON').length;
  const bttsSettled = settledMatches.filter((p) => p.market === 'BTTS_YES');
  const bttsWon = bttsSettled.filter((p) => p.settlementStatus === 'WON').length;

  const totalSettled = settledMatches.length + settledCards.length + settledShots.length;
  const totalWon = matchWonCount + cardWonCount + shotsWonCount;
  const totalLost = matchLostCount + cardLostCount + shotsLostCount;
  const totalVoid = matchVoidCount + cardVoidCount + shotsVoidCount;
  const totalPending = matchPendingCount + cardPendingCount + shotsPendingCount;

  const settledCombos = combinations.filter(
    (c) => c.settlementStatus === 'WON' || c.settlementStatus === 'LOST'
  );
  const wonCombos = settledCombos.filter((c) => c.settlementStatus === 'WON').length;

  const cardHitRate =
    settledCards.length > 0 ? Number(((cardWonCount / settledCards.length) * 100).toFixed(1)) : 0;
  const shotsHitRate =
    settledShots.length > 0 ? Number(((shotsWonCount / settledShots.length) * 100).toFixed(1)) : 0;

  if (totalSettled === 0) {
    return {
      totalPredictions: verifiedMatches.length + verifiedCards.length + verifiedShots.length,
      settledCount: 0,
      wonCount: 0,
      lostCount: 0,
      voidCount: totalVoid,
      pendingCount: totalPending,
      hitRatePercent: 0,
      over25HitRate: 0,
      bttsHitRate: 0,
      accuracy: 0,
      precision: 0,
      recall: 0,
      brierScore: 0,
      logLoss: 0,
      calibrationError: 0,
      roiPercent: 0,
      netProfitUnits: 0,
      maxDrawdownPercent: 0,
      settledCombinations: settledCombos.length,
      wonCombinations: wonCombos,
      matchSettledCount: 0,
      matchWonCount: 0,
      matchLostCount: 0,
      cardSettledCount: 0,
      cardWonCount: 0,
      cardLostCount: 0,
      cardHitRate: 0,
      shotsSettledCount: 0,
      shotsWonCount: 0,
      shotsLostCount: 0,
      shotsHitRate: 0,
    };
  }

  const combinedAccuracy = totalWon / totalSettled;

  let brierSum = 0;
  let logLossSum = 0;
  let netProfit = 0;
  let peakEquity = 0;
  let equity = 0;
  let maxDrawdown = 0;
  let probSum = 0;
  let brierOutcomeSum = 0;
  let brierCount = 0;

  for (const p of settledMatches) {
    const y = p.settlementStatus === 'WON' ? 1.0 : 0.0;
    const prob = Math.min(0.99, Math.max(0.01, p.selectedProbability));
    probSum += prob;
    brierOutcomeSum += y;
    brierSum += (prob - y) ** 2;
    logLossSum += -(y * Math.log(prob) + (1.0 - y) * Math.log(1.0 - prob));
    brierCount++;

    const pnl = y === 1.0 ? p.decimalOdds - 1.0 : -1.0;
    netProfit += pnl;
    equity += pnl;
    if (equity > peakEquity) peakEquity = equity;
    const drawdown = peakEquity - equity;
    if (drawdown > maxDrawdown) maxDrawdown = drawdown;
  }

  for (const c of settledCards) {
    if (typeof c.bookingProbability === 'number' && Number.isFinite(c.bookingProbability)) {
      const y = c.settlementStatus === 'WON' ? 1.0 : 0.0;
      const prob = Math.min(0.99, Math.max(0.01, c.bookingProbability));
      probSum += prob;
      brierOutcomeSum += y;
      brierSum += (prob - y) ** 2;
      logLossSum += -(y * Math.log(prob) + (1.0 - y) * Math.log(1.0 - prob));
      brierCount++;
    }
  }

  for (const a of settledShots) {
    if (typeof a.goalAssistProbability === 'number' && Number.isFinite(a.goalAssistProbability)) {
      const y = a.settlementStatus === 'WON' ? 1.0 : 0.0;
      const prob = Math.min(0.99, Math.max(0.01, a.goalAssistProbability));
      probSum += prob;
      brierOutcomeSum += y;
      brierSum += (prob - y) ** 2;
      logLossSum += -(y * Math.log(prob) + (1.0 - y) * Math.log(1.0 - prob));
      brierCount++;
    }
  }

  const brierScore = brierCount > 0 ? brierSum / brierCount : 0;
  const logLoss = brierCount > 0 ? logLossSum / brierCount : 0;
  const meanPred = brierCount > 0 ? probSum / brierCount : combinedAccuracy;
  const meanActual = brierCount > 0 ? brierOutcomeSum / brierCount : combinedAccuracy;
  const calibrationError = Math.abs(meanPred - meanActual);
  const roiPercent =
    settledMatches.length > 0 ? (netProfit / settledMatches.length) * 100.0 : 0;
  const maxDrawdownPercent =
    settledMatches.length > 0 ? (maxDrawdown / Math.max(1.0, settledMatches.length)) * 100.0 : 0;

  return {
    totalPredictions: verifiedMatches.length + verifiedCards.length + verifiedShots.length,
    settledCount: totalSettled,
    wonCount: totalWon,
    lostCount: totalLost,
    voidCount: totalVoid,
    pendingCount: totalPending,
    hitRatePercent: Number((combinedAccuracy * 100).toFixed(1)),
    over25HitRate:
      overSettled.length > 0 ? Number(((overWon / overSettled.length) * 100).toFixed(1)) : 0,
    bttsHitRate:
      bttsSettled.length > 0 ? Number(((bttsWon / bttsSettled.length) * 100).toFixed(1)) : 0,
    accuracy: combinedAccuracy,
    precision: combinedAccuracy,
    recall: combinedAccuracy,
    brierScore,
    logLoss,
    calibrationError,
    roiPercent,
    netProfitUnits: netProfit,
    maxDrawdownPercent,
    settledCombinations: settledCombos.length,
    wonCombinations: wonCombos,
    matchSettledCount: settledMatches.length,
    matchWonCount,
    matchLostCount,
    cardSettledCount: settledCards.length,
    cardWonCount,
    cardLostCount,
    cardHitRate,
    shotsSettledCount: settledShots.length,
    shotsWonCount,
    shotsLostCount,
    shotsHitRate,
  };
}

