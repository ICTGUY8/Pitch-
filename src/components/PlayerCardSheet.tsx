import React, { useEffect } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  ShieldCheck,
  Sparkles,
  UserCheck,
  X,
} from 'lucide-react';
import type {
  AttackerSettlementType,
  CardSettlementType,
  PlayerAttackerPrediction,
  PlayerCardPrediction,
} from '../types/pitch';
import {
  formatLocalDate,
  formatLocalDateReadable,
  formatLocalTime,
  sanitizePublicCopy,
} from '../utils/formatting';
import { TeamCrestBadge } from './TeamCrestBadge';
import { ConfidenceRing } from './ConfidenceRing';
import { PlayerCardIcon, ScoreAssistIcon, TacticalShieldIcon } from './PitchIcons';

interface PlayerCardSheetProps {
  card: PlayerCardPrediction | null;
  attacker?: PlayerAttackerPrediction | null;
  onClose: () => void;
}

function settledCardLabel(type?: CardSettlementType | null): string {
  switch (type) {
    case 'YELLOW':
      return 'Yellow Card';
    case 'SECOND_YELLOW':
      return 'Second Yellow / Red';
    case 'RED':
      return 'Straight Red Card';
    case 'NONE':
      return 'No Card Shown';
    default:
      return 'Awaiting Full Time';
  }
}

function settledAttackerLabel(type?: AttackerSettlementType | null): string {
  switch (type) {
    case 'GOAL_AND_ASSIST':
      return 'Goal & Assist';
    case 'GOAL':
      return 'Scored a Goal';
    case 'ASSIST':
      return 'Registered an Assist';
    case 'NONE':
      return 'No Goal or Assist';
    default:
      return 'Awaiting Full Time';
  }
}

function formatLineupStatus(pick: {
  confirmedStarter?: boolean;
  lineupStatus?: 'CONFIRMED' | 'PROJECTED';
}): string {
  if (pick.lineupStatus === 'PROJECTED' && !pick.confirmedStarter) {
    return 'Projected Starter';
  }
  if (pick.confirmedStarter || pick.lineupStatus === 'CONFIRMED') {
    return 'Confirmed Starter';
  }
  return 'Pending Lineup';
}

