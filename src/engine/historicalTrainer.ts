import type {
  FullTimeOutcomeCode,
  LeagueSeasonPrior,
  NormalizedHistoricalMatch,
  OddsBandPrior,
  RefereePrior,
  TwoSeasonCalibrationProfile,
} from '../types/pitch';

export interface HistoricalMatchRow {
  id?: string;
  season: string;
  leagueCode: string;
  leagueName: string;
  date: string;
  dateIso?: string;
  homeTeam: string;
  awayTeam: string;
  fullTimeResult?: FullTimeOutcomeCode;
  homeGoals: number;
  awayGoals: number;
  halfTimeHomeGoals?: number | null;
  halfTimeAwayGoals?: number | null;
  halfTimeResult?: FullTimeOutcomeCode | null;
  referee: string | null;
  homeShots?: number | null;
  awayShots?: number | null;
  homeShotsOnTarget: number | null;
  awayShotsOnTarget: number | null;
  homeCorners?: number | null;
  awayCorners?: number | null;
  homeFouls: number | null;
  awayFouls: number | null;
  homeYellows: number | null;
  awayYellows: number | null;
  homeReds: number | null;
  awayReds: number | null;
  preMatchHomeOdds?: number | null;
  preMatchDrawOdds?: number | null;
  preMatchAwayOdds?: number | null;
  closingHomeOdds?: number | null;
  closingDrawOdds?: number | null;
  closingAwayOdds?: number | null;
  oddsOver25: number | null;
  oddsUnder25: number | null;
  provenance?: 'football-data.co.uk' | 'openfootball';
}

export function normalizeHistoricalDateToIso(rawDate: string | undefined | null): string {
  const s = (rawDate || '').trim();
  if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const slash = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2}|\d{4})$/);
  if (!slash) return '';
  const dd = slash[1].padStart(2, '0');
  const mm = slash[2].padStart(2, '0');
  const yr = slash[3].length === 2 ? `20${slash[3]}` : slash[3];
  return `${yr}-${mm}-${dd}`;
}

export function deriveFullTimeResult(
  homeGoals: number,
  awayGoals: number,
  rawResult?: string | null
): FullTimeOutcomeCode {
  const r = (rawResult || '').trim().toUpperCase();
  if (r === 'H' || r === 'D' || r === 'A') return r;
  if (homeGoals > awayGoals) return 'H';
  if (homeGoals < awayGoals) return 'A';
  return 'D';
}

function buildHistoricalMatchId(
  season: string,
  leagueCode: string,
  dateIso: string,
  homeTeam: string,
  awayTeam: string
): string {
  const norm = (v: string) =>
    v
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 32);
  return `hist_${leagueCode}_${season.replace(/[^a-z0-9]/gi, '')}_${dateIso || 'nodate'}_${norm(homeTeam)}_${norm(awayTeam)}`;
}

export function toNormalizedHistoricalMatch(
  row: HistoricalMatchRow,
  observedAtIso = new Date().toISOString()
): NormalizedHistoricalMatch {
  const dateIso = row.dateIso || normalizeHistoricalDateToIso(row.date);
  const ftr = deriveFullTimeResult(row.homeGoals, row.awayGoals, row.fullTimeResult);
  const htHg = row.halfTimeHomeGoals ?? null;
  const htAg = row.halfTimeAwayGoals ?? null;
  const htRes =
    row.halfTimeResult ??
    (htHg !== null && htAg !== null ? deriveFullTimeResult(htHg, htAg, null) : null);
  return {
    id: row.id || buildHistoricalMatchId(row.season, row.leagueCode, dateIso, row.homeTeam, row.awayTeam),
    season: row.season,
    leagueCode: row.leagueCode,
    leagueName: row.leagueName,
    date: row.date,
    dateIso,
    homeTeam: row.homeTeam,
    awayTeam: row.awayTeam,
    fullTimeResult: ftr,
    homeGoals: row.homeGoals,
    awayGoals: row.awayGoals,
    halfTimeHomeGoals: htHg,
    halfTimeAwayGoals: htAg,
    halfTimeResult: htRes,
    homeShots: row.homeShots ?? null,
    awayShots: row.awayShots ?? null,
    homeShotsOnTarget: row.homeShotsOnTarget ?? null,
    awayShotsOnTarget: row.awayShotsOnTarget ?? null,
    homeCorners: row.homeCorners ?? null,
    awayCorners: row.awayCorners ?? null,
    homeFouls: row.homeFouls ?? null,
    awayFouls: row.awayFouls ?? null,
    homeYellows: row.homeYellows ?? null,
    awayYellows: row.awayYellows ?? null,
    homeReds: row.homeReds ?? null,
    awayReds: row.awayReds ?? null,
    referee: row.referee ?? null,
    preMatchHomeOdds: row.preMatchHomeOdds ?? null,
    preMatchDrawOdds: row.preMatchDrawOdds ?? null,
    preMatchAwayOdds: row.preMatchAwayOdds ?? null,
    closingHomeOdds: row.closingHomeOdds ?? null,
    closingDrawOdds: row.closingDrawOdds ?? null,
    closingAwayOdds: row.closingAwayOdds ?? null,
    oddsOver25: row.oddsOver25 ?? null,
    oddsUnder25: row.oddsUnder25 ?? null,
    observedAtIso,
    provenance: row.provenance ?? 'football-data.co.uk',
  };
}

