import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { AiAgentConfig, AiModelRecord, MatchPrediction, ProviderConfig } from '../types/pitch';
import {
  buildDiagnosticPostMortemLesson,
  computeBalancedThreshold,
  computePostMortemMemoryStats,
  dedupePendingPredictionsByFixture,
  evaluatePlayerPostMortemRiskGate,
  evaluatePostMortemRiskGate,
  selectBestGoalsMarketPerFixture,
} from './postMortemEngine';
import {
  applyAutoSpreadRespectingLocks,
  buildCompatChatPayload,
  buildModelLocksSnapshot,
  buildProviderAuthHeaders,
  extractDiscoveredModelList,
  isEligibleChatModelRecord,
  isOpenRouterModelFree,
  mergeAgentsPreservingFleet,
  normalizeProviderBaseUrl,
  prioritizeModelsForPersistence,
  reconcileModelLocksSnapshot,
  resolveEffectiveBaseUrl,
  shouldBootstrapRediscoverProvider,
  shouldBootstrapUpdateAgent,
} from './providerHelpers';
import {
  buildDefaultApiAnythingConfig,
  buildSafeApiAnythingArgs,
  summarizeApiAnythingOutput,
  validateApiAnythingRule,
} from './apiAnythingAdapter';

function makePred(overrides: Partial<MatchPrediction> = {}): MatchPrediction {
  return {
    id: overrides.id ?? 'pred_1',
    fixtureId: overrides.fixtureId ?? 'fx_1',
    homeTeam: overrides.homeTeam ?? 'Arsenal',
    awayTeam: overrides.awayTeam ?? 'Chelsea',
    competition: overrides.competition ?? 'Premier League',
    kickoffIso: overrides.kickoffIso ?? '2026-12-25T15:00:00Z',
    matchDateUtc3: overrides.matchDateUtc3 ?? '2026-12-25',
    market: overrides.market ?? 'OVER_2_5',
    over25Probability: overrides.over25Probability ?? 0.62,
    bttsProbability: overrides.bttsProbability ?? 0.59,
    selectedProbability: overrides.selectedProbability ?? 0.62,
    expectedHomeGoals: overrides.expectedHomeGoals ?? 1.9,
    expectedAwayGoals: overrides.expectedAwayGoals ?? 1.4,
    expectedTotalGoals: overrides.expectedTotalGoals ?? 3.3,
    decimalOdds: overrides.decimalOdds ?? 1.72,
    hasLiveBookmakerOdds: overrides.hasLiveBookmakerOdds ?? true,
    edgeValue: overrides.edgeValue ?? 0.066,
    confidenceScore: overrides.confidenceScore ?? 0.72,
    modelVersion: 'v2',
    dataSource: 'test',
    supportingEvidence: '',
    contradictoryEvidence: '',
    agentVerdictSummary: '',
    shortReason: '',
    h2hSummary: '',
    homeForm: overrides.homeForm ?? 'WWDLW',
    awayForm: overrides.awayForm ?? 'WDLWW',
    verificationStatus: overrides.verificationStatus ?? 'VERIFIED',
    rejectionReason: null,
    settlementStatus: overrides.settlementStatus ?? 'PENDING',
    actualHomeGoals: null,
    actualAwayGoals: null,
    statsBasis: overrides.statsBasis ?? 'LEAGUE_STANDINGS',
    competitionTier: overrides.competitionTier ?? 1,
    publishedBeforeKickoff: overrides.publishedBeforeKickoff ?? true,
    wasRetroactiveReplay: overrides.wasRetroactiveReplay ?? false,
    createdAt: overrides.createdAt ?? '2026-12-25T00:00:00Z',
    updatedAt: overrides.updatedAt ?? '2026-12-25T00:00:00Z',
    ...overrides,
  };
}

