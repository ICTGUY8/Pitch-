import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { AiAgentConfig, AiModelRecord } from '../types/pitch';
import {
  ensureExpandedAgentFleet,
  pickTopCohereChatModels,
  pickTopMistralChatModels,
  repairNonChatAssignments,
} from './agentFleet';

function makeModel(id: string, providerId: string, modelIdentifier: string, ctx = 128000): AiModelRecord {
  return {
    id,
    providerId,
    providerName: providerId,
    modelIdentifier,
    displayName: modelIdentifier,
    freeAvailable: true,
    selectedForPool: true,
    contextCapacity: ctx,
    supportsReasoning: true,
    supportsStructuredOutput: true,
    supportsTools: true,
    available: true,
    latencyMs: 200,
    lastTestedStatus: 'OK',
    createdAt: '',
    updatedAt: '',
  };
}

describe('30-Agent Fleet & Non-Chat Repair', () => {
  const models: AiModelRecord[] = [
    makeModel('cohere_command-a-plus-05-2026', 'cohere', 'command-a-plus-05-2026'),
    makeModel('cohere_command-a-reasoning-08-2025', 'cohere', 'command-a-reasoning-08-2025'),
    makeModel('cohere_command-a-03-2025', 'cohere', 'command-a-03-2025'),
    makeModel('cohere_command-r-plus-08-2024', 'cohere', 'command-r-plus-08-2024'),
    makeModel('cohere_command-r-08-2024', 'cohere', 'command-r-08-2024'),
    makeModel('cohere_c4ai-aya-vision-32b', 'cohere', 'c4ai-aya-vision-32b'),
    makeModel('cohere_embed-v4', 'cohere', 'embed-english-v4.0'),
    makeModel('mistral_magistral-medium', 'mistral', 'magistral-medium-latest'),
    makeModel('mistral_magistral-small', 'mistral', 'magistral-small-latest'),
    makeModel('mistral_medium-3-5', 'mistral', 'mistral-medium-3-5'),
    makeModel('mistral_small-latest', 'mistral', 'mistral-small-latest'),
    makeModel('mistral_ocr-latest', 'mistral', 'mistral-ocr-latest'),
    makeModel('mistral_codestral', 'mistral', 'codestral-latest'),
  ];

  it('selects only chat/reasoning models for Cohere Monitors & Mistral Sub-Agents', () => {
    const coh = pickTopCohereChatModels(models, 5);
    assert.equal(coh.length, 5);
    assert.ok(coh.every((m) => !/vision|embed/i.test(m.modelIdentifier)));
    assert.equal(coh[0].modelIdentifier, 'command-a-plus-05-2026');

    const mis = pickTopMistralChatModels(models, 10);
    assert.ok(mis.every((m) => !/ocr|codestral/i.test(m.modelIdentifier)));
    assert.equal(mis[0].modelIdentifier, 'magistral-medium-latest');
  });

  it('expands 15 core agents to 30 (15 Core + 10 Mistral Sub + 5 Cohere Monitors) and repairs vision fallbacks safely', () => {
    const core15: AiAgentConfig[] = Array.from({ length: 15 }, (_, i) => ({
      id: `agent_${String(i + 1).padStart(2, '0')}`,
      agentCode: `AGENT_${String(i + 1).padStart(2, '0')}`,
      name: `Core ${i + 1}`,
      roleGroup: 'SPECIALIST',
      roleDescription: 'desc',
      enabled: true,
      assignedModelId: i === 0 ? 'cohere_c4ai-aya-vision-32b' : 'cohere_command-a-03-2025',
      fallbackModelId: i === 11 ? 'cohere_c4ai-aya-vision-32b' : 'mistral_small-latest',
      assignmentLockedByOwner: i === 0,
      lastTaskStatus: 'OK',
      tasksCompleted: 1,
      createdAt: '',
      updatedAt: '',
    }));

    const expanded = ensureExpandedAgentFleet(core15, models);
    assert.equal(expanded.length, 30);
    assert.equal(expanded.filter((a) => (a.tier ?? 'CORE_15') === 'CORE_15').length, 15);
    assert.equal(expanded.filter((a) => a.tier === 'MISTRAL_SUB_10').length, 10);
    assert.equal(expanded.filter((a) => a.tier === 'COHERE_MONITOR_5').length, 5);

    const repair = repairNonChatAssignments(expanded, models);
    assert.ok(repair.repairedCount >= 1);
    // Locked AGENT_01 primary MUST NOT be overwritten
    assert.equal(expanded.find((a) => a.id === 'agent_01')?.assignedModelId, 'cohere_c4ai-aya-vision-32b');
    // AGENT_12 legacy vision fallback MUST be repaired
    assert.notEqual(expanded.find((a) => a.id === 'agent_12')?.fallbackModelId, 'cohere_c4ai-aya-vision-32b');
  });

  it('never overwrites a locked agent fallback model and emits lockedWarnings', () => {
    const lockedBoth: AiAgentConfig = {
      id: 'agent_01',
      agentCode: 'AGENT_01',
      name: 'Chief Coordinator',
      roleGroup: 'COORDINATOR',
      roleDescription: 'desc',
      enabled: true,
      assignedModelId: 'cohere_c4ai-aya-vision-32b',
      fallbackModelId: 'mistral_ocr-latest',
      assignmentLockedByOwner: true,
      lastTaskStatus: 'OK',
      tasksCompleted: 1,
      createdAt: '',
      updatedAt: '',
    };
    const repair = repairNonChatAssignments([lockedBoth], models);
    assert.equal(repair.repairedCount, 0);
    assert.equal(lockedBoth.assignedModelId, 'cohere_c4ai-aya-vision-32b');
    assert.equal(lockedBoth.fallbackModelId, 'mistral_ocr-latest');
    assert.equal(repair.lockedWarnings.length, 2);
  });
});
