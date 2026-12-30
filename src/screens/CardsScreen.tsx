import React, { useEffect, useMemo, useState } from 'react';
import { Clock, ShieldCheck, Target, UserCheck } from 'lucide-react';
import type {
  PlayerAttackerPrediction,
  PlayerCardPrediction,
  PublicDashboardPayload,
} from '../types/pitch';
import {
  formatLocalTime,
  formatUtc3DateReadable,
  sanitizePublicCopy,
} from '../utils/formatting';
import { isEligibleVerifiedPlayerPick } from '../engine/performanceEvaluator';
import {
  isAllowedYellowCardCompetition,
  isOnOrAfterPublicEpoch,
  resolveActiveSlateDateUtc3,
} from '../engine/dailyWindowAndCardRules';
import { selectStrongestCardTabContenders } from '../engine/cardContenderScreener';
import { PlayerCardIcon } from '../components/PitchIcons';
import { TeamCrestBadge } from '../components/TeamCrestBadge';
import { PlayerAvatar } from '../components/PlayerAvatar';
import { CardsActionReel } from '../components/CardsActionReel';

interface CardsScreenProps {
  data: PublicDashboardPayload | null;
  loading: boolean;
  onSelectCard: (card: PlayerCardPrediction) => void;
  onSelectAttacker: (attacker: PlayerAttackerPrediction) => void;
}

type CardsSubTab = 'all' | 'cards' | 'shots';

function statusTextStyle(status: string) {
  if (status === 'WON') return { color: 'var(--accent)' };
  if (status === 'LOST') return { color: '#e11d48' };
  return { color: 'var(--text-muted)' };
}

function lineupLabelText(pick: {
  confirmedStarter?: boolean;
  lineupStatus?: 'CONFIRMED' | 'PROJECTED' | 'SUPERSEDED';
  dataBasis?: string;
}): string {
  const base =
    pick.confirmedStarter || pick.lineupStatus === 'CONFIRMED'
      ? 'Confirmed Starter'
      : 'Projected XI';
  return pick.dataBasis ? `${base} · ${sanitizePublicCopy(pick.dataBasis)}` : base;
}

function resolvePlayerTeamCrest(pick: {
  playerTeam: string;
  homeTeam: string;
  awayTeam: string;
  homeCrestUrl?: string | null;
  awayCrestUrl?: string | null;
}): string | null {
  const pt = pick.playerTeam.trim().toLowerCase();
  if (pt === pick.homeTeam.trim().toLowerCase()) return pick.homeCrestUrl ?? null;
  if (pt === pick.awayTeam.trim().toLowerCase()) return pick.awayCrestUrl ?? null;
  return pick.homeCrestUrl || pick.awayCrestUrl || null;
}

