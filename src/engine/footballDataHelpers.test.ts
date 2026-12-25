import assert from 'node:assert/strict';
import test from 'node:test';
import { mergePostMortemMemory } from './footballDataHelpers.js';
import type { PostMortemState } from '../types/pitch.js';

function makeBaseMemory(overrides: Partial<PostMortemState> = {}): PostMortemState {
  return {
    lastAnalyzedIso: '2026-12-24T10:00:00Z',
    analyzedPredictionIds: ['pred_1'],
    over25WinSignals: [],
    over25LossWarnings: [],
    bttsWinSignals: [],
    bttsLossWarnings: [],
    lessons: [],
    calibrationHistory: [],
    lastSummary: 'Baseline summary',
    ...overrides,
  };
}

test('mergePostMortemMemory preserves and picks newer structuredMemory and calibrationFit', () => {
  const local = makeBaseMemory({
    structuredMemory: {
      byCompetition: [{ key: 'Premier League', wins: 6, losses: 2, total: 8, hitRate: 0.75 }],
      byMarket: [],
      byOddsBand: [],
      byStatsBasis: [],
      byPricingSource: [],
      byXgBand: [],
      activeRules: [
        {
          id: 'rule_1',
          scope: 'STATS_BASIS',
          targetKey: 'NONE',
          action: 'BLOCK',
          hitRate: 0.2,
          sampleSize: 10,
          probPenalty: 0.08,
          reason: 'Low historical yield',
        },
      ],
      updatedAt: '2026-12-24T12:00:00Z',
    },
    calibrationFit: {
      logitScale: 0.85,
      sampleSize: 40,
      meanPredictedBefore: 0.64,
      meanPredictedAfter: 0.61,
      actualHitRate: 0.60,
      brierBefore: 0.24,
      brierAfter: 0.22,
      updatedAt: '2026-12-24T12:00:00Z',
    },
  });

  // Cloud missing structuredMemory & calibrationFit must NEVER erase local learned state
  const mergedWithoutCloudFields = mergePostMortemMemory(local, {
    lastAnalyzedIso: '2026-12-24T14:00:00Z',
    analyzedPredictionIds: ['pred_2'],
    lessons: [],
  });
  assert.equal(mergedWithoutCloudFields.structuredMemory?.activeRules.length, 1);
  assert.equal(mergedWithoutCloudFields.calibrationFit?.logitScale, 0.85);
  assert.ok(mergedWithoutCloudFields.analyzedPredictionIds.includes('pred_1'));
  assert.ok(mergedWithoutCloudFields.analyzedPredictionIds.includes('pred_2'));

  // Newer cloud structuredMemory & calibrationFit replace older local versions
  const mergedWithNewerCloud = mergePostMortemMemory(local, {
    lastAnalyzedIso: '2026-12-24T16:00:00Z',
    structuredMemory: {
      byCompetition: [],
      byMarket: [],
      byOddsBand: [],
      byStatsBasis: [],
      byPricingSource: [],
      byXgBand: [],
      activeRules: [
        {
          id: 'rule_2',
          scope: 'COMPETITION',
          targetKey: 'Ligue 2',
          action: 'PENALIZE',
          hitRate: 0.3,
          sampleSize: 12,
          probPenalty: 0.05,
          reason: 'Underperforming second tier',
        },
      ],
      updatedAt: '2026-12-24T16:00:00Z',
    },
    calibrationFit: {
      logitScale: 0.91,
      sampleSize: 55,
      meanPredictedBefore: 0.63,
      meanPredictedAfter: 0.61,
      actualHitRate: 0.61,
      brierBefore: 0.23,
      brierAfter: 0.21,
      updatedAt: '2026-12-24T16:00:00Z',
    },
  });
  assert.equal(mergedWithNewerCloud.structuredMemory?.activeRules[0]?.id, 'rule_2');
  assert.equal(mergedWithNewerCloud.calibrationFit?.logitScale, 0.91);
});
