export type ApiAnythingRuleOrigin = 'MANUAL' | 'AUTO_AGENT';

export interface ApiAnythingRule {
  id: string;
  site: string;
  operation: string;
  allowedParams: string[];
  cacheMinutes: number;
  label?: string;
  origin?: ApiAnythingRuleOrigin;
  purpose?: string;
  paused?: boolean;
  hitCount?: number;
  lastUsedAt?: string | null;
}

export interface ApiAnythingActivityEntry {
  ts: string;
  action: 'SEARCH' | 'OPS' | 'REGISTER' | 'CALL' | 'LEARN';
  target: string;
  ok: boolean;
  note: string;
}

export interface ApiAnythingConfig {
  enabled: boolean;
  autoDiscover?: boolean;
  autoLearn?: boolean;
  maxCallsPerRun?: number;
  rules: ApiAnythingRule[];
  recentActivity?: ApiAnythingActivityEntry[];
  lastStatus?: 'IDLE' | 'OK' | 'ERROR';
  lastMessage?: string | null;
  lastTestedAt?: string | null;
  lastLatencyMs?: number;
}

export interface ApiAnythingCallRequest {
  site: string;
  operation: string;
  params?: Record<string, string | number | boolean>;
}

export interface ParsedApiAnythingSearchItem {
  site: string;
  description?: string;
  source?: string;
  installed?: boolean;
  status?: string;
}

export interface ParsedApiAnythingOp {
  operation: string;
  params: string[];
  description?: string;
  readOnly?: boolean;
}

