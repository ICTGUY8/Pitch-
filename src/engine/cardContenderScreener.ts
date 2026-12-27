import type {
  PlayerAttackerPrediction,
  PlayerCardPrediction,
  TwoSeasonCalibrationProfile,
} from '../types/pitch';
import { classifyCompetitionTier } from './coordinatorEngine';
import {
  isAllowedKickoffTimeUtc3,
  isEligiblePendingCardPosition,
  isGenericCardExplanation,
  isMajorCardLeague,
} from './dailyWindowAndCardRules';
import { normalizeTeamName } from './fixtureFusion';
import { lookupRefereePrior } from './historicalTrainer';

export type ScreenedCardEntry =
  | { kind: 'CARD'; item: PlayerCardPrediction; contenderScore: number; teamKey: string; tier: number }
  | { kind: 'ATTACKER'; item: PlayerAttackerPrediction; contenderScore: number; teamKey: string; tier: number };

function tierBonusScore(tier: number): number {
  if (tier === 1) return 0.14;
  if (tier === 2) return 0.08;
  if (tier === 3) return 0.03;
  return 0;
}

export function scoreCardContender(
  card: PlayerCardPrediction,
  calibration?: TwoSeasonCalibrationProfile | null
): number {
  const tier = classifyCompetitionTier(card.competition).tier;
  const prob = typeof card.bookingProbability === 'number' ? card.bookingProbability : 0.45;
  const conf = typeof card.confidenceScore === 'number' ? card.confidenceScore : 0.5;
  const starterBonus = card.confirmedStarter || card.lineupStatus === 'CONFIRMED' ? 0.09 : 0;
  const yellows = typeof card.yellowCardsSeason === 'number' ? Math.min(10, card.yellowCardsSeason) : 0;
  const fouls = typeof card.foulsAvg === 'number' ? Math.min(4, card.foulsAvg) : 0;
  const statBonus = yellows * 0.015 + fouls * 0.03;
  const refPrior = lookupRefereePrior(calibration, card.refereeName);
  const refBonus = refPrior ? (refPrior.strictnessMultiplier - 1) * 0.12 : 0;
  return prob * 0.45 + conf * 0.25 + starterBonus + statBonus + refBonus + tierBonusScore(tier);
}

export function scoreAttackerContender(att: PlayerAttackerPrediction): number {
  const tier = classifyCompetitionTier(att.competition).tier;
  const prob = typeof att.goalAssistProbability === 'number' ? att.goalAssistProbability : 0.48;
  const conf = typeof att.confidenceScore === 'number' ? att.confidenceScore : 0.52;
  const starterBonus = att.confirmedStarter || att.lineupStatus === 'CONFIRMED' ? 0.09 : 0;
  const sot = typeof att.shotsOnTargetAvg === 'number' ? Math.min(4, att.shotsOnTargetAvg) : 0;
  const goals = typeof att.seasonGoals === 'number' ? Math.min(20, att.seasonGoals) : 0;
  const assists = typeof att.seasonAssists === 'number' ? Math.min(15, att.seasonAssists) : 0;
  const statBonus =
    att.marketType === 'SHOTS_ON_TARGET_2_PLUS'
      ? sot * 0.06
      : (goals * 0.008 + assists * 0.008 + sot * 0.03);
  return prob * 0.45 + conf * 0.25 + starterBonus + statBonus + tierBonusScore(tier);
}

function hasCardRealEvidence(card: PlayerCardPrediction): boolean {
  const hasStats =
    (typeof card.yellowCardsSeason === 'number' && card.yellowCardsSeason > 0) ||
    (typeof card.foulsAvg === 'number' && card.foulsAvg > 0);
  if (!hasStats) return false;
  if (isGenericCardExplanation(card.bookingAngle)) return false;
  return true;
}

function hasAttackerRealEvidence(att: PlayerAttackerPrediction): boolean {
  if (att.marketType === 'SHOTS_ON_TARGET_2_PLUS') {
    return typeof att.shotsOnTargetAvg === 'number' && att.shotsOnTargetAvg >= 0.6;
  }
  const hasOutput =
    (typeof att.seasonGoals === 'number' && att.seasonGoals > 0) ||
    (typeof att.seasonAssists === 'number' && att.seasonAssists > 0) ||
    (typeof att.shotsOnTargetAvg === 'number' && att.shotsOnTargetAvg >= 0.5);
  return hasOutput;
}

export interface CardsTabScreeningOptions {
  todayUtc3: string;
  minKickoffMs?: number;
  maxPerTeamPerMatchday?: number;
  calibration?: TwoSeasonCalibrationProfile | null;
  requireStrictStats?: boolean;
}

/**
 * Enforces strict Cards-tab screening across ALL Cards-tab markets:
 * 1. Major leagues/competitions ONLY (Top 5, UEFA cups, Championship, Eredivisie, Liga Portugal)
 * 2. Active daily kickoff window (14:00–23:59 UTC+3)
 * 3. Eligible card positions (no GK/ST/CF/SS/FW/unknown) & real stat evidence
 * 4. Max 1 strongest contender per team per matchday (by default)
 * 5. Major-league-first ordering (Tier 1 -> Tier 2 -> Tier 3), then contenderScore desc, then kickoffIso asc
 */