export const HISTORICAL_LEAGUES: Array<{ code: string; name: string; openFootballFile: string }> = [
  { code: 'E0', name: 'England: Premier League', openFootballFile: 'en.1.json' },
  { code: 'E1', name: 'England: Championship', openFootballFile: 'en.2.json' },
  { code: 'SP1', name: 'Spain: LaLiga', openFootballFile: 'es.1.json' },
  { code: 'I1', name: 'Italy: Serie A', openFootballFile: 'it.1.json' },
  { code: 'D1', name: 'Germany: Bundesliga', openFootballFile: 'de.1.json' },
  { code: 'F1', name: 'France: Ligue 1', openFootballFile: 'fr.1.json' },
  { code: 'N1', name: 'Netherlands: Eredivisie', openFootballFile: 'nl.1.json' },
  { code: 'P1', name: 'Portugal: Liga Portugal', openFootballFile: 'pt.1.json' },
  { code: 'SC0', name: 'Scotland: Premiership', openFootballFile: 'sco.1.json' },
  { code: 'B1', name: 'Belgium: Pro League', openFootballFile: 'be.1.json' },
];

export const HISTORICAL_SEASONS: Array<{ csvCode: string; label: string; ofFolder: string }> = [
  { csvCode: '2425', label: '2024/25', ofFolder: '2024-25' },
  { csvCode: '2526', label: '2025/26', ofFolder: '2025-26' },
];

function parseOptionalNum(raw: string | undefined): number | null {
  if (raw === undefined || raw === null) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : null;
}

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      out.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