const SLUG_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/i;
const OP_SLUG_RE = /^[a-z0-9][a-z0-9_.-]{0,63}$/i;
const PARAM_KEY_RE = /^[a-zA-Z0-9_.-]{1,48}$/;
const UNSAFE_PARAM_VAL_RE = /[\r\n\0`$;|&<>]/;

export const DEFAULT_API_ANYTHING_RULES: ApiAnythingRule[] = [
  {
    id: '365scores_gamesByDay',
    site: '365scores',
    operation: 'gamesByDay',
    allowedParams: ['sport', 'from', 'to', 'majorOnly', 'timezone'],
    cacheMinutes: 30,
    label: '365Scores Daily Fixtures',
    origin: 'AUTO_AGENT',
    purpose: 'football fixtures scores schedule',
    paused: false,
    hitCount: 0,
    lastUsedAt: null,
  },
  {
    id: '365scores_standings',
    site: '365scores',
    operation: 'standings',
    allowedParams: ['competitionId'],
    cacheMinutes: 180,
    label: '365Scores League Standings',
    origin: 'AUTO_AGENT',
    purpose: 'football league standings table stats',
    paused: false,
    hitCount: 0,
    lastUsedAt: null,
  },
  {
    id: '365scores_getGame',
    site: '365scores',
    operation: 'getGame',
    allowedParams: ['gameId', 'timezone'],
    cacheMinutes: 20,
    label: '365Scores Match Center',
    origin: 'AUTO_AGENT',
    purpose: 'football match lineups referee details',
    paused: false,
    hitCount: 0,
    lastUsedAt: null,
  },
  {
    id: '365scores_gameStats',
    site: '365scores',
    operation: 'gameStats',
    allowedParams: ['gameId'],
    cacheMinutes: 30,
    label: '365Scores Match Stats',
    origin: 'AUTO_AGENT',
    purpose: 'football match stats shots cards',
    paused: false,
    hitCount: 0,
    lastUsedAt: null,
  },
  {
    id: '365scores_headToHead',
    site: '365scores',
    operation: 'headToHead',
    allowedParams: ['gameId', 'timezone'],
    cacheMinutes: 240,
    label: '365Scores Head-to-Head',
    origin: 'AUTO_AGENT',
    purpose: 'football head to head h2h history',
    paused: false,
    hitCount: 0,
    lastUsedAt: null,
  },
  {
    id: '365scores_teamResults',
    site: '365scores',
    operation: 'teamResults',
    allowedParams: ['teamId', 'timezone'],
    cacheMinutes: 120,
    label: '365Scores Team Recent Results',
    origin: 'AUTO_AGENT',
    purpose: 'football team form recent results',
    paused: false,
    hitCount: 0,
    lastUsedAt: null,
  },
  {
    id: '365scores_teamFixtures',
    site: '365scores',
    operation: 'teamFixtures',
    allowedParams: ['teamId', 'timezone'],
    cacheMinutes: 120,
    label: '365Scores Team Fixtures',
    origin: 'AUTO_AGENT',
    purpose: 'football team upcoming fixtures schedule',
    paused: false,
    hitCount: 0,
    lastUsedAt: null,
  },
  {
    id: '365scores_search',
    site: '365scores',
    operation: 'search',
    allowedParams: ['q'],
    cacheMinutes: 240,
    label: '365Scores Entity Search',
    origin: 'AUTO_AGENT',
    purpose: 'football team crest player search',
    paused: false,
    hitCount: 0,
    lastUsedAt: null,
  },
];

export function ensureDefaultApiAnythingRules(config: ApiAnythingConfig): {
  config: ApiAnythingConfig;
  addedCount: number;
} {
  const existingKeys = new Set(
    config.rules.map((r) => `${r.site.toLowerCase()}:${r.operation.toLowerCase()}`)
  );
  const additions: ApiAnythingRule[] = [];
  for (const defRule of DEFAULT_API_ANYTHING_RULES) {
    const key = `${defRule.site.toLowerCase()}:${defRule.operation.toLowerCase()}`;
    if (!existingKeys.has(key)) {
      additions.push({ ...defRule, allowedParams: [...defRule.allowedParams] });
      existingKeys.add(key);
    }
  }
  if (additions.length === 0) {
    return { config, addedCount: 0 };
  }
  return {
    config: {
      ...config,
      rules: [...config.rules, ...additions].slice(0, 40),
    },
    addedCount: additions.length,
  };
}

export function buildDefaultApiAnythingConfig(): ApiAnythingConfig {
  return {
    enabled: true,
    autoDiscover: true,
    autoLearn: false,
    maxCallsPerRun: 12,
    rules: DEFAULT_API_ANYTHING_RULES.map((r) => ({ ...r, allowedParams: [...r.allowedParams] })),
    recentActivity: [],
    lastStatus: 'IDLE',
    lastMessage: null,
    lastTestedAt: null,
    lastLatencyMs: 0,
  };
}

export function validateApiAnythingRule(raw: unknown): {
  valid: boolean;
  rule?: ApiAnythingRule;
  error?: string;
} {
  if (!raw || typeof raw !== 'object') {
    return { valid: false, error: 'Rule must be an object.' };
  }
  const obj = raw as Record<string, unknown>;
  const site = String(obj.site ?? '').trim().toLowerCase();
  // Preserve exact casing of operation names (e.g. gamesByDay, getSquad, matchLineups)
  const operation = String(obj.operation ?? '').trim();
  if (!SLUG_RE.test(site)) {
    return { valid: false, error: 'Site slug must be 1–64 alphanumeric/hyphen/underscore characters.' };
  }
  if (!OP_SLUG_RE.test(operation)) {
    return { valid: false, error: 'Operation slug must be 1–64 alphanumeric/dot/hyphen/underscore characters.' };
  }
  const rawParams = Array.isArray(obj.allowedParams)
    ? obj.allowedParams
    : typeof obj.allowedParams === 'string'
      ? obj.allowedParams.split(',')
      : [];
  const allowedParams = Array.from(
    new Set(
      rawParams
        .map((p) => extractCleanParamName(p))
        .filter((p): p is string => Boolean(p && PARAM_KEY_RE.test(p)))
    )
  ).slice(0, 12);
  const rawCache = Number(obj.cacheMinutes);
  const cacheMinutes = Number.isFinite(rawCache)
    ? Math.min(1440, Math.max(5, Math.round(rawCache)))
    : 60;
  const label = typeof obj.label === 'string' ? obj.label.trim().slice(0, 80) : undefined;
  const origin: ApiAnythingRuleOrigin =
    obj.origin === 'AUTO_AGENT' ? 'AUTO_AGENT' : 'MANUAL';
  const purpose = typeof obj.purpose === 'string' ? obj.purpose.trim().slice(0, 80) : undefined;
  const paused = Boolean(obj.paused);
  const hitCount =
    typeof obj.hitCount === 'number' && Number.isFinite(obj.hitCount)
      ? Math.max(0, Math.floor(obj.hitCount))
      : 0;
  const lastUsedAt = typeof obj.lastUsedAt === 'string' ? obj.lastUsedAt : null;
  const id =
    typeof obj.id === 'string' && /^[a-zA-Z0-9_-]{2,80}$/.test(obj.id.trim())
      ? obj.id.trim()
      : `${site}_${operation.replace(/[^a-zA-Z0-9_-]/g, '_')}`;

  return {
    valid: true,
    rule: {
      id,
      site,
      operation,
      allowedParams,
      cacheMinutes,
      origin,
      paused,
      hitCount,
      lastUsedAt,
      ...(label ? { label } : {}),
      ...(purpose ? { purpose } : {}),
    },
  };
}

export function extractCleanParamName(rawParam: unknown): string | null {
  if (rawParam && typeof rawParam === 'object') {
    const nm = String((rawParam as Record<string, unknown>).name ?? '').trim();
    return PARAM_KEY_RE.test(nm) ? nm : null;
  }
  const s = String(rawParam ?? '').trim();
  if (!s) return null;
  if (PARAM_KEY_RE.test(s)) return s;
  // Handle "q:string (Name of team...)" or "page:number? (...)"
  const colonIdx = s.indexOf(':');
  if (colonIdx > 0) {
    const beforeColon = s.slice(0, colonIdx).replace(/[?=*]+$/, '').trim();
    return PARAM_KEY_RE.test(beforeColon) ? beforeColon : null;
  }
  // Handle "sport (description)"
  const parenMatch = s.match(/^([a-zA-Z0-9_.-]{1,48})[?=*]?\s*\([^)]*\)$/);
  if (parenMatch && PARAM_KEY_RE.test(parenMatch[1])) {
    return parenMatch[1];
  }
  return null;
}

export function sanitizeApiAnythingConfig(raw: unknown): ApiAnythingConfig {
  const base = buildDefaultApiAnythingConfig();
  if (!raw || typeof raw !== 'object') return base;
  const obj = raw as Record<string, unknown>;
  const rules: ApiAnythingRule[] = [];
  const seen = new Set<string>();
  if (Array.isArray(obj.rules)) {
    for (const r of obj.rules.slice(0, 40)) {
      const checked = validateApiAnythingRule(r);
      if (!checked.valid || !checked.rule) continue;
      const key = `${checked.rule.site}:${checked.rule.operation.toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      rules.push(checked.rule);
    }
  }
  const rawMax = Number(obj.maxCallsPerRun);
  const maxCallsPerRun = Number.isFinite(rawMax)
    ? Math.min(40, Math.max(2, Math.round(rawMax)))
    : 12;
  const recentActivity: ApiAnythingActivityEntry[] = Array.isArray(obj.recentActivity)
    ? obj.recentActivity
        .filter((e) => e && typeof e === 'object')
        .slice(0, 25)
        .map((e) => {
          const item = e as Record<string, unknown>;
          const action =
            item.action === 'SEARCH' ||
            item.action === 'OPS' ||
            item.action === 'REGISTER' ||
            item.action === 'LEARN'
              ? item.action
              : 'CALL';
          return {
            ts: typeof item.ts === 'string' ? item.ts : new Date().toISOString(),
            action,
            target: String(item.target ?? '').slice(0, 100),
            ok: Boolean(item.ok),
            note: String(item.note ?? '').slice(0, 180),
          };
        })
    : [];

  const lastStatus =
    obj.lastStatus === 'OK' || obj.lastStatus === 'ERROR' || obj.lastStatus === 'IDLE'
      ? obj.lastStatus
      : 'IDLE';
  const untouchedLegacyDisabled =
    obj.enabled === false &&
    rules.length === 0 &&
    recentActivity.length === 0 &&
    lastStatus === 'IDLE' &&
    !obj.lastTestedAt;

  return {
    enabled: obj.enabled === undefined || untouchedLegacyDisabled ? true : Boolean(obj.enabled),
    autoDiscover: obj.autoDiscover === undefined ? true : Boolean(obj.autoDiscover),
    autoLearn: Boolean(obj.autoLearn),
    maxCallsPerRun,
    rules,
    recentActivity,
    lastStatus,
    lastMessage: typeof obj.lastMessage === 'string' ? obj.lastMessage.slice(0, 200) : null,
    lastTestedAt: typeof obj.lastTestedAt === 'string' ? obj.lastTestedAt : null,
    lastLatencyMs:
      typeof obj.lastLatencyMs === 'number' && Number.isFinite(obj.lastLatencyMs)
        ? obj.lastLatencyMs
        : 0,
  };
}

