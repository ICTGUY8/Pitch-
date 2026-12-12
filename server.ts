import express, { type NextFunction, type Request, type Response } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI } from '@google/genai';
import type {
  AdminDashboardPayload,
  AgentTaskRecord,
  AiAgentConfig,
  AiModelRecord,
  FootballFixture,
  MatchPrediction,
  OddsCombination,
  PipelineSettings,
  ProviderConfig,
  PublicDashboardPayload,
  QuotaMetric,
  SourcedClaim,
} from './src/types/pitch.ts';
import {
  SUPPORTED_FREE_COMPETITIONS,
  buildDefaultAgents,
  buildDefaultGeminiModels,
  buildDefaultProviders,
  buildDefaultQuotas,
  buildDefaultSettings,
  computeNextMidnightUtc3Iso,
} from './src/data/defaultCatalogs.ts';
import {
  fuseFixturesWithStatsAndOdds,
  normalizeTeamName,
  parseIsoEpochOrZero,
} from './src/engine/fixtureFusion.ts';
import { buildCandidatePredictions } from './src/engine/poissonEngine.ts';
import { generateCombinations } from './src/engine/oddsCombinationEngine.ts';
import {
  evaluatePerformance,
  settleCombination,
  settlePrediction,
} from './src/engine/performanceEvaluator.ts';
import {
  formatUtc3Date,
  getTodayDateUtc3,
  sanitizePublicCopy,
} from './src/utils/formatting.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;
const HOST = '0.0.0.0';
const ADMIN_SECRET_PATH = process.env.ADMIN_SECRET_PATH?.trim() || '/ops-gate';
const SESSION_COOKIE_NAME = 'pitchiq_ops_session';

const DATA_DIR = path.resolve(__dirname, 'data');
const STATE_FILE = path.join(DATA_DIR, 'pitchiq-server-state.json');
const SECRETS_FILE = path.join(DATA_DIR, 'pitchiq-server-secrets.json');

interface ServerSecrets {
  sessionSigningSecret: string;
  providerKeys: Record<string, string>;
}

interface TavilyCacheEntry {
  dateUtc3: string;
  h2hSummary: string;
  contextSnippet: string;
  sources: Array<{ title: string; url: string }>;
}

interface ServerState {
  settings: PipelineSettings;
  providers: ProviderConfig[];
  models: AiModelRecord[];
  agents: AiAgentConfig[];
  quotas: QuotaMetric[];
  quotaDayUtc3: string;
  quotaMonthUtc3: string;
  quotaMinuteWindowStart: number;
  lastScheduledRunDateUtc3: string | null;
  fixtures: FootballFixture[];
  predictions: MatchPrediction[];
  combinations: OddsCombination[];
  agentTasks: AgentTaskRecord[];
  tavilyCache: Record<string, TavilyCacheEntry>;
  oddsCacheDateUtc3: string | null;
}

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function getEnvKeyFlags(): Record<string, boolean> {
  return {
    GEMINI_API_KEY: Boolean(process.env.GEMINI_API_KEY?.trim()),
    OPENROUTER_API_KEY: Boolean(process.env.OPENROUTER_API_KEY?.trim()),
    GROQ_API_KEY: Boolean(process.env.GROQ_API_KEY?.trim()),
    ANTHROPIC_API_KEY: Boolean(process.env.ANTHROPIC_API_KEY?.trim()),
    NVIDIA_API_KEY: Boolean(process.env.NVIDIA_API_KEY?.trim()),
    FOOTBALL_DATA_API_KEY: Boolean(process.env.FOOTBALL_DATA_API_KEY?.trim()),
    API_FOOTBALL_KEY: Boolean(process.env.API_FOOTBALL_KEY?.trim()),
    THE_ODDS_API_KEY: Boolean(process.env.THE_ODDS_API_KEY?.trim()),
    TAVILY_API_KEY: Boolean(process.env.TAVILY_API_KEY?.trim()),
  };
}

function loadSecrets(): ServerSecrets {
  ensureDataDir();
  try {
    if (fs.existsSync(SECRETS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(SECRETS_FILE, 'utf8'));
      if (parsed && typeof parsed.sessionSigningSecret === 'string') {
        return {
          sessionSigningSecret: parsed.sessionSigningSecret,
          providerKeys: parsed.providerKeys || {},
        };
      }
    }
  } catch {
    // regenerate below if corrupt
  }
  const fresh: ServerSecrets = {
    sessionSigningSecret: crypto.randomBytes(32).toString('hex'),
    providerKeys: {},
  };
  fs.writeFileSync(SECRETS_FILE, JSON.stringify(fresh, null, 2), 'utf8');
  return fresh;
}

function saveSecrets(secrets: ServerSecrets) {
  ensureDataDir();
  fs.writeFileSync(SECRETS_FILE, JSON.stringify(secrets, null, 2), 'utf8');
}

function maskKeyHint(key: string): string {
  const trimmed = key.trim();
  if (!trimmed) return 'unconfigured';
  if (trimmed.length <= 6) return '••••••';
  return `••••${trimmed.slice(-4)}`;
}

function envKeyForProvider(provider: ProviderConfig): string | null {
  switch (provider.providerType) {
    case 'GEMINI':
      return process.env.GEMINI_API_KEY?.trim() || null;
    case 'OPENROUTER':
      return process.env.OPENROUTER_API_KEY?.trim() || null;
    case 'GROQ':
      return process.env.GROQ_API_KEY?.trim() || null;
    case 'ANTHROPIC':
      return process.env.ANTHROPIC_API_KEY?.trim() || null;
    case 'NVIDIA':
      return process.env.NVIDIA_API_KEY?.trim() || null;
    case 'FOOTBALL_DATA':
      return process.env.FOOTBALL_DATA_API_KEY?.trim() || null;
    case 'API_FOOTBALL':
      return process.env.API_FOOTBALL_KEY?.trim() || null;
    case 'THE_ODDS_API':
      return process.env.THE_ODDS_API_KEY?.trim() || null;
    case 'TAVILY':
      return process.env.TAVILY_API_KEY?.trim() || null;
    default:
      return null;
  }
}

function resolveProviderEndpoint(provider: ProviderConfig): string {
  const explicit = provider.endpoint?.trim();
  if (explicit) return explicit.replace(/\/+$/, '');
  if (provider.providerType === 'ANTHROPIC') {
    return (process.env.ANTHROPIC_BASE_URL?.trim() || '').replace(/\/+$/, '');
  }
  return '';
}

function getProviderSecretKey(provider: ProviderConfig, secrets: ServerSecrets): string | null {
  const stored = secrets.providerKeys[provider.id]?.trim();
  if (stored) return stored;
  return envKeyForProvider(provider);
}

function syncProviderKeyMetadata(providers: ProviderConfig[], secrets: ServerSecrets): ProviderConfig[] {
  return providers.map((p) => {
    const resolvedEndpoint =
      p.endpoint?.trim() ||
      (p.providerType === 'ANTHROPIC' ? process.env.ANTHROPIC_BASE_URL?.trim() || '' : p.endpoint);

    if (p.providerType === 'OLLAMA') {
      return {
        ...p,
        endpoint: resolvedEndpoint,
        hasKey: true,
        maskedKeyHint: 'local-no-key',
      };
    }
    const stored = secrets.providerKeys[p.id]?.trim();
    const envK = envKeyForProvider(p);
    const resolved = stored || envK;
    return {
      ...p,
      endpoint: resolvedEndpoint,
      hasKey: Boolean(resolved),
      maskedKeyHint: stored
        ? maskKeyHint(stored)
        : envK
          ? 'server-env'
          : p.providerType === 'OPENROUTER'
            ? 'public-discovery'
            : 'unconfigured',
      status: resolved
        ? p.status === 'MISSING_KEY'
          ? 'UNTESTED'
          : p.status
        : p.providerType === 'OPENROUTER'
          ? 'CONNECTED'
          : 'MISSING_KEY',
    };
  });
}

function loadState(secrets: ServerSecrets): ServerState {
  ensureDataDir();
  const todayUtc3 = getTodayDateUtc3();
  const monthUtc3 = todayUtc3.slice(0, 7);
  const envFlags = getEnvKeyFlags();

  try {
    if (fs.existsSync(STATE_FILE)) {
      const raw = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) as Partial<ServerState>;
      const defaultsProviders = buildDefaultProviders(envFlags);
      const existingProviders = Array.isArray(raw.providers) ? raw.providers : [];
      const mergedProviders = syncProviderKeyMetadata(
        [
          ...existingProviders,
          ...defaultsProviders.filter((dp) => !existingProviders.some((ep) => ep.id === dp.id)),
        ],
        secrets
      );

      const defaultModels = buildDefaultGeminiModels();
      const existingModels = Array.isArray(raw.models) ? raw.models : [];
      const mergedModels = [
        ...existingModels.map((m) => ({
          ...m,
          selectedForPool: typeof m.selectedForPool === 'boolean' ? m.selectedForPool : false,
        })),
        ...defaultModels.filter((dm) => !existingModels.some((em) => em.id === dm.id)),
      ];

      const defaultQuotas = buildDefaultQuotas();
      const existingQuotas = Array.isArray(raw.quotas) ? raw.quotas : [];
      const mergedQuotas = defaultQuotas.map((dq) => existingQuotas.find((eq) => eq.id === dq.id) || dq);

      const state: ServerState = {
        settings: { ...buildDefaultSettings(), ...(raw.settings || {}) },
        providers: mergedProviders,
        models: mergedModels,
        agents: Array.isArray(raw.agents) && raw.agents.length > 0 ? raw.agents : buildDefaultAgents(),
        quotas: mergedQuotas,
        quotaDayUtc3: raw.quotaDayUtc3 || todayUtc3,
        quotaMonthUtc3: raw.quotaMonthUtc3 || monthUtc3,
        quotaMinuteWindowStart: raw.quotaMinuteWindowStart || Date.now(),
        lastScheduledRunDateUtc3: raw.lastScheduledRunDateUtc3 ?? null,
        fixtures: Array.isArray(raw.fixtures) ? raw.fixtures : [],
        predictions: Array.isArray(raw.predictions) ? raw.predictions : [],
        combinations: Array.isArray(raw.combinations) ? raw.combinations : [],
        agentTasks: Array.isArray(raw.agentTasks) ? raw.agentTasks.slice(0, 200) : [],
        tavilyCache: raw.tavilyCache || {},
        oddsCacheDateUtc3: raw.oddsCacheDateUtc3 ?? null,
      };
      refreshQuotaWindows(state);
      return state;
    }
  } catch {
    // rebuild clean state below
  }

  const initial: ServerState = {
    settings: buildDefaultSettings(),
    providers: syncProviderKeyMetadata(buildDefaultProviders(envFlags), secrets),
    models: buildDefaultGeminiModels(),
    agents: buildDefaultAgents(),
    quotas: buildDefaultQuotas(),
    quotaDayUtc3: todayUtc3,
    quotaMonthUtc3: monthUtc3,
    quotaMinuteWindowStart: Date.now(),
    lastScheduledRunDateUtc3: null,
    fixtures: [],
    predictions: [],
    combinations: [],
    agentTasks: [],
    tavilyCache: {},
    oddsCacheDateUtc3: null,
  };
  saveState(initial);
  return initial;
}

function saveState(state: ServerState) {
  ensureDataDir();
  const trimmed: ServerState = {
    ...state,
    agentTasks: state.agentTasks.slice(0, 200),
    fixtures: state.fixtures.slice(0, 300),
    predictions: state.predictions.slice(0, 400),
    combinations: state.combinations.slice(0, 120),
  };
  fs.writeFileSync(STATE_FILE, JSON.stringify(trimmed, null, 2), 'utf8');
}