export function selectStrongestCardTabContenders(
  cards: PlayerCardPrediction[],
  attackers: PlayerAttackerPrediction[],
  options: CardsTabScreeningOptions
): {
  cards: PlayerCardPrediction[];
  scoreAssist: PlayerAttackerPrediction[];
  shots: PlayerAttackerPrediction[];
  rejectedCount: number;
} {
  const maxPerTeam = options.maxPerTeamPerMatchday ?? 1;
  const requireStrict = options.requireStrictStats ?? false;
  const candidates: ScreenedCardEntry[] = [];
  let rejectedCount = 0;

  for (const c of cards) {
    if (c.verificationStatus !== 'VERIFIED' || c.settlementStatus !== 'PENDING') continue;
    if (!isAllowedKickoffTimeUtc3(c.kickoffIso, options.todayUtc3)) {
      rejectedCount++;
      continue;
    }
    if (!isMajorCardLeague(c.competition)) {
      rejectedCount++;
      continue;
    }
    if (!isEligiblePendingCardPosition(c.position)) {
      rejectedCount++;
      continue;
    }
    if (requireStrict && !hasCardRealEvidence(c)) {
      rejectedCount++;
      continue;
    }
    if (typeof options.minKickoffMs === 'number') {
      const ko = Date.parse(c.kickoffIso);
      if (Number.isFinite(ko) && ko < options.minKickoffMs) continue;
    }
    const tier = classifyCompetitionTier(c.competition).tier;
    const teamKey = `${c.matchDateUtc3}__${normalizeTeamName(c.playerTeam || c.homeTeam)}`;
    candidates.push({
      kind: 'CARD',
      item: c,
      contenderScore: scoreCardContender(c, options.calibration),
      teamKey,
      tier,
    });
  }

  for (const a of attackers) {
    if (a.verificationStatus !== 'VERIFIED' || a.settlementStatus !== 'PENDING') continue;
    if (!isAllowedKickoffTimeUtc3(a.kickoffIso, options.todayUtc3)) {
      rejectedCount++;
      continue;
    }
    if (!isMajorCardLeague(a.competition)) {
      rejectedCount++;
      continue;
    }
    if (requireStrict && !hasAttackerRealEvidence(a)) {
      rejectedCount++;
      continue;
    }
    if (typeof options.minKickoffMs === 'number') {
      const ko = Date.parse(a.kickoffIso);
      if (Number.isFinite(ko) && ko < options.minKickoffMs) continue;
    }
    const tier = classifyCompetitionTier(a.competition).tier;
    const teamKey = `${a.matchDateUtc3}__${normalizeTeamName(a.playerTeam || a.homeTeam)}`;
    candidates.push({
      kind: 'ATTACKER',
      item: a,
      contenderScore: scoreAttackerContender(a),
      teamKey,
      tier,
    });
  }

  // Sort: highest contender score wins the team slot; final output sorts major-league tier first
  const rankedForTeamCap = [...candidates].sort((a, b) => b.contenderScore - a.contenderScore);
  const teamCounts = new Map<string, number>();
  const kept: ScreenedCardEntry[] = [];

  for (const entry of rankedForTeamCap) {
    const used = teamCounts.get(entry.teamKey) ?? 0;
    if (used >= maxPerTeam) {
      rejectedCount++;
      continue;
    }
    teamCounts.set(entry.teamKey, used + 1);
    kept.push(entry);
  }

  kept.sort((a, b) => {
    if (a.tier !== b.tier) return a.tier - b.tier;
    if (Math.abs(b.contenderScore - a.contenderScore) > 0.005) {
      return b.contenderScore - a.contenderScore;
    }
    return a.item.kickoffIso.localeCompare(b.item.kickoffIso);
  });

  const outCards: PlayerCardPrediction[] = [];
  const outSA: PlayerAttackerPrediction[] = [];
  const outShots: PlayerAttackerPrediction[] = [];
  for (const e of kept) {
    if (e.kind === 'CARD') outCards.push(e.item);
    else if (e.item.marketType === 'SHOTS_ON_TARGET_2_PLUS') outShots.push(e.item);
    else outSA.push(e.item);
  }

  return {
    cards: outCards,
    scoreAssist: outSA,
    shots: outShots,
    rejectedCount,
  };
}

/**
 * Sorts any array of matchday items strictly major-league tier first,
 * then by optional secondary probability/confidence score descending, then kickoffIso ascending.
 */
export function sortMajorLeaguesFirst<
  T extends { competition: string; kickoffIso: string; selectedProbability?: number; confidenceScore?: number }
>(items: T[]): T[] {
  return [...items].sort((a, b) => {
    const ta = classifyCompetitionTier(a.competition).tier;
    const tb = classifyCompetitionTier(b.competition).tier;
    if (ta !== tb) return ta - tb;
    const pa = (a.selectedProbability ?? 0) * 0.6 + (a.confidenceScore ?? 0) * 0.4;
    const pb = (b.selectedProbability ?? 0) * 0.6 + (b.confidenceScore ?? 0) * 0.4;
    if (Math.abs(pb - pa) > 0.01) return pb - pa;
    return a.kickoffIso.localeCompare(b.kickoffIso);
  });
}
