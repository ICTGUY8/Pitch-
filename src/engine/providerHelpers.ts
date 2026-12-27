import type {
  AiAgentConfig,
  AiModelRecord,
  ModelLocksSnapshot,
  ProviderConfig,
  ProviderOptions,
  ProviderType,
} from '../types/pitch';

const KNOWN_DEFAULT_ENDPOINTS: Partial<Record<ProviderType, string>> = {
  OPENROUTER: 'https://openrouter.ai/api/v1',
  OPENAI: 'https://api.openai.com/v1',
  GROQ: 'https://api.groq.com/openai/v1',
  COHERE: 'https://api.cohere.ai/compatibility/v1',
  MISTRAL: 'https://api.mistral.ai/v1',
  GEMINI: 'https://generativelanguage.googleapis.com',
};

const FORBIDDEN_HEADER_KEYS = new Set([
  'host',
  'content-length',
  'content-type',
  'authorization',
  'cookie',
  'connection',
  'transfer-encoding',
  'accept-encoding',
]);

/**
 * Cleans and normalizes user-pasted OpenAI/Anthropic-compatible base URLs.
 * Strips accidental endpoint suffixes (/chat/completions, /messages, /models)
 * while preserving /v1 (or /api/v1, /compatibility/v1) prefixes.
 */
export function normalizeProviderBaseUrl(
  rawUrl: string,
  providerType: ProviderType
): string {
  const trimmed = String(rawUrl || '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (providerType === 'OPENAI' && /^https?:\/\/(?:www\.)?openai\.com$/i.test(trimmed)) {
    return 'https://api.openai.com/v1';
  }
  let cleaned = trimmed;
  // Strip accidental full operation paths while retaining version segment
  cleaned = cleaned.replace(/\/(chat\/completions|completions|messages|models)$/i, '');
  cleaned = cleaned.replace(/\/+$/, '');
  return cleaned;
}

/**
 * Owner-saved Base URL ALWAYS takes precedence over server env vars.
 */
export function resolveEffectiveBaseUrl(
  savedEndpoint: string | undefined | null,
  envEndpoint: string | undefined | null,
  providerType: ProviderType
): string {
  const saved = normalizeProviderBaseUrl(savedEndpoint || '', providerType);
  if (saved) return saved;
  const envUrl = normalizeProviderBaseUrl(envEndpoint || '', providerType);
  if (envUrl) return envUrl;
  return KNOWN_DEFAULT_ENDPOINTS[providerType] ?? '';
}

export function isOfficialAnthropicHost(baseUrl: string): boolean {
  try {
    return new URL(baseUrl).hostname.toLowerCase() === 'api.anthropic.com';
  } catch {
    return false;
  }
}

export function sanitizeHeaderMap(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const cleanKey = k.trim().replace(/[\r\n:]/g, '');
    const cleanVal = String(v ?? '').trim().replace(/[\r\n]/g, '');
    if (!cleanKey || !cleanVal) continue;
    if (cleanKey.length > 64 || cleanVal.length > 256) continue;
    if (FORBIDDEN_HEADER_KEYS.has(cleanKey.toLowerCase())) continue;
    if (!/^[a-zA-Z0-9-]+$/.test(cleanKey)) continue;
    out[cleanKey] = cleanVal;
  }
  return out;
}

/**
 * Builds outbound auth + compatibility headers honoring owner-selected authMode,
 * OpenRouter attribution headers, and Anthropic version headers.
 */
