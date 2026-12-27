import type { FootballFixture } from '../types/pitch';

export function parseIsoEpochOrZero(iso: string): number {
  if (!iso || !iso.trim()) return 0;
  const cleaned = iso.trim();
  const ms = Date.parse(cleaned);
  return Number.isFinite(ms) ? ms : 0;
}

export function normalizeTeamName(raw: string): string {
  const transliterated = raw
    .toLowerCase()
    .replace(/ø/g, 'o')
    .replace(/ł/g, 'l')
    .replace(/ß/g, 'ss')
    .replace(/đ/g, 'd')
    .replace(/ð/g, 'd')
    .replace(/þ/g, 'th')
    .replace(/æ/g, 'ae')
    .replace(/œ/g, 'oe');
  const noDiacritics = transliterated
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  const preNormalized = noDiacritics
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (
    preNormalized === 'sporting cp' ||
    preNormalized === 'sporting clube de portugal' ||
    preNormalized === 'sporting lisbon'
  ) {
    return 'sporting cp';
  }
  if (preNormalized === 'sporting charleroi' || preNormalized === 'charleroi') {
    return 'sporting charleroi';
  }

  const cleaned = noDiacritics
    .replace(
      /\b(fc|cf|sc|ac|afc|ssc|cd|ud|rc|rcd|as|us|ss|fk|sk|bk|sv|tsg|vfl|vfb|fsv|bsc|rb|calcio|tilburg|club|sporting|1963)\b/g,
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
    case 'west bromwich albion':
      return 'west bromwich';
    case 'willem ii':
      return 'willem ii';
    case 'werder bremen':
      return 'werder bremen';
    case 'nott m forest':
    case 'nottingham forest':
    case 'nottingham':
      return 'nottingham forest';
    case 'coventry':
    case 'coventry city':
      return 'coventry city';
    case 'hearts':
    case 'heart of midlothian':
      return 'heart of midlothian';
    case 'west ham':
    case 'west ham united':
      return 'west ham united';
    case 'newcastle':
    case 'newcastle united':
      return 'newcastle united';
    case 'leicester':
    case 'leicester city':
      return 'leicester city';
    case 'leeds':
    case 'leeds united':
      return 'leeds united';
    case 'brighton':
    case 'brighton and hove albion':
    case 'brighton hove albion':
      return 'brighton hove albion';
    case 'hull':
    case 'hull city':
      return 'hull city';
    case 'ipswich':
    case 'ipswich town':
      return 'ipswich town';
    case 'cardiff':
    case 'cardiff city':
      return 'cardiff city';
    case 'lincoln':
    case 'lincoln city':
      return 'lincoln city';
    case 'bolton':
    case 'bolton wanderers':
      return 'bolton wanderers';
    case 'charlton':
    case 'charlton athletic':
      return 'charlton athletic';
    case 'qpr':
    case 'queens park rangers':
      return 'queens park rangers';
    case 'derby':
    case 'derby county':
      return 'derby county';
    case 'blackburn':
    case 'blackburn rovers':
      return 'blackburn rovers';
    case 'birmingham':
    case 'birmingham city':
      return 'birmingham city';
    case 'stoke':
    case 'stoke city':
      return 'stoke city';
    case 'swansea':
    case 'swansea city':
      return 'swansea city';
    case 'norwich':
    case 'norwich city':
      return 'norwich city';
    case 'oxford':
    case 'oxford united':
      return 'oxford united';
    case 'plymouth':
    case 'plymouth argyle':
      return 'plymouth argyle';
    case 'huddersfield':
    case 'huddersfield town':
      return 'huddersfield town';
    case 'sheffield wed':
    case 'sheffield wednesday':
      return 'sheffield wednesday';
    case 'sheffield utd':
    case 'sheffield united':
      return 'sheffield united';
    case 'estrela':
    case 'estrela da amadora':
      return 'estrela da amadora';
    case 'st liege':
    case 'standard liege':
      return 'standard liege';
    case 'royale union sg':
    case 'union st gilloise':
    case 'union saint gilloise':
    case 'union sg':
      return 'union saint gilloise';
    case 'st truiden':
    case 'sint truiden':
    case 'sint truidense':
      return 'sint truiden';
    case 'zulte waregem':
    case 'waregem':
      return 'zulte waregem';
    default:
      return cleaned;
  }
}

const DISTINCT_SQUAD_TOKENS = new Set([
  'castilla',
  'reserves',
  'reserve',
  'b',
  'ii',
  'u19',
  'u20',
  'u21',
  'u23',
  'women',
  'femenino',
  'ladies',
  'youth',
  'athletic',
  'city',
  'united',
  'rovers',
  'county',
  'town',
  'albion',
  'wanderers',
]);

