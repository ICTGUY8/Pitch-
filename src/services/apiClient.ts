import type {
  AdminDashboardPayload,
  EncryptedVaultEnvelope,
  PostMortemState,
  ProviderOptions,
  ProviderType,
  PublicDashboardPayload,
} from '../types/pitch';

let adminBearerToken: string | null = null;

function readSessionBearer(): string | null {
  return adminBearerToken;
}

function storeSessionBearer(token: string | null) {
  adminBearerToken = token;
}

function adminHeaders(withJson = false): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'PitchIQ-Admin',
  };
  if (withJson) {
    headers['Content-Type'] = 'application/json';
  }
  const bearer = readSessionBearer();
  if (bearer) {
    headers.Authorization = `Bearer ${bearer}`;
  }
  return headers;
}

export async function fetchPublicDashboard(): Promise<PublicDashboardPayload> {
  const resp = await fetch('/api/public/dashboard');
  if (!resp.ok) {
    throw new Error(`Failed to load dashboard (${resp.status})`);
  }
  return (await resp.json()) as PublicDashboardPayload;
}

export async function checkAdminSession(): Promise<{
  authenticated: boolean;
  hasCustomPasscode: boolean;
  passcodeConfigured: boolean;
}> {
  try {
    const resp = await fetch('/api/admin/session', {
      headers: adminHeaders(false),
      credentials: 'include',
    });
    if (!resp.ok) {
      return { authenticated: false, hasCustomPasscode: false, passcodeConfigured: true };
    }
    const data = await resp.json();
    const ok = Boolean(data?.authenticated);
    if (!ok) storeSessionBearer(null);
    return {
      authenticated: ok,
      hasCustomPasscode: Boolean(data?.hasCustomPasscode),
      passcodeConfigured: data?.passcodeConfigured !== false,
    };
  } catch {
    return { authenticated: false, hasCustomPasscode: false, passcodeConfigured: true };
  }
}

export async function loginAdmin(
  passphrase: string,
  rememberDevice = true
): Promise<{ authenticated: boolean; error?: string }> {
  const resp = await fetch('/api/admin/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'PitchIQ-Admin' },
    credentials: 'include',
    body: JSON.stringify({ passphrase, rememberDevice }),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    storeSessionBearer(null);
    return { authenticated: false, error: data?.error || 'Invalid owner passcode.' };
  }
  if (typeof data?.bearerToken === 'string' && data.bearerToken) {
    storeSessionBearer(data.bearerToken);
  }
  return { authenticated: Boolean(data?.authenticated) };
}

export async function logoutAdmin(): Promise<void> {
  storeSessionBearer(null);
  await fetch('/api/admin/logout', {
    method: 'POST',
    headers: { 'X-Requested-With': 'PitchIQ-Admin' },
    credentials: 'include',
  }).catch(() => {});
}

