import type { FootballFixture } from '../types/pitch';
import { normalizeTeamName, teamsEquivalent } from './fixtureFusion';

/**
 * Neutral public label used whenever referencing odds from this server-side feed.
 * STRICT RULE: Never expose the underlying bookmaker brand or domain to visitors.
 */
export const MARKET_LINE_FEED_LABEL = 'Market Line Feed';

// Decoded internally without referencing Buffer so module stays safe in any runtime.
function decodeB64(b64: string): string {
  return typeof globalThis.atob === 'function' ? globalThis.atob(b64) : '';
}
const FEED_HOST = decodeB64('aHR0cHM6Ly93d3cuYmV0cGF3YS51Zw==');
const FEED_BRAND_HEADER = decodeB64('YmV0cGF3YS11Z2FuZGE=');
const CONFIDENTIAL_PATTERN = /\b(?:bet\s*pawa|pawa\s*win)(?:\.[a-z]{2,4})?\b/gi;

export interface MarketLineQuote {
  eventId: string;
  homeTeam: string;
  awayTeam: string;
  competition: string;
  region: string;
  startTimeIso: string;
  homeWinOdds: number | null;
  drawOdds: number | null;
  awayWinOdds: number | null;
  over25Odds: number | null;
  under25Odds: number | null;
  bttsYesOdds: number | null;
  bttsNoOdds: number | null;
  sourceLabel: string;
}

/**
 * Redacts any mention of the confidential bookmaker domain/brand from strings.
 */
export function scrubConfidentialString(raw: string): string {
  if (!raw) return raw;
  return raw.replace(CONFIDENTIAL_PATTERN, MARKET_LINE_FEED_LABEL);
}

/**
 * Recursively redacts confidential bookmaker identifiers from any JSON-serializable payload.
 * Applied at the edge of every public API response.
 */
export function scrubConfidentialFeedStrings<T>(value: T): T {
  if (typeof value === 'string') {
    return scrubConfidentialString(value) as unknown as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => scrubConfidentialFeedStrings(item)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = scrubConfidentialFeedStrings(v);
    }
    return out as T;
  }
  return value;
}

function validOdd(v: unknown): number | null {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 1.01 || n > 100) return null;
  return Number(n.toFixed(2));
}

export interface DeviggedMarketResult {
  fairProb: number;
  rawImpliedProb: number;
  overround: number;
  isTwoSided: boolean;
}

/**
 * Computes margin-free (devigged) fair implied probability from a bookmaker's
 * two-sided market quotes (e.g., Over 2.5 + Under 2.5, or BTTS Yes + BTTS No).
 * When only the single offered price exists, returns raw implied probability
 * marked `isTwoSided: false` so downstream checks stay transparent.
 */
export function computeDeviggedTwoSidedProb(
  yesOdds: number | null | undefined,
  noOdds: number | null | undefined
): DeviggedMarketResult | null {
  if (typeof yesOdds !== 'number' || !Number.isFinite(yesOdds) || yesOdds < 1.01) {
    return null;
  }
  const rawYes = 1 / yesOdds;
  if (typeof noOdds === 'number' && Number.isFinite(noOdds) && noOdds >= 1.01) {
    const rawNo = 1 / noOdds;
    const sum = rawYes + rawNo;
    if (sum > 0.9 && sum < 1.35) {
      return {
        fairProb: Number((rawYes / sum).toFixed(4)),
        rawImpliedProb: Number(rawYes.toFixed(4)),
        overround: Number((sum - 1).toFixed(4)),
        isTwoSided: true,
      };
    }
  }
  return {
    fairProb: Number(rawYes.toFixed(4)),
    rawImpliedProb: Number(rawYes.toFixed(4)),
    overround: 0,
    isTwoSided: false,
  };
}

export interface ThreeWayDevigResult {
  homeFairProb: number;
  drawFairProb: number;
  awayFairProb: number;
  overround: number;
  isThreeSided: boolean;
}

/**
 * Computes margin-free (devigged) fair probabilities across a full 1X2 three-way bookmaker market.
 */
