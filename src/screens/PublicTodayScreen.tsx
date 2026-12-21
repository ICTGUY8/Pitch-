import React, { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { Clock, FilterX, Loader2 } from 'lucide-react';
import type { MatchPrediction, PublicDashboardPayload } from '../types/pitch';
import {
  formatLocalDate,
  formatLocalDateReadable,
  formatLocalDateTime,
  getLocalDateKey,
  sanitizePublicCopy,
} from '../utils/formatting';
import { MatchCard, MatchCardSkeleton } from '../components/MatchCard';
import {
  CouponTicketIcon,
  MatchdayPitchIcon,
  TacticalShieldIcon,
} from '../components/PitchIcons';
const ThreeCompetitionOrbitHero = lazy(() => import('../components/ThreeCompetitionOrbitHero').then((module) => ({ default: module.ThreeCompetitionOrbitHero }))); 
import {
  matchesCompetitionFilter,
  parseTrackedCompetitions,
} from '../data/competitionCatalog';

interface PublicTodayScreenProps {
  data: PublicDashboardPayload | null;
  loading: boolean;
  onSelectPrediction: (pred: MatchPrediction) => void;
  onNavigateTab: (tab: 'today' | 'over25' | 'btts' | 'odds' | 'results') => void;
}

export const PublicTodayScreen: React.FC<PublicTodayScreenProps> = ({
  data,
  loading,
  onSelectPrediction,
  onNavigateTab,
}) => {
  const [selectedCompetitionCode, setSelectedCompetitionCode] = useState<string | null>(null);
  const [todayLocalStr, setTodayLocalStr] = useState(getLocalDateKey);
  useEffect(() => {
    const updateDate = () => setTodayLocalStr(getLocalDateKey());
    const timer = window.setInterval(updateDate, 60_000);
    document.addEventListener('visibilitychange', updateDate);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', updateDate); };
  }, []);

  // Strict browser-local calendar date filtering so tomorrow's UTC+3 games stay separated
  const todayPredictions = useMemo(() => {
    if (!data) return [];
    const minKickoffMs = Date.now() - 3 * 3_600_000;
    return data.predictions
      .filter((p) => {
        if (p.verificationStatus !== 'VERIFIED' || p.settlementStatus !== 'PENDING') return false;
        const localDay = formatLocalDate(p.kickoffIso);
        if (localDay !== todayLocalStr) return false;
        const koMs = Date.parse(p.kickoffIso);
        return Number.isFinite(koMs) ? koMs >= minKickoffMs : true;
      })
      .sort((a, b) => a.kickoffIso.localeCompare(b.kickoffIso));
  }, [data, todayLocalStr]);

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

  const activeFilterMeta = useMemo(
    () =>
      selectedCompetitionCode
        ? parsedCompetitions.find((c) => c.code === selectedCompetitionCode) ?? null
        : null,
    [parsedCompetitions, selectedCompetitionCode]
  );

  const visiblePredictions = useMemo(() => {
    if (!activeFilterMeta) return todayPredictions;
    return todayPredictions.filter((p) => matchesCompetitionFilter(p.competition, activeFilterMeta));
  }, [todayPredictions, activeFilterMeta]);

  const leagueGroups = useMemo(() => {
    const map = new Map<string, MatchPrediction[]>();
    for (const pred of visiblePredictions) {
      const comp = pred.competition || 'Major Competitions';
      const arr = map.get(comp) ?? [];
      arr.push(pred);
      map.set(comp, arr);
    }
    return Array.from(map.entries());
  }, [visiblePredictions]);

  return (
    <div className="space-y-6">
      {/* Borderless Matchday Editorial Hero + Three.js 3D Competition Orbit */}
      <section className="pitch-hero-surface pitch-tactical-grid matchday-hero rounded-3xl p-5 sm:p-7 overflow-hidden relative">
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-center">
          {/* Editorial Lead & KPI Readout */}
          <div className="xl:col-span-6 space-y-5">
            <div className="space-y-3">
              <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--accent)]">
                <TacticalShieldIcon className="w-4 h-4 shrink-0" />
                <span>{formatLocalDateReadable(todayLocalStr)} · Corridor 1.44 – 2.20</span>
              </div>

              <h1 className="font-display font-extrabold text-3xl sm:text-4xl tracking-tight text-[var(--text-primary)] leading-[1.08]">
                A clearer view of
                <span className="hero-accent"> the game.</span>
              </h1>

              <p className="text-sm sm:text-[15px] text-[var(--text-secondary)] leading-relaxed max-w-xl">
                Thoughtful football insights for matchday. Explore goal projections, market context and verified picks, all in one place.
              </p>
            </div>

            {/* Key Desk Metrics (Borderless) */}
            <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
              <div
                className="rounded-2xl px-3.5 py-3 shadow-xs"
                style={{ background: 'var(--surface-subtle)' }}
              >
                <div className="text-[11px] font-semibold text-[var(--text-muted)]">
                  Today&apos;s Picks
                </div>
                <div className="font-mono-num text-xl sm:text-2xl font-extrabold text-[var(--text-primary)] mt-0.5">
                  {loading ? '—' : todayPredictions.length}
                </div>
              </div>

              <button
                type="button"
                onClick={() => onNavigateTab('results')}
                className="rounded-2xl px-3.5 py-3 min-h-[44px] shadow-xs text-left hover:opacity-90 transition-opacity cursor-pointer"
                style={{ background: 'var(--surface-subtle)' }}
              >
                <div className="text-[11px] font-semibold text-[var(--text-muted)]">Hit Rate</div>
                <div className="font-mono-num text-xl sm:text-2xl font-extrabold text-[var(--accent)] mt-0.5">
                  {data && data.performance.settledCount > 0
                    ? `${data.performance.hitRatePercent}%`
                    : 'Ledger'}
                </div>
              </button>

              <button
                type="button"
                onClick={() => onNavigateTab('odds')}
                className="rounded-2xl px-3.5 py-3 min-h-[44px] shadow-xs text-left transition-transform hover:-translate-y-0.5 cursor-pointer"
                style={{ background: 'var(--accent-soft)' }}
              >
                <div className="text-[11px] font-bold text-[var(--accent)] flex items-center gap-1">
                  <CouponTicketIcon className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">Coupons</span>
                </div>
                <div className="font-mono-num text-xs sm:text-sm font-extrabold text-[var(--text-primary)] mt-1.5">
                  3x · 5x · 10x · 20x
                </div>
              </button>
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
          <div className="xl:col-span-6">
            <Suspense fallback={<div className="pitch-skeleton rounded-3xl min-h-[280px]" aria-label="Loading competitions" />}><ThreeCompetitionOrbitHero
              supportedLeagues={data?.metadata?.supportedLeagues}
              matchCountByCode={matchCountByCode}
              selectedCompetitionCode={selectedCompetitionCode}
              onSelectCompetition={setSelectedCompetitionCode}
            /></Suspense>
          </div>
        </div>
      </section>

      <div className="matchday-section-heading">
        <div><span className="section-eyebrow">THE MATCHDAY DESK</span><h2>Today’s selections</h2><p>Explore the fixtures that made the shortlist.</p></div>
        <span className="section-count">{loading ? 'Updating' : `${visiblePredictions.length} ${visiblePredictions.length === 1 ? 'selection' : 'selections'}`}</span>
      </div>

      {/* Active League Filter Indicator */}
      {activeFilterMeta && (
        <div
          className="rounded-2xl px-4 py-3 border border-[var(--accent-border)] flex flex-wrap items-center justify-between gap-3"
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
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border border-[var(--accent-border)] text-[var(--accent)] hover:opacity-85 cursor-pointer"
            style={{ background: 'var(--card-bg)' }}
          >
            <FilterX className="w-3.5 h-3.5" />
            Clear League Filter
          </button>
        </div>
      )}

      {/* Loading Skeletons */}
      {loading && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <MatchCardSkeleton key={i} />
          ))}
        </div>
      )}

      {/* Live Screening Banner When Pipeline Is Refreshing */}
      {!loading && leagueGroups.length === 0 && data?.metadata?.pipelineUpdating && (
        <div className="space-y-4">
          <div className="pitch-glass-card rounded-3xl p-6 sm:p-8 flex flex-col sm:flex-row items-center gap-4 border border-[var(--accent-border)]">
            <div
              className="w-12 h-12 rounded-2xl shrink-0 flex items-center justify-center border border-[var(--accent-border)]"
              style={{ background: 'var(--accent-soft)' }}
            >
              <Loader2 className="w-6 h-6 text-[var(--accent)] animate-spin" />
            </div>
            <div className="text-center sm:text-left space-y-1">
              <h2 className="font-display font-bold text-lg text-[var(--text-primary)]">
                Matchday Desk Updating…
              </h2>
              <p className="text-sm text-[var(--text-secondary)]">
                Scoring today&apos;s fixture schedule, syncing live bookmaker odds, and running
                independent risk checks. Qualified selections will populate shortly.
              </p>
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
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
            className="w-12 h-12 rounded-2xl mx-auto flex items-center justify-center border border-[var(--accent-border)]"
            style={{ background: 'var(--accent-soft)' }}
          >
            <MatchdayPitchIcon className="w-6 h-6 text-[var(--accent)]" />
          </div>
          <h2 className="font-display font-bold text-lg text-[var(--text-primary)]">
            {activeFilterMeta
              ? `No Active Qualifying Picks in ${activeFilterMeta.shortName} Today`
              : !data ? 'Matchday data is unavailable' : 'No qualifying selections yet'}
          </h2>
          <p className="text-sm text-[var(--text-muted)] max-w-md mx-auto leading-relaxed">
            {activeFilterMeta
              ? 'Switch back to all competitions or inspect settled outcomes in the ledger while new fixtures clear the 1.44–2.20 pricing corridor.'
              : !data ? 'We couldn’t load the matchday desk right now. Please check your connection and try again shortly.' : 'Selections will appear here when today’s fixtures meet the model and verification criteria. Check back later or explore another market.'}
          </p>
          <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
            {activeFilterMeta && (
              <button
                type="button"
                onClick={() => setSelectedCompetitionCode(null)}
                className="inline-flex items-center gap-2 px-5 min-h-[44px] rounded-xl text-xs font-bold border border-[var(--accent-border)] text-[var(--accent)] cursor-pointer"
                style={{ background: 'var(--accent-soft)' }}
              >
                View All 12 Competitions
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
                {picks.length} {picks.length === 1 ? 'dossier' : 'dossiers'}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {picks.map((pred) => (
                <MatchCard key={pred.id} prediction={pred} onSelect={onSelectPrediction} />
              ))}
            </div>
          </section>
        ))}
    </div>
  );
};
