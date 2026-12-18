import React, { useMemo, useState } from 'react';
import type { MarketType, MatchPrediction, PublicDashboardPayload } from '../types/pitch';
import { formatLocalDate, getLocalDateKey } from '../utils/formatting';
import { MatchCard, MatchCardSkeleton } from '../components/MatchCard';
import { GoalpostOverIcon, MutualStrikeBttsIcon } from '../components/PitchIcons';
import over25GoalsBannerUrl from '../assets/images/over25_goals_4k_1797555527600.jpg';
import bttsSplitStrikersUrl from '../assets/images/btts_split_strikers_1797550396812.jpg';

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
  const todayLocalStr = getLocalDateKey();
  const [heroImgError, setHeroImgError] = useState(false);

  const filtered = useMemo(() => {
    if (!data) return [];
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
        const predLocalDate = formatLocalDate(p.kickoffIso);
        const isLocalToday = predLocalDate
          ? predLocalDate === todayLocalStr
          : p.matchDateUtc3 === todayLocalStr;
        return isLocalToday && (!Number.isFinite(koMs) || koMs >= minKickoffMs);
      })
      .sort((a, b) => a.kickoffIso.localeCompare(b.kickoffIso));
  }, [data, market, todayLocalStr]);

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

  const activeCountDisplay = loading ? '—' : String(filtered.length);

  return (
    <div className="space-y-6">
      {isOver ? (
        <section className="relative rounded-3xl overflow-hidden shadow-xl min-h-[230px] sm:min-h-[280px] flex items-end">
          {/* Borderless 4K Over 2.5 Action Photograph */}
          {!heroImgError ? (
            <img
              src={over25GoalsBannerUrl}
              alt="Striker firing an unstoppable high-scoring volley into the top corner past the goalkeeper"
              referrerPolicy="no-referrer"
              onError={() => setHeroImgError(true)}
              className="absolute inset-0 w-full h-full object-cover object-center"
            />
          ) : (
            <div
              aria-hidden="true"
              className="absolute inset-0"
              style={{
                background:
                  'linear-gradient(125deg, rgba(15,23,42,0.95) 0%, rgba(29,78,216,0.75) 55%, rgba(11,27,54,0.95) 100%)',
              }}
            />
          )}

          {/* Measured Gradient Scrim for WCAG AA Readability */}
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-t from-black/88 via-black/38 to-black/15"
          />

          <div className="relative z-10 w-full p-6 sm:p-8">
            <div className="font-mono-num text-4xl sm:text-5xl font-extrabold text-white leading-none tracking-tight">
              {activeCountDisplay}
            </div>
            <h1 className="font-display font-extrabold text-2xl sm:text-3xl text-white tracking-tight mt-2">
              Over 2.5 Goals
            </h1>
          </div>
        </section>
      ) : (
        <section className="relative rounded-3xl overflow-hidden shadow-xl min-h-[230px] sm:min-h-[280px] flex items-end">
          {/* Borderless Split Left-Right Dual Strikers Scoring Hero */}
          {!heroImgError ? (
            <img
              src={bttsSplitStrikersUrl}
              alt="Home and away strikers scoring at opposing goalposts under night stadium lights"
              referrerPolicy="no-referrer"
              onError={() => setHeroImgError(true)}
              className="absolute inset-0 w-full h-full object-cover object-center"
            />
          ) : (
            <div
              aria-hidden="true"
              className="absolute inset-0"
              style={{
                background:
                  'linear-gradient(120deg, rgba(190,18,60,0.45) 0%, rgba(11,27,54,0.92) 50%, rgba(29,78,216,0.5) 100%)',
              }}
            />
          )}

          {/* Measured Gradient Scrim for WCAG AA Readability */}
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-t from-black/88 via-black/38 to-black/15"
          />

          <div className="relative z-10 w-full p-6 sm:p-8">
            <div className="font-mono-num text-4xl sm:text-5xl font-extrabold text-white leading-none tracking-tight">
              {activeCountDisplay}
            </div>
            <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-white/85 mt-3">
              <MutualStrikeBttsIcon className="w-4 h-4 text-[var(--accent-bright)]" />
              <span>Home Goal · Away Goal</span>
            </div>
            <h1 className="font-display font-extrabold text-2xl sm:text-3xl text-white tracking-tight mt-1">
              Both Teams To Score
            </h1>
          </div>
        </section>
      )}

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
            Only fixtures passing both quantitative probability thresholds and value pricing rules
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