export function buildProviderAuthHeaders(
  providerType: ProviderType,
  apiKey: string | null,
  opts?: ProviderOptions,
  options?: { forAnthropicNative?: boolean; withJson?: boolean }
): Record<string, string> {
  const headers: Record<string, string> = {
    ...sanitizeHeaderMap(opts?.customHeaders),
  };
  if (options?.withJson) {
    headers['Content-Type'] = 'application/json';
  }
  if (providerType === 'OPENROUTER') {
    headers['HTTP-Referer'] = headers['HTTP-Referer'] || 'https://pitchiq.app';
    headers['X-Title'] = headers['X-Title'] || 'PitchIQ';
  }

  const mode =
    opts?.authMode ||
    (options?.forAnthropicNative ? 'x-api-key' : 'bearer');

  if (apiKey) {
    if (mode === 'x-api-key') {
      headers['x-api-key'] = apiKey;
    } else if (mode === 'custom-header' && opts?.authHeaderName) {
      const cleanName = opts.authHeaderName.trim().replace(/[\r\n:]/g, '');
      if (
        /^[a-zA-Z0-9-]{2,64}$/.test(cleanName) &&
        !['host', 'content-length', 'content-type', 'cookie'].includes(cleanName.toLowerCase())
      ) {
        headers[cleanName] = apiKey;
      } else {
        headers.Authorization = `Bearer ${apiKey}`;
      }
    } else {
      headers.Authorization = `Bearer ${apiKey}`;
    }
  }

  if (options?.forAnthropicNative || mode === 'x-api-key') {
    headers['anthropic-version'] = headers['anthropic-version'] || '2023-06-01';
  }

  return headers;
}

export type CompatPayloadVariant = 'default' | 'max_completion_tokens' | 'no_temperature';

export function buildCompatChatPayload(
  modelIdentifier: string,
  prompt: string,
  defaultMaxTokens: number,
  opts: ProviderOptions | undefined,
  variant: CompatPayloadVariant = 'default'
): Record<string, unknown> {
  const isReasoning = /(?:^|\/)(o1|o3|o4|gpt-5)(?:[-_.]|$)/i.test(modelIdentifier);
  const maxTok =
    typeof opts?.maxTokens === 'number'
      ? Math.max(defaultMaxTokens, opts.maxTokens)
      : defaultMaxTokens;
  const body: Record<string, unknown> = {
    model: modelIdentifier,
    stream: Boolean(opts?.streaming),
    messages: [{ role: 'user', content: prompt }],
  };
  if (variant === 'max_completion_tokens' || isReasoning) {
    body.max_completion_tokens = maxTok;
  } else {
    body.max_tokens = maxTok;
  }
  if (variant !== 'no_temperature' && !isReasoning) {
    body.temperature = typeof opts?.temperature === 'number' ? opts.temperature : 0.4;
  }
  if (typeof opts?.enableThinking === 'boolean') {
    body.chat_template_kwargs = { enable_thinking: opts.enableThinking };
  }
  return body;
}

export function extractDiscoveredModelList(json: unknown): Array<Record<string, unknown>> {
  if (!json || typeof json !== 'object') return [];
  const obj = json as Record<string, unknown>;
  if (Array.isArray(obj.data)) return obj.data as Array<Record<string, unknown>>;
  if (Array.isArray(obj.models)) return obj.models as Array<Record<string, unknown>>;
  return [];
}

/**
 * Checks whether an OpenRouter model entry is free.
 */
export function isOpenRouterModelFree(item: Record<string, unknown>): boolean {
  const id = String(item.id || '');
  if (id.endsWith(':free')) return true;
  const pricing = (item.pricing && typeof item.pricing === 'object'
    ? item.pricing
    : {}) as Record<string, unknown>;
  const promptPrice = Number.parseFloat(String(pricing.prompt ?? '-1'));
  const completionPrice = Number.parseFloat(String(pricing.completion ?? '-1'));
  return promptPrice === 0 && completionPrice === 0;
}

/**
 * Decides if background bootstrap may update an agent's primary/fallback assignment.
 * NEVER overwrites an owner-locked agent or an existing valid assignment.
 */
export function shouldBootstrapUpdateAgent(
  agent: AiAgentConfig,
  models: AiModelRecord[],
  enabledReadyProviderIds: Set<string>,
  isEligibleFn: (m: AiModelRecord) => boolean
): boolean {
  if (agent.assignmentLockedByOwner === true) return false;
  if (!agent.assignedModelId) return true;
  const current = models.find((m) => m.id === agent.assignedModelId);
  if (!current) return true;
  if (!isEligibleFn(current)) return true;
  return !enabledReadyProviderIds.has(current.providerId);
}

