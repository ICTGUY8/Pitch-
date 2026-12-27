import type { AiAgentConfig, AiModelRecord } from '../types/pitch';
import { isEligibleChatModelRecord } from './providerHelpers';

const COHERE_RANK_PATTERNS: RegExp[] = [
  /command-a-plus/i,
  /command-a-reasoning/i,
  /command-a-03-2025|\bcommand-a\b/i,
  /command-r-plus/i,
  /command-r-08-2024|\bcommand-r\b/i,
  /command-r7b/i,
  /c4ai-aya-expanse-32b/i,
  /c4ai-aya-expanse/i,
];

const MISTRAL_RANK_PATTERNS: RegExp[] = [
  /magistral-medium/i,
  /magistral-small/i,
  /mistral-medium-3[-.]5|mistral-medium-2604/i,
  /mistral-medium-latest/i,
  /mistral-medium-3\b/i,
  /mistral-large/i,
  /mistral-small-2603|mistral-small-latest/i,
  /ministral-14b/i,
  /ministral-8b/i,
  /ministral-3b/i,
  /mistral-small/i,
];

const NON_REASONING_EXCLUDE_RE =
  /embed|rerank|vision|aya-vision|pixtral|ocr|voxtral|transcribe|parse|translate|codestral|devstral|\bfim\b|whisper|audio|tts|realtime|guard|moderation/i;

function scoreByPatterns(modelId: string, patterns: RegExp[]): number {
  for (let i = 0; i < patterns.length; i++) {
    if (patterns[i].test(modelId)) return patterns.length - i;
  }
  return 0;
}

export function pickTopCohereChatModels(models: AiModelRecord[], count = 5): AiModelRecord[] {
  const candidates = models.filter(
    (m) =>
      m.providerId === 'cohere' &&
      isEligibleChatModelRecord(m) &&
      !NON_REASONING_EXCLUDE_RE.test(`${m.modelIdentifier} ${m.displayName}`)
  );
  candidates.sort((a, b) => {
    const sa = scoreByPatterns(a.modelIdentifier, COHERE_RANK_PATTERNS);
    const sb = scoreByPatterns(b.modelIdentifier, COHERE_RANK_PATTERNS);
    if (sb !== sa) return sb - sa;
    return b.contextCapacity - a.contextCapacity;
  });
  return candidates.slice(0, count);
}

export function pickTopMistralChatModels(models: AiModelRecord[], count = 10): AiModelRecord[] {
  const candidates = models.filter(
    (m) =>
      m.providerId === 'mistral' &&
      isEligibleChatModelRecord(m) &&
      !NON_REASONING_EXCLUDE_RE.test(`${m.modelIdentifier} ${m.displayName}`)
  );
  candidates.sort((a, b) => {
    const sa = scoreByPatterns(a.modelIdentifier, MISTRAL_RANK_PATTERNS);
    const sb = scoreByPatterns(b.modelIdentifier, MISTRAL_RANK_PATTERNS);
    if (sb !== sa) return sb - sa;
    return b.contextCapacity - a.contextCapacity;
  });
  return candidates.slice(0, count);
}

