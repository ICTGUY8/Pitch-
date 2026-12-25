import type {
  MarketType,
  MatchPrediction,
  PlayerAttackerPrediction,
  PlayerCardPrediction,
  PostMortemBucketStat,
  PostMortemMarket,
  PostMortemRiskRule,
  PostMortemStructuredMemory,
} from '../types/pitch';
import { classifyCompetitionTier } from './coordinatorEngine';

export function computeGoalsCandidateCompositeScore(c: MatchPrediction): number {
  const tier = c.competitionTier ?? classifyCompetitionTier(c.competition).tier;
  const tierBonus =
    tier === 1 ? 0.08 : tier === 2 ? 0.05 : tier === 3 ? 0.04 : tier === 4 ? 0.01 : -0.04;
  const statsBonus =
    c.statsBasis === 'LEAGUE_STANDINGS'
      ? 0.06
      : c.statsBasis === 'CROSS_COMP_CACHE' || c.statsBasis === 'TEAM_STATS_API'
        ? 0.04
        : c.statsBasis === 'RECENT_FORM'
          ? 0.02
          : -0.02;
  const liveOddsBonus = c.hasLiveBookmakerOdds ? 0.045 : -0.02;
  const safeEdge = Number.isFinite(c.edgeValue) ? Math.max(-0.1, Math.min(0.25, c.edgeValue)) : 0;
  return (
    c.selectedProbability * 0.4 +
    safeEdge * 0.35 +
    c.confidenceScore * 0.25 +
    tierBonus +
    statsBonus +
    liveOddsBonus
  );
}

/**
 * Guarantees strictly ONE goals market (OVER_2_5 OR BTTS_YES) per fixture,
 * choosing the candidate with the higher composite score and value edge.
 */
export function selectBestGoalsMarketPerFixture(
  candidates: MatchPrediction[]
): MatchPrediction[] {
  const bestByFixture = new Map<string, MatchPrediction>();
  for (const cand of candidates) {
    const key = cand.fixtureId || `${cand.homeTeam}__${cand.awayTeam}__${cand.matchDateUtc3}`;
    const prev = bestByFixture.get(key);
    if (!prev) {
      bestByFixture.set(key, cand);
      continue;
    }
    const prevScore = computeGoalsCandidateCompositeScore(prev);
    const nextScore = computeGoalsCandidateCompositeScore(cand);
    if (
      nextScore > prevScore ||
      (Math.abs(nextScore - prevScore) < 0.0001 && cand.edgeValue > prev.edgeValue)
    ) {
      bestByFixture.set(key, cand);
    }
  }
  return Array.from(bestByFixture.values());
}

/**
 * Removes duplicate PENDING picks on the same matchday fixture (keeping the strongest one).
 * Never modifies or removes settled historical records (WON/LOST/VOID/POSTPONED).
 */
export function dedupePendingPredictionsByFixture(
  predictions: MatchPrediction[]
): MatchPrediction[] {
  const settled: MatchPrediction[] = [];
  const pendingBestByFixture = new Map<string, MatchPrediction>();
  const settledFixtureKeys = new Set<string>();

  for (const p of predictions) {
    const fxKey = p.fixtureId || `${p.homeTeam}__${p.awayTeam}__${p.matchDateUtc3}`;
    if (p.settlementStatus !== 'PENDING') {
      settled.push(p);
      settledFixtureKeys.add(fxKey);
    }
  }

  for (const p of predictions) {
    if (p.settlementStatus !== 'PENDING') continue;
    const fxKey = p.fixtureId || `${p.homeTeam}__${p.awayTeam}__${p.matchDateUtc3}`;
    // If a fixture already has a settled pick, don't leave a second market pending
    if (settledFixtureKeys.has(fxKey)) continue;
    const prev = pendingBestByFixture.get(fxKey);
    if (!prev) {
      pendingBestByFixture.set(fxKey, p);
      continue;
    }
    const prevVerifiedRank = prev.verificationStatus === 'VERIFIED' ? 1 : 0;
    const nextVerifiedRank = p.verificationStatus === 'VERIFIED' ? 1 : 0;
    if (
      nextVerifiedRank > prevVerifiedRank ||
      (nextVerifiedRank === prevVerifiedRank &&
        computeGoalsCandidateCompositeScore(p) > computeGoalsCandidateCompositeScore(prev))
    ) {
      pendingBestByFixture.set(fxKey, p);
    }
  }

  return [...pendingBestByFixture.values(), ...settled].sort((a, b) =>
    (b.kickoffIso || '').localeCompare(a.kickoffIso || '')
  );
}

