import { scorelineMatrix } from './poissonEngine.ts';
import type { StatsBasis } from '../types/pitch.ts';
import { getUtc3DateStringStrict } from './dailyWindowAndCardRules.ts';

export interface EspnParsedMatchOdds {
  espnEventId: string;
  competitionSlug: string;
  homeTeam: string;
  awayTeam: string;
  kickoffIso: string;
  bookmakerName: string;
  over25Odds: number | null;
  under25Odds: number | null;
  homeOdds: number | null;
  drawOdds: number | null;
  awayOdds: number | null;
}

export interface ImpliedGoalPricesResult {
  over25Odds: number;
  bttsYesOdds: number;
  over25ImpliedProb: number;
  bttsImpliedProb: number;
  marketImpliedTotalGoals: number;
}

export interface Parsed365ScoresFixture {
  gameId: string;
  competition: string;
  competitionId: string;
  startTimeIso: string;
  matchDateUtc3: string;
  status: string;
  homeTeam: string;
  homeId: string;
  awayTeam: string;
  awayId: string;
}

export interface Parsed365ScoresStandingRow {
  teamName: string;
  teamId: string;
  played: number;
  goalsFor: number;
  goalsAgainst: number;
  avgScored: number;
  avgConceded: number;
  form: string;
}

export interface Parsed365ScoresPlayerCandidate {
  name: string;
  teamId: string;
  goals: number;
  assists: number;
  yellowCards: number;
  redCards: number;
  position?: string;
  foulsMade?: number;
  shotsOnTarget?: number;
  appearances?: number;
}

/**
 * Converts US American odds strings/numbers (e.g. -120, "+125", "EVEN") to decimal odds.
 */
export function americanOddsToDecimal(raw: string | number | null | undefined): number | null {
  if (raw === null || raw === undefined) return null;
  const s = String(raw).trim().toUpperCase();
  if (!s) return null;
  if (s === 'EV' || s === 'EVEN' || s === 'PK') return 2.0;
  const num = Number.parseFloat(s.replace(/^\+/, ''));
  if (!Number.isFinite(num) || num === 0) return null;
  if (num > 0) {
    return Number((1 + num / 100).toFixed(2));
  }
  return Number((1 + 100 / Math.abs(num)).toFixed(2));
}

const COMP_TO_ESPN_RULES: Array<[RegExp, string]> = [
  [/uefa champions league|\bchampions league\b/, 'uefa.champions'],
  [/uefa europa league|\beuropa league\b/, 'uefa.europa'],
  [/conference league/, 'uefa.europa.conf'],
  [/fa cup/, 'eng.fa'],
  [/efl cup|carabao cup/, 'eng.league_cup'],
  [/\bchampionship\b/, 'eng.2'],
  [/league one/, 'eng.3'],
  [/league two/, 'eng.4'],
  [/premier league(?!\s+(egypt|russia|ukraine|scotland|wales|northern ireland|kenya|uganda|bahrain|libya))/, 'eng.1'],
  [/copa del rey/, 'esp.copa_del_rey'],
  [/la liga 2|segunda/, 'esp.2'],
  [/la liga|laliga/, 'esp.1'],
  [/2\. bundesliga|bundesliga 2/, 'ger.2'],
  [/dfb pokal/, 'ger.dfb_pokal'],
  [/\bbundesliga\b/, 'ger.1'],
  [/coppa italia/, 'ita.coppa_italia'],
  [/serie b/, 'ita.2'],
  [/\bserie a\b/, 'ita.1'],
  [/coupe de france/, 'fra.coupe_de_france'],
  [/ligue 2/, 'fra.2'],
  [/\bligue 1\b(?!.*(algeria|mauritania|tunisia|senegal|ivory|cameroon|congo|guinea|mali|morocco))/, 'fra.1'],
  [/eredivisie/, 'ned.1'],
  [/primeira liga|liga portugal/, 'por.1'],
  [/scottish premiership/, 'sco.1'],
  [/super lig|süper lig/, 'tur.1'],
  [/jupiler|pro league.*belg/, 'bel.1'],
  [/major league soccer|\bmls\b/, 'usa.1'],
  [/liga mx/, 'mex.1'],
  [/brasileir/, 'bra.1'],
  [/saudi pro/, 'ksa.1'],
  [/a-league/, 'aus.1'],
];

