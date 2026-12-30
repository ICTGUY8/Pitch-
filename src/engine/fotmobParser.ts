import type { FotMobBreakerStatus, FotMobHealthSummary } from '../types/pitch';

export interface FotMobChallengeCheck {
  blocked: boolean;
  isChallenge: boolean;
  reason: string | null;
}

export interface FotMobParsedMatchSummary {
  matchId: string;
  homeTeam: string;
  awayTeam: string;
  homeTeamId: number | null;
  awayTeamId: number | null;
  utcTime: string | null;
  finished: boolean;
  started: boolean;
  cancelled: boolean;
  homeGoals: number | null;
  awayGoals: number | null;
  scoreStr: string | null;
  pageUrl: string | null;
}

export interface FotMobStandingRow {
  teamName: string;
  shortName: string;
  teamId: number | null;
  played: number;
  scored: number;
  conceded: number;
  pts: number;
}

export interface FotMobLeaderEntry {
  playerId: number | null;
  playerName: string;
  teamName: string;
  teamId: number | null;
  value: number;
  statName: string;
  category: string;
}

export interface FotMobLeagueSsrParsed {
  leagueId: number | null;
  leagueName: string;
  country: string;
  seasonId: string | null;
  selectedSeason: string | null;
  matches: FotMobParsedMatchSummary[];
  standings: FotMobStandingRow[];
  leagueAvgGoals: number | null;
  playerLeaders: FotMobLeaderEntry[];
}

export interface FotMobRefereeInfo {
  name: string;
  matches: number | null;
  yellowCardsPerMatch: number | null;
  redCardsTotal: number | null;
  foulsPerMatch: number | null;
}

export interface FotMobTeamMatchStats {
  homeXg: number | null;
  awayXg: number | null;
  homeShots: number | null;
  awayShots: number | null;
  homeShotsOnTarget: number | null;
  awayShotsOnTarget: number | null;
  homePossession: number | null;
  awayPossession: number | null;
  homeBigChances: number | null;
  awayBigChances: number | null;
  homeYellowCards: number | null;
  awayYellowCards: number | null;
  homeRedCards: number | null;
  awayRedCards: number | null;
  homeFouls: number | null;
  awayFouls: number | null;
}

export interface FotMobMatchEvent {
  type: 'GOAL' | 'YELLOW' | 'SECOND_YELLOW' | 'RED' | 'OTHER';
  minute: number | null;
  playerName: string;
  playerId: number | null;
  isHome: boolean;
  assistName: string | null;
  assistPlayerId: number | null;
  ownGoal: boolean;
}

export interface FotMobLineupPlayer {
  id: number | null;
  name: string;
  positionId: number | null;
  usualPlayingPositionId?: number | null;
  verticalLayout?: number | null;
  horizontalLayout?: number | null;
  shirtNumber?: number | null;
  tacticalSlot?: string | null;
  rating: number | null;
}

export interface FotMobPlayerMatchRow {
  playerId: number | null;
  name: string;
  teamId: number | null;
  teamName: string;
  isHome: boolean;
  isGoalkeeper: boolean;
  minutes: number | null;
  rating: number | null;
  goals: number;
  assists: number;
  xg: number | null;
  xa: number | null;
  shotsTotal: number;
  shotsOnTarget: number;
  foulsCommitted: number | null;
  tacklesSucceeded?: number | null;
  duelsWon?: number | null;
  duelsLost?: number | null;
  interceptions?: number | null;
  yellowCards: number;
  redCards: number;
}

export interface FotMobMatchSsrParsed {
  matchId: string;
  homeTeam: string;
  awayTeam: string;
  homeTeamId: number | null;
  awayTeamId: number | null;
  homeFormation?: string | null;
  awayFormation?: string | null;
  finished: boolean;
  started: boolean;
  homeGoals: number | null;
  awayGoals: number | null;
  scoreStr: string | null;
  referee: FotMobRefereeInfo | null;
  teamStats: FotMobTeamMatchStats | null;
  events: FotMobMatchEvent[];
  homeStarters: FotMobLineupPlayer[];
  awayStarters: FotMobLineupPlayer[];
  homeUnavailable: string[];
  awayUnavailable: string[];
  playerRows: FotMobPlayerMatchRow[];
  h2hRecentCount: number;
  h2hSummary: string | null;
  hasShotmap: boolean;
}

export interface FotMobLeagueSeed {
  id: number;
  slug: string;
  countryAliases: string[];
  nameAliases: string[];
  priority: number;
}

/**
 * Verified FotMob public SSR league IDs.
 * Country matching prevents collisions like "EGYPT: Premier League" vs English Premier League (47).
 */
