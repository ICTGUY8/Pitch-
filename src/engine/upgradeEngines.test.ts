import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { AiAgentConfig, AiModelRecord, MatchPrediction, ProviderConfig } from '../types/pitch';
import {
  computeBalancedThreshold,
  computePostMortemMemoryStats,
  dedupePendingPredictionsByFixture,
  evaluatePostMortemRiskGate,
  selectBestGoalsMarketPerFixture,
} from './postMortemEngine';
import {
  buildCompatChatPayload,
  buildProviderAuthHeaders,
  extractDiscoveredModelList,
  isOpenRouterModelFree,
  normalizeProviderBaseUrl,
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

    assert.equal(summarizeApiAnythingOutput('[{"a":1},{"b":2}]'), '{"a":1} | {"b":2}');
  });
});