export function mapCompetitionToEspnSlugs(competitionNames: string[]): string[] {
  const slugs = new Set<string>();
  for (const name of competitionNames) {
    const lower = String(name || '').toLowerCase();
    for (const [re, slug] of COMP_TO_ESPN_RULES) {
      if (re.test(lower)) {
        slugs.add(slug);
        break;
      }
    }
  }
  return Array.from(slugs);
}

/**
 * Parses ESPN public scoreboard JSON for live DraftKings / sportsbook Over 2.5 & 1X2 odds.
 */
export function parseEspnScoreboardOdds(
  json: unknown,
  competitionSlug: string
): EspnParsedMatchOdds[] {
  if (!json || typeof json !== 'object') return [];
  const events: unknown[] = Array.isArray((json as { events?: unknown[] }).events)
    ? (json as { events: unknown[] }).events
    : [];
  const results: EspnParsedMatchOdds[] = [];

  for (const rawEv of events) {
    if (!rawEv || typeof rawEv !== 'object') continue;
    const ev = rawEv as Record<string, any>;
    const comp = Array.isArray(ev.competitions) ? ev.competitions[0] : null;
    if (!comp) continue;
    const competitors: any[] = Array.isArray(comp.competitors) ? comp.competitors : [];
    const homeComp = competitors.find((c) => c?.homeAway === 'home') || competitors[0];
    const awayComp = competitors.find((c) => c?.homeAway === 'away') || competitors[1];
    const homeTeam = String(homeComp?.team?.displayName || homeComp?.team?.shortDisplayName || '').trim();
    const awayTeam = String(awayComp?.team?.displayName || awayComp?.team?.shortDisplayName || '').trim();
    if (!homeTeam || !awayTeam) continue;

    const kickoffRaw = String(comp.date || ev.date || '');
    const kickoffEpoch = Date.parse(kickoffRaw);
    if (!Number.isFinite(kickoffEpoch)) continue;

    const oddsArr: any[] = Array.isArray(comp.odds) ? comp.odds : [];
    for (const o of oddsArr) {
      if (!o || typeof o !== 'object') continue;
      const lineNum = Number(o.overUnder);
      const bookmakerName = String(o.provider?.displayName || o.provider?.name || 'DraftKings').trim();

      let over25Odds: number | null = null;
      let under25Odds: number | null = null;
      const isTwoPointFive = Number.isFinite(lineNum) ? Math.abs(lineNum - 2.5) < 0.05 : true;
      if (isTwoPointFive && o.total) {
        const overRaw = o.total.over?.close?.odds ?? o.total.over?.open?.odds;
        const underRaw = o.total.under?.close?.odds ?? o.total.under?.open?.odds;
        const overLine = String(o.total.over?.close?.line ?? o.total.over?.open?.line ?? '').toLowerCase();
        if (!overLine || overLine.includes('2.5')) {
          over25Odds = americanOddsToDecimal(overRaw);
          under25Odds = americanOddsToDecimal(underRaw);
        }
      }

      const homeOdds = americanOddsToDecimal(
        o.moneyline?.home?.close?.odds ?? o.moneyline?.home?.open?.odds ?? o.homeTeamOdds?.moneyLine
      );
      const awayOdds = americanOddsToDecimal(
        o.moneyline?.away?.close?.odds ?? o.moneyline?.away?.open?.odds ?? o.awayTeamOdds?.moneyLine
      );
      const drawOdds = americanOddsToDecimal(
        o.moneyline?.draw?.close?.odds ?? o.moneyline?.draw?.open?.odds ?? o.drawOdds?.moneyLine
      );

      if (over25Odds == null && (homeOdds == null || drawOdds == null || awayOdds == null)) {
        continue;
      }

      results.push({
        espnEventId: String(ev.id || `${competitionSlug}_${homeTeam}_${awayTeam}`),
        competitionSlug,
        homeTeam,
        awayTeam,
        kickoffIso: new Date(kickoffEpoch).toISOString(),
        bookmakerName: `${bookmakerName} (ESPN)`,
        over25Odds,
        under25Odds,
        homeOdds,
        drawOdds,
        awayOdds,
      });
      break;
    }
  }

  return results;
}

