import { normalizeTeamName, teamsEquivalent } from './fixtureFusion';
import { parseApiAnythingJsonEnvelope } from './apiAnythingAdapter';

export interface EspnTeamNewsItem {
  headline: string;
  summary: string;
  publishedIso: string | null;
  isManagerOrTactics: boolean;
  sourceUrl?: string | null;
}

export interface EspnMatchSummaryIntel {
  espnEventId: string;
  homeFormation: string | null;
  awayFormation: string | null;
  homeStarters: string[];
  awayStarters: string[];
  newsItems: EspnTeamNewsItem[];
  h2hSummary: string | null;
  recentFormSummary: string | null;
}

export interface Three65GameTacticalParsed {
  gameId: string;
  homeFormation: string | null;
  awayFormation: string | null;
  homeLineupStatus: string | null;
  awayLineupStatus: string | null;
  refereeName: string | null;
  homeStarters: string[];
  awayStarters: string[];
}

export interface ScoreBatProbeResult {
  ok: boolean;
  blocked: boolean;
  reason: string | null;
  previewSummary: string | null;
}

export interface MatchTacticalContext {
  homeFormation: string | null;
  awayFormation: string | null;
  managerNews: string[];
  clubNews: string[];
  scorebatPreviewSummary: string | null;
  tacticalDigest: string | null;
}

const VALID_FORMATION_RE = /^\d-\d(?:-\d){1,3}$/;
const MANAGER_TACTICS_RE =
  /\b(manager|head coach|coach|boss|caretaker|interim|sacked|appointed|tactic|tactical|formation|line-?up|rotation|pressing|low[- ]block|back (?:three|four|five)|high line|set[- ]piece|injur|ruled out|doubtful|return(?:s|ed|ing)?|fitness|suspend|ban(?:ned)?|starting xi|bench|drop(?:ped)?|start(?:s|ing)?)\b/i;

const CHALLENGE_MARKERS_RE =
  /(security check\s*[—–-]\s*scorebat|just a moment|attention required|cf-chl-|turnstile|verify you are human|checking your browser|enable javascript and cookies|access denied|captcha|ddos-guard|bot verification)/i;

const SKIP_TEAM_TOKENS = new Set([
  'fc', 'afc', 'sc', 'cf', 'ac', 'sv', 'fk', 'sk', 'nk', 'bk', 'if',
  'utd', 'united', 'city', 'town', 'rovers', 'athletic', 'albion', 'county',
  'wanderers', 'hotspur', 'sporting', 'real', 'club', 'de', 'la', 'el',
]);

