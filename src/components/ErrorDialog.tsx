import React, { useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronUp, RefreshCw, X } from 'lucide-react';
import type { AppErrorState } from '../types/pitch';

interface ErrorNoticeProps {
  error: AppErrorState | null;
  onDismiss?: () => void;
  onRetry?: () => void;
  showTechnicalDetails?: boolean;
  className?: string;
}

/**
 * Borderless inline error surface with human-friendly copy and optional collapsed
 * technical details (only enabled inside the owner console).
 */
export const ErrorNotice: React.FC<ErrorNoticeProps> = ({
  error,
  onDismiss,
  onRetry,
  showTechnicalDetails = false,
  className = '',
}) => {
  const [expanded, setExpanded] = useState(false);
  if (!error) return null;

  return (
    <div
      role="alert"
      className={`rounded-2xl p-4 sm:p-5 bg-rose-500/[0.11] text-[var(--text-primary)] ${className}`}
    >
      <div className="flex items-start gap-3">
        <div className="shrink-0 mt-0.5 w-8 h-8 rounded-xl bg-rose-500/20 text-rose-500 dark:text-rose-300 flex items-center justify-center">
          <AlertTriangle className="w-4 h-4" />
        </div>
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex items-start justify-between gap-2">
            <h3 className="text-sm font-semibold tracking-tight">{error.title}</h3>
            {onDismiss && (
              <button
                type="button"
                onClick={onDismiss}
                aria-label="Dismiss error"
                className="shrink-0 w-7 h-7 rounded-lg flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
          <p className="text-[13px] leading-relaxed text-[var(--text-secondary)]">
            {error.message}
          </p>
          {error.recoveryHint && (
            <p className="text-[12px] text-[var(--text-muted)]">{error.recoveryHint}</p>
          )}
          <div className="flex flex-wrap items-center gap-2 pt-1.5">
            {onRetry && (
              <button
                type="button"
                onClick={onRetry}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-rose-600 text-white hover:bg-rose-500 transition-colors cursor-pointer min-h-[36px]"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                {error.retryLabel || 'Try Again'}
              </button>
            )}
            {showTechnicalDetails && error.technicalDetails && (
              <button
                type="button"
                onClick={() => setExpanded((prev) => !prev)}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-medium bg-black/5 dark:bg-white/[0.06] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer min-h-[36px]"
              >
                Technical Details
                {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>
            )}
          </div>
          {showTechnicalDetails && expanded && error.technicalDetails && (
            <pre className="mt-2 p-3 rounded-xl bg-black/5 dark:bg-black/40 text-[11px] leading-relaxed text-[var(--text-secondary)] overflow-x-auto whitespace-pre-wrap break-all font-mono">
              {error.technicalDetails}
            </pre>
          )}
        </div>
      </div>
    </div>
  );
};

interface ErrorDialogProps {
  error: AppErrorState | null;
  onClose: () => void;
  onRetry?: () => void;
  showTechnicalDetails?: boolean;
}

/**
 * Borderless modal error dialog with calm hierarchy, Retry/Dismiss actions,
 * and collapsed Technical Details strictly for owner diagnostics.
 */
export const ErrorDialog: React.FC<ErrorDialogProps> = ({
  error,
  onClose,
  onRetry,
  showTechnicalDetails = false,
}) => {
  const [expanded, setExpanded] = useState(false);
  if (!error) return null;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center p-4 backdrop-blur-sm"
      style={{ background: 'var(--backdrop)' }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="pitch-error-dialog-title"
      onClick={onClose}
    >
      <div
        className="pitch-animate-up pitch-glass-overlay w-full max-w-md rounded-3xl p-6 text-[var(--text-primary)] space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-3.5">
          <div className="shrink-0 w-10 h-10 rounded-2xl bg-rose-500/15 text-rose-500 dark:text-rose-300 flex items-center justify-center">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 id="pitch-error-dialog-title" className="text-base font-semibold tracking-tight">
              {error.title}
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-[var(--text-secondary)]">
              {error.message}
            </p>
            {error.recoveryHint && (
              <p className="mt-2 text-xs text-[var(--text-muted)]">{error.recoveryHint}</p>
            )}
          </div>
        </div>

        {showTechnicalDetails && error.technicalDetails && (
          <div className="space-y-2">
            <button
              type="button"
              onClick={() => setExpanded((prev) => !prev)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
            >
              Technical Details
              {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
            {expanded && (
              <pre className="p-3 rounded-2xl bg-black/5 dark:bg-black/40 text-[11px] leading-relaxed text-[var(--text-secondary)] max-h-40 overflow-auto whitespace-pre-wrap break-all font-mono">
                {error.technicalDetails}
              </pre>
            )}
          </div>
        )}

        <div className="flex items-center justify-end gap-2.5 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2.5 rounded-xl text-sm font-medium bg-black/5 dark:bg-white/[0.07] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer min-h-[42px]"
          >
            Dismiss
          </button>
          {onRetry && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onRetry();
              }}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold bg-[var(--accent)] text-[var(--accent-contrast)] hover:opacity-90 transition-opacity cursor-pointer min-h-[42px]"
            >
              <RefreshCw className="w-4 h-4" />
              {error.retryLabel || 'Try Again'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
