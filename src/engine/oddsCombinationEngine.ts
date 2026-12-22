import type {
  CombinationSelection,
  MatchPrediction,
  OddsCombination,
  RiskRating,
} from '../types/pitch';
import { MAX_PUBLIC_ODDS, MIN_PUBLIC_ODDS } from './poissonEngine';
import { getTierName } from '../utils/tierLabels';

let comboIdCounter = 0;

export function calculateCombinedOdds(odds: number[]): number {
  if (odds.length === 0) return 1.0;
  return odds.reduce((acc, o) => acc * o, 1.0);
}

interface CandidateCombo {
  picks: MatchPrediction[];
  combinedOdds: number;
  jointProbability: number;
}

function signatureOf(picks: MatchPrediction[]): string {
  return picks
    .map((p) => `${p.fixtureId}:${p.market}`)
    .sort()
    .join('|');
}

function toSpecialCombination(
  targetTier: '2' | '3' | '5' | '10',
  cand: CandidateCombo,
  idx: number
): OddsCombination {
  const roundedOdds = Math.round(cand.combinedOdds * 100.0) / 100.0;
  let risk: RiskRating = 'ELEVATED';
  if (cand.jointProbability >= 0.3 && cand.picks.length <= 3) risk = 'LOW';
  else if (cand.jointProbability >= 0.18 && cand.picks.length <= 4) risk = 'MEDIUM';
  else if (cand.jointProbability >= 0.1) risk = 'HIGH';

  const selections: CombinationSelection[] = cand.picks.map((pick) => ({
    predictionId: pick.id,
    fixtureId: pick.fixtureId,
    matchLabel: `${pick.homeTeam} vs ${pick.awayTeam}`,
    competition: pick.competition,
    kickoffIso: pick.kickoffIso,
    market: pick.market,
    decimalOdds: pick.decimalOdds,
    probability: pick.selectedProbability,
  }));

  const sources = Array.from(new Set(cand.picks.map((p) => p.dataSource).filter(Boolean))).join(', ');
  const timestamp = cand.picks[0]?.kickoffIso || new Date().toISOString();
  const now = new Date().toISOString();

  const seq = (comboIdCounter++).toString(36);
  return {
    id: `special_combo_t${targetTier}_${idx + 1}_${Date.now().toString(36).slice(-4)}_${seq}`,
    targetGroup: targetTier,
    combinationKind: 'SPECIAL',
    rangeGroup: getTierName(targetTier),
    combinedOdds: roundedOdds,
    jointProbability: Math.min(1.0, Math.max(0.0, cand.jointProbability)),
    riskRating: risk,
    verificationStatus: 'VERIFIED',
    settlementStatus: 'PENDING',
    selectionCount: cand.picks.length,
    selections,
    bookmakerSource: sources || 'Verified Odds Feed',
    oddsTimestampIso: timestamp,
    createdAt: now,
    updatedAt: now,
  };
}

export const SPECIAL_ODDS_TIERS: Array<'2' | '3' | '5' | '10'> = ['2', '3', '5', '10'];

/**
 * Generates elite Special Accumulator slips strictly from picks exceeding
 * the active market threshold, targeting 2x, 3x, 5x, and 10x multipliers.
 */