export function teamsEquivalent(rawA: string, rawB: string): boolean {
  const a = normalizeTeamName(rawA);
  const b = normalizeTeamName(rawB);
  if (!a || !b) return false;
  if (a === b) return true;

  const allTokensA = a.split(' ').filter(Boolean);
  const allTokensB = b.split(' ').filter(Boolean);
  const setAllA = new Set(allTokensA);
  const setAllB = new Set(allTokensB);
  const diffTokens: string[] = [];
  for (const t of allTokensA) {
    if (!setAllB.has(t)) diffTokens.push(t);
  }
  for (const t of allTokensB) {
    if (!setAllA.has(t)) diffTokens.push(t);
  }
  // Reject matches where unmatched tokens mark a distinct club or reserve/youth/women squad
  if (diffTokens.some((t) => DISTINCT_SQUAD_TOKENS.has(t))) {
    return false;
  }

  if (a.length >= 5 && b.length >= 5 && (a.includes(b) || b.includes(a))) return true;
  const tokensA = allTokensA.filter((t) => t.length >= 3);
  const tokensB = allTokensB.filter((t) => t.length >= 3);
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
      let nextStatus = cur.matchStatus;
      if (item.matchStatus === 'FINISHED') {
        nextStatus = 'FINISHED';
      } else if (cur.matchStatus !== 'FINISHED') {
        if (
          item.matchStatus === 'POSTPONED' ||
          item.matchStatus === 'CANCELLED' ||
          item.matchStatus === 'LIVE'
        ) {
          nextStatus = item.matchStatus;
        }
      }

      const statsRank = (basis?: FootballFixture['statsBasis']): number => {
        switch (basis) {
          case 'LEAGUE_STANDINGS':
            return 5;
          case 'TEAM_STATS_API':
            return 4;
          case 'CROSS_COMP_CACHE':
            return 3;
          case 'RECENT_FORM':
            return 2;
          case 'LEAGUE_PRIOR_WITH_NEWS':
            return 1;
          default:
            return 0;
        }
      };

      const curRank = statsRank(cur.statsBasis ?? (cur.sampleSizeMatches >= 2 ? 'LEAGUE_STANDINGS' : 'NONE'));
      const incRank = statsRank(item.statsBasis ?? (item.sampleSizeMatches >= 2 ? 'LEAGUE_STANDINGS' : 'NONE'));
      const preferIncomingStats =
        incRank > curRank ||
        (incRank === curRank && item.sampleSizeMatches > cur.sampleSizeMatches);
      const mergedBasis =
        preferIncomingStats
          ? (item.statsBasis ?? cur.statsBasis)
          : (cur.statsBasis ?? item.statsBasis);

      merged[idx] = {
        ...cur,
        retrievedAtIso: item.retrievedAtIso || cur.retrievedAtIso,
        freshnessMinutes: Math.min(cur.freshnessMinutes, item.freshnessMinutes),
        matchStatus: nextStatus,
        homeGoals: item.homeGoals ?? cur.homeGoals,
        awayGoals: item.awayGoals ?? cur.awayGoals,
        homeAvgGoalsScored: preferIncomingStats && item.homeAvgGoalsScored > 0
          ? item.homeAvgGoalsScored
          : cur.homeAvgGoalsScored > 0
            ? cur.homeAvgGoalsScored
            : item.homeAvgGoalsScored,
        homeAvgGoalsConceded: preferIncomingStats && item.homeAvgGoalsConceded > 0
          ? item.homeAvgGoalsConceded
          : cur.homeAvgGoalsConceded > 0
            ? cur.homeAvgGoalsConceded
            : item.homeAvgGoalsConceded,
        awayAvgGoalsScored: preferIncomingStats && item.awayAvgGoalsScored > 0
          ? item.awayAvgGoalsScored
          : cur.awayAvgGoalsScored > 0
            ? cur.awayAvgGoalsScored
            : item.awayAvgGoalsScored,
        awayAvgGoalsConceded: preferIncomingStats && item.awayAvgGoalsConceded > 0
          ? item.awayAvgGoalsConceded
          : cur.awayAvgGoalsConceded > 0
            ? cur.awayAvgGoalsConceded
            : item.awayAvgGoalsConceded,
        leagueAvgGoals: preferIncomingStats && item.leagueAvgGoals > 0
          ? item.leagueAvgGoals
          : cur.leagueAvgGoals,
        homeForm: item.homeForm || cur.homeForm,
        awayForm: item.awayForm || cur.awayForm,
        homeXg: item.homeXg ?? cur.homeXg,
        awayXg: item.awayXg ?? cur.awayXg,
        h2hSummary: item.h2hSummary || cur.h2hSummary,
        over25Odds: item.over25Odds ?? cur.over25Odds,
        under25Odds: item.under25Odds ?? cur.under25Odds,
        bttsYesOdds: item.bttsYesOdds ?? cur.bttsYesOdds,
        bttsNoOdds: item.bttsNoOdds ?? cur.bttsNoOdds,
        oddsSource: item.oddsSource ?? cur.oddsSource,
        oddsAgeMinutes:
          item.over25Odds != null || item.bttsYesOdds != null ? 0 : cur.oddsAgeMinutes,
        sampleSizeMatches: Math.max(cur.sampleSizeMatches, item.sampleSizeMatches),
        statsBasis: mergedBasis,
        competitionTier: item.competitionTier ?? cur.competitionTier,
        kickoffWindow: item.kickoffWindow ?? cur.kickoffWindow,
        coordinatorBatchId: item.coordinatorBatchId ?? cur.coordinatorBatchId,
        homeCrestUrl: item.homeCrestUrl ?? cur.homeCrestUrl ?? null,
        awayCrestUrl: item.awayCrestUrl ?? cur.awayCrestUrl ?? null,
        competitionCode: item.competitionCode ?? cur.competitionCode ?? null,
        homeTeamId: item.homeTeamId ?? cur.homeTeamId ?? null,
        awayTeamId: item.awayTeamId ?? cur.awayTeamId ?? null,
        apiFootballFixtureId: item.apiFootballFixtureId ?? cur.apiFootballFixtureId ?? null,
        flashscoreMatchId: item.flashscoreMatchId ?? cur.flashscoreMatchId ?? null,
        fotmobMatchId: item.fotmobMatchId ?? cur.fotmobMatchId ?? null,
        leagueId: item.leagueId ?? cur.leagueId ?? null,
        leagueSeason: item.leagueSeason ?? cur.leagueSeason ?? null,
        updatedAt: new Date().toISOString(),
      };
    } else {
      merged.push(item);
    }
  }
  return merged;
}
