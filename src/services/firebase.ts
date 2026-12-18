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
  getDocFromServer,
  getDocs,
  getFirestore,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import type {
  FootballFixture,
  MatchPrediction,
  OddsCombination,
  PublicDashboardPayload,
} from '../types/pitch';
import { sanitizePublicCopy } from '../utils/formatting';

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
export const db = app ? getFirestore(app, firebaseConfig.firestoreDatabaseId || '(default)') : null;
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

export async function testFirestoreConnection(): Promise<boolean> {
  if (!db) return false;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.warn('Firestore appears offline or unreachable.');
    }
    return false;
  }
}

function clampStr(val: unknown, maxLen: number, fallback = ''): string {
  const s = typeof val === 'string' ? val : fallback;
  return s.length <= maxLen ? s : s.slice(0, maxLen);
}

function safeDocId(rawId: string): string {
  const cleaned = rawId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  return cleaned || `doc_${Date.now()}`;
}

export interface CloudSyncSummary {
  syncedAtIso: string;
  predictionsSynced: number;
  combinationsSynced: number;
  fixturesSynced: number;
}

export async function syncPublicDashboardToFirestore(
  payload: PublicDashboardPayload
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

  // Keep verified predictions (bounded to 120 most recent/active so sync is fast & quota-friendly)
  const verifiedPreds = payload.predictions
    .filter(
      (p) =>
        p.verificationStatus === 'VERIFIED' &&
        Number.isFinite(p.decimalOdds) &&
        p.decimalOdds >= 1.44 &&
        p.decimalOdds <= 2.25
    )
    .sort((a, b) => b.kickoffIso.localeCompare(a.kickoffIso))
    .slice(0, 120);

  const activePredIds = new Set(verifiedPreds.map((p) => safeDocId(p.id)));
  const activeComboIds = new Set(payload.combinations.slice(0, 48).map((c) => safeDocId(c.id)));

  // Prune stale PENDING predictions / PENDING combos in Firestore so retired slates don't linger
  const staleDeletes: Array<{ col: string; id: string }> = [];
  try {
    const [existingPendingPreds, existingPendingCombos] = await Promise.all([
      getDocs(
        query(
          collection(db, 'public_predictions'),
          where('settlementStatus', '==', 'PENDING'),
          limit(150)
        )
      ),
      getDocs(
        query(
          collection(db, 'public_combinations'),
          where('settlementStatus', '==', 'PENDING'),
          limit(100)
        )
      ),
    ]);
    for (const d of existingPendingPreds.docs) {
      if (!activePredIds.has(d.id)) {
        staleDeletes.push({ col: 'public_predictions', id: d.id });
      }
    }
    for (const d of existingPendingCombos.docs) {
      if (!activeComboIds.has(d.id)) {
        staleDeletes.push({ col: 'public_combinations', id: d.id });
      }
    }
  } catch {
    // non-fatal if initial cleanup query returns empty
  }

  const fixtureIdsNeeded = new Set(verifiedPreds.map((p) => p.fixtureId));
  const fixturesToSync = payload.fixtures
    .filter((f) => fixtureIdsNeeded.has(f.id))
    .slice(0, 100);
  const combosToSync = payload.combinations.slice(0, 48);

  type BatchOp =
    | { kind: 'set'; path: string; id: string; data: Record<string, unknown> }
    | { kind: 'delete'; path: string; id: string };

  const ops: BatchOp[] = [];

  for (const del of staleDeletes) {
    ops.push({ kind: 'delete', path: del.col, id: del.id });
  }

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
        homeTeam: clampStr(fx.homeTeam, 128, 'Home'),
        awayTeam: clampStr(fx.awayTeam, 128, 'Away'),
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

  for (const p of verifiedPreds) {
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
        criticPasses: typeof p.criticPasses === 'number' ? p.criticPasses : 10,
        criticCount: typeof p.criticCount === 'number' ? p.criticCount : 10,
        verificationStatus: 'VERIFIED',
        settlementStatus: p.settlementStatus,
        actualHomeGoals: p.actualHomeGoals ?? null,
        actualAwayGoals: p.actualAwayGoals ?? null,
        homeCrestUrl: p.homeCrestUrl ? clampStr(p.homeCrestUrl, 512) : null,
        awayCrestUrl: p.awayCrestUrl ? clampStr(p.awayCrestUrl, 512) : null,
        ownerUid,
        syncedAt: serverTimestamp(),
        createdAt: clampStr(p.createdAt, 64, nowIso),
        updatedAt: clampStr(p.updatedAt, 64, nowIso),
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

  const settledCount = verifiedPreds.filter((p) => p.settlementStatus !== 'PENDING').length;
  ops.push({
    kind: 'set',
    path: 'public_metadata',
    id: 'current',
    data: {
      lastRunIso: payload.metadata.lastRunIso ? clampStr(payload.metadata.lastRunIso, 64) : null,
      nextRunUtc3: clampStr(payload.metadata.nextScheduledRunIso, 64, nowIso),
      scheduleTimeUtc3: clampStr(payload.metadata.scheduleTimeUtc3, 64, '00:00'),
      coverageNote: clampStr(sanitizePublicCopy(payload.metadata.coverageNote), 512),
      activeModelVersion: clampStr(payload.metadata.activeModelVersion, 64, 'v3.3-auto'),
      syncedAtIso: nowIso,
      predictionsCount: verifiedPreds.length,
      settledCount,
      combinationsCount: combosToSync.length,
      ownerUid,
      syncedAt: serverTimestamp(),
    },
  });

  // Execute in chunks of 280 ops (Firestore writeBatch max is 500)
  for (let i = 0; i < ops.length; i += 280) {
    const chunk = ops.slice(i, i + 280);
    const batch = writeBatch(db);
    for (const op of chunk) {
      const ref = doc(db, op.path, op.id);
      if (op.kind === 'delete') {
        batch.delete(ref);
      } else {
        batch.set(ref, op.data);
      }
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, chunk[0]?.path ?? 'public_metadata');
    }
  }

  return {
    syncedAtIso: nowIso,
    predictionsSynced: verifiedPreds.length,
    combinationsSynced: combosToSync.length,
    fixturesSynced: fixturesToSync.length,
  };
}

