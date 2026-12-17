import React, { useEffect, useState } from 'react';
import type {
  MatchPrediction,
  OddsCombination,
  PitchAccent,
  PitchTheme,
  PublicDashboardPayload,
} from './types/pitch';
import { fetchPublicDashboard } from './services/apiClient';
import { loadPublicFirestoreDashboard, testFirestoreConnection } from './services/firebase';
import { evaluatePerformance } from './engine/performanceEvaluator';
import { ThemeAccentMenu } from './components/ThemeAccentMenu';
import { MatchDetailSheet } from './components/MatchDetailSheet';
import {
  CouponTicketIcon,
  GoalpostOverIcon,
  MatchdayPitchIcon,
  MutualStrikeBttsIcon,
  PitchBrandCrest,
  VerifiedLedgerIcon,
} from './components/PitchIcons';
import { PublicTodayScreen } from './screens/PublicTodayScreen';
import { PublicMarketScreen } from './screens/PublicMarketScreen';
import { OddsPickerScreen } from './screens/OddsPickerScreen';
import { ResultsHistoryScreen } from './screens/ResultsHistoryScreen';
import { HiddenAdminScreen } from './screens/HiddenAdminScreen';

type PublicTab = 'today' | 'over25' | 'btts' | 'odds' | 'results';

const TABS: Array<{
  id: PublicTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'today', label: 'Today', icon: MatchdayPitchIcon },
  { id: 'over25', label: 'Over 2.5', icon: GoalpostOverIcon },
  { id: 'btts', label: 'BTTS', icon: MutualStrikeBttsIcon },
  { id: 'odds', label: 'Odds Picker', icon: CouponTicketIcon },
  { id: 'results', label: 'Results', icon: VerifiedLedgerIcon },
];

const THEME_STORAGE_KEY = 'pitchiq_theme';
const ACCENT_STORAGE_KEY = 'pitchiq_accent';
const HISTORY_CACHE_KEY = 'pitchiq_history_cache_v1';

interface CachedPublicHistory {
  predictions: MatchPrediction[];
  combinations: OddsCombination[];
}

function readCachedHistory(): CachedPublicHistory {
  try {
    const raw = localStorage.getItem(HISTORY_CACHE_KEY);
    if (!raw) return { predictions: [], combinations: [] };
    const parsed = JSON.parse(raw) as Partial<CachedPublicHistory>;
    return {
      predictions: Array.isArray(parsed.predictions) ? parsed.predictions : [],
      combinations: Array.isArray(parsed.combinations) ? parsed.combinations : [],
    };
  } catch {
    return { predictions: [], combinations: [] };
  }
}

function savePublicHistoryCache(payload: PublicDashboardPayload) {
  try {
    const cached = readCachedHistory();
    const predMap = new Map<string, MatchPrediction>(cached.predictions.map((p) => [p.id, p]));
    for (const p of payload.predictions) {
      if (p.verificationStatus === 'VERIFIED') {
        predMap.set(p.id, p);
      }
    }
    const comboMap = new Map<string, OddsCombination>(cached.combinations.map((c) => [c.id, c]));
    for (const c of payload.combinations) {
      if (c.settlementStatus !== 'PENDING') {
        comboMap.set(c.id, c);
      }
    }
    const predictions = Array.from(predMap.values())
      .sort((a, b) => b.kickoffIso.localeCompare(a.kickoffIso))
      .slice(0, 500);
    const combinations = Array.from(comboMap.values())
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 150);
    localStorage.setItem(HISTORY_CACHE_KEY, JSON.stringify({ predictions, combinations }));
  } catch {
    // ignore storage quota errors
  }
}

function mergeWithCachedHistory(apiData: PublicDashboardPayload): PublicDashboardPayload {
  const cached = readCachedHistory();
  const predMap = new Map<string, MatchPrediction>();
  for (const p of cached.predictions) {
    if (p.verificationStatus === 'VERIFIED' && p.settlementStatus !== 'PENDING') {
      predMap.set(p.id, p);
    }
  }
  for (const p of apiData.predictions) {
    predMap.set(p.id, p);
  }
  const mergedPredictions = Array.from(predMap.values()).sort((a, b) =>
    b.kickoffIso.localeCompare(a.kickoffIso)
  );

  const comboMap = new Map<string, OddsCombination>();
  for (const c of cached.combinations) {
    if (c.settlementStatus !== 'PENDING') {
      comboMap.set(c.id, c);
    }
  }
  for (const c of apiData.combinations) {
    comboMap.set(c.id, c);
  }
  const mergedCombinations = Array.from(comboMap.values());

  return {
    ...apiData,
    predictions: mergedPredictions,
    combinations: mergedCombinations,
    performance: evaluatePerformance(mergedPredictions, mergedCombinations),
  };
}

