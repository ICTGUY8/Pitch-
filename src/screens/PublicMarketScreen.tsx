import React, { useMemo } from 'react';
import { Flame, Repeat } from 'lucide-react';
import type { MarketType, MatchPrediction, PublicDashboardPayload } from '../types/pitch';
import { MatchCard, MatchCardSkeleton } from '../components/MatchCard';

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
    return data.predictions
      .filter(
        (p) =>
          p.verificationStatus === 'VERIFIED' &&
          p.settlementStatus === 'PENDING' &&
          p.market === market
      )
      .sort((a, b) => a.kickoffIso.localeCompare(b.kickoffIso));
  }, [data, market]);

  const leagueGroups = useMemo(() => {
    const map = new Map<string, MatchPrediction[]>();
    for (const pred of filtered) {
      const comp = pred.competition || 'Supported League';
      const arr = map.get(comp) ?? [];
      arr.push(pred);
      map.set(comp, arr);
    }
    return Array.from(map.entries());
  }, [filtered]);

  return (
    <div className="space-y-6">
      <section className="pitch-glass-card rounded-3xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--accent)]">
            {isOver ? <Flame className="w-4 h-4" /> : <Repeat className="w-4 h-4" />}
            <span>{isOver ? 'Total Goals Market' : 'Mutual Scoring Market'}</span>
          </div>
          <h1 className="font-display font-extrabold text-2xl text-[var(--text-primary)]">
            {isOver ? 'Over 2.5 Goals Picks' : 'Both Teams To Score (BTTS Yes)'}
          </h1>
          <p className="text-sm text-[var(--text-secondary)]">
            {isOver
              ? 'Matches projected at 3+ total goals passing Dixon-Coles λ thresholds and 10 critic checks.'
              : 'Matches where both attacks demonstrate strong scoring probabilities against opponent defensive splits.'}
          </p>
        </div>

        <div
          className="rounded-2xl px-4 py-3 border border-[var(--border-subtle)] shrink-0"
          style={{ background: 'var(--surface-subtle)' }}
        >
          <div className="text-[11px] font-semibold text-[var(--text-muted)]">Verified Active</div>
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
        <div className="pitch-glass-card rounded-3xl p-10 text-center space-y-2">
          <h2 className="font-display font-bold text-lg text-[var(--text-primary)]">
            No {isOver ? 'Over 2.5 Goals' : 'BTTS Yes'} picks active right now
          </h2>
          <p className="text-sm text-[var(--text-muted)] max-w-md mx-auto">
            Only fixtures passing both mathematical probability thresholds and multi-agent critic
            verification appear in this feed.
          </p>
        </div>
      )}

      {!loading &&
        leagueGroups.map(([league, picks]) => (
          <section key={league} className="space-y-3">
            <div className="flex items-center justify-between px-1">
              <h2 className="font-display font-bold text-base text-[var(--text-primary)] flex items-center gap-2">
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
