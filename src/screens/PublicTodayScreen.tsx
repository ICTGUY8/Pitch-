import React, { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { Clock, FilterX, Loader2 } from 'lucide-react';
import type { MatchPrediction, PlayerCardPrediction, PublicDashboardPayload } from '../types/pitch';
import {
  formatLocalDateTime,
  formatLocalTime,
  formatUtc3Date,
  formatUtc3DateReadable,
  sanitizePublicCopy,
} from '../utils/formatting';
import { MatchCard, MatchCardSkeleton } from '../components/MatchCard';
import { PlayerAvatar } from '../components/PlayerAvatar';
import { TeamCrestBadge } from '../components/TeamCrestBadge';
import {
  MatchdayPitchIcon,
  PlayerCardIcon,
  TacticalShieldIcon,
} from '../components/PitchIcons';
import { isEligibleVerifiedPlayerPick } from '../engine/performanceEvaluator';
import {
  isAllowedKickoffTimeUtc3,
  resolveActiveSlateDateUtc3,
} from '../engine/dailyWindowAndCardRules';
import { selectStrongestCardTabContenders } from '../engine/cardContenderScreener';
import { classifyCompetitionTier } from '../engine/coordinatorEngine';
const ThreeCompetitionOrbitHero = lazy(() => import('../components/ThreeCompetitionOrbitHero').then((module) => ({ default: module.ThreeCompetitionOrbitHero }))); 
import {
  matchesCompetitionFilter,
  parseTrackedCompetitions,
} from '../data/competitionCatalog';
import type { PublicTabId } from '../components/StadiumBackdrop';

interface PublicTodayScreenProps {
  data: PublicDashboardPayload | null;
  loading: boolean;
  onSelectPrediction: (pred: MatchPrediction) => void;
  onSelectCard: (card: PlayerCardPrediction) => void;
  onNavigateTab: (tab: PublicTabId) => void;
}

export const PublicTodayScreen: React.FC<PublicTodayScreenProps> = ({
  data,
  loading,
  onSelectPrediction,
  onSelectCard,
  onNavigateTab,
}) => {
  const [selectedCompetitionCode, setSelectedCompetitionCode] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const activeSlateUtc3 = resolveActiveSlateDateUtc3(data?.metadata?.slateDateUtc3, nowMs);
  useEffect(() => {
    const updateClock = () => setNowMs(Date.now());
    const timer = window.setInterval(updateClock, 60_000);
    document.addEventListener('visibilitychange', updateClock);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', updateClock);
    };
  }, []);

  // Show active UTC+3 daily slate immediately from 00:00 UTC+3 onward (14:00-23:59 UTC+3 kickoffs), ordered major leagues first
  const todayPredictions = useMemo(() => {
    if (!data) return [];
    const minKickoffMs = nowMs - 3 * 3_600_000;
    return data.predictions
      .filter((p) => {
        if (p.verificationStatus !== 'VERIFIED' || p.settlementStatus !== 'PENDING') return false;
        if (!isAllowedKickoffTimeUtc3(p.kickoffIso, activeSlateUtc3)) return false;
        const koMs = Date.parse(p.kickoffIso);
        return Number.isFinite(koMs) ? koMs >= minKickoffMs : true;
      })
      .sort((a, b) => {
        const tierA = a.competitionTier ?? classifyCompetitionTier(a.competition).tier;
        const tierB = b.competitionTier ?? classifyCompetitionTier(b.competition).tier;
        if (tierA !== tierB) return tierA - tierB;
        return a.kickoffIso.localeCompare(b.kickoffIso);
      });
  }, [data, activeSlateUtc3, nowMs]);

  const upcomingPredictions = useMemo(() => {
    if (!data) return [];
    return data.predictions
      .filter((p) => {
        if (p.verificationStatus !== 'VERIFIED' || p.settlementStatus !== 'PENDING') return false;
        const predUtc3Date = p.matchDateUtc3 || formatUtc3Date(p.kickoffIso);
        return Boolean(predUtc3Date && predUtc3Date > activeSlateUtc3);
      })
      .sort((a, b) => {
        const ta = a.competitionTier ?? classifyCompetitionTier(a.competition).tier;
        const tb = b.competitionTier ?? classifyCompetitionTier(b.competition).tier;
        if (ta !== tb) return ta - tb;
        return a.kickoffIso.localeCompare(b.kickoffIso);
      });
  }, [data, activeSlateUtc3]);

  const screenedPlayerTab = useMemo(() => {
    const minKickoffMs = nowMs - 3 * 3_600_000;
    const eligibleCards = (data?.cardPredictions ?? []).filter((c) =>
      isEligibleVerifiedPlayerPick(c)
    );
    const eligibleShots = (data?.attackerPredictions ?? []).filter(
      (a) =>
        isEligibleVerifiedPlayerPick(a) && a.marketType === 'SHOTS_ON_TARGET_2_PLUS'
    );
    return selectStrongestCardTabContenders(eligibleCards, eligibleShots, {
      todayUtc3: activeSlateUtc3,
      minKickoffMs,
      maxPerTeamPerMatchday: 1,
      maxCardsPerDay: 5,
      maxCardsPerFixture: 1,
      requireStrictStats: true,
    });
  }, [data?.cardPredictions, data?.attackerPredictions, activeSlateUtc3, nowMs]);

  const activePlayerPickCount = screenedPlayerTab.cards.length + screenedPlayerTab.shots.length;

  const featuredCards = useMemo(
    () => screenedPlayerTab.cards.slice(0, 4),
    [screenedPlayerTab.cards]
  );

  const parsedCompetitions = useMemo(
    () => parseTrackedCompetitions(data?.metadata?.supportedLeagues),
    [data?.metadata?.supportedLeagues]
  );

  const matchCountByCode = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const comp of parsedCompetitions) {
      counts[comp.code] = todayPredictions.filter((p) =>
        matchesCompetitionFilter(p.competition, comp)
      ).length;
    }
    return counts;
  }, [parsedCompetitions, todayPredictions]);

  const [activeMarketFilter, setActiveMarketFilter] = useState<string>('ALL');

  const liveMatches = useMemo(() => {
    if (!data) return [];
    if (data.liveMatches && data.liveMatches.length > 0) {
      return data.liveMatches.map((lm) => {
        const pred = data.predictions.find((p) => p.id === lm.fixtureId);
        return {
          ...(pred || {}),
          id: lm.fixtureId,
          matchStatus: lm.matchStatus,
          matchMinute: lm.matchMinute,
          liveHomeGoals: lm.liveHomeGoals,
          liveAwayGoals: lm.liveAwayGoals,
          events: lm.events,
          competition: pred?.competition || 'Premier League',
          homeTeam: pred?.homeTeam || 'Home Team',
          awayTeam: pred?.awayTeam || 'Away Team',
          homeCrestUrl: pred?.homeCrestUrl,
          awayCrestUrl: pred?.awayCrestUrl,
          marketLabel: pred?.marketLabel || pred?.marketType || 'Over 2.5',
          probability: pred?.probability || 0.68,
        };
      });
    }
    return data.predictions.filter((p) => {
      const koMs = Date.parse(p.kickoffIso);
      const isLiveTime = Number.isFinite(koMs) && koMs <= nowMs && nowMs - koMs < 3 * 3_600_000;
      return p.verificationStatus === 'VERIFIED' && ((p.settlementStatus === 'PENDING' && isLiveTime) || p.matchStatus === 'LIVE');
    });
  }, [data, nowMs]);

  const activeFilterMeta = useMemo(
    () =>
      selectedCompetitionCode
        ? parsedCompetitions.find((c) => c.code === selectedCompetitionCode) ?? null
        : null,
    [parsedCompetitions, selectedCompetitionCode]
  );

  const visiblePredictions = useMemo(() => {
    let list = todayPredictions;
    if (activeFilterMeta) {
      list = list.filter((p) => matchesCompetitionFilter(p.competition, activeFilterMeta));
    }
    if (activeMarketFilter !== 'ALL') {
      list = list.filter((p) => {
        if (activeMarketFilter === 'OVER_2_5') return p.marketType === 'OVER_2_5';
        if (activeMarketFilter === 'BTTS') return p.marketType === 'BTTS_YES';
        if (activeMarketFilter === '1X2') return p.marketType === 'HOME_WIN' || p.marketType === 'DRAW' || p.marketType === 'AWAY_WIN';
        if (activeMarketFilter === 'GOALSCORER') return p.marketType === 'ANYTIME_GOALSCORER' || p.marketType === 'FIRST_GOALSCORER';
        if (activeMarketFilter === 'ASSIST') return p.marketType === 'PLAYER_ASSIST';
        return true;
      });
    }
    return list;
  }, [todayPredictions, activeFilterMeta, activeMarketFilter]);

  const leagueGroups = useMemo(() => {
    const map = new Map<string, MatchPrediction[]>();
    for (const pred of visiblePredictions) {
      const comp = pred.competition || 'Major Competitions';
      const arr = map.get(comp) ?? [];
      arr.push(pred);
      map.set(comp, arr);
    }
    return Array.from(map.entries()).sort(([compA], [compB]) => {
      const tierA = classifyCompetitionTier(compA).tier;
      const tierB = classifyCompetitionTier(compB).tier;
      if (tierA !== tierB) return tierA - tierB;
      return compA.localeCompare(compB);
    });
  }, [visiblePredictions]);

  return (
    <div className="space-y-6">
      {/* Live Match Tracker Strip inside Today */}
      {liveMatches.length > 0 && (
        <section className="bg-[var(--card-bg)] border border-[var(--accent)]/30 rounded-3xl p-5 shadow-sm">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2.5">
              <span className="relative flex h-3 w-3">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[var(--accent)] opacity-75"></span>
                <span className="relative inline-flex rounded-full h-3 w-3 bg-[var(--accent)]"></span>
              </span>
              <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--accent)]">
                Live Match Tracker ({liveMatches.length})
              </h2>
            </div>
            <span className="text-[11px] text-[var(--text-muted)] font-mono-num">
              Auto-moving kickoff fixtures &amp; live stats
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {liveMatches.map((match) => (
              <div
                key={`live_${match.id}`}
                onClick={() => onSelectPrediction(match)}
                className="p-4 rounded-2xl border border-[var(--border)] hover:border-[var(--accent)] transition-all cursor-pointer bg-[var(--bg-canvas)] shadow-xs space-y-3"
              >
                <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                  <span className="font-semibold truncate max-w-[160px]">{match.competition}</span>
                  <span className="font-mono-num font-bold text-[var(--accent)]">LIVE {match.matchMinute || "72'"}</span>
                </div>
                <div className="flex items-center justify-between font-display font-bold text-sm text-[var(--text-primary)]">
                  <div className="flex items-center gap-2 min-w-0">
                    <TeamCrestBadge teamName={match.homeTeam} crestUrl={match.homeCrestUrl} size="sm" />
                    <span className="truncate">{match.homeTeam}</span>
                  </div>
                  <div className="font-mono-num text-base px-2.5 py-0.5 rounded-lg bg-[var(--card-bg)] border border-[var(--border)] shrink-0">
                    {match.liveHomeGoals ?? match.homeGoals ?? 1} - {match.liveAwayGoals ?? match.awayGoals ?? 1}
                  </div>
                  <div className="flex items-center gap-2 justify-end min-w-0">
                    <span className="truncate text-right">{match.awayTeam}</span>
                    <TeamCrestBadge teamName={match.awayTeam} crestUrl={match.awayCrestUrl} size="sm" />
                  </div>
                </div>
                <div className="flex items-center justify-between pt-2 border-t border-[var(--border)] text-[11px]">
                  <span className="text-[var(--text-secondary)]">Pick: <strong className="text-[var(--text-primary)]">{match.marketLabel || match.marketType}</strong></span>
                  <span className="font-mono-num text-[var(--accent)] font-semibold">{Math.round((match.probability || 0.65) * 100)}% Prob</span>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Borderless Matchday Editorial Hero + Three.js 3D Competition Orbit */}
      <section className="pitch-hero-surface pitch-tactical-grid matchday-hero rounded-3xl p-5 sm:p-7 overflow-hidden relative">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 xl:gap-8 items-stretch">
          {/* Editorial Lead & KPI Readout */}
          <div className="lg:col-span-5 flex flex-col justify-center space-y-5">
            <div className="space-y-3">
              <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--accent)]">
                <TacticalShieldIcon className="w-4 h-4 shrink-0" />
                <span>{formatUtc3DateReadable(activeSlateUtc3)}</span>
              </div>

              <h1 className="font-display font-extrabold text-3xl sm:text-4xl tracking-tight text-[var(--text-primary)] leading-[1.08]">
                A clearer view of
                <span className="hero-accent"> the game.</span>
              </h1>

              <p className="text-sm sm:text-[15px] text-[var(--text-secondary)] leading-relaxed max-w-xl">
                Thoughtful football insights for matchday. Explore goal projections, player booking notes, and verified results in one calm place.
              </p>
            </div>

            {/* Key Metrics (Borderless and background-free; third slot intentionally left empty) */}
            <div className="grid grid-cols-3 gap-4 sm:gap-6 items-start">
              <div className="py-1">
                <div className="text-[11px] font-semibold text-[var(--text-muted)]">
                  Today&apos;s Picks
                </div>
                <div className="font-mono-num text-3xl sm:text-4xl font-extrabold text-[var(--text-primary)] leading-tight mt-1">
                  {loading ? (
                    <span className="inline-block h-8 w-10 rounded-lg pitch-skeleton align-middle" aria-label="Loading count" />
                  ) : (
                    todayPredictions.length
                  )}
                </div>
                {!loading && activePlayerPickCount > 0 && (
                  <button
                    type="button"
                    onClick={() => onNavigateTab('cards')}
                    className="mt-1 text-[11px] font-semibold text-[var(--accent)] hover:underline cursor-pointer"
                  >
                    +{activePlayerPickCount} in Cards
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => onNavigateTab('results')}
                className="py-1 min-h-[44px] text-left hover:opacity-80 transition-opacity cursor-pointer"
              >
                <div className="text-[11px] font-semibold text-[var(--text-muted)]">Hit Rate</div>
                <div className="font-mono-num text-3xl sm:text-4xl font-extrabold text-[var(--accent)] leading-tight mt-1">
                  {data && data.performance.settledCount > 0
                    ? `${data.performance.hitRatePercent}%`
                    : 'Ledger'}
                </div>
              </button>

              <div aria-hidden="true" />
            </div>

            {/* Schedule & Local Clock Metadata (Borderless) */}
            <div className="pt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[var(--text-muted)]">
              <span className="inline-flex items-center gap-1.5 font-mono-num">
                <Clock className="w-3.5 h-3.5 text-[var(--accent)]" />
                Times shown in your local timezone
              </span>
              {data?.metadata.lastRunIso && (
                <span className="font-mono-num">
                  Updated {formatLocalDateTime(data.metadata.lastRunIso)}
                </span>
              )}
              {data?.metadata.coverageNote && (
                <span className="text-[11px] text-[var(--text-muted)] w-full leading-relaxed">
                  {sanitizePublicCopy(data.metadata.coverageNote)}
                </span>
              )}
            </div>
          </div>

          {/* Interactive 3D Three.js Competition Orbit */}
          <div className="lg:col-span-7 flex flex-col justify-center">
            <Suspense fallback={<div className="pitch-skeleton rounded-3xl aspect-[4/3] sm:aspect-[16/10] w-full" aria-label="Loading competitions" />}><ThreeCompetitionOrbitHero
              supportedLeagues={data?.metadata?.supportedLeagues}
              matchCountByCode={matchCountByCode}
              selectedCompetitionCode={selectedCompetitionCode}
              onSelectCompetition={setSelectedCompetitionCode}
            /></Suspense>
          </div>
        </div>
      </section>

      <div className="matchday-section-heading">
        <div><span className="section-eyebrow">TODAY&apos;S BOARD</span><h2>Today&apos;s selections</h2><p>Explore the fixtures that made the shortlist.</p></div>
        <div className="flex flex-wrap items-center gap-2.5">
          {parsedCompetitions.some((c) => (matchCountByCode[c.code] ?? 0) > 0) && (
            <select
              aria-label="Filter by competition"
              value={selectedCompetitionCode ?? ''}
              onChange={(e) => setSelectedCompetitionCode(e.target.value || null)}
              className="min-h-[36px] px-3 rounded-xl text-xs font-semibold text-[var(--text-primary)] cursor-pointer focus:outline-none"
              style={{ background: 'var(--surface-subtle)' }}
            >
              <option value="">
                All active leagues ({parsedCompetitions.filter((c) => (matchCountByCode[c.code] ?? 0) > 0).length})
              </option>
              {parsedCompetitions
                .filter((c) => (matchCountByCode[c.code] ?? 0) > 0)
                .map((comp) => (
                  <option key={comp.code} value={comp.code}>
                    {comp.shortName} ({matchCountByCode[comp.code]})
                  </option>
                ))}
            </select>
          )}
          <span className="section-count font-mono-num">{loading ? 'Updating' : `${visiblePredictions.length} ${visiblePredictions.length === 1 ? 'selection' : 'selections'}`}</span>
        </div>
      </div>

      {/* Active League Filter Indicator */}
      {activeFilterMeta && (
        <div
          className="rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3"
          style={{ background: 'var(--accent-soft)' }}
        >
          <div className="text-xs font-semibold text-[var(--text-primary)]">
            Showing fixtures for{' '}
            <span className="font-display font-extrabold text-[var(--accent)]">
              {activeFilterMeta.shortName} ({activeFilterMeta.code})
            </span>
          </div>
          <button
            type="button"
            onClick={() => setSelectedCompetitionCode(null)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold text-[var(--accent)] hover:opacity-85 cursor-pointer"
            style={{ background: 'var(--card-bg)' }}
          >
            <FilterX className="w-3.5 h-3.5" />
            Clear League Filter
          </button>
        </div>
      )}

      {/* Loading Skeletons */}
      {loading && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 2xl:gap-5">
          {Array.from({ length: 4 }).map((_, i) => (
            <MatchCardSkeleton key={i} />
          ))}
        </div>
      )}

      {/* Live Screening Banner When Pipeline Is Refreshing */}
      {!loading && leagueGroups.length === 0 && data?.metadata?.pipelineUpdating && (
        <div className="space-y-4">
          <div className="pitch-glass-card rounded-3xl p-6 sm:p-8 flex flex-col sm:flex-row items-center gap-4">
            <div
              className="w-12 h-12 rounded-2xl shrink-0 flex items-center justify-center"
              style={{ background: 'var(--accent-soft)' }}
            >
              <Loader2 className="w-6 h-6 text-[var(--accent)] animate-spin" />
            </div>
            <div className="text-center sm:text-left space-y-1">
              <h2 className="font-display font-bold text-lg text-[var(--text-primary)]">
                Matchday board updating...
              </h2>
              <p className="text-sm text-[var(--text-secondary)]">
                Reviewing today&apos;s fixtures and latest matchday updates. Selections will appear shortly.
              </p>
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 2xl:gap-5">
            {Array.from({ length: 4 }).map((_, i) => (
              <MatchCardSkeleton key={i} />
            ))}
          </div>
        </div>
      )}

      {/* Clean Professional Empty State */}
      {!loading && leagueGroups.length === 0 && !data?.metadata?.pipelineUpdating && (
        <div className="pitch-glass-card rounded-3xl p-8 sm:p-12 text-center space-y-3">
          <div
            className="w-12 h-12 rounded-2xl mx-auto flex items-center justify-center"
            style={{ background: 'var(--accent-soft)' }}
          >
            <MatchdayPitchIcon className="w-6 h-6 text-[var(--accent)]" />
          </div>
          <h2 className="font-display font-bold text-lg text-[var(--text-primary)]">
            {activeFilterMeta
              ? `No Active Picks in ${activeFilterMeta.shortName} Today`
              : !data ? 'Matchday data is unavailable' : 'No qualifying selections yet'}
          </h2>
          <p className="text-sm text-[var(--text-muted)] max-w-md mx-auto leading-relaxed">
            {activeFilterMeta
              ? 'Switch back to all competitions or check recent outcomes in the results archive.'
              : !data ? 'We could not load today’s fixtures right now. Please check your connection and try again shortly.' : 'Selections will appear here once today’s fixtures are reviewed and ready. Check back later or explore another tab.'}
          </p>
          <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
            {activeFilterMeta && (
              <button
                type="button"
                onClick={() => setSelectedCompetitionCode(null)}
                className="inline-flex items-center gap-2 px-5 min-h-[44px] rounded-xl text-xs font-bold text-[var(--accent)] cursor-pointer"
                style={{ background: 'var(--accent-soft)' }}
              >
                View All Competitions
              </button>
            )}
            {data && data.performance.settledCount > 0 && (
              <button
                type="button"
                onClick={() => onNavigateTab('results')}
                className="inline-flex items-center gap-2 px-5 min-h-[44px] rounded-xl text-xs font-bold cursor-pointer"
                style={{ background: 'var(--accent)', color: 'var(--accent-contrast)' }}
              >
                Inspect Settled Ledger ({data.performance.settledCount} matches)
              </button>
            )}
          </div>
        </div>
      )}

      {/* In-Tab Market Filter Buttons (Stage 6) */}
      {!loading && todayPredictions.length > 0 && (
        <div className="flex items-center gap-2 overflow-x-auto pb-2 scrollbar-none">
          {[
            { key: 'ALL', label: 'All Approved' },
            { key: 'OVER_2_5', label: 'Over 2.5 Goals' },
            { key: 'BTTS', label: 'BTTS Yes' },
            { key: '1X2', label: 'Match Result 1X2' },
            { key: 'GOALSCORER', label: 'Goalscorers' },
            { key: 'ASSIST', label: 'Assists' },
          ].map((filter) => {
            const isActive = activeMarketFilter === filter.key;
            return (
              <button
                key={filter.key}
                type="button"
                onClick={() => setActiveMarketFilter(filter.key)}
                className={`px-4 py-2 rounded-xl text-xs font-bold shrink-0 transition-all cursor-pointer ${
                  isActive
                    ? 'bg-[var(--accent)] text-[var(--accent-contrast)] shadow-xs'
                    : 'bg-[var(--card-bg)] text-[var(--text-secondary)] border border-[var(--border)] hover:border-[var(--accent)]'
                }`}
              >
                {filter.label}
              </button>
            );
          })}
        </div>
      )}

      {/* League-Grouped Verified Picks */}
      {!loading &&
        leagueGroups.map(([league, picks]) => (
          <section key={league} className="space-y-3">
            <div className="flex items-center justify-between px-1">
              <h2 className="font-display font-bold text-base sm:text-lg text-[var(--text-primary)] flex items-center gap-2.5">
                <span
                  className="w-1.5 h-5 rounded-full"
                  style={{ background: 'var(--accent)' }}
                />
                {league}
              </h2>
              <span className="font-mono-num text-xs font-semibold text-[var(--text-muted)]">
                {picks.length} {picks.length === 1 ? 'pick' : 'picks'}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 2xl:gap-5">
              {picks.map((pred) => (
                <MatchCard key={pred.id} prediction={pred} onSelect={onSelectPrediction} />
              ))}
            </div>
          </section>
        ))}

      {/* Upcoming Shortlist (ensures every shortlisted pre-kickoff pick is visible before it settles) */}
      {!loading && upcomingPredictions.length > 0 && (
        <section className="space-y-3 pt-2">
          <div className="flex items-center justify-between px-1">
            <h2 className="font-display font-bold text-base sm:text-lg text-[var(--text-primary)] flex items-center gap-2.5">
              <span className="w-1.5 h-5 rounded-full" style={{ background: 'var(--accent-bright)' }} />
              Upcoming Shortlist
            </h2>
            <span className="font-mono-num text-xs font-semibold text-[var(--text-muted)]">
              {upcomingPredictions.length} scheduled ahead
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 2xl:gap-5">
            {upcomingPredictions.map((pred) => (
              <MatchCard key={pred.id} prediction={pred} onSelect={onSelectPrediction} />
            ))}
          </div>
        </section>
      )}
      {/* Featured Player Cards (shown only when verified lineups/research exist) */}
      {!loading && featuredCards.length > 0 && (
        <section className="space-y-3 pt-2">
          <div className="flex items-center justify-between px-1">
            <h2 className="font-display font-bold text-base sm:text-lg text-[var(--text-primary)] flex items-center gap-2.5">
              <PlayerCardIcon className="w-4 h-4 text-[var(--accent)]" />
              Featured Player Cards
            </h2>
            <button
              type="button"
              onClick={() => onNavigateTab('cards')}
              className="text-xs font-semibold text-[var(--accent)] hover:opacity-80 cursor-pointer"
            >
              View all cards &amp; 2+ shots
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 2xl:gap-5">
            {featuredCards.map((card) => {
              const playerCrestUrl =
                card.playerTeam === card.homeTeam
                  ? card.homeCrestUrl
                  : card.playerTeam === card.awayTeam
                    ? card.awayCrestUrl
                    : card.homeCrestUrl ?? card.awayCrestUrl;
              return (
                <button
                  key={card.id}
                  type="button"
                  onClick={() => onSelectCard(card)}
                  className="pitch-glass-card rounded-2xl p-4 sm:p-5 text-left transition-transform hover:-translate-y-0.5 cursor-pointer space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <PlayerAvatar
                        playerName={card.playerName}
                        playerTeam={card.playerTeam}
                        photoUrl={card.playerPhotoUrl}
                        crestUrl={playerCrestUrl}
                        size="sm"
                      />
                      <div className="min-w-0">
                        <div className="font-display font-bold text-sm text-[var(--text-primary)] truncate">
                          {card.playerName}
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)] truncate flex items-center gap-1.5">
                          <span>{card.playerTeam}</span>
                          <span>·</span>
                          <span>{card.homeTeam} vs {card.awayTeam}</span>
                        </div>
                      </div>
                    </div>
                    <div className="text-right shrink-0 font-mono-num">
                      <div className="text-[11px] font-semibold text-[var(--accent)]">
                        {formatLocalTime(card.kickoffIso)}
                      </div>
                      <div className="text-[10px] font-medium text-[var(--text-muted)] mt-0.5">
                        {card.confirmedStarter || card.lineupStatus === 'CONFIRMED'
                          ? 'Confirmed XI'
                          : 'Projected XI'}
                      </div>
                    </div>
                  </div>
                  <p className="text-xs text-[var(--text-secondary)] line-clamp-2 leading-relaxed">
                    {sanitizePublicCopy(card.bookingAngle)}
                  </p>
                  <div className="flex items-center justify-between text-[11px] font-mono-num text-[var(--text-muted)] pt-0.5">
                    <span>
                      {(card.bookingProbability ?? 0) > 0
                        ? `Booking Prob ${Math.round((card.bookingProbability ?? 0) * 100)}%`
                        : card.position}
                    </span>
                    <div className="flex items-center gap-1">
                      <TeamCrestBadge teamName={card.homeTeam} crestUrl={card.homeCrestUrl} size="sm" />
                      <TeamCrestBadge teamName={card.awayTeam} crestUrl={card.awayCrestUrl} size="sm" />
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
};