export const PlayerCardSheet: React.FC<PlayerCardSheetProps> = ({
  card,
  attacker = null,
  onClose,
}) => {
  const isOpen = Boolean(card || attacker);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!card && !attacker) return null;

  const isAttackerMode = Boolean(attacker && !card);
  const active = (isAttackerMode ? attacker : card)!;
  const isSettled = active.settlementStatus !== 'PENDING';
  const isWon = active.settlementStatus === 'WON';
  const isLost = active.settlementStatus === 'LOST';
  const hasCriticTally = typeof active.criticPasses === 'number';
  const hasConfidence = typeof active.confidenceScore === 'number';
  const supportingClaims = active.supportingClaims ?? [];
  const contradictingClaims = active.contradictingClaims ?? [];
  const hasScreeningSummary =
    hasConfidence || hasCriticTally || Boolean(active.verdictSummary);

  const primaryNote = isAttackerMode
    ? (attacker as PlayerAttackerPrediction).flairAngle
    : (card as PlayerCardPrediction).bookingAngle;
  const secondaryLabel = isAttackerMode ? 'Attacking Role' : 'Match Official';
  const secondaryValue = isAttackerMode
    ? (attacker as PlayerAttackerPrediction).attackerRole || active.position
    : (card as PlayerCardPrediction).refereeName || 'Not yet posted';

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 backdrop-blur-sm"
      style={{ background: 'var(--backdrop)' }}
      role="dialog"
      aria-modal="true"
      aria-label={`${active.playerName} ${isAttackerMode ? 'goal or assist' : 'booking'} preview`}
      onClick={onClose}
    >
      <div
        className="pitch-animate-up pitch-glass-overlay w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl p-6 sm:p-7 space-y-5 max-h-[88vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[var(--accent)]">
              {isAttackerMode ? (
                <ScoreAssistIcon className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <PlayerCardIcon className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>
                {isAttackerMode
                  ? 'Score or Assist · Key Attacker'
                  : 'To Be Carded · Any Card Counts'}
              </span>
            </div>
            <h2 className="font-display font-extrabold text-2xl text-[var(--text-primary)] tracking-tight truncate">
              {active.playerName}
            </h2>
            <p className="text-xs font-medium text-[var(--text-secondary)]">
              {active.playerTeam} · {active.position}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close player pick details"
            className="shrink-0 w-10 h-10 rounded-xl flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Fixture Strip */}
        <div
          className="rounded-2xl p-4 flex items-center justify-between gap-3"
          style={{ background: 'var(--surface-inset)' }}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex items-center -space-x-2 shrink-0">
              <TeamCrestBadge teamName={active.homeTeam} crestUrl={active.homeCrestUrl} size="sm" />
              <TeamCrestBadge teamName={active.awayTeam} crestUrl={active.awayCrestUrl} size="sm" />
            </div>
            <div className="min-w-0">
              <div className="font-display font-bold text-sm text-[var(--text-primary)] truncate">
                {active.homeTeam} vs {active.awayTeam}
              </div>
              <div className="text-[11px] text-[var(--text-muted)] truncate mt-0.5">
                {active.competition}
              </div>
            </div>
          </div>
          <div className="text-right shrink-0 font-mono-num">
            <div className="text-xs font-bold text-[var(--text-primary)]">
              {formatLocalTime(active.kickoffIso)}
            </div>
            <div className="text-[10px] text-[var(--text-muted)] flex items-center justify-end gap-1 mt-0.5">
              <Calendar className="w-3 h-3" />
              {formatLocalDateReadable(formatLocalDate(active.kickoffIso) || active.matchDateUtc3)}
            </div>
          </div>
        </div>

        {/* Match Context */}
        <div className="grid grid-cols-2 gap-3">
          <div
            className="rounded-2xl p-3.5 space-y-1"
            style={{ background: 'var(--surface-subtle)' }}
          >
            <div className="text-[11px] text-[var(--text-muted)] flex items-center gap-1.5">
              <UserCheck className="w-3.5 h-3.5 text-[var(--accent)]" />
              Lineup Status
            </div>
            <div className="text-xs font-semibold text-[var(--text-primary)]">
              {formatLineupStatus(active)}
            </div>
            {active.dataBasis && (
              <div className="text-[10px] leading-snug text-[var(--text-muted)]">
                {sanitizePublicCopy(active.dataBasis)}
              </div>
            )}
          </div>

          <div
            className="rounded-2xl p-3.5 space-y-1"
            style={{ background: 'var(--surface-subtle)' }}
          >
            <div className="text-[11px] text-[var(--text-muted)] flex items-center gap-1.5">
              {isAttackerMode ? (
                <Sparkles className="w-3.5 h-3.5 text-[var(--accent)]" />
              ) : (
                <ShieldCheck className="w-3.5 h-3.5 text-[var(--accent)]" />
              )}
              {secondaryLabel}
            </div>
            <div className="text-xs font-semibold text-[var(--text-primary)] truncate">
              {secondaryValue}
            </div>
          </div>
        </div>

        {/* Primary Match Note */}
        <div
          className="rounded-2xl p-4 space-y-1.5"
          style={{ background: 'var(--surface-subtle)' }}
        >
          <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
            {isAttackerMode ? 'Attacking & Flair Note' : 'Match Note'}
          </div>
          <p className="text-sm leading-relaxed text-[var(--text-primary)]">
            {sanitizePublicCopy(primaryNote)}
          </p>
        </div>

        {/* Recent Form Summary for Attackers */}
        {isAttackerMode && (attacker as PlayerAttackerPrediction).recentFormSummary && (
          <div
            className="rounded-2xl p-4 space-y-1.5"
            style={{ background: 'var(--surface-subtle)' }}
          >
            <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
              Recent Form
            </div>
            <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
              {sanitizePublicCopy((attacker as PlayerAttackerPrediction).recentFormSummary || '')}
            </p>
          </div>
        )}

        {/* Screening Consensus Proof */}
        {hasScreeningSummary && (
          <div
            className="rounded-2xl p-4 flex items-start gap-4"
            style={{ background: 'var(--accent-soft)' }}
          >
            {hasConfidence && (
              <ConfidenceRing value={active.confidenceScore as number} size={54} label="Index" />
            )}
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--accent)]">
                  <TacticalShieldIcon className="w-4 h-4 shrink-0" />
                  Desk Consensus Verdict
                </div>
                {hasCriticTally && (
                  <span className="font-mono-num text-[11px] font-bold text-[var(--text-primary)]">
                    {active.criticPasses}/{active.criticCount ?? 10} checks cleared
                  </span>
                )}
              </div>
              {active.verdictSummary && (
                <p className="text-xs leading-relaxed text-[var(--text-primary)]">
                  {sanitizePublicCopy(active.verdictSummary)}
                </p>
              )}
            </div>
          </div>
        )}

        {/* Supporting Factors & Risk Factors */}
        {(supportingClaims.length > 0 || contradictingClaims.length > 0) && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {supportingClaims.length > 0 && (
              <div
                className="rounded-2xl p-4 space-y-2.5"
                style={{ background: 'var(--surface-subtle)' }}
              >
                <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--accent)]">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  Supporting Factors
                </div>
                <ul className="space-y-2">
                  {supportingClaims.map((item, i) => (
                    <li key={i} className="text-xs text-[var(--text-secondary)]">
                      <p className="leading-relaxed">{sanitizePublicCopy(item.claim)}</p>
                      {item.source && (
                        <span className="block text-[10px] text-[var(--text-muted)] mt-0.5">
                          {sanitizePublicCopy(item.source)}
                        </span>
                      )}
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
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  Risk Factors
                </div>
                <ul className="space-y-2">
                  {contradictingClaims.map((item, i) => (
                    <li key={i} className="text-xs text-[var(--text-secondary)]">
                      <p className="leading-relaxed">{sanitizePublicCopy(item.claim)}</p>
                      {item.source && (
                        <span className="block text-[10px] text-[var(--text-muted)] mt-0.5">
                          {sanitizePublicCopy(item.source)}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        {/* Outcome Section */}
        <div
          className="rounded-2xl p-4 flex items-center justify-between gap-3"
          style={{
            background: isWon
              ? 'var(--accent-soft)'
              : isLost
                ? 'rgba(225, 29, 72, 0.14)'
                : 'var(--surface-subtle)',
          }}
        >
          <div className="flex items-center gap-2.5">
            <CheckCircle2
              className={`w-4 h-4 shrink-0 ${
                isWon
                  ? 'text-[var(--accent)]'
                  : isLost
                    ? 'text-rose-500'
                    : 'text-[var(--text-muted)]'
              }`}
            />
            <div>
              <div className="text-xs font-semibold text-[var(--text-primary)]">
                {isSettled ? active.settlementStatus : 'Live Tracking'}
              </div>
              <div className="text-[11px] text-[var(--text-secondary)]">
                {isAttackerMode
                  ? settledAttackerLabel((attacker as PlayerAttackerPrediction).settledOutcomeType)
                  : settledCardLabel((card as PlayerCardPrediction).settledCardType)}
              </div>
            </div>
          </div>
          <span className="text-[11px] font-medium text-[var(--text-muted)] text-right">
            {isAttackerMode ? 'Goal, Assist, or Both' : 'Yellow, 2nd Yellow, or Red'}
          </span>
        </div>
      </div>
    </div>
  );
};
