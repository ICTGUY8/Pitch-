import { normalizeTeamName } from './fixtureFusion.ts';

export interface FlashscoreParsedFixture {
  matchId: string;
  competition: string;
  country: string;
  leagueName: string;
  standingsPath: string | null;
  matchPath: string | null;
  homeTeam: string;
  awayTeam: string;
  kickoffIso: string;
  matchStatus: 'SCHEDULED' | 'LIVE' | 'FINISHED' | 'POSTPONED' | 'CANCELLED';
  homeGoals: number | null;
  awayGoals: number | null;
}

export interface FlashscoreTeamStanding {
  teamName: string;
  played: number;
  goalsFor: number;
  goalsAgainst: number;
  avgScored: number;
  avgConceded: number;
}

export interface FlashscoreStandingsTable {
  leagueAvgGoals: number;
  teamsByNormName: Map<string, FlashscoreTeamStanding>;
}

function decodeHtmlEntities(input: string): string {
  return String(input || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&#x27;/gi, "'")
    .replace(/&#(\d+);/g, (_m, n) => {
      const code = Number(n);
      return Number.isFinite(code) ? String.fromCharCode(code) : '';
    });
}

function stripTags(input: string): string {
  return decodeHtmlEntities(String(input || '').replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function splitHomeAwayTeams(rawTeams: string): { homeTeam: string; awayTeam: string } | null {
  const cleaned = rawTeams.replace(/\s+/g, ' ').trim();
  if (!cleaned) return null;
  // Use " - " (spaced hyphen) so hyphenated club names (e.g. Saint-Etienne, Al-Hilal) remain intact
  const parts = cleaned.split(/\s+[-–]\s+/);
  if (parts.length < 2) return null;
  if (parts.length === 2) {
    const homeTeam = parts[0].trim();
    const awayTeam = parts[1].trim();
    return homeTeam.length >= 2 && awayTeam.length >= 2 ? { homeTeam, awayTeam } : null;
  }
  const mid = Math.floor(parts.length / 2);
  const homeTeam = parts.slice(0, mid).join(' - ').trim();
  const awayTeam = parts.slice(mid).join(' - ').trim();
  return homeTeam.length >= 2 && awayTeam.length >= 2 ? { homeTeam, awayTeam } : null;
}

function parseScorePair(scoreRaw: string): { homeGoals: number | null; awayGoals: number | null } {
  const clean = stripTags(scoreRaw);
  const m = clean.match(/^(\d+)\s*[-:]\s*(\d+)$/);
  if (!m) return { homeGoals: null, awayGoals: null };
  return { homeGoals: Number(m[1]), awayGoals: Number(m[2]) };
}

function formatCompetitionLabel(headerText: string): {
  competition: string;
  country: string;
  leagueName: string;
} {
  const cleaned = headerText
    .replace(/\bStandings\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  const colonIdx = cleaned.indexOf(':');
  if (colonIdx > 0) {
    const country = cleaned.slice(0, colonIdx).trim();
    const leagueName = cleaned.slice(colonIdx + 1).trim();
    return {
      competition: `${country}: ${leagueName}`,
      country,
      leagueName,
    };
  }
  return { competition: cleaned || 'Football', country: '', leagueName: cleaned || 'Football' };
}

/**
 * Parses lightweight server-rendered HTML from https://www.flashscore.mobi/
 * (/?d=0 today, /?d=1 tomorrow, /?d=-1 yesterday) into grounded fixtures.
 */
export function parseFlashscoreMobiHtml(
  html: string,
  dateStr: string,
  timezoneOffset = '+01:00'
): FlashscoreParsedFixture[] {
  if (!html || typeof html !== 'string') return [];
  const startMarker = html.indexOf('id="score-data"');
  if (startMarker < 0) return [];
  const openEnd = html.indexOf('>', startMarker);
  if (openEnd < 0) return [];
  const endMarker = html.indexOf('</div>', openEnd + 1);
  const scoreData = endMarker > openEnd ? html.slice(openEnd + 1, endMarker) : html.slice(openEnd + 1);

  const results: FlashscoreParsedFixture[] = [];
  const seenIds = new Set<string>();

  // Walk sequentially across <h4> headers and match rows separated by <br />
  const tokenRegex = /<h4[^>]*>([\s\S]*?)<\/h4>|(<span[^>]*>[\s\S]*?<a\s+href="\/match\/[^"]+"[\s\S]*?<\/a>)/gi;
  let currentComp = { competition: 'Global Football', country: '', leagueName: 'Global Football' };
  let currentStandingsPath: string | null = null;

  let m: RegExpExecArray | null;
  while ((m = tokenRegex.exec(scoreData)) !== null) {
    if (m[1] !== undefined) {
      const h4Html = m[1];
      const stMatch = h4Html.match(/href="(\/standings\/[^"]+)"/i);
      currentStandingsPath = stMatch ? stMatch[1] : null;
      currentComp = formatCompetitionLabel(stripTags(h4Html));
      continue;
    }

    const rowHtml = m[2];
    if (!rowHtml) continue;

    const spanMatch = rowHtml.match(/<span([^>]*)>([\s\S]*?)<\/span>/i);
    const linkMatch = rowHtml.match(/<a\s+href="(\/match\/([^/"?]+)[^"]*)"([^>]*)>([\s\S]*?)<\/a>/i);
    if (!spanMatch || !linkMatch) continue;

    const spanAttrs = spanMatch[1] || '';
    const timeOrStatus = stripTags(spanMatch[2]);
    const matchPath = linkMatch[1];
    const matchId = linkMatch[2].trim();
    const linkAttrs = linkMatch[3] || '';
    const scoreText = stripTags(linkMatch[4]);

    if (!matchId || seenIds.has(matchId)) continue;

    const between = rowHtml.slice(
      (spanMatch.index ?? 0) + spanMatch[0].length,
      linkMatch.index ?? rowHtml.length
    );
    const teams = splitHomeAwayTeams(stripTags(between));
    if (!teams) continue;

    let matchStatus: FlashscoreParsedFixture['matchStatus'] = 'SCHEDULED';
    if (/class="[^"]*\bfin\b/i.test(linkAttrs) || /\bFT\b|\bAET\b|\bPen\b/i.test(timeOrStatus)) {
      matchStatus = 'FINISHED';
    } else if (/class="[^"]*\blive\b/i.test(spanAttrs) || /class="[^"]*\blive\b/i.test(linkAttrs) || /\d+'|\bHT\b/i.test(timeOrStatus)) {
      matchStatus = 'LIVE';
    } else if (/postp|pst/i.test(timeOrStatus)) {
      matchStatus = 'POSTPONED';
    } else if (/canc|abd|award/i.test(timeOrStatus)) {
      matchStatus = 'CANCELLED';
    }

    const timeMatch = timeOrStatus.match(/^(\d{1,2}):(\d{2})$/);
    let kickoffIso = `${dateStr}T12:00:00${timezoneOffset}`;
    if (timeMatch) {
      const hh = timeMatch[1].padStart(2, '0');
      const mm = timeMatch[2].padStart(2, '0');
      const parsed = Date.parse(`${dateStr}T${hh}:${mm}:00${timezoneOffset}`);
      kickoffIso = Number.isFinite(parsed)
        ? new Date(parsed).toISOString()
        : `${dateStr}T${hh}:${mm}:00${timezoneOffset}`;
    } else {
      const parsedFallback = Date.parse(kickoffIso);
      if (Number.isFinite(parsedFallback)) kickoffIso = new Date(parsedFallback).toISOString();
    }

    const { homeGoals, awayGoals } = parseScorePair(scoreText);
    seenIds.add(matchId);

    results.push({
      matchId,
      competition: currentComp.competition,
      country: currentComp.country,
      leagueName: currentComp.leagueName,
      standingsPath: currentStandingsPath,
      matchPath,
      homeTeam: teams.homeTeam,
      awayTeam: teams.awayTeam,
      kickoffIso,
      matchStatus,
      homeGoals,
      awayGoals,
    });
  }

  return results;
}