describe('Single market per fixture selection & deduping', () => {
  it('selects strictly ONE goals market per fixture using higher composite score + edge', () => {
    const over = makePred({
      id: 'fx_1_over',
      fixtureId: 'fx_1',
      market: 'OVER_2_5',
      selectedProbability: 0.61,
      edgeValue: 0.04,
      confidenceScore: 0.68,
    });
    const btts = makePred({
      id: 'fx_1_btts',
      fixtureId: 'fx_1',
      market: 'BTTS_YES',
      selectedProbability: 0.65,
      edgeValue: 0.09,
      confidenceScore: 0.75,
    });
    const other = makePred({
      id: 'fx_2_over',
      fixtureId: 'fx_2',
      market: 'OVER_2_5',
    });

    const selected = selectBestGoalsMarketPerFixture([over, btts, other]);
    assert.equal(selected.length, 2);
    const fx1 = selected.find((p) => p.fixtureId === 'fx_1');
    assert.equal(fx1?.market, 'BTTS_YES');
  });

  it('dedupes duplicate pending picks on the same fixture while preserving settled history', () => {
    const p1 = makePred({ id: 'p1', fixtureId: 'fx_10', market: 'OVER_2_5', selectedProbability: 0.6, edgeValue: 0.02 });
    const p2 = makePred({ id: 'p2', fixtureId: 'fx_10', market: 'BTTS_YES', selectedProbability: 0.66, edgeValue: 0.08 });
    const s1 = makePred({ id: 's1', fixtureId: 'fx_99', market: 'OVER_2_5', settlementStatus: 'WON' });
    const s2 = makePred({ id: 's2', fixtureId: 'fx_99', market: 'BTTS_YES', settlementStatus: 'LOST' });
    const stalePending = makePred({ id: 'p3', fixtureId: 'fx_99', market: 'OVER_2_5', settlementStatus: 'PENDING' });

    const out = dedupePendingPredictionsByFixture([p1, p2, s1, s2, stalePending]);
    assert.equal(out.filter((p) => p.fixtureId === 'fx_10').length, 1);
    assert.equal(out.find((p) => p.fixtureId === 'fx_10')?.id, 'p2');
    // Both settled rows preserved; stale duplicate pending on fx_99 removed
    assert.equal(out.filter((p) => p.fixtureId === 'fx_99' && p.settlementStatus !== 'PENDING').length, 2);
    assert.equal(out.filter((p) => p.fixtureId === 'fx_99' && p.settlementStatus === 'PENDING').length, 0);
  });
});

