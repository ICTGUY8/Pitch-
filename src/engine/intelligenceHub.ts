import type { EvidenceLevel, IntelligenceSourceTag } from '../types/pitch';
import type { FotMobMatchSsrParsed, FotMobRefereeInfo, FotMobTeamMatchStats } from './fotmobParser';
import type { FlashscoreMatchStatsParsed } from './flashscoreParser';
import {
  buildTacticalContext,
  type EspnMatchSummaryIntel,
  type EspnTeamNewsItem,
  type MatchTacticalContext,
  type Three65GameTacticalParsed,
} from './tacticalIntel';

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
  tacticalContext: MatchTacticalContext | null;
  missingFields: string[];
}

export type AgentIntelligenceRole =
  | 'RESEARCHER'
  | 'OVER_2_5'
  | 'BTTS'
  | 'PLAYER_MARKET'
  | 'CRITIC'
  | 'JUDGE';

export interface MergeBundleInput {
  fixtureId: string;
  homeTeam: string;
  awayTeam: string;
  competition: string;
  three65Tactical?: Three65GameTacticalParsed | null;
  has365Data?: boolean;
  fotmobMatch?: FotMobMatchSsrParsed | null;
  flashscoreStats?: FlashscoreMatchStatsParsed | null;
  flashscoreLineups?: { homePlayers: string[]; awayPlayers: string[] } | null;
  flashscoreH2hSummary?: string | null;
  espnSummary?: EspnMatchSummaryIntel | null;
  espnNewsItems?: EspnTeamNewsItem[];
  scorebatPreviewSummary?: string | null;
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

  // 1. Primary: 365Scores (lineups, formations, officials)
  if (input.three65Tactical || input.has365Data) {
    pushSource('365Scores');
    if (input.three65Tactical?.refereeName) {
      referee = {
        name: input.three65Tactical.refereeName,
        matches: null,
        yellowCardsPerMatch: null,
        redCardsTotal: null,
        foulsPerMatch: null,
      };
    }
    if (input.three65Tactical?.homeStarters.length) {
      homeStarters = [...input.three65Tactical.homeStarters];
    }
    if (input.three65Tactical?.awayStarters.length) {
      awayStarters = [...input.three65Tactical.awayStarters];
    }
  }

  // 2. Full fallback behind 365Scores: FotMob SSR (missing lineups, stats, referee, absences, H2H)
  if (input.fotmobMatch) {
    pushSource('FotMob SSR');
    if (!referee && input.fotmobMatch.referee) referee = input.fotmobMatch.referee;
    if (!teamStats && input.fotmobMatch.teamStats) teamStats = input.fotmobMatch.teamStats;
    if (homeStarters.length === 0 && input.fotmobMatch.homeStarters.length > 0) {
      homeStarters = input.fotmobMatch.homeStarters.map((p) => p.name);
    }
    if (awayStarters.length === 0 && input.fotmobMatch.awayStarters.length > 0) {
      awayStarters = input.fotmobMatch.awayStarters.map((p) => p.name);
    }
    if (homeUnavailable.length === 0) homeUnavailable = [...input.fotmobMatch.homeUnavailable];
    if (awayUnavailable.length === 0) awayUnavailable = [...input.fotmobMatch.awayUnavailable];
    if (!h2hSummary && input.fotmobMatch.h2hSummary) h2hSummary = input.fotmobMatch.h2hSummary;
  }

  // 3. Flashscore.mobi fallback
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

  // 4. ESPN Public Soccer API (formations, live manager/club news, H2H, starters fallback)
  const mergedEspnNews: EspnTeamNewsItem[] = [
    ...(input.espnSummary?.newsItems ?? []),
    ...(input.espnNewsItems ?? []),
  ];
  if (input.espnSummary || mergedEspnNews.length > 0) {
    pushSource('ESPN Soccer');
    if (homeStarters.length === 0 && input.espnSummary?.homeStarters.length) {
      homeStarters = [...input.espnSummary.homeStarters];
    }
    if (awayStarters.length === 0 && input.espnSummary?.awayStarters.length) {
      awayStarters = [...input.espnSummary.awayStarters];
    }
    if (!h2hSummary && input.espnSummary?.h2hSummary) {
      h2hSummary = input.espnSummary.h2hSummary;
    }
  }

