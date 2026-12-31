import { initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  getAuth,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  initializeFirestore,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  startAfter,
  where,
  writeBatch,
  type DocumentData,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import type {
  EncryptedVaultEnvelope,
  FootballFixture,
  MatchPrediction,
  ModelLocksSnapshot,
  OddsCombination,
  PlayerAttackerPrediction,
  PlayerCardPrediction,
  PostMortemState,
  PublicDashboardPayload,
} from '../types/pitch';
import { sanitizePublicCopy } from '../utils/formatting';
import { SUPPORTED_FREE_COMPETITIONS } from '../data/publicCompetitions';
import { filterFirestorePublicPredictions } from '../engine/persistenceHelpers';
import {
  buildRecordSyncFingerprint,
  compactPostMortemLessonsBalanced,
  selectDeltaRecordsForCloudSync,
  type SyncEntityKind,
} from '../engine/persistenceHelpers';

export const OWNER_EMAIL = 'ictguy2406@gmail.com';

function loadFirebaseConfig() {
  const envConfig = {
    apiKey: import.meta.env.VITE_FIREBASE_API_KEY || '',
    authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || '',
    projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || '',
    storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || '',
    messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '',
    appId: import.meta.env.VITE_FIREBASE_APP_ID || '',
    firestoreDatabaseId: import.meta.env.VITE_FIREBASE_DATABASE_ID || '(default)',
  };

  if (envConfig.apiKey && envConfig.projectId) {
    return envConfig;
  }

  try {
    const modules = import.meta.glob('../../firebase-applet-config.json', { eager: true }) as Record<
      string,
      { default?: Record<string, string> } & Record<string, string>
    >;
    const first = Object.values(modules)[0];
    const jsonCfg = first?.default ?? first;
    if (jsonCfg && jsonCfg.projectId) {
      return {
        apiKey: jsonCfg.apiKey || '',
        authDomain: jsonCfg.authDomain || '',
        projectId: jsonCfg.projectId || '',
        storageBucket: jsonCfg.storageBucket || '',
        messagingSenderId: jsonCfg.messagingSenderId || '',
        appId: jsonCfg.appId || '',
        firestoreDatabaseId: jsonCfg.firestoreDatabaseId || '(default)',
      };
    }
  } catch {
    // fallback if config file is omitted
  }

  return envConfig;
}

const firebaseConfig = loadFirebaseConfig();
const app = firebaseConfig.apiKey && firebaseConfig.projectId ? initializeApp(firebaseConfig) : null;
export const db = app
  ? initializeFirestore(
      app,
      { experimentalForceLongPolling: true },
      firebaseConfig.firestoreDatabaseId || '(default)'
    )
  : null;
export const auth = app ? getAuth(app) : null;

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const cur = auth?.currentUser;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path,
    authInfo: {
      userId: cur?.uid,
      email: cur?.email,
      emailVerified: cur?.emailVerified,
      isAnonymous: cur?.isAnonymous,
      tenantId: cur?.tenantId,
      providerInfo:
        cur?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function isVerifiedOwnerUser(user: User | null | undefined): user is User {
  return Boolean(
    user &&
      user.emailVerified &&
      user.email &&
      user.email.toLowerCase() === OWNER_EMAIL.toLowerCase()
  );
}

export function subscribeOwnerAuth(callback: (user: User | null) => void): () => void {
  if (!auth) {
    callback(null);
    return () => {};
  }
  return onAuthStateChanged(auth, (user) => {
    callback(isVerifiedOwnerUser(user) ? user : null);
  });
}

export async function signInOwnerWithGoogle(): Promise<User> {
  if (!auth) {
    throw new Error('Firebase Auth is not initialized in this environment.');
  }
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({
    prompt: 'select_account',
    login_hint: OWNER_EMAIL,
  });
  const cred = await signInWithPopup(auth, provider);
  const signedEmail = cred.user.email || 'unknown account';
  if (!isVerifiedOwnerUser(cred.user)) {
    await signOut(auth).catch(() => {});
    throw new Error(
      `Signed in as ${signedEmail}. Only the verified owner account (${OWNER_EMAIL}) can sync the cloud ledger.`
    );
  }
  return cred.user;
}

export async function signOutOwner(): Promise<void> {
  if (!auth) return;
  await signOut(auth);
}

let startupConnectionPromise: Promise<boolean> | null = null;

export async function testFirestoreConnection(): Promise<boolean> {
  if (!db) return false;
  if (startupConnectionPromise) return startupConnectionPromise;
  startupConnectionPromise = (async () => {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        await getDocFromServer(doc(db, 'test', 'connection'));
        return true;
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error || '');
        const isTransient = msg.includes('unavailable') || msg.includes('the client is offline');
        if (attempt === 0 && isTransient) {
          await new Promise((r) => setTimeout(r, 800));
          continue;
        }
        if (isTransient) {
          console.warn('Firestore appears offline or unreachable.');
        }
        startupConnectionPromise = null;
        return false;
      }
    }
    startupConnectionPromise = null;
    return false;
  })();
  return startupConnectionPromise;
}

function clampStr(val: unknown, maxLen: number, fallback = ''): string {
  const s = typeof val === 'string' ? val : fallback;
  return s.length <= maxLen ? s : s.slice(0, maxLen);
}

function safeDocId(rawId: string): string {
  const cleaned = rawId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  return cleaned || `doc_${Date.now()}`;
}

const SYNC_MANIFEST_KEY = `pitchiq_cloud_sync_manifest_v1_${firebaseConfig.projectId || 'default'}_${firebaseConfig.firestoreDatabaseId || 'default'}`;
const knownCloudFingerprints: Record<string, string> = {};

function readCloudSyncManifest(): Record<string, string> {
  const combined: Record<string, string> = { ...knownCloudFingerprints };
  try {
    const raw = localStorage.getItem(SYNC_MANIFEST_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, string>;
      if (parsed && typeof parsed === 'object') {
        Object.assign(combined, parsed);
      }
    }
  } catch {
    // ignore storage read errors
  }
  return combined;
}

function writeCloudSyncManifest(nextEntries: Record<string, string>): void {
  Object.assign(knownCloudFingerprints, nextEntries);
  try {
    const current = readCloudSyncManifest();
    const merged = { ...current, ...nextEntries };
    const entries = Object.entries(merged);
    const trimmed = entries.length > 8000 ? Object.fromEntries(entries.slice(-8000)) : merged;
    localStorage.setItem(SYNC_MANIFEST_KEY, JSON.stringify(trimmed));
  } catch {
    // ignore storage quota errors
  }
}

