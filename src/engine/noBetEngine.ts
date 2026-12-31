import type {
  EvolutionMarketKey,
  LearningRepositoryState,
  MarketType,
  NoBetCriterionResult,
  NoBetDecisionRecord,
  NoBetEvaluationResult,
  PlayerLineupStatus,
  StatsBasis,
} from '../types/pitch';
import type { CompetitionTier } from './coordinatorEngine';
import type { DistinctCriticCheck } from './hardeningEngines';
import { isWithinOddsBand } from './poissonEngine';

export const BLOCKED_PLAYER_MARKETS: ReadonlySet<EvolutionMarketKey> = new Set<EvolutionMarketKey>([
  'ANYTIME_GOALSCORER',
  'POTENTIAL_GOALSCORER',
  'FIRST_GOALSCORER',
  'TWO_PLUS_GOALS',
  'PLAYER_ASSIST',
  'POTENTIAL_ASSIST',
]);

export interface MatchMarketNoBetInput {
  fixtureId: string;
  candidateLabel: string;
  market: MarketType;
  matchStatus: string;
  competitionTier: CompetitionTier;
  statsBasis?: StatsBasis;
  sampleSizeMatches: number;
  expectedHomeGoals: number;
  expectedAwayGoals: number;
  expectedTotalGoals: number;
  selectedProbability: number;
  effectiveProbability: number;
  minMarketThreshold: number;
  calibrationScale?: number;
  decimalOdds: number;
  hasLiveBookmakerOdds: boolean;
  edgeValue: number;
  minEdge: number;
  fairImpliedProbability?: number | null;
  marketOverround?: number | null;
  oddsAgeMinutes: number;
  maxOddsAgeMinutes: number;
  homeAvgGoalsConceded: number;
  awayAvgGoalsConceded: number;
  hasIntelContext?: boolean;
  criticPasses: number;
  minCriticBar: number;
  distinctChecks?: DistinctCriticCheck[];
  liveCriticConcerns?: number;
  riskGateHardBlocked: boolean;
  riskGatePenalty: number;
  riskGateReasons?: string[];
  modelVersion: string;
  decisionAtIso?: string;
}

export interface PlayerMarketNoBetInput {
  fixtureId: string;
  candidateLabel: string;
  market: EvolutionMarketKey;
  matchStatus: string;
  lineupStatus: PlayerLineupStatus;
  confirmedStarter: boolean;
  overallFixtureLineupStatus?: 'CONFIRMED' | 'PROJECTED' | string;
  expectedMinutes?: number | null;
  groundedInLineupOrCorpus: boolean;
  isAllowedCompetition: boolean;
  isAllowedRole: boolean;
  hasRequiredMarketEvidence: boolean;
  missingPartialEvidenceNote?: string | null;
  isAggressionOnly?: boolean;
  probability: number | null;
  effectiveProbability: number;
  effectiveThreshold: number;
  criticPasses: number;
  minCriticBar: number;
  liveCriticVetoed?: boolean;
  riskGateHardBlocked: boolean;
  riskGatePenalty: number;
  riskGateReasons?: string[];
  modelVersion: string;
  decisionAtIso?: string;
}

