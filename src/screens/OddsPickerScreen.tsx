import React, { useMemo, useState } from 'react';
import { Check, Copy, Layers, Sparkles } from 'lucide-react';
import type { OddsCombination, PublicDashboardPayload } from '../types/pitch';
import { formatUtc3Time } from '../utils/formatting';

interface OddsPickerScreenProps {
  data: PublicDashboardPayload | null;
  loading: boolean;
}

const TARGET_OPTIONS: Array<{ id: '3' | '5' | '10' | '20'; title: string; subtitle: string }> = [
  { id: '3', title: '3x Target', subtitle: '2–3 higher-probability legs' },
  { id: '5', title: '5x Target', subtitle: 'Balanced multi-match slip' },
  { id: '10', title: '10x Target', subtitle: 'Extended verified combo' },
  { id: '20', title: '20x Target', subtitle: 'Full-card multi-leg builder' },
];

export const OddsPickerScreen: React.FC<OddsPickerScreenProps> = ({ data, loading }) => {
  const [selectedTarget, setSelectedTarget] = useState<'3' | '5' | '10' | '20'>('3');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const matchingCombinations = useMemo<OddsCombination[]>(() => {
    if (!data) return [];
    const targetNum = Number(selectedTarget);
    const exact = data.combinations.filter(
      (c) => c.targetGroup === selectedTarget && c.settlementStatus === 'PENDING'
    );
    if (exact.length > 0) return exact;

    return data.combinations
      .filter((c) => c.settlementStatus === 'PENDING')
      .filter(
        (c) =>
          Math.abs(c.combinedOdds - targetNum) <= targetNum * 0.45
      )
      .sort((a, b) => Math.abs(a.combinedOdds - targetNum) - Math.abs(b.combinedOdds - targetNum));
  }, [data, selectedTarget]);

  const copySlip = async (combo: OddsCombination) => {
    const lines = [
      `PitchIQ ${combo.targetGroup}x Odds Slip (Total: ${combo.combinedOdds.toFixed(2)})`,
      ...combo.selections.map(
        (s, i) =>
          `${i + 1}. ${s.matchLabel} (${formatUtc3Time(s.kickoffIso)} UTC+3) — ${
            s.market === 'OVER_2_5' ? 'Over 2.5 Goals' : 'BTTS Yes'
          } @ ${s.decimalOdds.toFixed(2)}`
      ),
      'Predictions are probabilities, not guarantees.',
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedId(combo.id);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // ignore clipboard restrictions
    }
  };

  return (
    <div className="space-y-6">
      <section className="pitch-glass-card rounded-3xl p-5 sm:p-6 space-y-5">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--accent)]">
            <Layers className="w-4 h-4" />
            <span>Accumulator Builder</span>
          </div>
          <h1 className="font-display font-extrabold text-2xl text-[var(--text-primary)]">
            Target Odds Picker
          </h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Choose a target total odd (3, 5, 10, or 20) to view combinations assembled from today&apos;s
            verified Over 2.5 and BTTS picks (at most one pick per match).
          </p>
        </div>

        {/* 4 Target Selector Tiles */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {TARGET_OPTIONS.map((opt) => {
            const active = selectedTarget === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setSelectedTarget(opt.id)}
                className={`rounded-2xl p-4 text-left border transition-all cursor-pointer ${
                  active
                    ? 'border-[var(--accent)] shadow-md -translate-y-0.5'
                    : 'border-[var(--border-subtle)] hover:border-[var(--accent-border)]'
                }`}
                style={{
                  background: active ? 'var(--accent-soft)' : 'var(--surface-subtle)',
                }}
              >
                <div className="font-mono-num text-xl font-extrabold text-[var(--accent)]">
                  {opt.title}
                </div>
                <div className="text-[11px] text-[var(--text-muted)] mt-1">{opt.subtitle}</div>
              </button>
            );
          })}
        </div>
      </section>

      {loading && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {Array.from({ length: 2 }).map((_, i) => (
            <div key={i} className="pitch-glass-card rounded-3xl p-5 space-y-4">
              <div className="h-6 w-32 rounded pitch-skeleton" />
              <div className="h-20 w-full rounded-xl pitch-skeleton" />
              <div className="h-20 w-full rounded-xl pitch-skeleton" />
            </div>
          ))}
        </div>
      )}

      {!loading && matchingCombinations.length === 0 && (
        <div className="pitch-glass-card rounded-3xl p-10 text-center space-y-2">
          <Sparkles className="w-7 h-7 text-[var(--accent)] mx-auto" />
          <h2 className="font-display font-bold text-lg text-[var(--text-primary)]">
            No {selectedTarget}x combinations ready yet
          </h2>
          <p className="text-sm text-[var(--text-muted)] max-w-md mx-auto">
            Building a {selectedTarget}x slip requires multiple verified fixtures from today&apos;s{' '}
            00:00 UTC+3 run that multiply within range. Check back after the daily pipeline runs or
            try another target multiplier.
          </p>
        </div>
      )}

      {!loading && matchingCombinations.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {matchingCombinations.map((combo) => (
            <div
              key={combo.id}
              className="pitch-glass-card pitch-animate-up rounded-3xl p-5 flex flex-col justify-between gap-4"
            >
              <div>
                <div className="flex items-center justify-between gap-3 pb-3 border-b border-[var(--border-subtle)]">
                  <div>
                    <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                      {combo.selectionCount} Verified Legs · {combo.riskRating} Risk
                    </div>
                    <div className="font-mono-num text-2xl font-extrabold text-[var(--accent)] mt-0.5">
                      {combo.combinedOdds.toFixed(2)}x
                    </div>
                  </div>

                  <div className="text-right">
                    <div className="text-[11px] font-semibold text-[var(--text-muted)]">
                      Joint Model Confidence
                    </div>
                    <div className="font-mono-num text-base font-bold text-[var(--text-primary)]">
                      {(combo.jointProbability * 100).toFixed(1)}%
                    </div>
                  </div>
                </div>

                <div className="mt-3 space-y-2">
                  {combo.selections.map((sel, idx) => (
                    <div
                      key={`${combo.id}_${idx}`}
                      className="rounded-2xl px-3.5 py-2.5 border border-[var(--border-subtle)] flex items-center justify-between gap-3"
                      style={{ background: 'var(--surface-subtle)' }}
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[var(--text-primary)] truncate">
                          {sel.matchLabel}
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)] truncate">
                          {sel.competition} · {formatUtc3Time(sel.kickoffIso)} UTC+3
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <div className="text-[11px] font-bold text-[var(--accent)]">
                          {sel.market === 'OVER_2_5' ? 'Over 2.5' : 'BTTS Yes'}
                        </div>
                        <div className="font-mono-num text-xs font-bold text-[var(--text-primary)]">
                          @ {sel.decimalOdds.toFixed(2)}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between gap-3 pt-2 border-t border-[var(--border-subtle)]">
                <span className="text-[11px] text-[var(--text-muted)] truncate">
                  Source: {combo.bookmakerSource}
                </span>
                <button
                  type="button"
                  onClick={() => copySlip(combo)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border border-[var(--accent-border)] text-[var(--accent)] hover:opacity-85 cursor-pointer"
                  style={{ background: 'var(--accent-soft)' }}
                >
                  {copiedId === combo.id ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      Copy Slip
                    </>
                  )}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
