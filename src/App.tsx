import React, { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import type {
  AppErrorState,
  FootballFixture,
  MatchPrediction,
  OddsCombination,
  PitchAccent,
  PitchTheme,
  PlayerAttackerPrediction,
  PlayerCardPrediction,
  PublicDashboardPayload,
} from './types/pitch';
import { fetchPublicDashboard } from './services/apiClient';
import {
  loadPublicFirestoreDashboard,
  subscribePublicMetadataChanges,
  testFirestoreConnection,
} from './services/firebase';
import { evaluatePerformance } from './engine/performanceEvaluator';
import { parseFriendlyError } from './utils/errorHelpers';
import { ErrorNotice } from './components/ErrorDialog';
import { ThemeAccentMenu } from './components/ThemeAccentMenu';
import { MatchDetailSheet } from './components/MatchDetailSheet';
import { PlayerCardSheet } from './components/PlayerCardSheet';
import { StadiumBackdrop, type PublicTabId } from './components/StadiumBackdrop';
import {
  GoalpostOverIcon,
  MatchdayPitchIcon,
  MutualStrikeBttsIcon,
  PitchBrandCrest,
  PlayerCardIcon,
  SpecialPickIcon,
  VerifiedLedgerIcon,
} from './components/PitchIcons';
import { PublicTodayScreen } from './screens/PublicTodayScreen';
import { PublicMarketScreen } from './screens/PublicMarketScreen';
import { CardsScreen } from './screens/CardsScreen';
import { SpecialAccumulatorScreen } from './screens/SpecialAccumulatorScreen';
import { ResultsHistoryScreen } from './screens/ResultsHistoryScreen';
const HiddenAdminScreen = lazy(() => import('./screens/HiddenAdminScreen').then((module) => ({ default: module.HiddenAdminScreen })));
const ThreePitchBallLogo = lazy(() =>
  import('./components/ThreePitchBallLogo').then((module) => ({ default: module.ThreePitchBallLogo }))
);

const TABS: Array<{
  id: PublicTabId;
  label: string;
  mobileLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'today', label: 'Today', mobileLabel: 'Today', icon: MatchdayPitchIcon },
  { id: 'over25', label: 'Over 2.5', mobileLabel: 'Over 2.5', icon: GoalpostOverIcon },
  { id: 'btts', label: 'BTTS', mobileLabel: 'BTTS', icon: MutualStrikeBttsIcon },
  { id: 'cards', label: 'Cards', mobileLabel: 'Cards', icon: PlayerCardIcon },
  { id: 'special', label: 'Special', mobileLabel: 'Special', icon: SpecialPickIcon },
  { id: 'results', label: 'Results', mobileLabel: 'Results', icon: VerifiedLedgerIcon },
];

const THEME_STORAGE_KEY = 'pitchiq_theme';
const ACCENT_STORAGE_KEY = 'pitchiq_accent';
const HISTORY_CACHE_KEY = 'pitchiq_history_cache_v2';

interface CachedPublicHistory {
  predictions: MatchPrediction[];
  cardPredictions?: PlayerCardPrediction[];
  attackerPredictions?: PlayerAttackerPrediction[];
  combinations: OddsCombination[];
  fixtures: FootballFixture[];
  lastRunIso?: string | null;
}

function readCachedHistory(): CachedPublicHistory {
  try {
    const raw =
      localStorage.getItem(HISTORY_CACHE_KEY) || localStorage.getItem('pitchiq_history_cache_v1');
    if (!raw) {
      return {
        predictions: [],
        cardPredictions: [],
        attackerPredictions: [],
        combinations: [],
        fixtures: [],
      };
    }
    const parsed = JSON.parse(raw) as Partial<CachedPublicHistory>;
    return {
      predictions: Array.isArray(parsed.predictions) ? parsed.predictions : [],
      cardPredictions: Array.isArray(parsed.cardPredictions) ? parsed.cardPredictions : [],
      attackerPredictions: Array.isArray(parsed.attackerPredictions)
        ? parsed.attackerPredictions
        : [],
      combinations: Array.isArray(parsed.combinations) ? parsed.combinations : [],
      fixtures: Array.isArray(parsed.fixtures) ? parsed.fixtures : [],
      lastRunIso: typeof parsed.lastRunIso === 'string' ? parsed.lastRunIso : null,
    };
  } catch {
    return {
      predictions: [],
      cardPredictions: [],
      attackerPredictions: [],
      combinations: [],
      fixtures: [],
    };
  }
}

