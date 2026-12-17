import React, { useMemo } from 'react';
import { ChevronDown, Clock, Info, Loader2 } from 'lucide-react';
import type { MatchPrediction, PublicDashboardPayload } from '../types/pitch';
import { formatUtc3DateReadable, formatUtc3DateTime, getTodayDateUtc3 } from '../utils/formatting';
import { MatchCard, MatchCardSkeleton } from '../components/MatchCard';
import {
  CouponTicketIcon,
  MatchdayPitchIcon,
  TacticalShieldIcon,
} from '../components/PitchIcons';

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
  const todayDateStr = useMemo(() => getTodayDateUtc3(), []);

  const activePredictions = useMemo(() => {
    if (!data) return [];
    const minKickoffMs = Date.now() - 3 * 3_600_000;
    return data.predictions
      .filter((p) => {
        if (p.verificationStatus !== 'VERIFIED' || p.settlementStatus !== 'PENDING') return false;
        const koMs = Date.parse(p.kickoffIso);
        return p.matchDateUtc3 >= todayDateStr || (Number.isFinite(koMs) && koMs >= minKickoffMs);
      })
      .sort((a, b) => a.kickoffIso.localeCompare(b.kickoffIso));
  }, [data, todayDateStr]);

  const leagueGroups = useMemo(() => {
    const map = new Map<string, MatchPrediction[]>();
    for (const pred of activePredictions) {
      const comp = pred.competition || 'Major Competitions';
      const arr = map.get(comp) ?? [];
      arr.push(pred);
      map.set(comp, arr);
    }
    return Array.from(map.entries());
  }, [activePredictions]);

  return (
    <div className="space-y-6">
      {/* Atmospheric Tactical Matchday Header */}
      <section className="pitch-glass-card pitch-tactical-grid rounded-3xl p-5 sm:p-7 overflow-hidden relative">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
          <div className="space-y-2.5 max-w-2xl">
            <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--accent)]">
              <TacticalShieldIcon className="w-4 h-4" />
              <span>{formatUtc3DateReadable(todayDateStr)} · Value Odds 1.44 – 2.20</span>
            </div>
            <h1 className="font-display font-extrabold text-2xl sm:text-3xl tracking-tight text-[var(--text-primary)]">
              Today&apos;s Matchday Goal Slate
            </h1>
            <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
              Every listed fixture is screened through bivariate Dixon-Coles goal modelling, live
              market pricing within the 1.44–2.20 value corridor, and independent tactical risk review.
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 shrink-0">
            <div
              className="rounded-2xl px-4 py-3 border border-[var(--border-subtle)]"
              style={{ background: 'var(--surface-subtle)' }}
            >
              <div className="text-[11px] font-semibold text-[var(--text-muted)]">Active Slate</div>
              <div className="font-mono-num text-2xl font-extrabold text-[var(--text-primary)] mt-0.5">
                {loading ? '—' : activePredictions.length}
              </div>
            </div>

            <button
              type="button"
              onClick={() => onNavigateTab('results')}
              className="rounded-2xl px-4 py-3 min-h-[44px] border border-[var(--border-subtle)] text-left hover:border-[var(--accent-border)] transition-colors cursor-pointer"
              style={{ background: 'var(--surface-subtle)' }}
            >
              <div className="text-[11px] font-semibold text-[var(--text-muted)]">Verified Hit Rate</div>
              <div className="font-mono-num text-2xl font-extrabold text-[var(--accent)] mt-0.5">
                {data && data.performance.settledCount > 0
                  ? `${data.performance.hitRatePercent}%`
                  : 'Ledger'}
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigateTab('odds')}
              className="col-span-2 sm:col-span-1 rounded-2xl px-4 py-3 min-h-[44px] border border-[var(--accent-border)] text-left transition-transform hover:-translate-y-0.5 cursor-pointer"
              style={{ background: 'var(--accent-soft)' }}
            >
              <div className="text-[11px] font-bold text-[var(--accent)] flex items-center gap-1.5">
                <CouponTicketIcon className="w-3.5 h-3.5" />
                Odds Coupons
              </div>
              <div className="font-mono-num text-sm font-extrabold text-[var(--text-primary)] mt-1">
                3x · 5x · 10x · 20x
              </div>
            </button>
          </div>
        </div>

        {/* Clean Desk Status & Competition Roster Strip */}
        <div className="mt-5 pt-4 border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--text-muted)]">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="inline-flex items-center gap-1.5 font-mono-num">
              <Clock className="w-3.5 h-3.5 text-[var(--accent)]" />
              Daily refresh: Midnight schedule
            </span>
            {data?.metadata.lastRunIso && (
              <span className="font-mono-num">
                Last desk update: {formatUtc3DateTime(data.metadata.lastRunIso)}
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={() => setShowCoverage((v) => !v)}
            className="inline-flex items-center gap-1.5 min-h-[44px] px-2 text-xs font-semibold text-[var(--accent)] hover:underline cursor-pointer"
          >
            <Info className="w-3.5 h-3.5" />
            <span>Tracked Competitions</span>
            <ChevronDown
              className={`w-3.5 h-3.5 transition-transform ${showCoverage ? 'rotate-180' : ''}`}
            />
          </button>
        </div>

        {showCoverage && data?.metadata && (
          <div
            className="mt-3 rounded-2xl p-3.5 border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)] space-y-2.5"
            style={{ background: 'var(--surface-subtle)' }}
          >
            <p className="leading-relaxed">{data.metadata.coverageNote}</p>
            <div className="flex flex-wrap gap-1.5">
              {data.metadata.supportedLeagues.map((lg) => (
                <span
                  key={lg}
                  className="px-2.5 py-1 rounded-md border border-[var(--border-subtle)] text-[11px] font-semibold"
                  style={{ background: 'var(--card-bg)' }}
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

      {/* Clean Professional Empty State (Zero leaked backend/credential errors) */}
      {!loading && leagueGroups.length === 0 && !data?.metadata?.pipelineUpdating && (
        <div className="pitch-glass-card rounded-3xl p-8 sm:p-12 text-center space-y-3">
          <div
            className="w-12 h-12 rounded-2xl mx-auto flex items-center justify-center border border-[var(--accent-border)]"
            style={{ background: 'var(--accent-soft)' }}
          >
            <MatchdayPitchIcon className="w-6 h-6 text-[var(--accent)]" />
          </div>
          <h2 className="font-display font-bold text-lg text-[var(--text-primary)]">
            Awaiting Qualifying Matchday Value
          </h2>
          <p className="text-sm text-[var(--text-muted)] max-w-md mx-auto leading-relaxed">
            Selections are published automatically once fixtures clear quantitative goal projections,
            1.44–2.20 pricing criteria, and multi-desk tactical review.
          </p>
          {data && data.performance.settledCount > 0 && (
            <div className="pt-2">
              <button
                type="button"
                onClick={() => onNavigateTab('results')}
                className="inline-flex items-center gap-2 px-5 min-h-[44px] rounded-xl text-xs font-bold cursor-pointer"
                style={{ background: 'var(--accent)', color: 'var(--accent-contrast)' }}
              >
                Inspect Settled Ledger ({data.performance.settledCount} matches)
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
