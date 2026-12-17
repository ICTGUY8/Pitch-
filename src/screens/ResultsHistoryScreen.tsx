import React, { useMemo } from 'react';
import { Calendar } from 'lucide-react';
import type { MatchPrediction, PublicDashboardPayload } from '../types/pitch';
import {
  formatUtc3Date,
  formatUtc3DateReadable,
  formatUtc3Time,
} from '../utils/formatting';
import { VerifiedLedgerIcon } from '../components/PitchIcons';

interface ResultsHistoryScreenProps {
  data: PublicDashboardPayload | null;
  loading: boolean;
  onSelectPrediction: (pred: MatchPrediction) => void;
}

export const ResultsHistoryScreen: React.FC<ResultsHistoryScreenProps> = ({
  data,
  loading,
  onSelectPrediction,
}) => {
  const perf = data?.performance;

  const settledByDate = useMemo(() => {
    if (!data) return [];
    const settled = data.predictions
      .filter(
        (p) =>
          p.verificationStatus === 'VERIFIED' &&
          p.settlementStatus !== 'PENDING'
      )
      .sort((a, b) => b.kickoffIso.localeCompare(a.kickoffIso));

    const map = new Map<string, MatchPrediction[]>();
    for (const pred of settled) {
      const dateKey = pred.matchDateUtc3 || formatUtc3Date(pred.kickoffIso);
      const list = map.get(dateKey) ?? [];
      list.push(pred);
      map.set(dateKey, list);
    }
    return Array.from(map.entries());
  }, [data]);

  const weeklyMonSun = useMemo(() => {
    const nowUtc3Ms = Date.now() + 3 * 3_600_000;
    const nowUtc3Date = new Date(nowUtc3Ms);
    const dow = nowUtc3Date.getUTCDay(); // 0=Sun, 1=Mon..6=Sat
    const diffToMon = dow === 0 ? 6 : dow - 1;
    const mondayMs = nowUtc3Ms - diffToMon * 86_400_000;
    const labels = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    const todayKey = nowUtc3Date.toISOString().slice(0, 10);

    const byDate = new Map<string, MatchPrediction[]>();
    for (const p of data?.predictions ?? []) {
      if (p.verificationStatus !== 'VERIFIED') continue;
      const d = p.matchDateUtc3 || formatUtc3Date(p.kickoffIso);
      const list = byDate.get(d) ?? [];
      list.push(p);
      byDate.set(d, list);
    }

    return labels.map((label, idx) => {
      const dateIso = new Date(mondayMs + idx * 86_400_000).toISOString().slice(0, 10);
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
      return {
        background: 'var(--accent-soft)',
        borderColor: 'var(--accent-border)',
        color: 'var(--accent)',
      };
    }
    if (status === 'LOST') {
      return {
        background: 'rgba(225, 29, 72, 0.14)',
        borderColor: 'rgba(225, 29, 72, 0.35)',
        color: '#e11d48',
      };
    }
    return {
      background: 'var(--surface-subtle)',
      borderColor: 'var(--border-subtle)',
      color: 'var(--text-muted)',
    };
  };

  return (
    <div className="space-y-6">
      {/* Broadcast Verified Performance Ledger Header */}
      <section className="pitch-glass-card pitch-tactical-grid rounded-3xl p-5 sm:p-6 space-y-5">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--accent)]">
            <VerifiedLedgerIcon className="w-4 h-4" />
            <span>Audited Settlement Ledger</span>
          </div>
          <h1 className="font-display font-extrabold text-2xl text-[var(--text-primary)]">
            Performance &amp; Calibration History
          </h1>
          <p className="text-sm text-[var(--text-secondary)] max-w-2xl">
            Every published matchday selection from Monday through Sunday is graded against official
            full-time scores as Won, Lost, Void, or Postponed — immutable once settled.
          </p>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div
            className="rounded-2xl p-4 border border-[var(--accent-border)]"
            style={{ background: 'var(--accent-soft)' }}
          >
            <div className="text-[11px] font-semibold text-[var(--accent)]">Overall Hit Rate</div>
            <div className="font-mono-num text-2xl font-extrabold text-[var(--text-primary)] mt-1">
              {perf && perf.settledCount > 0 ? `${perf.hitRatePercent}%` : '—'}
            </div>
            <div className="text-[11px] font-mono-num text-[var(--text-muted)] mt-0.5">
              {perf ? `${perf.wonCount}W / ${perf.lostCount}L (${perf.voidCount} Void)` : '0 settled'}
            </div>
          </div>

          <div
            className="rounded-2xl p-4 border border-[var(--border-subtle)]"
            style={{ background: 'var(--surface-subtle)' }}
          >
            <div className="text-[11px] font-semibold text-[var(--text-muted)]">Over 2.5 Hit Rate</div>
            <div className="font-mono-num text-2xl font-extrabold text-[var(--text-primary)] mt-1">
              {perf && perf.settledCount > 0 ? `${perf.over25HitRate}%` : '—'}
            </div>
            <div className="text-[11px] text-[var(--text-muted)] mt-0.5">Total goals market</div>
          </div>

          <div
            className="rounded-2xl p-4 border border-[var(--border-subtle)]"
            style={{ background: 'var(--surface-subtle)' }}
          >
            <div className="text-[11px] font-semibold text-[var(--text-muted)]">BTTS Yes Hit Rate</div>
            <div className="font-mono-num text-2xl font-extrabold text-[var(--text-primary)] mt-1">
              {perf && perf.settledCount > 0 ? `${perf.bttsHitRate}%` : '—'}
            </div>
            <div className="text-[11px] text-[var(--text-muted)] mt-0.5">Both teams score</div>
          </div>

          <div
            className="rounded-2xl p-4 border border-[var(--border-subtle)]"
            style={{ background: 'var(--surface-subtle)' }}
          >
            <div className="text-[11px] font-semibold text-[var(--text-muted)]">Flat ROI / Brier</div>
            <div className="font-mono-num text-2xl font-extrabold text-[var(--text-primary)] mt-1">
              {perf && perf.settledCount > 0
                ? `${perf.roiPercent >= 0 ? '+' : ''}${perf.roiPercent.toFixed(1)}%`
                : '—'}
            </div>
            <div className="text-[11px] font-mono-num text-[var(--text-muted)] mt-0.5">
              Brier: {perf && perf.settledCount > 0 ? perf.brierScore.toFixed(3) : '—'}
            </div>
          </div>
        </div>

        {/* Mon - Sun Weekly Ledger Strip */}
        <div className="space-y-2 pt-1">
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            <span>Weekly Schedule (Mon – Sun)</span>
            <span className="font-mono-num">
              {weeklyMonSun.reduce((s, d) => s + d.won, 0)}W ·{' '}
              {weeklyMonSun.reduce((s, d) => s + d.lost, 0)}L
            </span>
          </div>
          <div className="grid grid-cols-7 gap-1.5 sm:gap-2">
            {weeklyMonSun.map((day) => {
              const hasSettled = day.won + day.lost > 0;
              return (
                <div
                  key={day.dateIso}
                  className="rounded-xl p-2 border text-center transition-colors"
                  style={{
                    background: day.isToday ? 'var(--accent-soft)' : 'var(--surface-subtle)',
                    borderColor: day.isToday ? 'var(--accent-border)' : 'var(--border-subtle)',
                  }}
                >
                  <div className="text-[10px] font-bold uppercase text-[var(--text-muted)]">
                    {day.label}
                  </div>
                  <div className="font-mono-num text-xs font-extrabold text-[var(--text-primary)] mt-0.5">
                    {day.dayNum}
                  </div>
                  <div className="font-mono-num text-[10px] font-bold mt-1">
                    {hasSettled ? (
                      <span className="text-[var(--accent)]">
                        {day.won}W/{day.lost}L
                      </span>
                    ) : day.pending > 0 ? (
                      <span className="text-[var(--text-secondary)]">{day.pending} live</span>
                    ) : (
                      <span className="text-[var(--text-muted)]">—</span>
                    )}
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

      {!loading && settledByDate.length === 0 && (
        <div className="pitch-glass-card rounded-3xl p-10 text-center space-y-2.5">
          <div
            className="w-11 h-11 rounded-2xl mx-auto flex items-center justify-center border border-[var(--accent-border)]"
            style={{ background: 'var(--accent-soft)' }}
          >
            <VerifiedLedgerIcon
              className={`w-5 h-5 text-[var(--accent)] ${
                data?.metadata?.pipelineUpdating ? 'animate-pulse' : ''
              }`}
            />
          </div>
          <h2 className="font-display font-bold text-lg text-[var(--text-primary)]">
            {data?.metadata?.pipelineUpdating
              ? 'Verifying Completed Fixtures…'
              : 'No Settled Matchday Entries Yet'}
          </h2>
          <p className="text-sm text-[var(--text-muted)] max-w-md mx-auto">
            {data?.metadata?.pipelineUpdating
              ? 'Synchronizing official full-time scores from recent fixtures to update the ledger.'
              : 'Completed verified fixtures are graded automatically here after full-time results post.'}
          </p>
        </div>
      )}

      {!loading &&
        settledByDate.map(([dateKey, items]) => (
          <section key={dateKey} className="space-y-3">
            <div className="flex items-center justify-between px-1">
              <h2 className="font-display font-bold text-base text-[var(--text-primary)] flex items-center gap-2">
                <Calendar className="w-4 h-4 text-[var(--accent)]" />
                {formatUtc3DateReadable(dateKey)}
              </h2>
              <span className="font-mono-num text-xs font-semibold text-[var(--text-muted)]">
                {items.filter((i) => i.settlementStatus === 'WON').length}W ·{' '}
                {items.filter((i) => i.settlementStatus === 'LOST').length}L
              </span>
            </div>

            <div className="pitch-glass-card rounded-2xl overflow-hidden divide-y divide-[var(--border-subtle)]">
              {items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectPrediction(item)}
                  className="w-full text-left px-4 py-3.5 min-h-[44px] hover:bg-[var(--surface-subtle)] transition-colors flex flex-wrap items-center justify-between gap-3 cursor-pointer"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-[11px] text-[var(--text-muted)]">
                      <span className="font-mono-num">{formatUtc3Time(item.kickoffIso)}</span>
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
                          ? `FT ${item.actualHomeGoals}–${item.actualAwayGoals}`
                          : 'Awaiting FT'}{' '}
                        · @ {item.decimalOdds.toFixed(2)}
                      </div>
                    </div>

                    <span
                      style={statusStyle(item.settlementStatus)}
                      className="px-2.5 py-1 rounded-lg border text-[11px] font-mono-num font-bold uppercase min-w-[66px] text-center"
                    >
                      {item.settlementStatus}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </section>
        ))}
    </div>
  );
};
