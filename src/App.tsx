import React, { useEffect, useState } from 'react';
import { Activity, CalendarDays, Flame, Layers, Repeat } from 'lucide-react';
import type {
  MatchPrediction,
  PitchAccent,
  PitchTheme,
  PublicDashboardPayload,
} from './types/pitch';
import { fetchPublicDashboard } from './services/apiClient';
import { loadPublicFirestoreDashboard, testFirestoreConnection } from './services/firebase';
import { ThemeAccentMenu } from './components/ThemeAccentMenu';
import { MatchDetailSheet } from './components/MatchDetailSheet';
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
  { id: 'today', label: 'Today', icon: CalendarDays },
  { id: 'over25', label: 'Over 2.5', icon: Flame },
  { id: 'btts', label: 'BTTS', icon: Repeat },
  { id: 'odds', label: 'Odds Picker', icon: Layers },
  { id: 'results', label: 'Results', icon: Activity },
];

const THEME_STORAGE_KEY = 'pitchiq_theme';
const ACCENT_STORAGE_KEY = 'pitchiq_accent';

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

  // Apply CSS variables & localStorage theme/accent immediately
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

  // Listen to browser history navigation
  useEffect(() => {
    const onPop = () => {
      setIsHiddenAdminRoute(isOpsGatePath());
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // Load public predictions (Server API + Live Firestore read-only sync)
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
          if (fsData && apiData.predictions.length === 0 && (fsData.predictions?.length ?? 0) > 0) {
            setDashboard({
              ...apiData,
              fixtures: fsData.fixtures ?? apiData.fixtures,
              predictions: fsData.predictions ?? apiData.predictions,
              combinations: fsData.combinations ?? apiData.combinations,
            });
          } else {
            setDashboard(apiData);
          }
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isHiddenAdminRoute]);

  // Auto-poll while server pipeline is screening fixtures in the background
  const pipelineUpdating = Boolean(dashboard?.metadata?.pipelineUpdating);
  useEffect(() => {
    if (isHiddenAdminRoute || !pipelineUpdating) return;
    let cancelled = false;
    const timer = window.setInterval(async () => {
      try {
        const fresh = await fetchPublicDashboard();
        if (!cancelled && fresh) {
          setDashboard(fresh);
        }
      } catch {
        // ignore transient poll error
      }
    }, 3500);

    return () => {
      cancelled = true;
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
    <div className="min-h-screen flex flex-col pb-20 sm:pb-8">
      {/* Top Navigation Bar */}
      <header
        className="sticky top-0 z-30 border-b border-[var(--border-subtle)] backdrop-blur-xl"
        style={{ background: 'var(--bg-header)' }}
      >
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => setActiveTab('today')}
            className="flex items-center gap-2.5 text-left cursor-pointer shrink-0"
          >
            <div
              className="h-9 w-9 rounded-xl flex items-center justify-center font-display font-extrabold text-sm shadow-sm"
              style={{ background: 'var(--accent)', color: 'var(--accent-contrast)' }}
            >
              PQ
            </div>
            <div>
              <div className="font-display font-extrabold text-lg tracking-tight text-[var(--text-primary)] leading-none">
                PitchIQ
              </div>
              <div className="text-[10px] font-mono-num font-semibold text-[var(--text-muted)] mt-0.5">
                Over 2.5 · BTTS · UTC+3
              </div>
            </div>
          </button>

          {/* Desktop Tabs */}
          <nav className="hidden md:flex items-center gap-1 p-1 rounded-2xl border border-[var(--border-subtle)]" style={{ background: 'var(--surface-subtle)' }}>
            {TABS.map(({ id, label, icon: Icon }) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setActiveTab(id)}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                    active ? 'shadow-xs' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                  style={
                    active
                      ? { background: 'var(--accent)', color: 'var(--accent-contrast)' }
                      : undefined
                  }
                >
                  <Icon className="w-3.5 h-3.5" />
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

      {/* Public Responsible Notice Footer (Zero Admin Links) */}
      <footer className="max-w-6xl w-full mx-auto px-4 sm:px-6 pt-4 pb-6 border-t border-[var(--border-subtle)] text-center sm:text-left flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
        <p className="font-medium text-[var(--text-secondary)]">
          Predictions are probabilities, not guarantees.
        </p>
        <p className="font-mono-num">
          Free public football intelligence · Coverage limited to supported leagues · UTC+3
        </p>
      </footer>

      {/* Phone-First Bottom Tab Navigation */}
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
              className={`py-2.5 flex flex-col items-center justify-center gap-1 text-[10px] font-bold cursor-pointer ${
                active ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{label}</span>
            </button>
          );
        })}
      </nav>

      {/* Match Detail Bottom Sheet / Drawer */}
      <MatchDetailSheet
        prediction={selectedPrediction}
        fixture={selectedFixture}
        onClose={() => setSelectedPrediction(null)}
      />
    </div>
  );
};

export default App;
