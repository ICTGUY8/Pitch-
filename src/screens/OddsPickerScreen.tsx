import React, { useMemo, useState } from 'react';
import type { MatchPrediction, OddsCombination, PublicDashboardPayload } from '../types/pitch';
import {
  formatLocalDate,
  formatLocalDateReadable,
  formatLocalTime,
  getLocalDateKey,
} from '../utils/formatting';
import { generateCombinations } from '../engine/oddsCombinationEngine';
import { CouponTicketIcon } from '../components/PitchIcons';
import { TeamCrestBadge } from '../components/TeamCrestBadge';

interface OddsPickerScreenProps {
  data: PublicDashboardPayload | null;
  loading: boolean;
}

const TARGET_OPTIONS: Array<{
  id: '3' | '5' | '10' | '20';
  title: string;
  tag: string;
  subtitle: string;
  defaultLegs: number;
}> = [
  { id: '3', title: '3x', tag: 'Compact', subtitle: '2–3 tight legs · Core value', defaultLegs: 3 },
  { id: '5', title: '5x', tag: 'Balanced', subtitle: '3–4 legs · Mid multiplier', defaultLegs: 4 },
  { id: '10', title: '10x', tag: 'Multi-League', subtitle: '4–5 legs · Broad spread', defaultLegs: 5 },
  { id: '20', title: '20x', tag: 'Extended', subtitle: '5–7 legs · Full card', defaultLegs: 6 },
];

function riskBadgeStyle(rating: OddsCombination['riskRating']): string {
  switch (rating) {
    case 'LOW':
      return 'bg-blue-500/15 text-blue-600 dark:text-blue-300 border-blue-500/30';
    case 'MEDIUM':
      return 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30';
    case 'HIGH':
      return 'bg-violet-500/15 text-violet-600 dark:text-violet-300 border-violet-500/30';
    default:
      return 'bg-rose-500/15 text-rose-600 dark:text-rose-300 border-rose-500/30';
  }
}

