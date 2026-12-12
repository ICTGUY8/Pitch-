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
import firebaseConfig from '../../firebase-applet-config.json';
import type {
  FootballFixture,
  MatchPrediction,
  OddsCombination,
  PublicDashboardPayload,
} from '../types/pitch';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);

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

    const fixtures = fixSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Record<string, unknown>) })) as FootballFixture[];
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