function finalizeNoBetResult(params: {
  id: string;
  fixtureId: string;
  market: EvolutionMarketKey;
  candidateLabel: string;
  modelProbability: number;
  availableOdds: number | null;
  impliedProbability: number | null;
  criteria: NoBetCriterionResult[];
  hardBlockers: string[];
  riskWarnings: string[];
  modelVersion: string;
  decisionAtIso: string;
}): NoBetEvaluationResult {
  const passedCount = params.criteria.filter((c) => c.passed).length;
  const approved = params.hardBlockers.length === 0;
  const penalty = Math.min(0.3, params.riskWarnings.length * 0.04);
  const dataQualityScore = Math.max(
    0,
    Math.min(1, Number((passedCount / Math.max(1, params.criteria.length) - penalty).toFixed(3)))
  );
  const rejectionReasons = approved
    ? []
    : Array.from(new Set(params.hardBlockers)).slice(0, 8);

  const record: NoBetDecisionRecord = {
    id: params.id,
    fixtureId: params.fixtureId,
    market: params.market,
    candidateLabel: params.candidateLabel,
    modelProbability: Number((Number.isFinite(params.modelProbability) ? params.modelProbability : 0).toFixed(4)),
    availableOdds: params.availableOdds,
    impliedProbability: params.impliedProbability,
    status: approved ? 'APPROVED' : 'REJECTED',
    hardBlockers: Array.from(new Set(params.hardBlockers)),
    riskWarnings: Array.from(new Set(params.riskWarnings)),
    rejectionReasons,
    dataQualityScore,
    modelVersion: params.modelVersion,
    decisionAtIso: params.decisionAtIso,
    counterfactualOutcome: 'PENDING',
  };

  return {
    approved,
    hardBlockers: record.hardBlockers,
    riskWarnings: record.riskWarnings,
    rejectionReasons,
    criteria: params.criteria,
    dataQualityScore,
    record,
  };
}

/**
 * Unconditionally blocks player goalscorer and assist markets until verified pre-match
 * player xG/xA, minutes, and market validation justify activation.
 */
export function evaluateBlockedPlayerMarket(params: {
  fixtureId: string;
  market: EvolutionMarketKey;
  candidateLabel: string;
  modelVersion: string;
  decisionAtIso?: string;
}): NoBetEvaluationResult {
  const decisionAtIso = params.decisionAtIso || new Date().toISOString();
  const reason = `Market ${params.market} is BLOCKED_PENDING_FORWARD_COLLECTION until verified pre-match player xG/xA, expected minutes, and calibration prove readiness.`;
  const criteria: NoBetCriterionResult[] = [
    {
      index: 0,
      name: 'Data Completeness',
      passed: false,
      hardGate: true,
      reason,
    },
    { index: 1, name: 'Calibration Health', passed: false, hardGate: true, reason: 'No historical player goalscorer/assist calibration dataset.' },
    { index: 2, name: 'Model Reliability', passed: false, hardGate: true, reason: 'Out-of-sample player benchmark not yet validated.' },
    { index: 3, name: 'Starter Certainty', passed: false, hardGate: false, reason: 'Blocked market cannot rely on unvalidated role data.' },
    { index: 4, name: 'Expected Minutes', passed: false, hardGate: false, reason: 'Blocked pending forward expected-minutes validation.' },
    { index: 5, name: 'Critic Consensus', passed: false, hardGate: false, reason: 'Blocked prior to publication.' },
    { index: 6, name: 'Fair Value vs Market Price', passed: false, hardGate: false, reason: 'No bookmaker player goalscorer/assist odds feed verified.' },
    { index: 7, name: 'Price Band & Freshness', passed: false, hardGate: false, reason: 'No active price band.' },
    { index: 8, name: 'Tactical / Environment Risk', passed: false, hardGate: false, reason: 'Blocked pending forward player evidence.' },
    { index: 9, name: 'Historical Regime Performance', passed: false, hardGate: true, reason: 'Hard-blocked by Stage 1 completeness audit.' },
  ];

  return finalizeNoBetResult({
    id: `nb_${params.fixtureId}_${params.market}`,
    fixtureId: params.fixtureId,
    market: params.market,
    candidateLabel: params.candidateLabel,
    modelProbability: 0,
    availableOdds: null,
    impliedProbability: null,
    criteria,
    hardBlockers: [reason],
    riskWarnings: [],
    modelVersion: params.modelVersion,
    decisionAtIso,
  });
}