/**
 * Parses a real Flashscore.mobi standings table (/standings/{id1}/{id2}/)
 * into real per-match GF/GA goal averages and league scoring tempo.
 */
export function parseFlashscoreStandingsHtml(html: string): FlashscoreStandingsTable | null {
  if (!html || typeof html !== 'string') return null;
  const tblMatch = html.match(/<table[^>]*class="[^"]*standings[^"]*"[^>]*>([\s\S]*?)<\/table>/i);
  if (!tblMatch) return null;
  const tbodyMatch = tblMatch[1].match(/<tbody[^>]*>([\s\S]*?)<\/tbody>/i);
  const bodyHtml = tbodyMatch ? tbodyMatch[1] : tblMatch[1];

  const rowRegex = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  const cellRegex = /<td[^>]*>([\s\S]*?)<\/td>/gi;
  const teamsByNormName = new Map<string, FlashscoreTeamStanding>();
  let totalGoals = 0;
  let totalPlayed = 0;

  let rm: RegExpExecArray | null;
  while ((rm = rowRegex.exec(bodyHtml)) !== null) {
    const cells: string[] = [];
    let cm: RegExpExecArray | null;
    cellRegex.lastIndex = 0;
    while ((cm = cellRegex.exec(rm[1])) !== null) {
      cells.push(stripTags(cm[1]));
    }
    // Expected columns: [#, Team, MP, W, D, L, GF:GA, Pts]
    if (cells.length < 7) continue;
    const teamName = cells[1];
    const played = Number.parseInt(cells[2], 10);
    const goalsPair = cells[6].match(/(\d+)\s*:\s*(\d+)/);
    if (!teamName || !Number.isFinite(played) || played <= 0 || !goalsPair) continue;

    const gf = Number.parseInt(goalsPair[1], 10);
    const ga = Number.parseInt(goalsPair[2], 10);
    const norm = normalizeTeamName(teamName);
    if (!norm) continue;

    totalGoals += gf;
    totalPlayed += played;

    teamsByNormName.set(norm, {
      teamName,
      played,
      goalsFor: gf,
      goalsAgainst: ga,
      avgScored: gf / played,
      avgConceded: ga / played,
    });
  }

  if (teamsByNormName.size === 0 || totalPlayed === 0) return null;
  const leagueAvgGoals = Math.min(4.2, Math.max(1.6, (totalGoals / totalPlayed) * 2.0));
  return { leagueAvgGoals, teamsByNormName };
}