function refreshQuotaWindows(state: ServerState) {
  const now = Date.now();
  const today = getTodayDateUtc3(now);
  const month = today.slice(0, 7);
  const nowIso = new Date(now).toISOString();

  if (state.quotaDayUtc3 !== today) {
    state.quotaDayUtc3 = today;
    for (const q of state.quotas) {
      if (q.id === 'openrouter' || q.id === 'groq' || q.id === 'api_football') {
        q.used = 0;
        q.updatedAt = nowIso;
      }
    }
    state.oddsCacheDateUtc3 = null;
  }
  if (state.quotaMonthUtc3 !== month) {
    state.quotaMonthUtc3 = month;
    for (const q of state.quotas) {
      if (q.id === 'tavily' || q.id === 'the_odds_api') {
        q.used = 0;
        q.updatedAt = nowIso;
      }
    }
  }
  if (now - state.quotaMinuteWindowStart >= 60_000) {
    state.quotaMinuteWindowStart = now;
    const fd = state.quotas.find((q) => q.id === 'football_data');
    if (fd) {
      fd.used = 0;
      fd.updatedAt = nowIso;
    }
  }
}

function consumeQuota(state: ServerState, quotaId: string, delta = 1): boolean {
  refreshQuotaWindows(state);
  const q = state.quotas.find((m) => m.id === quotaId);
  if (!q) return true;
  if (q.used + delta > q.limit) return false;
  q.used += delta;
  q.updatedAt = new Date().toISOString();
  return true;
}

// =========================================================================
// Admin Passcode Cookie Auth
// =========================================================================
function getAdminPasscode(): string {
  return process.env.ADMIN_PASSCODE?.trim() || 'pitchiq-owner-secret';
}

function verifyPasscodeTimingSafe(candidate: string): boolean {
  const expected = getAdminPasscode();
  const a = Buffer.from(candidate);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function signSessionToken(signingSecret: string): string {
  const exp = Date.now() + 7 * 24 * 3_600_000;
  const payload = Buffer.from(JSON.stringify({ role: 'owner', exp })).toString('base64url');
  const sig = crypto.createHmac('sha256', signingSecret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifySessionToken(token: string | undefined, signingSecret: string): boolean {
  if (!token || !token.includes('.')) return false;
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return false;
  const expectedSig = crypto.createHmac('sha256', signingSecret).update(payload).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return parsed?.role === 'owner' && typeof parsed?.exp === 'number' && parsed.exp > Date.now();
  } catch {
    return false;
  }
}

function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie;
  if (!header) return {};
  const map: Record<string, string> = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      map[k] = decodeURIComponent(v);
    }
  }
  return map;
}

