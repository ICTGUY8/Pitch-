import React, { useMemo, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import type { OddsCombination, PublicDashboardPayload } from '../types/pitch';
import { formatUtc3Time } from '../utils/formatting';
import { CouponTicketIcon } from '../components/PitchIcons';

interface OddsPickerScreenProps {
  data: PublicDashboardPayload | null;
  loading: boolean;
}

const TARGET_OPTIONS: Array<{ id: '3' | '5' | '10' | '20'; title: string; subtitle: string }> = [
  { id: '3', title: '3x Coupon', subtitle: 'Compact 2–3 leg value slip' },
  { id: '5', title: '5x Coupon', subtitle: 'Balanced mid-multiplier card' },
  { id: '10', title: '10x Coupon', subtitle: 'Multi-league combo slip' },
  { id: '20', title: '20x Coupon', subtitle: 'Full-card extended accumulator' },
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
      .filter((c) => Math.abs(c.combinedOdds - targetNum) <= targetNum * 0.45)
      .sort((a, b) => Math.abs(a.combinedOdds - targetNum) - Math.abs(b.combinedOdds - targetNum));
  }, [data, selectedTarget]);

  const copySlip = async (combo: OddsCombination) => {
    const lines = [
      `PitchIQ ${combo.targetGroup}x Matchday Coupon (Total: ${combo.combinedOdds.toFixed(2)})`,
      ...combo.selections.map(
        (s, i) =>
          `${i + 1}. ${s.matchLabel} (${formatUtc3Time(s.kickoffIso)}) — ${
            s.market === 'OVER_2_5' ? 'Over 2.5 Goals' : 'BTTS Yes'
          } @ ${s.decimalOdds.toFixed(2)}`
      ),
      'Statistical goal projections · Intended for analytical reference.',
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
      <section className="pitch-glass-card pitch-tactical-grid rounded-3xl p-5 sm:p-6 space-y-5">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--accent)]">
            <CouponTicketIcon className="w-4 h-4" />
            <span>Curated Value Slips · Single Legs 1.44 – 2.20</span>
          </div>
          <h1 className="font-display font-extrabold text-2xl text-[var(--text-primary)]">
            Matchday Odds Coupons
          </h1>
          <p className="text-sm text-[var(--text-secondary)] max-w-2xl">
            Select a target multiplier (3x, 5x, 10x, or 20x) to inspect structured accumulator slips
            assembled from today&apos;s verified fixtures — strictly one market per match.
          </p>
        </div>

        {/* Target Stamps */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {TARGET_OPTIONS.map((opt) => {
            const active = selectedTarget === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setSelectedTarget(opt.id)}
                className={`rounded-2xl p-4 min-h-[44px] text-left border transition-all cursor-pointer ${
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
        <div className="pitch-glass-card rounded-3xl p-10 text-center space-y-2.5">
          <div
            className="w-11 h-11 rounded-2xl mx-auto flex items-center justify-center border border-[var(--accent-border)]"
            style={{ background: 'var(--accent-soft)' }}
          >
            <CouponTicketIcon className="w-5 h-5 text-[var(--accent)]" />
          </div>
          <h2 className="font-display font-bold text-lg text-[var(--text-primary)]">
            No {selectedTarget}x coupon available on current slate
          </h2>
          <p className="text-sm text-[var(--text-muted)] max-w-md mx-auto">
            Assembling a {selectedTarget}x coupon requires multiple verified 1.44–2.20 single legs
            combining cleanly within target bounds. Try another multiplier or check back once the
            daily slate updates.
          </p>
        </div>
      )}

      {!loading && matchingCombinations.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {matchingCombinations.map((combo) => (
            <div
              key={combo.id}
              className="pitch-glass-card pitch-animate-up rounded-3xl p-5 flex flex-col justify-between gap-4 overflow-hidden"
            >
              <div>
                {/* Ticket Stamp Header */}
                <div className="flex items-center justify-between gap-3 pb-4">
                  <div>
                    <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                      {combo.selectionCount} Verified Legs · {combo.riskRating} Risk Profile
                    </div>
                    <div className="font-mono-num text-2xl font-extrabold text-[var(--accent)] mt-0.5">
                      {combo.combinedOdds.toFixed(2)}x Total
                    </div>
                  </div>

                  <div className="text-right">
                    <div className="text-[11px] font-semibold text-[var(--text-muted)]">
                      Joint Calibration
                    </div>
                    <div className="font-mono-num text-base font-bold text-[var(--text-primary)]">
                      {(combo.jointProbability * 100).toFixed(1)}%
                    </div>
                  </div>
                </div>

                {/* Perforated Divider */}
                <div className="pitch-coupon-divider py-4 space-y-2.5">
                  {combo.selections.map((sel, idx) => (
                    <div
                      key={`${combo.id}_${idx}`}
                      className="rounded-xl px-3.5 py-2.5 border border-[var(--border-subtle)] flex items-center justify-between gap-3"
                      style={{ background: 'var(--surface-subtle)' }}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="w-5 h-5 rounded-md border border-[var(--border-subtle)] font-mono-num text-[10px] font-bold flex items-center justify-center text-[var(--text-muted)] shrink-0">
                          {idx + 1}
                        </span>
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-[var(--text-primary)] truncate">
                            {sel.matchLabel}
                          </div>
                          <div className="text-[11px] text-[var(--text-muted)] truncate font-mono-num">
                            {sel.competition} · {formatUtc3Time(sel.kickoffIso)}
                          </div>
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <div className="text-[11px] font-bold text-[var(--accent)]">
                          {sel.market === 'OVER_2_5' ? 'Over 2.5' : 'BTTS Yes'}
                        </div>
                        <div className="font-mono-num text-xs font-extrabold text-[var(--text-primary)]">
                          @ {sel.decimalOdds.toFixed(2)}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="pitch-coupon-divider flex items-center justify-between gap-3 pt-4">
                <span className="text-[11px] font-mono-num text-[var(--text-muted)] truncate">
                  {combo.bookmakerSource}
                </span>
                <button
                  type="button"
                  onClick={() => copySlip(combo)}
                  className="inline-flex items-center gap-1.5 px-4 min-h-[44px] rounded-xl text-xs font-bold border border-[var(--accent-border)] text-[var(--accent)] hover:opacity-85 cursor-pointer"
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
                      Copy Coupon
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
