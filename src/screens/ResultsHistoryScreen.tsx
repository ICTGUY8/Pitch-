import React, { useMemo } from 'react';
import { Calendar } from 'lucide-react';
import type {
  MatchPrediction,
  PlayerAttackerPrediction,
  PlayerCardPrediction,
  PublicDashboardPayload,
} from '../types/pitch';
import { isEligibleVerifiedPlayerPick } from '../engine/performanceEvaluator';
import {
  formatLocalDate,
  formatLocalDateReadable,
  formatLocalTime,
  getLocalDateKey,
} from '../utils/formatting';
import {
  PlayerCardIcon,
  ScoreAssistIcon,
  ShotsOnTargetIcon,
  VerifiedLedgerIcon,
} from '../components/PitchIcons';
import { PlayerAvatar } from '../components/PlayerAvatar';

interface ResultsHistoryScreenProps {
  data: PublicDashboardPayload | null;
  loading: boolean;
  onSelectPrediction: (pred: MatchPrediction) => void;
  onSelectCard?: (card: PlayerCardPrediction) => void;
  onSelectAttacker?: (attacker: PlayerAttackerPrediction) => void;
}

export const ResultsHistoryScreen: React.FC<ResultsHistoryScreenProps> = ({
  data,
  loading,
  onSelectPrediction,
  onSelectCard,
  onSelectAttacker,
}) => {
  const perf = data?.performance;

  const isGenuinePreKickoff = (p: MatchPrediction) =>
    p.wasRetroactiveReplay !== true &&
    p.publishedBeforeKickoff !== false &&
    !(typeof p.agentVerdictSummary === 'string' && p.agentVerdictSummary.startsWith('Settled from '));

  const settledByDate = useMemo(() => {
    if (!data) return [];
    const settled = data.predictions
      .filter(
        (p) =>
          p.verificationStatus === 'VERIFIED' &&
          p.settlementStatus !== 'PENDING' &&
          isGenuinePreKickoff(p)
      )
      .sort((a, b) => b.kickoffIso.localeCompare(a.kickoffIso));

    const map = new Map<string, MatchPrediction[]>();
    for (const pred of settled) {
      const dateKey = formatLocalDate(pred.kickoffIso) || pred.matchDateUtc3;
      const list = map.get(dateKey) ?? [];
      list.push(pred);
      map.set(dateKey, list);
    }
    return Array.from(map.entries());
  }, [data]);

  const settledCards = useMemo(
    () =>
      (data?.cardPredictions ?? [])
        .filter((c) => isEligibleVerifiedPlayerPick(c) && c.settlementStatus !== 'PENDING')
        .sort((a, b) => b.kickoffIso.localeCompare(a.kickoffIso)),
    [data?.cardPredictions]
  );

  const settledAttackers = useMemo(
    () =>
      (data?.attackerPredictions ?? [])
        .filter((a) => isEligibleVerifiedPlayerPick(a) && a.settlementStatus !== 'PENDING')
        .sort((a, b) => b.kickoffIso.localeCompare(a.kickoffIso)),
    [data?.attackerPredictions]
  );

  const settledScoreAssist = useMemo(
    () => settledAttackers.filter((a) => a.marketType !== 'SHOTS_ON_TARGET_2_PLUS'),
    [settledAttackers]
  );

  const settledShotsOnTarget = useMemo(
    () => settledAttackers.filter((a) => a.marketType === 'SHOTS_ON_TARGET_2_PLUS'),
    [settledAttackers]
  );

  const weeklyMonSun = useMemo(() => {
    const now = new Date();
    const dow = now.getDay();
    const diffToMon = dow === 0 ? 6 : dow - 1;
    const mondayDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() - diffToMon);
    const labels = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    const todayKey = getLocalDateKey();

    const byDate = new Map<string, Array<{ settlementStatus: string }>>();
    for (const p of data?.predictions ?? []) {
      if (p.verificationStatus !== 'VERIFIED' || !isGenuinePreKickoff(p)) continue;
      const d = formatLocalDate(p.kickoffIso) || p.matchDateUtc3;
      const list = byDate.get(d) ?? [];
      list.push(p);
      byDate.set(d, list);
    }
    for (const c of data?.cardPredictions ?? []) {
      if (!isEligibleVerifiedPlayerPick(c)) continue;
      const d = formatLocalDate(c.kickoffIso) || c.matchDateUtc3;
      const list = byDate.get(d) ?? [];
      list.push(c);
      byDate.set(d, list);
    }
    for (const a of data?.attackerPredictions ?? []) {
      if (!isEligibleVerifiedPlayerPick(a)) continue;
      const d = formatLocalDate(a.kickoffIso) || a.matchDateUtc3;
      const list = byDate.get(d) ?? [];
      list.push(a);
      byDate.set(d, list);
    }

    return labels.map((label, idx) => {
      const d = new Date(
        mondayDate.getFullYear(),
        mondayDate.getMonth(),
        mondayDate.getDate() + idx
      );
      const dateIso = getLocalDateKey(d.getTime());
      const list = byDate.get(dateIso) ?? [];
      const won = list.filter((p) => p.settlementStatus === 'WON').length;
      const lost = list.filter((p) => p.settlementStatus === 'LOST').length;
      const pending = list.filter((p) => p.settlementStatus === 'PENDING').length;
      return {
        label,
        dateIso,
        dayNum: dateIso.slice(8, 10),
        isToday: dateIso === todayKey,
        won,
        lost,
        pending,
        total: list.length,
      };
    });
  }, [data]);

  const statusStyle = (status: MatchPrediction['settlementStatus']) => {
    if (status === 'WON') {
      return { background: 'var(--accent-soft)', color: 'var(--accent)' };
    }
    if (status === 'LOST') {
      return { background: 'rgba(225, 29, 72, 0.14)', color: '#e11d48' };
    }
    return { background: 'var(--surface-subtle)', color: 'var(--text-muted)' };
  };

  const hasSettled = Boolean(perf && perf.settledCount > 0);
  const hitRatePct = hasSettled && perf ? Math.min(100, Math.max(0, perf.hitRatePercent)) : 0;
  const dialRadius = 58;
  const dialCircumference = 2 * Math.PI * dialRadius;
  const dialDashOffset = dialCircumference * (1 - hitRatePct / 100);

  const maxWeeklyVolume = Math.max(
    1,
    ...weeklyMonSun.map((d) => d.won + d.lost + d.pending)
  );

  // Build curve strictly from real settled days (no fake 56% curve when empty)
  const curvePoints = useMemo(() => {
    const startX = 12;
    const width = 276;
    return weeklyMonSun.map((day, idx) => {
      const x = startX + (idx / 6) * width;
      const settledTotal = day.won + day.lost;
      const ratio = settledTotal > 0 ? day.won / settledTotal : 0;
      const y = settledTotal > 0 ? 78 - ratio * 52 : 82;
      return { x, y, active: settledTotal > 0, pending: day.pending > 0 };
    });
  }, [weeklyMonSun]);

  const anySettledThisWeek = curvePoints.some((pt) => pt.active);

  const splinePath = useMemo(() => {
    if (!anySettledThisWeek || curvePoints.length === 0) return '';
    let d = `M ${curvePoints[0].x.toFixed(1)},${curvePoints[0].y.toFixed(1)}`;
    for (let i = 0; i < curvePoints.length - 1; i++) {
      const p0 = curvePoints[i];
      const p1 = curvePoints[i + 1];
      const midX = ((p0.x + p1.x) / 2).toFixed(1);
      d += ` C ${midX},${p0.y.toFixed(1)} ${midX},${p1.y.toFixed(1)} ${p1.x.toFixed(1)},${p1.y.toFixed(1)}`;
    }
    return d;
  }, [curvePoints, anySettledThisWeek]);

  const areaPath = splinePath ? `${splinePath} L 288,92 L 12,92 Z` : '';

  return (
    <div className="space-y-6">
      <section className="pitch-hero-surface rounded-3xl p-5 sm:p-8 space-y-7 overflow-hidden relative">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          <div className="lg:col-span-5 space-y-5">
            <div className="space-y-2">
              <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--accent)]">
                <VerifiedLedgerIcon className="w-4 h-4 shrink-0" />
                <span>Verified Results</span>
              </div>
              <h1 className="font-display font-extrabold text-3xl sm:text-4xl tracking-tight text-[var(--text-primary)] leading-[1.08]">
                Results History
              </h1>
              <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
                Every pre-kickoff match, booking, Score or Assist, and 2+ Shots on Target pick graded
                automatically from official full-time results.
              </p>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-2 xl:grid-cols-3 gap-2.5">
              <div
                className="rounded-2xl px-3.5 py-3 shadow-xs"
                style={{ background: 'var(--surface-subtle)' }}
              >
                <div className="text-[11px] font-semibold text-[var(--text-muted)]">Over 2.5</div>
                <div className="font-mono-num text-lg font-extrabold text-[var(--text-primary)] mt-0.5">
                  {perf && (perf.matchSettledCount ?? perf.settledCount) > 0
                    ? `${perf.over25HitRate}%`
                    : '0%'}
                </div>
              </div>

              <div
                className="rounded-2xl px-3.5 py-3 shadow-xs"
                style={{ background: 'var(--surface-subtle)' }}
              >
                <div className="text-[11px] font-semibold text-[var(--text-muted)]">BTTS Yes</div>
                <div className="font-mono-num text-lg font-extrabold text-[var(--text-primary)] mt-0.5">
                  {perf && (perf.matchSettledCount ?? perf.settledCount) > 0
                    ? `${perf.bttsHitRate}%`
                    : '0%'}
                </div>
              </div>

              <div
                className="rounded-2xl px-3.5 py-3 shadow-xs"
                style={{ background: 'var(--surface-subtle)' }}
              >
                <div className="text-[11px] font-semibold text-[var(--text-muted)]">Cards</div>
                <div className="font-mono-num text-lg font-extrabold text-[var(--text-primary)] mt-0.5">
                  {perf && (perf.cardSettledCount ?? 0) > 0
                    ? `${perf.cardHitRate ?? 0}%`
                    : '0%'}
                </div>
              </div>

              <div
                className="rounded-2xl px-3.5 py-3 shadow-xs"
                style={{ background: 'var(--surface-subtle)' }}
              >
                <div className="text-[11px] font-semibold text-[var(--text-muted)]">
                  Score / Assist
                </div>
                <div className="font-mono-num text-lg font-extrabold text-[var(--text-primary)] mt-0.5">
                  {perf && (perf.attackerSettledCount ?? 0) > 0
                    ? `${perf.attackerHitRate ?? 0}%`
                    : '0%'}
                </div>
              </div>

              <div
                className="rounded-2xl px-3.5 py-3 shadow-xs"
                style={{ background: 'var(--surface-subtle)' }}
              >
                <div className="text-[11px] font-semibold text-[var(--text-muted)]">
                  2+ Shots OT
                </div>
                <div className="font-mono-num text-lg font-extrabold text-[var(--text-primary)] mt-0.5">
                  {perf && (perf.shotsSettledCount ?? 0) > 0
                    ? `${perf.shotsHitRate ?? 0}%`
                    : '0%'}
                </div>
              </div>

              <div
                className="rounded-2xl px-3.5 py-3 shadow-xs"
                style={{ background: 'var(--accent-soft)' }}
              >
                <div className="text-[11px] font-semibold text-[var(--accent)]">Flat ROI</div>
                <div className="font-mono-num text-lg font-extrabold text-[var(--text-primary)] mt-0.5">
                  {perf && (perf.matchSettledCount ?? perf.settledCount) > 0
                    ? `${perf.roiPercent >= 0 ? '+' : ''}${perf.roiPercent.toFixed(1)}%`
                    : '0%'}
                </div>
              </div>
            </div>
          </div>

          <div
            className="lg:col-span-7 rounded-3xl p-5 sm:p-6 flex flex-col sm:flex-row items-center gap-6 shadow-md relative overflow-hidden"
            style={{ background: 'var(--surface-inset)' }}
          >
            <div className="relative w-[156px] h-[156px] shrink-0 flex items-center justify-center">
              <svg viewBox="0 0 160 160" className="w-full h-full" aria-hidden="true">
                <defs>
                  <linearGradient id="resultsDialGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="var(--accent-bright)" />
                    <stop offset="100%" stopColor="var(--accent)" />
                  </linearGradient>
                </defs>

                <circle
                  cx="80"
                  cy="80"
                  r={dialRadius}
                  fill="none"
                  stroke="var(--ring-track)"
                  strokeWidth="10"
                />

                {hasSettled && (
                  <circle
                    cx="80"
                    cy="80"
                    r={dialRadius}
                    fill="none"
                    stroke="url(#resultsDialGrad)"
                    strokeWidth="10"
                    strokeLinecap="round"
                    strokeDasharray={dialCircumference}
                    strokeDashoffset={dialDashOffset}
                    transform="rotate(-90 80 80)"
                    style={{ transition: 'stroke-dashoffset 800ms cubic-bezier(0.22, 1, 0.36, 1)' }}
                  />
                )}
              </svg>

              <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none">
                <span className="text-[10px] font-bold uppercase tracking-widest text-[var(--accent)]">
                  Hit Rate
                </span>
                <span className="font-mono-num text-3xl font-extrabold text-[var(--text-primary)] leading-none mt-1">
                  {hasSettled && perf ? `${perf.hitRatePercent}%` : '0%'}
                </span>
                <span className="font-mono-num text-[10px] text-[var(--text-muted)] mt-1">
                  {perf ? `${perf.wonCount}W / ${perf.lostCount}L` : '0 settled'}
                </span>
              </div>
            </div>

            <div className="flex-1 w-full min-w-0 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-display font-bold text-[var(--text-primary)]">
                  This Week
                </span>
                <span className="font-mono-num text-[11px] font-bold text-[var(--accent)]">
                  {hasSettled && perf ? `Brier ${perf.brierScore.toFixed(3)}` : 'No settled picks yet'}
                </span>
              </div>

              {anySettledThisWeek ? (
                <svg
                  viewBox="0 0 300 98"
                  className="w-full h-24 overflow-visible"
                  aria-hidden="true"
                >
                  <defs>
                    <linearGradient id="roiWaveFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.34" />
                      <stop offset="100%" stopColor="var(--accent)" stopOpacity="0.01" />
                    </linearGradient>
                  </defs>

                  <line x1="12" y1="26" x2="288" y2="26" stroke="var(--ring-track)" strokeDasharray="3 4" />
                  <line x1="12" y1="54" x2="288" y2="54" stroke="var(--ring-track)" strokeDasharray="3 4" />
                  <line x1="12" y1="82" x2="288" y2="82" stroke="var(--ring-track)" />

                  <path d={areaPath} fill="url(#roiWaveFill)" />
                  <path
                    d={splinePath}
                    fill="none"
                    stroke="var(--accent)"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                  />

                  {curvePoints.map((pt, idx) =>
                    pt.active ? (
                      <circle
                        key={idx}
                        cx={pt.x}
                        cy={pt.y}
                        r="3.8"
                        fill="var(--accent-bright)"
                      />
                    ) : null
                  )}
                </svg>
              ) : (
                <div
                  className="h-24 rounded-2xl flex items-center justify-center px-4 text-center text-xs text-[var(--text-muted)]"
                  style={{ background: 'var(--surface-subtle)' }}
                >
                  Weekly hit-rate trend appears after finished matches are graded.
                </div>
              )}

              <div className="flex items-center justify-between text-[10px] font-mono-num text-[var(--text-muted)]">
                <span>Mon</span>
                <span>Tue</span>
                <span>Wed</span>
                <span>Thu</span>
                <span>Fri</span>
                <span>Sat</span>
                <span>Sun</span>
              </div>
            </div>
          </div>
        </div>

        <div className="space-y-3 pt-1">
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            <span>Monday to Sunday Breakdown</span>
            <span className="font-mono-num">
              {weeklyMonSun.reduce((s, d) => s + d.won, 0)}W ·{' '}
              {weeklyMonSun.reduce((s, d) => s + d.lost, 0)}L
            </span>
          </div>

          <div className="grid grid-cols-7 gap-2 items-end">
            {weeklyMonSun.map((day) => {
              const hasDaySettled = day.won + day.lost > 0;
              const volume = day.won + day.lost + day.pending;
              const barPct = volume > 0 ? Math.max(18, Math.round((volume / maxWeeklyVolume) * 100)) : 8;

              return (
                <div
                  key={day.dateIso}
                  className="rounded-2xl p-2.5 text-center transition-transform hover:-translate-y-0.5 flex flex-col items-center gap-1.5"
                  style={{
                    background: day.isToday ? 'var(--accent-soft)' : 'var(--surface-subtle)',
                  }}
                >
                  <div className="relative h-12 w-full flex items-end justify-center">
                    <div
                      className="w-3.5 sm:w-4 rounded-full transition-all duration-500"
                      style={{
                        height: `${barPct}%`,
                        background: hasDaySettled
                          ? 'linear-gradient(to top, var(--accent), var(--accent-bright))'
                          : day.pending > 0
                            ? 'var(--accent)'
                            : 'var(--ring-track)',
                        opacity: hasDaySettled || day.pending > 0 ? 0.95 : 0.35,
                      }}
                    />
                  </div>

                  <div>
                    <div className="text-[10px] font-bold uppercase text-[var(--text-muted)]">
                      {day.label}
                    </div>
                    <div className="font-mono-num text-xs font-extrabold text-[var(--text-primary)]">
                      {day.dayNum}
                    </div>
                    <div className="font-mono-num text-[10px] font-bold mt-0.5">
                      {hasDaySettled ? (
                        <span className="text-[var(--accent)]">
                          {day.won}W/{day.lost}L
                        </span>
                      ) : day.pending > 0 ? (
                        <span className="text-[var(--text-secondary)]">{day.pending} open</span>
                      ) : (
                        <span className="text-[var(--text-muted)]">0</span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {loading && (
        <div className="space-y-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="pitch-glass-card rounded-2xl p-4 h-20 pitch-skeleton" />
          ))}
        </div>
      )}

      {!loading &&
        settledByDate.length === 0 &&
        settledCards.length === 0 &&
        settledAttackers.length === 0 && (
        <div className="pitch-glass-card rounded-3xl p-10 text-center space-y-2.5">
          <div
            className="w-11 h-11 rounded-2xl mx-auto flex items-center justify-center"
            style={{ background: 'var(--accent-soft)' }}
          >
            <VerifiedLedgerIcon className="w-5 h-5 text-[var(--accent)]" />
          </div>
          <h2 className="font-display font-bold text-lg text-[var(--text-primary)]">
            {data?.metadata?.pipelineUpdating
              ? 'Grading Completed Fixtures'
              : 'No settled results yet'}
          </h2>
          <p className="text-sm text-[var(--text-muted)] max-w-md mx-auto">
            {data?.metadata?.pipelineUpdating
              ? 'Updating official full-time scores from recent fixtures.'
              : 'Completed pre-kickoff match, booking, Score or Assist, and 2+ Shots on Target picks appear here after full-time results post.'}
          </p>
        </div>
      )}

      {!loading &&
        settledByDate.map(([dateKey, items]) => (
          <section key={dateKey} className="space-y-3">
            <div className="flex items-center justify-between px-1">
              <h2 className="font-display font-bold text-base text-[var(--text-primary)] flex items-center gap-2">
                <Calendar className="w-4 h-4 text-[var(--accent)]" />
                {formatLocalDateReadable(dateKey)}
              </h2>
              <span className="font-mono-num text-xs font-semibold text-[var(--text-muted)]">
                {items.filter((i) => i.settlementStatus === 'WON').length}W ·{' '}
                {items.filter((i) => i.settlementStatus === 'LOST').length}L
              </span>
            </div>

            <div className="pitch-glass-card rounded-2xl p-2 space-y-1">
              {items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectPrediction(item)}
                  className="w-full text-left rounded-xl px-3.5 py-3 min-h-[44px] hover:bg-[var(--surface-subtle)] transition-colors flex flex-wrap items-center justify-between gap-3 cursor-pointer"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-[11px] text-[var(--text-muted)]">
                      <span className="font-mono-num">{formatLocalTime(item.kickoffIso)}</span>
                      <span>·</span>
                      <span className="truncate">{item.competition}</span>
                    </div>
                    <div className="font-display font-bold text-sm text-[var(--text-primary)] truncate mt-0.5">
                      {item.homeTeam} vs {item.awayTeam}
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <div className="text-right">
                      <div className="text-xs font-bold text-[var(--accent)]">
                        {item.market === 'OVER_2_5' ? 'Over 2.5' : 'BTTS Yes'}
                      </div>
                      <div className="font-mono-num text-[11px] text-[var(--text-muted)]">
                        {item.actualHomeGoals != null && item.actualAwayGoals != null
                          ? `FT ${item.actualHomeGoals} to ${item.actualAwayGoals}`
                          : 'Awaiting FT'}{' '}
                        · @ {item.decimalOdds.toFixed(2)}
                      </div>
                    </div>

                    <span
                      style={statusStyle(item.settlementStatus)}
                      className="px-2.5 py-1 rounded-lg text-[11px] font-mono-num font-bold uppercase min-w-[66px] text-center"
                    >
                      {item.settlementStatus}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </section>
        ))}

      {!loading && settledCards.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between px-1">
            <h2 className="font-display font-bold text-base text-[var(--text-primary)] flex items-center gap-2">
              <PlayerCardIcon className="w-4 h-4 text-[var(--accent)]" />
              Player Card Outcomes
            </h2>
            <span className="font-mono-num text-xs font-semibold text-[var(--text-muted)]">
              {settledCards.filter((c) => c.settlementStatus === 'WON').length}W ·{' '}
              {settledCards.filter((c) => c.settlementStatus === 'LOST').length}L
            </span>
          </div>
          <div className="pitch-glass-card rounded-2xl p-2 space-y-1">
            {settledCards.map((card) => {
              const crestUrl =
                card.playerTeam === card.homeTeam
                  ? card.homeCrestUrl
                  : card.playerTeam === card.awayTeam
                    ? card.awayCrestUrl
                    : undefined;
              return (
                <button
                  key={card.id}
                  type="button"
                  onClick={() => onSelectCard?.(card)}
                  className="w-full text-left rounded-xl px-3.5 py-3 min-h-[44px] hover:bg-[var(--surface-subtle)] transition-colors flex items-center justify-between gap-3 cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <PlayerAvatar
                      playerName={card.playerName}
                      playerTeam={card.playerTeam}
                      photoUrl={card.playerPhotoUrl}
                      crestUrl={crestUrl}
                      size="sm"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="font-display font-bold text-sm text-[var(--text-primary)] truncate">
                        {card.playerName}{' '}
                        <span className="font-normal text-[var(--text-muted)]">· {card.playerTeam}</span>
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)] truncate mt-0.5">
                        {card.homeTeam} vs {card.awayTeam}
                        {card.settledCardType && card.settledCardType !== 'NONE'
                          ? ` · ${card.settledCardType}`
                          : ''}
                      </div>
                    </div>
                  </div>
                  <span
                    style={statusStyle(card.settlementStatus)}
                    className="px-2.5 py-1 rounded-lg text-[11px] font-mono-num font-bold uppercase min-w-[66px] text-center shrink-0"
                  >
                    {card.settlementStatus}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {!loading && settledScoreAssist.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between px-1">
            <h2 className="font-display font-bold text-base text-[var(--text-primary)] flex items-center gap-2">
              <ScoreAssistIcon className="w-4 h-4 text-[var(--accent)]" />
              Score or Assist Outcomes
            </h2>
            <span className="font-mono-num text-xs font-semibold text-[var(--text-muted)]">
              {settledScoreAssist.filter((a) => a.settlementStatus === 'WON').length}W ·{' '}
              {settledScoreAssist.filter((a) => a.settlementStatus === 'LOST').length}L
            </span>
          </div>
          <div className="pitch-glass-card rounded-2xl p-2 space-y-1">
            {settledScoreAssist.map((attacker) => {
              const crestUrl =
                attacker.playerTeam === attacker.homeTeam
                  ? attacker.homeCrestUrl
                  : attacker.playerTeam === attacker.awayTeam
                    ? attacker.awayCrestUrl
                    : undefined;
              return (
                <button
                  key={attacker.id}
                  type="button"
                  onClick={() => onSelectAttacker?.(attacker)}
                  className="w-full text-left rounded-xl px-3.5 py-3 min-h-[44px] hover:bg-[var(--surface-subtle)] transition-colors flex items-center justify-between gap-3 cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <PlayerAvatar
                      playerName={attacker.playerName}
                      playerTeam={attacker.playerTeam}
                      photoUrl={attacker.playerPhotoUrl}
                      crestUrl={crestUrl}
                      size="sm"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="font-display font-bold text-sm text-[var(--text-primary)] truncate">
                        {attacker.playerName}{' '}
                        <span className="font-normal text-[var(--text-muted)]">
                          · {attacker.playerTeam}
                        </span>
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)] truncate mt-0.5">
                        {attacker.homeTeam} vs {attacker.awayTeam}
                        {attacker.settledOutcomeType && attacker.settledOutcomeType !== 'NONE'
                          ? ` · ${attacker.settledOutcomeType}`
                          : ''}
                      </div>
                    </div>
                  </div>
                  <span
                    style={statusStyle(attacker.settlementStatus)}
                    className="px-2.5 py-1 rounded-lg text-[11px] font-mono-num font-bold uppercase min-w-[66px] text-center shrink-0"
                  >
                    {attacker.settlementStatus}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {!loading && settledShotsOnTarget.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between px-1">
            <h2 className="font-display font-bold text-base text-[var(--text-primary)] flex items-center gap-2">
              <ShotsOnTargetIcon className="w-4 h-4 text-[var(--accent)]" />
              2+ Shots on Target Outcomes
            </h2>
            <span className="font-mono-num text-xs font-semibold text-[var(--text-muted)]">
              {settledShotsOnTarget.filter((a) => a.settlementStatus === 'WON').length}W ·{' '}
              {settledShotsOnTarget.filter((a) => a.settlementStatus === 'LOST').length}L
            </span>
          </div>
          <div className="pitch-glass-card rounded-2xl p-2 space-y-1">
            {settledShotsOnTarget.map((shooter) => {
              const crestUrl =
                shooter.playerTeam === shooter.homeTeam
                  ? shooter.homeCrestUrl
                  : shooter.playerTeam === shooter.awayTeam
                    ? shooter.awayCrestUrl
                    : undefined;
              return (
                <button
                  key={shooter.id}
                  type="button"
                  onClick={() => onSelectAttacker?.(shooter)}
                  className="w-full text-left rounded-xl px-3.5 py-3 min-h-[44px] hover:bg-[var(--surface-subtle)] transition-colors flex items-center justify-between gap-3 cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <PlayerAvatar
                      playerName={shooter.playerName}
                      playerTeam={shooter.playerTeam}
                      photoUrl={shooter.playerPhotoUrl}
                      crestUrl={crestUrl}
                      size="sm"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="font-display font-bold text-sm text-[var(--text-primary)] truncate">
                        {shooter.playerName}{' '}
                        <span className="font-normal text-[var(--text-muted)]">
                          · {shooter.playerTeam}
                        </span>
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)] truncate mt-0.5">
                        {shooter.homeTeam} vs {shooter.awayTeam}
                        {typeof shooter.actualShotsOnTarget === 'number'
                          ? ` · ${shooter.actualShotsOnTarget} SoT recorded`
                          : ''}
                      </div>
                    </div>
                  </div>
                  <span
                    style={statusStyle(shooter.settlementStatus)}
                    className="px-2.5 py-1 rounded-lg text-[11px] font-mono-num font-bold uppercase min-w-[66px] text-center shrink-0"
                  >
                    {shooter.settlementStatus}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Disclaimer Footer — displayed exclusively on Results tab */}
      <footer className="pt-2">
        <div className="pitch-glass-footer rounded-2xl px-5 py-3.5 text-center sm:text-left flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
          <p className="font-medium text-[var(--text-secondary)]">
            Your Daily Analyst and results updated daily.
          </p>
          <p className="font-mono-num">For informational reference only</p>
        </div>
      </footer>
    </div>
  );
};