/**
 * Validates an outbound api-anything call strictly against registered (manual or auto-agent)
 * non-paused rules and produces a safe execFile argument array (never shell-interpolated).
 */
export function buildSafeApiAnythingArgs(
  config: ApiAnythingConfig,
  req: ApiAnythingCallRequest,
  options?: { bypassEnabledCheck?: boolean; bypassPausedCheck?: boolean }
): { ok: true; args: string[]; rule: ApiAnythingRule; cacheKey: string } | { ok: false; error: string } {
  if (!options?.bypassEnabledCheck && !config.enabled) {
    return { ok: false, error: 'api-anything adapter is disabled.' };
  }
  const site = String(req.site || '').trim().toLowerCase();
  const rawOperation = String(req.operation || '').trim();
  if (!SLUG_RE.test(site) || !OP_SLUG_RE.test(rawOperation)) {
    return { ok: false, error: 'Invalid site or operation identifier.' };
  }
  const rule =
    config.rules.find((r) => r.site === site && r.operation === rawOperation) ??
    config.rules.find((r) => r.site === site && r.operation.toLowerCase() === rawOperation.toLowerCase());
  if (!rule) {
    return {
      ok: false,
      error: `Site/operation "${site}/${rawOperation}" is not registered.`,
    };
  }
  if (!options?.bypassPausedCheck && rule.paused) {
    return { ok: false, error: `Rule "${site}/${rule.operation}" is paused by the owner.` };
  }
  const kvArgs: string[] = [];
  const allowedSet = new Set(rule.allowedParams);
  const rawParams = req.params ?? {};
  const entries = Object.entries(rawParams).sort(([a], [b]) => a.localeCompare(b));
  for (const [k, v] of entries) {
    if (!PARAM_KEY_RE.test(k) || (allowedSet.size > 0 && !allowedSet.has(k))) {
      return { ok: false, error: `Parameter "${k}" is not allowed for ${site}/${rule.operation}.` };
    }
    const strVal = String(v ?? '').trim();
    if (strVal.length > 160 || UNSAFE_PARAM_VAL_RE.test(strVal)) {
      return { ok: false, error: `Parameter "${k}" contains unsupported characters or exceeds length limit.` };
    }
    kvArgs.push(`${k}=${strVal}`);
  }
  return {
    ok: true,
    rule,
    args: ['call', site, rule.operation, ...kvArgs],
    cacheKey: `${site}:${rule.operation}:${kvArgs.join('&')}`,
  };
}

