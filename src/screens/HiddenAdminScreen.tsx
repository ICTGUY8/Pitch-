import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Bot,
  CheckCircle2,
  Cpu,
  Database,
  KeyRound,
  Lock,
  LogOut,
  Play,
  Plus,
  RefreshCw,
  Search,
  Shield,
  Sliders,
} from 'lucide-react';
import type { AdminDashboardPayload, ProviderType } from '../types/pitch';
import {
  addAdminProviderApi,
  autoSpreadAgentsApi,
  checkAdminSession,
  discoverModelsForProviderApi,
  fetchAdminState,
  loginAdmin,
  logoutAdmin,
  saveProviderConfigApi,
  toggleModelInPoolApi,
  triggerAdminRunNowApi,
  triggerAdminSettleNowApi,
  updateAgentAssignmentApi,
  updatePipelineSettingsApi,
} from '../services/apiClient';
import { formatUtc3DateTime } from '../utils/formatting';

const AI_PROVIDER_TYPES: Array<{ value: ProviderType; label: string; defaultEndpoint: string }> = [
  { value: 'OPENAI', label: 'OpenAI-compatible', defaultEndpoint: 'https://api.openai.com/v1' },
  { value: 'OPENROUTER', label: 'OpenRouter', defaultEndpoint: 'https://openrouter.ai/api/v1' },
  { value: 'ANTHROPIC', label: 'Anthropic Key (OpenAI-Compatible Custom)', defaultEndpoint: '' },
  { value: 'GEMINI', label: 'Google Gemini', defaultEndpoint: 'https://generativelanguage.googleapis.com' },
  { value: 'GROQ', label: 'Groq', defaultEndpoint: 'https://api.groq.com/openai/v1' },
  { value: 'OLLAMA', label: 'Ollama (Local/Remote)', defaultEndpoint: 'http://127.0.0.1:11434/api' },
  { value: 'CUSTOM_OPENAI', label: 'Custom Endpoint', defaultEndpoint: '' },
];

