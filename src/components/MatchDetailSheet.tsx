import React, { useEffect } from 'react';
import { AlertTriangle, CheckCircle2, Clock, TrendingUp, X } from 'lucide-react';
import type { FootballFixture, MatchPrediction } from '../types/pitch';
import { formatLocalDateTime, formatMatchMarketLabel, sanitizePublicCopy } from '../utils/formatting';
import { TeamCrestBadge } from './TeamCrestBadge';
import { ConfidenceRing } from './ConfidenceRing';
import { ScorelineHeatmapCard } from './ScorelineHeatmapCard';
import { TacticalShieldIcon } from './PitchIcons';

interface MatchDetailSheetProps {
  prediction: MatchPrediction | null;
  fixture?: FootballFixture;
  onClose: () => void;
}

function renderFormBadges(formStr: string | undefined) {
  if (!formStr || formStr === 'N/A') {
    return <span className="text-xs text-[var(--text-muted)]">No recent sequence recorded</span>;
  }
  return (
    <div className="flex items-center gap-1.5">
      {formStr
        .slice(-5)
        .split('')
        .map((ch, idx) => {
          const upper = ch.toUpperCase();
          const style =
            upper === 'W'
              ? {
                  background: 'var(--accent-soft)',
                  color: 'var(--accent)',
                }
              : upper === 'L'
                ? {
                    background: 'rgba(225, 29, 72, 0.14)',
                    color: '#e11d48',
                  }
                : {
                    background: 'var(--surface-inset)',
                    color: 'var(--text-muted)',
                  };
          return (
            <span
              key={idx}
              style={style}
              className="w-6 h-6 rounded-md text-[11px] font-mono-num font-bold flex items-center justify-center"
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

  const marketLabel = formatMatchMarketLabel(prediction.market);
  const supportingClaims = (
    prediction.supportingClaims?.length
      ? prediction.supportingClaims
      : prediction.supportingEvidence
        ? [{ claim: prediction.supportingEvidence, source: prediction.dataSource }]
        : []
  ).filter((c) => sanitizePublicCopy(c.claim).length > 0);
  const contradictingClaims = (
    prediction.contradictingClaims?.length
      ? prediction.contradictingClaims
      : prediction.contradictoryEvidence
        ? [{ claim: prediction.contradictoryEvidence, source: 'Risk Review' }]
        : []
  ).filter((c) => sanitizePublicCopy(c.claim).length > 0);
  const cleanH2h = sanitizePublicCopy(prediction.h2hSummary);

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4"
      style={{ background: 'var(--backdrop)', backdropFilter: 'blur(8px)' }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="pitch-animate-up pitch-glass-overlay w-full sm:max-w-2xl max-h-[90vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl"
      >
        <div className="sm:hidden flex justify-center pt-3 pb-1">
          <div className="w-10 h-1 rounded-full bg-slate-500/35" />
        </div>

        {/* Sticky Dossier Header (single translucent wash — zero double stacking) */}
        <div
          className="sticky top-0 z-10 px-5 py-4 flex items-center justify-between gap-3 pitch-glass-header"
          data-scrolled="true"
        >
          <div className="min-w-0">
            <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--accent)] truncate">
              {prediction.competition} · Match Preview
            </div>
            <div className="flex items-center gap-1.5 text-xs font-mono-num text-[var(--text-muted)] mt-0.5">
              <Clock className="w-3.5 h-3.5" />
              <span>{formatLocalDateTime(prediction.kickoffIso)}</span>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] cursor-pointer"
            aria-label="Close match preview"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          {/* Broadcast Matchup Header */}
          <div
            className="rounded-2xl p-4 flex items-center justify-between gap-4"
            style={{ background: 'var(--surface-subtle)' }}
          >
            <div className="space-y-3 min-w-0 flex-1">
              <div className="flex items-center gap-3">
                <TeamCrestBadge
                  teamName={prediction.homeTeam}
                  crestUrl={prediction.homeCrestUrl ?? fixture?.homeCrestUrl}
                  size="md"
                />
                <div className="min-w-0">
                  <div className="font-display font-bold text-base text-[var(--text-primary)] truncate">
                    {prediction.homeTeam}
                  </div>
                  <div className="text-[11px] font-mono-num text-[var(--text-muted)]">
                    Home Attack · xG {prediction.expectedHomeGoals.toFixed(2)}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-3">
                <TeamCrestBadge
                  teamName={prediction.awayTeam}
                  crestUrl={prediction.awayCrestUrl ?? fixture?.awayCrestUrl}
                  size="md"
                />
                <div className="min-w-0">
                  <div className="font-display font-bold text-base text-[var(--text-primary)] truncate">
                    {prediction.awayTeam}
                  </div>
                  <div className="text-[11px] font-mono-num text-[var(--text-muted)]">
                    Away Attack · xG {prediction.expectedAwayGoals.toFixed(2)}
                  </div>
                </div>
              </div>
            </div>

            <div className="flex flex-col items-end gap-1.5 shrink-0 text-right">
              <ConfidenceRing value={prediction.confidenceScore} size={58} label="Precision" />
              <div className="text-xs font-bold text-[var(--accent)]">
                {marketLabel} · {(prediction.selectedProbability * 100).toFixed(1)}%
              </div>
              <span className="font-mono-num text-xs text-[var(--text-muted)]">
                Odds {prediction.decimalOdds.toFixed(2)}
              </span>
            </div>
          </div>

          {/* Goal Output & Form Splits */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div
              className="rounded-2xl p-3.5 space-y-2"
              style={{ background: 'var(--surface-subtle)' }}
            >
              <div className="text-xs font-bold text-[var(--text-primary)]">
                {prediction.homeTeam} Form &amp; Home Profile
              </div>
              {renderFormBadges(prediction.homeForm)}
              <div className="text-xs font-mono-num text-[var(--text-muted)] pt-1">
                {fixture && fixture.sampleSizeMatches > 0
                  ? `${fixture.homeAvgGoalsScored.toFixed(2)} scored · ${fixture.homeAvgGoalsConceded.toFixed(2)} conceded (${fixture.sampleSizeMatches} games)`
                  : `Home Tempo Projection: ${prediction.expectedHomeGoals.toFixed(2)} goals`}
              </div>
            </div>

            <div
              className="rounded-2xl p-3.5 space-y-2"
              style={{ background: 'var(--surface-subtle)' }}
            >
              <div className="text-xs font-bold text-[var(--text-primary)]">
                {prediction.awayTeam} Form &amp; Away Profile
              </div>
              {renderFormBadges(prediction.awayForm)}
              <div className="text-xs font-mono-num text-[var(--text-muted)] pt-1">
                {fixture && fixture.sampleSizeMatches > 0
                  ? `${fixture.awayAvgGoalsScored.toFixed(2)} scored · ${fixture.awayAvgGoalsConceded.toFixed(2)} conceded (${fixture.sampleSizeMatches} games)`
                  : `Away Tempo Projection: ${prediction.expectedAwayGoals.toFixed(2)} goals`}
              </div>
            </div>
          </div>

          {cleanH2h && (
            <div
              className="rounded-2xl p-4 space-y-1.5"
              style={{ background: 'var(--surface-subtle)' }}
            >
              <div className="flex items-center gap-2 text-xs font-bold text-[var(--text-primary)]">
                <TrendingUp className="w-4 h-4 text-[var(--accent)]" />
                Matchup Context
              </div>
              <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                {cleanH2h}
              </p>
            </div>
          )}

          {(prediction.homeFormation || prediction.awayFormation || prediction.tacticalSummary) && (
            <div
              className="rounded-2xl p-4 space-y-1.5"
              style={{ background: 'var(--surface-subtle)' }}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-[var(--text-primary)]">
                  <TacticalShieldIcon className="w-4 h-4 text-[var(--accent)]" />
                  Tactical Setup &amp; Team News
                </div>
                {(prediction.homeFormation || prediction.awayFormation) && (
                  <span className="font-mono-num text-[11px] font-semibold text-[var(--accent)]">
                    {prediction.homeFormation || '?'} vs {prediction.awayFormation || '?'}
                  </span>
                )}
              </div>
              {prediction.tacticalSummary && (
                <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                  {sanitizePublicCopy(prediction.tacticalSummary)}
                </p>
              )}
            </div>
          )}

          <ScorelineHeatmapCard
            homeTeam={prediction.homeTeam}
            awayTeam={prediction.awayTeam}
            lambdaHome={prediction.expectedHomeGoals}
            lambdaAway={prediction.expectedAwayGoals}
            scorelineGrid={prediction.scorelineGrid}
          />

          {(supportingClaims.length > 0 || contradictingClaims.length > 0) && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {supportingClaims.length > 0 && (
                <div
                  className="rounded-2xl p-4 space-y-2.5"
                  style={{ background: 'var(--surface-subtle)' }}
                >
                  <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--accent)]">
                    <CheckCircle2 className="w-4 h-4" />
                    Supporting Factors
                  </div>
                  <ul className="space-y-2">
                    {supportingClaims.map((item, i) => (
                      <li key={i} className="text-xs text-[var(--text-secondary)]">
                        <p className="leading-relaxed">{sanitizePublicCopy(item.claim)}</p>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {contradictingClaims.length > 0 && (
                <div
                  className="rounded-2xl p-4 space-y-2.5"
                  style={{ background: 'var(--surface-subtle)' }}
                >
                  <div className="flex items-center gap-1.5 text-xs font-bold text-rose-500">
                    <AlertTriangle className="w-4 h-4" />
                    Risk Considerations
                  </div>
                  <ul className="space-y-2">
                    {contradictingClaims.map((item, i) => (
                      <li key={i} className="text-xs text-[var(--text-secondary)]">
                        <p className="leading-relaxed">{sanitizePublicCopy(item.claim)}</p>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {/* Consensus Audit Verdict */}
          <div
            className="rounded-2xl p-4 space-y-1.5"
            style={{
              background: 'var(--accent-soft)',
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--accent)]">
                <TacticalShieldIcon className="w-4 h-4" />
                Desk Consensus Verdict
              </div>
              {typeof prediction.criticPasses === 'number' &&
                typeof prediction.criticCount === 'number' && (
                  <span className="font-mono-num text-[11px] font-bold text-[var(--text-primary)]">
                    {prediction.criticPasses}/{prediction.criticCount} Risk Checks Passed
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