export function buildSafeSearchArgs(query: string): { ok: true; args: string[] } | { ok: false; error: string } {
  const clean = String(query || '').trim().replace(/\s+/g, ' ');
  if (!clean || clean.length > 100 || UNSAFE_PARAM_VAL_RE.test(clean)) {
    return { ok: false, error: 'Invalid search query for api-anything.' };
  }
  return { ok: true, args: ['search', clean] };
}

export function buildSafePullArgs(site: string): { ok: true; args: string[] } | { ok: false; error: string } {
  const clean = String(site || '').trim().toLowerCase();
  if (!SLUG_RE.test(clean)) {
    return { ok: false, error: 'Invalid site slug for api-anything pull.' };
  }
  return { ok: true, args: ['pull', clean] };
}

export function buildSafeOpsArgs(site: string): { ok: true; args: string[] } | { ok: false; error: string } {
  const clean = String(site || '').trim().toLowerCase();
  if (!SLUG_RE.test(clean)) {
    return { ok: false, error: 'Invalid site slug for api-anything ops.' };
  }
  return { ok: true, args: ['ops', clean] };
}

export function buildSafeLearnArgs(
  rawUrl: string,
  opts?: {
    args?: string;
    args2?: string;
    args3?: string;
    site?: string;
    op?: string;
    intent?: string;
  }
): { ok: true; args: string[]; hostSlug: string } | { ok: false; error: string } {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed || UNSAFE_PARAM_VAL_RE.test(trimmed)) {
    return { ok: false, error: 'Unsafe URL for api-anything learn.' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Invalid URL for api-anything learn.' };
  }
  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'Only public HTTPS URLs may be learned.' };
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    /^(127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(host) ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
    host === '[::1]'
  ) {
    return { ok: false, error: 'Private or internal host blocked.' };
  }
  const hostSlug =
    host
      .replace(/^www\./, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 48) || 'learned-site';
  const cliArgs = ['learn', parsed.toString()];
  const checkKv = (raw: string | undefined): string | null => {
    const clean = String(raw || '').trim();
    if (!clean || clean.length > 160 || UNSAFE_PARAM_VAL_RE.test(clean) || !clean.includes('=')) {
      return null;
    }
    return clean;
  };
  const a1 = checkKv(opts?.args);
  const a2 = checkKv(opts?.args2);
  const a3 = checkKv(opts?.args3);
  if (a1) cliArgs.push('--args', a1);
  if (a2) cliArgs.push('--args2', a2);
  if (a3) cliArgs.push('--args3', a3);
  if (opts?.site && SLUG_RE.test(opts.site.trim())) cliArgs.push('--site', opts.site.trim().toLowerCase());
  if (opts?.op && OP_SLUG_RE.test(opts.op.trim())) cliArgs.push('--op', opts.op.trim());
  if (opts?.intent && !UNSAFE_PARAM_VAL_RE.test(opts.intent)) {
    cliArgs.push('--intent', opts.intent.trim().slice(0, 140));
  }
  return { ok: true, args: cliArgs, hostSlug };
}

