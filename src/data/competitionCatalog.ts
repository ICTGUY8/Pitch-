import { SUPPORTED_FREE_COMPETITIONS } from './publicCompetitions';
import playerEnglandUrl from '../assets/images/player_3d_england_1797550397886.jpg';
import playerSpainEuropeUrl from '../assets/images/player_3d_spain_europe_1797550400246.jpg';
import playerGermanyNetherlandsUrl from '../assets/images/player_3d_germany_netherlands_1797550398304.jpg';
import playerItalyFranceUrl from '../assets/images/player_3d_italy_france_1797550398598.jpg';
import playerBrazilGlobalUrl from '../assets/images/player_3d_brazil_global_1797550400315.jpg';

export interface CompetitionOrbitMeta {
  code: string;
  label: string;
  shortName: string;
  region: string;
  aliases: string[];
  accentHex: string;
  crestUrl: string;
  popularClub: string;
  playerVisualUrl: string;
}

const COMPETITION_DETAILS_BY_CODE: Record<
  string,
  {
    region: string;
    accentHex: string;
    aliases: string[];
    popularClub: string;
    playerVisualUrl: string;
  }
> = {
  PL: {
    region: 'England',
    accentHex: '#3b82f6',
    aliases: ['premier league', 'english premier league'],
    popularClub: 'Manchester City · Arsenal',
    playerVisualUrl: playerEnglandUrl,
  },
  PD: {
    region: 'Spain',
    accentHex: '#f59e0b',
    aliases: ['la liga', 'laliga', 'primera division', 'spanish la liga'],
    popularClub: 'Real Madrid · FC Barcelona',
    playerVisualUrl: playerSpainEuropeUrl,
  },
  BL1: {
    region: 'Germany',
    accentHex: '#e11d48',
    aliases: ['bundesliga', '1. bundesliga'],
    popularClub: 'Bayern Munich · Leverkusen',
    playerVisualUrl: playerGermanyNetherlandsUrl,
  },
  SA: {
    region: 'Italy',
    accentHex: '#0284c7',
    aliases: ['serie a', 'italian serie a'],
    popularClub: 'Inter Milan · AC Milan',
    playerVisualUrl: playerItalyFranceUrl,
  },
  FL1: {
    region: 'France',
    accentHex: '#6366f1',
    aliases: ['ligue 1', 'french ligue 1'],
    popularClub: 'Paris Saint-Germain · Monaco',
    playerVisualUrl: playerItalyFranceUrl,
  },
  CL: {
    region: 'Europe',
    accentHex: '#2563eb',
    aliases: ['champions league', 'uefa champions league'],
    popularClub: 'Real Madrid · Bayern · Man City',
    playerVisualUrl: playerSpainEuropeUrl,
  },
  DED: {
    region: 'Netherlands',
    accentHex: '#ea580c',
    aliases: ['eredivisie'],
    popularClub: 'PSV Eindhoven · Ajax',
    playerVisualUrl: playerGermanyNetherlandsUrl,
  },
  PPL: {
    region: 'Portugal',
    accentHex: '#0e7490',
    aliases: ['primeira liga', 'liga portugal'],
    popularClub: 'Benfica · Sporting CP',
    playerVisualUrl: playerBrazilGlobalUrl,
  },
  ELC: {
    region: 'England II',
    accentHex: '#4f46e5',
    aliases: ['championship', 'efl championship'],
    popularClub: 'Leeds United · Burnley',
    playerVisualUrl: playerEnglandUrl,
  },
  BSA: {
    region: 'Brazil',
    accentHex: '#d97706',
    aliases: ['série a brazil', 'serie a brazil', 'campeonato brasileiro', 'brasileirao'],
    popularClub: 'Flamengo · Palmeiras',
    playerVisualUrl: playerBrazilGlobalUrl,
  },
  EC: {
    region: 'UEFA Nations',
    accentHex: '#7c3aed',
    aliases: ['european championship', 'euro'],
    popularClub: 'Spain · France · England',
    playerVisualUrl: playerBrazilGlobalUrl,
  },
  WC: {
    region: 'Global Finals',
    accentHex: '#c28b1a',
    aliases: ['world cup', 'fifa world cup'],
    popularClub: 'Brazil · Argentina · France',
    playerVisualUrl: playerBrazilGlobalUrl,
  },
};

export function parseTrackedCompetitions(leagues?: string[]): CompetitionOrbitMeta[] {
  const source = leagues && leagues.length >= 6 ? leagues : SUPPORTED_FREE_COMPETITIONS;
  return source.map((entry) => {
    const match = entry.match(/^(.*?)\s*\(([A-Z0-9]+)\)\s*$/);
    const shortName = match ? match[1].trim() : entry.trim();
    const code = match ? match[2].trim() : entry.slice(0, 3).toUpperCase();
    const meta = COMPETITION_DETAILS_BY_CODE[code] ?? {
      region: 'Tracked Tier',
      accentHex: '#3b82f6',
      aliases: [shortName.toLowerCase()],
      popularClub: shortName,
      playerVisualUrl: playerEnglandUrl,
    };
    return {
      code,
      label: entry,
      shortName,
      region: meta.region,
      aliases: Array.from(new Set([shortName.toLowerCase(), code.toLowerCase(), ...meta.aliases])),
      accentHex: meta.accentHex,
      crestUrl: `/api/public/competition-crest/${encodeURIComponent(code)}`,
      popularClub: meta.popularClub,
      playerVisualUrl: meta.playerVisualUrl,
    };
  });
}

export function matchesCompetitionFilter(
  matchCompetition: string,
  meta: CompetitionOrbitMeta
): boolean {
  const norm = matchCompetition.toLowerCase().trim();
  if (!norm) return false;
  if (norm === meta.shortName.toLowerCase()) return true;
  if (meta.code === 'SA' && norm.includes('brazil')) return false;
  if (meta.code === 'PL' && norm.includes('championship')) return false;
  return meta.aliases.some((alias) => norm.includes(alias));
}
