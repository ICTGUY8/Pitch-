import type {
  AdminDashboardPayload,
  ProviderType,
  PublicDashboardPayload,
} from '../types/pitch';

export async function fetchPublicDashboard(): Promise<PublicDashboardPayload> {
  const resp = await fetch('/api/public/dashboard');
  if (!resp.ok) {
    throw new Error(`Failed to load dashboard (${resp.status})`);
  }
  return (await resp.json()) as PublicDashboardPayload;
}

export async function checkAdminSession(): Promise<boolean> {
  try {
    const resp = await fetch('/api/admin/session', { credentials: 'include' });
    if (!resp.ok) return false;
    const data = await resp.json();
    return Boolean(data?.authenticated);
  } catch {
    return false;
  }
}

export async function loginAdmin(passphrase: string): Promise<{ authenticated: boolean; error?: string }> {
  const resp = await fetch('/api/admin/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ passphrase }),
  });
  const data = await resp.json();
  if (!resp.ok) {
    return { authenticated: false, error: data?.error || 'Invalid passphrase.' };
  }
  return { authenticated: Boolean(data?.authenticated) };
}

export async function logoutAdmin(): Promise<void> {
  await fetch('/api/admin/logout', { method: 'POST', credentials: 'include' });
}

export async function fetchAdminState(): Promise<AdminDashboardPayload> {
  const resp = await fetch('/api/admin/state', { credentials: 'include' });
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
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify(payload),
  });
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
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify(payload),
  });
  if (!resp.ok) throw new Error('Failed to add provider');
  return (await resp.json()) as AdminDashboardPayload;
}

export async function saveProviderConfigApi(
  providerId: string,
  payload: { apiKey?: string; endpoint?: string; enabled?: boolean }
): Promise<AdminDashboardPayload> {
  const resp = await fetch(`/api/admin/providers/${encodeURIComponent(providerId)}/key`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify(payload),
  });
  if (!resp.ok) throw new Error('Failed to update provider');
  return (await resp.json()) as AdminDashboardPayload;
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
    credentials: 'include',
  });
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
    credentials: 'include',
  });
  if (!resp.ok) throw new Error('Failed to toggle model');
  return (await resp.json()) as AdminDashboardPayload;
}

export async function autoSpreadAgentsApi(): Promise<AdminDashboardPayload> {
  const resp = await fetch('/api/admin/agents/auto-spread', {
    method: 'POST',
    credentials: 'include',
  });
  if (!resp.ok) throw new Error('Failed to auto-spread agents');
  return (await resp.json()) as AdminDashboardPayload;
}

export async function updateAgentAssignmentApi(
  agentId: string,
  payload: { assignedModelId?: string; fallbackModelId?: string; enabled?: boolean }
): Promise<AdminDashboardPayload> {
  const resp = await fetch(`/api/admin/agents/${encodeURIComponent(agentId)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify(payload),
  });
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
    credentials: 'include',
  });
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
    credentials: 'include',
  });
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
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify(payload),
  });
  if (!resp.ok) throw new Error('Manual settlement failed');
  return (await resp.json()) as AdminDashboardPayload;
}
