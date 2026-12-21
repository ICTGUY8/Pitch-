import React, { useMemo, useState } from 'react';
import type { MatchPrediction, OddsCombination, PublicDashboardPayload } from '../types/pitch';
import {
  formatLocalDate,
  formatLocalDateReadable,
  formatLocalTime,
  getLocalDateKey,
} from '../utils/formatting';
import { MULTI_PICK_TIERS, getTierName } from '../utils/tierLabels';
import { CouponTicketIcon } from '../components/PitchIcons';
import { TeamCrestBadge } from '../components/TeamCrestBadge';

interface OddsPickerScreenProps {
  data: PublicDashboardPayload | null;
  loading: boolean;
}

function riskBadgeStyle(rating: OddsCombination['riskRating']): string {
  switch (rating) {
    case 'LOW':
      return 'bg-blue-500/15 text-blue-600 dark:text-blue-300';
    case 'MEDIUM':
      return 'bg-amber-500/15 text-amber-700 dark:text-amber-300';
    case 'HIGH':
      return 'bg-violet-500/15 text-violet-600 dark:text-violet-300';
    default:
      return 'bg-rose-500/15 text-rose-600 dark:text-rose-300';
  }
}

export const OddsPickerScreen: React.FC<OddsPickerScreenProps> = ({ data, loading }) => {
  const [selectedTier, setSelectedTier] = useState<string>('3');
  const todayLocalStr = useMemo(() => getLocalDateKey(), []);

  const predictionById = useMemo(() => {
    const map = new Map<string, MatchPrediction>();
    if (!data) return map;
    for (const p of data.predictions) {
      map.set(p.id, p);
    }
    return map;
  }, [data]);

  const fixtureById = useMemo(() => {
    const map = new Map<string, { homeCrestUrl?: string | null; awayCrestUrl?: string | null }>();
    if (!data) return map;
    for (const f of data.fixtures) {
      map.set(f.id, { homeCrestUrl: f.homeCrestUrl, awayCrestUrl: f.awayCrestUrl });
    }
    return map;
  }, [data]);

  // Strictly consume server-generated combinations (zero client-side engine or odds bounds)
  const localCombinations = useMemo<OddsCombination[]>(() => {
    if (!data) return [];
    const minKickoffMs = Date.now() - 3 * 3_600_000;

    return data.combinations.filter((combo) => {
      if (
        combo.combinationKind === 'SPECIAL' ||
        combo.settlementStatus !== 'PENDING' ||
        combo.selections.length === 0
      ) {
        return false;
      }
      return combo.selections.every((sel) => {
        const localDay = formatLocalDate(sel.kickoffIso);
        const koMs = Date.parse(sel.kickoffIso);
        const matchesDay = localDay ? localDay === todayLocalStr : true;
        const stillActive = Number.isFinite(koMs) ? koMs >= minKickoffMs : true;
        return matchesDay && stillActive;
      });
    });
  }, [data, todayLocalStr]);

  const countByTier = useMemo(() => {
    const counts: Record<string, number> = { '3': 0, '5': 0, '10': 0, '20': 0 };
    for (const c of localCombinations) {
      const key = String(c.targetGroup);
      if (key in counts) counts[key]++;
    }
    return counts;
  }, [localCombinations]);

  const matchingCombinations = useMemo<OddsCombination[]>(
    () => localCombinations.filter((c) => String(c.targetGroup) === selectedTier),
    [localCombinations, selectedTier]
  );

  const showcaseCombo = matchingCombinations[0] ?? null;
  const activeMeta =
    MULTI_PICK_TIERS.find((t) => t.id === selectedTier) ?? MULTI_PICK_TIERS[0];

  const jointProbPct = showcaseCombo
    ? Math.round(showcaseCombo.jointProbability * 1000) / 10
    : 0;
  const ringCircumference = 2 * Math.PI * 50;
  const ringOffset = showcaseCombo
    ? ringCircumference * (1 - Math.min(92, Math.max(8, jointProbPct)) / 100)
    : ringCircumference;

  // Honest orbital node coordinates: only show odds when a real server slip exists
  const legNodes = useMemo(() => {
    if (!showcaseCombo) return [];
    const count = Math.min(7, showcaseCombo.selections.length);
    return showcaseCombo.selections.slice(0, count).map((sel, idx) => {
      const angle = (idx / count) * Math.PI * 2 - Math.PI / 2;
      return {
        x: 160 + Math.cos(angle) * 114,
        y: 108 + Math.sin(angle) * 76,
        label: sel.decimalOdds.toFixed(2),
      };
    });
  }, [showcaseCombo]);

  return (
    <div className="space-y-6">
      <section className="pitch-hero-surface rounded-3xl p-5 sm:p-7 overflow-hidden relative">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          <div className="lg:col-span-7 space-y-5">
            <div className="space-y-2.5">
              <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--accent)]">
                <CouponTicketIcon className="w-4 h-4 shrink-0" />
                <span>{formatLocalDateReadable(todayLocalStr)}</span>
              </div>

              <h1 className="font-display font-extrabold text-3xl sm:text-4xl tracking-tight text-[var(--text-primary)] leading-[1.08]">
                Multi-Picks
              </h1>

              <p className="text-sm sm:text-[15px] text-[var(--text-secondary)] max-w-xl leading-relaxed">
                Curated matchday groupings built from verified fixtures, with one pick per match.
              </p>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {MULTI_PICK_TIERS.map((opt) => {
                const active = selectedTier === opt.id;
                const tierCount = countByTier[opt.id] ?? 0;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setSelectedTier(opt.id)}
                    className={`pitch-ios-bubble p-4 min-h-[44px] text-left cursor-pointer overflow-hidden ${
                      active ? 'pitch-ios-bubble-active -translate-y-1' : 'opacity-90 hover:opacity-100'
                    }`}
                    style={{
                      background: active
                        ? 'linear-gradient(155deg, rgba(var(--accent-rgb), 0.28) 0%, rgba(var(--accent-rgb), 0.12) 100%)'
                        : 'var(--surface-subtle)',
                    }}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-display text-base font-extrabold text-[var(--accent)]">
                        {opt.name}
                      </span>
                      <span className="text-[11px] font-mono-num font-bold text-[var(--text-muted)]">
                        {loading ? '' : `${tierCount}`}
                      </span>
                    </div>
                    <div className="text-[10.5px] text-[var(--text-muted)] leading-snug mt-1.5">
                      {opt.subtitle}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="lg:col-span-5 flex items-center justify-center">
            <div
              className="w-full max-w-md rounded-2xl p-5 shadow-md relative overflow-hidden"
              style={{ background: 'var(--surface-inset)' }}
            >
              <div className="relative">
                <svg
                  viewBox="0 0 320 216"
                  className="w-full h-auto"
                  aria-label="Multi-pick group overview graphic"
                >
                  <defs>
                    <linearGradient id="accumRingGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                      <stop offset="0%" stopColor="var(--accent-bright)" />
                      <stop offset="100%" stopColor="var(--accent)" />
                    </linearGradient>
                  </defs>

                  <ellipse
                    cx="160"
                    cy="108"
                    rx="114"
                    ry="76"
                    fill="none"
                    stroke="var(--accent)"
                    strokeOpacity="0.20"
                    strokeWidth="1.5"
                    strokeDasharray="5 7"
                  />

                  {legNodes.map((node, i) => {
                    const ctrlX = (160 + node.x) / 2 + (i % 2 === 0 ? 12 : -12);
                    const ctrlY = (108 + node.y) / 2 - 10;
                    const path = `M 160,108 Q ${ctrlX},${ctrlY} ${node.x.toFixed(1)},${node.y.toFixed(1)}`;
                    return (
                      <g key={i}>
                        <path
                          d={path}
                          fill="none"
                          stroke="var(--accent)"
                          strokeOpacity="0.25"
                          strokeWidth="1.5"
                        />
                        <path
                          d={path}
                          fill="none"
                          stroke="var(--accent-bright)"
                          strokeWidth="2"
                          strokeLinecap="round"
                          className="pitch-anim-dash"
                        />
                        <circle cx={node.x} cy={node.y} r="10" fill="var(--card-bg)" />
                        <text
                          x={node.x}
                          y={node.y + 3}
                          textAnchor="middle"
                          fill="var(--accent)"
                          fontSize="7"
                          fontWeight="800"
                          fontFamily="JetBrains Mono, monospace"
                        >
                          {node.label}
                        </text>
                      </g>
                    );
                  })}

                  <circle
                    cx="160"
                    cy="108"
                    r="50"
                    fill="var(--card-bg)"
                    stroke="var(--ring-track)"
                    strokeWidth="6"
                  />
                  {showcaseCombo && (
                    <circle
                      cx="160"
                      cy="108"
                      r="50"
                      fill="none"
                      stroke="url(#accumRingGrad)"
                      strokeWidth="6"
                      strokeLinecap="round"
                      strokeDasharray={ringCircumference}
                      strokeDashoffset={ringOffset}
                      transform="rotate(-90 160 108)"
                      style={{ transition: 'stroke-dashoffset 600ms cubic-bezier(0.22, 1, 0.36, 1)' }}
                    />
                  )}

                  <text
                    x="160"
                    y="104"
                    textAnchor="middle"
                    fill="var(--text-primary)"
                    fontSize={showcaseCombo ? '20' : '15'}
                    fontWeight="800"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {showcaseCombo ? showcaseCombo.combinedOdds.toFixed(2) : activeMeta.name}
                  </text>
                  <text
                    x="160"
                    y="122"
                    textAnchor="middle"
                    fill={showcaseCombo ? 'var(--accent)' : 'var(--text-muted)'}
                    fontSize="9"
                    fontWeight="700"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {showcaseCombo
                      ? `${showcaseCombo.selectionCount} PICKS, ${jointProbPct}%`
                      : 'NO ACTIVE GROUP'}
                  </text>
                </svg>
              </div>
            </div>
          </div>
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
            className="w-11 h-11 rounded-2xl mx-auto flex items-center justify-center"
            style={{ background: 'var(--accent-soft)' }}
          >
            <CouponTicketIcon className="w-5 h-5 text-[var(--accent)]" />
          </div>
          <h2 className="font-display font-bold text-lg text-[var(--text-primary)]">
            No {activeMeta.name.toLowerCase()} group posted today
          </h2>
          <p className="text-sm text-[var(--text-muted)] max-w-md mx-auto">
            Try another group above or check back once the next matchday slate is published.
          </p>
        </div>
      )}

      {!loading && matchingCombinations.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {matchingCombinations.map((combo, slipIdx) => {
            const serial = String(slipIdx + 1).padStart(2, '0');
            const jointPct = Math.round(combo.jointProbability * 1000) / 10;
            const tierLabel = getTierName(combo.targetGroup, 'STANDARD');
            return (
              <article
                key={combo.id}
                className="pitch-glass-card pitch-animate-up rounded-3xl overflow-hidden flex flex-col justify-between"
              >
                <div
                  className="p-5 pb-4"
                  style={{ background: 'var(--surface-inset)' }}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono-num text-[11px] font-extrabold tracking-widest uppercase text-[var(--accent)]">
                          {tierLabel} #{serial}
                        </span>
                        <span
                          className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md ${riskBadgeStyle(
                            combo.riskRating
                          )}`}
                        >
                          {combo.riskRating} RISK
                        </span>
                      </div>
                      <div className="font-mono-num text-3xl font-extrabold text-[var(--text-primary)]">
                        {combo.combinedOdds.toFixed(2)}{' '}
                        <span className="text-sm font-semibold text-[var(--text-muted)]">
                          Combined
                        </span>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <div className="text-[11px] font-semibold text-[var(--text-muted)]">
                        Joint Index
                      </div>
                      <div className="font-mono-num text-lg font-extrabold text-[var(--accent)]">
                        {jointPct.toFixed(1)}%
                      </div>
                      <div className="text-[10px] font-mono-num text-[var(--text-muted)]">
                        {combo.selectionCount} Picks
                      </div>
                    </div>
                  </div>
                </div>

                <div className="p-5 space-y-2.5 flex-1">
                  {combo.selections.map((sel, idx) => {
                    const pred = predictionById.get(sel.predictionId);
                    const fix = fixtureById.get(sel.fixtureId);
                    const homeCrest = pred?.homeCrestUrl ?? fix?.homeCrestUrl ?? null;
                    const awayCrest = pred?.awayCrestUrl ?? fix?.awayCrestUrl ?? null;
                    const [homeName, awayName] = sel.matchLabel.split(/\s+vs\s+/i);

                    return (
                      <div
                        key={`${combo.id}_${idx}`}
                        className="rounded-xl px-3.5 py-3 flex items-center justify-between gap-3"
                        style={{ background: 'var(--surface-subtle)' }}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="flex items-center -space-x-2 shrink-0">
                            <TeamCrestBadge
                              teamName={homeName || sel.matchLabel}
                              crestUrl={homeCrest}
                              size="sm"
                            />
                            {awayName && (
                              <TeamCrestBadge
                                teamName={awayName}
                                crestUrl={awayCrest}
                                size="sm"
                              />
                            )}
                          </div>

                          <div className="min-w-0">
                            <div className="text-xs sm:text-[13px] font-display font-bold text-[var(--text-primary)] truncate">
                              {sel.matchLabel}
                            </div>
                            <div className="text-[11px] text-[var(--text-muted)] truncate font-mono-num mt-0.5">
                              {sel.competition} · {formatLocalTime(sel.kickoffIso)}
                            </div>
                          </div>
                        </div>

                        <div className="text-right shrink-0 pl-2">
                          <div className="text-[11px] font-bold text-[var(--accent)]">
                            {sel.market === 'OVER_2_5' ? 'Over 2.5' : 'BTTS Yes'}
                          </div>
                          <div className="font-mono-num text-xs font-extrabold text-[var(--text-primary)]">
                            @ {sel.decimalOdds.toFixed(2)}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