export const HiddenAdminScreen: React.FC<{ onExitPublic: () => void }> = ({ onExitPublic }) => {
  const [checkingSession, setCheckingSession] = useState(true);
  const [authenticated, setAuthenticated] = useState(false);
  const [passphrase, setPassphrase] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);

  const [adminData, setAdminData] = useState<AdminDashboardPayload | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [baseUrlAlertId, setBaseUrlAlertId] = useState<string | null>(null);

  // Key inputs kept strictly in ephemeral component state and posted directly to server
  const [keyDrafts, setKeyDrafts] = useState<Record<string, string>>({});
  const [endpointDrafts, setEndpointDrafts] = useState<Record<string, string>>({});

  // Add Provider Form
  const [showAddProvider, setShowAddProvider] = useState(false);
  const [newProvType, setNewProvType] = useState<ProviderType>('CUSTOM_OPENAI');
  const [newProvName, setNewProvName] = useState('');
  const [newProvEndpoint, setNewProvEndpoint] = useState('');
  const [newProvKey, setNewProvKey] = useState('');

  // Threshold local drafts
  const [over25Th, setOver25Th] = useState(0.62);
  const [bttsTh, setBttsTh] = useState(0.6);

  const syncFromPayload = (payload: AdminDashboardPayload) => {
    setAdminData(payload);
    setOver25Th(payload.settings.over25Threshold);
    setBttsTh(payload.settings.bttsThreshold);
  };

  useEffect(() => {
    (async () => {
      const ok = await checkAdminSession();
      setAuthenticated(ok);
      if (ok) {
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
        setAuthError(res.error || 'Invalid owner passphrase.');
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
        ['GEMINI', 'OPENROUTER', 'GROQ', 'ANTHROPIC', 'OPENAI', 'OLLAMA', 'CUSTOM_OPENAI', 'NVIDIA'].includes(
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
                Protected by server-side passphrase verification
              </p>
            </div>
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-semibold text-[var(--text-secondary)]">
              Server Passphrase
            </label>
            <input
              type="password"
              value={passphrase}
              onChange={(e) => setPassphrase(e.target.value)}
              placeholder="Enter owner passphrase"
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
              className="px-4 py-2.5 rounded-xl border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              Return to Public Site
            </button>
            <button
              type="submit"
              disabled={busyAction === 'login'}
              className="px-5 py-2.5 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-60"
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
              All API keys are encrypted/stored strictly on the server · Zero browser key exposure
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
                const s = res.runSummary;
                setBanner(
                  s
                    ? `Pipeline completed: ${s.fetchedFixtures} fetched, ${s.shortlistedCount} shortlisted, ${s.verifiedCount} verified, ${s.combinationsBuilt} slips built.`
                    : 'Pipeline run finished.'
                );
              } catch (err: unknown) {
                setBanner(err instanceof Error ? err.message : 'Run failed');
              } finally {
                setBusyAction(null);
              }
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-60"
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
                setBanner(
                  `Settlement pass finished (${res.settlementResult?.settledCount ?? 0} updated).`
                );
              } finally {
                setBusyAction(null);
              }
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent-border)] cursor-pointer"
            style={{ background: 'var(--surface-subtle)' }}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${busyAction === 'settle' ? 'animate-spin' : ''}`} />
            Settle Results
          </button>

          <button
            type="button"
            onClick={onExitPublic}
            className="px-3.5 py-2 rounded-xl border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            Public Site
          </button>

          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-rose-500/35 bg-rose-500/10 text-xs font-semibold text-rose-500 cursor-pointer"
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

      {/* Automation Schedule & Daily Free-Tier Quota Meters */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Automation & Thresholds */}
        <section className="lg:col-span-5 pitch-glass-card rounded-3xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-display font-bold text-[var(--text-primary)]">
              <Sliders className="w-4 h-4 text-[var(--accent)]" />
              Automation &amp; Shortlist Gate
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
              <span>00:00 UTC+3 Active</span>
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
                  ? formatUtc3DateTime(adminData.settings.lastRunIso)
                  : 'Never run yet'}
              </div>
            </div>
            <div
              className="rounded-2xl p-3 border border-[var(--border-subtle)]"
              style={{ background: 'var(--surface-subtle)' }}
            >
              <div className="text-[var(--text-muted)]">Next Daily Run</div>
              <div className="font-mono-num font-bold text-[var(--accent)] mt-1">
                {adminData?.settings.nextScheduledRunIso
                  ? formatUtc3DateTime(adminData.settings.nextScheduledRunIso)
                  : '00:00 UTC+3'}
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
                min={0.5}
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
                min={0.5}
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
                setBanner('Thresholds saved.');
              }}
              className="w-full py-2 rounded-xl border border-[var(--accent-border)] text-xs font-bold text-[var(--accent)] cursor-pointer"
              style={{ background: 'var(--accent-soft)' }}
            >
              Save Thresholds
            </button>
          </div>
        </section>

        {/* Daily Quota Meters */}
        <section className="lg:col-span-7 pitch-glass-card rounded-3xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-display font-bold text-[var(--text-primary)]">
              <Activity className="w-4 h-4 text-[var(--accent)]" />
              Free-Tier Quota Meters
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

      {/* Data Source & Tavily Search Keys */}
      <section className="pitch-glass-card rounded-3xl p-5 space-y-4">
        <div className="flex items-center gap-2 text-sm font-display font-bold text-[var(--text-primary)]">
          <Database className="w-4 h-4 text-[var(--accent)]" />
          Football Data, Odds &amp; Tavily Research Keys (Server-Only)
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {dataProviders.map((prov) => (
            <div
              key={prov.id}
              className="rounded-2xl p-4 border border-[var(--border-subtle)] space-y-2.5"
              style={{ background: 'var(--surface-subtle)' }}
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-bold text-[var(--text-primary)]">{prov.name}</div>
                  <div className="text-[11px] font-mono-num text-[var(--text-muted)] truncate">
                    {prov.endpoint}
                  </div>
                </div>
                <span
                  className="px-2 py-0.5 rounded-md text-[10px] font-mono-num font-bold border"
                  style={{
                    background: prov.hasKey ? 'var(--accent-soft)' : 'rgba(225, 29, 72, 0.1)',
                    borderColor: prov.hasKey ? 'var(--accent-border)' : 'rgba(225, 29, 72, 0.3)',
                    color: prov.hasKey ? 'var(--accent)' : '#e11d48',
                  }}
                >
                  {prov.hasKey ? `KEY: ${prov.maskedKeyHint}` : 'NO KEY'}
                </span>
              </div>

              <div className="flex gap-2">
                <input
                  type="password"
                  value={keyDrafts[prov.id] ?? ''}
                  onChange={(e) => setKeyDrafts((d) => ({ ...d, [prov.id]: e.target.value }))}
                  placeholder={`Paste ${prov.name} server key`}
                  className="flex-1 px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] text-xs text-[var(--text-primary)]"
                  style={{ background: 'var(--card-bg)' }}
                />
                <button
                  type="button"
                  onClick={async () => {
                    const val = (keyDrafts[prov.id] ?? '').trim();
                    if (!val) return;
                    const res = await saveProviderConfigApi(prov.id, { apiKey: val });
                    syncFromPayload(res);
                    setKeyDrafts((d) => ({ ...d, [prov.id]: '' }));
                    setBanner(`Saved ${prov.name} key strictly on server.`);
                  }}
                  className="px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer"
                  style={{ background: 'var(--accent)', color: 'var(--accent-contrast)' }}
                >
                  Save Key
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* AI Provider Manager + Model Discovery (Pick 3+ models per provider) */}
      <section className="pitch-glass-card rounded-3xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-sm font-display font-bold text-[var(--text-primary)]">
              <Cpu className="w-4 h-4 text-[var(--accent)]" />
              AI Provider Manager &amp; Model Discovery
            </div>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Add OpenAI-compatible, OpenRouter, Anthropic, Gemini, Groq, Ollama or custom endpoints,
              discover models, and pick 3+ models per provider for critic rotation.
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
              placeholder="Base URL (e.g. https://api.anthropic.com/v1 or custom)"
              className="px-3 py-2 rounded-xl border border-[var(--border-subtle)] text-xs text-[var(--text-primary)]"
              style={{ background: 'var(--card-bg)' }}
            />

            <div className="flex gap-2">
              <input
                type="password"
                value={newProvKey}
                onChange={(e) => setNewProvKey(e.target.value)}
                placeholder="API Key (server)"
                className="flex-1 px-3 py-2 rounded-xl border border-[var(--border-subtle)] text-xs text-[var(--text-primary)]"
                style={{ background: 'var(--card-bg)' }}
              />
              <button
                type="button"
                onClick={async () => {
                  if (!newProvName.trim()) return;
                  if (!newProvEndpoint.trim()) {
                    setBanner('Please enter the OpenAI-compatible Base URL before adding this provider.');
                    return;
                  }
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
                ['ANTHROPIC', 'CUSTOM_OPENAI', 'OPENAI', 'OLLAMA'].includes(prov.providerType));
            return (
              <div
                key={prov.id}
                className="rounded-2xl p-4 border border-[var(--border-subtle)] space-y-3"
                style={{ background: 'var(--surface-subtle)' }}
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold text-[var(--text-primary)]">{prov.name}</span>
                      <span className="text-[10px] font-mono-num px-2 py-0.5 rounded border border-[var(--border-subtle)] text-[var(--text-muted)]">
                        {prov.providerType}
                      </span>
                      <span
                        className="text-[10px] font-mono-num px-2 py-0.5 rounded font-bold"
                        style={{
                          background:
                            selectedCount >= 3 ? 'var(--accent-soft)' : 'rgba(245, 158, 11, 0.14)',
                          color: selectedCount >= 3 ? 'var(--accent)' : '#d97706',
                        }}
                      >
                        {selectedCount} selected (3+ recommended)
                      </span>
                    </div>
                    <div className="text-[11px] font-mono-num text-[var(--text-muted)] mt-0.5">
                      {prov.endpoint || 'Base URL not set yet'} · Key: {prov.maskedKeyHint}
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={busyAction === `disc_${prov.id}`}
                    onClick={async () => {
                      if (!currentEndpoint && prov.providerType !== 'GEMINI') {
                        setBaseUrlAlertId(prov.id);
                        setBanner(
                          `Base URL needed for ${prov.name}: enter your OpenAI-compatible Base URL below and click Save.`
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
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl border border-[var(--accent-border)] text-xs font-bold text-[var(--accent)] cursor-pointer"
                    style={{ background: 'var(--accent-soft)' }}
                  >
                    <Search className="w-3.5 h-3.5" />
                    {busyAction === `disc_${prov.id}` ? 'Discovering...' : 'Discover Models'}
                  </button>
                </div>

                {needsUrlPrompt && (
                  <div className="rounded-xl px-3 py-2 border border-amber-500/35 bg-amber-500/10 text-xs text-amber-700 dark:text-amber-300 font-medium">
                    Base URL required for {prov.name}: enter your OpenAI-compatible Base URL (for
                    example <span className="font-mono-num">https://api.anthropic.com/v1</span> or
                    your custom endpoint) and click Save.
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
                    placeholder="Base URL (OpenAI-compatible endpoint)"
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
                      placeholder="New API key (leave empty to keep existing)"
                      className="w-full px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] text-xs text-[var(--text-primary)]"
                      style={{ background: 'var(--card-bg)' }}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      const nextUrl = (endpointDrafts[prov.id] ?? prov.endpoint).trim();
                      const res = await saveProviderConfigApi(prov.id, {
                        apiKey: (keyDrafts[prov.id] ?? '').trim() || undefined,
                        endpoint: nextUrl,
                      });
                      syncFromPayload(res);
                      setKeyDrafts((d) => ({ ...d, [prov.id]: '' }));
                      if (nextUrl) setBaseUrlAlertId(null);
                      setBanner(`Updated ${prov.name} Base URL & server credentials.`);
                    }}
                    className="sm:col-span-2 px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer"
                    style={{ background: 'var(--accent)', color: 'var(--accent-contrast)' }}
                  >
                    Save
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
              <Bot className="w-4 h-4 text-[var(--accent)]" />
              12-Agent Model &amp; Fallback Assignment
            </div>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Spread models from your selected pool across the researcher, specialists, 10 critic
              angles, and judges.
            </p>
          </div>

          <button
            type="button"
            onClick={async () => {
              const res = await autoSpreadAgentsApi();
              syncFromPayload(res);
              setBanner('Distributed selected pool models and fallbacks across all 12 agents.');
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
                <th className="py-2 pr-3 font-semibold">Agent</th>
                <th className="py-2 pr-3 font-semibold">Role</th>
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