export function parseFootballDataCsv(
  csvText: string,
  leagueCode: string,
  leagueName: string,
  seasonLabel: string
): HistoricalMatchRow[] {
  const lines = csvText
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];
  const header = splitCsvLine(lines[0]).map((h) => h.trim());
  const idx = (name: string) => header.indexOf(name);

  const iDate = idx('Date');
  const iHome = idx('HomeTeam');
  const iAway = idx('AwayTeam');
  const iFTHG = idx('FTHG');
  const iFTAG = idx('FTAG');
  const iFTR = idx('FTR');
  const iHTHG = idx('HTHG');
  const iHTAG = idx('HTAG');
  const iHTR = idx('HTR');
  if (iHome < 0 || iAway < 0 || iFTHG < 0 || iFTAG < 0) return [];

  const iRef = idx('Referee');
  const iHS = idx('HS');
  const iAS = idx('AS');
  const iHST = idx('HST');
  const iAST = idx('AST');
  const iHC = idx('HC');
  const iAC = idx('AC');
  const iHF = idx('HF');
  const iAF = idx('AF');
  const iHY = idx('HY');
  const iAY = idx('AY');
  const iHR = idx('HR');
  const iAR = idx('AR');

  // Pre-match 1X2 (opening / market snapshot before closing)
  const iPreH = [idx('PSH'), idx('AvgH'), idx('B365H'), idx('WHH'), idx('BWH')];
  const iPreD = [idx('PSD'), idx('AvgD'), idx('B365D'), idx('WHD'), idx('BWD')];
  const iPreA = [idx('PSA'), idx('AvgA'), idx('B365A'), idx('WHA'), idx('BWA')];

  // Sharp closing 1X2 (Pinnacle Closing -> Avg Closing -> Bet365 Closing)
  const iClsH = [idx('PSCH'), idx('AvgCH'), idx('B365CH'), idx('MaxCH')];
  const iClsD = [idx('PSCD'), idx('AvgCD'), idx('B365CD'), idx('MaxCD')];
  const iClsA = [idx('PSCA'), idx('AvgCA'), idx('B365CA'), idx('MaxCA')];

  // Prefer sharp closing Pinnacle -> Avg -> Bet365 for Over/Under 2.5
  const iO25P = idx('PC>2.5') >= 0 ? idx('PC>2.5') : idx('P>2.5');
  const iO25Avg = idx('AvgC>2.5') >= 0 ? idx('AvgC>2.5') : idx('Avg>2.5');
  const iO25B = idx('B365C>2.5') >= 0 ? idx('B365C>2.5') : idx('B365>2.5');
  const iU25P = idx('PC<2.5') >= 0 ? idx('PC<2.5') : idx('P<2.5');
  const iU25Avg = idx('AvgC<2.5') >= 0 ? idx('AvgC<2.5') : idx('Avg<2.5');
  const iU25B = idx('B365C<2.5') >= 0 ? idx('B365C<2.5') : idx('B365<2.5');

  const rows: HistoricalMatchRow[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = splitCsvLine(lines[i]);
    const homeTeam = (cols[iHome] || '').trim();
    const awayTeam = (cols[iAway] || '').trim();
    const homeGoals = parseOptionalNum(cols[iFTHG]);
    const awayGoals = parseOptionalNum(cols[iFTAG]);
    if (!homeTeam || !awayTeam || homeGoals === null || awayGoals === null) continue;
    if (homeGoals < 0 || awayGoals < 0) continue;

    const pickOdds = (...indices: number[]): number | null => {
      for (const k of indices) {
        if (k < 0) continue;
        const v = parseOptionalNum(cols[k]);
        if (v !== null && v >= 1.05 && v <= 50) return v;
      }
      return null;
    };

    const rawDate = iDate >= 0 ? (cols[iDate] || '').trim() : '';
    const dateIso = normalizeHistoricalDateToIso(rawDate);
    const htHg = iHTHG >= 0 ? parseOptionalNum(cols[iHTHG]) : null;
    const htAg = iHTAG >= 0 ? parseOptionalNum(cols[iHTAG]) : null;
    const rawHtr = iHTR >= 0 ? (cols[iHTR] || '').trim().toUpperCase() : '';
    const halfTimeResult: FullTimeOutcomeCode | null =
      rawHtr === 'H' || rawHtr === 'D' || rawHtr === 'A'
        ? rawHtr
        : htHg !== null && htAg !== null
          ? deriveFullTimeResult(htHg, htAg, null)
          : null;
    const fullTimeResult = deriveFullTimeResult(
      homeGoals,
      awayGoals,
      iFTR >= 0 ? cols[iFTR] : null
    );
    const refRaw = iRef >= 0 ? (cols[iRef] || '').trim() : '';

    rows.push({
      id: buildHistoricalMatchId(seasonLabel, leagueCode, dateIso, homeTeam, awayTeam),
      season: seasonLabel,
      leagueCode,
      leagueName,
      date: rawDate,
      dateIso,
      homeTeam,
      awayTeam,
      fullTimeResult,
      homeGoals,
      awayGoals,
      halfTimeHomeGoals: htHg,
      halfTimeAwayGoals: htAg,
      halfTimeResult,
      referee: refRaw.length >= 2 ? refRaw : null,
      homeShots: iHS >= 0 ? parseOptionalNum(cols[iHS]) : null,
      awayShots: iAS >= 0 ? parseOptionalNum(cols[iAS]) : null,
      homeShotsOnTarget: iHST >= 0 ? parseOptionalNum(cols[iHST]) : null,
      awayShotsOnTarget: iAST >= 0 ? parseOptionalNum(cols[iAST]) : null,
      homeCorners: iHC >= 0 ? parseOptionalNum(cols[iHC]) : null,
      awayCorners: iAC >= 0 ? parseOptionalNum(cols[iAC]) : null,
      homeFouls: iHF >= 0 ? parseOptionalNum(cols[iHF]) : null,
      awayFouls: iAF >= 0 ? parseOptionalNum(cols[iAF]) : null,
      homeYellows: iHY >= 0 ? parseOptionalNum(cols[iHY]) : null,
      awayYellows: iAY >= 0 ? parseOptionalNum(cols[iAY]) : null,
      homeReds: iHR >= 0 ? parseOptionalNum(cols[iHR]) : null,
      awayReds: iAR >= 0 ? parseOptionalNum(cols[iAR]) : null,
      preMatchHomeOdds: pickOdds(...iPreH),
      preMatchDrawOdds: pickOdds(...iPreD),
      preMatchAwayOdds: pickOdds(...iPreA),
      closingHomeOdds: pickOdds(...iClsH),
      closingDrawOdds: pickOdds(...iClsD),
      closingAwayOdds: pickOdds(...iClsA),
      oddsOver25: pickOdds(iO25P, iO25Avg, iO25B),
      oddsUnder25: pickOdds(iU25P, iU25Avg, iU25B),
      provenance: 'football-data.co.uk',
    });
  }
  return rows;
}