/**
 * Inverts real live bookmaker 1X2 odds (e.g. Flashscore 1xBet or ESPN DraftKings Moneyline)
 * via bivariate Dixon-Coles match-outcome matching into fair market-implied goal expectations
 * + sportsbook ~5.5% Over/Under & BTTS prices.
 * Never consumes the model's own forecast probabilities — preserves independent +EV screening.
 */
export function deriveGoalMarketPricesFrom1x2(input: {
  homeOdds: number;
  drawOdds: number;
  awayOdds: number;
  priorLeagueAvgGoals?: number;
  vigFactor?: number;
}): ImpliedGoalPricesResult | null {
  const { homeOdds, drawOdds, awayOdds } = input;
  if (
    !Number.isFinite(homeOdds) ||
    !Number.isFinite(drawOdds) ||
    !Number.isFinite(awayOdds) ||
    homeOdds < 1.02 ||
    drawOdds < 1.05 ||
    awayOdds < 1.02
  ) {
    return null;
  }

  const invH = 1 / homeOdds;
  const invD = 1 / drawOdds;
  const invA = 1 / awayOdds;
  const invSum = invH + invD + invA;
  if (!Number.isFinite(invSum) || invSum <= 0.5) return null;

  const pH = invH / invSum;
  const pD = invD / invSum;
  const pA = invA / invSum;

  const priorMu = Math.min(3.5, Math.max(1.85, input.priorLeagueAvgGoals ?? 2.55));
  const targetRatio = Math.min(3.2, Math.max(0.31, Math.pow(pH / Math.max(0.04, pA), 0.58)));

  let bestMu = priorMu;
  let bestErr = Number.POSITIVE_INFINITY;
  let bestMatrix: number[][] | null = null;

  for (let mu = 1.45; mu <= 3.85; mu += 0.05) {
    const lamH = (mu * targetRatio) / (1 + targetRatio);
    const lamA = mu - lamH;
    const mat = scorelineMatrix(lamH, lamA);
    let mH = 0;
    let mD = 0;
    let mA = 0;
    for (let h = 0; h < mat.length; h++) {
      for (let a = 0; a < mat[h].length; a++) {
        const p = mat[h][a];
        if (h > a) mH += p;
        else if (h === a) mD += p;
        else mA += p;
      }
    }
    const fitErr =
      (mH - pH) ** 2 +
      1.6 * (mD - pD) ** 2 +
      (mA - pA) ** 2 +
      0.0025 * ((mu - priorMu) / 1.5) ** 2;
    if (fitErr < bestErr) {
      bestErr = fitErr;
      bestMu = mu;
      bestMatrix = mat;
    }
  }

  if (!bestMatrix) return null;

  let mktOver25 = 0;
  let mktBtts = 0;
  for (let h = 0; h < bestMatrix.length; h++) {
    for (let a = 0; a < bestMatrix[h].length; a++) {
      const p = bestMatrix[h][a];
      if (h + a >= 3) mktOver25 += p;
      if (h >= 1 && a >= 1) mktBtts += p;
    }
  }

  const vig = Math.min(1.1, Math.max(1.02, input.vigFactor ?? 1.055));
  const safeO25Prob = Math.min(0.82, Math.max(0.24, mktOver25));
  const safeBttsProb = Math.min(0.80, Math.max(0.24, mktBtts));

  return {
    over25Odds: Number(Math.min(4.2, Math.max(1.22, 1 / (safeO25Prob * vig))).toFixed(2)),
    bttsYesOdds: Number(Math.min(4.2, Math.max(1.22, 1 / (safeBttsProb * vig))).toFixed(2)),
    over25ImpliedProb: Number(safeO25Prob.toFixed(4)),
    bttsImpliedProb: Number(safeBttsProb.toFixed(4)),
    marketImpliedTotalGoals: Number(bestMu.toFixed(2)),
  };
}

/**
 * Parses `365scores gamesByDay` JSON payload into normalized fixture candidates.
 */
