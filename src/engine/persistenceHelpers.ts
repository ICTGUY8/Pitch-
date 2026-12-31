import {
  isSpecialCombination,
  mergeByIdPreferSettled,
  mergePostMortemLessons,
} from './footballDataHelpers';
import type {
  FootballFixture,
  MatchPrediction,
  OddsCombination,
  PlayerAttackerPrediction,
  PlayerCardPrediction,
  PostMortemLesson,
  PostMortemMarket,
} from '../types/pitch';

export type FirestoreRestValue = {
  nullValue?: null;
  booleanValue?: boolean;
  integerValue?: string | number;
  doubleValue?: number;
  timestampValue?: string;
  stringValue?: string;
  arrayValue?: { values?: FirestoreRestValue[] };
  mapValue?: { fields?: Record<string, FirestoreRestValue> };
};

export type FirestoreRestDocument = {
  name?: string;
  fields?: Record<string, FirestoreRestValue>;
  createTime?: string;
  updateTime?: string;
};

/**
 * Decodes a single Firestore v1 REST API TypedValue into plain JavaScript data.
 */
export function decodeFirestoreValue(val: FirestoreRestValue | undefined | null): unknown {
  if (!val || typeof val !== 'object') return null;
  if ('nullValue' in val) return null;
  if ('booleanValue' in val) return Boolean(val.booleanValue);
  if ('integerValue' in val) {
    const n = Number(val.integerValue);
    return Number.isFinite(n) ? n : 0;
  }
  if ('doubleValue' in val) {
    const n = Number(val.doubleValue);
    return Number.isFinite(n) ? n : 0;
  }
  if ('timestampValue' in val) return String(val.timestampValue ?? '');
  if ('stringValue' in val) return String(val.stringValue ?? '');
  if ('arrayValue' in val) {
    const arr = val.arrayValue?.values;
    return Array.isArray(arr) ? arr.map((item) => decodeFirestoreValue(item)) : [];
  }
  if ('mapValue' in val) {
    const fields = val.mapValue?.fields;
    if (!fields || typeof fields !== 'object') return {};
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = decodeFirestoreValue(v);
    }
    return out;
  }
  return null;
}

/**
 * Decodes a Firestore v1 REST document into a plain record with resolved `id`.
 */
export function decodeFirestoreDocument<T = Record<string, unknown>>(
  doc: FirestoreRestDocument | null | undefined
): (T & { id: string }) | null {
  if (!doc || !doc.fields || typeof doc.fields !== 'object') return null;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(doc.fields)) {
    if (k === 'ownerUid' || k === 'syncedAt') continue;
    out[k] = decodeFirestoreValue(v);
  }
  const pathId = typeof doc.name === 'string' ? doc.name.split('/').pop() || '' : '';
  const id = typeof out.id === 'string' && out.id.trim() ? out.id.trim() : pathId;
  if (!id) return null;
  out.id = id;
  return out as T & { id: string };
}

/**
 * Retains ALL verified settled match predictions permanently without arbitrary small caps,
 * while keeping pending and diagnostic rejected slices neatly bounded.
 */
export function prioritizePredictionsUnlimitedSettled(
  predictions: MatchPrediction[]
): MatchPrediction[] {
  const byId = new Map<string, MatchPrediction>();
  for (const p of predictions) {
    if (!p?.id) continue;
    const prev = byId.get(p.id);
    if (!prev) {
      byId.set(p.id, p);
      continue;
    }
    const prevSettled = prev.settlementStatus !== 'PENDING';
    const nextSettled = p.settlementStatus !== 'PENDING';
    if (nextSettled && !prevSettled) {
      byId.set(p.id, p);
    } else if (prevSettled === nextSettled && (p.updatedAt || '') >= (prev.updatedAt || '')) {
      byId.set(p.id, p);
    }
  }
  const unique = Array.from(byId.values()).sort((a, b) =>
    (b.kickoffIso || '').localeCompare(a.kickoffIso || '')
  );
  const settledVerified = unique.filter(
    (p) => p.verificationStatus === 'VERIFIED' && p.settlementStatus !== 'PENDING'
  );
  const activePending = unique
    .filter((p) => p.verificationStatus === 'VERIFIED' && p.settlementStatus === 'PENDING')
    .slice(0, 240);
  const rejected = unique
    .filter((p) => p.verificationStatus !== 'VERIFIED')
    .slice(0, 120);
  return [...activePending, ...settledVerified, ...rejected].sort((a, b) =>
    (b.kickoffIso || '').localeCompare(a.kickoffIso || '')
  );
}

