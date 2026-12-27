import type { FootballFixture, MatchPrediction, SourcedClaim } from '../types/pitch';
import { formatUtc3Date } from '../utils/formatting';
import { formatStatsBasisLabel } from './coordinatorEngine.ts';
import { shrinkRateTowardPrior } from './hardeningEngines.ts';
import { computeDeviggedTwoSidedProb } from './marketLineFeed.ts';

const MAX_GOALS = 10;
const HOME_ADVANTAGE_FACTOR = 1.08;
const DIXON_COLES_RHO = -0.075;
const DEFAULT_CALIBRATION_LOGIT_SCALE = 0.78;

export interface PoissonCalculationResult {
  expectedHomeGoals: number;
  expectedAwayGoals: number;
  expectedTotalGoals: number;
  over25Probability: number;
  bttsProbability: number;
  confidenceScore: number;
  supportingEvidence: string;
  contradictoryEvidence: string;
  supportingClaims: SourcedClaim[];
  contradictingClaims: SourcedClaim[];
  goalMatrix: number[][];
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

export function poissonPmf(lambda: number, k: number): number {
  if (k < 0 || lambda <= 0) return k === 0 ? 1.0 : 0.0;
  let logFactorial = 0.0;
  for (let i = 2; i <= k; i++) {
    logFactorial += Math.log(i);
  }
  return Math.exp(-lambda + k * Math.log(lambda) - logFactorial);
}

function dixonColesTau(h: number, a: number, lh: number, la: number, rho: number): number {
  if (h === 0 && a === 0) return 1.0 - lh * la * rho;
  if (h === 0 && a === 1) return 1.0 + lh * rho;
  if (h === 1 && a === 0) return 1.0 + la * rho;
  if (h === 1 && a === 1) return 1.0 - rho;
  return 1.0;
}

export function scorelineMatrix(lambdaHome: number, lambdaAway: number): number[][] {
  const lh = clamp(lambdaHome, 0.25, 4.5);
  const la = clamp(lambdaAway, 0.2, 4.2);
  const matrix: number[][] = Array.from({ length: MAX_GOALS + 1 }, () =>
    new Array(MAX_GOALS + 1).fill(0)
  );
  let totalMass = 0.0;
  for (let h = 0; h <= MAX_GOALS; h++) {
    const pH = poissonPmf(lh, h);
    for (let a = 0; a <= MAX_GOALS; a++) {
      const pA = poissonPmf(la, a);
      const tau = dixonColesTau(h, a, lh, la, DIXON_COLES_RHO);
      const cell = Math.max(0.0, pH * pA * tau);
      matrix[h][a] = cell;
      totalMass += cell;
    }
  }
  if (totalMass > 0.0) {
    for (let h = 0; h <= MAX_GOALS; h++) {
      for (let a = 0; a <= MAX_GOALS; a++) {
        matrix[h][a] /= totalMass;
      }
    }
  }
  return matrix;
}

function calibrateProbability(raw: number, scale = DEFAULT_CALIBRATION_LOGIT_SCALE): number {
  const clipped = clamp(raw, 0.02, 0.98);
  const logit = Math.log(clipped / (1.0 - clipped));
  const scaled = logit * clamp(scale, 0.3, 1.05);
  const prob = 1.0 / (1.0 + Math.exp(-scaled));
  return clamp(prob, 0.02, 0.92);
}

function computeDataConfidence(fixture: FootballFixture): number {
  let score = 0.45;
  score += Math.min(0.25, (fixture.sampleSizeMatches / 20.0) * 0.25);
  if (fixture.statsBasis === 'LEAGUE_PRIOR_WITH_NEWS') score -= 0.08;
  else if (fixture.statsBasis === 'RECENT_FORM') score += 0.02;
  if (fixture.homeXg != null && fixture.awayXg != null) score += 0.15;
  if (fixture.oddsAgeMinutes <= 30) score += 0.1;
  else if (fixture.oddsAgeMinutes <= 90) score += 0.05;
  if (fixture.freshnessMinutes <= 60) score += 0.05;
  return clamp(score, 0.1, 0.98);
}

export function analyzeFixture(
  fixture: FootballFixture,
  calibrationScale = DEFAULT_CALIBRATION_LOGIT_SCALE
): PoissonCalculationResult {
  const halfLeagueAvg = clamp(fixture.leagueAvgGoals / 2.0, 0.85, 2.2);
  const shrunkHomeScored = shrinkRateTowardPrior(fixture.homeAvgGoalsScored, halfLeagueAvg, fixture.sampleSizeMatches);
  const shrunkHomeConceded = shrinkRateTowardPrior(fixture.homeAvgGoalsConceded, halfLeagueAvg, fixture.sampleSizeMatches);
  const shrunkAwayScored = shrinkRateTowardPrior(fixture.awayAvgGoalsScored, halfLeagueAvg, fixture.sampleSizeMatches);
  const shrunkAwayConceded = shrinkRateTowardPrior(fixture.awayAvgGoalsConceded, halfLeagueAvg, fixture.sampleSizeMatches);

  const homeAttack = clamp(shrunkHomeScored / halfLeagueAvg, 0.5, 2.1);
  const homeDefense = clamp(shrunkHomeConceded / halfLeagueAvg, 0.5, 2.1);
  const awayAttack = clamp(shrunkAwayScored / halfLeagueAvg, 0.5, 2.1);
  const awayDefense = clamp(shrunkAwayConceded / halfLeagueAvg, 0.5, 2.1);

  let lambdaHome = halfLeagueAvg * homeAttack * awayDefense * HOME_ADVANTAGE_FACTOR;
  let lambdaAway = halfLeagueAvg * awayAttack * homeDefense;

  if (fixture.homeXg != null && fixture.homeXg > 0.0) {
    lambdaHome = 0.55 * lambdaHome + 0.45 * shrinkRateTowardPrior(fixture.homeXg, halfLeagueAvg, fixture.sampleSizeMatches);
  }
  if (fixture.awayXg != null && fixture.awayXg > 0.0) {
    lambdaAway = 0.55 * lambdaAway + 0.45 * shrinkRateTowardPrior(fixture.awayXg, halfLeagueAvg, fixture.sampleSizeMatches);
  }

  lambdaHome = clamp(lambdaHome, 0.25, 3.6);
  lambdaAway = clamp(lambdaAway, 0.2, 3.3);

  const matrix = scorelineMatrix(lambdaHome, lambdaAway);
  let pOver25 = 0.0;
  let pBtts = 0.0;
  for (let h = 0; h <= MAX_GOALS; h++) {
    for (let a = 0; a <= MAX_GOALS; a++) {
      const p = matrix[h][a];
      if (h + a >= 3) pOver25 += p;
      if (h >= 1 && a >= 1) pBtts += p;
    }
  }

  const calibratedOver25 = calibrateProbability(pOver25, calibrationScale);
  const calibratedBtts = calibrateProbability(pBtts, calibrationScale);
  const confidenceScore = computeDataConfidence(fixture);
  const expectedTotalGoals = lambdaHome + lambdaAway;

  const basisLabel = formatStatsBasisLabel(fixture.statsBasis);
  const statSource =
    fixture.sampleSizeMatches > 0
      ? `${fixture.source} · ${basisLabel} (${fixture.sampleSizeMatches} matches)`
      : `${fixture.source} · ${basisLabel}`;
  const supportingClaims: SourcedClaim[] = [
    {
      claim: `Goal tempo projection: Home xG ${lambdaHome.toFixed(2)}, Away xG ${lambdaAway.toFixed(2)} (total ${expectedTotalGoals.toFixed(2)} xG).`,
      source: 'Matchday Goal Index',
    },
    {
      claim: `${fixture.homeTeam} averages ${fixture.homeAvgGoalsScored.toFixed(2)} GF / ${fixture.homeAvgGoalsConceded.toFixed(2)} GA at home.`,
      source: statSource,
    },
    {
      claim: `${fixture.awayTeam} averages ${fixture.awayAvgGoalsScored.toFixed(2)} GF / ${fixture.awayAvgGoalsConceded.toFixed(2)} GA away.`,
      source: statSource,
    },
  ];

  const contradictingClaims: SourcedClaim[] = [];
  if (fixture.statsBasis === 'LEAGUE_PRIOR_WITH_NEWS') {
    contradictingClaims.push({
      claim: `Full competition standings unavailable; baseline goal tempo paired with matchday scouting widens variance.`,
      source: statSource,
    });
  } else if (fixture.sampleSizeMatches < 8) {
    contradictingClaims.push({
      claim: `Compact match sample (${fixture.sampleSizeMatches} matches) widens goal variance.`,
      source: statSource,
    });
  }
  if (fixture.homeAvgGoalsConceded < 0.9 || fixture.awayAvgGoalsConceded < 0.9) {
    contradictingClaims.push({
      claim: `Defensive split under 0.90 GA/game introduces clean-sheet variance.`,
      source: statSource,
    });
  }
  if (fixture.oddsAgeMinutes > 60) {
    contradictingClaims.push({
      claim: `Bookmaker quote age is ${fixture.oddsAgeMinutes}m (approaching threshold).`,
      source: fixture.oddsSource || 'Odds Feed',
    });
  }
  if (contradictingClaims.length === 0) {
    contradictingClaims.push({
      claim: `No major statistical contradictions above threshold.`,
      source: 'Market Quality Audit',
    });
  }

  return {
    expectedHomeGoals: lambdaHome,
    expectedAwayGoals: lambdaAway,
    expectedTotalGoals,
    over25Probability: calibratedOver25,
    bttsProbability: calibratedBtts,
    confidenceScore,
    supportingEvidence: supportingClaims.map((c) => `${c.claim} [${c.source}]`).join(' '),
    contradictoryEvidence: contradictingClaims.map((c) => `${c.claim} [${c.source}]`).join(' '),
    supportingClaims,
    contradictingClaims,
    goalMatrix: matrix,
  };
}

export const MIN_PUBLIC_ODDS = 1.44;
export const MAX_PUBLIC_ODDS = 2.20;

export function isWithinOddsBand(odds: number): boolean {
  return Number.isFinite(odds) && odds >= MIN_PUBLIC_ODDS && odds <= MAX_PUBLIC_ODDS;
}

export function buildCandidatePredictions(
  fixture: FootballFixture,
  over25Threshold: number,
  bttsThreshold: number,
  modelVersion: string,
  maxOddsAgeMinutes = 180,
  calibrationScale = DEFAULT_CALIBRATION_LOGIT_SCALE
): MatchPrediction[] {
  if (fixture.matchStatus !== 'SCHEDULED') return [];
  const hasPositiveRates =
    fixture.homeAvgGoalsScored > 0 &&
    fixture.awayAvgGoalsScored > 0 &&
    fixture.homeAvgGoalsConceded > 0 &&
    fixture.awayAvgGoalsConceded > 0;
  const hasRealBasis =
    fixture.statsBasis !== 'LEAGUE_PRIOR_WITH_NEWS' &&
    (fixture.sampleSizeMatches >= 2 ||
      (hasPositiveRates && fixture.statsBasis === 'RECENT_FORM'));
  if (!hasRealBasis) return [];

  const calc = analyzeFixture(fixture, calibrationScale);
  const candidates: MatchPrediction[] = [];
  const now = new Date().toISOString();
  const fixtureId = fixture.id.trim() || fixture.externalMatchId;
  const matchDateUtc3 = formatUtc3Date(fixture.kickoffIso);

  const defaultH2h =
    fixture.h2hSummary ||
    `Attacking index ${fixture.homeAvgGoalsScored.toFixed(1)} vs ${fixture.awayAvgGoalsScored.toFixed(1)} avg goals`;
  const homeForm = fixture.homeForm || 'N/A';
  const awayForm = fixture.awayForm || 'N/A';

  const buildForMarket = (
    market: 'OVER_2_5' | 'BTTS_YES',
    prob: number,
    odds: number | null | undefined,
    oppositeOdds: number | null | undefined,
    threshold: number
  ) => {
    const hasRealOdds = odds != null && odds >= 1.01;
    const rawImpliedOdds = Number((0.99 / Math.max(0.45, Math.min(0.685, prob))).toFixed(2));
    const impliedMarketOdds = Math.min(MAX_PUBLIC_ODDS, Math.max(MIN_PUBLIC_ODDS, rawImpliedOdds));
    const effectiveOdds = hasRealOdds ? Number(odds.toFixed(2)) : impliedMarketOdds;

    // Exclude heavy sub-1.44 favorites and out-of-band >2.20 prices
    if (hasRealOdds && !isWithinOddsBand(effectiveOdds)) return;
    if (!hasRealOdds && !isWithinOddsBand(impliedMarketOdds)) return;

    const devig = hasRealOdds ? computeDeviggedTwoSidedProb(effectiveOdds, oppositeOdds) : null;
    const fairImpliedProb = devig ? devig.fairProb : Number((1 / effectiveOdds).toFixed(4));
    const edge = prob * effectiveOdds - 1.0;
    const fairEdge = Number((prob - fairImpliedProb).toFixed(4));

    // Value-first gate: when live bookmaker odds exist, accept positive-EV/fair-value candidates
    // regardless of arbitrary 58% probability cutoffs ("percentage doesn't play football").
    // When no live odds exist (model-only fallback), retain threshold discipline.
    if (hasRealOdds) {
      if (edge < 0.005 && fairEdge < 0.01) return;
    } else {
      if (prob < threshold) return;
    }

    const stale = fixture.oddsAgeMinutes > maxOddsAgeMinutes;
    const missingData = !hasRealBasis;
    const rejectedReason = stale
      ? `Rejected by QA: Stale odds (${fixture.oddsAgeMinutes}m > ${maxOddsAgeMinutes}m)`
      : missingData
        ? `Rejected by QA: Insufficient match sample`
        : null;

    const fairPct = (fairImpliedProb * 100).toFixed(1);
    const edgePct = (edge * 100).toFixed(1);
    const shortReason = hasRealOdds
      ? market === 'OVER_2_5'
        ? `Value pick: ${(prob * 100).toFixed(1)}% vs ${fairPct}% fair implied (${edge >= 0 ? '+' : ''}${edgePct}% EV, ${calc.expectedTotalGoals.toFixed(2)} xG).`
        : `Value pick: ${(prob * 100).toFixed(1)}% vs ${fairPct}% fair implied (${edge >= 0 ? '+' : ''}${edgePct}% EV, BTTS).`
      : market === 'OVER_2_5'
        ? `Projected ${calc.expectedTotalGoals.toFixed(2)} combined xG (${fixture.homeAvgGoalsScored.toFixed(1)} home / ${fixture.awayAvgGoalsScored.toFixed(1)} away scoring rate).`
        : `Mutual scoring projection at ${(calc.bttsProbability * 100).toFixed(0)}% backed by ${fixture.homeAvgGoalsScored.toFixed(1)}H and ${fixture.awayAvgGoalsScored.toFixed(1)}A goal splits.`;

    candidates.push({
      id: `pred_${fixtureId}_${market}`,
      fixtureId,
      homeTeam: fixture.homeTeam,
      awayTeam: fixture.awayTeam,
      competition: fixture.competition,
      kickoffIso: fixture.kickoffIso,
      matchDateUtc3,
      market,
      over25Probability: calc.over25Probability,
      bttsProbability: calc.bttsProbability,
      selectedProbability: prob,
      expectedHomeGoals: calc.expectedHomeGoals,
      expectedAwayGoals: calc.expectedAwayGoals,
      expectedTotalGoals: calc.expectedTotalGoals,
      decimalOdds: effectiveOdds,
      hasLiveBookmakerOdds: hasRealOdds,
      edgeValue: edge,
      fairImpliedProbability: fairImpliedProb,
      fairEdgeValue: fairEdge,
      marketOverround: devig ? devig.overround : null,
      confidenceScore: calc.confidenceScore,
      modelVersion,
      dataSource: hasRealOdds ? fixture.oddsSource || fixture.source : `${fixture.source} (Fair Model)`,
      shortReason,
      h2hSummary: defaultH2h,
      homeForm,
      awayForm,
      agentVerdictSummary: 'Under independent tactical & value risk verification.',
      supportingEvidence: calc.supportingEvidence,
      contradictoryEvidence: calc.contradictoryEvidence,
      supportingClaims: calc.supportingClaims,
      contradictingClaims: calc.contradictingClaims,
      criticPasses: 0,
      criticCount: 10,
      verificationStatus: rejectedReason == null ? 'PENDING_REVIEW' : 'REJECTED',
      rejectionReason: rejectedReason,
      settlementStatus: 'PENDING',
      homeCrestUrl: fixture.homeCrestUrl ?? null,
      awayCrestUrl: fixture.awayCrestUrl ?? null,
      competitionTier: fixture.competitionTier,
      kickoffWindow: fixture.kickoffWindow,
      statsBasis: fixture.statsBasis,
      createdAt: now,
      updatedAt: now,
    });
  };

  buildForMarket('OVER_2_5', calc.over25Probability, fixture.over25Odds, fixture.under25Odds, over25Threshold);
  buildForMarket('BTTS_YES', calc.bttsProbability, fixture.bttsYesOdds, fixture.bttsNoOdds, bttsThreshold);

  if (candidates.length <= 1) return candidates;
  // Choose the single best VALUE market per fixture (Over 2.5 vs BTTS Yes), prioritizing EV & devigged edge
  const scoreCand = (c: MatchPrediction): number => {
    const liveBonus = c.hasLiveBookmakerOdds ? 0.05 : -0.025;
    const safeEdge = Number.isFinite(c.edgeValue) ? Math.max(-0.1, Math.min(0.28, c.edgeValue)) : 0;
    const safeFairEdge = Number.isFinite(c.fairEdgeValue ?? NaN)
      ? Math.max(-0.1, Math.min(0.25, c.fairEdgeValue as number))
      : 0;
    return (
      safeEdge * 0.45 +
      safeFairEdge * 0.2 +
      c.confidenceScore * 0.2 +
      c.selectedProbability * 0.15 +
      liveBonus
    );
  };
  candidates.sort((a, b) => scoreCand(b) - scoreCand(a) || b.edgeValue - a.edgeValue);
  return [candidates[0]];
}
