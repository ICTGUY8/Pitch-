import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Brain,
  Check,
  CheckCircle2,
  Cloud,
  CloudDownload,
  CloudUpload,
  Copy,
  Cpu,
  Database,
  Download,
  KeyRound,
  Lock,
  LogOut,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Settings2,
  Shield,
  Sliders,
  Sparkles,
  Trash2,
  TrendingUp,
  Unlock,
  Upload,
} from 'lucide-react';
import { isEligibleChatModelRecord } from '../engine/providerHelpers';
import { classifyProviderAuthWarning } from '../engine/pipelineReliability';
import type { User } from 'firebase/auth';
import type {
  AdminDashboardPayload,
  AppErrorState,
  ProviderConfig,
  ProviderOptions,
  ProviderType,
} from '../types/pitch';
import {
  addAdminProviderApi,
  addManualModelForProviderApi,
  auditRepairPastCardsApi,
  autoSpreadAgentsApi,
  checkAdminSession,
  clearProviderOverrideApi,
  discoverModelsForProviderApi,
  exportEncryptedVaultApi,
  exportLedgerSnapshotApi,
  fetchAdminState,
  fetchModelLocksApi,
  fetchPostMortemMemoryApi,
  fetchPublicDashboard,
  hydrateAdminAssetsApi,
  hydrateServerFromCloudApi,
  importLedgerSnapshotApi,
  loginAdmin,
  logoutAdmin,
  mergeModelLocksApi,
  mergePostMortemMemoryApi,
  repairNonChatAgentsApi,
  resetFotMobCooldownApi,
  restoreEncryptedVaultApi,
  runCohereMonitorsNowApi,
  runTwoSeasonCalibrationApi,
  saveApiAnythingConfigApi,
  saveProviderConfigApi,
  testApiAnythingCallApi,
  testProviderConnectionApi,
  toggleFotMobEnabledApi,
  toggleModelInPoolApi,
  triggerAdminRunNowApi,
  triggerAdminSettleNowApi,
  triggerPostMortemRunApi,
  updateAdminPasscodeApi,
  updateAgentAssignmentApi,
  updateCronSecretApi,
  updatePipelineSettingsApi,
} from '../services/apiClient';
import {
  OWNER_EMAIL,
  countUnsyncedCloudRecords,
  loadModelLocksFromFirestore,
  loadOwnerVaultFromFirestore,
  loadPostMortemMemoryFromFirestore,
  saveModelLocksToFirestore,
  saveOwnerVaultToFirestore,
  savePostMortemMemoryToFirestore,
  signInOwnerWithGoogle,
  signOutOwner,
  subscribeOwnerAuth,
  syncPublicDashboardToFirestore,
  type CloudSyncSummary,
} from '../services/firebase';
import { formatLocalDateTime } from '../utils/formatting';
import { parseFriendlyError } from '../utils/errorHelpers';
import { TacticalShieldIcon } from '../components/PitchIcons';
import { ErrorDialog, ErrorNotice } from '../components/ErrorDialog';

const AI_PROVIDER_TYPES: Array<{ value: ProviderType; label: string; defaultEndpoint: string }> = [
  { value: 'OPENAI', label: 'OpenAI-compatible', defaultEndpoint: 'https://api.openai.com/v1' },
  { value: 'OPENROUTER', label: 'OpenRouter', defaultEndpoint: 'https://openrouter.ai/api/v1' },
  { value: 'COHERE', label: 'Cohere', defaultEndpoint: 'https://api.cohere.ai/compatibility/v1' },
  { value: 'MISTRAL', label: 'Mistral AI', defaultEndpoint: 'https://api.mistral.ai/v1' },
  { value: 'ANTHROPIC', label: 'Anthropic (Native or OpenAI-Compat Custom)', defaultEndpoint: '' },
  { value: 'GEMINI', label: 'Google Gemini', defaultEndpoint: 'https://generativelanguage.googleapis.com' },
  { value: 'GROQ', label: 'Groq', defaultEndpoint: 'https://api.groq.com/openai/v1' },
  { value: 'CUSTOM_OPENAI', label: 'Custom Endpoint', defaultEndpoint: '' },
];