function recordCloudSnapshotFingerprints(
  kind: SyncEntityKind,
  items: Array<{ id: string } & Record<string, unknown>>
): void {
  for (const item of items) {
    if (!item?.id) continue;
    knownCloudFingerprints[`${kind}:${item.id}`] = buildRecordSyncFingerprint(kind, item);
  }
}

export interface CloudSyncSummary {
  syncedAtIso: string;
  predictionsSynced: number;
  predictionsTotal?: number;
  cardPredictionsSynced: number;
  attackerPredictionsSynced: number;
  combinationsSynced: number;
  fixturesSynced: number;
  skippedUnchanged?: number;
}

function collectVerifiedSyncSets(payload: PublicDashboardPayload) {
  // Keep Firestore public_predictions writes strictly compliant with firestore.rules (OVER_2_5 / BTTS_YES);
  // Stage 2 1X2 predictions are served through the backend API & server state without altering security rules.
  const verifiedPreds = filterFirestorePublicPredictions(payload.predictions);

  const verifiedCards = (payload.cardPredictions ?? [])
    .filter(
      (c) =>
        c.verificationStatus === 'VERIFIED' &&
        c.lineupStatus !== 'SUPERSEDED' &&
        Boolean(c.playerName) &&
        Boolean(c.fixtureId)
    )
    .sort((a, b) => b.kickoffIso.localeCompare(a.kickoffIso));

  const verifiedAttackers = (payload.attackerPredictions ?? [])
    .filter(
      (a) =>
        a.verificationStatus === 'VERIFIED' &&
        a.lineupStatus !== 'SUPERSEDED' &&
        Boolean(a.playerName) &&
        Boolean(a.fixtureId)
    )
    .sort((a, b) => b.kickoffIso.localeCompare(a.kickoffIso));

  const fixtureIdsNeeded = new Set([
    ...verifiedPreds.map((p) => p.fixtureId),
    ...verifiedCards.map((c) => c.fixtureId),
    ...verifiedAttackers.map((a) => a.fixtureId),
  ]);
  const fixturesToSync = payload.fixtures.filter(
    (f) => fixtureIdsNeeded.has(f.id) || f.matchStatus === 'FINISHED'
  );
  const combosToSync = payload.combinations.filter(
    (c) =>
      (c.combinationKind === 'SPECIAL' || c.id.startsWith('special_')) &&
      Array.isArray(c.selections) &&
      c.selections.length > 0
  );

  return { verifiedPreds, verifiedCards, verifiedAttackers, fixturesToSync, combosToSync };
}

export function countUnsyncedCloudRecords(payload: PublicDashboardPayload): {
  totalUnsynced: number;
  predictionsUnsynced: number;
  cardsUnsynced: number;
  attackersUnsynced: number;
  fixturesUnsynced: number;
  combinationsUnsynced: number;
} {
  const manifest = readCloudSyncManifest();
  const { verifiedPreds, verifiedCards, verifiedAttackers, fixturesToSync, combosToSync } =
    collectVerifiedSyncSets(payload);
  const pDelta = selectDeltaRecordsForCloudSync('pred', verifiedPreds, manifest, false);
  const cDelta = selectDeltaRecordsForCloudSync('card', verifiedCards, manifest, false);
  const aDelta = selectDeltaRecordsForCloudSync('att', verifiedAttackers, manifest, false);
  const fDelta = selectDeltaRecordsForCloudSync('fx', fixturesToSync, manifest, false);
  const kDelta = selectDeltaRecordsForCloudSync('combo', combosToSync, manifest, false);
  return {
    totalUnsynced:
      pDelta.toSync.length +
      cDelta.toSync.length +
      aDelta.toSync.length +
      fDelta.toSync.length +
      kDelta.toSync.length,
    predictionsUnsynced: pDelta.toSync.length,
    cardsUnsynced: cDelta.toSync.length,
    attackersUnsynced: aDelta.toSync.length,
    fixturesUnsynced: fDelta.toSync.length,
    combinationsUnsynced: kDelta.toSync.length,
  };
}

