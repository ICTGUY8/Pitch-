import React, { useMemo } from 'react';

interface ScorelineHeatmapCardProps {
  homeTeam: string;
  awayTeam: string;
  lambdaHome: number;
  lambdaAway: number;
  scorelineGrid?: number[][];
}

export const ScorelineHeatmapCard: React.FC<ScorelineHeatmapCardProps> = ({
  homeTeam,
  awayTeam,
  lambdaHome,
  lambdaAway,
  scorelineGrid,
}) => {
  const { matrix, peakScore, peakProb } = useMemo(() => {
    if (
      !Array.isArray(scorelineGrid) ||
      scorelineGrid.length < 5 ||
      scorelineGrid.some((row) => !Array.isArray(row) || row.length < 5)
    ) {
      return { matrix: null, peakScore: '', peakProb: 0 };
    }
    let maxP = 0;
    let bestH = 0;
    let bestA = 0;
    for (let h = 0; h < 5; h++) {
      for (let a = 0; a < 5; a++) {
        const val = Number(scorelineGrid[h][a]) || 0;
        if (val > maxP) {
          maxP = val;
          bestH = h;
          bestA = a;
        }
      }
    }
    return { matrix: scorelineGrid, peakScore: `${bestH}-${bestA}`, peakProb: maxP };
  }, [scorelineGrid]);

  if (!matrix) {
    return null;
  }

  return (
    <div
      className="rounded-xl p-4"
      style={{ background: 'var(--surface-subtle)' }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div>
          <h4 className="font-display text-sm font-bold text-[var(--text-primary)]">
            Projected Scorelines
          </h4>
          <p className="text-xs text-[var(--text-muted)] font-mono-num">
            {homeTeam} {lambdaHome.toFixed(2)} vs {awayTeam} {lambdaAway.toFixed(2)} expected goals
          </p>
        </div>
        <span className="text-xs font-mono-num font-bold text-[var(--accent)]">
          Top score {peakScore} ({(peakProb * 100).toFixed(1)}%)
        </span>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full border-separate border-spacing-1 text-center">
          <thead>
            <tr>
              <th className="w-12 text-[10px] uppercase tracking-wider text-[var(--text-muted)] font-mono-num pb-1">
                H / A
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
                  const p = Number(matrix[h][a]) || 0;
                  const isOver25 = h + a >= 3;
                  const isPeak = `${h}-${a}` === peakScore;
                  const intensity = Math.min(1, p / Math.max(0.01, peakProb));
                  const cellBg = isPeak
                    ? `rgba(var(--accent-rgb), 0.52)`
                    : isOver25
                      ? `rgba(var(--accent-rgb), ${0.14 + intensity * 0.30})`
                      : `rgba(100, 116, 139, ${0.08 + intensity * 0.16})`;

                  return (
                    <td
                      key={a}
                      style={{ backgroundColor: cellBg }}
                      className="rounded-lg py-2 px-1 transition-colors"
                    >
                      <div className="text-[10px] font-mono-num font-semibold text-[var(--text-muted)]">
                        {h} to {a}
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
              className="w-2.5 h-2.5 rounded-sm"
              style={{ background: 'rgba(var(--accent-rgb), 0.42)' }}
            />
            Over 2.5 scorelines
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-slate-400/35" />
            Under 2.5 scorelines
          </span>
        </div>
        <span className="font-mono-num">5x5 score grid</span>
      </div>
    </div>
  );
};
