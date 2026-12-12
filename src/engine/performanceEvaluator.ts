import type {
  FootballFixture,
  MatchPrediction,
  OddsCombination,
  PerformanceSummary,
} from '../types/pitch';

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

export function evaluatePerformance(
  predictions: MatchPrediction[],
  combinations: OddsCombination[]
): PerformanceSummary {
  const verifiedOnly = predictions.filter((p) => p.verificationStatus === 'VERIFIED');
  const settled = verifiedOnly.filter(
    (p) => p.settlementStatus === 'WON' || p.settlementStatus === 'LOST'
  );
  const wonCount = settled.filter((p) => p.settlementStatus === 'WON').length;
  const lostCount = settled.filter((p) => p.settlementStatus === 'LOST').length;
  const voidCount = verifiedOnly.filter(
    (p) => p.settlementStatus === 'VOID' || p.settlementStatus === 'POSTPONED'
  ).length;
  const pendingCount = verifiedOnly.filter(
    (p) => p.settlementStatus === 'PENDING' || p.settlementStatus === 'UNVERIFIED'
  ).length;

  const overSettled = settled.filter((p) => p.market === 'OVER_2_5');
  const overWon = overSettled.filter((p) => p.settlementStatus === 'WON').length;
  const bttsSettled = settled.filter((p) => p.market === 'BTTS_YES');
  const bttsWon = bttsSettled.filter((p) => p.settlementStatus === 'WON').length;

  const settledCombos = combinations.filter(
    (c) => c.settlementStatus === 'WON' || c.settlementStatus === 'LOST'
  );
  const wonCombos = settledCombos.filter((c) => c.settlementStatus === 'WON').length;

  if (settled.length === 0) {
    return {
      totalPredictions: verifiedOnly.length,
      settledCount: 0,
      wonCount: 0,
      lostCount: 0,
      voidCount,
      pendingCount,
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
    };
  }

  const accuracy = wonCount / settled.length;
  const precision = accuracy;
  const recall = wonCount / Math.max(1, settled.length);

  let brierSum = 0;
  let logLossSum = 0;
  let netProfit = 0;
  let peakEquity = 0;
  let equity = 0;
  let maxDrawdown = 0;
  let probSum = 0;

  for (const p of settled) {
    const y = p.settlementStatus === 'WON' ? 1.0 : 0.0;
    const prob = Math.min(0.99, Math.max(0.01, p.selectedProbability));
    probSum += p.selectedProbability;
    brierSum += (prob - y) ** 2;
    logLossSum += -(y * Math.log(prob) + (1.0 - y) * Math.log(1.0 - prob));

    const pnl = y === 1.0 ? p.decimalOdds - 1.0 : -1.0;
    netProfit += pnl;
    equity += pnl;
    if (equity > peakEquity) peakEquity = equity;
    const drawdown = peakEquity - equity;
    if (drawdown > maxDrawdown) maxDrawdown = drawdown;
  }

  const brierScore = brierSum / settled.length;
  const logLoss = logLossSum / settled.length;
  const meanPred = probSum / settled.length;
  const calibrationError = Math.abs(meanPred - accuracy);
  const roiPercent = (netProfit / settled.length) * 100.0;
  const maxDrawdownPercent = (maxDrawdown / Math.max(1.0, settled.length)) * 100.0;

  return {
    totalPredictions: verifiedOnly.length,
    settledCount: settled.length,
    wonCount,
    lostCount,
    voidCount,
    pendingCount,
    hitRatePercent: Number((accuracy * 100).toFixed(1)),
    over25HitRate:
      overSettled.length > 0 ? Number(((overWon / overSettled.length) * 100).toFixed(1)) : 0,
    bttsHitRate:
      bttsSettled.length > 0 ? Number(((bttsWon / bttsSettled.length) * 100).toFixed(1)) : 0,
    accuracy,
    precision,
    recall,
    brierScore,
    logLoss,
    calibrationError,
    roiPercent,
    netProfitUnits: netProfit,
    maxDrawdownPercent,
    settledCombinations: settledCombos.length,
    wonCombinations: wonCombos,
  };
}