export async function syncPublicDashboardToFirestore(
  payload: PublicDashboardPayload,
  options?: { forceFull?: boolean }
): Promise<CloudSyncSummary> {
  if (!db || !auth) {
    throw new Error('Firebase is not initialized.');
  }
  const user = auth.currentUser;
  if (!isVerifiedOwnerUser(user)) {
    throw new Error(`Sign in with owner Google account (${OWNER_EMAIL}) first to sync.`);
  }

  const ownerUid = user.uid;
  const nowIso = new Date().toISOString();
  const forceFull = Boolean(options?.forceFull);
  const manifest = readCloudSyncManifest();

  const { verifiedPreds, verifiedCards, verifiedAttackers, fixturesToSync: allFixtures, combosToSync: allCombos } =
    collectVerifiedSyncSets(payload);

  const fxDelta = selectDeltaRecordsForCloudSync('fx', allFixtures, manifest, forceFull);
  const predDelta = selectDeltaRecordsForCloudSync('pred', verifiedPreds, manifest, forceFull);
  const cardDelta = selectDeltaRecordsForCloudSync('card', verifiedCards, manifest, forceFull);
  const attDelta = selectDeltaRecordsForCloudSync('att', verifiedAttackers, manifest, forceFull);
  const comboDelta = selectDeltaRecordsForCloudSync('combo', allCombos, manifest, forceFull);

  const fixturesToSync = fxDelta.toSync;
  const predsToSync = predDelta.toSync;
  const cardsToSync = cardDelta.toSync;
  const attackersToSync = attDelta.toSync;
  const combosToSync = comboDelta.toSync;
  const skippedUnchanged =
    fxDelta.skippedCount +
    predDelta.skippedCount +
    cardDelta.skippedCount +
    attDelta.skippedCount +
    comboDelta.skippedCount;

  if (
    !forceFull &&
    fixturesToSync.length === 0 &&
    predsToSync.length === 0 &&
    cardsToSync.length === 0 &&
    attackersToSync.length === 0 &&
    combosToSync.length === 0
  ) {
    return {
      syncedAtIso: nowIso,
      predictionsSynced: 0,
      predictionsTotal: verifiedPreds.length,
      cardPredictionsSynced: 0,
      attackerPredictionsSynced: 0,
      combinationsSynced: 0,
      fixturesSynced: 0,
      skippedUnchanged,
    };
  }

  type BatchOp = { kind: 'set'; path: string; id: string; data: Record<string, unknown> };

  const ops: BatchOp[] = [];

  for (const fx of fixturesToSync) {
    const id = safeDocId(fx.id);
    ops.push({
      kind: 'set',
      path: 'public_fixtures',
      id,
      data: {
        id,
        source: clampStr(fx.source, 128, 'Feed'),
        externalMatchId: clampStr(fx.externalMatchId, 128, id),
        competition: clampStr(fx.competition, 128, 'League'),
        competitionCode: fx.competitionCode ? clampStr(fx.competitionCode, 32) : null,
        homeTeam: clampStr(fx.homeTeam, 128, 'Home'),
        awayTeam: clampStr(fx.awayTeam, 128, 'Away'),
        homeTeamId: typeof fx.homeTeamId === 'number' ? fx.homeTeamId : null,
        awayTeamId: typeof fx.awayTeamId === 'number' ? fx.awayTeamId : null,
        apiFootballFixtureId: typeof fx.apiFootballFixtureId === 'number' ? fx.apiFootballFixtureId : null,
        leagueId: typeof fx.leagueId === 'number' ? fx.leagueId : null,
        leagueSeason: typeof fx.leagueSeason === 'number' ? fx.leagueSeason : null,
        kickoffIso: clampStr(fx.kickoffIso, 64, nowIso),
        kickoffEpochMs: Number.isFinite(fx.kickoffEpochMs) ? fx.kickoffEpochMs : 0,
        retrievedAtIso: clampStr(fx.retrievedAtIso, 64, nowIso),
        freshnessMinutes: Number.isFinite(fx.freshnessMinutes) ? fx.freshnessMinutes : 0,
        matchStatus: fx.matchStatus || 'SCHEDULED',
        homeGoals: fx.homeGoals ?? null,
        awayGoals: fx.awayGoals ?? null,
        homeAvgGoalsScored: Number.isFinite(fx.homeAvgGoalsScored) ? fx.homeAvgGoalsScored : 0,
        homeAvgGoalsConceded: Number.isFinite(fx.homeAvgGoalsConceded) ? fx.homeAvgGoalsConceded : 0,
        awayAvgGoalsScored: Number.isFinite(fx.awayAvgGoalsScored) ? fx.awayAvgGoalsScored : 0,
        awayAvgGoalsConceded: Number.isFinite(fx.awayAvgGoalsConceded) ? fx.awayAvgGoalsConceded : 0,
        leagueAvgGoals: Number.isFinite(fx.leagueAvgGoals) ? fx.leagueAvgGoals : 2.65,
        homeForm: clampStr(fx.homeForm, 32, ''),
        awayForm: clampStr(fx.awayForm, 32, ''),
        h2hSummary: clampStr(sanitizePublicCopy(fx.h2hSummary || ''), 600),
        over25Odds: fx.over25Odds ?? null,
        bttsYesOdds: fx.bttsYesOdds ?? null,
        oddsSource: fx.oddsSource ? clampStr(fx.oddsSource, 128) : null,
        oddsAgeMinutes: Number.isFinite(fx.oddsAgeMinutes) ? fx.oddsAgeMinutes : 0,
        sampleSizeMatches: Number.isFinite(fx.sampleSizeMatches) ? fx.sampleSizeMatches : 0,
        homeCrestUrl: fx.homeCrestUrl ? clampStr(fx.homeCrestUrl, 512) : null,
        awayCrestUrl: fx.awayCrestUrl ? clampStr(fx.awayCrestUrl, 512) : null,
        ownerUid,
        syncedAt: serverTimestamp(),
        createdAt: clampStr(fx.createdAt, 64, nowIso),
        updatedAt: clampStr(fx.updatedAt, 64, nowIso),
      },
    });
  }

  for (const p of predsToSync) {
    const id = safeDocId(p.id);
    const supportingClaims = (p.supportingClaims ?? []).slice(0, 6).map((c) => ({
      claim: clampStr(sanitizePublicCopy(c.claim), 280),
      source: clampStr(sanitizePublicCopy(c.source), 120),
    }));
    const contradictingClaims = (p.contradictingClaims ?? []).slice(0, 6).map((c) => ({
      claim: clampStr(sanitizePublicCopy(c.claim), 280),
      source: clampStr(sanitizePublicCopy(c.source), 120),
    }));

    ops.push({
      kind: 'set',
      path: 'public_predictions',
      id,
      data: {
        id,
        fixtureId: safeDocId(p.fixtureId),
        homeTeam: clampStr(p.homeTeam, 128),
        awayTeam: clampStr(p.awayTeam, 128),
        competition: clampStr(p.competition, 128),
        kickoffIso: clampStr(p.kickoffIso, 64),
        matchDateUtc3: clampStr(p.matchDateUtc3, 32),
        market: p.market,
        over25Probability: p.over25Probability,
        bttsProbability: p.bttsProbability,
        selectedProbability: p.selectedProbability,
        expectedHomeGoals: p.expectedHomeGoals,
        expectedAwayGoals: p.expectedAwayGoals,
        expectedTotalGoals: p.expectedTotalGoals,
        decimalOdds: p.decimalOdds,
        hasLiveBookmakerOdds: Boolean(p.hasLiveBookmakerOdds),
        fairImpliedProbability:
          typeof p.fairImpliedProbability === 'number' && Number.isFinite(p.fairImpliedProbability)
            ? p.fairImpliedProbability
            : null,
        fairEdgeValue:
          typeof p.fairEdgeValue === 'number' && Number.isFinite(p.fairEdgeValue)
            ? p.fairEdgeValue
            : null,
        marketOverround:
          typeof p.marketOverround === 'number' && Number.isFinite(p.marketOverround)
            ? p.marketOverround
            : null,
        edgeValue: p.edgeValue,
        confidenceScore: p.confidenceScore,
        modelVersion: clampStr(p.modelVersion, 64, 'v3.3-auto'),
        dataSource: clampStr(p.dataSource, 128),
        shortReason: clampStr(sanitizePublicCopy(p.shortReason), 600),
        h2hSummary: clampStr(sanitizePublicCopy(p.h2hSummary), 600),
        homeForm: clampStr(p.homeForm, 32, 'N/A'),
        awayForm: clampStr(p.awayForm, 32, 'N/A'),
        agentVerdictSummary: clampStr(sanitizePublicCopy(p.agentVerdictSummary), 600),
        supportingEvidence: clampStr(sanitizePublicCopy(p.supportingEvidence), 1200),
        contradictoryEvidence: clampStr(sanitizePublicCopy(p.contradictoryEvidence), 1200),
        supportingClaims,
        contradictingClaims,
        criticPasses: typeof p.criticPasses === 'number' ? p.criticPasses : 0,
        criticCount: typeof p.criticCount === 'number' ? p.criticCount : 10,
        verificationStatus: 'VERIFIED',
        settlementStatus: p.settlementStatus,
        actualHomeGoals: p.actualHomeGoals ?? null,
        actualAwayGoals: p.actualAwayGoals ?? null,
        homeCrestUrl: p.homeCrestUrl ? clampStr(p.homeCrestUrl, 512) : null,
        awayCrestUrl: p.awayCrestUrl ? clampStr(p.awayCrestUrl, 512) : null,
        publishedBeforeKickoff: p.publishedBeforeKickoff ?? true,
        publishedAtIso: p.publishedAtIso ? clampStr(p.publishedAtIso, 64) : null,
        wasRetroactiveReplay: Boolean(p.wasRetroactiveReplay),
        appliedThreshold: typeof p.appliedThreshold === 'number' ? p.appliedThreshold : 0.52,
        thresholdMargin: typeof p.thresholdMargin === 'number' ? p.thresholdMargin : 0,
        isAboveThreshold: Boolean(p.isAboveThreshold),
        statsBasis: p.statsBasis ? clampStr(p.statsBasis, 32) : null,
        competitionTier:
          typeof p.competitionTier === 'number' && p.competitionTier >= 1 && p.competitionTier <= 5
            ? Math.round(p.competitionTier)
            : null,
        ownerUid,
        syncedAt: serverTimestamp(),
        createdAt: clampStr(p.createdAt, 64, nowIso),
        updatedAt: clampStr(p.updatedAt, 64, nowIso),
      },
    });
  }

  for (const c of cardsToSync) {
    const id = safeDocId(c.id);
    const cardSupporting = Array.isArray(c.supportingClaims)
      ? c.supportingClaims.slice(0, 6).map((sc) => ({
          claim: clampStr(sanitizePublicCopy(sc.claim || ''), 240),
          source: clampStr(sanitizePublicCopy(sc.source || ''), 120),
        }))
      : [];
    const cardRisks = Array.isArray(c.contradictingClaims)
      ? c.contradictingClaims.slice(0, 6).map((sc) => ({
          claim: clampStr(sanitizePublicCopy(sc.claim || ''), 240),
          source: clampStr(sanitizePublicCopy(sc.source || ''), 120),
        }))
      : [];
    ops.push({
      kind: 'set',
      path: 'public_card_predictions',
      id,
      data: {
        id,
        fixtureId: safeDocId(c.fixtureId),
        homeTeam: clampStr(c.homeTeam, 128),
        awayTeam: clampStr(c.awayTeam, 128),
        competition: clampStr(c.competition, 128),
        kickoffIso: clampStr(c.kickoffIso, 64),
        matchDateUtc3: clampStr(c.matchDateUtc3, 32),
        playerName: clampStr(c.playerName, 128),
        playerTeam: clampStr(c.playerTeam, 128),
        position: clampStr(c.position, 64, 'Midfielder'),
        playerPhotoUrl: c.playerPhotoUrl ? clampStr(c.playerPhotoUrl, 512) : null,
        apiPlayerId: typeof c.apiPlayerId === 'number' ? c.apiPlayerId : null,
        foulsAvg: typeof c.foulsAvg === 'number' ? c.foulsAvg : null,
        yellowCardsSeason: typeof c.yellowCardsSeason === 'number' ? c.yellowCardsSeason : null,
        confirmedStarter: Boolean(c.confirmedStarter),
        lineupStatus:
          c.lineupStatus === 'CONFIRMED' || c.lineupStatus === 'PROJECTED' || c.lineupStatus === 'SUPERSEDED'
            ? c.lineupStatus
            : c.confirmedStarter
              ? 'CONFIRMED'
              : 'PROJECTED',
        dataBasis: clampStr(c.dataBasis || (c.confirmedStarter ? 'Official Lineup' : 'Recent XI'), 64),
        refereeName: c.refereeName ? clampStr(c.refereeName, 128) : null,
        bookingAngle: clampStr(sanitizePublicCopy(c.bookingAngle), 600),
        bookingProbability:
          typeof c.bookingProbability === 'number' && Number.isFinite(c.bookingProbability)
            ? Math.max(0, Math.min(1, c.bookingProbability))
            : 0.56,
        confidenceScore:
          typeof c.confidenceScore === 'number' && Number.isFinite(c.confidenceScore)
            ? Math.max(0, Math.min(1, c.confidenceScore))
            : 0.62,
        criticPasses:
          typeof c.criticPasses === 'number' && Number.isFinite(c.criticPasses)
            ? Math.max(0, Math.min(10, Math.round(c.criticPasses)))
            : 0,
        criticCount:
          typeof c.criticCount === 'number' && Number.isFinite(c.criticCount)
            ? Math.max(0, Math.min(10, Math.round(c.criticCount)))
            : 10,
        verdictSummary: clampStr(sanitizePublicCopy(c.verdictSummary || ''), 600),
        supportingClaims: cardSupporting,
        contradictingClaims: cardRisks,
        appliedThreshold:
          typeof c.appliedThreshold === 'number' && Number.isFinite(c.appliedThreshold)
            ? Math.max(0, Math.min(1, c.appliedThreshold))
            : 0.52,
        thresholdMargin:
          typeof c.thresholdMargin === 'number' && Number.isFinite(c.thresholdMargin)
            ? Math.max(-1, Math.min(1, c.thresholdMargin))
            : 0,
        isAboveThreshold: Boolean(c.isAboveThreshold),
        homeCrestUrl: c.homeCrestUrl ? clampStr(c.homeCrestUrl, 512) : null,
        awayCrestUrl: c.awayCrestUrl ? clampStr(c.awayCrestUrl, 512) : null,
        verificationStatus: 'VERIFIED',
        settlementStatus: c.settlementStatus,
        settledCardType: c.settledCardType ?? null,
        publishedBeforeKickoff: c.publishedBeforeKickoff ?? true,
        publishedAtIso: c.publishedAtIso ? clampStr(c.publishedAtIso, 64) : null,
        ownerUid,
        syncedAt: serverTimestamp(),
        createdAt: clampStr(c.createdAt, 64, nowIso),
        updatedAt: clampStr(c.updatedAt, 64, nowIso),
      },
    });
  }

  for (const a of attackersToSync) {
    if (a.marketType !== 'SHOTS_ON_TARGET_2_PLUS') continue;
    const id = safeDocId(a.id);
    const attSupporting = Array.isArray(a.supportingClaims)
      ? a.supportingClaims.slice(0, 6).map((sc) => ({
          claim: clampStr(sanitizePublicCopy(sc.claim || ''), 240),
          source: clampStr(sanitizePublicCopy(sc.source || ''), 120),
        }))
      : [];
    const attRisks = Array.isArray(a.contradictingClaims)
      ? a.contradictingClaims.slice(0, 6).map((sc) => ({
          claim: clampStr(sanitizePublicCopy(sc.claim || ''), 240),
          source: clampStr(sanitizePublicCopy(sc.source || ''), 120),
        }))
      : [];
    ops.push({
      kind: 'set',
      path: 'public_attacker_predictions',
      id,
      data: {
        id,
        fixtureId: safeDocId(a.fixtureId),
        homeTeam: clampStr(a.homeTeam, 128),
        awayTeam: clampStr(a.awayTeam, 128),
        competition: clampStr(a.competition, 128),
        kickoffIso: clampStr(a.kickoffIso, 64),
        matchDateUtc3: clampStr(a.matchDateUtc3, 32),
        playerName: clampStr(a.playerName, 128),
        playerTeam: clampStr(a.playerTeam, 128),
        position: clampStr(a.position, 64, 'Forward'),
        attackerRole: clampStr(a.attackerRole || a.position || 'Attacker', 64),
        marketType: 'SHOTS_ON_TARGET_2_PLUS',
        playerPhotoUrl: a.playerPhotoUrl ? clampStr(a.playerPhotoUrl, 512) : null,
        apiPlayerId: typeof a.apiPlayerId === 'number' ? a.apiPlayerId : null,
        shotsOnTargetAvg: typeof a.shotsOnTargetAvg === 'number' ? a.shotsOnTargetAvg : null,
        shotsTotalAvg: typeof a.shotsTotalAvg === 'number' ? a.shotsTotalAvg : null,
        seasonGoals: typeof a.seasonGoals === 'number' ? a.seasonGoals : null,
        seasonAssists: typeof a.seasonAssists === 'number' ? a.seasonAssists : null,
        actualShotsOnTarget:
          typeof a.actualShotsOnTarget === 'number' ? a.actualShotsOnTarget : null,
        confirmedStarter: Boolean(a.confirmedStarter),
        lineupStatus:
          a.lineupStatus === 'CONFIRMED' || a.lineupStatus === 'PROJECTED' || a.lineupStatus === 'SUPERSEDED'
            ? a.lineupStatus
            : a.confirmedStarter
              ? 'CONFIRMED'
              : 'PROJECTED',
        dataBasis: clampStr(a.dataBasis || (a.confirmedStarter ? 'Official Lineup' : 'Recent XI'), 64),
        flairAngle: clampStr(sanitizePublicCopy(a.flairAngle), 600),
        recentFormSummary: clampStr(sanitizePublicCopy(a.recentFormSummary || ''), 240),
        goalAssistProbability:
          typeof a.goalAssistProbability === 'number' && Number.isFinite(a.goalAssistProbability)
            ? Math.max(0, Math.min(1, a.goalAssistProbability))
            : 0.56,
        confidenceScore:
          typeof a.confidenceScore === 'number' && Number.isFinite(a.confidenceScore)
            ? Math.max(0, Math.min(1, a.confidenceScore))
            : 0.62,
        criticPasses:
          typeof a.criticPasses === 'number' && Number.isFinite(a.criticPasses)
            ? Math.max(0, Math.min(10, Math.round(a.criticPasses)))
            : 0,
        criticCount:
          typeof a.criticCount === 'number' && Number.isFinite(a.criticCount)
            ? Math.max(0, Math.min(10, Math.round(a.criticCount)))
            : 10,
        verdictSummary: clampStr(sanitizePublicCopy(a.verdictSummary || ''), 600),
        supportingClaims: attSupporting,
        contradictingClaims: attRisks,
        appliedThreshold:
          typeof a.appliedThreshold === 'number' && Number.isFinite(a.appliedThreshold)
            ? Math.max(0, Math.min(1, a.appliedThreshold))
            : 0.5,
        thresholdMargin:
          typeof a.thresholdMargin === 'number' && Number.isFinite(a.thresholdMargin)
            ? Math.max(-1, Math.min(1, a.thresholdMargin))
            : 0,
        isAboveThreshold: Boolean(a.isAboveThreshold),
        homeCrestUrl: a.homeCrestUrl ? clampStr(a.homeCrestUrl, 512) : null,
        awayCrestUrl: a.awayCrestUrl ? clampStr(a.awayCrestUrl, 512) : null,
        verificationStatus: 'VERIFIED',
        settlementStatus: a.settlementStatus,
        settledOutcomeType: a.settledOutcomeType ?? null,
        publishedBeforeKickoff: a.publishedBeforeKickoff ?? true,
        publishedAtIso: a.publishedAtIso ? clampStr(a.publishedAtIso, 64) : null,
        ownerUid,
        syncedAt: serverTimestamp(),
        createdAt: clampStr(a.createdAt, 64, nowIso),
        updatedAt: clampStr(a.updatedAt, 64, nowIso),
      },
    });
  }

  for (const c of combosToSync) {
    if (!c.selections || c.selections.length === 0) continue;
    const id = safeDocId(c.id);
    ops.push({
      kind: 'set',
      path: 'public_combinations',
      id,
      data: {
        id,
        targetGroup: clampStr(String(c.targetGroup), 16),
        combinationKind: 'SPECIAL',
        rangeGroup: clampStr(c.rangeGroup, 64),
        combinedOdds: c.combinedOdds,
        jointProbability: c.jointProbability,
        riskRating: c.riskRating,
        verificationStatus: c.verificationStatus,
        settlementStatus: c.settlementStatus,
        selectionCount: c.selectionCount,
        selections: c.selections.slice(0, 10),
        bookmakerSource: clampStr(c.bookmakerSource, 128),
        oddsTimestampIso: clampStr(c.oddsTimestampIso, 64, nowIso),
        ownerUid,
        syncedAt: serverTimestamp(),
        createdAt: clampStr(c.createdAt, 64, nowIso),
        updatedAt: clampStr(c.updatedAt, 64, nowIso),
      },
    });
  }

  const settledCount =
    verifiedPreds.filter((p) => p.settlementStatus !== 'PENDING').length +
    verifiedCards.filter((c) => c.settlementStatus !== 'PENDING').length +
    verifiedAttackers.filter((a) => a.settlementStatus !== 'PENDING').length;
  ops.push({
    kind: 'set',
    path: 'public_metadata',
    id: 'current',
    data: {
      lastRunIso: payload.metadata.lastRunIso ? clampStr(payload.metadata.lastRunIso, 64) : null,
      lastGoalsRunIso: payload.metadata.lastGoalsRunIso
        ? clampStr(payload.metadata.lastGoalsRunIso, 64)
        : null,
      lastPlayerRunIso: payload.metadata.lastPlayerRunIso
        ? clampStr(payload.metadata.lastPlayerRunIso, 64)
        : null,
      lastScheduledRunDateUtc3: payload.metadata.lastScheduledRunDateUtc3
        ? clampStr(payload.metadata.lastScheduledRunDateUtc3, 32)
        : null,
      nextRunUtc3: clampStr(payload.metadata.nextScheduledRunIso, 64, nowIso),
      scheduleTimeUtc3: clampStr(payload.metadata.scheduleTimeUtc3, 64, '00:00'),
      coverageNote: clampStr(sanitizePublicCopy(payload.metadata.coverageNote), 512),
      activeModelVersion: clampStr(payload.metadata.activeModelVersion, 64, 'v3.3-auto'),
      syncedAtIso: nowIso,
      predictionsCount: verifiedPreds.length,
      cardPredictionsCount: verifiedCards.length,
      attackerPredictionsCount: verifiedAttackers.length,
      settledCount,
      combinationsCount: allCombos.length,
      ownerUid,
      syncedAt: serverTimestamp(),
    },
  });

  // Group and commit per collection so any error reports the exact failing collection/doc
  const byCollection = new Map<string, BatchOp[]>();
  for (const op of ops) {
    const bucket = byCollection.get(op.path) ?? [];
    bucket.push(op);
    byCollection.set(op.path, bucket);
  }

  for (const [colPath, colOps] of byCollection.entries()) {
    for (let i = 0; i < colOps.length; i += 250) {
      const chunk = colOps.slice(i, i + 250);
      const batch = writeBatch(db);
      for (const op of chunk) {
        const ref = doc(db, op.path, op.id);
        batch.set(ref, op.data, { merge: true });
      }
      try {
        await batch.commit();
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, colPath);
      }
    }
  }

  writeCloudSyncManifest({
    ...fxDelta.updatedFingerprints,
    ...predDelta.updatedFingerprints,
    ...cardDelta.updatedFingerprints,
    ...attDelta.updatedFingerprints,
    ...comboDelta.updatedFingerprints,
  });

  return {
    syncedAtIso: nowIso,
    predictionsSynced: predsToSync.length,
    predictionsTotal: verifiedPreds.length,
    cardPredictionsSynced: cardsToSync.length,
    attackerPredictionsSynced: attackersToSync.length,
    combinationsSynced: combosToSync.length,
    fixturesSynced: fixturesToSync.length,
    skippedUnchanged,
  };
}

