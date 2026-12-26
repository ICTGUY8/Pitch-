import type {
  AiAgentConfig,
  AiModelRecord,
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
  if (provider.userLockedModels === true && selectedEligibleCount > 0) return false;
  if (selectedEligibleCount >= 1 && provider.status === 'CONNECTED') return false;
  return true;
}

/**
 * Excludes non-chat/non-completion models (transcription, speech/STT/TTS, audio,
 * embeddings, FIM/code-fill, OCR, rerankers, moderation, vision-only preview, image gen).
 */
export const NON_CHAT_MODEL_RE =
  /embedding|whisper|lyria|prompt-guard|\bguard\b|tts|audio|orpheus|playai|moderation|safeguard|rerank|vision-preview|transcribe|\bfim\b|-fim-|code-fim|\bstt\b|\basr\b|\bocr\b|speech|realtime|image-gen|imagen|dall-e|sora|veo/i;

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
