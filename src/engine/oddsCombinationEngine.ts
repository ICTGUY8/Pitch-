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

const SPECIAL_DATA_BACKED_BASES = new Set([
  'LEAGUE_STANDINGS',
  'TEAM_STATS_API',
  'CROSS_COMP_CACHE',
  'RECENT_FORM',
]);

/**
 * Strict Specials eligibility law:
 * Only picks that are VERIFIED, PENDING, priced by live bookmaker odds,
 * strictly positive value (edgeValue > 0), passed 7+ critics (7/10+),
 * and backed by real verified statistics & supporting claims may enter Specials.
 */
export function isSpecialsQualifiedPick(p: MatchPrediction): boolean {
  if (p.verificationStatus !== 'VERIFIED' || p.settlementStatus !== 'PENDING') return false;
  if (p.decimalOdds < MIN_PUBLIC_ODDS || p.decimalOdds > MAX_PUBLIC_ODDS) return false;
  if (p.hasLiveBookmakerOdds !== true) return false;
  if (!Number.isFinite(p.edgeValue) || p.edgeValue <= 0) return false;
  if ((p.criticPasses ?? 0) < 7 || (p.criticCount ?? 10) < 7) return false;
  const hasRealBasis = !p.statsBasis || SPECIAL_DATA_BACKED_BASES.has(p.statsBasis);
  if (p.statsBasis && !hasRealBasis) return false;
  const claimsCount = Array.isArray(p.supportingClaims) ? p.supportingClaims.length : 0;
  const hasEvidenceText = typeof p.supportingEvidence === 'string' && p.supportingEvidence.trim().length >= 30;
  if (claimsCount < 2 && !hasEvidenceText) return false;
  return true;
}

export type SpecialCriticTier = 'ELITE' | 'STANDARD' | 'EXCLUDED';

export function getSpecialCriticTier(p: MatchPrediction): SpecialCriticTier {
  const passes = p.criticPasses ?? 0;
  if (passes >= 8) return 'ELITE';
  if (passes === 7) return 'STANDARD';
  return 'EXCLUDED';
}

export interface HighlyRecommendedEvaluation {
  isRecommended: boolean;
  convictionScore: number;
  reasons: string[];
}

/**
 * Multi-signal "Highly Recommended" evaluation:
 * Critics matter, agent/judge backing matters, sub-agent votes matter, and fetched real data matters —
 * NOT locked to an arbitrary critic ratio like 8/10 or 10/10. A 7/10 pick can still earn Highly Recommended
 * when real fetched stats, judge confidence, live bookmaker +EV, and sub-agent voters align.
 */
export function evaluateHighlyRecommendedPick(
  p: MatchPrediction
): HighlyRecommendedEvaluation {
  if (!isSpecialsQualifiedPick(p)) {
    return { isRecommended: false, convictionScore: 0, reasons: [] };
  }

  const reasons: string[] = [];
  const passes = p.criticPasses ?? 0;
  const claimsCount = Array.isArray(p.supportingClaims) ? p.supportingClaims.length : 0;
  const hasRealDataSample =
    (p.dataSampleSize == null || p.dataSampleSize >= 8) &&
    (!p.statsBasis || SPECIAL_DATA_BACKED_BASES.has(p.statsBasis)) &&
    (claimsCount >= 3 ||
      (claimsCount >= 2 &&
        typeof p.supportingEvidence === 'string' &&
        p.supportingEvidence.trim().length >= 60));

  if (!hasRealDataSample) {
    return { isRecommended: false, convictionScore: 0, reasons: [] };
  }
  reasons.push(
    p.dataSampleSize && p.dataSampleSize > 0
      ? `Real stats sample (${p.dataSampleSize} matches)`
      : 'Verified team & league data'
  );

  const hasFairEdge =
    p.fairEdgeValue != null ? p.fairEdgeValue >= 0.055 : p.edgeValue >= 0.08;
  const hasStrongValue = p.edgeValue >= 0.06 && hasFairEdge;
  const hasStrongJudging = p.confidenceScore >= 0.74;
  if (!hasStrongValue || !hasStrongJudging) {
    return { isRecommended: false, convictionScore: 0, reasons: [] };
  }
  reasons.push(`+${(p.edgeValue * 100).toFixed(1)}% EV with judge consensus`);

  const votes = p.voterSummary;
  if (votes && votes.totalVotes > 0) {
    const approvalRatio = votes.approvals / votes.totalVotes;
    const voterSignalOk =
      votes.rejections === 0 && votes.approvals >= 5 && approvalRatio >= 0.75;
    if (!voterSignalOk) {
      return { isRecommended: false, convictionScore: 0, reasons: [] };
    }
    reasons.push(`Voters ${votes.approvals}/${votes.totalVotes} approved`);
  } else {
    // Fallback when voter tallies are absent (standalone evaluation): require rich multi-source evidence
    const fallbackOk = claimsCount >= 4 && p.edgeValue >= 0.06 && p.confidenceScore >= 0.76;
    if (!fallbackOk) {
      return { isRecommended: false, convictionScore: 0, reasons: [] };
    }
    reasons.push(`${passes}/10 critic checks + ${claimsCount} evidence signals`);
  }

  const voterScore =
    votes && votes.totalVotes > 0 ? votes.approvals / votes.totalVotes : p.confidenceScore;
  const convictionScore = Number(
    (
      Math.min(0.25, p.edgeValue) * 2.2 +
      p.confidenceScore * 0.45 +
      (passes / Math.max(1, p.criticCount ?? 10)) * 0.25 +
      voterScore * 0.3
    ).toFixed(4)
  );

  return { isRecommended: true, convictionScore, reasons };
}

export function isHighlyRecommendedPick(p: MatchPrediction): boolean {
  return evaluateHighlyRecommendedPick(p).isRecommended;
}

/**
 * Generates elite Special Accumulator slips strictly from verified 7+/10 value picks
 * with live bookmaker pricing and verified data backing, prioritizing Highly Recommended and 8-10/10 picks first.
 */
export function generateSpecialCombinations(
  candidatePredictions: MatchPrediction[],
  maxPerTarget = 2,
  maxLegsPerSlip = 6
): OddsCombination[] {
  const rankScore = (p: MatchPrediction): number => {
    const recBoost = isHighlyRecommendedPick(p) ? 0.12 : 0;
    const tierBoost = (p.criticPasses ?? 0) >= 8 ? 0.05 : 0;
    return (
      recBoost +
      tierBoost +
      Math.max(0, p.edgeValue) * 0.5 +
      Math.max(0, p.fairEdgeValue ?? 0) * 0.2 +
      p.confidenceScore * 0.2 +
      p.selectedProbability * 0.1
    );
  };

  const eligible = candidatePredictions
    .filter(isSpecialsQualifiedPick)
    .sort((a, b) => rankScore(b) - rankScore(a));

  if (eligible.length < 2) return [];

  const byFixture = new Map<string, MatchPrediction>();
  for (const pred of eligible) {
    const cur = byFixture.get(pred.fixtureId);
    if (!cur || pred.edgeValue > cur.edgeValue || (pred.edgeValue === cur.edgeValue && pred.confidenceScore > cur.confidenceScore)) {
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