export interface BalancedCalibrationResult {
  nextThreshold: number;
  winningCount: number;
  losingCount: number;
  hitRate: number;
  winningAvgProb: number;
  recentLosingStreak: number;
  changed: boolean;
  rationale: string;
}

/**
 * Balanced WIN + LOSS calibration across any market.
 * - Low hit rates or losing streaks RAISE thresholds aggressively (up to ceiling).
 * - Strong sustained hit rates relax slightly toward winning avg (never below safe floor).
 * - Preserves higher manual owner thresholds above the auto ceiling.
 */
export function computeBalancedThreshold(
  samples: Array<{ won: boolean; prob: number; kickoffIso: string }>,
  currentThreshold: number,
  options?: { minFloor?: number; autoCeiling?: number }
): BalancedCalibrationResult {
  const minFloor = options?.minFloor ?? 0.50;
  const autoCeiling = options?.autoCeiling ?? 0.70;
  const valid = samples
    .filter((s) => Number.isFinite(s.prob) && s.prob > 0)
    .sort((a, b) => (b.kickoffIso || '').localeCompare(a.kickoffIso || ''))
    .slice(0, 50);

  const wins = valid.filter((s) => s.won);
  const losses = valid.filter((s) => !s.won);
  const total = valid.length;
  const hitRate = total > 0 ? wins.length / total : 0;
  const winningAvgProb =
    wins.length > 0
      ? Number((wins.reduce((sum, w) => sum + w.prob, 0) / wins.length).toFixed(4))
      : currentThreshold;

  let recentLosingStreak = 0;
  for (const s of valid) {
    if (!s.won) recentLosingStreak++;
    else break;
  }

  if (total < 4) {
    return {
      nextThreshold: currentThreshold,
      winningCount: wins.length,
      losingCount: losses.length,
      hitRate: Number(hitRate.toFixed(4)),
      winningAvgProb,
      recentLosingStreak,
      changed: false,
      rationale: `Insufficient sample (${total}/4 settled picks) for auto-calibration.`,
    };
  }

  // Empirical baseline from recent settled outcomes (recency weighted)
  let baseTarget = currentThreshold;
  let rationale = '';

  const recentSlice = valid.slice(0, 12);
  const recentWins = recentSlice.filter((s) => s.won).length;
  const recentRate = recentWins / recentSlice.length;

  if (recentLosingStreak >= 3) {
    const bump = Math.min(0.08, 0.02 + (recentLosingStreak - 2) * 0.015);
    baseTarget = currentThreshold + bump;
    rationale = `Raised +${Math.round(bump * 100)}% after ${recentLosingStreak} straight losses (${Math.round(hitRate * 100)}% hit rate).`;
  } else if (recentRate < 0.50 || hitRate < 0.50) {
    const severity = Math.max(0.50 - Math.min(recentRate, hitRate), 0.02);
    const bump = Math.min(0.07, Math.max(0.02, severity * 0.25));
    baseTarget = currentThreshold + bump;
    rationale = `Raised +${Math.round(bump * 100)}% due to weak ${Math.round(hitRate * 100)}% hit rate (${wins.length}W-${losses.length}L).`;
  } else if (hitRate < 0.58) {
    baseTarget = Math.max(currentThreshold, winningAvgProb + 0.015);
    rationale = `Tightened toward ${(baseTarget * 100).toFixed(0)}% on mixed ${Math.round(hitRate * 100)}% hit rate (${wins.length}W-${losses.length}L).`;
  } else if (hitRate >= 0.65 && wins.length >= 6) {
    // Allow gradual relaxation toward winning mean, never below safe floor
    baseTarget = Math.max(minFloor, (currentThreshold * 0.65) + (winningAvgProb * 0.35));
    rationale = `Calibrated from strong ${Math.round(hitRate * 100)}% hit rate (${wins.length}W-${losses.length}L, winning avg ${(winningAvgProb * 100).toFixed(1)}%).`;
  } else {
    rationale = `Held steady at ${(currentThreshold * 100).toFixed(0)}% (${wins.length}W-${losses.length}L, ${Math.round(hitRate * 100)}% hit rate).`;
  }

  const effectiveCeiling = currentThreshold > autoCeiling ? currentThreshold : autoCeiling;
  const rounded = Math.round(baseTarget * 100) / 100;
  const nextThreshold = Math.min(effectiveCeiling, Math.max(minFloor, rounded));
  const changed = Math.abs(nextThreshold - currentThreshold) >= 0.01;

  return {
    nextThreshold,
    winningCount: wins.length,
    losingCount: losses.length,
    hitRate: Number(hitRate.toFixed(4)),
    winningAvgProb,
    recentLosingStreak,
    changed,
    rationale,
  };
}