function stripHtmlAndWhitespace(raw: string): string {
  return String(raw || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanFormation(raw: unknown): string | null {
  const s = String(raw ?? '')
    .trim()
    .replace(/\s+/g, '');
  if (!VALID_FORMATION_RE.test(s)) return null;
  return s;
}

function teamMatchTokens(teamName: string): string[] {
  const norm = normalizeTeamName(teamName);
  if (!norm) return [];
  const rawTokens = norm.split(' ').filter((t) => t.length >= 4 && !SKIP_TEAM_TOKENS.has(t));
  if (rawTokens.length > 0) return rawTokens;
  return norm.length >= 4 ? [norm] : [];
}

function textMentionsTeam(textLower: string, teamName: string): boolean {
  const tokens = teamMatchTokens(teamName);
  if (tokens.length === 0) return false;
  return tokens.every((tok) => textLower.includes(tok));
}

function isFreshArticle(publishedRaw: unknown, maxAgeDays = 14): { iso: string | null; fresh: boolean } {
  if (typeof publishedRaw !== 'string' || !publishedRaw.trim()) {
    return { iso: null, fresh: true };
  }
  const ms = Date.parse(publishedRaw);
  if (!Number.isFinite(ms)) return { iso: null, fresh: true };
  const ageMs = Date.now() - ms;
  return {
    iso: new Date(ms).toISOString(),
    fresh: ageMs <= maxAgeDays * 86_400_000,
  };
}

/**
 * Filters live ESPN soccer news articles down to club-relevant manager, coaching,
 * tactical, injury, lineup, and rotation briefings. Never reads stale roster.coach.
 */
export function parseEspnLeagueNews(
  json: unknown,
  homeTeam: string,
  awayTeam: string,
  maxItems = 5
): EspnTeamNewsItem[] {
  if (!json || typeof json !== 'object') return [];
  const articles = Array.isArray((json as { articles?: unknown[] }).articles)
    ? (json as { articles: unknown[] }).articles
    : [];
  const out: EspnTeamNewsItem[] = [];
  const seen = new Set<string>();

  for (const item of articles) {
    if (!item || typeof item !== 'object') continue;
    const art = item as Record<string, unknown>;
    const headline = stripHtmlAndWhitespace(String(art.headline ?? '')).slice(0, 140);
    if (headline.length < 10) continue;
    const dedupeKey = headline.toLowerCase();
    if (seen.has(dedupeKey)) continue;

    const description = stripHtmlAndWhitespace(String(art.description ?? '')).slice(0, 180);
    const categoriesText = Array.isArray(art.categories)
      ? art.categories
          .map((c) => (c && typeof c === 'object' ? String((c as Record<string, unknown>).description ?? '') : ''))
          .join(' ')
      : '';
    const hayLower = `${headline} ${description} ${categoriesText}`.toLowerCase();

    const mentionsHome = textMentionsTeam(hayLower, homeTeam);
    const mentionsAway = textMentionsTeam(hayLower, awayTeam);
    if (!mentionsHome && !mentionsAway) continue;

    const { iso, fresh } = isFreshArticle(art.published, 14);
    if (!fresh) continue;

    const isManagerOrTactics = MANAGER_TACTICS_RE.test(`${headline} ${description}`);
    seen.add(dedupeKey);

    const webUrl =
      art.links &&
      typeof art.links === 'object' &&
      (art.links as Record<string, unknown>).web &&
      typeof (art.links as Record<string, unknown>).web === 'object'
        ? String(((art.links as Record<string, unknown>).web as Record<string, unknown>).href ?? '').trim() || null
        : null;

    out.push({
      headline,
      summary: description,
      publishedIso: iso,
      isManagerOrTactics,
      sourceUrl: webUrl && /^https:\/\//i.test(webUrl) ? webUrl : null,
    });
  }

  // Prioritize manager/tactical/injury/lineup items over generic transfer rumors
  out.sort((a, b) => Number(b.isManagerOrTactics) - Number(a.isManagerOrTactics));
  return out.slice(0, maxItems);
}

/**
 * Extracts verified tactical formations, starters, match-linked news, H2H, and recent form
 * from ESPN's public soccer `/summary?event={id}` endpoint.
 * Explicitly ignores any `coach` / `coaches` arrays because ESPN's soccer roster API
 * serves stale historical managers (e.g., Dalglish/Rogers/Klopp for Liverpool).
 */
export function parseEspnMatchSummary(
  json: unknown,
  homeTeam: string,
  awayTeam: string,
  espnEventId = ''
): EspnMatchSummaryIntel | null {
  if (!json || typeof json !== 'object') return null;
  const root = json as Record<string, unknown>;

  let homeFormation: string | null = null;
  let awayFormation: string | null = null;
  const homeStarters: string[] = [];
  const awayStarters: string[] = [];

  if (Array.isArray(root.rosters)) {
    for (const rRaw of root.rosters) {
      if (!rRaw || typeof rRaw !== 'object') continue;
      const r = rRaw as Record<string, unknown>;
      const tObj = (r.team && typeof r.team === 'object' ? r.team : {}) as Record<string, unknown>;
      const teamName = String(tObj.displayName ?? tObj.shortDisplayName ?? tObj.name ?? '').trim();
      const formation = cleanFormation(r.formation);
      const isHomeSide =
        r.homeAway === 'home' || (teamName ? teamsEquivalent(teamName, homeTeam) : false);
      const isAwaySide =
        r.homeAway === 'away' || (teamName ? teamsEquivalent(teamName, awayTeam) : false);

      const starters: string[] = [];
      if (Array.isArray(r.roster)) {
        for (const pRaw of r.roster) {
          if (!pRaw || typeof pRaw !== 'object') continue;
          const p = pRaw as Record<string, unknown>;
          if (p.starter !== true) continue;
          const ath = (p.athlete && typeof p.athlete === 'object' ? p.athlete : {}) as Record<string, unknown>;
          const nm = String(ath.displayName ?? ath.shortName ?? '').trim();
          if (nm) starters.push(nm);
        }
      }

      if (isHomeSide && !isAwaySide) {
        if (formation && !homeFormation) homeFormation = formation;
        if (starters.length > 0 && homeStarters.length === 0) homeStarters.push(...starters.slice(0, 11));
      } else if (isAwaySide && !isHomeSide) {
        if (formation && !awayFormation) awayFormation = formation;
        if (starters.length > 0 && awayStarters.length === 0) awayStarters.push(...starters.slice(0, 11));
      }
    }
  }

  // Match-linked news articles + preview article (safe even if team tokens are abbreviated)
  const newsItems: EspnTeamNewsItem[] = [];
  const seen = new Set<string>();
  const pushItem = (headlineRaw: unknown, descRaw: unknown, publishedRaw: unknown) => {
    const headline = stripHtmlAndWhitespace(String(headlineRaw ?? '')).slice(0, 140);
    if (headline.length < 10) return;
    const key = headline.toLowerCase();
    if (seen.has(key)) return;
    const { iso, fresh } = isFreshArticle(publishedRaw, 14);
    if (!fresh) return;
    seen.add(key);
    const summary = stripHtmlAndWhitespace(String(descRaw ?? '')).slice(0, 180);
    newsItems.push({
      headline,
      summary,
      publishedIso: iso,
      isManagerOrTactics: MANAGER_TACTICS_RE.test(`${headline} ${summary}`),
    });
  };

  if (root.article && typeof root.article === 'object') {
    const art = root.article as Record<string, unknown>;
    pushItem(art.headline, art.description, art.published);
  }
  const newsObj = (root.news && typeof root.news === 'object' ? root.news : null) as Record<string, unknown> | null;
  if (newsObj && Array.isArray(newsObj.articles)) {
    for (const a of newsObj.articles.slice(0, 8)) {
      if (!a || typeof a !== 'object') continue;
      const art = a as Record<string, unknown>;
      pushItem(art.headline, art.description, art.published);
    }
  }

  let h2hSummary: string | null = null;
  if (Array.isArray(root.seasonseries) && root.seasonseries.length > 0) {
    const s0 = root.seasonseries[0] as Record<string, unknown>;
    const summaryTxt = stripHtmlAndWhitespace(String(s0.summary ?? s0.title ?? ''));
    if (summaryTxt) h2hSummary = summaryTxt.slice(0, 160);
  }

  let recentFormSummary: string | null = null;
  if (Array.isArray(root.lastFiveGames) && root.lastFiveGames.length > 0) {
    const bits: string[] = [];
    for (const gRaw of root.lastFiveGames.slice(0, 2)) {
      if (!gRaw || typeof gRaw !== 'object') continue;
      const g = gRaw as Record<string, unknown>;
      const tObj = (g.team && typeof g.team === 'object' ? g.team : {}) as Record<string, unknown>;
      const tName = String(tObj.displayName ?? tObj.shortDisplayName ?? '').trim();
      const evs = Array.isArray(g.events) ? g.events : [];
      const seq = evs
        .slice(-5)
        .map((e) => (e && typeof e === 'object' ? String((e as Record<string, unknown>).gameResult ?? '').toUpperCase() : ''))
        .filter((r) => r === 'W' || r === 'D' || r === 'L')
        .join('');
      if (tName && seq) bits.push(`${tName} ${seq}`);
    }
    if (bits.length > 0) recentFormSummary = `Recent L5: ${bits.join(' · ')}`;
  }

  newsItems.sort((a, b) => Number(b.isManagerOrTactics) - Number(a.isManagerOrTactics));

  return {
    espnEventId: String(espnEventId || ''),
    homeFormation,
    awayFormation,
    homeStarters,
    awayStarters,
    newsItems: newsItems.slice(0, 5),
    h2hSummary,
    recentFormSummary,
  };
}

/**
 * Parses tactical formations, lineup status, officials/referee, and starting XI from
 * an api-anything `365scores/getGame` response.
 */
export function parse365ScoresGameTactical(rawText: string): Three65GameTacticalParsed | null {
  const env = parseApiAnythingJsonEnvelope(rawText);
  if (!env.ok || !env.parsed || typeof env.parsed !== 'object' || Array.isArray(env.parsed)) {
    return null;
  }
  const root = env.parsed as Record<string, unknown>;
  const data = (root.data && typeof root.data === 'object' && !Array.isArray(root.data)
    ? root.data
    : root) as Record<string, unknown>;

  const gameId = String(data.id ?? '').trim();
  const homeId = data.homeId !== undefined ? String(data.homeId) : '';
  const awayId = data.awayId !== undefined ? String(data.awayId) : '';
  const homeFormation = cleanFormation(data.homeFormation);
  const awayFormation = cleanFormation(data.awayFormation);
  const homeLineupStatus =
    typeof data.homeLineupStatus === 'string' && data.homeLineupStatus.trim()
      ? data.homeLineupStatus.trim()
      : null;
  const awayLineupStatus =
    typeof data.awayLineupStatus === 'string' && data.awayLineupStatus.trim()
      ? data.awayLineupStatus.trim()
      : null;

  let refereeName: string | null = null;
  if (Array.isArray(data.officials)) {
    for (const off of data.officials) {
      if (!off || typeof off !== 'object') continue;
      const nm = String((off as Record<string, unknown>).name ?? '').trim();
      if (nm.length >= 3) {
        refereeName = nm;
        break;
      }
    }
  } else if (typeof data.officials === 'string' && data.officials.trim().length >= 3) {
    refereeName = data.officials.split(',')[0].trim();
  }

  const homeStarters: string[] = [];
  const awayStarters: string[] = [];
  if (Array.isArray(data.players)) {
    for (const pRaw of data.players) {
      if (!pRaw || typeof pRaw !== 'object') continue;
      const p = pRaw as Record<string, unknown>;
      const name = String(p.name ?? p.shortName ?? '').trim();
      if (!name) continue;
      const isBench = p.starter === false || /bench|sub/i.test(String(p.role ?? p.status ?? ''));
      if (isBench) continue;
      const tid = p.teamId !== undefined ? String(p.teamId) : '';
      if (homeId && tid === homeId && homeStarters.length < 11) {
        homeStarters.push(name);
      } else if (awayId && tid === awayId && awayStarters.length < 11) {
        awayStarters.push(name);
      }
    }
  }

  if (!homeFormation && !awayFormation && !refereeName && homeStarters.length === 0 && awayStarters.length === 0) {
    return null;
  }

  return {
    gameId,
    homeFormation,
    awayFormation,
    homeLineupStatus,
    awayLineupStatus,
    refereeName,
    homeStarters,
    awayStarters,
  };
}

/**
 * Returns true if ScoreBat output looks like an anti-bot challenge, empty response,
 * or non-preview error page so it never pollutes agent prompts or evidence claims.
 */
export function detectScoreBatChallengeOrNoise(rawText: string): {
  blocked: boolean;
  reason: string | null;
} {
  const txt = String(rawText || '').trim();
  if (!txt || txt.length < 40) {
    return { blocked: true, reason: 'EMPTY_RESPONSE' };
  }
  if (CHALLENGE_MARKERS_RE.test(txt)) {
    return { blocked: true, reason: 'ANTI_BOT_CHALLENGE' };
  }
  return { blocked: false, reason: null };
}

/**
 * Safely extracts a clean preview sentence from a public ScoreBat response returned by
 * `api-anything`, strictly verifying both anti-bot absence and match-team relevance.
 */
export function parseScoreBatPublicPreview(
  rawText: string,
  homeTeam: string,
  awayTeam: string
): ScoreBatProbeResult {
  const check = detectScoreBatChallengeOrNoise(rawText);
  if (check.blocked) {
    return { ok: false, blocked: true, reason: check.reason, previewSummary: null };
  }

  // Handle JSON envelopes from api-anything if structured
  const trimmed = rawText.trim();
  if (/^\s*[{[]/.test(trimmed)) {
    const env = parseApiAnythingJsonEnvelope(trimmed);
    if (!env.ok || !env.parsed) {
      return { ok: false, blocked: false, reason: env.error || 'INVALID_JSON', previewSummary: null };
    }
    const serialized = JSON.stringify(env.parsed);
    if (CHALLENGE_MARKERS_RE.test(serialized)) {
      return { ok: false, blocked: true, reason: 'ANTI_BOT_CHALLENGE', previewSummary: null };
    }
    const lower = serialized.toLowerCase();
    if (!textMentionsTeam(lower, homeTeam) && !textMentionsTeam(lower, awayTeam)) {
      return { ok: false, blocked: false, reason: 'NO_MATCH_MENTION', previewSummary: null };
    }
    const root = !Array.isArray(env.parsed) ? env.parsed : null;
    const candidate =
      root && typeof root.summary === 'string'
        ? root.summary
        : root && typeof root.description === 'string'
          ? root.description
          : root && typeof root.title === 'string'
            ? root.title
            : '';
    const cleaned = stripHtmlAndWhitespace(candidate).slice(0, 200);
    if (cleaned.length < 18) {
      return { ok: false, blocked: false, reason: 'NO_PREVIEW_TEXT', previewSummary: null };
    }
    return { ok: true, blocked: false, reason: null, previewSummary: cleaned };
  }

  // Handle HTML preview page content
  const cleaned = stripHtmlAndWhitespace(trimmed);
  const metaDescMatch = trimmed.match(
    /<meta[^>]+name=["']description["'][^>]+content=["']([^"']{20,300})["']/i
  );
  const snippet = metaDescMatch ? stripHtmlAndWhitespace(metaDescMatch[1]) : cleaned.slice(0, 220);
  const lower = snippet.toLowerCase();
  if (CHALLENGE_MARKERS_RE.test(snippet)) {
    return { ok: false, blocked: true, reason: 'ANTI_BOT_CHALLENGE', previewSummary: null };
  }
  if (!textMentionsTeam(lower, homeTeam) && !textMentionsTeam(lower, awayTeam)) {
    return { ok: false, blocked: false, reason: 'NO_MATCH_MENTION', previewSummary: null };
  }
  return {
    ok: true,
    blocked: false,
    reason: null,
    previewSummary: snippet.slice(0, 200),
  };
}

/**
 * Merges tactical formations, manager/coach headlines, club news, and optional ScoreBat
 * preview into a single clean MatchTacticalContext with strict source priority:
 * 365Scores -> FotMob -> ESPN.
 */
export function buildTacticalContext(input: {
  three65HomeFormation?: string | null;
  three65AwayFormation?: string | null;
  fotmobHomeFormation?: string | null;
  fotmobAwayFormation?: string | null;
  espnHomeFormation?: string | null;
  espnAwayFormation?: string | null;
  newsItems?: EspnTeamNewsItem[];
  scorebatPreviewSummary?: string | null;
}): MatchTacticalContext | null {
  const homeFormation =
    cleanFormation(input.three65HomeFormation) ||
    cleanFormation(input.fotmobHomeFormation) ||
    cleanFormation(input.espnHomeFormation) ||
    null;
  const awayFormation =
    cleanFormation(input.three65AwayFormation) ||
    cleanFormation(input.fotmobAwayFormation) ||
    cleanFormation(input.espnAwayFormation) ||
    null;

  const managerNews: string[] = [];
  const clubNews: string[] = [];
  const seen = new Set<string>();
  for (const item of input.newsItems ?? []) {
    const clean = stripHtmlAndWhitespace(item.headline).slice(0, 140);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    if (item.isManagerOrTactics) {
      if (managerNews.length < 3) managerNews.push(clean);
    } else if (clubNews.length < 3) {
      clubNews.push(clean);
    }
  }

  const cleanSb =
    input.scorebatPreviewSummary && !CHALLENGE_MARKERS_RE.test(input.scorebatPreviewSummary)
      ? stripHtmlAndWhitespace(input.scorebatPreviewSummary).slice(0, 180)
      : null;

  if (!homeFormation && !awayFormation && managerNews.length === 0 && clubNews.length === 0 && !cleanSb) {
    return null;
  }

  const parts: string[] = [];
  if (homeFormation || awayFormation) {
    parts.push(`Shape: ${homeFormation || '?'} vs ${awayFormation || '?'}`);
  }
  if (managerNews.length > 0) {
    parts.push(`Tactics/Manager: ${managerNews[0]}`);
  } else if (clubNews.length > 0) {
    parts.push(`Club News: ${clubNews[0]}`);
  }
  if (cleanSb) {
    parts.push(`Preview: ${cleanSb.slice(0, 110)}`);
  }

  return {
    homeFormation,
    awayFormation,
    managerNews,
    clubNews,
    scorebatPreviewSummary: cleanSb,
    tacticalDigest: parts.join(' · ').slice(0, 260) || null,
  };
}