/**
 * Decides if background bootstrap should re-discover models for a provider.
 * Respects user-locked providers and stops re-discovering as soon as >= 1 model is selected.
 */
export function shouldBootstrapRediscoverProvider(
  provider: ProviderConfig,
  selectedEligibleCount: number
): boolean {
  if (!provider.enabled) return false;
  if (provider.userLockedModels === true) return false;
  if (selectedEligibleCount >= 1 && provider.status === 'CONNECTED') return false;
  return true;
}

/**
 * Excludes non-chat/non-completion models (transcription, speech/STT/TTS, audio,
 * embeddings, FIM/code-fill, OCR, rerankers, moderation, vision-only preview, image gen).
 */
export const NON_CHAT_MODEL_RE =
  /embedding|whisper|lyria|prompt-guard|\bguard\b|tts|audio|orpheus|playai|moderation|safeguard|rerank|vision-preview|aya-vision|pixtral|voxtral|codestral|devstral|\bparse\b|translate|transcribe|\bfim\b|-fim-|code-fim|\bstt\b|\basr\b|\bocr\b|speech|realtime|image-gen|imagen|dall-e|sora|veo/i;

export function isEligibleChatModelRecord(
  model: Pick<AiModelRecord, 'available' | 'modelIdentifier' | 'displayName'>
): boolean {
  const haystack = `${model.modelIdentifier} ${model.displayName}`;
  return Boolean(model.available) && !NON_CHAT_MODEL_RE.test(haystack);
}

/**
 * Distributes eligible pool models across agents while strictly skipping any
 * agent whose assignmentLockedByOwner === true.
 */
export function applyAutoSpreadRespectingLocks(
  agents: AiAgentConfig[],
  activePool: AiModelRecord[],
  nowIso: string
): { updatedCount: number; skippedLockedCount: number } {
  let updatedCount = 0;
  let skippedLockedCount = 0;
  if (activePool.length === 0) {
    return { updatedCount, skippedLockedCount };
  }
  let poolIdx = 0;
  for (const agent of agents) {
    if (agent.assignmentLockedByOwner === true) {
      skippedLockedCount++;
      continue;
    }
    const primary = activePool[poolIdx % activePool.length];
    const fallback = activePool[(poolIdx + 1) % activePool.length];
    agent.assignedModelId = primary.id;
    agent.fallbackModelId = fallback.id;
    agent.updatedAt = nowIso;
    poolIdx++;
    updatedCount++;
  }
  return { updatedCount, skippedLockedCount };
}

/**
 * Retains ALL pool-selected and agent-referenced models first before applying any cap,
 * so locked or assigned model IDs can never be dropped from the ledger or vault snapshot.
 */
export function prioritizeModelsForPersistence(
  models: AiModelRecord[],
  agents: Pick<AiAgentConfig, 'assignedModelId' | 'fallbackModelId'>[],
  maxCount = 600
): AiModelRecord[] {
  const referencedIds = new Set<string>();
  for (const agent of agents) {
    if (agent.assignedModelId) referencedIds.add(agent.assignedModelId);
    if (agent.fallbackModelId) referencedIds.add(agent.fallbackModelId);
  }
  const byId = new Map<string, AiModelRecord>();
  for (const m of models) {
    if (m?.id) byId.set(m.id, m);
  }
  const mustKeep: AiModelRecord[] = [];
  const rest: AiModelRecord[] = [];
  for (const m of byId.values()) {
    if (m.selectedForPool === true || referencedIds.has(m.id)) {
      mustKeep.push(m);
    } else {
      rest.push(m);
    }
  }
  const remainingSlots = Math.max(0, maxCount - mustKeep.length);
  return [...mustKeep, ...rest.slice(0, remainingSlots)];
}

/**
 * Merges incoming agents across ALL existing agents (core 15 + Mistral 10 + Cohere 5)
 * AND default core agents, never dropping sub-agents or monitors on vault restore.
 */