export function computeDeviggedThreeWayProbs(
  homeOdds: number | null | undefined,
  drawOdds: number | null | undefined,
  awayOdds: number | null | undefined
): ThreeWayDevigResult | null {
  if (
    typeof homeOdds !== 'number' ||
    !Number.isFinite(homeOdds) ||
    homeOdds < 1.01 ||
    typeof drawOdds !== 'number' ||
    !Number.isFinite(drawOdds) ||
    drawOdds < 1.01 ||
    typeof awayOdds !== 'number' ||
    !Number.isFinite(awayOdds) ||
    awayOdds < 1.01
  ) {
    return null;
  }
  const rH = 1 / homeOdds;
  const rD = 1 / drawOdds;
  const rA = 1 / awayOdds;
  const sum = rH + rD + rA;
  if (sum <= 0.85 || sum >= 1.45) return null;
  return {
    homeFairProb: Number((rH / sum).toFixed(4)),
    drawFairProb: Number((rD / sum).toFixed(4)),
    awayFairProb: Number((rA / sum).toFixed(4)),
    overround: Number((sum - 1).toFixed(4)),
    isThreeSided: true,
  };
}

/**
 * Parses live events array from the sportsbook v4 `/events/lists/by-queries` response.
 * Verified market type IDs:
 *   3743 = 1X2 | Full Time
 *   3795 = Both Teams To Score | Full Time
 *   5000 = Over/Under | Full Time (handicap/specifier total = "2.5")
 */
export function parseMarketLineEventsResponse(json: unknown): MarketLineQuote[] {
  const root = json as { responses?: Array<{ responses?: Array<Record<string, unknown>> }> } | null;
  const events = root?.responses?.[0]?.responses;
  if (!Array.isArray(events)) return [];

  const quotes: MarketLineQuote[] = [];
  for (const ev of events) {
    const eventId = String(ev.id || '').trim();
    const participants = Array.isArray(ev.participants)
      ? (ev.participants as Array<{ name?: string; position?: number }>)
      : [];
    const homePart = participants.find((p) => p.position === 1) ?? participants[0];
    const awayPart = participants.find((p) => p.position === 2) ?? participants[1];
    const homeTeam = String(homePart?.name || '').trim();
    const awayTeam = String(awayPart?.name || '').trim();
    const startTimeIso = String(ev.startTime || '').trim();
    if (!eventId || !homeTeam || !awayTeam || !startTimeIso) continue;

    const region = String((ev.region as { name?: string } | undefined)?.name || '').trim();
    const compName = String((ev.competition as { name?: string } | undefined)?.name || '').trim();
    const competition = region && compName ? `${region}: ${compName}` : compName || region || 'Football';

    const markets = Array.isArray(ev.markets)
      ? (ev.markets as Array<{
          marketType?: { id?: string | number };
          row?: Array<{
            specifier?: { total?: string | number };
            prices?: Array<{ name?: string; odds?: number; suspended?: boolean; handicap?: string | number }>;
          }>;
        }>)
      : [];

    let homeWinOdds: number | null = null;
    let drawOdds: number | null = null;
    let awayWinOdds: number | null = null;
    let over25Odds: number | null = null;
    let under25Odds: number | null = null;
    let bttsYesOdds: number | null = null;
    let bttsNoOdds: number | null = null;

    for (const m of markets) {
      const mId = String(m.marketType?.id ?? '');
      const rows = Array.isArray(m.row) ? m.row : [];
      if (mId === '3743') {
        const prices = rows[0]?.prices ?? [];
        for (const p of prices) {
          if (p.suspended) continue;
          const nm = String(p.name || '').trim().toUpperCase();
          if (nm === '1') homeWinOdds = validOdd(p.odds);
          else if (nm === 'X') drawOdds = validOdd(p.odds);
          else if (nm === '2') awayWinOdds = validOdd(p.odds);
        }
      } else if (mId === '3795') {
        const prices = rows[0]?.prices ?? [];
        for (const p of prices) {
          if (p.suspended) continue;
          const nm = String(p.name || '').trim().toLowerCase();
          if (nm === 'yes') bttsYesOdds = validOdd(p.odds);
          else if (nm === 'no') bttsNoOdds = validOdd(p.odds);
        }
      } else if (mId === '5000') {
        const row25 = rows.find(
          (r) =>
            String(r.specifier?.total ?? '') === '2.5' ||
            (r.prices ?? []).some((p) => String(p.handicap ?? '') === '2.5')
        );
        for (const p of row25?.prices ?? []) {
          if (p.suspended) continue;
          const nm = String(p.name || '').trim().toLowerCase();
          if (nm === 'over') over25Odds = validOdd(p.odds);
          else if (nm === 'under') under25Odds = validOdd(p.odds);
        }
      }
    }

    quotes.push({
      eventId,
      homeTeam,
      awayTeam,
      competition,
      region,
      startTimeIso,
      homeWinOdds,
      drawOdds,
      awayWinOdds,
      over25Odds,
      under25Odds,
      bttsYesOdds,
      bttsNoOdds,
      sourceLabel: MARKET_LINE_FEED_LABEL,
    });
  }

  return quotes;
}

