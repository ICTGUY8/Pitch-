import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Cloud,
  CloudUpload,
  Cpu,
  Database,
  KeyRound,
  Lock,
  LogOut,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Shield,
  Sliders,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import type { AdminDashboardPayload, ProviderConfig, ProviderType } from '../types/pitch';
import {
  addAdminProviderApi,
  autoSpreadAgentsApi,
  checkAdminSession,
  clearProviderOverrideApi,
  discoverModelsForProviderApi,
  fetchAdminState,
  fetchPublicDashboard,
  loginAdmin,
  logoutAdmin,
  saveProviderConfigApi,
  testProviderConnectionApi,
  toggleModelInPoolApi,
  triggerAdminRunNowApi,
  triggerAdminSettleNowApi,
  updateAdminPasscodeApi,
  updateAgentAssignmentApi,
  updatePipelineSettingsApi,
} from '../services/apiClient';
import {
  OWNER_EMAIL,
  signInOwnerWithGoogle,
  signOutOwner,
  subscribeOwnerAuth,
  syncPublicDashboardToFirestore,
  type CloudSyncSummary,
} from '../services/firebase';
import { formatLocalDateTime } from '../utils/formatting';
import { TacticalShieldIcon } from '../components/PitchIcons';

const AI_PROVIDER_TYPES: Array<{ value: ProviderType; label: string; defaultEndpoint: string }> = [
  { value: 'OPENAI', label: 'OpenAI-compatible', defaultEndpoint: 'https://api.openai.com/v1' },
  { value: 'OPENROUTER', label: 'OpenRouter', defaultEndpoint: 'https://openrouter.ai/api/v1' },
  { value: 'ANTHROPIC', label: 'Anthropic Key (OpenAI-Compatible Custom)', defaultEndpoint: '' },
  { value: 'GEMINI', label: 'Google Gemini', defaultEndpoint: 'https://generativelanguage.googleapis.com' },
  { value: 'GROQ', label: 'Groq', defaultEndpoint: 'https://api.groq.com/openai/v1' },
  { value: 'CUSTOM_OPENAI', label: 'Custom Endpoint', defaultEndpoint: '' },
];

