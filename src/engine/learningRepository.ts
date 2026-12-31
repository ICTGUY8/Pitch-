import type {
  DataCompletenessAuditReport,
  EvolutionMarketKey,
  FootballFixture,
  LearningRepositoryState,
  LearningRepositorySummary,
  MarketCompletenessAudit,
  MarketCompletenessStatus,
  MatchPrediction,
  NormalizedHistoricalMatch,
  PlayerAttackerPrediction,
  PlayerCardPrediction,
  PreMatchEvidenceSnapshot,
  PreMatchPlayerFeatureSnapshot,
  SettledOutcomeRecord,
} from '../types/pitch';

const FORBIDDEN_PREMATCH_OUTCOME_KEYS = new Set([
  'homeGoals',
  'awayGoals',
  'fullTimeResult',
  'halfTimeHomeGoals',
  'halfTimeAwayGoals',
  'halfTimeResult',
  'actualHomeGoals',
  'actualAwayGoals',
  'actualShotsOnTarget',
  'settledCardType',
  'settledOutcomeType',
  'settlementStatus',
  'postMatchEvents',
]);

export function createEmptyLearningRepository(
  activeChampionVersion = 'v3.4-calibrated',
  nowIso = new Date().toISOString()
): LearningRepositoryState {
  return {
    version: 1,
    updatedAt: nowIso,
    historicalMatches: [],
    completenessAudit: null,
    evidenceSnapshots: [],
    noBetDecisions: [],
    settledOutcomes: [],
    forensicReports: [],
    hypotheses: [],
    trainingDatasets: [],
    modelVersions: [
      {
        versionId: activeChampionVersion,
        market: 'GLOBAL',
        role: 'CHAMPION',
        metrics: {
          brierScore: null,
          logLoss: null,
          calibrationError: null,
          hitRate: null,
          sampleSize: 0,
        },
        promotedAtIso: nowIso,
        createdAt: nowIso,
      },
    ],
  };
}

export function normalizeDateKey(isoOrDate: string | null | undefined): string {
  const s = (isoOrDate || '').trim();
  if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const parsed = Date.parse(s);
  if (!Number.isFinite(parsed)) return '';
  return new Date(parsed).toISOString().slice(0, 10);
}

/**
 * Deterministic lightweight integrity hash (runtime-agnostic) for immutable pre-match snapshots.
 */