describe('Balanced Win/Loss Post-Mortem Calibration & Risk Gates', () => {
  it('raises threshold aggressively after a losing streak of 3+', () => {
    const samples = [
      { won: false, prob: 0.56, kickoffIso: '2026-12-24T12:00:00Z' },
      { won: false, prob: 0.55, kickoffIso: '2026-12-23T12:00:00Z' },
      { won: false, prob: 0.54, kickoffIso: '2026-12-22T12:00:00Z' },
      { won: false, prob: 0.53, kickoffIso: '2026-12-21T12:00:00Z' },
      { won: true, prob: 0.58, kickoffIso: '2026-12-20T12:00:00Z' },
    ];
    const cal = computeBalancedThreshold(samples, 0.52, { minFloor: 0.5, autoCeiling: 0.7 });
    assert.ok(cal.nextThreshold > 0.52, `expected threshold increase, got ${cal.nextThreshold}`);
    assert.equal(cal.recentLosingStreak, 4);
    assert.ok(cal.changed);
  });

  it('keeps strong hit rate calibrated above floor and respects higher manual owner threshold', () => {
    const wins = Array.from({ length: 8 }, (_, i) => ({
      won: true,
      prob: 0.56,
      kickoffIso: `2026-12-${String(20 - i).padStart(2, '0')}T12:00:00Z`,
    }));
    const cal = computeBalancedThreshold(wins, 0.75, { minFloor: 0.5, autoCeiling: 0.7 });
    assert.ok(cal.nextThreshold <= 0.75 && cal.nextThreshold >= 0.5);
  });

  it('clamps stuck legacy thresholds down to 58% when clampToAutoCeiling is enabled', () => {
    const losses = Array.from({ length: 6 }, (_, i) => ({
      won: false,
      prob: 0.57,
      kickoffIso: `2026-12-${String(24 - i).padStart(2, '0')}T12:00:00Z`,
    }));
    const cal = computeBalancedThreshold(losses, 0.7, {
      minFloor: 0.5,
      autoCeiling: 0.58,
      clampToAutoCeiling: true,
    });
    assert.equal(cal.nextThreshold, 0.58);
    assert.equal(cal.changed, true);
  });

  it('creates BLOCK rules for repeat losing leagues and enforces penalty on minor fair-model picks', () => {
    const history: MatchPrediction[] = [
      ...Array.from({ length: 5 }, (_, i) =>
        makePred({
          id: `trap_${i}`,
          fixtureId: `trap_fx_${i}`,
          competition: 'Trap League',
          settlementStatus: i === 0 ? 'WON' : 'LOST',
          hasLiveBookmakerOdds: false,
        })
      ),
      ...Array.from({ length: 4 }, (_, i) =>
        makePred({
          id: `weak_${i}`,
          fixtureId: `weak_fx_${i}`,
          competition: 'Weak League',
          settlementStatus: i === 0 ? 'WON' : 'LOST',
          hasLiveBookmakerOdds: true,
        })
      ),
    ];

    const mem = computePostMortemMemoryStats(history);
    const blockRule = mem.activeRules.find((r) => r.targetKey === 'Trap League');
    assert.equal(blockRule?.action, 'BLOCK');

    const penRule = mem.activeRules.find((r) => r.targetKey === 'Weak League');
    assert.equal(penRule?.action, 'PENALIZE');

    const blockedEval = evaluatePostMortemRiskGate(
      makePred({ competition: 'Trap League' }),
      mem
    );
    assert.equal(blockedEval.hardBlocked, true);

    const minorFairEval = evaluatePostMortemRiskGate(
      makePred({
        competition: 'Friendly Cup',
        competitionTier: 4,
        hasLiveBookmakerOdds: false,
        expectedTotalGoals: 4.5,
        selectedProbability: 0.84,
      }),
      mem
    );
    assert.equal(minorFairEval.hardBlocked, false);
    assert.ok(minorFairEval.totalPenalty >= 0.07);
    assert.ok(minorFairEval.effectiveProbability < 0.78);
  });

  it('upgrades critic bar from 7 to 8 when 7/10 picks trail, enforces XG_BAND & player rules, and formats quantitative fallback lessons', () => {
    const goals: MatchPrediction[] = [
      ...Array.from({ length: 6 }, (_, i) =>
        makePred({
          id: `c7_${i}`,
          fixtureId: `c7_fx_${i}`,
          criticPasses: 7,
          criticCount: 10,
          expectedTotalGoals: 4.4,
          settlementStatus: i === 0 ? 'WON' : 'LOST',
        })
      ),
      ...Array.from({ length: 6 }, (_, i) =>
        makePred({
          id: `c9_${i}`,
          fixtureId: `c9_fx_${i}`,
          criticPasses: 9,
          criticCount: 10,
          expectedTotalGoals: 3.1,
          settlementStatus: i < 5 ? 'WON' : 'LOST',
        })
      ),
    ];
    const cards = Array.from({ length: 6 }, (_, i) => ({
      id: `pc_${i}`,
      competition: 'Cold Booking League',
      verificationStatus: 'VERIFIED' as const,
      publishedBeforeKickoff: true,
      lineupStatus: 'CONFIRMED' as const,
      settlementStatus: i === 0 ? ('WON' as const) : ('LOST' as const),
    })) as unknown as Parameters<typeof computePostMortemMemoryStats>[1];

    const mem = computePostMortemMemoryStats(goals, cards, []);
    assert.equal(mem.recommendedMinCriticPasses, 8);
    assert.ok(mem.activeRules.some((r) => r.scope === 'XG_BAND' && r.targetKey === '4.0+'));
    assert.ok(
      mem.playerActiveRules?.some(
        (r) => r.scope === 'PLAYER_COMPETITION' && r.targetKey === 'Cold Booking League' && r.action === 'BLOCK'
      )
    );

    const playerGate = evaluatePlayerPostMortemRiskGate('Cold Booking League', 0.62, mem);
    assert.equal(playerGate.hardBlocked, true);

    const eplAttackers = Array.from({ length: 12 }, (_, i) => ({
      id: `att_epl_${i}`,
      competition: 'ENGLAND: Premier League',
      marketType: 'SHOTS_ON_TARGET_2_PLUS' as const,
      verificationStatus: 'VERIFIED' as const,
      publishedBeforeKickoff: true,
      lineupStatus: 'CONFIRMED' as const,
      settlementStatus: 'LOST' as const,
    })) as unknown as Parameters<typeof computePostMortemMemoryStats>[2];
    const memIsolated = computePostMortemMemoryStats(goals, [], eplAttackers);
    const eplCardGate = evaluatePlayerPostMortemRiskGate('ENGLAND: Premier League', 0.59, memIsolated, 'PLAYER_CARD');
    assert.equal(eplCardGate.hardBlocked, false);
    assert.equal(eplCardGate.totalPenalty, 0);

    const diag = buildDiagnosticPostMortemLesson({
      marketLabel: 'Over 2.5 Goals',
      competition: 'Premier League',
      won: false,
      modelProb: 0.64,
      decimalOdds: 1.85,
      expectedTotalGoals: 3.4,
      actualTotalGoals: 1,
      criticPasses: 7,
      criticCount: 10,
      statsBasis: 'LEAGUE_STANDINGS',
    });
    assert.match(diag, /xG 3\.40 vs FT 1/);
    assert.match(diag, /7\/10 critics/);
    assert.match(diag, /LEAGUE_STANDINGS/);
  });
});