export function generateSpecialCombinations(
  aboveThresholdPredictions: MatchPrediction[],
  maxPerTarget = 2,
  maxLegsPerSlip = 6
): OddsCombination[] {
  const eligible = aboveThresholdPredictions
    .filter(
      (p) =>
        p.verificationStatus === 'VERIFIED' &&
        p.settlementStatus === 'PENDING' &&
        p.decimalOdds >= MIN_PUBLIC_ODDS &&
        p.decimalOdds <= MAX_PUBLIC_ODDS &&
        (p.isAboveThreshold === true || (typeof p.thresholdMargin === 'number' && p.thresholdMargin > 0))
    )
    .sort((a, b) => {
      const marginA = typeof a.thresholdMargin === 'number' ? a.thresholdMargin : 0;
      const marginB = typeof b.thresholdMargin === 'number' ? b.thresholdMargin : 0;
      return (
        marginB * 0.5 +
        b.selectedProbability * 0.3 +
        Math.max(0, b.edgeValue) * 0.2 -
        (marginA * 0.5 + a.selectedProbability * 0.3 + Math.max(0, a.edgeValue) * 0.2)
      );
    });

  if (eligible.length < 2) return [];

  const byFixture = new Map<string, MatchPrediction>();
  for (const pred of eligible) {
    const cur = byFixture.get(pred.fixtureId);
    const margin = typeof pred.thresholdMargin === 'number' ? pred.thresholdMargin : 0;
    const curMargin = cur && typeof cur.thresholdMargin === 'number' ? cur.thresholdMargin : -1;
    if (!cur || margin > curMargin || (margin === curMargin && pred.selectedProbability > cur.selectedProbability)) {
      byFixture.set(pred.fixtureId, pred);
    }
  }

  const bestPerFixture = Array.from(byFixture.values()).slice(0, 14);
  if (bestPerFixture.length < 2) return [];

  const candidates: CandidateCombo[] = [];
  const minOdds = 1.85;
  const maxOdds = 13.5;

  function dfs(
    startIdx: number,
    current: MatchPrediction[],
    currentOdds: number,
    currentJointProb: number
  ) {
    if (current.length >= 2 && currentOdds >= minOdds && currentOdds <= maxOdds) {
      candidates.push({
        picks: [...current],
        combinedOdds: currentOdds,
        jointProbability: currentJointProb,
      });
    }
    if (current.length >= maxLegsPerSlip || currentOdds > maxOdds || candidates.length > 3000) return;

    for (let i = startIdx; i < bestPerFixture.length; i++) {
      const pick = bestPerFixture[i];
      if (current.some((c) => c.fixtureId === pick.fixtureId)) continue;
      const nextOdds = currentOdds * pick.decimalOdds;
      if (nextOdds > maxOdds) continue;
      const sameLeagueCount = current.filter((c) => c.competition === pick.competition).length;
      const corrPenalty = sameLeagueCount > 0 ? 0.96 : 1.0;
      const nextProb = currentJointProb * pick.selectedProbability * corrPenalty;
      current.push(pick);
      dfs(i + 1, current, nextOdds, nextProb);
      current.pop();
    }
  }

  dfs(0, [], 1.0, 1.0);
  if (candidates.length === 0) return [];

  const results: OddsCombination[] = [];
  const globalSeen = new Set<string>();

  for (const tier of SPECIAL_ODDS_TIERS) {
    const targetVal = Number(tier);
    const toleranceMin = targetVal === 2 ? 1.85 : targetVal * 0.72;
    const toleranceMax = targetVal * 1.32;

    const rankedForTier = candidates
      .filter((c) => c.combinedOdds >= toleranceMin && c.combinedOdds <= toleranceMax)
      .sort((a, b) => {
        const scoreA =
          Math.abs(a.combinedOdds - targetVal) / targetVal +
          a.picks.length * 0.04 -
          a.jointProbability * 1.8;
        const scoreB =
          Math.abs(b.combinedOdds - targetVal) / targetVal +
          b.picks.length * 0.04 -
          b.jointProbability * 1.8;
        return scoreA - scoreB;
      });

    let added = 0;
    for (const cand of rankedForTier) {
      if (added >= maxPerTarget) break;
      const sig = signatureOf(cand.picks);
      if (globalSeen.has(sig)) continue;
      globalSeen.add(sig);
      results.push(toSpecialCombination(tier, cand, added));
      added++;
    }
  }

  return results.sort((a, b) => Number(a.targetGroup) - Number(b.targetGroup) || a.combinedOdds - b.combinedOdds);
}