async function fetchPaginatedPublicCollection<T extends { id: string }>(
  colName: string,
  orderField: 'kickoffIso' | 'createdAt',
  maxPages = 20,
  pageSize = 300
): Promise<T[]> {
  if (!db) return [];
  const results: T[] = [];
  let cursor: QueryDocumentSnapshot<DocumentData> | null = null;
  for (let page = 0; page < maxPages; page++) {
    const q: ReturnType<typeof query> = cursor
      ? query(
          collection(db, colName),
          orderBy(orderField, 'desc'),
          startAfter(cursor),
          limit(pageSize)
        )
      : query(collection(db, colName), orderBy(orderField, 'desc'), limit(pageSize));
    const snap = await getDocs(q);
    if (snap.empty) break;
    for (const d of snap.docs) {
      results.push({ id: d.id, ...(d.data() as Record<string, unknown>) } as T);
    }
    if (snap.docs.length < pageSize) break;
    cursor = snap.docs[snap.docs.length - 1] as QueryDocumentSnapshot<DocumentData>;
  }
  return results;
}

function buildPublicMetadataFromDoc(metaDoc: Record<string, unknown> | undefined) {
  if (!metaDoc) return undefined;
  return {
    lastRunIso: typeof metaDoc.lastRunIso === 'string' ? metaDoc.lastRunIso : null,
    lastGoalsRunIso: typeof metaDoc.lastGoalsRunIso === 'string' ? metaDoc.lastGoalsRunIso : null,
    lastPlayerRunIso: typeof metaDoc.lastPlayerRunIso === 'string' ? metaDoc.lastPlayerRunIso : null,
    lastScheduledRunDateUtc3:
      typeof metaDoc.lastScheduledRunDateUtc3 === 'string' ? metaDoc.lastScheduledRunDateUtc3 : null,
    nextScheduledRunIso:
      typeof metaDoc.nextRunUtc3 === 'string' ? metaDoc.nextRunUtc3 : new Date().toISOString(),
    scheduleTimeUtc3:
      typeof metaDoc.scheduleTimeUtc3 === 'string' ? metaDoc.scheduleTimeUtc3 : '00:00',
    coverageNote:
      typeof metaDoc.coverageNote === 'string'
        ? sanitizePublicCopy(metaDoc.coverageNote)
        : 'Coverage includes major domestic divisions and continental tournaments.',
    supportedLeagues: SUPPORTED_FREE_COMPETITIONS,
    activeModelVersion:
      typeof metaDoc.activeModelVersion === 'string' ? metaDoc.activeModelVersion : 'v3.3-auto',
  };
}

