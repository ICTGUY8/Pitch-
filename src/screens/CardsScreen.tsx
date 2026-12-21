import React, { useMemo, useState } from 'react';
import { Clock, ShieldCheck } from 'lucide-react';
import type { PlayerCardPrediction, PublicDashboardPayload } from '../types/pitch';
import {
  formatLocalDateReadable,
  formatLocalTime,
  getLocalDateKey,
  sanitizePublicCopy,
} from '../utils/formatting';
import { PlayerCardIcon } from '../components/PitchIcons';
import { TeamCrestBadge } from '../components/TeamCrestBadge';
import { CardsActionReel } from '../components/CardsActionReel';

interface CardsScreenProps {
  data: PublicDashboardPayload | null;
  loading: boolean;
  onSelectCard: (card: PlayerCardPrediction) => void;
}

export const CardsScreen: React.FC<CardsScreenProps> = ({ data, loading, onSelectCard }) => {
  const [selectedLeague, setSelectedLeague] = useState<string>('ALL');
  const todayLocalStr = getLocalDateKey();

  const verifiedCards = useMemo(() => {
    const minKickoffMs = Date.now() - 3 * 3_600_000;
    return (data?.cardPredictions ?? [])
      .filter((c) => {
        if (c.verificationStatus !== 'VERIFIED' || !c.confirmedStarter) return false;
        if (c.settlementStatus !== 'PENDING') return false;
        const koMs = Date.parse(c.kickoffIso);
        return !Number.isFinite(koMs) || koMs >= minKickoffMs;
      })
      .sort((a, b) => a.kickoffIso.localeCompare(b.kickoffIso));
  }, [data?.cardPredictions]);

  const leagues = useMemo(() => {
    const unique = Array.from(new Set(verifiedCards.map((c) => c.competition))).sort();
    return ['ALL', ...unique];
  }, [verifiedCards]);

  const visibleCards = useMemo(() => {
    if (selectedLeague === 'ALL') return verifiedCards;
    return verifiedCards.filter((c) => c.competition === selectedLeague);
  }, [verifiedCards, selectedLeague]);

  const settledCards = useMemo(
    () =>
      (data?.cardPredictions ?? [])
        .filter((c) => c.verificationStatus === 'VERIFIED' && c.settlementStatus !== 'PENDING')
        .sort((a, b) => b.kickoffIso.localeCompare(a.kickoffIso))
        .slice(0, 8),
    [data?.cardPredictions]
  );

  return (
    <div className="space-y-6">
      {/* Borderless Editorial Hero + Sliding Right-to-Left Action Reel */}
      <section className="pitch-hero-surface rounded-3xl overflow-hidden relative">
        <div className="p-6 sm:p-8 pb-5 sm:pb-6 space-y-3 max-w-2xl">
          <div className="font-mono-num text-4xl sm:text-5xl font-extrabold text-[var(--accent)] leading-none tracking-tight">
            {loading ? '...' : verifiedCards.length}
          </div>
          <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--accent)] pt-1">
            <PlayerCardIcon className="w-4 h-4 shrink-0" />
            <span>{formatLocalDateReadable(todayLocalStr)} · Player Bookings</span>
          </div>
          <h1 className="font-display font-extrabold text-3xl sm:text-4xl tracking-tight text-[var(--text-primary)] leading-[1.08]">
            To Be Carded
          </h1>
          <p className="text-sm sm:text-[15px] text-[var(--text-secondary)] leading-relaxed">
            Confirmed starters with elevated matchday booking pressure. Yellow, second yellow, or
            straight red all count equally. Unconfirmed lineups stay hidden until verified.
          </p>
        </div>

        <CardsActionReel />
      </section>

      {/* Competition Filter Strip */}
      {leagues.length > 2 && (
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {leagues.map((league) => {
            const active = selectedLeague === league;
            return (
              <button
                key={league}
                type="button"
                onClick={() => setSelectedLeague(league)}
                className="shrink-0 px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer min-h-[38px]"
                style={{
                  background: active ? 'var(--accent)' : 'var(--surface-subtle)',
                  color: active ? 'var(--accent-contrast)' : 'var(--text-secondary)',
                }}
              >
                {league === 'ALL' ? 'All Competitions' : league}
              </button>
            );
          })}
        </div>
      )}

      {/* Loading Skeletons */}
      {loading && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="pitch-glass-card rounded-2xl p-5 h-44 pitch-skeleton" />
          ))}
        </div>
      )}

      {/* Honest Empty State when Lineups/Referees Aren't Verified Yet */}
      {!loading && visibleCards.length === 0 && (
        <div className="pitch-glass-card rounded-3xl p-8 sm:p-12 text-center space-y-3">
          <div
            className="w-12 h-12 rounded-2xl mx-auto flex items-center justify-center"
            style={{ background: 'var(--accent-soft)' }}
          >
            <PlayerCardIcon className="w-6 h-6 text-[var(--accent)]" />
          </div>
          <h2 className="font-display font-bold text-lg text-[var(--text-primary)]">
            No confirmed player card picks yet
          </h2>
          <p className="text-sm text-[var(--text-muted)] max-w-md mx-auto leading-relaxed">
            Selections appear here only after official starting lineups and fixture research are
            verified before kickoff. Check back closer to match time.
          </p>
        </div>
      )}

      {/* Verified Player Card Picks Grid */}
      {!loading && visibleCards.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {visibleCards.map((card) => (
            <button
              key={card.id}
              type="button"
              onClick={() => onSelectCard(card)}
              className="pitch-glass-card rounded-2xl p-5 text-left transition-transform hover:-translate-y-0.5 cursor-pointer flex flex-col gap-3.5"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="flex items-center -space-x-2 shrink-0">
                    <TeamCrestBadge teamName={card.homeTeam} crestUrl={card.homeCrestUrl} size="sm" />
                    <TeamCrestBadge teamName={card.awayTeam} crestUrl={card.awayCrestUrl} size="sm" />
                  </div>
                  <div className="min-w-0">
                    <div className="font-display font-extrabold text-base text-[var(--text-primary)] truncate">
                      {card.playerName}
                    </div>
                    <div className="text-[11px] font-medium text-[var(--text-secondary)] truncate">
                      {card.playerTeam} · {card.position}
                    </div>
                  </div>
                </div>
                <span
                  className="shrink-0 px-2.5 py-1 rounded-lg text-[10px] font-bold uppercase tracking-wider text-[var(--accent)]"
                  style={{ background: 'var(--accent-soft)' }}
                >
                  Any Card
                </span>
              </div>

              <p className="text-[13px] leading-relaxed text-[var(--text-secondary)] line-clamp-2">
                {sanitizePublicCopy(card.bookingAngle)}
              </p>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-muted)] pt-1">
                <span className="truncate">
                  {card.homeTeam} vs {card.awayTeam} · {card.competition}
                </span>
                <span className="inline-flex items-center gap-1 font-mono-num shrink-0">
                  <Clock className="w-3 h-3 text-[var(--accent)]" />
                  {formatLocalTime(card.kickoffIso)}
                </span>
              </div>

              {(card.refereeName ||
                typeof card.confidenceScore === 'number' ||
                typeof card.criticPasses === 'number') && (
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] text-[var(--text-muted)]">
                  {card.refereeName ? (
                    <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
                      <ShieldCheck className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                      <span className="truncate">Referee: {card.refereeName}</span>
                    </span>
                  ) : (
                    <span />
                  )}
                  {(typeof card.confidenceScore === 'number' ||
                    typeof card.criticPasses === 'number') && (
                    <span className="font-mono-num font-semibold text-[var(--text-secondary)] shrink-0">
                      {[
                        typeof card.confidenceScore === 'number'
                          ? `${Math.round(Math.min(1, Math.max(0, card.confidenceScore)) * 100)}%`
                          : null,
                        typeof card.criticPasses === 'number'
                          ? `${card.criticPasses}/${card.criticCount ?? 10} checks`
                          : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  )}
                </div>
              )}
            </button>
          ))}
        </div>
      )}

      {/* Recently Settled Cards */}
      {!loading && settledCards.length > 0 && (
        <section className="space-y-3 pt-2">
          <div className="flex items-center justify-between px-1">
            <h2 className="font-display font-bold text-base text-[var(--text-primary)] flex items-center gap-2.5">
              <span className="w-1.5 h-5 rounded-full" style={{ background: 'var(--accent)' }} />
              Recent Card Outcomes
            </h2>
            <span className="font-mono-num text-xs font-semibold text-[var(--text-muted)]">
              {settledCards.length} settled
            </span>
          </div>
          <div className="pitch-glass-card rounded-2xl p-2 space-y-1">
            {settledCards.map((card) => (
              <button
                key={card.id}
                type="button"
                onClick={() => onSelectCard(card)}
                className="w-full text-left px-3.5 py-3 rounded-xl hover:bg-black/5 dark:hover:bg-white/[0.04] transition-colors flex items-center justify-between gap-3 cursor-pointer"
              >
                <div className="min-w-0">
                  <div className="font-display font-bold text-sm text-[var(--text-primary)] truncate">
                    {card.playerName}{' '}
                    <span className="font-normal text-[var(--text-muted)]">· {card.playerTeam}</span>
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)] truncate mt-0.5">
                    {card.homeTeam} vs {card.awayTeam}
                  </div>
                </div>
                <span
                  className="shrink-0 px-2.5 py-1 rounded-lg text-[10px] font-mono-num font-bold uppercase"
                  style={{
                    background:
                      card.settlementStatus === 'WON'
                        ? 'var(--accent-soft)'
                        : card.settlementStatus === 'LOST'
                        ? 'rgba(225, 29, 72, 0.14)'
                        : 'var(--surface-subtle)',
                    color:
                      card.settlementStatus === 'WON'
                        ? 'var(--accent)'
                        : card.settlementStatus === 'LOST'
                        ? '#e11d48'
                        : 'var(--text-muted)',
                  }}
                >
                  {card.settlementStatus}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