const MISTRAL_SUB_SPECS: Array<{
  id: string;
  agentCode: string;
  name: string;
  parentAgentId: string;
  subTaskRole: string;
  roleDescription: string;
}> = [
  {
    id: 'sub_01',
    agentCode: 'SUB_01',
    name: 'League Tier Guard',
    parentAgentId: 'agent_01',
    subTaskRole: 'league_tier_guard',
    roleDescription: 'Verifies major-league priority ordering and enforces major-only Cards tab law; casts shadow vote.',
  },
  {
    id: 'sub_02',
    agentCode: 'SUB_02',
    name: 'Tactical News Verifier',
    parentAgentId: 'agent_02',
    subTaskRole: 'tactical_news_check',
    roleDescription: 'Audits manager news, formations, and injuries from 365Scores/FotMob/ESPN briefings feeding Critics.',
  },
  {
    id: 'sub_03',
    agentCode: 'SUB_03',
    name: 'Over 2.5 Tempo Shadow',
    parentAgentId: 'agent_03',
    subTaskRole: 'xg_tempo_shadow',
    roleDescription: 'Shadow voter checking expected-goals tempo vs 2-season league baseline.',
  },
  {
    id: 'sub_04',
    agentCode: 'SUB_04',
    name: 'BTTS Value Shadow',
    parentAgentId: 'agent_04',
    subTaskRole: 'btts_value_shadow',
    roleDescription: 'Shadow voter cross-checking clean-sheet risk and mutual scoring rates.',
  },
  {
    id: 'sub_05',
    agentCode: 'SUB_05',
    name: 'xG Shot Quality Check',
    parentAgentId: 'agent_05',
    subTaskRole: 'xg_quality_check',
    roleDescription: 'Sub-task checker validating shots-on-target and conversion anomalies for Critic A.',
  },
  {
    id: 'sub_06',
    agentCode: 'SUB_06',
    name: 'Clean Sheet Shadow',
    parentAgentId: 'agent_06',
    subTaskRole: 'clean_sheet_shadow',
    roleDescription: 'Shadow voter evaluating away scoring drought and defensive blocks for Critic B.',
  },
  {
    id: 'sub_07',
    agentCode: 'SUB_07',
    name: 'Player Role Verifier',
    parentAgentId: 'agent_07',
    subTaskRole: 'player_role_verifier',
    roleDescription: 'Verifies Cards-tab starter positions (rejects GK/ST/CF/unknown) and team contender uniqueness.',
  },
  {
    id: 'sub_08',
    agentCode: 'SUB_08',
    name: 'Referee Card Check',
    parentAgentId: 'agent_08',
    subTaskRole: 'referee_card_check',
    roleDescription: 'Compares appointed referee strictness against 2-season card/foul priors feeding Critic D.',
  },
  {
    id: 'sub_09',
    agentCode: 'SUB_09',
    name: 'Odds Sanity Check',
    parentAgentId: 'agent_09',
    subTaskRole: 'odds_sanity_check',
    roleDescription: 'Verifies bookmaker availability, vig-free implied probability, and line-trap risk for Critic E.',
  },
  {
    id: 'sub_10',
    agentCode: 'SUB_10',
    name: 'Calibration Drift Shadow',
    parentAgentId: 'agent_15',
    subTaskRole: 'calibration_shadow',
    roleDescription: 'Shadow voter tracking threshold drift and 2-season Brier stability for the Calibrator.',
  },
];

const COHERE_MONITOR_SPECS: Array<{
  id: string;
  agentCode: string;
  name: string;
  subTaskRole: string;
  roleDescription: string;
}> = [
  {
    id: 'mon_01',
    agentCode: 'MON_01',
    name: 'Pipeline Health Monitor',
    subTaskRole: 'pipeline_health_monitor',
    roleDescription: 'Audits every daily run for stalled stages, midnight readiness misses, and major-league starvation.',
  },
  {
    id: 'mon_02',
    agentCode: 'MON_02',
    name: 'Model & Error Repair Monitor',
    subTaskRole: 'model_error_repair_monitor',
    roleDescription: 'Detects non-chat/vision fallbacks, provider errors, and repairs unlocked assignments safely.',
  },
  {
    id: 'mon_03',
    agentCode: 'MON_03',
    name: 'Threshold Calibration Monitor',
    subTaskRole: 'threshold_calibration_monitor',
    roleDescription: 'Checks probability calibration against 2-season Brier curve and prevents over-tight auto-tune lockouts.',
  },
  {
    id: 'mon_04',
    agentCode: 'MON_04',
    name: 'Card Learning Auditor',
    subTaskRole: 'card_learning_auditor',
    roleDescription: 'Audits settled Card/G/A/2+SoT picks, flags stuck VOID/PENDING items, and verifies closed-loop rules.',
  },
  {
    id: 'mon_05',
    agentCode: 'MON_05',
    name: 'Data & Feed Integrity Monitor',
    subTaskRole: 'data_integrity_monitor',
    roleDescription: 'Monitors missing odds, stale crests/portraits, tactical news freshness, and confidentiality leaks.',
  },
];