export async function updateAdminPasscodeApi(payload: {
  currentPasscode: string;
  newPasscode?: string;
  resetToEnvSecret?: boolean;
}): Promise<AdminDashboardPayload> {
  const resp = await fetch('/api/admin/security/passcode', {
    method: 'POST',
    headers: adminHeaders(true),
    credentials: 'include',
    body: JSON.stringify(payload),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(data?.error || 'Failed to update owner passcode.');
  if (typeof data?.bearerToken === 'string' && data.bearerToken) {
    storeSessionBearer(data.bearerToken);
  }
  return data as AdminDashboardPayload;
}

export async function updateCronSecretApi(payload: {
  cronSecret?: string;
  resetToEnvSecret?: boolean;
}): Promise<AdminDashboardPayload> {
  const resp = await fetch('/api/admin/security/cron-secret', {
    method: 'POST',
    headers: adminHeaders(true),
    credentials: 'include',
    body: JSON.stringify(payload),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(data?.error || 'Failed to save cron secret.');
  return data as AdminDashboardPayload;
}

export async function fetchAdminState(): Promise<AdminDashboardPayload> {
  const resp = await fetch('/api/admin/state', {
    headers: adminHeaders(false),
    credentials: 'include',
  });
  if (resp.status === 401) storeSessionBearer(null);
  if (!resp.ok) throw new Error(`Admin state error (${resp.status})`);
  return (await resp.json()) as AdminDashboardPayload;
}

export async function updatePipelineSettingsApi(payload: {
  over25Threshold?: number;
  bttsThreshold?: number;
  cardsThreshold?: number;
  attackerThreshold?: number;
  shotsThreshold?: number;
  automationEnabled?: boolean;
  postMortemProviderId?: string | null;
  postMortemModelId?: string | null;
  autoTuneThresholdsEnabled?: boolean;
}): Promise<AdminDashboardPayload> {
  const resp = await fetch('/api/admin/settings', {
    method: 'POST',
    headers: adminHeaders(true),
    credentials: 'include',
    body: JSON.stringify(payload),
  });
  if (resp.status === 401) storeSessionBearer(null);
  if (!resp.ok) throw new Error('Failed to save settings');
  return (await resp.json()) as AdminDashboardPayload;
}

export async function addAdminProviderApi(payload: {
  name: string;
  providerType: ProviderType;
  endpoint: string;
  apiKey?: string;
  providerOptions?: ProviderOptions;
}): Promise<AdminDashboardPayload> {
  const resp = await fetch('/api/admin/providers', {
    method: 'POST',
    headers: adminHeaders(true),
    credentials: 'include',
    body: JSON.stringify(payload),
  });
  if (resp.status === 401) storeSessionBearer(null);
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(data?.error || 'Failed to add provider');
  return data as AdminDashboardPayload;
}

export interface ProviderTestResult {
  success: boolean;
  status: string;
  latencyMs: number;
  message: string;
}

export async function saveProviderConfigApi(
  providerId: string,
  payload: {
    apiKey?: string;
    endpoint?: string;
    enabled?: boolean;
    providerOptions?: ProviderOptions;
    userLockedModels?: boolean;
    testAfterSave?: boolean;
  }
): Promise<AdminDashboardPayload & { testResult?: ProviderTestResult }> {
  const resp = await fetch(`/api/admin/providers/${encodeURIComponent(providerId)}/key`, {
    method: 'POST',
    headers: adminHeaders(true),
    credentials: 'include',
    body: JSON.stringify(payload),
  });
  if (resp.status === 401) storeSessionBearer(null);
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(data?.error || 'Failed to update provider');
  return data as AdminDashboardPayload & { testResult?: ProviderTestResult };
}

export async function addManualModelForProviderApi(
  providerId: string,
  modelIdentifier: string
): Promise<AdminDashboardPayload> {
  const resp = await fetch(`/api/admin/providers/${encodeURIComponent(providerId)}/models/manual`, {
    method: 'POST',
    headers: adminHeaders(true),
    credentials: 'include',
    body: JSON.stringify({ modelIdentifier }),
  });
  if (resp.status === 401) storeSessionBearer(null);
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(data?.error || 'Failed to add model');
  return data as AdminDashboardPayload;
}

export async function testProviderConnectionApi(
  providerId: string
): Promise<AdminDashboardPayload & { testResult: ProviderTestResult }> {
  const resp = await fetch(`/api/admin/providers/${encodeURIComponent(providerId)}/test`, {
    method: 'POST',
    headers: adminHeaders(false),
    credentials: 'include',
  });
  if (resp.status === 401) storeSessionBearer(null);
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(data?.error || 'Connection test failed');
  return data as AdminDashboardPayload & { testResult: ProviderTestResult };
}

export async function clearProviderOverrideApi(
  providerId: string
): Promise<AdminDashboardPayload & { testResult?: ProviderTestResult }> {
  const resp = await fetch(`/api/admin/providers/${encodeURIComponent(providerId)}/key`, {
    method: 'DELETE',
    headers: adminHeaders(false),
    credentials: 'include',
  });
  if (resp.status === 401) storeSessionBearer(null);
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(data?.error || 'Failed to clear override');
  return data as AdminDashboardPayload & { testResult?: ProviderTestResult };
}

export async function discoverModelsForProviderApi(
  providerId: string
): Promise<
  AdminDashboardPayload & {
    discoveryResult?: {
      success: boolean;
      count: number;
      errorMessage: string | null;
      needsBaseUrl?: boolean;
    };
  }
> {
  const resp = await fetch(`/api/admin/providers/${encodeURIComponent(providerId)}/discover`, {
    method: 'POST',
    headers: adminHeaders(false),
    credentials: 'include',
  });
  if (resp.status === 401) storeSessionBearer(null);
  if (!resp.ok) throw new Error('Discovery request failed');
  return (await resp.json()) as AdminDashboardPayload & {
    discoveryResult?: {
      success: boolean;
      count: number;
      errorMessage: string | null;
      needsBaseUrl?: boolean;
    };
  };
}

export async function toggleModelInPoolApi(modelId: string): Promise<AdminDashboardPayload> {
  const resp = await fetch(`/api/admin/models/${encodeURIComponent(modelId)}/toggle-pool`, {
    method: 'POST',
    headers: adminHeaders(false),
    credentials: 'include',
  });
  if (resp.status === 401) storeSessionBearer(null);
  if (!resp.ok) throw new Error('Failed to toggle model');
  return (await resp.json()) as AdminDashboardPayload;
}

export async function autoSpreadAgentsApi(): Promise<AdminDashboardPayload> {
  const resp = await fetch('/api/admin/agents/auto-spread', {
    method: 'POST',
    headers: adminHeaders(false),
    credentials: 'include',
  });
  if (resp.status === 401) storeSessionBearer(null);
  if (!resp.ok) throw new Error('Failed to auto-spread agents');
  return (await resp.json()) as AdminDashboardPayload & {
    autoSpreadResult?: { updatedCount: number; skippedLockedCount: number };
  };
}

export async function updateAgentAssignmentApi(
  agentId: string,
  payload: { assignedModelId?: string; fallbackModelId?: string; enabled?: boolean; lock?: boolean; unlock?: boolean }
): Promise<AdminDashboardPayload> {
  const resp = await fetch(`/api/admin/agents/${encodeURIComponent(agentId)}`, {
    method: 'POST',
    headers: adminHeaders(true),
    credentials: 'include',
    body: JSON.stringify(payload),
  });
  if (resp.status === 401) storeSessionBearer(null);
  if (!resp.ok) throw new Error('Failed to update agent');
  return (await resp.json()) as AdminDashboardPayload;
}

export async function triggerAdminRunNowApi(): Promise<
  AdminDashboardPayload & {
    runSummary?: {
      fetchedFixtures: number;
      flashscoreFixtures?: number;
      shortlistedCount: number;
      verifiedCount: number;
      rejectedCount: number;
      cardVerifiedCount?: number;
      attackerVerifiedCount?: number;
      shotsVerifiedCount?: number;
      combinationsBuilt: number;
    };
  }
> {
  const resp = await fetch('/api/admin/run-now', {
    method: 'POST',
    headers: adminHeaders(false),
    credentials: 'include',
  });
  if (resp.status === 401) storeSessionBearer(null);
  if (!resp.ok) throw new Error('Pipeline run failed');
  return (await resp.json()) as AdminDashboardPayload & {
    runSummary?: {
      fetchedFixtures: number;
      flashscoreFixtures?: number;
      shortlistedCount: number;
      verifiedCount: number;
      rejectedCount: number;
      cardVerifiedCount?: number;
      attackerVerifiedCount?: number;
      shotsVerifiedCount?: number;
      combinationsBuilt: number;
    };
  };
}

export async function triggerAdminSettleNowApi(): Promise<
  AdminDashboardPayload & { settlementResult?: { settledCount: number } }
> {
  const resp = await fetch('/api/admin/settle-now', {
    method: 'POST',
    headers: adminHeaders(false),
    credentials: 'include',
  });
  if (resp.status === 401) storeSessionBearer(null);
  if (!resp.ok) throw new Error('Settlement check failed');
  return (await resp.json()) as AdminDashboardPayload & {
    settlementResult?: { settledCount: number };
  };
}

export async function manualSettlePredictionApi(payload: {
  predictionId?: string;
  cardPredictionId?: string;
  attackerPredictionId?: string;
  outcomeStatus?: 'WON' | 'LOST' | 'VOID' | 'POSTPONED';
  settledCardType?: 'YELLOW' | 'SECOND_YELLOW' | 'RED' | 'NONE';
  settledOutcomeType?: 'GOAL' | 'ASSIST' | 'GOAL_AND_ASSIST' | 'TWO_PLUS_SOT' | 'NONE';
  homeGoals?: number;
  awayGoals?: number;
  matchStatus?: 'FINISHED' | 'POSTPONED' | 'CANCELLED';
}): Promise<AdminDashboardPayload> {
  const resp = await fetch('/api/admin/manual-settle', {
    method: 'POST',
    headers: adminHeaders(true),
    credentials: 'include',
    body: JSON.stringify(payload),
  });
  if (resp.status === 401) storeSessionBearer(null);
  if (!resp.ok) throw new Error('Manual settlement failed');
  return (await resp.json()) as AdminDashboardPayload;
}

export async function triggerPostMortemRunApi(): Promise<
  AdminDashboardPayload & {
    postMortemResult?: {
      analyzedCount: number;
      over25Threshold: number;
      bttsThreshold: number;
      cardsThreshold?: number;
      attackerThreshold?: number;
      shotsThreshold?: number;
      summary: string;
    };
  }
> {
  const resp = await fetch('/api/admin/post-mortem/run', {
    method: 'POST',
    headers: adminHeaders(false),
    credentials: 'include',
  });
  if (resp.status === 401) storeSessionBearer(null);
  if (!resp.ok) throw new Error('Post-mortem analysis failed');
  return (await resp.json()) as AdminDashboardPayload & {
    postMortemResult?: {
      analyzedCount: number;
      over25Threshold: number;
      bttsThreshold: number;
      cardsThreshold?: number;
      attackerThreshold?: number;
      shotsThreshold?: number;
      summary: string;
    };
  };
}

export async function fetchPostMortemMemoryApi(): Promise<{
  memory: PostMortemState;
  thresholds: {
    over25Threshold: number;
    bttsThreshold: number;
    cardsThreshold: number;
    attackerThreshold: number;
    shotsThreshold?: number;
  };
}> {
  const resp = await fetch('/api/admin/post-mortem/memory', {
    headers: adminHeaders(false),
    credentials: 'include',
  });
  if (resp.status === 401) storeSessionBearer(null);
  if (!resp.ok) throw new Error('Failed to load post-mortem memory');
  return (await resp.json()) as {
    memory: PostMortemState;
    thresholds: {
      over25Threshold: number;
      bttsThreshold: number;
      cardsThreshold: number;
      attackerThreshold: number;
      shotsThreshold?: number;
    };
  };
}

export async function mergePostMortemMemoryApi(payload: {
  memory: Partial<PostMortemState>;
  thresholds?: {
    over25Threshold?: number;
    bttsThreshold?: number;
    cardsThreshold?: number;
    attackerThreshold?: number;
    shotsThreshold?: number;
  };
}): Promise<AdminDashboardPayload> {
  const resp = await fetch('/api/admin/post-mortem/memory/merge', {
    method: 'POST',
    headers: adminHeaders(true),
    credentials: 'include',
    body: JSON.stringify(payload),
  });
  if (resp.status === 401) storeSessionBearer(null);
  if (!resp.ok) throw new Error('Failed to merge post-mortem memory');
  return (await resp.json()) as AdminDashboardPayload;
}

export async function exportEncryptedVaultApi(passcode: string): Promise<EncryptedVaultEnvelope> {
  const resp = await fetch('/api/admin/vault/export', {
    method: 'POST',
    headers: adminHeaders(true),
    credentials: 'include',
    body: JSON.stringify({ passcode }),
  });
  if (resp.status === 401) storeSessionBearer(null);
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(data?.error || 'Failed to export encrypted vault');
  return data.envelope as EncryptedVaultEnvelope;
}

export async function restoreEncryptedVaultApi(
  passcode: string,
  envelope: EncryptedVaultEnvelope
): Promise<
  AdminDashboardPayload & {
    vaultRestoreResult?: { restoredKeys: number; restoredCustomProviders: number };
  }
> {
  const resp = await fetch('/api/admin/vault/restore', {
    method: 'POST',
    headers: adminHeaders(true),
    credentials: 'include',
    body: JSON.stringify({ passcode, envelope }),
  });
  if (resp.status === 401) storeSessionBearer(null);
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(data?.error || 'Failed to restore encrypted vault');
  return data as AdminDashboardPayload & {
    vaultRestoreResult?: { restoredKeys: number; restoredCustomProviders: number };
  };
}

export async function hydrateServerFromCloudApi(): Promise<
  AdminDashboardPayload & {
    cloudHydrationResult?: {
      ok: boolean;
      restoredPredictions: number;
      restoredCards: number;
      restoredAttackers: number;
      restoredFixtures: number;
      restoredCombinations: number;
    };
  }
> {
  const resp = await fetch('/api/admin/cloud/hydrate', {
    method: 'POST',
    headers: adminHeaders(false),
    credentials: 'include',
  });
  if (resp.status === 401) storeSessionBearer(null);
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(data?.error || 'Failed to hydrate server from cloud archive');
  return data;
}

export async function exportLedgerSnapshotApi(): Promise<Record<string, unknown>> {
  const resp = await fetch('/api/admin/ledger/export', {
    headers: adminHeaders(false),
    credentials: 'include',
  });
  if (resp.status === 401) storeSessionBearer(null);
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(data?.error || 'Failed to export permanent ledger');
  return data as Record<string, unknown>;
}

export async function importLedgerSnapshotApi(snapshot: unknown): Promise<
  AdminDashboardPayload & {
    ledgerImportResult?: {
      importedPredictions: number;
      importedCards: number;
      importedAttackers: number;
      importedFixtures: number;
      importedCombinations: number;
    };
  }
> {
  const resp = await fetch('/api/admin/ledger/import', {
    method: 'POST',
    headers: adminHeaders(true),
    credentials: 'include',
    body: JSON.stringify(snapshot),
  });
  if (resp.status === 401) storeSessionBearer(null);
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(data?.error || 'Failed to import permanent ledger');
  return data;
}

export async function resetFotMobCooldownApi(): Promise<AdminDashboardPayload> {
  const resp = await fetch('/api/admin/fotmob/reset-cooldown', {
    method: 'POST',
    headers: adminHeaders(false),
    credentials: 'include',
  });
  if (resp.status === 401) storeSessionBearer(null);
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(data?.error || 'Failed to reset FotMob cooldown');
  return data as AdminDashboardPayload;
}

export async function toggleFotMobEnabledApi(enabled: boolean): Promise<AdminDashboardPayload> {
  const resp = await fetch('/api/admin/fotmob/toggle-enabled', {
    method: 'POST',
    headers: adminHeaders(true),
    credentials: 'include',
    body: JSON.stringify({ enabled }),
  });
  if (resp.status === 401) storeSessionBearer(null);
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(data?.error || 'Failed to update FotMob source toggle');
  return data as AdminDashboardPayload;
}

export async function hydrateAdminAssetsApi(): Promise<
  AdminDashboardPayload & {
    assetHydrationResult?: {
      crestsFetched: number;
      photosFetched: number;
      propagatedRecords: number;
    };
  }
> {
  const resp = await fetch('/api/admin/assets/hydrate', {
    method: 'POST',
    headers: adminHeaders(false),
    credentials: 'include',
  });
  if (resp.status === 401) storeSessionBearer(null);
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(data?.error || 'Failed to hydrate club crests and player photos');
  return data;
}

export async function saveApiAnythingConfigApi(payload: {
  enabled: boolean;
  autoDiscover?: boolean;
  autoLearn?: boolean;
  maxCallsPerRun?: number;
  rules: Array<{
    id?: string;
    site: string;
    operation: string;
    allowedParams: string[];
    cacheMinutes: number;
    label?: string;
    origin?: 'MANUAL' | 'AUTO_AGENT';
    purpose?: string;
    paused?: boolean;
  }>;
}): Promise<AdminDashboardPayload> {
  const resp = await fetch('/api/admin/api-anything/config', {
    method: 'POST',
    headers: adminHeaders(true),
    credentials: 'include',
    body: JSON.stringify(payload),
  });
  if (resp.status === 401) storeSessionBearer(null);
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(data?.error || 'Failed to save api-anything configuration');
  return data as AdminDashboardPayload;
}

export async function testApiAnythingCallApi(payload: {
  site: string;
  operation: string;
  params?: Record<string, string | number | boolean>;
}): Promise<
  AdminDashboardPayload & {
    apiAnythingTestResult?: {
      ok: boolean;
      latencyMs: number;
      summary: string;
      rawPreview?: string;
      error?: string;
      cached?: boolean;
    };
  }
> {
  const resp = await fetch('/api/admin/api-anything/test', {
    method: 'POST',
    headers: adminHeaders(true),
    credentials: 'include',
    body: JSON.stringify(payload),
  });
  if (resp.status === 401) storeSessionBearer(null);
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(data?.error || 'Failed to test api-anything call');
  return data;
}

export async function runTwoSeasonCalibrationApi(): Promise<
  AdminDashboardPayload & {
    trainingResult?: {
      totalMatches: number;
      leaguesCovered: number;
      brierBefore: number;
      brierAfter: number;
      logitScale: number;
      summary: string;
    };
  }
> {
  const resp = await fetch('/api/admin/training/run-2-season', {
    method: 'POST',
    headers: adminHeaders(false),
    credentials: 'include',
  });
  if (resp.status === 401) storeSessionBearer(null);
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(data?.error || '2-season calibration failed');
  return data;
}

export async function auditRepairPastCardsApi(): Promise<
  AdminDashboardPayload & {
    repairResult?: {
      cardsChecked: number;
      cardsUpdated: number;
      attackersChecked: number;
      attackersUpdated: number;
      summary: string;
    };
  }
> {
  const resp = await fetch('/api/admin/cards/audit-repair', {
    method: 'POST',
    headers: adminHeaders(false),
    credentials: 'include',
  });
  if (resp.status === 401) storeSessionBearer(null);
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(data?.error || 'Card & attacker audit repair failed');
  return data;
}

export async function runCohereMonitorsNowApi(): Promise<
  AdminDashboardPayload & {
    monitorResult?: {
      entriesAdded: number;
      repairedCount: number;
      summary: string;
    };
  }
> {
  const resp = await fetch('/api/admin/monitors/run', {
    method: 'POST',
    headers: adminHeaders(false),
    credentials: 'include',
  });
  if (resp.status === 401) storeSessionBearer(null);
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(data?.error || 'Monitor audit failed');
  return data;
}

export async function repairNonChatAgentsApi(): Promise<
  AdminDashboardPayload & {
    repairResult?: { repairedCount: number; repairedNotes: string[]; lockedWarnings?: string[] };
  }
> {
  const resp = await fetch('/api/admin/agents/repair-non-chat', {
    method: 'POST',
    headers: adminHeaders(false),
    credentials: 'include',
  });
  if (resp.status === 401) storeSessionBearer(null);
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(data?.error || 'Failed to repair non-chat assignments');
  return data;
}

export async function fetchModelLocksApi(): Promise<import('../types/pitch').ModelLocksSnapshot> {
  const resp = await fetch('/api/admin/model-locks', {
    method: 'GET',
    headers: adminHeaders(false),
    credentials: 'include',
  });
  if (resp.status === 401) storeSessionBearer(null);
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(data?.error || 'Failed to read model locks snapshot');
  return data as import('../types/pitch').ModelLocksSnapshot;
}

export async function mergeModelLocksApi(
  snapshot: import('../types/pitch').ModelLocksSnapshot
): Promise<
  AdminDashboardPayload & {
    modelLocksMergeResult?: {
      updatedProviders: number;
      updatedAgents: number;
      restoredModels: number;
    };
  }
> {
  const resp = await fetch('/api/admin/model-locks/merge', {
    method: 'POST',
    headers: adminHeaders(true),
    credentials: 'include',
    body: JSON.stringify(snapshot),
  });
  if (resp.status === 401) storeSessionBearer(null);
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(data?.error || 'Failed to merge model locks from cloud');
  return data as AdminDashboardPayload & {
    modelLocksMergeResult?: {
      updatedProviders: number;
      updatedAgents: number;
      restoredModels: number;
    };
  };
}

