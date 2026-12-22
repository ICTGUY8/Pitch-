import React, { useEffect, useMemo, useState } from 'react';
import { Clock, ShieldCheck, Sparkles, UserCheck } from 'lucide-react';
import type {
  PlayerAttackerPrediction,
  PlayerCardPrediction,
  PublicDashboardPayload,
} from '../types/pitch';
import {
  formatLocalDateReadable,
  formatLocalTime,
  getLocalDateKey,
  sanitizePublicCopy,
} from '../utils/formatting';
import { isEligibleVerifiedPlayerPick } from '../engine/performanceEvaluator';
import { PlayerCardIcon, ScoreAssistIcon } from '../components/PitchIcons';
import { TeamCrestBadge } from '../components/TeamCrestBadge';
import { CardsActionReel } from '../components/CardsActionReel';

interface CardsScreenProps {
  data: PublicDashboardPayload | null;
  loading: boolean;
  onSelectCard: (card: PlayerCardPrediction) => void;
  onSelectAttacker: (attacker: PlayerAttackerPrediction) => void;
}

type CardsSubTab = 'cards' | 'attackers';

function statusBadgeColors(status: string) {
  if (status === 'WON') {
    return { background: 'var(--accent-soft)', color: 'var(--accent)' };
  }
  if (status === 'LOST') {
    return { background: 'rgba(225, 29, 72, 0.14)', color: '#e11d48' };
  }
  return { background: 'var(--surface-subtle)', color: 'var(--text-muted)' };
}

function lineupBadgeText(pick: {
  confirmedStarter?: boolean;
  lineupStatus?: 'CONFIRMED' | 'PROJECTED';
}): string {
  return pick.confirmedStarter || pick.lineupStatus === 'CONFIRMED'
    ? 'Confirmed XI'
    : 'Projected XI';
}