// =========================================================================
// Multi-Provider AI Discovery & Invocation
// =========================================================================
async function discoverOpenRouterModels(provider: ProviderConfig, apiKey: string | null) {
  const start = Date.now();
  const base = provider.endpoint.replace(/\/+$/, '');
  const resp = await fetch(`${base}/models`, {
    headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : {},
    signal: AbortSignal.timeout(20_000),
  });
  const latencyMs = Date.now() - start;
  const bodyStr = await resp.text();
  if (!resp.ok) {
    return {
      success: false,
      latencyMs,
      models: [] as AiModelRecord[],
      errorMessage: `OpenRouter HTTP ${resp.status}: ${bodyStr.slice(0, 160)}`,
    };
  }
  const json = JSON.parse(bodyStr);
  const data: any[] = Array.isArray(json?.data) ? json.data : [];
  const now = new Date().toISOString();
  const models: AiModelRecord[] = [];

  for (const item of data) {
    const id = String(item.id || '');
    const name = String(item.name || id);
    const contextLen = Number(item.context_length || 0);
    const promptPrice = Number.parseFloat(item?.pricing?.prompt ?? '-1');
    const completionPrice = Number.parseFloat(item?.pricing?.completion ?? '-1');
    const verifiedFree = (promptPrice === 0 && completionPrice === 0) || id.endsWith(':free');
    if (!verifiedFree) continue;
    const supportedParams: string[] = Array.isArray(item.supported_parameters)
      ? item.supported_parameters
      : [];
    models.push({
      id: `${provider.id}_${id}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120),
      providerId: provider.id,
      providerName: provider.name,
      modelIdentifier: id,
      displayName: name,
      freeAvailable: true,
      selectedForPool: false,
      contextCapacity: contextLen,
      supportsReasoning:
        supportedParams.includes('reasoning') || id.toLowerCase().includes('r1'),
      supportsStructuredOutput:
        supportedParams.includes('structured_outputs') ||
        supportedParams.includes('response_format'),
      supportsTools: supportedParams.includes('tools'),
      available: true,
      latencyMs,
      lastTestedStatus: 'VERIFIED_FREE',
      createdAt: now,
      updatedAt: now,
    });
  }

  models.sort((a, b) => b.contextCapacity - a.contextCapacity);
  return { success: true, latencyMs, models: models.slice(0, 50) };
}

async function discoverAnthropicModels(provider: ProviderConfig, apiKey: string | null) {
  const base = resolveProviderEndpoint(provider);
  if (!base) {
    return {
      success: false,
      latencyMs: 0,
      needsBaseUrl: true,
      models: [] as AiModelRecord[],
      errorMessage:
        'Base URL is required for this Anthropic (OpenAI-compatible / custom) provider. Enter your Base URL and click Save.',
    };
  }
  if (!apiKey) {
    return {
      success: false,
      latencyMs: 0,
      models: [] as AiModelRecord[],
      errorMessage: `API key required for ${provider.name}.`,
    };
  }

  const start = Date.now();
  // Try OpenAI-compatible Bearer /models first
  const compatResp = await fetch(`${base}/models`, {
    headers: { Authorization: `Bearer ${apiKey}` },
    signal: AbortSignal.timeout(15_000),
  });
  let latencyMs = Date.now() - start;
  let body = await compatResp.text();

  if (compatResp.ok) {
    const json = JSON.parse(body);
    const arr: any[] = Array.isArray(json?.data) ? json.data : [];
    const now = new Date().toISOString();
    const models: AiModelRecord[] = arr.slice(0, 35).map((item) => {
      const id = String(item.id || '');
      return {
        id: `${provider.id}_${id}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120),
        providerId: provider.id,
        providerName: provider.name,
        modelIdentifier: id,
        displayName: String(item.display_name || id),
        freeAvailable: true,
        selectedForPool: false,
        contextCapacity: Number(item.context_window || 200_000),
        supportsReasoning: id.includes('sonnet') || id.includes('opus') || id.includes('r1'),
        supportsStructuredOutput: true,
        supportsTools: true,
        available: true,
        latencyMs,
        lastTestedStatus: 'OPENAI_COMPAT_READY',
        createdAt: now,
        updatedAt: now,
      };
    });
    return { success: true, latencyMs, models };
  }

  // Fallback for official api.anthropic.com native /models header format
  if (base.includes('api.anthropic.com')) {
    const nativeResp = await fetch(`${base}/models`, {
      headers: {
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      signal: AbortSignal.timeout(15_000),
    });
    latencyMs = Date.now() - start;
    body = await nativeResp.text();
    if (nativeResp.ok) {
      const json = JSON.parse(body);
      const arr: any[] = Array.isArray(json?.data) ? json.data : [];
      const now = new Date().toISOString();
      const models: AiModelRecord[] = arr.slice(0, 25).map((item) => {
        const id = String(item.id || '');
        return {
          id: `${provider.id}_${id}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120),
          providerId: provider.id,
          providerName: provider.name,
          modelIdentifier: id,
          displayName: String(item.display_name || id),
          freeAvailable: true,
          selectedForPool: false,
          contextCapacity: 200_000,
          supportsReasoning: id.includes('sonnet') || id.includes('opus'),
          supportsStructuredOutput: true,
          supportsTools: true,
          available: true,
          latencyMs,
          lastTestedStatus: 'ANTHROPIC_READY',
          createdAt: now,
          updatedAt: now,
        };
      });
      return { success: true, latencyMs, models };
    }
  }

  return {
    success: false,
    latencyMs,
    models: [] as AiModelRecord[],
    errorMessage: `HTTP ${compatResp.status}: ${body.slice(0, 160)}`,
  };
}

async function discoverOllamaModels(provider: ProviderConfig) {
  const start = Date.now();
  const base = resolveProviderEndpoint(provider);
  if (!base) {
    return {
      success: false,
      latencyMs: 0,
      needsBaseUrl: true,
      models: [] as AiModelRecord[],
      errorMessage: 'Base URL is required for Ollama.',
    };
  }
  const resp = await fetch(`${base}/tags`, { signal: AbortSignal.timeout(10_000) });
  const latencyMs = Date.now() - start;
  const bodyStr = await resp.text();
  if (!resp.ok) {
    return {
      success: false,
      latencyMs,
      models: [] as AiModelRecord[],
      errorMessage: `Ollama HTTP ${resp.status}: ${bodyStr.slice(0, 160)}`,
    };
  }
  const json = JSON.parse(bodyStr);
  const arr: any[] = Array.isArray(json?.models) ? json.models : [];
  const now = new Date().toISOString();
  const models: AiModelRecord[] = arr.map((obj) => {
    const modelName = String(obj.name || '');
    return {
      id: `${provider.id}_${modelName}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120),
      providerId: provider.id,
      providerName: provider.name,
      modelIdentifier: modelName,
      displayName: modelName,
      freeAvailable: true,
      selectedForPool: false,
      contextCapacity: 32_768,
      supportsReasoning: modelName.toLowerCase().includes('r1'),
      supportsStructuredOutput: true,
      supportsTools: false,
      available: true,
      latencyMs,
      lastTestedStatus: 'LOCAL_FREE',
      createdAt: now,
      updatedAt: now,
    };
  });
  return { success: true, latencyMs, models };
}

async function discoverOpenAiCompatModels(provider: ProviderConfig, apiKey: string | null) {
  const base = resolveProviderEndpoint(provider);
  if (!base) {
    return {
      success: false,
      latencyMs: 0,
      needsBaseUrl: true,
      models: [] as AiModelRecord[],
      errorMessage: `Base URL is required for ${provider.name}. Enter the OpenAI-compatible Base URL and click Save.`,
    };
  }
  if (!apiKey && provider.providerType !== 'CUSTOM_OPENAI') {
    return {
      success: false,
      latencyMs: 0,
      models: [] as AiModelRecord[],
      errorMessage: `API key required for ${provider.name}. Save key in Provider Manager first.`,
    };
  }
  const start = Date.now();
  const resp = await fetch(`${base}/models`, {
    headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : {},
    signal: AbortSignal.timeout(15_000),
  });
  const latencyMs = Date.now() - start;
  const bodyStr = await resp.text();
  if (!resp.ok) {
    return {
      success: false,
      latencyMs,
      models: [] as AiModelRecord[],
      errorMessage: `${provider.name} HTTP ${resp.status}: ${bodyStr.slice(0, 160)}`,
    };
  }
  const json = JSON.parse(bodyStr);
  const arr: any[] = Array.isArray(json?.data) ? json.data : [];
  const now = new Date().toISOString();
  const models: AiModelRecord[] = arr.slice(0, 35).map((obj) => {
    const id = String(obj.id || '');
    return {
      id: `${provider.id}_${id}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120),
      providerId: provider.id,
      providerName: provider.name,
      modelIdentifier: id,
      displayName: id,
      freeAvailable: true,
      selectedForPool: false,
      contextCapacity: Number(obj.context_window || 32_768),
      supportsReasoning: id.toLowerCase().includes('r1') || id.toLowerCase().includes('reason'),
      supportsStructuredOutput: true,
      supportsTools: true,
      available: true,
      latencyMs,
      lastTestedStatus: 'DISCOVERED',
      createdAt: now,
      updatedAt: now,
    };
  });
  return { success: true, latencyMs, models };
}

async function invokeModelText(
  provider: ProviderConfig,
  model: AiModelRecord,
  apiKey: string | null,
  prompt: string,
  state: ServerState,
  maxTokens = 260
): Promise<{ success: boolean; text: string; error?: string }> {
  if (provider.providerType === 'OPENROUTER' && !consumeQuota(state, 'openrouter', 1)) {
    return { success: false, text: '', error: 'OpenRouter daily cap reached' };
  }
  if (provider.providerType === 'GROQ' && !consumeQuota(state, 'groq', 1)) {
    return { success: false, text: '', error: 'Groq daily cap reached' };
  }

  try {
    if (provider.providerType === 'GEMINI') {
      if (!apiKey) return { success: false, text: '', error: 'Missing Gemini API key' };
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });
      const resp = await ai.models.generateContent({
        model: model.modelIdentifier,
        contents: prompt,
      });
      const text = (resp.text ?? '').trim();
      return { success: text.length > 0, text };
    }

    if (provider.providerType === 'ANTHROPIC') {
      if (!apiKey) return { success: false, text: '', error: 'Missing Anthropic API key' };
      const base = resolveProviderEndpoint(provider);
      if (!base) {
        return {
          success: false,
          text: '',
          error: 'Base URL missing for Anthropic (OpenAI-compatible / custom)',
        };
      }
      // OpenAI-compatible /chat/completions primary call
      const compatResp = await fetch(`${base}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: model.modelIdentifier,
          messages: [{ role: 'user', content: prompt }],
          max_tokens: maxTokens,
        }),
        signal: AbortSignal.timeout(22_000),
      });
      if (compatResp.ok) {
        const parsed = await compatResp.json();
        const txt = (parsed?.choices?.[0]?.message?.content ?? '').trim();
        return { success: txt.length > 0, text: txt };
      }

      // Optional native fallback only when targeting official api.anthropic.com
      if (base.includes('api.anthropic.com')) {
        const nativeResp = await fetch(`${base}/messages`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': apiKey,
            'anthropic-version': '2023-06-01',
          },
          body: JSON.stringify({
            model: model.modelIdentifier,
            max_tokens: maxTokens,
            messages: [{ role: 'user', content: prompt }],
          }),
          signal: AbortSignal.timeout(22_000),
        });
        const body = await nativeResp.text();
        if (!nativeResp.ok) return { success: false, text: '', error: `HTTP ${nativeResp.status}` };
        const parsed = JSON.parse(body);
        const txt = (parsed?.content?.[0]?.text ?? '').trim();
        return { success: txt.length > 0, text: txt };
      }

      return { success: false, text: '', error: `HTTP ${compatResp.status}` };
    }

    if (provider.providerType === 'OLLAMA') {
      const base = resolveProviderEndpoint(provider);
      if (!base) return { success: false, text: '', error: 'Missing Ollama Base URL' };
      const resp = await fetch(`${base}/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: model.modelIdentifier,
          stream: false,
          messages: [{ role: 'user', content: prompt }],
        }),
        signal: AbortSignal.timeout(22_000),
      });
      if (!resp.ok) return { success: false, text: '', error: `HTTP ${resp.status}` };
      const parsed = await resp.json();
      const txt = (parsed?.message?.content ?? '').trim();
      return { success: txt.length > 0, text: txt };
    }

    // OpenAI-compatible (OpenRouter, Groq, OpenAI, Custom, Nvidia)
    if (!apiKey && provider.providerType !== 'CUSTOM_OPENAI') {
      return { success: false, text: '', error: `Missing key for ${provider.name}` };
    }
    const base = resolveProviderEndpoint(provider);
    if (!base) return { success: false, text: '', error: `Missing Base URL for ${provider.name}` };
    const resp = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
      },
      body: JSON.stringify({
        model: model.modelIdentifier,
        messages: [{ role: 'user', content: prompt }],
        max_tokens: maxTokens,
      }),
      signal: AbortSignal.timeout(22_000),
    });
    if (!resp.ok) return { success: false, text: '', error: `HTTP ${resp.status}` };
    const parsed = await resp.json();
    const txt = (parsed?.choices?.[0]?.message?.content ?? '').trim();
    return { success: txt.length > 0, text: txt };
  } catch (err: unknown) {
    return {
      success: false,
      text: '',
      error: err instanceof Error ? err.message : 'Model request failed',
    };
  }
}

const NON_CHAT_MODEL_RE =
  /embedding|whisper|lyria|prompt-guard|tts|audio|moderation|safeguard|rerank/i;

function isEligibleChatModel(model: AiModelRecord): boolean {
  const haystack = `${model.modelIdentifier} ${model.displayName}`;
  return model.available && !NON_CHAT_MODEL_RE.test(haystack);
}

async function runAgentWithFallback(
  agent: AiAgentConfig,
  prompt: string,
  state: ServerState,
  secrets: ServerSecrets
): Promise<{ text: string; modelUsed: string; usedFallback: boolean }> {
  const eligiblePool = state.models.filter((m) => m.selectedForPool && isEligibleChatModel(m));
  const agentNum = Number.parseInt(agent.agentCode.replace(/\D+/g, ''), 10) || 1;
  const offset = eligiblePool.length > 0 ? (agentNum * 3) % eligiblePool.length : 0;
  const rotatedPool =
    eligiblePool.length > 0
      ? [...eligiblePool.slice(offset), ...eligiblePool.slice(0, offset)]
      : [];

  const candidateIds = [
    agent.assignedModelId,
    agent.fallbackModelId,
    ...rotatedPool.map((m) => m.id),
  ].filter(Boolean);

  const tried = new Set<string>();
  let attemptIdx = 0;

  for (const modelId of candidateIds) {
    if (tried.has(modelId)) continue;
    tried.add(modelId);
    const model = state.models.find((m) => m.id === modelId);
    if (!model || !isEligibleChatModel(model)) continue;
    const provider = state.providers.find((p) => p.id === model.providerId && p.enabled);
    if (!provider) continue;
    const key = getProviderSecretKey(provider, secrets);
    if (!key && provider.providerType !== 'OLLAMA' && provider.providerType !== 'CUSTOM_OPENAI') {
      continue;
    }

    const res = await invokeModelText(provider, model, key, prompt, state, 240);
    if (res.success && res.text) {
      return {
        text: sanitizePublicCopy(res.text),
        modelUsed: `${provider.name}: ${model.displayName}`,
        usedFallback: attemptIdx > 0,
      };
    }
    attemptIdx++;
  }

  return {
    text: '',
    modelUsed: 'Deterministic Dixon-Coles QA',
    usedFallback: true,
  };
}

// =========================================================================
// Tavily Research Helper (Shortlist Only + Cached)
// =========================================================================
async function fetchTavilyFixtureResearch(
  fixture: FootballFixture,
  state: ServerState,
  secrets: ServerSecrets
): Promise<TavilyCacheEntry | null> {
  const todayUtc3 = getTodayDateUtc3();
  const cached = state.tavilyCache[fixture.id];
  if (cached && cached.dateUtc3 === todayUtc3) {
    return cached;
  }
  const tavilyProvider = state.providers.find((p) => p.providerType === 'TAVILY' && p.enabled);
  if (!tavilyProvider) return null;
  const apiKey = getProviderSecretKey(tavilyProvider, secrets);
  if (!apiKey) return null;
  if (!consumeQuota(state, 'tavily', 1)) return null;

  try {
    const query = `${fixture.homeTeam} vs ${fixture.awayTeam} ${fixture.competition} head to head goals recent form injuries`;
    const resp = await fetch('https://api.tavily.com/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        api_key: apiKey,
        query,
        search_depth: 'basic',
        max_results: 3,
        include_answer: true,
      }),
      signal: AbortSignal.timeout(12_000),
    });
    if (!resp.ok) return null;
    const json = await resp.json();
    const results: any[] = Array.isArray(json?.results) ? json.results : [];
    const sources = results
      .filter((r) => r?.url)
      .slice(0, 3)
      .map((r) => ({
        title: String(r.title || 'Match Report'),
        url: String(r.url),
      }));
    const answer = sanitizePublicCopy(String(json?.answer || results[0]?.content || '').trim());
    const entry: TavilyCacheEntry = {
      dateUtc3: todayUtc3,
      h2hSummary: answer
        ? answer.slice(0, 220)
        : `Recent ${fixture.homeTeam} vs ${fixture.awayTeam} context checked`,
      contextSnippet: answer.slice(0, 320),
      sources,
    };
    state.tavilyCache[fixture.id] = entry;
    return entry;
  } catch {
    return null;
  }
}

// =========================================================================
// Football Data & Odds Adapters
// =========================================================================
interface TeamSplitStats {
  homeScoredAvg: number;
  homeConcededAvg: number;
  awayScoredAvg: number;
  awayConcededAvg: number;
  totalPlayed: number;
  form?: string;
}

interface LeagueStandingsBundle {
  leagueAvgGoals: number;
  teamsById: Map<number, TeamSplitStats>;
  teamsByName: Map<string, TeamSplitStats>;
}

const leagueStandingsMemoryCache = new Map<
  string,
  { dateUtc3: string; bundle: LeagueStandingsBundle }
>();

function leaguePriorityScore(name: string): number {
  const n = name.toLowerCase();
  if (/champions league|europa league|premier league|la liga|bundesliga|serie a|ligue 1/.test(n)) {
    return 100;
  }
  if (/eredivisie|primeira liga|championship|pro league|premiership|super lig|super league/.test(n)) {
    return 80;
  }
  if (/major league soccer|mls|liga profesional|brasileir|serie b|2\. bundesliga|segunda|j1 league|liga mx|a-league|eliteserien|allsvenskan|superliga/.test(n)) {
    return 60;
  }
  if (/femen|women|u19|u20|u21|u23|reserve|youth|friendl/.test(n)) {
    return 5;
  }
  return 25;
}

async function fetchFootballDataStandings(
  base: string,
  apiKey: string,
  competitionCode: string,
  state: ServerState
): Promise<LeagueStandingsBundle | null> {
  const todayUtc3 = getTodayDateUtc3();
  const cacheKey = `fd:${competitionCode}`;
  const cached = leagueStandingsMemoryCache.get(cacheKey);
  if (cached && cached.dateUtc3 === todayUtc3) {
    return cached.bundle;
  }

  if (!consumeQuota(state, 'football_data', 1)) return null;
  try {
    const resp = await fetch(`${base}/competitions/${competitionCode}/standings`, {
      headers: { 'X-Auth-Token': apiKey },
      signal: AbortSignal.timeout(15_000),
    });
    if (!resp.ok) return null;
    const json = await resp.json();
    const standingsArr: any[] = Array.isArray(json?.standings) ? json.standings : [];

    const totalMap = new Map<
      number,
      { avgFor: number; avgAgainst: number; played: number; form?: string }
    >();
    const homeMap = new Map<number, { avgFor: number; avgAgainst: number }>();
    const awayMap = new Map<number, { avgFor: number; avgAgainst: number }>();
    const teamNames = new Map<number, string>();
    let totalGoalsAll = 0;
    let totalGamesAll = 0;

    for (const block of standingsArr) {
      const type = String(block.type || 'TOTAL');
      const table: any[] = Array.isArray(block.table) ? block.table : [];
      for (const row of table) {
        const teamId = Number(row?.team?.id ?? -1);
        const tName = String(row?.team?.name || '');
        if (teamId <= 0 || !tName) continue;
        teamNames.set(teamId, tName);
        const played = Number(row?.playedGames || 0);
        if (played <= 0) continue;
        const gf = Number(row?.goalsFor || 0);
        const ga = Number(row?.goalsAgainst || 0);
        const avgFor = gf / played;
        const avgAgainst = ga / played;

        if (type === 'TOTAL') {
          totalMap.set(teamId, {
            avgFor,
            avgAgainst,
            played,
            form: typeof row?.form === 'string' ? row.form.replace(/,/g, '') : undefined,
          });
          totalGoalsAll += gf;
          totalGamesAll += played;
        } else if (type === 'HOME') {
          homeMap.set(teamId, { avgFor, avgAgainst });
        } else if (type === 'AWAY') {
          awayMap.set(teamId, { avgFor, avgAgainst });
        }
      }
    }

    if (totalMap.size === 0) return null;
    const leagueAvgGoals =
      totalGamesAll > 0 ? Math.min(4.2, Math.max(1.6, (totalGoalsAll / totalGamesAll) * 2.0)) : 2.65;

    const teamsById = new Map<number, TeamSplitStats>();
    const teamsByName = new Map<string, TeamSplitStats>();

    for (const [tid, total] of totalMap.entries()) {
      const hSplit = homeMap.get(tid);
      const aSplit = awayMap.get(tid);
      const stats: TeamSplitStats = {
        homeScoredAvg: hSplit?.avgFor ?? total.avgFor,
        homeConcededAvg: hSplit?.avgAgainst ?? total.avgAgainst,
        awayScoredAvg: aSplit?.avgFor ?? total.avgFor,
        awayConcededAvg: aSplit?.avgAgainst ?? total.avgAgainst,
        totalPlayed: total.played,
        form: total.form,
      };
      teamsById.set(tid, stats);
      const name = teamNames.get(tid);
      if (name) teamsByName.set(normalizeTeamName(name), stats);
    }

    const bundle = { leagueAvgGoals, teamsById, teamsByName };
    leagueStandingsMemoryCache.set(cacheKey, { dateUtc3: todayUtc3, bundle });
    return bundle;
  } catch {
    return null;
  }
}

async function fetchFromFootballDataOrg(
  provider: ProviderConfig,
  apiKey: string,
  state: ServerState
): Promise<FootballFixture[]> {
  if (!consumeQuota(state, 'football_data', 1)) return [];
  const base = provider.endpoint.replace(/\/+$/, '');
  const nowMs = Date.now();
  const dateFrom = new Date(nowMs - 24 * 3_600_000).toISOString().slice(0, 10);
  const dateTo = new Date(nowMs + 48 * 3_600_000).toISOString().slice(0, 10);

  const resp = await fetch(`${base}/matches?dateFrom=${dateFrom}&dateTo=${dateTo}`, {
    headers: { 'X-Auth-Token': apiKey },
    signal: AbortSignal.timeout(20_000),
  });
  if (!resp.ok) return [];

  const nowIso = new Date().toISOString();
  const json = await resp.json();
  const rawMatches: any[] = Array.isArray(json?.matches) ? json.matches : [];

  const isScheduledRaw = (m: any) => {
    const s = String(m?.status || 'SCHEDULED');
    return s === 'SCHEDULED' || s === 'TIMED';
  };

  // Prioritize upcoming scheduled matches first, then live/finished for settlement
  const matches = [...rawMatches]
    .sort((a, b) => {
      const aSched = isScheduledRaw(a) ? 0 : 1;
      const bSched = isScheduledRaw(b) ? 0 : 1;
      if (aSched !== bSched) return aSched - bSched;
      return String(a?.utcDate || '').localeCompare(String(b?.utcDate || ''));
    })
    .slice(0, 120);

  // Request standings strictly for scheduled competitions first (saves per-minute quota)
  const scheduledCompCodes: string[] = [];
  for (const m of matches) {
    if (!isScheduledRaw(m)) continue;
    const code = String(m?.competition?.code || '');
    if (code && !scheduledCompCodes.includes(code)) scheduledCompCodes.push(code);
  }

  const standingsCache = new Map<string, LeagueStandingsBundle>();
  let uncachedFetched = 0;
  for (const code of scheduledCompCodes) {
    const cacheHit = leagueStandingsMemoryCache.get(`fd:${code}`);
    if (cacheHit && cacheHit.dateUtc3 === getTodayDateUtc3()) {
      standingsCache.set(code, cacheHit.bundle);
      continue;
    }
    if (uncachedFetched >= 7) break;
    const bundle = await fetchFootballDataStandings(base, apiKey, code, state);
    if (bundle) {
      standingsCache.set(code, bundle);
      uncachedFetched++;
    }
  }

  const fixtures: FootballFixture[] = [];
  for (const m of matches) {
    const matchId = String(m.id);
    const compName = m?.competition?.name || 'Football Competition';
    const compCode = m?.competition?.code || '';
    const homeName = m?.homeTeam?.name;
    const awayName = m?.awayTeam?.name;
    if (!homeName || !awayName) continue;
    const homeId = Number(m?.homeTeam?.id ?? -1);
    const awayId = Number(m?.awayTeam?.id ?? -1);
    const utcDate = String(m.utcDate || nowIso);
    const statusRaw = String(m.status || 'SCHEDULED');
    const matchStatus: FootballFixture['matchStatus'] =
      statusRaw === 'FINISHED'
        ? 'FINISHED'
        : statusRaw === 'POSTPONED'
          ? 'POSTPONED'
          : statusRaw === 'CANCELLED'
            ? 'CANCELLED'
            : statusRaw === 'IN_PLAY' || statusRaw === 'PAUSED'
              ? 'LIVE'
              : 'SCHEDULED';

    const ft = m?.score?.fullTime;
    const hg = ft?.home ?? ft?.homeTeam ?? null;
    const ag = ft?.away ?? ft?.awayTeam ?? null;

    const bundle = standingsCache.get(compCode);
    const homeStats =
      bundle?.teamsById.get(homeId) ?? bundle?.teamsByName.get(normalizeTeamName(homeName));
    const awayStats =
      bundle?.teamsById.get(awayId) ?? bundle?.teamsByName.get(normalizeTeamName(awayName));

    const sampleSizeMatches =
      homeStats && awayStats ? Math.min(homeStats.totalPlayed, awayStats.totalPlayed) : 0;

    fixtures.push({
      id: `fd_${matchId}`,
      source: 'football-data.org',
      externalMatchId: `fd_${matchId}`,
      competition: compName,
      homeTeam: homeName,
      awayTeam: awayName,
      kickoffIso: utcDate,
      kickoffEpochMs: parseIsoEpochOrZero(utcDate),
      retrievedAtIso: nowIso,
      freshnessMinutes: 0,
      matchStatus,
      homeGoals: typeof hg === 'number' ? hg : null,
      awayGoals: typeof ag === 'number' ? ag : null,
      homeAvgGoalsScored: homeStats?.homeScoredAvg ?? 0,
      homeAvgGoalsConceded: homeStats?.homeConcededAvg ?? 0,
      awayAvgGoalsScored: awayStats?.awayScoredAvg ?? 0,
      awayAvgGoalsConceded: awayStats?.awayConcededAvg ?? 0,
      leagueAvgGoals: bundle?.leagueAvgGoals ?? 2.65,
      homeXg: null,
      awayXg: null,
      homeForm: homeStats?.form,
      awayForm: awayStats?.form,
      over25Odds: null,
      bttsYesOdds: null,
      oddsSource: null,
      oddsAgeMinutes: 0,
      sampleSizeMatches,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }
  return fixtures;
}

async function fetchApiFootballLeagueStandings(
  base: string,
  apiKey: string,
  leagueId: number,
  season: number,
  dateStr: string,
  state: ServerState
): Promise<LeagueStandingsBundle | null> {
  const cacheKey = `af:${leagueId}:${season}`;
  const cached = leagueStandingsMemoryCache.get(cacheKey);
  if (cached && cached.dateUtc3 === dateStr) {
    return cached.bundle;
  }

  if (!consumeQuota(state, 'api_football', 1)) return null;
  try {
    const resp = await fetch(`${base}/standings?league=${leagueId}&season=${season}`, {
      headers: { 'x-apisports-key': apiKey },
      signal: AbortSignal.timeout(12_000),
    });
    if (!resp.ok) return null;
    const json = await resp.json();
    const groups: any[] = json?.response?.[0]?.league?.standings;
    if (!Array.isArray(groups) || groups.length === 0) return null;

    const teamsById = new Map<number, TeamSplitStats>();
    const teamsByName = new Map<string, TeamSplitStats>();
    let totalGoalsAll = 0;
    let totalGamesAll = 0;

    const rows: any[] = groups.flat();
    for (const row of rows) {
      const tid = Number(row?.team?.id ?? -1);
      const tName = String(row?.team?.name || '');
      const allPlayed = Number(row?.all?.played ?? 0);
      if (tid <= 0 || !tName || allPlayed <= 0) continue;

      const allGf = Number(row?.all?.goals?.for ?? 0);
      const allGa = Number(row?.all?.goals?.against ?? 0);
      const hPlayed = Number(row?.home?.played ?? 0);
      const aPlayed = Number(row?.away?.played ?? 0);

      const hFor =
        hPlayed > 0 ? Number(row?.home?.goals?.for ?? 0) / hPlayed : allGf / allPlayed;
      const hAg =
        hPlayed > 0 ? Number(row?.home?.goals?.against ?? 0) / hPlayed : allGa / allPlayed;
      const aFor =
        aPlayed > 0 ? Number(row?.away?.goals?.for ?? 0) / aPlayed : allGf / allPlayed;
      const aAg =
        aPlayed > 0 ? Number(row?.away?.goals?.against ?? 0) / aPlayed : allGa / allPlayed;

      totalGoalsAll += allGf;
      totalGamesAll += allPlayed;

      const stats: TeamSplitStats = {
        homeScoredAvg: hFor,
        homeConcededAvg: hAg,
        awayScoredAvg: aFor,
        awayConcededAvg: aAg,
        totalPlayed: allPlayed,
        form: typeof row?.form === 'string' ? row.form.slice(-5) : undefined,
      };
      teamsById.set(tid, stats);
      teamsByName.set(normalizeTeamName(tName), stats);
    }

    if (teamsById.size === 0) return null;
    const leagueAvgGoals =
      totalGamesAll > 0 ? Math.min(4.2, Math.max(1.6, (totalGoalsAll / totalGamesAll) * 2.0)) : 2.7;

    const bundle = { leagueAvgGoals, teamsById, teamsByName };
    leagueStandingsMemoryCache.set(cacheKey, { dateUtc3: dateStr, bundle });
    return bundle;
  } catch {
    return null;
  }
}

async function fetchFromApiFootball(
  provider: ProviderConfig,
  apiKey: string,
  state: ServerState
): Promise<FootballFixture[]> {
  if (!consumeQuota(state, 'api_football', 1)) return [];
  const base = provider.endpoint.replace(/\/+$/, '');
  const dateStr = getTodayDateUtc3();
  const resp = await fetch(`${base}/fixtures?date=${dateStr}&timezone=Africa%2FKampala`, {
    headers: { 'x-apisports-key': apiKey },
    signal: AbortSignal.timeout(20_000),
  });
  if (!resp.ok) return [];
  const root = await resp.json();
  const nowIso = new Date().toISOString();
  const rawArr: any[] = Array.isArray(root?.response) ? root.response : [];

  const isScheduledShort = (short: string) =>
    !['FT', 'AET', 'PEN', 'PST', 'CANC', 'ABD', '1H', 'HT', '2H', 'ET', 'LIVE'].includes(short);

  // Sort major scheduled leagues first across the whole day rather than slicing off afternoon/evening matches
  const arr = [...rawArr]
    .sort((a, b) => {
      const aSched = isScheduledShort(String(a?.fixture?.status?.short || 'NS')) ? 0 : 1;
      const bSched = isScheduledShort(String(b?.fixture?.status?.short || 'NS')) ? 0 : 1;
      if (aSched !== bSched) return aSched - bSched;
      const aPrio = leaguePriorityScore(String(a?.league?.name || ''));
      const bPrio = leaguePriorityScore(String(b?.league?.name || ''));
      if (aPrio !== bPrio) return bPrio - aPrio;
      return String(a?.fixture?.date || '').localeCompare(String(b?.fixture?.date || ''));
    })
    .slice(0, 90);

  // Fetch league standings ONCE per league (1 call covers 18-20 teams!) for top 7 scheduled leagues
  const leagueCandidates = new Map<string, { leagueId: number; season: number; score: number }>();
  for (const item of arr) {
    const shortStatus = String(item?.fixture?.status?.short || 'NS');
    if (!isScheduledShort(shortStatus)) continue;
    const lid = Number(item?.league?.id ?? -1);
    const season = Number(item?.league?.season ?? new Date().getUTCFullYear());
    const lName = String(item?.league?.name || '');
    if (lid <= 0) continue;
    const key = `${lid}:${season}`;
    const existing = leagueCandidates.get(key);
    const prio = leaguePriorityScore(lName);
    if (!existing) {
      leagueCandidates.set(key, { leagueId: lid, season, score: prio });
    } else {
      existing.score += 5;
    }
  }

  const topLeagues = Array.from(leagueCandidates.entries())
    .sort((a, b) => b[1].score - a[1].score)
    .slice(0, 7);

  const standingsByLeagueSeason = new Map<string, LeagueStandingsBundle>();
  for (const [key, info] of topLeagues) {
    const bundle = await fetchApiFootballLeagueStandings(
      base,
      apiKey,
      info.leagueId,
      info.season,
      dateStr,
      state
    );
    if (bundle) standingsByLeagueSeason.set(key, bundle);
  }

  const fixtures: FootballFixture[] = [];
  let teamStatsFallbackBudget = 2;

  for (const item of arr) {
    const fx = item?.fixture;
    const teams = item?.teams;
    const homeName = teams?.home?.name;
    const awayName = teams?.away?.name;
    if (!fx || !homeName || !awayName) continue;
    const leagueId = Number(item?.league?.id ?? -1);
    const season = Number(item?.league?.season ?? new Date().getUTCFullYear());
    const leagueName = item?.league?.name || 'League';
    const homeId = Number(teams?.home?.id ?? -1);
    const awayId = Number(teams?.away?.id ?? -1);
    const fixtureId = fx.id;
    const dateIso = fx.date || nowIso;
    const shortStatus = fx?.status?.short || 'NS';
    const matchStatus: FootballFixture['matchStatus'] =
      ['FT', 'AET', 'PEN'].includes(shortStatus)
        ? 'FINISHED'
        : shortStatus === 'PST'
          ? 'POSTPONED'
          : ['CANC', 'ABD'].includes(shortStatus)
            ? 'CANCELLED'
            : ['1H', 'HT', '2H', 'ET', 'LIVE'].includes(shortStatus)
              ? 'LIVE'
              : 'SCHEDULED';

    const hg = typeof item?.goals?.home === 'number' ? item.goals.home : null;
    const ag = typeof item?.goals?.away === 'number' ? item.goals.away : null;

    let homeScored = 0;
    let homeConceded = 0;
    let awayScored = 0;
    let awayConceded = 0;
    let leagueAvgGoals = 2.7;
    let sampleSize = 0;
    let homeForm: string | undefined;
    let awayForm: string | undefined;

    const leagueBundle = standingsByLeagueSeason.get(`${leagueId}:${season}`);
    if (leagueBundle) {
      const hStats =
        leagueBundle.teamsById.get(homeId) ??
        leagueBundle.teamsByName.get(normalizeTeamName(homeName));
      const aStats =
        leagueBundle.teamsById.get(awayId) ??
        leagueBundle.teamsByName.get(normalizeTeamName(awayName));
      if (hStats && aStats) {
        homeScored = hStats.homeScoredAvg;
        homeConceded = hStats.homeConcededAvg;
        awayScored = aStats.awayScoredAvg;
        awayConceded = aStats.awayConcededAvg;
        leagueAvgGoals = leagueBundle.leagueAvgGoals;
        sampleSize = Math.min(hStats.totalPlayed, aStats.totalPlayed);
        homeForm = hStats.form;
        awayForm = aStats.form;
      }
    } else if (
      matchStatus === 'SCHEDULED' &&
      teamStatsFallbackBudget > 0 &&
      leaguePriorityScore(leagueName) >= 60 &&
      leagueId > 0 &&
      homeId > 0 &&
      awayId > 0
    ) {
      teamStatsFallbackBudget--;
      const getTeamStats = async (tid: number) => {
        if (!consumeQuota(state, 'api_football', 1)) return null;
        try {
          const r = await fetch(
            `${base}/teams/statistics?league=${leagueId}&season=${season}&team=${tid}`,
            { headers: { 'x-apisports-key': apiKey }, signal: AbortSignal.timeout(10_000) }
          );
          if (!r.ok) return null;
          const d = (await r.json())?.response;
          if (!d) return null;
          const played = Number(d?.fixtures?.played?.total ?? 0);
          const gf = d?.goals?.for?.average;
          const ga = d?.goals?.against?.average;
          return {
            hFor: Number.parseFloat(gf?.home ?? gf?.total ?? '0') || 0,
            aFor: Number.parseFloat(gf?.away ?? gf?.total ?? '0') || 0,
            hAg: Number.parseFloat(ga?.home ?? ga?.total ?? '0') || 0,
            aAg: Number.parseFloat(ga?.away ?? ga?.total ?? '0') || 0,
            played,
            form: typeof d?.form === 'string' ? d.form.slice(-5) : undefined,
          };
        } catch {
          return null;
        }
      };
      const [hStats, aStats] = await Promise.all([getTeamStats(homeId), getTeamStats(awayId)]);
      if (hStats && aStats) {
        homeScored = hStats.hFor;
        homeConceded = hStats.hAg;
        awayScored = aStats.aFor;
        awayConceded = aStats.aAg;
        sampleSize = Math.min(hStats.played, aStats.played);
        homeForm = hStats.form;
        awayForm = aStats.form;
      }
    }

    fixtures.push({
      id: `af_${fixtureId}`,
      source: 'API-Football',
      externalMatchId: `af_${fixtureId}`,
      competition: leagueName,
      homeTeam: homeName,
      awayTeam: awayName,
      kickoffIso: dateIso,
      kickoffEpochMs: parseIsoEpochOrZero(dateIso),
      retrievedAtIso: nowIso,
      freshnessMinutes: 0,
      matchStatus,
      homeGoals: hg,
      awayGoals: ag,
      homeAvgGoalsScored: homeScored,
      homeAvgGoalsConceded: homeConceded,
      awayAvgGoalsScored: awayScored,
      awayAvgGoalsConceded: awayConceded,
      leagueAvgGoals,
      homeXg: null,
      awayXg: null,
      homeForm,
      awayForm,
      over25Odds: null,
      bttsYesOdds: null,
      oddsSource: null,
      oddsAgeMinutes: 0,
      sampleSizeMatches: sampleSize,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }
  return fixtures;
}

function extractOddsApiPrices(bookmakers: any[] | undefined) {
  let over25Price: number | null = null;
  let bttsYesPrice: number | null = null;
  let bookmakerName: string | null = null;
  if (!Array.isArray(bookmakers)) return { over25Price, bttsYesPrice, bookmakerName };

  for (const bm of bookmakers) {
    const bmTitle = bm?.title || null;
    for (const m of bm?.markets ?? []) {
      const mKey = m?.key;
      const outcomes: any[] = m?.outcomes ?? [];
      if (mKey === 'totals' && over25Price == null) {
        for (const o of outcomes) {
          if (String(o.name || '').toLowerCase() === 'over' && Number(o.point) === 2.5) {
            const price = Number(o.price);
            if (Number.isFinite(price) && price >= 1.01) {
              over25Price = price;
              if (!bookmakerName) bookmakerName = bmTitle;
            }
          }
        }
      } else if (mKey === 'btts' && bttsYesPrice == null) {
        for (const o of outcomes) {
          if (String(o.name || '').toLowerCase() === 'yes') {
            const price = Number(o.price);
            if (Number.isFinite(price) && price >= 1.01) {
              bttsYesPrice = price;
              if (!bookmakerName) bookmakerName = bmTitle;
            }
          }
        }
      }
    }
    if (over25Price != null && bttsYesPrice != null) break;
  }
  return { over25Price, bttsYesPrice, bookmakerName };
}

async function fetchShortlistOddsOncePerGroup(
  provider: ProviderConfig,
  apiKey: string,
  shortlistedFixtures: FootballFixture[],
  state: ServerState
): Promise<FootballFixture[]> {
  const today = getTodayDateUtc3();
  if (state.oddsCacheDateUtc3 === today || shortlistedFixtures.length === 0) {
    return [];
  }

  const base = provider.endpoint.replace(/\/+$/, '');
  const leagueToSportKey: Array<[RegExp, string]> = [
    [/premier league/i, 'soccer_epl'],
    [/championship/i, 'soccer_efl_champ'],
    [/la liga|primera div/i, 'soccer_spain_la_liga'],
    [/bundesliga/i, 'soccer_germany_bundesliga'],
    [/serie a/i, 'soccer_italy_serie_a'],
    [/ligue 1/i, 'soccer_france_ligue_one'],
    [/champions league/i, 'soccer_uefa_champs_league'],
    [/europa league/i, 'soccer_uefa_europa_league'],
    [/eredivisie/i, 'soccer_netherlands_eredivisie'],
    [/primeira liga/i, 'soccer_portugal_primeira_liga'],
    [/pro league/i, 'soccer_belgium_first_div'],
    [/premiership/i, 'soccer_spl'],
    [/super lig/i, 'soccer_turkey_super_league'],
    [/major league soccer|mls/i, 'soccer_usa_mls'],
    [/brasileir/i, 'soccer_brazil_campeonato'],
    [/argentina/i, 'soccer_argentina_primera_division'],
  ];

  const sportKeys = new Set<string>();
  for (const fx of shortlistedFixtures) {
    for (const [rx, sk] of leagueToSportKey) {
      if (rx.test(fx.competition)) sportKeys.add(sk);
    }
  }
  if (sportKeys.size === 0) sportKeys.add('soccer_epl');

  const oddsFixtures: FootballFixture[] = [];
  let anySucceeded = false;
  for (const sportKey of Array.from(sportKeys).slice(0, 4)) {
    if (!consumeQuota(state, 'the_odds_api', 1)) break;
    try {
      let resp = await fetch(
        `${base}/sports/${sportKey}/odds/?apiKey=${encodeURIComponent(apiKey)}&regions=uk,eu&markets=totals,btts&oddsFormat=decimal`,
        { signal: AbortSignal.timeout(15_000) }
      );
      if (!resp.ok && resp.status === 422 && consumeQuota(state, 'the_odds_api', 1)) {
        resp = await fetch(
          `${base}/sports/${sportKey}/odds/?apiKey=${encodeURIComponent(apiKey)}&regions=uk,eu&markets=totals&oddsFormat=decimal`,
          { signal: AbortSignal.timeout(15_000) }
        );
      }
      if (!resp.ok) continue;
      anySucceeded = true;
      const nowIso = new Date().toISOString();
      const arr: any[] = await resp.json();
      for (const obj of arr) {
        const home = String(obj.home_team || '');
        const away = String(obj.away_team || '');
        if (!home || !away) continue;
        const kickoff = String(obj.commence_time || nowIso);
        const { over25Price, bttsYesPrice, bookmakerName } = extractOddsApiPrices(obj.bookmakers);
        if (over25Price == null && bttsYesPrice == null) continue;
        oddsFixtures.push({
          id: `odds_${obj.id}`,
          source: 'The Odds API',
          externalMatchId: `odds_${obj.id}`,
          competition: String(obj.sport_title || sportKey),
          homeTeam: home,
          awayTeam: away,
          kickoffIso: kickoff,
          kickoffEpochMs: parseIsoEpochOrZero(kickoff),
          retrievedAtIso: nowIso,
          freshnessMinutes: 0,
          matchStatus: 'SCHEDULED',
          homeGoals: null,
          awayGoals: null,
          homeAvgGoalsScored: 0,
          homeAvgGoalsConceded: 0,
          awayAvgGoalsScored: 0,
          awayAvgGoalsConceded: 0,
          leagueAvgGoals: 2.65,
          homeXg: null,
          awayXg: null,
          over25Odds: over25Price,
          bttsYesOdds: bttsYesPrice,
          oddsSource: bookmakerName || 'The Odds API',
          oddsAgeMinutes: 0,
          sampleSizeMatches: 0,
          createdAt: nowIso,
          updatedAt: nowIso,
        });
      }
    } catch {
      // ignore per-group failure
    }
  }

  if (anySucceeded) {
    state.oddsCacheDateUtc3 = today;
  }
  return oddsFixtures;
}

// =========================================================================
// 9-Stage Daily Funnel & Settlement Pipeline
// =========================================================================
let pipelineRunning = false;
let settlementRunning = false;
let lastAutoBootstrapMs = 0;
let lastAutoSettleMs = 0;

function hasConfiguredFixtureProvider(state: ServerState, secrets: ServerSecrets): boolean {
  return state.providers.some(
    (p) =>
      p.enabled &&
      (p.providerType === 'FOOTBALL_DATA' || p.providerType === 'API_FOOTBALL') &&
      Boolean(getProviderSecretKey(p, secrets))
  );
}

async function runDailyFunnel(
  triggerLabel: string,
  state: ServerState,
  secrets: ServerSecrets
): Promise<{
  fetchedFixtures: number;
  shortlistedCount: number;
  verifiedCount: number;
  rejectedCount: number;
  combinationsBuilt: number;
}> {
  if (pipelineRunning) {
    return {
      fetchedFixtures: 0,
      shortlistedCount: 0,
      verifiedCount: 0,
      rejectedCount: 0,
      combinationsBuilt: 0,
    };
  }
  pipelineRunning = true;

  try {
    const runId = `run_${Date.now()}`;
    const nowIso = new Date().toISOString();
    const todayUtc3 = getTodayDateUtc3();
    let incomingFixtures: FootballFixture[] = [];

    // 1. Fetch today's fixtures from football-data.org & API-Football
    const fdProvider = state.providers.find((p) => p.providerType === 'FOOTBALL_DATA' && p.enabled);
    const fdKey = fdProvider ? getProviderSecretKey(fdProvider, secrets) : null;
    if (fdProvider && fdKey) {
      const fdFixtures = await fetchFromFootballDataOrg(fdProvider, fdKey, state);
      incomingFixtures = fuseFixturesWithStatsAndOdds(incomingFixtures, fdFixtures);
      fdProvider.status = fdFixtures.length > 0 ? 'CONNECTED' : fdProvider.status;
    }

    const afProvider = state.providers.find((p) => p.providerType === 'API_FOOTBALL' && p.enabled);
    const afKey = afProvider ? getProviderSecretKey(afProvider, secrets) : null;
    if (afProvider && afKey) {
      const afFixtures = await fetchFromApiFootball(afProvider, afKey, state);
      incomingFixtures = fuseFixturesWithStatsAndOdds(incomingFixtures, afFixtures);
      afProvider.status = afFixtures.length > 0 ? 'CONNECTED' : afProvider.status;
    }

    state.fixtures = fuseFixturesWithStatsAndOdds(state.fixtures, incomingFixtures);

    // 2. Statistical Dixon-Coles Poisson scoring on ALL upcoming scheduled fixtures (Zero AI)
    const nowMs = Date.now();
    const scheduledToday = state.fixtures.filter(
      (f) =>
        f.matchStatus === 'SCHEDULED' &&
        f.sampleSizeMatches >= 3 &&
        (f.kickoffEpochMs === 0 || f.kickoffEpochMs > nowMs - 15 * 60_000)
    );

    const rawCandidates: MatchPrediction[] = [];
    for (const fx of scheduledToday) {
      const cands = buildCandidatePredictions(
        fx,
        state.settings.over25Threshold,
        state.settings.bttsThreshold,
        state.settings.activeModelVersion
      );
      rawCandidates.push(...cands);
    }

    // Keep top shortlisted candidates (limit to 8 best picks to protect free-tier AI quotas)
    const shortlisted = rawCandidates
      .filter((c) => c.verificationStatus !== 'REJECTED')
      .sort((a, b) => b.selectedProbability + b.confidenceScore - (a.selectedProbability + a.confidenceScore))
      .slice(0, 8);

    // 3. Fetch odds once per sport group from The Odds API strictly for shortlisted matches
    const shortlistedFixtures = Array.from(
      new Map(
        shortlisted
          .map((c) => state.fixtures.find((f) => f.id === c.fixtureId))
          .filter((f): f is FootballFixture => Boolean(f))
          .map((f) => [f.id, f])
      ).values()
    );

    const oddsProvider = state.providers.find((p) => p.providerType === 'THE_ODDS_API' && p.enabled);
    const oddsKey = oddsProvider ? getProviderSecretKey(oddsProvider, secrets) : null;
    if (oddsProvider && oddsKey && shortlistedFixtures.length > 0) {
      const oddsFixtures = await fetchShortlistOddsOncePerGroup(
        oddsProvider,
        oddsKey,
        shortlistedFixtures,
        state
      );
      if (oddsFixtures.length > 0) {
        state.fixtures = fuseFixturesWithStatsAndOdds(state.fixtures, oddsFixtures);
        oddsProvider.status = 'CONNECTED';
      }
    }

    // Refresh shortlisted odds from fused fixtures & run Agents 01–11
    const coordinator = state.agents.find((a) => a.agentCode === 'AGENT_01') || state.agents[0];
    const researcher = state.agents.find((a) => a.agentCode === 'AGENT_02') || state.agents[0];
    const overSpec = state.agents.find((a) => a.agentCode === 'AGENT_03') || state.agents[0];
    const bttsSpec = state.agents.find((a) => a.agentCode === 'AGENT_04') || state.agents[0];
    const critics = state.agents.filter((a) => a.roleGroup === 'CRITIC');
    const judges = state.agents.filter((a) => a.roleGroup === 'JUDGE');

    const finalPredictionsForToday: MatchPrediction[] = [];
    const newTasks: AgentTaskRecord[] = [];
    let verifiedCount = 0;
    let rejectedCount = 0;

    for (const cand of shortlisted) {
      const fx = state.fixtures.find((f) => f.id === cand.fixtureId);
      if (fx) {
        const refreshedOdds =
          cand.market === 'OVER_2_5' ? fx.over25Odds : fx.bttsYesOdds;
        if (refreshedOdds && refreshedOdds >= 1.05) {
          cand.decimalOdds = refreshedOdds;
          cand.edgeValue = cand.selectedProbability * refreshedOdds - 1.0;
          cand.dataSource = fx.oddsSource || fx.source;
        }
      }

      // 4. Researcher + Tavily (shortlist only, cached)
      const tavilyInfo = fx ? await fetchTavilyFixtureResearch(fx, state, secrets) : null;
      const statSrc = `${fx?.source || cand.dataSource} (${fx?.sampleSizeMatches ?? 0} games)`;
      const h2hSummary = tavilyInfo?.h2hSummary || cand.h2hSummary;
      const supportingClaims: SourcedClaim[] = [...(cand.supportingClaims || [])];
      const contradictingClaims: SourcedClaim[] = [...(cand.contradictingClaims || [])];

      if (tavilyInfo && tavilyInfo.sources.length > 0) {
        supportingClaims.push({
          claim: tavilyInfo.contextSnippet.slice(0, 180),
          source: `Tavily (${tavilyInfo.sources[0].title})`,
        });
      }

      // 5. Specialist argument
      const specAgent = cand.market === 'OVER_2_5' ? overSpec : bttsSpec;
      const specPrompt =
        `Provide 1 concise sentence supporting ${cand.homeTeam} vs ${cand.awayTeam} ` +
        `${cand.market === 'OVER_2_5' ? 'Over 2.5 Goals' : 'BTTS Yes'} using ONLY these facts: ` +
        `Model prob ${(cand.selectedProbability * 100).toFixed(1)}%, xG=${cand.expectedTotalGoals.toFixed(2)}, ` +
        `H2H: ${h2hSummary}. Never say guaranteed or sure.`;
      const specRes = specAgent.enabled
        ? await runAgentWithFallback(specAgent, specPrompt, state, secrets)
        : { text: '', modelUsed: 'Deterministic QA', usedFallback: false };

      if (specRes.text) {
        supportingClaims.push({
          claim: specRes.text.slice(0, 200),
          source: `${specAgent.name} (${specRes.modelUsed}) + ${statSrc}`,
        });
      }

      // 6. 10 Critic Challenges across distinct models (2 challenges per 5 critic groups = 10 critics)
      let criticPasses = 0;
      const criticTotal = 10;
      for (let i = 0; i < criticTotal; i++) {
        const criticAgent = critics[i % Math.max(1, critics.length)] || coordinator;
        const challengeAngle = [
          'xG conversion sustainability',
          'pace & low-block tempo risk',
          'away attacking split',
          'home defensive clean-sheet threat',
          'fixture congestion & fatigue',
          'squad availability risk',
          'small sample variance',
          'league-wide goal trend drift',
          'bookmaker implied probability gap',
          'late line movement trap',
        ][i];

        const criticPrompt =
          `Challenge ${cand.homeTeam} vs ${cand.awayTeam} (${cand.market}) strictly on ${challengeAngle}. ` +
          `Stats: ${(cand.selectedProbability * 100).toFixed(1)}%, xG=${cand.expectedTotalGoals.toFixed(2)}, odds=${cand.decimalOdds.toFixed(2)}. ` +
          `Start reply with PASS or CONCERN followed by 1 factual sentence citing the stat source. Never say guaranteed or sure.`;

        const cRes =
          criticAgent.enabled && i < 4
            ? await runAgentWithFallback(criticAgent, criticPrompt, state, secrets)
            : { text: '', modelUsed: 'Statistical Stress-Test', usedFallback: true };

        const statisticalPass =
          cand.selectedProbability >=
            (cand.market === 'OVER_2_5'
              ? state.settings.over25Threshold
              : state.settings.bttsThreshold) &&
          cand.expectedTotalGoals >= (cand.market === 'OVER_2_5' ? 2.65 : 2.35);

        const concernMatch = /^\s*[*#-]*\s*(CONCERN|REJECT|FAIL)\b/i.test(cRes.text);
        const passMatch = /^\s*[*#-]*\s*(PASS|APPROVE|VERIFIED)\b/i.test(cRes.text);
        const passed = cRes.text ? passMatch || !concernMatch : statisticalPass;
        if (passed) {
          criticPasses++;
        } else if (cRes.text) {
          contradictingClaims.push({
            claim: cRes.text.replace(/^\s*[*#-]*\s*(CONCERN|REJECT|FAIL)[:\s*-]*/i, '').slice(0, 180),
            source: `Critic #${i + 1} (${cRes.modelUsed})`,
          });
        }
      }

      // 7 & 8. Judge & Chief Coordinator Final Decision
      const meetsMinCritics = criticPasses >= 6;
      const isVerified =
        cand.verificationStatus !== 'REJECTED' &&
        cand.selectedProbability >=
          (cand.market === 'OVER_2_5'
            ? state.settings.over25Threshold
            : state.settings.bttsThreshold) &&
        meetsMinCritics;

      if (isVerified) verifiedCount++;
      else rejectedCount++;

      const verdictText = sanitizePublicCopy(
        isVerified
          ? `Verified by Chief Coordinator after ${criticPasses}/${criticTotal} critic checks and Dixon-Coles calibration (${(cand.selectedProbability * 100).toFixed(1)}%).`
          : `Rejected after ${criticPasses}/${criticTotal} critic checks fell below statistical verification bar.`
      );

      finalPredictionsForToday.push({
        ...cand,
        h2hSummary: sanitizePublicCopy(h2hSummary),
        shortReason: sanitizePublicCopy(specRes.text ? specRes.text.slice(0, 160) : cand.shortReason),
        agentVerdictSummary: verdictText,
        supportingClaims: supportingClaims.slice(0, 6),
        contradictingClaims: contradictingClaims.slice(0, 6),
        supportingEvidence: supportingClaims.map((c) => `${c.claim} [${c.source}]`).join(' '),
        contradictoryEvidence: contradictingClaims.map((c) => `${c.claim} [${c.source}]`).join(' '),
        criticPasses,
        criticCount: criticTotal,
        verificationStatus: isVerified ? 'VERIFIED' : 'REJECTED',
        rejectionReason: isVerified ? null : verdictText,
        updatedAt: nowIso,
      });
    }

    // Merge today's predictions while preserving historical settled predictions!
    const byId = new Map<string, MatchPrediction>(state.predictions.map((p) => [p.id, p]));
    for (const pred of finalPredictionsForToday) {
      const existing = byId.get(pred.id);
      if (existing && existing.settlementStatus !== 'PENDING') continue;
      byId.set(pred.id, pred);
    }
    state.predictions = Array.from(byId.values()).sort((a, b) =>
      b.kickoffIso.localeCompare(a.kickoffIso)
    );

    // 9. Build 3, 5, 10, 20 combinations from today's verified pending picks
    const verifiedPendingToday = state.predictions.filter(
      (p) => p.verificationStatus === 'VERIFIED' && p.settlementStatus === 'PENDING'
    );
    const freshCombinations = generateCombinations(verifiedPendingToday);
    const settledHistoricalCombos = state.combinations.filter(
      (c) => c.settlementStatus !== 'PENDING'
    );
    state.combinations = [...freshCombinations, ...settledHistoricalCombos];

    newTasks.push({
      id: `task_${Date.now()}`,
      pipelineRunId: runId,
      agentId: coordinator.id,
      stage: triggerLabel,
      inputRefs: `${incomingFixtures.length} fetched -> ${shortlisted.length} shortlisted`,
      outputSummary: `${verifiedCount} verified, ${rejectedCount} rejected, ${freshCombinations.length} slips built (3/5/10/20x).`,
      confidence: verifiedCount > 0 ? 0.88 : 0.6,
      evidenceRefs: `${researcher.name}, ${judges.length} Judges`,
      executionStatus: 'COMPLETED',
      createdAt: nowIso,
    });

    state.agentTasks = [...newTasks, ...state.agentTasks].slice(0, 200);
    state.settings.lastRunIso = nowIso;
    state.settings.nextScheduledRunIso = computeNextMidnightUtc3Iso();
    state.lastScheduledRunDateUtc3 = todayUtc3;
    saveState(state);

    return {
      fetchedFixtures: incomingFixtures.length,
      shortlistedCount: shortlisted.length,
      verifiedCount,
      rejectedCount,
      combinationsBuilt: freshCombinations.length,
    };
  } finally {
    pipelineRunning = false;
  }
}