export const FOTMOB_LEAGUE_CATALOG: FotMobLeagueSeed[] = [
  { id: 47, slug: 'premier-league', countryAliases: ['england', 'eng', 'uk'], nameAliases: ['premier league'], priority: 1 },
  { id: 87, slug: 'laliga', countryAliases: ['spain', 'esp'], nameAliases: ['laliga', 'la liga', 'primera division'], priority: 1 },
  { id: 54, slug: 'bundesliga', countryAliases: ['germany', 'ger'], nameAliases: ['bundesliga'], priority: 1 },
  { id: 55, slug: 'serie-a', countryAliases: ['italy', 'ita'], nameAliases: ['serie a'], priority: 1 },
  { id: 53, slug: 'ligue-1', countryAliases: ['france', 'fra'], nameAliases: ['ligue 1'], priority: 1 },
  { id: 42, slug: 'champions-league', countryAliases: ['europe', 'uefa', 'world', 'int'], nameAliases: ['champions league'], priority: 1 },
  { id: 73, slug: 'europa-league', countryAliases: ['europe', 'uefa', 'world', 'int'], nameAliases: ['europa league'], priority: 1 },
  { id: 77, slug: 'world-cup', countryAliases: ['world', 'fifa', 'int', 'international'], nameAliases: ['world cup', 'fifa world cup'], priority: 1 },
  { id: 10216, slug: 'conference-league', countryAliases: ['europe', 'uefa', 'world', 'int'], nameAliases: ['conference league'], priority: 2 },
  { id: 48, slug: 'championship', countryAliases: ['england', 'eng'], nameAliases: ['championship'], priority: 2 },
  { id: 57, slug: 'eredivisie', countryAliases: ['netherlands', 'ned', 'holland'], nameAliases: ['eredivisie'], priority: 2 },
  { id: 61, slug: 'liga-portugal', countryAliases: ['portugal', 'por'], nameAliases: ['liga portugal', 'primeira liga'], priority: 2 },
  { id: 71, slug: 'super-lig', countryAliases: ['turkey', 'tur'], nameAliases: ['super lig', 'süper lig'], priority: 2 },
  { id: 40, slug: 'belgian-pro-league', countryAliases: ['belgium', 'bel'], nameAliases: ['pro league', 'first division a', 'jupiler'], priority: 2 },
  { id: 64, slug: 'premiership', countryAliases: ['scotland', 'sco'], nameAliases: ['premiership'], priority: 2 },
  { id: 132, slug: 'fa-cup', countryAliases: ['england', 'eng'], nameAliases: ['fa cup'], priority: 2 },
  { id: 133, slug: 'efl-cup', countryAliases: ['england', 'eng'], nameAliases: ['efl cup', 'carabao cup'], priority: 2 },
  { id: 138, slug: 'copa-del-rey', countryAliases: ['spain', 'esp'], nameAliases: ['copa del rey'], priority: 2 },
  { id: 141, slug: 'coppa-italia', countryAliases: ['italy', 'ita'], nameAliases: ['coppa italia'], priority: 2 },
  { id: 209, slug: 'dfb-pokal', countryAliases: ['germany', 'ger'], nameAliases: ['dfb pokal', 'dfb-pokal'], priority: 2 },
  { id: 134, slug: 'coupe-de-france', countryAliases: ['france', 'fra'], nameAliases: ['coupe de france'], priority: 2 },
  { id: 146, slug: '2-bundesliga', countryAliases: ['germany', 'ger'], nameAliases: ['2. bundesliga', '2 bundesliga'], priority: 3 },
  { id: 86, slug: 'serie-b', countryAliases: ['italy', 'ita'], nameAliases: ['serie b'], priority: 3 },
  { id: 140, slug: 'laliga2', countryAliases: ['spain', 'esp'], nameAliases: ['laliga2', 'la liga 2', 'segunda division'], priority: 3 },
  { id: 110, slug: 'ligue-2', countryAliases: ['france', 'fra'], nameAliases: ['ligue 2'], priority: 3 },
  { id: 536, slug: 'saudi-pro-league', countryAliases: ['saudi arabia', 'ksa'], nameAliases: ['saudi pro league', 'professional league'], priority: 3 },
  { id: 130, slug: 'mls', countryAliases: ['usa', 'united states'], nameAliases: ['mls', 'major league soccer'], priority: 3 },
  { id: 268, slug: 'brasileirao', countryAliases: ['brazil', 'bra'], nameAliases: ['serie a', 'brasileirao'], priority: 3 },
  { id: 135, slug: 'super-league', countryAliases: ['greece', 'gre'], nameAliases: ['super league'], priority: 3 },
  { id: 69, slug: 'super-league', countryAliases: ['switzerland', 'sui'], nameAliases: ['super league'], priority: 3 },
  { id: 38, slug: 'austrian-bundesliga', countryAliases: ['austria', 'aut'], nameAliases: ['bundesliga'], priority: 3 },
  { id: 46, slug: 'superliga', countryAliases: ['denmark', 'den'], nameAliases: ['superliga'], priority: 3 },
];

/**
 * Maps FotMob lineup `positionId` codes into concrete tactical roles:
 *   10-19 = Goalkeeper
 *   30-39 = Defender (CB/RB/LB/RWB/LWB)
 *   50-79 = Midfielder (DM/CM/WM/WB)
 *   80-89 = Attacking Midfielder (AM/Winger)
 *   90+   = Forward (ST/CF)
 */
export function mapFotMobPositionId(positionId: number | null | undefined): string {
  if (typeof positionId !== 'number' || !Number.isFinite(positionId) || positionId <= 0) {
    return 'Starter';
  }
  if (positionId < 20) return 'Goalkeeper';
  if (positionId < 45) return 'Defender';
  if (positionId < 80) return 'Midfielder';
  if (positionId < 95) return 'Attacking Midfielder';
  return 'Forward';
}

function normalizeCoordNumber(val: unknown): number | null {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (val && typeof val === 'object') {
    const obj = val as Record<string, unknown>;
    for (const k of ['x', 'y', 'value', 'position', 'left', 'top']) {
      if (typeof obj[k] === 'number' && Number.isFinite(obj[k])) return obj[k] as number;
    }
  }
  return toFiniteNum(val);
}

/**
 * Resolves exact sided tactical slots (GK, LB, LWB, LCB, RCB, RB, RWB, CDM, LCM, RCM, CAM, LW, RW, ST)
 * from FotMob starting XI formation string + verticalLayout / horizontalLayout coordinates + positionId.
 * Falls back safely to mapFotMobPositionId when coordinates/formation are missing.
 */