export const CardsScreen: React.FC<CardsScreenProps> = ({
  data,
  loading,
  onSelectCard,
  onSelectAttacker,
}) => {
  const [subTab, setSubTab] = useState<CardsSubTab>('all');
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
  const activeSlateUtc3 = resolveActiveSlateDateUtc3(data?.metadata?.slateDateUtc3, nowMs);

  const handleSwitchSubTab = (next: CardsSubTab) => {
    setSubTab(next);
    setSelectedLeague('ALL');
  };

  const screenedTab = useMemo(() => {
    const minKickoffMs = nowMs - 3 * 3_600_000;
    const eligibleCards = (data?.cardPredictions ?? []).filter((c) =>
      isEligibleVerifiedPlayerPick(c)
    );
    const eligibleAttackers = (data?.attackerPredictions ?? []).filter(
      (a) =>
        isEligibleVerifiedPlayerPick(a) && a.marketType === 'SHOTS_ON_TARGET_2_PLUS'
    );
    return selectStrongestCardTabContenders(eligibleCards, eligibleAttackers, {
      todayUtc3: activeSlateUtc3,
      minKickoffMs,
      maxPerTeamPerMatchday: 1,
      maxCardsPerDay: 5,
      maxCardsPerFixture: 1,
      requireStrictStats: true,
    });
  }, [data?.cardPredictions, data?.attackerPredictions, activeSlateUtc3, nowMs]);

  const verifiedCards = screenedTab.cards;
  const verifiedShots = screenedTab.shots;

  const activeItems = useMemo(() => {
    if (subTab === 'cards') return verifiedCards;
    if (subTab === 'shots') return verifiedShots;
    return [...verifiedCards, ...verifiedShots];
  }, [subTab, verifiedCards, verifiedShots]);

  const leagues = useMemo(() => {
    const unique = Array.from(new Set(activeItems.map((item) => item.competition))).sort();
    return ['ALL', ...unique];
  }, [activeItems]);

  const visibleCards = useMemo(() => {
    if (selectedLeague === 'ALL') return verifiedCards;
    return verifiedCards.filter((c) => c.competition === selectedLeague);
  }, [verifiedCards, selectedLeague]);

  const visibleShots = useMemo(() => {
    if (selectedLeague === 'ALL') return verifiedShots;
    return verifiedShots.filter((a) => a.competition === selectedLeague);
  }, [verifiedShots, selectedLeague]);

  const showCardsSection = subTab === 'all' || subTab === 'cards';
  const showShotsSection = subTab === 'all' || subTab === 'shots';

  const settledCards = useMemo(
    () =>
      (data?.cardPredictions ?? [])
        .filter(
          (c) =>
            isEligibleVerifiedPlayerPick(c) &&
            isAllowedYellowCardCompetition(c.competition) &&
            c.settlementStatus !== 'PENDING' &&
            isOnOrAfterPublicEpoch(c.matchDateUtc3, c.kickoffIso, c.createdAt)
        )
        .sort((a, b) => b.kickoffIso.localeCompare(a.kickoffIso))
        .slice(0, 8),
    [data?.cardPredictions]
  );

  const settledShots = useMemo(
    () =>
      (data?.attackerPredictions ?? [])
        .filter(
          (a) =>
            isEligibleVerifiedPlayerPick(a) &&
            a.marketType === 'SHOTS_ON_TARGET_2_PLUS' &&
            a.settlementStatus !== 'PENDING' &&
            isOnOrAfterPublicEpoch(a.matchDateUtc3, a.kickoffIso, a.createdAt)
        )
        .sort((a, b) => b.kickoffIso.localeCompare(a.kickoffIso))
        .slice(0, 8),
    [data?.attackerPredictions]
  );

  const heroCount =
    subTab === 'cards'
      ? verifiedCards.length
      : subTab === 'shots'
        ? verifiedShots.length
        : verifiedCards.length + verifiedShots.length;

  const visibleTotalCount =
    (showCardsSection ? visibleCards.length : 0) +
    (showShotsSection ? visibleShots.length : 0);

  const reelVariant: 'cards' | 'attackers' = subTab === 'shots' ? 'attackers' : 'cards';

  return (
    <div className="space-y-8">
      {/* Editorial Hero + Market Filter Tabs + Action Reel */}
      <section className="pitch-hero-surface rounded-3xl overflow-hidden relative">
        <div className="p-6 sm:p-8 pb-5 sm:pb-6 space-y-4">
          {/* Interactive Market Switch */}
          <div
            role="tablist"
            aria-label="Player market switch"
            className="flex flex-wrap items-center p-1 rounded-2xl gap-1 max-w-full w-fit"
            style={{ background: 'var(--surface-inset)' }}
          >
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'all'}
              onClick={() => handleSwitchSubTab('all')}
              className={`inline-flex items-center gap-2 px-3.5 sm:px-4 min-h-[40px] rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                subTab === 'all'
                  ? 'shadow-xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
              style={
                subTab === 'all'
                  ? { background: 'var(--accent)', color: 'var(--accent-contrast)' }
                  : undefined
              }
            >
              <span>All Player Markets</span>
              <span className="font-mono-num opacity-80">
                {verifiedCards.length + verifiedShots.length}
              </span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'cards'}
              onClick={() => handleSwitchSubTab('cards')}
              className={`inline-flex items-center gap-2 px-3.5 sm:px-4 min-h-[40px] rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                subTab === 'cards'
                  ? 'shadow-xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
              style={
                subTab === 'cards'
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
              aria-selected={subTab === 'shots'}
              onClick={() => handleSwitchSubTab('shots')}
              className={`inline-flex items-center gap-2 px-3.5 sm:px-4 min-h-[40px] rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                subTab === 'shots'
                  ? 'shadow-xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
              style={
                subTab === 'shots'
                  ? { background: 'var(--accent)', color: 'var(--accent-contrast)' }
                  : undefined
              }
            >
              <Target className="w-3.5 h-3.5 shrink-0" />
              <span>2+ Shots on Target</span>
              <span className="font-mono-num opacity-80">{verifiedShots.length}</span>
            </button>
          </div>

          <div className="space-y-2.5 max-w-3xl">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span className="font-mono-num text-3xl sm:text-4xl font-extrabold text-[var(--accent)] leading-none tracking-tight">
                {loading ? '...' : heroCount}
              </span>
              <span className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                {subTab === 'cards'
                  ? 'Card Contenders'
                  : subTab === 'shots'
                    ? '2+ Shots OT Picks'
                    : 'Active Player Picks'}
              </span>
              <span className="text-xs text-[var(--text-muted)] font-mono-num">
                ({verifiedCards.length} cards · {verifiedShots.length} 2+ SoT)
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-semibold text-[var(--accent)]">
              <span className="whitespace-nowrap">{formatUtc3DateReadable(activeSlateUtc3)}</span>
              <span aria-hidden="true">·</span>
              <span>Strict DM/CB/FB/WB Discipline &amp; 2+ Shots OT</span>
            </div>
            <h1 className="font-display font-extrabold text-3xl sm:text-4xl tracking-tight text-[var(--text-primary)] leading-[1.08]">
              {subTab === 'cards'
                ? 'To Be Carded'
                : subTab === 'shots'
                  ? '2+ Shots on Target'
                  : 'Player Cards & 2+ Shots'}
            </h1>
            <p className="text-sm sm:text-[15px] text-[var(--text-secondary)] leading-relaxed">
              Yellow cards apply a strict quality bar (0 to 3 top picks/day, DM/CB/FB/WB/CM roles
              backed by verified multi-yellow or foul rates) alongside high-volume 2+ Shots on
              Target selections in major competitions.
            </p>
          </div>
        </div>

        <CardsActionReel variant={reelVariant} />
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
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="pitch-glass-card rounded-2xl p-5 h-56 pitch-skeleton" />
          ))}
        </div>
      )}

      {/* Honest Empty State */}
      {!loading && visibleTotalCount === 0 && (
        <div className="pitch-glass-card rounded-3xl p-8 sm:p-12 text-center space-y-3">
          <div
            className="w-12 h-12 rounded-2xl mx-auto flex items-center justify-center"
            style={{ background: 'var(--accent-soft)' }}
          >
            {subTab === 'shots' ? (
              <Target className="w-6 h-6 text-[var(--accent)]" />
            ) : (
              <PlayerCardIcon className="w-6 h-6 text-[var(--accent)]" />
            )}
          </div>
          <h2 className="font-display font-bold text-lg text-[var(--text-primary)]">
            {subTab === 'cards'
              ? 'No yellow-card contenders met the strict quality bar today'
              : 'No player selections published for this filter yet'}
          </h2>
          <p className="text-sm text-[var(--text-muted)] max-w-md mx-auto leading-relaxed">
            {subTab === 'cards'
              ? 'To Be Carded is capped at 0 to 5 picks/day (1 per fixture) across Premier League, LaLiga, Serie A, UEFA club cups, FA Cup, Carabao Cup, and World Cup — targeting exact RCM, LCB, RCB, LB, RB, CAM/AM (plus CDM/DM & LCM) roles backed by real yellow-card and foul telemetry.'
              : 'Contenders appear only when shortlisted fixtures have verified disciplinary or shot-on-target volume stats, then upgrade automatically once official XIs confirm.'}
          </p>
        </div>
      )}

      {/* 1. To Be Carded (0–5/day, max 1 per fixture) */}
      {!loading && showCardsSection && visibleCards.length > 0 && (
        <section aria-labelledby="section-to-be-carded" className="space-y-4">
          <div className="pitch-glass-card rounded-2xl px-4 py-3 flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h2
                id="section-to-be-carded"
                className="font-display font-bold text-lg sm:text-xl text-[var(--text-primary)]"
              >
                01. To Be Carded
              </h2>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                0–5 super-screened picks/day · 1 per fixture · RCM, LCB, RCB, LB, RB, CAM/AM (plus
                CDM/DM &amp; LCM)
              </p>
            </div>
            <span className="font-mono-num text-xs font-bold text-[var(--accent)]">
              {visibleCards.length} contenders
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 2xl:gap-5">
            {visibleCards.map((card) => (
              <button
                key={card.id}
                type="button"
                onClick={() => onSelectCard(card)}
                className="pitch-glass-card rounded-2xl p-5 text-left transition-transform hover:-translate-y-0.5 cursor-pointer flex flex-col gap-3.5"
              >
                {/* Header: Real Player Portrait + Identity + Market Readout */}
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3.5 min-w-0">
                    <PlayerAvatar
                      playerName={card.playerName}
                      playerTeam={card.playerTeam}
                      photoUrl={card.playerPhotoUrl}
                      crestUrl={resolvePlayerTeamCrest(card)}
                      size="md"
                    />
                    <div className="min-w-0">
                      <div className="font-display font-extrabold text-base text-[var(--text-primary)] truncate">
                        {card.playerName}
                      </div>
                      <div className="text-xs font-medium text-[var(--text-secondary)] truncate">
                        {card.playerTeam} · {card.position}
                        {card.roleTier === 'PRIMARY' ? ' · Primary Role' : card.roleTier === 'SECONDARY' ? ' · Pivot Role' : ''}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)] flex items-center gap-1 mt-0.5 truncate">
                        <UserCheck className="w-3 h-3 text-[var(--accent)] shrink-0" />
                        <span className="truncate">{lineupLabelText(card)}</span>
                      </div>
                    </div>
                  </div>

                  <div className="text-right shrink-0 font-mono-num">
                    <div className="text-xs font-bold text-[var(--accent)]">Any Card</div>
                    {typeof card.bookingProbability === 'number' && (
                      <div className="text-sm font-extrabold text-[var(--text-primary)] mt-0.5">
                        {Math.round(Math.min(1, Math.max(0, card.bookingProbability)) * 100)}%
                      </div>
                    )}
                  </div>
                </div>

                {/* Primary Angle */}
                <p className="text-[13px] leading-relaxed text-[var(--text-secondary)] line-clamp-3">
                  {sanitizePublicCopy(card.bookingAngle)}
                </p>

                {/* Direct Telemetry Strip */}
                <div
                  className="pt-2.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] text-[var(--text-muted)]"
                  style={{ borderTop: '1px solid rgba(148, 163, 184, 0.14)' }}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="flex items-center -space-x-1.5 shrink-0">
                      <TeamCrestBadge teamName={card.homeTeam} crestUrl={card.homeCrestUrl} size="sm" />
                      <TeamCrestBadge teamName={card.awayTeam} crestUrl={card.awayCrestUrl} size="sm" />
                    </div>
                    <span className="truncate font-medium text-[var(--text-secondary)]">
                      {card.homeTeam} vs {card.awayTeam}
                    </span>
                  </div>
                  <span className="inline-flex items-center gap-1 font-mono-num shrink-0">
                    <Clock className="w-3 h-3 text-[var(--accent)]" />
                    {formatLocalTime(card.kickoffIso)}
                  </span>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] text-[var(--text-muted)]">
                  <span className="truncate">
                    {card.competition}
                    {card.refereeName ? ` · Ref: ${card.refereeName}` : ''}
                    {typeof card.yellowCardsSeason === 'number'
                      ? ` · ${card.yellowCardsSeason} YC`
                      : ''}
                    {typeof card.foulsAvg === 'number' ? ` · ${card.foulsAvg.toFixed(1)} fouls/g` : ''}
                    {typeof card.tacklesAvg === 'number' ? ` · ${card.tacklesAvg.toFixed(1)} tackles` : ''}
                    {card.heatmapZoneLabel ? ` · ${card.heatmapZoneLabel}` : ''}
                  </span>
                  <span className="font-mono-num font-semibold text-[var(--text-primary)] shrink-0">
                    {[
                      typeof card.confidenceScore === 'number'
                        ? `${Math.round(Math.min(1, Math.max(0, card.confidenceScore)) * 100)}% index`
                        : null,
                      typeof card.criticPasses === 'number'
                        ? `${card.criticPasses}/${card.criticCount ?? 10} checks`
                        : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </div>

                {card.supportingClaims && card.supportingClaims.length > 0 && (
                  <div className="text-[11px] text-[var(--text-secondary)] leading-snug line-clamp-2">
                    <span className="font-semibold text-[var(--accent)]">Key factor: </span>
                    {sanitizePublicCopy(card.supportingClaims[0].claim)}
                  </div>
                )}
              </button>
            ))}
          </div>
        </section>
      )}

      {/* 2. 2+ Shots on Target Attackers */}
      {!loading && showShotsSection && visibleShots.length > 0 && (
        <section aria-labelledby="section-shots-on-target" className="space-y-4">
          <div className="pitch-glass-card rounded-2xl px-4 py-3 flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h2
                id="section-shots-on-target"
                className="font-display font-bold text-lg sm:text-xl text-[var(--text-primary)]"
              >
                02. 2+ Shots on Target
              </h2>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                Strongest high-volume attacker per team projecting 2 or more shots on target
              </p>
            </div>
            <span className="font-mono-num text-xs font-bold text-[var(--accent)]">
              {visibleShots.length} shot takers
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 2xl:gap-5">
            {visibleShots.map((shooter) => (
              <button
                key={shooter.id}
                type="button"
                onClick={() => onSelectAttacker(shooter)}
                className="pitch-glass-card rounded-2xl p-5 text-left transition-transform hover:-translate-y-0.5 cursor-pointer flex flex-col gap-3.5"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3.5 min-w-0">
                    <PlayerAvatar
                      playerName={shooter.playerName}
                      playerTeam={shooter.playerTeam}
                      photoUrl={shooter.playerPhotoUrl}
                      crestUrl={resolvePlayerTeamCrest(shooter)}
                      size="md"
                    />
                    <div className="min-w-0">
                      <div className="font-display font-extrabold text-base text-[var(--text-primary)] truncate">
                        {shooter.playerName}
                      </div>
                      <div className="text-xs font-medium text-[var(--text-secondary)] truncate">
                        {shooter.playerTeam} · {shooter.attackerRole || shooter.position}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)] flex items-center gap-1 mt-0.5 truncate">
                        <UserCheck className="w-3 h-3 text-[var(--accent)] shrink-0" />
                        <span className="truncate">{lineupLabelText(shooter)}</span>
                      </div>
                    </div>
                  </div>

                  <div className="text-right shrink-0 font-mono-num">
                    <div className="text-xs font-bold text-[var(--accent)]">2+ Shots OT</div>
                    {typeof shooter.goalAssistProbability === 'number' && (
                      <div className="text-sm font-extrabold text-[var(--text-primary)] mt-0.5">
                        {Math.round(Math.min(1, Math.max(0, shooter.goalAssistProbability)) * 100)}%
                      </div>
                    )}
                  </div>
                </div>

                <p className="text-[13px] leading-relaxed text-[var(--text-secondary)] line-clamp-3">
                  {sanitizePublicCopy(shooter.flairAngle)}
                </p>

                <div
                  className="pt-2.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] text-[var(--text-muted)]"
                  style={{ borderTop: '1px solid rgba(148, 163, 184, 0.14)' }}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="flex items-center -space-x-1.5 shrink-0">
                      <TeamCrestBadge teamName={shooter.homeTeam} crestUrl={shooter.homeCrestUrl} size="sm" />
                      <TeamCrestBadge teamName={shooter.awayTeam} crestUrl={shooter.awayCrestUrl} size="sm" />
                    </div>
                    <span className="truncate font-medium text-[var(--text-secondary)]">
                      {shooter.homeTeam} vs {shooter.awayTeam}
                    </span>
                  </div>
                  <span className="inline-flex items-center gap-1 font-mono-num shrink-0">
                    <Clock className="w-3 h-3 text-[var(--accent)]" />
                    {formatLocalTime(shooter.kickoffIso)}
                  </span>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] text-[var(--text-muted)]">
                  <span className="truncate inline-flex items-center gap-1">
                    <ShieldCheck className="w-3 h-3 text-[var(--accent)] shrink-0" />
                    <span className="truncate">
                      {[
                        typeof shooter.shotsOnTargetAvg === 'number'
                          ? `${shooter.shotsOnTargetAvg.toFixed(2)} SoT/g`
                          : null,
                        typeof shooter.shotsTotalAvg === 'number'
                          ? `${shooter.shotsTotalAvg.toFixed(2)} shots/g`
                          : null,
                        typeof shooter.seasonGoals === 'number'
                          ? `${shooter.seasonGoals}G`
                          : null,
                        shooter.competition,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </span>
                  <span className="font-mono-num font-semibold text-[var(--text-primary)] shrink-0">
                    {[
                      typeof shooter.confidenceScore === 'number'
                        ? `${Math.round(Math.min(1, Math.max(0, shooter.confidenceScore)) * 100)}% index`
                        : null,
                      typeof shooter.criticPasses === 'number'
                        ? `${shooter.criticPasses}/${shooter.criticCount ?? 10} checks`
                        : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </div>

                {shooter.supportingClaims && shooter.supportingClaims.length > 0 && (
                  <div className="text-[11px] text-[var(--text-secondary)] leading-snug line-clamp-2">
                    <span className="font-semibold text-[var(--accent)]">Shot profile: </span>
                    {sanitizePublicCopy(shooter.supportingClaims[0].claim)}
                  </div>
                )}
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Recent Settled Player Outcomes */}
      {!loading &&
        ((showCardsSection && settledCards.length > 0) ||
          (showShotsSection && settledShots.length > 0)) && (
          <section className="space-y-4 pt-2">
            <h2 className="font-display font-bold text-base text-[var(--text-primary)] px-1">
              Recent Settled Player Outcomes
            </h2>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {settledCards.length > 0 && (
                <div className="pitch-glass-card rounded-2xl p-3 space-y-1.5">
                  <div className="px-2 py-1 text-xs font-bold text-[var(--text-secondary)]">
                    Player Cards ({settledCards.length})
                  </div>
                  {settledCards.map((card) => (
                    <button
                      key={card.id}
                      type="button"
                      onClick={() => onSelectCard(card)}
                      className="w-full text-left px-2.5 py-2 rounded-xl hover:bg-black/5 dark:hover:bg-white/[0.04] transition-colors flex items-center justify-between gap-2.5 cursor-pointer"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <PlayerAvatar
                          playerName={card.playerName}
                          playerTeam={card.playerTeam}
                          photoUrl={card.playerPhotoUrl}
                          crestUrl={resolvePlayerTeamCrest(card)}
                          size="sm"
                        />
                        <div className="min-w-0">
                          <div className="font-display font-bold text-xs text-[var(--text-primary)] truncate">
                            {card.playerName}
                          </div>
                          <div className="text-[11px] text-[var(--text-muted)] truncate">
                            {card.homeTeam} vs {card.awayTeam}
                          </div>
                        </div>
                      </div>
                      <span
                        className="font-mono-num text-[11px] font-bold shrink-0"
                        style={statusTextStyle(card.settlementStatus)}
                      >
                        {card.settlementStatus}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {settledShots.length > 0 && (
                <div className="pitch-glass-card rounded-2xl p-3 space-y-1.5">
                  <div className="px-2 py-1 text-xs font-bold text-[var(--text-secondary)]">
                    2+ Shots on Target ({settledShots.length})
                  </div>
                  {settledShots.map((sot) => (
                    <button
                      key={sot.id}
                      type="button"
                      onClick={() => onSelectAttacker(sot)}
                      className="w-full text-left px-2.5 py-2 rounded-xl hover:bg-black/5 dark:hover:bg-white/[0.04] transition-colors flex items-center justify-between gap-2.5 cursor-pointer"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <PlayerAvatar
                          playerName={sot.playerName}
                          playerTeam={sot.playerTeam}
                          photoUrl={sot.playerPhotoUrl}
                          crestUrl={resolvePlayerTeamCrest(sot)}
                          size="sm"
                        />
                        <div className="min-w-0">
                          <div className="font-display font-bold text-xs text-[var(--text-primary)] truncate">
                            {sot.playerName}
                          </div>
                          <div className="text-[11px] text-[var(--text-muted)] truncate">
                            {sot.homeTeam} vs {sot.awayTeam}
                          </div>
                        </div>
                      </div>
                      <span
                        className="font-mono-num text-[11px] font-bold shrink-0"
                        style={statusTextStyle(sot.settlementStatus)}
                      >
                        {typeof sot.actualShotsOnTarget === 'number'
                          ? `${sot.actualShotsOnTarget} SoT · ${sot.settlementStatus}`
                          : sot.settlementStatus}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </section>
        )}
    </div>
  );
};