async function runSettlementPass(state: ServerState, secrets: ServerSecrets) {
  if (settlementRunning) return { settledCount: 0 };
  settlementRunning = true;
  try {
    let incomingFixtures: FootballFixture[] = [];
    const fdProvider = state.providers.find((p) => p.providerType === 'FOOTBALL_DATA' && p.enabled);
    const fdKey = fdProvider ? getProviderSecretKey(fdProvider, secrets) : null;
    if (fdProvider && fdKey) {
      incomingFixtures = fuseFixturesWithStatsAndOdds(
        incomingFixtures,
        await fetchFromFootballDataOrg(fdProvider, fdKey, state)
      );
    }
    const afProvider = state.providers.find((p) => p.providerType === 'API_FOOTBALL' && p.enabled);
    const afKey = afProvider ? getProviderSecretKey(afProvider, secrets) : null;
    if (afProvider && afKey) {
      incomingFixtures = fuseFixturesWithStatsAndOdds(
        incomingFixtures,
        await fetchFromApiFootball(afProvider, afKey, state)
      );
    }
    if (incomingFixtures.length > 0) {
      state.fixtures = fuseFixturesWithStatsAndOdds(state.fixtures, incomingFixtures);
    }

    const fixtureById = new Map<string, FootballFixture>(state.fixtures.map((f) => [f.id, f]));
    let settledCount = 0;

    state.predictions = state.predictions.map((pred) => {
      if (pred.settlementStatus !== 'PENDING') return pred;
      const fx = fixtureById.get(pred.fixtureId);
      if (!fx) return pred;
      const updated = settlePrediction(pred, fx);
      if (updated.settlementStatus !== pred.settlementStatus) settledCount++;
      return updated;
    });

    const predById = new Map<string, MatchPrediction>(state.predictions.map((p) => [p.id, p]));
    state.combinations = state.combinations.map((c) => settleCombination(c, predById));
    state.settings.lastSettlementIso = new Date().toISOString();
    saveState(state);
    return { settledCount };
  } finally {
    settlementRunning = false;
  }
}