export const HiddenAdminScreen: React.FC<{ onExitPublic: () => void }> = ({ onExitPublic }) => {
  const [checkingSession, setCheckingSession] = useState(true);
  const [authenticated, setAuthenticated] = useState(false);
  const [hasCustomPasscodeHint, setHasCustomPasscodeHint] = useState(false);
  const [passphrase, setPassphrase] = useState('');
  const [rememberDevice, setRememberDevice] = useState(true);
  const [authError, setAuthError] = useState<AppErrorState | null>(null);
  const sessionPasscodeRef = useRef<string | null>(null);
  const [lastMemorySyncIso, setLastMemorySyncIso] = useState<string | null>(null);
  const [lastLocksSyncIso, setLastLocksSyncIso] = useState<string | null>(null);
  const [locksSyncStatus, setLocksSyncStatus] = useState<'IDLE' | 'SYNCED' | 'LOCAL_ONLY' | 'ERROR'>('IDLE');
  const [reauthDraft, setReauthDraft] = useState('');
  const [reauthPending, setReauthPending] = useState<{ label: string; retry: () => Promise<void> } | null>(null);

  const [adminData, setAdminData] = useState<AdminDashboardPayload | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [errorModal, setErrorModal] = useState<{ state: AppErrorState; onRetry?: () => void } | null>(null);
  const [baseUrlAlertId, setBaseUrlAlertId] = useState<string | null>(null);

  const isSessionExpiredError = (err: unknown): boolean => {
    const msg = err instanceof Error ? err.message : String(err || '');
    return /\b401\b|session|unauthorized|access required|verification/i.test(msg);
  };

  const showError = (err: unknown, context: string, onRetry?: () => void) => {
    if (isSessionExpiredError(err) && onRetry) {
      setReauthPending({ label: context, retry: async () => { onRetry(); } });
      return;
    }
    setErrorModal({
      state: parseFriendlyError(err, context),
      onRetry,
    });
  };

  // Ephemeral key/endpoint drafts (never persisted to browser storage)
  const [keyDrafts, setKeyDrafts] = useState<Record<string, string>>({});
  const [endpointDrafts, setEndpointDrafts] = useState<Record<string, string>>({});
  const [manualModelDrafts, setManualModelDrafts] = useState<Record<string, string>>({});
  const [openOptionsId, setOpenOptionsId] = useState<string | null>(null);
  const [optionsDrafts, setOptionsDrafts] = useState<Record<string, ProviderOptions>>({});
  const [vaultPasscodeDraft, setVaultPasscodeDraft] = useState('');
  const [lastVaultSyncIso, setLastVaultSyncIso] = useState<string | null>(null);

  // Passcode & Cron Secret Management State (ephemeral in-memory only)
  const [currentPasscodeDraft, setCurrentPasscodeDraft] = useState('');
  const [newPasscodeDraft, setNewPasscodeDraft] = useState('');
  const [cronSecretDraft, setCronSecretDraft] = useState('');
  const [copiedCronUrl, setCopiedCronUrl] = useState(false);

  // Add Provider Form
  const [showAddProvider, setShowAddProvider] = useState(false);
  const [newProvType, setNewProvType] = useState<ProviderType>('CUSTOM_OPENAI');
  const [newProvName, setNewProvName] = useState('');
  const [newProvEndpoint, setNewProvEndpoint] = useState('');
  const [newProvKey, setNewProvKey] = useState('');
  const [newProvStreaming, setNewProvStreaming] = useState(false);
  const [newProvSendConvHeader, setNewProvSendConvHeader] = useState(false);
  const [newProvConvHeaderName, setNewProvConvHeaderName] = useState('X-River-Conversation-Id');
  const [newProvTemperature, setNewProvTemperature] = useState('0.7');
  const [newProvMaxTokens, setNewProvMaxTokens] = useState('2048');
  const [newProvEnableThinking, setNewProvEnableThinking] = useState<'omit' | 'false' | 'true'>('omit');
  const [newProvManualModel, setNewProvManualModel] = useState('');

  // Threshold & Post-Mortem local drafts
  const [over25Th, setOver25Th] = useState(0.52);
  const [bttsTh, setBttsTh] = useState(0.52);
  const [cardsTh, setCardsTh] = useState(0.52);
  const [attackerTh, setAttackerTh] = useState(0.5);
  const [shotsTh, setShotsTh] = useState(0.48);
  const [autoTuneEnabled, setAutoTuneEnabled] = useState(true);

  // Optional api-anything adapter local drafts
  const [aaEnabled, setAaEnabled] = useState(true);
  const [aaAutoDiscover, setAaAutoDiscover] = useState(true);
  const [aaAutoLearn, setAaAutoLearn] = useState(false);
  const [aaMaxCalls, setAaMaxCalls] = useState('12');
  const [aaRules, setAaRules] = useState<
    Array<{
      id: string;
      site: string;
      operation: string;
      allowedParams: string[];
      cacheMinutes: number;
      origin?: 'MANUAL' | 'AUTO_AGENT';
      purpose?: string;
      paused?: boolean;
      hitCount?: number;
      lastUsedAt?: string | null;
    }>
  >([]);
  const [aaDraftSite, setAaDraftSite] = useState('');
  const [aaDraftOp, setAaDraftOp] = useState('');
  const [aaDraftParams, setAaDraftParams] = useState('query');
  const [aaDraftCache, setAaDraftCache] = useState('60');
  const [aaTestPreview, setAaTestPreview] = useState<string | null>(null);
  const [aaTestParamVal, setAaTestParamVal] = useState('');

  // Owner Google Sign-In & Firestore Cloud Sync
  const [ownerUser, setOwnerUser] = useState<User | null>(null);
  const [cloudSyncSummary, setCloudSyncSummary] = useState<CloudSyncSummary | null>(null);
  const [unsyncedCount, setUnsyncedCount] = useState<number>(0);
  const cloudHydratedOnceRef = useRef(false);
  const ledgerFileInputRef = useRef<HTMLInputElement | null>(null);

  const syncFromPayload = (payload: AdminDashboardPayload) => {
    setAdminData(payload);
    setOver25Th(payload.settings.over25Threshold);
    setBttsTh(payload.settings.bttsThreshold);
    setCardsTh(payload.settings.cardsThreshold ?? 0.52);
    setAttackerTh(payload.settings.attackerThreshold ?? 0.5);
    setShotsTh(payload.settings.shotsThreshold ?? 0.48);
    setAutoTuneEnabled(payload.settings.autoTuneThresholdsEnabled !== false);
    setHasCustomPasscodeHint(Boolean(payload.hasCustomPasscode));
    if (payload.apiAnything) {
      setAaEnabled(Boolean(payload.apiAnything.enabled));
      setAaAutoDiscover(payload.apiAnything.autoDiscover !== false);
      setAaAutoLearn(Boolean(payload.apiAnything.autoLearn));
      setAaMaxCalls(String(payload.apiAnything.maxCallsPerRun ?? 12));
      setAaRules(payload.apiAnything.rules ?? []);
    }
  };

  const pushCurrentPublicToCloud = async (forceFull = false): Promise<CloudSyncSummary | null> => {
    if (!ownerUser) return null;
    try {
      const publicPayload = await fetchPublicDashboard();
      const summary = await syncPublicDashboardToFirestore(publicPayload, { forceFull });
      setCloudSyncSummary(summary);
      setUnsyncedCount(countUnsyncedCloudRecords(publicPayload).totalUnsynced);
      void syncPostMortemMemoryToCloud();
      return summary;
    } catch (err) {
      showError(err, 'Cloud sync interrupted', () => {
        void pushCurrentPublicToCloud(forceFull);
      });
      return null;
    }
  };

  const syncPostMortemMemoryToCloud = async (): Promise<boolean> => {
    if (!ownerUser) return false;
    try {
      const serverMem = await fetchPostMortemMemoryApi();
      const syncedAt = await savePostMortemMemoryToFirestore(
        serverMem.memory,
        serverMem.thresholds
      );
      setLastMemorySyncIso(syncedAt);
      return true;
    } catch (err) {
      console.warn('Auto Post-Mortem memory backup skipped:', err);
      return false;
    }
  };

  const restorePostMortemMemoryFromCloud = async (): Promise<AdminDashboardPayload | null> => {
    if (!ownerUser) return null;
    try {
      const cloud = await loadPostMortemMemoryFromFirestore();
      if (!cloud?.memory) return null;
      const merged = await mergePostMortemMemoryApi({
        memory: cloud.memory,
        thresholds: cloud.thresholds,
      });
      syncFromPayload(merged);
      setLastMemorySyncIso(cloud.updatedAt || new Date().toISOString());
      return merged;
    } catch (err) {
      console.warn('Auto Post-Mortem memory restore skipped:', err);
      return null;
    }
  };

  const syncModelLocksToCloud = async (): Promise<boolean> => {
    if (!ownerUser) {
      setLocksSyncStatus('LOCAL_ONLY');
      return false;
    }
    try {
      const snapshot = await fetchModelLocksApi();
      const syncedAt = await saveModelLocksToFirestore(snapshot);
      setLastLocksSyncIso(syncedAt);
      setLocksSyncStatus('SYNCED');
      return true;
    } catch (err) {
      console.warn('Model locks cloud sync failed:', err);
      setLocksSyncStatus('ERROR');
      return false;
    }
  };

  const restoreModelLocksFromCloud = async (): Promise<AdminDashboardPayload | null> => {
    if (!ownerUser) return null;
    try {
      const cloudLocks = await loadModelLocksFromFirestore();
      if (!cloudLocks) return null;
      const merged = await mergeModelLocksApi(cloudLocks);
      syncFromPayload(merged);
      setLastLocksSyncIso(cloudLocks.updatedAt || new Date().toISOString());
      setLocksSyncStatus('SYNCED');
      return merged;
    } catch (err) {
      console.warn('Auto model locks restore skipped:', err);
      return null;
    }
  };

  const autoBackupEncryptedVault = async (
    passcodeOverride?: string,
    opts?: { skipModelLocksSync?: boolean }
  ): Promise<boolean> => {
    const activePass = (passcodeOverride ?? sessionPasscodeRef.current ?? '').trim();
    if (!ownerUser) {
      setLocksSyncStatus('LOCAL_ONLY');
      return false;
    }
    void syncPostMortemMemoryToCloud();
    if (!opts?.skipModelLocksSync) {
      void syncModelLocksToCloud();
    }
    if (!activePass) return false;
    try {
      const envelope = await exportEncryptedVaultApi(activePass);
      await saveOwnerVaultToFirestore(envelope);
      setLastVaultSyncIso(envelope.updatedAt);
      return true;
    } catch (err) {
      console.warn('Auto vault backup skipped:', err);
      return false;
    }
  };

  const tryRestoreVaultFromCloud = async (passcodeToUse: string): Promise<AdminDashboardPayload | null> => {
    const envelope = await loadOwnerVaultFromFirestore();
    if (!envelope) return null;
    const restored = await restoreEncryptedVaultApi(passcodeToUse, envelope);
    syncFromPayload(restored);
    setLastVaultSyncIso(envelope.updatedAt);
    return restored;
  };

  useEffect(() => {
    return subscribeOwnerAuth((u) => setOwnerUser(u));
  }, []);

  const storedProviderKeysCountRef = useRef<number>(0);
  storedProviderKeysCountRef.current = adminData?.storedProviderKeysCount ?? 0;
  const restorePostMortemRef = useRef(restorePostMortemMemoryFromCloud);
  restorePostMortemRef.current = restorePostMortemMemoryFromCloud;
  const restoreModelLocksRef = useRef(restoreModelLocksFromCloud);
  restoreModelLocksRef.current = restoreModelLocksFromCloud;
  const tryRestoreVaultRef = useRef(tryRestoreVaultFromCloud);
  tryRestoreVaultRef.current = tryRestoreVaultFromCloud;
  const ownerUid = ownerUser?.uid ?? null;

  // Automatically hydrate server from cloud archive, restore Post-Mortem memory, and diff-sync any new settlements
  useEffect(() => {
    if (!ownerUid || !authenticated) return;
    let cancelled = false;
    (async () => {
      if (!cloudHydratedOnceRef.current) {
        cloudHydratedOnceRef.current = true;
        try {
          const hydrated = await hydrateServerFromCloudApi();
          if (!cancelled) {
            syncFromPayload(hydrated);
          }
        } catch {
          // Non-blocking: server falls back to local disk ledger
        }
      }

      await restorePostMortemRef.current();
      await restoreModelLocksRef.current();
      if (cancelled) return;

      if (storedProviderKeysCountRef.current === 0 && sessionPasscodeRef.current) {
        try {
          const restored = await tryRestoreVaultRef.current(sessionPasscodeRef.current);
          if (!cancelled && restored) {
            setBanner('Auto-restored encrypted API keys, custom providers & learning memory from cloud.');
          }
        } catch {
          // Non-blocking: passcode might differ from backup seal passcode
        }
      }

      try {
        const pub = await fetchPublicDashboard();
        if (cancelled) return;
        const delta = countUnsyncedCloudRecords(pub);
        setUnsyncedCount(delta.totalUnsynced);
        if (delta.totalUnsynced > 0) {
          const summary = await syncPublicDashboardToFirestore(pub, { forceFull: false });
          if (!cancelled) {
            setCloudSyncSummary(summary);
            const after = countUnsyncedCloudRecords(pub);
            setUnsyncedCount(after.totalUnsynced);
          }
        }
      } catch {
        // Non-blocking auto-sync check
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [ownerUid, authenticated]);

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
    const submittedPass = passphrase;
    try {
      const res = await loginAdmin(submittedPass, rememberDevice);
      if (!res.authenticated) {
        setAuthError(parseFriendlyError(res.error || 'Invalid owner passcode.', 'Unable to unlock'));
        return;
      }
      sessionPasscodeRef.current = submittedPass;
      setAuthenticated(true);
      setPassphrase('');
      const data = await fetchAdminState();
      syncFromPayload(data);
      // Auto-restore encrypted vault backup if container reset wiped stored provider keys
      if (ownerUser && (data.storedProviderKeysCount ?? 0) === 0) {
        try {
          const restored = await tryRestoreVaultFromCloud(submittedPass);
          if (restored) {
            setBanner('Auto-restored encrypted API keys & custom providers from your owner vault backup.');
          }
        } catch {
          // Non-blocking: passcode might differ from backup seal passcode
        }
      }
    } catch (err) {
      setAuthError(parseFriendlyError(err, 'Authentication failed'));
    } finally {
      setBusyAction(null);
    }
  };

  const handleLogout = async () => {
    sessionPasscodeRef.current = null;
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
      const inBackoff = Boolean(adminData?.authBackoffProviderIds?.includes(prov.id));
      const authWarn = classifyProviderAuthWarning(prov);
      return (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-mono-num">
          <span className="inline-flex items-center gap-1 font-bold text-[#e11d48]">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>{inBackoff ? 'Auth Backoff' : 'Error'}</span>
          </span>
          <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
          <span className="text-[var(--text-secondary)]">{sourceLabel}</span>
          {authWarn && (
            <span className="w-full text-[10px] font-sans text-amber-700 dark:text-amber-300 mt-0.5">
              {authWarn}
            </span>
          )}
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
        className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[10px] font-mono-num text-[var(--text-muted)]"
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
              className="w-11 h-11 rounded-2xl flex items-center justify-center"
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
            className="rounded-xl px-3.5 py-2.5 text-[11px] text-[var(--text-secondary)] leading-relaxed"
            style={{ background: 'var(--surface-subtle)' }}
          >
            {hasCustomPasscodeHint
              ? 'Enter your saved custom owner passcode, or your configured AI Studio Secret (ADMIN_PASSCODE) if set, to unlock.'
              : 'Enter your AI Studio Secret (ADMIN_PASSCODE). If no custom passcode is saved yet, ADMIN_PASSCODE must be configured on the server.'}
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
              className="w-full px-3.5 py-2.5 rounded-xl text-sm text-[var(--text-primary)] focus:outline-none"
              style={{ background: 'var(--surface-subtle)' }}
            />
          </div>

          <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={rememberDevice}
              onChange={(e) => setRememberDevice(e.target.checked)}
              className="accent-[var(--accent)]"
            />
            <span>Keep me signed in on this device for 30 days</span>
          </label>

          {authError && (
            <ErrorNotice
              error={authError}
              onDismiss={() => setAuthError(null)}
              showTechnicalDetails={false}
            />
          )}

          <div className="flex items-center justify-between gap-3 pt-1">
            <button
              type="button"
              onClick={onExitPublic}
              className="px-4 min-h-[44px] rounded-xl text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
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
    <div className="max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 xl:px-10 py-6 space-y-6">
      {/* Admin Top Header */}
      <header className="pitch-glass-card rounded-3xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div
            className="w-10 h-10 rounded-2xl flex items-center justify-center"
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
                const cloudNote = cloudSynced
                  ? ` Cloud sync: ${cloudSynced.predictionsSynced} new/updated picks${cloudSynced.skippedUnchanged ? ` (${cloudSynced.skippedUnchanged} already synced)` : ''}.`
                  : '';
                setBanner(
                  s
                    ? `Pipeline completed: ${s.fetchedFixtures} fetched${s.flashscoreFixtures ? ` (${s.flashscoreFixtures} Flashscore.mobi)` : ''}, ${s.shortlistedCount} shortlisted, ${s.verifiedCount} goals, ${s.cardVerifiedCount ?? 0} cards, ${s.attackerVerifiedCount ?? 0} G/A, ${s.shotsVerifiedCount ?? 0} 2+ SoT, ${s.combinationsBuilt} slips built.${cloudNote}`
                    : 'Pipeline run finished.'
                );
              } catch (err: unknown) {
                showError(err, 'Pipeline run failed');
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
              } catch (err: unknown) {
                showError(err, 'Settlement pass failed');
              } finally {
                setBusyAction(null);
              }
            }}
            className="inline-flex items-center gap-1.5 px-3.5 min-h-[40px] rounded-xl text-xs font-semibold text-[var(--text-primary)] cursor-pointer"
            style={{ background: 'var(--surface-subtle)' }}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${busyAction === 'settle' ? 'animate-spin' : ''}`} />
            Settle Results
          </button>

          <button
            type="button"
            onClick={onExitPublic}
            className="px-3.5 min-h-[40px] rounded-xl text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            Public Site
          </button>

          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex items-center gap-1.5 px-3.5 min-h-[40px] rounded-xl bg-rose-500/10 text-xs font-semibold text-rose-500 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Lock
          </button>
        </div>
      </header>

      {banner && (
        <div
          className="rounded-2xl px-4 py-3 text-xs font-medium text-[var(--text-primary)] flex items-center justify-between gap-3"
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
              Sign in with <span className="font-mono-num">{OWNER_EMAIL}</span> so every run, settled result, and all-market learning calibration stays permanently preserved across restarts and live deployments.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {ownerUser ? (
              <>
                <span
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-mono-num font-bold text-[var(--accent)]"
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
                      const summary = await syncPublicDashboardToFirestore(pub, { forceFull: false });
                      setCloudSyncSummary(summary);
                      setUnsyncedCount(countUnsyncedCloudRecords(pub).totalUnsynced);
                      await syncPostMortemMemoryToCloud();
                      setBanner(
                        summary.predictionsSynced +
                          summary.cardPredictionsSynced +
                          summary.attackerPredictionsSynced +
                          summary.combinationsSynced +
                          summary.fixturesSynced ===
                          0
                          ? `Cloud archive is already up to date (${summary.skippedUnchanged ?? 0} unchanged records skipped).`
                          : `Synced ${summary.predictionsSynced} picks, ${summary.cardPredictionsSynced} cards, ${summary.attackerPredictionsSynced} G/A & SoT, ${summary.combinationsSynced} slips & ${summary.fixturesSynced} fixtures (${summary.skippedUnchanged ?? 0} unchanged skipped).`
                      );
                    } catch (err: unknown) {
                      showError(err, 'Cloud sync failed');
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
                  disabled={busyAction !== null}
                  onClick={async () => {
                    setBusyAction('cloud_full_sync');
                    try {
                      const pub = await fetchPublicDashboard();
                      const summary = await syncPublicDashboardToFirestore(pub, { forceFull: true });
                      setCloudSyncSummary(summary);
                      setUnsyncedCount(countUnsyncedCloudRecords(pub).totalUnsynced);
                      await syncPostMortemMemoryToCloud();
                      setBanner(
                        `Full re-sync complete: ${summary.predictionsSynced} picks, ${summary.cardPredictionsSynced} cards, ${summary.attackerPredictionsSynced} G/A & SoT, ${summary.combinationsSynced} slips & ${summary.fixturesSynced} fixtures written to Firestore.`
                      );
                    } catch (err: unknown) {
                      showError(err, 'Full cloud re-sync failed');
                    } finally {
                      setBusyAction(null);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3 min-h-[38px] rounded-xl text-xs font-semibold text-[var(--text-primary)] cursor-pointer disabled:opacity-60"
                  style={{ background: 'var(--surface-subtle)' }}
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${busyAction === 'cloud_full_sync' ? 'animate-spin' : ''}`} />
                  {busyAction === 'cloud_full_sync' ? 'Re-Syncing...' : 'Full Re-Sync'}
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await signOutOwner();
                    setBanner('Signed out of Google Cloud Sync.');
                  }}
                  className="px-3 min-h-[38px] rounded-xl text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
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
                    const hydrated = await hydrateServerFromCloudApi().catch(() => null);
                    if (hydrated) syncFromPayload(hydrated);
                    const pub = await fetchPublicDashboard();
                    const summary = await syncPublicDashboardToFirestore(pub, { forceFull: false });
                    setCloudSyncSummary(summary);
                    setUnsyncedCount(countUnsyncedCloudRecords(pub).totalUnsynced);
                    setBanner(
                      `Google Cloud Sync active for ${u.email}. Hydrated archive & synced ${summary.predictionsSynced} picks, ${summary.cardPredictionsSynced} cards, ${summary.attackerPredictionsSynced} G/A & SoT & ${summary.combinationsSynced} special slips.`
                    );
                  } catch (err: unknown) {
                    showError(err, 'Google Sign-In failed');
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

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono-num text-[var(--text-muted)] pt-2">
          <span>
            Vault keys stored: <strong className="text-[var(--text-primary)]">{adminData?.storedProviderKeysCount ?? 0}</strong>
            {lastVaultSyncIso ? ` · Vault synced: ${formatLocalDateTime(lastVaultSyncIso)}` : ''}
            {lastMemorySyncIso ? ` · Memory synced: ${formatLocalDateTime(lastMemorySyncIso)}` : ''}
            {ownerUser ? ` · Pending diff: ${unsyncedCount}` : ''}
            {cloudSyncSummary ? ` · Last push: ${cloudSyncSummary.predictionsSynced} picks, ${cloudSyncSummary.cardPredictionsSynced} cards, ${cloudSyncSummary.attackerPredictionsSynced} G/A` : ''}
          </span>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={async () => {
                setBusyAction('cloud_hydrate');
                try {
                  const res = await hydrateServerFromCloudApi();
                  syncFromPayload(res);
                  const h = res.cloudHydrationResult;
                  setBanner(
                    h
                      ? `Server restored from Firestore: ${h.restoredPredictions} picks, ${h.restoredCards} cards, ${h.restoredAttackers} G/A & SoT, ${h.restoredCombinations} slips & ${h.restoredFixtures} fixtures.`
                      : 'Server hydrated from Firestore cloud archive.'
                  );
                } catch (err: unknown) {
                  showError(err, 'Server cloud hydration failed');
                } finally {
                  setBusyAction(null);
                }
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11px] font-semibold text-[var(--text-primary)] cursor-pointer disabled:opacity-50"
              style={{ background: 'var(--surface-subtle)' }}
            >
              <CloudDownload className="w-3.5 h-3.5" />
              {busyAction === 'cloud_hydrate' ? 'Restoring Server...' : 'Restore Server from Cloud'}
            </button>

            <button
              type="button"
              disabled={busyAction !== null}
              onClick={async () => {
                setBusyAction('ledger_export');
                try {
                  const snapshot = await exportLedgerSnapshotApi();
                  const blob = new Blob([JSON.stringify(snapshot, null, 2)], {
                    type: 'application/json',
                  });
                  const url = URL.createObjectURL(blob);
                  const link = document.createElement('a');
                  link.href = url;
                  link.download = `pitchiq-permanent-ledger-${new Date().toISOString().slice(0, 10)}.json`;
                  document.body.appendChild(link);
                  link.click();
                  link.remove();
                  URL.revokeObjectURL(url);
                  setBanner('Exported full permanent ledger backup JSON.');
                } catch (err: unknown) {
                  showError(err, 'Ledger export failed');
                } finally {
                  setBusyAction(null);
                }
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11px] font-semibold text-[var(--text-primary)] cursor-pointer disabled:opacity-50"
              style={{ background: 'var(--surface-subtle)' }}
            >
              <Download className="w-3.5 h-3.5" />
              {busyAction === 'ledger_export' ? 'Exporting...' : 'Export Ledger JSON'}
            </button>

            <input
              ref={ledgerFileInputRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file) return;
                setBusyAction('ledger_import');
                try {
                  const rawText = await file.text();
                  const parsed = JSON.parse(rawText);
                  const res = await importLedgerSnapshotApi(parsed);
                  syncFromPayload(res);
                  const imp = res.ledgerImportResult;
                  if (ownerUser) {
                    void pushCurrentPublicToCloud(false);
                  }
                  setBanner(
                    imp
                      ? `Imported cold-storage ledger: ${imp.importedPredictions} picks, ${imp.importedCards} cards, ${imp.importedAttackers} G/A & SoT, ${imp.importedCombinations} slips & ${imp.importedFixtures} fixtures.`
                      : 'Permanent ledger snapshot imported and merged.'
                  );
                } catch (err: unknown) {
                  showError(err, 'Ledger import failed');
                } finally {
                  setBusyAction(null);
                }
              }}
            />

            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => ledgerFileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11px] font-semibold text-[var(--text-primary)] cursor-pointer disabled:opacity-50"
              style={{ background: 'var(--surface-subtle)' }}
            >
              <Upload className="w-3.5 h-3.5" />
              {busyAction === 'ledger_import' ? 'Importing...' : 'Import Ledger JSON'}
            </button>
          </div>
        </div>

        {ownerUser && (
          <div
            className="rounded-2xl p-3.5 flex flex-wrap items-center gap-2.5"
            style={{ background: 'var(--surface-subtle)' }}
          >
            <div className="flex-1 min-w-[200px] text-[11px] text-[var(--text-secondary)]">
              <strong className="text-[var(--text-primary)]">Encrypted Key &amp; Provider Vault Backup</strong>.{' '}
              Sealed with AES-256-GCM using your owner passcode inside private Firestore{' '}
              <span className="font-mono-num">owner_vault/current</span>. Only your Google account can access it.
            </div>
            {!sessionPasscodeRef.current && (
              <input
                type="password"
                value={vaultPasscodeDraft}
                onChange={(e) => setVaultPasscodeDraft(e.target.value)}
                placeholder="Passcode to seal/unseal"
                className="px-3 py-1.5 rounded-xl text-xs text-[var(--text-primary)]"
                style={{ background: 'var(--card-bg)' }}
              />
            )}
            <button
              type="button"
              disabled={busyAction !== null || !(sessionPasscodeRef.current || vaultPasscodeDraft.trim())}
              onClick={async () => {
                const pw = (sessionPasscodeRef.current || vaultPasscodeDraft).trim();
                if (!pw) return;
                setBusyAction('vault_export');
                try {
                  const envelope = await exportEncryptedVaultApi(pw);
                  await saveOwnerVaultToFirestore(envelope);
                  setLastVaultSyncIso(envelope.updatedAt);
                  setVaultPasscodeDraft('');
                  setBanner(
                    `Encrypted vault backed up (${envelope.providerCount} keys, ${envelope.customProviderCount} custom providers).`
                  );
                } catch (err: unknown) {
                  showError(err, 'Vault backup failed');
                } finally {
                  setBusyAction(null);
                }
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold text-[var(--accent)] cursor-pointer disabled:opacity-50"
              style={{ background: 'var(--accent-soft)' }}
            >
              <CloudUpload className="w-3.5 h-3.5" />
              {busyAction === 'vault_export' ? 'Sealing...' : 'Sync Vault Backup'}
            </button>
            <button
              type="button"
              disabled={busyAction !== null || !(sessionPasscodeRef.current || vaultPasscodeDraft.trim())}
              onClick={async () => {
                const pw = (sessionPasscodeRef.current || vaultPasscodeDraft).trim();
                if (!pw) return;
                setBusyAction('vault_restore');
                try {
                  const envelope = await loadOwnerVaultFromFirestore();
                  if (!envelope) {
                    setBanner('No encrypted vault backup found yet in owner_vault/current.');
                    return;
                  }
                  const res = await restoreEncryptedVaultApi(pw, envelope);
                  syncFromPayload(res);
                  setLastVaultSyncIso(envelope.updatedAt);
                  setVaultPasscodeDraft('');
                  setBanner(
                    `Restored ${res.vaultRestoreResult?.restoredKeys ?? 0} keys and ${res.vaultRestoreResult?.restoredCustomProviders ?? 0} custom providers from encrypted backup.`
                  );
                } catch (err: unknown) {
                  showError(err, 'Vault restore failed');
                } finally {
                  setBusyAction(null);
                }
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold text-[var(--text-primary)] cursor-pointer disabled:opacity-50"
              style={{ background: 'var(--card-bg)' }}
            >
              <CloudDownload className="w-3.5 h-3.5" />
              {busyAction === 'vault_restore' ? 'Restoring...' : 'Restore Vault'}
            </button>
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
              without touching environment variables. Configure ADMIN_PASSCODE in server secrets if
              you want an environment recovery key.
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
            className="sm:col-span-4 px-3.5 py-2 rounded-xl text-xs text-[var(--text-primary)]"
            style={{ background: 'var(--surface-subtle)' }}
          />
          <input
            type="password"
            value={newPasscodeDraft}
            onChange={(e) => setNewPasscodeDraft(e.target.value)}
            placeholder="New custom passcode (min 6 chars)"
            className="sm:col-span-4 px-3.5 py-2 rounded-xl text-xs text-[var(--text-primary)]"
            style={{ background: 'var(--surface-subtle)' }}
          />
          <div className="sm:col-span-4 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busyAction !== null || !currentPasscodeDraft.trim() || newPasscodeDraft.trim().length < 6}
              onClick={async () => {
                setBusyAction('passcode');
                try {
                  const nextPw = newPasscodeDraft.trim();
                  const res = await updateAdminPasscodeApi({
                    currentPasscode: currentPasscodeDraft,
                    newPasscode: nextPw,
                  });
                  sessionPasscodeRef.current = nextPw;
                  syncFromPayload(res);
                  setCurrentPasscodeDraft('');
                  setNewPasscodeDraft('');
                  const vaulted = await autoBackupEncryptedVault(nextPw);
                  setBanner(
                    `Owner passcode updated and session bearer token rotated.${vaulted ? ' Re-encrypted vault backup uploaded.' : ''}`
                  );
                } catch (err: unknown) {
                  showError(err, 'Passcode update failed');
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
                    showError(err, 'Passcode reset failed');
                  } finally {
                    setBusyAction(null);
                  }
                }}
                className="px-3 py-2 rounded-xl text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer disabled:opacity-50"
                style={{ background: 'var(--surface-subtle)' }}
              >
                Use Secret
              </button>
            )}
          </div>
        </div>

        {/* Scheduled Midnight Cron Webhook Secret */}
        <div
          className="pt-4 mt-2 space-y-3 border-t"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-xs font-display font-bold text-[var(--text-primary)]">
                Scheduled Midnight Cron Key (x-cron-secret)
              </div>
              <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                Paste the exact key you configured in cron-job.org under header{' '}
                <span className="font-mono-num text-[var(--text-secondary)]">x-cron-secret</span>.
                Stored only as a one-way server hash and never shown again.
              </p>
            </div>
            <div className="text-[11px] font-mono-num text-[var(--text-muted)]">
              {adminData?.cronSecretSource === 'custom'
                ? `Custom scrypt cron key active${
                    adminData.cronSecretUpdatedAt
                      ? ` (${formatLocalDateTime(adminData.cronSecretUpdatedAt)})`
                      : ''
                  }`
                : adminData?.cronSecretSource === 'env'
                  ? 'Using AI Studio Secret (CRON_SECRET)'
                  : 'Not configured yet'}
            </div>
          </div>

          <div
            className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-xl"
            style={{ background: 'var(--surface-subtle)' }}
          >
            <div className="min-w-0 flex-1">
              <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                Webhook URL (POST)
              </div>
              <div className="text-xs font-mono-num text-[var(--text-primary)] truncate">
                https://pitch-iq.ai.studio/api/cron/midnight-run
              </div>
            </div>
            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(
                    'https://pitch-iq.ai.studio/api/cron/midnight-run'
                  );
                  setCopiedCronUrl(true);
                  setTimeout(() => setCopiedCronUrl(false), 2000);
                } catch {
                  setBanner('Copy failed — select https://pitch-iq.ai.studio/api/cron/midnight-run manually.');
                }
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer shrink-0"
              style={{ background: 'var(--surface-card)' }}
            >
              {copiedCronUrl ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  Copy URL
                </>
              )}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center">
            <input
              type="password"
              autoComplete="new-password"
              value={cronSecretDraft}
              onChange={(e) => setCronSecretDraft(e.target.value)}
              placeholder="Paste your x-cron-secret key (min 12 chars, no spaces)"
              className="sm:col-span-8 px-3.5 py-2 rounded-xl text-xs text-[var(--text-primary)]"
              style={{ background: 'var(--surface-subtle)' }}
            />
            <div className="sm:col-span-4 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={
                  busyAction !== null ||
                  cronSecretDraft.trim().length < 12 ||
                  /\s/.test(cronSecretDraft.trim())
                }
                onClick={async () => {
                  setBusyAction('cron_secret');
                  try {
                    const res = await updateCronSecretApi({ cronSecret: cronSecretDraft.trim() });
                    syncFromPayload(res);
                    setCronSecretDraft('');
                    setBanner(
                      'Cron key saved securely on the server. Also add it as CRON_SECRET in AI Studio Settings → Secrets to keep it across full redeploys.'
                    );
                  } catch (err: unknown) {
                    showError(err, 'Cron key save failed');
                  } finally {
                    setBusyAction(null);
                  }
                }}
                className="flex-1 px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50"
                style={{ background: 'var(--accent)', color: 'var(--accent-contrast)' }}
              >
                Save Cron Key
              </button>

              {adminData?.cronSecretSource === 'custom' && (
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={async () => {
                    setBusyAction('reset_cron_secret');
                    try {
                      const res = await updateCronSecretApi({ resetToEnvSecret: true });
                      syncFromPayload(res);
                      setCronSecretDraft('');
                      setBanner('Cleared custom cron key (falls back to AI Studio Secret CRON_SECRET if set).');
                    } catch (err: unknown) {
                      showError(err, 'Cron key clear failed');
                    } finally {
                      setBusyAction(null);
                    }
                  }}
                  className="px-3 py-2 rounded-xl text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer disabled:opacity-50"
                  style={{ background: 'var(--surface-subtle)' }}
                >
                  Clear
                </button>
              )}
            </div>
          </div>

          <p className="text-[11px] text-[var(--text-muted)]">
            For persistence across full redeploys, also set{' '}
            <span className="font-mono-num text-[var(--text-secondary)]">CRON_SECRET</span> in AI
            Studio Settings → Secrets.
          </p>
        </div>
      </section>

      {/* Automation Schedule & Quota Meters */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <section className="lg:col-span-5 pitch-glass-card rounded-3xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-display font-bold text-[var(--text-primary)]">
              <Sliders className="w-4 h-4 text-[var(--accent)]" />
              Automation &amp; Threshold Controls
            </div>
            <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={adminData?.settings.automationEnabled ?? true}
                onChange={async (e) => {
                  try {
                    const res = await updatePipelineSettingsApi({
                      automationEnabled: e.target.checked,
                    });
                    syncFromPayload(res);
                  } catch (err: unknown) {
                    showError(err, 'Failed to update auto-run schedule');
                  }
                }}
                className="accent-[var(--accent)]"
              />
              <span>Midnight Auto-Run</span>
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <div
              className="rounded-2xl p-3"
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
              className="rounded-2xl p-3"
              style={{ background: 'var(--surface-subtle)' }}
            >
              <div className="text-[var(--text-muted)]">Next Scheduled</div>
              <div className="font-mono-num font-bold text-[var(--accent)] mt-1">
                {adminData?.settings.nextScheduledRunIso
                  ? formatLocalDateTime(adminData.settings.nextScheduledRunIso)
                  : '00:00'}
              </div>
            </div>
            <div
              className="rounded-2xl p-3"
              style={{ background: 'var(--surface-subtle)' }}
            >
              <div className="text-[var(--text-muted)]">Goals Checkpointed</div>
              <div className="font-mono-num font-bold text-[var(--text-primary)] mt-1">
                {adminData?.settings.lastGoalsRunIso
                  ? formatLocalDateTime(adminData.settings.lastGoalsRunIso)
                  : 'Pending run'}
              </div>
            </div>
            <div
              className="rounded-2xl p-3"
              style={{ background: 'var(--surface-subtle)' }}
            >
              <div className="text-[var(--text-muted)]">Player Sync / Slate</div>
              <div className="font-mono-num font-bold text-[var(--text-primary)] mt-1">
                {adminData?.settings.lastPlayerRunIso
                  ? formatLocalDateTime(adminData.settings.lastPlayerRunIso)
                  : 'Pending'}
                {adminData?.lastScheduledRunDateUtc3 ? ` · ${adminData.lastScheduledRunDateUtc3}` : ''}
              </div>
            </div>
          </div>

          {(adminData?.missedSlateAlert ||
            (adminData?.authBackoffProviderIds?.length ?? 0) > 0 ||
            (adminData?.overdueScheduledFixturesCount ?? 0) > 0) && (
            <div className="rounded-2xl p-3.5 bg-amber-500/10 text-xs space-y-1.5 text-amber-800 dark:text-amber-200">
              {adminData?.missedSlateAlert && (
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                  <div>
                    <span className="font-bold">Missed Slate ({adminData.missedSlateAlert.missedDateUtc3}): </span>
                    <span>{adminData.missedSlateAlert.reason}</span>
                  </div>
                </div>
              )}
              {(adminData?.authBackoffProviderIds?.length ?? 0) > 0 && (
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                  <div>
                    <span className="font-bold">Auth Backoff Active: </span>
                    <span>
                      {(adminData?.authBackoffProviderIds ?? [])
                        .map((id) => adminData?.providers.find((p) => p.id === id)?.name || id)
                        .join(', ')}{' '}
                      skipped until keys are updated or re-tested.
                    </span>
                  </div>
                </div>
              )}
              {(adminData?.overdueScheduledFixturesCount ?? 0) > 0 && (
                <div className="text-[11px] font-mono-num">
                  Overdue un-settled fixtures past 18h window: {adminData?.overdueScheduledFixturesCount}
                </div>
              )}
            </div>
          )}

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

            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="font-semibold text-[var(--text-secondary)]">Cards Min Prob</span>
                <span className="font-mono-num font-bold text-[var(--accent)]">
                  {Math.round(cardsTh * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.45}
                max={0.8}
                step={0.01}
                value={cardsTh}
                onChange={(e) => setCardsTh(Number(e.target.value))}
                className="w-full accent-[var(--accent)]"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="font-semibold text-[var(--text-secondary)]">Score / Assist Min Prob</span>
                <span className="font-mono-num font-bold text-[var(--accent)]">
                  {Math.round(attackerTh * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.45}
                max={0.8}
                step={0.01}
                value={attackerTh}
                onChange={(e) => setAttackerTh(Number(e.target.value))}
                className="w-full accent-[var(--accent)]"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="font-semibold text-[var(--text-secondary)]">2+ Shots OT Min Prob</span>
                <span className="font-mono-num font-bold text-[var(--accent)]">
                  {Math.round(shotsTh * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.4}
                max={0.8}
                step={0.01}
                value={shotsTh}
                onChange={(e) => setShotsTh(Number(e.target.value))}
                className="w-full accent-[var(--accent)]"
              />
            </div>

            <button
              type="button"
              onClick={async () => {
                setBusyAction('thresholds');
                try {
                  const res = await updatePipelineSettingsApi({
                    over25Threshold: over25Th,
                    bttsThreshold: bttsTh,
                    cardsThreshold: cardsTh,
                    attackerThreshold: attackerTh,
                    shotsThreshold: shotsTh,
                  });
                  syncFromPayload(res);
                  void autoBackupEncryptedVault();
                  setBanner('Probability thresholds saved.');
                } catch (err: unknown) {
                  showError(err, 'Failed to save thresholds');
                } finally {
                  setBusyAction(null);
                }
              }}
              className="w-full py-2 rounded-xl text-xs font-bold text-[var(--accent)] cursor-pointer"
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
              {adminData?.fixturesCount ?? 0} fixtures · {adminData?.predictionsCount ?? 0} picks · {adminData?.cardPredictionsCount ?? 0} cards · {adminData?.attackerPredictionsCount ?? 0} G/A
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {(adminData?.quotas ?? []).map((q) => {
              const pct = Math.min(100, Math.round((q.used / Math.max(1, q.limit)) * 100));
              return (
                <div
                  key={q.id}
                  className="rounded-2xl p-3.5 space-y-2"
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

      {/* Active Coordinator Slate Matrix (Owner-Only) */}
      {adminData?.coordinatorSummary && (
        <section className="pitch-glass-card rounded-3xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2 text-sm font-display font-bold text-[var(--text-primary)]">
                <Activity className="w-4 h-4 text-[var(--accent)]" />
                Coordinator Daily Slate Matrix
              </div>
              <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                Date {adminData.coordinatorSummary.todayUtc3} (UTC+3) · {adminData.coordinatorSummary.activeCompetitionsCount} active competitions tracked
              </p>
            </div>
            <span className="font-mono-num text-[11px] font-bold text-[var(--accent)]">
              API-Football Reserve: {adminData.coordinatorSummary.apiFootballRemaining} left
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
            {[
              { label: 'Fetched', val: adminData.coordinatorSummary.totalFetched },
              { label: 'Scored', val: adminData.coordinatorSummary.scoredCount },
              { label: 'Shortlisted', val: adminData.coordinatorSummary.shortlistedCount },
              { label: 'Goals Ver.', val: adminData.coordinatorSummary.verifiedGoals },
              { label: 'Cards Ver.', val: adminData.coordinatorSummary.verifiedCards },
              { label: 'G/A Ver.', val: adminData.coordinatorSummary.verifiedAttackers },
              { label: '2+ SoT Ver.', val: adminData.coordinatorSummary.verifiedShots },
            ].map((item) => (
              <div
                key={item.label}
                className="rounded-2xl p-3 text-center"
                style={{ background: 'var(--surface-subtle)' }}
              >
                <div className="font-mono-num text-base font-extrabold text-[var(--text-primary)]">
                  {item.val}
                </div>
                <div className="text-[10px] font-semibold text-[var(--text-muted)]">
                  {item.label}
                </div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-[11px]">
            <div className="rounded-2xl p-3 space-y-1" style={{ background: 'var(--surface-subtle)' }}>
              <div className="font-bold text-[var(--text-primary)]">By Competition Tier</div>
              <div className="font-mono-num text-[var(--text-secondary)]">
                T1: {adminData.coordinatorSummary.byTier.T1 ?? 0} · T2: {adminData.coordinatorSummary.byTier.T2 ?? 0} · T3: {adminData.coordinatorSummary.byTier.T3 ?? 0} · T4: {adminData.coordinatorSummary.byTier.T4 ?? 0} · T5: {adminData.coordinatorSummary.byTier.T5 ?? 0}
              </div>
            </div>
            <div className="rounded-2xl p-3 space-y-1" style={{ background: 'var(--surface-subtle)' }}>
              <div className="font-bold text-[var(--text-primary)]">By Kickoff Window (UTC+3)</div>
              <div className="font-mono-num text-[var(--text-secondary)]">
                Early: {adminData.coordinatorSummary.byWindow.EARLY ?? 0} · Mid: {adminData.coordinatorSummary.byWindow.MIDDAY ?? 0} · Prime: {adminData.coordinatorSummary.byWindow.PRIME ?? 0} · Late: {adminData.coordinatorSummary.byWindow.LATE ?? 0} · Next: {adminData.coordinatorSummary.byWindow.HORIZON ?? 0}
              </div>
            </div>
            <div className="rounded-2xl p-3 space-y-1" style={{ background: 'var(--surface-subtle)' }}>
              <div className="font-bold text-[var(--text-primary)]">Stats Basis &amp; Pool Spend</div>
              <div className="font-mono-num text-[var(--text-secondary)]">
                Std: {adminData.coordinatorSummary.byStatsBasis.LEAGUE_STANDINGS ?? 0} · Cross: {adminData.coordinatorSummary.byStatsBasis.CROSS_COMP_CACHE ?? 0} · Form: {adminData.coordinatorSummary.byStatsBasis.RECENT_FORM ?? 0} · Prior: {adminData.coordinatorSummary.byStatsBasis.LEAGUE_PRIOR_WITH_NEWS ?? 0}
              </div>
              <div className="font-mono-num text-[10px] text-[var(--text-muted)]">
                Pool spent — Standings: {adminData.coordinatorSummary.quotaStandingsSpent} · Form: {adminData.coordinatorSummary.quotaFormSpent} · Crests: {adminData.coordinatorSummary.quotaCrestSpent}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-[11px]">
            <div className="rounded-2xl p-3 space-y-1" style={{ background: 'var(--surface-subtle)' }}>
              <div className="font-bold text-[var(--text-primary)]">Flashscore.mobi Zero-Quota Telemetry</div>
              <div className="font-mono-num text-[var(--text-secondary)]">
                Matches: {adminData.coordinatorSummary.flashscoreCount ?? 0} · Standings: {adminData.coordinatorSummary.standingsTablesLoaded ?? 0} · H2H Form: {adminData.coordinatorSummary.h2hEnrichedCount ?? 0} · Lineups: {adminData.coordinatorSummary.lineupsEnrichedCount ?? 0}
              </div>
              {adminData.coordinatorSummary.over25ThresholdActive != null && (
                <div className="font-mono-num text-[10px] text-[var(--text-muted)]">
                  Active thresholds — O2.5: {Math.round(adminData.coordinatorSummary.over25ThresholdActive * 100)}% · BTTS: {Math.round((adminData.coordinatorSummary.bttsThresholdActive ?? 0.52) * 100)}% (auto-tune max 58%)
                </div>
              )}
            </div>
            {adminData.coordinatorSummary.funnelDropoffs && (
              <div className="rounded-2xl p-3 space-y-1" style={{ background: 'var(--surface-subtle)' }}>
                <div className="font-bold text-[var(--text-primary)]">Funnel Drop-Off Diagnostics</div>
                <div className="font-mono-num text-[var(--text-secondary)]">
                  Status: {adminData.coordinatorSummary.funnelDropoffs.skippedNonScheduled} · T5: {adminData.coordinatorSummary.funnelDropoffs.skippedTier5} · No Stats: {adminData.coordinatorSummary.funnelDropoffs.skippedMissingStats} · &lt;Th: {adminData.coordinatorSummary.funnelDropoffs.belowThreshold}
                </div>
                <div className="font-mono-num text-[10px] text-[var(--text-muted)]">
                  Odds Band: {adminData.coordinatorSummary.funnelDropoffs.outsideOddsBand} · Edge Rej: {adminData.coordinatorSummary.funnelDropoffs.rejectedEdge} · Critic Rej: {adminData.coordinatorSummary.funnelDropoffs.rejectedCritics}
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      {/* Multi-Source Intelligence Hub & FotMob Circuit Breaker (Owner-Only) */}
      {adminData?.fotmobHealth && (
        <section className="pitch-glass-card rounded-3xl p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 text-sm font-display font-bold text-[var(--text-primary)]">
                <Shield className="w-4 h-4 text-[var(--accent)]" />
                Multi-Source Intelligence Hub (FotMob &amp; Fallbacks)
              </div>
              <p className="text-[11px] text-[var(--text-muted)] mt-0.5 max-w-2xl">
                Polite public FotMob SSR pages serve all 15 agents. If any human-verification gate or rate limit appears, it skips immediately without bypassing and falls back to Tavily indexed search, Flashscore.mobi, and API-Football.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span
                className="px-2.5 py-1 rounded-full text-[10px] font-bold tracking-wide"
                style={{
                  background:
                    adminData.fotmobHealth.status === 'ACTIVE'
                      ? 'rgba(16,185,129,0.16)'
                      : adminData.fotmobHealth.status === 'PAUSED'
                        ? 'var(--surface-subtle)'
                        : 'rgba(245,158,11,0.18)',
                  color:
                    adminData.fotmobHealth.status === 'ACTIVE'
                      ? '#34d399'
                      : adminData.fotmobHealth.status === 'PAUSED'
                        ? 'var(--text-muted)'
                        : '#fbbf24',
                }}
              >
                {adminData.fotmobHealth.status === 'ACTIVE'
                  ? 'FotMob Active'
                  : adminData.fotmobHealth.status === 'PAUSED'
                    ? 'FotMob Paused'
                    : adminData.fotmobHealth.status === 'CHALLENGE_SKIPPED'
                      ? `Challenge Skipped (${adminData.fotmobHealth.cooldownRemainingMinutes}m cooldown)`
                      : `Cooldown (${adminData.fotmobHealth.cooldownRemainingMinutes}m)`}
              </span>
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={async () => {
                  setBusyAction('fotmob_toggle');
                  try {
                    const next = !adminData.fotmobHealth?.enabled;
                    const res = await toggleFotMobEnabledApi(next);
                    syncFromPayload(res);
                    setBanner(next ? 'FotMob public SSR access resumed.' : 'FotMob paused; using Tavily, Flashscore.mobi, and API-Football.');
                  } catch (err: unknown) {
                    showError(err, 'Failed to toggle FotMob');
                  } finally {
                    setBusyAction(null);
                  }
                }}
                className="px-3 py-1.5 rounded-xl text-[11px] font-semibold text-[var(--text-primary)] cursor-pointer disabled:opacity-50"
                style={{ background: 'var(--surface-subtle)' }}
              >
                {adminData.fotmobHealth.enabled ? 'Pause FotMob' : 'Resume FotMob'}
              </button>
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={async () => {
                  setBusyAction('fotmob_reset');
                  try {
                    const res = await resetFotMobCooldownApi();
                    syncFromPayload(res);
                    setBanner('FotMob cooldown reset. Next run will perform a single cautious probe.');
                  } catch (err: unknown) {
                    showError(err, 'Failed to reset cooldown');
                  } finally {
                    setBusyAction(null);
                  }
                }}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-[11px] font-bold text-[var(--accent)] cursor-pointer disabled:opacity-50"
                style={{ background: 'var(--accent-soft)' }}
              >
                <RotateCcw className="w-3 h-3" />
                Reset Cooldown
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
            {[
              { label: 'League SSR', val: adminData.fotmobHealth.leaguePagesLoaded },
              { label: 'Match SSR', val: adminData.fotmobHealth.matchPagesLoaded },
              { label: 'Matched Fx', val: adminData.coordinatorSummary?.fotmobMatchedCount ?? 0 },
              { label: 'Gates Skipped', val: adminData.fotmobHealth.challengesSkipped },
              { label: 'Tavily Fallback', val: adminData.fotmobHealth.tavilyFallbacks },
              { label: 'FS / AF Fallback', val: adminData.fotmobHealth.flashscoreFallbacks + adminData.fotmobHealth.apiFootballFallbacks },
            ].map((item) => (
              <div
                key={item.label}
                className="rounded-2xl p-3 text-center"
                style={{ background: 'var(--surface-subtle)' }}
              >
                <div className="font-mono-num text-base font-extrabold text-[var(--text-primary)]">
                  {item.val}
                </div>
                <div className="text-[10px] font-semibold text-[var(--text-muted)]">
                  {item.label}
                </div>
              </div>
            ))}
          </div>
          {adminData.fotmobHealth.lastFailureCode && (
            <div className="text-[11px] font-mono-num text-[var(--text-muted)]">
              Last gate/error signal: {adminData.fotmobHealth.lastFailureCode}
            </div>
          )}
          {adminData.realAssetsSummary && (
            <div
              className="flex flex-wrap items-center justify-between gap-3 rounded-2xl p-3 text-[11px]"
              style={{ background: 'var(--surface-subtle)' }}
            >
              <div className="space-y-0.5">
                <div className="font-bold text-[var(--text-primary)]">
                  Real Club Crests &amp; Player Portraits (Zero Generated Art)
                </div>
                <div className="font-mono-num text-[var(--text-secondary)]">
                  Clubs: {adminData.realAssetsSummary.clubsWithCrest}/{adminData.realAssetsSummary.clubsTotal} · Players: {adminData.realAssetsSummary.playersWithPhoto}/{adminData.realAssetsSummary.playersTotal} · Permanent cache: {adminData.realAssetsSummary.cachedCrestsCount} crests / {adminData.realAssetsSummary.cachedPlayerPhotosCount} photos
                </div>
              </div>
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={async () => {
                  setBusyAction('assets_hydrate');
                  try {
                    const res = await hydrateAdminAssetsApi();
                    syncFromPayload(res);
                    const r = res.assetHydrationResult;
                    setBanner(
                      `Real assets synced: +${r?.crestsFetched ?? 0} API-Football crests, +${r?.photosFetched ?? 0} player photos, ${r?.propagatedRecords ?? 0} clubs updated across all 5 markets.`
                    );
                  } catch (err: unknown) {
                    showError(err, 'Failed to hydrate real assets');
                  } finally {
                    setBusyAction(null);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11px] font-bold text-[var(--accent)] cursor-pointer disabled:opacity-50"
                style={{ background: 'var(--accent-soft)' }}
              >
                <RefreshCw className="w-3 h-3" />
                {busyAction === 'assets_hydrate' ? 'Hydrating...' : 'Hydrate Missing Crests & Photos'}
              </button>
            </div>
          )}
          {/* Autonomous api-anything Web-to-API Data Adapter */}
          <div
            className="rounded-2xl p-3.5 space-y-3 text-[11px]"
            style={{ background: 'var(--surface-subtle)' }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-bold text-[var(--text-primary)]">
                  Autonomous Web-to-API Data Adapter (api-anything)
                </div>
                <p className="text-[10px] text-[var(--text-muted)] mt-0.5">
                  Agents can search, auto-register, and call approved or discovered sites for missing crests, lineups, and match stats (never used as an AI chat model).
                </p>
              </div>
              <label className="inline-flex items-center gap-2 font-semibold text-[var(--text-primary)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={aaEnabled}
                  onChange={(e) => setAaEnabled(e.target.checked)}
                  className="accent-[var(--accent)]"
                />
                <span>{aaEnabled ? 'Enabled' : 'Disabled'}</span>
              </label>
            </div>

            <div
              className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl px-3 py-2 text-[10px]"
              style={{ background: 'var(--card-bg)' }}
            >
              <label className="inline-flex items-center gap-2 font-semibold text-[var(--text-primary)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={aaAutoDiscover}
                  onChange={(e) => setAaAutoDiscover(e.target.checked)}
                  className="accent-[var(--accent)]"
                />
                <span>Auto-Discover &amp; Register Sites</span>
              </label>
              <label className="inline-flex items-center gap-2 font-semibold text-[var(--text-primary)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={aaAutoLearn}
                  onChange={(e) => setAaAutoLearn(e.target.checked)}
                  className="accent-[var(--accent)]"
                />
                <span>Auto-Learn Public HTTPS Sites</span>
              </label>
              <label className="inline-flex items-center gap-2 font-semibold text-[var(--text-secondary)]">
                <span>Max calls/run</span>
                <input
                  type="number"
                  min={2}
                  max={40}
                  value={aaMaxCalls}
                  onChange={(e) => setAaMaxCalls(e.target.value)}
                  className="w-16 px-2 py-1 rounded-md font-mono-num text-[var(--text-primary)]"
                  style={{ background: 'var(--surface-subtle)' }}
                />
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
              <input
                type="text"
                placeholder="site slug (e.g. espn)"
                value={aaDraftSite}
                onChange={(e) => setAaDraftSite(e.target.value)}
                className="sm:col-span-3 px-2.5 py-1.5 rounded-lg font-mono-num"
                style={{ background: 'var(--card-bg)' }}
              />
              <input
                type="text"
                placeholder="operation (e.g. scores)"
                value={aaDraftOp}
                onChange={(e) => setAaDraftOp(e.target.value)}
                className="sm:col-span-3 px-2.5 py-1.5 rounded-lg font-mono-num"
                style={{ background: 'var(--card-bg)' }}
              />
              <input
                type="text"
                placeholder="params (e.g. query,team)"
                value={aaDraftParams}
                onChange={(e) => setAaDraftParams(e.target.value)}
                className="sm:col-span-3 px-2.5 py-1.5 rounded-lg font-mono-num"
                style={{ background: 'var(--card-bg)' }}
              />
              <input
                type="number"
                min={5}
                max={1440}
                value={aaDraftCache}
                onChange={(e) => setAaDraftCache(e.target.value)}
                title="Cache minutes"
                className="sm:col-span-1 px-2 py-1.5 rounded-lg font-mono-num"
                style={{ background: 'var(--card-bg)' }}
              />
              <button
                type="button"
                onClick={() => {
                  const site = aaDraftSite.trim().toLowerCase();
                  const op = aaDraftOp.trim();
                  if (!site || !op) return;
                  const params = aaDraftParams
                    .split(',')
                    .map((s) => s.trim())
                    .filter(Boolean);
                  const cacheMinutes = Math.min(1440, Math.max(5, Number(aaDraftCache) || 60));
                  const id = `${site}_${op}`;
                  setAaRules((prev) => [
                    ...prev.filter((r) => r.id !== id),
                    {
                      id,
                      site,
                      operation: op,
                      allowedParams: params,
                      cacheMinutes,
                      origin: 'MANUAL',
                      paused: false,
                      hitCount: 0,
                    },
                  ]);
                  setAaDraftSite('');
                  setAaDraftOp('');
                }}
                className="sm:col-span-2 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg font-bold text-[var(--accent)] cursor-pointer"
                style={{ background: 'var(--accent-soft)' }}
              >
                <Plus className="w-3 h-3" />
                Add Rule
              </button>
            </div>

            {aaRules.length > 0 && (
              <div className="space-y-1.5">
                {aaRules.map((rule) => (
                  <div
                    key={rule.id}
                    className={`flex flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2 ${
                      rule.paused ? 'opacity-65' : ''
                    }`}
                    style={{ background: 'var(--card-bg)' }}
                  >
                    <div className="font-mono-num text-[11px] text-[var(--text-primary)]">
                      <span className="font-bold">{rule.site}/{rule.operation}</span>
                      <span
                        className="ml-2 text-[9px] font-bold px-1.5 py-0.5 rounded uppercase"
                        style={
                          rule.origin === 'AUTO_AGENT'
                            ? { background: 'var(--accent-soft)', color: 'var(--accent)' }
                            : { background: 'var(--surface-subtle)', color: 'var(--text-secondary)' }
                        }
                      >
                        {rule.origin === 'AUTO_AGENT' ? 'AUTO' : 'MANUAL'}
                      </span>
                      {rule.paused && (
                        <span className="ml-1.5 text-[9px] font-bold text-amber-400 uppercase">
                          Paused
                        </span>
                      )}
                      <span className="text-[var(--text-muted)]">
                        {' · '}params: {rule.allowedParams.length ? rule.allowedParams.join(', ') : 'none'} · {rule.cacheMinutes}m cache
                        {rule.hitCount ? ` · ${rule.hitCount} hits` : ''}
                      </span>
                      {rule.purpose && (
                        <div className="text-[9px] text-[var(--text-muted)] mt-0.5">
                          Purpose: {rule.purpose}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      {rule.allowedParams.length > 0 && (
                        <input
                          type="text"
                          placeholder={`${rule.allowedParams[0]} value`}
                          value={aaTestParamVal}
                          onChange={(e) => setAaTestParamVal(e.target.value)}
                          className="w-28 px-2 py-1 rounded-md text-[10px] font-mono-num"
                          style={{ background: 'var(--surface-subtle)' }}
                        />
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          setAaRules((prev) =>
                            prev.map((r) => (r.id === rule.id ? { ...r, paused: !r.paused } : r))
                          )
                        }
                        className="px-2 py-1 rounded-md text-[10px] font-bold text-[var(--text-secondary)] cursor-pointer"
                        style={{ background: 'var(--surface-subtle)' }}
                      >
                        {rule.paused ? 'Resume' : 'Pause'}
                      </button>
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={async () => {
                          setBusyAction(`aa_test_${rule.id}`);
                          setAaTestPreview(null);
                          try {
                            const params: Record<string, string> = {};
                            if (rule.allowedParams[0] && aaTestParamVal.trim()) {
                              params[rule.allowedParams[0]] = aaTestParamVal.trim();
                            }
                            const res = await testApiAnythingCallApi({
                              site: rule.site,
                              operation: rule.operation,
                              params,
                            });
                            syncFromPayload(res);
                            const tr = res.apiAnythingTestResult;
                            setAaTestPreview(
                              tr?.ok
                                ? `OK (${tr.latencyMs}ms): ${tr.summary || tr.rawPreview || 'Empty JSON response'}`
                                : `Error: ${tr?.error || 'Adapter call failed.'}`
                            );
                          } catch (err: unknown) {
                            showError(err, `Test failed for ${rule.site}/${rule.operation}`);
                          } finally {
                            setBusyAction(null);
                          }
                        }}
                        className="px-2 py-1 rounded-md text-[10px] font-bold text-[var(--accent)] cursor-pointer disabled:opacity-50"
                        style={{ background: 'var(--accent-soft)' }}
                      >
                        {busyAction === `aa_test_${rule.id}` ? 'Testing...' : 'Test Call'}
                      </button>
                      <button
                        type="button"
                        aria-label={`Remove ${rule.site}/${rule.operation}`}
                        onClick={() => setAaRules((prev) => prev.filter((r) => r.id !== rule.id))}
                        className="p-1 rounded-md text-[var(--text-muted)] hover:text-rose-400 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-[10px] font-mono-num text-[var(--text-muted)]">
                Status: {adminData?.apiAnything?.lastStatus ?? 'IDLE'}
                {adminData?.apiAnything?.lastMessage ? ` · ${adminData.apiAnything.lastMessage.slice(0, 90)}` : ''}
              </div>
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={async () => {
                  setBusyAction('aa_save');
                  try {
                    const maxCallsPerRun = Math.min(40, Math.max(2, Number(aaMaxCalls) || 12));
                    const res = await saveApiAnythingConfigApi({
                      enabled: aaEnabled,
                      autoDiscover: aaAutoDiscover,
                      autoLearn: aaAutoLearn,
                      maxCallsPerRun,
                      rules: aaRules,
                    });
                    syncFromPayload(res);
                    setBanner(
                      `Saved api-anything adapter (${aaEnabled ? 'enabled' : 'disabled'}, auto-discover ${aaAutoDiscover ? 'on' : 'off'}, ${res.apiAnything?.rules.length ?? 0} rules).`
                    );
                  } catch (err: unknown) {
                    showError(err, 'Failed to save api-anything rules');
                  } finally {
                    setBusyAction(null);
                  }
                }}
                className="px-3 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer disabled:opacity-50"
                style={{ background: 'var(--accent)', color: 'var(--accent-contrast)' }}
              >
                {busyAction === 'aa_save' ? 'Saving...' : 'Save Adapter Config'}
              </button>
            </div>
            {aaTestPreview && (
              <div
                className="rounded-xl p-2.5 text-[10px] font-mono-num text-[var(--text-secondary)] break-words"
                style={{ background: 'var(--card-bg)' }}
              >
                {aaTestPreview}
              </div>
            )}
            {(adminData?.apiAnything?.recentActivity?.length ?? 0) > 0 && (
              <div className="rounded-xl p-2.5 space-y-1" style={{ background: 'var(--card-bg)' }}>
                <div className="text-[10px] font-bold text-[var(--text-secondary)]">
                  Recent Agent Adapter Activity
                </div>
                <div className="space-y-1 max-h-36 overflow-y-auto">
                  {adminData!.apiAnything!.recentActivity!.slice(0, 8).map((entry, idx) => (
                    <div
                      key={`${entry.ts}_${idx}`}
                      className="text-[10px] font-mono-num flex flex-wrap items-center justify-between gap-2 text-[var(--text-muted)]"
                    >
                      <span>
                        <strong className={entry.ok ? 'text-emerald-400' : 'text-rose-400'}>
                          {entry.action}
                        </strong>{' '}
                        {entry.target} — {entry.note}
                      </span>
                      <span className="text-[9px] shrink-0">{entry.ts.slice(11, 19)}Z</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      {/* Post-Mortem Learning Agents & Self-Improvement (Balanced Win/Loss Enforcement) */}
      <section className="pitch-glass-card rounded-3xl p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-sm font-display font-bold text-[var(--text-primary)]">
              <Brain className="w-4 h-4 text-[var(--accent)]" />
              Post-Mortem Learning Agents &amp; Self-Improvement
            </div>
            <p className="text-xs text-[var(--text-muted)] mt-0.5 max-w-2xl">
              Audits settled wins &amp; losses across <strong className="text-[var(--text-primary)]">connected providers (honoring your chosen Post-Mortem model first)</strong>. Losing streaks raise market thresholds automatically, and repeat losing leagues, pricing gaps, or weak bases become enforced <strong className="text-[var(--text-primary)]">PENALIZE / BLOCK</strong> rules inside all 10 critics and judges.
            </p>
          </div>

          <button
            type="button"
            disabled={busyAction !== null}
            onClick={async () => {
              setBusyAction('post_mortem');
              try {
                const res = await triggerPostMortemRunApi();
                syncFromPayload(res);
                void autoBackupEncryptedVault();
                const pm = res.postMortemResult;
                setBanner(
                  pm
                    ? `Post-mortem complete (${pm.analyzedCount} analyzed) · Over 2.5: ${Math.round(pm.over25Threshold * 100)}% · BTTS: ${Math.round(pm.bttsThreshold * 100)}% · Cards: ${Math.round((pm.cardsThreshold ?? cardsTh) * 100)}% · G/A: ${Math.round((pm.attackerThreshold ?? attackerTh) * 100)}% · 2+SoT: ${Math.round((pm.shotsThreshold ?? shotsTh) * 100)}%. ${pm.summary}`
                    : 'Post-mortem run finished.'
                );
              } catch (err: unknown) {
                showError(err, 'Post-mortem run failed');
              } finally {
                setBusyAction(null);
              }
            }}
            className="inline-flex items-center gap-1.5 px-4 min-h-[38px] rounded-xl text-xs font-bold cursor-pointer disabled:opacity-60"
            style={{ background: 'var(--accent)', color: 'var(--accent-contrast)' }}
          >
            <Sparkles className="w-3.5 h-3.5" />
            {busyAction === 'post_mortem' ? 'Analyzing...' : 'Run Post-Mortem Now'}
          </button>
        </div>

        <div
          className="rounded-2xl p-4 space-y-3"
          style={{ background: 'var(--surface-subtle)' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs font-semibold text-[var(--text-primary)]">
              Auto-Active Ensemble:{' '}
              <span className="font-mono-num text-[var(--accent)]">
                {aiProviders.filter((p) => p.enabled && p.hasKey).length} connected{' '}
                {aiProviders.filter((p) => p.enabled && p.hasKey).length === 1 ? 'provider' : 'providers'}
              </span>
              {' · '}
              <span className="font-mono-num text-[var(--text-secondary)]">
                {(adminData?.models ?? []).filter((m) => m.selectedForPool && m.available).length} selected models
              </span>
            </div>

            <div className="flex items-center gap-3">
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoTuneEnabled}
                  onChange={async (e) => {
                    const nextVal = e.target.checked;
                    setAutoTuneEnabled(nextVal);
                    setBusyAction('pm_settings');
                    try {
                      const res = await updatePipelineSettingsApi({
                        postMortemProviderId: null,
                        postMortemModelId: null,
                        autoTuneThresholdsEnabled: nextVal,
                      });
                      syncFromPayload(res);
                      void autoBackupEncryptedVault();
                      setBanner(
                        nextVal
                          ? 'Auto-tune enabled across all connected providers & winning games only.'
                          : 'Auto-tune paused; manual thresholds will hold.'
                      );
                    } catch (err: unknown) {
                      showError(err, 'Failed to save learning settings');
                    } finally {
                      setBusyAction(null);
                    }
                  }}
                  className="accent-[var(--accent)]"
                />
                <span>Balanced Win/Loss Auto-Tune</span>
              </label>
            </div>
          </div>

          {(adminData?.postMortem?.providerContributions ?? []).length > 0 && (
            <div className="flex flex-wrap gap-2">
              {(adminData?.postMortem?.providerContributions ?? []).map((c) => (
                <div
                  key={`${c.providerId}:${c.modelUsed}`}
                  className="px-2.5 py-1.5 rounded-lg text-[11px] font-mono-num"
                  style={{ background: 'var(--card-bg)' }}
                >
                  <span className="font-bold text-[var(--text-primary)]">{c.providerName}</span>
                  <span className="text-[var(--text-muted)]"> · {c.modelUsed}</span>
                  <span
                    className={
                      c.status === 'OK'
                        ? ' text-[var(--accent)] font-bold'
                        : ' text-[var(--text-muted)]'
                    }
                  >
                    {' · '}
                    {c.status === 'OK' ? `${c.lessonCount} lessons` : c.status}
                  </span>
                </div>
              ))}
            </div>
          )}

          {adminData?.postMortem?.structuredMemory && (
            <div className="pt-2 space-y-2 border-t border-white/5 text-[11px]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-[var(--text-primary)]">
                  Structured Trap Memory &amp; Active Enforcement Rules
                </span>
                <span className="font-mono-num text-[10px] text-[var(--text-muted)]">
                  {adminData.postMortem.structuredMemory.activeRules.filter((r) => r.action === 'BLOCK').length} BLOCK ·{' '}
                  {adminData.postMortem.structuredMemory.activeRules.filter((r) => r.action === 'PENALIZE').length} PENALIZE
                </span>
              </div>
              {adminData.postMortem.structuredMemory.byPricingSource.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {adminData.postMortem.structuredMemory.byPricingSource.map((b) => (
                    <div
                      key={b.key}
                      className="px-2.5 py-1 rounded-lg font-mono-num text-[10px]"
                      style={{ background: 'var(--card-bg)' }}
                    >
                      <span className="font-bold text-[var(--text-primary)]">{b.key}:</span>{' '}
                      <span className={b.hitRate < 0.48 ? 'text-rose-400' : 'text-[var(--accent)]'}>
                        {b.wins}W-{b.losses}L ({Math.round(b.hitRate * 100)}%)
                      </span>
                    </div>
                  ))}
                  {adminData.postMortem.structuredMemory.byCompetition.slice(0, 4).map((b) => (
                    <div
                      key={b.key}
                      className="px-2.5 py-1 rounded-lg font-mono-num text-[10px]"
                      style={{ background: 'var(--card-bg)' }}
                    >
                      <span className="text-[var(--text-secondary)]">{b.key}:</span>{' '}
                      <span className={b.hitRate < 0.45 ? 'text-rose-400' : 'text-[var(--accent)]'}>
                        {b.wins}W-{b.losses}L
                      </span>
                    </div>
                  ))}
                </div>
              )}
              {adminData.postMortem.structuredMemory.activeRules.length > 0 && (
                <div className="space-y-1 max-h-28 overflow-y-auto pr-1">
                  {adminData.postMortem.structuredMemory.activeRules.slice(0, 6).map((rule) => (
                    <div
                      key={rule.id}
                      className="rounded-lg px-2.5 py-1.5 text-[10px] font-mono-num flex items-center gap-2"
                      style={{ background: 'var(--card-bg)' }}
                    >
                      <span
                        className={
                          rule.action === 'BLOCK'
                            ? 'text-rose-400 font-bold shrink-0'
                            : 'text-amber-400 font-bold shrink-0'
                        }
                      >
                        [{rule.action}]
                      </span>
                      <span className="text-[var(--text-secondary)] truncate">{rule.reason}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div
            className="rounded-2xl p-4 space-y-2.5"
            style={{ background: 'var(--surface-subtle)' }}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--text-primary)]">
                <TrendingUp className="w-3.5 h-3.5 text-[var(--accent)]" />
                Balanced Win/Loss Calibrations
              </span>
              <span className="text-[10px] font-mono-num text-[var(--text-muted)]">
                {adminData?.postMortem?.lastAnalyzedIso
                  ? `Last: ${formatLocalDateTime(adminData.postMortem.lastAnalyzedIso)}`
                  : 'Awaiting settled picks'}
              </span>
            </div>
            {adminData?.postMortem?.calibrationFit && adminData.postMortem.calibrationFit.sampleSize >= 8 && (
              <div
                className="rounded-xl px-3 py-2 text-[11px] font-mono-num grid grid-cols-2 sm:grid-cols-4 gap-2"
                style={{ background: 'var(--card-bg)' }}
              >
                <div>
                  <span className="text-[10px] text-[var(--text-muted)] block">Logit Scale</span>
                  <span className="font-bold text-[var(--accent)]">
                    {adminData.postMortem.calibrationFit.logitScale.toFixed(3)}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-[var(--text-muted)] block">Actual Hit Rate</span>
                  <span className="font-bold text-[var(--text-primary)]">
                    {(adminData.postMortem.calibrationFit.actualHitRate * 100).toFixed(1)}%
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-[var(--text-muted)] block">Avg Prob (Raw → Cal)</span>
                  <span className="font-bold text-[var(--text-primary)]">
                    {(adminData.postMortem.calibrationFit.meanPredictedBefore * 100).toFixed(1)}% → {(adminData.postMortem.calibrationFit.meanPredictedAfter * 100).toFixed(1)}%
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-[var(--text-muted)] block">Brier (Raw → Cal)</span>
                  <span className="font-bold text-[var(--text-primary)]">
                    {adminData.postMortem.calibrationFit.brierBefore.toFixed(3)} → {adminData.postMortem.calibrationFit.brierAfter.toFixed(3)}
                  </span>
                </div>
              </div>
            )}
            {(adminData?.postMortem?.calibrationHistory ?? []).length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">
                No automatic threshold shifts recorded yet (thresholds may already sit at the 70% ceiling or await 4+ settled picks per market).
              </p>
            ) : (
              <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
                {(adminData?.postMortem?.calibrationHistory ?? []).slice(0, 8).map((ev) => (
                  <div
                    key={ev.id}
                    className="rounded-xl px-3 py-2 text-[11px]"
                    style={{ background: 'var(--card-bg)' }}
                  >
                    <div className="flex items-center justify-between font-mono-num font-bold text-[var(--text-primary)]">
                      <span>
                        {ev.market === 'OVER_2_5'
                          ? 'Over 2.5'
                          : ev.market === 'PLAYER_CARD'
                            ? 'Player Cards'
                            : ev.market === 'SHOTS_ON_TARGET_2_PLUS'
                              ? '2+ Shots OT'
                              : ev.market === 'SCORE_OR_ASSIST'
                                ? 'Score / Assist'
                                : 'BTTS Yes'}
                      </span>
                      <span className="text-[var(--accent)]">
                        {Math.round(ev.previousThreshold * 100)}% &rarr; {Math.round(ev.newThreshold * 100)}%
                      </span>
                    </div>
                    <div className="text-[10px] text-[var(--text-muted)] mt-0.5">
                      {ev.winningSampleCount} wins avg {Math.round(ev.winningAvgProb * 100)}% · {formatLocalDateTime(ev.createdAt)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div
            className="rounded-2xl p-4 space-y-2.5"
            style={{ background: 'var(--surface-subtle)' }}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-[var(--text-primary)]">
                Active Win Signals &amp; Loss Warnings
              </span>
              <span className="text-[10px] font-mono-num text-[var(--text-muted)]">
                {adminData?.postMortem?.analyzedPredictionIds?.length ?? 0} settled reviewed
              </span>
            </div>
            {(adminData?.postMortem?.lessons ?? []).length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">
                {adminData?.postMortem?.lastSummary ||
                  'Run post-mortem after matches settle to populate lessons fed into specialists and critics.'}
              </p>
            ) : (
              <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
                {(adminData?.postMortem?.lessons ?? []).slice(0, 10).map((lesson) => (
                  <div
                    key={lesson.id}
                    className="rounded-xl px-3 py-2 text-[11px]"
                    style={{ background: 'var(--card-bg)' }}
                  >
                    <div className="flex items-center justify-between gap-2 font-mono-num text-[10px] font-bold">
                      <span
                        className={
                          lesson.outcomeType === 'WIN_SIGNAL'
                            ? 'text-[var(--accent)]'
                            : 'text-[#e11d48]'
                        }
                      >
                        {lesson.outcomeType === 'WIN_SIGNAL' ? 'WIN SIGNAL' : 'LOSS WARNING'} ·{' '}
                        {lesson.market === 'OVER_2_5'
                          ? 'Over 2.5'
                          : lesson.market === 'PLAYER_CARD'
                            ? 'Cards'
                            : lesson.market === 'SHOTS_ON_TARGET_2_PLUS'
                              ? '2+ Shots OT'
                              : lesson.market === 'SCORE_OR_ASSIST'
                                ? 'Score / Assist'
                                : 'BTTS'}
                      </span>
                      <span className="text-[var(--text-muted)] truncate max-w-[140px]">
                        {lesson.modelUsed}
                      </span>
                    </div>
                    <p className="text-[var(--text-secondary)] mt-0.5 leading-snug">{lesson.summary}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Data Source & Tavily Search Keys (Bearer Vault) */}
      <section className="pitch-glass-card rounded-3xl p-5 space-y-4">
        <div>
          <div className="flex items-center gap-2 text-sm font-display font-bold text-[var(--text-primary)]">
            <Database className="w-4 h-4 text-[var(--accent)]" />
            Football Data, Odds &amp; Tavily Research Vault (Bearer API)
          </div>
          <p className="text-xs text-[var(--text-muted)] mt-1">
            Keys saved here are encrypted with AES-256-GCM at rest and represented only by opaque
            server Bearer references. No browser client or visitor can view or retrieve them.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 2xl:gap-4">
          {dataProviders.map((prov) => (
            <div
              key={prov.id}
              className="rounded-2xl p-4 space-y-3"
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
                <ErrorNotice
                  error={parseFriendlyError(prov.lastError, `${prov.name} issue`)}
                  showTechnicalDetails={true}
                  className="p-3"
                />
              )}

              <div className="flex flex-wrap gap-2">
                <input
                  type="password"
                  value={keyDrafts[prov.id] ?? ''}
                  onChange={(e) => setKeyDrafts((d) => ({ ...d, [prov.id]: e.target.value }))}
                  placeholder={`Seal new ${prov.name} Bearer key`}
                  className="flex-1 min-w-[160px] px-3 py-1.5 rounded-xl text-xs text-[var(--text-primary)]"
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
                      void autoBackupEncryptedVault();
                    } catch (err: unknown) {
                      showError(err, `Failed to update ${prov.name}`);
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
                      showError(err, `Connection test failed for ${prov.name}`);
                    } finally {
                      setBusyAction(null);
                    }
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold text-[var(--text-primary)] whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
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
                        showError(err, `Failed to clear ${prov.name}`);
                      } finally {
                        setBusyAction(null);
                      }
                    }}
                    title="Clear Bearer Vault override and fall back to AI Studio Secrets"
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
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
            className="rounded-2xl p-4 space-y-3"
            style={{ background: 'var(--surface-subtle)' }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-[var(--text-primary)]">
                Add Custom OpenAI-Compatible or Streaming Provider
              </span>
              <button
                type="button"
                onClick={() => {
                  setNewProvType('CUSTOM_OPENAI');
                  setNewProvName('River AI');
                  setNewProvStreaming(true);
                  setNewProvSendConvHeader(true);
                  setNewProvConvHeaderName('X-River-Conversation-Id');
                  setNewProvTemperature('0.7');
                  setNewProvMaxTokens('2048');
                  setNewProvEnableThinking('false');
                  setNewProvManualModel('moonshotai/Kimi-K3.1-Pro');
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-[11px] font-bold text-[var(--accent)] cursor-pointer"
                style={{ background: 'var(--accent-soft)' }}
              >
                <Sparkles className="w-3 h-3" />
                River / Streaming Preset
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <select
                value={newProvType}
                onChange={(e) => {
                  const t = e.target.value as ProviderType;
                  setNewProvType(t);
                  const def = AI_PROVIDER_TYPES.find((a) => a.value === t);
                  if (def) setNewProvEndpoint(def.defaultEndpoint);
                }}
                className="px-3 py-2 rounded-xl text-xs text-[var(--text-primary)]"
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
                placeholder="Display Name (e.g. River AI)"
                className="px-3 py-2 rounded-xl text-xs text-[var(--text-primary)]"
                style={{ background: 'var(--card-bg)' }}
              />

              <input
                type="text"
                value={newProvEndpoint}
                onChange={(e) => setNewProvEndpoint(e.target.value)}
                placeholder="HTTPS Base URL (e.g. https://.../v1)"
                className="px-3 py-2 rounded-xl text-xs text-[var(--text-primary)]"
                style={{ background: 'var(--card-bg)' }}
              />

              <input
                type="password"
                value={newProvKey}
                onChange={(e) => setNewProvKey(e.target.value)}
                placeholder="API Key (sealed on server)"
                className="px-3 py-2 rounded-xl text-xs text-[var(--text-primary)]"
                style={{ background: 'var(--card-bg)' }}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center text-[11px]">
              <label className="sm:col-span-2 inline-flex items-center gap-1.5 font-semibold text-[var(--text-secondary)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={newProvStreaming}
                  onChange={(e) => setNewProvStreaming(e.target.checked)}
                  className="accent-[var(--accent)]"
                />
                <span>SSE Stream</span>
              </label>

              <label className="sm:col-span-2 inline-flex items-center gap-1.5 font-semibold text-[var(--text-secondary)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={newProvSendConvHeader}
                  onChange={(e) => setNewProvSendConvHeader(e.target.checked)}
                  className="accent-[var(--accent)]"
                />
                <span>UUID Header</span>
              </label>

              <input
                type="text"
                value={newProvConvHeaderName}
                onChange={(e) => setNewProvConvHeaderName(e.target.value)}
                placeholder="X-River-Conversation-Id"
                disabled={!newProvSendConvHeader}
                className="sm:col-span-3 px-2.5 py-1.5 rounded-lg font-mono-num text-[var(--text-primary)] disabled:opacity-50"
                style={{ background: 'var(--card-bg)' }}
              />

              <input
                type="number"
                step="0.1"
                min="0"
                max="2"
                value={newProvTemperature}
                onChange={(e) => setNewProvTemperature(e.target.value)}
                placeholder="Temp"
                title="Temperature"
                className="sm:col-span-1 px-2 py-1.5 rounded-lg font-mono-num text-[var(--text-primary)]"
                style={{ background: 'var(--card-bg)' }}
              />

              <input
                type="number"
                step="128"
                min="128"
                max="32768"
                value={newProvMaxTokens}
                onChange={(e) => setNewProvMaxTokens(e.target.value)}
                placeholder="Max tok"
                title="Max tokens"
                className="sm:col-span-2 px-2 py-1.5 rounded-lg font-mono-num text-[var(--text-primary)]"
                style={{ background: 'var(--card-bg)' }}
              />

              <select
                value={newProvEnableThinking}
                onChange={(e) =>
                  setNewProvEnableThinking(e.target.value as 'omit' | 'false' | 'true')
                }
                title="chat_template_kwargs.enable_thinking"
                className="sm:col-span-2 px-2 py-1.5 rounded-lg text-[var(--text-primary)]"
                style={{ background: 'var(--card-bg)' }}
              >
                <option value="omit">Thinking: Default</option>
                <option value="false">Thinking: Off</option>
                <option value="true">Thinking: On</option>
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={newProvManualModel}
                onChange={(e) => setNewProvManualModel(e.target.value)}
                placeholder="Optional manual model ID (e.g. moonshotai/Kimi-K3.1-Pro)"
                className="flex-1 min-w-[220px] px-3 py-2 rounded-xl text-xs font-mono-num text-[var(--text-primary)]"
                style={{ background: 'var(--card-bg)' }}
              />
              <button
                type="button"
                onClick={async () => {
                  const trimmedName = newProvName.trim();
                  if (!trimmedName) return;
                  if (!newProvEndpoint.trim()) {
                    setBanner('Please enter the HTTPS Base URL before adding this provider.');
                    return;
                  }
                  const opts: ProviderOptions = {
                    streaming: newProvStreaming,
                    sendConversationIdHeader: newProvSendConvHeader,
                    conversationIdHeaderName: newProvConvHeaderName.trim() || 'X-River-Conversation-Id',
                    temperature: Number.isFinite(Number(newProvTemperature))
                      ? Number(newProvTemperature)
                      : 0.7,
                    maxTokens: Number.isFinite(Number(newProvMaxTokens))
                      ? Number(newProvMaxTokens)
                      : 2048,
                    enableThinking:
                      newProvEnableThinking === 'omit'
                        ? null
                        : newProvEnableThinking === 'true',
                    manualModels: newProvManualModel.trim() ? [newProvManualModel.trim()] : [],
                  };
                  try {
                    const res = await addAdminProviderApi({
                      name: trimmedName,
                      providerType: newProvType,
                      endpoint: newProvEndpoint.trim(),
                      apiKey: newProvKey.trim() || undefined,
                      providerOptions: opts,
                    });
                    syncFromPayload(res);
                    void autoBackupEncryptedVault();
                    setNewProvName('');
                    setNewProvEndpoint('');
                    setNewProvKey('');
                    setNewProvManualModel('');
                    setShowAddProvider(false);
                    setBanner(`Added provider ${trimmedName}. Click Discover Models or add manual models.`);
                  } catch (err: unknown) {
                    showError(err, 'Failed to add provider');
                  }
                }}
                className="px-5 py-2 rounded-xl text-xs font-bold cursor-pointer"
                style={{ background: 'var(--accent)', color: 'var(--accent-contrast)' }}
              >
                Add Provider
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
                className="rounded-2xl p-4 space-y-3"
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
                      {prov.providerOptions?.streaming && (
                        <span className="px-1.5 py-0.5 rounded-md text-[10px] font-mono-num text-[var(--accent)]">
                          SSE Stream
                        </span>
                      )}
                      {prov.providerOptions?.sendConversationIdHeader && (
                        <span className="px-1.5 py-0.5 rounded-md text-[10px] font-mono-num text-[var(--text-muted)]">
                          {prov.providerOptions.conversationIdHeaderName || 'UUID Header'}
                        </span>
                      )}
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={async () => {
                          const nextLocked = !prov.userLockedModels;
                          setBusyAction(`lock_${prov.id}`);
                          try {
                            const res = await saveProviderConfigApi(prov.id, {
                              userLockedModels: nextLocked,
                              testAfterSave: false,
                            });
                            syncFromPayload(res);
                            const syncedCloud = await syncModelLocksToCloud();
                            void autoBackupEncryptedVault(undefined, { skipModelLocksSync: true });
                            setBanner(
                              nextLocked
                                ? `${prov.name}: locked selected models${syncedCloud ? ' and synced to cloud.' : ' locally (sign in with owner Google account to sync to cloud).'}`
                                : `${prov.name}: unlocked model pool for auto-discovery${syncedCloud ? ' and synced to cloud.' : '.'}`
                            );
                          } catch (err: unknown) {
                            showError(err, `Failed to update lock for ${prov.name}`);
                          } finally {
                            setBusyAction(null);
                          }
                        }}
                        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-bold cursor-pointer disabled:opacity-50 ${
                          prov.userLockedModels ? 'text-amber-400' : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                        }`}
                        style={{ background: 'var(--card-bg)' }}
                        title={
                          prov.userLockedModels
                            ? 'Models locked by owner (click to unlock)'
                            : 'Click to lock selected models against auto-discovery changes'
                        }
                      >
                        {prov.userLockedModels ? (
                          <Lock className="w-2.5 h-2.5" />
                        ) : (
                          <Unlock className="w-2.5 h-2.5" />
                        )}
                        {prov.userLockedModels ? 'Owner Locked' : 'Lock Pool'}
                      </button>
                      {prov.providerOptions?.enableThinking === false && (
                        <span className="px-1.5 py-0.5 rounded-md text-[10px] font-mono-num text-[var(--text-muted)]">
                          Thinking Off
                        </span>
                      )}
                      {prov.providerType === 'OPENROUTER' && (
                        <label className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold text-[var(--text-secondary)] cursor-pointer" style={{ background: 'var(--card-bg)' }}>
                          <input
                            type="checkbox"
                            checked={Boolean(prov.providerOptions?.includePaidModels)}
                            onChange={async (e) => {
                              const includePaid = e.target.checked;
                              setBusyAction(`or_paid_${prov.id}`);
                              try {
                                const res = await saveProviderConfigApi(prov.id, {
                                  providerOptions: {
                                    ...(prov.providerOptions ?? {}),
                                    includePaidModels: includePaid,
                                  },
                                });
                                syncFromPayload(res);
                                setBanner(
                                  includePaid
                                    ? 'OpenRouter discovery now includes paid models (free listed first). Click Discover Models.'
                                    : 'OpenRouter discovery switched back to free models only.'
                                );
                              } catch (err: unknown) {
                                showError(err, 'Failed to update OpenRouter filter');
                              } finally {
                                setBusyAction(null);
                              }
                            }}
                            className="accent-[var(--accent)]"
                          />
                          <span>Include paid</span>
                        </label>
                      )}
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
                          showError(err, `Connection test failed for ${prov.name}`);
                        } finally {
                          setBusyAction(null);
                        }
                      }}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold text-[var(--text-primary)] whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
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
                          void autoBackupEncryptedVault();
                          if (res.discoveryResult?.needsBaseUrl) {
                            setBaseUrlAlertId(prov.id);
                          }
                          setBanner(
                            res.discoveryResult?.success
                              ? `${prov.name}: discovered ${res.discoveryResult.count} models.`
                              : `${prov.name}: ${res.discoveryResult?.errorMessage || 'Discovery failed'}`
                          );
                        } catch (err: unknown) {
                          showError(err, `Model discovery failed for ${prov.name}`);
                        } finally {
                          setBusyAction(null);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold text-[var(--accent)] whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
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
                            void autoBackupEncryptedVault();
                            setBanner(
                              res.testResult
                                ? `${prov.name}: cleared override, switched to AI Studio Secret (${res.testResult.message})`
                                : `${prov.name}: cleared vault override.`
                            );
                          } catch (err: unknown) {
                            showError(err, `Failed to clear ${prov.name}`);
                          } finally {
                            setBusyAction(null);
                          }
                        }}
                        title="Clear Bearer Vault override and fall back to AI Studio Secrets"
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                        style={{ background: 'var(--card-bg)' }}
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>{prov.hasEnvSecret ? 'Use Secret' : 'Clear'}</span>
                      </button>
                    )}
                  </div>
                </div>

                {prov.lastError && (
                  <ErrorNotice
                    error={parseFriendlyError(prov.lastError, `${prov.name} issue`)}
                    showTechnicalDetails={true}
                    className="p-3"
                  />
                )}

                {needsUrlPrompt && (
                  <div className="rounded-xl px-3 py-2 bg-amber-500/10 text-xs text-amber-700 dark:text-amber-300 font-medium">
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
                    className="sm:col-span-5 px-3 py-1.5 rounded-xl text-xs font-mono-num text-[var(--text-primary)]"
                    style={{ background: needsUrlPrompt ? 'rgba(245, 158, 11, 0.16)' : 'var(--card-bg)' }}
                  />
                  <div className="sm:col-span-5 flex items-center gap-1.5">
                    <KeyRound className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                    <input
                      type="password"
                      value={keyDrafts[prov.id] ?? ''}
                      onChange={(e) => setKeyDrafts((d) => ({ ...d, [prov.id]: e.target.value }))}
                      placeholder={
                        prov.hasAdminOverride
                          ? 'Rotate vault API key (overrides env)'
                          : 'Enter new API key to override env'
                      }
                      aria-label={`New API key for ${prov.name}`}
                      className="w-full px-3 py-1.5 rounded-xl text-xs text-[var(--text-primary)]"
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
                        void autoBackupEncryptedVault();
                      } catch (err: unknown) {
                        showError(err, `Failed to update ${prov.name}`);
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

                {/* Manual Model Registration + Stream/Header Options */}
                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  <input
                    type="text"
                    value={manualModelDrafts[prov.id] ?? ''}
                    onChange={(e) =>
                      setManualModelDrafts((d) => ({ ...d, [prov.id]: e.target.value }))
                    }
                    placeholder="Add manual model ID (e.g. moonshotai/Kimi-K3.1-Pro)"
                    className="flex-1 min-w-[200px] px-3 py-1.5 rounded-xl text-[11px] font-mono-num text-[var(--text-primary)]"
                    style={{ background: 'var(--card-bg)' }}
                  />
                  <button
                    type="button"
                    disabled={busyAction !== null || !(manualModelDrafts[prov.id] ?? '').trim()}
                    onClick={async () => {
                      const mid = (manualModelDrafts[prov.id] ?? '').trim();
                      if (!mid) return;
                      setBusyAction(`manmod_${prov.id}`);
                      try {
                        const res = await addManualModelForProviderApi(prov.id, mid);
                        syncFromPayload(res);
                        setManualModelDrafts((d) => ({ ...d, [prov.id]: '' }));
                        void autoBackupEncryptedVault();
                        setBanner(`Added manual model ${mid} to ${prov.name}.`);
                      } catch (err: unknown) {
                        showError(err, 'Failed to add model');
                      } finally {
                        setBusyAction(null);
                      }
                    }}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-[11px] font-semibold text-[var(--text-primary)] cursor-pointer disabled:opacity-50"
                    style={{ background: 'var(--card-bg)' }}
                  >
                    <Plus className="w-3 h-3" />
                    Add Model
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOpenOptionsId((cur) => (cur === prov.id ? null : prov.id));
                      setOptionsDrafts((d) =>
                        d[prov.id]
                          ? d
                          : {
                              ...d,
                              [prov.id]: {
                                streaming: Boolean(prov.providerOptions?.streaming),
                                sendConversationIdHeader: Boolean(
                                  prov.providerOptions?.sendConversationIdHeader
                                ),
                                conversationIdHeaderName:
                                  prov.providerOptions?.conversationIdHeaderName ||
                                  'X-River-Conversation-Id',
                                temperature: prov.providerOptions?.temperature ?? 0.7,
                                maxTokens: prov.providerOptions?.maxTokens ?? 2048,
                                enableThinking:
                                  prov.providerOptions?.enableThinking === undefined
                                    ? null
                                    : prov.providerOptions.enableThinking,
                                protocol: prov.providerOptions?.protocol ?? (prov.providerType === 'ANTHROPIC' ? 'anthropic-native' : 'openai-compat'),
                                authMode: prov.providerOptions?.authMode ?? (prov.providerType === 'ANTHROPIC' ? 'x-api-key' : 'bearer'),
                                authHeaderName: prov.providerOptions?.authHeaderName ?? '',
                                includePaidModels: Boolean(prov.providerOptions?.includePaidModels),
                              },
                            }
                      );
                    }}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-[11px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                    style={{ background: 'var(--card-bg)' }}
                  >
                    <Settings2 className="w-3 h-3" />
                    Stream &amp; Header Options
                  </button>
                </div>

                {openOptionsId === prov.id && (
                  <div
                    className="rounded-xl p-3 grid grid-cols-1 sm:grid-cols-12 gap-2 items-center text-[11px]"
                    style={{ background: 'var(--card-bg)' }}
                  >
                    <label className="sm:col-span-2 inline-flex items-center gap-1.5 font-semibold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(optionsDrafts[prov.id]?.streaming)}
                        onChange={(e) =>
                          setOptionsDrafts((d) => ({
                            ...d,
                            [prov.id]: { ...d[prov.id], streaming: e.target.checked },
                          }))
                        }
                        className="accent-[var(--accent)]"
                      />
                      <span>SSE Stream</span>
                    </label>
                    <label className="sm:col-span-2 inline-flex items-center gap-1.5 font-semibold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(optionsDrafts[prov.id]?.sendConversationIdHeader)}
                        onChange={(e) =>
                          setOptionsDrafts((d) => ({
                            ...d,
                            [prov.id]: {
                              ...d[prov.id],
                              sendConversationIdHeader: e.target.checked,
                            },
                          }))
                        }
                        className="accent-[var(--accent)]"
                      />
                      <span>UUID Header</span>
                    </label>
                    <input
                      type="text"
                      value={optionsDrafts[prov.id]?.conversationIdHeaderName || 'X-River-Conversation-Id'}
                      onChange={(e) =>
                        setOptionsDrafts((d) => ({
                          ...d,
                          [prov.id]: {
                            ...d[prov.id],
                            conversationIdHeaderName: e.target.value,
                          },
                        }))
                      }
                      className="sm:col-span-3 px-2 py-1 rounded-lg font-mono-num"
                      style={{ background: 'var(--surface-subtle)' }}
                    />
                    <input
                      type="number"
                      step="0.1"
                      min="0"
                      max="2"
                      value={optionsDrafts[prov.id]?.temperature ?? 0.7}
                      onChange={(e) => {
                        const raw = e.target.value;
                        const parsed = raw === '' ? 0.7 : Number(raw);
                        if (!Number.isFinite(parsed)) return;
                        setOptionsDrafts((d) => ({
                          ...d,
                          [prov.id]: {
                            ...d[prov.id],
                            temperature: Math.min(2, Math.max(0, parsed)),
                          },
                        }));
                      }}
                      className="sm:col-span-1 px-2 py-1 rounded-lg font-mono-num"
                      style={{ background: 'var(--surface-subtle)' }}
                    />
                    <input
                      type="number"
                      step="128"
                      min="128"
                      max="32768"
                      value={optionsDrafts[prov.id]?.maxTokens ?? 2048}
                      onChange={(e) => {
                        const raw = e.target.value;
                        const parsed = raw === '' ? 2048 : Number(raw);
                        if (!Number.isFinite(parsed)) return;
                        setOptionsDrafts((d) => ({
                          ...d,
                          [prov.id]: {
                            ...d[prov.id],
                            maxTokens: Math.min(32768, Math.max(128, Math.round(parsed))),
                          },
                        }));
                      }}
                      className="sm:col-span-1 px-2 py-1 rounded-lg font-mono-num"
                      style={{ background: 'var(--surface-subtle)' }}
                    />
                    <select
                      value={
                        optionsDrafts[prov.id]?.enableThinking === null ||
                        optionsDrafts[prov.id]?.enableThinking === undefined
                          ? 'omit'
                          : optionsDrafts[prov.id]?.enableThinking
                            ? 'true'
                            : 'false'
                      }
                      onChange={(e) =>
                        setOptionsDrafts((d) => ({
                          ...d,
                          [prov.id]: {
                            ...d[prov.id],
                            enableThinking:
                              e.target.value === 'omit' ? null : e.target.value === 'true',
                          },
                        }))
                      }
                      className="sm:col-span-2 px-2 py-1 rounded-lg"
                      style={{ background: 'var(--surface-subtle)' }}
                    >
                      <option value="omit">Thinking: Default</option>
                      <option value="false">Thinking: Off</option>
                      <option value="true">Thinking: On</option>
                    </select>
                    <select
                      value={optionsDrafts[prov.id]?.protocol || 'openai-compat'}
                      onChange={(e) =>
                        setOptionsDrafts((d) => ({
                          ...d,
                          [prov.id]: {
                            ...d[prov.id],
                            protocol: e.target.value as ProviderOptions['protocol'],
                          },
                        }))
                      }
                      title="Wire protocol"
                      className="sm:col-span-3 px-2 py-1 rounded-lg"
                      style={{ background: 'var(--surface-subtle)' }}
                    >
                      <option value="openai-compat">Protocol: OpenAI-Compat</option>
                      <option value="anthropic-native">Protocol: Anthropic Native</option>
                    </select>
                    <select
                      value={optionsDrafts[prov.id]?.authMode || 'bearer'}
                      onChange={(e) =>
                        setOptionsDrafts((d) => ({
                          ...d,
                          [prov.id]: {
                            ...d[prov.id],
                            authMode: e.target.value as ProviderOptions['authMode'],
                          },
                        }))
                      }
                      title="Authentication header mode"
                      className="sm:col-span-3 px-2 py-1 rounded-lg"
                      style={{ background: 'var(--surface-subtle)' }}
                    >
                      <option value="bearer">Auth: Bearer Token</option>
                      <option value="x-api-key">Auth: x-api-key</option>
                      <option value="custom-header">Auth: Custom Header</option>
                    </select>
                    <input
                      type="text"
                      placeholder="Custom auth header (optional)"
                      value={optionsDrafts[prov.id]?.authHeaderName || ''}
                      onChange={(e) =>
                        setOptionsDrafts((d) => ({
                          ...d,
                          [prov.id]: {
                            ...d[prov.id],
                            authHeaderName: e.target.value,
                          },
                        }))
                      }
                      className="sm:col-span-5 px-2 py-1 rounded-lg font-mono-num"
                      style={{ background: 'var(--surface-subtle)' }}
                    />
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={async () => {
                        setBusyAction(`opts_${prov.id}`);
                        try {
                          const res = await saveProviderConfigApi(prov.id, {
                            providerOptions: optionsDrafts[prov.id],
                          });
                          syncFromPayload(res);
                          void autoBackupEncryptedVault();
                          setOpenOptionsId(null);
                          setBanner(`Saved stream & header options for ${prov.name}.`);
                        } catch (err: unknown) {
                          showError(err, 'Failed to save options');
                        } finally {
                          setBusyAction(null);
                        }
                      }}
                      className="sm:col-span-1 px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer"
                      style={{ background: 'var(--accent)', color: 'var(--accent-contrast)' }}
                    >
                      Save
                    </button>
                  </div>
                )}

                {/* Discovered Model Pool Selector */}
                {provModels.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1 max-h-40 overflow-y-auto">
                    {provModels.map((model) => (
                      <button
                        key={model.id}
                        type="button"
                        onClick={async () => {
                          try {
                            const res = await toggleModelInPoolApi(model.id);
                            syncFromPayload(res);
                            const syncedCloud = await syncModelLocksToCloud();
                            void autoBackupEncryptedVault(undefined, { skipModelLocksSync: true });
                            setBanner(
                              `Updated ${prov.name} pool and auto-locked selection${syncedCloud ? ' (synced to cloud).' : ' (saved locally — sign in to sync).'}`
                            );
                          } catch (err: unknown) {
                            showError(err, `Failed to toggle ${model.displayName}`);
                          }
                        }}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-medium cursor-pointer transition-colors ${ model.selectedForPool ? ' font-bold text-[var(--accent)]' : ' text-[var(--text-secondary)]' }`}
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

      {/* 15-Agent Assignment Matrix */}
      <section className="pitch-glass-card rounded-3xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-sm font-display font-bold text-[var(--text-primary)]">
              <TacticalShieldIcon className="w-4 h-4 text-[var(--accent)]" />
              Analytical, Critic, Specialist &amp; Monitor Fleet (30 Roles)
            </div>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              30-agent hierarchy: 15 core agents, 10 Mistral specialists &amp; shadow voters, and 5 Cohere monitors.{' '}
              <span
                className={
                  locksSyncStatus === 'SYNCED'
                    ? 'text-[var(--accent)] font-semibold'
                    : locksSyncStatus === 'ERROR'
                      ? 'text-red-400 font-semibold'
                      : 'text-amber-400 font-semibold'
                }
              >
                {locksSyncStatus === 'SYNCED'
                  ? `Locks synced to cloud${lastLocksSyncIso ? ` (${formatLocalDateTime(lastLocksSyncIso)})` : ''}.`
                  : locksSyncStatus === 'ERROR'
                    ? 'Lock cloud sync failed — retry by clicking any lock or signing in again.'
                    : ownerUser
                      ? 'Locks auto-sync to your owner cloud account.'
                      : 'Locks saved locally only — sign in with owner Google account above to persist across restarts.'}
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={async () => {
                setBusyAction('repair_nonchat');
                try {
                  const res = await repairNonChatAgentsApi();
                  syncFromPayload(res);
                  void autoBackupEncryptedVault();
                  const rr = res.repairResult;
                  const warnSuffix =
                    rr?.lockedWarnings && rr.lockedWarnings.length > 0
                      ? ` Preserved ${rr.lockedWarnings.length} locked warning(s): ${rr.lockedWarnings.slice(0, 2).join('; ')}`
                      : '';
                  setBanner(
                    rr && rr.repairedCount > 0
                      ? `Repaired ${rr.repairedCount} incompatible unlocked model assignment(s): ${rr.repairedNotes.slice(0, 3).join('; ')}${warnSuffix}`
                      : warnSuffix
                        ? `All unlocked assignments are chat-eligible.${warnSuffix}`
                        : 'All unlocked agent primary and fallback models are chat-eligible.'
                  );
                } catch (err: unknown) {
                  showError(err, 'Failed to repair model assignments');
                } finally {
                  setBusyAction(null);
                }
              }}
              className="px-3 py-2 rounded-xl text-xs font-semibold text-[var(--text-primary)] cursor-pointer disabled:opacity-50"
              style={{ background: 'var(--card-bg)' }}
            >
              Repair Incompatible Models
            </button>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={async () => {
                setBusyAction('run_monitors');
                try {
                  const res = await runCohereMonitorsNowApi();
                  syncFromPayload(res);
                  setBanner(
                    res.monitorResult?.summary || 'Cohere monitors completed audit cycle.'
                  );
                } catch (err: unknown) {
                  showError(err, 'Failed to run Cohere monitors');
                } finally {
                  setBusyAction(null);
                }
              }}
              className="px-3 py-2 rounded-xl text-xs font-semibold text-[var(--accent)] cursor-pointer disabled:opacity-50"
              style={{ background: 'var(--accent-soft)' }}
            >
              {busyAction === 'run_monitors' ? 'Auditing...' : 'Run 5 Monitors'}
            </button>
            <button
              type="button"
              onClick={async () => {
                setBusyAction('autospread');
                try {
                  const res = await autoSpreadAgentsApi();
                  syncFromPayload(res);
                  void autoBackupEncryptedVault();
                  const sr = res.autoSpreadResult;
                  setBanner(
                    sr
                      ? `Updated ${sr.updatedCount} unlocked role(s); preserved ${sr.skippedLockedCount} owner-locked role(s).`
                      : 'Distributed selected eligible chat models across unlocked roles.'
                  );
                } catch (err: unknown) {
                  showError(err, 'Failed to distribute pool models');
                } finally {
                  setBusyAction(null);
                }
              }}
              className="px-3.5 py-2 rounded-xl text-xs font-bold text-[var(--accent)] cursor-pointer"
              style={{ background: 'var(--accent-soft)' }}
            >
              Auto-Spread Selected Models
            </button>
          </div>
        </div>

        {(
          [
            { tier: 'CORE_15', label: 'Core Intelligence Fleet (15)' },
            { tier: 'MISTRAL_SUB_10', label: 'Mistral Specialists & Shadow Voters (10)' },
            { tier: 'COHERE_MONITOR_5', label: 'Cohere Post-Cycle Monitors (5)' },
          ] as const
        ).map((group) => {
          const rows = (adminData?.agents ?? []).filter((a) => (a.tier ?? 'CORE_15') === group.tier);
          if (rows.length === 0) return null;
          return (
            <div key={group.tier} className="space-y-2 pt-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                {group.label} · {rows.length}
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="text-[var(--text-muted)]">
                      <th className="py-2 pr-3 font-semibold">Role</th>
                      <th className="py-2 pr-3 font-semibold">Mandate</th>
                      <th className="py-2 pr-3 font-semibold">Primary Model</th>
                      <th className="py-2 pr-3 font-semibold">Fallback Model</th>
                      <th className="py-2 font-semibold text-right">Enabled</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((agent) => {
                      const eligibleModels = (adminData?.models ?? []).filter((m) =>
                        isEligibleChatModelRecord(m)
                      );
                      const primaryList = eligibleModels.some((m) => m.id === agent.assignedModelId)
                        ? eligibleModels
                        : (adminData?.models ?? []).filter(
                            (m) => isEligibleChatModelRecord(m) || m.id === agent.assignedModelId
                          );
                      const fbList = eligibleModels.some((m) => m.id === agent.fallbackModelId)
                        ? eligibleModels
                        : (adminData?.models ?? []).filter(
                            (m) => isEligibleChatModelRecord(m) || m.id === agent.fallbackModelId
                          );
                      return (
                        <tr key={agent.id}>
                          <td className="py-2.5 pr-3 font-bold text-[var(--text-primary)] whitespace-nowrap">
                            <div className="flex items-center gap-1.5">
                              <span>{agent.name}</span>
                              <button
                                type="button"
                                title={
                                  agent.assignmentLockedByOwner
                                    ? 'Locked by owner (click to allow auto-assign again)'
                                    : 'Click to lock this agent assignment'
                                }
                                onClick={async () => {
                                  try {
                                    const nextLock = !agent.assignmentLockedByOwner;
                                    const res = await updateAgentAssignmentApi(
                                      agent.id,
                                      nextLock ? { lock: true } : { unlock: true }
                                    );
                                    syncFromPayload(res);
                                    const syncedCloud = await syncModelLocksToCloud();
                                    void autoBackupEncryptedVault(undefined, { skipModelLocksSync: true });
                                    setBanner(
                                      nextLock
                                        ? `${agent.name}: locked primary & fallback${syncedCloud ? ' (synced to cloud).' : ' (saved locally — sign in to sync).'}`
                                        : `${agent.name}: unlocked assignment${syncedCloud ? ' (synced to cloud).' : '.'}`
                                    );
                                  } catch (err: unknown) {
                                    showError(err, `Failed to update lock for ${agent.name}`);
                                  }
                                }}
                                className={`inline-flex items-center gap-0.5 text-[10px] font-bold cursor-pointer ${
                                  agent.assignmentLockedByOwner
                                    ? 'text-amber-400'
                                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                                }`}
                              >
                                {agent.assignmentLockedByOwner ? (
                                  <Lock className="w-3 h-3" />
                                ) : (
                                  <Unlock className="w-3 h-3" />
                                )}
                              </button>
                            </div>
                            {agent.parentAgentId && (
                              <div className="text-[10px] font-normal text-[var(--text-muted)]">
                                Supports {agent.parentAgentId.toUpperCase()}
                                {typeof agent.shadowVotesCount === 'number' && agent.shadowVotesCount > 0
                                  ? ` · ${agent.shadowVotesCount} shadow votes`
                                  : ''}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 pr-3 text-[var(--text-muted)] max-w-xs">
                            <div>{agent.roleDescription}</div>
                            {agent.lastAuditAction && (
                              <div className="text-[10px] text-[var(--accent)] mt-0.5">
                                {agent.lastAuditAction}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 pr-3">
                            <select
                              value={agent.assignedModelId}
                              onChange={async (e) => {
                                try {
                                  const res = await updateAgentAssignmentApi(agent.id, {
                                    assignedModelId: e.target.value,
                                  });
                                  syncFromPayload(res);
                                  void autoBackupEncryptedVault();
                                } catch (err: unknown) {
                                  showError(err, `Failed to update primary model for ${agent.name}`);
                                }
                              }}
                              className="px-2.5 py-1.5 rounded-lg text-xs text-[var(--text-primary)] max-w-[210px]"
                              style={{ background: 'var(--surface-subtle)' }}
                            >
                              {agent.assignedModelId && !primaryList.some((m) => m.id === agent.assignedModelId) && (
                                <option value={agent.assignedModelId}>
                                  [Unavailable] {agent.assignedModelId}
                                </option>
                              )}
                              {primaryList.map((m) => (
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
                                try {
                                  const res = await updateAgentAssignmentApi(agent.id, {
                                    fallbackModelId: e.target.value,
                                  });
                                  syncFromPayload(res);
                                  void autoBackupEncryptedVault();
                                } catch (err: unknown) {
                                  showError(err, `Failed to update fallback model for ${agent.name}`);
                                }
                              }}
                              className="px-2.5 py-1.5 rounded-lg text-xs text-[var(--text-primary)] max-w-[210px]"
                              style={{ background: 'var(--surface-subtle)' }}
                            >
                              {agent.fallbackModelId && !fbList.some((m) => m.id === agent.fallbackModelId) && (
                                <option value={agent.fallbackModelId}>
                                  [Unavailable] {agent.fallbackModelId}
                                </option>
                              )}
                              {fbList.map((m) => (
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
                                try {
                                  const res = await updateAgentAssignmentApi(agent.id, {
                                    enabled: e.target.checked,
                                  });
                                  syncFromPayload(res);
                                  void autoBackupEncryptedVault();
                                } catch (err: unknown) {
                                  showError(err, `Failed to update ${agent.name}`);
                                }
                              }}
                              className="accent-[var(--accent)]"
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          );
        })}

        {(adminData?.monitorAuditLog?.length ?? 0) > 0 && (
          <div className="pt-3 space-y-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
              Recent Monitor Audit &amp; Repair Log
            </h3>
            <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
              {(adminData?.monitorAuditLog ?? []).slice(0, 12).map((entry) => (
                <div
                  key={entry.id}
                  className="rounded-xl px-3 py-2 text-[11px] flex flex-wrap items-start justify-between gap-2"
                  style={{ background: 'var(--card-bg)' }}
                >
                  <div className="space-y-0.5">
                    <span className="font-bold text-[var(--text-primary)]">{entry.monitorName}</span>
                    <span className="text-[var(--text-muted)]"> · {entry.modelUsed}</span>
                    <div className="text-[var(--text-secondary)]">{entry.finding}</div>
                    <div className="text-[var(--accent)]">{entry.actionTaken}</div>
                  </div>
                  <span className="font-mono-num text-[10px] text-[var(--text-muted)] whitespace-nowrap">
                    {formatLocalDateTime(entry.createdAt)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* 2-Season Historical Calibration & Past Card-Tab Learning Repair */}
      <section className="pitch-glass-card rounded-3xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-[var(--accent)]" />
              <h2 className="font-display font-bold text-base text-[var(--text-primary)]">
                2-Season Calibration &amp; Card-Tab Learning Repair
              </h2>
            </div>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Train Dixon-Coles league priors, referee strictness, and Brier calibration on 2024/25 &amp; 2025/26 European matches, and audit past VOID/PENDING Card-tab records.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={async () => {
                setBusyAction('repair_cards');
                try {
                  const res = await auditRepairPastCardsApi();
                  syncFromPayload(res);
                  setBanner(res.repairResult?.summary || 'Past Card & Attacker audit complete.');
                } catch (err: unknown) {
                  showError(err, 'Failed to audit past Cards/Attackers');
                } finally {
                  setBusyAction(null);
                }
              }}
              className="px-3.5 py-2 rounded-xl text-xs font-semibold text-[var(--text-primary)] cursor-pointer disabled:opacity-50"
              style={{ background: 'var(--card-bg)' }}
            >
              {busyAction === 'repair_cards' ? 'Auditing Cards...' : 'Audit & Repair Past Cards'}
            </button>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={async () => {
                setBusyAction('train_2s');
                try {
                  const res = await runTwoSeasonCalibrationApi();
                  syncFromPayload(res);
                  setBanner(
                    res.trainingResult?.summary || '2-season historical calibration updated.'
                  );
                } catch (err: unknown) {
                  showError(err, '2-season calibration failed');
                } finally {
                  setBusyAction(null);
                }
              }}
              className="px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50"
              style={{ background: 'var(--accent)', color: 'var(--accent-contrast)' }}
            >
              {busyAction === 'train_2s' ? 'Training...' : 'Run 2-Season Calibration'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div className="rounded-xl p-3" style={{ background: 'var(--card-bg)' }}>
            <div className="text-[var(--text-muted)]">Historical Matches</div>
            <div className="font-mono-num text-lg font-extrabold text-[var(--text-primary)]">
              {adminData?.twoSeasonCalibration?.totalMatches ?? 0}
            </div>
            <div className="text-[10px] text-[var(--text-muted)]">
              {adminData?.twoSeasonCalibration?.leaguesCovered ?? 0} leagues (24/25–25/26)
            </div>
          </div>
          <div className="rounded-xl p-3" style={{ background: 'var(--card-bg)' }}>
            <div className="text-[var(--text-muted)]">Brier Calibration</div>
            <div className="font-mono-num text-lg font-extrabold text-[var(--accent)]">
              {adminData?.twoSeasonCalibration
                ? `${adminData.twoSeasonCalibration.brierBefore.toFixed(4)} → ${adminData.twoSeasonCalibration.brierAfter.toFixed(4)}`
                : '—'}
            </div>
            <div className="text-[10px] text-[var(--text-muted)]">
              logitScale {adminData?.twoSeasonCalibration?.logitScale ?? '1.00'}
            </div>
          </div>
          <div className="rounded-xl p-3" style={{ background: 'var(--card-bg)' }}>
            <div className="text-[var(--text-muted)]">Past Cards Status</div>
            <div className="font-mono-num text-lg font-extrabold text-[var(--text-primary)]">
              {adminData?.pastCardsRepairSummary?.cardsSettledWinLoss ?? 0} W/L
            </div>
            <div className="text-[10px] text-[var(--text-muted)]">
              {adminData?.pastCardsRepairSummary?.cardsVoidTotal ?? 0} VOID legacy
            </div>
          </div>
          <div className="rounded-xl p-3" style={{ background: 'var(--card-bg)' }}>
            <div className="text-[var(--text-muted)]">Past Attackers / SoT</div>
            <div className="font-mono-num text-lg font-extrabold text-[var(--text-primary)]">
              {adminData?.pastCardsRepairSummary?.attackersSettledWinLoss ?? 0} W/L
            </div>
            <div className="text-[10px] text-[var(--text-muted)]">
              {adminData?.pastCardsRepairSummary?.attackersPendingLegacy ?? 0} legacy pending
            </div>
          </div>
        </div>

        {adminData?.twoSeasonCalibration?.briefingSummary && (
          <div
            className="rounded-xl px-3.5 py-2.5 text-xs text-[var(--text-secondary)]"
            style={{ background: 'var(--card-bg)' }}
          >
            {adminData.twoSeasonCalibration.briefingSummary}
          </div>
        )}
      </section>

      {reauthPending && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: 'rgba(2, 6, 23, 0.72)' }}
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const pw = reauthDraft.trim();
              if (!pw) return;
              setBusyAction('reauth');
              try {
                const loginRes = await loginAdmin(pw, true);
                if (!loginRes.authenticated) {
                  showError(loginRes.error || 'Invalid owner passcode.', 'Re-verification failed');
                  return;
                }
                sessionPasscodeRef.current = pw;
                setReauthDraft('');
                const pending = reauthPending;
                setReauthPending(null);
                setBanner('Session refreshed for 30 days. Continuing your action...');
                await pending.retry();
              } finally {
                setBusyAction(null);
              }
            }}
            className="pitch-glass-card rounded-3xl p-6 max-w-sm w-full space-y-4"
          >
            <div className="space-y-1">
              <h3 className="font-display font-bold text-base text-[var(--text-primary)]">
                Quick Session Refresh
              </h3>
              <p className="text-xs text-[var(--text-muted)]">
                Re-enter your owner passcode to renew your 30-day session and continue ({reauthPending.label}).
              </p>
            </div>
            <input
              type="password"
              value={reauthDraft}
              onChange={(e) => setReauthDraft(e.target.value)}
              placeholder="Owner passcode"
              autoFocus
              required
              className="w-full px-3.5 py-2.5 rounded-xl text-sm text-[var(--text-primary)]"
              style={{ background: 'var(--surface-subtle)' }}
            />
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setReauthPending(null);
                  setReauthDraft('');
                }}
                className="px-3.5 py-2 rounded-xl text-xs font-semibold text-[var(--text-secondary)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyAction === 'reauth'}
                className="px-4 py-2 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-60"
                style={{ background: 'var(--accent)', color: 'var(--accent-contrast)' }}
              >
                {busyAction === 'reauth' ? 'Verifying...' : 'Renew & Retry'}
              </button>
            </div>
          </form>
        </div>
      )}

      <ErrorDialog
        error={errorModal?.state ?? null}
        onClose={() => setErrorModal(null)}
        onRetry={errorModal?.onRetry}
        showTechnicalDetails={true}
      />
    </div>
  );
};
