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
  const liveOddsBonus = c.hasLiveBookmakerOdds ? 0.05 : -0.025;
  const safeEdge = Number.isFinite(c.edgeValue) ? Math.max(-0.1, Math.min(0.28, c.edgeValue)) : 0;
  const safeFairEdge = Number.isFinite(c.fairEdgeValue ?? NaN)
    ? Math.max(-0.1, Math.min(0.25, c.fairEdgeValue as number))
    : 0;
  return (
    safeEdge * 0.45 +
    safeFairEdge * 0.2 +
    c.confidenceScore * 0.2 +
    c.selectedProbability * 0.15 +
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
 * Removes duplicate PENDING picks.
 * - Default mode (allowMultipleMarketsPerFixture = false): keeps strictly ONE pending pick per fixture
 *   and drops pending picks when any pick on that fixture has already settled.
 * - Multi-market mode (allowMultipleMarketsPerFixture = true, Stage 2+): evaluates and deduplicates each
 *   (fixtureId, market) pair independently so verified 1X2, Over 2.5, and BTTS picks on the same match coexist.
 */
export function dedupePendingPredictionsByFixture(
  predictions: MatchPrediction[],
  options?: { allowMultipleMarketsPerFixture?: boolean }
): MatchPrediction[] {
  const allowMulti = options?.allowMultipleMarketsPerFixture === true;
  const settled: MatchPrediction[] = [];
  const pendingBestByKey = new Map<string, MatchPrediction>();
  const settledKeys = new Set<string>();

  for (const p of predictions) {
    const fxKey = p.fixtureId || `${p.homeTeam}__${p.awayTeam}__${p.matchDateUtc3}`;
    const dedupeKey = allowMulti ? `${fxKey}::${p.market}` : fxKey;
    if (p.settlementStatus !== 'PENDING') {
      settled.push(p);
      settledKeys.add(dedupeKey);
    }
  }

  for (const p of predictions) {
    if (p.settlementStatus !== 'PENDING') continue;
    const fxKey = p.fixtureId || `${p.homeTeam}__${p.awayTeam}__${p.matchDateUtc3}`;
    const dedupeKey = allowMulti ? `${fxKey}::${p.market}` : fxKey;
    if (settledKeys.has(dedupeKey)) continue;
    const prev = pendingBestByKey.get(dedupeKey);
    if (!prev) {
      pendingBestByKey.set(dedupeKey, p);
      continue;
    }
    const prevVerifiedRank = prev.verificationStatus === 'VERIFIED' ? 1 : 0;
    const nextVerifiedRank = p.verificationStatus === 'VERIFIED' ? 1 : 0;
    if (
      nextVerifiedRank > prevVerifiedRank ||
      (nextVerifiedRank === prevVerifiedRank &&
        computeGoalsCandidateCompositeScore(p) > computeGoalsCandidateCompositeScore(prev))
    ) {
      pendingBestByKey.set(dedupeKey, p);
    }
  }

  return [...pendingBestByKey.values(), ...settled].sort((a, b) =>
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
  options?: { minFloor?: number; autoCeiling?: number; clampToAutoCeiling?: boolean }
): BalancedCalibrationResult {
  const minFloor = options?.minFloor ?? 0.50;
  const autoCeiling = options?.autoCeiling ?? 0.58;
  const clampToAutoCeiling = options?.clampToAutoCeiling === true;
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
    const clampedShort = clampToAutoCeiling
      ? Math.min(autoCeiling, Math.max(minFloor, currentThreshold))
      : currentThreshold;
    return {
      nextThreshold: clampedShort,
      winningCount: wins.length,
      losingCount: losses.length,
      hitRate: Number(hitRate.toFixed(4)),
      winningAvgProb,
      recentLosingStreak,
      changed: Math.abs(clampedShort - currentThreshold) >= 0.01,
      rationale:
        clampedShort < currentThreshold
          ? `Clamped threshold back to ${(clampedShort * 100).toFixed(0)}% auto-tune ceiling (${total}/4 settled picks).`
          : `Insufficient sample (${total}/4 settled picks) for auto-calibration.`,
    };
  }

  // Empirical baseline from recent settled outcomes (recency weighted)
  let baseTarget = clampToAutoCeiling
    ? Math.min(autoCeiling, Math.max(minFloor, currentThreshold))
    : currentThreshold;
  let rationale = '';

  const recentSlice = valid.slice(0, 12);
  const recentWins = recentSlice.filter((s) => s.won).length;
  const recentRate = recentWins / recentSlice.length;

  if (recentLosingStreak >= 3) {
    const bump = Math.min(0.06, 0.02 + (recentLosingStreak - 2) * 0.01);
    baseTarget = baseTarget + bump;
    rationale = `Raised +${Math.round(bump * 100)}% after ${recentLosingStreak} straight losses (${Math.round(hitRate * 100)}% hit rate), capped at ${Math.round(autoCeiling * 100)}%.`;
  } else if (recentRate < 0.50 || hitRate < 0.50) {
    const severity = Math.max(0.50 - Math.min(recentRate, hitRate), 0.02);
    const bump = Math.min(0.05, Math.max(0.02, severity * 0.25));
    baseTarget = baseTarget + bump;
    rationale = `Raised +${Math.round(bump * 100)}% due to weak ${Math.round(hitRate * 100)}% hit rate (${wins.length}W-${losses.length}L), capped at ${Math.round(autoCeiling * 100)}%.`;
  } else if (hitRate < 0.58) {
    baseTarget = Math.max(baseTarget, winningAvgProb + 0.01);
    rationale = `Tightened toward ${(Math.min(autoCeiling, baseTarget) * 100).toFixed(0)}% on mixed ${Math.round(hitRate * 100)}% hit rate (${wins.length}W-${losses.length}L).`;
  } else if (hitRate >= 0.65 && wins.length >= 6) {
    // Allow gradual relaxation toward winning mean, never below safe floor
    baseTarget = Math.max(minFloor, (baseTarget * 0.65) + (winningAvgProb * 0.35));
    rationale = `Calibrated from strong ${Math.round(hitRate * 100)}% hit rate (${wins.length}W-${losses.length}L, winning avg ${(winningAvgProb * 100).toFixed(1)}%).`;
  } else {
    rationale = `Held steady at ${(baseTarget * 100).toFixed(0)}% (${wins.length}W-${losses.length}L, ${Math.round(hitRate * 100)}% hit rate).`;
  }

  const effectiveCeiling =
    !clampToAutoCeiling && currentThreshold > autoCeiling ? currentThreshold : autoCeiling;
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

function criticBandLabel(passes: number | undefined, total = 10): string {
  const p = Number(passes);
  if (!Number.isFinite(p) || p <= 0) return 'UNKNOWN';
  const ratio = total > 0 ? p / total : p / 10;
  if (ratio >= 0.9) return '9-10/10';
  if (ratio >= 0.8) return '8/10';
  if (ratio >= 0.7) return '7/10';
  return '<7/10';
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
 * Generates crisp, quantitative diagnostic lessons from settled telemetry when an LLM
 * is rate-limited or unavailable — avoiding generic boilerplate strings.
 */
export function buildDiagnosticPostMortemLesson(input: {
  marketLabel: string;
  competition: string;
  won: boolean;
  modelProb?: number;
  decimalOdds?: number;
  expectedTotalGoals?: number;
  actualTotalGoals?: number | null;
  criticPasses?: number;
  criticCount?: number;
  statsBasis?: string;
  playerName?: string;
  position?: string;
  actualStat?: string;
}): string {
  const probPct = Number.isFinite(input.modelProb) ? `${((input.modelProb as number) * 100).toFixed(1)}%` : null;
  const impliedPct =
    Number.isFinite(input.decimalOdds) && (input.decimalOdds as number) > 1
      ? `${((1 / (input.decimalOdds as number)) * 100).toFixed(1)}%`
      : null;
  const critics =
    Number.isFinite(input.criticPasses) && Number.isFinite(input.criticCount)
      ? `${input.criticPasses}/${input.criticCount} critics`
      : null;
  const basisTag = input.statsBasis && input.statsBasis !== 'UNKNOWN' ? `basis=${input.statsBasis}` : null;

  if (input.playerName) {
    const parts = [
      input.position || null,
      probPct ? `prob ${probPct}` : null,
      critics,
      input.actualStat || null,
    ].filter(Boolean);
    return input.won
      ? `Validated ${input.marketLabel} WIN profile in ${input.competition} (${parts.join(', ')}): repeat verified starter + matchup alignment.`
      : `Flagged ${input.marketLabel} LOSS miss in ${input.competition} (${parts.join(', ')}): tighten role/matchup check before republishing similar profiles.`;
  }

  const xgGap =
    Number.isFinite(input.expectedTotalGoals) && typeof input.actualTotalGoals === 'number'
      ? `xG ${(input.expectedTotalGoals as number).toFixed(2)} vs FT ${input.actualTotalGoals}`
      : Number.isFinite(input.expectedTotalGoals)
        ? `xG ${(input.expectedTotalGoals as number).toFixed(2)}`
        : null;
  const oddsTag =
    probPct && impliedPct
      ? `model ${probPct} vs implied ${impliedPct} @ ${(input.decimalOdds as number).toFixed(2)}`
      : probPct
        ? `model ${probPct}`
        : null;
  const diag = [xgGap, oddsTag, critics, basisTag].filter(Boolean).join(', ');
  return input.won
    ? `Repeat ${input.marketLabel} WIN structure in ${input.competition} (${diag}).`
    : `Audit ${input.marketLabel} LOSS gap in ${input.competition} (${diag}): penalize similar odds/basis variance.`;
}

/**
 * Builds structured win/loss memory across competitions, markets, odds bands,
 * stats bases, pricing sources, xG bands, critic bands, and player competitions —
 * plus enforceable blocking/penalty rules and dynamic critic minimum upgrade.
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
  const settledCards = cardPredictions.filter(
    (c) =>
      c.verificationStatus === 'VERIFIED' &&
      c.publishedBeforeKickoff !== false &&
      c.lineupStatus !== 'SUPERSEDED' &&
      (c.settlementStatus === 'WON' || c.settlementStatus === 'LOST')
  );
  const settledAttackers = attackerPredictions.filter(
    (a) =>
      a.marketType === 'SHOTS_ON_TARGET_2_PLUS' &&
      a.verificationStatus === 'VERIFIED' &&
      a.publishedBeforeKickoff !== false &&
      a.lineupStatus !== 'SUPERSEDED' &&
      (a.settlementStatus === 'WON' || a.settlementStatus === 'LOST')
  );

  const byCompetition = tallyBuckets(
    settledGoals.map((p) => ({ key: p.competition || 'Unknown', won: p.settlementStatus === 'WON' }))
  ).slice(0, 40);

  const marketRows: Array<{ key: string; won: boolean }> = [
    ...settledGoals.map((p) => ({ key: p.market, won: p.settlementStatus === 'WON' })),
    ...settledCards.map((c) => ({ key: 'PLAYER_CARD', won: c.settlementStatus === 'WON' })),
    ...settledAttackers.map((a) => ({
      key: 'SHOTS_ON_TARGET_2_PLUS',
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
  const byCriticBand = tallyBuckets(
    settledGoals.map((p) => ({
      key: criticBandLabel(p.criticPasses, p.criticCount ?? 10),
      won: p.settlementStatus === 'WON',
    }))
  );
  const byPlayerCompetition = tallyBuckets([
    ...settledCards.map((c) => ({ key: c.competition || 'Unknown', won: c.settlementStatus === 'WON' })),
    ...settledAttackers.map((a) => ({ key: a.competition || 'Unknown', won: a.settlementStatus === 'WON' })),
  ]).slice(0, 30);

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

  for (const b of byXgBand) {
    if (b.total >= 5 && b.hitRate < 0.45 && b.key !== 'UNKNOWN') {
      activeRules.push({
        id: `rule_pen_xg_${b.key.replace(/[^a-z0-9]+/gi, '_')}`,
        scope: 'XG_BAND',
        targetKey: b.key,
        action: 'PENALIZE',
        hitRate: b.hitRate,
        sampleSize: b.total,
        probPenalty: 0.035,
        reason: `xG band ${b.key} trailing (${b.wins}W-${b.losses}L, ${Math.round(b.hitRate * 100)}%).`,
      });
    }
  }

  const playerActiveRules: PostMortemRiskRule[] = [];
  for (const b of byPlayerCompetition) {
    const isMajor = classifyCompetitionTier(b.key).tier <= 2;
    if (!isMajor && b.total >= 6 && b.hitRate <= 0.35) {
      playerActiveRules.push({
        id: `rule_player_block_${b.key.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
        scope: 'PLAYER_COMPETITION',
        targetKey: b.key,
        action: 'BLOCK',
        hitRate: b.hitRate,
        sampleSize: b.total,
        probPenalty: 0.1,
        reason: `Blocked player market in ${b.key}: ${b.wins}W-${b.losses}L (${Math.round(b.hitRate * 100)}%).`,
      });
    } else if (!isMajor && b.total >= 4 && b.hitRate < 0.45) {
      playerActiveRules.push({
        id: `rule_player_pen_${b.key.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
        scope: 'PLAYER_COMPETITION',
        targetKey: b.key,
        action: 'PENALIZE',
        hitRate: b.hitRate,
        sampleSize: b.total,
        probPenalty: 0.045,
        reason: `Penalized player market in ${b.key}: ${b.wins}W-${b.losses}L (${Math.round(b.hitRate * 100)}%).`,
      });
    }
  }

  // Market-scoped rules per player competition so 2+ SoT misses never block Cards
  const byMarketComp = tallyBuckets([
    ...settledCards.map((c) => ({
      key: `PLAYER_CARD::${c.competition || 'Unknown'}`,
      won: c.settlementStatus === 'WON',
    })),
    ...settledAttackers.map((a) => ({
      key: `SHOTS_ON_TARGET_2_PLUS::${a.competition || 'Unknown'}`,
      won: a.settlementStatus === 'WON',
    })),
  ]);
  for (const b of byMarketComp) {
    if (b.total >= 6 && b.hitRate < 0.42) {
      playerActiveRules.push({
        id: `rule_player_mkt_${b.key.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
        scope: 'PLAYER_COMPETITION',
        targetKey: b.key,
        action: 'PENALIZE',
        hitRate: b.hitRate,
        sampleSize: b.total,
        probPenalty: 0.04,
        reason: `Penalized ${b.key.replace('::', ' in ')}: ${b.wins}W-${b.losses}L (${Math.round(b.hitRate * 100)}%).`,
      });
    }
  }

  // Self-upgrade minimum critic bar from 7/10 to 8/10 when 7/10 picks clearly underperform higher-conviction picks
  const c7 = byCriticBand.find((b) => b.key === '7/10');
  const c8 = byCriticBand.find((b) => b.key === '8/10');
  const c9 = byCriticBand.find((b) => b.key === '9-10/10');
  const highWins = (c8?.wins ?? 0) + (c9?.wins ?? 0);
  const highTotal = (c8?.total ?? 0) + (c9?.total ?? 0);
  const highRate = highTotal > 0 ? highWins / highTotal : 0;
  const recommendedMinCriticPasses =
    c7 && c7.total >= 6 && c7.hitRate < 0.45 && highTotal >= 6 && highRate > c7.hitRate + 0.08
      ? 8
      : 7;

  return {
    byCompetition,
    byMarket,
    byOddsBand,
    byStatsBasis,
    byPricingSource,
    byXgBand,
    byCriticBand,
    byPlayerCompetition,
    playerActiveRules: playerActiveRules.slice(0, 15),
    recommendedMinCriticPasses,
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
  const xgKey = xgBandLabel(cand.expectedTotalGoals);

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
      (r.scope === 'ODDS_BAND' && r.targetKey === oddsKey) ||
      (r.scope === 'XG_BAND' && r.targetKey === xgKey);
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

/**
 * Deterministic Post-Mortem risk gate for Player Markets (Cards and 2+ SoT).
 */
export function evaluatePlayerPostMortemRiskGate(
  competition: string,
  baseProbability: number,
  memory: PostMortemStructuredMemory | undefined | null,
  marketType?: 'PLAYER_CARD' | 'SHOTS_ON_TARGET_2_PLUS'
): RiskGateEvaluation {
  const matchedReasons: string[] = [];
  let totalPenalty = 0;
  let hardBlocked = false;
  const compLower = String(competition || '').toLowerCase();
  const isMajor = classifyCompetitionTier(competition).tier <= 2;
  const scopedLower = marketType ? `${marketType.toLowerCase()}::${compLower}` : null;

  for (const r of memory?.playerActiveRules ?? []) {
    if (r.scope !== 'PLAYER_COMPETITION') continue;
    const targetLower = r.targetKey.toLowerCase();
    const isScopedMatch = scopedLower !== null && targetLower === scopedLower;
    const isUnscopedLegacyMatch = targetLower === compLower && (!marketType || !isMajor);
    if (!isScopedMatch && !isUnscopedLegacyMatch) continue;
    matchedReasons.push(r.reason);
    if (r.action === 'BLOCK' && !isMajor) hardBlocked = true;
    else totalPenalty += r.probPenalty;
  }

  totalPenalty = Math.min(0.14, totalPenalty);
  const effectiveProbability = Math.max(0, Number((baseProbability - totalPenalty).toFixed(4)));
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

export function isMatchMarketType(m: PostMortemMarket): m is MarketType {
  return (
    m === 'OVER_2_5' ||
    m === 'BTTS_YES' ||
    m === 'HOME_WIN' ||
    m === 'DRAW' ||
    m === 'AWAY_WIN'
  );
}