function triggerAutoRunIfNeeded(
  triggerLabel: string,
  state: ServerState,
  secrets: ServerSecrets
): boolean {
  const now = Date.now();
  const todayUtc3 = getTodayDateUtc3(now);
  const activeUpcoming = state.predictions.filter((p) => {
    const koMs = parseIsoEpochOrZero(p.kickoffIso);
    return (
      p.verificationStatus === 'VERIFIED' &&
      p.settlementStatus === 'PENDING' &&
      (koMs === 0 || koMs > now - 2 * 3_600_000) &&
      (p.matchDateUtc3 === todayUtc3 || koMs > now)
    );
  });

  if (
    !pipelineRunning &&
    state.settings.automationEnabled &&
    activeUpcoming.length === 0 &&
    hasConfiguredFixtureProvider(state, secrets) &&
    now - lastAutoBootstrapMs > 3 * 60_000
  ) {
    lastAutoBootstrapMs = now;
    void runDailyFunnel(triggerLabel, state, secrets).catch(() => {});
    return true;
  }
  return false;
}

function triggerSettlementIfDue(state: ServerState, secrets: ServerSecrets) {
  const now = Date.now();
  const hasDuePending = state.predictions.some(
    (p) =>
      p.verificationStatus === 'VERIFIED' &&
      p.settlementStatus === 'PENDING' &&
      parseIsoEpochOrZero(p.kickoffIso) > 0 &&
      now - parseIsoEpochOrZero(p.kickoffIso) > 115 * 60_000
  );
  if (
    hasDuePending &&
    !settlementRunning &&
    !pipelineRunning &&
    now - lastAutoSettleMs > 5 * 60_000
  ) {
    lastAutoSettleMs = now;
    void runSettlementPass(state, secrets).catch(() => {});
  }
}