export async function loadPublicFirestoreDashboard(): Promise<Partial<PublicDashboardPayload> | null> {
  if (!db) return null;
  try {
    const [rawFx, rawPreds, rawCards, rawAttackers, rawCombos, metaSnap] = await Promise.all([
      fetchPaginatedPublicCollection<FootballFixture>('public_fixtures', 'kickoffIso', 20, 300),
      fetchPaginatedPublicCollection<MatchPrediction>('public_predictions', 'kickoffIso', 25, 300),
      fetchPaginatedPublicCollection<PlayerCardPrediction>('public_card_predictions', 'kickoffIso', 20, 300),
      fetchPaginatedPublicCollection<PlayerAttackerPrediction>('public_attacker_predictions', 'kickoffIso', 25, 300),
      fetchPaginatedPublicCollection<OddsCombination>('public_combinations', 'createdAt', 10, 300),
      getDoc(doc(db, 'public_metadata', 'current')),
    ]);

    const predictions = rawPreds.filter((p) => p.verificationStatus === 'VERIFIED');
    const cardPredictions = rawCards.filter(
      (c) => c.verificationStatus === 'VERIFIED' && c.lineupStatus !== 'SUPERSEDED'
    );
    const attackerPredictions = rawAttackers.filter(
      (a) =>
        a.verificationStatus === 'VERIFIED' &&
        a.lineupStatus !== 'SUPERSEDED' &&
        a.marketType === 'SHOTS_ON_TARGET_2_PLUS'
    );
    const combinations = rawCombos.filter((c) => {
      const rec = c as unknown as Record<string, unknown>;
      return rec.combinationKind === 'SPECIAL' || String(rec.id || '').startsWith('special_');
    });
    const metaDoc = metaSnap.exists() ? (metaSnap.data() as Record<string, unknown>) : undefined;

    recordCloudSnapshotFingerprints('fx', rawFx as unknown as Array<{ id: string } & Record<string, unknown>>);
    recordCloudSnapshotFingerprints('pred', predictions as unknown as Array<{ id: string } & Record<string, unknown>>);
    recordCloudSnapshotFingerprints('card', cardPredictions as unknown as Array<{ id: string } & Record<string, unknown>>);
    recordCloudSnapshotFingerprints('att', attackerPredictions as unknown as Array<{ id: string } & Record<string, unknown>>);
    recordCloudSnapshotFingerprints('combo', combinations as unknown as Array<{ id: string } & Record<string, unknown>>);

    if (
      rawFx.length === 0 &&
      predictions.length === 0 &&
      cardPredictions.length === 0 &&
      attackerPredictions.length === 0 &&
      combinations.length === 0
    ) {
      return null;
    }

    return {
      fixtures: rawFx,
      predictions,
      cardPredictions,
      attackerPredictions,
      combinations,
      metadata: buildPublicMetadataFromDoc(metaDoc),
    };
  } catch (error) {
    console.warn('Firestore public read skipped or empty:', error);
    return null;
  }
}