function savePublicHistoryCache(payload: PublicDashboardPayload) {
  try {
    const cached = readCachedHistory();
    const predMap = new Map<string, MatchPrediction>(cached.predictions.map((p) => [p.id, p]));
    for (const p of payload.predictions) {
      if (p.verificationStatus === 'VERIFIED') {
        const prev = predMap.get(p.id);
        if (!prev || p.settlementStatus !== 'PENDING' || prev.settlementStatus === 'PENDING') {
          predMap.set(p.id, p);
        }
      }
    }

    const comboMap = new Map<string, OddsCombination>(
      cached.combinations
        .filter((c) => c.combinationKind === 'SPECIAL' || c.id.startsWith('special_'))
        .map((c) => [c.id, c])
    );
    for (const c of payload.combinations) {
      if (c.combinationKind !== 'SPECIAL' && !c.id.startsWith('special_')) continue;
      const prev = comboMap.get(c.id);
      if (!prev || c.settlementStatus !== 'PENDING' || prev.settlementStatus === 'PENDING') {
        comboMap.set(c.id, c);
      }
    }

    const fixMap = new Map<string, FootballFixture>(cached.fixtures.map((f) => [f.id, f]));
    for (const f of payload.fixtures) {
      fixMap.set(f.id, f);
    }

    const predictions = Array.from(predMap.values())
      .sort((a, b) => b.kickoffIso.localeCompare(a.kickoffIso))
      .slice(0, 1200);
    const combinations = Array.from(comboMap.values())
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 150);
    const fixtures = Array.from(fixMap.values())
      .sort((a, b) => b.kickoffIso.localeCompare(a.kickoffIso))
      .slice(0, 300);

    const cardMap = new Map<string, PlayerCardPrediction>(
      (cached.cardPredictions ?? []).map((c) => [c.id, c])
    );
    for (const c of payload.cardPredictions ?? []) {
      if (c.verificationStatus === 'VERIFIED') {
        const prev = cardMap.get(c.id);
        if (!prev || c.settlementStatus !== 'PENDING' || prev.settlementStatus === 'PENDING') {
          cardMap.set(c.id, c);
        }
      }
    }

    const attackerMap = new Map<string, PlayerAttackerPrediction>(
      (cached.attackerPredictions ?? []).map((a) => [a.id, a])
    );
    for (const a of payload.attackerPredictions ?? []) {
      if (a.verificationStatus === 'VERIFIED') {
        const prev = attackerMap.get(a.id);
        if (!prev || a.settlementStatus !== 'PENDING' || prev.settlementStatus === 'PENDING') {
          attackerMap.set(a.id, a);
        }
      }
    }

    localStorage.setItem(
      HISTORY_CACHE_KEY,
      JSON.stringify({
        predictions,
        cardPredictions: Array.from(cardMap.values())
          .sort((a, b) => b.kickoffIso.localeCompare(a.kickoffIso))
          .slice(0, 300),
        attackerPredictions: Array.from(attackerMap.values())
          .sort((a, b) => b.kickoffIso.localeCompare(a.kickoffIso))
          .slice(0, 300),
        combinations,
        fixtures,
        lastRunIso: payload.metadata.lastRunIso,
      })
    );
  } catch {
    // ignore storage quota errors
  }
}