describe('Provider Helpers & Owner Lock Preservation', () => {
  it('normalizes pasted URLs and ensures owner-saved base URL beats env var', () => {
    assert.equal(
      normalizeProviderBaseUrl('https://my-proxy.example.com/v1/chat/completions/', 'CUSTOM_OPENAI'),
      'https://my-proxy.example.com/v1'
    );
    assert.equal(
      resolveEffectiveBaseUrl(
        'https://owner-chosen.example.com/v1/models',
        'https://env-override.example.com/v1',
        'ANTHROPIC'
      ),
      'https://owner-chosen.example.com/v1'
    );
    assert.equal(
      resolveEffectiveBaseUrl('', 'https://env-override.example.com/v1', 'OPENAI'),
      'https://env-override.example.com/v1'
    );
  });

  it('builds auth headers for bearer, x-api-key, custom header, and OpenRouter attribution', () => {
    const orHeaders = buildProviderAuthHeaders('OPENROUTER', 'sk-or-test');
    assert.equal(orHeaders.Authorization, 'Bearer sk-or-test');
    assert.ok(orHeaders['HTTP-Referer']);
    assert.equal(orHeaders['X-Title'], 'PitchIQ');

    const anthHeaders = buildProviderAuthHeaders('ANTHROPIC', 'sk-ant-test', {
      authMode: 'x-api-key',
    });
    assert.equal(anthHeaders['x-api-key'], 'sk-ant-test');
    assert.equal(anthHeaders['anthropic-version'], '2023-06-01');

    const customHeaders = buildProviderAuthHeaders('CUSTOM_OPENAI', 'tok-123', {
      authMode: 'custom-header',
      authHeaderName: 'X-Api-Token',
    });
    assert.equal(customHeaders['X-Api-Token'], 'tok-123');
    assert.equal(customHeaders.Authorization, undefined);
  });

  it('builds reasoning-safe payloads, extracts data/models lists, and checks OpenRouter free pricing', () => {
    const reasoningPayload = buildCompatChatPayload('openai/o3-mini', 'hello', 300, undefined);
    assert.ok('max_completion_tokens' in reasoningPayload);
    assert.ok(!('temperature' in reasoningPayload));

    assert.equal(extractDiscoveredModelList({ models: [{ id: 'a' }] }).length, 1);
    assert.equal(extractDiscoveredModelList({ data: [{ id: 'b' }, { id: 'c' }] }).length, 2);

    assert.equal(isOpenRouterModelFree({ id: 'meta-llama/llama-3:free' }), true);
    assert.equal(isOpenRouterModelFree({ id: 'x', pricing: { prompt: '0', completion: '0' } }), true);
    assert.equal(isOpenRouterModelFree({ id: 'x', pricing: { prompt: '0.001', completion: '0.002' } }), false);
  });

  it('respects assignmentLockedByOwner and userLockedModels during background bootstrap', () => {
    const model: AiModelRecord = {
      id: 'm1',
      providerId: 'p1',
      providerName: 'Anthropic',
      modelIdentifier: 'claude-3-5-sonnet',
      displayName: 'Claude 3.5',
      freeAvailable: false,
      contextCapacity: 200000,
      supportsReasoning: true,
      supportsStructuredOutput: true,
      supportsTools: true,
      available: true,
      selectedForPool: true,
      latencyMs: 100,
      lastTestedStatus: 'OK',
      createdAt: '',
      updatedAt: '',
    };
    const lockedAgent: AiAgentConfig = {
      id: 'ag1',
      agentCode: 'AGENT_05',
      name: 'Critic',
      roleGroup: 'CRITIC',
      roleDescription: '',
      assignedModelId: 'm1',
      fallbackModelId: 'm1',
      enabled: true,
      assignmentLockedByOwner: true,
      lastTaskStatus: 'IDLE',
      tasksCompleted: 0,
      createdAt: '',
      updatedAt: '',
    };
    assert.equal(
      shouldBootstrapUpdateAgent(lockedAgent, [model], new Set(['p1']), () => true),
      false
    );

    const lockedProvider: ProviderConfig = {
      id: 'p1',
      providerType: 'ANTHROPIC',
      name: 'Anthropic',
      endpoint: 'https://custom.example.com/v1',
      enabled: true,
      priority: 1,
      hasKey: true,
      maskedKeyHint: 'sk-...1234',
      status: 'CONNECTED',
      lastLatencyMs: 100,
      failureCount: 0,
      userLockedModels: true,
      createdAt: '',
      updatedAt: '',
    };
    assert.equal(shouldBootstrapRediscoverProvider(lockedProvider, 1), false);
    assert.equal(shouldBootstrapRediscoverProvider({ ...lockedProvider, userLockedModels: false }, 1), false);
    assert.equal(shouldBootstrapRediscoverProvider({ ...lockedProvider, status: 'UNTESTED', userLockedModels: false }, 0), true);
  });

  it('excludes transcription/FIM/OCR models and skips owner-locked agents during auto-spread', () => {
    assert.equal(
      isEligibleChatModelRecord({
        available: true,
        modelIdentifier: 'cohere-transcribe-03-2026',
        displayName: 'cohere-transcribe-03-2026',
      }),
      false
    );
    assert.equal(
      isEligibleChatModelRecord({
        available: true,
        modelIdentifier: 'mistral-code-fim-latest',
        displayName: 'mistral-code-fim-latest',
      }),
      false
    );
    assert.equal(
      isEligibleChatModelRecord({
        available: true,
        modelIdentifier: 'openai/gpt-oss-120b',
        displayName: 'openai/gpt-oss-120b',
      }),
      true
    );

    const aLocked: AiAgentConfig = {
      id: 'a1',
      agentCode: 'AGENT_01',
      name: 'Coordinator',
      roleGroup: 'COORDINATOR',
      roleDescription: 'Test',
      assignedModelId: 'keep_me',
      fallbackModelId: 'keep_fb',
      assignmentLockedByOwner: true,
      enabled: true,
      lastTaskStatus: 'IDLE',
      tasksCompleted: 0,
      createdAt: '',
      updatedAt: '',
    };
    const aFree: AiAgentConfig = {
      ...aLocked,
      id: 'a2',
      agentCode: 'AGENT_02',
      name: 'Researcher',
      assignmentLockedByOwner: false,
    };
    const pool: AiModelRecord[] = [
      {
        id: 'm1',
        providerId: 'p1',
        providerName: 'Groq',
        modelIdentifier: 'llama-3.3-70b',
        displayName: 'Llama 3.3',
        freeAvailable: true,
        contextCapacity: 128000,
        supportsReasoning: false,
        supportsStructuredOutput: true,
        supportsTools: false,
        available: true,
        selectedForPool: true,
        latencyMs: 100,
        lastTestedStatus: 'OK',
        createdAt: '',
        updatedAt: '',
      },
      {
        id: 'm2',
        providerId: 'p1',
        providerName: 'Groq',
        modelIdentifier: 'qwen-3',
        displayName: 'Qwen 3',
        freeAvailable: true,
        contextCapacity: 128000,
        supportsReasoning: false,
        supportsStructuredOutput: true,
        supportsTools: false,
        available: true,
        selectedForPool: true,
        latencyMs: 120,
        lastTestedStatus: 'OK',
        createdAt: '',
        updatedAt: '',
      },
    ];
    const spread = applyAutoSpreadRespectingLocks([aLocked, aFree], pool, '2026-12-26T00:00:00Z');
    assert.equal(spread.updatedCount, 1);
    assert.equal(spread.skippedLockedCount, 1);
    assert.equal(aLocked.assignedModelId, 'keep_me');
    assert.equal(aLocked.fallbackModelId, 'keep_fb');
    assert.equal(aFree.assignedModelId, 'm1');
    assert.equal(aFree.fallbackModelId, 'm2');
  });

  it('blocks rediscovery when userLockedModels is true even with zero eligible models', () => {
    const lockedEmpty: ProviderConfig = {
      id: 'p_empty',
      providerType: 'COHERE',
      name: 'Cohere',
      endpoint: 'https://api.cohere.ai/compatibility/v1',
      enabled: true,
      priority: 1,
      hasKey: true,
      maskedKeyHint: 'sk-...1',
      status: 'UNTESTED',
      lastLatencyMs: 0,
      failureCount: 0,
      userLockedModels: true,
      createdAt: '',
      updatedAt: '',
    };
    assert.equal(shouldBootstrapRediscoverProvider(lockedEmpty, 0), false);
    assert.equal(shouldBootstrapRediscoverProvider(lockedEmpty, 3), false);
  });

  it('retains selected and agent-assigned models past persistence cap', () => {
    const manyModels: AiModelRecord[] = Array.from({ length: 300 }, (_, i) => ({
      id: `m_${i}`,
      providerId: 'or',
      providerName: 'OpenRouter',
      modelIdentifier: `vendor/model-${i}`,
      displayName: `Model ${i}`,
      freeAvailable: true,
      selectedForPool: i === 295,
      contextCapacity: 128000,
      supportsReasoning: true,
      supportsStructuredOutput: true,
      supportsTools: true,
      available: true,
      latencyMs: 100,
      lastTestedStatus: 'OK',
      createdAt: '',
      updatedAt: '',
    }));
    const kept = prioritizeModelsForPersistence(
      manyModels,
      [{ assignedModelId: 'm_298', fallbackModelId: 'm_299' }],
      20
    );
    const ids = new Set(kept.map((m) => m.id));
    assert.equal(kept.length, 20);
    assert.ok(ids.has('m_295'));
    assert.ok(ids.has('m_298'));
    assert.ok(ids.has('m_299'));
  });

  it('preserves all 30 agents during mergeAgentsPreservingFleet and reconciles lock snapshots by timestamp', () => {
    const baseModel: AiModelRecord = {
      id: 'm_new',
      providerId: 'p1',
      providerName: 'Groq',
      modelIdentifier: 'llama-3.3',
      displayName: 'Llama 3.3',
      freeAvailable: true,
      selectedForPool: true,
      contextCapacity: 128000,
      supportsReasoning: true,
      supportsStructuredOutput: true,
      supportsTools: true,
      available: true,
      latencyMs: 80,
      lastTestedStatus: 'OK',
      createdAt: '',
      updatedAt: '',
    };
    const core: AiAgentConfig = {
      id: 'agent_01',
      agentCode: 'AGENT_01',
      name: 'Core',
      roleGroup: 'COORDINATOR',
      roleDescription: '',
      tier: 'CORE_15',
      assignedModelId: 'old',
      fallbackModelId: 'old_fb',
      assignmentLockedByOwner: false,
      enabled: true,
      lastTaskStatus: 'IDLE',
      tasksCompleted: 0,
      createdAt: '',
      updatedAt: '',
    };
    const sub: AiAgentConfig = {
      ...core,
      id: 'sub_01',
      agentCode: 'SUB_01',
      tier: 'MISTRAL_SUB_10',
      assignedModelId: 'mistral_keep',
      assignmentLockedByOwner: true,
      lockUpdatedAt: '2026-12-27T12:00:00Z',
    };
    // Incoming restore only contains core — sub_01 MUST survive!
    const merged = mergeAgentsPreservingFleet(
      [core, sub],
      [{ ...core, assignedModelId: 'm_new', assignmentLockedByOwner: true, lockUpdatedAt: '2026-12-27T11:00:00Z' }],
      [core]
    );
    assert.equal(merged.length, 2);
    assert.equal(merged.find((a) => a.id === 'sub_01')?.assignmentLockedByOwner, true);
    assert.equal(merged.find((a) => a.id === 'sub_01')?.assignedModelId, 'mistral_keep');
    assert.equal(merged.find((a) => a.id === 'agent_01')?.assignedModelId, 'm_new');

    // Timestamp-aware reconciliation
    const localProv: ProviderConfig = {
      id: 'p1',
      providerType: 'GROQ',
      name: 'Groq',
      endpoint: 'https://api.groq.com/openai/v1',
      enabled: true,
      priority: 1,
      hasKey: true,
      maskedKeyHint: 'gsk_...1',
      status: 'CONNECTED',
      lastLatencyMs: 90,
      failureCount: 0,
      userLockedModels: false,
      lockUpdatedAt: null,
      createdAt: '',
      updatedAt: '2026-12-27T15:00:00Z', // newer boot timestamp must NOT block cloud lock!
    };
    const staleLocalModel: AiModelRecord = { ...baseModel, id: 'm_unchecked', selectedForPool: true };
    const snap = buildModelLocksSnapshot(
      [{ ...localProv, userLockedModels: true, lockUpdatedAt: '2026-12-27T10:00:00Z' }],
      [baseModel],
      [{ ...core, assignedModelId: 'm_new', assignmentLockedByOwner: true, lockUpdatedAt: '2026-12-27T10:00:00Z' }]
    );
    const localAgents = [{ ...core }, { ...sub }];
    const rec = reconcileModelLocksSnapshot([localProv], [staleLocalModel], localAgents, snap);
    assert.equal(rec.updatedProviders, 1);
    assert.equal(rec.updatedAgents, 1);
    assert.equal(rec.restoredModels, 1);
    assert.equal(localProv.userLockedModels, true);
    assert.equal(localAgents[0].assignmentLockedByOwner, true);
    assert.equal(localAgents[0].assignedModelId, 'm_new');
    assert.equal(localAgents[1].assignmentLockedByOwner, true); // preserved untouched!
    assert.equal(rec.nextModels.find((m) => m.id === 'm_unchecked')?.selectedForPool, false);

    // Older snapshot must NOT overwrite newer local lock
    const olderSnap = buildModelLocksSnapshot(
      [{ ...localProv, userLockedModels: false, lockUpdatedAt: '2026-12-27T09:00:00Z' }],
      [baseModel],
      [{ ...core, assignmentLockedByOwner: false, lockUpdatedAt: '2026-12-27T09:00:00Z' }]
    );
    const rec2 = reconcileModelLocksSnapshot([localProv], rec.nextModels, localAgents, olderSnap);
    assert.equal(rec2.updatedProviders, 0);
    assert.equal(rec2.updatedAgents, 0);
    assert.equal(localProv.userLockedModels, true);
    assert.equal(localAgents[0].assignmentLockedByOwner, true);
  });
});