/**
 * Extracts clean JSON from api-anything CLI output even if informational warning lines
 * precede the JSON payload, and exposes `ok: false` errors so drifted/blocked calls
 * are never falsely treated or cached as valid data.
 */
export function parseApiAnythingJsonEnvelope(rawText: string): {
  ok: boolean;
  parsed: Record<string, unknown> | unknown[] | null;
  error?: string;
  nextAction?: string;
} {
  const trimmed = String(rawText || '').trim();
  if (!trimmed) {
    return { ok: false, parsed: null, error: 'Empty output from api-anything.' };
  }
  const firstBrace = trimmed.search(/[{[]/);
  const jsonSlice = firstBrace >= 0 ? trimmed.slice(firstBrace) : trimmed;
  // Strip trailing CLI hint lines if any follow a single-line JSON object
  const candidate = jsonSlice.split(/\r?\n/)[0]?.trim() || jsonSlice;
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(jsonSlice);
  } catch {
    try {
      parsed = JSON.parse(candidate);
    } catch {
      return { ok: true, parsed: null };
    }
  }
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    const obj = parsed as Record<string, unknown>;
    if (obj.ok === false) {
      const reason = String(obj.reason || obj.error || obj.class || 'api-anything call returned ok=false');
      const nextAction =
        obj.nextCall && typeof obj.nextCall === 'object'
          ? String((obj.nextCall as Record<string, unknown>).action ?? '')
          : undefined;
      return { ok: false, parsed: obj, error: reason.slice(0, 220), nextAction };
    }
    return { ok: true, parsed: obj };
  }
  if (Array.isArray(parsed)) {
    return { ok: true, parsed };
  }
  return { ok: true, parsed: null };
}