export const CardsScreen: React.FC<CardsScreenProps> = ({
  data,
  loading,
  onSelectCard,
  onSelectAttacker,
}) => {
  const [subTab, setSubTab] = useState<CardsSubTab>('cards');
  const [selectedLeague, setSelectedLeague] = useState<string>('ALL');
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const refreshClock = () => setNowMs(Date.now());
    const timer = window.setInterval(refreshClock, 60_000);
    document.addEventListener('visibilitychange', refreshClock);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshClock);
    };
  }, []);
  const todayLocalStr = getLocalDateKey(nowMs);

  const handleSwitchSubTab = (next: CardsSubTab) => {
    setSubTab(next);
    setSelectedLeague('ALL');
  };

  const verifiedCards = useMemo(() => {
    const minKickoffMs = nowMs - 3 * 3_600_000;
    return (data?.cardPredictions ?? [])
      .filter((c) => {
        if (!isEligibleVerifiedPlayerPick(c)) return false;
        if (c.settlementStatus !== 'PENDING') return false;
        const koMs = Date.parse(c.kickoffIso);
        return !Number.isFinite(koMs) || koMs >= minKickoffMs;
      })
      .sort((a, b) => a.kickoffIso.localeCompare(b.kickoffIso));
  }, [data?.cardPredictions, nowMs]);

  const verifiedAttackers = useMemo(() => {
    const minKickoffMs = nowMs - 3 * 3_600_000;
    return (data?.attackerPredictions ?? [])
      .filter((a) => {
        if (!isEligibleVerifiedPlayerPick(a)) return false;
        if (a.settlementStatus !== 'PENDING') return false;
        const koMs = Date.parse(a.kickoffIso);
        return !Number.isFinite(koMs) || koMs >= minKickoffMs;
      })
      .sort((a, b) => a.kickoffIso.localeCompare(b.kickoffIso));
  }, [data?.attackerPredictions, nowMs]);

  const activeItems = subTab === 'cards' ? verifiedCards : verifiedAttackers;

  const leagues = useMemo(() => {
    const unique = Array.from(new Set(activeItems.map((item) => item.competition))).sort();
    return ['ALL', ...unique];
  }, [activeItems]);

  const visibleCards = useMemo(() => {
    if (selectedLeague === 'ALL') return verifiedCards;
    return verifiedCards.filter((c) => c.competition === selectedLeague);
  }, [verifiedCards, selectedLeague]);

  const visibleAttackers = useMemo(() => {
    if (selectedLeague === 'ALL') return verifiedAttackers;
    return verifiedAttackers.filter((a) => a.competition === selectedLeague);
  }, [verifiedAttackers, selectedLeague]);

  const settledCards = useMemo(
    () =>
      (data?.cardPredictions ?? [])
        .filter((c) => isEligibleVerifiedPlayerPick(c) && c.settlementStatus !== 'PENDING')
        .sort((a, b) => b.kickoffIso.localeCompare(a.kickoffIso))
        .slice(0, 8),
    [data?.cardPredictions]
  );

  const settledAttackers = useMemo(
    () =>
      (data?.attackerPredictions ?? [])
        .filter((a) => isEligibleVerifiedPlayerPick(a) && a.settlementStatus !== 'PENDING')
        .sort((a, b) => b.kickoffIso.localeCompare(a.kickoffIso))
        .slice(0, 8),
    [data?.attackerPredictions]
  );

  const isCardsMode = subTab === 'cards';
  const heroCount = isCardsMode ? verifiedCards.length : verifiedAttackers.length;
  const visibleCount = isCardsMode ? visibleCards.length : visibleAttackers.length;

  return (
    <div className="space-y-6">
      {/* Borderless Editorial Hero + Two-Way Sub-Tab Switch + Looping Action Reel */}
      <section className="pitch-hero-surface rounded-3xl overflow-hidden relative">
        <div className="p-6 sm:p-8 pb-5 sm:pb-6 space-y-4">
          {/* Two-Way Sub-Tab Switch inside Cards */}
          <div
            role="tablist"
            aria-label="Player market switch"
            className="inline-flex items-center p-1 rounded-2xl gap-1"
            style={{ background: 'var(--surface-inset)' }}
          >
            <button
              type="button"
              role="tab"
              aria-selected={isCardsMode}
              onClick={() => handleSwitchSubTab('cards')}
              className={`inline-flex items-center gap-2 px-3.5 sm:px-4 min-h-[40px] rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                isCardsMode
                  ? 'shadow-xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
              style={
                isCardsMode
                  ? { background: 'var(--accent)', color: 'var(--accent-contrast)' }
                  : undefined
              }
            >
              <PlayerCardIcon className="w-3.5 h-3.5 shrink-0" />
              <span>To Be Carded</span>
              <span className="font-mono-num opacity-80">{verifiedCards.length}</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={!isCardsMode}
              onClick={() => handleSwitchSubTab('attackers')}
              className={`inline-flex items-center gap-2 px-3.5 sm:px-4 min-h-[40px] rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                !isCardsMode
                  ? 'shadow-xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
              style={
                !isCardsMode
                  ? { background: 'var(--accent)', color: 'var(--accent-contrast)' }
                  : undefined
              }
            >
              <ScoreAssistIcon className="w-3.5 h-3.5 shrink-0" />
              <span>Score or Assist</span>
              <span className="font-mono-num opacity-80">{verifiedAttackers.length}</span>
            </button>
          </div>

          <div className="space-y-3 max-w-2xl">
            <div className="font-mono-num text-4xl sm:text-5xl font-extrabold text-[var(--accent)] leading-none tracking-tight">
              {loading ? '...' : heroCount}
            </div>
            <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--accent)] pt-1">
              {isCardsMode ? (
                <PlayerCardIcon className="w-4 h-4 shrink-0" />
              ) : (
                <ScoreAssistIcon className="w-4 h-4 shrink-0" />
              )}
              <span>
                {formatLocalDateReadable(todayLocalStr)} ·{' '}
                {isCardsMode ? 'Player Bookings' : 'Key Attacking Players'}
              </span>
            </div>
            <h1 className="font-display font-extrabold text-3xl sm:text-4xl tracking-tight text-[var(--text-primary)] leading-[1.08]">
              {isCardsMode ? 'To Be Carded' : 'Score or Assist'}
            </h1>
            <p className="text-sm sm:text-[15px] text-[var(--text-secondary)] leading-relaxed">
              {isCardsMode
                ? 'Confirmed and projected starters with elevated matchday booking pressure. Yellow, second yellow, or straight red all count equally.'
                : 'Key home and away attackers in scoring or creative form who can either find the net or set up a goal on matchday. Goal, assist, or both count equally.'}
            </p>
          </div>
        </div>

        <CardsActionReel variant={subTab} />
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
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 2xl:gap-5">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="pitch-glass-card rounded-2xl p-5 h-44 pitch-skeleton" />
          ))}
        </div>
      )}

      {/* Honest Empty State */}
      {!loading && visibleCount === 0 && (
        <div className="pitch-glass-card rounded-3xl p-8 sm:p-12 text-center space-y-3">
          <div
            className="w-12 h-12 rounded-2xl mx-auto flex items-center justify-center"
            style={{ background: 'var(--accent-soft)' }}
          >
            {isCardsMode ? (
              <PlayerCardIcon className="w-6 h-6 text-[var(--accent)]" />
            ) : (
              <ScoreAssistIcon className="w-6 h-6 text-[var(--accent)]" />
            )}
          </div>
          <h2 className="font-display font-bold text-lg text-[var(--text-primary)]">
            {isCardsMode
              ? 'No player card picks published yet'
              : 'No Score or Assist picks published yet'}
          </h2>
          <p className="text-sm text-[var(--text-muted)] max-w-md mx-auto leading-relaxed">
            {isCardsMode
              ? 'Selections appear once starting or projected lineups pass matchday booking screening. Official lineups refresh automatically closer to kickoff.'
              : 'Key attackers appear once home and away goalscorers and creators pass recent form and matchday screening before kickoff.'}
          </p>
        </div>
      )}

      {/* Active To Be Carded Grid */}
      {!loading && isCardsMode && visibleCards.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 2xl:gap-5">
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
                <div className="text-right shrink-0 space-y-1">
                  <div
                    className="inline-block px-2.5 py-1 rounded-lg text-[10px] font-bold uppercase tracking-wider text-[var(--accent)]"
                    style={{ background: 'var(--accent-soft)' }}
                  >
                    Any Card
                  </div>
                  <div className="text-[10px] font-semibold text-[var(--text-muted)] flex items-center justify-end gap-1">
                    <UserCheck className="w-3 h-3 text-[var(--accent)]" />
                    {lineupBadgeText(card)}
                  </div>
                </div>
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

      {/* Active Score or Assist Grid */}
      {!loading && !isCardsMode && visibleAttackers.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 2xl:gap-5">
          {visibleAttackers.map((attacker) => (
            <button
              key={attacker.id}
              type="button"
              onClick={() => onSelectAttacker(attacker)}
              className="pitch-glass-card rounded-2xl p-5 text-left transition-transform hover:-translate-y-0.5 cursor-pointer flex flex-col gap-3.5"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="flex items-center -space-x-2 shrink-0">
                    <TeamCrestBadge
                      teamName={attacker.homeTeam}
                      crestUrl={attacker.homeCrestUrl}
                      size="sm"
                    />
                    <TeamCrestBadge
                      teamName={attacker.awayTeam}
                      crestUrl={attacker.awayCrestUrl}
                      size="sm"
                    />
                  </div>
                  <div className="min-w-0">
                    <div className="font-display font-extrabold text-base text-[var(--text-primary)] truncate">
                      {attacker.playerName}
                    </div>
                    <div className="text-[11px] font-medium text-[var(--text-secondary)] truncate">
                      {attacker.playerTeam} · {attacker.attackerRole || attacker.position}
                    </div>
                  </div>
                </div>
                <div className="text-right shrink-0 space-y-1">
                  <div
                    className="inline-block px-2.5 py-1 rounded-lg text-[10px] font-bold uppercase tracking-wider text-[var(--accent)]"
                    style={{ background: 'var(--accent-soft)' }}
                  >
                    Goal / Assist
                  </div>
                  <div className="text-[10px] font-semibold text-[var(--text-muted)] flex items-center justify-end gap-1">
                    <UserCheck className="w-3 h-3 text-[var(--accent)]" />
                    {lineupBadgeText(attacker)}
                  </div>
                </div>
              </div>

              <p className="text-[13px] leading-relaxed text-[var(--text-secondary)] line-clamp-2">
                {sanitizePublicCopy(attacker.flairAngle)}
              </p>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-muted)] pt-1">
                <span className="truncate">
                  {attacker.homeTeam} vs {attacker.awayTeam} · {attacker.competition}
                </span>
                <span className="inline-flex items-center gap-1 font-mono-num shrink-0">
                  <Clock className="w-3 h-3 text-[var(--accent)]" />
                  {formatLocalTime(attacker.kickoffIso)}
                </span>
              </div>

              {(attacker.recentFormSummary ||
                typeof attacker.confidenceScore === 'number' ||
                typeof attacker.criticPasses === 'number') && (
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] text-[var(--text-muted)]">
                  {attacker.recentFormSummary ? (
                    <span className="inline-flex items-center gap-1.5 min-w-0 truncate max-w-[68%]">
                      <Sparkles className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                      <span className="truncate">
                        {sanitizePublicCopy(attacker.recentFormSummary)}
                      </span>
                    </span>
                  ) : (
                    <span />
                  )}
                  {(typeof attacker.confidenceScore === 'number' ||
                    typeof attacker.criticPasses === 'number') && (
                    <span className="font-mono-num font-semibold text-[var(--text-secondary)] shrink-0">
                      {[
                        typeof attacker.confidenceScore === 'number'
                          ? `${Math.round(Math.min(1, Math.max(0, attacker.confidenceScore)) * 100)}%`
                          : null,
                        typeof attacker.criticPasses === 'number'
                          ? `${attacker.criticPasses}/${attacker.criticCount ?? 10} checks`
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
      {!loading && isCardsMode && settledCards.length > 0 && (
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
                  style={statusBadgeColors(card.settlementStatus)}
                >
                  {card.settlementStatus}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Recently Settled Attackers */}
      {!loading && !isCardsMode && settledAttackers.length > 0 && (
        <section className="space-y-3 pt-2">
          <div className="flex items-center justify-between px-1">
            <h2 className="font-display font-bold text-base text-[var(--text-primary)] flex items-center gap-2.5">
              <span className="w-1.5 h-5 rounded-full" style={{ background: 'var(--accent)' }} />
              Recent Score or Assist Outcomes
            </h2>
            <span className="font-mono-num text-xs font-semibold text-[var(--text-muted)]">
              {settledAttackers.length} settled
            </span>
          </div>
          <div className="pitch-glass-card rounded-2xl p-2 space-y-1">
            {settledAttackers.map((attacker) => (
              <button
                key={attacker.id}
                type="button"
                onClick={() => onSelectAttacker(attacker)}
                className="w-full text-left px-3.5 py-3 rounded-xl hover:bg-black/5 dark:hover:bg-white/[0.04] transition-colors flex items-center justify-between gap-3 cursor-pointer"
              >
                <div className="min-w-0">
                  <div className="font-display font-bold text-sm text-[var(--text-primary)] truncate">
                    {attacker.playerName}{' '}
                    <span className="font-normal text-[var(--text-muted)]">
                      · {attacker.playerTeam}
                    </span>
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)] truncate mt-0.5">
                    {attacker.homeTeam} vs {attacker.awayTeam}
                  </div>
                </div>
                <span
                  className="shrink-0 px-2.5 py-1 rounded-lg text-[10px] font-mono-num font-bold uppercase"
                  style={statusBadgeColors(attacker.settlementStatus)}
                >
                  {attacker.settlementStatus}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