export const HiddenAdminScreen: React.FC<{ onExitPublic: () => void }> = ({ onExitPublic }) => {
  const [checkingSession, setCheckingSession] = useState(true);
  const [authenticated, setAuthenticated] = useState(false);
  const [hasCustomPasscodeHint, setHasCustomPasscodeHint] = useState(false);
  const [passphrase, setPassphrase] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);

  const [adminData, setAdminData] = useState<AdminDashboardPayload | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [baseUrlAlertId, setBaseUrlAlertId] = useState<string | null>(null);

  // Ephemeral key/endpoint drafts (never persisted to browser storage)
  const [keyDrafts, setKeyDrafts] = useState<Record<string, string>>({});
  const [endpointDrafts, setEndpointDrafts] = useState<Record<string, string>>({});

  // Passcode Management State
  const [currentPasscodeDraft, setCurrentPasscodeDraft] = useState('');
  const [newPasscodeDraft, setNewPasscodeDraft] = useState('');

  // Add Provider Form
  const [showAddProvider, setShowAddProvider] = useState(false);
  const [newProvType, setNewProvType] = useState<ProviderType>('CUSTOM_OPENAI');
  const [newProvName, setNewProvName] = useState('');
  const [newProvEndpoint, setNewProvEndpoint] = useState('');
  const [newProvKey, setNewProvKey] = useState('');

  // Threshold local drafts
  const [over25Th, setOver25Th] = useState(0.52);
  const [bttsTh, setBttsTh] = useState(0.52);

  // Owner Google Sign-In & Firestore Cloud Sync
  const [ownerUser, setOwnerUser] = useState<User | null>(null);
  const [cloudSyncSummary, setCloudSyncSummary] = useState<CloudSyncSummary | null>(null);

  const syncFromPayload = (payload: AdminDashboardPayload) => {
    setAdminData(payload);
    setOver25Th(payload.settings.over25Threshold);
    setBttsTh(payload.settings.bttsThreshold);
    setHasCustomPasscodeHint(Boolean(payload.hasCustomPasscode));
  };

  const pushCurrentPublicToCloud = async (): Promise<CloudSyncSummary | null> => {
    if (!ownerUser) return null;
    try {
      const publicPayload = await fetchPublicDashboard();
      const summary = await syncPublicDashboardToFirestore(publicPayload);
      setCloudSyncSummary(summary);
      return summary;
    } catch (err) {
      console.warn('Auto Firestore sync skipped:', err);
      return null;
    }
  };

  useEffect(() => {
    return subscribeOwnerAuth((u) => setOwnerUser(u));
  }, []);

  useEffect(() => {
    (async () => {
      const session = await checkAdminSession();
      setAuthenticated(session.authenticated);
      setHasCustomPasscodeHint(session.hasCustomPasscode);
      if (session.authenticated) {
        try {
          const data = await fetchAdminState();
          syncFromPayload(data);
        } catch {
          setAuthenticated(false);
        }
      }
      setCheckingSession(false);
    })();
  }, []);

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setBusyAction('login');
    try {
      const res = await loginAdmin(passphrase);
      if (!res.authenticated) {
        setAuthError(res.error || 'Invalid owner passcode.');
        return;
      }
      setAuthenticated(true);
      setPassphrase('');
      const data = await fetchAdminState();
      syncFromPayload(data);
    } catch {
      setAuthError('Authentication request failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleLogout = async () => {
    await logoutAdmin();
    setAuthenticated(false);
    setAdminData(null);
  };

  const aiProviders = useMemo(
    () =>
      (adminData?.providers ?? []).filter((p) =>
        ['GEMINI', 'OPENROUTER', 'GROQ', 'ANTHROPIC', 'OPENAI', 'CUSTOM_OPENAI', 'NVIDIA'].includes(
          p.providerType
        )
      ),
    [adminData]
  );

  const dataProviders = useMemo(
    () =>
      (adminData?.providers ?? []).filter((p) =>
        ['FOOTBALL_DATA', 'API_FOOTBALL', 'THE_ODDS_API', 'TAVILY'].includes(p.providerType)
      ),
    [adminData]
  );

  const renderProviderStatus = (prov: ProviderConfig) => {
    const sourceLabel = prov.hasAdminOverride
      ? `Bearer Vault (${prov.maskedKeyHint})`
      : prov.hasEnvSecret
        ? 'AI Studio Secret'
        : prov.providerType === 'OPENROUTER'
          ? 'Public Discovery'
          : 'No Key';

    if (prov.status === 'CONNECTED') {
      return (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-mono-num">
          <span className="inline-flex items-center gap-1 font-bold text-[var(--accent)]">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            <span>Connected</span>
          </span>
          <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
          <span className="text-[var(--text-secondary)]">{sourceLabel}</span>
          {prov.lastLatencyMs > 0 && (
            <>
              <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
              <span className="text-[var(--text-muted)]">{prov.lastLatencyMs}ms</span>
            </>
          )}
        </div>
      );
    }

    if (prov.status === 'ERROR') {
      return (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-mono-num">
          <span className="inline-flex items-center gap-1 font-bold text-[#e11d48]">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>Error</span>
          </span>
          <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
          <span className="text-[var(--text-secondary)]">{sourceLabel}</span>
        </div>
      );
    }

    return (
      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-mono-num">
        <span className="inline-flex items-center gap-1 font-bold text-[#d97706]">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          <span>{prov.status === 'MISSING_KEY' ? 'Missing Key' : 'Untested'}</span>
        </span>
        <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
        <span className="text-[var(--text-secondary)]">{sourceLabel}</span>
      </div>
    );
  };

  const renderBearerBadge = (prov: ProviderConfig) => {
    if (!prov.vaultBearerRef) return null;
    return (
      <div
        className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border border-[var(--border-subtle)] text-[10px] font-mono-num text-[var(--text-muted)]"
        style={{ background: 'var(--card-bg)' }}
        title="Opaque server-side credential reference. The actual secret is sealed with AES-256-GCM and never leaves the server."
      >
        <Lock className="w-2.5 h-2.5 text-[var(--accent)]" />
        <span>{prov.vaultBearerRef}</span>
      </div>
    );
  };

  if (checkingSession) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4">
        <div className="pitch-glass-card rounded-3xl p-8 w-full max-w-md space-y-4">
          <div className="h-8 w-40 rounded-lg pitch-skeleton mx-auto" />
          <div className="h-12 w-full rounded-xl pitch-skeleton" />
        </div>
      </div>
    );
  }

  if (!authenticated) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4">
        <form
          onSubmit={handleUnlock}
          className="pitch-glass-card pitch-animate-up w-full max-w-md rounded-3xl p-6 sm:p-8 space-y-5"
        >
          <div className="flex items-center gap-3">
            <div
              className="w-11 h-11 rounded-2xl flex items-center justify-center border border-[var(--accent-border)]"
              style={{ background: 'var(--accent-soft)' }}
            >
              <Lock className="w-5 h-5 text-[var(--accent)]" />
            </div>
            <div>
              <h1 className="font-display font-extrabold text-xl text-[var(--text-primary)]">
                Owner Operations Gate
              </h1>
              <p className="text-xs text-[var(--text-muted)]">
                Bearer + HttpOnly signed session · Encrypted Key Vault
              </p>
            </div>
          </div>

          <div
            className="rounded-xl px-3.5 py-2.5 border border-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)] leading-relaxed"
            style={{ background: 'var(--surface-subtle)' }}
          >
            {hasCustomPasscodeHint
              ? 'Enter your saved custom owner passcode, or your configured AI Studio Secret (ADMIN_PASSCODE) to unlock.'
              : 'Enter your AI Studio Secret (ADMIN_PASSCODE) to unlock the server vault and desk controls.'}
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-semibold text-[var(--text-secondary)]">
              Owner Passcode
            </label>
            <input
              type="password"
              value={passphrase}
              onChange={(e) => setPassphrase(e.target.value)}
              placeholder="Enter owner passcode"
              required
              autoFocus
              className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border-subtle)] text-sm text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
              style={{ background: 'var(--surface-subtle)' }}
            />
          </div>

          {authError && (
            <div className="rounded-xl px-3.5 py-2.5 border border-rose-500/35 bg-rose-500/10 text-xs text-rose-500 font-medium">
              {authError}
            </div>
          )}

          <div className="flex items-center justify-between gap-3 pt-1">
            <button
              type="button"
              onClick={onExitPublic}
              className="px-4 min-h-[44px] rounded-xl border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              Return to Public Site
            </button>
            <button
              type="submit"
              disabled={busyAction === 'login'}
              className="px-5 min-h-[44px] rounded-xl text-xs font-bold cursor-pointer disabled:opacity-60"
              style={{ background: 'var(--accent)', color: 'var(--accent-contrast)' }}
            >
              {busyAction === 'login' ? 'Verifying...' : 'Unlock Console'}
            </button>
          </div>
        </form>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* Admin Top Header */}
      <header className="pitch-glass-card rounded-3xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div
            className="w-10 h-10 rounded-2xl flex items-center justify-center border border-[var(--accent-border)]"
            style={{ background: 'var(--accent-soft)' }}
          >
            <Shield className="w-5 h-5 text-[var(--accent)]" />
          </div>
          <div>
            <h1 className="font-display font-extrabold text-xl text-[var(--text-primary)]">
              PitchIQ Owner Console
            </h1>
            <p className="text-xs text-[var(--text-muted)]">
              AES-256-GCM Bearer Credential Vault · Strictly server-side authentication
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={async () => {
              setBusyAction('run');
              setBanner(null);
              try {
                const res = await triggerAdminRunNowApi();
                syncFromPayload(res);
                const cloudSynced = await pushCurrentPublicToCloud();
                const s = res.runSummary;
                setBanner(
                  s
                    ? `Pipeline completed: ${s.fetchedFixtures} fetched, ${s.shortlistedCount} shortlisted, ${s.verifiedCount} verified, ${s.combinationsBuilt} slips built.${cloudSynced ? ` Synced ${cloudSynced.predictionsSynced} picks to Firestore.` : ''}`
                    : 'Pipeline run finished.'
                );
              } catch (err: unknown) {
                setBanner(err instanceof Error ? err.message : 'Run failed');
              } finally {
                setBusyAction(null);
              }
            }}
            className="inline-flex items-center gap-1.5 px-4 min-h-[40px] rounded-xl text-xs font-bold cursor-pointer disabled:opacity-60"
            style={{ background: 'var(--accent)', color: 'var(--accent-contrast)' }}
          >
            <Play className="w-3.5 h-3.5" />
            {busyAction === 'run' ? 'Running Funnel...' : 'Run Now'}
          </button>

          <button
            type="button"
            disabled={busyAction !== null}
            onClick={async () => {
              setBusyAction('settle');
              try {
                const res = await triggerAdminSettleNowApi();
                syncFromPayload(res);
                const cloudSynced = await pushCurrentPublicToCloud();
                setBanner(
                  `Settlement pass finished (${res.settlementResult?.settledCount ?? 0} updated).${cloudSynced ? ` Cloud ledger synced.` : ''}`
                );
              } finally {
                setBusyAction(null);
              }
            }}
            className="inline-flex items-center gap-1.5 px-3.5 min-h-[40px] rounded-xl border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent-border)] cursor-pointer"
            style={{ background: 'var(--surface-subtle)' }}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${busyAction === 'settle' ? 'animate-spin' : ''}`} />
            Settle Results
          </button>

          <button
            type="button"
            onClick={onExitPublic}
            className="px-3.5 min-h-[40px] rounded-xl border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            Public Site
          </button>

          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex items-center gap-1.5 px-3.5 min-h-[40px] rounded-xl border border-rose-500/35 bg-rose-500/10 text-xs font-semibold text-rose-500 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Lock
          </button>
        </div>
      </header>

      {banner && (
        <div
          className="rounded-2xl px-4 py-3 border border-[var(--accent-border)] text-xs font-medium text-[var(--text-primary)] flex items-center justify-between gap-3"
          style={{ background: 'var(--accent-soft)' }}
        >
          <span>{banner}</span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="text-xs font-bold text-[var(--accent)] cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Permanent Cloud Memory & Env Sync (Owner Google Sign-In -> Firestore) */}
      <section className="pitch-glass-card rounded-3xl p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-sm font-display font-bold text-[var(--text-primary)]">
              <Cloud className="w-4 h-4 text-[var(--accent)]" />
              Permanent Cloud Memory Sync (Preview &harr; Published)
            </div>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Sign in with <span className="font-mono-num">{OWNER_EMAIL}</span> so every run and Mon–Sun settlement syncs permanently to Firestore across container restarts and live deployments.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {ownerUser ? (
              <>
                <span
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[var(--accent-border)] text-xs font-mono-num font-bold text-[var(--accent)]"
                  style={{ background: 'var(--accent-soft)' }}
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {ownerUser.email}
                </span>
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={async () => {
                    setBusyAction('cloud_sync');
                    try {
                      const pub = await fetchPublicDashboard();
                      const summary = await syncPublicDashboardToFirestore(pub);
                      setCloudSyncSummary(summary);
                      setBanner(
                        `Synced ${summary.predictionsSynced} picks, ${summary.combinationsSynced} coupons, and ${summary.fixturesSynced} fixtures permanently to Firestore.`
                      );
                    } catch (err: unknown) {
                      setBanner(err instanceof Error ? err.message : 'Cloud sync failed');
                    } finally {
                      setBusyAction(null);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-4 min-h-[38px] rounded-xl text-xs font-bold cursor-pointer disabled:opacity-60"
                  style={{ background: 'var(--accent)', color: 'var(--accent-contrast)' }}
                >
                  <CloudUpload className="w-3.5 h-3.5" />
                  {busyAction === 'cloud_sync' ? 'Syncing Cloud...' : 'Sync Cloud Now'}
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await signOutOwner();
                    setBanner('Signed out of Google Cloud Sync.');
                  }}
                  className="px-3 min-h-[38px] rounded-xl border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                  style={{ background: 'var(--surface-subtle)' }}
                >
                  Sign Out Google
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={async () => {
                  setBusyAction('google_signin');
                  try {
                    const u = await signInOwnerWithGoogle();
                    const pub = await fetchPublicDashboard();
                    const summary = await syncPublicDashboardToFirestore(pub);
                    setCloudSyncSummary(summary);
                    setBanner(
                      `Google Cloud Sync active for ${u.email}. Initial sync pushed ${summary.predictionsSynced} picks & ${summary.combinationsSynced} slips.`
                    );
                  } catch (err: unknown) {
                    setBanner(err instanceof Error ? err.message : 'Google Sign-In failed');
                  } finally {
                    setBusyAction(null);
                  }
                }}
                className="inline-flex items-center gap-2 px-4 min-h-[40px] rounded-xl text-xs font-bold cursor-pointer disabled:opacity-60"
                style={{ background: 'var(--accent)', color: 'var(--accent-contrast)' }}
              >
                <CloudUpload className="w-3.5 h-3.5" />
                {busyAction === 'google_signin' ? 'Signing In...' : 'Sign In with Google & Sync Cloud'}
              </button>
            )}
          </div>
        </div>

        {cloudSyncSummary && (
          <div className="text-[11px] font-mono-num text-[var(--text-muted)] pt-1 border-t border-[var(--border-subtle)]">
            Last Firestore sync: {formatLocalDateTime(cloudSyncSummary.syncedAtIso)} · {cloudSyncSummary.predictionsSynced} picks · {cloudSyncSummary.combinationsSynced} coupons
          </div>
        )}
      </section>

      {/* Owner Passcode & Session Security Card */}
      <section className="pitch-glass-card rounded-3xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-sm font-display font-bold text-[var(--text-primary)]">
              <KeyRound className="w-4 h-4 text-[var(--accent)]" />
              Owner Passcode &amp; Session Security
            </div>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Set a custom scrypt-hashed passcode right here so you can always unlock /ops-gate
              without touching environment variables. Your non-default AI Studio Secret remains a
              recovery key.
            </p>
          </div>
          <div className="text-[11px] font-mono-num text-[var(--text-muted)]">
            {adminData?.hasCustomPasscode
              ? `Custom scrypt passcode active${
                  adminData.passcodeUpdatedAt
                    ? ` (${formatLocalDateTime(adminData.passcodeUpdatedAt)})`
                    : ''
                }`
              : 'Using AI Studio Secret (ADMIN_PASSCODE)'}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center">
          <input
            type="password"
            value={currentPasscodeDraft}
            onChange={(e) => setCurrentPasscodeDraft(e.target.value)}
            placeholder="Current passcode"
            className="sm:col-span-4 px-3.5 py-2 rounded-xl border border-[var(--border-subtle)] text-xs text-[var(--text-primary)]"
            style={{ background: 'var(--surface-subtle)' }}
          />
          <input
            type="password"
            value={newPasscodeDraft}
            onChange={(e) => setNewPasscodeDraft(e.target.value)}
            placeholder="New custom passcode (min 6 chars)"
            className="sm:col-span-4 px-3.5 py-2 rounded-xl border border-[var(--border-subtle)] text-xs text-[var(--text-primary)]"
            style={{ background: 'var(--surface-subtle)' }}
          />
          <div className="sm:col-span-4 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busyAction !== null || !currentPasscodeDraft.trim() || newPasscodeDraft.trim().length < 6}
              onClick={async () => {
                setBusyAction('passcode');
                try {
                  const res = await updateAdminPasscodeApi({
                    currentPasscode: currentPasscodeDraft,
                    newPasscode: newPasscodeDraft,
                  });
                  syncFromPayload(res);
                  setCurrentPasscodeDraft('');
                  setNewPasscodeDraft('');
                  setBanner('Owner passcode updated and session bearer token rotated.');
                } catch (err: unknown) {
                  setBanner(err instanceof Error ? err.message : 'Failed to update passcode');
                } finally {
                  setBusyAction(null);
                }
              }}
              className="flex-1 px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50"
              style={{ background: 'var(--accent)', color: 'var(--accent-contrast)' }}
            >
              Update Passcode
            </button>

            {adminData?.hasCustomPasscode && (
              <button
                type="button"
                disabled={busyAction !== null || !currentPasscodeDraft.trim()}
                onClick={async () => {
                  setBusyAction('reset_passcode');
                  try {
                    const res = await updateAdminPasscodeApi({
                      currentPasscode: currentPasscodeDraft,
                      resetToEnvSecret: true,
                    });
                    syncFromPayload(res);
                    setCurrentPasscodeDraft('');
                    setNewPasscodeDraft('');
                    setBanner('Reverted unlock passcode back to AI Studio Secret (ADMIN_PASSCODE).');
                  } catch (err: unknown) {
                    setBanner(err instanceof Error ? err.message : 'Failed to reset passcode');
                  } finally {
                    setBusyAction(null);
                  }
                }}
                className="px-3 py-2 rounded-xl border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer disabled:opacity-50"
                style={{ background: 'var(--surface-subtle)' }}
              >
                Use Secret
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Automation Schedule & Quota Meters */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <section className="lg:col-span-5 pitch-glass-card rounded-3xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-display font-bold text-[var(--text-primary)]">
              <Sliders className="w-4 h-4 text-[var(--accent)]" />
              Automation &amp; Odds Band (1.44 – 2.20)
            </div>
            <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={adminData?.settings.automationEnabled ?? true}
                onChange={async (e) => {
                  const res = await updatePipelineSettingsApi({
                    automationEnabled: e.target.checked,
                  });
                  syncFromPayload(res);
                }}
                className="accent-[var(--accent)]"
              />
              <span>Midnight Auto-Run</span>
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <div
              className="rounded-2xl p-3 border border-[var(--border-subtle)]"
              style={{ background: 'var(--surface-subtle)' }}
            >
              <div className="text-[var(--text-muted)]">Last Run</div>
              <div className="font-mono-num font-bold text-[var(--text-primary)] mt-1">
                {adminData?.settings.lastRunIso
                  ? formatLocalDateTime(adminData.settings.lastRunIso)
                  : 'Never run yet'}
              </div>
            </div>
            <div
              className="rounded-2xl p-3 border border-[var(--border-subtle)]"
              style={{ background: 'var(--surface-subtle)' }}
            >
              <div className="text-[var(--text-muted)]">Next Scheduled</div>
              <div className="font-mono-num font-bold text-[var(--accent)] mt-1">
                {adminData?.settings.nextScheduledRunIso
                  ? formatLocalDateTime(adminData.settings.nextScheduledRunIso)
                  : '00:00'}
              </div>
            </div>
          </div>

          <div className="space-y-3 pt-1">
            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="font-semibold text-[var(--text-secondary)]">Over 2.5 Min Prob</span>
                <span className="font-mono-num font-bold text-[var(--accent)]">
                  {Math.round(over25Th * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.45}
                max={0.8}
                step={0.01}
                value={over25Th}
                onChange={(e) => setOver25Th(Number(e.target.value))}
                className="w-full accent-[var(--accent)]"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="font-semibold text-[var(--text-secondary)]">BTTS Yes Min Prob</span>
                <span className="font-mono-num font-bold text-[var(--accent)]">
                  {Math.round(bttsTh * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.45}
                max={0.8}
                step={0.01}
                value={bttsTh}
                onChange={(e) => setBttsTh(Number(e.target.value))}
                className="w-full accent-[var(--accent)]"
              />
            </div>

            <button
              type="button"
              onClick={async () => {
                const res = await updatePipelineSettingsApi({
                  over25Threshold: over25Th,
                  bttsThreshold: bttsTh,
                });
                syncFromPayload(res);
                setBanner('Probability thresholds saved.');
              }}
              className="w-full py-2 rounded-xl border border-[var(--accent-border)] text-xs font-bold text-[var(--accent)] cursor-pointer"
              style={{ background: 'var(--accent-soft)' }}
            >
              Save Thresholds
            </button>
          </div>
        </section>

        {/* Quota Meters */}
        <section className="lg:col-span-7 pitch-glass-card rounded-3xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-display font-bold text-[var(--text-primary)]">
              <Activity className="w-4 h-4 text-[var(--accent)]" />
              Provider Usage &amp; Volume Meters
            </div>
            <span className="font-mono-num text-[11px] text-[var(--text-muted)]">
              {adminData?.fixturesCount ?? 0} fixtures · {adminData?.predictionsCount ?? 0} predictions
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {(adminData?.quotas ?? []).map((q) => {
              const pct = Math.min(100, Math.round((q.used / Math.max(1, q.limit)) * 100));
              return (
                <div
                  key={q.id}
                  className="rounded-2xl p-3.5 border border-[var(--border-subtle)] space-y-2"
                  style={{ background: 'var(--surface-subtle)' }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[var(--text-primary)] truncate">
                      {q.label}
                    </span>
                    <span className="font-mono-num text-xs font-bold text-[var(--accent)] shrink-0">
                      {q.used} / {q.limit}
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full overflow-hidden bg-black/10 dark:bg-white/10">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{
                        width: `${pct}%`,
                        background: pct > 85 ? '#e11d48' : 'var(--accent)',
                      }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[10px] text-[var(--text-muted)]">
                    <span>{q.windowLabel}</span>
                    <span>{pct}% used</span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* Data Source & Tavily Search Keys (Bearer Vault) */}
      <section className="pitch-glass-card rounded-3xl p-5 space-y-4">
        <div>
          <div className="flex items-center gap-2 text-sm font-display font-bold text-[var(--text-primary)]">
            <Database className="w-4 h-4 text-[var(--accent)]" />
            Football Data, Odds &amp; Tavily Research Vault (Bearer API)
          </div>
          <p className="text-xs text-[var(--text-muted)] mt-1">
            Keys saved here are encrypted with AES-256-GCM at rest and represented only by opaque
            server Bearer references — no browser client or visitor can view or retrieve them.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {dataProviders.map((prov) => (
            <div
              key={prov.id}
              className="rounded-2xl p-4 border border-[var(--border-subtle)] space-y-3"
              style={{ background: 'var(--surface-subtle)' }}
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0 space-y-1">
                  <div className="text-sm font-bold text-[var(--text-primary)]">{prov.name}</div>
                  <div className="text-[11px] font-mono-num text-[var(--text-muted)] truncate">
                    {prov.endpoint}
                  </div>
                  {renderBearerBadge(prov)}
                </div>
                {renderProviderStatus(prov)}
              </div>

              {prov.lastError && (
                <div className="rounded-xl px-3 py-2 border border-[#e11d48]/30 bg-[#e11d48]/8 text-xs text-[#e11d48] font-mono-num break-words">
                  {prov.lastError}
                </div>
              )}

              <div className="flex flex-wrap gap-2">
                <input
                  type="password"
                  value={keyDrafts[prov.id] ?? ''}
                  onChange={(e) => setKeyDrafts((d) => ({ ...d, [prov.id]: e.target.value }))}
                  placeholder={`Seal new ${prov.name} Bearer key`}
                  className="flex-1 min-w-[160px] px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] text-xs text-[var(--text-primary)]"
                  style={{ background: 'var(--card-bg)' }}
                />
                <button
                  type="button"
                  disabled={busyAction !== null || !(keyDrafts[prov.id] ?? '').trim()}
                  onClick={async () => {
                    const val = (keyDrafts[prov.id] ?? '').trim();
                    if (!val) return;
                    setBusyAction(`save_${prov.id}`);
                    try {
                      const res = await saveProviderConfigApi(prov.id, {
                        apiKey: val,
                        testAfterSave: true,
                      });
                      syncFromPayload(res);
                      setKeyDrafts((d) => ({ ...d, [prov.id]: '' }));
                      setBanner(
                        res.testResult
                          ? `${prov.name}: ${res.testResult.message}`
                          : `Sealed ${prov.name} key inside encrypted Bearer vault.`
                      );
                    } catch (err: unknown) {
                      setBanner(err instanceof Error ? err.message : `Failed to update ${prov.name}`);
                    } finally {
                      setBusyAction(null);
                    }
                  }}
                  className="px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                  style={{ background: 'var(--accent)', color: 'var(--accent-contrast)' }}
                >
                  {busyAction === `save_${prov.id}` ? 'Testing...' : 'Save & Test'}
                </button>
                <button
                  type="button"
                  disabled={busyAction !== null || !prov.hasKey}
                  onClick={async () => {
                    setBusyAction(`test_${prov.id}`);
                    try {
                      const res = await testProviderConnectionApi(prov.id);
                      syncFromPayload(res);
                      setBanner(`${prov.name}: ${res.testResult.message}`);
                    } catch (err: unknown) {
                      setBanner(err instanceof Error ? err.message : `Test failed for ${prov.name}`);
                    } finally {
                      setBusyAction(null);
                    }
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent-border)] whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                  style={{ background: 'var(--card-bg)' }}
                >
                  <RefreshCw className={`w-3 h-3 ${busyAction === `test_${prov.id}` ? 'animate-spin' : ''}`} />
                  <span>{busyAction === `test_${prov.id}` ? 'Testing...' : 'Test'}</span>
                </button>
                {prov.hasAdminOverride && (
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={async () => {
                      setBusyAction(`clear_${prov.id}`);
                      try {
                        const res = await clearProviderOverrideApi(prov.id);
                        syncFromPayload(res);
                        setBanner(
                          res.testResult
                            ? `${prov.name}: cleared vault override, switched to AI Studio Secret (${res.testResult.message})`
                            : `${prov.name}: cleared vault override.`
                        );
                      } catch (err: unknown) {
                        setBanner(err instanceof Error ? err.message : `Failed to clear ${prov.name}`);
                      } finally {
                        setBusyAction(null);
                      }
                    }}
                    title="Clear Bearer Vault override and fall back to AI Studio Secrets"
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                    style={{ background: 'var(--card-bg)' }}
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>{prov.hasEnvSecret ? 'Use Secret' : 'Clear'}</span>
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* AI Provider Manager + Model Discovery */}
      <section className="pitch-glass-card rounded-3xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-sm font-display font-bold text-[var(--text-primary)]">
              <Cpu className="w-4 h-4 text-[var(--accent)]" />
              AI Provider Vault &amp; Model Discovery
            </div>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              All provider credentials are sealed in the server Bearer vault. Discover models and
              select 3+ models per provider for independent critic consensus rotation.
            </p>
          </div>

          <button
            type="button"
            onClick={() => setShowAddProvider((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer"
            style={{ background: 'var(--accent)', color: 'var(--accent-contrast)' }}
          >
            <Plus className="w-3.5 h-3.5" />
            Add Provider
          </button>
        </div>

        {showAddProvider && (
          <div
            className="rounded-2xl p-4 border border-[var(--accent-border)] grid grid-cols-1 sm:grid-cols-4 gap-3"
            style={{ background: 'var(--surface-subtle)' }}
          >
            <select
              value={newProvType}
              onChange={(e) => {
                const t = e.target.value as ProviderType;
                setNewProvType(t);
                const def = AI_PROVIDER_TYPES.find((a) => a.value === t);
                if (def) setNewProvEndpoint(def.defaultEndpoint);
              }}
              className="px-3 py-2 rounded-xl border border-[var(--border-subtle)] text-xs text-[var(--text-primary)]"
              style={{ background: 'var(--card-bg)' }}
            >
              {AI_PROVIDER_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>

            <input
              type="text"
              value={newProvName}
              onChange={(e) => setNewProvName(e.target.value)}
              placeholder="Display Name (e.g. Custom Groq)"
              className="px-3 py-2 rounded-xl border border-[var(--border-subtle)] text-xs text-[var(--text-primary)]"
              style={{ background: 'var(--card-bg)' }}
            />

            <input
              type="text"
              value={newProvEndpoint}
              onChange={(e) => setNewProvEndpoint(e.target.value)}
              placeholder="HTTPS Base URL"
              className="px-3 py-2 rounded-xl border border-[var(--border-subtle)] text-xs text-[var(--text-primary)]"
              style={{ background: 'var(--card-bg)' }}
            />

            <div className="flex gap-2">
              <input
                type="password"
                value={newProvKey}
                onChange={(e) => setNewProvKey(e.target.value)}
                placeholder="API Key (sealed on server)"
                className="flex-1 px-3 py-2 rounded-xl border border-[var(--border-subtle)] text-xs text-[var(--text-primary)]"
                style={{ background: 'var(--card-bg)' }}
              />
              <button
                type="button"
                onClick={async () => {
                  if (!newProvName.trim()) return;
                  if (!newProvEndpoint.trim()) {
                    setBanner('Please enter the HTTPS Base URL before adding this provider.');
                    return;
                  }
                  try {
                    const res = await addAdminProviderApi({
                      name: newProvName.trim(),
                      providerType: newProvType,
                      endpoint: newProvEndpoint.trim(),
                      apiKey: newProvKey.trim() || undefined,
                    });
                    syncFromPayload(res);
                    setNewProvName('');
                    setNewProvEndpoint('');
                    setNewProvKey('');
                    setShowAddProvider(false);
                    setBanner(`Added provider ${newProvName}. Click Discover Models to pull models.`);
                  } catch (err: unknown) {
                    setBanner(err instanceof Error ? err.message : 'Failed to add provider');
                  }
                }}
                className="px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer"
                style={{ background: 'var(--accent)', color: 'var(--accent-contrast)' }}
              >
                Add
              </button>
            </div>
          </div>
        )}

        <div className="space-y-4">
          {aiProviders.map((prov) => {
            const provModels = (adminData?.models ?? []).filter((m) => m.providerId === prov.id);
            const selectedCount = provModels.filter((m) => m.selectedForPool).length;
            const currentEndpoint = (endpointDrafts[prov.id] ?? prov.endpoint).trim();
            const needsUrlPrompt =
              baseUrlAlertId === prov.id ||
              (!prov.endpoint?.trim() &&
                ['ANTHROPIC', 'CUSTOM_OPENAI', 'OPENAI'].includes(prov.providerType));
            return (
              <div
                key={prov.id}
                className="rounded-2xl p-4 border border-[var(--border-subtle)] space-y-3"
                style={{ background: 'var(--surface-subtle)' }}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="text-sm font-bold text-[var(--text-primary)]">{prov.name}</span>
                      <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
                      <span className="text-[11px] font-mono-num text-[var(--text-muted)]">
                        {prov.providerType}
                      </span>
                      <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
                      <span
                        className="text-[11px] font-mono-num font-bold"
                        style={{
                          color: selectedCount >= 3 ? 'var(--accent)' : '#d97706',
                        }}
                      >
                        {selectedCount} pool models
                      </span>
                      {renderBearerBadge(prov)}
                    </div>
                    {renderProviderStatus(prov)}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={async () => {
                        setBusyAction(`test_${prov.id}`);
                        try {
                          const res = await testProviderConnectionApi(prov.id);
                          syncFromPayload(res);
                          setBanner(`${prov.name}: ${res.testResult.message}`);
                        } catch (err: unknown) {
                          setBanner(err instanceof Error ? err.message : `Test failed for ${prov.name}`);
                        } finally {
                          setBusyAction(null);
                        }
                      }}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent-border)] whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                      style={{ background: 'var(--card-bg)' }}
                    >
                      <RefreshCw className={`w-3 h-3 ${busyAction === `test_${prov.id}` ? 'animate-spin' : ''}`} />
                      <span>{busyAction === `test_${prov.id}` ? 'Testing...' : 'Test'}</span>
                    </button>

                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={async () => {
                        if (!currentEndpoint && prov.providerType !== 'GEMINI') {
                          setBaseUrlAlertId(prov.id);
                          setBanner(
                            `Base URL needed for ${prov.name}: enter your HTTPS Base URL below and click Save & Test.`
                          );
                          return;
                        }
                        setBusyAction(`disc_${prov.id}`);
                        try {
                          const res = await discoverModelsForProviderApi(prov.id);
                          syncFromPayload(res);
                          if (res.discoveryResult?.needsBaseUrl) {
                            setBaseUrlAlertId(prov.id);
                          }
                          setBanner(
                            res.discoveryResult?.success
                              ? `${prov.name}: discovered ${res.discoveryResult.count} models.`
                              : `${prov.name}: ${res.discoveryResult?.errorMessage || 'Discovery failed'}`
                          );
                        } finally {
                          setBusyAction(null);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[var(--accent-border)] text-xs font-bold text-[var(--accent)] whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                      style={{ background: 'var(--accent-soft)' }}
                    >
                      <Search className="w-3.5 h-3.5" />
                      <span>{busyAction === `disc_${prov.id}` ? 'Discovering...' : 'Discover Models'}</span>
                    </button>

                    {prov.hasAdminOverride && (
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={async () => {
                          setBusyAction(`clear_${prov.id}`);
                          try {
                            const res = await clearProviderOverrideApi(prov.id);
                            syncFromPayload(res);
                            setBanner(
                              res.testResult
                                ? `${prov.name}: cleared override, switched to AI Studio Secret (${res.testResult.message})`
                                : `${prov.name}: cleared vault override.`
                            );
                          } catch (err: unknown) {
                            setBanner(err instanceof Error ? err.message : `Failed to clear ${prov.name}`);
                          } finally {
                            setBusyAction(null);
                          }
                        }}
                        title="Clear Bearer Vault override and fall back to AI Studio Secrets"
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                        style={{ background: 'var(--card-bg)' }}
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>{prov.hasEnvSecret ? 'Use Secret' : 'Clear'}</span>
                      </button>
                    )}
                  </div>
                </div>

                {prov.lastError && (
                  <div className="rounded-xl px-3 py-2 border border-[#e11d48]/30 bg-[#e11d48]/8 text-xs text-[#e11d48] font-mono-num break-words">
                    {prov.lastError}
                  </div>
                )}

                {needsUrlPrompt && (
                  <div className="rounded-xl px-3 py-2 border border-amber-500/35 bg-amber-500/10 text-xs text-amber-700 dark:text-amber-300 font-medium">
                    HTTPS Base URL required for {prov.name} (for example{' '}
                    <span className="font-mono-num">https://api.anthropic.com/v1</span>).
                  </div>
                )}

                {/* Endpoint + Key Form */}
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                  <input
                    type="text"
                    value={endpointDrafts[prov.id] ?? prov.endpoint}
                    onChange={(e) =>
                      setEndpointDrafts((d) => ({ ...d, [prov.id]: e.target.value }))
                    }
                    placeholder="HTTPS Base URL"
                    className={`sm:col-span-5 px-3 py-1.5 rounded-xl border text-xs font-mono-num text-[var(--text-primary)] ${
                      needsUrlPrompt ? 'border-amber-500 ring-1 ring-amber-500/40' : 'border-[var(--border-subtle)]'
                    }`}
                    style={{ background: 'var(--card-bg)' }}
                  />
                  <div className="sm:col-span-5 flex items-center gap-1.5">
                    <KeyRound className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                    <input
                      type="password"
                      value={keyDrafts[prov.id] ?? ''}
                      onChange={(e) => setKeyDrafts((d) => ({ ...d, [prov.id]: e.target.value }))}
                      placeholder="Seal new API key into Bearer vault"
                      className="w-full px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] text-xs text-[var(--text-primary)]"
                      style={{ background: 'var(--card-bg)' }}
                    />
                  </div>
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={async () => {
                      const nextUrl = (endpointDrafts[prov.id] ?? prov.endpoint).trim();
                      setBusyAction(`save_${prov.id}`);
                      try {
                        const res = await saveProviderConfigApi(prov.id, {
                          apiKey: (keyDrafts[prov.id] ?? '').trim() || undefined,
                          endpoint: nextUrl,
                          testAfterSave: true,
                        });
                        syncFromPayload(res);
                        setKeyDrafts((d) => ({ ...d, [prov.id]: '' }));
                        if (nextUrl) setBaseUrlAlertId(null);
                        setBanner(
                          res.testResult
                            ? `${prov.name}: ${res.testResult.message}`
                            : `Updated ${prov.name} vault credentials.`
                        );
                      } catch (err: unknown) {
                        setBanner(err instanceof Error ? err.message : `Failed to update ${prov.name}`);
                      } finally {
                        setBusyAction(null);
                      }
                    }}
                    className="sm:col-span-2 px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap cursor-pointer disabled:opacity-50"
                    style={{ background: 'var(--accent)', color: 'var(--accent-contrast)' }}
                  >
                    {busyAction === `save_${prov.id}` ? 'Testing...' : 'Save & Test'}
                  </button>
                </div>

                {/* Discovered Model Pool Selector */}
                {provModels.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1 max-h-40 overflow-y-auto">
                    {provModels.map((model) => (
                      <button
                        key={model.id}
                        type="button"
                        onClick={async () => {
                          const res = await toggleModelInPoolApi(model.id);
                          syncFromPayload(res);
                        }}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-medium cursor-pointer transition-colors ${
                          model.selectedForPool
                            ? 'border-[var(--accent)] font-bold text-[var(--accent)]'
                            : 'border-[var(--border-subtle)] text-[var(--text-secondary)]'
                        }`}
                        style={{
                          background: model.selectedForPool ? 'var(--accent-soft)' : 'var(--card-bg)',
                        }}
                      >
                        {model.selectedForPool && <CheckCircle2 className="w-3 h-3" />}
                        <span>{model.displayName}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* 12-Agent Assignment Matrix */}
      <section className="pitch-glass-card rounded-3xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-sm font-display font-bold text-[var(--text-primary)]">
              <TacticalShieldIcon className="w-4 h-4 text-[var(--accent)]" />
              Analytical &amp; Critic Consensus Routing
            </div>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Spread models from your selected pool across the researcher, specialists, 10 critic
              angles, and value judges.
            </p>
          </div>

          <button
            type="button"
            onClick={async () => {
              const res = await autoSpreadAgentsApi();
              syncFromPayload(res);
              setBanner('Distributed selected pool models and fallbacks across all 12 roles.');
            }}
            className="px-3.5 py-2 rounded-xl border border-[var(--accent-border)] text-xs font-bold text-[var(--accent)] cursor-pointer"
            style={{ background: 'var(--accent-soft)' }}
          >
            Auto-Spread Selected Models
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] text-[var(--text-muted)]">
                <th className="py-2 pr-3 font-semibold">Role</th>
                <th className="py-2 pr-3 font-semibold">Mandate</th>
                <th className="py-2 pr-3 font-semibold">Primary Model</th>
                <th className="py-2 pr-3 font-semibold">Fallback Model</th>
                <th className="py-2 font-semibold text-right">Enabled</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {(adminData?.agents ?? []).map((agent) => (
                <tr key={agent.id}>
                  <td className="py-2.5 pr-3 font-bold text-[var(--text-primary)] whitespace-nowrap">
                    {agent.name}
                  </td>
                  <td className="py-2.5 pr-3 text-[var(--text-muted)] max-w-xs">
                    {agent.roleDescription}
                  </td>
                  <td className="py-2.5 pr-3">
                    <select
                      value={agent.assignedModelId}
                      onChange={async (e) => {
                        const res = await updateAgentAssignmentApi(agent.id, {
                          assignedModelId: e.target.value,
                        });
                        syncFromPayload(res);
                      }}
                      className="px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] max-w-[200px]"
                      style={{ background: 'var(--surface-subtle)' }}
                    >
                      {(adminData?.models ?? []).map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.providerName}: {m.displayName}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="py-2.5 pr-3">
                    <select
                      value={agent.fallbackModelId}
                      onChange={async (e) => {
                        const res = await updateAgentAssignmentApi(agent.id, {
                          fallbackModelId: e.target.value,
                        });
                        syncFromPayload(res);
                      }}
                      className="px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] max-w-[200px]"
                      style={{ background: 'var(--surface-subtle)' }}
                    >
                      {(adminData?.models ?? []).map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.providerName}: {m.displayName}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="py-2.5 text-right">
                    <input
                      type="checkbox"
                      checked={agent.enabled}
                      onChange={async (e) => {
                        const res = await updateAgentAssignmentApi(agent.id, {
                          enabled: e.target.checked,
                        });
                        syncFromPayload(res);
                      }}
                      className="accent-[var(--accent)]"
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