export async function loadPublicFirestoreDashboard(): Promise<Partial<PublicDashboardPayload> | null> {
  if (!db) return null;
  try {
    const [fixSnap, predSnap, comboSnap, metaSnap] = await Promise.all([
      getDocs(query(collection(db, 'public_fixtures'), limit(120))),
      getDocs(
        query(
          collection(db, 'public_predictions'),
          where('verificationStatus', '==', 'VERIFIED'),
          limit(150)
        )
      ),
      getDocs(query(collection(db, 'public_combinations'), limit(50))),
      getDocs(query(collection(db, 'public_metadata'), limit(5))),
    ]);

    const fixtures = fixSnap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Record<string, unknown>),
    })) as FootballFixture[];
    const predictions = predSnap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Record<string, unknown>),
    })) as MatchPrediction[];
    const combinations = comboSnap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Record<string, unknown>),
    })) as OddsCombination[];
    const metaDoc = metaSnap.docs[0]?.data() as Record<string, unknown> | undefined;

    if (fixtures.length === 0 && predictions.length === 0 && combinations.length === 0) {
      return null;
    }

    return {
      fixtures,
      predictions,
      combinations,
      metadata: metaDoc
        ? {
            lastRunIso: typeof metaDoc.lastRunIso === 'string' ? metaDoc.lastRunIso : null,
            nextScheduledRunIso:
              typeof metaDoc.nextRunUtc3 === 'string'
                ? metaDoc.nextRunUtc3
                : new Date().toISOString(),
            scheduleTimeUtc3:
              typeof metaDoc.scheduleTimeUtc3 === 'string' ? metaDoc.scheduleTimeUtc3 : '00:00',
            coverageNote:
              typeof metaDoc.coverageNote === 'string'
                ? sanitizePublicCopy(metaDoc.coverageNote)
                : 'Coverage includes major domestic divisions and continental tournaments.',
            supportedLeagues: [],
            activeModelVersion:
              typeof metaDoc.activeModelVersion === 'string'
                ? metaDoc.activeModelVersion
                : 'v3.3-auto',
          }
        : undefined,
    };
  } catch (error) {
    console.warn('Firestore public read skipped or empty:', error);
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