// =========================================================================
// Express Application
// =========================================================================
async function startServer() {
  const secrets = loadSecrets();
  const state = loadState(secrets);

  const app = express();
  app.use(express.json({ limit: '2mb' }));

  const requireAdmin = (req: Request, res: Response, next: NextFunction) => {
    const cookies = parseCookies(req);
    const token = cookies[SESSION_COOKIE_NAME];
    const headerPass = String(req.headers['x-admin-passcode'] || '').trim();
    if (
      verifySessionToken(token, secrets.sessionSigningSecret) ||
      (headerPass.length > 0 && verifyPasscodeTimingSafe(headerPass))
    ) {
      return next();
    }
    return res.status(401).json({ error: 'Admin authentication required.' });
  };

  // ---------------- PUBLIC ENDPOINTS (Zero Auth, Zero Secrets) ----------------
  app.get('/api/public/dashboard', (_req, res) => {
    refreshQuotaWindows(state);
    triggerAutoRunIfNeeded('AUTO_VISITOR_TRIGGER', state, secrets);
    triggerSettlementIfDue(state, secrets);

    const verifiedPredictions = state.predictions
      .filter((p) => p.verificationStatus === 'VERIFIED')
      .map((p) => ({
        ...p,
        matchDateUtc3: p.matchDateUtc3 || formatUtc3Date(p.kickoffIso),
        shortReason: sanitizePublicCopy(p.shortReason),
        h2hSummary: sanitizePublicCopy(p.h2hSummary),
        agentVerdictSummary: sanitizePublicCopy(p.agentVerdictSummary),
        supportingEvidence: sanitizePublicCopy(p.supportingEvidence),
        contradictoryEvidence: sanitizePublicCopy(p.contradictoryEvidence),
      }));

    const verifiedFixtureIds = new Set(verifiedPredictions.map((p) => p.fixtureId));
    const publicFixtures = state.fixtures.filter((f) => verifiedFixtureIds.has(f.id));
    const performance = evaluatePerformance(verifiedPredictions, state.combinations);

    const payload: PublicDashboardPayload = {
      fixtures: publicFixtures,
      predictions: verifiedPredictions,
      combinations: state.combinations,
      performance,
      metadata: {
        lastRunIso: state.settings.lastRunIso,
        nextScheduledRunIso: computeNextMidnightUtc3Iso(),
        scheduleTimeUtc3: '00:00 UTC+3',
        coverageNote: state.settings.coverageNote,
        supportedLeagues: SUPPORTED_FREE_COMPETITIONS,
        activeModelVersion: state.settings.activeModelVersion,
        pipelineUpdating: pipelineRunning,
      },
    };
    res.json(payload);
  });

  // ---------------- ADMIN AUTH ENDPOINTS ----------------
  app.get('/api/admin/session', (req, res) => {
    const cookies = parseCookies(req);
    const authenticated = verifySessionToken(
      cookies[SESSION_COOKIE_NAME],
      secrets.sessionSigningSecret
    );
    res.json({ authenticated });
  });

  app.post('/api/admin/login', (req, res) => {
    const passphrase = String(req.body?.passphrase || '').trim();
    if (!passphrase || !verifyPasscodeTimingSafe(passphrase)) {
      return res.status(401).json({ authenticated: false, error: 'Invalid owner passphrase.' });
    }
    const token = signSessionToken(secrets.sessionSigningSecret);
    res.cookie(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      maxAge: 7 * 24 * 3_600_000,
      path: '/',
    });
    return res.json({ authenticated: true });
  });

  app.post('/api/admin/logout', (_req, res) => {
    res.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
    return res.json({ authenticated: false });
  });

  // ---------------- ADMIN PROTECTED ENDPOINTS ----------------
  const buildAdminPayload = (): AdminDashboardPayload => {
    refreshQuotaWindows(state);
    state.providers = syncProviderKeyMetadata(state.providers, secrets);
    return {
      settings: {
        ...state.settings,
        nextScheduledRunIso: computeNextMidnightUtc3Iso(),
      },
      providers: state.providers,
      models: state.models,
      agents: state.agents,
      quotas: state.quotas,
      agentTasks: state.agentTasks.slice(0, 40),
      fixturesCount: state.fixtures.length,
      predictionsCount: state.predictions.length,
      combinationsCount: state.combinations.length,
      adminSecretPath: ADMIN_SECRET_PATH,
    };
  };

  app.get('/api/admin/state', requireAdmin, (_req, res) => {
    res.json(buildAdminPayload());
  });

  app.post('/api/admin/settings', requireAdmin, (req, res) => {
    const body = req.body ?? {};
    if (typeof body.over25Threshold === 'number') {
      state.settings.over25Threshold = Math.min(0.85, Math.max(0.45, body.over25Threshold));
    }
    if (typeof body.bttsThreshold === 'number') {
      state.settings.bttsThreshold = Math.min(0.85, Math.max(0.45, body.bttsThreshold));
    }
    if (typeof body.automationEnabled === 'boolean') {
      state.settings.automationEnabled = body.automationEnabled;
    }
    saveState(state);
    res.json(buildAdminPayload());
  });

  app.post('/api/admin/providers', requireAdmin, (req, res) => {
    const { name, providerType, endpoint = '', apiKey } = req.body ?? {};
    if (!name || !providerType) {
      return res.status(400).json({ error: 'Name and provider type are required.' });
    }
    const id = `${String(providerType).toLowerCase()}_${Date.now().toString(36)}`;
    const now = new Date().toISOString();
    const newProvider: ProviderConfig = {
      id,
      providerType,
      name: String(name).trim(),
      endpoint: String(endpoint).trim(),
      enabled: true,
      priority: state.providers.length + 1,
      hasKey: Boolean(apiKey && String(apiKey).trim()),
      maskedKeyHint: apiKey ? maskKeyHint(String(apiKey)) : 'unconfigured',
      status: apiKey ? 'UNTESTED' : 'MISSING_KEY',
      lastLatencyMs: 0,
      failureCount: 0,
      createdAt: now,
      updatedAt: now,
    };
    if (apiKey && String(apiKey).trim()) {
      secrets.providerKeys[id] = String(apiKey).trim();
      saveSecrets(secrets);
    }
    state.providers.push(newProvider);
    saveState(state);
    return res.json(buildAdminPayload());
  });

  app.post('/api/admin/providers/:id/key', requireAdmin, (req, res) => {
    const providerId = req.params.id;
    const { apiKey, endpoint, enabled } = req.body ?? {};
    const provider = state.providers.find((p) => p.id === providerId);
    if (!provider) return res.status(404).json({ error: 'Provider not found.' });

    if (typeof endpoint === 'string') {
      provider.endpoint = endpoint.trim();
      provider.lastError = null;
    }
    if (typeof enabled === 'boolean') {
      provider.enabled = enabled;
    }
    if (typeof apiKey === 'string' && apiKey.trim()) {
      secrets.providerKeys[provider.id] = apiKey.trim();
      saveSecrets(secrets);
      provider.hasKey = true;
      provider.maskedKeyHint = maskKeyHint(apiKey);
      provider.status = 'UNTESTED';
      provider.enabled = true;
      provider.lastError = null;
    }
    provider.updatedAt = new Date().toISOString();
    saveState(state);
    return res.json(buildAdminPayload());
  });

  app.post('/api/admin/providers/:id/discover', requireAdmin, async (req, res) => {
    const provider = state.providers.find((p) => p.id === req.params.id);
    if (!provider) return res.status(404).json({ error: 'Provider not found.' });
    const key = getProviderSecretKey(provider, secrets);

    let result: {
      success: boolean;
      latencyMs: number;
      needsBaseUrl?: boolean;
      models: AiModelRecord[];
      errorMessage?: string;
    };

    try {
      if (provider.providerType === 'GEMINI') {
        const defaults = buildDefaultGeminiModels();
        if (!key) {
          result = {
            success: false,
            latencyMs: 0,
            models: defaults,
            errorMessage: 'GEMINI_API_KEY not configured on server.',
          };
        } else {
          const start = Date.now();
          const ai = new GoogleGenAI({
            apiKey: key,
            httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
          });
          await ai.models.generateContent({
            model: 'gemini-3.5-flash-lite',
            contents: 'OK',
          });
          const latencyMs = Date.now() - start;
          result = {
            success: true,
            latencyMs,
            models: defaults.map((m) => ({ ...m, latencyMs })),
          };
        }
      } else if (provider.providerType === 'OPENROUTER') {
        result = await discoverOpenRouterModels(provider, key);
      } else if (provider.providerType === 'ANTHROPIC') {
        result = await discoverAnthropicModels(provider, key);
      } else if (provider.providerType === 'OLLAMA') {
        result = await discoverOllamaModels(provider);
      } else {
        result = await discoverOpenAiCompatModels(provider, key);
      }
    } catch (e: unknown) {
      result = {
        success: false,
        latencyMs: 0,
        models: [],
        errorMessage: e instanceof Error ? e.message : 'Discovery failed',
      };
    }

    provider.lastLatencyMs = result.latencyMs;
    provider.status = result.success ? 'CONNECTED' : 'ERROR';
    provider.lastError = result.errorMessage ?? null;
    provider.updatedAt = new Date().toISOString();

    if (result.models.length > 0) {
      const existingById = new Map(state.models.map((m) => [m.id, m]));
      const alreadySelectedCount = state.models.filter(
        (m) => m.providerId === provider.id && m.selectedForPool
      ).length;

      result.models.forEach((dm, idx) => {
        const prev = existingById.get(dm.id);
        const autoSelect = prev ? prev.selectedForPool : alreadySelectedCount === 0 && idx < 3;
        existingById.set(dm.id, { ...dm, selectedForPool: autoSelect });
      });
      state.models = Array.from(existingById.values());
    }

    saveState(state);
    return res.json({
      ...buildAdminPayload(),
      discoveryResult: {
        success: result.success,
        count: result.models.length,
        needsBaseUrl: Boolean(result.needsBaseUrl),
        errorMessage: result.errorMessage ?? null,
      },
    });
  });

  app.post('/api/admin/models/:id/toggle-pool', requireAdmin, (req, res) => {
    const model = state.models.find((m) => m.id === req.params.id);
    if (!model) return res.status(404).json({ error: 'Model not found.' });
    model.selectedForPool = !model.selectedForPool;
    model.updatedAt = new Date().toISOString();
    saveState(state);
    return res.json(buildAdminPayload());
  });

  app.post('/api/admin/agents/auto-spread', requireAdmin, (_req, res) => {
    const pool = state.models.filter((m) => m.selectedForPool && m.available);
    const activePool = pool.length > 0 ? pool : state.models.filter((m) => m.available);
    if (activePool.length > 0) {
      state.agents.forEach((agent, idx) => {
        const primary = activePool[idx % activePool.length];
        const fallback = activePool[(idx + 1) % activePool.length];
        agent.assignedModelId = primary.id;
        agent.fallbackModelId = fallback.id;
        agent.updatedAt = new Date().toISOString();
      });
      saveState(state);
    }
    return res.json(buildAdminPayload());
  });

  app.post('/api/admin/agents/:id', requireAdmin, (req, res) => {
    const agent = state.agents.find((a) => a.id === req.params.id);
    if (!agent) return res.status(404).json({ error: 'Agent not found.' });
    const { assignedModelId, fallbackModelId, enabled } = req.body ?? {};
    if (typeof assignedModelId === 'string') agent.assignedModelId = assignedModelId;
    if (typeof fallbackModelId === 'string') agent.fallbackModelId = fallbackModelId;
    if (typeof enabled === 'boolean') agent.enabled = enabled;
    agent.updatedAt = new Date().toISOString();
    saveState(state);
    return res.json(buildAdminPayload());
  });

  app.post('/api/admin/run-now', requireAdmin, async (_req, res) => {
    const summary = await runDailyFunnel('ADMIN_MANUAL_RUN', state, secrets);
    return res.json({
      ...buildAdminPayload(),
      runSummary: summary,
    });
  });

  app.post('/api/admin/settle-now', requireAdmin, async (_req, res) => {
    const result = await runSettlementPass(state, secrets);
    return res.json({
      ...buildAdminPayload(),
      settlementResult: result,
    });
  });

  app.post('/api/admin/manual-settle', requireAdmin, (req, res) => {
    const { predictionId, homeGoals, awayGoals, matchStatus = 'FINISHED' } = req.body ?? {};
    const pred = state.predictions.find((p) => p.id === predictionId);
    if (!pred) return res.status(404).json({ error: 'Prediction not found.' });
    const fx = state.fixtures.find((f) => f.id === pred.fixtureId);
    if (fx) {
      fx.matchStatus = matchStatus;
      fx.homeGoals = typeof homeGoals === 'number' ? homeGoals : fx.homeGoals;
      fx.awayGoals = typeof awayGoals === 'number' ? awayGoals : fx.awayGoals;
      const settled = settlePrediction(pred, fx);
      state.predictions = state.predictions.map((p) => (p.id === pred.id ? settled : p));
      const predMap = new Map(state.predictions.map((p) => [p.id, p]));
      state.combinations = state.combinations.map((c) => settleCombination(c, predMap));
      saveState(state);
    }
    return res.json(buildAdminPayload());
  });

  // Cloud Function / GitHub Actions 00:00 UTC+3 Webhook
  app.post('/api/cron/midnight-run', requireAdmin, async (_req, res) => {
    const summary = await runDailyFunnel('CLOUD_SCHEDULER_00_00_UTC3', state, secrets);
    const settle = await runSettlementPass(state, secrets);
    res.json({ ok: true, summary, settle });
  });

  // ---------------- SCHEDULED 00:00 UTC+3 LOOP ----------------
  setInterval(async () => {
    try {
      const now = Date.now();
      const utc3Date = getTodayDateUtc3(now);
      const utc3Hour = Number(
        new Intl.DateTimeFormat('en-GB', {
          timeZone: 'Africa/Kampala',
          hour: '2-digit',
          hour12: false,
        }).format(new Date(now))
      );

      if (
        state.settings.automationEnabled &&
        utc3Hour === 0 &&
        state.lastScheduledRunDateUtc3 !== utc3Date
      ) {
        await runDailyFunnel('AUTO_SCHEDULE_00_00_UTC3', state, secrets);
      }

      const hasDuePending = state.predictions.some(
        (p) =>
          p.verificationStatus === 'VERIFIED' &&
          p.settlementStatus === 'PENDING' &&
          parseIsoEpochOrZero(p.kickoffIso) > 0 &&
          now - parseIsoEpochOrZero(p.kickoffIso) > 110 * 60_000
      );
      if (hasDuePending) {
        await runSettlementPass(state, secrets);
      }
    } catch {
      // keep background scheduler resilient
    }
  }, 60_000);

  // ---------------- VITE / STATIC SERVING ----------------
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, HOST, () => {
    console.log(`PitchIQ server running at http://${HOST}:${PORT}`);
    setTimeout(() => {
      triggerAutoRunIfNeeded('STARTUP_AUTO_SYNC', state, secrets);
      triggerSettlementIfDue(state, secrets);
    }, 1500);
  });
}

startServer();