export function resolveFotMobLineupTacticalSlots(
  starters: FotMobLineupPlayer[],
  formation?: string | null
): FotMobLineupPlayer[] {
  if (!Array.isArray(starters) || starters.length === 0) return starters;

  // Group outfield players into tactical lines by formation counts (e.g. "4-2-3-1" -> [4, 2, 3, 1])
  const parsedLines = String(formation || '')
    .split(/[-–\s]+/)
    .map((part) => Number(part.trim()))
    .filter((n) => Number.isFinite(n) && n >= 1 && n <= 6);
  const formationSum = parsedLines.reduce((acc, n) => acc + n, 0);

  const nonGk = starters.filter((p) => {
    if (p.positionId != null && p.positionId < 20) return false;
    return true;
  });

  // Sort outfield players either using verticalLayout (ascending back -> front) or original lineup order
  const hasVerticalCoords = nonGk.every((p) => typeof p.verticalLayout === 'number' && Number.isFinite(p.verticalLayout));
  const hasHorizontalCoords = nonGk.every((p) => typeof p.horizontalLayout === 'number' && Number.isFinite(p.horizontalLayout));

  const assigned = new Map<string, string>();
  const keyOf = (p: FotMobLineupPlayer, idx: number) => `${p.id ?? p.name}_${idx}`;

  if (parsedLines.length >= 2 && formationSum === nonGk.length) {
    // Build ordered lines back-to-front
    const orderedOutfield = hasVerticalCoords
      ? [...nonGk].sort((a, b) => (a.verticalLayout ?? 0) - (b.verticalLayout ?? 0))
      : [...nonGk];

    let cursor = 0;
    const lineCount = parsedLines.length;
    parsedLines.forEach((size, lineIdx) => {
      const slice = orderedOutfield.slice(cursor, cursor + size);
      cursor += size;
      // Sort across pitch width left -> right
      const across = hasHorizontalCoords
        ? [...slice].sort((a, b) => (a.horizontalLayout ?? 0) - (b.horizontalLayout ?? 0))
        : slice;

      const isBackLine = lineIdx === 0;
      const isFrontLine = lineIdx === lineCount - 1;
      const isAttackingMidLine = lineCount >= 4 && lineIdx === lineCount - 2;
      const isHoldingLine = lineCount >= 4 && lineIdx === 1;

      across.forEach((player, posIdx) => {
        let slot: string | null = null;
        if (isBackLine) {
          if (size === 4) slot = ['LB', 'LCB', 'RCB', 'RB'][posIdx] ?? 'Defender';
          else if (size === 5) slot = ['LWB', 'LCB', 'CB', 'RCB', 'RWB'][posIdx] ?? 'Defender';
          else if (size === 3) slot = ['LCB', 'CB', 'RCB'][posIdx] ?? 'Defender';
          else if (size === 2) slot = ['LCB', 'RCB'][posIdx] ?? 'Defender';
        } else if (isFrontLine) {
          if (size === 3) slot = ['LW', 'ST', 'RW'][posIdx] ?? 'Forward';
          else if (size === 2) slot = ['ST', 'ST'][posIdx] ?? 'Forward';
          else slot = 'ST';
        } else if (isAttackingMidLine) {
          if (size === 3) slot = ['LW', 'CAM', 'RW'][posIdx] ?? 'Attacking Midfielder';
          else if (size === 2) slot = ['CAM', 'CAM'][posIdx] ?? 'Attacking Midfielder';
          else slot = 'CAM';
        } else if (isHoldingLine) {
          if (size === 2) slot = ['CDM', 'CDM'][posIdx] ?? 'CDM';
          else if (size === 1) slot = 'CDM';
          else if (size === 3) slot = ['LCM', 'CDM', 'RCM'][posIdx] ?? 'Midfielder';
          else if (size === 4) slot = ['LWB', 'LCM', 'RCM', 'RWB'][posIdx] ?? 'Midfielder';
        } else {
          // Standard midfield line (e.g., 4-3-3 middle 3, 4-4-2 middle 4, 3-5-2 middle 5)
          if (size === 3) slot = ['LCM', 'CDM', 'RCM'][posIdx] ?? 'Midfielder';
          else if (size === 2) slot = ['LCM', 'RCM'][posIdx] ?? 'Midfielder';
          else if (size === 4) slot = ['LM', 'LCM', 'RCM', 'RM'][posIdx] ?? 'Midfielder';
          else if (size === 5) slot = ['LWB', 'LCM', 'CDM', 'RCM', 'RWB'][posIdx] ?? 'Midfielder';
          else if (size === 1) slot = 'CDM';
        }
        if (slot) {
          assigned.set(`${player.id ?? ''}|${player.name}`, slot);
        }
      });
    });
  }

  return starters.map((p, idx) => {
    const exact = assigned.get(`${p.id ?? ''}|${p.name}`);
    if (p.positionId != null && p.positionId < 20) {
      return { ...p, tacticalSlot: 'GK' };
    }
    if (exact) {
      return { ...p, tacticalSlot: exact };
    }
    // Check explicit broad slot fallback if positionId exists
    void keyOf(p, idx);
    const fallback = mapFotMobPositionId(p.positionId ?? p.usualPlayingPositionId);
    return { ...p, tacticalSlot: fallback === 'Attacking Midfielder' ? 'CAM' : fallback };
  });
}

/**
 * Best-effort parser for FotMob `/api/data/heatmap/match/{matchId}/heatmaps` payloads.
 * Maps normalized touch coordinates (x: 0..100 or 0..1 back->front, y: 0..100 or 0..1 left->right)
 * into a concise human-readable tactical zone label per playerId.
 */
export function parseFotMobMatchHeatmaps(payload: unknown): Map<number, string> {
  const result = new Map<number, string>();
  if (!payload || typeof payload !== 'object') return result;

  const visitEntries = (node: unknown) => {
    if (!node) return;
    if (Array.isArray(node)) {
      for (const item of node) {
        if (!item || typeof item !== 'object') continue;
        const rec = item as Record<string, unknown>;
        const pid = toFiniteNum(rec.playerId ?? rec.id);
        const rawPoints = rec.points ?? rec.touches ?? rec.heatMap ?? rec.heatmap ?? rec.coords;
        if (pid !== null && Array.isArray(rawPoints) && rawPoints.length >= 3) {
          let sumX = 0;
          let sumY = 0;
          let count = 0;
          let maxCoord = 1;
          for (const pt of rawPoints) {
            if (!pt || typeof pt !== 'object') continue;
            const p = pt as Record<string, unknown>;
            const x = toFiniteNum(p.x ?? p.left);
            const y = toFiniteNum(p.y ?? p.top);
            if (x === null || y === null) continue;
            if (Math.abs(x) > maxCoord) maxCoord = Math.abs(x);
            if (Math.abs(y) > maxCoord) maxCoord = Math.abs(y);
            sumX += x;
            sumY += y;
            count++;
          }
          if (count >= 3) {
            const normScale = maxCoord <= 1.2 ? 1 : maxCoord <= 105 ? 100 : 120;
            const avgX = sumX / count / normScale;
            const avgY = sumY / count / normScale;
            const lateral = avgY < 0.34 ? 'Left flank' : avgY > 0.66 ? 'Right flank' : 'Central';
            const depth =
              avgX < 0.35
                ? 'defensive third'
                : avgX > 0.66
                  ? 'final third'
                  : 'midfield zone';
            const label =
              lateral === 'Central'
                ? `Central ${depth}`
                : `${lateral} (${depth})`;
            result.set(pid, label);
          }
        }
      }
      return;
    }
    for (const val of Object.values(node as Record<string, unknown>)) {
      if (val && typeof val === 'object') visitEntries(val);
    }
  };

  visitEntries(payload);
  return result;
}

