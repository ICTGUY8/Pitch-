import type {
  AdminDashboardPayload,
  ProviderType,
  PublicDashboardPayload,
} from '../types/pitch';

const ADMIN_BEARER_KEY = 'pitchiq_ops_bearer_v1';
let adminBearerToken: string | null = null;

function readSessionBearer(): string | null {
  if (adminBearerToken) return adminBearerToken;
  try {
    const saved = sessionStorage.getItem(ADMIN_BEARER_KEY);
    if (saved) {
      adminBearerToken = saved;
      return saved;
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function storeSessionBearer(token: string | null) {
  adminBearerToken = token;
  try {
    if (token) {
      sessionStorage.setItem(ADMIN_BEARER_KEY, token);
    } else {
      sessionStorage.removeItem(ADMIN_BEARER_KEY);
    }
  } catch {
    // ignore storage errors
  }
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
}> {
  try {
    const resp = await fetch('/api/admin/session', {
      headers: adminHeaders(false),
      credentials: 'include',
    });
    if (!resp.ok) return { authenticated: false, hasCustomPasscode: false };
    const data = await resp.json();
    const ok = Boolean(data?.authenticated);
    if (!ok) storeSessionBearer(null);
    return {
      authenticated: ok,
      hasCustomPasscode: Boolean(data?.hasCustomPasscode),
    };
  } catch {
    return { authenticated: false, hasCustomPasscode: false };
  }
}

export async function loginAdmin(
  passphrase: string
): Promise<{ authenticated: boolean; error?: string }> {
  const resp = await fetch('/api/admin/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'PitchIQ-Admin' },
    credentials: 'include',
    body: JSON.stringify({ passphrase }),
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
  automationEnabled?: boolean;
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
  payload: { apiKey?: string; endpoint?: string; enabled?: boolean; testAfterSave?: boolean }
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
  return (await resp.json()) as AdminDashboardPayload;
}

export async function updateAgentAssignmentApi(
  agentId: string,
  payload: { assignedModelId?: string; fallbackModelId?: string; enabled?: boolean }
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
      shortlistedCount: number;
      verifiedCount: number;
      rejectedCount: number;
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
      shortlistedCount: number;
      verifiedCount: number;
      rejectedCount: number;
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
  predictionId: string;
  homeGoals: number;
  awayGoals: number;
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