export function parseOpenFootballJson(
  rawJson: unknown,
  leagueCode: string,
  leagueName: string,
  seasonLabel: string
): HistoricalMatchRow[] {
  const obj = rawJson as { matches?: Array<Record<string, unknown>> } | null;
  if (!obj || !Array.isArray(obj.matches)) return [];
  const rows: HistoricalMatchRow[] = [];
  for (const m of obj.matches) {
    const score = (m.score as { ft?: [number, number]; ht?: [number, number] } | undefined)?.ft;
    if (!Array.isArray(score) || score.length < 2) continue;
    const hg = Number(score[0]);
    const ag = Number(score[1]);
    const htScore = (m.score as { ht?: [number, number] } | undefined)?.ht;
    const htHg = Array.isArray(htScore) && htScore.length >= 2 && Number.isFinite(Number(htScore[0])) ? Number(htScore[0]) : null;
    const htAg = Array.isArray(htScore) && htScore.length >= 2 && Number.isFinite(Number(htScore[1])) ? Number(htScore[1]) : null;
    const homeTeam = String(m.team1 || '').trim();
    const awayTeam = String(m.team2 || '').trim();
    if (!homeTeam || !awayTeam || !Number.isFinite(hg) || !Number.isFinite(ag)) continue;
    const rawDate = String(m.date || '').trim();
    const dateIso = normalizeHistoricalDateToIso(rawDate);
    rows.push({
      id: buildHistoricalMatchId(seasonLabel, leagueCode, dateIso, homeTeam, awayTeam),
      season: seasonLabel,
      leagueCode,
      leagueName,
      date: rawDate,
      dateIso,
      homeTeam,
      awayTeam,
      fullTimeResult: deriveFullTimeResult(hg, ag, null),
      homeGoals: hg,
      awayGoals: ag,
      halfTimeHomeGoals: htHg,
      halfTimeAwayGoals: htAg,
      halfTimeResult: htHg !== null && htAg !== null ? deriveFullTimeResult(htHg, htAg, null) : null,
      referee: null,
      homeShots: null,
      awayShots: null,
      homeShotsOnTarget: null,
      awayShotsOnTarget: null,
      homeCorners: null,
      awayCorners: null,
      homeFouls: null,
      awayFouls: null,
      homeYellows: null,
      awayYellows: null,
      homeReds: null,
      awayReds: null,
      preMatchHomeOdds: null,
      preMatchDrawOdds: null,
      preMatchAwayOdds: null,
      closingHomeOdds: null,
      closingDrawOdds: null,
      closingAwayOdds: null,
      oddsOver25: null,
      oddsUnder25: null,
      provenance: 'openfootball',
    });
  }
  return rows;
}

function poissonPmf(k: number, lambda: number): number {
  if (lambda <= 0) return k === 0 ? 1 : 0;
  let fact = 1;
  for (let i = 2; i <= k; i++) fact *= i;
  return (Math.exp(-lambda) * Math.pow(lambda, k)) / fact;
}

function dcTau(x: number, y: number, lh: number, la: number, rho: number): number {
  if (x === 0 && y === 0) return Math.max(0.01, 1 - lh * la * rho);
  if (x === 0 && y === 1) return Math.max(0.01, 1 + lh * rho);
  if (x === 1 && y === 0) return Math.max(0.01, 1 + la * rho);
  if (x === 1 && y === 1) return Math.max(0.01, 1 - rho);
  return 1;
}

function estimateDixonColesRho(rows: HistoricalMatchRow[], avgH: number, avgA: number): number {
  if (rows.length < 30) return -0.06;
  const lowCounts = { c00: 0, c01: 0, c10: 0, c11: 0 };
  for (const r of rows) {
    if (r.homeGoals === 0 && r.awayGoals === 0) lowCounts.c00++;
    else if (r.homeGoals === 0 && r.awayGoals === 1) lowCounts.c01++;
    else if (r.homeGoals === 1 && r.awayGoals === 0) lowCounts.c10++;
    else if (r.homeGoals === 1 && r.awayGoals === 1) lowCounts.c11++;
  }
  let bestRho = -0.06;
  let bestLl = -Infinity;
  const p00 = poissonPmf(0, avgH) * poissonPmf(0, avgA);
  const p01 = poissonPmf(0, avgH) * poissonPmf(1, avgA);
  const p10 = poissonPmf(1, avgH) * poissonPmf(0, avgA);
  const p11 = poissonPmf(1, avgH) * poissonPmf(1, avgA);
  for (let rho = -0.18; rho <= 0.08; rho += 0.01) {
    const ll =
      lowCounts.c00 * Math.log(Math.max(1e-6, p00 * dcTau(0, 0, avgH, avgA, rho))) +
      lowCounts.c01 * Math.log(Math.max(1e-6, p01 * dcTau(0, 1, avgH, avgA, rho))) +
      lowCounts.c10 * Math.log(Math.max(1e-6, p10 * dcTau(1, 0, avgH, avgA, rho))) +
      lowCounts.c11 * Math.log(Math.max(1e-6, p11 * dcTau(1, 1, avgH, avgA, rho)));
    if (ll > bestLl) {
      bestLl = ll;
      bestRho = rho;
    }
  }
  return Number(bestRho.toFixed(3));
}