export function mergeAgentsPreservingFleet(
  existingAgents: AiAgentConfig[],
  incomingAgents: AiAgentConfig[],
  defaultCoreAgents: AiAgentConfig[]
): AiAgentConfig[] {
  const merged = new Map<string, AiAgentConfig>();
  for (const da of defaultCoreAgents) {
    if (da?.id) merged.set(da.id, { ...da });
  }
  for (const ea of existingAgents) {
    if (ea?.id) merged.set(ea.id, { ...ea });
  }
  for (const ia of incomingAgents) {
    if (!ia?.id) continue;
    const prev = merged.get(ia.id);
    if (!prev) {
      merged.set(ia.id, { ...ia });
      continue;
    }
    const prevLockMs = prev.lockUpdatedAt ? Date.parse(prev.lockUpdatedAt) : NaN;
    const incLockMs = ia.lockUpdatedAt ? Date.parse(ia.lockUpdatedAt) : NaN;
    // Never let an older explicit lock timestamp overwrite a newer explicit lock timestamp
    if (
      Number.isFinite(prevLockMs) &&
      (!Number.isFinite(incLockMs) || incLockMs < prevLockMs)
    ) {
      continue;
    }
    merged.set(ia.id, { ...prev, ...ia });
  }
  const tierOrder: Record<string, number> = { CORE_15: 0, MISTRAL_SUB_10: 1, COHERE_MONITOR_5: 2 };
  return Array.from(merged.values()).sort((a, b) => {
    const ta = tierOrder[a.tier ?? 'CORE_15'] ?? 0;
    const tb = tierOrder[b.tier ?? 'CORE_15'] ?? 0;
    if (ta !== tb) return ta - tb;
    return a.id.localeCompare(b.id);
  });
}

/**
 * Builds a compact, secret-free snapshot of owner model pool locks, selected models,
 * and all 30 agents' assignments & lock states for passwordless Firestore sync.
 */
export function buildModelLocksSnapshot(
  providers: ProviderConfig[],
  models: AiModelRecord[],
  agents: AiAgentConfig[],
  nowIso = new Date().toISOString()
): ModelLocksSnapshot {
  const referencedIds = new Set<string>();
  for (const ag of agents) {
    if (ag.assignedModelId) referencedIds.add(ag.assignedModelId);
    if (ag.fallbackModelId) referencedIds.add(ag.fallbackModelId);
  }
  const selectedModels = models
    .filter((m) => m && m.id && (m.selectedForPool === true || referencedIds.has(m.id)))
    .map((m) => ({ ...m }));

  let latestLockIso = '';
  const trackLatest = (ts: string | null | undefined) => {
    if (!ts) return;
    const ms = Date.parse(ts);
    const cur = latestLockIso ? Date.parse(latestLockIso) : 0;
    if (Number.isFinite(ms) && ms > cur) latestLockIso = ts;
  };

  const providerPrefs = providers.map((p) => {
    const lockTs = p.lockUpdatedAt || (p.userLockedModels ? p.updatedAt : '') || '';
    trackLatest(lockTs);
    return {
      id: p.id,
      enabled: Boolean(p.enabled),
      userLockedModels: Boolean(p.userLockedModels),
      lockUpdatedAt: lockTs,
    };
  });

  const agentLocks = agents.map((a) => {
    const lockTs = a.lockUpdatedAt || (a.assignmentLockedByOwner ? a.updatedAt : '') || '';
    trackLatest(lockTs);
    return {
      id: a.id,
      tier: a.tier,
      assignedModelId: a.assignedModelId || '',
      fallbackModelId: a.fallbackModelId || '',
      enabled: Boolean(a.enabled),
      assignmentLockedByOwner: Boolean(a.assignmentLockedByOwner),
      lockUpdatedAt: lockTs,
    };
  });

  return {
    version: 1,
    updatedAt: latestLockIso || nowIso,
    providerPrefs,
    agentLocks,
    selectedModels,
  };
}

/**
 * Timestamp-aware merge of a non-secret ModelLocksSnapshot into local server state.
 * Untouched local defaults (missing lockUpdatedAt) always accept valid cloud locks;
 * when both sides have explicit lockUpdatedAt timestamps, the strictly newer one wins.
 */
