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
    .replace(
      /\b(fc|cf|sc|ac|afc|ssc|cd|ud|rc|rcd|as|us|ss|fk|sk|bk|sv|tsg|vfl|vfb|fsv|bsc|rb|calcio|tilburg|albion|club|sporting|1963)\b/g,
      ' '
    )
    .replace(/\bmunchen\b/g, 'munich')
    .replace(/\butd\b/g, 'united')
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  switch (cleaned) {
    case 'man united':
    case 'manchester united':
      return 'manchester united';
    case 'man city':
      return 'manchester city';
    case 'spurs':
      return 'tottenham hotspur';
    case 'wolves':
      return 'wolverhampton wanderers';
    case 'inter':
    case 'internazionale':
    case 'internazionale milano':
    case 'inter milan':
      return 'inter milan';
    case 'milan':
      return 'ac milan';
    case 'psg':
      return 'paris saint germain';
    case 'atletico':
    case 'atletico de madrid':
      return 'atletico madrid';
    case 'bayern':
    case 'bayern munich':
      return 'bayern munich';
    case 'dortmund':
      return 'borussia dortmund';
    case 'west bromwich':
    case 'west brom':
      return 'west bromwich';
    case 'willem ii':
      return 'willem ii';
    case 'werder bremen':
      return 'werder bremen';
    case 'nott m forest':
    case 'nottingham forest':
      return 'nottingham forest';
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
  const tokensA = a.split(' ').filter((t) => t.length >= 3);
  const tokensB = b.split(' ').filter((t) => t.length >= 3);
  if (tokensA.length === 0 || tokensB.length === 0) return false;
  const setA = new Set(tokensA);
  const setB = new Set(tokensB);
  const smaller = setA.size <= setB.size ? setA : setB;
  const larger = setA.size <= setB.size ? setB : setA;
  let shared = 0;
  for (const t of smaller) {
    if (larger.has(t)) shared++;
  }
  return shared === smaller.size;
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
        homeCrestUrl: item.homeCrestUrl ?? cur.homeCrestUrl ?? null,
        awayCrestUrl: item.awayCrestUrl ?? cur.awayCrestUrl ?? null,
        updatedAt: new Date().toISOString(),
      };
    } else {
      merged.push(item);
    }
  }
  return merged;
}