function readStoredTheme(): PitchTheme {
  try {
    const val = localStorage.getItem(THEME_STORAGE_KEY);
    if (val === 'frost-sky' || val === 'midnight' || val === 'obsidian-gold') return val;
  } catch {
    // ignore
  }
  return 'frost-sky';
}

function readStoredAccent(): PitchAccent {
  try {
    const val = localStorage.getItem(ACCENT_STORAGE_KEY);
    if (val === 'blue' || val === 'violet' || val === 'rose' || val === 'amber' || val === 'teal') {
      return val;
    }
  } catch {
    // ignore
  }
  return 'blue';
}

const isOpsGatePath = () =>
  typeof window !== 'undefined' && window.location.pathname.replace(/\/+$/, '') === '/ops-gate';

export const App: React.FC = () => {
  const [isHiddenAdminRoute, setIsHiddenAdminRoute] = useState(isOpsGatePath);
  const [activeTab, setActiveTab] = useState<PublicTab>('today');
  const [theme, setTheme] = useState<PitchTheme>(readStoredTheme);
  const [accent, setAccent] = useState<PitchAccent>(readStoredAccent);

  const [dashboard, setDashboard] = useState<PublicDashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedPrediction, setSelectedPrediction] = useState<MatchPrediction | null>(null);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.dataset.accent = accent;
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
      localStorage.setItem(ACCENT_STORAGE_KEY, accent);
    } catch {
      // ignore storage quota errors
    }
  }, [theme, accent]);

  useEffect(() => {
    const onPop = () => {
      setIsHiddenAdminRoute(isOpsGatePath());
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  useEffect(() => {
    if (isHiddenAdminRoute) return;
    let cancelled = false;

    (async () => {
      setLoading(true);
      try {
        const [apiData, fsData] = await Promise.all([
          fetchPublicDashboard().catch(() => null),
          testFirestoreConnection().then(() => loadPublicFirestoreDashboard()).catch(() => null),
        ]);

        if (cancelled) return;
        if (apiData) {
          let basePayload = apiData;
          if (fsData && apiData.predictions.length === 0 && (fsData.predictions?.length ?? 0) > 0) {
            basePayload = {
              ...apiData,
              fixtures: fsData.fixtures ?? apiData.fixtures,
              predictions: fsData.predictions ?? apiData.predictions,
              combinations: fsData.combinations ?? apiData.combinations,
            };
          }
          const merged = mergeWithCachedHistory(basePayload);
          savePublicHistoryCache(merged);
          setDashboard(merged);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isHiddenAdminRoute]);

  const pipelineUpdating = Boolean(dashboard?.metadata?.pipelineUpdating);
  useEffect(() => {
    if (isHiddenAdminRoute) return;
    let cancelled = false;

    const refreshPublic = async () => {
      try {
        const fresh = await fetchPublicDashboard();
        if (!cancelled && fresh) {
          const merged = mergeWithCachedHistory(fresh);
          savePublicHistoryCache(merged);
          setDashboard(merged);
        }
      } catch {
        // ignore transient poll error
      }
    };

    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void refreshPublic();
      }
    };
    document.addEventListener('visibilitychange', onVisible);

    const intervalMs = pipelineUpdating ? 3500 : 30_000;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void refreshPublic();
      }
    }, intervalMs);

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisible);
      window.clearInterval(timer);
    };
  }, [isHiddenAdminRoute, pipelineUpdating]);

  const handleChangeTheme = (nextTheme: PitchTheme) => {
    setTheme(nextTheme);
    if (nextTheme === 'obsidian-gold' && accent === 'blue') {
      setAccent('amber');
    } else if (nextTheme === 'frost-sky' && accent === 'amber') {
      setAccent('blue');
    }
  };

  if (isHiddenAdminRoute) {
    return (
      <HiddenAdminScreen
        onExitPublic={() => {
          window.history.pushState({}, '', '/');
          setIsHiddenAdminRoute(false);
        }}
      />
    );
  }

  const selectedFixture = selectedPrediction
    ? dashboard?.fixtures.find((f) => f.id === selectedPrediction.fixtureId)
    : undefined;

  return (
    <div className="min-h-screen flex flex-col pb-24 sm:pb-8">
      {/* Top Editorial Bar */}
      <header
        className="sticky top-0 z-30 border-b border-[var(--border-subtle)] backdrop-blur-xl"
        style={{ background: 'var(--bg-header)' }}
      >
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => setActiveTab('today')}
            className="flex items-center gap-2.5 text-left cursor-pointer shrink-0 min-h-[44px]"
          >
            <PitchBrandCrest className="w-9 h-9 shrink-0 drop-shadow-xs" />
            <div>
              <div className="font-display font-extrabold text-lg tracking-tight text-[var(--text-primary)] leading-none">
                PitchIQ
              </div>
              <div className="text-[10px] font-mono-num font-semibold text-[var(--text-muted)] mt-0.5">
                Matchday Goal Intelligence
              </div>
            </div>
          </button>

          {/* Desktop Tabs */}
          <nav
            className="hidden md:flex items-center gap-1 p-1 rounded-2xl border border-[var(--border-subtle)]"
            style={{ background: 'var(--surface-subtle)' }}
          >
            {TABS.map(({ id, label, icon: Icon }) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setActiveTab(id)}
                  className={`inline-flex items-center gap-1.5 px-3.5 min-h-[40px] rounded-xl text-xs font-bold transition-all cursor-pointer ${
                    active ? 'shadow-xs' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                  style={
                    active
                      ? { background: 'var(--accent)', color: 'var(--accent-contrast)' }
                      : undefined
                  }
                >
                  <Icon className="w-4 h-4" />
                  <span>{label}</span>
                </button>
              );
            })}
          </nav>

          <ThemeAccentMenu
            theme={theme}
            accent={accent}
            onChangeTheme={handleChangeTheme}
            onChangeAccent={setAccent}
          />
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-6">
        {activeTab === 'today' && (
          <PublicTodayScreen
            data={dashboard}
            loading={loading}
            onSelectPrediction={setSelectedPrediction}
            onNavigateTab={setActiveTab}
          />
        )}
        {activeTab === 'over25' && (
          <PublicMarketScreen
            market="OVER_2_5"
            data={dashboard}
            loading={loading}
            onSelectPrediction={setSelectedPrediction}
          />
        )}
        {activeTab === 'btts' && (
          <PublicMarketScreen
            market="BTTS_YES"
            data={dashboard}
            loading={loading}
            onSelectPrediction={setSelectedPrediction}
          />
        )}
        {activeTab === 'odds' && <OddsPickerScreen data={dashboard} loading={loading} />}
        {activeTab === 'results' && (
          <ResultsHistoryScreen
            data={dashboard}
            loading={loading}
            onSelectPrediction={setSelectedPrediction}
          />
        )}
      </main>

      {/* Clean Analytical Disclaimer Footer (Zero Admin Links, Zero Tier/Timezone Clutter) */}
      <footer className="max-w-6xl w-full mx-auto px-4 sm:px-6 pt-4 pb-6 border-t border-[var(--border-subtle)] text-center sm:text-left flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
        <p className="font-medium text-[var(--text-secondary)]">
          Statistical goal projections based on historical match data and market pricing.
        </p>
        <p className="font-mono-num">Intended strictly for analytical reference</p>
      </footer>

      {/* Mobile Bottom Navigation */}
      <nav
        className="md:hidden fixed bottom-0 inset-x-0 z-30 border-t border-[var(--border-subtle)] backdrop-blur-xl grid grid-cols-5"
        style={{ background: 'var(--bg-header)' }}
      >
        {TABS.map(({ id, label, icon: Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              className={`min-h-[52px] py-2 flex flex-col items-center justify-center gap-1 text-[10px] font-bold cursor-pointer ${
                active ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{label}</span>
            </button>
          );
        })}
      </nav>

      {/* Match Dossier Drawer */}
      <MatchDetailSheet
        prediction={selectedPrediction}
        fixture={selectedFixture}
        onClose={() => setSelectedPrediction(null)}
      />
    </div>
  );
};

export default App;