export function resolveFotMobLeagueEntry(competitionName: string): FotMobLeagueSeed | null {
  const raw = String(competitionName || '').trim();
  if (!raw) return null;

  // Detect explicit country prefix (e.g. "EGYPT: Premier League" or "England - Premier League")
  let countryPart = '';
  let leaguePart = raw;
  const colonIdx = raw.indexOf(':');
  const dashIdx = raw.indexOf(' - ');
  if (colonIdx > 0 && colonIdx < 24) {
    countryPart = raw.slice(0, colonIdx).trim().toLowerCase();
    leaguePart = raw.slice(colonIdx + 1).trim();
  } else if (dashIdx > 0 && dashIdx < 24) {
    countryPart = raw.slice(0, dashIdx).trim().toLowerCase();
    leaguePart = raw.slice(dashIdx + 3).trim();
  }

  const normLeague = leaguePart
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  // Exclude women/youth/reserve divisions from mapping to senior men's leagues
  if (/\b(women|woman|wsl|u17|u18|u19|u20|u21|u23|youth|reserve|reserves|ii|b team|amateur)\b/i.test(raw)) {
    return null;
  }

  // Pass 1: Exact normalized name match (respecting country prefix when present)
  for (const entry of FOTMOB_LEAGUE_CATALOG) {
    const exactMatch = entry.nameAliases.some((alias) => normLeague === alias);
    if (!exactMatch) continue;
    if (countryPart) {
      if (entry.countryAliases.some((ca) => countryPart === ca || countryPart.includes(ca))) {
        return entry;
      }
      continue;
    }
    const unambiguous =
      entry.id === 47 ||
      entry.id === 87 ||
      entry.id === 53 ||
      entry.id === 54 ||
      entry.id === 55 ||
      entry.id === 42 ||
      entry.id === 73 ||
      entry.id === 77 ||
      entry.id === 10216 ||
      entry.id === 57 ||
      entry.id === 61 ||
      entry.id === 132 ||
      entry.id === 133 ||
      entry.id === 138 ||
      entry.id === 141 ||
      entry.id === 209 ||
      entry.id === 134 ||
      entry.id === 146 ||
      entry.id === 86 ||
      entry.id === 140 ||
      entry.id === 110 ||
      entry.id === 536 ||
      entry.id === 130;
    if (unambiguous) return entry;
  }

  // Pass 2: Prefix match for stage/group suffixes (e.g. "Champions League - League Phase")
  // Never allow second-division or reserve suffixes (e.g. "Liga Portugal 2", "Premier League 2") to match tier-1 entries.
  const hasLowerDivSuffix = /\b(2|ii|3|iii|b|c|reserves|sub-23|u23|u21|cup)\b$/i.test(normLeague);
  for (const entry of FOTMOB_LEAGUE_CATALOG) {
    const prefixMatch = entry.nameAliases.some((alias) => {
      if (!(normLeague.startsWith(alias + ' ') || (alias.length >= 12 && normLeague.includes(alias)))) {
        return false;
      }
      if (hasLowerDivSuffix && !/\b(2|ii|3|iii|b|cup)\b/i.test(alias)) {
        return false;
      }
      return true;
    });
    if (!prefixMatch) continue;
    if (countryPart) {
      if (entry.countryAliases.some((ca) => countryPart === ca || countryPart.includes(ca))) {
        return entry;
      }
      continue;
    }
    if (entry.id === 42 || entry.id === 73 || entry.id === 10216 || entry.id === 536) {
      return entry;
    }
  }
  return null;
}

/**
 * False-positive-free detection for FotMob anti-bot / rate-limit / challenge responses.
 * Strips `<script id="__NEXT_DATA__">` before checking wording so localized UI strings
 * (like `turnstile_checking_title`) inside normal HTTP 200 SSR pages never falsely trip the breaker.
 */