export function parse365ScoresGamesList(rawJsonText: string): Parsed365ScoresFixture[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJsonText);
  } catch {
    return [];
  }
  const rows: any[] = Array.isArray((parsed as { data?: unknown[] })?.data)
    ? (parsed as { data: any[] }).data
    : Array.isArray(parsed)
      ? (parsed as any[])
      : [];

  const out: Parsed365ScoresFixture[] = [];
  for (const r of rows) {
    if (!r || typeof r !== 'object') continue;
    const gameId = String(r.id ?? '').trim();
    const homeTeam = String(r.home ?? '').trim();
    const awayTeam = String(r.away ?? '').trim();
    const startRaw = String(r.startTime ?? '').trim();
    const epoch = Date.parse(startRaw);
    if (!gameId || !homeTeam || !awayTeam || !Number.isFinite(epoch)) continue;
    out.push({
      gameId,
      competition: String(r.competition ?? 'Football').trim(),
      competitionId: String(r.competitionId ?? '').trim(),
      startTimeIso: new Date(epoch).toISOString(),
      matchDateUtc3: getUtc3DateStringStrict(epoch),
      status: String(r.status ?? 'Scheduled').trim(),
      homeTeam,
      homeId: String(r.homeId ?? '').trim(),
      awayTeam,
      awayId: String(r.awayId ?? '').trim(),
    });
  }
  return out;
}

/**
 * Parses `365scores standings` JSON payload into team goal averages + recent form string.
 */
export function parse365ScoresStandings(rawJsonText: string): {
  leagueAvgGoals: number;
  rows: Parsed365ScoresStandingRow[];
  statsBasis: StatsBasis;
} | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJsonText);
  } catch {
    return null;
  }
  const list: any[] = Array.isArray((parsed as { data?: unknown[] })?.data)
    ? (parsed as { data: any[] }).data
    : [];
  const rows: Parsed365ScoresStandingRow[] = [];
  let totalGoals = 0;
  let totalPlayed = 0;

  for (const r of list) {
    if (!r || typeof r !== 'object') continue;
    const played = Number(r.played ?? 0);
    const gf = Number(r.for ?? 0);
    const ga = Number(r.against ?? 0);
    const teamName = String(r.team ?? '').trim();
    if (!teamName || !Number.isFinite(played) || played <= 0) continue;
    totalGoals += gf;
    totalPlayed += played;
    const formArr: unknown[] = Array.isArray(r.recentForm) ? r.recentForm : [];
    const form = formArr
      .map((v) => (v === 1 ? 'W' : v === -1 ? 'L' : 'D'))
      .join('')
      .slice(0, 5);
    rows.push({
      teamName,
      teamId: String(r.teamId ?? '').trim(),
      played,
      goalsFor: gf,
      goalsAgainst: ga,
      avgScored: Number((gf / played).toFixed(2)),
      avgConceded: Number((ga / played).toFixed(2)),
      form,
    });
  }

  if (rows.length === 0 || totalPlayed === 0) return null;
  return {
    leagueAvgGoals: Number(Math.min(4.2, Math.max(1.6, (totalGoals / totalPlayed) * 2)).toFixed(2)),
    rows,
    statsBasis: 'LEAGUE_STANDINGS',
  };
}

/**
 * Extracts real goal scorers, assisters, foul counts, shots on target, and card-prone players
 * from both `365scores getGame` live payloads (`data.game.members` + `lineups.members` + `events`)
 * and legacy simplified payloads (`data.players`).
 */
