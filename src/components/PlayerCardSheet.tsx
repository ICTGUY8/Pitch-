import React, { useEffect } from 'react';
import { AlertTriangle, Calendar, CheckCircle2, ShieldCheck, UserCheck, X } from 'lucide-react';
import type { CardSettlementType, PlayerCardPrediction } from '../types/pitch';
import {
  formatLocalDateReadable,
  formatLocalTime,
  sanitizePublicCopy,
} from '../utils/formatting';
import { TeamCrestBadge } from './TeamCrestBadge';
import { ConfidenceRing } from './ConfidenceRing';
import { PlayerCardIcon, TacticalShieldIcon } from './PitchIcons';

interface PlayerCardSheetProps {
  card: PlayerCardPrediction | null;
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

export const PlayerCardSheet: React.FC<PlayerCardSheetProps> = ({ card, onClose }) => {
  useEffect(() => {
    if (!card) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [card, onClose]);

  if (!card) return null;

  const isSettled = card.settlementStatus !== 'PENDING';
  const isWon = card.settlementStatus === 'WON';
  const isLost = card.settlementStatus === 'LOST';
  const hasCriticTally = typeof card.criticPasses === 'number';
  const hasConfidence = typeof card.confidenceScore === 'number';
  const supportingClaims = card.supportingClaims ?? [];
  const contradictingClaims = card.contradictingClaims ?? [];
  const hasScreeningSummary =
    hasConfidence || hasCriticTally || Boolean(card.verdictSummary);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 backdrop-blur-sm"
      style={{ background: 'var(--backdrop)' }}
      role="dialog"
      aria-modal="true"
      aria-label={`${card.playerName} booking preview`}
      onClick={onClose}
    >
      <div
        className="pitch-animate-up pitch-glass-overlay w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl p-6 sm:p-7 space-y-5 max-h-[88vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[var(--accent)]">
              <PlayerCardIcon className="w-3.5 h-3.5 shrink-0" />
              <span>To Be Carded · Any Card Counts</span>
            </div>
            <h2 className="font-display font-extrabold text-2xl text-[var(--text-primary)] tracking-tight truncate">
              {card.playerName}
            </h2>
            <p className="text-xs font-medium text-[var(--text-secondary)]">
              {card.playerTeam} · {card.position}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close player card details"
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
              <TeamCrestBadge teamName={card.homeTeam} crestUrl={card.homeCrestUrl} size="sm" />
              <TeamCrestBadge teamName={card.awayTeam} crestUrl={card.awayCrestUrl} size="sm" />
            </div>
            <div className="min-w-0">
              <div className="font-display font-bold text-sm text-[var(--text-primary)] truncate">
                {card.homeTeam} vs {card.awayTeam}
              </div>
              <div className="text-[11px] text-[var(--text-muted)] truncate mt-0.5">
                {card.competition}
              </div>
            </div>
          </div>
          <div className="text-right shrink-0 font-mono-num">
            <div className="text-xs font-bold text-[var(--text-primary)]">
              {formatLocalTime(card.kickoffIso)}
            </div>
            <div className="text-[10px] text-[var(--text-muted)] flex items-center justify-end gap-1 mt-0.5">
              <Calendar className="w-3 h-3" />
              {formatLocalDateReadable(card.matchDateUtc3)}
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
              {card.confirmedStarter ? 'Verified Starter' : 'Pending'}
            </div>
          </div>

          <div
            className="rounded-2xl p-3.5 space-y-1"
            style={{ background: 'var(--surface-subtle)' }}
          >
            <div className="text-[11px] text-[var(--text-muted)] flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-[var(--accent)]" />
              Match Official
            </div>
            <div className="text-xs font-semibold text-[var(--text-primary)] truncate">
              {card.refereeName || 'Not yet posted'}
            </div>
          </div>
        </div>

        {/* Booking Context Note */}
        <div
          className="rounded-2xl p-4 space-y-1.5"
          style={{ background: 'var(--surface-subtle)' }}
        >
          <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
            Match Note
          </div>
          <p className="text-sm leading-relaxed text-[var(--text-primary)]">
            {sanitizePublicCopy(card.bookingAngle)}
          </p>
        </div>

        {/* Screening Consensus Proof */}
        {hasScreeningSummary && (
          <div
            className="rounded-2xl p-4 flex items-start gap-4"
            style={{ background: 'var(--accent-soft)' }}
          >
            {hasConfidence && (
              <ConfidenceRing value={card.confidenceScore as number} size={54} label="Index" />
            )}
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--accent)]">
                  <TacticalShieldIcon className="w-4 h-4 shrink-0" />
                  Desk Consensus Verdict
                </div>
                {hasCriticTally && (
                  <span className="font-mono-num text-[11px] font-bold text-[var(--text-primary)]">
                    {card.criticPasses}/{card.criticCount ?? 10} checks cleared
                  </span>
                )}
              </div>
              {card.verdictSummary && (
                <p className="text-xs leading-relaxed text-[var(--text-primary)]">
                  {sanitizePublicCopy(card.verdictSummary)}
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
                {isSettled ? card.settlementStatus : 'Live Tracking'}
              </div>
              <div className="text-[11px] text-[var(--text-secondary)]">
                {settledCardLabel(card.settledCardType)}
              </div>
            </div>
          </div>
          <span className="text-[11px] font-medium text-[var(--text-muted)]">
            Yellow, 2nd Yellow, or Red
          </span>
        </div>
      </div>
    </div>
  );
};
