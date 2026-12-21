import type { AppErrorState } from '../types/pitch';

/**
 * Converts raw thrown errors (including serialized Firestore JSON payloads) into
 * calm, plain-language copy for UI dialogs and inline notices.
 */
export function parseFriendlyError(
  error: unknown,
  fallbackContext = 'Something went wrong'
): AppErrorState {
  const raw =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : 'An unexpected error occurred.';

  let parsedJson: { error?: string; operationType?: string; path?: string } | null = null;
  if (raw.trim().startsWith('{') && raw.trim().endsWith('}')) {
    try {
      parsedJson = JSON.parse(raw);
    } catch {
      parsedJson = null;
    }
  }

  const lower = (parsedJson?.error || raw).toLowerCase();

  if (lower.includes('missing or insufficient permissions') || lower.includes('permission-denied')) {
    const area = parsedJson?.path ? ` (${parsedJson.path.replace(/_/g, ' ')})` : '';
    return {
      title: 'Sync permission declined',
      message: `The cloud database declined this write${area}. Confirm you are signed in with the verified owner Google account and that the latest database rules are deployed.`,
      recoveryHint: 'Sign out and back in if your session expired, then tap Retry.',
      technicalDetails: raw,
      retryLabel: 'Retry Sync',
    };
  }

  if (lower.includes('popup-closed-by-user') || lower.includes('cancelled-popup-request')) {
    return {
      title: 'Sign-in cancelled',
      message: 'The Google sign-in window was closed before completing verification.',
      recoveryHint: 'Tap Sign In whenever you are ready to try again.',
      technicalDetails: raw,
    };
  }

  if (lower.includes('network') || lower.includes('offline') || lower.includes('failed to fetch')) {
    return {
      title: 'Connection interrupted',
      message: 'Unable to reach the server right now. Your saved work has not been lost.',
      recoveryHint: 'Check your internet connection and try again in a moment.',
      technicalDetails: raw,
      retryLabel: 'Try Again',
    };
  }

  if (
    lower.includes('unauthorized') ||
    lower.includes('401') ||
    lower.includes('403') ||
    lower.includes('passcode')
  ) {
    return {
      title: 'Access required',
      message: 'Your session needs verification before completing this action.',
      recoveryHint: 'Re-enter your owner passcode or refresh the session and try again.',
      technicalDetails: raw,
    };
  }

  if (lower.includes('timeout') || lower.includes('aborted')) {
    return {
      title: 'Request timed out',
      message: 'The upstream feed took too long to respond.',
      recoveryHint: 'Wait a few seconds and retry the action.',
      technicalDetails: raw,
      retryLabel: 'Retry',
    };
  }

  const conciseMessage = parsedJson?.error || raw;
  return {
    title: fallbackContext,
    message:
      conciseMessage.length > 180
        ? `${conciseMessage.slice(0, 177).trim()}...`
        : conciseMessage || 'Please try again in a moment.',
    technicalDetails: raw.length > 180 || parsedJson ? raw : undefined,
    retryLabel: 'Try Again',
  };
}
