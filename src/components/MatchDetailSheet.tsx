import React, { useEffect } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  ShieldCheck,
  TrendingUp,
  X,
} from 'lucide-react';
import type { FootballFixture, MatchPrediction } from '../types/pitch';
import { formatUtc3DateTime, sanitizePublicCopy } from '../utils/formatting';
import { TeamCrestBadge } from './TeamCrestBadge';
import { ConfidenceRing } from './ConfidenceRing';
import { ScorelineHeatmapCard } from './ScorelineHeatmapCard';

interface MatchDetailSheetProps {
  prediction: MatchPrediction | null;
  fixture?: FootballFixture;
  onClose: () => void;
}

function renderFormBadges(formStr: string | undefined) {
  if (!formStr || formStr === 'N/A') {
    return <span className="text-xs text-[var(--text-muted)]">No recent sequence</span>;
  }
  return (
    <div className="flex items-center gap-1">
      {formStr
        .slice(-5)
        .split('')
        .map((ch, idx) => {
          const upper = ch.toUpperCase();
          const style =
            upper === 'W'
              ? {
                  background: 'var(--accent-soft)',
                  borderColor: 'var(--accent-border)',
                  color: 'var(--accent)',
                }
              : upper === 'L'
                ? {
                    background: 'rgba(225, 29, 72, 0.14)',
                    borderColor: 'rgba(225, 29, 72, 0.35)',
                    color: '#e11d48',
                  }
                : {
                    background: 'var(--surface-subtle)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-muted)',
                  };
          return (
            <span
              key={idx}
              style={style}
              className="w-6 h-6 rounded-md border text-[11px] font-mono-num font-bold flex items-center justify-center"
            >
              {upper}
            </span>
          );
        })}
    </div>
  );
}

