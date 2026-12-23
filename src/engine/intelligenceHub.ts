import type { EvidenceLevel, IntelligenceSourceTag } from '../types/pitch';
import type { FotMobMatchSsrParsed, FotMobRefereeInfo, FotMobTeamMatchStats } from './fotmobParser';
import type { FlashscoreMatchStatsParsed } from './flashscoreParser';

export interface MatchIntelligenceBundle {
  fixtureId: string;
  homeTeam: string;
  awayTeam: string;
  competition: string;
  sourcesUsed: IntelligenceSourceTag[];
  evidenceLevel: EvidenceLevel;
  referee: FotMobRefereeInfo | null;
  teamStats: FotMobTeamMatchStats | null;
  homeStarters: string[];
  awayStarters: string[];
  homeUnavailable: string[];
  awayUnavailable: string[];
  h2hSummary: string | null;
  webSnippets: string[];
  missingFields: string[];
}

export type AgentIntelligenceRole =
  | 'RESEARCHER'
  | 'OVER_2_5'
  | 'BTTS'
  | 'CRITIC'
  | 'JUDGE';

export interface MergeBundleInput {
  fixtureId: string;
  homeTeam: string;
  awayTeam: string;
  competition: string;
  fotmobMatch?: FotMobMatchSsrParsed | null;
  flashscoreStats?: FlashscoreMatchStatsParsed | null;
  flashscoreLineups?: { homePlayers: string[]; awayPlayers: string[] } | null;
  flashscoreH2hSummary?: string | null;
  tavilySnippet?: string | null;
  hasStandings?: boolean;
  hasApiFootballData?: boolean;
  fallbackRefereeName?: string | null;
}

export function mergeMatchIntelligenceBundle(input: MergeBundleInput): MatchIntelligenceBundle {
  const sourcesUsed: IntelligenceSourceTag[] = [];
  const pushSource = (tag: IntelligenceSourceTag) => {
    if (!sourcesUsed.includes(tag)) sourcesUsed.push(tag);
  };

  let referee: FotMobRefereeInfo | null = null;
  let teamStats: FotMobTeamMatchStats | null = null;
  let homeStarters: string[] = [];
  let awayStarters: string[] = [];
  let homeUnavailable: string[] = [];
  let awayUnavailable: string[] = [];
  let h2hSummary: string | null = null;
  const webSnippets: string[] = [];

  if (input.fotmobMatch) {
    pushSource('FotMob SSR');
    if (input.fotmobMatch.referee) referee = input.fotmobMatch.referee;
    if (input.fotmobMatch.teamStats) teamStats = input.fotmobMatch.teamStats;
    if (input.fotmobMatch.homeStarters.length > 0) {
      homeStarters = input.fotmobMatch.homeStarters.map((p) => p.name);
    }
    if (input.fotmobMatch.awayStarters.length > 0) {
      awayStarters = input.fotmobMatch.awayStarters.map((p) => p.name);
    }
    homeUnavailable = [...input.fotmobMatch.homeUnavailable];
    awayUnavailable = [...input.fotmobMatch.awayUnavailable];
    if (input.fotmobMatch.h2hSummary) h2hSummary = input.fotmobMatch.h2hSummary;
  }

  if (input.flashscoreStats || input.flashscoreLineups || input.flashscoreH2hSummary) {
    pushSource('Flashscore.mobi');
    if (!teamStats && input.flashscoreStats) {
      teamStats = {
        homeXg: input.flashscoreStats.homeXg,
        awayXg: input.flashscoreStats.awayXg,
        homeShots: input.flashscoreStats.homeShotsTotal,
        awayShots: input.flashscoreStats.awayShotsTotal,
        homeShotsOnTarget: input.flashscoreStats.homeShotsOnTarget,
        awayShotsOnTarget: input.flashscoreStats.awayShotsOnTarget,
        homePossession: input.flashscoreStats.homePossession,
        awayPossession: input.flashscoreStats.awayPossession,
        homeBigChances: null,
        awayBigChances: null,
        homeYellowCards: input.flashscoreStats.homeYellowCards,
        awayYellowCards: input.flashscoreStats.awayYellowCards,
        homeRedCards: input.flashscoreStats.homeRedCards,
        awayRedCards: input.flashscoreStats.awayRedCards,
        homeFouls: null,
        awayFouls: null,
      };
    }
    if (homeStarters.length === 0 && input.flashscoreLineups?.homePlayers.length) {
      homeStarters = [...input.flashscoreLineups.homePlayers];
    }
    if (awayStarters.length === 0 && input.flashscoreLineups?.awayPlayers.length) {
      awayStarters = [...input.flashscoreLineups.awayPlayers];
    }
    if (!h2hSummary && input.flashscoreH2hSummary) {
      h2hSummary = input.flashscoreH2hSummary;
    }
  }

  if (input.tavilySnippet && input.tavilySnippet.trim().length > 10) {
    pushSource('Tavily Indexed');
    webSnippets.push(input.tavilySnippet.trim().slice(0, 280));
  }

  if (input.hasApiFootballData) {
    pushSource('API-Football');
  }
  if (!referee && input.fallbackRefereeName) {
    referee = {
      name: input.fallbackRefereeName,
      matches: null,
      yellowCardsPerMatch: null,
      redCardsTotal: null,
      foulsPerMatch: null,
    };
  }

  const missingFields: string[] = [];
  if (!teamStats || (teamStats.homeXg === null && teamStats.homeShotsOnTarget === null)) {
    missingFields.push('match_xg_shots');
  }
  if (homeStarters.length === 0 || awayStarters.length === 0) missingFields.push('lineups');
  if (!referee) missingFields.push('referee');
  if (!h2hSummary) missingFields.push('h2h');
  if (homeUnavailable.length === 0 && awayUnavailable.length === 0 && !input.tavilySnippet) {
    missingFields.push('injuries');
  }

  const richSignals =
    (teamStats ? 1 : 0) +
    (homeStarters.length >= 8 && awayStarters.length >= 8 ? 1 : 0) +
    (referee ? 1 : 0) +
    (h2hSummary ? 1 : 0) +
    (input.hasStandings ? 1 : 0);

  let evidenceLevel: EvidenceLevel = 'LIMITED';
  if (richSignals >= 3 || (sourcesUsed.includes('FotMob SSR') && richSignals >= 2)) {
    evidenceLevel = 'FULL';
  } else if (richSignals >= 2 || sourcesUsed.length >= 2) {
    evidenceLevel = 'STANDARD';
  }

  return {
    fixtureId: input.fixtureId,
    homeTeam: input.homeTeam,
    awayTeam: input.awayTeam,
    competition: input.competition,
    sourcesUsed,
    evidenceLevel,
    referee,
    teamStats,
    homeStarters,
    awayStarters,
    homeUnavailable,
    awayUnavailable,
    h2hSummary,
    webSnippets,
    missingFields,
  };
}