export function detectFotMobChallenge(
  httpStatus: number,
  body: string,
  contentType = ''
): FotMobChallengeCheck {
  if (httpStatus === 403 || httpStatus === 429 || httpStatus === 503) {
    const low = String(body || '').toLowerCase();
    if (low.includes('turnstile_silent') || low.includes('turnstile')) {
      return { blocked: true, isChallenge: true, reason: `HTTP_${httpStatus}_TURNSTILE` };
    }
    if (httpStatus === 429) {
      return { blocked: true, isChallenge: true, reason: 'HTTP_429_RATE_LIMIT' };
    }
    return { blocked: true, isChallenge: true, reason: `HTTP_${httpStatus}_BLOCKED` };
  }

  if (httpStatus < 200 || httpStatus >= 300) {
    return { blocked: true, isChallenge: false, reason: `HTTP_${httpStatus}` };
  }

  const raw = String(body || '');
  const lowRaw = raw.toLowerCase();

  // Direct JSON challenge payload
  if (contentType.toLowerCase().includes('json') && lowRaw.includes('turnstile_silent')) {
    return { blocked: true, isChallenge: true, reason: 'JSON_TURNSTILE_SILENT' };
  }

  // Strip embedded Next.js SSR JSON before scanning visible HTML for interstitial wording
  const withoutNextData = raw.replace(
    /<script[^>]*id="__NEXT_DATA__"[^>]*>[\s\S]*?<\/script>/gi,
    ''
  );
  const lowVisible = withoutNextData.toLowerCase();

  if (
    /<title[^>]*>\s*just a moment\b/i.test(withoutNextData) ||
    lowVisible.includes('attention required! | cloudflare') ||
    lowVisible.includes('/cdn-cgi/challenge-platform') ||
    lowVisible.includes('class="cf-turnstile"') ||
    lowVisible.includes("id='cf-turnstile'") ||
    lowVisible.includes('verify you are human')
  ) {
    return { blocked: true, isChallenge: true, reason: 'HTML_CHALLENGE_INTERSTITIAL' };
  }

  // Verify HTML SSR pages actually carry __NEXT_DATA__
  if (contentType.toLowerCase().includes('html') || /^\s*<!doctype html/i.test(raw)) {
    if (!/<script[^>]*id="__NEXT_DATA__"[^>]*>/i.test(raw)) {
      return { blocked: true, isChallenge: false, reason: 'MISSING_NEXT_DATA' };
    }
  }

  return { blocked: false, isChallenge: false, reason: null };
}

export class FotMobCircuitBreaker {
  enabled = true;
  private status: FotMobBreakerStatus = 'ACTIVE';
  private consecutiveFailures = 0;
  private lastFailureCode: string | null = null;
  private cooldownUntilMs: number | null = null;
  private lastSuccessIso: string | null = null;
  private dateUtc3 = '';
  leaguePagesLoaded = 0;
  matchPagesLoaded = 0;
  challengesSkipped = 0;
  tavilyFallbacks = 0;
  flashscoreFallbacks = 0;
  apiFootballFallbacks = 0;

  constructor(private readonly cooldownMs = 30 * 60_000) {}

  syncDate(todayUtc3: string) {
    if (this.dateUtc3 && this.dateUtc3 !== todayUtc3) {
      this.leaguePagesLoaded = 0;
      this.matchPagesLoaded = 0;
      this.challengesSkipped = 0;
      this.tavilyFallbacks = 0;
      this.flashscoreFallbacks = 0;
      this.apiFootballFallbacks = 0;
    }
    this.dateUtc3 = todayUtc3;
  }

  canAttempt(nowMs = Date.now()): boolean {
    if (!this.enabled) {
      this.status = 'PAUSED';
      return false;
    }
    if (this.cooldownUntilMs !== null) {
      if (nowMs < this.cooldownUntilMs) return false;
      // Cooldown expired — allow a single cautious probe
      this.cooldownUntilMs = null;
      this.status = 'ACTIVE';
      this.consecutiveFailures = 0;
    }
    if (this.status === 'PAUSED') this.status = 'ACTIVE';
    return true;
  }

  recordSuccess(kind: 'league' | 'match', nowMs = Date.now()) {
    this.consecutiveFailures = 0;
    this.cooldownUntilMs = null;
    this.status = this.enabled ? 'ACTIVE' : 'PAUSED';
    this.lastSuccessIso = new Date(nowMs).toISOString();
    if (kind === 'league') this.leaguePagesLoaded++;
    else this.matchPagesLoaded++;
  }

  recordChallenge(reason: string, nowMs = Date.now()) {
    this.consecutiveFailures++;
    this.lastFailureCode = reason;
    this.challengesSkipped++;
    this.status = 'CHALLENGE_SKIPPED';
    this.cooldownUntilMs = nowMs + this.cooldownMs;
  }

  recordSoftError(reason: string, nowMs = Date.now()) {
    this.consecutiveFailures++;
    this.lastFailureCode = reason;
    if (this.consecutiveFailures >= 3) {
      this.status = 'COOLDOWN';
      this.cooldownUntilMs = nowMs + Math.round(this.cooldownMs / 2);
    }
  }

  recordFallback(layer: 'tavily' | 'flashscore' | 'api_football') {
    if (layer === 'tavily') this.tavilyFallbacks++;
    else if (layer === 'flashscore') this.flashscoreFallbacks++;
    else this.apiFootballFallbacks++;
  }

  setPaused(paused: boolean) {
    this.enabled = !paused;
    this.status = paused
      ? 'PAUSED'
      : this.cooldownUntilMs !== null && Date.now() < this.cooldownUntilMs
        ? this.status
        : 'ACTIVE';
  }

  reset() {
    this.consecutiveFailures = 0;
    this.lastFailureCode = null;
    this.cooldownUntilMs = null;
    this.status = this.enabled ? 'ACTIVE' : 'PAUSED';
  }

  toSummary(nowMs = Date.now()): FotMobHealthSummary {
    const activeCooldownMs =
      this.cooldownUntilMs !== null && nowMs < this.cooldownUntilMs
        ? this.cooldownUntilMs - nowMs
        : 0;
    let effectiveStatus: FotMobBreakerStatus = this.status;
    if (!this.enabled) effectiveStatus = 'PAUSED';
    else if (activeCooldownMs === 0 && (effectiveStatus === 'COOLDOWN' || effectiveStatus === 'CHALLENGE_SKIPPED')) {
      effectiveStatus = 'ACTIVE';
    }
    return {
      enabled: this.enabled,
      status: effectiveStatus,
      consecutiveFailures: this.consecutiveFailures,
      lastFailureCode: this.lastFailureCode,
      cooldownUntilIso: activeCooldownMs > 0 && this.cooldownUntilMs ? new Date(this.cooldownUntilMs).toISOString() : null,
      cooldownRemainingMinutes: activeCooldownMs > 0 ? Math.ceil(activeCooldownMs / 60_000) : 0,
      lastSuccessIso: this.lastSuccessIso,
      leaguePagesLoaded: this.leaguePagesLoaded,
      matchPagesLoaded: this.matchPagesLoaded,
      challengesSkipped: this.challengesSkipped,
      tavilyFallbacks: this.tavilyFallbacks,
      flashscoreFallbacks: this.flashscoreFallbacks,
      apiFootballFallbacks: this.apiFootballFallbacks,
      dateUtc3: this.dateUtc3,
    };
  }
}

