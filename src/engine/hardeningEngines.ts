import type {
  MarketType,
  MatchPrediction,
  PostMortemLesson,
  StatsBasis,
} from '../types/pitch.ts';
import { classifyCompetitionTier, type CompetitionTier } from './coordinatorEngine.ts';

export interface CalibrationFitResult {
  logitScale: number;
  sampleSize: number;
  meanPredictedBefore: number;
  meanPredictedAfter: number;
  actualHitRate: number;
  brierBefore: number;
  brierAfter: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function applyLogitScale(prob: number, scale: number): number {
  const p = clamp(prob, 0.02, 0.98);
  const logit = Math.log(p / (1 - p));
  return clamp(1 / (1 + Math.exp(-(logit * scale))), 0.02, 0.96);
}

/**
 * Fits a conservative temperature/Platt logit scale strictly from settled outcomes
 * to eliminate systematic overconfidence (minimizing Brier score).
 * Shrinks toward 0.78 when sample size is small (< 20).
 */
export function fitCalibrationLogitScale(
  samples: Array<{ rawProb: number; won: boolean }>,
  priorScale = 0.78
): CalibrationFitResult {
  const valid = samples.filter(
    (s) => Number.isFinite(s.rawProb) && s.rawProb > 0.01 && s.rawProb < 0.99
  );
  const n = valid.length;
  if (n < 8) {
    return {
      logitScale: priorScale,
      sampleSize: n,
      meanPredictedBefore: 0,
      meanPredictedAfter: 0,
      actualHitRate: 0,
      brierBefore: 0,
      brierAfter: 0,
    };
  }

  const evalScale = (scale: number) => {
    let brier = 0;
    let sumP = 0;
    for (const s of valid) {
      const p = applyLogitScale(s.rawProb, scale);
      const y = s.won ? 1 : 0;
      brier += (p - y) ** 2;
      sumP += p;
    }
    return { brier: brier / n, meanP: sumP / n };
  };

  const before = evalScale(1.0);
  const actualHitRate = valid.filter((s) => s.won).length / n;

  let bestScale = priorScale;
  let bestBrier = Number.POSITIVE_INFINITY;
  for (let sc = 0.3; sc <= 1.05; sc += 0.02) {
    const r = evalScale(sc);
    if (r.brier < bestBrier) {
      bestBrier = r.brier;
      bestScale = sc;
    }
  }

  // Empirical Bayes blend toward priorScale so small samples never overfit wildly
  const weight = n / (n + 16);
  const blended = Number(clamp(weight * bestScale + (1 - weight) * priorScale, 0.32, 1.0).toFixed(3));
  const after = evalScale(blended);

  return {
    logitScale: blended,
    sampleSize: n,
    meanPredictedBefore: Number(before.meanP.toFixed(4)),
    meanPredictedAfter: Number(after.meanP.toFixed(4)),
    actualHitRate: Number(actualHitRate.toFixed(4)),
    brierBefore: Number(before.brier.toFixed(4)),
    brierAfter: Number(after.brier.toFixed(4)),
  };
}

/**
 * Empirical Bayes shrinkage for small sample sizes so 2–4 match hot streaks
 * cannot inflate team expected goals to unrealistic extremes.
 */
export function shrinkRateTowardPrior(
  observedRate: number,
  priorRate: number,
  sampleSizeMatches: number,
  priorWeight = 6
): number {
  const safeN = Math.max(0, Number.isFinite(sampleSizeMatches) ? sampleSizeMatches : 0);
  const w = safeN / (safeN + Math.max(1, priorWeight));
  return w * observedRate + (1 - w) * priorRate;
}

export interface DistinctCriticCheck {
  index: number;
  name: string;
  passed: boolean;
  reason: string;
  hardGate: boolean;
}

export interface TenCriticEvaluationInput {
  market: MarketType;
  expectedHomeGoals: number;
  expectedAwayGoals: number;
  expectedTotalGoals: number;
  selectedProbability: number;
  effectiveProbability: number;
  minMarketThreshold: number;
  decimalOdds: number;
  hasLiveBookmakerOdds: boolean;
  edgeValue: number;
  minEdge: number;
  fairImpliedProbability?: number | null;
  sampleSizeMatches: number;
  statsBasis?: StatsBasis;
  competitionTier: CompetitionTier;
  riskGateHardBlocked: boolean;
  riskGatePenalty: number;
  homeAvgGoalsConceded: number;
  awayAvgGoalsConceded: number;
  homeAvgGoalsScored: number;
  awayAvgGoalsScored: number;
}

/**
 * 10 genuinely distinct quantitative critic checks across Over 2.5, BTTS, and 1X2 markets.
 * Prevents an LLM "PASS" from overriding hard math, EV, live-odds, or BLOCK rules.
 */
export function evaluateTenDistinctCritics(
  input: TenCriticEvaluationInput
): { checks: DistinctCriticCheck[]; passes: number; hardFailed: boolean; hardFailReasons: string[] } {
  const maxAllowedEdge = input.hasLiveBookmakerOdds ? input.edgeValue : -1;

  let fundamentalChecks: DistinctCriticCheck[];
  if (input.market === 'HOME_WIN') {
    fundamentalChecks = [
      {
        index: 0,
        name: 'home xG superiority',
        passed: input.expectedHomeGoals >= input.expectedAwayGoals + 0.25 && input.expectedHomeGoals >= 1.25,
        reason: `Home xG ${input.expectedHomeGoals.toFixed(2)} vs Away xG ${input.expectedAwayGoals.toFixed(2)}.`,
        hardGate: false,
      },
      {
        index: 1,
        name: 'home attack vs away defense split',
        passed: input.homeAvgGoalsScored >= 1.15 && input.awayAvgGoalsConceded >= 1.0,
        reason: `Home GF ${input.homeAvgGoalsScored.toFixed(2)} vs Away GA ${input.awayAvgGoalsConceded.toFixed(2)}.`,
        hardGate: false,
      },
      {
        index: 2,
        name: 'win margin dominance ratio',
        passed: input.expectedHomeGoals >= input.expectedAwayGoals * 1.18,
        reason: `Home/Away xG ratio ${(input.expectedHomeGoals / Math.max(0.2, input.expectedAwayGoals)).toFixed(2)}x.`,
        hardGate: false,
      },
      {
        index: 3,
        name: 'home defensive containment',
        passed: input.homeAvgGoalsConceded <= 1.65,
        reason: `Home conceded avg ${input.homeAvgGoalsConceded.toFixed(2)} GA/g (limit <= 1.65).`,
        hardGate: false,
      },
    ];
  } else if (input.market === 'AWAY_WIN') {
    fundamentalChecks = [
      {
        index: 0,
        name: 'away xG superiority',
        passed: input.expectedAwayGoals >= input.expectedHomeGoals + 0.20 && input.expectedAwayGoals >= 1.15,
        reason: `Away xG ${input.expectedAwayGoals.toFixed(2)} vs Home xG ${input.expectedHomeGoals.toFixed(2)}.`,
        hardGate: false,
      },
      {
        index: 1,
        name: 'away attack vs home defense split',
        passed: input.awayAvgGoalsScored >= 1.15 && input.homeAvgGoalsConceded >= 1.0,
        reason: `Away GF ${input.awayAvgGoalsScored.toFixed(2)} vs Home GA ${input.homeAvgGoalsConceded.toFixed(2)}.`,
        hardGate: false,
      },
      {
        index: 2,
        name: 'away road edge ratio',
        passed: input.expectedAwayGoals >= input.expectedHomeGoals * 1.15,
        reason: `Away/Home xG ratio ${(input.expectedAwayGoals / Math.max(0.2, input.expectedHomeGoals)).toFixed(2)}x.`,
        hardGate: false,
      },
      {
        index: 3,
        name: 'away defensive containment',
        passed: input.awayAvgGoalsConceded <= 1.60,
        reason: `Away conceded avg ${input.awayAvgGoalsConceded.toFixed(2)} GA/g (limit <= 1.60).`,
        hardGate: false,
      },
    ];
  } else if (input.market === 'DRAW') {
    const xgDiff = Math.abs(input.expectedHomeGoals - input.expectedAwayGoals);
    fundamentalChecks = [
      {
        index: 0,
        name: 'stalemate xG parity',
        passed: xgDiff <= 0.42 && input.expectedTotalGoals <= 2.95,
        reason: `|xG gap| ${xgDiff.toFixed(2)} (target <= 0.42), total ${input.expectedTotalGoals.toFixed(2)} xG.`,
        hardGate: false,
      },
      {
        index: 1,
        name: 'contained scoring tempo',
        passed: input.homeAvgGoalsScored + input.awayAvgGoalsScored <= 3.15,
        reason: `Combined scoring rate ${(input.homeAvgGoalsScored + input.awayAvgGoalsScored).toFixed(2)} GF/g.`,
        hardGate: false,
      },
      {
        index: 2,
        name: 'defensive symmetry balance',
        passed: Math.abs(input.homeAvgGoalsConceded - input.awayAvgGoalsConceded) <= 0.65,
        reason: `Conceded gap ${Math.abs(input.homeAvgGoalsConceded - input.awayAvgGoalsConceded).toFixed(2)} GA/g.`,
        hardGate: false,
      },
      {
        index: 3,
        name: 'draw structural probability floor',
        passed: input.selectedProbability >= 0.26,
        reason: `Model draw share ${(input.selectedProbability * 100).toFixed(1)}% (floor 26.0%).`,
        hardGate: false,
      },
    ];
  } else {
    const minTotalXg = input.market === 'OVER_2_5' ? 2.55 : 2.25;
    const minTeamGoalRate = input.market === 'BTTS_YES' ? 0.95 : 0.75;
    fundamentalChecks = [
      {
        index: 0,
        name: 'xG conversion sustainability',
        passed: input.expectedTotalGoals >= minTotalXg && input.expectedTotalGoals <= 4.6,
        reason: `Projected xG ${input.expectedTotalGoals.toFixed(2)} (target ${minTotalXg.toFixed(2)}–4.60).`,
        hardGate: false,
      },
      {
        index: 1,
        name: 'pace & low-block tempo risk',
        passed: input.homeAvgGoalsScored + input.awayAvgGoalsScored >= (input.market === 'OVER_2_5' ? 2.4 : 2.1),
        reason: `Combined scoring rate ${(input.homeAvgGoalsScored + input.awayAvgGoalsScored).toFixed(2)} GF/g.`,
        hardGate: false,
      },
      {
        index: 2,
        name: 'away attacking split',
        passed: input.expectedAwayGoals >= minTeamGoalRate && input.awayAvgGoalsScored >= minTeamGoalRate * 0.85,
        reason: `Away xG ${input.expectedAwayGoals.toFixed(2)} (avg scored ${input.awayAvgGoalsScored.toFixed(2)}).`,
        hardGate: false,
      },
      {
        index: 3,
        name: 'home defensive clean-sheet threat',
        passed: input.homeAvgGoalsConceded >= 0.85 && input.awayAvgGoalsConceded >= 0.85,
        reason: `Defensive splits ${input.homeAvgGoalsConceded.toFixed(2)}H / ${input.awayAvgGoalsConceded.toFixed(2)}A GA/g.`,
        hardGate: false,
      },
    ];
  }

  const checks: DistinctCriticCheck[] = [
    ...fundamentalChecks,
    {
      index: 4,
      name: 'sample size reliability',
      passed: input.sampleSizeMatches >= 6,
      reason: `Sample size ${input.sampleSizeMatches} matches (min 6 for full reliability).`,
      hardGate: false,
    },
    {
      index: 5,
      name: 'real stats basis integrity',
      passed:
        input.statsBasis === 'LEAGUE_STANDINGS' ||
        input.statsBasis === 'CROSS_COMP_CACHE' ||
        input.statsBasis === 'TEAM_STATS_API' ||
        (input.statsBasis === 'RECENT_FORM' && input.sampleSizeMatches >= 5),
      reason: `Stats basis: ${input.statsBasis || 'UNKNOWN'} (${input.sampleSizeMatches} matches).`,
      hardGate: false,
    },
    {
      index: 6,
      name: 'live bookmaker pricing check',
      passed: input.hasLiveBookmakerOdds,
      reason: input.hasLiveBookmakerOdds
        ? `Verified live bookmaker odds @ ${input.decimalOdds.toFixed(2)}.`
        : 'Missing live bookmaker odds (synthetic fair-model prices cannot verify real edge).',
      hardGate: true,
    },
    {
      index: 7,
      name: 'non-negative expected value edge',
      passed: input.hasLiveBookmakerOdds && maxAllowedEdge >= input.minEdge,
      reason: input.hasLiveBookmakerOdds
        ? `Model edge ${(input.edgeValue * 100).toFixed(1)}% vs minimum ${(input.minEdge * 100).toFixed(1)}%.`
        : 'No real market edge without live odds.',
      hardGate: true,
    },
    {
      index: 8,
      name: 'value vs fair implied probability',
      passed: input.hasLiveBookmakerOdds
        ? input.effectiveProbability >= (input.fairImpliedProbability ?? (1 / Math.max(1.01, input.decimalOdds)))
        : input.effectiveProbability >= input.minMarketThreshold,
      reason: input.hasLiveBookmakerOdds
        ? `Adjusted prob ${(input.effectiveProbability * 100).toFixed(1)}% vs fair implied ${(((input.fairImpliedProbability ?? (1 / Math.max(1.01, input.decimalOdds)))) * 100).toFixed(1)}%.`
        : `Adjusted prob ${(input.effectiveProbability * 100).toFixed(1)}% vs threshold ${(input.minMarketThreshold * 100).toFixed(1)}%.`,
      hardGate: true,
    },
    {
      index: 9,
      name: 'post-mortem risk gate & tier discipline',
      passed: !input.riskGateHardBlocked && input.riskGatePenalty <= 0.08 && input.competitionTier <= 3,
      reason: input.riskGateHardBlocked
        ? 'Hard-blocked by historical Post-Mortem loss memory.'
        : input.competitionTier >= 4
          ? `Minor league tier T${input.competitionTier} carries elevated goal variance.`
          : `Post-mortem penalty -${(input.riskGatePenalty * 100).toFixed(1)}%.`,
      hardGate: input.riskGateHardBlocked,
    },
  ];

  const passes = checks.filter((c) => c.passed).length;
  const hardFailReasons = checks.filter((c) => c.hardGate && !c.passed).map((c) => c.reason);
  return {
    checks,
    passes,
    hardFailed: hardFailReasons.length > 0,
    hardFailReasons,
  };
}

/**
 * Infers missing historical statsBasis and competitionTier so legacy settled records
 * contribute meaningfully to Post-Mortem memory buckets instead of sitting under "UNKNOWN".
 */
export function backfillPredictionMetadata(p: MatchPrediction): MatchPrediction {
  let changed = false;
  let competitionTier = p.competitionTier;
  if (competitionTier == null) {
    competitionTier = classifyCompetitionTier(p.competition).tier;
    changed = true;
  }
  let statsBasis = p.statsBasis;
  if (!statsBasis) {
    const src = String(p.dataSource || '').toLowerCase();
    const ev = String(p.supportingEvidence || '').toLowerCase();
    if (ev.includes('standings') || src.includes('standings')) statsBasis = 'LEAGUE_STANDINGS';
    else if (ev.includes('recent form') || ev.includes('recent match form')) statsBasis = 'RECENT_FORM';
    else if (ev.includes('cross-competition') || ev.includes('club stats')) statsBasis = 'CROSS_COMP_CACHE';
    else if (ev.includes('team statistics')) statsBasis = 'TEAM_STATS_API';
    else statsBasis = 'RECENT_FORM';
    changed = true;
  }
  return changed ? { ...p, competitionTier, statsBasis } : p;
}

/**
 * Selects the MOST RELEVANT Post-Mortem lessons for a given candidate fixture
 * (matching market, competition name/keywords, and outcome type) instead of only the newest global 2 lines.
 */
export function selectContextualLessons(
  cand: Pick<MatchPrediction, 'market' | 'competition' | 'homeTeam' | 'awayTeam'>,
  lessons: PostMortemLesson[],
  outcomeType: 'WIN_SIGNAL' | 'LOSS_WARNING',
  maxCount = 3
): string[] {
  if (!Array.isArray(lessons) || lessons.length === 0) return [];
  const compLower = String(cand.competition || '').toLowerCase();
  const compTokens = compLower.split(/[^a-z0-9]+/).filter((t) => t.length >= 4);
  const homeLower = String(cand.homeTeam || '').toLowerCase();
  const awayLower = String(cand.awayTeam || '').toLowerCase();

  return lessons
    .filter((l) => l.market === cand.market && l.outcomeType === outcomeType && Boolean(l.summary))
    .map((l) => {
      const s = l.summary.toLowerCase();
      let score = 0;
      if (compLower && s.includes(compLower)) score += 6;
      for (const tok of compTokens) {
        if (s.includes(tok)) score += 1.5;
      }
      if (homeLower.length >= 4 && s.includes(homeLower)) score += 4;
      if (awayLower.length >= 4 && s.includes(awayLower)) score += 4;
      return { summary: l.summary, score, createdAt: l.createdAt || '' };
    })
    .sort((a, b) => b.score - a.score || b.createdAt.localeCompare(a.createdAt))
    .slice(0, maxCount)
    .map((item) => item.summary);
}

/**
 * Detects whether genuine settled picks exist that have not yet been audited by Post-Mortem
 * (so startup/sync catches up instead of leaving memory stuck at 0 lessons).
 */
export function hasUnanalyzedSettledPicks(input: {
  predictions: MatchPrediction[];
  analyzedIds: string[];
  hasStructuredMemory: boolean;
}): boolean {
  const seen = new Set(input.analyzedIds);
  const settled = input.predictions.filter(
    (p) =>
      p.verificationStatus === 'VERIFIED' &&
      p.wasRetroactiveReplay !== true &&
      p.publishedBeforeKickoff !== false &&
      (p.settlementStatus === 'WON' || p.settlementStatus === 'LOST')
  );
  if (settled.length === 0) return false;
  if (!input.hasStructuredMemory) return true;
  return settled.some((p) => !seen.has(p.id));
}
