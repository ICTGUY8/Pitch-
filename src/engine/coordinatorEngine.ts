import type {
  CoordinatorFunnelDropoffs,
  CoordinatorSlateSummary,
  FootballFixture,
  KickoffWindow,
  MatchPrediction,
  PlayerAttackerPrediction,
  PlayerCardPrediction,
  StatsBasis,
} from '../types/pitch.ts';
import { normalizeTeamName, teamsEquivalent } from './fixtureFusion.ts';

export type CompetitionTier = 1 | 2 | 3 | 4 | 5;

export interface CompetitionTierInfo {
  tier: CompetitionTier;
  priorityScore: number;
  label: string;
}

export interface ApiFootballQuotaLedger {
  startingRemaining: number;
  standingsBudget: number;
  formFallbackBudget: number;
  crestBudget: number;
  playerLineupsFloor: number;
  squadLeadersFloor: number;
  emergencyReserve: number;
  standingsSpent: number;
  formSpent: number;
  crestSpent: number;
}

export interface DerivedTeamFormStats {
  homeScoredAvg: number;
  homeConcededAvg: number;
  awayScoredAvg: number;
  awayConcededAvg: number;
  totalPlayed: number;
  form?: string;
}

const UTC3_OFFSET_MS = 3 * 3_600_000;

