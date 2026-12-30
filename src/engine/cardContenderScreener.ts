import type {
  PlayerAttackerPrediction,
  PlayerCardPrediction,
  TwoSeasonCalibrationProfile,
} from '../types/pitch';
import { classifyCompetitionTier } from './coordinatorEngine';
import {
  getYellowCardRoleTier,
  hasStrictCardDisciplinaryEvidence,
  isAllowedKickoffTimeUtc3,
  isAllowedYellowCardCompetition,
  isGenericCardExplanation,
  isMajorCardLeague,
  isStrictCardContenderPosition,
  parseRefereeCardsPerGame,
} from './dailyWindowAndCardRules';
import { normalizeTeamName } from './fixtureFusion';
import { lookupRefereePrior } from './historicalTrainer';

export type ScreenedCardEntry =
  | { kind: 'CARD'; item: PlayerCardPrediction; contenderScore: number; teamKey: string; fixtureKey: string; tier: number }
  | { kind: 'SHOTS'; item: PlayerAttackerPrediction; contenderScore: number; teamKey: string; fixtureKey: string; tier: number };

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
  const prob = typeof card.bookingProbability === 'number' ? card.bookingProbability : 0.3;
  const conf = typeof card.confidenceScore === 'number' ? card.confidenceScore : 0.5;
  const starterBonus = card.confirmedStarter || card.lineupStatus === 'CONFIRMED' ? 0.09 : 0;
  const yellows = typeof card.yellowCardsSeason === 'number' ? Math.min(12, card.yellowCardsSeason) : 0;
  const fouls = typeof card.foulsAvg === 'number' ? Math.min(4, card.foulsAvg) : 0;
  const tackles = typeof card.tacklesAvg === 'number' ? Math.min(5, card.tacklesAvg) : 0;
  const duels = typeof card.duelsWonAvg === 'number' ? Math.min(10, card.duelsWonAvg) : 0;
  const statBonus = yellows * 0.025 + fouls * 0.045 + tackles * 0.015 + duels * 0.004;
  const refPrior = lookupRefereePrior(calibration, card.refereeName);
  const parsedRef = parseRefereeCardsPerGame(card.refereeName);
  const refBonus =
    (refPrior ? (refPrior.strictnessMultiplier - 1) * 0.12 : 0) +
    (parsedRef != null ? (parsedRef - 4.0) * 0.035 : 0);

  // Tier A (Primary: RCM, LCB, RCB, LB, RB, LWB, RWB, CAM/AM) outranks Tier B (Secondary: CDM/DM, LCM)
  const roleTier = card.roleTier ?? getYellowCardRoleTier(card.position);
  const posUpper = String(card.position || '').toUpperCase();
  const roleBonus =
    roleTier === 'PRIMARY'
      ? /\b(RCM|LB|RB|LWB|RWB)\b/.test(posUpper)
        ? 0.085
        : /\b(LCB|RCB)\b/.test(posUpper)
          ? 0.072
          : 0.065
      : roleTier === 'SECONDARY'
        ? 0.03
        : 0;
  const heatmapBonus = card.heatmapZoneLabel ? 0.02 : 0;
  return (
    prob * 0.36 +
    conf * 0.18 +
    starterBonus +
    statBonus +
    refBonus +
    roleBonus +
    heatmapBonus +
    tierBonusScore(tier)
  );
}

export function scoreAttackerContender(att: PlayerAttackerPrediction): number {
  const tier = classifyCompetitionTier(att.competition).tier;
  const prob = typeof att.goalAssistProbability === 'number' ? att.goalAssistProbability : 0.48;
  const conf = typeof att.confidenceScore === 'number' ? att.confidenceScore : 0.52;
  const starterBonus = att.confirmedStarter || att.lineupStatus === 'CONFIRMED' ? 0.09 : 0;
  const sot = typeof att.shotsOnTargetAvg === 'number' ? Math.min(4, att.shotsOnTargetAvg) : 0;
  return prob * 0.45 + conf * 0.25 + starterBonus + sot * 0.06 + tierBonusScore(tier);
}

function hasCardRealEvidence(card: PlayerCardPrediction): boolean {
  if (!isStrictCardContenderPosition(card.position)) return false;
  if (
    !hasStrictCardDisciplinaryEvidence({
      yellowCardsSeason: card.yellowCardsSeason,
      foulsAvg: card.foulsAvg,
      refereeName: card.refereeName,
    })
  ) {
    return false;
  }
  if (isGenericCardExplanation(card.bookingAngle)) return false;
  return true;
}

function hasShotsRealEvidence(att: PlayerAttackerPrediction): boolean {
  if (typeof att.shotsOnTargetAvg === 'number') {
    return att.shotsOnTargetAvg >= 0.6;
  }
  return true;
}

export interface CardsTabScreeningOptions {
  todayUtc3: string;
  minKickoffMs?: number;
  maxPerTeamPerMatchday?: number;
  maxCardsPerDay?: number;
  maxCardsPerFixture?: number;
  calibration?: TwoSeasonCalibrationProfile | null;
  requireStrictStats?: boolean;
}

/**
 * Super-screens the entire matchday across Yellow Cards and 2+ Shots on Target:
 * 1. Yellow Cards: STRICT 9-competition allowlist ONLY (EPL, LaLiga, Serie A, UCL, UEL, UECL, FA Cup, Carabao Cup, World Cup)
 * 2. Exact two-tier tactical roles (Primary: RCM, LCB, RCB, LB, RB, LWB/RWB, CAM/AM; Secondary: CDM/DM, LCM)
 * 3. Active daily kickoff window (14:00–23:59 UTC+3)
 * 4. Max 1 pick per fixture AND max 1 pick per team, capped globally at 0–5 top contenders/day
 * 5. 2+ Shots on Target keeps its existing major-league scope independently
 */