/**
 * Fallback parser for Tavily Extract / Search markdown/plain text snippets from flashscore.mobi
 * when direct HTML fetch is unavailable.
 */
export function parseFlashscoreTavilyText(
  text: string,
  dateStr: string,
  timezoneOffset = '+01:00'
): FlashscoreParsedFixture[] {
  if (!text || typeof text !== 'string') return [];
  const lines = text.split(/\r?\n/);
  const results: FlashscoreParsedFixture[] = [];
  const seenKey = new Set<string>();
  let currentComp = { competition: 'Global Football', country: '', leagueName: 'Global Football' };

  for (const rawLine of lines) {
    const line = rawLine.replace(/^#+\s*/, '').replace(/\*+/g, '').trim();
    if (!line) continue;

    const compHeader = line.match(/^([A-Z][A-Z\s&'.-]{2,26}):\s*([A-Za-z0-9].{2,60})$/);
    if (compHeader && !/^\d{1,2}:\d{2}/.test(line)) {
      currentComp = formatCompetitionLabel(`${compHeader[1]}: ${compHeader[2]}`);
      continue;
    }

    // Match pattern: "13:30 Laci - Skenderbeu" or "13:30 Laci - Skenderbeu 2-1"
    const matchLine = line.match(/^(\d{1,2}:\d{2})\s+(.+?)\s+[-–]\s+(.+?)(?:\s+(\d+\s*[-:]\s*\d+))?$/);
    if (!matchLine) continue;
    const [hh, mm] = matchLine[1].split(':');
    const homeTeam = matchLine[2].replace(/\[.*?\]|\(.*?\)/g, '').trim();
    const awayTeam = matchLine[3].replace(/\[.*?\]|\(.*?\)/g, '').replace(/\s+-\s*$/, '').trim();
    if (homeTeam.length < 2 || awayTeam.length < 2) continue;

    const key = `${dateStr}_${normalizeTeamName(homeTeam)}_${normalizeTeamName(awayTeam)}`;
    if (seenKey.has(key)) continue;
    seenKey.add(key);

    const parsedKo = Date.parse(`${dateStr}T${hh.padStart(2, '0')}:${mm}:00${timezoneOffset}`);
    const kickoffIso = Number.isFinite(parsedKo)
      ? new Date(parsedKo).toISOString()
      : `${dateStr}T${hh.padStart(2, '0')}:${mm}:00${timezoneOffset}`;
    const score = matchLine[4] ? parseScorePair(matchLine[4]) : { homeGoals: null, awayGoals: null };

    results.push({
      matchId: `tv_${key.replace(/[^a-z0-9_]/gi, '').slice(0, 48)}`,
      competition: currentComp.competition,
      country: currentComp.country,
      leagueName: currentComp.leagueName,
      standingsPath: null,
      matchPath: null,
      homeTeam,
      awayTeam,
      kickoffIso,
      matchStatus: score.homeGoals != null && score.awayGoals != null ? 'FINISHED' : 'SCHEDULED',
      homeGoals: score.homeGoals,
      awayGoals: score.awayGoals,
    });
  }

  return results;
}

export interface FlashscoreH2hTeamForm {
  played: number;
  avgScored: number;
  avgConceded: number;
  form: string;
  scoresSummary: string;
}

export interface FlashscoreH2hParsed {
  homeForm: FlashscoreH2hTeamForm | null;
  awayForm: FlashscoreH2hTeamForm | null;
  h2hSummary: string;
}

function parseH2hSectionStats(
  sectionHtml: string,
  targetTeam: string
): FlashscoreH2hTeamForm | null {
  const rowRegex = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  const rows: Array<{ score: { homeGoals: number; awayGoals: number }; home: string; away: string }> = [];

  let rm: RegExpExecArray | null;
  while ((rm = rowRegex.exec(sectionHtml)) !== null) {
    const tr = rm[1];
    const cleanText = stripTags(tr.replace(/<!--[\s\S]*?-->/g, ' '));
    const m = cleanText.match(/(\d{2}\.\d{2}\.\d{4})\s+(.+?)\s+[-–]\s+(.+?)\s+(\d+)\s*[-:]\s*(\d+)/);
    if (!m) continue;
    rows.push({
      home: m[2].trim(),
      away: m[3].trim(),
      score: { homeGoals: Number(m[4]), awayGoals: Number(m[5]) },
    });
    if (rows.length >= 6) break;
  }
  if (rows.length < 2) return null;

  const normTarget = normalizeTeamName(targetTeam);
  let totalGf = 0;
  let totalGa = 0;
  const formChars: string[] = [];
  const scoreParts: string[] = [];

  for (const r of rows) {
    const normH = normalizeTeamName(r.home);
    const normA = normalizeTeamName(r.away);
    const isHome =
      normH === normTarget ||
      (normTarget.length >= 4 && (normH.includes(normTarget) || normTarget.includes(normH)));
    const isAway =
      !isHome &&
      (normA === normTarget ||
        (normTarget.length >= 4 && (normA.includes(normTarget) || normTarget.includes(normA))));
    if (!isHome && !isAway) continue;

    const gf = isHome ? r.score.homeGoals : r.score.awayGoals;
    const ga = isHome ? r.score.awayGoals : r.score.homeGoals;
    totalGf += gf;
    totalGa += ga;
    formChars.push(gf > ga ? 'W' : gf < ga ? 'L' : 'D');
    scoreParts.push(`${gf}-${ga}`);
  }

  if (formChars.length < 2) return null;
  return {
    played: formChars.length,
    avgScored: totalGf / formChars.length,
    avgConceded: totalGa / formChars.length,
    form: formChars.slice(0, 5).reverse().join(''),
    scoresSummary: scoreParts.slice(0, 5).join(', '),
  };
}

/**
 * Parses Flashscore.mobi /match/{id}/?s=2&t=h2h into real recent-form goal averages.
 */
export function parseFlashscoreH2hHtml(
  html: string,
  homeTeam: string,
  awayTeam: string
): FlashscoreH2hParsed | null {
  if (!html || typeof html !== 'string') return null;
  const sections = html.split(/<h4[^>]*>/i).slice(1);
  if (sections.length === 0) return null;

  let homeForm: FlashscoreH2hTeamForm | null = null;
  let awayForm: FlashscoreH2hTeamForm | null = null;
  const h2hScores: string[] = [];

  for (const sec of sections) {
    const closeIdx = sec.indexOf('</h4>');
    if (closeIdx < 0) continue;
    const heading = stripTags(sec.slice(0, closeIdx));
    const body = sec.slice(closeIdx + 5);
    const tblMatch = body.match(/<table[^>]*class="[^"]*h2h[^"]*"[^>]*>([\s\S]*?)<\/table>/i);
    if (!tblMatch) continue;

    if (/^Last matches:/i.test(heading)) {
      const teamLabel = heading.replace(/^Last matches:\s*/i, '').trim();
      const normLabel = normalizeTeamName(teamLabel);
      const normHome = normalizeTeamName(homeTeam);
      const normAway = normalizeTeamName(awayTeam);
      const isHomeSec =
        !homeForm &&
        (normLabel === normHome ||
          (normHome.length >= 4 && (normLabel.includes(normHome) || normHome.includes(normLabel))));
      const isAwaySec =
        !awayForm &&
        !isHomeSec &&
        (normLabel === normAway ||
          (normAway.length >= 4 && (normLabel.includes(normAway) || normAway.includes(normLabel))));
      if (isHomeSec) homeForm = parseH2hSectionStats(tblMatch[1], homeTeam);
      else if (isAwaySec) awayForm = parseH2hSectionStats(tblMatch[1], awayTeam);
    } else if (/Head-to-head/i.test(heading)) {
      const scoreMatches = tblMatch[1].matchAll(/<b>(\d+\s*[-:]\s*\d+)<\/b>/gi);
      for (const sm of scoreMatches) {
        h2hScores.push(sm[1].replace(/\s+/g, ''));
        if (h2hScores.length >= 4) break;
      }
    }
  }

  if (!homeForm && !awayForm && h2hScores.length === 0) return null;
  const parts: string[] = [];
  if (homeForm) parts.push(`${homeTeam} last ${homeForm.played}: ${homeForm.form} (${homeForm.avgScored.toFixed(1)} GF / ${homeForm.avgConceded.toFixed(1)} GA)`);
  if (awayForm) parts.push(`${awayTeam} last ${awayForm.played}: ${awayForm.form} (${awayForm.avgScored.toFixed(1)} GF / ${awayForm.avgConceded.toFixed(1)} GA)`);
  if (h2hScores.length > 0) parts.push(`H2H: ${h2hScores.join(', ')}`);

  return {
    homeForm,
    awayForm,
    h2hSummary: parts.join(' · '),
  };
}

export interface FlashscoreLineupPlayer {
  name: string;
  shirtNumber: number | null;
}

export interface FlashscoreLineupsParsed {
  homeTeamHeader: string | null;
  awayTeamHeader: string | null;
  homePlayers: FlashscoreLineupPlayer[];
  awayPlayers: FlashscoreLineupPlayer[];
}

function slugToFullPlayerName(href: string, fallback: string): string {
  const m = href.match(/\/player\/([^/]+)\//i);
  if (!m) return fallback;
  const parts = m[1]
    .split('-')
    .map((p) => p.trim())
    .filter((p) => p.length > 0 && !/^\d+$/.test(p));
  if (parts.length < 2) return fallback;
  // Flashscore profile slugs are usually "surname-firstname" (e.g. akanji-manuel -> Manuel Akanji)
  const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
  const reordered = parts.length === 2 ? [parts[1], parts[0]] : parts;
  return reordered.map(cap).join(' ');
}

/**
 * Parses Flashscore.mobi /match/{id}/?s=2&t=lineups into real starting XI player lists.
 */
export function parseFlashscoreLineupsHtml(html: string): FlashscoreLineupsParsed | null {
  if (!html || typeof html !== 'string') return null;
  const start = html.indexOf('id="detail-tab-content"');
  if (start < 0) return null;
  const content = html.slice(start);

  const blockRegex = /<h4[^>]*>([\s\S]*?)<\/h4>\s*<table[^>]*class="[^"]*lineup[^"]*"[^>]*>([\s\S]*?)<\/table>/gi;
  const teams: Array<{ header: string; players: FlashscoreLineupPlayer[] }> = [];

  let bm: RegExpExecArray | null;
  while ((bm = blockRegex.exec(content)) !== null) {
    const header = stripTags(bm[1]);
    if (/substitute|coach|missing/i.test(header)) continue;
    const rowRegex = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
    const players: FlashscoreLineupPlayer[] = [];
    let rm: RegExpExecArray | null;
    while ((rm = rowRegex.exec(bm[2])) !== null) {
      const numMatch = rm[1].match(/class="[^"]*number[^"]*"[^>]*>\s*(\d+)/i);
      const linkMatch = rm[1].match(/<a[^>]*href="([^"]*\/player\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
      const rawName = linkMatch ? stripTags(linkMatch[2]) : stripTags(rm[1].replace(/<td[^>]*number[^>]*>[\s\S]*?<\/td>/i, ''));
      if (!rawName || rawName.length < 2) continue;
      const fullName = linkMatch ? slugToFullPlayerName(linkMatch[1], rawName) : rawName;
      players.push({
        name: fullName,
        shirtNumber: numMatch ? Number(numMatch[1]) : null,
      });
    }
    if (players.length >= 7) {
      teams.push({ header, players: players.slice(0, 15) });
    }
    if (teams.length >= 2) break;
  }

  if (teams.length < 2) return null;
  return {
    homeTeamHeader: teams[0].header || null,
    awayTeamHeader: teams[1].header || null,
    homePlayers: teams[0].players,
    awayPlayers: teams[1].players,
  };
}

export interface FlashscoreMatchStatsParsed {
  homeXg: number | null;
  awayXg: number | null;
  homeShotsTotal: number | null;
  awayShotsTotal: number | null;
  homeShotsOnTarget: number | null;
  awayShotsOnTarget: number | null;
  homePossession: number | null;
  awayPossession: number | null;
  homeYellowCards: number | null;
  awayYellowCards: number | null;
  homeRedCards: number | null;
  awayRedCards: number | null;
}

/**
 * Parses Flashscore.mobi /match/{id}/?s=2&t=stats (Expected goals xG, shots, possession, cards).
 */
export function parseFlashscoreStatsHtml(html: string): FlashscoreMatchStatsParsed | null {
  if (!html || typeof html !== 'string') return null;
  const simpleBlockRegex =
    /wcl-value_[^>]*>([\d.]+%?)<\/div>[\s\S]{0,400}?wcl-name_[^>]*>([^<]+)<\/span>[\s\S]{0,400}?wcl-awayValue_[^>]*>[\s\S]{0,180}?>([\d.]+%?)<\/div>/gi;

  const map = new Map<string, [number, number]>();
  let sm: RegExpExecArray | null;
  while ((sm = simpleBlockRegex.exec(html)) !== null) {
    const label = decodeHtmlEntities(sm[2]).toLowerCase().trim();
    const hVal = Number.parseFloat(sm[1]);
    const aVal = Number.parseFloat(sm[3]);
    if (Number.isFinite(hVal) && Number.isFinite(aVal) && !map.has(label)) {
      map.set(label, [hVal, aVal]);
    }
  }

  if (map.size === 0) return null;
  const pick = (keys: string[], exclude: string[] = []): [number | null, number | null] => {
    for (const k of keys) {
      for (const [label, pair] of map.entries()) {
        if (exclude.some((ex) => label.includes(ex))) continue;
        if (label.includes(k)) return [pair[0], pair[1]];
      }
    }
    return [null, null];
  };

  const [homeXg, awayXg] = pick(['expected goals']);
  const [homeShotsOnTarget, awayShotsOnTarget] = pick(['shots on target', 'shots on goal']);
  const [homeShotsTotal, awayShotsTotal] = pick(['total shots', 'goal attempts', 'shots'], ['on target', 'on goal', 'off target', 'blocked', 'inside', 'outside']);
  const [homePossession, awayPossession] = pick(['ball possession', 'possession']);
  const [homeYellowCards, awayYellowCards] = pick(['yellow cards']);
  const [homeRedCards, awayRedCards] = pick(['red cards']);

  if (
    homeXg == null &&
    homeShotsTotal == null &&
    homeShotsOnTarget == null &&
    homePossession == null &&
    homeYellowCards == null &&
    homeRedCards == null
  ) {
    return null;
  }

  return {
    homeXg,
    awayXg,
    homeShotsTotal,
    awayShotsTotal,
    homeShotsOnTarget,
    awayShotsOnTarget,
    homePossession,
    awayPossession,
    homeYellowCards,
    awayYellowCards,
    homeRedCards,
    awayRedCards,
  };
}

export interface FlashscoreIncident {
  minute: string;
  kind: 'YELLOW_CARD' | 'SECOND_YELLOW' | 'RED_CARD' | 'GOAL';
  playerName: string;
  assistName: string | null;
  teamAbbr: string | null;
  isOwnGoal: boolean;
}

/**
 * Parses Flashscore.mobi /match/{id}/ Summary incidents (goals, assists, yellow/red cards)
 * for zero-quota settlement when API-Football is exhausted.
 */
export function parseFlashscoreSummaryIncidentsHtml(html: string): FlashscoreIncident[] {
  if (!html || typeof html !== 'string') return [];
  const start = html.indexOf('id="detail-tab-content"');
  if (start < 0) return [];
  const content = html.slice(start);
  const incRegex = /<div class="incident soccer">([\s\S]*?)<\/div>/gi;
  const incidents: FlashscoreIncident[] = [];

  let m: RegExpExecArray | null;
  while ((m = incRegex.exec(content)) !== null) {
    const chunk = m[1];
    const timeMatch = chunk.match(/class="i-field time"[^>]*>([\s\S]*?)<\/p>/i);
    const iconMatch = chunk.match(/class="i-field icon ([^"]+)"/i);
    if (!iconMatch) continue;
    const iconClass = iconMatch[1].toLowerCase();
    let kind: FlashscoreIncident['kind'] | null = null;
    if (iconClass.includes('yr-card')) kind = 'SECOND_YELLOW';
    else if (iconClass.includes('r-card')) kind = 'RED_CARD';
    else if (iconClass.includes('y-card')) kind = 'YELLOW_CARD';
    else if (iconClass.includes('ball')) kind = 'GOAL';
    if (!kind) continue;

    const minute = timeMatch ? stripTags(timeMatch[1]) : '';
    const remainder = stripTags(chunk.replace(/<p[^>]*>[\s\S]*?<\/p>/gi, ' ')).trim();
    if (!remainder) continue;

    const teamMatch = remainder.match(/\[([A-Z0-9]{2,5})\]\s*$/i);
    const teamAbbr = teamMatch ? teamMatch[1].toUpperCase() : null;
    const withoutTeam = teamMatch ? remainder.slice(0, teamMatch.index).trim() : remainder;
    const isOwnGoal = /\(Own goal\)|\bOG\b/i.test(withoutTeam);

    let playerName = withoutTeam;
    let assistName: string | null = null;
    if (kind === 'GOAL') {
      const paren = withoutTeam.match(/^([^(]+?)\s*\(([^)]+)\)/);
      if (paren) {
        playerName = paren[1].trim();
        const inside = paren[2].trim();
        if (inside && !/own goal|penalty|pen\./i.test(inside)) {
          assistName = inside;
        }
      }
    } else {
      playerName = withoutTeam.replace(/\([^)]*\)/g, '').trim();
    }

    if (!playerName || playerName.length < 2) continue;
    incidents.push({
      minute,
      kind,
      playerName,
      assistName,
      teamAbbr,
      isOwnGoal,
    });
  }

  return incidents;
}

export interface FlashscoreLive1x2Odds {
  homeOdds: number;
  drawOdds: number;
  awayOdds: number;
  bookmakerName: string;
}

/**
 * Parses live pre-match / match-page 1X2 bookmaker odds from https://www.flashscore.mobi/match/{id}/
 * Example HTML:
 *   <p class="p-set odds-detail ..."><a>2.26</a> | <a>2.96</a> | <a>3.04</a></p>
 *   <p class="p-set advert-detail ...">Odds provided by 1xBet - <a>Bet now</a>!</p>
 */
export function parseFlashscoreMatch1x2Odds(html: string): FlashscoreLive1x2Odds | null {
  if (!html || typeof html !== 'string') return null;
  const oddsBlockRegex = /<p[^>]*class="[^"]*\bodds-detail\b[^"]*"[^>]*>([\s\S]*?)<\/p>/gi;
  let blockMatch: RegExpExecArray | null;
  let parsedTriple: [number, number, number] | null = null;

  while ((blockMatch = oddsBlockRegex.exec(html)) !== null) {
    const clean = stripTags(blockMatch[1]);
    const triple = clean.match(/(\d+(?:\.\d+)?)\s*\|\s*(\d+(?:\.\d+)?)\s*\|\s*(\d+(?:\.\d+)?)/);
    if (!triple) continue;
    const h = Number.parseFloat(triple[1]);
    const d = Number.parseFloat(triple[2]);
    const a = Number.parseFloat(triple[3]);
    if (
      Number.isFinite(h) &&
      Number.isFinite(d) &&
      Number.isFinite(a) &&
      h >= 1.02 &&
      h <= 60 &&
      d >= 1.05 &&
      d <= 40 &&
      a >= 1.02 &&
      a <= 60
    ) {
      parsedTriple = [h, d, a];
      break;
    }
  }

  if (!parsedTriple) return null;

  let bookmakerName = '1xBet';
  const advertMatch = html.match(/<p[^>]*class="[^"]*\badvert-detail\b[^"]*"[^>]*>([\s\S]*?)<\/p>/i);
  if (advertMatch) {
    const cleanAdv = stripTags(advertMatch[1]);
    const bmMatch = cleanAdv.match(/Odds provided by\s+([A-Za-z0-9._\s-]{2,32}?)(?:\s*-\s*Bet\b|\s*$)/i);
    if (bmMatch && bmMatch[1].trim()) {
      bookmakerName = bmMatch[1].trim();
    }
  }

  return {
    homeOdds: parsedTriple[0],
    drawOdds: parsedTriple[1],
    awayOdds: parsedTriple[2],
    bookmakerName,
  };
}