export const MatchDetailSheet: React.FC<MatchDetailSheetProps> = ({
  prediction,
  fixture,
  onClose,
}) => {
  useEffect(() => {
    if (!prediction) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [prediction, onClose]);

  if (!prediction) return null;

  const isOver = prediction.market === 'OVER_2_5';
  const supportingClaims = prediction.supportingClaims?.length
    ? prediction.supportingClaims
    : [{ claim: prediction.supportingEvidence, source: prediction.dataSource }];
  const contradictingClaims = prediction.contradictingClaims?.length
    ? prediction.contradictingClaims
    : [{ claim: prediction.contradictoryEvidence, source: 'QA Risk Check' }];

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4"
      style={{ background: 'var(--backdrop)', backdropFilter: 'blur(6px)' }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="pitch-animate-up w-full sm:max-w-2xl max-h-[90vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl border border-[var(--card-border)] shadow-2xl"
        style={{ background: 'var(--sheet-bg)' }}
      >
        {/* Mobile grab handle */}
        <div className="sm:hidden flex justify-center pt-3 pb-1">
          <div className="w-10 h-1 rounded-full bg-[var(--border-subtle)]" />
        </div>

        {/* Sticky Sheet Header */}
        <div
          className="sticky top-0 z-10 px-5 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between gap-3 backdrop-blur-md"
          style={{ background: 'var(--sheet-bg)' }}
        >
          <div className="min-w-0">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--accent)] truncate">
              {prediction.competition}
            </div>
            <div className="flex items-center gap-1.5 text-xs font-mono-num text-[var(--text-muted)] mt-0.5">
              <Clock className="w-3.5 h-3.5" />
              <span>{formatUtc3DateTime(prediction.kickoffIso)}</span>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl border border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
            aria-label="Close match details"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          {/* Matchup Hero Header */}
          <div
            className="rounded-2xl p-4 border border-[var(--border-subtle)] flex items-center justify-between gap-4"
            style={{ background: 'var(--surface-subtle)' }}
          >
            <div className="space-y-2.5 min-w-0 flex-1">
              <div className="flex items-center gap-3">
                <TeamCrestBadge teamName={prediction.homeTeam} size="md" />
                <div className="min-w-0">
                  <div className="font-display font-bold text-base text-[var(--text-primary)] truncate">
                    {prediction.homeTeam}
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)]">Home</div>
                </div>
              </div>

              <div className="flex items-center gap-3">
                <TeamCrestBadge teamName={prediction.awayTeam} size="md" />
                <div className="min-w-0">
                  <div className="font-display font-bold text-base text-[var(--text-primary)] truncate">
                    {prediction.awayTeam}
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)]">Away</div>
                </div>
              </div>
            </div>

            <div className="flex flex-col items-end gap-2 shrink-0">
              <ConfidenceRing value={prediction.confidenceScore} size={58} label="Confidence" />
              <div
                className="px-2.5 py-1 rounded-lg text-xs font-bold border"
                style={{
                  background: 'var(--accent-soft)',
                  borderColor: 'var(--accent-border)',
                  color: 'var(--accent)',
                }}
              >
                {isOver ? 'Over 2.5 Goals' : 'BTTS Yes'} ·{' '}
                {(prediction.selectedProbability * 100).toFixed(1)}%
              </div>
              <span className="font-mono-num text-xs text-[var(--text-muted)]">
                Market Odds {prediction.decimalOdds.toFixed(2)}
              </span>
            </div>
          </div>

          {/* Goal Averages & Form Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div
              className="rounded-2xl p-3.5 border border-[var(--border-subtle)] space-y-2"
              style={{ background: 'var(--surface-subtle)' }}
            >
              <div className="text-xs font-bold text-[var(--text-primary)]">
                {prediction.homeTeam} Form &amp; Home Splits
              </div>
              {renderFormBadges(prediction.homeForm)}
              <div className="text-xs font-mono-num text-[var(--text-muted)] pt-1">
                {fixture && fixture.sampleSizeMatches > 0
                  ? `${fixture.homeAvgGoalsScored.toFixed(2)} scored · ${fixture.homeAvgGoalsConceded.toFixed(2)} conceded (${fixture.sampleSizeMatches} games)`
                  : `Expected λH: ${prediction.expectedHomeGoals.toFixed(2)} goals`}
              </div>
            </div>

            <div
              className="rounded-2xl p-3.5 border border-[var(--border-subtle)] space-y-2"
              style={{ background: 'var(--surface-subtle)' }}
            >
              <div className="text-xs font-bold text-[var(--text-primary)]">
                {prediction.awayTeam} Form &amp; Away Splits
              </div>
              {renderFormBadges(prediction.awayForm)}
              <div className="text-xs font-mono-num text-[var(--text-muted)] pt-1">
                {fixture && fixture.sampleSizeMatches > 0
                  ? `${fixture.awayAvgGoalsScored.toFixed(2)} scored · ${fixture.awayAvgGoalsConceded.toFixed(2)} conceded (${fixture.sampleSizeMatches} games)`
                  : `Expected λA: ${prediction.expectedAwayGoals.toFixed(2)} goals`}
              </div>
            </div>
          </div>

          {/* Head-to-Head Summary */}
          <div
            className="rounded-2xl p-4 border border-[var(--border-subtle)] space-y-1.5"
            style={{ background: 'var(--surface-subtle)' }}
          >
            <div className="flex items-center gap-2 text-xs font-bold text-[var(--text-primary)]">
              <TrendingUp className="w-4 h-4 text-[var(--accent)]" />
              Head-to-Head &amp; Context
            </div>
            <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
              {sanitizePublicCopy(prediction.h2hSummary)}
            </p>
          </div>

          {/* 5x5 Scoreline Heatmap */}
          <ScorelineHeatmapCard
            homeTeam={prediction.homeTeam}
            awayTeam={prediction.awayTeam}
            lambdaHome={prediction.expectedHomeGoals}
            lambdaAway={prediction.expectedAwayGoals}
          />

          {/* Supporting & Contradicting Sourced Evidence */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div
              className="rounded-2xl p-4 border border-[var(--border-subtle)] space-y-2.5"
              style={{ background: 'var(--surface-subtle)' }}
            >
              <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--accent)]">
                <CheckCircle2 className="w-4 h-4" />
                Supporting Evidence
              </div>
              <ul className="space-y-2">
                {supportingClaims.map((item, i) => (
                  <li key={i} className="text-xs text-[var(--text-secondary)] space-y-0.5">
                    <p className="leading-relaxed">{sanitizePublicCopy(item.claim)}</p>
                    <span className="inline-block text-[10px] font-mono-num text-[var(--text-muted)]">
                      Source: {item.source}
                    </span>
                  </li>
                ))}
              </ul>
            </div>

            <div
              className="rounded-2xl p-4 border border-[var(--border-subtle)] space-y-2.5"
              style={{ background: 'var(--surface-subtle)' }}
            >
              <div className="flex items-center gap-1.5 text-xs font-bold text-rose-500">
                <AlertTriangle className="w-4 h-4" />
                Contradicting Risks
              </div>
              <ul className="space-y-2">
                {contradictingClaims.map((item, i) => (
                  <li key={i} className="text-xs text-[var(--text-secondary)] space-y-0.5">
                    <p className="leading-relaxed">{sanitizePublicCopy(item.claim)}</p>
                    <span className="inline-block text-[10px] font-mono-num text-[var(--text-muted)]">
                      Source: {item.source}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {/* 12-Agent Verdict Summary */}
          <div
            className="rounded-2xl p-4 border space-y-1.5"
            style={{
              background: 'var(--accent-soft)',
              borderColor: 'var(--accent-border)',
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--accent)]">
                <ShieldCheck className="w-4 h-4" />
                Agent Verdict Summary
              </div>
              {typeof prediction.criticPasses === 'number' &&
                typeof prediction.criticCount === 'number' && (
                  <span className="font-mono-num text-[11px] font-bold text-[var(--text-primary)]">
                    {prediction.criticPasses}/{prediction.criticCount} Critic Checks Passed
                  </span>
                )}
            </div>
            <p className="text-xs leading-relaxed text-[var(--text-primary)]">
              {sanitizePublicCopy(prediction.agentVerdictSummary)}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