export function parse365ScoresGamePlayerCandidates(rawJsonText: string): Parsed365ScoresPlayerCandidate[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJsonText);
  } catch {
    return [];
  }
  const rawData = (parsed as { data?: any })?.data ?? parsed;
  if (!rawData || typeof rawData !== 'object') return [];
  const game = rawData?.game && typeof rawData.game === 'object' ? rawData.game : rawData;

  const byId = new Map<string, Parsed365ScoresPlayerCandidate>();
  const playersList: any[] = [
    ...(Array.isArray(game.players) ? game.players : []),
    ...(Array.isArray(game.members) ? game.members : []),
  ];
  for (const p of playersList) {
    const pid = String(p?.id ?? '').trim();
    const name = String(p?.name ?? '').trim();
    const teamId = String(p?.competitorId ?? '').trim();
    if (!pid || !name || name.length < 2 || byId.has(pid)) continue;
    byId.set(pid, {
      name,
      teamId,
      goals: 0,
      assists: 0,
      yellowCards: 0,
      redCards: 0,
      foulsMade: 0,
      shotsOnTarget: 0,
      appearances: 0,
    });
  }

  // Merge real lineups positions & match stats (Fouls Made, Shots On Target, Goals, Assists)
  const lineupMembers: Array<{ compId: string; m: any }> = [];
  const homeCompId = String(game.homeCompetitor?.id ?? '');
  const awayCompId = String(game.awayCompetitor?.id ?? '');
  for (const m of Array.isArray(game.homeCompetitor?.lineups?.members) ? game.homeCompetitor.lineups.members : []) {
    lineupMembers.push({ compId: homeCompId, m });
  }
  for (const m of Array.isArray(game.awayCompetitor?.lineups?.members) ? game.awayCompetitor.lineups.members : []) {
    lineupMembers.push({ compId: awayCompId, m });
  }
  for (const { compId, m } of lineupMembers) {
    const pid = String(m?.id ?? '').trim();
    const cand = byId.get(pid);
    if (!cand) continue;
    if (!cand.teamId && compId) cand.teamId = compId;
    const statusText = String(m?.statusText ?? '').toLowerCase();
    const rawPos = String(m?.formation?.shortName || m?.formation?.name || m?.position?.name || '').trim();
    if (rawPos) cand.position = rawPos;
    const hasStats = Array.isArray(m?.stats) && m.stats.length > 0;
    if (statusText.includes('starting') || hasStats) {
      cand.appearances = 1;
    }
    if (Array.isArray(m?.stats)) {
      for (const st of m.stats) {
        const stName = String(st?.name ?? '').toLowerCase();
        const val = Number.parseFloat(String(st?.value ?? ''));
        if (!Number.isFinite(val)) continue;
        if (stName === 'goals') cand.goals = Math.max(cand.goals, val);
        else if (stName === 'assists') cand.assists = Math.max(cand.assists, val);
        else if (stName === 'fouls made') cand.foulsMade = Math.max(cand.foulsMade ?? 0, val);
        else if (stName === 'shots on target') cand.shotsOnTarget = Math.max(cand.shotsOnTarget ?? 0, val);
        else if (stName === 'yellow cards') cand.yellowCards = Math.max(cand.yellowCards, val);
        else if (stName === 'red cards') cand.redCards = Math.max(cand.redCards, val);
      }
    }
  }

  const events: any[] = Array.isArray(game.events) ? game.events : [];
  const evGoals = new Map<string, number>();
  const evAssists = new Map<string, number>();
  const evYellows = new Map<string, number>();
  const evReds = new Map<string, number>();
  for (const ev of events) {
    const pid = String(ev?.playerId ?? '').trim();
    const typeName = String(ev?.eventType?.name ?? '').toLowerCase();
    if (pid && byId.has(pid)) {
      if (typeName.includes('goal') && !typeName.includes('own')) {
        evGoals.set(pid, (evGoals.get(pid) ?? 0) + 1);
      } else if (typeName.includes('yellow')) {
        evYellows.set(pid, (evYellows.get(pid) ?? 0) + 1);
      } else if (typeName.includes('red')) {
        evReds.set(pid, (evReds.get(pid) ?? 0) + 1);
      }
    }
    if (typeName.includes('goal') && !typeName.includes('own') && Array.isArray(ev?.extraPlayers)) {
      for (const apid of ev.extraPlayers) {
        const assistId = String(apid ?? '').trim();
        if (assistId && byId.has(assistId)) {
          evAssists.set(assistId, (evAssists.get(assistId) ?? 0) + 1);
        }
      }
    }
  }
  for (const [pid, cand] of byId.entries()) {
    cand.goals = Math.max(cand.goals, evGoals.get(pid) ?? 0);
    cand.assists = Math.max(cand.assists, evAssists.get(pid) ?? 0);
    cand.yellowCards = Math.max(cand.yellowCards, evYellows.get(pid) ?? 0);
    cand.redCards = Math.max(cand.redCards, evReds.get(pid) ?? 0);
    if (!cand.appearances && (cand.goals > 0 || cand.assists > 0 || cand.yellowCards > 0 || cand.redCards > 0)) {
      cand.appearances = 1;
    }
  }

  return Array.from(byId.values());
}
