import { normalizeTeamName, teamsEquivalent } from './fixtureFusion';
import { normalizePlayerToken } from './playerMatching';

const TRUSTED_ASSET_HOSTS = new Set([
  'images.fotmob.com',
  'media.api-sports.io',
  'crests.football-data.org',
  'static.flashscore.com',
  'imagecache.365scores.com',
]);

export function safeVerifiedAssetUrl(rawUrl: unknown): string | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed.startsWith('https://')) return null;
  try {
    const u = new URL(trimmed);
    const host = u.hostname.toLowerCase();
    if (!TRUSTED_ASSET_HOSTS.has(host)) return null;
    if (host === 'imagecache.365scores.com') {
      if (!/^\/image\/upload\/[^?#]*\/(?:Competitors|Athletes)\/\d+$/i.test(u.pathname)) {
        return null;
      }
      return u.toString();
    }
    if (!/\.(png|jpg|jpeg|webp|svg)$/i.test(u.pathname)) return null;
    return u.toString();
  } catch {
    return null;
  }
}

export function buildFotMobTeamCrestUrl(teamId: number | string | null | undefined): string | null {
  const n = Number(teamId);
  if (!Number.isFinite(n) || n <= 0) return null;
  return `https://images.fotmob.com/image_resources/logo/teamlogo/${Math.trunc(n)}.png`;
}

export function buildFotMobLeagueLogoUrl(leagueId: number | string | null | undefined): string | null {
  const n = Number(leagueId);
  if (!Number.isFinite(n) || n <= 0) return null;
  return `https://images.fotmob.com/image_resources/logo/leaguelogo/${Math.trunc(n)}.png`;
}

export function buildFotMobPlayerPhotoUrl(playerId: number | string | null | undefined): string | null {
  const n = Number(playerId);
  if (!Number.isFinite(n) || n <= 0) return null;
  return `https://images.fotmob.com/image_resources/playerimages/${Math.trunc(n)}.png`;
}

export function buildApiFootballTeamCrestUrl(teamId: number | string | null | undefined): string | null {
  const n = Number(teamId);
  if (!Number.isFinite(n) || n <= 0) return null;
  return `https://media.api-sports.io/football/teams/${Math.trunc(n)}.png`;
}

export function buildApiFootballPlayerPhotoUrl(playerId: number | string | null | undefined): string | null {
  const n = Number(playerId);
  if (!Number.isFinite(n) || n <= 0) return null;
  return `https://media.api-sports.io/football/players/${Math.trunc(n)}.png`;
}

export function build365ScoresTeamCrestUrl(
  teamId: number | string | null | undefined,
  imageVersion?: number | string | null
): string | null {
  const n = Number(teamId);
  if (!Number.isFinite(n) || n <= 0) return null;
  const v = Number(imageVersion);
  const verSeg = Number.isFinite(v) && v > 0 ? Math.trunc(v) : 1;
  return `https://imagecache.365scores.com/image/upload/f_png,w_128,h_128,c_limit,q_auto:eco,dpr_2,d_Competitors:default1.png/v${verSeg}/Competitors/${Math.trunc(n)}`;
}

export function build365ScoresPlayerPhotoUrl(
  playerId: number | string | null | undefined,
  imageVersion?: number | string | null
): string | null {
  const n = Number(playerId);
  if (!Number.isFinite(n) || n <= 0) return null;
  const v = Number(imageVersion);
  const verSeg = Number.isFinite(v) && v > 0 ? Math.trunc(v) : 1;
  return `https://imagecache.365scores.com/image/upload/f_png,w_160,h_160,c_limit,q_auto:eco,dpr_2,d_Athletes:default.png/v${verSeg}/Athletes/${Math.trunc(n)}`;
}

const EXCLUDED_SQUAD_MARKER_RE = /\(\s*w\s*\)|\b(women|ladies|femen|femin|frauen|u17|u18|u19|u20|u21|u22|u23|reserve|reserves|youth|juvenil|primavera|futsal|beach)\b/i;

function isEligible365FootballTeam(name: string, gender?: number): boolean {
  if (gender === 2) return false;
  return !EXCLUDED_SQUAD_MARKER_RE.test(name);
}

/**
 * Strictly selects a matching senior men's football club crest from a 365scores `search` response.
 */