function logit(p: number): number {
  const c = Math.min(0.98, Math.max(0.02, p));
  return Math.log(c / (1 - c));
}

function sigmoid(x: number): number {
  return 1 / (1 + Math.exp(-x));
}

function round(n: number, d = 3): number {
  const f = 10 ** d;
  return Math.round(n * f) / f;
}

export function computeTwoSeasonCalibration(
  allRows: HistoricalMatchRow[],
  sourceNotes: string[] = []
): TwoSeasonCalibrationProfile {
  const nowIso = new Date().toISOString();
  const seasons = Array.from(new Set(allRows.map((r) => r.season))).sort();
  if (allRows.length === 0) {
    return {
      seasons,
      totalMatches: 0,
      leaguesCovered: 0,
      logitScale: 1,
      over25Bias: 0,
      bttsBias: 0,
      brierBefore: 0,
      brierAfter: 0,
      avgGlobalGoals: 2.7,
      avgGlobalYellowCards: 4.0,
      avgGlobalFouls: 22.0,
      avgGlobalShotsOnTarget: 8.5,
      leagues: [],
      topReferees: [],
      over25OddsBands: [],
      briefingSummary: 'No historical matches loaded yet.',
      sourceNotes,
      updatedAt: nowIso,
    };
  }

  // Group by league
  const byLeague = new Map<string, HistoricalMatchRow[]>();
  for (const r of allRows) {
    const arr = byLeague.get(r.leagueCode) ?? [];
    arr.push(r);
    byLeague.set(r.leagueCode, arr);
  }

  const leagues: LeagueSeasonPrior[] = [];
  for (const [code, rows] of byLeague.entries()) {
    const n = rows.length;
    const sumH = rows.reduce((a, r) => a + r.homeGoals, 0);
    const sumA = rows.reduce((a, r) => a + r.awayGoals, 0);
    const avgH = sumH / n;
    const avgA = sumA / n;
    const over25 = rows.filter((r) => r.homeGoals + r.awayGoals >= 3).length;
    const btts = rows.filter((r) => r.homeGoals >= 1 && r.awayGoals >= 1).length;
    const hw = rows.filter((r) => r.homeGoals > r.awayGoals).length;
    const dr = rows.filter((r) => r.homeGoals === r.awayGoals).length;
    const aw = rows.filter((r) => r.homeGoals < r.awayGoals).length;

    const cardRows = rows.filter((r) => r.homeYellows !== null && r.awayYellows !== null);
    const avgTotalCards =
      cardRows.length > 0
        ? cardRows.reduce(
            (a, r) => a + (r.homeYellows ?? 0) + (r.awayYellows ?? 0) + (r.homeReds ?? 0) + (r.awayReds ?? 0),
            0
          ) / cardRows.length
        : 0;

    const foulRows = rows.filter((r) => r.homeFouls !== null && r.awayFouls !== null);
    const avgTotalFouls =
      foulRows.length > 0
        ? foulRows.reduce((a, r) => a + (r.homeFouls ?? 0) + (r.awayFouls ?? 0), 0) / foulRows.length
        : 0;

    const sotRows = rows.filter((r) => r.homeShotsOnTarget !== null && r.awayShotsOnTarget !== null);
    const avgTotalShotsOnTarget =
      sotRows.length > 0
        ? sotRows.reduce(
            (a, r) => a + (r.homeShotsOnTarget ?? 0) + (r.awayShotsOnTarget ?? 0),
            0
          ) / sotRows.length
        : 0;

    leagues.push({
      code,
      leagueName: rows[0].leagueName,
      seasons: Array.from(new Set(rows.map((r) => r.season))).sort(),
      sampleSize: n,
      avgHomeGoals: round(avgH),
      avgAwayGoals: round(avgA),
      totalAvgGoals: round(avgH + avgA),
      over25Rate: round(over25 / n),
      bttsRate: round(btts / n),
      homeWinRate: round(hw / n),
      drawRate: round(dr / n),
      awayWinRate: round(aw / n),
      avgTotalCards: round(avgTotalCards, 2),
      avgTotalFouls: round(avgTotalFouls, 2),
      avgTotalShotsOnTarget: round(avgTotalShotsOnTarget, 2),
      estimatedRho: estimateDixonColesRho(rows, avgH, avgA),
    });
  }
  leagues.sort((a, b) => a.code.localeCompare(b.code));

  // Global averages
  const avgGlobalGoals = round(
    allRows.reduce((a, r) => a + r.homeGoals + r.awayGoals, 0) / allRows.length
  );
  const gCardRows = allRows.filter((r) => r.homeYellows !== null && r.awayYellows !== null);
  const avgGlobalYellowCards =
    gCardRows.length > 0
      ? round(
          gCardRows.reduce((a, r) => a + (r.homeYellows ?? 0) + (r.awayYellows ?? 0), 0) /
            gCardRows.length,
          2
        )
      : 4.0;
  const gFoulRows = allRows.filter((r) => r.homeFouls !== null && r.awayFouls !== null);
  const avgGlobalFouls =
    gFoulRows.length > 0
      ? round(
          gFoulRows.reduce((a, r) => a + (r.homeFouls ?? 0) + (r.awayFouls ?? 0), 0) /
            gFoulRows.length,
          2
        )
      : 22.0;
  const gSotRows = allRows.filter((r) => r.homeShotsOnTarget !== null && r.awayShotsOnTarget !== null);
  const avgGlobalShotsOnTarget =
    gSotRows.length > 0
      ? round(
          gSotRows.reduce(
            (a, r) => a + (r.homeShotsOnTarget ?? 0) + (r.awayShotsOnTarget ?? 0),
            0
          ) / gSotRows.length,
          2
        )
      : 8.5;

  // Referee strictness priors
  const refMap = new Map<
    string,
    { name: string; leagues: Set<string>; n: number; y: number; r: number; f: number; fn: number }
  >();
  for (const row of allRows) {
    if (!row.referee || row.homeYellows === null || row.awayYellows === null) continue;
    const key = row.referee.toLowerCase().trim();
    const cur =
      refMap.get(key) ?? {
        name: row.referee.trim(),
        leagues: new Set<string>(),
        n: 0,
        y: 0,
        r: 0,
        f: 0,
        fn: 0,
      };
    cur.leagues.add(row.leagueCode);
    cur.n += 1;
    cur.y += (row.homeYellows ?? 0) + (row.awayYellows ?? 0);
    cur.r += (row.homeReds ?? 0) + (row.awayReds ?? 0);
    if (row.homeFouls !== null && row.awayFouls !== null) {
      cur.f += row.homeFouls + row.awayFouls;
      cur.fn += 1;
    }
    refMap.set(key, cur);
  }
  const topReferees: RefereePrior[] = Array.from(refMap.values())
    .filter((r) => r.n >= 10)
    .map((r) => {
      const avgY = r.y / r.n;
      const mult = avgGlobalYellowCards > 0 ? avgY / avgGlobalYellowCards : 1;
      return {
        name: r.name,
        leagueCodes: Array.from(r.leagues).sort(),
        sampleSize: r.n,
        avgYellows: round(avgY, 2),
        avgReds: round(r.r / r.n, 2),
        avgFouls: r.fn > 0 ? round(r.f / r.fn, 2) : 0,
        strictnessMultiplier: round(Math.max(0.65, Math.min(1.5, mult)), 2),
      };
    })
    .sort((a, b) => b.avgYellows - a.avgYellows)
    .slice(0, 60);

  // Calibrate naive Poisson/closing implied probabilities against outcomes for Brier + logitScale
  const leagueByCode = new Map(leagues.map((l) => [l.code, l]));
  const evalPairs: Array<{ pred: number; y: number }> = [];
  let sumO25Err = 0;
  let sumBttsErr = 0;
  let o25N = 0;
  let bttsN = 0;

  for (const r of allRows) {
    const lg = leagueByCode.get(r.leagueCode);
    if (!lg) continue;
    const pHome0 = poissonPmf(0, lg.avgHomeGoals);
    const pAway0 = poissonPmf(0, lg.avgAwayGoals);
    const rawBtts = (1 - pHome0) * (1 - pAway0);
    const yBtts = r.homeGoals >= 1 && r.awayGoals >= 1 ? 1 : 0;
    sumBttsErr += yBtts - rawBtts;
    bttsN++;

    // Raw O2.5 from closing odds (vig-free) when available, else league average Poisson
    let rawO25: number;
    if (r.oddsOver25 && r.oddsUnder25) {
      const impO = 1 / r.oddsOver25;
      const impU = 1 / r.oddsUnder25;
      rawO25 = impO / (impO + impU);
    } else if (r.oddsOver25) {
      rawO25 = Math.min(0.95, Math.max(0.05, (1 / r.oddsOver25) * 0.96));
    } else {
      const lt = lg.avgHomeGoals + lg.avgAwayGoals;
      rawO25 = 1 - (poissonPmf(0, lt) + poissonPmf(1, lt) + poissonPmf(2, lt));
    }
    const yO25 = r.homeGoals + r.awayGoals >= 3 ? 1 : 0;
    sumO25Err += yO25 - rawO25;
    o25N++;
    evalPairs.push({ pred: Math.min(0.95, Math.max(0.05, rawO25)), y: yO25 });
  }

  let brierBefore = 0;
  for (const pair of evalPairs) brierBefore += (pair.pred - pair.y) ** 2;
  brierBefore = evalPairs.length > 0 ? brierBefore / evalPairs.length : 0;

  let bestScale = 1;
  let bestBrier = brierBefore;
  for (let s = 0.72; s <= 1.25; s += 0.02) {
    let sum = 0;
    for (const pair of evalPairs) {
      const cal = sigmoid(s * logit(pair.pred));
      sum += (cal - pair.y) ** 2;
    }
    const b = evalPairs.length > 0 ? sum / evalPairs.length : 0;
    if (b < bestBrier) {
      bestBrier = b;
      bestScale = s;
    }
  }

  // Empirical Over 2.5 odds-band table
  const bandDefs = [
    { label: '1.44-1.60', min: 1.44, max: 1.6 },
    { label: '1.60-1.80', min: 1.6, max: 1.8 },
    { label: '1.80-2.00', min: 1.8, max: 2.0 },
    { label: '2.00-2.20', min: 2.0, max: 2.2 },
    { label: '2.20+', min: 2.2, max: 99 },
  ];
  const over25OddsBands: OddsBandPrior[] = bandDefs.map((bd) => {
    const subset = allRows.filter(
      (r) => r.oddsOver25 !== null && r.oddsOver25 >= bd.min && r.oddsOver25 < bd.max
    );
    const wins = subset.filter((r) => r.homeGoals + r.awayGoals >= 3).length;
    const pnl = subset.reduce(
      (a, r) => a + (r.homeGoals + r.awayGoals >= 3 ? (r.oddsOver25 ?? 1) - 1 : -1),
      0
    );
    const impAvg =
      subset.length > 0
        ? subset.reduce((a, r) => a + 1 / (r.oddsOver25 ?? 1), 0) / subset.length
        : 0;
    return {
      band: bd.label,
      sampleSize: subset.length,
      wins,
      hitRate: subset.length > 0 ? round(wins / subset.length, 3) : 0,
      impliedProbAvg: round(impAvg, 3),
      roiPercent: subset.length > 0 ? round((pnl / subset.length) * 100, 1) : 0,
    };
  });

  const topOver = [...leagues].sort((a, b) => b.over25Rate - a.over25Rate).slice(0, 3);
  const topCard = [...leagues]
    .filter((l) => l.avgTotalCards > 0)
    .sort((a, b) => b.avgTotalCards - a.avgTotalCards)
    .slice(0, 3);
  const briefingSummary = [
    `2-Season Baseline (${seasons.join(', ')}): ${allRows.length} matches across ${leagues.length} leagues.`,
    `Avg goals ${avgGlobalGoals}, yellows ${avgGlobalYellowCards}, fouls ${avgGlobalFouls}, SoT ${avgGlobalShotsOnTarget}.`,
    `Calibration logitScale=${round(bestScale, 2)}, Brier ${round(brierBefore, 4)} -> ${round(bestBrier, 4)}.`,
    topOver.length > 0
      ? `Highest O2.5 rates: ${topOver.map((l) => `${l.code} ${(l.over25Rate * 100).toFixed(0)}%`).join(', ')}.`
      : '',
    topCard.length > 0
      ? `Strictest card leagues: ${topCard.map((l) => `${l.code} ${l.avgTotalCards.toFixed(1)} cards`).join(', ')}.`
      : '',
  ]
    .filter(Boolean)
    .join(' ');

  return {
    seasons,
    totalMatches: allRows.length,
    leaguesCovered: leagues.length,
    logitScale: round(bestScale, 3),
    over25Bias: o25N > 0 ? round(sumO25Err / o25N, 4) : 0,
    bttsBias: bttsN > 0 ? round(sumBttsErr / bttsN, 4) : 0,
    brierBefore: round(brierBefore, 4),
    brierAfter: round(bestBrier, 4),
    avgGlobalGoals,
    avgGlobalYellowCards,
    avgGlobalFouls,
    avgGlobalShotsOnTarget,
    leagues,
    topReferees,
    over25OddsBands,
    briefingSummary,
    sourceNotes,
    updatedAt: nowIso,
  };
}