/**
 * Mandatory 10-criteria No-Bet gate for all Match Markets (OVER_2_5, BTTS_YES, HOME_WIN, DRAW, AWAY_WIN).
 * Evaluates each candidate market independently so e.g. Over 2.5 can be approved while BTTS or Draw is rejected.
 */
export function evaluateMatchMarketNoBet(input: MatchMarketNoBetInput): NoBetEvaluationResult {
  const decisionAtIso = input.decisionAtIso || new Date().toISOString();
  const hardBlockers: string[] = [];
  const riskWarnings: string[] = [];
  const is1x2 = input.market === 'HOME_WIN' || input.market === 'DRAW' || input.market === 'AWAY_WIN';

  const hasStatsBasis =
    Boolean(input.statsBasis) &&
    input.statsBasis !== 'NONE' &&
    input.statsBasis !== 'LEAGUE_PRIOR_WITH_NEWS' &&
    (input.sampleSizeMatches >= 2 || input.statsBasis === 'RECENT_FORM');
  const hasValidXg =
    Number.isFinite(input.expectedHomeGoals) &&
    input.expectedHomeGoals > 0 &&
    Number.isFinite(input.expectedAwayGoals) &&
    input.expectedAwayGoals > 0;
  const c0Passed = hasStatsBasis && hasValidXg && (!is1x2 || input.hasLiveBookmakerOdds);
  if (!c0Passed) {
    hardBlockers.push(
      !hasStatsBasis
        ? `Incomplete stats basis (${input.statsBasis || 'NONE'}, n=${input.sampleSizeMatches}).`
        : !hasValidXg
          ? 'Missing valid home/away expected goals projections.'
          : '1X2 market requires verified live bookmaker pricing.'
    );
  }

  const calScale = input.calibrationScale ?? 0.78;
  const c1Passed =
    Number.isFinite(input.selectedProbability) &&
    input.selectedProbability >= 0.12 &&
    input.selectedProbability <= 0.94 &&
    Number.isFinite(calScale) &&
    calScale >= 0.3 &&
    calScale <= 1.15;
  if (!c1Passed) {
    hardBlockers.push(
      `Calibration boundary violation (p=${(input.selectedProbability * 100).toFixed(1)}%, scale=${calScale}).`
    );
  }

  const c2Passed = input.sampleSizeMatches >= 6;
  if (!c2Passed) {
    if (input.sampleSizeMatches === 0 && input.statsBasis !== 'RECENT_FORM') {
      hardBlockers.push('Zero team match sample cannot guarantee reliable model inference.');
    } else {
      riskWarnings.push(`Compact team sample (${input.sampleSizeMatches} matches < 6).`);
    }
  }

  const c3Passed = input.hasIntelContext !== false;
  if (!c3Passed) {
    riskWarnings.push('Limited matchday lineup/scouting intelligence context.');
  }

  const c4Passed = input.matchStatus === 'SCHEDULED';
  if (!c4Passed) {
    hardBlockers.push(`Fixture status is ${input.matchStatus} (not SCHEDULED).`);
  }

  const distinctHardFail = (input.distinctChecks ?? []).filter((c) => c.hardGate && !c.passed);
  const c5Passed =
    input.criticPasses >= input.minCriticBar &&
    (input.liveCriticConcerns ?? 0) < 3 &&
    distinctHardFail.length === 0;
  if (!c5Passed) {
    hardBlockers.push(
      distinctHardFail.length > 0
        ? distinctHardFail[0].reason
        : `Critic consensus ${input.criticPasses}/10 fell below minimum ${input.minCriticBar}/10 bar.`
    );
  }

  const fairImpliedRef =
    input.fairImpliedProbability ??
    (Number.isFinite(input.decimalOdds) && input.decimalOdds >= 1.01
      ? Number((1 / input.decimalOdds).toFixed(4))
      : null);
  const c6Passed =
    input.hasLiveBookmakerOdds &&
    Number.isFinite(input.edgeValue) &&
    input.edgeValue >= input.minEdge &&
    (fairImpliedRef == null || input.effectiveProbability >= fairImpliedRef);
  if (!c6Passed) {
    if (!input.hasLiveBookmakerOdds) {
      hardBlockers.push('No live bookmaker odds available to confirm real value.');
    } else if (!Number.isFinite(input.edgeValue) || input.edgeValue < input.minEdge) {
      hardBlockers.push(
        `Model EV ${(input.edgeValue * 100).toFixed(1)}% below required +${(input.minEdge * 100).toFixed(1)}% edge.`
      );
    } else if (fairImpliedRef != null) {
      hardBlockers.push(
        `Risk-adjusted probability ${(input.effectiveProbability * 100).toFixed(1)}% sits below fair implied ${(fairImpliedRef * 100).toFixed(1)}%.`
      );
    }
  } else if (input.marketOverround == null) {
    riskWarnings.push('Single-sided live quote only; opposing bookmaker leg unavailable for devig check.');
  }

  const validOddsBand = isWithinOddsBand(input.decimalOdds, input.market);
  const freshOdds = input.oddsAgeMinutes <= input.maxOddsAgeMinutes;
  const c7Passed = validOddsBand && freshOdds;
  if (!c7Passed) {
    hardBlockers.push(
      !validOddsBand
        ? `Decimal odds ${input.decimalOdds.toFixed(2)} outside ${input.market} valid range.`
        : `Bookmaker odds stale (${input.oddsAgeMinutes}m > ${input.maxOddsAgeMinutes}m max).`
    );
  } else if (input.oddsAgeMinutes > 90) {
    riskWarnings.push(`Odds age ${input.oddsAgeMinutes}m approaching refresh window.`);
  }

  const extremeDefense =
    !is1x2 && (input.homeAvgGoalsConceded < 0.85 || input.awayAvgGoalsConceded < 0.85);
  const tierHardBlock = input.competitionTier >= 5;
  const c8Passed = !tierHardBlock && !extremeDefense && input.competitionTier <= 3;
  if (tierHardBlock) {
    hardBlockers.push(`Competition tier T${input.competitionTier} excluded from publication.`);
  } else if (input.competitionTier >= 4) {
    riskWarnings.push(`Tier T${input.competitionTier} carries elevated match variance.`);
  }
  if (extremeDefense) {
    riskWarnings.push('Defensive split < 0.85 GA/g raises clean-sheet risk.');
  }
  if (input.expectedTotalGoals >= 4.2 && !is1x2) {
    riskWarnings.push(`Elevated total xG projection (${input.expectedTotalGoals.toFixed(2)}).`);
  }

  const c9Passed = !input.riskGateHardBlocked && input.riskGatePenalty <= 0.08;
  if (input.riskGateHardBlocked) {
    hardBlockers.push(
      input.riskGateReasons?.[0] || 'Hard-blocked by historical Post-Mortem regime loss rule.'
    );
  } else if ((input.riskGateReasons?.length ?? 0) > 0 || input.riskGatePenalty > 0) {
    riskWarnings.push(
      input.riskGateReasons?.[0] ||
        `Post-Mortem penalty -${(input.riskGatePenalty * 100).toFixed(1)}% applied.`
    );
  }

  const criteria: NoBetCriterionResult[] = [
    {
      index: 0,
      name: 'Data Completeness',
      passed: c0Passed,
      hardGate: true,
      reason: c0Passed
        ? `Real stats basis ${input.statsBasis} (${input.sampleSizeMatches} matches) + valid projections.`
        : hardBlockers[0] || 'Missing required data basis.',
    },
    {
      index: 1,
      name: 'Calibration Health',
      passed: c1Passed,
      hardGate: true,
      reason: `Calibrated probability ${(input.selectedProbability * 100).toFixed(1)}% (scale=${calScale}).`,
    },
    {
      index: 2,
      name: 'Model Reliability',
      passed: c2Passed,
      hardGate: input.sampleSizeMatches === 0 && input.statsBasis !== 'RECENT_FORM',
      reason: c2Passed
        ? `Reliable sample (${input.sampleSizeMatches} matches).`
        : `Compact match sample (${input.sampleSizeMatches} matches).`,
    },
    {
      index: 3,
      name: 'Lineup & Team Intelligence',
      passed: c3Passed,
      hardGate: false,
      reason: c3Passed ? 'Fixture intelligence verified.' : 'Limited external scouting context.',
    },
    {
      index: 4,
      name: 'Fixture Readiness',
      passed: c4Passed,
      hardGate: true,
      reason: `Fixture status: ${input.matchStatus}.`,
    },
    {
      index: 5,
      name: 'Critic & Agent Consensus',
      passed: c5Passed,
      hardGate: true,
      reason: `Cleared ${input.criticPasses}/10 distinct critic checks (bar ${input.minCriticBar}/10).`,
    },
    {
      index: 6,
      name: 'Fair Value vs Market Price',
      passed: c6Passed,
      hardGate: true,
      reason: input.hasLiveBookmakerOdds
        ? `Adjusted ${(input.effectiveProbability * 100).toFixed(1)}% vs fair ${(fairImpliedRef ? fairImpliedRef * 100 : 0).toFixed(1)}% (${(input.edgeValue * 100).toFixed(1)}% EV).`
        : 'Live bookmaker pricing absent.',
    },
    {
      index: 7,
      name: 'Price Band & Freshness',
      passed: c7Passed,
      hardGate: true,
      reason: `Odds ${input.decimalOdds.toFixed(2)} (age ${input.oddsAgeMinutes}m).`,
    },
    {
      index: 8,
      name: 'Tactical / Environment Risk',
      passed: c8Passed,
      hardGate: tierHardBlock,
      reason: `Competition tier T${input.competitionTier}${extremeDefense ? ' · tight defense risk' : ''}.`,
    },
    {
      index: 9,
      name: 'Historical Regime Performance',
      passed: c9Passed,
      hardGate: input.riskGateHardBlocked,
      reason: input.riskGateHardBlocked
        ? 'Blocked by historical Post-Mortem loss memory.'
        : input.riskGatePenalty > 0
          ? `Regime risk penalty -${(input.riskGatePenalty * 100).toFixed(1)}%.`
          : 'No active historical loss-regime block.',
    },
  ];

  return finalizeNoBetResult({
    id: `nb_${input.fixtureId}_${input.market}`,
    fixtureId: input.fixtureId,
    market: input.market,
    candidateLabel: input.candidateLabel,
    modelProbability: input.selectedProbability,
    availableOdds: input.hasLiveBookmakerOdds ? input.decimalOdds : null,
    impliedProbability: fairImpliedRef,
    criteria,
    hardBlockers,
    riskWarnings,
    modelVersion: input.modelVersion,
    decisionAtIso,
  });
}

