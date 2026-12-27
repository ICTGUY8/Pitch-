import React from 'react';
import { ChevronRight } from 'lucide-react';
import type { MatchPrediction } from '../types/pitch';
import { formatLocalTime, sanitizePublicCopy } from '../utils/formatting';
import { TeamCrestBadge } from './TeamCrestBadge';
import { ConfidenceRing } from './ConfidenceRing';
import { HighlyRecommendedTagIcon } from './PitchIcons';
import { isHighlyRecommendedPick } from '../engine/oddsCombinationEngine';

interface MatchCardProps {
  prediction: MatchPrediction;
  onSelect: (prediction: MatchPrediction) => void;
}

function renderFormPips(formStr: string | undefined) {
  if (!formStr || formStr === 'N/A') return null;
  const seq = formStr.replace(/[^WDL]/gi, '').slice(-5).split('');
  if (seq.length === 0) return null;
  return (
    <div className="flex items-center gap-1 shrink-0" title={`Recent form: ${seq.join('')}`}>
      {seq.map((ch, idx) => {
        const up = ch.toUpperCase();
        const bg =
          up === 'W'
            ? 'var(--accent)'
            : up === 'L'
              ? '#e11d48'
              : 'var(--text-muted)';
        return (
          <span
            key={idx}
            className="w-1.5 h-1.5 rounded-full"
            style={{ backgroundColor: bg, opacity: up === 'D' ? 0.55 : 0.95 }}
          />
        );
      })}
    </div>
  );
}

