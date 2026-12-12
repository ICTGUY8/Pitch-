import type { FootballFixture } from '../types/pitch';

export function parseIsoEpochOrZero(iso: string): number {
  if (!iso || !iso.trim()) return 0;
  const cleaned = iso.trim();
  const ms = Date.parse(cleaned);
  return Number.isFinite(ms) ? ms : 0;
}

export function normalizeTeamName(raw: string): string {
  const noDiacritics = raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  const cleaned = noDiacritics
    .replace(/\b(fc|cf|sc|ac|afc|ssc|cd|ud|rc|rcd|as|us|fk|sk|bk|club|sporting)\b/g, ' ')
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  switch (cleaned) {
    case 'man utd':
    case 'man united':
      return 'manchester united';
    case 'man city':
      return 'manchester city';
    case 'spurs':
      return 'tottenham hotspur';
    case 'wolves':
      return 'wolverhampton wanderers';
    case 'inter':
    case 'internazionale':
      return 'inter milan';
    case 'psg':
      return 'paris saint germain';
    case 'atletico':
      return 'atletico madrid';
    case 'bayern':
      return 'bayern munich';
    case 'dortmund':
      return 'borussia dortmund';
    default:
      return cleaned;
  }
}

export function teamsEquivalent(rawA: string, rawB: string): boolean {
  const a = normalizeTeamName(rawA);
  const b = normalizeTeamName(rawB);
  if (!a || !b) return false;
  if (a === b) return true;
  if (a.length >= 5 && b.length >= 5 && (a.includes(b) || b.includes(a))) return true;
  const tokensA = new Set(a.split(' ').filter((t) => t.length >= 3));
  const tokensB = new Set(b.split(' ').filter((t) => t.length >= 3));
  if (tokensA.size === 0 || tokensA.size !== tokensB.size) return false;
  for (const t of tokensA) {
    if (!tokensB.has(t)) return false;
  }
  return true;
}

export function matchesFixture(a: FootballFixture, b: FootballFixture): boolean {
  const timeDiffMs = Math.abs(a.kickoffEpochMs - b.kickoffEpochMs);
  if (timeDiffMs > 86_400_000) return false;
  return teamsEquivalent(a.homeTeam, b.homeTeam) && teamsEquivalent(a.awayTeam, b.awayTeam);
}

export function fuseFixturesWithStatsAndOdds(
  existing: FootballFixture[],
  incoming: FootballFixture[]
): FootballFixture[] {
  const merged = [...existing];
  for (const item of incoming) {
    const idx = merged.findIndex(
      (cand) => cand.externalMatchId === item.externalMatchId || matchesFixture(cand, item)
    );
    if (idx >= 0) {
      const cur = merged[idx];
      const nextStatus =
        item.matchStatus === 'FINISHED' ||
        item.matchStatus === 'POSTPONED' ||
        item.matchStatus === 'CANCELLED' ||
        item.matchStatus === 'LIVE'
          ? item.matchStatus
          : cur.matchStatus;

      merged[idx] = {
        ...cur,
        retrievedAtIso: item.retrievedAtIso || cur.retrievedAtIso,
        freshnessMinutes: Math.min(cur.freshnessMinutes, item.freshnessMinutes),
        matchStatus: nextStatus,
        homeGoals: item.homeGoals ?? cur.homeGoals,
        awayGoals: item.awayGoals ?? cur.awayGoals,
        homeAvgGoalsScored:
          item.homeAvgGoalsScored > 0 ? item.homeAvgGoalsScored : cur.homeAvgGoalsScored,
        homeAvgGoalsConceded:
          item.homeAvgGoalsConceded > 0 ? item.homeAvgGoalsConceded : cur.homeAvgGoalsConceded,
        awayAvgGoalsScored:
          item.awayAvgGoalsScored > 0 ? item.awayAvgGoalsScored : cur.awayAvgGoalsScored,
        awayAvgGoalsConceded:
          item.awayAvgGoalsConceded > 0 ? item.awayAvgGoalsConceded : cur.awayAvgGoalsConceded,
        leagueAvgGoals: item.sampleSizeMatches > 0 ? item.leagueAvgGoals : cur.leagueAvgGoals,
        homeXg: item.homeXg ?? cur.homeXg,
        awayXg: item.awayXg ?? cur.awayXg,
        over25Odds: item.over25Odds ?? cur.over25Odds,
        bttsYesOdds: item.bttsYesOdds ?? cur.bttsYesOdds,
        oddsSource: item.oddsSource ?? cur.oddsSource,
        oddsAgeMinutes:
          item.over25Odds != null || item.bttsYesOdds != null ? 0 : cur.oddsAgeMinutes,
        sampleSizeMatches: Math.max(cur.sampleSizeMatches, item.sampleSizeMatches),
        updatedAt: new Date().toISOString(),
      };
    } else {
      merged.push(item);
    }
  }
  return merged;
}