export function computeSnapshotHash(payload: unknown): string {
  const json = JSON.stringify(payload);
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < json.length; i++) {
    const ch = json.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + ((i + 1) & 255);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `snap_${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

/**
 * Chronological leakage firewall:
 * Returns ONLY historical matches played strictly BEFORE the target cutoff date/time
 * so a match can never read its own stats or future full-season aggregates.
 */
export function filterObservableHistoricalMatchesBefore(
  matches: NormalizedHistoricalMatch[],
  targetCutoffIso: string,
  excludeTeams?: { homeTeam?: string; awayTeam?: string; dateIso?: string }
): NormalizedHistoricalMatch[] {
  const cutoffDate = normalizeDateKey(targetCutoffIso);
  const cutoffMs = Date.parse(targetCutoffIso);
  const homeLower = excludeTeams?.homeTeam?.trim().toLowerCase() ?? '';
  const awayLower = excludeTeams?.awayTeam?.trim().toLowerCase() ?? '';
  const selfDate = normalizeDateKey(excludeTeams?.dateIso) || cutoffDate;

  return matches.filter((m) => {
    const matchDate = normalizeDateKey(m.dateIso || m.date);
    if (!matchDate) return false;
    if (
      homeLower &&
      awayLower &&
      selfDate &&
      matchDate === selfDate &&
      m.homeTeam.trim().toLowerCase() === homeLower &&
      m.awayTeam.trim().toLowerCase() === awayLower
    ) {
      return false;
    }
    if (cutoffDate) {
      // Because football-data CSV dates carry date precision only (no kickoff clock),
      // require strictly earlier calendar date unless an exact completed observedAtIso < cutoffMs proves finish.
      if (matchDate < cutoffDate) return true;
      if (matchDate > cutoffDate) return false;
      if (Number.isFinite(cutoffMs)) {
        const obsMs = Date.parse(m.observedAtIso);
        // Only treat same-day historical rows as observable if explicitly settled & observed before cutoff
        return m.provenance === 'live-settled' && Number.isFinite(obsMs) && obsMs < cutoffMs;
      }
      return false;
    }
    return false;
  });
}

/**
 * Filters prior predictions so chronological backtests or rolling features only see predictions
 * settled strictly before targetCutoffIso.
 */
export function filterObservablePredictionsBefore<
  T extends { fixtureId: string; kickoffIso: string; updatedAt?: string; settlementStatus?: string }
>(predictions: T[], targetCutoffIso: string, excludeFixtureId?: string): T[] {
  const cutoffMs = Date.parse(targetCutoffIso);
  if (!Number.isFinite(cutoffMs)) return [];
  return predictions.filter((p) => {
    if (excludeFixtureId && p.fixtureId === excludeFixtureId) return false;
    const koMs = Date.parse(p.kickoffIso);
    if (!Number.isFinite(koMs) || koMs >= cutoffMs) return false;
    // Match typically concludes ~120 min after kickoff; require either explicit earlier updatedAt (settled) or kickoff+135m < cutoff
    const settledBeforeCutoff =
      p.settlementStatus && p.settlementStatus !== 'PENDING' && p.updatedAt
        ? Date.parse(p.updatedAt) <= cutoffMs
        : koMs + 135 * 60_000 <= cutoffMs;
    return settledBeforeCutoff;
  });
}

/**
 * Strips any post-match outcome/label keys from pre-match feature payloads and checks observation timestamp <= cutoff.
 */
export function sanitizePreMatchFeatureInput<T extends Record<string, unknown>>(
  features: T,
  cutoffIso: string
): { sanitized: Record<string, unknown>; strippedKeys: string[]; temporalViolation: boolean } {
  const strippedKeys: string[] = [];
  const clean: Record<string, unknown> = {};

  for (const [k, v] of Object.entries(features)) {
    if (FORBIDDEN_PREMATCH_OUTCOME_KEYS.has(k)) {
      strippedKeys.push(k);
      continue;
    }
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      const nested = sanitizePreMatchFeatureInput(v as Record<string, unknown>, cutoffIso);
      strippedKeys.push(...nested.strippedKeys.map((sk) => `${k}.${sk}`));
      clean[k] = nested.sanitized;
    } else {
      clean[k] = v;
    }
  }

  const obs = typeof features.observedAtIso === 'string' ? Date.parse(features.observedAtIso) : NaN;
  const cut = Date.parse(cutoffIso);
  const temporalViolation = Number.isFinite(obs) && Number.isFinite(cut) && obs > cut;
  return { sanitized: clean, strippedKeys, temporalViolation };
}

/**
 * Validates that pre-match feature objects carry zero target-match post-kickoff leakage.
 */
export function assertNoTargetLeakage(
  featurePayload: Record<string, unknown>,
  targetFixtureId: string,
  cutoffIso: string
): { valid: boolean; issues: string[] } {
  const issues: string[] = [];
  const check = sanitizePreMatchFeatureInput(featurePayload, cutoffIso);
  if (check.strippedKeys.length > 0) {
    issues.push(`Forbidden post-match keys detected: ${check.strippedKeys.join(', ')}`);
  }
  if (check.temporalViolation) {
    issues.push(`Feature observedAtIso exceeds cutoff ${cutoffIso} for fixture ${targetFixtureId}`);
  }
  return { valid: issues.length === 0, issues };
}

export interface ObservableTeamRollingFeatures {
  teamName: string;
  cutoffIso: string;
  matchesSampled: number;
  avgGoalsScored: number | null;
  avgGoalsConceded: number | null;
  avgShots: number | null;
  avgShotsOnTarget: number | null;
  avgCorners: number | null;
  avgFouls: number | null;
  avgYellows: number | null;
}

/**
 * Computes pre-match team rolling averages strictly from matches completed BEFORE targetCutoffIso.
 */
export function getObservableTeamRollingFeaturesBefore(
  historicalMatches: NormalizedHistoricalMatch[],
  teamName: string,
  targetCutoffIso: string,
  lookbackWindow = 10,
  excludeMatch?: { homeTeam?: string; awayTeam?: string; dateIso?: string }
): ObservableTeamRollingFeatures {
  const normTarget = teamName.trim().toLowerCase();
  const observable = filterObservableHistoricalMatchesBefore(
    historicalMatches,
    targetCutoffIso,
    excludeMatch
  )
    .filter(
      (m) =>
        m.homeTeam.trim().toLowerCase() === normTarget ||
        m.awayTeam.trim().toLowerCase() === normTarget
    )
    .sort((a, b) => b.dateIso.localeCompare(a.dateIso))
    .slice(0, lookbackWindow);

  if (observable.length === 0) {
    return {
      teamName,
      cutoffIso: targetCutoffIso,
      matchesSampled: 0,
      avgGoalsScored: null,
      avgGoalsConceded: null,
      avgShots: null,
      avgShotsOnTarget: null,
      avgCorners: null,
      avgFouls: null,
      avgYellows: null,
    };
  }

  let gf = 0;
  let ga = 0;
  let sh = 0;
  let shN = 0;
  let sot = 0;
  let sotN = 0;
  let cor = 0;
  let corN = 0;
  let fl = 0;
  let flN = 0;
  let yw = 0;
  let ywN = 0;

  for (const m of observable) {
    const isHome = m.homeTeam.trim().toLowerCase() === normTarget;
    gf += isHome ? m.homeGoals : m.awayGoals;
    ga += isHome ? m.awayGoals : m.homeGoals;
    const mSh = isHome ? m.homeShots : m.awayShots;
    if (typeof mSh === 'number') {
      sh += mSh;
      shN++;
    }
    const mSot = isHome ? m.homeShotsOnTarget : m.awayShotsOnTarget;
    if (typeof mSot === 'number') {
      sot += mSot;
      sotN++;
    }
    const mCor = isHome ? m.homeCorners : m.awayCorners;
    if (typeof mCor === 'number') {
      cor += mCor;
      corN++;
    }
    const mFl = isHome ? m.homeFouls : m.awayFouls;
    if (typeof mFl === 'number') {
      fl += mFl;
      flN++;
    }
    const mYw = isHome ? m.homeYellows : m.awayYellows;
    if (typeof mYw === 'number') {
      yw += mYw;
      ywN++;
    }
  }

  const n = observable.length;
  const r2 = (v: number) => Math.round(v * 100) / 100;
  return {
    teamName,
    cutoffIso: targetCutoffIso,
    matchesSampled: n,
    avgGoalsScored: r2(gf / n),
    avgGoalsConceded: r2(ga / n),
    avgShots: shN > 0 ? r2(sh / shN) : null,
    avgShotsOnTarget: sotN > 0 ? r2(sot / sotN) : null,
    avgCorners: corN > 0 ? r2(cor / corN) : null,
    avgFouls: flN > 0 ? r2(fl / flN) : null,
    avgYellows: ywN > 0 ? r2(yw / ywN) : null,
  };
}

export function mergeNormalizedHistoricalMatches(
  existing: NormalizedHistoricalMatch[],
  incoming: NormalizedHistoricalMatch[],
  maxRecords = 12_000
): NormalizedHistoricalMatch[] {
  const byId = new Map<string, NormalizedHistoricalMatch>();
  for (const row of existing) {
    byId.set(row.id, row);
  }
  for (const row of incoming) {
    const prev = byId.get(row.id);
    // Prefer richer football-data.co.uk rows over openfootball when both exist for same ID
    if (!prev || (prev.provenance === 'openfootball' && row.provenance === 'football-data.co.uk')) {
      byId.set(row.id, row);
    } else if (prev.provenance === row.provenance) {
      byId.set(row.id, { ...prev, ...row });
    }
  }
  return Array.from(byId.values())
    .sort((a, b) => b.dateIso.localeCompare(a.dateIso))
    .slice(0, maxRecords);
}

export interface BuildEvidenceSnapshotInput {
  fixture: FootballFixture;
  observedAtIso?: string;
  homeFormation?: string | null;
  awayFormation?: string | null;
  refereeName?: string | null;
  historicalSampleBeforeKickoff?: number;
  playerFeatures?: PreMatchPlayerFeatureSnapshot[];
  provenance?: string[];
}

export function buildPreMatchEvidenceSnapshot(
  input: BuildEvidenceSnapshotInput
): PreMatchEvidenceSnapshot {
  const { fixture } = input;
  const nowIso = new Date().toISOString();
  const cutoffIso = fixture.kickoffIso || nowIso;
  const rawObs = input.observedAtIso || fixture.retrievedAtIso || nowIso;
  const obsMs = Date.parse(rawObs);
  const cutoffMs = Date.parse(cutoffIso);
  // Clamp observedAtIso so snapshot metadata accurately records pre-kickoff boundary
  const observedAtIso =
    Number.isFinite(obsMs) && Number.isFinite(cutoffMs) && obsMs > cutoffMs ? cutoffIso : rawObs;

  const teamFeatures: PreMatchEvidenceSnapshot['teamFeatures'] = {
    homeAvgGoalsScored: fixture.homeAvgGoalsScored,
    homeAvgGoalsConceded: fixture.homeAvgGoalsConceded,
    awayAvgGoalsScored: fixture.awayAvgGoalsScored,
    awayAvgGoalsConceded: fixture.awayAvgGoalsConceded,
    leagueAvgGoals: fixture.leagueAvgGoals,
    homeXg: fixture.homeXg ?? null,
    awayXg: fixture.awayXg ?? null,
    homeForm: fixture.homeForm || 'N/A',
    awayForm: fixture.awayForm || 'N/A',
    sampleSizeMatches: fixture.sampleSizeMatches,
    statsBasis: fixture.statsBasis ?? 'NONE',
    homeFormation: input.homeFormation ?? null,
    awayFormation: input.awayFormation ?? null,
    refereeName: input.refereeName ?? null,
    historicalSampleBeforeKickoff: input.historicalSampleBeforeKickoff ?? 0,
  };

  const marketPrices: PreMatchEvidenceSnapshot['marketPrices'] = {
    homeWinOdds: fixture.homeWinOdds ?? null,
    drawOdds: fixture.drawOdds ?? null,
    awayWinOdds: fixture.awayWinOdds ?? null,
    over25Odds: fixture.over25Odds ?? null,
    under25Odds: fixture.under25Odds ?? null,
    bttsYesOdds: fixture.bttsYesOdds ?? null,
    bttsNoOdds: fixture.bttsNoOdds ?? null,
    oddsSource: fixture.oddsSource ?? null,
    oddsAgeMinutes: fixture.oddsAgeMinutes,
  };

  const playerFeatures = (input.playerFeatures ?? []).map((pf) => ({
    ...pf,
    observedAtIso:
      Number.isFinite(Date.parse(pf.observedAtIso)) &&
      Number.isFinite(cutoffMs) &&
      Date.parse(pf.observedAtIso) > cutoffMs
        ? cutoffIso
        : pf.observedAtIso,
  }));

  let completeness = 0;
  if (fixture.sampleSizeMatches >= 4) completeness += 0.25;
  else if (fixture.sampleSizeMatches >= 2) completeness += 0.15;
  if (fixture.over25Odds || fixture.bttsYesOdds) completeness += 0.2;
  if (fixture.homeWinOdds && fixture.drawOdds && fixture.awayWinOdds) completeness += 0.2;
  if (fixture.homeXg !== null && fixture.homeXg !== undefined) completeness += 0.15;
  if (input.homeFormation && input.awayFormation) completeness += 0.1;
  if (playerFeatures.length > 0) completeness += 0.1;

  const corePayload = {
    fixtureId: fixture.id,
    cutoffIso,
    teamFeatures,
    marketPrices,
    playerFeatures,
  };

  return {
    id: `ev_${fixture.id}`,
    fixtureId: fixture.id,
    competition: fixture.competition,
    homeTeam: fixture.homeTeam,
    awayTeam: fixture.awayTeam,
    kickoffIso: fixture.kickoffIso,
    cutoffIso,
    observedAtIso,
    snapshotHash: computeSnapshotHash(corePayload),
    immutable: true,
    provenance: Array.from(new Set(input.provenance ?? [fixture.source].filter(Boolean))),
    teamFeatures,
    marketPrices,
    playerFeatures,
    completenessScore: Math.min(1, Math.round(completeness * 100) / 100),
    createdAt: nowIso,
  };
}

/**
 * Inserts an immutable PreMatchEvidenceSnapshot ONLY if one does not already exist for the fixture
 * and only prior to kickoff. Never overwrites existing frozen pre-match evidence.
 */
export function upsertImmutableEvidenceSnapshot(
  repo: LearningRepositoryState,
  snapshot: PreMatchEvidenceSnapshot,
  nowIso = new Date().toISOString(),
  maxSnapshots = 2500
): { repo: LearningRepositoryState; stored: boolean; reason: string } {
  const existing = repo.evidenceSnapshots.find((s) => s.fixtureId === snapshot.fixtureId);
  if (existing) {
    return {
      repo,
      stored: false,
      reason: 'IMMUTABLE_SNAPSHOT_ALREADY_FROZEN',
    };
  }
  const nowMs = Date.parse(nowIso);
  const cutoffMs = Date.parse(snapshot.cutoffIso);
  if (Number.isFinite(nowMs) && Number.isFinite(cutoffMs) && nowMs > cutoffMs) {
    return {
      repo,
      stored: false,
      reason: 'KICKOFF_CUTOFF_PASSED',
    };
  }

  const nextSnapshots = [snapshot, ...repo.evidenceSnapshots].slice(0, maxSnapshots);
  return {
    repo: {
      ...repo,
      updatedAt: nowIso,
      evidenceSnapshots: nextSnapshots,
    },
    stored: true,
    reason: 'STORED',
  };
}

export function verifySnapshotIntegrity(snapshot: PreMatchEvidenceSnapshot): boolean {
  const expected = computeSnapshotHash({
    fixtureId: snapshot.fixtureId,
    cutoffIso: snapshot.cutoffIso,
    teamFeatures: snapshot.teamFeatures,
    marketPrices: snapshot.marketPrices,
    playerFeatures: snapshot.playerFeatures,
  });
  return expected === snapshot.snapshotHash && snapshot.immutable === true;
}

export function upsertSettledOutcomeRecord(
  repo: LearningRepositoryState,
  record: SettledOutcomeRecord,
  maxRecords = 5000
): LearningRepositoryState {
  const idx = repo.settledOutcomes.findIndex((r) => r.id === record.id);
  const next = [...repo.settledOutcomes];
  if (idx >= 0) {
    next[idx] = record;
  } else {
    next.unshift(record);
  }
  return {
    ...repo,
    updatedAt: new Date().toISOString(),
    settledOutcomes: next.slice(0, maxRecords),
  };
}

export function computeDataCompletenessAudit(params: {
  historicalMatches: NormalizedHistoricalMatch[];
  fixtures: FootballFixture[];
  predictions: MatchPrediction[];
  cardPredictions: PlayerCardPrediction[];
  attackerPredictions: PlayerAttackerPrediction[];
  evidenceSnapshots: PreMatchEvidenceSnapshot[];
  nowIso?: string;
}): DataCompletenessAuditReport {
  const {
    historicalMatches,
    fixtures,
    predictions,
    cardPredictions,
    attackerPredictions,
    evidenceSnapshots,
  } = params;
  const generatedAtIso = params.nowIso || new Date().toISOString();
  const hTotal = historicalMatches.length;

  const dates = historicalMatches.map((m) => m.dateIso).filter(Boolean).sort();
  const withFullTimeResult = historicalMatches.filter(
    (m) => m.fullTimeResult === 'H' || m.fullTimeResult === 'D' || m.fullTimeResult === 'A'
  ).length;
  const withHalfTimeResult = historicalMatches.filter((m) => m.halfTimeResult !== null).length;
  const withShots = historicalMatches.filter(
    (m) => m.homeShots !== null && m.awayShots !== null
  ).length;
  const withShotsOnTarget = historicalMatches.filter(
    (m) => m.homeShotsOnTarget !== null && m.awayShotsOnTarget !== null
  ).length;
  const withCorners = historicalMatches.filter(
    (m) => m.homeCorners !== null && m.awayCorners !== null
  ).length;
  const withFouls = historicalMatches.filter(
    (m) => m.homeFouls !== null && m.awayFouls !== null
  ).length;
  const withYellows = historicalMatches.filter(
    (m) => m.homeYellows !== null && m.awayYellows !== null
  ).length;
  const withReferee = historicalMatches.filter((m) => Boolean(m.referee)).length;
  const withPreMatch1x2Odds = historicalMatches.filter(
    (m) => m.preMatchHomeOdds !== null && m.preMatchDrawOdds !== null && m.preMatchAwayOdds !== null
  ).length;
  const withClosing1x2Odds = historicalMatches.filter(
    (m) => m.closingHomeOdds !== null && m.closingDrawOdds !== null && m.closingAwayOdds !== null
  ).length;
  const withOver25Odds = historicalMatches.filter((m) => m.oddsOver25 !== null).length;

  const fxWithXg = fixtures.filter((f) => f.homeXg != null && f.awayXg != null).length;
  const fxWith1x2 = fixtures.filter(
    (f) => f.homeWinOdds != null && f.drawOdds != null && f.awayWinOdds != null
  ).length;
  const fxWithO25 = fixtures.filter((f) => f.over25Odds != null).length;
  const fxWithBtts = fixtures.filter((f) => f.bttsYesOdds != null).length;

  const cardsWithEvidence = cardPredictions.filter(
    (c) => Boolean(c.refereeName) || c.foulsAvg != null || c.yellowCardsSeason != null
  ).length;
  const attackersWithSot = attackerPredictions.filter((a) => a.shotsOnTargetAvg != null).length;

  const snapWithPlayerXgOrMin = evidenceSnapshots.filter((s) =>
    s.playerFeatures.some((p) => p.xgPer90 != null || p.expectedMinutes != null)
  ).length;
  const snapWithPlayerXa = evidenceSnapshots.filter((s) =>
    s.playerFeatures.some((p) => p.xaPer90 != null)
  ).length;

  const makeAudit = (
    market: EvolutionMarketKey,
    label: string,
    status: MarketCompletenessStatus,
    historicalRowsUsable: number,
    liveRecordsTotal: number,
    liveRecordsWithKeyEvidence: number,
    missingCapabilities: string[],
    notes: string
  ): MarketCompletenessAudit => ({
    market,
    label,
    status,
    historicalRowsTotal: hTotal,
    historicalRowsUsable,
    liveRecordsTotal,
    liveRecordsWithKeyEvidence,
    missingCapabilities,
    notes,
  });

  const o25Preds = predictions.filter((p) => p.market === 'OVER_2_5');
  const bttsPreds = predictions.filter((p) => p.market === 'BTTS_YES');

  const markets: MarketCompletenessAudit[] = [
    makeAudit(
      'OVER_2_5',
      'Over 2.5 Goals',
      hTotal >= 500 && withOver25Odds >= 200 ? 'READY' : hTotal > 0 ? 'PARTIAL' : 'BLOCKED_PENDING_FORWARD_COLLECTION',
      withOver25Odds,
      o25Preds.length,
      o25Preds.filter((p) => Boolean(p.hasLiveBookmakerOdds)).length,
      fxWithXg === 0 ? ['Live fixture xG mostly absent prior to kickoff'] : [],
      'Two-season archive has full-time goals plus O2.5/U2.5 odds across 10 domestic leagues; no cup/UEFA historical odds.'
    ),
    makeAudit(
      'BTTS_YES',
      'Both Teams to Score (BTTS)',
      hTotal >= 500 ? 'READY' : hTotal > 0 ? 'PARTIAL' : 'BLOCKED_PENDING_FORWARD_COLLECTION',
      withFullTimeResult,
      bttsPreds.length,
      bttsPreds.filter((p) => Boolean(p.hasLiveBookmakerOdds)).length,
      ['Historical football-data CSVs omit BTTS Yes/No closing odds'],
      'Outcome ground truth exists for all archive matches; probability calibration uses Poisson/Dixon-Coles while ROI requires forward BTTS odds snapshots.'
    ),
    makeAudit(
      'HOME_WIN',
      'Home Win (1)',
      withClosing1x2Odds >= 500 || withPreMatch1x2Odds >= 500
        ? 'READY'
        : hTotal > 0
          ? 'PARTIAL'
          : 'BLOCKED_PENDING_FORWARD_COLLECTION',
      Math.max(withClosing1x2Odds, withPreMatch1x2Odds),
      fxWith1x2,
      fxWith1x2,
      fxWith1x2 === 0 ? ['Live 1X2 odds still warming up in fixture snapshots'] : [],
      '1X2 outcome labels (FTR), HT scores, and pre-match/closing 1X2 odds are parsed from the two-season archive.'
    ),
    makeAudit(
      'DRAW',
      'Draw (X)',
      withClosing1x2Odds >= 500 || withPreMatch1x2Odds >= 500
        ? 'READY'
        : hTotal > 0
          ? 'PARTIAL'
          : 'BLOCKED_PENDING_FORWARD_COLLECTION',
      Math.max(withClosing1x2Odds, withPreMatch1x2Odds),
      fxWith1x2,
      fxWith1x2,
      fxWith1x2 === 0 ? ['Live 1X2 odds still warming up in fixture snapshots'] : [],
      'Uses Dixon-Coles low-score rho calibration per league rather than global rho constant.'
    ),
    makeAudit(
      'AWAY_WIN',
      'Away Win (2)',
      withClosing1x2Odds >= 500 || withPreMatch1x2Odds >= 500
        ? 'READY'
        : hTotal > 0
          ? 'PARTIAL'
          : 'BLOCKED_PENDING_FORWARD_COLLECTION',
      Math.max(withClosing1x2Odds, withPreMatch1x2Odds),
      fxWith1x2,
      fxWith1x2,
      fxWith1x2 === 0 ? ['Live 1X2 odds still warming up in fixture snapshots'] : [],
      'Supported by full-time results and 1X2 archive odds across domestic leagues.'
    ),
    makeAudit(
      'SHOTS_ON_TARGET_2_PLUS',
      'Player 2+ Shots on Target',
      attackersWithSot >= 30 ? 'READY' : 'PARTIAL',
      withShotsOnTarget,
      attackerPredictions.length,
      attackersWithSot,
      [
        'Zero historical player-level SoT rows in 2-season CSVs (team HST/AST only)',
        'Historical player pre-match shotsOnTargetAvg missing on early records',
      ],
      'Forward snapshot collection accumulates pre-match player SoT/shot volume from FotMob SSR.'
    ),
    makeAudit(
      'PLAYER_YELLOW_CARD',
      'Validated Player Yellow Cards',
      cardsWithEvidence >= 30 ? 'READY' : 'PARTIAL',
      Math.min(withYellows, withReferee),
      cardPredictions.length,
      cardsWithEvidence,
      [
        'Zero historical player-level card rows in 2-season CSVs (team cards + referee priors only)',
        '9-league + exact tactical role filter strictly enforced',
      ],
      'Team disciplinary + 60 referee priors available historically; player fouls/tackles/role rely on forward snapshots.'
    ),
    makeAudit(
      'ANYTIME_GOALSCORER',
      'Anytime Goalscorer',
      snapWithPlayerXgOrMin >= 50 ? 'PARTIAL' : 'BLOCKED_PENDING_FORWARD_COLLECTION',
      0,
      snapWithPlayerXgOrMin,
      snapWithPlayerXgOrMin,
      [
        'Zero historical player goalscorer rows in 2-season CSVs',
        'No pre-match bookmaker player anytime-goalscorer odds feed yet',
        'Requires verified starter certainty, expected minutes, and player xG/90 per match',
      ],
      'Blocked by default under No-Bet gate unless live FotMob SSR supplies verified starter, minutes, and xG evidence.'
    ),
    makeAudit(
      'POTENTIAL_GOALSCORER',
      'Potential Goalscorer',
      snapWithPlayerXgOrMin >= 50 ? 'PARTIAL' : 'BLOCKED_PENDING_FORWARD_COLLECTION',
      0,
      snapWithPlayerXgOrMin,
      snapWithPlayerXgOrMin,
      ['Zero historical player goalscorer rows', 'Requires explicit threshold definition & verified player xG/shots'],
      'Evaluated strictly via forward player snapshots and explicit threshold rules.'
    ),
    makeAudit(
      'FIRST_GOALSCORER',
      'First Goalscorer',
      snapWithPlayerXgOrMin >= 50 ? 'PARTIAL' : 'BLOCKED_PENDING_FORWARD_COLLECTION',
      0,
      snapWithPlayerXgOrMin,
      snapWithPlayerXgOrMin,
      ['Zero historical first-goal timing rows', 'Requires confirmed starting XI + reliable early-goal share'],
      'Gated strictly behind confirmed starter lineup + live team goal expectation.'
    ),
    makeAudit(
      'TWO_PLUS_GOALS',
      'Player 2+ Goals',
      snapWithPlayerXgOrMin >= 50 ? 'PARTIAL' : 'BLOCKED_PENDING_FORWARD_COLLECTION',
      0,
      snapWithPlayerXgOrMin,
      snapWithPlayerXgOrMin,
      ['Zero historical player brace rows', 'Requires high individual xG/90, penalty share, and expected minutes >= 75'],
      'Blocked pending forward player shot/xG accumulation.'
    ),
    makeAudit(
      'PLAYER_ASSIST',
      'Player Assist',
      snapWithPlayerXa >= 50 ? 'PARTIAL' : 'BLOCKED_PENDING_FORWARD_COLLECTION',
      0,
      snapWithPlayerXa,
      snapWithPlayerXa,
      [
        'Zero historical player assist / xA rows in 2-season CSVs',
        'Requires verified player xA, key passes / big chances created, and starter minutes',
      ],
      'Blocked until forward pre-match creative metrics (xA / starter role) populate snapshots.'
    ),
    makeAudit(
      'POTENTIAL_ASSIST',
      'Potential Assist',
      snapWithPlayerXa >= 50 ? 'PARTIAL' : 'BLOCKED_PENDING_FORWARD_COLLECTION',
      0,
      snapWithPlayerXa,
      snapWithPlayerXa,
      ['Zero historical player xA rows', 'Requires explicit settlement definition and verified creative metrics'],
      'Blocked pending forward chance-creation evidence.'
    ),
  ];

  return {
    generatedAtIso,
    historicalMatchesTotal: hTotal,
    historicalLeagues: Array.from(new Set(historicalMatches.map((m) => m.leagueCode))).sort(),
    historicalSeasons: Array.from(new Set(historicalMatches.map((m) => m.season))).sort(),
    historicalEarliestDateIso: dates[0] ?? null,
    historicalLatestDateIso: dates[dates.length - 1] ?? null,
    historicalFieldCoverage: {
      withFullTimeResult,
      withHalfTimeResult,
      withShots,
      withShotsOnTarget,
      withCorners,
      withFouls,
      withYellows,
      withReferee,
      withPreMatch1x2Odds,
      withClosing1x2Odds,
      withOver25Odds,
      withPlayerLevelStats: 0,
    },
    liveFieldCoverage: {
      fixturesTotal: fixtures.length,
      fixturesWithXg: fxWithXg,
      fixturesWith1x2Odds: fxWith1x2,
      fixturesWithOver25Odds: fxWithO25,
      fixturesWithBttsOdds: fxWithBtts,
      predictionsTotal: predictions.length,
      cardsTotal: cardPredictions.length,
      cardsWithFoulsOrReferee: cardsWithEvidence,
      attackersTotal: attackerPredictions.length,
      attackersWithPreMatchSotAvg: attackersWithSot,
      immutableSnapshotsTotal: evidenceSnapshots.length,
    },
    markets,
  };
}

export function summarizeLearningRepository(
  repo: LearningRepositoryState,
  activeChampionVersion = 'v3.4-calibrated'
): LearningRepositorySummary {
  const champion = repo.modelVersions.find((m) => m.role === 'CHAMPION' && m.market === 'GLOBAL');
  return {
    version: repo.version,
    updatedAt: repo.updatedAt,
    historicalMatchesCount: repo.historicalMatches.length,
    evidenceSnapshotsCount: repo.evidenceSnapshots.length,
    candidateEvaluationsCount: repo.noBetDecisions.length,
    noBetDecisionsCount: repo.noBetDecisions.filter((d) => d.status === 'REJECTED').length,
    settledOutcomesCount: repo.settledOutcomes.length,
    forensicReportsCount: repo.forensicReports.length,
    hypothesesCount: repo.hypotheses.length,
    trainingDatasetsCount: repo.trainingDatasets.length,
    modelVersionsCount: repo.modelVersions.length,
    activeChampionVersion: champion?.versionId || activeChampionVersion,
  };
}