/**
 * Mandatory 10-criteria No-Bet gate for Player Markets.
 * Enforces Stage 1 PARTIAL evidence discipline on PLAYER_YELLOW_CARD and SHOTS_ON_TARGET_2_PLUS,
 * and hard-blocks the 6 unvalidated scorer/assist markets.
 */
export function evaluatePlayerMarketNoBet(input: PlayerMarketNoBetInput): NoBetEvaluationResult {
  if (BLOCKED_PLAYER_MARKETS.has(input.market)) {
    return evaluateBlockedPlayerMarket({
      fixtureId: input.fixtureId,
      market: input.market,
      candidateLabel: input.candidateLabel,
      modelVersion: input.modelVersion,
      decisionAtIso: input.decisionAtIso,
    });
  }

  const decisionAtIso = input.decisionAtIso || new Date().toISOString();
  const hardBlockers: string[] = [];
  const riskWarnings: string[] = [];

  const c0Passed =
    input.groundedInLineupOrCorpus &&
    input.isAllowedCompetition &&
    input.isAllowedRole &&
    input.hasRequiredMarketEvidence;
  if (!c0Passed) {
    if (!input.isAllowedCompetition) {
      hardBlockers.push(`${input.market} competition outside approved coverage.`);
    } else if (!input.isAllowedRole) {
      hardBlockers.push(`Player tactical role excluded for ${input.market}.`);
    } else if (!input.groundedInLineupOrCorpus) {
      hardBlockers.push('Player not grounded in verified lineup or matchday news corpus.');
    } else {
      hardBlockers.push(`Missing strict pre-match evidence required for ${input.market}.`);
    }
  } else if (input.missingPartialEvidenceNote) {
    riskWarnings.push(input.missingPartialEvidenceNote);
  }

  const prob = input.probability ?? 0;
  const c1Passed =
    input.probability != null && Number.isFinite(prob) && prob >= 0.15 && prob <= 0.90;
  if (!c1Passed) {
    hardBlockers.push('Player probability absent or outside calibrated bounds.');
  }

  // Stage 1 completeness audit marks player markets PARTIAL (0 historical player CSV rows)
  riskWarnings.push(`Stage 1 audit status PARTIAL for ${input.market}: forward player telemetry only.`);
  const c2Passed = input.probability != null;

  const isSuperseded = input.lineupStatus === 'SUPERSEDED';
  const confirmedLineupMismatch =
    input.overallFixtureLineupStatus === 'CONFIRMED' && !input.confirmedStarter;
  const c3Passed =
    !isSuperseded &&
    !confirmedLineupMismatch &&
    (input.confirmedStarter || input.lineupStatus === 'PROJECTED');
  if (!c3Passed) {
    hardBlockers.push(
      confirmedLineupMismatch
        ? 'Player omitted from official confirmed starting XI.'
        : `Invalid starter lineup status (${input.lineupStatus}).`
    );
  } else if (!input.confirmedStarter) {
    riskWarnings.push('Projected starter awaiting official starting XI lock before kickoff.');
  }

  const lowMinutes = typeof input.expectedMinutes === 'number' && input.expectedMinutes < 45;
  const c4Passed = !lowMinutes && !confirmedLineupMismatch;
  if (lowMinutes) {
    hardBlockers.push(`Expected minutes (${input.expectedMinutes}) below starter threshold.`);
  } else if (input.expectedMinutes == null && !input.confirmedStarter) {
    riskWarnings.push('Expected minutes estimated from projected starter role.');
  }

  const vetoed = Boolean(input.liveCriticVetoed);
  const c5Passed = input.criticPasses >= input.minCriticBar && !vetoed;
  if (!c5Passed) {
    hardBlockers.push(
      vetoed
        ? 'Vetoed by live adversarial critic review.'
        : `Cleared only ${input.criticPasses}/10 player critic checks (min ${input.minCriticBar}/10).`
    );
  }

  const c6Passed = input.effectiveProbability >= input.effectiveThreshold;
  riskWarnings.push('No live bookmaker player prop odds available; gated by calibrated threshold.');
  if (!c6Passed) {
    hardBlockers.push(
      `Adjusted probability ${(input.effectiveProbability * 100).toFixed(1)}% below ${(input.effectiveThreshold * 100).toFixed(1)}% threshold.`
    );
  }

  const c7Passed = input.matchStatus === 'SCHEDULED';
  if (!c7Passed) {
    hardBlockers.push(`Fixture status is ${input.matchStatus}.`);
  }

  const aggressionBlocked = input.market === 'PLAYER_YELLOW_CARD' && input.isAggressionOnly === true;
  const c8Passed = !aggressionBlocked && !input.missingPartialEvidenceNote;
  if (aggressionBlocked) {
    hardBlockers.push('Rejected by anti-aggression-only booking rule.');
  }

  const c9Passed = !input.riskGateHardBlocked && input.riskGatePenalty <= 0.08;
  if (input.riskGateHardBlocked) {
    hardBlockers.push(input.riskGateReasons?.[0] || 'Hard-blocked by player Post-Mortem loss rule.');
  } else if ((input.riskGateReasons?.length ?? 0) > 0) {
    riskWarnings.push(input.riskGateReasons![0]);
  }

  const criteria: NoBetCriterionResult[] = [
    { index: 0, name: 'Data Completeness', passed: c0Passed, hardGate: true, reason: c0Passed ? 'Strict role, competition, and evidence check passed.' : hardBlockers[0] || 'Missing required evidence.' },
    { index: 1, name: 'Calibration Health', passed: c1Passed, hardGate: true, reason: `Player prob ${(prob * 100).toFixed(1)}%.` },
    { index: 2, name: 'Model Reliability', passed: c2Passed, hardGate: false, reason: 'PARTIAL historical coverage — forward telemetry grounded.' },
    { index: 3, name: 'Starter Certainty', passed: c3Passed, hardGate: true, reason: input.confirmedStarter ? 'Confirmed official starter.' : `Lineup status ${input.lineupStatus}.` },
    { index: 4, name: 'Expected Minutes Certainty', passed: c4Passed, hardGate: true, reason: input.expectedMinutes != null ? `Expected ${input.expectedMinutes}m.` : 'Starter minutes projected.' },
    { index: 5, name: 'Critic Consensus', passed: c5Passed, hardGate: true, reason: `Cleared ${input.criticPasses}/10 checks (min ${input.minCriticBar}/10).` },
    { index: 6, name: 'Threshold & Value Gate', passed: c6Passed, hardGate: true, reason: `Adjusted ${(input.effectiveProbability * 100).toFixed(1)}% vs ${(input.effectiveThreshold * 100).toFixed(1)}% bar.` },
    { index: 7, name: 'Fixture Readiness', passed: c7Passed, hardGate: true, reason: `Match status ${input.matchStatus}.` },
    { index: 8, name: 'Tactical / Role Risk', passed: c8Passed, hardGate: aggressionBlocked, reason: input.missingPartialEvidenceNote || 'Tactical role verified.' },
    { index: 9, name: 'Historical Regime Performance', passed: c9Passed, hardGate: input.riskGateHardBlocked, reason: input.riskGateHardBlocked ? 'Blocked by player Post-Mortem memory.' : 'No active player loss block.' },
  ];

  const slug = input.candidateLabel
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);

  return finalizeNoBetResult({
    id: `nb_${input.fixtureId}_${input.market}_${slug || 'player'}`,
    fixtureId: input.fixtureId,
    market: input.market,
    candidateLabel: input.candidateLabel,
    modelProbability: prob,
    availableOdds: null,
    impliedProbability: null,
    criteria,
    hardBlockers,
    riskWarnings,
    modelVersion: input.modelVersion,
    decisionAtIso,
  });
}

/**
 * Merges No-Bet evaluations into LearningRepositoryState without discarding recent decisions.
 */
export function upsertNoBetDecisions(
  repo: LearningRepositoryState,
  decisions: NoBetDecisionRecord[],
  maxRecords = 2500
): LearningRepositoryState {
  if (decisions.length === 0) return repo;
  const byId = new Map<string, NoBetDecisionRecord>();
  for (const d of repo.noBetDecisions ?? []) {
    if (d?.id) byId.set(d.id, d);
  }
  for (const d of decisions) {
    if (d?.id) byId.set(d.id, d);
  }
  const merged = Array.from(byId.values())
    .sort((a, b) => (b.decisionAtIso || '').localeCompare(a.decisionAtIso || ''))
    .slice(0, maxRecords);

  return {
    ...repo,
    updatedAt: new Date().toISOString(),
    noBetDecisions: merged,
  };
}