function mergeSources(
  apiData: PublicDashboardPayload | null,
  fsData: Partial<PublicDashboardPayload> | null
): PublicDashboardPayload | null {
  const cached = readCachedHistory();
  if (
    !apiData &&
    !fsData &&
    cached.predictions.length === 0 &&
    (cached.cardPredictions?.length ?? 0) === 0 &&
    (cached.attackerPredictions?.length ?? 0) === 0 &&
    cached.combinations.length === 0
  ) {
    return null;
  }

  const predMap = new Map<string, MatchPrediction>();
  const nowMs = Date.now();
  const minPendingEpoch = nowMs - 4 * 3_600_000;

  // 1. Seed settled history + recent pending picks from browser cache
  for (const p of cached.predictions) {
    if (p.verificationStatus !== 'VERIFIED') continue;
    const ko = Date.parse(p.kickoffIso);
    if (p.settlementStatus !== 'PENDING' || (Number.isFinite(ko) && ko >= minPendingEpoch)) {
      predMap.set(p.id, p);
    }
  }

  // 2. Overlay Firestore cloud ledger (shared across Preview & Published and resilient to server sleep)
  for (const p of fsData?.predictions ?? []) {
    if (p.verificationStatus !== 'VERIFIED') continue;
    const prev = predMap.get(p.id);
    if (
      !prev ||
      p.settlementStatus !== 'PENDING' ||
      prev.settlementStatus === 'PENDING' && (p.updatedAt || '') >= (prev.updatedAt || '')
    ) {
      predMap.set(p.id, p);
    }
  }

  // 3. Overlay fresh Server API records when newer or settled
  for (const p of apiData?.predictions ?? []) {
    if (p.verificationStatus !== 'VERIFIED') continue;
    const prev = predMap.get(p.id);
    if (
      !prev ||
      p.settlementStatus !== 'PENDING' ||
      (prev.settlementStatus === 'PENDING' && (p.updatedAt || '') >= (prev.updatedAt || ''))
    ) {
      predMap.set(p.id, p);
    }
  }

  const mergedPredictions = Array.from(predMap.values()).sort((a, b) =>
    b.kickoffIso.localeCompare(a.kickoffIso)
  );

  // Merge combinations: prefer active pending slips from fresher source + keep settled combos
  const apiLastRun = apiData?.metadata?.lastRunIso || '';
  const fsLastRun = fsData?.metadata?.lastRunIso || '';
  const apiCombos = apiData?.combinations ?? [];
  const fsCombos = fsData?.combinations ?? [];

  const comboMap = new Map<string, OddsCombination>();
  for (const c of cached.combinations) {
    if (c.settlementStatus !== 'PENDING') comboMap.set(c.id, c);
  }
  const fsIsNewer = Boolean(fsLastRun && (!apiLastRun || fsLastRun > apiLastRun));
  const orderedComboSources: Array<{ list: OddsCombination[]; isFresher: boolean }> = fsIsNewer
    ? [
        { list: apiCombos, isFresher: false },
        { list: fsCombos, isFresher: true },
      ]
    : [
        { list: fsCombos, isFresher: false },
        { list: apiCombos, isFresher: true },
      ];

  for (const { list, isFresher } of orderedComboSources) {
    for (const c of list) {
      const prev = comboMap.get(c.id);
      if (
        !prev ||
        c.settlementStatus !== 'PENDING' ||
        (prev.settlementStatus === 'PENDING' && isFresher)
      ) {
        comboMap.set(c.id, c);
      }
    }
  }
  const mergedCombinations = Array.from(comboMap.values()).filter(
    (c) => c.combinationKind === 'SPECIAL' || c.id.startsWith('special_')
  );

  // Merge fixtures by id
  const fixMap = new Map<string, FootballFixture>();
  for (const f of cached.fixtures) fixMap.set(f.id, f);
  for (const f of fsData?.fixtures ?? []) fixMap.set(f.id, f);
  for (const f of apiData?.fixtures ?? []) fixMap.set(f.id, f);

  const effectiveLastRun =
    fsLastRun && (!apiLastRun || fsLastRun > apiLastRun)
      ? fsLastRun
      : apiLastRun || cached.lastRunIso || null;

  const fallbackMeta = {
    lastRunIso: effectiveLastRun,
    nextScheduledRunIso:
      apiData?.metadata?.nextScheduledRunIso ||
      fsData?.metadata?.nextScheduledRunIso ||
      new Date().toISOString(),
    scheduleTimeUtc3: apiData?.metadata?.scheduleTimeUtc3 || fsData?.metadata?.scheduleTimeUtc3 || '00:00',
    coverageNote:
      apiData?.metadata?.coverageNote ||
      fsData?.metadata?.coverageNote ||
      'Covers major domestic leagues and continental tournaments with daily previews.',
    supportedLeagues: apiData?.metadata?.supportedLeagues ?? [],
    activeModelVersion:
      apiData?.metadata?.activeModelVersion || fsData?.metadata?.activeModelVersion || 'v3.3-auto',
    pipelineUpdating: Boolean(apiData?.metadata?.pipelineUpdating),
    feedNotice: apiData?.metadata?.feedNotice ?? null,
  };

  const cardMap = new Map<string, PlayerCardPrediction>();
  for (const c of cached.cardPredictions ?? []) {
    if (c.verificationStatus !== 'VERIFIED') continue;
    const ko = Date.parse(c.kickoffIso);
    if (c.settlementStatus !== 'PENDING' || (Number.isFinite(ko) && ko >= minPendingEpoch)) {
      cardMap.set(c.id, c);
    }
  }
  for (const c of fsData?.cardPredictions ?? []) {
    if (c.verificationStatus === 'VERIFIED') {
      const prev = cardMap.get(c.id);
      if (
        !prev ||
        c.settlementStatus !== 'PENDING' ||
        (prev.settlementStatus === 'PENDING' && (c.updatedAt || '') >= (prev.updatedAt || ''))
      ) {
        cardMap.set(c.id, c);
      }
    }
  }
  for (const c of apiData?.cardPredictions ?? []) {
    if (c.verificationStatus === 'VERIFIED') {
      const prev = cardMap.get(c.id);
      if (
        !prev ||
        c.settlementStatus !== 'PENDING' ||
        (prev.settlementStatus === 'PENDING' && (c.updatedAt || '') >= (prev.updatedAt || ''))
      ) {
        cardMap.set(c.id, c);
      }
    }
  }
  const mergedCardPredictions = Array.from(cardMap.values()).sort((a, b) =>
    b.kickoffIso.localeCompare(a.kickoffIso)
  );

  const attackerMap = new Map<string, PlayerAttackerPrediction>();
  for (const a of cached.attackerPredictions ?? []) {
    if (a.verificationStatus !== 'VERIFIED') continue;
    const ko = Date.parse(a.kickoffIso);
    if (a.settlementStatus !== 'PENDING' || (Number.isFinite(ko) && ko >= minPendingEpoch)) {
      attackerMap.set(a.id, a);
    }
  }
  for (const a of fsData?.attackerPredictions ?? []) {
    if (a.verificationStatus === 'VERIFIED') {
      const prev = attackerMap.get(a.id);
      if (
        !prev ||
        a.settlementStatus !== 'PENDING' ||
        (prev.settlementStatus === 'PENDING' && (a.updatedAt || '') >= (prev.updatedAt || ''))
      ) {
        attackerMap.set(a.id, a);
      }
    }
  }
  for (const a of apiData?.attackerPredictions ?? []) {
    if (a.verificationStatus === 'VERIFIED') {
      const prev = attackerMap.get(a.id);
      if (
        !prev ||
        a.settlementStatus !== 'PENDING' ||
        (prev.settlementStatus === 'PENDING' && (a.updatedAt || '') >= (prev.updatedAt || ''))
      ) {
        attackerMap.set(a.id, a);
      }
    }
  }
  const mergedAttackerPredictions = Array.from(attackerMap.values()).sort((a, b) =>
    b.kickoffIso.localeCompare(a.kickoffIso)
  );

  return {
    fixtures: Array.from(fixMap.values()),
    predictions: mergedPredictions,
    cardPredictions: mergedCardPredictions,
    attackerPredictions: mergedAttackerPredictions,
    combinations: mergedCombinations,
    performance: evaluatePerformance(
      mergedPredictions,
      mergedCombinations,
      mergedCardPredictions,
      mergedAttackerPredictions
    ),
    metadata: fallbackMeta,
  };
}