function oddsBandLabel(odds: number): string {
  if (!Number.isFinite(odds) || odds <= 0) return 'UNKNOWN';
  if (odds < 1.55) return '1.44-1.54';
  if (odds < 1.75) return '1.55-1.74';
  if (odds < 1.95) return '1.75-1.94';
  return '1.95-2.20';
}

function xgBandLabel(xg: number): string {
  if (!Number.isFinite(xg) || xg <= 0) return 'UNKNOWN';
  if (xg < 2.6) return '2.1-2.59';
  if (xg < 3.2) return '2.6-3.19';
  if (xg < 4.0) return '3.2-3.99';
  return '4.0+';
}

function tallyBuckets(
  rows: Array<{ key: string; won: boolean }>
): PostMortemBucketStat[] {
  const map = new Map<string, { wins: number; losses: number }>();
  for (const r of rows) {
    const key = r.key.trim();
    if (!key) continue;
    const prev = map.get(key) ?? { wins: 0, losses: 0 };
    if (r.won) prev.wins++;
    else prev.losses++;
    map.set(key, prev);
  }
  return Array.from(map.entries())
    .map(([key, v]) => {
      const total = v.wins + v.losses;
      return {
        key,
        wins: v.wins,
        losses: v.losses,
        total,
        hitRate: total > 0 ? Number((v.wins / total).toFixed(4)) : 0,
      };
    })
    .sort((a, b) => b.total - a.total || b.hitRate - a.hitRate);
}

/**
 * Builds structured win/loss memory across competitions, markets, odds bands,
 * stats bases, pricing sources, and xG bands — plus enforceable blocking/penalty rules.
 */