export function selectStrongestCardTabContenders(
  cards: PlayerCardPrediction[],
  attackers: PlayerAttackerPrediction[],
  options: CardsTabScreeningOptions
): {
  cards: PlayerCardPrediction[];
  shots: PlayerAttackerPrediction[];
  rejectedCount: number;
} {
  const maxPerTeam = options.maxPerTeamPerMatchday ?? 1;
  const maxCardsPerDay = options.maxCardsPerDay ?? 5;
  const maxCardsPerFixture = options.maxCardsPerFixture ?? 1;
  const requireStrictCards = options.requireStrictStats ?? true;
  const cardCandidates: ScreenedCardEntry[] = [];
  const shotsCandidates: ScreenedCardEntry[] = [];
  let rejectedCount = 0;

  for (const c of cards) {
    if (c.verificationStatus !== 'VERIFIED' || c.settlementStatus !== 'PENDING') continue;
    if (!isAllowedKickoffTimeUtc3(c.kickoffIso, options.todayUtc3)) {
      rejectedCount++;
      continue;
    }
    if (!isAllowedYellowCardCompetition(c.competition)) {
      rejectedCount++;
      continue;
    }
    if (requireStrictCards && !hasCardRealEvidence(c)) {
      rejectedCount++;
      continue;
    }
    if (typeof options.minKickoffMs === 'number') {
      const ko = Date.parse(c.kickoffIso);
      if (Number.isFinite(ko) && ko < options.minKickoffMs) continue;
    }
    const tier = classifyCompetitionTier(c.competition).tier;
    const teamKey = `${c.matchDateUtc3}__${normalizeTeamName(c.playerTeam || c.homeTeam)}`;
    cardCandidates.push({
      kind: 'CARD',
      item: c,
      contenderScore: scoreCardContender(c, options.calibration),
      teamKey,
      fixtureKey: c.fixtureId,
      tier,
    });
  }

  for (const a of attackers) {
    if (a.marketType !== 'SHOTS_ON_TARGET_2_PLUS') {
      rejectedCount++;
      continue;
    }
    if (a.verificationStatus !== 'VERIFIED' || a.settlementStatus !== 'PENDING') continue;
    if (!isAllowedKickoffTimeUtc3(a.kickoffIso, options.todayUtc3)) {
      rejectedCount++;
      continue;
    }
    if (!isMajorCardLeague(a.competition)) {
      rejectedCount++;
      continue;
    }
    if (options.requireStrictStats && !hasShotsRealEvidence(a)) {
      rejectedCount++;
      continue;
    }
    if (typeof options.minKickoffMs === 'number') {
      const ko = Date.parse(a.kickoffIso);
      if (Number.isFinite(ko) && ko < options.minKickoffMs) continue;
    }
    const tier = classifyCompetitionTier(a.competition).tier;
    const teamKey = `${a.matchDateUtc3}__${normalizeTeamName(a.playerTeam || a.homeTeam)}`;
    shotsCandidates.push({
      kind: 'SHOTS',
      item: a,
      contenderScore: scoreAttackerContender(a),
      teamKey,
      fixtureKey: a.fixtureId,
      tier,
    });
  }

  // Strictly rank globally across all fixtures and cap: max 1/team, max 1/fixture, max 5/day
  const rankedCards = [...cardCandidates].sort((a, b) => b.contenderScore - a.contenderScore);
  const cardTeamCounts = new Map<string, number>();
  const cardFixtureCounts = new Map<string, number>();
  const keptCards: ScreenedCardEntry[] = [];
  for (const entry of rankedCards) {
    if (keptCards.length >= maxCardsPerDay) {
      rejectedCount++;
      continue;
    }
    const teamUsed = cardTeamCounts.get(entry.teamKey) ?? 0;
    const fixUsed = cardFixtureCounts.get(entry.fixtureKey) ?? 0;
    if (teamUsed >= maxPerTeam || fixUsed >= maxCardsPerFixture) {
      rejectedCount++;
      continue;
    }
    cardTeamCounts.set(entry.teamKey, teamUsed + 1);
    cardFixtureCounts.set(entry.fixtureKey, fixUsed + 1);
    keptCards.push(entry);
  }

  // Cap 2+ Shots OT independently at max 1/team so strict card bar never starves shots
  const rankedShots = [...shotsCandidates].sort((a, b) => b.contenderScore - a.contenderScore);
  const shotTeamCounts = new Map<string, number>();
  const keptShots: ScreenedCardEntry[] = [];
  for (const entry of rankedShots) {
    const used = shotTeamCounts.get(entry.teamKey) ?? 0;
    if (used >= maxPerTeam) {
      rejectedCount++;
      continue;
    }
    shotTeamCounts.set(entry.teamKey, used + 1);
    keptShots.push(entry);
  }

  const sortOutput = (list: ScreenedCardEntry[]) =>
    list.sort((a, b) => {
      if (a.tier !== b.tier) return a.tier - b.tier;
      if (Math.abs(b.contenderScore - a.contenderScore) > 0.005) {
        return b.contenderScore - a.contenderScore;
      }
      return a.item.kickoffIso.localeCompare(b.item.kickoffIso);
    });

  return {
    cards: sortOutput(keptCards).map((e) => e.item as PlayerCardPrediction),
    shots: sortOutput(keptShots).map((e) => e.item as PlayerAttackerPrediction),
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