export async function loadPublicFirestoreDeltaSince(
  sinceUpdatedIso: string
): Promise<Partial<PublicDashboardPayload> | null> {
  if (!db || !sinceUpdatedIso) return null;
  try {
    const queryDelta = <T extends { id: string }>(colName: string) =>
      getDocs(
        query(
          collection(db!, colName),
          where('updatedAt', '>', sinceUpdatedIso),
          orderBy('updatedAt', 'asc'),
          limit(300)
        )
      ).then((snap) =>
        snap.docs.map((d) => ({ id: d.id, ...(d.data() as Record<string, unknown>) }) as T)
      );

    const [fixtures, rawPreds, rawCards, rawAttackers, rawCombos, metaSnap] = await Promise.all([
      queryDelta<FootballFixture>('public_fixtures'),
      queryDelta<MatchPrediction>('public_predictions'),
      queryDelta<PlayerCardPrediction>('public_card_predictions'),
      queryDelta<PlayerAttackerPrediction>('public_attacker_predictions'),
      queryDelta<OddsCombination>('public_combinations'),
      getDoc(doc(db, 'public_metadata', 'current')),
    ]);

    const predictions = rawPreds.filter((p) => p.verificationStatus === 'VERIFIED');
    const cardPredictions = rawCards.filter(
      (c) => c.verificationStatus === 'VERIFIED' && c.lineupStatus !== 'SUPERSEDED'
    );
    const attackerPredictions = rawAttackers.filter(
      (a) =>
        a.verificationStatus === 'VERIFIED' &&
        a.lineupStatus !== 'SUPERSEDED' &&
        a.marketType === 'SHOTS_ON_TARGET_2_PLUS'
    );
    const combinations = rawCombos.filter((c) => {
      const rec = c as unknown as Record<string, unknown>;
      return rec.combinationKind === 'SPECIAL' || String(rec.id || '').startsWith('special_');
    });
    const metaDoc = metaSnap.exists() ? (metaSnap.data() as Record<string, unknown>) : undefined;

    recordCloudSnapshotFingerprints('fx', fixtures as unknown as Array<{ id: string } & Record<string, unknown>>);
    recordCloudSnapshotFingerprints('pred', predictions as unknown as Array<{ id: string } & Record<string, unknown>>);
    recordCloudSnapshotFingerprints('card', cardPredictions as unknown as Array<{ id: string } & Record<string, unknown>>);
    recordCloudSnapshotFingerprints('att', attackerPredictions as unknown as Array<{ id: string } & Record<string, unknown>>);
    recordCloudSnapshotFingerprints('combo', combinations as unknown as Array<{ id: string } & Record<string, unknown>>);

    if (
      fixtures.length === 0 &&
      predictions.length === 0 &&
      cardPredictions.length === 0 &&
      attackerPredictions.length === 0 &&
      combinations.length === 0 &&
      !metaDoc
    ) {
      return null;
    }

    return {
      fixtures,
      predictions,
      cardPredictions,
      attackerPredictions,
      combinations,
      metadata: buildPublicMetadataFromDoc(metaDoc),
    };
  } catch (error) {
    console.warn('Firestore delta read skipped:', error);
    return null;
  }
}