/**
 * Retains ALL settled verified player predictions (Cards, Score/Assist, 2+ Shots on Target)
 * permanently without truncating older settled history behind a 120-item global slice.
 */
export function prioritizePlayerPicksUnlimitedSettled<
  T extends {
    id: string;
    verificationStatus: string;
    settlementStatus: string;
    lineupStatus?: string;
    kickoffIso?: string;
    updatedAt?: string;
  },
>(picks: T[], maxPending = 260): T[] {
  const merged = mergeByIdPreferSettled([], picks)
    .filter((p) => p.lineupStatus !== 'SUPERSEDED' || p.settlementStatus !== 'PENDING')
    .sort((a, b) => (b.kickoffIso || '').localeCompare(a.kickoffIso || ''));

  const settledVerified = merged.filter(
    (p) =>
      p.verificationStatus === 'VERIFIED' &&
      p.settlementStatus !== 'PENDING' &&
      p.lineupStatus !== 'SUPERSEDED'
  );
  const activePending = merged
    .filter(
      (p) =>
        p.verificationStatus === 'VERIFIED' &&
        p.settlementStatus === 'PENDING' &&
        p.lineupStatus !== 'SUPERSEDED'
    )
    .slice(0, maxPending);

  return [...activePending, ...settledVerified].sort((a, b) =>
    (b.kickoffIso || '').localeCompare(a.kickoffIso || '')
  );
}

export function prioritizeCombinationsUnlimitedSettled(
  combinations: OddsCombination[],
  maxPending = 100
): OddsCombination[] {
  const merged = mergeByIdPreferSettled(
    [],
    combinations.filter((c) => isSpecialCombination(c))
  ).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));

  const settled = merged.filter((c) => c.settlementStatus !== 'PENDING');
  const pending = merged.filter((c) => c.settlementStatus === 'PENDING').slice(0, maxPending);
  return [...pending, ...settled].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
}

/**
 * Ensures fixtures referenced by any saved prediction or settled result are NEVER evicted,
 * and prioritizes Today (UTC+3) and Yesterday finished fixtures ahead of Tomorrow's horizon
 * so high-volume future schedules never displace today's playable slate or settlement/form pool.
 */
export function prioritizeFixturesForPersistence(
  fixtures: FootballFixture[],
  referencedFixtureIds: Set<string>,
  maxUnreferenced = 500,
  referenceNowMs = Date.now()
): FootballFixture[] {
  const byId = new Map<string, FootballFixture>();
  const rank = (status: string) =>
    status === 'FINISHED' ? 4 : status === 'LIVE' ? 3 : status === 'SCHEDULED' ? 2 : 1;

  for (const fx of fixtures) {
    if (!fx?.id) continue;
    const prev = byId.get(fx.id);
    if (!prev) {
      byId.set(fx.id, fx);
      continue;
    }
    const prevRank = rank(prev.matchStatus);
    const nextRank = rank(fx.matchStatus);
    if (
      nextRank > prevRank ||
      (nextRank === prevRank && (fx.updatedAt || '') >= (prev.updatedAt || ''))
    ) {
      byId.set(fx.id, fx);
    }
  }

  const utc3OffsetMs = 3 * 3_600_000;
  const toUtc3Date = (ms: number) => new Date(ms + utc3OffsetMs).toISOString().slice(0, 10);
  const todayUtc3 = toUtc3Date(referenceNowMs);
  const yesterdayUtc3 = toUtc3Date(referenceNowMs - 86_400_000);

  const retentionBucket = (fx: FootballFixture): number => {
    const koMs = fx.kickoffEpochMs || Date.parse(fx.kickoffIso || '') || 0;
    const fxDate = koMs > 0 ? toUtc3Date(koMs) : todayUtc3;
    if (fxDate === todayUtc3) return 4; // Always keep Today's playable & live slate
    if (fxDate === yesterdayUtc3 && fx.matchStatus === 'FINISHED') return 3; // Keep Yesterday FT for settlement & form
    if (fxDate > todayUtc3) return 2; // Tomorrow / upcoming horizon
    if (fx.matchStatus === 'FINISHED') return 1; // Older finished for form history
    return 0;
  };

  const all = Array.from(byId.values());
  const referenced = all.filter((f) => referencedFixtureIds.has(f.id));
  const unreferenced = all
    .filter((f) => !referencedFixtureIds.has(f.id))
    .sort((a, b) => {
      const ba = retentionBucket(a);
      const bb = retentionBucket(b);
      if (bb !== ba) return bb - ba;
      return (b.kickoffIso || '').localeCompare(a.kickoffIso || '');
    })
    .slice(0, maxUnreferenced);

  return [...referenced, ...unreferenced].sort((a, b) =>
    (b.kickoffIso || '').localeCompare(a.kickoffIso || '')
  );
}