/**
 * Produces a concise, role-tailored factual briefing strictly from verified bundle fields.
 */
export function formatBundleContextForAgent(
  bundle: MatchIntelligenceBundle,
  role: AgentIntelligenceRole
): string {
  const parts: string[] = [];
  if (bundle.sourcesUsed.length > 0) {
    parts.push(`Evidence: ${bundle.evidenceLevel} (${bundle.sourcesUsed.join(', ')})`);
  } else {
    parts.push(`Evidence: ${bundle.evidenceLevel}`);
  }

  if (bundle.h2hSummary) {
    parts.push(`H2H: ${bundle.h2hSummary}`);
  }
  if (bundle.teamStats) {
    const s = bundle.teamStats;
    const metrics = [
      s.homeXg !== null && s.awayXg !== null ? `xG ${s.homeXg.toFixed(2)}-${s.awayXg.toFixed(2)}` : '',
      s.homeShotsOnTarget !== null && s.awayShotsOnTarget !== null
        ? `SoT ${s.homeShotsOnTarget}-${s.awayShotsOnTarget}`
        : '',
      s.homeBigChances !== null && s.awayBigChances !== null
        ? `BigCh ${s.homeBigChances}-${s.awayBigChances}`
        : '',
      role === 'CRITIC' && s.homeYellowCards !== null && s.awayYellowCards !== null
        ? `YC ${s.homeYellowCards}-${s.awayYellowCards}`
        : '',
    ].filter(Boolean);
    if (metrics.length > 0) parts.push(`Match metrics: ${metrics.join(', ')}`);
  }
  if (bundle.referee && (role === 'RESEARCHER' || role === 'CRITIC' || role === 'JUDGE')) {
    const refBit =
      bundle.referee.yellowCardsPerMatch !== null
        ? `${bundle.referee.name} (${bundle.referee.yellowCardsPerMatch.toFixed(2)} YC/g)`
        : bundle.referee.name;
    parts.push(`Ref: ${refBit}`);
  }
  if (
    (bundle.homeUnavailable.length > 0 || bundle.awayUnavailable.length > 0) &&
    (role === 'RESEARCHER' || role === 'CRITIC' || role === 'OVER_2_5' || role === 'BTTS')
  ) {
    const miss = [
      bundle.homeUnavailable.length > 0 ? `${bundle.homeTeam}: ${bundle.homeUnavailable.slice(0, 3).join(', ')}` : '',
      bundle.awayUnavailable.length > 0 ? `${bundle.awayTeam}: ${bundle.awayUnavailable.slice(0, 3).join(', ')}` : '',
    ]
      .filter(Boolean)
      .join(' | ');
    parts.push(`Absences: ${miss}`);
  }
  if (role === 'RESEARCHER' && bundle.webSnippets.length > 0) {
    parts.push(`Web: ${bundle.webSnippets[0].slice(0, 160)}`);
  }
  if ((role === 'CRITIC' || role === 'JUDGE') && bundle.evidenceLevel === 'LIMITED') {
    parts.push('Note: LIMITED_EVIDENCE — apply stricter skepticism on unverified gaps.');
  }
  return parts.join('. ');
}