export const MatchCard: React.FC<MatchCardProps> = ({ prediction, onSelect }) => {
  const isOver = prediction.market === 'OVER_2_5';
  const marketLabel = isOver ? 'Over 2.5 Goals' : 'BTTS Yes';
  const probPct = Math.round(prediction.selectedProbability * 100);
  const homeXg = Math.max(0.2, prediction.expectedHomeGoals);
  const awayXg = Math.max(0.2, prediction.expectedAwayGoals);
  const totalXg = homeXg + awayXg;
  const homeShare = Math.round((homeXg / totalXg) * 100);

  return (
    <button
      type="button"
      onClick={() => onSelect(prediction)}
      className="pitch-dossier-card pitch-animate-up w-full text-left rounded-2xl overflow-hidden cursor-pointer group focus:outline-none"
    >
      {/* Top Broadcast Meta Strip */}
      <div
        className="px-4 py-2.5 flex items-center justify-between gap-2 text-[11px]"
        style={{ background: 'var(--surface-inset)' }}
      >
        <div className="flex items-center gap-2 min-w-0 font-mono-num text-[var(--text-muted)]">
          <span className="font-bold text-[var(--accent)] shrink-0">
            {formatLocalTime(prediction.kickoffIso)}
          </span>
          <span aria-hidden="true" className="opacity-35">·</span>
          <span className="truncate font-sans font-medium text-[var(--text-secondary)]">
            {prediction.competition}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {isHighlyRecommendedPick(prediction) && (
            <span
              title="Highly Recommended: backed by real data, judges, critics & voters"
              aria-label="Highly Recommended"
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[9.5px] font-bold uppercase tracking-wider bg-amber-500/15 text-amber-600 dark:text-amber-300"
            >
              <HighlyRecommendedTagIcon className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">Recommended</span>
            </span>
          )}
          <span className="font-mono-num font-bold text-[var(--text-primary)] shrink-0">
            xG {prediction.expectedTotalGoals.toFixed(2)}
          </span>
        </div>
      </div>

      {/* Main Matchup Body + Right-Hand Perforated Odds Stub */}
      <div className="flex items-stretch">
        {/* Matchup & Goal Expectation */}
        <div className="flex-1 min-w-0 p-4 space-y-3">
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2.5 min-w-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <TeamCrestBadge
                  teamName={prediction.homeTeam}
                  crestUrl={prediction.homeCrestUrl}
                  size="sm"
                />
                <div className="min-w-0">
                  <div className="font-display font-bold text-sm sm:text-[15px] text-[var(--text-primary)] truncate">
                    {prediction.homeTeam}
                  </div>
                  <div className="text-[10px] font-mono-num text-[var(--text-muted)]">
                    Home · xG {homeXg.toFixed(2)}
                  </div>
                </div>
              </div>
              {renderFormPips(prediction.homeForm)}
            </div>

            <div className="flex items-center justify-between gap-2.5 min-w-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <TeamCrestBadge
                  teamName={prediction.awayTeam}
                  crestUrl={prediction.awayCrestUrl}
                  size="sm"
                />
                <div className="min-w-0">
                  <div className="font-display font-bold text-sm sm:text-[15px] text-[var(--text-primary)] truncate">
                    {prediction.awayTeam}
                  </div>
                  <div className="text-[10px] font-mono-num text-[var(--text-muted)]">
                    Away · xG {awayXg.toFixed(2)}
                  </div>
                </div>
              </div>
              {renderFormPips(prediction.awayForm)}
            </div>
          </div>

          {/* Attack Pressure Balance Bar */}
          <div className="space-y-1">
            <div className="h-1.5 w-full rounded-full overflow-hidden flex bg-slate-500/15">
              <div
                className="h-full transition-all duration-500"
                style={{ width: `${homeShare}%`, background: 'var(--accent)' }}
              />
              <div
                className="h-full flex-1"
                style={{ background: 'var(--accent)', opacity: 0.3 }}
              />
            </div>
          </div>
        </div>

        {/* Odds & Model Calibration Ticket Stub */}
        <div
          className="w-[106px] sm:w-[116px] shrink-0 p-3 flex flex-col items-center justify-between text-center"
          style={{ background: 'var(--surface-subtle)' }}
        >
          <div className="w-full">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--accent)] leading-tight">
              {marketLabel}
            </div>
            <div className="font-mono-num text-xl font-extrabold text-[var(--text-primary)] mt-1 leading-none">
              {prediction.decimalOdds.toFixed(2)}
            </div>
            <div className="text-[10px] font-mono-num text-[var(--text-muted)] mt-0.5">
              {prediction.hasLiveBookmakerOdds && Number.isFinite(prediction.edgeValue)
                ? `${prediction.edgeValue >= 0 ? '+' : ''}${(prediction.edgeValue * 100).toFixed(1)}% EV`
                : `Est. ${probPct}%`}
            </div>
          </div>

          <ConfidenceRing value={prediction.confidenceScore} size={48} label="" />
        </div>
      </div>

      {/* Bottom Analytical Synopsis & Action Row */}
      <div className="px-4 py-2.5 flex items-center justify-between gap-3">
        <p className="text-[11.5px] leading-snug text-[var(--text-secondary)] truncate">
          {sanitizePublicCopy(prediction.shortReason)}
        </p>
        <span className="inline-flex items-center gap-0.5 text-[11px] font-bold text-[var(--accent)] shrink-0 group-hover:translate-x-0.5 transition-transform">
          Details
          <ChevronRight className="w-3.5 h-3.5" />
        </span>
      </div>
    </button>
  );
};

export const MatchCardSkeleton: React.FC = () => (
  <div className="pitch-glass-card rounded-2xl overflow-hidden">
    <div className="px-4 py-2.5 flex justify-between" style={{ background: 'var(--surface-inset)' }}>
      <div className="h-3.5 w-32 rounded pitch-skeleton" />
      <div className="h-3.5 w-14 rounded pitch-skeleton" />
    </div>
    <div className="flex">
      <div className="flex-1 p-4 space-y-3">
        <div className="flex items-center gap-3">
          <div className="h-9 w-8 rounded-lg pitch-skeleton" />
          <div className="h-4 w-36 rounded pitch-skeleton" />
        </div>
        <div className="flex items-center gap-3">
          <div className="h-9 w-8 rounded-lg pitch-skeleton" />
          <div className="h-4 w-32 rounded pitch-skeleton" />
        </div>
      </div>
      <div className="w-[106px] p-3 flex flex-col items-center justify-center gap-2" style={{ background: 'var(--surface-subtle)' }}>
        <div className="h-5 w-14 rounded pitch-skeleton" />
        <div className="h-11 w-11 rounded-full pitch-skeleton" />
      </div>
    </div>
  </div>
);