export function selectBest365ScoresTeamCrest(
  targetTeamName: string,
  payload: unknown
): { id: number; name: string; logo: string } | null {
  if (!targetTeamName || !payload || typeof payload !== 'object') return null;
  const root = payload as Record<string, unknown>;
  const data = (root.data && typeof root.data === 'object' ? root.data : root) as Record<string, unknown>;
  const teams = Array.isArray(data.teams) ? data.teams : [];
  if (teams.length === 0) return null;

  const normTarget = normalizeTeamName(targetTeamName);
  if (!normTarget) return null;
  const targetWantsExcluded = EXCLUDED_SQUAD_MARKER_RE.test(targetTeamName);

  const footballTeams = teams
    .filter((t): t is Record<string, unknown> => Boolean(t && typeof t === 'object'))
    .filter((t) => Number(t.sportId ?? 1) === 1 && Number(t.id) > 0)
    .filter((t) => {
      const name = String(t.name || '');
      const shortName = String(t.shortName || '');
      const longName = String(t.longName || '');
      if (targetWantsExcluded) return true;
      return isEligible365FootballTeam(`${name} ${shortName} ${longName}`, Number(t.gender));
    });

  if (footballTeams.length === 0) return null;

  const DISTINCT_SUFFIX_SKIP = new Set(['fc', 'afc', 'sc', 'cf', 'ac', 'sv', 'fk', 'sk', 'nk', 'bk', 'if', 'town', 'city', 'united', 'utd', 'club']);
  const scoreTeam = (t: Record<string, unknown>): number => {
    const names = [String(t.name || ''), String(t.shortName || ''), String(t.longName || '')].filter(Boolean);
    let score = 0;
    for (const nm of names) {
      const norm = normalizeTeamName(nm);
      if (!norm) continue;
      const rawLower = nm.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
      const rawTgtLower = targetTeamName.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
      if (rawLower === rawTgtLower) {
        score = Math.max(score, 110);
      } else if (norm === normTarget) {
        const extraRaw = rawLower.split(' ').filter((w) => w && !rawTgtLower.split(' ').includes(w));
        const hasDistinctExtra = extraRaw.some((w) => !DISTINCT_SUFFIX_SKIP.has(w));
        score = Math.max(score, hasDistinctExtra ? 78 : 100);
      } else if (teamsEquivalent(nm, targetTeamName)) {
        const extraToks = coreClubTokens(norm).filter((w) => !coreClubTokens(normTarget).includes(w));
        const hasDistinctExtra = extraToks.some((w) => !DISTINCT_SUFFIX_SKIP.has(w));
        score = Math.max(score, hasDistinctExtra ? 70 : 88);
      } else {
        const tgtTokens = coreClubTokens(normTarget).filter((w) => w.length >= 3);
        const nmTokens = coreClubTokens(norm);
        if (tgtTokens.length > 0 && tgtTokens.every((tok) => nmTokens.includes(tok))) {
          const extraToks = nmTokens.filter((w) => !tgtTokens.includes(w));
          const hasDistinctExtra = extraToks.some((w) => !DISTINCT_SUFFIX_SKIP.has(w));
          score = Math.max(score, hasDistinctExtra ? 48 : 72);
        }
      }
    }
    const pop = Number(t.popularityRank ?? 0);
    if (score >= 55 && Number.isFinite(pop) && pop > 0) {
      score += Math.min(10, Math.log10(pop + 1) * 2.5);
    }
    return score;
  };

  let best: { team: Record<string, unknown>; score: number } | null = null;
  for (const t of footballTeams) {
    const s = scoreTeam(t);
    if (s >= 55 && (!best || s > best.score)) {
      best = { team: t, score: s };
    }
  }
  if (!best) return null;
  const id = Math.trunc(Number(best.team.id));
  const logo = build365ScoresTeamCrestUrl(id, best.team.imageVersion as number | undefined);
  if (!logo) return null;
  return { id, name: String(best.team.name || targetTeamName).trim(), logo };
}

/**
 * Strictly selects a matching football player headshot from a 365scores `search` response,
 * requiring club equivalence whenever multiple same-name players exist.
 */
