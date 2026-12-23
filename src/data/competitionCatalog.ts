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

function slugifyCompetitionCode(rawName: string): string {
  const cleaned = rawName
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, ' ')
    .trim();
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length === 0) return 'GLB';
  if (words.length === 1) return words[0].slice(0, 4);
  return words
    .map((w) => w[0])
    .join('')
    .slice(0, 5);
}

function inferDynamicCompetitionRegion(name: string): { region: string; accentHex: string } {
  const n = name.toLowerCase();
  if (/cup|copa|coppa|pokal|coupe|taça|taca|shield|trophy/.test(n)) {
    return { region: 'Cup Tie', accentHex: '#f59e0b' };
  }
  if (/champions|europa|conference|libertadores|sudamericana|concacaf|afc|caf/.test(n)) {
    return { region: 'Continental', accentHex: '#2563eb' };
  }
  if (/bundesliga|2\. bundesliga|germany/.test(n)) return { region: 'Germany', accentHex: '#e11d48' };
  if (/la liga|segunda|spain/.test(n)) return { region: 'Spain', accentHex: '#f59e0b' };
  if (/serie |italy|ital/.test(n)) return { region: 'Italy', accentHex: '#0284c7' };
  if (/ligue |france/.test(n)) return { region: 'France', accentHex: '#6366f1' };
  if (/england|efl|league one|league two|national league/.test(n)) return { region: 'England', accentHex: '#3b82f6' };
  if (/brazil|brasileir|argentina|mexico|mls|usa|chile|colombia/.test(n)) return { region: 'Americas', accentHex: '#d97706' };
  if (/j1|j-league|k league|saudi|a-league|japan|korea|asia/.test(n)) return { region: 'Asia / Oceania', accentHex: '#0e7490' };
  return { region: 'Global League', accentHex: '#64748b' };
}

export function parseTrackedCompetitions(leagues?: string[]): CompetitionOrbitMeta[] {
  const source = leagues && leagues.length >= 6 ? leagues : SUPPORTED_FREE_COMPETITIONS;
  const usedCodes = new Set<string>();
  return source.map((entry, idx) => {
    const match = entry.match(/^(.*?)\s*\(([A-Z0-9]+)\)\s*$/);
    const shortName = match ? match[1].trim() : entry.trim();
    const rawCode = match ? match[2].trim() : slugifyCompetitionCode(shortName);
    let code = rawCode;
    if (usedCodes.has(code)) {
      code = `${rawCode}${idx}`;
    }
    usedCodes.add(code);

    const known = COMPETITION_DETAILS_BY_CODE[rawCode];
    const dynMeta = inferDynamicCompetitionRegion(shortName);
    const meta = known ?? {
      region: dynMeta.region,
      accentHex: dynMeta.accentHex,
      aliases: [shortName.toLowerCase()],
      popularClub: shortName,
      playerVisualUrl: playerBrazilGlobalUrl,
    };
    return {
      code,
      label: entry,
      shortName,
      region: meta.region,
      aliases: Array.from(
        new Set([
          shortName.toLowerCase(),
          ...(match ? [rawCode.toLowerCase()] : []),
          ...meta.aliases,
        ])
      ),
      accentHex: meta.accentHex,
      crestUrl: known ? `/api/public/competition-crest/${encodeURIComponent(rawCode)}` : '',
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
  if (meta.code === 'BL1' && (norm.includes('2. bundesliga') || norm.includes('bundesliga 2') || norm.includes('austria'))) {
    return false;
  }
  return meta.aliases.some((alias) => alias.length >= 3 && norm.includes(alias));
}