export function parseApiAnythingSearchOutput(rawText: string): ParsedApiAnythingSearchItem[] {
  const trimmed = String(rawText || '').trim();
  if (!trimmed) return [];
  const results: ParsedApiAnythingSearchItem[] = [];
  const seen = new Set<string>();
  const env = parseApiAnythingJsonEnvelope(trimmed);
  if (env.parsed) {
    const pObj = !Array.isArray(env.parsed) ? env.parsed : null;
    const arr = Array.isArray(env.parsed)
      ? env.parsed
      : Array.isArray(pObj?.matches)
        ? pObj.matches
        : Array.isArray(pObj?.sites)
          ? pObj.sites
          : Array.isArray(pObj?.results)
            ? pObj.results
            : [];
    for (const item of arr) {
      const obj = typeof item === 'object' && item ? (item as Record<string, unknown>) : null;
      const candidate = typeof item === 'string' ? item : String(obj?.site ?? obj?.name ?? obj?.slug ?? '');
      const slug = candidate.trim().toLowerCase();
      if (!SLUG_RE.test(slug) || seen.has(slug)) continue;
      seen.add(slug);
      results.push({
        site: slug,
        description: obj ? String(obj.description ?? '').slice(0, 120) : undefined,
        source: obj && typeof obj.source === 'string' ? obj.source : undefined,
        installed: obj ? Boolean(obj.installed) : undefined,
        status: obj && typeof obj.status === 'string' ? obj.status : undefined,
      });
    }
    if (results.length > 0) {
      results.sort((a, b) => {
        const score = (x: ParsedApiAnythingSearchItem) =>
          (x.installed ? 4 : 0) +
          (x.source === 'bundled' ? 3 : 0) +
          (x.status === 'live' ? 2 : 0);
        return score(b) - score(a);
      });
      return results.slice(0, 8);
    }
  }
  for (const line of trimmed.split(/\r?\n/)) {
    const m = line.trim().match(/^([a-z0-9][a-z0-9_-]{1,63})(?:\s+[-—:]\s*(.*))?$/i);
    if (!m) continue;
    const slug = m[1].toLowerCase();
    if (seen.has(slug)) continue;
    seen.add(slug);
    results.push({ site: slug, description: m[2]?.slice(0, 120) });
  }
  return results.slice(0, 8);
}

export function parseApiAnythingOpsOutput(rawText: string): ParsedApiAnythingOp[] {
  const trimmed = String(rawText || '').trim();
  if (!trimmed) return [];
  const ops: ParsedApiAnythingOp[] = [];
  const seen = new Set<string>();
  const env = parseApiAnythingJsonEnvelope(trimmed);
  if (env.parsed) {
    const pObj = !Array.isArray(env.parsed) ? env.parsed : null;
    const arr = Array.isArray(env.parsed)
      ? env.parsed
      : Array.isArray(pObj?.operations)
        ? pObj.operations
        : Array.isArray(pObj?.ops)
          ? pObj.ops
          : [];
    for (const item of arr) {
      const obj = typeof item === 'object' && item ? (item as Record<string, unknown>) : null;
      const opName = typeof item === 'string' ? item : String(obj?.name ?? obj?.operation ?? '');
      const cleanOp = opName.trim();
      const opKey = cleanOp.toLowerCase();
      if (!OP_SLUG_RE.test(cleanOp) || seen.has(opKey)) continue;
      seen.add(opKey);
      const rawParams =
        obj && Array.isArray(obj.params)
          ? obj.params
          : obj && obj.params && typeof obj.params === 'object'
            ? Object.keys(obj.params as Record<string, unknown>)
            : [];
      const params = Array.from(
        new Set(
          rawParams
            .map((p) => extractCleanParamName(p))
            .filter((p): p is string => Boolean(p && PARAM_KEY_RE.test(p)))
        )
      ).slice(0, 10);
      ops.push({
        operation: cleanOp,
        params,
        description: obj && typeof obj.description === 'string' ? obj.description.slice(0, 180) : undefined,
        readOnly: obj && typeof obj.readOnly === 'boolean' ? obj.readOnly : true,
      });
    }
    if (ops.length > 0) return ops.slice(0, 20);
  }
  for (const line of trimmed.split(/\r?\n/)) {
    const m = line.trim().match(/^([a-z0-9][a-z0-9_.-]{1,63})(?:\s*\(([^)]*)\))?/i);
    if (!m) continue;
    const cleanOp = m[1];
    const opKey = cleanOp.toLowerCase();
    if (seen.has(opKey)) continue;
    seen.add(opKey);
    const params = (m[2] || '')
      .split(/[,\s]+/)
      .map((s) => extractCleanParamName(s))
      .filter((s): s is string => Boolean(s && PARAM_KEY_RE.test(s)))
      .slice(0, 10);
    ops.push({ operation: cleanOp, params, readOnly: true });
  }
  return ops.slice(0, 20);
}