export const OddsPickerScreen: React.FC<OddsPickerScreenProps> = ({ data, loading }) => {
  const [selectedTarget, setSelectedTarget] = useState<'3' | '5' | '10' | '20'>('3');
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

  const localCombinations = useMemo<OddsCombination[]>(() => {
    if (!data) return [];
    const minKickoffMs = Date.now() - 3 * 3_600_000;

    const serverLocalSlips = data.combinations.filter((combo) => {
      if (combo.settlementStatus !== 'PENDING' || combo.selections.length === 0) return false;
      return combo.selections.every((sel) => {
        const localDay = formatLocalDate(sel.kickoffIso);
        const koMs = Date.parse(sel.kickoffIso);
        const matchesDay = localDay ? localDay === todayLocalStr : true;
        const stillActive = Number.isFinite(koMs) ? koMs >= minKickoffMs : true;
        return matchesDay && stillActive;
      });
    });

    if (serverLocalSlips.length > 0) return serverLocalSlips;

    const todayVerifiedPending = data.predictions.filter((p) => {
      if (p.verificationStatus !== 'VERIFIED' || p.settlementStatus !== 'PENDING') return false;
      const localDay = formatLocalDate(p.kickoffIso);
      const koMs = Date.parse(p.kickoffIso);
      return localDay === todayLocalStr && (!Number.isFinite(koMs) || koMs >= minKickoffMs);
    });

    if (todayVerifiedPending.length < 2) return [];
    return generateCombinations(todayVerifiedPending);
  }, [data, todayLocalStr]);

  const countByTier = useMemo(() => {
    const counts: Record<'3' | '5' | '10' | '20', number> = {
      '3': 0,
      '5': 0,
      '10': 0,
      '20': 0,
    };
    for (const c of localCombinations) {
      if (
        c.targetGroup === '3' ||
        c.targetGroup === '5' ||
        c.targetGroup === '10' ||
        c.targetGroup === '20'
      ) {
        counts[c.targetGroup]++;
      }
    }
    return counts;
  }, [localCombinations]);

  const matchingCombinations = useMemo<OddsCombination[]>(() => {
    const targetNum = Number(selectedTarget);
    const exact = localCombinations.filter((c) => c.targetGroup === selectedTarget);
    if (exact.length > 0) return exact;

    return localCombinations
      .filter((c) => Math.abs(c.combinedOdds - targetNum) <= targetNum * 0.45)
      .sort((a, b) => Math.abs(a.combinedOdds - targetNum) - Math.abs(b.combinedOdds - targetNum));
  }, [localCombinations, selectedTarget]);

  const showcaseCombo = matchingCombinations[0] ?? localCombinations[0] ?? null;
  const activeMeta =
    TARGET_OPTIONS.find((t) => t.id === selectedTarget) ?? TARGET_OPTIONS[0];
  const visualLegs = showcaseCombo?.selectionCount ?? activeMeta.defaultLegs;
  const jointProbPct = showcaseCombo
    ? Math.round(showcaseCombo.jointProbability * 1000) / 10
    : Math.max(8, Math.round(100 / Number(selectedTarget)));
  const ringCircumference = 2 * Math.PI * 50;
  const ringOffset = ringCircumference * (1 - Math.min(92, Math.max(12, jointProbPct)) / 100);

  // Orbital trajectory node coordinates around SVG center
  const legNodes = useMemo(() => {
    const count = Math.min(7, Math.max(2, visualLegs));
    return Array.from({ length: count }).map((_, idx) => {
      const angle = (idx / count) * Math.PI * 2 - Math.PI / 2;
      const rx = 114;
      const ry = 76;
      return {
        x: 160 + Math.cos(angle) * rx,
        y: 108 + Math.sin(angle) * ry,
        label: showcaseCombo?.selections[idx]?.decimalOdds.toFixed(2) || (1.52 + idx * 0.08).toFixed(2),
      };
    });
  }, [visualLegs, showcaseCombo]);

  return (
    <div className="space-y-6">
      {/* Borderless Accumulator Desk Hero Section with Motion Graphics & iOS Glass Blur Bubbles */}
      <section className="pitch-hero-surface pitch-tactical-grid rounded-3xl p-5 sm:p-7 overflow-hidden relative">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          {/* Left Lead & Translucent iOS Squircle Glass Blur Multiplier Bubbles */}
          <div className="lg:col-span-7 space-y-5">
            <div className="space-y-2.5">
              <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--accent)]">
                <CouponTicketIcon className="w-4 h-4 shrink-0" />
                <span>
                  {formatLocalDateReadable(todayLocalStr)} · Structured Accumulator Slips
                </span>
              </div>

              <h1 className="font-display font-extrabold text-3xl sm:text-4xl tracking-tight text-[var(--text-primary)] leading-[1.08]">
                Accumulator Ticket Desk
              </h1>

              <p className="text-sm sm:text-[15px] text-[var(--text-secondary)] max-w-xl leading-relaxed">
                Multi-leg goal vouchers built exclusively from today&apos;s verified 1.44–2.20
                single-market picks. Strictly one market leg per fixture to minimize cross-market
                correlation.
              </p>
            </div>

            {/* Translucent iOS Squircle Glass Blur Bubbles (Borderless with specular sheen) */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {TARGET_OPTIONS.map((opt) => {
                const active = selectedTarget === opt.id;
                const tierCount = countByTier[opt.id];
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setSelectedTarget(opt.id)}
                    className={`pitch-ios-bubble p-4 min-h-[44px] text-left cursor-pointer overflow-hidden ${
                      active ? 'pitch-ios-bubble-active -translate-y-1' : 'opacity-90 hover:opacity-100'
                    }`}
                    style={{
                      background: active
                        ? 'linear-gradient(155deg, rgba(var(--accent-rgb), 0.28) 0%, rgba(var(--accent-rgb), 0.12) 100%)'
                        : 'var(--surface-subtle)',
                    }}
                  >
                    {/* Top specular liquid glass highlight */}
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-3 top-0 h-px rounded-full"
                      style={{
                        background:
                          'linear-gradient(90deg, transparent 0%, rgba(255,255,255,0.65) 50%, transparent 100%)',
                      }}
                    />

                    <div className="flex items-center justify-between gap-1">
                      <span className="font-mono-num text-xl font-extrabold text-[var(--accent)]">
                        {opt.title}
                      </span>
                      <span
                        className="px-2 py-0.5 rounded-full text-[10px] font-mono-num font-bold text-[var(--text-primary)] backdrop-blur-md"
                        style={{
                          background: active
                            ? 'rgba(var(--accent-rgb), 0.24)'
                            : 'var(--card-bg)',
                        }}
                      >
                        {loading ? '·' : `${tierCount}`}
                      </span>
                    </div>
                    <div className="text-[11px] font-bold text-[var(--text-primary)] mt-1.5">
                      {opt.tag}
                    </div>
                    <div className="text-[10px] text-[var(--text-muted)] leading-snug mt-0.5">
                      {opt.subtitle}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right Code-Driven Accumulator Trajectory & Multiplier Motion Stage (Borderless) */}
          <div className="lg:col-span-5 flex items-center justify-center">
            <div
              className="w-full max-w-md rounded-3xl p-5 shadow-lg relative overflow-hidden"
              style={{ background: 'var(--surface-inset)' }}
            >
              {/* Soft Ambient Radial Glow */}
              <div
                aria-hidden="true"
                className="absolute inset-0 pointer-events-none opacity-45"
                style={{
                  background:
                    'radial-gradient(circle at 50% 48%, rgba(var(--accent-rgb), 0.24) 0%, transparent 68%)',
                }}
              />

              {/* Animated SVG Leg Network & Multiplier Core */}
              <div className="relative pitch-anim-float">
                <svg
                  viewBox="0 0 320 216"
                  className="w-full h-auto"
                  aria-label="Animated multi-leg accumulator constellation graphic"
                >
                  <defs>
                    <linearGradient id="accumRingGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                      <stop offset="0%" stopColor="var(--accent-bright)" />
                      <stop offset="100%" stopColor="var(--accent)" />
                    </linearGradient>
                  </defs>

                  {/* Rotating outer orbital stadium ellipse */}
                  <ellipse
                    cx="160"
                    cy="108"
                    rx="114"
                    ry="76"
                    fill="none"
                    stroke="var(--accent)"
                    strokeOpacity="0.22"
                    strokeWidth="1.5"
                    strokeDasharray="5 7"
                  />

                  {/* Animated connecting leg trajectories from center hub to each leg node */}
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
                        {/* Leg Node Pulse Beacon */}
                        <circle
                          cx={node.x}
                          cy={node.y}
                          r="13"
                          fill="var(--accent)"
                          fillOpacity="0.16"
                          className="pitch-anim-beacon"
                        />
                        <circle
                          cx={node.x}
                          cy={node.y}
                          r="7.5"
                          fill="var(--card-bg)"
                        />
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

                  {/* Rotating outer dial ring around center multiplier */}
                  <circle
                    cx="160"
                    cy="108"
                    r="58"
                    fill="none"
                    stroke="var(--accent)"
                    strokeOpacity="0.25"
                    strokeWidth="1.5"
                    strokeDasharray="4 6"
                    className="pitch-anim-orbit"
                  />

                  {/* Center Joint Calibration Ring */}
                  <circle
                    cx="160"
                    cy="108"
                    r="50"
                    fill="var(--card-bg)"
                    stroke="var(--ring-track)"
                    strokeWidth="6"
                  />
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

                  <text
                    x="160"
                    y="104"
                    textAnchor="middle"
                    fill="var(--text-primary)"
                    fontSize="21"
                    fontWeight="800"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {showcaseCombo
                      ? `${showcaseCombo.combinedOdds.toFixed(2)}x`
                      : `${selectedTarget}.0x`}
                  </text>
                  <text
                    x="160"
                    y="122"
                    textAnchor="middle"
                    fill="var(--accent)"
                    fontSize="9.5"
                    fontWeight="700"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {visualLegs} LEGS · {jointProbPct}%
                  </text>
                </svg>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Loading Skeletons */}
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

      {/* Clean Empty State */}
      {!loading && matchingCombinations.length === 0 && (
        <div className="pitch-glass-card rounded-3xl p-10 text-center space-y-2.5">
          <div
            className="w-11 h-11 rounded-2xl mx-auto flex items-center justify-center border border-[var(--accent-border)]"
            style={{ background: 'var(--accent-soft)' }}
          >
            <CouponTicketIcon className="w-5 h-5 text-[var(--accent)]" />
          </div>
          <h2 className="font-display font-bold text-lg text-[var(--text-primary)]">
            No {selectedTarget}x ticket available on today&apos;s local slate
          </h2>
          <p className="text-sm text-[var(--text-muted)] max-w-md mx-auto">
            Assembling a {selectedTarget}x voucher requires multiple verified 1.44–2.20 legs on the
            same local matchday slate. Select another multiplier tier or revisit after the next
            fixture update.
          </p>
        </div>
      )}

      {/* Clean Buttonless Editorial Voucher Tickets */}
      {!loading && matchingCombinations.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {matchingCombinations.map((combo, slipIdx) => {
            const serial = String(slipIdx + 1).padStart(2, '0');
            const jointPct = Math.round(combo.jointProbability * 1000) / 10;
            return (
              <article
                key={combo.id}
                className="pitch-glass-card pitch-animate-up rounded-3xl overflow-hidden flex flex-col justify-between"
              >
                {/* Recessed Top Voucher Stub */}
                <div
                  className="p-5 pb-4 border-b border-[var(--border-subtle)]"
                  style={{ background: 'var(--surface-inset)' }}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono-num text-[11px] font-extrabold tracking-widest uppercase text-[var(--accent)]">
                          SLIP #{serial} · {combo.targetGroup}X TIER
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-md border text-[10px] font-bold uppercase tracking-wider ${riskBadgeStyle(
                            combo.riskRating
                          )}`}
                        >
                          {combo.riskRating} RISK
                        </span>
                      </div>
                      <div className="font-mono-num text-3xl font-extrabold text-[var(--text-primary)]">
                        {combo.combinedOdds.toFixed(2)}x{' '}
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
                        {combo.selectionCount} Legs
                      </div>
                    </div>
                  </div>
                </div>

                {/* Matchday Leg Stack */}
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
                        className="rounded-2xl px-3.5 py-3 border border-[var(--border-subtle)] flex items-center justify-between gap-3"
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

                {/* Clean Perforated Bottom Edge (Zero bookmaker/source text) */}
                <div className="px-5 pb-4">
                  <div className="pitch-coupon-divider pt-1" />
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