export function getUtc3DateString(epochMs: number): string {
  const shifted = new Date(epochMs + UTC3_OFFSET_MS);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Classifies ANY football competition returned by API-Football or football-data.org
 * into Tiers 1–5 so nothing is silently dumped or blocked before scoring.
 */
export function classifyCompetitionTier(
  competitionName: string,
  leagueType?: string | null
): CompetitionTierInfo {
  const n = String(competitionName || '').toLowerCase().trim();
  const t = String(leagueType || '').toLowerCase().trim();

  // Tier 5: Youth, reserves, women, amateur, friendlies (still scanned, lowest budget)
  if (
    /\b(u17|u18|u19|u20|u21|u22|u23|youth|juvenil|primavera|reserve|reserves|women|femen|femin|frauen|ladies|amateur|friendly|friendlies|club friendly|development|regional\s+league\s+u)\b/.test(
      n
    )
  ) {
    return { tier: 5, priorityScore: 12, label: 'Youth / Reserve / Friendly' };
  }

  // Tier 1: Global Flagship Domestic & Top UEFA / FIFA Finals
  const prefixMatch = n.match(/^([a-z\s]+):/);
  const hasNonTop5Prefix = Boolean(
    prefixMatch &&
      !new Set(['england', 'spain', 'germany', 'italy', 'france', 'europe', 'uefa']).has(
        prefixMatch[1].trim()
      )
  );
  const isNonFlagshipPremierLeague =
    /premier league/.test(n) &&
    /(?:^|[\s:])(egypt|russia|ukraine|kazakhstan|azerbaijan|bosnia|armenia|kenya|uganda|ethiopia|nigeria|ghana|rwanda|tanzania|india|singapore|bahrain|jordan|kuwait|oman|lebanon|israel|malta|faroe|wales|northern ireland|scotland|south africa|burkina faso|bangladesh|zambia|zimbabwe|malawi|botswana|namibia|mozambique|algeria|tunisia|morocco|antigua|jamaica|libya|sudan|iraq|syria|yemen|pakistan|nepal|maldives|cambodia|myanmar|thailand|taiwan|canada|barbad|belize|bermuda|dominic|fiji|haiti|trinidad|iran|belarus|iceland|hong kong|sierra leone)\b/.test(
      n
    );
  const isLowerOrRegionalVariant =
    /(2\. bundesliga|bundesliga 2|serie a brazil|brasileir|serie a women|premier league 2|premier league cup|austria.*bundesliga|bundesliga.*austria|serie a\s+ecuador|ligue 1\s+(?:algeria|tunisia|senegal|ivory|cameroon|congo|guinea|mali|morocco|mauritania|benin))/.test(
      n
    );

  const isGlobalFlagshipCup =
    /(uefa champions league|\bchampions league\b|uefa europa league|\beuropa league\b|world cup|european championship|\beuro\b|copa america|nations league)/.test(
      n
    ) && !/(afc|caf|concacaf|ofc|asia|africa|women|youth)/.test(n);

  const isTop5DomesticLeague =
    !hasNonTop5Prefix &&
    !isNonFlagshipPremierLeague &&
    !isLowerOrRegionalVariant &&
    /(\bpremier league\b|\bla liga\b|\blaliga\b|\bbundesliga\b|\bserie a\b|\bligue 1\b)/.test(n);

  if (isGlobalFlagshipCup || isTop5DomesticLeague) {
    return { tier: 1, priorityScore: 100, label: 'Tier 1 · Flagship' };
  }

  // Tier 2: UEFA Conference League + Genuine Top Secondary & Strong European Domestic Divisions
  if (
    /(uefa (?:europa )?conference league|\bconference league\b)/.test(n) &&
    !/(women|youth|u19|u21)/.test(n)
  ) {
    return { tier: 2, priorityScore: 86, label: 'Tier 2 · Major European' };
  }

  const isTier2ExcludedMinor =
    /(liga portugal\s*(?:2|ii|b|sabseg|meu super)|primeira liga\s*2|eredivisie\s*(?:2|vrouwen)|eerste divisie|challenger pro league|league one|league two|national league|malaysia|zambia|indonesia|sri lanka|india|china|chinese|uzbek|kazakh|azerbaijan|iran|iraq|thai|vietnam|kenya|uganda|rwanda|tanzania|nigeria|ghana|egypt|algeria|tunisia|morocco|cameroon|congo|benin|senegal|mauritania|ivory|sierra leone|jamaica|antigua|trinidad|bahrain|jordan|kuwait|oman|lebanon|israel|northern ireland|nifl|wales|welsh|scotland.*championship|scottish.*championship|usl|south africa|rugby)/.test(
      n
    );

  const isGenuineChampionship =
    /^championship$/i.test(n) ||
    /\befl championship\b/.test(n) ||
    (/\bchampionship\b/.test(n) && /^(england|english)\b/.test(n));

  const isGenuineSuperLeague =
    /\b(greece|greek|switzerland|swiss)\b.*\bsuper league\b/.test(n) ||
    /\bsuper league\b.*\b(greece|greek|switzerland|swiss)\b/.test(n) ||
    /\bs[uü]per lig\b/.test(n) ||
    /\bsuperliga\b/.test(n);

  if (
    !isTier2ExcludedMinor &&
    (isGenuineChampionship ||
      isGenuineSuperLeague ||
      /(eredivisie|primeira liga|\bliga portugal\b|\bjupiler\b|belgium.*pro league|pro league.*belgium|scotland.*premiership|scottish.*premiership|ekstraklasa|eliteserien|allsvenskan|bundesliga 2|2\. bundesliga|segunda|laliga 2|la liga 2|serie b|ligue 2|austrian bundesliga|\bhnl\b|\bliga i\b|\bnb i\b|fortuna liga|first division a|erste division)/.test(
        n
      ))
  ) {
    return { tier: 2, priorityScore: 80, label: 'Tier 2 · Major Domestic' };
  }

  // Tier 3: Domestic & Continental Cups + Major Global Leagues (Americas, Asia, Africa)
  if (
    t === 'cup' ||
    /(conference league|libertadores|sudamericana|concacaf|afc champions|caf champions|caf confederation|fa cup|efl cup|carabao|copa del rey|coppa italia|dfb pokal|coupe de france|super cup|supercopa|supercoppa|community shield|shield|trophy|knvb|taça|taca|copa do brasil|copa argentina|major league soccer|\bmls\b|liga mx|brasileir|serie a brazil|liga profesional|primera division|j1 league|j-league|k league|saudi pro|pro league saudi|a-league|chinese super|csl|indian super|botola|psl|npfl|premier soccer league)/.test(
      n
    )
  ) {
    return { tier: 3, priorityScore: 68, label: 'Tier 3 · Cups & Global' };
  }

  // Tier 4: All other accessible senior domestic leagues worldwide (no longer blocked!)
  return { tier: 4, priorityScore: 44, label: 'Tier 4 · Global Minor' };
}

/**
 * Buckets a fixture kickoff ISO timestamp into a UTC+3 timeframe window.
 */
export function classifyKickoffWindow(
  kickoffIso: string,
  todayUtc3: string
): KickoffWindow {
  const epochMs = Date.parse(kickoffIso);
  if (!Number.isFinite(epochMs) || epochMs <= 0) return 'PRIME';
  const matchDate = getUtc3DateString(epochMs);
  if (matchDate > todayUtc3) return 'HORIZON';
  const shifted = new Date(epochMs + UTC3_OFFSET_MS);
  const hour = shifted.getUTCHours();
  if (hour < 14) return 'EARLY';
  if (hour < 16) return 'MIDDAY';
  if (hour < 21) return 'PRIME';
  return 'LATE';
}

/**
 * Creates a conservative API-Football quota ledger for silent low-cap trickle mode:
 * api-anything and free public feeds do the heavy lifting while API-Football only
 * fills small high-value gaps and never drains its daily cap.
 */
export function createApiFootballQuotaLedger(remaining: number): ApiFootballQuotaLedger {
  const safeRem = Math.max(0, Math.floor(remaining));
  // Always keep a generous emergency reserve (>= 20% of 100/day = 20 calls)
  const emergencyReserve = Math.min(safeRem, Math.max(10, Math.min(24, Math.floor(safeRem * 0.25))));
  const playerLineupsFloor = Math.min(safeRem, Math.max(emergencyReserve, 28));
  const squadLeadersFloor = Math.min(safeRem, Math.max(emergencyReserve, 18));

  // Silent trickle caps per run: tiny spend above protected reserve floors
  const nonPlayerHeadroom = Math.max(0, safeRem - playerLineupsFloor);
  const standingsBudget = nonPlayerHeadroom >= 2 ? Math.min(3, Math.floor(nonPlayerHeadroom * 0.5)) : 0;
  const formFallbackBudget = nonPlayerHeadroom >= 4 ? Math.min(2, nonPlayerHeadroom - standingsBudget) : 0;

  // Crests only trickle 0-1 per run if ample quota remains
  const crestBudget = safeRem >= 46 ? Math.min(1, Math.max(0, safeRem - 45)) : 0;

  return {
    startingRemaining: safeRem,
    standingsBudget,
    formFallbackBudget,
    crestBudget,
    playerLineupsFloor,
    squadLeadersFloor,
    emergencyReserve,
    standingsSpent: 0,
    formSpent: 0,
    crestSpent: 0,
  };
}

export function canSpendStandings(ledger: ApiFootballQuotaLedger, currentRemaining: number): boolean {
  return (
    ledger.standingsSpent < ledger.standingsBudget &&
    currentRemaining > ledger.playerLineupsFloor
  );
}

export function canSpendFormFallback(ledger: ApiFootballQuotaLedger, currentRemaining: number): boolean {
  return (
    ledger.formSpent < ledger.formFallbackBudget &&
    currentRemaining > ledger.playerLineupsFloor
  );
}

export function canSpendCrest(ledger: ApiFootballQuotaLedger, currentRemaining: number): boolean {
  return (
    ledger.crestSpent < ledger.crestBudget &&
    currentRemaining > ledger.playerLineupsFloor + 6
  );
}

/**
 * Derives real home/away goal averages from finished fixtures already stored locally
 * (zero API calls required).
 */
export function deriveTeamFormStatsFromFixtures(
  teamName: string,
  fixtures: FootballFixture[],
  maxMatches = 6
): DerivedTeamFormStats | null {
  const recent = fixtures
    .filter(
      (f) =>
        f.matchStatus === 'FINISHED' &&
        typeof f.homeGoals === 'number' &&
        typeof f.awayGoals === 'number' &&
        (teamsEquivalent(f.homeTeam, teamName) || teamsEquivalent(f.awayTeam, teamName))
    )
    .sort((a, b) => (b.kickoffEpochMs || 0) - (a.kickoffEpochMs || 0))
    .slice(0, maxMatches);

  if (recent.length < 2) return null;

  let hGf = 0, hGa = 0, hN = 0;
  let aGf = 0, aGa = 0, aN = 0;
  let tGf = 0, tGa = 0;
  const formChars: string[] = [];

  for (const fx of recent) {
    const isHome = teamsEquivalent(fx.homeTeam, teamName);
    const gf = isHome ? (fx.homeGoals ?? 0) : (fx.awayGoals ?? 0);
    const ga = isHome ? (fx.awayGoals ?? 0) : (fx.homeGoals ?? 0);
    tGf += gf;
    tGa += ga;
    if (isHome) {
      hGf += gf;
      hGa += ga;
      hN++;
    } else {
      aGf += gf;
      aGa += ga;
      aN++;
    }
    formChars.push(gf > ga ? 'W' : gf < ga ? 'L' : 'D');
  }

  const totalPlayed = recent.length;
  const avgGf = tGf / totalPlayed;
  const avgGa = tGa / totalPlayed;

  return {
    homeScoredAvg: hN > 0 ? hGf / hN : avgGf,
    homeConcededAvg: hN > 0 ? hGa / hN : avgGa,
    awayScoredAvg: aN > 0 ? aGf / aN : avgGf,
    awayConcededAvg: aN > 0 ? aGa / aN : avgGa,
    totalPlayed,
    form: formChars.reverse().join('').slice(-5),
  };
}

/**
 * Parses API-Football `/fixtures?team={id}&last=5&status=FT` into real split goal averages.
 */
export function deriveRecentFormFromApiMatches(
  teamId: number,
  matches: any[]
): DerivedTeamFormStats | null {
  if (!Array.isArray(matches) || matches.length === 0) return null;
  let hGf = 0, hGa = 0, hN = 0;
  let aGf = 0, aGa = 0, aN = 0;
  let tGf = 0, tGa = 0;
  let played = 0;
  const formChars: string[] = [];

  for (const row of matches) {
    const hg = row?.goals?.home;
    const ag = row?.goals?.away;
    const hId = Number(row?.teams?.home?.id ?? -1);
    const aId = Number(row?.teams?.away?.id ?? -1);
    if (typeof hg !== 'number' || typeof ag !== 'number') continue;
    if (hId !== teamId && aId !== teamId) continue;

    const isHome = hId === teamId;
    const gf = isHome ? hg : ag;
    const ga = isHome ? ag : hg;
    tGf += gf;
    tGa += ga;
    played++;
    if (isHome) {
      hGf += gf;
      hGa += ga;
      hN++;
    } else {
      aGf += gf;
      aGa += ga;
      aN++;
    }
    formChars.push(gf > ga ? 'W' : gf < ga ? 'L' : 'D');
  }

  if (played < 2) return null;
  const avgGf = tGf / played;
  const avgGa = tGa / played;

  return {
    homeScoredAvg: hN > 0 ? hGf / hN : avgGf,
    homeConcededAvg: hN > 0 ? hGa / hN : avgGa,
    awayScoredAvg: aN > 0 ? aGf / aN : avgGf,
    awayConcededAvg: aN > 0 ? aGa / aN : avgGa,
    totalPlayed: played,
    form: formChars.reverse().join('').slice(-5),
  };
}

/**
 * Transparent baseline tempo prior used ONLY when standings, cross-comp cache,
 * and recent match form are all unavailable. Never invents fake sampleSizeMatches.
 */
export function getDefaultLeaguePrior(tier: CompetitionTier): {
  leagueAvgGoals: number;
  homeAvgGoalsScored: number;
  homeAvgGoalsConceded: number;
  awayAvgGoalsScored: number;
  awayAvgGoalsConceded: number;
} {
  if (tier === 1) {
    return { leagueAvgGoals: 2.82, homeAvgGoalsScored: 1.56, homeAvgGoalsConceded: 1.26, awayAvgGoalsScored: 1.28, awayAvgGoalsConceded: 1.54 };
  }
  if (tier === 2) {
    return { leagueAvgGoals: 2.74, homeAvgGoalsScored: 1.52, homeAvgGoalsConceded: 1.22, awayAvgGoalsScored: 1.24, awayAvgGoalsConceded: 1.50 };
  }
  if (tier === 3) {
    return { leagueAvgGoals: 2.68, homeAvgGoalsScored: 1.48, homeAvgGoalsConceded: 1.20, awayAvgGoalsScored: 1.20, awayAvgGoalsConceded: 1.48 };
  }
  return { leagueAvgGoals: 2.62, homeAvgGoalsScored: 1.44, homeAvgGoalsConceded: 1.18, awayAvgGoalsScored: 1.18, awayAvgGoalsConceded: 1.44 };
}

export function formatStatsBasisLabel(basis?: StatsBasis): string {
  switch (basis) {
    case 'LEAGUE_STANDINGS':
      return 'League Standings';
    case 'CROSS_COMP_CACHE':
      return 'Cross-Competition Club Stats';
    case 'TEAM_STATS_API':
      return 'API Team Statistics';
    case 'RECENT_FORM':
      return 'Recent Match Form';
    case 'LEAGUE_PRIOR_WITH_NEWS':
      return 'Baseline Goal Tempo + Team News';
    default:
      return 'Pending Stats';
  }
}

/**
 * Balanced 1 & 2 Candidate Selector:
 * - Guarantees coverage across Kickoff Windows (Early / Midday / Prime / Late / Horizon)
 * - Ensures representation across active Competition Tiers (T1–T4)
 * - Fills remaining capacity strictly by highest composite confidence & edge
 */
export function selectBalancedShortlist(
  candidates: MatchPrediction[],
  options: {
    maxShortlist?: number;
    perWindowGuarantee?: number;
    perTierGuarantee?: number;
    softPerLeagueOnPass1?: number;
  } = {}
): MatchPrediction[] {
  const maxShortlist = options.maxShortlist ?? 36;
  const perWindowGuarantee = options.perWindowGuarantee ?? 4;
  const perTierGuarantee = options.perTierGuarantee ?? 4;
  const softPerLeagueOnPass1 = options.softPerLeagueOnPass1 ?? 3;

  const compositeScore = (c: MatchPrediction): number => {
    const tier = c.competitionTier ?? classifyCompetitionTier(c.competition).tier;
    const tierBonus = tier === 1 ? 0.08 : tier === 2 ? 0.05 : tier === 3 ? 0.04 : tier === 4 ? 0.01 : -0.04;
    const statsBonus =
      c.statsBasis === 'LEAGUE_STANDINGS'
        ? 0.06
        : c.statsBasis === 'CROSS_COMP_CACHE' || c.statsBasis === 'TEAM_STATS_API'
          ? 0.04
          : c.statsBasis === 'RECENT_FORM'
            ? 0.02
            : 0;
    const safeEdge = Number.isFinite(c.edgeValue) ? Math.max(-0.1, Math.min(0.28, c.edgeValue)) : 0;
    const safeFairEdge = Number.isFinite(c.fairEdgeValue ?? NaN)
      ? Math.max(-0.1, Math.min(0.25, c.fairEdgeValue as number))
      : 0;
    const liveOddsBonus = c.hasLiveBookmakerOdds ? 0.05 : -0.025;
    return (
      safeEdge * 0.45 +
      safeFairEdge * 0.2 +
      c.confidenceScore * 0.2 +
      c.selectedProbability * 0.15 +
      tierBonus +
      statsBonus +
      liveOddsBonus
    );
  };

  const ranked = [...candidates].sort((a, b) => compositeScore(b) - compositeScore(a));
  const selected: MatchPrediction[] = [];
  const selectedIds = new Set<string>();
  const selectedFixtures = new Set<string>();
  const leagueCounts = new Map<string, number>();

  const trySelect = (c: MatchPrediction, enforceLeagueCap: boolean): boolean => {
    const fxKey = c.fixtureId || `${c.homeTeam}__${c.awayTeam}__${c.matchDateUtc3}`;
    if (selected.length >= maxShortlist || selectedIds.has(c.id) || selectedFixtures.has(fxKey)) {
      return false;
    }
    const normLeague = c.competition.toLowerCase().trim();
    const lc = leagueCounts.get(normLeague) ?? 0;
    if (enforceLeagueCap && lc >= softPerLeagueOnPass1) return false;
    selected.push(c);
    selectedIds.add(c.id);
    selectedFixtures.add(fxKey);
    leagueCounts.set(normLeague, lc + 1);
    return true;
  };

  // Pass 1: Prioritize major leagues (Tier 1 -> Tier 2 -> Tier 3 -> Tier 4) inside active 14:00-23:59 UTC+3 windows
  const tierOrder: CompetitionTier[] = [1, 2, 3, 4];
  for (const tier of tierOrder) {
    let added = 0;
    for (const c of ranked) {
      if (added >= perTierGuarantee) break;
      const ct = c.competitionTier ?? classifyCompetitionTier(c.competition).tier;
      if (ct !== tier) continue;
      if (trySelect(c, true)) added++;
    }
  }

  // Pass 2: Guarantee coverage across active Kickoff Windows (14:00-23:59 UTC+3 first)
  const windowOrder: KickoffWindow[] = ['MIDDAY', 'PRIME', 'LATE', 'EARLY', 'HORIZON'];
  for (const win of windowOrder) {
    let added = 0;
    for (const c of ranked) {
      if (added >= perWindowGuarantee) break;
      const cw = c.kickoffWindow ?? 'PRIME';
      if (cw !== win) continue;
      if (trySelect(c, true)) added++;
    }
  }

  // Pass 3: Fill remaining slots strictly with highest-confidence candidates overall
  for (const c of ranked) {
    if (selected.length >= maxShortlist) break;
    trySelect(c, false);
  }

  return selected;
}

/**
 * Selects fixtures for the Player Markets pipeline (Cards, Score/Assist, 2+ SoT)
 * balancing shortlisted matches first, then active 13:00–23:59 UTC+3 window × tier diversity up to maxFixtures.
 */
export function selectBalancedPlayerFixtures(
  fixtures: FootballFixture[],
  shortlistedFixtureIds: Set<string>,
  nowMs: number,
  maxFixtures = 40
): FootballFixture[] {
  const upcoming = fixtures.filter((f) => {
    if (f.matchStatus !== 'SCHEDULED') return false;
    const koMs = f.kickoffEpochMs || Date.parse(f.kickoffIso) || 0;
    if (shortlistedFixtureIds.has(f.id)) {
      return koMs === 0 || koMs > nowMs - 15 * 60_000;
    }
    return koMs === 0 || koMs > nowMs + 5 * 60_000;
  });

  const shortlistedList = upcoming
    .filter((f) => shortlistedFixtureIds.has(f.id))
    .sort((a, b) => (a.kickoffEpochMs || 0) - (b.kickoffEpochMs || 0));

  const others = upcoming
    .filter((f) => !shortlistedFixtureIds.has(f.id))
    .sort((a, b) => {
      const koA = a.kickoffEpochMs || Date.parse(a.kickoffIso) || 0;
      const koB = b.kickoffEpochMs || Date.parse(b.kickoffIso) || 0;
      const imminentA = koA > 0 && koA - nowMs <= 2 * 3_600_000 ? 1 : 0;
      const imminentB = koB > 0 && koB - nowMs <= 2 * 3_600_000 ? 1 : 0;
      if (imminentB !== imminentA) return imminentB - imminentA;
      // Prefer fixtures with direct lineup/player sources (API-Football ID first, then Flashscore match page)
      const srcA = a.apiFootballFixtureId ? 2 : a.flashscoreMatchId ? 1 : 0;
      const srcB = b.apiFootballFixtureId ? 2 : b.flashscoreMatchId ? 1 : 0;
      if (srcB !== srcA) return srcB - srcA;
      const prioA = classifyCompetitionTier(a.competition).priorityScore;
      const prioB = classifyCompetitionTier(b.competition).priorityScore;
      if (prioB !== prioA) return prioB - prioA;
      return koA - koB;
    });

  const result: FootballFixture[] = [];
  const seen = new Set<string>();
  for (const fx of shortlistedList) {
    if (seen.has(fx.id)) continue;
    seen.add(fx.id);
    result.push(fx);
  }

  // Spread non-shortlisted slots major-first across active 14:00–23:59 UTC+3 kickoff windows
  const windows: KickoffWindow[] = ['MIDDAY', 'PRIME', 'LATE', 'EARLY', 'HORIZON'];
  for (const win of windows) {
    let winAdded = 0;
    for (const fx of others) {
      if (result.length >= maxFixtures || winAdded >= 4) break;
      if (seen.has(fx.id)) continue;
      if ((fx.kickoffWindow ?? 'PRIME') !== win) continue;
      seen.add(fx.id);
      result.push(fx);
      winAdded++;
    }
  }

  for (const fx of others) {
    if (result.length >= maxFixtures) break;
    if (seen.has(fx.id)) continue;
    seen.add(fx.id);
    result.push(fx);
  }

  return result;
}

/**
 * Expanded league-to-sport-key resolver for The Odds API v4 (covers 40+ domestic,
 * secondary, cup, and global competitions instead of just 16).
 */
export function expandLeagueToOddsSportKey(competitionName: string): string | null {
  const n = String(competitionName || '').toLowerCase();
  const mappings: Array<[RegExp, string]> = [
    [/uefa champions league|\bchampions league\b/, 'soccer_uefa_champs_league'],
    [/uefa europa league|\beuropa league\b/, 'soccer_uefa_europa_league'],
    [/conference league/, 'soccer_uefa_europa_conference_league'],
    [/copa libertadores|libertadores/, 'soccer_conmebol_copa_libertadores'],
    [/copa sudamericana|sudamericana/, 'soccer_conmebol_copa_sudamericana'],
    [/fa cup/, 'soccer_fa_cup'],
    [/efl cup|carabao cup|league cup/, 'soccer_england_efl_cup'],
    [/\bchampionship\b/, 'soccer_efl_champ'],
    [/league one/, 'soccer_england_league1'],
    [/league two/, 'soccer_england_league2'],
    [/premier league(?!\s+(egypt|russia|ukraine|scotland|wales|northern ireland|kenya|uganda))/, 'soccer_epl'],
    [/copa del rey/, 'soccer_spain_copa_del_rey'],
    [/segunda|laliga 2|la liga 2/, 'soccer_spain_segunda_division'],
    [/la liga|laliga|primera div.*spain/, 'soccer_spain_la_liga'],
    [/dfb pokal|german cup/, 'soccer_germany_dfb_pokal'],
    [/2\. bundesliga|bundesliga 2/, 'soccer_germany_bundesliga2'],
    [/austria.*bundesliga|bundesliga.*austria/, 'soccer_austria_bundesliga'],
    [/\bbundesliga\b/, 'soccer_germany_bundesliga'],
    [/coppa italia/, 'soccer_italy_coppa_italia'],
    [/serie b.*ital|\bserie b\b/, 'soccer_italy_serie_b'],
    [/serie a.*brazil|brasileir/, 'soccer_brazil_campeonato'],
    [/serie b.*brazil/, 'soccer_brazil_serie_b'],
    [/\bserie a\b/, 'soccer_italy_serie_a'],
    [/coupe de france/, 'soccer_france_coupe_de_france'],
    [/ligue 2/, 'soccer_france_ligue_two'],
    [/\bligue 1\b/, 'soccer_france_ligue_one'],
    [/eredivisie/, 'soccer_netherlands_eredivisie'],
    [/primeira liga|liga portugal/, 'soccer_portugal_primeira_liga'],
    [/jupiler|pro league.*belg|\bbelgium.*pro/, 'soccer_belgium_first_div'],
    [/scottish premiership|\bpremiership\b/, 'soccer_spl'],
    [/super lig|süper lig/, 'soccer_turkey_super_league'],
    [/greece.*super league|super league.*greece/, 'soccer_greece_super_league'],
    [/swiss super league|super league.*swiss/, 'soccer_switzerland_superleague'],
    [/eliteserien/, 'soccer_norway_eliteserien'],
    [/allsvenskan/, 'soccer_sweden_allsvenskan'],
    [/denmark.*superliga|\bsuperliga\b/, 'soccer_denmark_superliga'],
    [/ekstraklasa/, 'soccer_poland_ekstraklasa'],
    [/major league soccer|\bmls\b/, 'soccer_usa_mls'],
    [/liga mx/, 'soccer_mexico_ligamx'],
    [/argentina|liga profesional/, 'soccer_argentina_primera_division'],
    [/j1 league|j-league/, 'soccer_japan_j_league'],
    [/k league/, 'soccer_korea_kleague1'],
    [/a-league/, 'soccer_australia_aleague'],
    [/saudi.*pro/, 'soccer_saudi_arabia_pro_league'],
    [/world cup/, 'soccer_fifa_world_cup'],
    [/european championship|\beuro\b/, 'soccer_uefa_european_championship'],
    [/nations league/, 'soccer_uefa_nations_league'],
  ];

  for (const [rx, sk] of mappings) {
    if (rx.test(n)) return sk;
  }
  return null;
}

/**
 * Computes the dynamic union of flagship competitions + every competition actively
 * present in today's verified picks (so minor leagues & cups are always filterable).
 */
export function buildActiveCompetitionCatalog(
  baseFlagships: string[],
  fixtures: FootballFixture[],
  predictions: MatchPrediction[],
  cardPredictions: PlayerCardPrediction[] = [],
  attackerPredictions: PlayerAttackerPrediction[] = []
): string[] {
  const result: string[] = [];
  const seenNorm = new Set<string>();

  const addEntry = (raw: string) => {
    const clean = String(raw || '').trim();
    if (!clean) return;
    const baseName = clean.replace(/\s*\([A-Z0-9]+\)\s*$/, '').trim();
    const norm = normalizeTeamName(baseName) || baseName.toLowerCase();
    if (!norm || seenNorm.has(norm)) return;
    seenNorm.add(norm);
    result.push(clean);
  };

  for (const flagship of baseFlagships) {
    addEntry(flagship);
  }

  // Count active competitions across verified picks first, then scheduled fixtures
  const compWeight = new Map<string, { raw: string; weight: number }>();
  const bump = (comp: string, weight: number) => {
    const clean = String(comp || '').trim();
    if (!clean) return;
    const norm = normalizeTeamName(clean) || clean.toLowerCase();
    const existing = compWeight.get(norm);
    if (existing) existing.weight += weight;
    else compWeight.set(norm, { raw: clean, weight });
  };

  for (const p of predictions) {
    if (p.verificationStatus === 'VERIFIED') bump(p.competition, 10);
  }
  for (const c of cardPredictions) {
    if (c.verificationStatus === 'VERIFIED') bump(c.competition, 4);
  }
  for (const a of attackerPredictions) {
    if (a.verificationStatus === 'VERIFIED') bump(a.competition, 4);
  }
  for (const f of fixtures) {
    if (f.matchStatus === 'SCHEDULED') bump(f.competition, 1);
  }

  const dynamicSorted = Array.from(compWeight.values())
    .sort((a, b) => {
      if (b.weight !== a.weight) return b.weight - a.weight;
      return (
        classifyCompetitionTier(b.raw).priorityScore -
          classifyCompetitionTier(a.raw).priorityScore || a.raw.localeCompare(b.raw)
      );
    })
    .map((x) => x.raw);

  for (const dyn of dynamicSorted) {
    addEntry(dyn);
  }

  return result;
}

export function buildCoordinatorSlateSummary(input: {
  runId: string;
  runIso: string;
  todayUtc3: string;
  totalFetched: number;
  flashscoreCount?: number;
  fotmobMatchedCount?: number;
  standingsTablesLoaded?: number;
  h2hEnrichedCount?: number;
  lineupsEnrichedCount?: number;
  over25ThresholdActive?: number;
  bttsThresholdActive?: number;
  scheduledCount: number;
  scoredCount: number;
  shortlistedCount: number;
  verifiedGoals: number;
  verifiedCards: number;
  verifiedAttackers: number;
  verifiedShots: number;
  fixtures: FootballFixture[];
  activeCompetitionsCount: number;
  funnelDropoffs?: CoordinatorFunnelDropoffs;
  quotaLedger: ApiFootballQuotaLedger;
  apiFootballRemaining: number;
}): CoordinatorSlateSummary {
  const byTier: Record<string, number> = { T1: 0, T2: 0, T3: 0, T4: 0, T5: 0 };
  const byWindow: Record<string, number> = {
    EARLY: 0,
    MIDDAY: 0,
    PRIME: 0,
    LATE: 0,
    HORIZON: 0,
  };
  const byStatsBasis: Record<string, number> = {
    LEAGUE_STANDINGS: 0,
    CROSS_COMP_CACHE: 0,
    TEAM_STATS_API: 0,
    RECENT_FORM: 0,
    LEAGUE_PRIOR_WITH_NEWS: 0,
    NONE: 0,
  };

  for (const fx of input.fixtures) {
    if (fx.matchStatus !== 'SCHEDULED') continue;
    const t = fx.competitionTier ?? classifyCompetitionTier(fx.competition).tier;
    byTier[`T${t}`] = (byTier[`T${t}`] ?? 0) + 1;
    const w = fx.kickoffWindow ?? classifyKickoffWindow(fx.kickoffIso, input.todayUtc3);
    byWindow[w] = (byWindow[w] ?? 0) + 1;
    const b = fx.statsBasis ?? (fx.sampleSizeMatches >= 3 ? 'LEAGUE_STANDINGS' : 'NONE');
    byStatsBasis[b] = (byStatsBasis[b] ?? 0) + 1;
  }

  return {
    runId: input.runId,
    runIso: input.runIso,
    todayUtc3: input.todayUtc3,
    totalFetched: input.totalFetched,
    flashscoreCount: input.flashscoreCount ?? 0,
    fotmobMatchedCount: input.fotmobMatchedCount ?? 0,
    standingsTablesLoaded: input.standingsTablesLoaded ?? 0,
    h2hEnrichedCount: input.h2hEnrichedCount ?? 0,
    lineupsEnrichedCount: input.lineupsEnrichedCount ?? 0,
    over25ThresholdActive: input.over25ThresholdActive,
    bttsThresholdActive: input.bttsThresholdActive,
    scheduledCount: input.scheduledCount,
    scoredCount: input.scoredCount,
    shortlistedCount: input.shortlistedCount,
    activeCompetitionsCount: input.activeCompetitionsCount,
    verifiedGoals: input.verifiedGoals,
    verifiedCards: input.verifiedCards,
    verifiedAttackers: input.verifiedAttackers,
    verifiedShots: input.verifiedShots,
    byTier,
    byWindow,
    byStatsBasis,
    funnelDropoffs: input.funnelDropoffs,
    quotaStandingsSpent: input.quotaLedger.standingsSpent,
    quotaFormSpent: input.quotaLedger.formSpent,
    quotaCrestSpent: input.quotaLedger.crestSpent,
    apiFootballRemaining: input.apiFootballRemaining,
  };
}