/**
 * Selects the best read-only operation for a caller need and maps caller semantic inputs
 * (`query`, `teamName`, `competition`, `dateDdMmYyyy`, `dateIso`, `params`) onto the
 * operation's declared parameter names.
 */
export function selectBestApiAnythingOperation(
  ops: ParsedApiAnythingOp[],
  need: {
    query: string;
    purpose: string;
    teamName?: string;
    competition?: string;
    dateDdMmYyyy?: string;
    dateIso?: string;
    params?: Record<string, string | number | boolean>;
  }
): { operation: string; allowedParams: string[]; callParams: Record<string, string | number | boolean> } | null {
  const readOps = ops.filter((o) => o.readOnly !== false);
  if (readOps.length === 0) return null;

  const purposeText = `${need.purpose} ${need.query}`.toLowerCase();
  const buildParamsForOp = (op: ParsedApiAnythingOp): Record<string, string | number | boolean> | null => {
    const out: Record<string, string | number | boolean> = {};
    for (const pName of op.params) {
      if (need.params && need.params[pName] !== undefined) {
        out[pName] = need.params[pName];
        continue;
      }
      const low = pName.toLowerCase();
      if (low === 'q' || low === 'query' || low === 'search' || low === 'title') {
        out[pName] = (need.teamName || need.query).slice(0, 120);
      } else if (low === 'sport') {
        out[pName] = /365scores/i.test(op.description || '') || op.operation === 'gamesByDay' ? '1' : 'football';
      } else if ((low === 'from' || low === 'to') && need.dateDdMmYyyy) {
        out[pName] = need.dateDdMmYyyy;
      } else if (low === 'date' && need.dateIso) {
        out[pName] = need.dateIso;
      } else if (low === 'majoronly') {
        out[pName] = true;
      } else if (low === 'timezone') {
        out[pName] = 'UTC';
      }
    }
    // Check whether required-looking IDs are missing (if op needs teamId/eventId/gameId/playerId and none supplied)
    const missingIdParam = op.params.find(
      (p) => /(teamid|eventid|gameid|playerid|competitionid|leagueid|seasonid|customid)/i.test(p) && out[p] === undefined
    );
    if (missingIdParam) return null;
    if (op.params.length > 0 && Object.keys(out).length === 0) return null;
    return out;
  };

  let best: {
    score: number;
    op: ParsedApiAnythingOp;
    callParams: Record<string, string | number | boolean>;
  } | null = null;

  for (const op of readOps) {
    const mapped = buildParamsForOp(op);
    if (!mapped) continue;
    let score = 1;
    const opHay = `${op.operation} ${op.description || ''}`.toLowerCase();
    if (need.params) {
      for (const k of Object.keys(need.params)) {
        if (op.params.includes(k)) score += 6;
      }
    }
    if (/search|find|lookup/i.test(op.operation)) score += 4;
    if (/gamesbyday|teamfixtures|getgame|getsquad|matchlineups|standings/i.test(op.operation)) score += 3;
    for (const tok of purposeText.split(/\s+/).filter((t) => t.length >= 3)) {
      if (opHay.includes(tok)) score += 1.5;
    }
    if (!best || score > best.score) {
      best = { score, op, callParams: mapped };
    }
  }

  if (!best) return null;
  return {
    operation: best.op.operation,
    allowedParams: best.op.params,
    callParams: best.callParams,
  };
}

/**
 * Registers or updates an auto-discovered rule in the adapter config without overwriting
 * a paused rule or a manually curated rule.
 */