/**
 * Looks up a referee's historical strictness multiplier from the 2-season calibration profile.
 */
export function lookupRefereePrior(
  profile: TwoSeasonCalibrationProfile | null | undefined,
  refereeName: string | null | undefined
): RefereePrior | null {
  if (!profile?.topReferees?.length || !refereeName) return null;
  const target = refereeName.toLowerCase().trim();
  if (target.length < 3) return null;
  const tokens = target.split(/\s+/).filter((t) => t.length >= 2);
  const lastName = tokens[tokens.length - 1] || target;
  return (
    profile.topReferees.find((r) => {
      const rn = r.name.toLowerCase().trim();
      return rn === target || (lastName.length >= 4 && rn.includes(lastName));
    }) ?? null
  );
}

/**
 * Looks up a league's 2-season prior by human competition name.
 */
export function lookupLeaguePrior(
  profile: TwoSeasonCalibrationProfile | null | undefined,
  competitionName: string | null | undefined
): LeagueSeasonPrior | null {
  if (!profile?.leagues?.length || !competitionName) return null;
  const c = competitionName.toLowerCase();
  const find = (code: string) => profile.leagues.find((l) => l.code === code) ?? null;
  if (/england.*premier|premier league.*england|^premier league$/i.test(c)) return find('E0');
  if (/england.*championship|efl championship/i.test(c)) return find('E1');
  if (/spain.*la ?liga|laliga|primera division/i.test(c) && !/2\b|segunda/i.test(c)) return find('SP1');
  if (/italy.*serie a/i.test(c) && !/brazil|ecuador/i.test(c)) return find('I1');
  if (/germany.*bundesliga|^bundesliga$/i.test(c) && !/2\.|austria/i.test(c)) return find('D1');
  if (/france.*ligue 1/i.test(c)) return find('F1');
  if (/eredivisie/i.test(c)) return find('N1');
  if (/primeira liga|liga portugal/i.test(c) && !/2\b/i.test(c)) return find('P1');
  if (/scotland.*premiership|scottish premiership/i.test(c)) return find('SC0');
  if (/belgium.*pro league|jupiler/i.test(c)) return find('B1');
  return null;
}