  // 5. ScoreBat public preview (only when unblocked & verified clean)
  if (input.scorebatPreviewSummary && input.scorebatPreviewSummary.trim().length > 15) {
    pushSource('ScoreBat');
    webSnippets.push(input.scorebatPreviewSummary.trim().slice(0, 220));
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

  const tacticalContext = buildTacticalContext({
    three65HomeFormation: input.three65Tactical?.homeFormation,
    three65AwayFormation: input.three65Tactical?.awayFormation,
    espnHomeFormation: input.espnSummary?.homeFormation,
    espnAwayFormation: input.espnSummary?.awayFormation,
    newsItems: mergedEspnNews,
    scorebatPreviewSummary: input.scorebatPreviewSummary,
  });

  const missingFields: string[] = [];
  if (!teamStats || (teamStats.homeXg === null && teamStats.homeShotsOnTarget === null)) {
    missingFields.push('match_xg_shots');
  }
  if (homeStarters.length === 0 || awayStarters.length === 0) missingFields.push('lineups');
  if (!referee) missingFields.push('referee');
  if (!h2hSummary) missingFields.push('h2h');
  if (
    homeUnavailable.length === 0 &&
    awayUnavailable.length === 0 &&
    !input.tavilySnippet &&
    !tacticalContext?.managerNews.length
  ) {
    missingFields.push('injuries');
  }

  const richSignals =
    (teamStats ? 1 : 0) +
    (homeStarters.length >= 8 && awayStarters.length >= 8 ? 1 : 0) +
    (referee ? 1 : 0) +
    (h2hSummary ? 1 : 0) +
    (tacticalContext?.homeFormation && tacticalContext?.awayFormation ? 1 : 0) +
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
    tacticalContext,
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

  if (bundle.tacticalContext) {
    const tc = bundle.tacticalContext;
    if (tc.homeFormation || tc.awayFormation) {
      parts.push(`Formations: ${tc.homeFormation || '?'} vs ${tc.awayFormation || '?'}`);
    }
    if (
      tc.managerNews.length > 0 &&
      (role === 'RESEARCHER' ||
        role === 'OVER_2_5' ||
        role === 'BTTS' ||
        role === 'PLAYER_MARKET' ||
        role === 'CRITIC' ||
        role === 'JUDGE')
    ) {
      parts.push(`Manager/Tactics News: ${tc.managerNews.slice(0, role === 'RESEARCHER' ? 2 : 1).join(' | ')}`);
    } else if (tc.clubNews.length > 0 && (role === 'RESEARCHER' || role === 'CRITIC')) {
      parts.push(`Club News: ${tc.clubNews[0]}`);
    }
    if (tc.scorebatPreviewSummary && (role === 'RESEARCHER' || role === 'OVER_2_5' || role === 'BTTS')) {
      parts.push(`Preview: ${tc.scorebatPreviewSummary.slice(0, 140)}`);
    }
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
      (role === 'CRITIC' || role === 'PLAYER_MARKET') &&
      s.homeYellowCards !== null &&
      s.awayYellowCards !== null
        ? `YC ${s.homeYellowCards}-${s.awayYellowCards}`
        : '',
    ].filter(Boolean);
    if (metrics.length > 0) parts.push(`Match metrics: ${metrics.join(', ')}`);
  }
  if (bundle.referee && (role === 'RESEARCHER' || role === 'PLAYER_MARKET' || role === 'CRITIC' || role === 'JUDGE')) {
    const refBit =
      bundle.referee.yellowCardsPerMatch !== null
        ? `${bundle.referee.name} (${bundle.referee.yellowCardsPerMatch.toFixed(2)} YC/g)`
        : bundle.referee.name;
    parts.push(`Ref: ${refBit}`);
  }
  if (
    (bundle.homeUnavailable.length > 0 || bundle.awayUnavailable.length > 0) &&
    (role === 'RESEARCHER' || role === 'CRITIC' || role === 'OVER_2_5' || role === 'BTTS' || role === 'PLAYER_MARKET')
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