const CLUB_NOISE_SUFFIXES = /\b(fc|afc|cf|sc|ac|sv|fk|sk|bk|if|ec|cd|ca|ud|sd)\b/g;

function marketTeamMatch(a: string, b: string): boolean {
  if (teamsEquivalent(a, b)) return true;
  const na = normalizeTeamName(a).replace(CLUB_NOISE_SUFFIXES, '').replace(/\s+/g, ' ').trim();
  const nb = normalizeTeamName(b).replace(CLUB_NOISE_SUFFIXES, '').replace(/\s+/g, ' ').trim();
  if (!na || !nb) return false;
  if (na === nb) return true;
  const ta = na.split(' ');
  const tb = nb.split(' ');
  // Guard city rivals (e.g., "manchester united" vs "manchester city")
  if (ta.length >= 2 && tb.length >= 2) {
    return false;
  }
  const shorter = ta.length === 1 ? na : nb;
  const longerTokens = ta.length === 1 ? tb : ta;
  // Single-word short name (e.g., "coventry") matches "coventry city" ONLY as the leading club token
  const genericSingle = new Set(['manchester', 'united', 'city', 'real', 'sporting', 'atletico', 'inter', 'athletic', 'racing', 'dynamo', 'lokomotiv', 'red', 'west', 'east', 'north', 'south']);
  return shorter.length >= 5 && !genericSingle.has(shorter) && longerTokens[0] === shorter;
}

/**
 * Matches a FootballFixture against cached Market Line Feed quotes using
 * normalized team equivalence + kickoff time tolerance (±4h).
 */
export function matchFixtureToMarketLine(
  fixture: Pick<FootballFixture, 'homeTeam' | 'awayTeam' | 'kickoffIso'>,
  quotes: MarketLineQuote[]
): MarketLineQuote | null {
  const fxMs = Date.parse(fixture.kickoffIso);
  for (const q of quotes) {
    const qMs = Date.parse(q.startTimeIso);
    if (Number.isFinite(fxMs) && Number.isFinite(qMs) && Math.abs(fxMs - qMs) > 4 * 3_600_000) {
      continue;
    }
    if (
      marketTeamMatch(fixture.homeTeam, q.homeTeam) &&
      marketTeamMatch(fixture.awayTeam, q.awayTeam)
    ) {
      return q;
    }
  }
  return null;
}

/**
 * Fetches upcoming football fixtures and live decimal odds (1X2, BTTS, O/U 2.5)
 * server-side across multiple pages (zero API key, zero API-Football cap usage).
 */
export async function fetchUpcomingMarketLineQuotes(maxPages = 5): Promise<MarketLineQuote[]> {
  const take = 100;
  const all: MarketLineQuote[] = [];
  const seenIds = new Set<string>();

  for (let page = 0; page < maxPages; page++) {
    const skip = page * take;
    const queryObj = {
      queries: [
        {
          query: { eventType: 'UPCOMING', categories: ['2'] },
          view: { marketTypes: ['3743', '3795', '5000'] },
          take,
          skip,
        },
      ],
    };
    const url = `${FEED_HOST}/api/sportsbook/v4/events/lists/by-queries?q=${encodeURIComponent(
      JSON.stringify(queryObj)
    )}`;
    try {
      const resp = await fetch(url, {
        signal: AbortSignal.timeout(12_000),
        headers: {
          'User-Agent': 'Mozilla/5.0',
          'x-pawa-brand': FEED_BRAND_HEADER,
          Accept: 'application/json',
        },
      });
      if (!resp.ok) break;
      const json = await resp.json();
      const batch = parseMarketLineEventsResponse(json);
      if (batch.length === 0) break;
      for (const q of batch) {
        if (!seenIds.has(q.eventId)) {
          seenIds.add(q.eventId);
          all.push(q);
        }
      }
      if (batch.length < take) break;
    } catch {
      break;
    }
  }

  return all;
}