const ALL_POST_MORTEM_MARKETS: PostMortemMarket[] = [
  'OVER_2_5',
  'BTTS_YES',
  'PLAYER_CARD',
  'SHOTS_ON_TARGET_2_PLUS',
];

/**
 * Deduplicates and compacts Post-Mortem lessons evenly across all 4 active markets so high-volume
 * match markets can never crowd out Player Cards or 2+ Shots on Target lessons.
 */
export function compactPostMortemLessonsBalanced(
  incoming: PostMortemLesson[],
  existing: PostMortemLesson[],
  maxTotal = 150,
  minPerMarket = 22
): PostMortemLesson[] {
  const deduped = mergePostMortemLessons(incoming, existing, Math.max(maxTotal * 3, 450));
  if (deduped.length <= maxTotal) return deduped;

  const pickedIds = new Set<string>();
  const kept: PostMortemLesson[] = [];

  for (const mkt of ALL_POST_MORTEM_MARKETS) {
    let count = 0;
    for (const lesson of deduped) {
      if (lesson.market !== mkt) continue;
      if (count >= minPerMarket) break;
      if (!pickedIds.has(lesson.id)) {
        pickedIds.add(lesson.id);
        kept.push(lesson);
        count++;
      }
    }
  }

  for (const lesson of deduped) {
    if (kept.length >= maxTotal) break;
    if (!pickedIds.has(lesson.id)) {
      pickedIds.add(lesson.id);
      kept.push(lesson);
    }
  }

  return kept.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
}

export type SyncEntityKind = 'fx' | 'pred' | 'card' | 'att' | 'combo';

export function buildRecordSyncFingerprint(kind: SyncEntityKind, item: Record<string, unknown>): string {
  const updatedAt = String(item.updatedAt ?? '');
  if (kind === 'fx') {
    return [
      item.matchStatus ?? '',
      item.homeGoals ?? '',
      item.awayGoals ?? '',
      item.homeCrestUrl ?? '',
      item.awayCrestUrl ?? '',
      updatedAt,
    ].join('|');
  }
  if (kind === 'pred') {
    return [
      item.verificationStatus ?? '',
      item.settlementStatus ?? '',
      item.actualHomeGoals ?? '',
      item.actualAwayGoals ?? '',
      item.homeCrestUrl ?? '',
      item.awayCrestUrl ?? '',
      updatedAt,
    ].join('|');
  }
  if (kind === 'card') {
    return [
      item.verificationStatus ?? '',
      item.settlementStatus ?? '',
      item.settledCardType ?? '',
      item.lineupStatus ?? '',
      item.confirmedStarter ?? '',
      item.playerPhotoUrl ?? '',
      updatedAt,
    ].join('|');
  }
  if (kind === 'att') {
    return [
      item.verificationStatus ?? '',
      item.settlementStatus ?? '',
      item.settledOutcomeType ?? '',
      item.actualShotsOnTarget ?? '',
      item.lineupStatus ?? '',
      item.confirmedStarter ?? '',
      item.playerPhotoUrl ?? '',
      updatedAt,
    ].join('|');
  }
  return [item.verificationStatus ?? '', item.settlementStatus ?? '', item.selectionCount ?? '', updatedAt].join('|');
}