export function reconcileModelLocksSnapshot(
  providers: ProviderConfig[],
  models: AiModelRecord[],
  agents: AiAgentConfig[],
  snapshot: Partial<ModelLocksSnapshot>
): {
  updatedProviders: number;
  updatedAgents: number;
  restoredModels: number;
  nextModels: AiModelRecord[];
} {
  let updatedProviders = 0;
  let updatedAgents = 0;
  let restoredModels = 0;

  const isNewerLock = (localTs: string | null | undefined, incomingTs: string | null | undefined): boolean => {
    const incMs = incomingTs ? Date.parse(incomingTs) : NaN;
    if (!Number.isFinite(incMs)) return false;
    const locMs = localTs ? Date.parse(localTs) : NaN;
    if (!Number.isFinite(locMs)) return true;
    return incMs > locMs;
  };

  if (Array.isArray(snapshot.selectedModels)) {
    const byId = new Map(models.map((m) => [m.id, m]));
    const incomingModelIds = new Set<string>();
    const newerProviderIds = new Set<string>();
    if (Array.isArray(snapshot.providerPrefs)) {
      for (const pp of snapshot.providerPrefs) {
        if (!pp?.id) continue;
        const localProv = providers.find((p) => p.id === pp.id);
        if (localProv && isNewerLock(localProv.lockUpdatedAt, pp.lockUpdatedAt)) {
          newerProviderIds.add(pp.id);
        }
      }
    }
    for (const sm of snapshot.selectedModels) {
      if (!sm?.id || !sm.providerId || !sm.modelIdentifier) continue;
      incomingModelIds.add(sm.id);
      const prev = byId.get(sm.id);
      if (!prev) {
        byId.set(sm.id, { ...sm });
        restoredModels++;
      } else if (newerProviderIds.has(sm.providerId)) {
        byId.set(sm.id, { ...prev, selectedForPool: Boolean(sm.selectedForPool) });
      }
    }
    if (newerProviderIds.size > 0) {
      for (const [id, m] of byId.entries()) {
        if (newerProviderIds.has(m.providerId) && m.selectedForPool && !incomingModelIds.has(id)) {
          byId.set(id, { ...m, selectedForPool: false });
        }
      }
    }
    models = Array.from(byId.values());
  }

  if (Array.isArray(snapshot.providerPrefs)) {
    for (const pref of snapshot.providerPrefs) {
      if (!pref?.id) continue;
      const target = providers.find((p) => p.id === pref.id);
      if (!target) continue;
      if (isNewerLock(target.lockUpdatedAt, pref.lockUpdatedAt)) {
        if (typeof pref.enabled === 'boolean') target.enabled = pref.enabled;
        if (typeof pref.userLockedModels === 'boolean') {
          target.userLockedModels = pref.userLockedModels;
        }
        target.lockUpdatedAt = pref.lockUpdatedAt;
        target.updatedAt = pref.lockUpdatedAt;
        updatedProviders++;
      }
    }
  }

  if (Array.isArray(snapshot.agentLocks)) {
    for (const al of snapshot.agentLocks) {
      if (!al?.id) continue;
      const target = agents.find((a) => a.id === al.id);
      if (!target) continue;
      if (isNewerLock(target.lockUpdatedAt, al.lockUpdatedAt)) {
        if (typeof al.assignedModelId === 'string') target.assignedModelId = al.assignedModelId;
        if (typeof al.fallbackModelId === 'string') target.fallbackModelId = al.fallbackModelId;
        if (typeof al.enabled === 'boolean') target.enabled = al.enabled;
        if (typeof al.assignmentLockedByOwner === 'boolean') {
          target.assignmentLockedByOwner = al.assignmentLockedByOwner;
        }
        target.lockUpdatedAt = al.lockUpdatedAt;
        target.updatedAt = al.lockUpdatedAt;
        updatedAgents++;
      }
    }
  }

  return { updatedProviders, updatedAgents, restoredModels, nextModels: models };
}
