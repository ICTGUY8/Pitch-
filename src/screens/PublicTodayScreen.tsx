import React, { useMemo } from 'react';
import { CalendarClock, ChevronDown, Info, Layers, Loader2, ShieldCheck } from 'lucide-react';
import type { MatchPrediction, PublicDashboardPayload } from '../types/pitch';
import { formatUtc3DateTime } from '../utils/formatting';
import { MatchCard, MatchCardSkeleton } from '../components/MatchCard';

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
  const [showCoverage, setShowCoverage] = React.useState(false);

  const activePredictions = useMemo(() => {
    if (!data) return [];
    return data.predictions
      .filter((p) => p.verificationStatus === 'VERIFIED' && p.settlementStatus === 'PENDING')
      .sort((a, b) => a.kickoffIso.localeCompare(b.kickoffIso));
  }, [data]);

  const leagueGroups = useMemo(() => {
    const map = new Map<string, MatchPrediction[]>();
    for (const pred of activePredictions) {
      const comp = pred.competition || 'Supported League';
      const arr = map.get(comp) ?? [];
      arr.push(pred);
      map.set(comp, arr);
    }
    return Array.from(map.entries());
  }, [activePredictions]);

  return (
    <div className="space-y-6">
      {/* Compact Editorial Hero */}
      <section className="pitch-glass-card rounded-3xl p-5 sm:p-7">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5">
          <div className="space-y-2 max-w-2xl">
            <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--accent)]">
              <ShieldCheck className="w-4 h-4" />
              <span>Free Public Match Feed · Over 2.5 &amp; BTTS Yes</span>
            </div>
            <h1 className="font-display font-extrabold text-2xl sm:text-3xl tracking-tight text-[var(--text-primary)]">
              Today&apos;s Verified Goal Predictions
            </h1>
            <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
              Every fixture passes Dixon-Coles Poisson scoring, bookmaker odds screening, web
              research, and 10 independent critic checks before appearing here.
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 shrink-0">
            <div
              className="rounded-2xl px-4 py-3 border border-[var(--border-subtle)]"
              style={{ background: 'var(--surface-subtle)' }}
            >
              <div className="text-[11px] font-semibold text-[var(--text-muted)]">Today&apos;s Picks</div>
              <div className="font-mono-num text-xl font-extrabold text-[var(--text-primary)] mt-0.5">
                {loading ? '—' : activePredictions.length}
              </div>
            </div>

            <button
              type="button"
              onClick={() => onNavigateTab('results')}
              className="rounded-2xl px-4 py-3 border border-[var(--border-subtle)] text-left hover:border-[var(--accent-border)] transition-colors cursor-pointer"
              style={{ background: 'var(--surface-subtle)' }}
            >
              <div className="text-[11px] font-semibold text-[var(--text-muted)]">Hit Rate</div>
              <div className="font-mono-num text-xl font-extrabold text-[var(--accent)] mt-0.5">
                {data && data.performance.settledCount > 0
                  ? `${data.performance.hitRatePercent}%`
                  : 'Track'}
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigateTab('odds')}
              className="col-span-2 sm:col-span-1 rounded-2xl px-4 py-3 border border-[var(--accent-border)] text-left transition-transform hover:-translate-y-0.5 cursor-pointer"
              style={{ background: 'var(--accent-soft)' }}
            >
              <div className="text-[11px] font-semibold text-[var(--accent)] flex items-center gap-1">
                <Layers className="w-3.5 h-3.5" />
                Odds Picker
              </div>
              <div className="font-mono-num text-sm font-extrabold text-[var(--text-primary)] mt-1">
                3 · 5 · 10 · 20x
              </div>
            </button>
          </div>
        </div>

        {/* Coverage & Schedule Strip */}
        <div className="mt-5 pt-4 border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--text-muted)]">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="inline-flex items-center gap-1.5 font-mono-num">
              <CalendarClock className="w-3.5 h-3.5 text-[var(--accent)]" />
              Daily run: 00:00 UTC+3
            </span>
            {data?.metadata.lastRunIso && (
              <span className="font-mono-num">
                Updated: {formatUtc3DateTime(data.metadata.lastRunIso)}
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={() => setShowCoverage((v) => !v)}
            className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--accent)] hover:underline cursor-pointer"
          >
            <Info className="w-3.5 h-3.5" />
            Supported league coverage
            <ChevronDown
              className={`w-3.5 h-3.5 transition-transform ${showCoverage ? 'rotate-180' : ''}`}
            />
          </button>
        </div>

        {showCoverage && data?.metadata && (
          <div
            className="mt-3 rounded-2xl p-3.5 border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)] space-y-2"
            style={{ background: 'var(--surface-subtle)' }}
          >
            <p>{data.metadata.coverageNote}</p>
            <div className="flex flex-wrap gap-1.5">
              {data.metadata.supportedLeagues.map((lg) => (
                <span
                  key={lg}
                  className="px-2 py-0.5 rounded-md border border-[var(--border-subtle)] text-[11px] font-medium"
                >
                  {lg}
                </span>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Loading Skeletons */}
      {loading && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <MatchCardSkeleton key={i} />
          ))}
        </div>
      )}

      {/* Auto-Screening Status When Visitor Triggers Pipeline */}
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
                Screening Today&apos;s Fixtures Live…
              </h2>
              <p className="text-sm text-[var(--text-secondary)]">
                Running Dixon-Coles Poisson scoring, bookmaker odds checks, and 12 verification
                agents. Verified picks will appear here automatically in a few seconds.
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

      {/* Empty State */}
      {!loading && leagueGroups.length === 0 && !data?.metadata?.pipelineUpdating && (
        <div className="pitch-glass-card rounded-3xl p-8 sm:p-12 text-center space-y-3">
          <div
            className="w-12 h-12 rounded-2xl mx-auto flex items-center justify-center border border-[var(--accent-border)]"
            style={{ background: 'var(--accent-soft)' }}
          >
            <CalendarClock className="w-6 h-6 text-[var(--accent)]" />
          </div>
          <h2 className="font-display font-bold text-lg text-[var(--text-primary)]">
            No verified fixtures queued yet for today
          </h2>
          <p className="text-sm text-[var(--text-muted)] max-w-md mx-auto">
            The daily Dixon-Coles and 12-agent funnel automatically screens supported competitions at{' '}
            <span className="font-mono-num font-semibold text-[var(--text-primary)]">
              00:00 UTC+3
            </span>{' '}
            and publishes only fixtures clearing strict probability and critic verification bars.
          </p>
          {data && data.performance.settledCount > 0 && (
            <div className="pt-2">
              <button
                type="button"
                onClick={() => onNavigateTab('results')}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold cursor-pointer"
                style={{ background: 'var(--accent)', color: 'var(--accent-contrast)' }}
              >
                View Settled History ({data.performance.settledCount} matches)
              </button>
            </div>
          )}
        </div>
      )}

      {/* League-Grouped Verified Picks */}
      {!loading &&
        leagueGroups.map(([league, picks]) => (
          <section key={league} className="space-y-3">
            <div className="flex items-center justify-between px-1">
              <h2 className="font-display font-bold text-base sm:text-lg text-[var(--text-primary)] flex items-center gap-2">
                <span
                  className="w-1.5 h-5 rounded-full"
                  style={{ background: 'var(--accent)' }}
                />
                {league}
              </h2>
              <span className="font-mono-num text-xs font-semibold text-[var(--text-muted)]">
                {picks.length} {picks.length === 1 ? 'match' : 'matches'}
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
