import { initializeApp } from 'firebase/app';
import {
  collection,
  doc,
  getDocFromServer,
  getDocs,
  getFirestore,
  limit,
  query,
  where,
} from 'firebase/firestore';
import type {
  FootballFixture,
  MatchPrediction,
  OddsCombination,
  PublicDashboardPayload,
} from '../types/pitch';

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
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path,
    authInfo: {
      userId: undefined,
      email: undefined,
      emailVerified: undefined,
      isAnonymous: undefined,
    },
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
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

export async function loadPublicFirestoreDashboard(): Promise<Partial<PublicDashboardPayload> | null> {
  if (!db) return null;
  try {
    const [fixSnap, predSnap, comboSnap, metaSnap] = await Promise.all([
      getDocs(query(collection(db, 'public_fixtures'), limit(100))),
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
            scheduleTimeUtc3: '00:00 UTC+3',
            coverageNote:
              typeof metaDoc.coverageNote === 'string'
                ? metaDoc.coverageNote
                : 'Coverage is limited to supported free-tier competitions.',
            supportedLeagues: [],
            activeModelVersion: 'v3.0-funnel',
          }
        : undefined,
    };
  } catch (error) {
    console.warn('Firestore public read skipped or empty:', error);
    return null;
  }
}