export function computePostMortemMemoryStats(
  predictions: MatchPrediction[],
  cardPredictions: PlayerCardPrediction[] = [],
  attackerPredictions: PlayerAttackerPrediction[] = []
): PostMortemStructuredMemory {
  const settledGoals = predictions.filter(
    (p) =>
      p.verificationStatus === 'VERIFIED' &&
      p.wasRetroactiveReplay !== true &&
      p.publishedBeforeKickoff !== false &&
      (p.settlementStatus === 'WON' || p.settlementStatus === 'LOST')
  );

  const byCompetition = tallyBuckets(
    settledGoals.map((p) => ({ key: p.competition || 'Unknown', won: p.settlementStatus === 'WON' }))
  ).slice(0, 40);

  const marketRows: Array<{ key: string; won: boolean }> = [
    ...settledGoals.map((p) => ({ key: p.market, won: p.settlementStatus === 'WON' })),
    ...cardPredictions
      .filter(
        (c) =>
          c.verificationStatus === 'VERIFIED' &&
          c.publishedBeforeKickoff !== false &&
          c.lineupStatus !== 'SUPERSEDED' &&
          (c.settlementStatus === 'WON' || c.settlementStatus === 'LOST')
      )
      .map((c) => ({ key: 'PLAYER_CARD', won: c.settlementStatus === 'WON' })),
    ...attackerPredictions
      .filter(
        (a) =>
          a.verificationStatus === 'VERIFIED' &&
          a.publishedBeforeKickoff !== false &&
          a.lineupStatus !== 'SUPERSEDED' &&
          (a.settlementStatus === 'WON' || a.settlementStatus === 'LOST')
      )
      .map((a) => ({
        key:
          a.marketType === 'SHOTS_ON_TARGET_2_PLUS'
            ? 'SHOTS_ON_TARGET_2_PLUS'
            : 'SCORE_OR_ASSIST',
        won: a.settlementStatus === 'WON',
      })),
  ];

  const byMarket = tallyBuckets(marketRows);
  const byOddsBand = tallyBuckets(
    settledGoals.map((p) => ({ key: oddsBandLabel(p.decimalOdds), won: p.settlementStatus === 'WON' }))
  );
  const byStatsBasis = tallyBuckets(
    settledGoals.map((p) => ({ key: p.statsBasis || 'UNKNOWN', won: p.settlementStatus === 'WON' }))
  );
  const byPricingSource = tallyBuckets(
    settledGoals.map((p) => ({
      key: p.hasLiveBookmakerOdds ? 'LIVE_BOOKMAKER' : 'FAIR_MODEL_ONLY',
      won: p.settlementStatus === 'WON',
    }))
  );
  const byXgBand = tallyBuckets(
    settledGoals.map((p) => ({ key: xgBandLabel(p.expectedTotalGoals), won: p.settlementStatus === 'WON' }))
  );

  // Derive enforceable penalty & hard-block rules from real historical losses
  const activeRules: PostMortemRiskRule[] = [];
  for (const b of byCompetition) {
    if (b.total >= 5 && b.hitRate <= 0.35) {
      activeRules.push({
        id: `rule_block_comp_${b.key.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
        scope: 'COMPETITION',
        targetKey: b.key,
        action: 'BLOCK',
        hitRate: b.hitRate,
        sampleSize: b.total,
        probPenalty: 0.12,
        reason: `Blocked repeat trap: ${b.key} is ${b.wins}W-${b.losses}L (${Math.round(b.hitRate * 100)}% hit rate).`,
      });
    } else if (b.total >= 3 && b.hitRate < 0.45) {
      activeRules.push({
        id: `rule_pen_comp_${b.key.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
        scope: 'COMPETITION',
        targetKey: b.key,
        action: 'PENALIZE',
        hitRate: b.hitRate,
        sampleSize: b.total,
        probPenalty: 0.05,
        reason: `Penalized ${b.key}: weak ${b.wins}W-${b.losses}L (${Math.round(b.hitRate * 100)}% hit rate).`,
      });
    }
  }

  for (const b of byPricingSource) {
    if (b.total >= 5 && b.hitRate < 0.48) {
      activeRules.push({
        id: `rule_pen_price_${b.key.toLowerCase()}`,
        scope: 'PRICING_SOURCE',
        targetKey: b.key,
        action: b.total >= 10 && b.hitRate <= 0.35 ? 'BLOCK' : 'PENALIZE',
        hitRate: b.hitRate,
        sampleSize: b.total,
        probPenalty: 0.045,
        reason: `${b.key} underperforming (${b.wins}W-${b.losses}L, ${Math.round(b.hitRate * 100)}%).`,
      });
    }
  }

  for (const b of byStatsBasis) {
    if (b.total >= 5 && b.hitRate < 0.45) {
      activeRules.push({
        id: `rule_pen_basis_${b.key.toLowerCase()}`,
        scope: 'STATS_BASIS',
        targetKey: b.key,
        action: 'PENALIZE',
        hitRate: b.hitRate,
        sampleSize: b.total,
        probPenalty: 0.04,
        reason: `Stats basis ${b.key} trailing (${b.wins}W-${b.losses}L, ${Math.round(b.hitRate * 100)}%).`,
      });
    }
  }

  for (const b of byOddsBand) {
    if (b.total >= 5 && b.hitRate < 0.45) {
      activeRules.push({
        id: `rule_pen_odds_${b.key.replace(/[^0-9]+/g, '_')}`,
        scope: 'ODDS_BAND',
        targetKey: b.key,
        action: 'PENALIZE',
        hitRate: b.hitRate,
        sampleSize: b.total,
        probPenalty: 0.035,
        reason: `Odds band ${b.key} trailing (${b.wins}W-${b.losses}L, ${Math.round(b.hitRate * 100)}%).`,
      });
    }
  }

  return {
    byCompetition,
    byMarket,
    byOddsBand,
    byStatsBasis,
    byPricingSource,
    byXgBand,
    activeRules: activeRules.slice(0, 25),
    updatedAt: new Date().toISOString(),
  };
}

export interface RiskGateEvaluation {
  hardBlocked: boolean;
  totalPenalty: number;
  effectiveProbability: number;
  matchedReasons: string[];
}

/**
 * Deterministic enforcement gate executed inside ALL 10 critics and the Judge step.
 * Applies learned Post-Mortem loss rules AND stricter minor-league fair-model checks.
 */
export function evaluatePostMortemRiskGate(
  cand: MatchPrediction,
  memory: PostMortemStructuredMemory | undefined | null
): RiskGateEvaluation {
  const matchedReasons: string[] = [];
  let totalPenalty = 0;
  let hardBlocked = false;

  const tier = cand.competitionTier ?? classifyCompetitionTier(cand.competition).tier;
  const pricingKey = cand.hasLiveBookmakerOdds ? 'LIVE_BOOKMAKER' : 'FAIR_MODEL_ONLY';
  const oddsKey = oddsBandLabel(cand.decimalOdds);
  const basisKey = cand.statsBasis || 'UNKNOWN';

  // Baseline quality guard on model-only minor-league extreme-xG outliers
  if (!cand.hasLiveBookmakerOdds && tier >= 4) {
    totalPenalty += 0.035;
    matchedReasons.push(`No live bookmaker odds in minor tier T${tier} (-3.5% prob discipline).`);
  }
  if (!cand.hasLiveBookmakerOdds && cand.expectedTotalGoals >= 4.2 && cand.selectedProbability >= 0.80) {
    totalPenalty += 0.04;
    matchedReasons.push(`Uncalibrated extreme xG (${cand.expectedTotalGoals.toFixed(2)}) without live market validation.`);
  }

  const rules = memory?.activeRules ?? [];
  for (const r of rules) {
    const matched =
      (r.scope === 'COMPETITION' && r.targetKey.toLowerCase() === (cand.competition || '').toLowerCase()) ||
      (r.scope === 'PRICING_SOURCE' && r.targetKey === pricingKey) ||
      (r.scope === 'STATS_BASIS' && r.targetKey === basisKey) ||
      (r.scope === 'ODDS_BAND' && r.targetKey === oddsKey);
    if (!matched) continue;
    matchedReasons.push(r.reason);
    if (r.action === 'BLOCK') {
      hardBlocked = true;
    } else {
      totalPenalty += r.probPenalty;
    }
  }

  // Cap cumulative soft penalty so signals stay sane while genuinely filtering weak plays
  totalPenalty = Math.min(0.18, totalPenalty);
  const effectiveProbability = Math.max(0, Number((cand.selectedProbability - totalPenalty).toFixed(4)));
  return {
    hardBlocked,
    totalPenalty: Number(totalPenalty.toFixed(4)),
    effectiveProbability,
    matchedReasons,
  };
}

export function isGoalsMarketType(m: PostMortemMarket): m is MarketType {
  return m === 'OVER_2_5' || m === 'BTTS_YES';
}