export function selectDeltaRecordsForCloudSync<T extends { id: string }>(
  kind: SyncEntityKind,
  items: T[],
  manifest: Record<string, string>,
  forceFull = false
): {
  toSync: T[];
  skippedCount: number;
  updatedFingerprints: Record<string, string>;
} {
  const toSync: T[] = [];
  const updatedFingerprints: Record<string, string> = {};
  let skippedCount = 0;

  for (const item of items) {
    if (!item?.id) continue;
    const fp = buildRecordSyncFingerprint(kind, item as unknown as Record<string, unknown>);
    const key = `${kind}:${item.id}`;
    updatedFingerprints[key] = fp;
    if (!forceFull && manifest[key] === fp) {
      skippedCount++;
      continue;
    }
    toSync.push(item);
  }

  return { toSync, skippedCount, updatedFingerprints };
}

export function mergePublicCollectionsPreferSettled(input: {
  localFixtures: FootballFixture[];
  incomingFixtures: FootballFixture[];
  localPredictions: MatchPrediction[];
  incomingPredictions: MatchPrediction[];
  localCards: PlayerCardPrediction[];
  incomingCards: PlayerCardPrediction[];
  localAttackers: PlayerAttackerPrediction[];
  incomingAttackers: PlayerAttackerPrediction[];
  localCombinations: OddsCombination[];
  incomingCombinations: OddsCombination[];
}): {
  fixtures: FootballFixture[];
  predictions: MatchPrediction[];
  cardPredictions: PlayerCardPrediction[];
  attackerPredictions: PlayerAttackerPrediction[];
  combinations: OddsCombination[];
} {
  const predictions = prioritizePredictionsUnlimitedSettled(
    mergeByIdPreferSettled(input.localPredictions, input.incomingPredictions)
  );
  const cardPredictions = prioritizePlayerPicksUnlimitedSettled(
    mergeByIdPreferSettled(input.localCards, input.incomingCards)
  );
  const attackerPredictions = prioritizePlayerPicksUnlimitedSettled(
    mergeByIdPreferSettled(input.localAttackers, input.incomingAttackers)
  );
  const combinations = prioritizeCombinationsUnlimitedSettled(
    mergeByIdPreferSettled(
      input.localCombinations.filter(isSpecialCombination),
      input.incomingCombinations.filter(isSpecialCombination)
    )
  );

  const referencedIds = new Set<string>([
    ...predictions.map((p) => p.fixtureId),
    ...cardPredictions.map((c) => c.fixtureId),
    ...attackerPredictions.map((a) => a.fixtureId),
  ]);
  const fixtures = prioritizeFixturesForPersistence(
    [...input.localFixtures, ...input.incomingFixtures],
    referencedIds
  );

  return {
    fixtures,
    predictions,
    cardPredictions,
    attackerPredictions,
    combinations,
  };
}

/**
 * Keeps Firestore `public_predictions` writes strictly compliant with unchanged `firestore.rules`
 * (`market in ['OVER_2_5', 'BTTS_YES']`). Stage 2 1X2 predictions remain served via backend API & state.
 */
export function filterFirestorePublicPredictions(
  predictions: MatchPrediction[]
): MatchPrediction[] {
  return predictions
    .filter(
      (p) =>
        p.verificationStatus === 'VERIFIED' &&
        (p.market === 'OVER_2_5' || p.market === 'BTTS_YES') &&
        Number.isFinite(p.decimalOdds)
    )
    .sort((a, b) => b.kickoffIso.localeCompare(a.kickoffIso));
}