export function selectBest365ScoresPlayerPhoto(
  targetPlayerName: string,
  targetTeamName: string | null | undefined,
  payload: unknown
): { id: number; name: string; clubName: string; photo: string } | null {
  if (!targetPlayerName || !payload || typeof payload !== 'object') return null;
  const root = payload as Record<string, unknown>;
  const data = (root.data && typeof root.data === 'object' ? root.data : root) as Record<string, unknown>;
  const players = Array.isArray(data.players) ? data.players : [];
  if (players.length === 0) return null;

  const normTarget = normalizePlayerToken(targetPlayerName);
  if (!normTarget) return null;
  const targetParts = normTarget.split(' ').filter((w) => w.length >= 2);
  const lastName = targetParts[targetParts.length - 1] || '';

  const candidates = players
    .filter((p): p is Record<string, unknown> => Boolean(p && typeof p === 'object'))
    .filter((p) => Number(p.sportId ?? 1) === 1 && Number(p.id) > 0);

  let best: { p: Record<string, unknown>; score: number } | null = null;
  for (const p of candidates) {
    const pName = String(p.name || '');
    const pShort = String(p.shortName || '');
    const pClub = String(p.clubName || '');
    const normP = normalizePlayerToken(pName);
    const normShort = normalizePlayerToken(pShort);

    let nameScore = 0;
    if (normP === normTarget) nameScore = 100;
    else if (targetParts.length >= 2 && lastName.length >= 3 && normP.endsWith(lastName) && normP.startsWith(targetParts[0][0])) {
      nameScore = 82;
    } else if (normShort && normShort === lastName && targetParts.length >= 2) {
      nameScore = 60;
    }
    if (nameScore === 0) continue;

    let clubScore = 0;
    if (targetTeamName && pClub) {
      if (teamsEquivalent(pClub, targetTeamName) || normalizeTeamName(pClub) === normalizeTeamName(targetTeamName)) {
        clubScore = 50;
      } else {
        // Penalize explicit club mismatch so same-name players from wrong clubs never sneak in
        clubScore = -45;
      }
    }
    const imgVer = Number(p.imageVersion ?? 0);
    const hasImgBoost = imgVer > 0 ? 5 : 0;
    const total = nameScore + clubScore + hasImgBoost;
    if (total >= 95 && (!best || total > best.score)) {
      best = { p, score: total };
    }
  }
  if (!best) return null;
  const id = Math.trunc(Number(best.p.id));
  const photo = build365ScoresPlayerPhotoUrl(id, best.p.imageVersion as number | undefined);
  if (!photo) return null;
  return {
    id,
    name: String(best.p.name || targetPlayerName).trim(),
    clubName: String(best.p.clubName || '').trim(),
    photo,
  };
}

export function buildPlayerPhotoCacheKey(playerName: string, teamName?: string | null): string {
  const p = normalizePlayerToken(playerName);
  if (!p) return '';
  const t = teamName ? normalizeTeamName(teamName) : '';
  return t ? `${p}|${t}` : p;
}

const SAFE_FILLER_TOKENS = new Set(['and', 'de', 'del', 'la', 'le', 'the', 'of']);

function coreClubTokens(norm: string): string[] {
  return norm.split(' ').filter((t) => t && !SAFE_FILLER_TOKENS.has(t));
}

/**
 * Strictly validates an API-Football /teams?search= response list against the target club name.
 * Never blindly picks list[0] when the club name differs or represents a reserve/youth/women's squad.
 */
export function selectVerifiedApiTeamMatch(
  targetTeamName: string,
  candidates: Array<{ team?: { id?: number; name?: string; logo?: string } }>
): { id: number | null; name: string; logo: string } | null {
  const normTarget = normalizeTeamName(targetTeamName);
  if (!normTarget || !Array.isArray(candidates) || candidates.length === 0) return null;

  const targetCore = coreClubTokens(normTarget).sort().join(' ');
  const isExact = (candName: string) => normalizeTeamName(candName) === normTarget;
  const isCoreEquivalent = (candName: string) => {
    const normCand = normalizeTeamName(candName);
    if (!normCand || !teamsEquivalent(candName, targetTeamName)) return false;
    return coreClubTokens(normCand).sort().join(' ') === targetCore;
  };

  let chosen = candidates.find((c) => c?.team?.name && isExact(String(c.team.name)));
  if (!chosen) {
    chosen = candidates.find((c) => c?.team?.name && isCoreEquivalent(String(c.team.name)));
  }
  if (!chosen?.team) return null;

  const id = Number(chosen.team.id);
  const directLogo = safeVerifiedAssetUrl(chosen.team.logo);
  const idLogo = Number.isFinite(id) && id > 0 ? buildApiFootballTeamCrestUrl(id) : null;
  const logo = directLogo || idLogo;
  if (!logo) return null;

  return {
    id: Number.isFinite(id) && id > 0 ? Math.trunc(id) : null,
    name: String(chosen.team.name || targetTeamName).trim(),
    logo,
  };
}

export interface RealAssetCoverageSummary {
  clubsTotal: number;
  clubsWithCrest: number;
  playersTotal: number;
  playersWithPhoto: number;
  cachedCrestsCount: number;
  cachedPlayerPhotosCount: number;
}
