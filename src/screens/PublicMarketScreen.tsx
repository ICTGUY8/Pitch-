import React, { useMemo } from 'react';
import type { MarketType, MatchPrediction, PublicDashboardPayload } from '../types/pitch';
import { getTodayDateUtc3 } from '../utils/formatting';
import { MatchCard, MatchCardSkeleton } from '../components/MatchCard';
import { GoalpostOverIcon, MutualStrikeBttsIcon } from '../components/PitchIcons';

interface PublicMarketScreenProps {
  market: MarketType;
  data: PublicDashboardPayload | null;
  loading: boolean;
  onSelectPrediction: (pred: MatchPrediction) => void;
}

export const PublicMarketScreen: React.FC<PublicMarketScreenProps> = ({
  market,
  data,
  loading,
  onSelectPrediction,
}) => {
  const isOver = market === 'OVER_2_5';

  const filtered = useMemo(() => {
    if (!data) return [];
    const todayUtc3 = getTodayDateUtc3();
    const minKickoffMs = Date.now() - 3 * 3_600_000;
    return data.predictions
      .filter((p) => {
        if (
          p.verificationStatus !== 'VERIFIED' ||
          p.settlementStatus !== 'PENDING' ||
          p.market !== market
        ) {
          return false;
        }
        const koMs = Date.parse(p.kickoffIso);
        return p.matchDateUtc3 >= todayUtc3 || (Number.isFinite(koMs) && koMs >= minKickoffMs);
      })
      .sort((a, b) => a.kickoffIso.localeCompare(b.kickoffIso));
  }, [data, market]);

  const leagueGroups = useMemo(() => {
    const map = new Map<string, MatchPrediction[]>();
    for (const pred of filtered) {
      const comp = pred.competition || 'Major Competitions';
      const arr = map.get(comp) ?? [];
      arr.push(pred);
      map.set(comp, arr);
    }
    return Array.from(map.entries());
  }, [filtered]);

  return (
    <div className="space-y-6">
      <section className="pitch-glass-card pitch-tactical-grid rounded-3xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--accent)]">
            {isOver ? (
              <GoalpostOverIcon className="w-4 h-4" />
            ) : (
              <MutualStrikeBttsIcon className="w-4 h-4" />
            )}
            <span>{isOver ? 'Total Goals Desk' : 'Mutual Scoring Desk'}</span>
          </div>
          <h1 className="font-display font-extrabold text-2xl text-[var(--text-primary)]">
            {isOver ? 'Calibrated Over 2.5 Goals' : 'Both Teams To Score (BTTS Yes)'}
          </h1>
          <p className="text-sm text-[var(--text-secondary)] max-w-2xl">
            {isOver
              ? 'High-tempo matchups exceeding projected goal-rate thresholds with confirmed 1.44–2.20 pricing and risk review clearance.'
              : 'Fixtures pairing sustained home attacking output against porous away defensive splits with balanced goal expectation.'}
          </p>
        </div>

        <div
          className="rounded-2xl px-5 py-3 border border-[var(--border-subtle)] shrink-0"
          style={{ background: 'var(--surface-subtle)' }}
        >
          <div className="text-[11px] font-semibold text-[var(--text-muted)]">Active Dossiers</div>
          <div className="font-mono-num text-2xl font-extrabold text-[var(--accent)]">
            {loading ? '—' : filtered.length}
          </div>
        </div>
      </section>

      {loading && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <MatchCardSkeleton key={i} />
          ))}
        </div>
      )}

      {!loading && leagueGroups.length === 0 && (
        <div className="pitch-glass-card rounded-3xl p-10 text-center space-y-2.5">
          <div
            className="w-11 h-11 rounded-2xl mx-auto flex items-center justify-center border border-[var(--accent-border)]"
            style={{ background: 'var(--accent-soft)' }}
          >
            {isOver ? (
              <GoalpostOverIcon className="w-5 h-5 text-[var(--accent)]" />
            ) : (
              <MutualStrikeBttsIcon className="w-5 h-5 text-[var(--accent)]" />
            )}
          </div>
          <h2 className="font-display font-bold text-lg text-[var(--text-primary)]">
            No active {isOver ? 'Over 2.5 Goals' : 'BTTS Yes'} selections right now
          </h2>
          <p className="text-sm text-[var(--text-muted)] max-w-md mx-auto">
            Only fixtures passing both mathematical probability thresholds and value pricing rules
            within 1.44–2.20 appear in this slate.
          </p>
        </div>
      )}

      {!loading &&
        leagueGroups.map(([league, picks]) => (
          <section key={league} className="space-y-3">
            <div className="flex items-center justify-between px-1">
              <h2 className="font-display font-bold text-base text-[var(--text-primary)] flex items-center gap-2.5">
                <span className="w-1.5 h-5 rounded-full" style={{ background: 'var(--accent)' }} />
                {league}
              </h2>
              <span className="font-mono-num text-xs font-semibold text-[var(--text-muted)]">
                {picks.length} {picks.length === 1 ? 'pick' : 'picks'}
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