export function subscribePublicMetadataChanges(onSyncSignal: (syncedAtIso: string) => void): () => void {
  if (!db) return () => {};
  let lastSeen = '';
  const ref = doc(db, 'public_metadata', 'current');
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) return;
      const val = snap.data()?.syncedAtIso;
      if (typeof val === 'string' && val && val !== lastSeen) {
        lastSeen = val;
        onSyncSignal(val);
      }
    },
    (error) => {
      console.warn('Firestore metadata listener paused:', error instanceof Error ? error.message : error);
    }
  );
}

export async function saveOwnerVaultToFirestore(envelope: EncryptedVaultEnvelope): Promise<void> {
  if (!db || !auth) throw new Error('Firebase is not initialized.');
  const user = auth.currentUser;
  if (!isVerifiedOwnerUser(user)) {
    throw new Error(`Sign in with ${OWNER_EMAIL} to save encrypted vault backup.`);
  }
  const ref = doc(db, 'owner_vault', 'current');
  const batch = writeBatch(db);
  batch.set(ref, {
    version: envelope.version,
    alg: 'aes-256-gcm',
    kdf: 'scrypt',
    salt: envelope.salt,
    iv: envelope.iv,
    tag: envelope.tag,
    ct: envelope.ct,
    providerCount: envelope.providerCount,
    customProviderCount: envelope.customProviderCount,
    updatedAt: envelope.updatedAt,
    ownerUid: user.uid,
    syncedAt: serverTimestamp(),
  });
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'owner_vault/current');
  }
}

