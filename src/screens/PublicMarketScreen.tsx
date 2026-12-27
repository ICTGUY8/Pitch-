import React, { useEffect, useMemo, useState } from 'react';
import type { MarketType, MatchPrediction, PublicDashboardPayload } from '../types/pitch';
import { formatUtc3Date } from '../utils/formatting';
import {
  isAllowedKickoffTimeUtc3,
  resolveActiveSlateDateUtc3,
} from '../engine/dailyWindowAndCardRules';
import { classifyCompetitionTier } from '../engine/coordinatorEngine';
import { sortMajorLeaguesFirst } from '../engine/cardContenderScreener';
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
  const activeSlateUtc3 = resolveActiveSlateDateUtc3(data?.metadata?.slateDateUtc3);
  const [heroImgError, setHeroImgError] = useState(false);

  useEffect(() => {
    setHeroImgError(false);
  }, [market]);

  const filtered = useMemo(() => {
    if (!data) return [];
    const minKickoffMs = Date.now() - 3 * 3_600_000;
    const eligible = data.predictions.filter((p) => {
      if (
        p.verificationStatus !== 'VERIFIED' ||
        p.settlementStatus !== 'PENDING' ||
        p.market !== market
      ) {
        return false;
      }
      const koMs = Date.parse(p.kickoffIso);
      return (
        isAllowedKickoffTimeUtc3(p.kickoffIso, activeSlateUtc3) &&
        (!Number.isFinite(koMs) || koMs >= minKickoffMs)
      );
    });
    return sortMajorLeaguesFirst(eligible);
  }, [data, market, activeSlateUtc3]);

  const upcomingMarketPicks = useMemo(() => {
    if (!data) return [];
    const eligible = data.predictions.filter((p) => {
      if (
        p.verificationStatus !== 'VERIFIED' ||
        p.settlementStatus !== 'PENDING' ||
        p.market !== market
      ) {
        return false;
      }
      const predUtc3Date = p.matchDateUtc3 || formatUtc3Date(p.kickoffIso);
      return Boolean(predUtc3Date && predUtc3Date > activeSlateUtc3);
    });
    return sortMajorLeaguesFirst(eligible);
  }, [data, market, activeSlateUtc3]);

  const leagueGroups = useMemo(() => {
    const map = new Map<string, MatchPrediction[]>();
    for (const pred of filtered) {
      const comp = pred.competition || 'Major Competitions';
      const arr = map.get(comp) ?? [];
      arr.push(pred);
      map.set(comp, arr);
    }
    return Array.from(map.entries()).sort(([compA], [compB]) => {
      const ta = classifyCompetitionTier(compA).tier;
      const tb = classifyCompetitionTier(compB).tier;
      if (ta !== tb) return ta - tb;
      return compA.localeCompare(compB);
    });
  }, [filtered]);

  const activeCountDisplay = loading ? '...' : String(filtered.length);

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
                  'linear-gradient(125deg, rgba(15,23,42,0.68) 0%, rgba(29,78,216,0.48) 55%, rgba(11,27,54,0.66) 100%)',
              }}
            />
          )}

          {/* Measured Translucent Scrim for WCAG AA Readability */}
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-t from-black/62 via-black/26 to-black/10"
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
                  'linear-gradient(120deg, rgba(190,18,60,0.42) 0%, rgba(11,27,54,0.62) 50%, rgba(29,78,216,0.42) 100%)',
              }}
            />
          )}

          {/* Measured Translucent Scrim for WCAG AA Readability */}
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-t from-black/62 via-black/26 to-black/10"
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
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 2xl:gap-5">
          {Array.from({ length: 4 }).map((_, i) => (
            <MatchCardSkeleton key={i} />
          ))}
        </div>
      )}

      {!loading && leagueGroups.length === 0 && (
        <div className="pitch-glass-card rounded-3xl p-10 text-center space-y-2.5">
          <div
            className="w-11 h-11 rounded-2xl mx-auto flex items-center justify-center"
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
            New fixtures will appear here as soon as the latest matchday slate is published.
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

            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 2xl:gap-5">
              {picks.map((pred) => (
                <MatchCard key={pred.id} prediction={pred} onSelect={onSelectPrediction} />
              ))}
            </div>
          </section>
        ))}

      {!loading && upcomingMarketPicks.length > 0 && (
        <section className="space-y-3 pt-2">
          <div className="flex items-center justify-between px-1">
            <h2 className="font-display font-bold text-base text-[var(--text-primary)] flex items-center gap-2.5">
              <span className="w-1.5 h-5 rounded-full" style={{ background: 'var(--accent-bright)' }} />
              Upcoming Shortlist
            </h2>
            <span className="font-mono-num text-xs font-semibold text-[var(--text-muted)]">
              {upcomingMarketPicks.length} scheduled ahead
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 2xl:gap-5">
            {upcomingMarketPicks.map((pred) => (
              <MatchCard key={pred.id} prediction={pred} onSelect={onSelectPrediction} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
