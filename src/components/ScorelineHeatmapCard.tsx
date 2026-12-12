import React, { useMemo } from 'react';
import { scorelineMatrix } from '../engine/poissonEngine';

interface ScorelineHeatmapCardProps {
  homeTeam: string;
  awayTeam: string;
  lambdaHome: number;
  lambdaAway: number;
}

export const ScorelineHeatmapCard: React.FC<ScorelineHeatmapCardProps> = ({
  homeTeam,
  awayTeam,
  lambdaHome,
  lambdaAway,
}) => {
  const { matrix, peakScore, peakProb } = useMemo(() => {
    const m = scorelineMatrix(lambdaHome, lambdaAway);
    let maxP = 0;
    let bestH = 0;
    let bestA = 0;
    for (let h = 0; h < 5; h++) {
      for (let a = 0; a < 5; a++) {
        if (m[h][a] > maxP) {
          maxP = m[h][a];
          bestH = h;
          bestA = a;
        }
      }
    }
    return { matrix: m, peakScore: `${bestH}-${bestA}`, peakProb: maxP };
  }, [lambdaHome, lambdaAway]);

  return (
    <div
      className="rounded-2xl p-4 border border-[var(--border-subtle)]"
      style={{ background: 'var(--surface-subtle)' }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div>
          <h4 className="font-display text-sm font-bold text-[var(--text-primary)]">
            Dixon-Coles 5×5 Scoreline Matrix
          </h4>
          <p className="text-xs text-[var(--text-muted)]">
            {homeTeam} (λ={lambdaHome.toFixed(2)}) vs {awayTeam} (λ={lambdaAway.toFixed(2)})
          </p>
        </div>
        <span
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-mono-num font-semibold border"
          style={{
            background: 'var(--accent-soft)',
            borderColor: 'var(--accent-border)',
            color: 'var(--accent)',
          }}
        >
          Peak {peakScore} ({(peakProb * 100).toFixed(1)}%)
        </span>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full border-separate border-spacing-1 text-center">
          <thead>
            <tr>
              <th className="w-12 text-[10px] uppercase tracking-wider text-[var(--text-muted)] font-mono-num pb-1">
                H \ A
              </th>
              {[0, 1, 2, 3, 4].map((a) => (
                <th
                  key={a}
                  className="text-[11px] font-mono-num font-semibold text-[var(--text-muted)] pb-1"
                >
                  {a}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {[0, 1, 2, 3, 4].map((h) => (
              <tr key={h}>
                <td className="text-[11px] font-mono-num font-semibold text-[var(--text-muted)] pr-1">
                  {h}
                </td>
                {[0, 1, 2, 3, 4].map((a) => {
                  const p = matrix[h][a];
                  const isOver25 = h + a >= 3;
                  const isPeak = `${h}-${a}` === peakScore;
                  const intensity = Math.min(1, p / Math.max(0.01, peakProb));
                  const cellBg = isOver25
                    ? `rgba(var(--accent-rgb), ${0.1 + intensity * 0.34})`
                    : `rgba(100, 116, 139, ${0.06 + intensity * 0.16})`;

                  return (
                    <td
                      key={a}
                      style={{
                        backgroundColor: cellBg,
                        borderColor: isPeak
                          ? 'var(--accent)'
                          : isOver25
                            ? 'var(--accent-border)'
                            : 'var(--border-subtle)',
                      }}
                      className={`rounded-xl py-2 px-1 border transition-colors ${
                        isPeak ? 'ring-2 ring-[var(--accent)]' : ''
                      }`}
                    >
                      <div className="text-[10px] font-mono-num font-semibold text-[var(--text-muted)]">
                        {h}-{a}
                      </div>
                      <div className="text-[11px] font-mono-num font-bold text-[var(--text-primary)]">
                        {(p * 100).toFixed(1)}%
                      </div>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1.5">
            <span
              className="w-2.5 h-2.5 rounded-sm border"
              style={{ background: 'var(--accent-soft)', borderColor: 'var(--accent-border)' }}
            />
            Over 2.5 Scoreline
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-slate-400/25 border border-slate-400/40" />
            Under 2.5 Scoreline
          </span>
        </div>
        <span className="font-mono-num">Dixon-Coles ρ = -0.075</span>
      </div>
    </div>
  );
};