function readStoredTheme(): PitchTheme {
  try {
    const val = localStorage.getItem(THEME_STORAGE_KEY);
    if (val === 'obsidian-gold') return 'panther-black';
    if (val === 'frost-sky' || val === 'midnight' || val === 'panther-black') return val;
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
  const [activeTab, setActiveTab] = useState<PublicTabId>('today');
  const [theme, setTheme] = useState<PitchTheme>(readStoredTheme);
  const [accent, setAccent] = useState<PitchAccent>(readStoredAccent);

  const [dashboard, setDashboard] = useState<PublicDashboardPayload | null>(() =>
    mergeSources(null, null)
  );
  const [loading, setLoading] = useState(() => !dashboard);
  const [loadError, setLoadError] = useState<AppErrorState | null>(null);
  const [selectedPrediction, setSelectedPrediction] = useState<MatchPrediction | null>(null);
  const [selectedCard, setSelectedCard] = useState<PlayerCardPrediction | null>(null);
  const [selectedAttacker, setSelectedAttacker] = useState<PlayerAttackerPrediction | null>(null);
  const [isScrolled, setIsScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setIsScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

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
    document.documentElement.dataset.tabMood = isHiddenAdminRoute ? 'admin' : activeTab;
    setSelectedPrediction(null);
    setSelectedCard(null);
    setSelectedAttacker(null);
    window.scrollTo({ top: 0 });
  }, [activeTab, isHiddenAdminRoute]);

  useEffect(() => {
    const onPop = () => {
      setSelectedPrediction(null);
      setSelectedCard(null);
      setSelectedAttacker(null);
      setIsHiddenAdminRoute(isOpsGatePath());
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const refreshMergedDashboard = useCallback(async (includeFirestore = true) => {
    let apiErr: unknown = null;
    const [apiData, fsData] = await Promise.all([
      fetchPublicDashboard().catch((err) => {
        apiErr = err;
        return null;
      }),
      includeFirestore
        ? testFirestoreConnection()
            .then(() => loadPublicFirestoreDashboard())
            .catch(() => null)
        : Promise.resolve(null),
    ]);
    const merged = mergeSources(apiData, fsData);
    if (merged) {
      savePublicHistoryCache(merged);
      setDashboard(merged);
      setLoadError(null);
    } else if (apiErr || (!apiData && !fsData)) {
      setLoadError(
        parseFriendlyError(
          apiErr ?? new Error('Unable to reach the matchday feed right now.'),
          'Could not load matchday previews'
        )
      );
    }
    return merged;
  }, []);

  useEffect(() => {
    if (isHiddenAdminRoute) return;
    let cancelled = false;

    (async () => {
      try {
        const merged = await refreshMergedDashboard(true);
        if (!cancelled && merged) {
          setDashboard(merged);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    const unsubCloud = subscribePublicMetadataChanges(() => {
      if (!cancelled) {
        void refreshMergedDashboard(true);
      }
    });

    return () => {
      cancelled = true;
      unsubCloud();
    };
  }, [isHiddenAdminRoute, refreshMergedDashboard]);

  const pipelineUpdating = Boolean(dashboard?.metadata?.pipelineUpdating);
  useEffect(() => {
    if (isHiddenAdminRoute) return;
    let cancelled = false;

    const refreshPublic = async () => {
      try {
        const fresh = await fetchPublicDashboard().catch(() => null);
        if (cancelled) return;
        const allEmpty =
          !fresh ||
          (fresh.predictions.length === 0 &&
            (fresh.cardPredictions?.length ?? 0) === 0 &&
            (fresh.attackerPredictions?.length ?? 0) === 0 &&
            fresh.combinations.length === 0);
        const fsFallback = allEmpty
          ? await loadPublicFirestoreDashboard().catch(() => null)
          : null;
        const merged = mergeSources(fresh, fsFallback);
        if (merged) {
          savePublicHistoryCache(merged);
          setDashboard(merged);
          setLoadError(null);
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
  };

  if (isHiddenAdminRoute) {
    return (
      <div className="relative min-h-screen">
        <StadiumBackdrop activeTab="admin" />
        <div className="relative z-10 min-h-screen">
          <Suspense fallback={<div className="pitch-loading">Loading console…</div>}>
            <HiddenAdminScreen
              onExitPublic={() => {
                window.history.pushState({}, '', '/');
                setIsHiddenAdminRoute(false);
              }}
            />
          </Suspense>
        </div>
      </div>
    );
  }

  const selectedFixture = selectedPrediction
    ? dashboard?.fixtures.find((f) => f.id === selectedPrediction.fixtureId)
    : undefined;

  return (
    <div className="relative min-h-screen flex flex-col pb-24 sm:pb-8">
      <StadiumBackdrop activeTab={activeTab} />
      <div className="relative z-10 min-h-screen flex flex-col">
        <a href="#main-content" className="skip-link">Skip to content</a>
        {/* High-Contrast Smoked-Glass Top Editorial Bar */}
        <header
          className="pitch-glass-header sticky top-0 z-30"
          data-scrolled={isScrolled ? 'true' : 'false'}
        >
          <div className="max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 xl:px-10 h-16 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setActiveTab('today')}
              className="flex items-center gap-2 text-left cursor-pointer shrink-0 min-h-[44px]"
            >
              <Suspense fallback={<PitchBrandCrest className="w-9 h-9 shrink-0" />}>
                <ThreePitchBallLogo className="w-[62px] h-[44px]" />
              </Suspense>
              <div>
                <div className="font-display font-extrabold text-lg tracking-tight text-[var(--text-primary)] leading-none">
                  PitchIQ
                </div>
                <div className="text-[10px] font-mono-num font-semibold text-[var(--text-muted)] mt-0.5">
                  Matchday Previews
                </div>
              </div>
            </button>

            {/* Desktop Tabs */}
            <nav
              aria-label="Main navigation"
              className="hidden md:flex items-center gap-1 p-1 rounded-2xl"
              style={{ background: 'var(--surface-subtle)' }}
            >
              {TABS.map(({ id, label, icon: Icon }) => {
                const active = activeTab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setActiveTab(id)}
                    aria-current={active ? 'page' : undefined}
                    className={`inline-flex items-center gap-1.5 px-3 min-h-[40px] rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                      active ? 'shadow-xs' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                    style={
                      active
                        ? { background: 'var(--accent)', color: 'var(--accent-contrast)' }
                        : undefined
                    }
                  >
                    <Icon className="w-4 h-4 shrink-0" />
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
        <main id="main-content" tabIndex={-1} className="flex-1 max-w-[1600px] w-full mx-auto px-4 sm:px-6 lg:px-8 xl:px-10 py-6">
          {loadError && !loading && (
            <ErrorNotice
              error={loadError}
              className="mb-5"
              onRetry={() => {
                setLoading(true);
                setLoadError(null);
                void refreshMergedDashboard(true).finally(() => setLoading(false));
              }}
              onDismiss={() => setLoadError(null)}
            />
          )}
          {activeTab === 'today' && (
            <PublicTodayScreen
              data={dashboard}
              loading={loading}
              onSelectPrediction={setSelectedPrediction}
              onSelectCard={setSelectedCard}
              onNavigateTab={setActiveTab}
            />
          )}
          {activeTab === 'over25' && (
            <PublicMarketScreen
              key="over25"
              market="OVER_2_5"
              data={dashboard}
              loading={loading}
              onSelectPrediction={setSelectedPrediction}
            />
          )}
          {activeTab === 'btts' && (
            <PublicMarketScreen
              key="btts"
              market="BTTS_YES"
              data={dashboard}
              loading={loading}
              onSelectPrediction={setSelectedPrediction}
            />
          )}
          {activeTab === 'cards' && (
            <CardsScreen
              data={dashboard}
              loading={loading}
              onSelectCard={(c) => {
                setSelectedAttacker(null);
                setSelectedCard(c);
              }}
              onSelectAttacker={(a) => {
                setSelectedCard(null);
                setSelectedAttacker(a);
              }}
            />
          )}
          {activeTab === 'special' && (
            <SpecialAccumulatorScreen
              data={dashboard}
              loading={loading}
              onSelectPrediction={setSelectedPrediction}
            />
          )}
          {activeTab === 'results' && (
            <ResultsHistoryScreen
              data={dashboard}
              loading={loading}
              onSelectPrediction={setSelectedPrediction}
              onSelectCard={(c) => {
                setSelectedAttacker(null);
                setSelectedCard(c);
              }}
              onSelectAttacker={(a) => {
                setSelectedCard(null);
                setSelectedAttacker(a);
              }}
            />
          )}
        </main>

        {/* Mobile Bottom Navigation */}
        <nav
          aria-label="Mobile navigation"
          data-scrolled={isScrolled ? 'true' : 'false'}
          className="mobile-nav pitch-glass-header md:hidden fixed bottom-0 inset-x-0 z-30 flex items-stretch"
        >
          {TABS.map(({ id, mobileLabel, label, icon: Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                aria-current={active ? 'page' : undefined}
                aria-label={label}
                className={`flex-1 min-w-0 min-h-[56px] py-2 px-0.5 flex flex-col items-center justify-center gap-1 text-[10px] font-bold leading-none whitespace-nowrap cursor-pointer ${
                  active ? 'text-[var(--accent)]' : 'text-[var(--text-secondary)]'
                }`}
              >
                <Icon className="w-[18px] h-[18px] shrink-0" />
                <span className="truncate max-w-full">{mobileLabel}</span>
              </button>
            );
          })}
        </nav>

        {/* Match Preview Drawer */}
        <MatchDetailSheet
          prediction={selectedPrediction}
          fixture={selectedFixture}
          onClose={() => setSelectedPrediction(null)}
        />

        {/* Player Booking & Score/Assist Drawer */}
        <PlayerCardSheet
          card={selectedCard}
          attacker={selectedAttacker}
          onClose={() => {
            setSelectedCard(null);
            setSelectedAttacker(null);
          }}
        />
      </div>
    </div>
  );
};

export default App;
