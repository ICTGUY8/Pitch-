import { normalizeTeamName, teamsEquivalent } from './fixtureFusion';
import { normalizePlayerToken } from './playerMatching';

const TRUSTED_ASSET_HOSTS = new Set([
  'images.fotmob.com',
  'media.api-sports.io',
  'crests.football-data.org',
  'static.flashscore.com',
]);

export function safeVerifiedAssetUrl(rawUrl: unknown): string | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed.startsWith('https://')) return null;
  try {
    const u = new URL(trimmed);
    if (!TRUSTED_ASSET_HOSTS.has(u.hostname.toLowerCase())) return null;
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