export async function loadOwnerVaultFromFirestore(): Promise<EncryptedVaultEnvelope | null> {
  if (!db || !auth) return null;
  const user = auth.currentUser;
  if (!isVerifiedOwnerUser(user)) return null;
  try {
    const snap = await getDocFromServer(doc(db, 'owner_vault', 'current'));
    if (!snap.exists()) return null;
    const d = snap.data();
    if (d.alg !== 'aes-256-gcm' || d.kdf !== 'scrypt' || typeof d.ct !== 'string') return null;
    return {
      version: Number(d.version || 1),
      alg: 'aes-256-gcm',
      kdf: 'scrypt',
      salt: String(d.salt || ''),
      iv: String(d.iv || ''),
      tag: String(d.tag || ''),
      ct: String(d.ct || ''),
      providerCount: Number(d.providerCount || 0),
      customProviderCount: Number(d.customProviderCount || 0),
      updatedAt: String(d.updatedAt || ''),
    };
  } catch (error) {
    console.warn('Owner vault read skipped:', error instanceof Error ? error.message : error);
    return null;
  }
}

export interface CloudPostMortemThresholds {
  over25Threshold: number;
  bttsThreshold: number;
  cardsThreshold: number;
  shotsThreshold?: number;
}

export async function savePostMortemMemoryToFirestore(
  memory: PostMortemState,
  thresholds: CloudPostMortemThresholds
): Promise<string> {
  if (!db || !auth) throw new Error('Firebase is not initialized.');
  const user = auth.currentUser;
  if (!isVerifiedOwnerUser(user)) {
    throw new Error(`Sign in with ${OWNER_EMAIL} to save Post-Mortem learning memory.`);
  }
  const nowIso = new Date().toISOString();
  const boundedMemory: PostMortemState = {
    ...memory,
    analyzedPredictionIds: (memory.analyzedPredictionIds ?? []).slice(-4000),
    lessons: compactPostMortemLessonsBalanced([], memory.lessons ?? [], 150, 22),
    calibrationHistory: (memory.calibrationHistory ?? []).slice(0, 60),
    providerContributions: (memory.providerContributions ?? []).slice(0, 20),
  };
  let memoryJson = JSON.stringify(boundedMemory);
  if (memoryJson.length > 195_000) {
    boundedMemory.analyzedPredictionIds = boundedMemory.analyzedPredictionIds.slice(-1500);
    boundedMemory.lessons = compactPostMortemLessonsBalanced([], boundedMemory.lessons, 95, 16);
    boundedMemory.calibrationHistory = boundedMemory.calibrationHistory.slice(0, 40);
    memoryJson = JSON.stringify(boundedMemory);
  }
  if (memoryJson.length > 195_000) {
    boundedMemory.lessons = compactPostMortemLessonsBalanced([], boundedMemory.lessons, 60, 10);
    memoryJson = JSON.stringify(boundedMemory);
  }
  const thresholdsJson = JSON.stringify(thresholds).slice(0, 4000);
  const ref = doc(db, 'post_mortem_memory', 'current');
  const batch = writeBatch(db);
  batch.set(ref, {
    version: 1,
    memoryJson,
    thresholdsJson,
    lessonCount: boundedMemory.lessons.length,
    analyzedCount: boundedMemory.analyzedPredictionIds.length,
    updatedAt: nowIso,
    ownerUid: user.uid,
    syncedAt: serverTimestamp(),
  });
  try {
    await batch.commit();
    return nowIso;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'post_mortem_memory/current');
    throw error;
  }
}

export async function loadPostMortemMemoryFromFirestore(): Promise<{
  memory: PostMortemState;
  thresholds: Partial<CloudPostMortemThresholds>;
  updatedAt: string;
} | null> {
  if (!db || !auth) return null;
  const user = auth.currentUser;
  if (!isVerifiedOwnerUser(user)) return null;
  try {
    const snap = await getDocFromServer(doc(db, 'post_mortem_memory', 'current'));
    if (!snap.exists()) return null;
    const d = snap.data();
    if (typeof d.memoryJson !== 'string') return null;
    const memory = JSON.parse(d.memoryJson) as PostMortemState;
    const thresholds =
      typeof d.thresholdsJson === 'string'
        ? (JSON.parse(d.thresholdsJson) as Partial<CloudPostMortemThresholds>)
        : {};
    return {
      memory,
      thresholds,
      updatedAt: String(d.updatedAt || ''),
    };
  } catch (error) {
    console.warn('Post-mortem memory read skipped:', error instanceof Error ? error.message : error);
    return null;
  }
}

export async function saveModelLocksToFirestore(snapshot: ModelLocksSnapshot): Promise<string> {
  if (!db || !auth) throw new Error('Firebase is not initialized.');
  const user = auth.currentUser;
  if (!isVerifiedOwnerUser(user)) {
    throw new Error(`Sign in with ${OWNER_EMAIL} to sync model locks to cloud.`);
  }
  const nowIso = new Date().toISOString();
  let boundedSnapshot: ModelLocksSnapshot = {
    version: 1,
    updatedAt: snapshot.updatedAt || nowIso,
    providerPrefs: (snapshot.providerPrefs || []).slice(0, 60),
    agentLocks: (snapshot.agentLocks || []).slice(0, 60),
    selectedModels: (snapshot.selectedModels || []).slice(0, 200),
  };
  let payloadJson = JSON.stringify(boundedSnapshot);
  if (payloadJson.length > 190_000) {
    boundedSnapshot = {
      ...boundedSnapshot,
      selectedModels: boundedSnapshot.selectedModels.slice(0, 120),
    };
    payloadJson = JSON.stringify(boundedSnapshot);
  }
  const ref = doc(db, 'owner_preferences', 'model_locks');
  const batch = writeBatch(db);
  batch.set(ref, {
    version: 1,
    payloadJson,
    lockedProvidersCount: boundedSnapshot.providerPrefs.filter((p) => p.userLockedModels).length,
    lockedAgentsCount: boundedSnapshot.agentLocks.filter((a) => a.assignmentLockedByOwner).length,
    updatedAt: boundedSnapshot.updatedAt,
    ownerUid: user.uid,
    syncedAt: serverTimestamp(),
  });
  try {
    await batch.commit();
    return boundedSnapshot.updatedAt;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'owner_preferences/model_locks');
    throw error;
  }
}

export async function loadModelLocksFromFirestore(): Promise<ModelLocksSnapshot | null> {
  if (!db || !auth) return null;
  const user = auth.currentUser;
  if (!isVerifiedOwnerUser(user)) return null;
  try {
    const snap = await getDocFromServer(doc(db, 'owner_preferences', 'model_locks'));
    if (!snap.exists()) return null;
    const d = snap.data();
    if (typeof d.payloadJson !== 'string') return null;
    const parsed = JSON.parse(d.payloadJson) as ModelLocksSnapshot;
    if (!parsed || !Array.isArray(parsed.agentLocks) || !Array.isArray(parsed.providerPrefs)) {
      return null;
    }
    return parsed;
  } catch (error) {
    console.warn('Model locks read skipped:', error instanceof Error ? error.message : error);
    return null;
  }
}