/**
 * Fetches live 2-season historical match data from football-data.co.uk CSVs (with openfootball JSON fallback)
 * returning both the aggregated calibration profile AND normalized individual match records.
 */
export async function fetchTwoSeasonCalibrationAndMatches(): Promise<{
  profile: TwoSeasonCalibrationProfile;
  normalizedMatches: NormalizedHistoricalMatch[];
}> {
  const allRows: HistoricalMatchRow[] = [];
  const sourceNotes: string[] = [];

  for (const season of HISTORICAL_SEASONS) {
    for (const lg of HISTORICAL_LEAGUES) {
      const csvUrl = `https://www.football-data.co.uk/mmz4281/${season.csvCode}/${lg.code}.csv`;
      let rows: HistoricalMatchRow[] = [];
      try {
        const resp = await fetch(csvUrl, {
          redirect: 'follow',
          signal: AbortSignal.timeout(12_000),
          headers: { 'User-Agent': 'Mozilla/5.0' },
        });
        if (resp.ok) {
          const text = await resp.text();
          rows = parseFootballDataCsv(text, lg.code, lg.name, season.label);
        }
      } catch {
        // Fallback below
      }
      if (rows.length === 0) {
        const ofUrl = `https://raw.githubusercontent.com/openfootball/football.json/master/${season.ofFolder}/${lg.openFootballFile}`;
        try {
          const resp = await fetch(ofUrl, {
            signal: AbortSignal.timeout(10_000),
            headers: { 'User-Agent': 'Mozilla/5.0' },
          });
          if (resp.ok) {
            const json = await resp.json();
            rows = parseOpenFootballJson(json, lg.code, lg.name, season.label);
            if (rows.length > 0) {
              sourceNotes.push(`${season.label} ${lg.code}: openfootball fallback (${rows.length})`);
            }
          }
        } catch {
          // Ignore unavailable league fallback
        }
      } else {
        sourceNotes.push(`${season.label} ${lg.code}: ${rows.length} matches`);
      }
      allRows.push(...rows);
    }
  }

  const nowIso = new Date().toISOString();
  const normalizedMatches = allRows.map((row) => toNormalizedHistoricalMatch(row, nowIso));
  return {
    profile: computeTwoSeasonCalibration(allRows, sourceNotes),
    normalizedMatches,
  };
}

/**
 * Fetches live 2-season historical match data and returns the calibration profile (backward-compatible wrapper).
 */
export async function fetchTwoSeasonCalibrationProfile(): Promise<TwoSeasonCalibrationProfile> {
  const res = await fetchTwoSeasonCalibrationAndMatches();
  return res.profile;
}
