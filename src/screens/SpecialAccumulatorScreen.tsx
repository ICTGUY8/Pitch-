import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { MatchPrediction, OddsCombination, PublicDashboardPayload } from '../types/pitch';
import {
  formatLocalTime,
  formatMatchMarketLabel,
  formatUtc3Date,
  formatUtc3DateReadable,
} from '../utils/formatting';
import {
  isAllowedKickoffTimeUtc3,
  resolveActiveSlateDateUtc3,
} from '../engine/dailyWindowAndCardRules';
import { SPECIAL_PICK_TIERS, getTierName } from '../utils/tierLabels';
import { isHighlyRecommendedPick, isSpecialsQualifiedPick } from '../engine/oddsCombinationEngine';
import { MatchCard, MatchCardSkeleton } from '../components/MatchCard';
import { HighlyRecommendedTagIcon, SpecialPickIcon } from '../components/PitchIcons';
import { TeamCrestBadge } from '../components/TeamCrestBadge';

interface SpecialAccumulatorScreenProps {
  data: PublicDashboardPayload | null;
  loading: boolean;
  onSelectPrediction: (pred: MatchPrediction) => void;
}

function riskBadgeClass(rating: OddsCombination['riskRating']): string {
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

export const SpecialAccumulatorScreen: React.FC<SpecialAccumulatorScreenProps> = ({
  data,
  loading,
  onSelectPrediction,
}) => {
  const [selectedTier, setSelectedTier] = useState<string>('2');
  const userPickedTierRef = useRef(false);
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

  const priorityPicks = useMemo(() => {
    if (!data) return [];
    const minKickoffMs = nowMs - 3 * 3_600_000;
    return data.predictions
      .filter((p) => {
        if (!isSpecialsQualifiedPick(p)) return false;
        if (!isAllowedKickoffTimeUtc3(p.kickoffIso, activeSlateUtc3)) return false;
        const koMs = Date.parse(p.kickoffIso);
        if (Number.isFinite(koMs) && koMs < minKickoffMs) return false;
        return true;
      })
      .sort((a, b) => {
        return b.edgeValue - a.edgeValue || (b.fairEdgeValue ?? 0) - (a.fairEdgeValue ?? 0);
      });
  }, [data, activeSlateUtc3, nowMs]);

  const highlyRecommendedPicks = useMemo(
    () => priorityPicks.filter(isHighlyRecommendedPick),
    [priorityPicks]
  );
  const elitePicks = useMemo(
    () => priorityPicks.filter((p) => !isHighlyRecommendedPick(p) && (p.criticPasses ?? 0) >= 8),
    [priorityPicks]
  );
  const valuePicks = useMemo(
    () => priorityPicks.filter((p) => !isHighlyRecommendedPick(p) && (p.criticPasses ?? 0) === 7),
    [priorityPicks]
  );

  const predictionById = useMemo(() => {
    const map = new Map<string, MatchPrediction>();
    for (const p of data?.predictions ?? []) map.set(p.id, p);
    return map;
  }, [data]);

  const fixtureById = useMemo(() => {
    const map = new Map<string, { homeCrestUrl?: string | null; awayCrestUrl?: string | null }>();
    for (const f of data?.fixtures ?? []) {
      map.set(f.id, { homeCrestUrl: f.homeCrestUrl, awayCrestUrl: f.awayCrestUrl });
    }
    return map;
  }, [data]);

  // Strictly consume server-generated special combinations (zero client-side engine or odds bounds)
  const specialSlips = useMemo<OddsCombination[]>(() => {
    if (!data) return [];
    const minKickoffMs = nowMs - 3 * 3_600_000;
    return data.combinations.filter((c) => {
      if (c.combinationKind !== 'SPECIAL' || c.settlementStatus !== 'PENDING') return false;
      return c.selections.every((s) => {
        if (!isAllowedKickoffTimeUtc3(s.kickoffIso, activeSlateUtc3)) return false;
        const koMs = Date.parse(s.kickoffIso);
        return !Number.isFinite(koMs) || koMs >= minKickoffMs;
      });
    });
  }, [data, activeSlateUtc3, nowMs]);

  const countByTier = useMemo(() => {
    const counts: Record<string, number> = { '2': 0, '3': 0, '5': 0, '10': 0 };
    for (const slip of specialSlips) {
      const key = String(slip.targetGroup);
      if (key in counts) counts[key]++;
    }
    return counts;
  }, [specialSlips]);

  useEffect(() => {
    if (userPickedTierRef.current) return;
    if ((countByTier[selectedTier] ?? 0) > 0) return;
    const firstActive = SPECIAL_PICK_TIERS.find((t) => (countByTier[t.id] ?? 0) > 0);
    if (firstActive) {
      setSelectedTier(firstActive.id);
    }
  }, [countByTier, selectedTier]);

  const activeSlips = useMemo(
    () => specialSlips.filter((c) => String(c.targetGroup) === selectedTier),
    [specialSlips, selectedTier]
  );

  const showcase = activeSlips[0] ?? null;
  const activeMeta =
    SPECIAL_PICK_TIERS.find((t) => t.id === selectedTier) ?? SPECIAL_PICK_TIERS[0];
  const ringPct = showcase
    ? Math.min(92, Math.max(8, showcase.jointProbability * 100))
    : 0;
  const ringCirc = 2 * Math.PI * 50;
  const ringOffset = showcase ? ringCirc * (1 - ringPct / 100) : ringCirc;

  const orbitalNodes = useMemo(() => {
    if (!showcase) return [];
    const count = Math.min(6, showcase.selections.length);
    return showcase.selections.slice(0, count).map((sel, idx) => {
      const angle = (idx / count) * Math.PI * 2 - Math.PI / 2;
      return {
        x: 160 + Math.cos(angle) * 112,
        y: 108 + Math.sin(angle) * 74,
        label: sel.decimalOdds.toFixed(2),
      };
    });
  }, [showcase]);

  return (
    <div className="space-y-6">
      <section className="pitch-hero-surface rounded-3xl p-5 sm:p-7 overflow-hidden relative">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          <div className="lg:col-span-7 space-y-5">
            <div className="space-y-2.5">
              <div className="font-mono-num text-4xl sm:text-5xl font-extrabold text-[var(--accent)] leading-none tracking-tight">
                {loading ? '' : priorityPicks.length}
              </div>

              <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--accent)] pt-1">
                <SpecialPickIcon className="w-4 h-4 shrink-0" />
                <span>{formatUtc3DateReadable(activeSlateUtc3)} · Standout Selections</span>
              </div>

              <h1 className="font-display font-extrabold text-3xl sm:text-4xl tracking-tight text-[var(--text-primary)] leading-[1.08]">
                Special Selections
              </h1>

              <p className="text-sm sm:text-[15px] text-[var(--text-secondary)] max-w-xl leading-relaxed">
                Reserved for data-backed, positive-value selections clearing at least 7/10 critic
                checks—grouped into Highly Recommended multi-signal consensus, Elite (8–10/10),
                and Solid Value (7/10).
              </p>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {SPECIAL_PICK_TIERS.map((tier) => {
                const active = selectedTier === tier.id;
                return (
                  <button
                    key={tier.id}
                    type="button"
                    onClick={() => {
                      userPickedTierRef.current = true;
                      setSelectedTier(tier.id);
                    }}
                    className={`pitch-ios-bubble p-4 min-h-[44px] text-left cursor-pointer overflow-hidden ${
                      active ? 'pitch-ios-bubble-active -translate-y-1' : 'opacity-90 hover:opacity-100'
                    }`}
                    style={{
                      background: active
                        ? 'linear-gradient(155deg, rgba(var(--accent-rgb), 0.30) 0%, rgba(var(--accent-rgb), 0.14) 100%)'
                        : 'var(--surface-subtle)',
                    }}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-display text-base font-extrabold text-[var(--accent)]">
                        {tier.name}
                      </span>
                      <span className="text-[11px] font-mono-num font-bold text-[var(--text-muted)]">
                        {loading ? '' : countByTier[tier.id] ?? 0}
                      </span>
                    </div>
                    <div className="text-[10.5px] text-[var(--text-muted)] leading-snug mt-1.5">
                      {tier.subtitle}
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
                  aria-label="Special selections overview graphic"
                >
                  <defs>
                    <linearGradient id="specialRingGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                      <stop offset="0%" stopColor="var(--accent-bright)" />
                      <stop offset="100%" stopColor="var(--accent)" />
                    </linearGradient>
                  </defs>
                  <ellipse
                    cx="160"
                    cy="108"
                    rx="112"
                    ry="74"
                    fill="none"
                    stroke="var(--accent)"
                    strokeOpacity="0.20"
                    strokeWidth="1.5"
                    strokeDasharray="6 7"
                  />
                  {orbitalNodes.map((node, idx) => {
                    const path = `M 160,108 L ${node.x.toFixed(1)},${node.y.toFixed(1)}`;
                    return (
                      <g key={idx}>
                        <path
                          d={path}
                          fill="none"
                          stroke="var(--accent-bright)"
                          strokeWidth="1.8"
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
                  {showcase && (
                    <circle
                      cx="160"
                      cy="108"
                      r="50"
                      fill="none"
                      stroke="url(#specialRingGrad)"
                      strokeWidth="6"
                      strokeLinecap="round"
                      strokeDasharray={ringCirc}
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
                    fontSize={showcase ? '20' : '15'}
                    fontWeight="800"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {showcase ? showcase.combinedOdds.toFixed(2) : activeMeta.name}
                  </text>
                  <text
                    x="160"
                    y="122"
                    textAnchor="middle"
                    fill={showcase ? 'var(--accent)' : 'var(--text-muted)'}
                    fontSize="9"
                    fontWeight="700"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {showcase ? `${showcase.selectionCount} STANDOUT PICKS` : 'NO ACTIVE GROUP'}
                  </text>
                </svg>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="space-y-4">
        <div className="flex items-center justify-between px-1">
          <h2 className="font-display font-bold text-lg text-[var(--text-primary)] flex items-center gap-2.5">
            <span className="w-1.5 h-5 rounded-full" style={{ background: 'var(--accent)' }} />
            {activeMeta.name} Groups
          </h2>
          <span className="font-mono-num text-xs font-semibold text-[var(--text-muted)]">
            {activeSlips.length} {activeSlips.length === 1 ? 'group' : 'groups'}
          </span>
        </div>

        {loading && (
          <div className="grid grid-cols-1 lg:grid-cols-2 2xl:grid-cols-3 gap-4 2xl:gap-5">
            {Array.from({ length: 2 }).map((_, i) => (
              <div key={i} className="pitch-glass-card rounded-3xl p-5 h-44 pitch-skeleton" />
            ))}
          </div>
        )}

        {!loading && activeSlips.length === 0 && (
          <div className="pitch-glass-card rounded-3xl p-8 text-center space-y-2">
            <div
              className="w-11 h-11 rounded-2xl mx-auto flex items-center justify-center"
              style={{ background: 'var(--accent-soft)' }}
            >
              <SpecialPickIcon className="w-5 h-5 text-[var(--accent)]" />
            </div>
            <h3 className="font-display font-bold text-base text-[var(--text-primary)]">
              No {activeMeta.name.toLowerCase()} slip qualified (7+/10) yet
            </h3>
            <p className="text-sm text-[var(--text-muted)] max-w-md mx-auto">
              Multi-leg Specials only form when two or more live-priced positive-value fixtures
              backed by real stats clear at least 7/10 critic checks.
            </p>
          </div>
        )}

        {!loading && activeSlips.length > 0 && (
          <div className="grid grid-cols-1 lg:grid-cols-2 2xl:grid-cols-3 gap-5">
            {activeSlips.map((combo, slipIdx) => {
              const jointPct = Math.round(combo.jointProbability * 1000) / 10;
              const tierLabel = getTierName(combo.targetGroup);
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
                            {tierLabel} #{String(slipIdx + 1).padStart(2, '0')}
                          </span>
                          <span
                            className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md ${riskBadgeClass(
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
                              {formatMatchMarketLabel(sel.market, true)}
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
      </section>

      <section className="space-y-6">
        <div className="flex items-center justify-between px-1">
          <h2 className="font-display font-bold text-lg text-[var(--text-primary)] flex items-center gap-2.5">
            <span className="w-1.5 h-5 rounded-full" style={{ background: 'var(--accent)' }} />
            Standout Single Picks & Recommended Value
          </h2>
          <span className="font-mono-num text-xs font-semibold text-[var(--text-muted)]">
            {priorityPicks.length} featured
          </span>
        </div>

        {loading && (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 2xl:gap-5">
            {Array.from({ length: 4 }).map((_, i) => (
              <MatchCardSkeleton key={i} />
            ))}
          </div>
        )}

        {!loading && priorityPicks.length === 0 && (
          <div className="pitch-glass-card rounded-3xl p-8 text-center text-sm text-[var(--text-muted)]">
            No single fixture has passed the 7+/10 critic checks with verified positive value yet.
          </div>
        )}

        {!loading && priorityPicks.length > 0 && (
          <div className="space-y-8">
            {/* 1. Highly Recommended Sector (Multi-signal: Real Data + Judges + Critics + Voters) */}
            {highlyRecommendedPicks.length > 0 && (
              <div className="space-y-3" data-testid="special-sector-highly-recommended">
                <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                  <div className="flex items-center gap-2">
                    <span className="p-1.5 rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-300">
                      <HighlyRecommendedTagIcon className="w-4 h-4 shrink-0" />
                    </span>
                    <div>
                      <h3 className="font-display font-bold text-base text-[var(--text-primary)]">
                        Highly Recommended
                      </h3>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        Backed by fetched real data, strong judges, critics, and sub-agent voter agreement
                      </p>
                    </div>
                  </div>
                  <span className="text-[11px] font-mono-num font-bold px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-300">
                    {highlyRecommendedPicks.length}
                  </span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 2xl:gap-5">
                  {highlyRecommendedPicks.map((pred) => {
                    const predUtc3Date = pred.matchDateUtc3 || formatUtc3Date(pred.kickoffIso);
                    const vSummary = pred.voterSummary;
                    return (
                      <div key={pred.id} className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2 px-2 text-[10px] font-mono-num font-bold uppercase tracking-wider text-amber-600 dark:text-amber-300">
                          <span>
                            {predUtc3Date === activeSlateUtc3
                              ? 'Today'
                              : formatUtc3DateReadable(predUtc3Date || activeSlateUtc3)}
                          </span>
                          <span className="inline-flex items-center gap-1.5">
                            <HighlyRecommendedTagIcon className="w-3 h-3 shrink-0" />
                            <span>
                              {pred.criticPasses}/10
                              {vSummary && vSummary.totalVotes > 0
                                ? ` · Voters ${vSummary.approvals}/${vSummary.totalVotes}`
                                : ' · Data & Judge Backed'}
                            </span>
                          </span>
                        </div>
                        <MatchCard prediction={pred} onSelect={onSelectPrediction} />
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* 2. Elite Consensus Group (8/10, 9/10 & 10/10) */}
            {elitePicks.length > 0 && (
              <div className="space-y-3" data-testid="special-sector-elite">
                <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                  <div className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-[var(--accent)] shrink-0" />
                    <div>
                      <h3 className="font-display font-bold text-base text-[var(--text-primary)]">
                        Elite Consensus (8/10 – 10/10)
                      </h3>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        Fixtures clearing 8 to 10 independent critic checks with verified +EV
                      </p>
                    </div>
                  </div>
                  <span className="text-[11px] font-mono-num font-bold px-2.5 py-0.5 rounded-full bg-blue-500/15 text-blue-600 dark:text-blue-300">
                    {elitePicks.length}
                  </span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 2xl:gap-5">
                  {elitePicks.map((pred) => {
                    const predUtc3Date = pred.matchDateUtc3 || formatUtc3Date(pred.kickoffIso);
                    return (
                      <div key={pred.id} className="space-y-1.5">
                        <div className="flex items-center justify-between px-2 text-[10px] font-mono-num font-bold uppercase tracking-wider text-[var(--accent)]">
                          <span>
                            {predUtc3Date === activeSlateUtc3
                              ? 'Today'
                              : formatUtc3DateReadable(predUtc3Date || activeSlateUtc3)}
                          </span>
                          <span>{pred.criticPasses}/10 Elite Consensus</span>
                        </div>
                        <MatchCard prediction={pred} onSelect={onSelectPrediction} />
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* 3. Standard Value Group (7/10 only — separated from 8–10/10; below 7/10 excluded) */}
            {valuePicks.length > 0 && (
              <div className="space-y-3" data-testid="special-sector-standard-7">
                <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                  <div className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-slate-400 shrink-0" />
                    <div>
                      <h3 className="font-display font-bold text-base text-[var(--text-primary)]">
                        Qualified Value Picks (7/10)
                      </h3>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        Separated 7/10 value qualifiers clearing the Specials minimum floor
                      </p>
                    </div>
                  </div>
                  <span className="text-[11px] font-mono-num font-bold px-2.5 py-0.5 rounded-full bg-slate-500/15 text-slate-600 dark:text-slate-300">
                    {valuePicks.length}
                  </span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 2xl:gap-5">
                  {valuePicks.map((pred) => {
                    const predUtc3Date = pred.matchDateUtc3 || formatUtc3Date(pred.kickoffIso);
                    return (
                      <div key={pred.id} className="space-y-1.5">
                        <div className="flex items-center justify-between px-2 text-[10px] font-mono-num font-bold uppercase tracking-wider text-[var(--text-muted)]">
                          <span>
                            {predUtc3Date === activeSlateUtc3
                              ? 'Today'
                              : formatUtc3DateReadable(predUtc3Date || activeSlateUtc3)}
                          </span>
                          <span>7/10 Value Qualifier</span>
                        </div>
                        <MatchCard prediction={pred} onSelect={onSelectPrediction} />
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
};