/**
 * Ensures the full 30-agent fleet (15 Core + 10 Mistral Sub-Sub-Agents + 5 Cohere Monitors)
 * exists cleanly without ever overwriting owner-locked core assignments.
 */
export function ensureExpandedAgentFleet(
  existingAgents: AiAgentConfig[],
  models: AiModelRecord[],
  nowIso = new Date().toISOString()
): AiAgentConfig[] {
  const byId = new Map(existingAgents.map((a) => [a.id, { ...a, tier: a.tier ?? 'CORE_15' }]));

  const cohereTop = pickTopCohereChatModels(models, 5);
  const mistralTop = pickTopMistralChatModels(models, 10);
  const anyEligible = models.filter((m) => isEligibleChatModelRecord(m) && !NON_REASONING_EXCLUDE_RE.test(m.modelIdentifier));

  const fallbackCohereModel = cohereTop[0]?.id ?? anyEligible[0]?.id ?? 'cohere_command-a-03-2025';
  const fallbackMistralModel = mistralTop[0]?.id ?? anyEligible[0]?.id ?? 'mistral_mistral-small-latest';

  // Ensure 10 Mistral sub-sub-agents
  MISTRAL_SUB_SPECS.forEach((spec, idx) => {
    const existing = byId.get(spec.id);
    const chosenPrimary = mistralTop[idx % Math.max(1, mistralTop.length)]?.id ?? fallbackMistralModel;
    const chosenFallback =
      mistralTop[(idx + 1) % Math.max(1, mistralTop.length)]?.id ?? fallbackCohereModel;
    if (existing) {
      if (!existing.assignmentLockedByOwner) {
        const curModel = models.find((m) => m.id === existing.assignedModelId);
        if (!curModel || !isEligibleChatModelRecord(curModel) || NON_REASONING_EXCLUDE_RE.test(curModel.modelIdentifier)) {
          existing.assignedModelId = chosenPrimary;
        }
        const fbModel = models.find((m) => m.id === existing.fallbackModelId);
        if (!fbModel || !isEligibleChatModelRecord(fbModel) || NON_REASONING_EXCLUDE_RE.test(fbModel.modelIdentifier)) {
          existing.fallbackModelId = chosenFallback;
        }
      }
      existing.tier = 'MISTRAL_SUB_10';
      existing.parentAgentId = spec.parentAgentId;
      existing.subTaskRole = spec.subTaskRole;
      existing.roleGroup = 'SUB_AGENT';
      byId.set(spec.id, existing);
    } else {
      byId.set(spec.id, {
        id: spec.id,
        agentCode: spec.agentCode,
        name: spec.name,
        roleGroup: 'SUB_AGENT',
        roleDescription: spec.roleDescription,
        tier: 'MISTRAL_SUB_10',
        parentAgentId: spec.parentAgentId,
        subTaskRole: spec.subTaskRole,
        shadowVotesCount: 0,
        shadowHitsCount: 0,
        enabled: true,
        assignedModelId: chosenPrimary,
        fallbackModelId: chosenFallback,
        assignmentLockedByOwner: false,
        lastTaskStatus: 'IDLE',
        tasksCompleted: 0,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    }
  });

  // Ensure 5 Cohere monitor agents
  COHERE_MONITOR_SPECS.forEach((spec, idx) => {
    const existing = byId.get(spec.id);
    const chosenPrimary = cohereTop[idx % Math.max(1, cohereTop.length)]?.id ?? fallbackCohereModel;
    const chosenFallback =
      cohereTop[(idx + 1) % Math.max(1, cohereTop.length)]?.id ?? fallbackMistralModel;
    if (existing) {
      if (!existing.assignmentLockedByOwner) {
        const curModel = models.find((m) => m.id === existing.assignedModelId);
        if (!curModel || !isEligibleChatModelRecord(curModel) || NON_REASONING_EXCLUDE_RE.test(curModel.modelIdentifier)) {
          existing.assignedModelId = chosenPrimary;
        }
        const fbModel = models.find((m) => m.id === existing.fallbackModelId);
        if (!fbModel || !isEligibleChatModelRecord(fbModel) || NON_REASONING_EXCLUDE_RE.test(fbModel.modelIdentifier)) {
          existing.fallbackModelId = chosenFallback;
        }
      }
      existing.tier = 'COHERE_MONITOR_5';
      existing.subTaskRole = spec.subTaskRole;
      existing.roleGroup = 'MONITOR';
      byId.set(spec.id, existing);
    } else {
      byId.set(spec.id, {
        id: spec.id,
        agentCode: spec.agentCode,
        name: spec.name,
        roleGroup: 'MONITOR',
        roleDescription: spec.roleDescription,
        tier: 'COHERE_MONITOR_5',
        parentAgentId: null,
        subTaskRole: spec.subTaskRole,
        lastAuditAction: null,
        enabled: true,
        assignedModelId: chosenPrimary,
        fallbackModelId: chosenFallback,
        assignmentLockedByOwner: false,
        lastTaskStatus: 'IDLE',
        tasksCompleted: 0,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    }
  });

  const ordered = Array.from(byId.values());
  const tierOrder: Record<string, number> = { CORE_15: 0, MISTRAL_SUB_10: 1, COHERE_MONITOR_5: 2 };
  ordered.sort((a, b) => {
    const ta = tierOrder[a.tier ?? 'CORE_15'] ?? 0;
    const tb = tierOrder[b.tier ?? 'CORE_15'] ?? 0;
    if (ta !== tb) return ta - tb;
    return a.id.localeCompare(b.id);
  });
  return ordered;
}

/**
 * Repairs any non-chat/vision/OCR/embed fallback or unlocked primary assignments
 * (e.g. AGENT_12 legacy `cohere_c4ai-aya-vision-32b` fallback) WITHOUT overwriting
 * owner-locked primary model assignments.
 */
export function repairNonChatAssignments(
  agents: AiAgentConfig[],
  models: AiModelRecord[],
  nowIso = new Date().toISOString()
): { repairedCount: number; repairedNotes: string[]; lockedWarnings: string[] } {
  const eligibleChat = models.filter(
    (m) => isEligibleChatModelRecord(m) && !NON_REASONING_EXCLUDE_RE.test(`${m.modelIdentifier} ${m.displayName}`)
  );
  let repairedCount = 0;
  const repairedNotes: string[] = [];
  const lockedWarnings: string[] = [];

  for (let i = 0; i < agents.length; i++) {
    const agent = agents[i];
    const isLocked = agent.assignmentLockedByOwner === true;
    const primary = models.find((m) => m.id === agent.assignedModelId);
    const primaryBad =
      !primary || !isEligibleChatModelRecord(primary) || NON_REASONING_EXCLUDE_RE.test(`${primary.modelIdentifier} ${primary.displayName}`);
    if (primaryBad) {
      if (isLocked) {
        lockedWarnings.push(`${agent.agentCode} locked primary "${agent.assignedModelId}" is missing or non-chat (preserved).`);
      } else if (eligibleChat.length > 0) {
        const replacement = eligibleChat[i % eligibleChat.length];
        repairedNotes.push(`${agent.agentCode} primary ${agent.assignedModelId} -> ${replacement.id}`);
        agent.assignedModelId = replacement.id;
        agent.updatedAt = nowIso;
        repairedCount++;
      }
    }

    const fb = models.find((m) => m.id === agent.fallbackModelId);
    const fbBad =
      !fb || !isEligibleChatModelRecord(fb) || NON_REASONING_EXCLUDE_RE.test(`${fb.modelIdentifier} ${fb.displayName}`);
    if (fbBad) {
      if (isLocked) {
        lockedWarnings.push(`${agent.agentCode} locked fallback "${agent.fallbackModelId}" is missing or non-chat (preserved).`);
      } else if (eligibleChat.length > 0) {
        const replacement = eligibleChat[(i + 1) % eligibleChat.length];
        repairedNotes.push(`${agent.agentCode} fallback ${agent.fallbackModelId} -> ${replacement.id}`);
        agent.fallbackModelId = replacement.id;
        agent.updatedAt = nowIso;
        repairedCount++;
      }
    }
  }

  return { repairedCount, repairedNotes, lockedWarnings };
}
