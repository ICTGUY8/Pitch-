import React from 'react';
import { ChevronRight, Clock, History } from 'lucide-react';
import type { MatchPrediction } from '../types/pitch';
import { formatUtc3Time, sanitizePublicCopy } from '../utils/formatting';
import { TeamCrestBadge } from './TeamCrestBadge';
import { ConfidenceRing } from './ConfidenceRing';

interface MatchCardProps {
  prediction: MatchPrediction;
  onSelect: (prediction: MatchPrediction) => void;
}

export const MatchCard: React.FC<MatchCardProps> = ({ prediction, onSelect }) => {
  const isOver = prediction.market === 'OVER_2_5';
  const marketLabel = isOver ? 'Over 2.5 Goals' : 'BTTS Yes';
  const probPct = Math.round(prediction.selectedProbability * 100);

  return (
    <button
      type="button"
      onClick={() => onSelect(prediction)}
      className="pitch-glass-card pitch-animate-up w-full text-left rounded-2xl p-4 sm:p-5 cursor-pointer group focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
    >
      {/* Top Row: Kickoff Time UTC+3 & Prediction Market Badge */}
      <div className="flex items-center justify-between gap-3 mb-3.5">
        <div className="inline-flex items-center gap-1.5 text-xs font-mono-num font-semibold text-[var(--text-muted)]">
          <Clock className="w-3.5 h-3.5 text-[var(--accent)]" />
          <span>{formatUtc3Time(prediction.kickoffIso)} UTC+3</span>
          <span className="opacity-40">·</span>
          <span>Odds {prediction.decimalOdds.toFixed(2)}</span>
        </div>

        <span
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold tracking-tight border"
          style={{
            background: 'var(--accent-soft)',
            borderColor: 'var(--accent-border)',
            color: 'var(--accent)',
          }}
        >
          <span>{marketLabel}</span>
          <span className="font-mono-num">{probPct}%</span>
        </span>
      </div>

      {/* Main Matchup + Confidence Ring */}
      <div className="flex items-center justify-between gap-4">
        <div className="flex-1 min-w-0 space-y-2.5">
          <div className="flex items-center gap-3 min-w-0">
            <TeamCrestBadge teamName={prediction.homeTeam} size="sm" />
            <span className="font-display font-bold text-sm sm:text-base text-[var(--text-primary)] truncate">
              {prediction.homeTeam}
            </span>
            {prediction.homeForm && prediction.homeForm !== 'N/A' && (
              <span className="hidden sm:inline-block font-mono-num text-[10px] text-[var(--text-muted)] ml-auto shrink-0">
                {prediction.homeForm}
              </span>
            )}
          </div>

          <div className="flex items-center gap-3 min-w-0">
            <TeamCrestBadge teamName={prediction.awayTeam} size="sm" />
            <span className="font-display font-bold text-sm sm:text-base text-[var(--text-primary)] truncate">
              {prediction.awayTeam}
            </span>
            {prediction.awayForm && prediction.awayForm !== 'N/A' && (
              <span className="hidden sm:inline-block font-mono-num text-[10px] text-[var(--text-muted)] ml-auto shrink-0">
                {prediction.awayForm}
              </span>
            )}
          </div>
        </div>

        <ConfidenceRing value={prediction.confidenceScore} size={54} label="Conf" />
      </div>

      {/* Short Reason & H2H Summary */}
      <div className="mt-4 pt-3 border-t border-[var(--border-subtle)] space-y-1.5">
        <p className="text-xs leading-relaxed text-[var(--text-secondary)] line-clamp-2">
          {sanitizePublicCopy(prediction.shortReason)}
        </p>

        <div className="flex items-center justify-between gap-2 pt-0.5">
          <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)] truncate">
            <History className="w-3.5 h-3.5 shrink-0 text-[var(--accent)] opacity-80" />
            <span className="truncate">{sanitizePublicCopy(prediction.h2hSummary)}</span>
          </div>

          <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-[var(--accent)] shrink-0 group-hover:translate-x-0.5 transition-transform">
            Details
            <ChevronRight className="w-3.5 h-3.5" />
          </span>
        </div>
      </div>
    </button>
  );
};

export const MatchCardSkeleton: React.FC = () => (
  <div className="pitch-glass-card rounded-2xl p-4 sm:p-5 space-y-4">
    <div className="flex items-center justify-between">
      <div className="h-4 w-28 rounded-md pitch-skeleton" />
      <div className="h-6 w-28 rounded-lg pitch-skeleton" />
    </div>
    <div className="flex items-center justify-between gap-4">
      <div className="flex-1 space-y-2.5">
        <div className="flex items-center gap-3">
          <div className="h-8 w-8 rounded-xl pitch-skeleton" />
          <div className="h-4 w-36 rounded-md pitch-skeleton" />
        </div>
        <div className="flex items-center gap-3">
          <div className="h-8 w-8 rounded-xl pitch-skeleton" />
          <div className="h-4 w-32 rounded-md pitch-skeleton" />
        </div>
      </div>
      <div className="h-12 w-12 rounded-full pitch-skeleton" />
    </div>
    <div className="pt-3 border-t border-[var(--border-subtle)] space-y-2">
      <div className="h-3 w-full rounded pitch-skeleton" />
      <div className="h-3 w-2/3 rounded pitch-skeleton" />
    </div>
  </div>
);