function extractNextDataPageProps(html: string): any | null {
  const m = String(html || '').match(/<script[^>]*id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/i);
  if (!m) return null;
  try {
    const parsed = JSON.parse(m[1]);
    return parsed?.props?.pageProps ?? null;
  } catch {
    return null;
  }
}

function toFiniteNum(val: unknown): number | null {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string') {
    const cleaned = val.replace(/[^0-9.-]/g, '');
    if (!cleaned) return null;
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function parseScorePair(scoreStr: unknown): [number | null, number | null] {
  const s = String(scoreStr || '').trim();
  const m = s.match(/^(\d+)\s*[-–:]\s*(\d+)$/);
  if (!m) return [null, null];
  return [Number(m[1]), Number(m[2])];
}

export function parseFotMobLeagueSsr(html: string): FotMobLeagueSsrParsed | null {
  const pp = extractNextDataPageProps(html);
  if (!pp || (!pp.details && !pp.fixtures && !pp.table)) return null;

  const details = pp.details || {};
  const leagueId = toFiniteNum(details.id);
  const leagueName = String(details.name || '').trim();
  const country = String(details.country || '').trim();
  const selectedSeason = details.selectedSeason ? String(details.selectedSeason) : null;

  // Season ID is embedded cleanly in fetchAllUrl (e.g. /stats/47/season/36781/goals.json)
  let seasonId: string | null = null;
  const rawPlayersCats: any[] = Array.isArray(pp.stats?.players) ? pp.stats.players : [];
  for (const cat of rawPlayersCats) {
    const m = String(cat?.fetchAllUrl || '').match(/\/season\/(\d+)\//);
    if (m) {
      seasonId = m[1];
      break;
    }
  }

  const rawMatches: any[] = Array.isArray(pp.fixtures?.allMatches) ? pp.fixtures.allMatches : [];
  const matches: FotMobParsedMatchSummary[] = rawMatches
    .map((m): FotMobParsedMatchSummary | null => {
      const id = String(m?.id || '').trim();
      const homeTeam = String(m?.home?.name || '').trim();
      const awayTeam = String(m?.away?.name || '').trim();
      if (!id || !homeTeam || !awayTeam) return null;
      const [hg, ag] = parseScorePair(m?.status?.scoreStr);
      return {
        matchId: id,
        homeTeam,
        awayTeam,
        homeTeamId: toFiniteNum(m?.home?.id),
        awayTeamId: toFiniteNum(m?.away?.id),
        utcTime: m?.status?.utcTime ? String(m.status.utcTime) : null,
        finished: Boolean(m?.status?.finished),
        started: Boolean(m?.status?.started),
        cancelled: Boolean(m?.status?.cancelled),
        homeGoals: hg,
        awayGoals: ag,
        scoreStr: m?.status?.scoreStr ? String(m.status.scoreStr) : null,
        pageUrl: m?.pageUrl ? String(m.pageUrl) : null,
      };
    })
    .filter((x): x is FotMobParsedMatchSummary => Boolean(x));

  const standings: FotMobStandingRow[] = [];
  const tableRows: any[] = Array.isArray(pp.table?.[0]?.data?.table?.all)
    ? pp.table[0].data.table.all
    : [];
  let sumPlayed = 0;
  let sumGoals = 0;
  for (const row of tableRows) {
    const teamName = String(row?.name || '').trim();
    const played = toFiniteNum(row?.played) ?? 0;
    const [scored, conceded] = parseScorePair(row?.scoresStr);
    if (!teamName || played <= 0 || scored === null || conceded === null) continue;
    standings.push({
      teamName,
      shortName: String(row?.shortName || teamName).trim(),
      teamId: toFiniteNum(row?.id),
      played,
      scored,
      conceded,
      pts: toFiniteNum(row?.pts) ?? 0,
    });
    sumPlayed += played;
    sumGoals += scored;
  }
  const leagueAvgGoals =
    sumPlayed >= 20 ? Number(((sumGoals / sumPlayed) * 2).toFixed(2)) : null;

  const WANTED_CATEGORIES = new Set([
    'Top scorer',
    'Assists',
    'Goals + Assists',
    'Expected goals (xG)',
    'Expected goals (xG) per 90',
    'Shots on target per 90',
    'Shots per 90',
    'Expected assist (xA)',
    'Fouls committed per 90',
    'Yellow cards',
    'Red cards',
  ]);
  const playerLeaders: FotMobLeaderEntry[] = [];
  for (const cat of rawPlayersCats) {
    const category = String(cat?.header || '').trim();
    if (!WANTED_CATEGORIES.has(category)) continue;
    const entries: any[] = Array.isArray(cat?.topThree)
      ? cat.topThree
      : cat?.participant
        ? [cat.participant]
        : [];
    for (const p of entries) {
      const playerName = String(p?.name || '').trim();
      const teamName = String(p?.teamName || '').trim();
      const value = toFiniteNum(p?.value ?? p?.stat?.value);
      if (!playerName || value === null) continue;
      playerLeaders.push({
        playerId: toFiniteNum(p?.id),
        playerName,
        teamName,
        teamId: toFiniteNum(p?.teamId),
        value,
        statName: String(p?.stat?.name || category).trim(),
        category,
      });
    }
  }

  return {
    leagueId,
    leagueName,
    country,
    seasonId,
    selectedSeason,
    matches,
    standings,
    leagueAvgGoals,
    playerLeaders,
  };
}

function readTeamStatPair(statGroups: any[], matchKey: string): [number | null, number | null] {
  for (const g of statGroups) {
    const stats: any[] = Array.isArray(g?.stats) ? g.stats : [];
    for (const s of stats) {
      const key = String(s?.key || '').toLowerCase();
      if (key !== matchKey.toLowerCase()) continue;
      const arr = Array.isArray(s?.stats) ? s.stats : [];
      if (arr.length >= 2) {
        return [toFiniteNum(arr[0]), toFiniteNum(arr[1])];
      }
    }
  }
  return [null, null];
}

export function parseFotMobMatchSsr(html: string): FotMobMatchSsrParsed | null {
  const pp = extractNextDataPageProps(html);
  if (!pp || !pp.general || !pp.content) return null;

  const general = pp.general || {};
  const content = pp.content || {};
  const header = pp.header || {};

  const matchId = String(general.matchId || '').trim();
  const homeTeam = String(general.homeTeam?.name || '').trim();
  const awayTeam = String(general.awayTeam?.name || '').trim();
  if (!matchId || !homeTeam || !awayTeam) return null;

  const homeTeamId = toFiniteNum(general.homeTeam?.id);
  const awayTeamId = toFiniteNum(general.awayTeam?.id);
  const finished = Boolean(header?.status?.finished);
  const started = Boolean(header?.status?.started);
  const scoreStr = header?.status?.scoreStr ? String(header.status.scoreStr) : null;
  const [homeGoals, awayGoals] = parseScorePair(scoreStr);

  // Referee info + historical strictness
  const rawRef = content.matchFacts?.infoBox?.Referee;
  let referee: FotMobRefereeInfo | null = null;
  if (rawRef && typeof rawRef.text === 'string' && rawRef.text.trim().length >= 3) {
    const refStats: any[] = Array.isArray(rawRef.stats) ? rawRef.stats : [];
    const statVal = (t: string) => toFiniteNum(refStats.find((x) => x?.type === t)?.value);
    referee = {
      name: rawRef.text.trim(),
      matches: statVal('matches'),
      yellowCardsPerMatch: statVal('yellowCards'),
      redCardsTotal: statVal('redCards'),
      foulsPerMatch: statVal('fouls'),
    };
  }

  // Team match stats (All period)
  const statGroups: any[] = Array.isArray(content.stats?.Periods?.All?.stats)
    ? content.stats.Periods.All.stats
    : [];
  let teamStats: FotMobTeamMatchStats | null = null;
  if (statGroups.length > 0) {
    const [homeXg, awayXg] = readTeamStatPair(statGroups, 'expected_goals');
    const [homeShots, awayShots] = readTeamStatPair(statGroups, 'total_shots');
    const [homeShotsOnTarget, awayShotsOnTarget] = readTeamStatPair(statGroups, 'ShotsOnTarget');
    const [homePossession, awayPossession] = readTeamStatPair(statGroups, 'BallPossesion');
    const [homeBigChances, awayBigChances] = readTeamStatPair(statGroups, 'big_chance');
    const [homeYellowCards, awayYellowCards] = readTeamStatPair(statGroups, 'yellow_cards');
    const [homeRedCards, awayRedCards] = readTeamStatPair(statGroups, 'red_cards');
    const [homeFouls, awayFouls] = readTeamStatPair(statGroups, 'fouls');
    teamStats = {
      homeXg,
      awayXg,
      homeShots,
      awayShots,
      homeShotsOnTarget,
      awayShotsOnTarget,
      homePossession,
      awayPossession,
      homeBigChances,
      awayBigChances,
      homeYellowCards,
      awayYellowCards,
      homeRedCards,
      awayRedCards,
      homeFouls,
      awayFouls,
    };
  }

  // Events (goals, assists, cards)
  const rawEvents: any[] = Array.isArray(content.matchFacts?.events?.events)
    ? content.matchFacts.events.events
    : [];
  const events: FotMobMatchEvent[] = [];
  for (const ev of rawEvents) {
    const playerName = String(ev?.fullName || ev?.player?.name || ev?.nameStr || '').trim();
    if (!playerName) continue;
    const rawType = String(ev?.type || '');
    let type: FotMobMatchEvent['type'] = 'OTHER';
    if (rawType === 'Goal') {
      type = 'GOAL';
    } else if (rawType === 'Card') {
      const cardStr = String(ev?.card || '').toLowerCase();
      if (cardStr.includes('yellowred') || cardStr.includes('second')) type = 'SECOND_YELLOW';
      else if (cardStr.includes('red')) type = 'RED';
      else if (cardStr.includes('yellow')) type = 'YELLOW';
    }
    if (type === 'OTHER') continue;
    events.push({
      type,
      minute: toFiniteNum(ev?.time),
      playerName,
      playerId: toFiniteNum(ev?.playerId ?? ev?.player?.id),
      isHome: Boolean(ev?.isHome),
      assistName: ev?.assistInput ? String(ev.assistInput).trim() : null,
      assistPlayerId: toFiniteNum(ev?.assistPlayerId),
      ownGoal: Boolean(ev?.ownGoal),
    });
  }

  // Lineups + formation geometry + unavailable/injuries
  const homeFormation = content.lineup?.homeTeam?.formation ? String(content.lineup.homeTeam.formation).trim() : null;
  const awayFormation = content.lineup?.awayTeam?.formation ? String(content.lineup.awayTeam.formation).trim() : null;

  const mapLineupList = (arr: unknown): FotMobLineupPlayer[] =>
    Array.isArray(arr)
      ? arr
          .map((p: any): FotMobLineupPlayer | null => {
            const name = String(p?.name || '').trim();
            if (!name) return null;
            return {
              id: toFiniteNum(p?.id),
              name,
              positionId: toFiniteNum(p?.positionId),
              usualPlayingPositionId: toFiniteNum(p?.usualPlayingPositionId),
              verticalLayout: normalizeCoordNumber(p?.verticalLayout),
              horizontalLayout: normalizeCoordNumber(p?.horizontalLayout),
              shirtNumber: toFiniteNum(p?.shirtNumber),
              tacticalSlot: null,
              rating: toFiniteNum(p?.performance?.rating),
            };
          })
          .filter((x): x is FotMobLineupPlayer => Boolean(x))
      : [];
  const mapUnavailable = (arr: unknown): string[] =>
    Array.isArray(arr)
      ? arr
          .map((p: any) => String(p?.name || '').trim())
          .filter((n) => n.length >= 2)
      : [];

  const homeStarters = resolveFotMobLineupTacticalSlots(
    mapLineupList(content.lineup?.homeTeam?.starters),
    homeFormation
  );
  const awayStarters = resolveFotMobLineupTacticalSlots(
    mapLineupList(content.lineup?.awayTeam?.starters),
    awayFormation
  );
  const homeUnavailable = mapUnavailable(content.lineup?.homeTeam?.unavailable);
  const awayUnavailable = mapUnavailable(content.lineup?.awayTeam?.unavailable);

  // Per-player shots & SoT computed directly from shotmap.shots[] (ground truth!)
  const shotsByPlayerId = new Map<number, { total: number; onTarget: number; xg: number }>();
  const rawShots: any[] = Array.isArray(content.shotmap?.shots) ? content.shotmap.shots : [];
  for (const s of rawShots) {
    if (s?.isOwnGoal) continue;
    const pid = toFiniteNum(s?.playerId);
    if (pid === null) continue;
    const prev = shotsByPlayerId.get(pid) || { total: 0, onTarget: 0, xg: 0 };
    prev.total += 1;
    if (s?.isOnTarget) prev.onTarget += 1;
    prev.xg += toFiniteNum(s?.expectedGoals) ?? 0;
    shotsByPlayerId.set(pid, prev);
  }

  // Cards per playerId from events
  const cardsByPlayerId = new Map<number, { yc: number; rc: number }>();
  for (const ev of events) {
    if (ev.playerId === null) continue;
    if (ev.type === 'YELLOW' || ev.type === 'SECOND_YELLOW' || ev.type === 'RED') {
      const prev = cardsByPlayerId.get(ev.playerId) || { yc: 0, rc: 0 };
      if (ev.type === 'YELLOW') prev.yc += 1;
      else if (ev.type === 'SECOND_YELLOW') {
        prev.yc += 1;
        prev.rc += 1;
      } else prev.rc += 1;
      cardsByPlayerId.set(ev.playerId, prev);
    }
  }

  // Flatten playerStats
  const rawPs = content.playerStats && typeof content.playerStats === 'object' ? content.playerStats : {};
  const playerRows: FotMobPlayerMatchRow[] = [];
  for (const [k, rawP] of Object.entries<any>(rawPs)) {
    const name = String(rawP?.name || '').trim();
    if (!name) continue;
    const playerId = toFiniteNum(rawP?.id ?? k);
    const teamId = toFiniteNum(rawP?.teamId);
    const isHome = homeTeamId !== null && teamId !== null ? teamId === homeTeamId : false;
    const groups: any[] = Array.isArray(rawP?.stats) ? rawP.stats : [];
    const readPStat = (keyName: string): number | null => {
      for (const g of groups) {
        const statsObj = g?.stats && typeof g.stats === 'object' ? g.stats : {};
        for (const entry of Object.values<any>(statsObj)) {
          if (String(entry?.key || '').toLowerCase() === keyName.toLowerCase()) {
            return toFiniteNum(entry?.stat?.value);
          }
        }
      }
      return null;
    };
    const shotData = playerId !== null ? shotsByPlayerId.get(playerId) : undefined;
    const cardData = playerId !== null ? cardsByPlayerId.get(playerId) : undefined;
    playerRows.push({
      playerId,
      name,
      teamId,
      teamName: isHome ? homeTeam : awayTeam,
      isHome,
      isGoalkeeper: Boolean(rawP?.isGoalkeeper),
      minutes: readPStat('minutes_played'),
      rating: readPStat('rating_title'),
      goals: readPStat('goals') ?? 0,
      assists: readPStat('assists') ?? 0,
      xg: readPStat('expected_goals') ?? (shotData ? Number(shotData.xg.toFixed(2)) : null),
      xa: readPStat('expected_assists'),
      shotsTotal: shotData?.total ?? readPStat('total_shots') ?? 0,
      shotsOnTarget: shotData?.onTarget ?? readPStat('ShotsOnTarget') ?? 0,
      foulsCommitted: readPStat('fouls'),
      tacklesSucceeded: readPStat('tackles_succeeded') ?? readPStat('tackles'),
      duelsWon: readPStat('duel_won') ?? readPStat('duels_won'),
      duelsLost: readPStat('duel_lost') ?? readPStat('duels_lost'),
      interceptions: readPStat('interceptions'),
      yellowCards: cardData?.yc ?? 0,
      redCards: cardData?.rc ?? 0,
    });
  }

  // H2H summary
  const h2hMatches: any[] = Array.isArray(content.h2h?.matches) ? content.h2h.matches : [];
  let h2hSummary: string | null = null;
  if (h2hMatches.length > 0) {
    const recent = h2hMatches.slice(0, 5);
    const totalGoals = recent.reduce((acc, hm) => {
      const [hg, ag] = parseScorePair(hm?.status?.scoreStr);
      return acc + (hg !== null && ag !== null ? hg + ag : 0);
    }, 0);
    const scoredCount = recent.filter((hm) => {
      const [hg, ag] = parseScorePair(hm?.status?.scoreStr);
      return hg !== null && ag !== null;
    }).length;
    if (scoredCount > 0) {
      h2hSummary = `Last ${scoredCount} H2H averaged ${(totalGoals / scoredCount).toFixed(1)} goals`;
    }
  }

  return {
    matchId,
    homeTeam,
    awayTeam,
    homeTeamId,
    awayTeamId,
    homeFormation,
    awayFormation,
    finished,
    started,
    homeGoals,
    awayGoals,
    scoreStr,
    referee,
    teamStats,
    events,
    homeStarters,
    awayStarters,
    homeUnavailable,
    awayUnavailable,
    playerRows,
    h2hRecentCount: h2hMatches.length,
    h2hSummary,
    hasShotmap: rawShots.length > 0,
  };
}