describe('api-anything Allowlisted Safe Adapter', () => {
  it('validates rules, rejects unapproved sites/params/shell chars, and summarizes JSON', () => {
    const bad = validateApiAnythingRule({ site: 'rm -rf /', operation: 'op' });
    assert.equal(bad.valid, false);

    const ok = validateApiAnythingRule({
      site: 'espn',
      operation: 'scores',
      allowedParams: ['query', 'bad param!'],
      cacheMinutes: 30,
    });
    assert.equal(ok.valid, true);
    assert.deepEqual(ok.rule?.allowedParams, ['query']);

    const cfg = { ...buildDefaultApiAnythingConfig(), enabled: true, rules: [ok.rule!] };
    const deniedSite = buildSafeApiAnythingArgs(cfg, { site: 'evil', operation: 'dump' });
    assert.equal(deniedSite.ok, false);

    const deniedParam = buildSafeApiAnythingArgs(cfg, {
      site: 'espn',
      operation: 'scores',
      params: { secret: '1' },
    });
    assert.equal(deniedParam.ok, false);

    const deniedShell = buildSafeApiAnythingArgs(cfg, {
      site: 'espn',
      operation: 'scores',
      params: { query: 'arsenal; id' },
    });
    assert.equal(deniedShell.ok, false);

    const allowed = buildSafeApiAnythingArgs(cfg, {
      site: 'espn',
      operation: 'scores',
      params: { query: 'Arsenal Chelsea' },
    });
    assert.equal(allowed.ok, true);
    if (allowed.ok) {
      assert.deepEqual(allowed.args, ['call', 'espn', 'scores', 'query=Arsenal Chelsea']);
    }

    assert.equal(summarizeApiAnythingOutput('[{"a":1},{"b":2}]'), '');
    assert.equal(
      summarizeApiAnythingOutput(
        JSON.stringify({
          ok: true,
          data: [{ homeTeam: 'Arsenal', awayTeam: 'Chelsea', competition: 'Premier League' }],
        })
      ),
      'Arsenal vs Chelsea (Premier League)'
    );
  });
});