export function autoRegisterApiAnythingRule(
  config: ApiAnythingConfig,
  candidate: { site: string; operation: string; allowedParams: string[]; purpose?: string; cacheMinutes?: number }
): { config: ApiAnythingConfig; rule: ApiAnythingRule | null; added: boolean } {
  const checked = validateApiAnythingRule({
    ...candidate,
    origin: 'AUTO_AGENT',
    cacheMinutes: candidate.cacheMinutes ?? 120,
  });
  if (!checked.valid || !checked.rule) {
    return { config, rule: null, added: false };
  }
  const existing = config.rules.find(
    (r) =>
      r.site === checked.rule!.site &&
      r.operation.toLowerCase() === checked.rule!.operation.toLowerCase()
  );
  if (existing) {
    return { config, rule: existing, added: false };
  }
  const nextRules = [checked.rule, ...config.rules].slice(0, 40);
  return {
    config: { ...config, rules: nextRules },
    rule: checked.rule,
    added: true,
  };
}

/**
 * Scans JSON returned by api-anything for a plausible HTTPS image URL (crest/logo/portrait)
 * while rejecting private/internal hosts or non-image paths.
 */
export function extractAssetUrlFromJson(rawText: string): string | null {
  if (!rawText) return null;
  const matches = rawText.match(/https:\/\/[^\s"'<>\\]+?\.(?:png|webp|jpg|jpeg|svg)(?:\?[^\s"'<>\\]*)?/gi);
  if (!matches) return null;
  for (const url of matches) {
    try {
      const parsed = new URL(url);
      const host = parsed.hostname.toLowerCase();
      if (
        host === 'localhost' ||
        host.endsWith('.local') ||
        /^(127\.|10\.|192\.168\.|169\.254\.)/.test(host)
      ) {
        continue;
      }
      return parsed.toString();
    } catch {
      continue;
    }
  }
  return null;
}

export function summarizeApiAnythingOutput(rawText: string, maxChars = 260): string {
  const trimmed = String(rawText || '').trim();
  if (!trimmed) return '';
  const env = parseApiAnythingJsonEnvelope(trimmed);
  if (env.parsed && typeof env.parsed === 'object' && !Array.isArray(env.parsed)) {
    const obj = env.parsed as Record<string, unknown>;
    const payload = obj.data;
    if (Array.isArray(payload)) {
      if (payload.length === 0) return '';
      const lines = payload.slice(0, 3).map((item) => {
        if (typeof item === 'string') return item;
        if (!item || typeof item !== 'object') return String(item ?? '');
        const r = item as Record<string, unknown>;
        const home = typeof r.homeTeam === 'string' ? r.homeTeam : (r.homeTeam as Record<string, unknown> | undefined)?.name;
        const away = typeof r.awayTeam === 'string' ? r.awayTeam : (r.awayTeam as Record<string, unknown> | undefined)?.name;
        const comp = typeof r.competition === 'string' ? r.competition : '';
        if (home && away) {
          return `${String(home)} vs ${String(away)}${comp ? ` (${comp})` : ''}`;
        }
        const name = r.name ?? r.title ?? r.playerName ?? '';
        return name ? String(name) : '';
      }).filter(Boolean);
      return lines.join(' · ').slice(0, maxChars);
    }
    if (payload && typeof payload === 'object') {
      const p = payload as Record<string, unknown>;
      const home = typeof p.homeTeam === 'string' ? p.homeTeam : (p.homeTeam as Record<string, unknown> | undefined)?.name;
      const away = typeof p.awayTeam === 'string' ? p.awayTeam : (p.awayTeam as Record<string, unknown> | undefined)?.name;
      if (home && away) {
        const comp = typeof p.competition === 'string' ? ` (${p.competition})` : '';
        return `${String(home)} vs ${String(away)}${comp}`.slice(0, maxChars);
      }
    }
    return '';
  }
  if (Array.isArray(env.parsed)) {
    return env.parsed
      .slice(0, 3)
      .map((item) => (typeof item === 'string' ? item : ''))
      .filter(Boolean)
      .join(' · ')
      .slice(0, maxChars);
  }
  if (/^\s*[{[]/.test(trimmed)) return '';
  return trimmed.replace(/\s+/g, ' ').slice(0, maxChars);
}
