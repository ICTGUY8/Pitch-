import type { FootballFixture, MatchPrediction, SourcedClaim } from '../types/pitch';
import { formatUtc3Date } from '../utils/formatting';

const MAX_GOALS = 10;
const HOME_ADVANTAGE_FACTOR = 1.08;
const DIXON_COLES_RHO = -0.075;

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

function calibrateProbability(raw: number): number {
  const clipped = clamp(raw, 0.02, 0.98);
  const logit = Math.log(clipped / (1.0 - clipped));
  const scaled = logit * 0.92;
  const prob = 1.0 / (1.0 + Math.exp(-scaled));
  return clamp(prob, 0.02, 0.96);
}

function computeDataConfidence(fixture: FootballFixture): number {
  let score = 0.45;
  score += Math.min(0.25, (fixture.sampleSizeMatches / 20.0) * 0.25);
  if (fixture.homeXg != null && fixture.awayXg != null) score += 0.15;
  if (fixture.oddsAgeMinutes <= 30) score += 0.1;
  else if (fixture.oddsAgeMinutes <= 90) score += 0.05;
  if (fixture.freshnessMinutes <= 60) score += 0.05;
  return clamp(score, 0.1, 0.98);
}

export function analyzeFixture(fixture: FootballFixture): PoissonCalculationResult {
  const halfLeagueAvg = clamp(fixture.leagueAvgGoals / 2.0, 0.85, 2.2);
  const homeAttack = clamp(fixture.homeAvgGoalsScored / halfLeagueAvg, 0.45, 2.4);
  const homeDefense = clamp(fixture.homeAvgGoalsConceded / halfLeagueAvg, 0.45, 2.4);
  const awayAttack = clamp(fixture.awayAvgGoalsScored / halfLeagueAvg, 0.45, 2.4);
  const awayDefense = clamp(fixture.awayAvgGoalsConceded / halfLeagueAvg, 0.45, 2.4);

  let lambdaHome = halfLeagueAvg * homeAttack * awayDefense * HOME_ADVANTAGE_FACTOR;
  let lambdaAway = halfLeagueAvg * awayAttack * homeDefense;

  if (fixture.homeXg != null && fixture.homeXg > 0.0) {
    lambdaHome = 0.55 * lambdaHome + 0.45 * fixture.homeXg;
  }
  if (fixture.awayXg != null && fixture.awayXg > 0.0) {
    lambdaAway = 0.55 * lambdaAway + 0.45 * fixture.awayXg;
  }

  lambdaHome = clamp(lambdaHome, 0.25, 4.5);
  lambdaAway = clamp(lambdaAway, 0.2, 4.2);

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

  const calibratedOver25 = calibrateProbability(pOver25);
  const calibratedBtts = calibrateProbability(pBtts);
  const confidenceScore = computeDataConfidence(fixture);
  const expectedTotalGoals = lambdaHome + lambdaAway;

  const statSource = `${fixture.source} standings (${fixture.sampleSizeMatches} matches)`;
  const supportingClaims: SourcedClaim[] = [
    {
      claim: `Dixon-Coles projection λH=${lambdaHome.toFixed(2)}, λA=${lambdaAway.toFixed(2)} (total ${expectedTotalGoals.toFixed(2)} xG).`,
      source: 'Dixon-Coles Poisson Engine',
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
  if (fixture.sampleSizeMatches < 8) {
    contradictingClaims.push({
      claim: `Small league sample (${fixture.sampleSizeMatches} matches) widens goal variance.`,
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
      source: 'Dixon-Coles QA Check',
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

export function buildCandidatePredictions(
  fixture: FootballFixture,
  over25Threshold: number,
  bttsThreshold: number,
  modelVersion: string,
  maxOddsAgeMinutes = 180
): MatchPrediction[] {
  if (fixture.matchStatus !== 'SCHEDULED') return [];
  if (fixture.sampleSizeMatches < 3) return [];

  const calc = analyzeFixture(fixture);
  const candidates: MatchPrediction[] = [];
  const now = new Date().toISOString();
  const fixtureId = fixture.id.trim() || fixture.externalMatchId;
  const matchDateUtc3 = formatUtc3Date(fixture.kickoffIso);

  const defaultH2h =
    fixture.h2hSummary ||
    `Poisson split ${fixture.homeAvgGoalsScored.toFixed(1)} vs ${fixture.awayAvgGoalsScored.toFixed(1)} avg goals`;
  const homeForm = fixture.homeForm || 'N/A';
  const awayForm = fixture.awayForm || 'N/A';

  const buildForMarket = (
    market: 'OVER_2_5' | 'BTTS_YES',
    prob: number,
    odds: number | null | undefined,
    threshold: number
  ) => {
    // Allow shortlist scoring even if bookmaker quote attaches later, using fair implied odds fallback if missing until Odds API enriches
    const effectiveOdds =
      odds != null && odds >= 1.01
        ? odds
        : Number(Math.max(1.25, Math.min(3.5, 0.94 / Math.max(0.28, prob))).toFixed(2));
    if (prob < threshold) return;

    const edge = prob * effectiveOdds - 1.0;
    const stale = fixture.oddsAgeMinutes > maxOddsAgeMinutes;
    const lowSample = fixture.sampleSizeMatches < 5;
    const rejectedReason = stale
      ? `Rejected by QA: Stale odds (${fixture.oddsAgeMinutes}m > ${maxOddsAgeMinutes}m)`
      : lowSample
        ? `Rejected by QA: Insufficient sample (${fixture.sampleSizeMatches} < 5)`
        : null;

    const shortReason =
      market === 'OVER_2_5'
        ? `Projected ${calc.expectedTotalGoals.toFixed(2)} goals (${fixture.homeAvgGoalsScored.toFixed(1)}H / ${fixture.awayAvgGoalsScored.toFixed(1)}A GF avg).`
        : `Both sides average ${fixture.homeAvgGoalsScored.toFixed(1)} and ${fixture.awayAvgGoalsScored.toFixed(1)} GF with ${(calc.bttsProbability * 100).toFixed(0)}% BTTS model fit.`;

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
      edgeValue: edge,
      confidenceScore: calc.confidenceScore,
      modelVersion,
      dataSource: fixture.oddsSource || fixture.source,
      shortReason,
      h2hSummary: defaultH2h,
      homeForm,
      awayForm,
      agentVerdictSummary: 'Pending 12-agent shortlist verification.',
      supportingEvidence: calc.supportingEvidence,
      contradictoryEvidence: calc.contradictoryEvidence,
      supportingClaims: calc.supportingClaims,
      contradictingClaims: calc.contradictingClaims,
      criticPasses: 0,
      criticCount: 10,
      verificationStatus: rejectedReason == null ? 'PENDING_REVIEW' : 'REJECTED',
      rejectionReason: rejectedReason,
      settlementStatus: 'PENDING',
      createdAt: now,
      updatedAt: now,
    });
  };

  buildForMarket('OVER_2_5', calc.over25Probability, fixture.over25Odds, over25Threshold);
  buildForMarket('BTTS_YES', calc.bttsProbability, fixture.bttsYesOdds, bttsThreshold);

  return candidates;
}
