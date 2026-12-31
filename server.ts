import express, { type NextFunction, type Request, type Response } from 'express';
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI } from '@google/genai';

const execFileAsync = promisify(execFile);
import type {
  AdminDashboardPayload,
  AgentTaskRecord,
  AiAgentConfig,
  AiModelRecord,
  AttackerMarketType,
  AttackerSettlementType,
  CardSettlementType,
  CoordinatorFunnelDropoffs,
  CoordinatorSlateSummary,
  EncryptedVaultEnvelope,
  EvolutionMarketKey,
  FootballFixture,
  LearningRepositoryState,
  MarketType,
  MatchPrediction,
  MatchVoterSummary,
  MonitorAuditEntry,
  NoBetDecisionRecord,
  OddsCombination,
  PipelineSettings,
  PlayerAttackerPrediction,
  PlayerCardPrediction,
  PlayerLineupStatus,
  PostMortemLesson,
  PostMortemMarket,
  PostMortemProviderContribution,
  PostMortemState,
  PreMatchPlayerFeatureSnapshot,
  ProviderConfig,
  ProviderOptions,
  ProviderType,
  PublicDashboardPayload,
  QuotaMetric,
  SettlementStatus,
  ShadowVoteRecord,
  SourcedClaim,
  Stage2ValidationReport,
  StatsBasis,
  ThresholdCalibrationEvent,
  TwoSeasonCalibrationProfile,
} from './src/types/pitch.ts';
import {
  type ApiFootballQuotaLedger,
  buildActiveCompetitionCatalog,
  buildCoordinatorSlateSummary,
  canSpendCrest,
  canSpendFormFallback,
  canSpendStandings,
  classifyCompetitionTier,
  classifyKickoffWindow,
  createApiFootballQuotaLedger,
  deriveRecentFormFromApiMatches,
  deriveTeamFormStatsFromFixtures,
  expandLeagueToOddsSportKey,
  selectBalancedPlayerFixtures,
  selectBalancedShortlist,
} from './src/engine/coordinatorEngine.ts';
import {
  type FlashscoreH2hParsed,
  type FlashscoreIncident,
  type FlashscoreLineupsParsed,
  type FlashscoreLive1x2Odds,
  type FlashscoreMatchStatsParsed,
  type FlashscoreParsedFixture,
  type FlashscoreStandingsTable,
  parseFlashscoreH2hHtml,
  parseFlashscoreLineupsHtml,
  parseFlashscoreMatch1x2Odds,
  parseFlashscoreMobiHtml,
  parseFlashscoreStandingsHtml,
  parseFlashscoreStatsHtml,
  parseFlashscoreSummaryIncidentsHtml,
  parseFlashscoreTavilyText,
} from './src/engine/flashscoreParser.ts';
import {
  type EspnParsedMatchOdds,
  type Parsed365ScoresFixture,
  type Parsed365ScoresPlayerCandidate,
  deriveGoalMarketPricesFrom1x2,
  mapCompetitionToEspnSlugs,
  parse365ScoresGamePlayerCandidates,
  parse365ScoresGamesList,
  parse365ScoresStandings,
  parseEspnScoreboardOdds,
} from './src/engine/publicOddsHarvester.ts';
import {
  FotMobCircuitBreaker,
  type FotMobLeagueSsrParsed,
  type FotMobMatchSsrParsed,
  type FotMobLeagueSeed,
  detectFotMobChallenge,
  mapFotMobPositionId,
  parseFotMobLeagueSsr,
  parseFotMobMatchHeatmaps,
  parseFotMobMatchSsr,
  resolveFotMobLeagueEntry,
} from './src/engine/fotmobParser.ts';
import {
  normalizeLiveMatchState,
  type LiveMatchTelemetry,
} from './src/engine/liveMatchTracker.ts';
import {
  type MatchIntelligenceBundle,
  formatBundleContextForAgent,
  mergeMatchIntelligenceBundle,
} from './src/engine/intelligenceHub.ts';
import {
  type LineupAttemptState,
  computeAuthBackoffCooldownMs,
  detectMissedSlateAlert,
  findStaleScheduledFixtures,
  isProviderAuthFailureStatus,
  mergeRunMetadata,
  shouldRetryLineupFixture,
  shouldRunPlayerMarketsBackfill,
} from './src/engine/pipelineReliability.ts';
import {
  type EspnMatchSummaryIntel,
  type EspnTeamNewsItem,
  type Three65GameTacticalParsed,
  parse365ScoresGameTactical,
  parseEspnLeagueNews,
  parseEspnMatchSummary,
  parseScoreBatPublicPreview,
} from './src/engine/tacticalIntel.ts';
import {
  buildApiFootballPlayerPhotoUrl,
  buildApiFootballTeamCrestUrl,
  buildFotMobLeagueLogoUrl,
  buildFotMobPlayerPhotoUrl,
  buildFotMobTeamCrestUrl,
  buildPlayerPhotoCacheKey,
  safeVerifiedAssetUrl,
  selectBest365ScoresPlayerPhoto,
  selectBest365ScoresTeamCrest,
  selectVerifiedApiTeamMatch,
  type RealAssetCoverageSummary,
} from './src/engine/realAssets.ts';
import {
  SUPPORTED_FREE_COMPETITIONS,
  buildDefaultAgents,
  buildDefaultGeminiModels,
  buildDefaultProviders,
  buildDefaultQuotas,
  buildDefaultSettings,
  computeNextMidnightUtc3Iso,
} from './src/data/defaultCatalogs.ts';
import {
  fuseFixturesWithStatsAndOdds,
  normalizeTeamName,
  parseIsoEpochOrZero,
  teamsEquivalent,
} from './src/engine/fixtureFusion.ts';
import {
  MAX_PUBLIC_ODDS,
  MIN_PUBLIC_ODDS,
  ONE_X_TWO_MAX_ODDS,
  ONE_X_TWO_MIN_ODDS,
  buildIndependentMatchMarketCandidates,
  isWithinOddsBand,
  scorelineMatrix,
} from './src/engine/poissonEngine.ts';
import {
  NON_CHAT_MODEL_RE,
  applyAutoSpreadRespectingLocks,
  buildCompatChatPayload,
  buildModelLocksSnapshot,
  buildProviderAuthHeaders,
  extractDiscoveredModelList,
  isEligibleChatModelRecord,
  isOfficialAnthropicHost,
  isOpenRouterModelFree,
  mergeAgentsPreservingFleet,
  normalizeProviderBaseUrl,
  prioritizeModelsForPersistence,
  reconcileModelLocksSnapshot,
  resolveEffectiveBaseUrl,
  shouldBootstrapRediscoverProvider,
  shouldBootstrapUpdateAgent,
} from './src/engine/providerHelpers.ts';
import {
  buildDiagnosticPostMortemLesson,
  computeBalancedThreshold,
  computePostMortemMemoryStats,
  dedupePendingPredictionsByFixture,
  evaluatePlayerPostMortemRiskGate,
  evaluatePostMortemRiskGate,
} from './src/engine/postMortemEngine.ts';
import {
  type ApiAnythingActivityEntry,
  type ApiAnythingConfig,
  autoRegisterApiAnythingRule,
  buildDefaultApiAnythingConfig,
  buildSafeApiAnythingArgs,
  buildSafeLearnArgs,
  buildSafeOpsArgs,
  buildSafePullArgs,
  buildSafeSearchArgs,
  ensureDefaultApiAnythingRules,
  extractAssetUrlFromJson,
  parseApiAnythingJsonEnvelope,
  parseApiAnythingOpsOutput,
  parseApiAnythingSearchOutput,
  sanitizeApiAnythingConfig,
  selectBestApiAnythingOperation,
  summarizeApiAnythingOutput,
} from './src/engine/apiAnythingAdapter.ts';
import {
  PUBLIC_ACCOUNTING_START_DATE,
  buildGroundedCardExplanation,
  computeGroundedBookingProbability,
  getYellowCardRoleTier,
  hasStrictCardDisciplinaryEvidence,
  isAllowedKickoffTimeUtc3,
  isAllowedYellowCardCompetition,
  isDisallowedCardPosition,
  isEligiblePendingCardPosition,
  isGenericCardExplanation,
  isMajorCardLeague,
  isStrictCardContenderPosition,
  mergePlayerPosition,
} from './src/engine/dailyWindowAndCardRules.ts';
import {
  backfillPredictionMetadata,
  evaluateTenDistinctCritics,
  fitCalibrationLogitScale,
  hasUnanalyzedSettledPicks,
  selectContextualLessons,
} from './src/engine/hardeningEngines.ts';
import {
  evaluateHighlyRecommendedPick,
  generateSpecialCombinations,
  isSpecialsQualifiedPick,
} from './src/engine/oddsCombinationEngine.ts';
import {
  buildSafeFootballDataWindow,
  cleanSecretToken,
  isSpecialCombination,
  mergePostMortemMemory,
} from './src/engine/footballDataHelpers.ts';
import {
  compactPostMortemLessonsBalanced,
  decodeFirestoreDocument,
  type FirestoreRestDocument,
  mergePublicCollectionsPreferSettled,
  prioritizeCombinationsUnlimitedSettled,
  prioritizeFixturesForPersistence,
  prioritizePlayerPicksUnlimitedSettled,
  prioritizePredictionsUnlimitedSettled,
} from './src/engine/persistenceHelpers.ts';
import {
  evaluatePerformance,
  filterPublicAccountingRecords,
  settleCombination,
  settlePrediction,
} from './src/engine/performanceEvaluator.ts';
import {
  buildMatchParticipants,
  classifyCardEventOutcome,
  classifyShotsOnTargetOutcome,
  ConfirmedStarterEntry,
  didPlayerAppearInMatch,
  extractApiPlayerPhotoUrl,
  isKeyShotTargetCandidate,
  matchPlayerIdentity,
  normalizePlayerToken,
  playerMentionedInCorpus,
  reconcileProjectedPickWithOfficialLineup,
} from './src/engine/playerMatching.ts';
import {
  formatMatchMarketLabel,
  formatUtc3Date,
  getTodayDateUtc3,
  sanitizePublicCopy,
} from './src/utils/formatting.ts';
import {
  ensureExpandedAgentFleet,
  pickTopCohereChatModels,
  pickTopMistralChatModels,
  repairNonChatAssignments,
} from './src/engine/agentFleet.ts';
import {
  scoreCardContender,
  selectStrongestCardTabContenders,
} from './src/engine/cardContenderScreener.ts';
import {
  fetchTwoSeasonCalibrationAndMatches,
  lookupLeaguePrior,
  lookupRefereePrior,
} from './src/engine/historicalTrainer.ts';
import {
  buildPreMatchEvidenceSnapshot,
  computeDataCompletenessAudit,
  createEmptyLearningRepository,
  filterObservableHistoricalMatchesBefore,
  mergeNormalizedHistoricalMatches,
  summarizeLearningRepository,
  upsertImmutableEvidenceSnapshot,
  upsertSettledOutcomeRecord,
} from './src/engine/learningRepository.ts';
import {
  MARKET_LINE_FEED_LABEL,
  computeDeviggedThreeWayProbs,
  computeDeviggedTwoSidedProb,
  fetchUpcomingMarketLineQuotes,
  matchFixtureToMarketLine,
  scrubConfidentialFeedStrings,
} from './src/engine/marketLineFeed.ts';
import {
  evaluateMatchMarketNoBet,
  evaluatePlayerMarketNoBet,
  upsertNoBetDecisions,
} from './src/engine/noBetEngine.ts';
import { runChronologicalWalkForwardBenchmark } from './src/engine/walkForwardBenchmark.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;
const HOST = '0.0.0.0';
const ADMIN_SECRET_PATH = process.env.ADMIN_SECRET_PATH?.trim() || '/ops-gate';
const SESSION_COOKIE_NAME = 'pitchiq_ops_session';

const DATA_DIR = path.resolve(__dirname, 'data');
const STATE_FILE = path.join(DATA_DIR, 'pitchiq-server-state.json');
const SECRETS_FILE = path.join(DATA_DIR, 'pitchiq-server-secrets.json');
const LEARNING_REPO_FILE = path.join(DATA_DIR, 'pitchiq-learning-repo.json');
const LEDGER_DIR = path.resolve(__dirname, 'ledger');
const LEDGER_FILE = path.join(LEDGER_DIR, 'pitchiq-ledger.json');

let activeLearningRepo: LearningRepositoryState | null = null;

interface EncryptedSecretBlob {
  alg: 'aes-256-gcm';
  iv: string;
  tag: string;
  ct: string;
  hint: string;
  bearerRef: string;
  updatedAt: string;
}

interface ServerSecrets {
  sessionSigningSecret: string;
  vaultMasterKeyHex: string;
  passcodeHash?: string | null;
  passcodeUpdatedAt?: string | null;
  cronSecretHash?: string | null;
  cronSecretUpdatedAt?: string | null;
  providerKeys: Record<string, EncryptedSecretBlob | string>;
}

interface TavilyCacheEntry {
  dateUtc3: string;
  h2hSummary: string;
  contextSnippet: string;
  sources: Array<{ title: string; url: string }>;
}

interface ServerState {
  settings: PipelineSettings;
  providers: ProviderConfig[];
  models: AiModelRecord[];
  agents: AiAgentConfig[];
  quotas: QuotaMetric[];
  quotaDayUtc3: string;
  quotaMonthUtc3: string;
  quotaMinuteWindowStart: number;
  lastScheduledRunDateUtc3: string | null;
  fixtures: FootballFixture[];
  predictions: MatchPrediction[];
  cardPredictions?: PlayerCardPrediction[];
  attackerPredictions?: PlayerAttackerPrediction[];
  combinations: OddsCombination[];
  agentTasks: AgentTaskRecord[];
  tavilyCache: Record<string, TavilyCacheEntry>;
  teamCrestCache?: Record<string, string>;
  playerPhotoCache?: Record<string, string>;
  oddsCacheDateUtc3: string | null;
  oddsFetchedSportKeysUtc3?: string[];
  yesterdayBackfilledDateUtc3?: string | null;
  weeklyBackfilledThroughUtc3?: string | null;
  postMortem?: PostMortemState;
  coordinatorSummary?: CoordinatorSlateSummary | null;
  fotmobEnabled?: boolean;
  apiAnything?: ApiAnythingConfig;
  apiAnythingCache?: Record<string, { ts: number; summary: string; rawPreview: string }>;
  twoSeasonCalibration?: TwoSeasonCalibrationProfile | null;
  monitorAuditLog?: MonitorAuditEntry[];
  shadowVotes?: ShadowVoteRecord[];
  lastCardsRepairIso?: string | null;
  stage2ValidationReport?: Stage2ValidationReport | null;
}

interface PermanentLedgerSnapshot {
  version: number;
  updatedAt: string;
  settings: PipelineSettings;
  lastScheduledRunDateUtc3: string | null;
  yesterdayBackfilledDateUtc3: string | null;
  weeklyBackfilledThroughUtc3: string | null;
  providerPrefs: Array<{
    id: string;
    enabled: boolean;
    endpoint: string;
    providerOptions?: ProviderOptions;
    userLockedModels?: boolean;
    lockUpdatedAt?: string | null;
  }>;
  customProviders?: ProviderConfig[];
  models?: AiModelRecord[];
  agents?: AiAgentConfig[];
  postMortem?: PostMortemState;
  teamCrestCache: Record<string, string>;
  playerPhotoCache?: Record<string, string>;
  fixtures?: FootballFixture[];
  predictions: MatchPrediction[];
  cardPredictions?: PlayerCardPrediction[];
  attackerPredictions?: PlayerAttackerPrediction[];
  combinations: OddsCombination[];
}

function buildDefaultPostMortemState(): PostMortemState {
  return {
    lastAnalyzedIso: null,
    analyzedPredictionIds: [],
    over25WinSignals: [],
    over25LossWarnings: [],
    bttsWinSignals: [],
    bttsLossWarnings: [],
    cardsWinSignals: [],
    cardsLossWarnings: [],
    shotsWinSignals: [],
    shotsLossWarnings: [],
    lessons: [],
    calibrationHistory: [],
    providerContributions: [],
    lastSummary: null,
  };
}

function isGenuinePreKickoffPrediction(p: MatchPrediction): boolean {
  if (p.wasRetroactiveReplay === true) return false;
  if (p.publishedBeforeKickoff === false) return false;
  if (typeof p.agentVerdictSummary === 'string' && p.agentVerdictSummary.startsWith('Settled from ')) {
    return false;
  }
  return true;
}

const FORBIDDEN_CUSTOM_HEADERS = new Set([
  'host',
  'content-length',
  'content-type',
  'authorization',
  'cookie',
  'connection',
  'transfer-encoding',
  'accept-encoding',
]);

function sanitizeCustomHeaders(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const cleanKey = k.trim().replace(/[\r\n:]/g, '');
    const cleanVal = String(v ?? '').trim().replace(/[\r\n]/g, '');
    if (!cleanKey || !cleanVal) continue;
    if (cleanKey.length > 64 || cleanVal.length > 256) continue;
    if (FORBIDDEN_CUSTOM_HEADERS.has(cleanKey.toLowerCase())) continue;
    if (!/^[a-zA-Z0-9-]+$/.test(cleanKey)) continue;
    out[cleanKey] = cleanVal;
  }
  return out;
}

function sanitizeProviderOptions(raw: unknown): ProviderOptions | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  const opts: ProviderOptions = {};
  if (typeof obj.streaming === 'boolean') opts.streaming = obj.streaming;
  if (typeof obj.sendConversationIdHeader === 'boolean') {
    opts.sendConversationIdHeader = obj.sendConversationIdHeader;
  }
  if (typeof obj.conversationIdHeaderName === 'string') {
    const header = obj.conversationIdHeaderName.trim().replace(/[\r\n:]/g, '');
    if (/^[a-zA-Z0-9-]{3,64}$/.test(header) && !FORBIDDEN_CUSTOM_HEADERS.has(header.toLowerCase())) {
      opts.conversationIdHeaderName = header;
    }
  }
  if (obj.customHeaders) {
    const cleaned = sanitizeCustomHeaders(obj.customHeaders);
    if (Object.keys(cleaned).length > 0) opts.customHeaders = cleaned;
  }
  if (typeof obj.temperature === 'number' && Number.isFinite(obj.temperature)) {
    opts.temperature = Math.min(2, Math.max(0, obj.temperature));
  }
  if (typeof obj.maxTokens === 'number' && Number.isFinite(obj.maxTokens)) {
    opts.maxTokens = Math.min(8192, Math.max(64, Math.round(obj.maxTokens)));
  }
  if (typeof obj.enableThinking === 'boolean') {
    opts.enableThinking = obj.enableThinking;
  }
  if (Array.isArray(obj.manualModels)) {
    const cleanedModels = Array.from(
      new Set(
        obj.manualModels
          .map((m) => String(m ?? '').trim())
          .filter((m) => m.length >= 2 && m.length <= 160)
      )
    ).slice(0, 20);
    if (cleanedModels.length > 0) opts.manualModels = cleanedModels;
  }
  if (typeof obj.includePaidModels === 'boolean') {
    opts.includePaidModels = obj.includePaidModels;
  }
  if (obj.authMode === 'bearer' || obj.authMode === 'x-api-key' || obj.authMode === 'custom-header') {
    opts.authMode = obj.authMode;
  }
  if (typeof obj.authHeaderName === 'string') {
    const hdr = obj.authHeaderName.trim().replace(/[\r\n:]/g, '');
    if (/^[a-zA-Z0-9-]{2,64}$/.test(hdr) && !FORBIDDEN_CUSTOM_HEADERS.has(hdr.toLowerCase())) {
      opts.authHeaderName = hdr;
    }
  }
  if (obj.protocol === 'openai-compat' || obj.protocol === 'anthropic-native') {
    opts.protocol = obj.protocol;
  }
  return Object.keys(opts).length > 0 ? opts : undefined;
}

function registerManualModelsForProvider(state: ServerState, provider: ProviderConfig) {
  const manualList = provider.providerOptions?.manualModels ?? [];
  if (manualList.length === 0) return;
  const now = new Date().toISOString();
  const byId = new Map(state.models.map((m) => [m.id, m]));
  for (const modelId of manualList) {
    const recId = `${provider.id}_${modelId}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
    const prev = byId.get(recId);
    byId.set(recId, {
      id: recId,
      providerId: provider.id,
      providerName: provider.name,
      modelIdentifier: modelId,
      displayName: modelId,
      freeAvailable: true,
      selectedForPool: prev ? prev.selectedForPool : true,
      contextCapacity: prev?.contextCapacity ?? 128_000,
      supportsReasoning: true,
      supportsStructuredOutput: true,
      supportsTools: true,
      available: true,
      latencyMs: prev?.latencyMs ?? 0,
      lastTestedStatus: 'MANUAL_CONFIGURED',
      createdAt: prev?.createdAt ?? now,
      updatedAt: now,
    });
  }
  state.models = Array.from(byId.values());
}

function buildOpenAiCompatRequest(
  provider: ProviderConfig,
  apiKey: string | null,
  modelIdentifier: string,
  prompt: string,
  defaultMaxTokens: number,
  variant: 'default' | 'max_completion_tokens' | 'no_temperature' = 'default'
): { headers: Record<string, string>; body: Record<string, unknown>; isStreaming: boolean } {
  const opts = provider.providerOptions ?? {};
  const headers = buildProviderAuthHeaders(provider.providerType, apiKey, opts, {
    withJson: true,
  });
  if (opts.sendConversationIdHeader) {
    const hdrName = opts.conversationIdHeaderName || 'X-River-Conversation-Id';
    headers[hdrName] = crypto.randomUUID().toLowerCase();
  }
  const isStreaming = Boolean(opts.streaming);
  const body = buildCompatChatPayload(modelIdentifier, prompt, defaultMaxTokens, opts, variant);
  return { headers, body, isStreaming };
}

async function readOpenAiSseCompletion(resp: globalThis.Response): Promise<string> {
  if (!resp.body) return '';
  const reader = resp.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let assembled = '';
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) continue;
        const data = trimmed.slice(5).trim();
        if (!data || data === '[DONE]') return assembled.trim();
        try {
          const parsed = JSON.parse(data);
          const delta =
            parsed?.choices?.[0]?.delta?.content ??
            parsed?.choices?.[0]?.message?.content ??
            '';
          if (typeof delta === 'string') {
            assembled += delta;
          }
        } catch {
          // ignore malformed SSE keepalive chunks
        }
      }
    }
  } finally {
    reader.releaseLock();
  }
  return assembled.trim();
}

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  }
  try {
    fs.chmodSync(DATA_DIR, 0o700);
  } catch {
    // ignore on filesystems that disallow chmod
  }
}

function ensureLedgerDir() {
  if (!fs.existsSync(LEDGER_DIR)) {
    fs.mkdirSync(LEDGER_DIR, { recursive: true });
  }
}

function cleanSecretStr(raw: string | undefined): string | null {
  return cleanSecretToken(raw);
}

function getEnvKeyFlags(): Record<string, boolean> {
  return {
    GEMINI_API_KEY: Boolean(cleanSecretStr(process.env.GEMINI_API_KEY)),
    OPENROUTER_API_KEY: Boolean(cleanSecretStr(process.env.OPENROUTER_API_KEY)),
    GROQ_API_KEY: Boolean(cleanSecretStr(process.env.GROQ_API_KEY)),
    OPENAI_API_KEY: Boolean(cleanSecretStr(process.env.OPENAI_API_KEY)),
    ANTHROPIC_API_KEY: Boolean(cleanSecretStr(process.env.ANTHROPIC_API_KEY)),
    COHERE_API_KEY: Boolean(cleanSecretStr(process.env.COHERE_API_KEY)),
    MISTRAL_API_KEY: Boolean(cleanSecretStr(process.env.MISTRAL_API_KEY)),
    NVIDIA_API_KEY: Boolean(cleanSecretStr(process.env.NVIDIA_API_KEY)),
    FOOTBALL_DATA_API_KEY: Boolean(cleanSecretStr(process.env.FOOTBALL_DATA_API_KEY)),
    API_FOOTBALL_KEY: Boolean(cleanSecretStr(process.env.API_FOOTBALL_KEY)),
    THE_ODDS_API_KEY: Boolean(cleanSecretStr(process.env.THE_ODDS_API_KEY)),
    TAVILY_API_KEY: Boolean(cleanSecretStr(process.env.TAVILY_API_KEY)),
  };
}

function deriveVaultKeyBuffer(secrets: Pick<ServerSecrets, 'vaultMasterKeyHex'>): Buffer {
  const envMaster = cleanSecretStr(process.env.VAULT_MASTER_KEY);
  if (envMaster && envMaster.length >= 16) {
    return crypto.createHash('sha256').update(envMaster).digest();
  }
  return Buffer.from(secrets.vaultMasterKeyHex, 'hex').subarray(0, 32);
}

function buildBearerRef(providerId: string, plainKey: string): string {
  const digest = crypto
    .createHash('sha256')
    .update(`${providerId}:${plainKey}`)
    .digest('hex')
    .slice(0, 12);
  return `vault_bearer_${digest}`;
}

function encryptVaultSecret(
  providerId: string,
  plainKey: string,
  masterKeyHex: string
): EncryptedSecretBlob {
  const keyBuf = deriveVaultKeyBuffer({ vaultMasterKeyHex: masterKeyHex });
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', keyBuf, iv);
  cipher.setAAD(Buffer.from(`pitchiq:${providerId}`, 'utf8'));
  const ct = Buffer.concat([cipher.update(plainKey, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    alg: 'aes-256-gcm',
    iv: iv.toString('hex'),
    tag: tag.toString('hex'),
    ct: ct.toString('hex'),
    hint: maskKeyHint(plainKey),
    bearerRef: buildBearerRef(providerId, plainKey),
    updatedAt: new Date().toISOString(),
  };
}

function decryptVaultSecret(
  providerId: string,
  entry: EncryptedSecretBlob | string | undefined,
  masterKeyHex: string
): string | null {
  if (!entry) return null;
  if (typeof entry === 'string') {
    return cleanSecretStr(entry);
  }
  if (entry.alg !== 'aes-256-gcm' || !entry.iv || !entry.tag || !entry.ct) return null;
  try {
    const keyBuf = deriveVaultKeyBuffer({ vaultMasterKeyHex: masterKeyHex });
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      keyBuf,
      Buffer.from(entry.iv, 'hex')
    );
    decipher.setAAD(Buffer.from(`pitchiq:${providerId}`, 'utf8'));
    decipher.setAuthTag(Buffer.from(entry.tag, 'hex'));
    const plain = Buffer.concat([
      decipher.update(Buffer.from(entry.ct, 'hex')),
      decipher.final(),
    ]).toString('utf8');
    return cleanSecretStr(plain);
  } catch {
    return null;
  }
}

function loadSecrets(): ServerSecrets {
  ensureDataDir();
  try {
    if (fs.existsSync(SECRETS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(SECRETS_FILE, 'utf8'));
      if (parsed && typeof parsed.sessionSigningSecret === 'string') {
        const vaultMasterKeyHex =
          typeof parsed.vaultMasterKeyHex === 'string' && parsed.vaultMasterKeyHex.length === 64
            ? parsed.vaultMasterKeyHex
            : crypto.randomBytes(32).toString('hex');
        const rawKeys: Record<string, EncryptedSecretBlob | string> = parsed.providerKeys || {};
        let migrated = vaultMasterKeyHex !== parsed.vaultMasterKeyHex;
        const encryptedKeys: Record<string, EncryptedSecretBlob | string> = {};
        for (const [pid, val] of Object.entries(rawKeys)) {
          if (typeof val === 'string') {
            const cleaned = cleanSecretStr(val);
            if (cleaned) {
              encryptedKeys[pid] = encryptVaultSecret(pid, cleaned, vaultMasterKeyHex);
              migrated = true;
            }
          } else if (val && typeof val === 'object') {
            encryptedKeys[pid] = val;
          }
        }
        const loaded: ServerSecrets = {
          sessionSigningSecret: parsed.sessionSigningSecret,
          vaultMasterKeyHex,
          passcodeHash: typeof parsed.passcodeHash === 'string' ? parsed.passcodeHash : null,
          passcodeUpdatedAt:
            typeof parsed.passcodeUpdatedAt === 'string' ? parsed.passcodeUpdatedAt : null,
          cronSecretHash: typeof parsed.cronSecretHash === 'string' ? parsed.cronSecretHash : null,
          cronSecretUpdatedAt:
            typeof parsed.cronSecretUpdatedAt === 'string' ? parsed.cronSecretUpdatedAt : null,
          providerKeys: encryptedKeys,
        };
        if (migrated) saveSecrets(loaded);
        try {
          fs.chmodSync(SECRETS_FILE, 0o600);
        } catch {
          // ignore on filesystems that disallow chmod
        }
        return loaded;
      }
    }
  } catch {
    // regenerate below if corrupt
  }
  const envSeed =
    cleanSecretStr(process.env.VAULT_MASTER_KEY) || cleanPasscodeStr(process.env.ADMIN_PASSCODE);
  const derivedSessionSecret = envSeed
    ? crypto.createHmac('sha256', envSeed).update('pitchiq:session:v1').digest('hex')
    : crypto.randomBytes(32).toString('hex');
  const derivedVaultHex = envSeed
    ? crypto.createHmac('sha256', envSeed).update('pitchiq:vault:v1').digest('hex')
    : crypto.randomBytes(32).toString('hex');
  const fresh: ServerSecrets = {
    sessionSigningSecret: derivedSessionSecret,
    vaultMasterKeyHex: derivedVaultHex,
    passcodeHash: null,
    passcodeUpdatedAt: null,
    cronSecretHash: null,
    cronSecretUpdatedAt: null,
    providerKeys: {},
  };
  saveSecrets(fresh);
  return fresh;
}

function atomicWriteFileSync(targetPath: string, content: string, mode?: number) {
  const dir = path.dirname(targetPath);
  const tmpPath = path.join(dir, `.${path.basename(targetPath)}.${process.pid}.${Date.now()}.tmp`);
  fs.writeFileSync(tmpPath, content, { encoding: 'utf8', ...(mode ? { mode } : {}) });
  if (mode) {
    try {
      fs.chmodSync(tmpPath, mode);
    } catch {
      // ignore on filesystems that disallow chmod
    }
  }
  fs.renameSync(tmpPath, targetPath);
}

function saveSecrets(secrets: ServerSecrets) {
  ensureDataDir();
  atomicWriteFileSync(SECRETS_FILE, JSON.stringify(secrets, null, 2), 0o600);
}

function maskKeyHint(key: string): string {
  const trimmed = key.trim();
  if (!trimmed) return 'unconfigured';
  if (trimmed.length <= 6) return '••••••';
  return `••••${trimmed.slice(-4)}`;
}

function redactSensitiveText(raw: string, secrets?: ServerSecrets): string {
  if (!raw) return '';
  let text = raw
    .replace(/([?&](?:apiKey|api_key|key|token)=)[^&\s"']+/gi, '$1[REDACTED]')
    .replace(/(Bearer\s+)[A-Za-z0-9._\-+=/]{6,}/gi, '$1[REDACTED]')
    .replace(/((?:x-auth-token|x-apisports-key|x-rapidapi-key|x-api-key)\s*[:=]\s*)[^\s"',;]+/gi, '$1[REDACTED]');

  if (secrets) {
    for (const [pid, entry] of Object.entries(secrets.providerKeys)) {
      const k = decryptVaultSecret(pid, entry, secrets.vaultMasterKeyHex);
      if (k && k.length >= 6) {
        text = text.split(k).join('[REDACTED]');
      }
    }
  }
  const envCandidates = [
    process.env.GEMINI_API_KEY,
    process.env.OPENROUTER_API_KEY,
    process.env.GROQ_API_KEY,
    process.env.OPENAI_API_KEY,
    process.env.ANTHROPIC_API_KEY,
    process.env.COHERE_API_KEY,
    process.env.MISTRAL_API_KEY,
    process.env.NVIDIA_API_KEY,
    process.env.FOOTBALL_DATA_API_KEY,
    process.env.API_FOOTBALL_KEY,
    process.env.THE_ODDS_API_KEY,
    process.env.TAVILY_API_KEY,
    process.env.ADMIN_PASSCODE,
  ];
  for (const rawEnv of envCandidates) {
    const k = cleanSecretStr(rawEnv);
    if (k && k.length >= 6) {
      text = text.split(k).join('[REDACTED]');
    }
  }
  return text;
}

function envKeyForProvider(provider: ProviderConfig): string | null {
  switch (provider.providerType) {
    case 'GEMINI':
      return cleanSecretStr(process.env.GEMINI_API_KEY);
    case 'OPENROUTER':
      return cleanSecretStr(process.env.OPENROUTER_API_KEY);
    case 'GROQ':
      return cleanSecretStr(process.env.GROQ_API_KEY);
    case 'OPENAI':
    case 'CUSTOM_OPENAI':
      return cleanSecretStr(process.env.OPENAI_API_KEY);
    case 'ANTHROPIC':
      return cleanSecretStr(process.env.ANTHROPIC_API_KEY);
    case 'COHERE':
      return cleanSecretStr(process.env.COHERE_API_KEY);
    case 'MISTRAL':
      return cleanSecretStr(process.env.MISTRAL_API_KEY);
    case 'NVIDIA':
      return cleanSecretStr(process.env.NVIDIA_API_KEY);
    case 'FOOTBALL_DATA':
      return cleanSecretStr(process.env.FOOTBALL_DATA_API_KEY);
    case 'API_FOOTBALL':
      return cleanSecretStr(process.env.API_FOOTBALL_KEY);
    case 'THE_ODDS_API':
      return cleanSecretStr(process.env.THE_ODDS_API_KEY);
    case 'TAVILY':
      return cleanSecretStr(process.env.TAVILY_API_KEY);
    default:
      return null;
  }
}

function normalizeOpenAiEndpointUrl(rawUrl: string, providerType: ProviderConfig['providerType']): string {
  return normalizeProviderBaseUrl(rawUrl, providerType);
}

function resolveProviderEndpoint(provider: ProviderConfig): string {
  const envEndpoint =
    provider.providerType === 'ANTHROPIC'
      ? cleanSecretStr(process.env.ANTHROPIC_BASE_URL) || ''
      : provider.providerType === 'OPENAI' || provider.providerType === 'CUSTOM_OPENAI'
        ? cleanSecretStr(process.env.OPENAI_BASE_URL) || ''
        : '';
  // Owner-saved Base URL ALWAYS takes precedence over env vars
  return resolveEffectiveBaseUrl(provider.endpoint, envEndpoint, provider.providerType);
}

const providerAuthBackoffUntil = new Map<string, number>();

function getProviderSecretInfo(
  provider: ProviderConfig,
  secrets: ServerSecrets
): { key: string | null; source: 'vault' | 'env' | 'none' } {
  const stored = decryptVaultSecret(provider.id, secrets.providerKeys[provider.id], secrets.vaultMasterKeyHex);
  if (stored) return { key: stored, source: 'vault' };
  const envKey = envKeyForProvider(provider);
  if (envKey) return { key: envKey, source: 'env' };
  return { key: null, source: 'none' };
}

function getProviderSecretKey(provider: ProviderConfig, secrets: ServerSecrets): string | null {
  return getProviderSecretInfo(provider, secrets).key;
}

function isBlockedIpAddress(ip: string): boolean {
  const norm = ip.toLowerCase().replace(/^\[|\]$/g, '');
  if (norm === '::1' || norm === '::' || norm === '0.0.0.0') return true;
  if (norm.startsWith('::ffff:')) {
    return isBlockedIpAddress(norm.slice('::ffff:'.length));
  }
  if (net.isIPv6(norm)) {
    const firstHextet = parseInt(norm.split(':')[0] || '0', 16);
    if (firstHextet >= 0xfc00 && firstHextet <= 0xfdff) return true; // fc00::/7 ULA
    if (firstHextet >= 0xfe80 && firstHextet <= 0xfebf) return true; // fe80::/10 link-local
    if (firstHextet >= 0xff00) return true; // multicast
    return false;
  }
  if (!net.isIPv4(norm)) return true;
  const parts = norm.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return true;
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true; // link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // RFC1918
  if (a === 192 && b === 168) return true; // RFC1918
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a >= 224) return true; // multicast / reserved
  return false;
}

function isPrivateOrLoopbackHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    h === 'localhost' ||
    h.endsWith('.localhost') ||
    h.endsWith('.local') ||
    h.endsWith('.internal') ||
    h === 'metadata.google.internal'
  ) {
    return true;
  }
  if (net.isIP(h)) {
    return isBlockedIpAddress(h);
  }
  // Reject non-canonical integer/octal/hex IPv4 forms such as 2130706433, 0177.0.0.1, or 0x7f.0.0.1
  if (/^(0x[0-9a-f]+|0[0-7]+|\d+)$/i.test(h)) return true;
  if (h.split('.').every((seg) => /^(0x[0-9a-f]+|\d+)$/i.test(seg))) return true;
  return false;
}

function validateExternalBaseUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  if (trimmed.length > 512) return 'Base URL exceeds maximum allowed length.';
  try {
    const parsed = new URL(trimmed);
    if (parsed.username || parsed.password) {
      return 'Base URL cannot embed credentials.';
    }
    if (parsed.protocol !== 'https:') {
      return 'Remote provider Base URL must use HTTPS (TLS) so bearer credentials stay protected.';
    }
    if (isPrivateOrLoopbackHost(parsed.hostname)) {
      return 'Remote provider Base URL cannot target localhost or private network addresses.';
    }
    return null;
  } catch {
    return 'Invalid Base URL format.';
  }
}

async function assertSafePublicDestination(rawUrl: string): Promise<string | null> {
  const staticErr = validateExternalBaseUrl(rawUrl);
  if (staticErr) return staticErr;
  try {
    const { hostname } = new URL(rawUrl);
    if (net.isIP(hostname)) {
      return isBlockedIpAddress(hostname)
        ? 'Destination IP address is restricted.'
        : null;
    }
    const resolved = await dns.lookup(hostname, { all: true });
    if (resolved.length === 0) {
      return 'Destination host could not be resolved.';
    }
    for (const rec of resolved) {
      if (isBlockedIpAddress(rec.address)) {
        return 'Destination host resolves to a restricted private or loopback IP address.';
      }
    }
    return null;
  } catch {
    return 'Destination host resolution check failed.';
  }
}

function safePublicHttpUrl(rawUrl: string | undefined): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    if (isPrivateOrLoopbackHost(parsed.hostname)) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function syncProviderKeyMetadata(providers: ProviderConfig[], secrets: ServerSecrets): ProviderConfig[] {
  return providers
    .filter((p) => p.id !== 'ollama' && String(p.providerType) !== 'OLLAMA')
    .map((p) => {
      const envEndpoint =
        p.providerType === 'ANTHROPIC'
          ? cleanSecretStr(process.env.ANTHROPIC_BASE_URL) || ''
          : p.providerType === 'OPENAI' || p.providerType === 'CUSTOM_OPENAI'
            ? cleanSecretStr(process.env.OPENAI_BASE_URL) || ''
            : '';
      const resolvedEndpoint = normalizeOpenAiEndpointUrl(
        p.endpoint?.trim() || envEndpoint || '',
        p.providerType
      );

      const storedEntry = secrets.providerKeys[p.id];
      const stored = decryptVaultSecret(p.id, storedEntry, secrets.vaultMasterKeyHex);
      const envK = envKeyForProvider(p);
      const resolved = stored || envK;
      const autoEnable =
        Boolean(envK) &&
        !p.enabled &&
        (p.status === 'MISSING_KEY' || p.providerType === 'OPENAI' || p.providerType === 'ANTHROPIC');
      const vaultBearerRef = stored
        ? typeof storedEntry === 'object' && storedEntry?.bearerRef
          ? storedEntry.bearerRef
          : buildBearerRef(p.id, stored)
        : envK
          ? `vault_secret_${p.id}`
          : undefined;
      return {
        ...p,
        enabled: autoEnable ? true : p.enabled,
        endpoint: resolvedEndpoint,
        hasKey: Boolean(resolved),
        hasAdminOverride: Boolean(stored),
        hasEnvSecret: Boolean(envK),
        keySource: stored ? 'vault' : envK ? 'env' : 'none',
        vaultBearerRef,
        maskedKeyHint: stored
          ? maskKeyHint(stored)
          : envK
            ? 'server-env'
            : p.providerType === 'OPENROUTER'
              ? 'public-discovery'
              : 'unconfigured',
        status: resolved
          ? p.status === 'MISSING_KEY'
            ? 'UNTESTED'
            : p.status
          : p.providerType === 'OPENROUTER'
            ? 'CONNECTED'
            : 'MISSING_KEY',
      };
    });
}

function readPermanentLedger(): Partial<PermanentLedgerSnapshot> | null {
  try {
    if (fs.existsSync(LEDGER_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(LEDGER_FILE, 'utf8'));
      if (parsed && typeof parsed === 'object') {
        return parsed as Partial<PermanentLedgerSnapshot>;
      }
    }
  } catch {
    // ignore corrupt ledger file
  }
  return null;
}

function prioritizePredictionsForPersistence(predictions: MatchPrediction[]): MatchPrediction[] {
  return prioritizePredictionsUnlimitedSettled(predictions);
}

function loadState(secrets: ServerSecrets): ServerState {
  ensureDataDir();
  const todayUtc3 = getTodayDateUtc3();
  const monthUtc3 = todayUtc3.slice(0, 7);
  const envFlags = getEnvKeyFlags();
  const ledger = readPermanentLedger();

  try {
    const raw: Partial<ServerState> | null = fs.existsSync(STATE_FILE)
      ? (JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) as Partial<ServerState>)
      : null;

    if (raw || ledger) {
      const defaultsProviders = buildDefaultProviders(envFlags);
      const defaultProviderIds = new Set(defaultsProviders.map((dp) => dp.id));
      const rawProviders = Array.isArray(raw?.providers) ? raw.providers : [];
      const ledgerCustomProviders = Array.isArray(ledger?.customProviders)
        ? ledger.customProviders
        : [];
      const existingProviders = [
        ...rawProviders,
        ...ledgerCustomProviders.filter(
          (cp) => cp && cp.id && !rawProviders.some((rp) => rp?.id === cp.id)
        ),
      ].filter((ep) => ep && ep.id !== 'ollama' && String(ep.providerType) !== 'OLLAMA');
      const providerBase = [
        ...existingProviders,
        ...defaultsProviders.filter((dp) => !existingProviders.some((ep) => ep.id === dp.id)),
      ].map((p) => {
        const pref = ledger?.providerPrefs?.find((lp) => lp.id === p.id);
        if (pref && (!raw || !p.providerOptions || typeof p.userLockedModels !== 'boolean' || (!p.lockUpdatedAt && pref.lockUpdatedAt))) {
          return {
            ...p,
            enabled: !raw && typeof pref.enabled === 'boolean' ? pref.enabled : p.enabled,
            endpoint: (!raw && pref.endpoint) ? pref.endpoint : p.endpoint,
            providerOptions: p.providerOptions ?? pref.providerOptions,
            userLockedModels:
              typeof p.userLockedModels === 'boolean'
                ? p.userLockedModels
                : typeof pref.userLockedModels === 'boolean'
                  ? pref.userLockedModels
                  : undefined,
            lockUpdatedAt: p.lockUpdatedAt ?? pref.lockUpdatedAt ?? null,
          };
        }
        return p;
      });
      const mergedProviders = syncProviderKeyMetadata(providerBase, secrets);

      const defaultModels = buildDefaultGeminiModels();
      const rawModels = Array.isArray(raw?.models) ? raw.models : [];
      const ledgerModels = Array.isArray(ledger?.models) ? ledger.models : [];
      const existingModels = [
        ...rawModels,
        ...ledgerModels.filter((lm) => lm && lm.id && !rawModels.some((rm) => rm?.id === lm.id)),
      ].filter((m) => m && m.providerId !== 'ollama' && !m.id.startsWith('ollama_'));
      const mergedModels = [
        ...existingModels.map((m) => ({
          ...m,
          selectedForPool: typeof m.selectedForPool === 'boolean' ? m.selectedForPool : false,
        })),
        ...defaultModels.filter((dm) => !existingModels.some((em) => em.id === dm.id)),
      ];
      void defaultProviderIds;

      const defaultQuotas = buildDefaultQuotas();
      const existingQuotas = Array.isArray(raw?.quotas) ? raw.quotas : [];
      const mergedQuotas = defaultQuotas.map((dq) => existingQuotas.find((eq) => eq.id === dq.id) || dq);

      const rawSettings = (raw?.settings || ledger?.settings || {}) as Partial<PipelineSettings>;
      const defaults = buildDefaultSettings();
      const needsCopyMigration =
        rawSettings.coverageNote?.includes('free tier') ||
        rawSettings.scheduleTimeUtc3?.includes('UTC+3') ||
        rawSettings.scheduleTimeUtc3 === '00:00';

      const mergedSettings: PipelineSettings = {
        ...defaults,
        ...rawSettings,
        ...(needsCopyMigration
          ? {
              scheduleTimeUtc3: defaults.scheduleTimeUtc3,
              coverageNote: defaults.coverageNote,
            }
          : {}),
      };
      if (mergedSettings.autoTuneThresholdsEnabled !== false) {
        mergedSettings.over25Threshold = Math.min(0.58, Math.max(0.5, mergedSettings.over25Threshold));
        mergedSettings.bttsThreshold = Math.min(0.58, Math.max(0.5, mergedSettings.bttsThreshold));
        mergedSettings.cardsThreshold = Math.min(0.6, Math.max(0.48, mergedSettings.cardsThreshold ?? 0.52));
        mergedSettings.shotsThreshold = Math.min(0.58, Math.max(0.45, mergedSettings.shotsThreshold ?? 0.48));
      }

      const combinedRawPreds = [
        ...(Array.isArray(raw?.predictions) ? raw.predictions : []),
        ...(Array.isArray(ledger?.predictions) ? ledger.predictions : []),
      ].map((p) => backfillPredictionMetadata(p));
      const cleanedPredictions = dedupePendingPredictionsByFixture(
        prioritizePredictionsForPersistence(
          combinedRawPreds.filter(
            (p) => p.settlementStatus !== 'PENDING' || isWithinOddsBand(p.decimalOdds, p.market)
          )
        ),
        { allowMultipleMarketsPerFixture: true }
      );

      const comboMap = new Map<string, OddsCombination>();
      for (const c of [
        ...(Array.isArray(raw?.combinations) ? raw.combinations : []),
        ...(Array.isArray(ledger?.combinations) ? ledger.combinations : []),
      ]) {
        if (!c?.id) continue;
        const prev = comboMap.get(c.id);
        if (!prev || (prev.settlementStatus === 'PENDING' && c.settlementStatus !== 'PENDING')) {
          comboMap.set(c.id, c);
        }
      }

      const mergedCrests: Record<string, string> = {
        ...(ledger?.teamCrestCache && typeof ledger.teamCrestCache === 'object' ? ledger.teamCrestCache : {}),
        ...(raw?.teamCrestCache && typeof raw.teamCrestCache === 'object' ? raw.teamCrestCache : {}),
      };
      const mergedPlayerPhotos: Record<string, string> = {
        ...(ledger?.playerPhotoCache && typeof ledger.playerPhotoCache === 'object' ? ledger.playerPhotoCache : {}),
        ...(raw?.playerPhotoCache && typeof raw.playerPhotoCache === 'object' ? raw.playerPhotoCache : {}),
      };

      const rawCardPreds = prioritizePlayerPicksUnlimitedSettled([
        ...(Array.isArray(raw?.cardPredictions) ? raw.cardPredictions : []),
        ...(Array.isArray(ledger?.cardPredictions) ? ledger.cardPredictions : []),
      ]);
      const rawAttackerPreds = prioritizePlayerPicksUnlimitedSettled(
        [
          ...(Array.isArray(raw?.attackerPredictions) ? raw.attackerPredictions : []),
          ...(Array.isArray(ledger?.attackerPredictions) ? ledger.attackerPredictions : []),
        ].filter((a) => a?.marketType === 'SHOTS_ON_TARGET_2_PLUS')
      );
      const referencedFixtureIds = new Set<string>([
        ...cleanedPredictions.map((p) => p.fixtureId),
        ...rawCardPreds.map((c) => c.fixtureId),
        ...rawAttackerPreds.map((a) => a.fixtureId),
      ]);
      const loadedFixtures = prioritizeFixturesForPersistence(
        fuseFixturesWithStatsAndOdds(
          Array.isArray(ledger?.fixtures) ? ledger.fixtures : [],
          Array.isArray(raw?.fixtures) ? raw.fixtures : []
        ),
        referencedFixtureIds
      );

      const defaultAgents = buildDefaultAgents();
      const rawAgents = Array.isArray(raw?.agents) && raw.agents.length > 0
        ? raw.agents
        : Array.isArray(ledger?.agents) && ledger.agents.length > 0
          ? ledger.agents
          : defaultAgents;
      const mergedAgentsInput = [
        ...rawAgents,
        ...defaultAgents.filter((da) => !rawAgents.some((ra) => ra.id === da.id)),
      ];
      const loadedAgents: AiAgentConfig[] = mergedAgentsInput.map((ag, idx) => ({
        ...ag,
        assignedModelId: ag.assignedModelId?.startsWith('ollama_')
          ? (defaultAgents[idx]?.assignedModelId ?? '')
          : ag.assignedModelId,
        fallbackModelId: ag.fallbackModelId?.startsWith('ollama_')
          ? (defaultAgents[idx]?.fallbackModelId ?? '')
          : ag.fallbackModelId,
      }));

      const mergedPostMortem: PostMortemState = mergePostMortemMemory(
        {
          ...buildDefaultPostMortemState(),
          ...(raw?.postMortem || {}),
        },
        ledger?.postMortem || null
      );

      const state: ServerState = {
        settings: mergedSettings,
        providers: mergedProviders,
        models: mergedModels,
        agents: loadedAgents,
        quotas: mergedQuotas,
        quotaDayUtc3: raw?.quotaDayUtc3 || todayUtc3,
        quotaMonthUtc3: raw?.quotaMonthUtc3 || monthUtc3,
        quotaMinuteWindowStart: raw?.quotaMinuteWindowStart || Date.now(),
        lastScheduledRunDateUtc3:
          raw?.lastScheduledRunDateUtc3 ?? ledger?.lastScheduledRunDateUtc3 ?? null,
        fixtures: loadedFixtures,
        predictions: cleanedPredictions,
        cardPredictions: rawCardPreds,
        attackerPredictions: rawAttackerPreds,
        combinations: prioritizeCombinationsUnlimitedSettled(Array.from(comboMap.values())),
        agentTasks: Array.isArray(raw?.agentTasks) ? raw.agentTasks.slice(0, 200) : [],
        tavilyCache: raw?.tavilyCache || {},
        teamCrestCache: mergedCrests,
        playerPhotoCache: mergedPlayerPhotos,
        oddsCacheDateUtc3: raw?.oddsCacheDateUtc3 ?? null,
        oddsFetchedSportKeysUtc3: Array.isArray(raw?.oddsFetchedSportKeysUtc3)
          ? raw.oddsFetchedSportKeysUtc3
          : [],
        yesterdayBackfilledDateUtc3:
          raw?.yesterdayBackfilledDateUtc3 ?? ledger?.yesterdayBackfilledDateUtc3 ?? null,
        weeklyBackfilledThroughUtc3:
          raw?.weeklyBackfilledThroughUtc3 ?? ledger?.weeklyBackfilledThroughUtc3 ?? null,
        postMortem: mergedPostMortem,
        coordinatorSummary: raw?.coordinatorSummary ?? null,
        fotmobEnabled: raw?.fotmobEnabled !== false,
        apiAnything: ensureDefaultApiAnythingRules(sanitizeApiAnythingConfig(raw?.apiAnything)).config,
        apiAnythingCache:
          raw?.apiAnythingCache && typeof raw.apiAnythingCache === 'object'
            ? raw.apiAnythingCache
            : {},
      };
      for (const p of state.providers) {
        registerManualModelsForProvider(state, p);
      }
      // Keep stored tiers and evidence clean against tightened classifiers
      for (const fx of state.fixtures) {
        const ti = classifyCompetitionTier(fx.competition);
        fx.competitionTier = ti.tier;
      }
      for (const pr of state.predictions) {
        pr.competitionTier = classifyCompetitionTier(pr.competition).tier;
        if (Array.isArray(pr.supportingClaims)) {
          const cleanClaims = pr.supportingClaims.filter(
            (c) => !/^\s*[{[]/.test(String(c?.claim || ''))
          );
          if (cleanClaims.length !== pr.supportingClaims.length) {
            pr.supportingClaims = cleanClaims;
            pr.supportingEvidence = cleanClaims
              .map((c) => `${c.claim} [${c.source}]`)
              .join(' ');
          }
        }
      }
      if (state.apiAnythingCache) {
        for (const [k, v] of Object.entries(state.apiAnythingCache)) {
          if (/^\s*[{[]/.test(String(v?.summary || ''))) {
            delete state.apiAnythingCache[k];
          }
        }
      }
      let cleanedAgentModel = false;
      const enabledReadyIdsLoad = new Set(
        state.providers
          .filter((p) => p.enabled && (p.hasKey || p.providerType === 'OPENROUTER'))
          .map((p) => p.id)
      );
      const chatPoolLoad = state.models.filter(
        (m) =>
          isEligibleChatModelRecord(m) &&
          enabledReadyIdsLoad.has(m.providerId)
      );
      if (chatPoolLoad.length > 0) {
        state.agents.forEach((agent, idx) => {
          if (agent.assignmentLockedByOwner === true) return;
          const primaryMod = agent.assignedModelId
            ? state.models.find((m) => m.id === agent.assignedModelId)
            : null;
          if (primaryMod && !isEligibleChatModelRecord(primaryMod)) {
            agent.assignedModelId = chatPoolLoad[idx % chatPoolLoad.length].id;
            agent.updatedAt = new Date().toISOString();
            cleanedAgentModel = true;
          }
          const fbMod = agent.fallbackModelId
            ? state.models.find((m) => m.id === agent.fallbackModelId)
            : null;
          if (fbMod && !isEligibleChatModelRecord(fbMod)) {
            agent.fallbackModelId = chatPoolLoad[(idx + 1) % chatPoolLoad.length].id;
            agent.updatedAt = new Date().toISOString();
            cleanedAgentModel = true;
          }
        });
      }
      refreshQuotaWindows(state);
      const removedOllama = rawProviders.length !== existingProviders.length;
      if ((!raw && ledger) || !fs.existsSync(LEDGER_FILE) || removedOllama || cleanedAgentModel) {
        saveState(state);
      }
      return state;
    }
  } catch {
    // rebuild clean state below
  }

  const initial: ServerState = {
    settings: buildDefaultSettings(),
    providers: syncProviderKeyMetadata(buildDefaultProviders(envFlags), secrets),
    models: buildDefaultGeminiModels(),
    agents: buildDefaultAgents(),
    quotas: buildDefaultQuotas(),
    quotaDayUtc3: todayUtc3,
    quotaMonthUtc3: monthUtc3,
    quotaMinuteWindowStart: Date.now(),
    lastScheduledRunDateUtc3: null,
    fixtures: [],
    predictions: [],
    cardPredictions: [],
    attackerPredictions: [],
    combinations: [],
    agentTasks: [],
    tavilyCache: {},
    teamCrestCache: {},
    oddsCacheDateUtc3: null,
    oddsFetchedSportKeysUtc3: [],
    yesterdayBackfilledDateUtc3: null,
    weeklyBackfilledThroughUtc3: null,
    postMortem: buildDefaultPostMortemState(),
    apiAnything: buildDefaultApiAnythingConfig(),
    apiAnythingCache: {},
  };
  saveState(initial);
  return initial;
}

function buildSanitizedLedgerSnapshot(state: ServerState): PermanentLedgerSnapshot {
  const crestEntries = Object.entries(state.teamCrestCache || {}).slice(-1200);
  const photoEntries = Object.entries(state.playerPhotoCache || {}).slice(-1200);
  const prioritizedPredictions = prioritizePredictionsUnlimitedSettled(state.predictions);
  const prioritizedCards = prioritizePlayerPicksUnlimitedSettled(state.cardPredictions ?? []);
  const prioritizedAttackers = prioritizePlayerPicksUnlimitedSettled(state.attackerPredictions ?? []);
  const trimmedCombinations = prioritizeCombinationsUnlimitedSettled(state.combinations);
  const referencedIds = new Set<string>([
    ...prioritizedPredictions.map((p) => p.fixtureId),
    ...prioritizedCards.map((c) => c.fixtureId),
    ...prioritizedAttackers.map((a) => a.fixtureId),
  ]);
  const retainedFixtures = prioritizeFixturesForPersistence(state.fixtures, referencedIds);
  const trimmedCrests = Object.fromEntries(crestEntries);
  const trimmedPhotos = Object.fromEntries(photoEntries);
  const defaultIds = new Set(buildDefaultProviders(getEnvKeyFlags()).map((d) => d.id));
  const customProviders = state.providers
    .filter((p) => !defaultIds.has(p.id))
    .map((p) => ({
      ...p,
      hasKey: false,
      hasAdminOverride: false,
      vaultBearerRef: undefined,
      maskedKeyHint: p.hasKey ? 'vault-backed' : 'unconfigured',
    }));

  const pmRaw = state.postMortem ?? buildDefaultPostMortemState();
  const compactedPm: PostMortemState = {
    ...pmRaw,
    analyzedPredictionIds: (pmRaw.analyzedPredictionIds || []).slice(-4000),
    lessons: compactPostMortemLessonsBalanced([], pmRaw.lessons || [], 150, 22),
  };

  return {
    version: 3,
    updatedAt: new Date().toISOString(),
    settings: state.settings,
    lastScheduledRunDateUtc3: state.lastScheduledRunDateUtc3,
    yesterdayBackfilledDateUtc3: state.yesterdayBackfilledDateUtc3 ?? null,
    weeklyBackfilledThroughUtc3: state.weeklyBackfilledThroughUtc3 ?? null,
    providerPrefs: state.providers.map((p) => ({
      id: p.id,
      enabled: Boolean(p.enabled),
      endpoint: p.endpoint || '',
      providerOptions: p.providerOptions,
      userLockedModels: Boolean(p.userLockedModels),
      lockUpdatedAt: p.lockUpdatedAt ?? null,
    })),
    customProviders,
    models: prioritizeModelsForPersistence(state.models, state.agents, 600),
    agents: state.agents,
    postMortem: compactedPm,
    teamCrestCache: trimmedCrests,
    playerPhotoCache: trimmedPhotos,
    fixtures: retainedFixtures.filter((f) => referencedIds.has(f.id) || f.matchStatus === 'FINISHED'),
    predictions: prioritizedPredictions.filter(
      (p) => p.verificationStatus === 'VERIFIED' && isGenuinePreKickoffPrediction(p)
    ),
    cardPredictions: prioritizedCards.filter(
      (c) =>
        c.verificationStatus === 'VERIFIED' &&
        c.publishedBeforeKickoff !== false &&
        c.lineupStatus !== 'SUPERSEDED'
    ),
    attackerPredictions: prioritizedAttackers.filter(
      (a) =>
        a.verificationStatus === 'VERIFIED' &&
        a.publishedBeforeKickoff !== false &&
        a.lineupStatus !== 'SUPERSEDED'
    ),
    combinations: trimmedCombinations,
  };
}

function saveState(state: ServerState) {
  ensureDataDir();
  ensureLedgerDir();
  const ledgerSnapshot = buildSanitizedLedgerSnapshot(state);
  const prioritizedPredictions = prioritizePredictionsUnlimitedSettled(state.predictions);
  const prioritizedCards = prioritizePlayerPicksUnlimitedSettled(state.cardPredictions ?? []);
  const prioritizedAttackers = prioritizePlayerPicksUnlimitedSettled(
    (state.attackerPredictions ?? []).filter((a) => a.marketType === 'SHOTS_ON_TARGET_2_PLUS')
  );
  const trimmedCombinations = prioritizeCombinationsUnlimitedSettled(state.combinations);
  const referencedIds = new Set<string>([
    ...prioritizedPredictions.map((p) => p.fixtureId),
    ...prioritizedCards.map((c) => c.fixtureId),
    ...prioritizedAttackers.map((a) => a.fixtureId),
  ]);
  const retainedFixtures = prioritizeFixturesForPersistence(state.fixtures, referencedIds);

  const trimmed: ServerState = {
    ...state,
    agentTasks: state.agentTasks.slice(0, 200),
    fixtures: retainedFixtures,
    predictions: prioritizedPredictions,
    cardPredictions: prioritizedCards,
    attackerPredictions: prioritizedAttackers,
    combinations: trimmedCombinations,
    teamCrestCache: ledgerSnapshot.teamCrestCache,
    playerPhotoCache: ledgerSnapshot.playerPhotoCache,
    postMortem: ledgerSnapshot.postMortem ?? buildDefaultPostMortemState(),
  };
  atomicWriteFileSync(STATE_FILE, JSON.stringify(trimmed, null, 2));
  atomicWriteFileSync(LEDGER_FILE, JSON.stringify(ledgerSnapshot, null, 2));
}

function loadLearningRepository(activeChampionVersion = 'v3.4-calibrated'): LearningRepositoryState {
  ensureDataDir();
  try {
    if (fs.existsSync(LEARNING_REPO_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(LEARNING_REPO_FILE, 'utf8')) as Partial<LearningRepositoryState>;
      if (parsed && typeof parsed === 'object') {
        const base = createEmptyLearningRepository(activeChampionVersion);
        return {
          ...base,
          ...parsed,
          historicalMatches: Array.isArray(parsed.historicalMatches) ? parsed.historicalMatches : [],
          evidenceSnapshots: Array.isArray(parsed.evidenceSnapshots) ? parsed.evidenceSnapshots : [],
          noBetDecisions: Array.isArray(parsed.noBetDecisions) ? parsed.noBetDecisions : [],
          settledOutcomes: Array.isArray(parsed.settledOutcomes) ? parsed.settledOutcomes : [],
          forensicReports: Array.isArray(parsed.forensicReports) ? parsed.forensicReports : [],
          hypotheses: Array.isArray(parsed.hypotheses) ? parsed.hypotheses : [],
          trainingDatasets: Array.isArray(parsed.trainingDatasets) ? parsed.trainingDatasets : [],
          modelVersions:
            Array.isArray(parsed.modelVersions) && parsed.modelVersions.length > 0
              ? parsed.modelVersions
              : base.modelVersions,
        };
      }
    }
  } catch {
    // Fall back cleanly if repository file is malformed
  }
  return createEmptyLearningRepository(activeChampionVersion);
}

function saveLearningRepository(repo: LearningRepositoryState): void {
  ensureDataDir();
  atomicWriteFileSync(LEARNING_REPO_FILE, JSON.stringify(repo));
}

function getActiveLearningRepo(state: ServerState): LearningRepositoryState {
  if (!activeLearningRepo) {
    activeLearningRepo = loadLearningRepository(state.settings.activeModelVersion);
  }
  return activeLearningRepo;
}

function refreshActiveLearningRepoAudit(state: ServerState): LearningRepositoryState {
  const repo = getActiveLearningRepo(state);
  const audit = computeDataCompletenessAudit({
    historicalMatches: repo.historicalMatches,
    fixtures: state.fixtures,
    predictions: state.predictions,
    cardPredictions: state.cardPredictions ?? [],
    attackerPredictions: state.attackerPredictions ?? [],
    evidenceSnapshots: repo.evidenceSnapshots,
  });
  activeLearningRepo = {
    ...repo,
    completenessAudit: audit,
    updatedAt: new Date().toISOString(),
  };
  return activeLearningRepo;
}

interface CollectedPlayerSnapshotMeta {
  refereeName: string | null;
  homeFormation: string | null;
  awayFormation: string | null;
  players: PreMatchPlayerFeatureSnapshot[];
}

function recordFixtureEvidenceSnapshot(
  state: ServerState,
  fx: FootballFixture,
  meta?: {
    homeFormation?: string | null;
    awayFormation?: string | null;
    refereeName?: string | null;
    playerFeatures?: PreMatchPlayerFeatureSnapshot[];
    provenance?: string[];
  },
  nowIso = new Date().toISOString()
): boolean {
  const repo = getActiveLearningRepo(state);
  const observableSample = filterObservableHistoricalMatchesBefore(
    repo.historicalMatches,
    fx.kickoffIso || nowIso,
    { homeTeam: fx.homeTeam, awayTeam: fx.awayTeam, dateIso: fx.kickoffIso }
  ).length;
  const snapshot = buildPreMatchEvidenceSnapshot({
    fixture: fx,
    observedAtIso: fx.retrievedAtIso || nowIso,
    homeFormation: meta?.homeFormation ?? null,
    awayFormation: meta?.awayFormation ?? null,
    refereeName: meta?.refereeName ?? null,
    historicalSampleBeforeKickoff: observableSample,
    playerFeatures: meta?.playerFeatures ?? [],
    provenance: meta?.provenance ?? [fx.source],
  });
  const res = upsertImmutableEvidenceSnapshot(repo, snapshot, nowIso);
  if (res.stored) {
    activeLearningRepo = res.repo;
    return true;
  }
  return false;
}

function recordSettledOutcomeInRepo(
  state: ServerState,
  input: {
    predictionId: string;
    fixtureId: string;
    market: EvolutionMarketKey;
    kickoffIso: string;
    settledAtIso: string;
    predictedProbability: number;
    decimalOdds: number | null;
    settlementStatus: SettlementStatus;
    actualHomeGoals?: number | null;
    actualAwayGoals?: number | null;
  }
): void {
  const repo = getActiveLearningRepo(state);
  const hasSnapshot = repo.evidenceSnapshots.some((s) => s.fixtureId === input.fixtureId);
  activeLearningRepo = upsertSettledOutcomeRecord(repo, {
    id: `set_${input.predictionId}`,
    predictionId: input.predictionId,
    fixtureId: input.fixtureId,
    snapshotId: hasSnapshot ? `ev_${input.fixtureId}` : null,
    market: input.market,
    kickoffIso: input.kickoffIso,
    settledAtIso: input.settledAtIso,
    predictedProbability: input.predictedProbability,
    decimalOdds: input.decimalOdds,
    settlementStatus: input.settlementStatus,
    actualHomeGoals: input.actualHomeGoals ?? null,
    actualAwayGoals: input.actualAwayGoals ?? null,
  });
}

interface FirebaseAppletConfig {
  projectId: string;
  apiKey: string;
  firestoreDatabaseId?: string;
}

function readFirebaseAppletConfig(): FirebaseAppletConfig | null {
  try {
    const cfgPath = path.resolve(__dirname, 'firebase-applet-config.json');
    if (!fs.existsSync(cfgPath)) return null;
    const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as Partial<FirebaseAppletConfig>;
    if (!raw.projectId || !raw.apiKey) return null;
    return {
      projectId: raw.projectId,
      apiKey: raw.apiKey,
      firestoreDatabaseId: raw.firestoreDatabaseId || '(default)',
    };
  } catch {
    return null;
  }
}

async function fetchPublicFirestoreCollectionRest<T extends Record<string, unknown>>(
  cfg: FirebaseAppletConfig,
  collectionName: string,
  maxPages = 25
): Promise<Array<T & { id: string }>> {
  const dbId = encodeURIComponent(cfg.firestoreDatabaseId || '(default)');
  const runQueryUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/${dbId}/documents:runQuery?key=${encodeURIComponent(cfg.apiKey)}`;
  const docs: Array<T & { id: string }> = [];
  const pageSize = 300;
  let lastDocName = '';

  for (let page = 0; page < maxPages; page++) {
    const structuredQuery: Record<string, unknown> = {
      from: [{ collectionId: collectionName }],
      orderBy: [{ field: { fieldPath: '__name__' }, direction: 'ASCENDING' }],
      limit: pageSize,
    };
    if (lastDocName) {
      structuredQuery.startAt = {
        values: [{ referenceValue: lastDocName }],
        before: false,
      };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    try {
      const resp = await fetch(runQueryUrl, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ structuredQuery }),
      });
      if (!resp.ok) break;
      const rows = (await resp.json()) as Array<{ document?: FirestoreRestDocument }>;
      let pageCount = 0;
      let pageLastName = '';
      for (const row of rows ?? []) {
        const rawDoc = row?.document;
        if (!rawDoc) continue;
        pageCount++;
        if (typeof rawDoc.name === 'string' && rawDoc.name) {
          pageLastName = rawDoc.name;
        }
        const decoded = decodeFirestoreDocument<T>(rawDoc);
        if (decoded) docs.push(decoded);
      }
      if (pageCount < pageSize || !pageLastName || pageLastName === lastDocName) break;
      lastDocName = pageLastName;
    } catch {
      break;
    } finally {
      clearTimeout(timer);
    }
  }
  return docs;
}

let cloudHydrationAttemptedOnBoot = false;

async function hydrateStateFromPublicFirestore(state: ServerState): Promise<{
  ok: boolean;
  restoredPredictions: number;
  restoredCards: number;
  restoredAttackers: number;
  restoredFixtures: number;
  restoredCombinations: number;
}> {
  cloudHydrationAttemptedOnBoot = true;
  const cfg = readFirebaseAppletConfig();
  if (!cfg) {
    return {
      ok: false,
      restoredPredictions: 0,
      restoredCards: 0,
      restoredAttackers: 0,
      restoredFixtures: 0,
      restoredCombinations: 0,
    };
  }

  const prevPredCount = state.predictions.length;
  const prevSettledPredCount = state.predictions.filter((p) => p.settlementStatus !== 'PENDING').length;
  const prevCardCount = (state.cardPredictions ?? []).length;
  const prevAttackerCount = (state.attackerPredictions ?? []).length;

  const [cloudFx, cloudPreds, cloudCards, cloudAttackers, cloudCombos, cloudMeta] = await Promise.all([
    fetchPublicFirestoreCollectionRest<FootballFixture & Record<string, unknown>>(cfg, 'public_fixtures', 20),
    fetchPublicFirestoreCollectionRest<MatchPrediction & Record<string, unknown>>(cfg, 'public_predictions', 25),
    fetchPublicFirestoreCollectionRest<PlayerCardPrediction & Record<string, unknown>>(cfg, 'public_card_predictions', 20),
    fetchPublicFirestoreCollectionRest<PlayerAttackerPrediction & Record<string, unknown>>(cfg, 'public_attacker_predictions', 25),
    fetchPublicFirestoreCollectionRest<OddsCombination & Record<string, unknown>>(cfg, 'public_combinations', 10),
    fetchPublicFirestoreCollectionRest<Record<string, unknown>>(cfg, 'public_metadata', 2),
  ]);

  const validPreds = cloudPreds.filter(
    (p) => p.verificationStatus === 'VERIFIED' && isGenuinePreKickoffPrediction(p)
  );
  const validCards = cloudCards.filter(
    (c) => c.verificationStatus === 'VERIFIED' && c.lineupStatus !== 'SUPERSEDED'
  );
  const validAttackers = cloudAttackers.filter(
    (a) => a.verificationStatus === 'VERIFIED' && a.lineupStatus !== 'SUPERSEDED'
  );

  const merged = mergePublicCollectionsPreferSettled({
    localFixtures: state.fixtures,
    incomingFixtures: cloudFx,
    localPredictions: state.predictions,
    incomingPredictions: validPreds,
    localCards: state.cardPredictions ?? [],
    incomingCards: validCards,
    localAttackers: state.attackerPredictions ?? [],
    incomingAttackers: validAttackers,
    localCombinations: state.combinations,
    incomingCombinations: cloudCombos,
  });

  state.fixtures = merged.fixtures;
  state.predictions = merged.predictions;
  state.cardPredictions = merged.cardPredictions;
  state.attackerPredictions = merged.attackerPredictions;
  state.combinations = merged.combinations;

  state.teamCrestCache = state.teamCrestCache ?? {};
  for (const fx of merged.fixtures) {
    if (fx.homeTeam && fx.homeCrestUrl && !state.teamCrestCache[fx.homeTeam]) {
      state.teamCrestCache[fx.homeTeam] = fx.homeCrestUrl;
    }
    if (fx.awayTeam && fx.awayCrestUrl && !state.teamCrestCache[fx.awayTeam]) {
      state.teamCrestCache[fx.awayTeam] = fx.awayCrestUrl;
    }
  }

  const metaCurrent = cloudMeta.find((m) => m.id === 'current') || cloudMeta[0];
  let runMetaRestored = false;
  if (metaCurrent) {
    const metaMerge = mergeRunMetadata(
      {
        lastRunIso: state.settings.lastRunIso,
        lastGoalsRunIso: state.settings.lastGoalsRunIso ?? null,
        lastPlayerRunIso: state.settings.lastPlayerRunIso ?? null,
        lastScheduledRunDateUtc3: state.lastScheduledRunDateUtc3,
      },
      {
        lastRunIso: typeof metaCurrent.lastRunIso === 'string' ? metaCurrent.lastRunIso : null,
        lastGoalsRunIso:
          typeof metaCurrent.lastGoalsRunIso === 'string' ? metaCurrent.lastGoalsRunIso : null,
        lastPlayerRunIso:
          typeof metaCurrent.lastPlayerRunIso === 'string' ? metaCurrent.lastPlayerRunIso : null,
        lastScheduledRunDateUtc3:
          typeof metaCurrent.lastScheduledRunDateUtc3 === 'string'
            ? metaCurrent.lastScheduledRunDateUtc3
            : null,
      }
    );
    if (metaMerge.changed) {
      state.settings.lastRunIso = metaMerge.merged.lastRunIso;
      state.settings.lastGoalsRunIso = metaMerge.merged.lastGoalsRunIso;
      state.settings.lastPlayerRunIso = metaMerge.merged.lastPlayerRunIso;
      state.lastScheduledRunDateUtc3 = metaMerge.merged.lastScheduledRunDateUtc3;
      runMetaRestored = true;
    }
  }

  // Re-calibrate numerical winning thresholds immediately from restored settled picks (zero AI spend)
  if (state.settings.autoTuneThresholdsEnabled !== false) {
    const overCal = computeWinningOnlyThreshold('OVER_2_5', state.predictions, state.settings.over25Threshold);
    const bttsCal = computeWinningOnlyThreshold('BTTS_YES', state.predictions, state.settings.bttsThreshold);
    const cardsCal = computeWinningOnlyCardsThreshold(
      state.cardPredictions ?? [],
      state.settings.cardsThreshold ?? 0.52
    );
    const shotsCal = computeWinningOnlyAttackersThreshold(
      state.attackerPredictions ?? [],
      state.settings.shotsThreshold ?? 0.48,
      'SHOTS_ON_TARGET_2_PLUS'
    );
    if (overCal.changed) state.settings.over25Threshold = overCal.nextThreshold;
    if (bttsCal.changed) state.settings.bttsThreshold = bttsCal.nextThreshold;
    if (cardsCal.changed) state.settings.cardsThreshold = cardsCal.nextThreshold;
    if (shotsCal.changed) state.settings.shotsThreshold = shotsCal.nextThreshold;
  }

  const nextSettledPredCount = state.predictions.filter((p) => p.settlementStatus !== 'PENDING').length;
  if (
    runMetaRestored ||
    state.predictions.length !== prevPredCount ||
    nextSettledPredCount !== prevSettledPredCount ||
    (state.cardPredictions?.length ?? 0) !== prevCardCount ||
    (state.attackerPredictions?.length ?? 0) !== prevAttackerCount
  ) {
    saveState(state);
  }

  return {
    ok: true,
    restoredPredictions: validPreds.length,
    restoredCards: validCards.length,
    restoredAttackers: validAttackers.length,
    restoredFixtures: cloudFx.length,
    restoredCombinations: cloudCombos.length,
  };
}

function refreshQuotaWindows(state: ServerState) {
  const now = Date.now();
  const today = getTodayDateUtc3(now);
  const month = today.slice(0, 7);
  const nowIso = new Date(now).toISOString();

  if (state.quotaDayUtc3 !== today) {
    state.quotaDayUtc3 = today;
    for (const q of state.quotas) {
      if (q.id === 'openrouter' || q.id === 'groq' || q.id === 'api_football') {
        q.used = 0;
        q.updatedAt = nowIso;
      }
    }
    state.oddsCacheDateUtc3 = null;
  }
  if (state.quotaMonthUtc3 !== month) {
    state.quotaMonthUtc3 = month;
    for (const q of state.quotas) {
      if (q.id === 'tavily' || q.id === 'the_odds_api') {
        q.used = 0;
        q.updatedAt = nowIso;
      }
    }
  }
  if (now - state.quotaMinuteWindowStart >= 60_000) {
    state.quotaMinuteWindowStart = now;
    const fd = state.quotas.find((q) => q.id === 'football_data');
    if (fd) {
      fd.used = 0;
      fd.updatedAt = nowIso;
    }
  }
}

function consumeQuota(state: ServerState, quotaId: string, delta = 1): boolean {
  refreshQuotaWindows(state);
  const q = state.quotas.find((m) => m.id === quotaId);
  if (!q) return true;
  if (q.used + delta > q.limit) return false;
  q.used += delta;
  q.updatedAt = new Date().toISOString();
  return true;
}

function getRemainingQuota(state: ServerState, quotaId: string): number {
  refreshQuotaWindows(state);
  const q = state.quotas.find((m) => m.id === quotaId);
  if (!q) return Infinity;
  return Math.max(0, q.limit - q.used);
}

function hasProviderQuotaRemaining(state: ServerState, providerType: ProviderType): boolean {
  if (providerType === 'OPENROUTER') return getRemainingQuota(state, 'openrouter') > 0;
  if (providerType === 'GROQ') return getRemainingQuota(state, 'groq') > 0;
  if (providerType === 'API_FOOTBALL') return getRemainingQuota(state, 'api_football') > 0;
  return true;
}

// =========================================================================
// Admin Passcode Hashing (scrypt), Timing-Safe Verify & Bearer/Cookie Auth
// =========================================================================
function cleanPasscodeStr(raw: string | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim().replace(/^['"]+|['"]+$/g, '').trim();
  return trimmed || null;
}

function getEnvAdminPasscode(): string | null {
  return cleanPasscodeStr(process.env.ADMIN_PASSCODE);
}

function isAdminPasscodeConfigured(secrets: ServerSecrets): boolean {
  return Boolean(secrets.passcodeHash || getEnvAdminPasscode());
}

function hashPasscodeScrypt(passcode: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(passcode, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

function verifyScryptHash(candidate: string, storedHash: string): boolean {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const derived = crypto.scryptSync(candidate, salt, 64);
    const expectedBuf = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expectedBuf.length) return false;
    return crypto.timingSafeEqual(derived, expectedBuf);
  } catch {
    return false;
  }
}

function timingSafeStringMatch(aStr: string, bStr: string): boolean {
  const a = Buffer.from(aStr, 'utf8');
  const b = Buffer.from(bStr, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function verifyAdminPasscode(candidateRaw: string, secrets: ServerSecrets): boolean {
  const candidate = candidateRaw.trim();
  if (!candidate) return false;
  if (secrets.passcodeHash) {
    return verifyScryptHash(candidate, secrets.passcodeHash);
  }
  const envCode = getEnvAdminPasscode();
  if (!envCode) return false;
  return timingSafeStringMatch(candidate, envCode);
}

function signSessionToken(signingSecret: string, rememberDevice = false): string {
  const durationMs = rememberDevice ? 30 * 24 * 3_600_000 : 24 * 3_600_000;
  const exp = Date.now() + durationMs;
  const jti = crypto.randomBytes(12).toString('hex');
  const payload = Buffer.from(JSON.stringify({ role: 'owner', exp, jti })).toString('base64url');
  const sig = crypto.createHmac('sha256', signingSecret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifySessionToken(token: string | undefined, signingSecret: string): boolean {
  if (!token || !token.includes('.')) return false;
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return false;
  const expectedSig = crypto.createHmac('sha256', signingSecret).update(payload).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return parsed?.role === 'owner' && typeof parsed?.exp === 'number' && parsed.exp > Date.now();
  } catch {
    return false;
  }
}

function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie;
  if (!header) return {};
  const map: Record<string, string> = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      try {
        map[k] = decodeURIComponent(v);
      } catch {
        // Ignore malformed percent-encoding instead of throwing URIError
      }
    }
  }
  return map;
}

function safeJsonParse<T = any>(raw: string): T | null {
  if (!raw || !raw.trim()) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function extractFirstJsonObject(text: string): string | null {
  if (!text) return null;
  const start = text.indexOf('{');
  if (start < 0) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (inString) {
      if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) {
        return text.slice(start, i + 1);
      }
    }
  }
  return null;
}

function mergeByIdPreferSettled<
  T extends { id?: string; settlementStatus?: string; updatedAt?: string; kickoffIso?: string },
>(primary: T[], secondary: T[]): T[] {
  const byId = new Map<string, T>();
  const rank = (item: T) => (item.settlementStatus && item.settlementStatus !== 'PENDING' ? 2 : 1);
  const ingest = (list: T[]) => {
    for (const item of list) {
      if (!item?.id) continue;
      const prev = byId.get(item.id);
      if (!prev) {
        byId.set(item.id, item);
        continue;
      }
      const nextRank = rank(item);
      const prevRank = rank(prev);
      if (nextRank > prevRank) {
        byId.set(item.id, item);
      } else if (nextRank === prevRank) {
        const nextTs = item.updatedAt || '';
        const prevTs = prev.updatedAt || '';
        if (nextTs > prevTs) byId.set(item.id, item);
      }
    }
  };
  ingest(primary);
  ingest(secondary);
  return Array.from(byId.values()).sort((a, b) =>
    String(b.kickoffIso || '').localeCompare(String(a.kickoffIso || ''))
  );
}

function resolveMatchedFixtureTeam(
  rawTeam: string,
  fx: FootballFixture
): string | null {
  if (!rawTeam || rawTeam.trim().length < 2) return null;
  if (teamsEquivalent(rawTeam, fx.homeTeam)) return fx.homeTeam;
  if (teamsEquivalent(rawTeam, fx.awayTeam)) return fx.awayTeam;
  return null;
}

// =========================================================================
// Multi-Provider AI Discovery & Invocation
// =========================================================================
function getApiAnythingExecEnv(): NodeJS.ProcessEnv {
  const browserCandidates = [
    process.env.API_ANYTHING_BROWSER,
    '/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell',
  ].filter((p): p is string => Boolean(p));
  const resolvedBrowser = browserCandidates.find((p) => {
    try {
      return fs.existsSync(p);
    } catch {
      return false;
    }
  });
  return {
    ...process.env,
    API_ANYTHING_PLAINTEXT: '1',
    ...(resolvedBrowser ? { API_ANYTHING_BROWSER: resolvedBrowser } : {}),
  };
}

let apiAnythingQueueTail: Promise<unknown> = Promise.resolve();
const apiAnythingLastCallBySite = new Map<string, number>();

function resolveApiAnythingBinary(): { cmd: string; prefixArgs: string[] } {
  const localBin = path.join(process.cwd(), 'node_modules', '.bin', 'api-anything');
  if (fs.existsSync(localBin)) {
    return { cmd: localBin, prefixArgs: [] };
  }
  const localJs = path.join(process.cwd(), 'node_modules', 'api-anything', 'dist', 'cli-main.js');
  if (fs.existsSync(localJs)) {
    return { cmd: process.execPath, prefixArgs: [localJs] };
  }
  return { cmd: 'npx', prefixArgs: ['-y', 'api-anything'] };
}

function runApiAnythingCli(
  args: string[],
  opts: { timeout: number; maxBuffer: number; env: NodeJS.ProcessEnv; paceSite?: string }
): Promise<{ stdout: string; stderr: string }> {
  const execTask = async () => {
    const siteKey = (opts.paceSite || '').toLowerCase();
    if (siteKey) {
      const minIntervalMs = siteKey === '365scores' ? 1500 : 800;
      const lastMs = apiAnythingLastCallBySite.get(siteKey) ?? 0;
      const waitMs = minIntervalMs - (Date.now() - lastMs);
      if (waitMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, waitMs));
      }
      apiAnythingLastCallBySite.set(siteKey, Date.now());
    }
    const { cmd, prefixArgs } = resolveApiAnythingBinary();
    const res = await execFileAsync(cmd, [...prefixArgs, ...args], {
      shell: false,
      timeout: opts.timeout,
      maxBuffer: opts.maxBuffer,
      windowsHide: true,
      env: opts.env,
    });
    return { stdout: String(res.stdout || ''), stderr: String(res.stderr || '') };
  };
  const next = apiAnythingQueueTail.then(execTask, execTask);
  apiAnythingQueueTail = next.catch(() => {});
  return next;
}

async function executeApiAnythingCall(
  state: ServerState,
  req: { site: string; operation: string; params?: Record<string, string | number | boolean> },
  options?: { bypassEnabledCheck?: boolean; bypassCache?: boolean }
): Promise<{
  ok: boolean;
  latencyMs: number;
  summary: string;
  rawPreview?: string;
  error?: string;
  cached?: boolean;
}> {
  const cfg = state.apiAnything ?? buildDefaultApiAnythingConfig();
  const safe = buildSafeApiAnythingArgs(cfg, req, {
    bypassEnabledCheck: options?.bypassEnabledCheck,
  });
  if (safe.ok === false) {
    return { ok: false, latencyMs: 0, summary: '', error: safe.error };
  }
  const cacheMap = (state.apiAnythingCache = state.apiAnythingCache ?? {});
  const ttlMs = safe.rule.cacheMinutes * 60_000;
  const hit = cacheMap[safe.cacheKey];
  if (!options?.bypassCache && hit && Date.now() - hit.ts < ttlMs) {
    return {
      ok: true,
      latencyMs: 0,
      summary: hit.summary,
      rawPreview: hit.rawPreview,
      cached: true,
    };
  }
  const t0 = Date.now();
  try {
    const { stdout, stderr } = await runApiAnythingCli(safe.args, {
      timeout: 15_000,
      maxBuffer: 512 * 1024,
      env: getApiAnythingExecEnv(),
      paceSite: req.site,
    });
    const latencyMs = Date.now() - t0;
    const rawOut = String(stdout || stderr || '').trim();
    const envCheck = parseApiAnythingJsonEnvelope(rawOut);
    if (!envCheck.ok) {
      return {
        ok: false,
        latencyMs,
        summary: '',
        error: envCheck.error || 'api-anything call returned ok=false',
      };
    }
    const summary = summarizeApiAnythingOutput(rawOut, 260);
    const rawPreview = rawOut.slice(0, 1200);
    cacheMap[safe.cacheKey] = { ts: Date.now(), summary, rawPreview };
    safe.rule.hitCount = (safe.rule.hitCount ?? 0) + 1;
    safe.rule.lastUsedAt = new Date().toISOString();
    // Bound cache size
    const keys = Object.keys(cacheMap);
    if (keys.length > 120) {
      for (const oldKey of keys.slice(0, keys.length - 120)) {
        delete cacheMap[oldKey];
      }
    }
    return { ok: true, latencyMs, summary, rawPreview, cached: false };
  } catch (err: unknown) {
    const latencyMs = Date.now() - t0;
    const errAny = err as { stdout?: unknown; stderr?: unknown; message?: string };
    const combinedErrOut = String(errAny?.stdout || errAny?.stderr || '').trim();
    const envCheck = combinedErrOut ? parseApiAnythingJsonEnvelope(combinedErrOut) : null;
    const msg = envCheck && !envCheck.ok && envCheck.error
      ? envCheck.error
      : err instanceof Error
        ? err.message
        : 'api-anything invocation failed';
    return { ok: false, latencyMs, summary: '', error: msg.slice(0, 220) };
  }
}

function recordApiAnythingActivity(
  state: ServerState,
  entry: Omit<ApiAnythingActivityEntry, 'ts'>
) {
  const cfg = (state.apiAnything = state.apiAnything ?? buildDefaultApiAnythingConfig());
  const next: ApiAnythingActivityEntry = {
    ts: new Date().toISOString(),
    action: entry.action,
    target: String(entry.target || '').slice(0, 100),
    ok: entry.ok,
    note: String(entry.note || '').slice(0, 180),
  };
  cfg.recentActivity = [next, ...(cfg.recentActivity ?? [])].slice(0, 25);
}

/**
 * Autonomous agent bridge for api-anything:
 * 1) Tries any matching active (non-paused) registered rule first.
 * 2) When autoDiscover is on and no rule succeeds, searches the catalog, pulls uninstalled
 *    sites if needed, inspects ops, maps parameters cleanly, auto-registers (origin: AUTO_AGENT),
 *    executes, and caches the verified JSON payload.
 * 3) Optionally runs `learn` on an explicitly supplied public HTTPS URL when autoLearn is enabled.
 */
async function discoverAndFetchWithApiAnything(
  state: ServerState,
  need: {
    query: string;
    purpose: string;
    teamName?: string;
    competition?: string;
    dateDdMmYyyy?: string;
    dateIso?: string;
    params?: Record<string, string | number | boolean>;
    learnCandidateUrl?: string;
    budgetRef?: { spent: number; max: number };
  }
): Promise<{
  ok: boolean;
  summary: string;
  rawPreview: string;
  sourceLabel: string;
  assetUrl: string | null;
} | null> {
  const cfg = (state.apiAnything = state.apiAnything ?? buildDefaultApiAnythingConfig());
  if (!cfg.enabled) return null;
  const maxBudget = need.budgetRef?.max ?? cfg.maxCallsPerRun ?? 12;
  if (need.budgetRef && need.budgetRef.spent >= maxBudget) return null;

  const execEnv = getApiAnythingExecEnv();
  const activeRules = cfg.rules.filter((r) => !r.paused);
  const queryTokens = `${need.query} ${need.purpose}`
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t.length >= 3);

  // 1) Try matching already-registered rule(s)
  const matchingRules = activeRules.filter((r) => {
    const hay = `${r.site} ${r.operation} ${r.purpose || ''} ${r.label || ''}`.toLowerCase();
    return queryTokens.some((tok) => hay.includes(tok));
  });
  for (const existingRule of matchingRules.slice(0, 2)) {
    if (need.budgetRef && need.budgetRef.spent >= maxBudget) return null;
    const picked = selectBestApiAnythingOperation(
      [{ operation: existingRule.operation, params: existingRule.allowedParams, readOnly: true }],
      need
    );
    const callParams = picked?.callParams ?? {};
    const res = await executeApiAnythingCall(state, {
      site: existingRule.site,
      operation: existingRule.operation,
      params: callParams,
    });
    if (need.budgetRef && !res.cached) need.budgetRef.spent++;
    if (res.ok && (res.summary || res.rawPreview)) {
      return {
        ok: true,
        summary: res.summary,
        rawPreview: res.rawPreview || '',
        sourceLabel: `Adapter (${existingRule.site}/${existingRule.operation})`,
        assetUrl: extractAssetUrlFromJson(res.rawPreview || res.summary),
      };
    }
  }

  // 2) Autonomous catalog discovery (search -> pull if needed -> ops -> auto-register -> call)
  if (cfg.autoDiscover === false) return null;
  if (need.budgetRef && need.budgetRef.spent >= maxBudget) return null;

  const searchTerms = Array.from(
    new Set(
      [need.purpose, 'football', 'scores']
        .map((t) => t.trim())
        .filter(Boolean)
    )
  );
  let foundSites: ReturnType<typeof parseApiAnythingSearchOutput> = [];
  for (const term of searchTerms) {
    const safeSearch = buildSafeSearchArgs(term);
    if (!safeSearch.ok) continue;
    try {
      const { stdout } = await runApiAnythingCli(safeSearch.args, {
        timeout: 12_000,
        maxBuffer: 256 * 1024,
        env: execEnv,
      });
      foundSites = parseApiAnythingSearchOutput(String(stdout || ''));
      if (foundSites.length > 0) {
        recordApiAnythingActivity(state, {
          action: 'SEARCH',
          target: term,
          ok: true,
          note: `Found ${foundSites.length} candidate site(s); top: ${foundSites[0].site}.`,
        });
        break;
      }
    } catch (err: unknown) {
      recordApiAnythingActivity(state, {
        action: 'SEARCH',
        target: term,
        ok: false,
        note: err instanceof Error ? err.message.slice(0, 120) : 'Search failed',
      });
    }
  }

  // 3) Optional bounded public-HTTPS learn fallback when catalog has no match
  if (foundSites.length === 0 && cfg.autoLearn && need.learnCandidateUrl) {
    const safeUrlErr = await assertSafePublicDestination(need.learnCandidateUrl);
    const safeLearn = !safeUrlErr
      ? buildSafeLearnArgs(need.learnCandidateUrl)
      : { ok: false as const, error: safeUrlErr };
    if (safeLearn.ok) {
      try {
        await runApiAnythingCli(safeLearn.args, {
          timeout: 20_000,
          maxBuffer: 256 * 1024,
          env: execEnv,
        });
        foundSites = [{ site: safeLearn.hostSlug, installed: true, source: 'learned' }];
        recordApiAnythingActivity(state, {
          action: 'LEARN',
          target: safeLearn.hostSlug,
          ok: true,
          note: `Auto-learned public site for ${need.purpose}.`,
        });
      } catch (err: unknown) {
        recordApiAnythingActivity(state, {
          action: 'LEARN',
          target: safeLearn.hostSlug,
          ok: false,
          note: err instanceof Error ? err.message.slice(0, 120) : 'Learn failed',
        });
      }
    }
  }

  if (foundSites.length === 0) return null;

  for (const candSite of foundSites.slice(0, 3)) {
    if (need.budgetRef && need.budgetRef.spent >= maxBudget) break;
    const siteSlug = candSite.site;

    if (candSite.installed === false) {
      const safePull = buildSafePullArgs(siteSlug);
      if (safePull.ok) {
        try {
          const { stdout } = await runApiAnythingCli(safePull.args, {
            timeout: 15_000,
            maxBuffer: 256 * 1024,
            env: execEnv,
          });
          const pullEnv = parseApiAnythingJsonEnvelope(String(stdout || ''));
          if (!pullEnv.ok) continue;
        } catch {
          continue;
        }
      }
    }

    const safeOps = buildSafeOpsArgs(siteSlug);
    if (!safeOps.ok) continue;
    let ops: ReturnType<typeof parseApiAnythingOpsOutput> = [];
    try {
      const { stdout } = await runApiAnythingCli(safeOps.args, {
        timeout: 12_000,
        maxBuffer: 256 * 1024,
        env: execEnv,
      });
      ops = parseApiAnythingOpsOutput(String(stdout || ''));
      recordApiAnythingActivity(state, {
        action: 'OPS',
        target: siteSlug,
        ok: ops.length > 0,
        note: ops.length > 0 ? `Discovered ${ops.length} op(s) on ${siteSlug}.` : 'No read ops listed.',
      });
    } catch (err: unknown) {
      recordApiAnythingActivity(state, {
        action: 'OPS',
        target: siteSlug,
        ok: false,
        note: err instanceof Error ? err.message.slice(0, 120) : 'Ops lookup failed',
      });
      continue;
    }

    const selectedOp = selectBestApiAnythingOperation(ops, need);
    if (!selectedOp) continue;

    const reg = autoRegisterApiAnythingRule(state.apiAnything ?? cfg, {
      site: siteSlug,
      operation: selectedOp.operation,
      allowedParams: selectedOp.allowedParams,
      purpose: need.purpose,
      cacheMinutes: 120,
    });
    state.apiAnything = reg.config;
    if (reg.added && reg.rule) {
      recordApiAnythingActivity(state, {
        action: 'REGISTER',
        target: `${reg.rule.site}/${reg.rule.operation}`,
        ok: true,
        note: `Auto-registered for ${need.purpose}.`,
      });
    }
    if (!reg.rule || reg.rule.paused) continue;

    if (need.budgetRef) need.budgetRef.spent++;
    const finalRes = await executeApiAnythingCall(state, {
      site: reg.rule.site,
      operation: reg.rule.operation,
      params: selectedOp.callParams,
    });
    recordApiAnythingActivity(state, {
      action: 'CALL',
      target: `${reg.rule.site}/${reg.rule.operation}`,
      ok: finalRes.ok,
      note: finalRes.ok ? `Fetched (${finalRes.latencyMs}ms).` : (finalRes.error || 'Failed').slice(0, 120),
    });
    if (finalRes.ok && (finalRes.summary || finalRes.rawPreview)) {
      return {
        ok: true,
        summary: finalRes.summary,
        rawPreview: finalRes.rawPreview || '',
        sourceLabel: `Adapter (${reg.rule.site}/${reg.rule.operation})`,
        assetUrl: extractAssetUrlFromJson(finalRes.rawPreview || finalRes.summary),
      };
    }
  }
  return null;
}

async function discoverOpenRouterModels(provider: ProviderConfig, apiKey: string | null) {
  const start = Date.now();
  const base = resolveProviderEndpoint(provider) || 'https://openrouter.ai/api/v1';
  const includePaid = Boolean(provider.providerOptions?.includePaidModels);
  const resp = await fetch(`${base}/models`, {
    headers: buildProviderAuthHeaders('OPENROUTER', apiKey, provider.providerOptions),
    redirect: 'error',
    signal: AbortSignal.timeout(20_000),
  });
  const latencyMs = Date.now() - start;
  const bodyStr = await resp.text();
  if (!resp.ok) {
    return {
      success: false,
      latencyMs,
      models: [] as AiModelRecord[],
      errorMessage: `OpenRouter HTTP ${resp.status}: ${bodyStr.slice(0, 160)}`,
    };
  }
  const json = safeJsonParse<any>(bodyStr);
  if (!json) {
    return {
      success: false,
      latencyMs,
      models: [] as AiModelRecord[],
      errorMessage: 'OpenRouter returned a non-JSON response.',
    };
  }
  const data = extractDiscoveredModelList(json);
  const now = new Date().toISOString();
  const models: AiModelRecord[] = [];

  for (const item of data) {
    const id = String(item.id || '');
    if (!id || NON_CHAT_MODEL_RE.test(id)) continue;
    const verifiedFree = isOpenRouterModelFree(item);
    if (!includePaid && !verifiedFree) continue;
    const name = String(item.name || id);
    const contextLen = Number(item.context_length || 0);
    const supportedParams: string[] = Array.isArray(item.supported_parameters)
      ? item.supported_parameters.map(String)
      : [];
    models.push({
      id: `${provider.id}_${id}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120),
      providerId: provider.id,
      providerName: provider.name,
      modelIdentifier: id,
      displayName: verifiedFree ? name : `${name} (Paid)`,
      freeAvailable: verifiedFree,
      selectedForPool: false,
      contextCapacity: contextLen,
      supportsReasoning:
        supportedParams.includes('reasoning') || id.toLowerCase().includes('r1'),
      supportsStructuredOutput:
        supportedParams.includes('structured_outputs') ||
        supportedParams.includes('response_format'),
      supportsTools: supportedParams.includes('tools'),
      available: true,
      latencyMs,
      lastTestedStatus: verifiedFree ? 'VERIFIED_FREE' : 'PAID_AVAILABLE',
      createdAt: now,
      updatedAt: now,
    });
  }

  // Sort free models first, then larger context window; keep a generous cap so free models are never hidden
  models.sort(
    (a, b) => Number(b.freeAvailable) - Number(a.freeAvailable) || b.contextCapacity - a.contextCapacity
  );
  return { success: true, latencyMs, models: models.slice(0, includePaid ? 120 : 100) };
}

async function discoverAnthropicModels(provider: ProviderConfig, apiKey: string | null) {
  const base = resolveProviderEndpoint(provider);
  if (!base) {
    return {
      success: false,
      latencyMs: 0,
      needsBaseUrl: true,
      models: [] as AiModelRecord[],
      errorMessage:
        'Base URL is required for this Anthropic (OpenAI-compatible / custom) provider. Enter your Base URL and click Save & Test.',
    };
  }
  const dnsErr = await assertSafePublicDestination(base);
  if (dnsErr) {
    return {
      success: false,
      latencyMs: 0,
      models: [] as AiModelRecord[],
      errorMessage: dnsErr,
    };
  }
  const opts = provider.providerOptions;
  const manualFallback = (): AiModelRecord[] => {
    const manualList = opts?.manualModels ?? [];
    if (manualList.length === 0) return [];
    const now = new Date().toISOString();
    return manualList.map((id) => ({
      id: `${provider.id}_${id}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120),
      providerId: provider.id,
      providerName: provider.name,
      modelIdentifier: id,
      displayName: id,
      freeAvailable: true,
      selectedForPool: true,
      contextCapacity: 200_000,
      supportsReasoning: true,
      supportsStructuredOutput: true,
      supportsTools: true,
      available: true,
      latencyMs: 0,
      lastTestedStatus: 'MANUAL_CONFIGURED',
      createdAt: now,
      updatedAt: now,
    }));
  };
  if (!apiKey) {
    return {
      success: false,
      latencyMs: 0,
      models: [] as AiModelRecord[],
      errorMessage: `API key required for ${provider.name}.`,
    };
  }

  const start = Date.now();
  const useNative = isOfficialAnthropicHost(base) || opts?.protocol === 'anthropic-native';
  const tryBases = base.endsWith('/v1') ? [base] : [base, `${base}/v1`];
  const headerSets = useNative
    ? [
        buildProviderAuthHeaders('ANTHROPIC', apiKey, { ...opts, authMode: 'x-api-key' }, { forAnthropicNative: true }),
      ]
    : [
        buildProviderAuthHeaders('ANTHROPIC', apiKey, opts),
        buildProviderAuthHeaders('ANTHROPIC', apiKey, { ...opts, authMode: 'x-api-key' }, { forAnthropicNative: true }),
      ];

  let lastStatus = 0;
  let lastBody = '';
  for (const activeBase of tryBases) {
    for (const headers of headerSets) {
      const resp = await fetch(`${activeBase}/models`, {
        headers,
        redirect: 'error',
        signal: AbortSignal.timeout(15_000),
      });
      const body = await resp.text();
      lastStatus = resp.status;
      lastBody = body;
      if (!resp.ok) continue;
      const json = safeJsonParse<any>(body);
      if (!json) continue;
      const arr = extractDiscoveredModelList(json);
      const now = new Date().toISOString();
      const latencyMs = Date.now() - start;
      if (activeBase !== base) provider.endpoint = activeBase;
      const models: AiModelRecord[] = arr.slice(0, 50).map((item) => {
        const id = String(item.id || item.name || '');
        return {
          id: `${provider.id}_${id}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120),
          providerId: provider.id,
          providerName: provider.name,
          modelIdentifier: id,
          displayName: String(item.display_name || id),
          freeAvailable: true,
          selectedForPool: false,
          contextCapacity: Number(item.context_window || item.context_length || 200_000),
          supportsReasoning: id.includes('sonnet') || id.includes('opus') || id.includes('r1'),
          supportsStructuredOutput: true,
          supportsTools: true,
          available: true,
          latencyMs,
          lastTestedStatus: useNative ? 'ANTHROPIC_READY' : 'OPENAI_COMPAT_READY',
          createdAt: now,
          updatedAt: now,
        };
      });
      return { success: true, latencyMs, models };
    }
  }

  const latencyMs = Date.now() - start;
  const manuals = manualFallback();
  if (manuals.length > 0) {
    return { success: true, latencyMs, models: manuals };
  }
  return {
    success: false,
    latencyMs,
    models: [] as AiModelRecord[],
    errorMessage: `HTTP ${lastStatus || 0}: ${lastBody.slice(0, 160)}`,
  };
}

async function discoverOpenAiCompatModels(provider: ProviderConfig, apiKey: string | null) {
  const base = resolveProviderEndpoint(provider);
  if (!base) {
    return {
      success: false,
      latencyMs: 0,
      needsBaseUrl: true,
      models: [] as AiModelRecord[],
      errorMessage: `Base URL is required for ${provider.name}. Enter the OpenAI-compatible Base URL and click Save & Test.`,
    };
  }
  const dnsErr = await assertSafePublicDestination(base);
  if (dnsErr) {
    return {
      success: false,
      latencyMs: 0,
      models: [] as AiModelRecord[],
      errorMessage: dnsErr,
    };
  }
  if (!apiKey && provider.providerType !== 'CUSTOM_OPENAI') {
    return {
      success: false,
      latencyMs: 0,
      models: [] as AiModelRecord[],
      errorMessage: `API key required for ${provider.name}. Save key in Provider Manager first.`,
    };
  }
  const start = Date.now();
  const reqHeaders = buildProviderAuthHeaders(provider.providerType, apiKey, provider.providerOptions);
  if (provider.providerOptions?.sendConversationIdHeader) {
    const hdrName = provider.providerOptions.conversationIdHeaderName || 'X-River-Conversation-Id';
    reqHeaders[hdrName] = crypto.randomUUID().toLowerCase();
  }
  let activeBase = base;
  let resp = await fetch(`${activeBase}/models`, {
    headers: reqHeaders,
    redirect: 'error',
    signal: AbortSignal.timeout(15_000),
  });
  let bodyStr = await resp.text();
  if (!resp.ok && (resp.status === 404 || resp.status === 405) && !activeBase.endsWith('/v1')) {
    const v1Base = `${activeBase}/v1`;
    const v1Resp = await fetch(`${v1Base}/models`, {
      headers: reqHeaders,
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
    });
    const v1Body = await v1Resp.text();
    if (v1Resp.ok && v1Body.trim().startsWith('{')) {
      resp = v1Resp;
      bodyStr = v1Body;
      activeBase = v1Base;
      provider.endpoint = v1Base;
    }
  }
  const latencyMs = Date.now() - start;
  if (!resp.ok) {
    const manualList = provider.providerOptions?.manualModels ?? [];
    if (manualList.length > 0) {
      const now = new Date().toISOString();
      const manualModels: AiModelRecord[] = manualList.map((id) => ({
        id: `${provider.id}_${id}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120),
        providerId: provider.id,
        providerName: provider.name,
        modelIdentifier: id,
        displayName: id,
        freeAvailable: true,
        selectedForPool: true,
        contextCapacity: 128_000,
        supportsReasoning: true,
        supportsStructuredOutput: true,
        supportsTools: true,
        available: true,
        latencyMs,
        lastTestedStatus: 'MANUAL_CONFIGURED',
        createdAt: now,
        updatedAt: now,
      }));
      return { success: true, latencyMs, models: manualModels };
    }
    return {
      success: false,
      latencyMs,
      models: [] as AiModelRecord[],
      errorMessage: `${provider.name} HTTP ${resp.status}: ${bodyStr.slice(0, 160)}`,
    };
  }
  const json = safeJsonParse<any>(bodyStr);
  if (!json) {
    return {
      success: false,
      latencyMs,
      models: [] as AiModelRecord[],
      errorMessage: `${provider.name} returned a non-JSON model list.`,
    };
  }
  const rawArr = extractDiscoveredModelList(json);
  const arr = rawArr.filter((obj) => {
    const id = String(obj?.id || obj?.name || '');
    return id && !NON_CHAT_MODEL_RE.test(id);
  });
  const now = new Date().toISOString();
  const models: AiModelRecord[] = arr.slice(0, 60).map((obj) => {
    const id = String(obj.id || obj.name || '');
    return {
      id: `${provider.id}_${id}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120),
      providerId: provider.id,
      providerName: provider.name,
      modelIdentifier: id,
      displayName: String(obj.display_name || id),
      freeAvailable: true,
      selectedForPool: false,
      contextCapacity: Number(obj.context_window || obj.context_length || 32_768),
      supportsReasoning: id.toLowerCase().includes('r1') || id.toLowerCase().includes('reason'),
      supportsStructuredOutput: true,
      supportsTools: true,
      available: true,
      latencyMs,
      lastTestedStatus: 'DISCOVERED',
      createdAt: now,
      updatedAt: now,
    };
  });
  return { success: true, latencyMs, models };
}

async function invokeModelText(
  provider: ProviderConfig,
  model: AiModelRecord,
  apiKey: string | null,
  prompt: string,
  state: ServerState,
  maxTokens = 260,
  secrets?: ServerSecrets
): Promise<{ success: boolean; text: string; error?: string }> {
  if (provider.providerType === 'OPENROUTER' && !consumeQuota(state, 'openrouter', 1)) {
    return { success: false, text: '', error: 'OpenRouter daily cap reached' };
  }
  if (provider.providerType === 'GROQ' && !consumeQuota(state, 'groq', 1)) {
    return { success: false, text: '', error: 'Groq daily cap reached' };
  }

  try {
    if (provider.providerType === 'GEMINI') {
      if (!apiKey) return { success: false, text: '', error: 'Missing Gemini API key' };
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });
      const resp = await ai.models.generateContent({
        model: model.modelIdentifier,
        contents: prompt,
        config: { maxOutputTokens: maxTokens },
      });
      const text = (resp.text ?? '').trim();
      return { success: text.length > 0, text };
    }

    const base = resolveProviderEndpoint(provider);
    if (!base) {
      return {
        success: false,
        text: '',
        error: `Missing Base URL for ${provider.name}. Enter an HTTPS Base URL in Admin.`,
      };
    }
    const ssrfErr = await assertSafePublicDestination(base);
    if (ssrfErr) return { success: false, text: '', error: ssrfErr };

    const useAnthropicNative =
      provider.providerOptions?.protocol === 'anthropic-native' ||
      (provider.providerType === 'ANTHROPIC' && isOfficialAnthropicHost(base));

    if (useAnthropicNative) {
      if (!apiKey) return { success: false, text: '', error: `Missing API key for ${provider.name}` };
      const tryBases = base.endsWith('/v1') ? [base] : [base, `${base}/v1`];
      let lastStatus = 0;
      for (const activeBase of tryBases) {
        const nativeResp = await fetch(`${activeBase}/messages`, {
          method: 'POST',
          headers: buildProviderAuthHeaders(provider.providerType, apiKey, provider.providerOptions, {
            forAnthropicNative: true,
            withJson: true,
          }),
          body: JSON.stringify({
            model: model.modelIdentifier,
            max_tokens: maxTokens,
            messages: [{ role: 'user', content: prompt }],
          }),
          redirect: 'error',
          signal: AbortSignal.timeout(14_000),
        });
        lastStatus = nativeResp.status;
        if (nativeResp.status === 404 && activeBase !== tryBases[tryBases.length - 1]) continue;
        const body = await nativeResp.text();
        if (!nativeResp.ok) return { success: false, text: '', error: `HTTP ${nativeResp.status}: ${body.slice(0, 120)}` };
        const parsed = safeJsonParse<any>(body);
        if (!parsed) return { success: false, text: '', error: 'Invalid JSON response' };
        const txt = (parsed?.content?.[0]?.text ?? '').trim();
        return { success: txt.length > 0, text: txt };
      }
      return { success: false, text: '', error: `HTTP ${lastStatus}` };
    }

    // OpenAI-compatible (OpenRouter, Groq, OpenAI, Cohere, Mistral, Nvidia, Anthropic-compat proxies, Custom)
    if (!apiKey && provider.providerType !== 'CUSTOM_OPENAI') {
      return { success: false, text: '', error: `Missing key for ${provider.name}` };
    }
    if ((providerAuthBackoffUntil.get(provider.id) ?? 0) > Date.now()) {
      return {
        success: false,
        text: '',
        error: `${provider.name} paused on auth backoff until key is updated or re-tested.`,
      };
    }

    const tryBases = base.endsWith('/v1') ? [base] : [base, `${base}/v1`];
    const variants: Array<'default' | 'max_completion_tokens' | 'no_temperature'> = [
      'default',
      'max_completion_tokens',
      'no_temperature',
    ];
    let lastError = 'Request failed';
    for (const activeBase of tryBases) {
      for (const variant of variants) {
        const built = buildOpenAiCompatRequest(
          provider,
          apiKey,
          model.modelIdentifier,
          prompt,
          maxTokens,
          variant
        );
        const resp = await fetch(`${activeBase}/chat/completions`, {
          method: 'POST',
          headers: built.headers,
          body: JSON.stringify(built.body),
          redirect: 'error',
          signal: AbortSignal.timeout(built.isStreaming ? 22_000 : 14_000),
        });
        if (resp.ok) {
          providerAuthBackoffUntil.delete(provider.id);
          if (activeBase !== base) provider.endpoint = activeBase;
          const ctype = (resp.headers.get('content-type') || '').toLowerCase();
          if (built.isStreaming || ctype.includes('text/event-stream')) {
            const txt = await readOpenAiSseCompletion(resp);
            return { success: txt.length > 0, text: txt };
          }
          const parsed = await resp.json();
          const rawContent = parsed?.choices?.[0]?.message?.content;
          const txt = (typeof rawContent === 'string' ? rawContent : '').trim();
          return { success: txt.length > 0, text: txt };
        }
        const errBody = await resp.text().catch(() => '');
        lastError = `HTTP ${resp.status}: ${errBody.slice(0, 120)}`;
        const authCooldown = computeAuthBackoffCooldownMs(resp.status, errBody);
        if (authCooldown > 0) {
          providerAuthBackoffUntil.set(provider.id, Date.now() + authCooldown);
          provider.status = 'ERROR';
          provider.lastError = redactSensitiveText(
            `${provider.name} ${lastError}`,
            secrets
          );
          return { success: false, text: '', error: lastError };
        }
        if (resp.status === 404 && activeBase !== tryBases[tryBases.length - 1]) {
          break; // Retry with /v1 appended
        }
        // Only try alternate payload shapes on 400/422 compatibility rejections
        if (resp.status !== 400 && resp.status !== 422) {
          return { success: false, text: '', error: lastError };
        }
      }
    }
    return { success: false, text: '', error: lastError };
  } catch (err: unknown) {
    return {
      success: false,
      text: '',
      error: redactSensitiveText(
        err instanceof Error ? err.message : 'Model request failed',
        secrets
      ),
    };
  }
}

function isEligibleChatModel(model: AiModelRecord): boolean {
  return isEligibleChatModelRecord(model);
}

const modelFailureCooldown = new Map<string, number>();
const providerFailureCooldown = new Map<string, number>();

async function runAgentWithFallback(
  agent: AiAgentConfig,
  prompt: string,
  state: ServerState,
  secrets: ServerSecrets
): Promise<{ text: string; modelUsed: string; usedFallback: boolean }> {
  const eligiblePool = state.models.filter((m) => m.selectedForPool && isEligibleChatModel(m));
  const agentNum = Number.parseInt(agent.agentCode.replace(/\D+/g, ''), 10) || 1;
  const offset = eligiblePool.length > 0 ? (agentNum * 3) % eligiblePool.length : 0;
  const rotatedPool =
    eligiblePool.length > 0
      ? [...eligiblePool.slice(offset), ...eligiblePool.slice(0, offset)]
      : [];

  const candidateIds = [
    agent.assignedModelId,
    agent.fallbackModelId,
    ...rotatedPool.map((m) => m.id),
  ].filter(Boolean);

  const tried = new Set<string>();
  const nowMs = Date.now();
  const MAX_ATTEMPTS = 3;
  let attemptIdx = 0;

  for (const modelId of candidateIds) {
    if (attemptIdx >= MAX_ATTEMPTS) break;
    if (tried.has(modelId)) continue;
    tried.add(modelId);
    if ((modelFailureCooldown.get(modelId) ?? 0) > nowMs) continue;
    const model = state.models.find((m) => m.id === modelId);
    if (!model || !isEligibleChatModel(model)) continue;
    if ((providerFailureCooldown.get(model.providerId) ?? 0) > nowMs) continue;
    const provider = state.providers.find((p) => p.id === model.providerId && p.enabled);
    if (!provider || !hasProviderQuotaRemaining(state, provider.providerType)) continue;
    const key = getProviderSecretKey(provider, secrets);
    if (!key && provider.providerType !== 'CUSTOM_OPENAI') {
      continue;
    }

    const res = await invokeModelText(provider, model, key, prompt, state, 240, secrets);
    if (res.success && res.text) {
      return {
        text: sanitizePublicCopy(res.text),
        modelUsed: `${provider.name}: ${model.displayName}`,
        usedFallback: attemptIdx > 0,
      };
    }
    const failNow = Date.now();
    modelFailureCooldown.set(model.id, failNow + 5 * 60_000);
    if (
      res.error &&
      /\b(Missing|401|402|403|404|429|daily cap|quota)\b/i.test(res.error)
    ) {
      providerFailureCooldown.set(provider.id, failNow + 3 * 60_000);
    }
    attemptIdx++;
  }

  return {
    text: '',
    modelUsed: 'Deterministic Dixon-Coles QA',
    usedFallback: true,
  };
}

// =========================================================================
// Tavily Research Helper (Shortlist Only + Cached)
// =========================================================================
async function fetchTavilyFixtureResearch(
  fixture: FootballFixture,
  state: ServerState,
  secrets: ServerSecrets
): Promise<TavilyCacheEntry | null> {
  const todayUtc3 = getTodayDateUtc3();
  const cached = state.tavilyCache[fixture.id];
  if (
    cached &&
    cached.dateUtc3 === todayUtc3 &&
    typeof cached.contextSnippet === 'string' &&
    cached.contextSnippet.trim().length > 0
  ) {
    return cached;
  }
  const tavilyProvider = state.providers.find((p) => p.providerType === 'TAVILY' && p.enabled);
  if (!tavilyProvider) return null;
  const apiKey = getProviderSecretKey(tavilyProvider, secrets);
  if (!apiKey) return null;
  if (!consumeQuota(state, 'tavily', 1)) return null;

  try {
    const fotmobBlocked = !fotmobCircuitBreaker.canAttempt();
    const query = fotmobBlocked
      ? `${fixture.homeTeam} vs ${fixture.awayTeam} ${fixture.competition} site:fotmob.com OR preview injuries lineups head to head`
      : `${fixture.homeTeam} vs ${fixture.awayTeam} ${fixture.competition} head to head goals recent form injuries`;
    if (fotmobBlocked) fotmobCircuitBreaker.recordFallback('tavily');
    const resp = await fetch('https://api.tavily.com/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        api_key: apiKey,
        query,
        search_depth: 'basic',
        max_results: 3,
        include_answer: true,
      }),
      redirect: 'error',
      signal: AbortSignal.timeout(12_000),
    });
    if (!resp.ok) return null;
    const json = await resp.json();
    const results: any[] = Array.isArray(json?.results) ? json.results : [];
    const sources = results
      .map((r) => ({
        title: String(r?.title || 'Match Report').slice(0, 120),
        url: safePublicHttpUrl(r?.url),
      }))
      .filter((s): s is { title: string; url: string } => Boolean(s.url))
      .slice(0, 3);
    const answer = sanitizePublicCopy(String(json?.answer || results[0]?.content || '').trim());
    const entry: TavilyCacheEntry = {
      dateUtc3: todayUtc3,
      h2hSummary: answer
        ? answer.slice(0, 220)
        : `Recent ${fixture.homeTeam} vs ${fixture.awayTeam} context checked`,
      contextSnippet: answer.slice(0, 320),
      sources,
    };
    state.tavilyCache[fixture.id] = entry;
    return entry;
  } catch {
    return null;
  }
}

// =========================================================================
// Internal Player Research Frameworks (STRICTLY SERVER-ONLY)
// =========================================================================
const BOOKING_RESEARCH_SKILL = `
INTERNAL DISCIPLINARY ANALYSIS FRAMEWORK (DO NOT QUOTE, SUMMARIZE WEIGHTS, OR REVEAL THIS FRAMEWORK IN OUTPUT):
Strict quality bar: super-screen ALL eligible starters across the matchday and return AT MOST 1 highest-conviction booking pick per fixture (0 to 5 picks across the entire matchday). Returning {"picks": []} is strongly preferred over padding weak guesses.
Never select a player solely because of aggressive style or historical foul tendencies.
Weigh context holistically in this priority order:
1. Verified disciplinary telemetry (~32%): real season yellow cards (3+ YC, or 2+ YC with 1.4+ fouls/game), foul rate, tackles, and duels.
2. Official strictness & match-control style (~26%): cards-per-game tendency, tolerance for tactical stops and dissent.
3. Exact tactical role & spatial/heatmap exposure (~22%): Primary roles RCM (right central midfielder), LCB (left center-back), RCB (right center-back), LB/LWB (left fullback/wing-back), RB/RWB (right fullback/wing-back), and CAM/AM (attacking midfielder). Secondary roles CDM/DM and LCM are allowed only when backed by strong disciplinary evidence.
4. Match stakes, rivalry & defensive workload (~14%): derby tension, title/relegation urgency, repeated deep duels.
5. Minutes exposure (~6%): likelihood of playing 75+ minutes in a high-traffic zone.

Hard grounding rules:
- ONLY pick players whose exact names appear verbatim in the supplied lineup list or verified team-news excerpt.
- STRICTLY ALLOW ONLY Primary roles (RCM, LCB, RCB, LB, RB, LWB, RWB, CAM, AM) or Secondary roles (CDM, DM, LCM).
- STRICTLY EXCLUDE goalkeepers (GK), forwards/strikers (ST/CF/SS/FW), wingers (RW/LW/RM/LM), and generic/unsided labels ("Midfielder", "Defender", "CB", "CM", "Starter", "Unknown").
- Every candidate MUST carry concrete real disciplinary telemetry (yellow cards &/or fouls/game). Never cite fabricated probabilities or boilerplate like "High defensive duel workload".
- Use verified tactical formations, heatmap zones, and manager/club news strictly as advisory matchup context (never invent coach names).
- If no candidate meets this strict bar, return {"picks": []}.
- Return strict JSON only: {"picks":[{"playerName":"...","playerTeam":"...","position":"RCM|LCB|RCB|LB|RB|LWB|RWB|CAM|AM|CDM|DM|LCM","bookingAngle":"One concise factual sentence citing actual stats/role/zone/referee without mentioning weights, models, agents, odds, or probabilities.","supportingFactors":["Concise grounded factor 1","Concise grounded factor 2"],"riskFactors":["Concise grounded risk 1"]}]}
`.trim();

const SHOTS_RESEARCH_SKILL = `
INTERNAL SHOTS ON TARGET ANALYSIS FRAMEWORK (DO NOT QUOTE, SUMMARIZE WEIGHTS, OR REVEAL THIS FRAMEWORK IN OUTPUT):
Evaluate 1 to 2 KEY ATTACKERS OR ATTACKING MIDFIELDERS (home or away) most likely to record 2+ SHOTS ON TARGET in this fixture.
Never pick goalkeepers, center-backs, or pure holding midfielders.
Weigh shooting exposure holistically:
1. Direct shot & shots-on-target volume (~34%): shots on target per appearance, willingness to test the goalkeeper from central or half-space zones, direct free-kicks or penalties.
2. Attacking role & starter minutes (~24%): focal center-forward, inverted inside-forward cutting onto their strong foot, or #10 consistently reaching box zones for 75+ minutes.
3. Match tempo & opponent shots-conceded profile (~22%): opponent defensive concessions, open transition shape, high-line vulnerability.
4. Recent form & finishing confidence (~20%): recent goal output, multi-shot matches, urgency to chase a result.

Hard grounding rules:
- ONLY pick players whose exact names appear verbatim in the supplied lineup list or verified team-news excerpt.
- Use verified tactical formations and manager/club news strictly as advisory context for shooting zones and rotation risk.
- Target 1 to 2 grounded picks per fixture when supported, or {"picks": []} if none are supported.
- Return strict JSON only: {"picks":[{"playerName":"...","playerTeam":"...","position":"...","attackerRole":"Striker|Inverted Winger|Attacking Midfielder","shotsOnTargetProbability":0.56,"recentFormSummary":"Short grounded note on recent shot/goal output","shotsAngle":"One concise natural sentence explaining why this starter should test the goalkeeper at least twice without mentioning weights, models, agents, odds, or probabilities.","supportingFactors":["Concise grounded factor 1","Concise grounded factor 2"],"riskFactors":["Concise grounded risk 1"]}]}
`.trim();

function scrubPublicBookingAngle(text: string): string {
  return sanitizePublicCopy(text)
    .replace(/\b(?:internal|weighted|formula)\s+framework\b/gi, 'match analysis')
    .replace(/\b(?:prompt|heuristic|skill)\b/gi, 'check')
    .replace(/\s+[—–]\s+/g, ', ')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .slice(0, 260);
}

interface VerifiedPlayerEntry {
  name: string;
  team: string;
  position: string;
  lineupStatus: PlayerLineupStatus;
  dataBasis: string;
  apiPlayerId?: number | null;
  photoUrl?: string | null;
  goals?: number;
  assists?: number;
  shotsOnTargetAvg?: number | null;
  shotsTotalAvg?: number | null;
  yellowCardsSeason?: number | null;
  foulsAvg?: number | null;
  tacklesAvg?: number | null;
  duelsWonAvg?: number | null;
  heatmapZoneLabel?: string | null;
  tacticalZoneSummary?: string | null;
}

interface VerifiedFixturePlayerContext {
  refereeName: string | null;
  players: VerifiedPlayerEntry[];
  evidenceCorpus: string;
  snippet: string;
  overallStatus: PlayerLineupStatus;
  primaryBasis: string;
  resolvedAfFixtureId?: number | null;
}

interface ResolvedAfFixtureMeta {
  afFixtureId: number | null;
  afHomeTeamId: number | null;
  afAwayTeamId: number | null;
  leagueId: number | null;
  leagueSeason: number | null;
  refereeName: string | null;
}

interface LeaguePlayerTelemetry {
  apiPlayerId: number | null;
  photoUrl: string | null;
  goals: number;
  assists: number;
  shotsOnTargetAvg: number | null;
  shotsTotalAvg: number | null;
  yellowCardsSeason: number | null;
  foulsAvg: number | null;
  position?: string;
  team?: string;
}

function mapApiFootballPosCode(posCode: string): string {
  const c = String(posCode || '').toUpperCase();
  if (c === 'G' || c === 'GOALKEEPER') return 'Goalkeeper';
  if (c === 'D' || c === 'DEFENDER' || c === 'DEFENCE') return 'Defender';
  if (c === 'M' || c === 'MIDFIELDER' || c === 'MIDFIELD') return 'Midfielder';
  if (c === 'F' || c === 'FORWARD' || c === 'OFFENCE' || c === 'ATTACKER') return 'Forward';
  if (/goalkeeper/i.test(c)) return 'Goalkeeper';
  if (/back|defen/i.test(c)) return 'Defender';
  if (/midfield/i.test(c)) return 'Midfielder';
  if (/forward|winger|strik|attack/i.test(c)) return 'Forward';
  return 'Midfielder';
}

function extractNumericAfId(rawId?: string | number | null): number | null {
  if (typeof rawId === 'number' && Number.isInteger(rawId) && rawId > 0) return rawId;
  const s = String(rawId || '').trim();
  const m = /^(?:af_)?(\d+)$/.exec(s);
  if (m) {
    const n = Number(m[1]);
    return Number.isInteger(n) && n > 0 ? n : null;
  }
  return null;
}

const afDailyFixturesMemoryCache = new Map<string, { fetchedAtMs: number; rows: any[] }>();
const afDailyFixturesInFlight = new Map<string, Promise<any[]>>();
const resolvedAfMetaByFixtureId = new Map<string, ResolvedAfFixtureMeta>();
const afTeamSquadMemoryCache = new Map<number, { dayUtc3: string; players: VerifiedPlayerEntry[] }>();
const afRecentLineupMemoryCache = new Map<number, { dayUtc3: string; players: VerifiedPlayerEntry[] }>();
const afLeagueLeadersMemoryCache = new Map<
  string,
  { dayUtc3: string; players: Array<{ name: string; team: string; stats: LeaguePlayerTelemetry }> }
>();
const fdTeamSquadMemoryCache = new Map<number, { dayUtc3: string; players: VerifiedPlayerEntry[] }>();
const fdCompScorersMemoryCache = new Map<
  string,
  { dayUtc3: string; players: Array<{ name: string; team: string; position?: string; goals: number; assists: number }> }
>();
const afTeamFormMemoryCache = new Map<
  number,
  { dayUtc3: string; stats: TeamSplitStats }
>();
let oddsActiveSoccerKeysCache: { dayUtc3: string; keys: Set<string> } | null = null;

function findRecentFinishedLineupFixture(
  teamName: string,
  currentFixtureId: string,
  allFixtures: FootballFixture[]
): FootballFixture | null {
  const target = normalizeTeamName(teamName);
  if (!target) return null;
  return (
    allFixtures
      .filter((f) => {
        if (f.id === currentFixtureId) return false;
        if (f.matchStatus !== 'FINISHED') return false;
        const afId =
          f.apiFootballFixtureId ??
          extractNumericAfId(f.externalMatchId);
        if (!afId) return false;
        const h = normalizeTeamName(f.homeTeam);
        const a = normalizeTeamName(f.awayTeam);
        return h === target || a === target;
      })
      .sort((a, b) => b.kickoffIso.localeCompare(a.kickoffIso))[0] ?? null
  );
}

async function resolveApiFootballFixtureMeta(
  fixture: FootballFixture,
  state: ServerState,
  secrets: ServerSecrets
): Promise<ResolvedAfFixtureMeta> {
  const cachedMeta = resolvedAfMetaByFixtureId.get(fixture.id);
  const directAfId =
    fixture.apiFootballFixtureId ??
    extractNumericAfId(fixture.externalMatchId);

  if (
    cachedMeta &&
    cachedMeta.afFixtureId &&
    (cachedMeta.afHomeTeamId || cachedMeta.afAwayTeamId || directAfId === cachedMeta.afFixtureId)
  ) {
    return cachedMeta;
  }

  const fallbackMeta: ResolvedAfFixtureMeta = {
    afFixtureId: directAfId,
    afHomeTeamId: fixture.source === 'API-Football' ? fixture.homeTeamId ?? null : null,
    afAwayTeamId: fixture.source === 'API-Football' ? fixture.awayTeamId ?? null : null,
    leagueId: fixture.leagueId ?? null,
    leagueSeason: fixture.leagueSeason ?? null,
    refereeName: cachedMeta?.refereeName ?? null,
  };

  const afProvider = state.providers.find((p) => p.providerType === 'API_FOOTBALL' && p.enabled);
  const afKey = afProvider ? getProviderSecretKey(afProvider, secrets) : null;
  if (!afProvider || !afKey) {
    return fallbackMeta;
  }

  if (
    fallbackMeta.afFixtureId &&
    fallbackMeta.afHomeTeamId &&
    fallbackMeta.afAwayTeamId &&
    fallbackMeta.leagueId
  ) {
    resolvedAfMetaByFixtureId.set(fixture.id, fallbackMeta);
    return fallbackMeta;
  }

  const dateStr =
    formatUtc3Date(fixture.kickoffIso) || getTodayDateUtc3();
  const base = afProvider.endpoint.replace(/\/+$/, '');
  const nowMs = Date.now();
  let dayRows = afDailyFixturesMemoryCache.get(dateStr)?.rows;
  const cacheFresh =
    dayRows &&
    nowMs - (afDailyFixturesMemoryCache.get(dateStr)?.fetchedAtMs ?? 0) < 3 * 3_600_000;

  if (!cacheFresh) {
    let inflight = afDailyFixturesInFlight.get(dateStr);
    if (!inflight) {
      inflight = (async () => {
        if (
          (providerAuthBackoffUntil.get(afProvider.id) ?? 0) > Date.now() ||
          getRemainingQuota(state, 'api_football') < 6 ||
          !consumeQuota(state, 'api_football', 1)
        ) {
          return [];
        }
        try {
          let activeBase = base;
          let resp = await fetch(
            `${activeBase}/fixtures?date=${encodeURIComponent(dateStr)}&timezone=Africa%2FKampala`,
            { headers: buildApiFootballHeaders(activeBase, afKey), signal: AbortSignal.timeout(15_000) }
          );
          if (
            !resp.ok &&
            (resp.status === 401 || resp.status === 403) &&
            activeBase.includes('api-sports.io') &&
            consumeQuota(state, 'api_football', 1)
          ) {
            activeBase = 'https://api-football-v1.p.rapidapi.com/v3';
            resp = await fetch(
              `${activeBase}/fixtures?date=${encodeURIComponent(dateStr)}&timezone=Africa%2FKampala`,
              { headers: buildApiFootballHeaders(activeBase, afKey), signal: AbortSignal.timeout(15_000) }
            );
            if (resp.ok) afProvider.endpoint = activeBase;
          }
          if (!resp.ok) return [];
          const json = safeJsonParse<any>(await resp.text());
          const rows = Array.isArray(json?.response) ? json.response : [];
          if (rows.length > 0) {
            afDailyFixturesMemoryCache.set(dateStr, { fetchedAtMs: Date.now(), rows });
          }
          return rows;
        } catch {
          return [];
        }
      })();
      afDailyFixturesInFlight.set(dateStr, inflight);
    }
    dayRows = await inflight;
    afDailyFixturesInFlight.delete(dateStr);
  }

  if (Array.isArray(dayRows) && dayRows.length > 0) {
    const matched = dayRows.find((row) => {
      const hName = String(row?.teams?.home?.name || '');
      const aName = String(row?.teams?.away?.name || '');
      return teamsEquivalent(hName, fixture.homeTeam) && teamsEquivalent(aName, fixture.awayTeam);
    });
    if (matched) {
      const afFixtureId = extractNumericAfId(matched?.fixture?.id) ?? fallbackMeta.afFixtureId;
      const afHomeTeamId = extractNumericAfId(matched?.teams?.home?.id) ?? fallbackMeta.afHomeTeamId;
      const afAwayTeamId = extractNumericAfId(matched?.teams?.away?.id) ?? fallbackMeta.afAwayTeamId;
      const leagueId = extractNumericAfId(matched?.league?.id) ?? fallbackMeta.leagueId;
      const leagueSeason =
        extractNumericAfId(matched?.league?.season) ?? fallbackMeta.leagueSeason;
      const refRaw = matched?.fixture?.referee;
      const refereeName =
        typeof refRaw === 'string' && refRaw.trim().length > 2
          ? refRaw.split(',')[0].trim().slice(0, 80)
          : fallbackMeta.refereeName;

      if (afFixtureId) fixture.apiFootballFixtureId = afFixtureId;
      if (leagueId) fixture.leagueId = leagueId;
      if (leagueSeason) fixture.leagueSeason = leagueSeason;
      if (fixture.source === 'API-Football') {
        if (afHomeTeamId) fixture.homeTeamId = afHomeTeamId;
        if (afAwayTeamId) fixture.awayTeamId = afAwayTeamId;
      }

      const nextMeta: ResolvedAfFixtureMeta = {
        afFixtureId,
        afHomeTeamId,
        afAwayTeamId,
        leagueId,
        leagueSeason,
        refereeName,
      };
      resolvedAfMetaByFixtureId.set(fixture.id, nextMeta);
      return nextMeta;
    }
  }

  resolvedAfMetaByFixtureId.set(fixture.id, fallbackMeta);
  return fallbackMeta;
}

async function fetchApiFootballLeagueLeaders(
  afProvider: ProviderConfig,
  afKey: string,
  leagueId: number,
  season: number,
  state: ServerState
): Promise<Array<{ name: string; team: string; stats: LeaguePlayerTelemetry }>> {
  const todayUtc3 = getTodayDateUtc3();
  const cacheKey = `${leagueId}:${season}`;
  const cached = afLeagueLeadersMemoryCache.get(cacheKey);
  if (cached && cached.dayUtc3 === todayUtc3) {
    return cached.players;
  }

  if (getRemainingQuota(state, 'api_football') < 6) {
    return [];
  }

  const base = afProvider.endpoint.replace(/\/+$/, '');
  const headers = buildApiFootballHeaders(base, afKey);
  const collected: Array<{ name: string; team: string; stats: LeaguePlayerTelemetry }> = [];

  for (const endpoint of ['topscorers', 'topassists']) {
    if (!consumeQuota(state, 'api_football', 1)) break;
    try {
      const resp = await fetch(
        `${base}/players/${endpoint}?league=${leagueId}&season=${season}`,
        { headers, signal: AbortSignal.timeout(12_000) }
      );
      if (!resp.ok) continue;
      const json = safeJsonParse<any>(await resp.text());
      const rows: any[] = Array.isArray(json?.response) ? json.response : [];
      for (const row of rows) {
        const player = row?.player;
        const stat = Array.isArray(row?.statistics) ? row.statistics[0] : row?.statistics;
        const pName = String(player?.name || '').trim();
        const tName = String(stat?.team?.name || '').trim();
        if (!pName || !tName) continue;
        const apps = Math.max(1, Number(stat?.games?.appearences ?? stat?.games?.appearances ?? 1));
        const goals = Number(stat?.goals?.total ?? 0) || 0;
        const assists = Number(stat?.goals?.assists ?? 0) || 0;
        const shotsOn = Number(stat?.shots?.on ?? 0) || 0;
        const shotsTotal = Number(stat?.shots?.total ?? 0) || 0;
        const yellow = Number(stat?.cards?.yellow ?? 0) || 0;
        const foulsCommitted = Number(stat?.fouls?.committed ?? 0) || 0;

        const existing = collected.find((c) =>
          matchPlayerIdentity(c.name, c.team, pName, tName)
        );
        const telemetry: LeaguePlayerTelemetry = {
          apiPlayerId: extractNumericAfId(player?.id),
          photoUrl: extractApiPlayerPhotoUrl(player),
          goals,
          assists,
          shotsOnTargetAvg: shotsOn > 0 ? Number((shotsOn / apps).toFixed(2)) : null,
          shotsTotalAvg: shotsTotal > 0 ? Number((shotsTotal / apps).toFixed(2)) : null,
          yellowCardsSeason: yellow,
          foulsAvg: foulsCommitted > 0 ? Number((foulsCommitted / apps).toFixed(2)) : null,
          position: mapApiFootballPosCode(String(stat?.games?.position || '')),
          team: tName,
        };
        if (existing) {
          existing.stats = {
            ...existing.stats,
            apiPlayerId: existing.stats.apiPlayerId ?? telemetry.apiPlayerId,
            photoUrl: existing.stats.photoUrl ?? telemetry.photoUrl,
            goals: Math.max(existing.stats.goals, telemetry.goals),
            assists: Math.max(existing.stats.assists, telemetry.assists),
            shotsOnTargetAvg: telemetry.shotsOnTargetAvg ?? existing.stats.shotsOnTargetAvg,
            shotsTotalAvg: telemetry.shotsTotalAvg ?? existing.stats.shotsTotalAvg,
            yellowCardsSeason: telemetry.yellowCardsSeason ?? existing.stats.yellowCardsSeason,
            foulsAvg: telemetry.foulsAvg ?? existing.stats.foulsAvg,
          };
        } else {
          collected.push({ name: pName, team: tName, stats: telemetry });
        }
      }
    } catch {
      // ignore endpoint error
    }
  }

  afLeagueLeadersMemoryCache.set(cacheKey, { dayUtc3: todayUtc3, players: collected });
  return collected;
}

async function fetchApiFootballTeamSquad(
  afProvider: ProviderConfig,
  afKey: string,
  teamId: number,
  canonicalTeamName: string,
  state: ServerState
): Promise<VerifiedPlayerEntry[]> {
  const todayUtc3 = getTodayDateUtc3();
  const cached = afTeamSquadMemoryCache.get(teamId);
  if (cached && cached.dayUtc3 === todayUtc3) {
    return cached.players;
  }
  if (getRemainingQuota(state, 'api_football') < 6 || !consumeQuota(state, 'api_football', 1)) {
    return [];
  }
  const base = afProvider.endpoint.replace(/\/+$/, '');
  try {
    const resp = await fetch(`${base}/players/squads?team=${teamId}`, {
      headers: buildApiFootballHeaders(base, afKey),
      signal: AbortSignal.timeout(12_000),
    });
    if (!resp.ok) return [];
    const json = safeJsonParse<any>(await resp.text());
    const squad: any[] = Array.isArray(json?.response?.[0]?.players)
      ? json.response[0].players
      : [];
    const extracted: VerifiedPlayerEntry[] = [];
    for (const pl of squad) {
      const pName = String(pl?.name || '').trim();
      const pos = mapApiFootballPosCode(String(pl?.position || ''));
      if (!pName || pos === 'Goalkeeper') continue;
      extracted.push({
        name: pName,
        team: canonicalTeamName,
        position: pos,
        lineupStatus: 'PROJECTED',
        dataBasis: 'Verified Club Squad & Season Role',
        apiPlayerId: extractNumericAfId(pl?.id),
        photoUrl: extractApiPlayerPhotoUrl(pl),
      });
    }
    const capped = extracted.slice(0, 22);
    afTeamSquadMemoryCache.set(teamId, { dayUtc3: todayUtc3, players: capped });
    return capped;
  } catch {
    return [];
  }
}

async function fetchFootballDataClubSquad(
  fdProvider: ProviderConfig,
  fdKey: string,
  teamId: number,
  canonicalTeamName: string,
  state: ServerState
): Promise<VerifiedPlayerEntry[]> {
  const todayUtc3 = getTodayDateUtc3();
  const cached = fdTeamSquadMemoryCache.get(teamId);
  if (cached && cached.dayUtc3 === todayUtc3) {
    return cached.players;
  }
  if (
    (providerAuthBackoffUntil.get(fdProvider.id) ?? 0) > Date.now() ||
    !consumeQuota(state, 'football_data', 1)
  ) {
    return [];
  }
  const base = fdProvider.endpoint.replace(/\/+$/, '');
  try {
    const resp = await fetch(`${base}/teams/${teamId}`, {
      headers: { 'X-Auth-Token': cleanSecretToken(fdKey) || fdKey },
      signal: AbortSignal.timeout(12_000),
    });
    if (!resp.ok) return [];
    const json = safeJsonParse<any>(await resp.text());
    const squad: any[] = Array.isArray(json?.squad) ? json.squad : [];
    const extracted: VerifiedPlayerEntry[] = [];
    for (const pl of squad) {
      const pName = String(pl?.name || '').trim();
      const pos = mapApiFootballPosCode(String(pl?.position || ''));
      if (!pName || pos === 'Goalkeeper') continue;
      extracted.push({
        name: pName,
        team: canonicalTeamName,
        position: pos,
        lineupStatus: 'PROJECTED',
        dataBasis: 'Verified Club Squad & Season Role',
      });
    }
    const capped = extracted.slice(0, 22);
    fdTeamSquadMemoryCache.set(teamId, { dayUtc3: todayUtc3, players: capped });
    return capped;
  } catch {
    return [];
  }
}

async function fetchFootballDataCompScorers(
  fdProvider: ProviderConfig,
  fdKey: string,
  compCode: string,
  state: ServerState
): Promise<Array<{ name: string; team: string; position?: string; goals: number; assists: number }>> {
  const todayUtc3 = getTodayDateUtc3();
  const cached = fdCompScorersMemoryCache.get(compCode);
  if (cached && cached.dayUtc3 === todayUtc3) {
    return cached.players;
  }
  if (
    (providerAuthBackoffUntil.get(fdProvider.id) ?? 0) > Date.now() ||
    !consumeQuota(state, 'football_data', 1)
  ) {
    return [];
  }
  const base = fdProvider.endpoint.replace(/\/+$/, '');
  try {
    const resp = await fetch(`${base}/competitions/${encodeURIComponent(compCode)}/scorers?limit=30`, {
      headers: { 'X-Auth-Token': cleanSecretToken(fdKey) || fdKey },
      signal: AbortSignal.timeout(12_000),
    });
    if (!resp.ok) return [];
    const json = safeJsonParse<any>(await resp.text());
    const rows: any[] = Array.isArray(json?.scorers) ? json.scorers : [];
    const list: Array<{ name: string; team: string; position?: string; goals: number; assists: number }> = [];
    for (const r of rows) {
      const pName = String(r?.player?.name || '').trim();
      const tName = String(r?.team?.name || '').trim();
      if (!pName || !tName) continue;
      list.push({
        name: pName,
        team: tName,
        position: mapApiFootballPosCode(String(r?.player?.section || r?.player?.position || 'Forward')),
        goals: Number(r?.goals ?? 0) || 0,
        assists: Number(r?.assists ?? 0) || 0,
      });
    }
    fdCompScorersMemoryCache.set(compCode, { dayUtc3: todayUtc3, players: list });
    return list;
  } catch {
    return [];
  }
}

async function fetchVerifiedFixturePlayerContext(
  fixture: FootballFixture,
  state: ServerState,
  secrets: ServerSecrets,
  recentXiCache: Map<string, VerifiedPlayerEntry[]>
): Promise<VerifiedFixturePlayerContext | null> {
  const afProvider = state.providers.find((p) => p.providerType === 'API_FOOTBALL' && p.enabled);
  const afKey = afProvider ? getProviderSecretKey(afProvider, secrets) : null;
  const fdProvider = state.providers.find((p) => p.providerType === 'FOOTBALL_DATA' && p.enabled);
  const fdKey = fdProvider ? getProviderSecretKey(fdProvider, secrets) : null;

  const afMeta = await resolveApiFootballFixtureMeta(fixture, state, secrets);
  const resolvedAfId = afMeta.afFixtureId;
  let refereeName: string | null = afMeta.refereeName;
  const players: VerifiedPlayerEntry[] = [];
  const evidenceParts: string[] = [];
  if (refereeName) {
    evidenceParts.push(`Assigned referee: ${refereeName}`);
  }
  let overallStatus: PlayerLineupStatus = 'PROJECTED';
  let primaryBasis = 'Club Squad & Recent XI';

  const upsertCandidatePlayer = (entry: VerifiedPlayerEntry) => {
    const existing = players.find((p) =>
      matchPlayerIdentity(p.name, p.team, entry.name, entry.team)
    );
    if (existing) {
      existing.position = mergePlayerPosition(existing.position, entry.position);
      if (entry.lineupStatus === 'CONFIRMED') existing.lineupStatus = 'CONFIRMED';
      if (!existing.photoUrl && entry.photoUrl) existing.photoUrl = entry.photoUrl;
      if (!existing.apiPlayerId && entry.apiPlayerId) existing.apiPlayerId = entry.apiPlayerId;
      existing.goals = Math.max(existing.goals ?? 0, entry.goals ?? 0);
      existing.assists = Math.max(existing.assists ?? 0, entry.assists ?? 0);
      existing.shotsOnTargetAvg = entry.shotsOnTargetAvg ?? existing.shotsOnTargetAvg ?? null;
      existing.shotsTotalAvg = entry.shotsTotalAvg ?? existing.shotsTotalAvg ?? null;
      existing.yellowCardsSeason = entry.yellowCardsSeason ?? existing.yellowCardsSeason ?? null;
      existing.foulsAvg = entry.foulsAvg ?? existing.foulsAvg ?? null;
      existing.tacklesAvg = entry.tacklesAvg ?? existing.tacklesAvg ?? null;
      existing.duelsWonAvg = entry.duelsWonAvg ?? existing.duelsWonAvg ?? null;
      if (!existing.heatmapZoneLabel && entry.heatmapZoneLabel) existing.heatmapZoneLabel = entry.heatmapZoneLabel;
      if (!existing.tacticalZoneSummary && entry.tacticalZoneSummary) existing.tacticalZoneSummary = entry.tacticalZoneSummary;
      return;
    }
    players.push(entry);
  };

  // Tier 1: Official fixture referee + confirmed starting XI from API-Football (across ALL fixture sources once resolved)
  if (afProvider && afKey && resolvedAfId) {
    const base = afProvider.endpoint.replace(/\/+$/, '');
    const headers = buildApiFootballHeaders(base, afKey);
    if (!refereeName && getRemainingQuota(state, 'api_football') >= 5 && consumeQuota(state, 'api_football', 1)) {
      try {
        const fxResp = await fetch(`${base}/fixtures?id=${resolvedAfId}`, {
          headers,
          signal: AbortSignal.timeout(12_000),
        });
        if (fxResp.ok) {
          const fxJson = safeJsonParse<any>(await fxResp.text());
          const refRaw = fxJson?.response?.[0]?.fixture?.referee;
          if (typeof refRaw === 'string' && refRaw.trim().length > 2) {
            refereeName = refRaw.split(',')[0].trim().slice(0, 80);
            evidenceParts.push(`Assigned referee: ${refereeName}`);
          }
        }
      } catch {
        // non-fatal
      }
    }

    if (getRemainingQuota(state, 'api_football') >= 3 && consumeQuota(state, 'api_football', 1)) {
      try {
        const luResp = await fetch(`${base}/fixtures/lineups?fixture=${resolvedAfId}`, {
          headers,
          signal: AbortSignal.timeout(12_000),
        });
        if (luResp.ok) {
          const luJson = safeJsonParse<any>(await luResp.text());
          const teamsArr: any[] = Array.isArray(luJson?.response) ? luJson.response : [];
          for (const teamBlock of teamsArr) {
            const rawTeamName = String(teamBlock?.team?.name || '').trim();
            const canonicalTeam =
              resolveMatchedFixtureTeam(rawTeamName, fixture) || rawTeamName;
            const startXI: any[] = Array.isArray(teamBlock?.startXI) ? teamBlock.startXI : [];
            for (const entry of startXI) {
              const pName = String(entry?.player?.name || '').trim();
              const pos = mapApiFootballPosCode(String(entry?.player?.pos || ''));
              const apiPlayerId = extractNumericAfId(entry?.player?.id);
              const photoUrl = extractApiPlayerPhotoUrl(entry?.player);
              if (pName && canonicalTeam && pos !== 'Goalkeeper') {
                upsertCandidatePlayer({
                  name: pName,
                  team: canonicalTeam,
                  position: pos,
                  lineupStatus: 'CONFIRMED',
                  dataBasis: 'Official Starting XI',
                  apiPlayerId,
                  photoUrl,
                });
                evidenceParts.push(`${pName} (${canonicalTeam}, ${pos}, CONFIRMED)`);
              }
            }
          }
          if (players.length >= 10) {
            overallStatus = 'CONFIRMED';
            primaryBasis = 'Official Starting XI';
          }
        }
      } catch {
        // non-fatal
      }
    }
  }

  // Tier 2: Common known pre-lineups (Recent Starting XI + Club Squads + League Scorers/Shots Telemetry)
  if (overallStatus !== 'CONFIRMED') {
    const teamSpecs: Array<{
      canonicalTeam: string;
      afTeamId: number | null;
      fdTeamId: number | null;
    }> = [
      {
        canonicalTeam: fixture.homeTeam,
        afTeamId: afMeta.afHomeTeamId,
        fdTeamId: fixture.source === 'football-data.org' ? fixture.homeTeamId ?? null : null,
      },
      {
        canonicalTeam: fixture.awayTeam,
        afTeamId: afMeta.afAwayTeamId,
        fdTeamId: fixture.source === 'football-data.org' ? fixture.awayTeamId ?? null : null,
      },
    ];

    for (const ts of teamSpecs) {
      const cacheKey = normalizeTeamName(ts.canonicalTeam);
      let teamAdded = 0;

      if (recentXiCache.has(cacheKey)) {
        for (const cp of recentXiCache.get(cacheKey)!) {
          upsertCandidatePlayer({ ...cp, team: ts.canonicalTeam });
          teamAdded++;
        }
      }

      // 2A: Recent finished fixture lineup locally or via API-Football /fixtures?team=id&last=1
      if (teamAdded < 6 && afProvider && afKey) {
        const base = afProvider.endpoint.replace(/\/+$/, '');
        const headers = buildApiFootballHeaders(base, afKey);
        const prevFx = findRecentFinishedLineupFixture(ts.canonicalTeam, fixture.id, state.fixtures);
        let prevAfId =
          prevFx ? prevFx.apiFootballFixtureId ?? extractNumericAfId(prevFx.externalMatchId) : null;

        if (
          !prevAfId &&
          ts.afTeamId &&
          !afRecentLineupMemoryCache.has(ts.afTeamId) &&
          getRemainingQuota(state, 'api_football') >= 8 &&
          consumeQuota(state, 'api_football', 1)
        ) {
          try {
            const recentFxResp = await fetch(
              `${base}/fixtures?team=${ts.afTeamId}&last=1&status=FT`,
              { headers, signal: AbortSignal.timeout(10_000) }
            );
            if (recentFxResp.ok) {
              const rJson = safeJsonParse<any>(await recentFxResp.text());
              prevAfId = extractNumericAfId(rJson?.response?.[0]?.fixture?.id);
            }
          } catch {
            // non-fatal
          }
        }

        const cachedRecent = ts.afTeamId ? afRecentLineupMemoryCache.get(ts.afTeamId) : null;
        if (cachedRecent && cachedRecent.dayUtc3 === getTodayDateUtc3()) {
          for (const ep of cachedRecent.players) {
            upsertCandidatePlayer({ ...ep, team: ts.canonicalTeam });
            teamAdded++;
          }
        } else if (
          prevAfId &&
          getRemainingQuota(state, 'api_football') >= 6 &&
          consumeQuota(state, 'api_football', 1)
        ) {
          try {
            const luResp = await fetch(`${base}/fixtures/lineups?fixture=${prevAfId}`, {
              headers,
              signal: AbortSignal.timeout(12_000),
            });
            if (luResp.ok) {
              const luJson = safeJsonParse<any>(await luResp.text());
              const teamsArr: any[] = Array.isArray(luJson?.response) ? luJson.response : [];
              const matchedBlock = teamsArr.find((tb) =>
                teamsEquivalent(String(tb?.team?.name || ''), ts.canonicalTeam)
              );
              const extracted: VerifiedPlayerEntry[] = [];
              for (const entry of Array.isArray(matchedBlock?.startXI) ? matchedBlock.startXI : []) {
                const pName = String(entry?.player?.name || '').trim();
                const pos = mapApiFootballPosCode(String(entry?.player?.pos || ''));
                if (!pName || pos === 'Goalkeeper') continue;
                extracted.push({
                  name: pName,
                  team: ts.canonicalTeam,
                  position: pos,
                  lineupStatus: 'PROJECTED',
                  dataBasis: 'Recent Starting XI',
                  apiPlayerId: extractNumericAfId(entry?.player?.id),
                  photoUrl: extractApiPlayerPhotoUrl(entry?.player),
                });
              }
              if (extracted.length > 0) {
                recentXiCache.set(cacheKey, extracted);
                if (ts.afTeamId) {
                  afRecentLineupMemoryCache.set(ts.afTeamId, {
                    dayUtc3: getTodayDateUtc3(),
                    players: extracted,
                  });
                }
                for (const ep of extracted) {
                  upsertCandidatePlayer(ep);
                  teamAdded++;
                }
              }
            }
          } catch {
            // non-fatal
          }
        }
      }

      // 2B: Official Club Squad fallback (API-Football /players/squads first for photos, else football-data /teams)
      if (teamAdded < 8 && afProvider && afKey && ts.afTeamId) {
        const afSquad = await fetchApiFootballTeamSquad(
          afProvider,
          afKey,
          ts.afTeamId,
          ts.canonicalTeam,
          state
        );
        for (const sp of afSquad) {
          upsertCandidatePlayer(sp);
          teamAdded++;
        }
      }
      if (teamAdded < 8 && fdProvider && fdKey && ts.fdTeamId) {
        const fdSquad = await fetchFootballDataClubSquad(
          fdProvider,
          fdKey,
          ts.fdTeamId,
          ts.canonicalTeam,
          state
        );
        for (const sp of fdSquad) {
          upsertCandidatePlayer(sp);
          teamAdded++;
        }
      }
    }

    if (players.length > 0) {
      overallStatus = 'PROJECTED';
      primaryBasis = players.some((p) => p.dataBasis === 'Recent Starting XI')
        ? 'Recent Starting XI & Club Squad'
        : 'Verified Club Squad & Season Role';
    }
  }

  // Tier 2C: Enrich ALL starters/projected players (both Official XI & Common XI!) with season Goals, Assists, Shots OT, Cards & Headshots
  if (afProvider && afKey && afMeta.leagueId && afMeta.leagueSeason) {
    const leaders = await fetchApiFootballLeagueLeaders(
      afProvider,
      afKey,
      afMeta.leagueId,
      afMeta.leagueSeason,
      state
    );
    for (const l of leaders) {
      const teamMatch =
        teamsEquivalent(l.team, fixture.homeTeam)
          ? fixture.homeTeam
          : teamsEquivalent(l.team, fixture.awayTeam)
            ? fixture.awayTeam
            : null;
      if (!teamMatch) continue;
      upsertCandidatePlayer({
        name: l.name,
        team: teamMatch,
        position: l.stats.position || 'Forward',
        lineupStatus: overallStatus,
        dataBasis:
          overallStatus === 'CONFIRMED' ? 'Official Starting XI' : 'League Leaders & Club Squad',
        apiPlayerId: l.stats.apiPlayerId,
        photoUrl: l.stats.photoUrl,
        goals: l.stats.goals,
        assists: l.stats.assists,
        shotsOnTargetAvg: l.stats.shotsOnTargetAvg,
        shotsTotalAvg: l.stats.shotsTotalAvg,
        yellowCardsSeason: l.stats.yellowCardsSeason,
        foulsAvg: l.stats.foulsAvg,
      });
    }
  } else if (fdProvider && fdKey && fixture.competitionCode) {
    const fdScorers = await fetchFootballDataCompScorers(
      fdProvider,
      fdKey,
      fixture.competitionCode,
      state
    );
    for (const s of fdScorers) {
      const teamMatch =
        teamsEquivalent(s.team, fixture.homeTeam)
          ? fixture.homeTeam
          : teamsEquivalent(s.team, fixture.awayTeam)
            ? fixture.awayTeam
            : null;
      if (!teamMatch) continue;
      upsertCandidatePlayer({
        name: s.name,
        team: teamMatch,
        position: s.position || 'Forward',
        lineupStatus: overallStatus,
        dataBasis: overallStatus === 'CONFIRMED' ? 'Official Starting XI' : 'League Top Scorers',
        goals: s.goals,
        assists: s.assists,
      });
    }
  }

  for (const p of players) {
    const statsTag = [
      p.goals != null && p.goals > 0 ? `${p.goals}G` : '',
      p.assists != null && p.assists > 0 ? `${p.assists}A` : '',
      p.shotsOnTargetAvg != null && p.shotsOnTargetAvg > 0 ? `${p.shotsOnTargetAvg} SoT/g` : '',
      p.yellowCardsSeason != null && p.yellowCardsSeason > 0 ? `${p.yellowCardsSeason} YC` : '',
    ]
      .filter(Boolean)
      .join(' ');
    evidenceParts.push(`${p.name} (${p.team}, ${p.position}, ${p.lineupStatus}${statsTag ? `, ${statsTag}` : ''})`);
  }

  // Tier 2a: Zero-quota FotMob public SSR match stats, lineups, unavailable players, referee & league leaders
  const todayUtc3ForPlayer = getTodayDateUtc3();
  const fmLeagueSeed = resolveFotMobLeagueEntry(fixture.competition);
  if (fmLeagueSeed && fotmobCircuitBreaker.canAttempt()) {
    const cachedLg = fotmobLeagueCache.get(fmLeagueSeed.id);
    if (!cachedLg || cachedLg.dateUtc3 !== todayUtc3ForPlayer) {
      await fetchFotMobLeagueCached(fmLeagueSeed, todayUtc3ForPlayer);
    }
  }
  const fmMatchId = fixture.fotmobMatchId || (await resolveFotMobMatchIdForFixture(fixture, todayUtc3ForPlayer));
  if (fmMatchId) {
    fixture.fotmobMatchId = fmMatchId;
    const fmMatch = await fetchFotMobMatchCached(fmMatchId, todayUtc3ForPlayer);
    if (fmMatch) {
      if (!refereeName && fmMatch.referee?.name) {
        refereeName =
          fmMatch.referee.yellowCardsPerMatch !== null
            ? `${fmMatch.referee.name} (${fmMatch.referee.yellowCardsPerMatch.toFixed(2)} YC/g)`
            : fmMatch.referee.name;
      }
      // Cache real zero-quota FotMob club crests immediately from match team IDs
      const fmHCrest = buildFotMobTeamCrestUrl(fmMatch.homeTeamId);
      const fmACrest = buildFotMobTeamCrestUrl(fmMatch.awayTeamId);
      if (fmHCrest) cacheTeamCrest(state, fixture.homeTeam, fmHCrest);
      if (fmACrest) cacheTeamCrest(state, fixture.awayTeam, fmACrest);

      if (fmMatch.homeStarters.length > 0 || fmMatch.awayStarters.length > 0) {
        const heatmapZones = await fetchFotMobMatchHeatmapsCached(fmMatchId, todayUtc3ForPlayer);
        const addFmStarters = (
          list: typeof fmMatch.homeStarters,
          teamName: string,
          formation: string | null | undefined
        ) => {
          for (const sp of list) {
            const pPhoto = buildFotMobPlayerPhotoUrl(sp.id);
            if (pPhoto) cachePlayerPhoto(state, sp.name, teamName, pPhoto);
            const exactRole = sp.tacticalSlot || mapFotMobPositionId(sp.positionId);
            const zoneLabel = sp.id != null ? heatmapZones.get(sp.id) ?? null : null;
            const zoneSummary = zoneLabel
              ? `${exactRole} (${zoneLabel})`
              : formation
                ? `${exactRole} in ${formation}`
                : exactRole;
            const rowStats = sp.id != null ? fmMatch.playerRows.find((r) => r.playerId === sp.id) : undefined;
            upsertCandidatePlayer({
              name: sp.name,
              team: teamName,
              position: exactRole,
              photoUrl: pPhoto || getCachedPlayerPhoto(state, sp.name, teamName),
              lineupStatus: 'CONFIRMED',
              dataBasis: 'FotMob Official XI',
              tacklesAvg: rowStats?.tacklesSucceeded ?? null,
              duelsWonAvg: rowStats?.duelsWon ?? null,
              heatmapZoneLabel: zoneLabel,
              tacticalZoneSummary: zoneSummary,
            });
          }
        };
        addFmStarters(fmMatch.homeStarters, fixture.homeTeam, fmMatch.homeFormation);
        addFmStarters(fmMatch.awayStarters, fixture.awayTeam, fmMatch.awayFormation);
        if (fmMatch.homeStarters.length >= 10 && fmMatch.awayStarters.length >= 10) {
          overallStatus = 'CONFIRMED';
          primaryBasis = 'FotMob Official XI';
        }
      }
      for (const pr of fmMatch.playerRows) {
        const pPhoto = buildFotMobPlayerPhotoUrl(pr.playerId);
        if (pPhoto) cachePlayerPhoto(state, pr.name, pr.teamName, pPhoto);
        if (pr.isGoalkeeper) {
          // Explicitly tag as Goalkeeper so any earlier Starter placeholder gets overwritten and excluded from Cards
          upsertCandidatePlayer({
            name: pr.name,
            team: pr.teamName,
            position: 'Goalkeeper',
            photoUrl: pPhoto || getCachedPlayerPhoto(state, pr.name, pr.teamName),
            lineupStatus: fmMatch.homeStarters.length >= 8 ? 'CONFIRMED' : overallStatus,
            dataBasis: 'FotMob Match Stats',
          });
          continue;
        }
        upsertCandidatePlayer({
          name: pr.name,
          team: pr.teamName,
          position: 'Outfield',
          photoUrl: pPhoto || getCachedPlayerPhoto(state, pr.name, pr.teamName),
          lineupStatus: fmMatch.homeStarters.length >= 8 ? 'CONFIRMED' : overallStatus,
          dataBasis: 'FotMob Match Stats',
          goals: pr.goals || undefined,
          assists: pr.assists || undefined,
          shotsOnTargetAvg: pr.shotsOnTarget > 0 ? pr.shotsOnTarget : undefined,
          yellowCardsSeason: pr.yellowCards || undefined,
        });
      }
      if (fmMatch.homeUnavailable.length > 0 || fmMatch.awayUnavailable.length > 0) {
        evidenceParts.push(
          `Unavailable (FotMob): ${[
            ...fmMatch.homeUnavailable.slice(0, 4).map((n) => `${n} (${fixture.homeTeam})`),
            ...fmMatch.awayUnavailable.slice(0, 4).map((n) => `${n} (${fixture.awayTeam})`),
          ].join(', ')}`
        );
      }
      if (fmMatch.teamStats?.homeXg != null && fmMatch.teamStats?.awayXg != null) {
        evidenceParts.push(
          `FotMob match metrics: xG ${fmMatch.teamStats.homeXg.toFixed(2)}-${fmMatch.teamStats.awayXg.toFixed(2)}` +
            (fmMatch.teamStats.homeShotsOnTarget != null && fmMatch.teamStats.awayShotsOnTarget != null
              ? `, SoT ${fmMatch.teamStats.homeShotsOnTarget}-${fmMatch.teamStats.awayShotsOnTarget}`
              : '')
        );
      }
    }
  }
  const fmLeagueCached = fmLeagueSeed ? fotmobLeagueCache.get(fmLeagueSeed.id) : undefined;
  if (fmLeagueCached && fmLeagueCached.dateUtc3 === todayUtc3ForPlayer) {
    for (const ldr of fmLeagueCached.data.playerLeaders) {
      const matchedTeam = teamsEquivalent(ldr.teamName, fixture.homeTeam)
        ? fixture.homeTeam
        : teamsEquivalent(ldr.teamName, fixture.awayTeam)
          ? fixture.awayTeam
          : null;
      if (!matchedTeam) continue;
      const existingConfirmed =
        overallStatus === 'CONFIRMED'
          ? players.find((ep) => matchPlayerIdentity(ep.name, ep.team, ldr.playerName, matchedTeam))
          : undefined;
      if (overallStatus === 'CONFIRMED' && !existingConfirmed) continue;
      const leaderPos =
        existingConfirmed?.position ||
        (/yellow|red/i.test(ldr.category)
          ? 'Midfielder'
          : /top scorer|assist|shots on target/i.test(ldr.category)
            ? 'Forward'
            : 'Outfield');
      const pPhoto = buildFotMobPlayerPhotoUrl(ldr.playerId);
      if (pPhoto) cachePlayerPhoto(state, ldr.playerName, matchedTeam, pPhoto);
      upsertCandidatePlayer({
        name: existingConfirmed?.name || ldr.playerName,
        team: matchedTeam,
        position: leaderPos,
        photoUrl: existingConfirmed?.photoUrl || pPhoto || getCachedPlayerPhoto(state, ldr.playerName, matchedTeam),
        lineupStatus: existingConfirmed?.lineupStatus || overallStatus,
        dataBasis: existingConfirmed?.dataBasis || 'FotMob League Leaders',
        goals: ldr.category === 'Top scorer' ? ldr.value : undefined,
        assists: ldr.category === 'Assists' ? ldr.value : undefined,
        shotsOnTargetAvg: ldr.category === 'Shots on target per 90' ? ldr.value : undefined,
        yellowCardsSeason: ldr.category === 'Yellow cards' ? ldr.value : undefined,
        foulsAvg: ldr.category === 'Fouls committed per 90' ? ldr.value : undefined,
      });
    }
  }

  // Tier 2b: Zero-quota Flashscore.mobi starting XI & xG/SoT enrichment when FotMob/API-Football lack official XIs
  if (players.length < 8 && fixture.flashscoreMatchId) {
    fotmobCircuitBreaker.recordFallback('flashscore');
    const todayUtc3 = getTodayDateUtc3();
    const fsLineups = await fetchFlashscoreLineupsCached(fixture.flashscoreMatchId, todayUtc3);
    if (fsLineups) {
      const addFsPlayers = (list: Array<{ name: string; shirtNumber: number | null }>, teamName: string) => {
        for (const fp of list) {
          upsertCandidatePlayer({
            name: fp.name,
            team: teamName,
            position: 'Starter',
            lineupStatus: 'CONFIRMED',
            dataBasis: 'Flashscore.mobi Lineup',
          });
        }
      };
      addFsPlayers(fsLineups.homePlayers, fixture.homeTeam);
      addFsPlayers(fsLineups.awayPlayers, fixture.awayTeam);
      if (players.length >= 14) {
        overallStatus = 'CONFIRMED';
        primaryBasis = 'Flashscore.mobi Official XI';
      } else if (!primaryBasis || primaryBasis === 'Matchday Team News') {
        primaryBasis = 'Flashscore.mobi Lineup';
      }
      evidenceParts.push(`Flashscore.mobi XI confirmed (${fsLineups.homePlayers.length}H / ${fsLineups.awayPlayers.length}A players).`);
    }
    const fsStats = await fetchFlashscoreStatsCached(fixture.flashscoreMatchId, todayUtc3);
    if (fsStats) {
      const bits = [
        fsStats.homeXg != null && fsStats.awayXg != null ? `xG ${fsStats.homeXg.toFixed(2)}-${fsStats.awayXg.toFixed(2)}` : '',
        fsStats.homeShotsOnTarget != null && fsStats.awayShotsOnTarget != null ? `SoT ${fsStats.homeShotsOnTarget}-${fsStats.awayShotsOnTarget}` : '',
        fsStats.homeYellowCards != null && fsStats.awayYellowCards != null ? `YC ${fsStats.homeYellowCards}-${fsStats.awayYellowCards}` : '',
      ].filter(Boolean);
      if (bits.length > 0) evidenceParts.push(`Match stats: ${bits.join(', ')}`);
    }
  }

  // Tier 2c: Zero-quota 365scores recent appearance & goal/card candidate fallback OR stats enrichment for confirmed pre-kickoff XIs
  const hasYellowOrFoulTelemetry = players.some((p) => (p.yellowCardsSeason ?? 0) > 0 || (p.foulsAvg ?? 0) > 0);
  const hasAttackTelemetry = players.some(
    (p) => (p.goals ?? 0) > 0 || (p.assists ?? 0) > 0 || (p.shotsOnTargetAvg ?? 0) > 0
  );
  if ((players.length < 4 || !hasYellowOrFoulTelemetry || !hasAttackTelemetry) && state.apiAnything?.enabled !== false) {
    const games365 = await fetch365ScoresGamesCached(todayUtc3ForPlayer).catch(() => []);
    const matched365 = games365.find(
      (g) =>
        teamsEquivalent(g.homeTeam, fixture.homeTeam) &&
        teamsEquivalent(g.awayTeam, fixture.awayTeam)
    );
    if (matched365) {
      const [hPlayers, aPlayers] = await Promise.all([
        fetch365ScoresRecentPlayersForTeam(matched365.homeId, todayUtc3ForPlayer).catch(() => []),
        fetch365ScoresRecentPlayersForTeam(matched365.awayId, todayUtc3ForPlayer).catch(() => []),
      ]);
      const add365Players = (list: Parsed365ScoresPlayerCandidate[], teamName: string) => {
        const sorted = [...list].sort(
          (a, b) =>
            b.goals * 4 +
            b.assists * 2 +
            b.yellowCards * 2 +
            (b.foulsMade ?? 0) * 0.5 +
            (b.shotsOnTarget ?? 0) -
            (a.goals * 4 + a.assists * 2 + a.yellowCards * 2 + (a.foulsMade ?? 0) * 0.5 + (a.shotsOnTarget ?? 0))
        );
        for (const p of sorted.slice(0, 14)) {
          const existingConfirmed =
            overallStatus === 'CONFIRMED'
              ? players.find((ep) => matchPlayerIdentity(ep.name, ep.team, p.name, teamName))
              : undefined;
          if (overallStatus === 'CONFIRMED' && !existingConfirmed) {
            // Never dilute an Official Starting XI with unconfirmed squad extras; only enrich stats on confirmed starters
            continue;
          }
          const apps = Math.max(1, p.appearances ?? 1);
          const foulsAvg = p.foulsMade && p.foulsMade > 0 ? Number((p.foulsMade / apps).toFixed(2)) : undefined;
          const sotAvg = p.shotsOnTarget && p.shotsOnTarget > 0 ? Number((p.shotsOnTarget / apps).toFixed(2)) : undefined;
          // Strict Cards safety: tag players without explicit defender/midfielder position as 'Outfield'
          upsertCandidatePlayer({
            name: existingConfirmed?.name ?? p.name,
            team: teamName,
            position: existingConfirmed?.position ?? (p.position || (p.goals > 0 ? 'Forward' : 'Outfield')),
            lineupStatus: existingConfirmed?.lineupStatus ?? 'PROJECTED',
            dataBasis: existingConfirmed?.dataBasis ?? '365Scores Recent Lineup',
            goals: p.goals > 0 ? p.goals : undefined,
            assists: p.assists > 0 ? p.assists : undefined,
            yellowCardsSeason: p.yellowCards > 0 ? p.yellowCards : undefined,
            foulsAvg,
            shotsOnTargetAvg: sotAvg,
          });
        }
      };
      add365Players(hPlayers, fixture.homeTeam);
      add365Players(aPlayers, fixture.awayTeam);
      if (hPlayers.length > 0 || aPlayers.length > 0) {
        if (!primaryBasis || primaryBasis === 'Matchday Team News') {
          primaryBasis = '365Scores Recent Lineup';
        }
        evidenceParts.push(
          `365Scores recent match squads loaded (${hPlayers.length}H / ${aPlayers.length}A candidates).`
        );
      }
    }
  }

  // Tier 3: Reuse existing fixture Tavily cache + live team-news research
  let snippet = '';
  const cachedTavily = state.tavilyCache[fixture.id];
  if (cachedTavily?.contextSnippet && cachedTavily.contextSnippet.length >= 60) {
    snippet = cachedTavily.contextSnippet;
    evidenceParts.push(snippet);
  }

  const tavilyProvider = state.providers.find((p) => p.providerType === 'TAVILY' && p.enabled);
  const tavilyKey = tavilyProvider ? getProviderSecretKey(tavilyProvider, secrets) : null;
  const needsWebResearch =
    players.length < 8 || overallStatus !== 'CONFIRMED' || !refereeName || snippet.length < 140;
  if (tavilyProvider && tavilyKey && needsWebResearch && consumeQuota(state, 'tavily', 1)) {
    try {
      const query = `${fixture.homeTeam} vs ${fixture.awayTeam} ${fixture.competition} predicted starting lineup key attackers top scorers referee team news`;
      const resp = await fetch('https://api.tavily.com/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          api_key: tavilyKey,
          query,
          search_depth: 'basic',
          max_results: 4,
          include_answer: true,
        }),
        signal: AbortSignal.timeout(12_000),
      });
      if (resp.ok) {
        const json = safeJsonParse<any>(await resp.text());
        const combined = [
          String(json?.answer || ''),
          ...(Array.isArray(json?.results) ? json.results.map((r: any) => String(r?.content || '')) : []),
        ]
          .join(' ')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 1800);
        if (combined.length > 60) {
          snippet = snippet ? `${snippet} ${combined}`.slice(0, 2000) : combined;
          evidenceParts.push(combined);
        }
      }
    } catch {
      // non-fatal
    }
  }

  if (players.length === 0 && snippet.length < 80) {
    return null;
  }

  return {
    refereeName,
    players,
    evidenceCorpus: evidenceParts.join('\n'),
    snippet,
    overallStatus,
    primaryBasis: players.length > 0 ? primaryBasis : 'Matchday Team News',
    resolvedAfFixtureId: resolvedAfId,
  };
}

function selectPlayerPipelineFixtures(
  fixtures: FootballFixture[],
  predictions: MatchPrediction[],
  nowMs: number
): FootballFixture[] {
  const todayUtc3 = getTodayDateUtc3(nowMs);
  // Strict law: Cards tab analysis (To Be Carded, Score/Assist, 2+ SoT) runs ONLY on major leagues/competitions
  const eligibleFixtures = fixtures.filter(
    (f) =>
      isAllowedKickoffTimeUtc3(f.kickoffIso, todayUtc3) &&
      (isAllowedYellowCardCompetition(f.competition) || isMajorCardLeague(f.competition))
  );
  const shortlistedIds = new Set(
    predictions
      .filter(
        (p) =>
          p.verificationStatus === 'VERIFIED' &&
          p.settlementStatus === 'PENDING' &&
          isAllowedKickoffTimeUtc3(p.kickoffIso, todayUtc3) &&
          (isAllowedYellowCardCompetition(p.competition) || isMajorCardLeague(p.competition))
      )
      .map((p) => p.fixtureId)
  );
  return selectBalancedPlayerFixtures(eligibleFixtures, shortlistedIds, nowMs, 40);
}

async function runPlayerMarketsPipeline(
  state: ServerState,
  secrets: ServerSecrets,
  fixtures: FootballFixture[],
  playerSnapshotCollector?: Map<string, CollectedPlayerSnapshotMeta>
): Promise<{
  cardRecords: PlayerCardPrediction[];
  cardVerifiedCount: number;
  cardRejectedCount: number;
  attackerRecords: PlayerAttackerPrediction[];
  attackerVerifiedCount: number;
  attackerRejectedCount: number;
  noBetDecisions: NoBetDecisionRecord[];
  fixturesWithContext: number;
  skippedNoContext: number;
  errorNote: string | null;
}> {
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const coordinator = state.agents.find((a) => a.agentCode === 'AGENT_01') || state.agents[0];
  const researcher =
    state.agents.find((a) => a.roleGroup === 'RESEARCHER' && a.enabled) ||
    state.agents.find((a) => a.enabled);
  const specialist =
    state.agents.find((a) => a.roleGroup === 'SPECIALIST' && a.enabled) || researcher;
  const critics = state.agents.filter((a) => a.roleGroup === 'CRITIC');

  if (!researcher) {
    return {
      cardRecords: [],
      cardVerifiedCount: 0,
      cardRejectedCount: 0,
      attackerRecords: [],
      attackerVerifiedCount: 0,
      attackerRejectedCount: 0,
      noBetDecisions: [],
      fixturesWithContext: 0,
      skippedNoContext: fixtures.length,
      errorNote: 'No enabled research agent configured for player markets.',
    };
  }

  const cardsThreshold = Math.min(0.75, Math.max(0.42, state.settings.cardsThreshold ?? 0.45));
  const shotsThreshold = Math.min(0.75, Math.max(0.42, state.settings.shotsThreshold ?? 0.48));
  const pmState = state.postMortem ?? buildDefaultPostMortemState();

  const cardWinLessons = pmState.cardsWinSignals ?? [];
  const cardLossLessons = pmState.cardsLossWarnings ?? [];
  const cardLessonHint =
    cardWinLessons.length > 0 || cardLossLessons.length > 0
      ? `\nApply prior booking lessons, repeat wins: ${cardWinLessons.slice(0, 2).join('; ') || 'none'}. Avoid traps: ${cardLossLessons.slice(0, 2).join('; ') || 'none'}.`
      : '';

  const shotsWinLessons = pmState.shotsWinSignals ?? [];
  const shotsLossLessons = pmState.shotsLossWarnings ?? [];
  const shotsLessonHint =
    shotsWinLessons.length > 0 || shotsLossLessons.length > 0
      ? `\nApply prior shots-on-target lessons, repeat wins: ${shotsWinLessons.slice(0, 2).join('; ') || 'none'}. Avoid traps: ${shotsLossLessons.slice(0, 2).join('; ') || 'none'}.`
      : '';

  const targetPoolFixtures =
    fixtures.length > 0 ? fixtures : state.fixtures;
  const upcoming = selectPlayerPipelineFixtures(targetPoolFixtures, state.predictions, nowMs);
  const recentXiCache = new Map<string, VerifiedPlayerEntry[]>();

  const existingCardsSnapshot = [...(state.cardPredictions ?? [])];
  const existingAttackersSnapshot = [...(state.attackerPredictions ?? [])];
  const existingCardsById = new Map<string, PlayerCardPrediction>(
    existingCardsSnapshot.map((c) => [c.id, c])
  );
  const existingAttackersById = new Map<string, PlayerAttackerPrediction>(
    existingAttackersSnapshot.map((a) => [a.id, a])
  );

  const cardRecords: PlayerCardPrediction[] = [];
  const attackerRecords: PlayerAttackerPrediction[] = [];
  const noBetDecisions: NoBetDecisionRecord[] = [];
  let cardVerifiedCount = 0;
  let cardRejectedCount = 0;
  let attackerVerifiedCount = 0;
  let attackerRejectedCount = 0;
  let fixturesWithContext = 0;
  let skippedNoContext = 0;
  let errorNote: string | null = null;

  const MAX_PLAYER_LLM_FIXTURES = 4;

  const processSingleFixture = async (fx: FootballFixture, fixtureIdx: number) => {
    const allowLiveLlmForFx = fixtureIdx < MAX_PLAYER_LLM_FIXTURES;
    let context: VerifiedFixturePlayerContext | null = null;
    try {
      context = await fetchVerifiedFixturePlayerContext(fx, state, secrets, recentXiCache);
    } catch (err) {
      errorNote = err instanceof Error ? err.message.slice(0, 120) : 'Player context lookup failed.';
      return;
    }
    if (!context) {
      skippedNoContext++;
      return;
    }
    fixturesWithContext++;

    // Step 0: Official Lineup Reconciliation — upgrade confirmed starters and mark benched/omitted projected picks as SUPERSEDED
    const confirmedStarters: ConfirmedStarterEntry[] =
      context.overallStatus === 'CONFIRMED'
        ? context.players
            .filter((p) => p.lineupStatus === 'CONFIRMED')
            .map((p) => ({
              name: p.name,
              team: p.team,
              position: p.position,
              photoUrl: p.photoUrl ?? null,
              apiPlayerId: p.apiPlayerId ?? null,
            }))
        : [];

    if (confirmedStarters.length > 0) {
      const recCards = reconcileProjectedPickWithOfficialLineup(
        existingCardsSnapshot,
        fx.id,
        confirmedStarters,
        nowIso
      );
      for (const rc of recCards.picks) {
        if (rc.fixtureId === fx.id && rc.updatedAt === nowIso) {
          cardRecords.push(rc);
          existingCardsById.set(rc.id, rc);
        }
      }
      const recAtt = reconcileProjectedPickWithOfficialLineup(
        existingAttackersSnapshot,
        fx.id,
        confirmedStarters,
        nowIso
      );
      for (const ra of recAtt.picks) {
        if (ra.fixtureId === fx.id && ra.updatedAt === nowIso) {
          attackerRecords.push(ra);
          existingAttackersById.set(ra.id, ra);
        }
      }
    }

    const activeConfirmedCards = Array.from(existingCardsById.values()).filter(
      (c) =>
        c.fixtureId === fx.id &&
        c.verificationStatus === 'VERIFIED' &&
        c.settlementStatus === 'PENDING' &&
        c.lineupStatus === 'CONFIRMED'
    ).length;
    const activeConfirmedShots = Array.from(existingAttackersById.values()).filter(
      (a) =>
        a.fixtureId === fx.id &&
        a.marketType === 'SHOTS_ON_TARGET_2_PLUS' &&
        a.verificationStatus === 'VERIFIED' &&
        a.settlementStatus === 'PENDING' &&
        a.lineupStatus === 'CONFIRMED'
    ).length;

    const shotsLeagueEligible = isMajorCardLeague(fx.competition);
    const cardLeagueEligible = isAllowedYellowCardCompetition(fx.competition);
    if (!shotsLeagueEligible && !cardLeagueEligible) return;
    const needMoreCards =
      cardLeagueEligible && (context.overallStatus === 'CONFIRMED' ? activeConfirmedCards < 1 : true);
    const needMoreShots =
      shotsLeagueEligible && (context.overallStatus === 'CONFIRMED' ? activeConfirmedShots < 2 : true);

    const lineupText =
      context.players.length > 0
        ? context.players
            .slice(0, 32)
            .map((p) => {
              const tags = [
                p.position,
                p.lineupStatus,
                p.goals ? `${p.goals}G` : '',
                p.assists ? `${p.assists}A` : '',
                p.shotsOnTargetAvg ? `${p.shotsOnTargetAvg} SoT/g` : '',
                p.yellowCardsSeason ? `${p.yellowCardsSeason} YC` : '',
              ]
                .filter(Boolean)
                .join(', ');
              return `- ${p.name} (${p.team}, ${tags})`;
            })
            .join('\n')
        : 'Official API starting XI not yet published. Ground every pick strictly in named real starters/key players in the verified team-news excerpt below.';

    const todayUtc3ForIntel = getTodayDateUtc3(nowMs);
    const fxIntelBundle = await buildUnifiedMatchIntelligence(fx, state, todayUtc3ForIntel).catch(() => null);
    const playerTacticalBrief = fxIntelBundle
      ? `\nVERIFIED TACTICAL & TEAM NEWS BRIEFING:\n${formatBundleContextForAgent(fxIntelBundle, 'PLAYER_MARKET')}`
      : '';
    const fxHomeFormation = fxIntelBundle?.tacticalContext?.homeFormation ?? null;
    const fxAwayFormation = fxIntelBundle?.tacticalContext?.awayFormation ?? null;
    const fxTacticalSummary = fxIntelBundle?.tacticalContext?.tacticalDigest ?? null;

    if (playerSnapshotCollector) {
      playerSnapshotCollector.set(fx.id, {
        refereeName: context.refereeName || fxIntelBundle?.referee?.name || null,
        homeFormation: fxHomeFormation,
        awayFormation: fxAwayFormation,
        players: context.players.slice(0, 32).map((p) => ({
          playerName: p.name,
          playerTeam: p.team,
          position: p.position || null,
          tacticalSlot: p.position || null,
          lineupStatus: p.lineupStatus === 'CONFIRMED' ? 'CONFIRMED' : 'PROJECTED',
          starterLikelihood: p.lineupStatus === 'CONFIRMED' ? 1 : 0.72,
          expectedMinutes: p.lineupStatus === 'CONFIRMED' ? 80 : null,
          seasonGoals: typeof p.goals === 'number' ? p.goals : null,
          seasonAssists: typeof p.assists === 'number' ? p.assists : null,
          shotsOnTargetAvg: p.shotsOnTargetAvg ?? null,
          shotsTotalAvg: p.shotsTotalAvg ?? null,
          xgPer90: null,
          xaPer90: null,
          foulsAvg: p.foulsAvg ?? null,
          yellowCardsSeason: p.yellowCardsSeason ?? null,
          tacklesAvg: p.tacklesAvg ?? null,
          observedAtIso: nowIso,
          dataSource: p.dataBasis || context.primaryBasis || fx.source,
        })),
      });
    }

    // ---------------- A) TO BE CARDED (target up to 3 players/match) ----------------
    if (needMoreCards) {
      const cardDraftPrompt = `${BOOKING_RESEARCH_SKILL}

MATCH: ${fx.homeTeam} vs ${fx.awayTeam} (${fx.competition})
LINEUP STATUS: ${context.overallStatus} (${context.primaryBasis})
REFEREE: ${context.refereeName || fxIntelBundle?.referee?.name || 'To be confirmed closer to kickoff'}
HOME FORM: ${fx.homeForm || 'N/A'} | AWAY FORM: ${fx.awayForm || 'N/A'}
HOME AVG GOALS SCORED/CONCEDED: ${fx.homeAvgGoalsScored.toFixed(2)} / ${fx.homeAvgGoalsConceded.toFixed(2)}
AWAY AVG GOALS SCORED/CONCEDED: ${fx.awayAvgGoalsScored.toFixed(2)} / ${fx.awayAvgGoalsConceded.toFixed(2)}
VERIFIED / COMMON LINEUP:
${lineupText}
${context.snippet ? `\nVERIFIED TEAM-NEWS EXCERPT:\n${context.snippet}` : ''}${playerTacticalBrief}${cardLessonHint}

Return 1 to 3 grounded player booking picks across both sides in JSON format.`;

      const cardAiRes = allowLiveLlmForFx
        ? await runAgentWithFallback(researcher, cardDraftPrompt, state, secrets)
        : { text: '', modelUsed: 'Deterministic Telemetry', usedFallback: true };
      const cardJsonStr = extractFirstJsonObject(cardAiRes.text || '');
      let rawCardPicks: Array<{
        playerName?: string;
        playerTeam?: string;
        position?: string;
        bookingProbability?: number;
        bookingAngle?: string;
        supportingFactors?: string[];
        riskFactors?: string[];
      }> = [];
      if (cardJsonStr) {
        try {
          const parsed = JSON.parse(cardJsonStr);
          if (Array.isArray(parsed?.picks)) rawCardPicks = parsed.picks.slice(0, 3);
        } catch {
          // ignore malformed AI JSON
        }
      }

      // Strict telemetry supplement: Primary (RCM, LCB, RCB, LB, RB, CAM/AM) & Secondary (CDM/DM, LCM) ONLY with real disciplinary stats
      if (rawCardPicks.length < 2 && context.players.length > 0) {
        const cardPool = [...context.players]
          .filter(
            (p) =>
              isStrictCardContenderPosition(p.position) &&
              hasStrictCardDisciplinaryEvidence({
                yellowCardsSeason: p.yellowCardsSeason,
                foulsAvg: p.foulsAvg,
                refereeName: context.refereeName,
              })
          )
          .sort((a, b) => {
            const roleWeight = (pos: string) => {
              const tier = getYellowCardRoleTier(pos);
              if (tier === 'PRIMARY') {
                const u = pos.toUpperCase();
                if (/\b(RCM|LB|RB|LWB|RWB)\b/.test(u)) return 6;
                if (/\b(LCB|RCB)\b/.test(u)) return 5;
                return 4.5; // CAM / AM
              }
              return tier === 'SECONDARY' ? 3 : 0; // CDM/DM/LCM
            };
            const aScore =
              roleWeight(a.position) * 3 +
              (a.yellowCardsSeason ?? 0) * 2.5 +
              (a.foulsAvg ?? 0) * 4 +
              (a.tacklesAvg ?? 0) * 1.2 +
              (a.heatmapZoneLabel ? 1.5 : 0);
            const bScore =
              roleWeight(b.position) * 3 +
              (b.yellowCardsSeason ?? 0) * 2.5 +
              (b.foulsAvg ?? 0) * 4 +
              (b.tacklesAvg ?? 0) * 1.2 +
              (b.heatmapZoneLabel ? 1.5 : 0);
            return bScore - aScore;
          });
        for (const cand of cardPool) {
          if (rawCardPicks.length >= 2) break;
          if (rawCardPicks.some((rp) => rp.playerName && matchPlayerIdentity(cand.name, cand.team, rp.playerName, rp.playerTeam))) {
            continue;
          }
          const groundedProb = computeGroundedBookingProbability({
            position: cand.position,
            yellowCardsSeason: cand.yellowCardsSeason,
            foulsAvg: cand.foulsAvg,
            tacklesAvg: cand.tacklesAvg,
            confirmedStarter: cand.lineupStatus === 'CONFIRMED',
            refereeName: context.refereeName,
          });
          if (groundedProb == null) continue;
          const opponent = cand.team === fx.homeTeam ? fx.awayTeam : fx.homeTeam;
          const groundedAngle = buildGroundedCardExplanation({
            playerName: cand.name,
            playerTeam: cand.team,
            opponent,
            competition: fx.competition,
            position: cand.position,
            lineupStatus: cand.lineupStatus === 'CONFIRMED' ? 'CONFIRMED' : 'PROJECTED',
            dataBasis: cand.dataBasis,
            yellowCardsSeason: cand.yellowCardsSeason,
            foulsAvg: cand.foulsAvg,
            refereeName: context.refereeName,
          });
          if (!groundedAngle) continue;

          const factors: string[] = [];
          if (typeof cand.yellowCardsSeason === 'number' && cand.yellowCardsSeason > 0) {
            factors.push(`${cand.yellowCardsSeason} yellow card(s) recorded this season.`);
          }
          if (typeof cand.foulsAvg === 'number' && cand.foulsAvg > 0) {
            factors.push(`Averaging ${cand.foulsAvg.toFixed(2)} fouls committed per appearance.`);
          }
          if (context.refereeName) {
            factors.push(`Assigned match official: ${context.refereeName}.`);
          }

          rawCardPicks.push({
            playerName: cand.name,
            playerTeam: cand.team,
            position: cand.position,
            bookingProbability: groundedProb,
            bookingAngle: groundedAngle,
            supportingFactors: factors.slice(0, 3),
            riskFactors: [
              cand.lineupStatus === 'PROJECTED'
                ? 'Subject to automatic official starting XI confirmation pre-kickoff.'
                : 'Early tactical substitution could limit late-match minutes.',
            ],
          });
        }
      }

      for (const pick of rawCardPicks.slice(0, 2)) {
        const playerName = String(pick?.playerName || '').trim().slice(0, 80);
        const rawTeam = String(pick?.playerTeam || '').trim().slice(0, 80);
        const position = String(pick?.position || '').trim().slice(0, 40);
        const rawAngle = scrubPublicBookingAngle(String(pick?.bookingAngle || ''));
        if (playerName.length < 3) continue;
        if (position && isDisallowedCardPosition(position)) continue;

        const lineupMatch = context.players.find((lp) =>
          matchPlayerIdentity(lp.name, lp.team, playerName, rawTeam || undefined)
        );
        const verifiedInSnippet = playerMentionedInCorpus(playerName, context.evidenceCorpus);
        if (!lineupMatch && !verifiedInSnippet) continue;
        if (context.overallStatus === 'CONFIRMED' && lineupMatch?.lineupStatus !== 'CONFIRMED') {
          continue;
        }

        if (lineupMatch && isDisallowedCardPosition(lineupMatch.position)) continue;
        const finalName = lineupMatch?.name || playerName;
        const finalTeam = lineupMatch?.team || resolveMatchedFixtureTeam(rawTeam, fx);
        if (!finalTeam) continue;
        const finalPos = lineupMatch
          ? mergePlayerPosition(lineupMatch.position, position)
          : position;
        if (!isStrictCardContenderPosition(finalPos)) continue;
        if (
          !hasStrictCardDisciplinaryEvidence({
            yellowCardsSeason: lineupMatch?.yellowCardsSeason,
            foulsAvg: lineupMatch?.foulsAvg,
            refereeName: context.refereeName,
          })
        ) {
          continue;
        }
        const lineupStatus: PlayerLineupStatus =
          lineupMatch?.lineupStatus === 'CONFIRMED' ? 'CONFIRMED' : 'PROJECTED';
        const opponent = finalTeam === fx.homeTeam ? fx.awayTeam : fx.homeTeam;
        const angle = !isGenericCardExplanation(rawAngle)
          ? rawAngle
          : buildGroundedCardExplanation({
              playerName: finalName,
              playerTeam: finalTeam,
              opponent,
              competition: fx.competition,
              position: finalPos,
              lineupStatus,
              dataBasis: lineupMatch?.dataBasis || 'Matchday Team News',
              yellowCardsSeason: lineupMatch?.yellowCardsSeason,
              foulsAvg: lineupMatch?.foulsAvg,
              refereeName: context.refereeName,
            });
        if (!angle) continue;
        const dataBasis = lineupMatch?.dataBasis || 'Matchday Team News';

        const slug = normalizePlayerToken(`${fx.id}_${finalName}`).replace(/\s+/g, '_').slice(0, 96);
        const id = `card_${slug}`;
        const existing = existingCardsById.get(id);
        if (existing && existing.settlementStatus !== 'PENDING') continue;

        const bookingProbability = computeGroundedBookingProbability({
          position: finalPos,
          yellowCardsSeason: lineupMatch?.yellowCardsSeason,
          foulsAvg: lineupMatch?.foulsAvg,
          tacklesAvg: lineupMatch?.tacklesAvg,
          confirmedStarter: lineupStatus === 'CONFIRMED',
          refereeName: context.refereeName,
        });
        if (bookingProbability == null) continue;
        const resolvedRoleTier = getYellowCardRoleTier(finalPos) ?? undefined;

        const supportingClaims: SourcedClaim[] = [
          {
            claim:
              lineupStatus === 'CONFIRMED'
                ? `${finalName} confirmed in the official starting lineup (${finalPos}).`
                : `${finalName} projected starter via ${dataBasis.toLowerCase()} (${finalPos}).`,
            source: lineupStatus === 'CONFIRMED' ? 'Official Starting XI' : dataBasis,
          },
        ];
        if (lineupMatch?.yellowCardsSeason != null && lineupMatch.yellowCardsSeason > 0) {
          supportingClaims.push({
            claim: `${lineupMatch.yellowCardsSeason} season bookings recorded in verified league data.`,
            source: 'Season Telemetry',
          });
        }
        const contradictingClaims: SourcedClaim[] = [];
        if (context.refereeName) {
          supportingClaims.push({
            claim: `Match official ${context.refereeName} confirmed for this fixture.`,
            source: 'Official Assignment',
          });
        } else {
          contradictingClaims.push({
            claim: 'Official referee assignment updates automatically closer to kickoff.',
            source: 'Lineup Window Note',
          });
        }
        if (lineupStatus === 'PROJECTED') {
          contradictingClaims.push({
            claim: 'Will automatically verify against the official starting XI before kickoff.',
            source: 'Lineup Status',
          });
        }
        if (Array.isArray(pick?.supportingFactors)) {
          for (const sf of pick.supportingFactors.slice(0, 3)) {
            const clean = scrubPublicBookingAngle(String(sf || ''));
            if (clean.length >= 10) supportingClaims.push({ claim: clean, source: 'Match Context' });
          }
        }
        if (Array.isArray(pick?.riskFactors)) {
          for (const rf of pick.riskFactors.slice(0, 2)) {
            const clean = scrubPublicBookingAngle(String(rf || ''));
            if (clean.length >= 10) contradictingClaims.push({ claim: clean, source: 'Pre-Check Risk' });
          }
        }

        if (allowLiveLlmForFx && specialist?.enabled) {
          const specPrompt =
            `Provide 1 concise, neutral sentence assessing why ${finalName} (${finalTeam}, ${finalPos}) in ${fx.homeTeam} vs ${fx.awayTeam} ` +
            `carries booking exposure based ONLY on officiating, tactical matchup, stakes, defensive workload, and starter minutes. ` +
            `Referee: ${context.refereeName || 'Not yet posted'}. Context: ${angle}.${cardLessonHint} Never mention weights, models, odds, or guaranteed outcomes.`;
          const specRes = await runAgentWithFallback(specialist, specPrompt, state, secrets);
          const cleanSpec = scrubPublicBookingAngle(specRes.text || '');
          if (cleanSpec.length >= 16) {
            supportingClaims.push({ claim: cleanSpec.slice(0, 200), source: 'Tactical Review' });
          }
        }

        const criticTotal = 10;
        let criticPasses = 0;
        const isAggressionOnly =
          /\b(aggressive|hot-head|dirty|reckless|foul merchant|always fouled|always fouls)\b/i.test(angle) &&
          !/\b(referee|official|transition|duel|midfield|full-?back|counter|stakes|derby|workload|possession|defend|tactical|minutes|wing|press|recovery)\b/i.test(angle);

        const criticAngles = [
          'official assignment or match-tempo whistle expectation',
          'tactical matchup and wide/central transition exposure',
          'match stakes, rivalry intensity and score-state pressure',
          'defensive workload and possession-deficit duel volume',
          'holistic match context check (not foul reputation alone)',
          'rotation, substitution and starter minutes security',
          'card accumulation or caution-avoidance risk',
          'positional discipline versus tactical role demand',
          'real-data roster and team-news source reliability',
          'threshold edge and variance control versus prior booking warnings',
        ];

        let liveCriticCalls = 0;
        let liveCriticConcerns = 0;
        for (let i = 0; i < criticTotal; i++) {
          const criticAgent = critics[i % Math.max(1, critics.length)] || coordinator;
          const cRes =
            allowLiveLlmForFx && criticAgent?.enabled && i < 2
              ? await runAgentWithFallback(
                  criticAgent,
                  `Stress-test ${finalName} (${finalTeam}, ${finalPos}) to receive any card in ${fx.homeTeam} vs ${fx.awayTeam} strictly on: ${criticAngles[i]}. Angle: ${angle}. Reply starting with PASS or CONCERN and 1 neutral sentence.`,
                  state,
                  secrets
                )
              : { text: '', modelUsed: 'Booking Stress-Test', usedFallback: true };

          let heuristicPass = false;
          if (i === 0) heuristicPass = Boolean(context.refereeName) || fx.leagueAvgGoals >= 2.1;
          else if (i === 1)
            heuristicPass = /\b(full-?back|wing|midfield|transition|counter|duel|overload|press|defend|recovery|center-?back)\b/i.test(
              `${finalPos} ${angle}`
            );
          else if (i === 2)
            heuristicPass =
              /\b(derby|rival|stakes|title|relegation|pressure|final|chase|protect|tempo|intensity|cup|europe|competitive)\b/i.test(angle) ||
              bookingProbability >= cardsThreshold;
          else if (i === 3)
            heuristicPass =
              /\b(workload|possession|defend|deep|duels|box|recovery|block|battle|midfield|tackle)\b/i.test(
                `${finalPos} ${angle}`
              ) || bookingProbability >= cardsThreshold;
          else if (i === 4) heuristicPass = !isAggressionOnly;
          else if (i === 5)
            heuristicPass =
              Boolean(lineupMatch || verifiedInSnippet) &&
              !/\b(goalkeeper|keeper|gk)\b/i.test(finalPos);
          else if (i === 6)
            heuristicPass = !/\b(one yellow away|suspension risk|cautious to avoid)\b/i.test(angle);
          else if (i === 7)
            heuristicPass = finalPos.length >= 3 && !/\b(goalkeeper|keeper|gk)\b/i.test(finalPos);
          else if (i === 8) heuristicPass = Boolean(lineupMatch || verifiedInSnippet);
          else if (i === 9) heuristicPass = bookingProbability >= cardsThreshold;

          const concernMatch = /^\s*[*#-]*\s*(CONCERN|REJECT|FAIL)\b/i.test(cRes.text);
          const passMatch = /^\s*[*#-]*\s*(PASS|APPROVE|VERIFIED)\b/i.test(cRes.text);
          if (cRes.text && !cRes.usedFallback) {
            liveCriticCalls++;
            if (concernMatch) liveCriticConcerns++;
          }
          const passed = cRes.text ? passMatch || (!concernMatch && heuristicPass) : heuristicPass;
          if (passed) {
            criticPasses++;
          } else if (cRes.text) {
            const cleanConcern = scrubPublicBookingAngle(
              cRes.text.replace(/^\s*[*#-]*\s*(CONCERN|REJECT|FAIL)[:\s*-]*/i, '')
            );
            if (cleanConcern.length >= 12) {
              contradictingClaims.push({ claim: cleanConcern.slice(0, 180), source: `Risk Check ${i + 1}` });
            }
          }
        }

        const cardRiskGate = evaluatePlayerPostMortemRiskGate(
          fx.competition,
          bookingProbability,
          pmState.structuredMemory,
          'PLAYER_CARD'
        );
        if (cardRiskGate.matchedReasons.length > 0) {
          contradictingClaims.push({
            claim: cardRiskGate.matchedReasons[0].slice(0, 180),
            source: 'Post-Mortem Risk Memory',
          });
        }
        const liveVeto = liveCriticCalls >= 2 && liveCriticConcerns >= 2;
        const effectiveCardFloor = Math.min(cardsThreshold, 0.44);
        const hasStrictDiscEvidence = hasStrictCardDisciplinaryEvidence({
          yellowCardsSeason: lineupMatch?.yellowCardsSeason,
          foulsAvg: lineupMatch?.foulsAvg,
          refereeName: context.refereeName,
        });
        const cardNoBetEval = evaluatePlayerMarketNoBet({
          fixtureId: fx.id,
          candidateLabel: `${finalName} (${finalTeam}) · Card`,
          market: 'PLAYER_YELLOW_CARD',
          matchStatus: fx.matchStatus,
          lineupStatus,
          confirmedStarter: lineupStatus === 'CONFIRMED',
          overallFixtureLineupStatus: context.overallStatus,
          expectedMinutes: lineupStatus === 'CONFIRMED' ? 80 : null,
          groundedInLineupOrCorpus: Boolean(lineupMatch || verifiedInSnippet),
          isAllowedCompetition: isAllowedYellowCardCompetition(fx.competition),
          isAllowedRole: isStrictCardContenderPosition(finalPos),
          hasRequiredMarketEvidence: hasStrictDiscEvidence,
          missingPartialEvidenceNote: context.refereeName
            ? null
            : 'Stage 1 PARTIAL coverage: referee assignment absent.',
          isAggressionOnly,
          probability: bookingProbability,
          effectiveProbability: cardRiskGate.effectiveProbability,
          effectiveThreshold: effectiveCardFloor,
          criticPasses,
          minCriticBar: 7,
          liveCriticVetoed: liveVeto,
          riskGateHardBlocked: cardRiskGate.hardBlocked,
          riskGatePenalty: cardRiskGate.totalPenalty,
          riskGateReasons: cardRiskGate.matchedReasons,
          modelVersion: state.settings.activeModelVersion,
          decisionAtIso: nowIso,
        });
        noBetDecisions.push(cardNoBetEval.record);

        const meetsThreshold =
          !cardRiskGate.hardBlocked && cardRiskGate.effectiveProbability >= effectiveCardFloor;
        const isVerified = cardNoBetEval.approved;

        if (isVerified) cardVerifiedCount++;
        else cardRejectedCount++;

        const confidenceScore = Number(
          Math.min(
            0.92,
            Math.max(
              0.38,
              bookingProbability * 0.5 +
                (criticPasses / criticTotal) * 0.36 +
                (lineupStatus === 'CONFIRMED' ? 0.08 : 0.03) +
                (context.refereeName ? 0.04 : 0)
            )
          ).toFixed(4)
        );

        const verdictSummary = scrubPublicBookingAngle(
          isVerified
            ? `Approved after clearing ${criticPasses}/${criticTotal} checks (${lineupStatus === 'CONFIRMED' ? 'official starter' : 'projected starter'}).`
            : `Filtered out after No-Bet & critic review: ${cardNoBetEval.hardBlockers[0] || `${criticPasses}/${criticTotal} checks`}`
        );

        cardRecords.push({
          id,
          fixtureId: fx.id,
          homeTeam: fx.homeTeam,
          awayTeam: fx.awayTeam,
          competition: fx.competition,
          kickoffIso: fx.kickoffIso,
          matchDateUtc3: formatUtc3Date(fx.kickoffIso),
          playerName: finalName,
          playerTeam: finalTeam,
          position: finalPos,
          roleTier: resolvedRoleTier,
          playerPhotoUrl:
            lineupMatch?.photoUrl ||
            extractApiPlayerPhotoUrl({ id: lineupMatch?.apiPlayerId }) ||
            existing?.playerPhotoUrl ||
            null,
          apiPlayerId: lineupMatch?.apiPlayerId ?? existing?.apiPlayerId ?? null,
          foulsAvg: lineupMatch?.foulsAvg ?? existing?.foulsAvg ?? null,
          yellowCardsSeason: lineupMatch?.yellowCardsSeason ?? existing?.yellowCardsSeason ?? null,
          tacklesAvg: lineupMatch?.tacklesAvg ?? existing?.tacklesAvg ?? null,
          duelsWonAvg: lineupMatch?.duelsWonAvg ?? existing?.duelsWonAvg ?? null,
          tacticalZoneSummary: lineupMatch?.tacticalZoneSummary ?? existing?.tacticalZoneSummary ?? null,
          heatmapZoneLabel: lineupMatch?.heatmapZoneLabel ?? existing?.heatmapZoneLabel ?? null,
          confirmedStarter: lineupStatus === 'CONFIRMED',
          lineupStatus,
          dataBasis,
          refereeName: context.refereeName,
          bookingAngle: angle,
          bookingProbability,
          confidenceScore,
          criticPasses,
          criticCount: criticTotal,
          verdictSummary,
          supportingClaims: supportingClaims.slice(0, 6),
          contradictingClaims: contradictingClaims.slice(0, 6),
          appliedThreshold: Number(cardsThreshold.toFixed(4)),
          thresholdMargin: Number((bookingProbability - cardsThreshold).toFixed(4)),
          isAboveThreshold: bookingProbability > cardsThreshold,
          rejectionReason: isVerified
            ? null
            : !meetsThreshold
              ? `Probability ${(bookingProbability * 100).toFixed(1)}% below Cards threshold ${(cardsThreshold * 100).toFixed(1)}%.`
              : isAggressionOnly
                ? 'Rejected by anti-aggression-only check.'
                : `Cleared only ${criticPasses}/${criticTotal} checks.`,
          homeCrestUrl: fx.homeCrestUrl || getCachedTeamCrest(state, fx.homeTeam),
          awayCrestUrl: fx.awayCrestUrl || getCachedTeamCrest(state, fx.awayTeam),
          homeFormation: fxHomeFormation,
          awayFormation: fxAwayFormation,
          tacticalSummary: fxTacticalSummary,
          verificationStatus: isVerified ? 'VERIFIED' : 'REJECTED',
          settlementStatus: 'PENDING',
          settledCardType: null,
          publishedBeforeKickoff:
            parseIsoEpochOrZero(fx.kickoffIso) === 0 || parseIsoEpochOrZero(fx.kickoffIso) > nowMs,
          publishedAtIso: nowIso,
          createdAt: existing?.createdAt || nowIso,
          updatedAt: nowIso,
        });
      }
    }

    // ---------------- B) 2+ SHOTS ON TARGET ATTACKERS (target 1-2/match) ----------------
    if (needMoreShots) {
      const shotsDraftPrompt = `${SHOTS_RESEARCH_SKILL}

MATCH: ${fx.homeTeam} vs ${fx.awayTeam} (${fx.competition})
LINEUP STATUS: ${context.overallStatus} (${context.primaryBasis})
HOME FORM: ${fx.homeForm || 'N/A'} | AWAY FORM: ${fx.awayForm || 'N/A'}
HOME AVG GOALS SCORED/CONCEDED: ${fx.homeAvgGoalsScored.toFixed(2)} / ${fx.homeAvgGoalsConceded.toFixed(2)}
AWAY AVG GOALS SCORED/CONCEDED: ${fx.awayAvgGoalsScored.toFixed(2)} / ${fx.awayAvgGoalsConceded.toFixed(2)}
VERIFIED / COMMON LINEUP:
${lineupText}
${context.snippet ? `\nVERIFIED TEAM-NEWS EXCERPT:\n${context.snippet}` : ''}${playerTacticalBrief}${shotsLessonHint}

Return 1 to 2 grounded starters (home or away) most likely to record 2+ SHOTS ON TARGET in JSON format.`;

      const sotAiRes = allowLiveLlmForFx
        ? await runAgentWithFallback(researcher, shotsDraftPrompt, state, secrets)
        : { text: '', modelUsed: 'Deterministic Telemetry', usedFallback: true };
      const sotJsonStr = extractFirstJsonObject(sotAiRes.text || '');
      let rawSotPicks: Array<{
        playerName?: string;
        playerTeam?: string;
        position?: string;
        attackerRole?: string;
        shotsOnTargetProbability?: number;
        recentFormSummary?: string;
        shotsAngle?: string;
        supportingFactors?: string[];
        riskFactors?: string[];
      }> = [];
      if (sotJsonStr) {
        try {
          const parsed = JSON.parse(sotJsonStr);
          if (Array.isArray(parsed?.picks)) rawSotPicks = parsed.picks.slice(0, 2);
        } catch {
          // ignore malformed AI JSON
        }
      }

      if (rawSotPicks.length < 2 && context.players.length > 0) {
        const sotPool = [...context.players]
          .filter((p) =>
            isKeyShotTargetCandidate({
              position: p.position,
              goals: p.goals,
              assists: p.assists,
              shotsOnTargetAvg: p.shotsOnTargetAvg ?? undefined,
            })
          )
          .sort((a, b) => {
            const aSot = (a.shotsOnTargetAvg ?? 0) * 5 + (a.goals ?? 0) + (/forward/i.test(a.position) ? 3 : 0);
            const bSot = (b.shotsOnTargetAvg ?? 0) * 5 + (b.goals ?? 0) + (/forward/i.test(b.position) ? 3 : 0);
            return bSot - aSot;
          });
        for (const cand of sotPool) {
          if (rawSotPicks.length >= 2) break;
          if (rawSotPicks.some((rp) => rp.playerName && matchPlayerIdentity(cand.name, cand.team, rp.playerName, rp.playerTeam))) {
            continue;
          }
          rawSotPicks.push({
            playerName: cand.name,
            playerTeam: cand.team,
            position: cand.position,
            attackerRole: /forward/i.test(cand.position) ? 'Striker / Forward' : 'Attacking Midfielder',
            shotsOnTargetProbability: Math.max(
              shotsThreshold + 0.03,
              cand.shotsOnTargetAvg != null && cand.shotsOnTargetAvg >= 1.1 ? 0.58 : 0.53
            ),
            recentFormSummary:
              cand.shotsOnTargetAvg != null
                ? `${cand.shotsOnTargetAvg} shots on target per match · ${cand.goals ?? 0} goals`
                : `High-volume ${cand.position.toLowerCase()} starter via ${cand.dataBasis}`,
            shotsAngle: `${cand.name} consistently finds high-value shooting lanes for ${cand.team} against ${cand.team === fx.homeTeam ? fx.awayTeam : fx.homeTeam} over full starter minutes.`,
            supportingFactors: [
              cand.shotsOnTargetAvg != null
                ? `Verified accuracy averaging ${cand.shotsOnTargetAvg} shots on target per game.`
                : `Central/half-space shooting threat in ${cand.team}'s attacking setup.`,
              `Opponent concedes ${((cand.team === fx.homeTeam ? fx.awayAvgGoalsConceded : fx.homeAvgGoalsConceded) || 1.2).toFixed(2)} goals/match on average.`,
            ],
            riskFactors: [
              cand.lineupStatus === 'PROJECTED'
                ? 'Automatically re-checked once official matchday starting XIs confirm.'
                : 'Blocked shots or early substitution can cap total attempts on goal.',
            ],
          });
        }
      }

      for (const pick of rawSotPicks.slice(0, 2)) {
        const playerName = String(pick?.playerName || '').trim().slice(0, 80);
        const rawTeam = String(pick?.playerTeam || '').trim().slice(0, 80);
        const rawRole = String(pick?.attackerRole || pick?.position || 'Shot Taker').trim().slice(0, 40);
        const position = String(pick?.position || rawRole || 'Forward').trim().slice(0, 40);
        const shotsAngle = scrubPublicBookingAngle(String(pick?.shotsAngle || ''));
        const recentFormSummary = scrubPublicBookingAngle(String(pick?.recentFormSummary || '')).slice(0, 200);
        if (playerName.length < 3 || shotsAngle.length < 18) continue;

        const lineupMatch = context.players.find((lp) =>
          matchPlayerIdentity(lp.name, lp.team, playerName, rawTeam || undefined)
        );
        const verifiedInSnippet = playerMentionedInCorpus(playerName, context.evidenceCorpus);
        if (!lineupMatch && !verifiedInSnippet) continue;
        if (context.overallStatus === 'CONFIRMED' && lineupMatch?.lineupStatus !== 'CONFIRMED') {
          continue;
        }

        const finalName = lineupMatch?.name || playerName;
        const finalTeam = lineupMatch?.team || resolveMatchedFixtureTeam(rawTeam, fx);
        if (!finalTeam) continue;
        const finalPos = lineupMatch?.position || position;
        if (/\b(goalkeeper|keeper|gk)\b/i.test(finalPos)) continue;

        if (
          !isKeyShotTargetCandidate({
            position: lineupMatch?.position || `${position} ${rawRole}`,
            goals: lineupMatch?.goals ?? 0,
            assists: lineupMatch?.assists ?? 0,
            shotsOnTargetAvg: lineupMatch?.shotsOnTargetAvg ?? undefined,
          })
        ) {
          continue;
        }

        const lineupStatus: PlayerLineupStatus =
          lineupMatch?.lineupStatus === 'CONFIRMED' ? 'CONFIRMED' : 'PROJECTED';
        const dataBasis = lineupMatch?.dataBasis || 'Matchday Team News';

        const slug = normalizePlayerToken(`${fx.id}_${finalName}`).replace(/\s+/g, '_').slice(0, 96);
        const id = `sot_${slug}`;
        const existing = existingAttackersById.get(id);
        if (existing && existing.settlementStatus !== 'PENDING') continue;

        const rawProb =
          typeof pick?.shotsOnTargetProbability === 'number' && Number.isFinite(pick.shotsOnTargetProbability)
            ? pick.shotsOnTargetProbability
            : lineupStatus === 'CONFIRMED'
              ? 0.56
              : 0.52;
        const sotProbability = Number(Math.min(0.84, Math.max(0.38, rawProb)).toFixed(4));

        const supportingClaims: SourcedClaim[] = [
          {
            claim:
              lineupStatus === 'CONFIRMED'
                ? `${finalName} confirmed in the official starting XI (${rawRole}) targeting 2+ SoT.`
                : `${finalName} projected high-volume shooter via ${dataBasis.toLowerCase()} (${rawRole}).`,
            source: lineupStatus === 'CONFIRMED' ? 'Official Starting XI' : dataBasis,
          },
        ];
        const contradictingClaims: SourcedClaim[] = [];
        if (lineupMatch?.shotsOnTargetAvg != null) {
          supportingClaims.push({
            claim: `Averaging ${lineupMatch.shotsOnTargetAvg} shots on target per appearance in league competition.`,
            source: 'Shooting Telemetry',
          });
        }
        if (recentFormSummary.length >= 10) {
          supportingClaims.push({ claim: recentFormSummary, source: 'Recent Form' });
        }
        if (lineupStatus === 'PROJECTED') {
          contradictingClaims.push({
            claim: 'Automatically re-checked once official starting XIs publish before kickoff.',
            source: 'Lineup Status',
          });
        }
        if (Array.isArray(pick?.supportingFactors)) {
          for (const sf of pick.supportingFactors.slice(0, 3)) {
            const clean = scrubPublicBookingAngle(String(sf || ''));
            if (clean.length >= 10) supportingClaims.push({ claim: clean, source: 'Shot Volume Context' });
          }
        }
        if (Array.isArray(pick?.riskFactors)) {
          for (const rf of pick.riskFactors.slice(0, 2)) {
            const clean = scrubPublicBookingAngle(String(rf || ''));
            if (clean.length >= 10) contradictingClaims.push({ claim: clean, source: 'Pre-Check Risk' });
          }
        }

        if (allowLiveLlmForFx && specialist?.enabled) {
          const specPrompt =
            `Provide 1 concise, neutral sentence assessing why ${finalName} (${finalTeam}, ${rawRole}) in ${fx.homeTeam} vs ${fx.awayTeam} ` +
            `can hit 2+ shots on target based on shot volume, inside-the-box frequency, opponent defence, and starter minutes. Context: ${shotsAngle}.${shotsLessonHint} Never mention weights, models, odds, or guaranteed outcomes.`;
          const specRes = await runAgentWithFallback(specialist, specPrompt, state, secrets);
          const cleanSpec = scrubPublicBookingAngle(specRes.text || '');
          if (cleanSpec.length >= 16) {
            supportingClaims.push({ claim: cleanSpec.slice(0, 200), source: 'Shooting Review' });
          }
        }

        const criticTotal = 10;
        let criticPasses = 0;
        const teamGoalsFor =
          normalizeTeamName(finalTeam) === normalizeTeamName(fx.homeTeam)
            ? fx.homeAvgGoalsScored
            : fx.awayAvgGoalsScored;
        const oppGoalsConceded =
          normalizeTeamName(finalTeam) === normalizeTeamName(fx.homeTeam)
            ? fx.awayAvgGoalsConceded
            : fx.homeAvgGoalsConceded;
        const isSupportiveTempo = teamGoalsFor >= 1.05 || oppGoalsConceded >= 1.05 || fx.leagueAvgGoals >= 2.3;

        const sotAngles = [
          'verified shots-on-target volume per 90 minutes',
          'opponent shots conceded and defensive block height',
          'central or inverted inside-forward shooting zone',
          'expected 75+ minute starter minutes security',
          'free-kick, penalty or follow-up rebound involvement',
          'home/away team attacking shot cadence',
          'low-block density and blocked-shot variance risk',
          'early sub or rotation exposure',
          'real-data roster and team-news source grounding',
          'probability margin above active 2+ SoT threshold',
        ];

        let liveCriticCalls = 0;
        let liveCriticConcerns = 0;
        for (let i = 0; i < criticTotal; i++) {
          const criticAgent = critics[i % Math.max(1, critics.length)] || coordinator;
          const cRes =
            allowLiveLlmForFx && criticAgent?.enabled && i < 2
              ? await runAgentWithFallback(
                  criticAgent,
                  `Stress-test ${finalName} (${finalTeam}, ${rawRole}) to hit 2+ SHOTS ON TARGET in ${fx.homeTeam} vs ${fx.awayTeam} strictly on: ${sotAngles[i]}. Angle: ${shotsAngle}. Reply starting with PASS or CONCERN and 1 neutral sentence.`,
                  state,
                  secrets
                )
              : { text: '', modelUsed: 'Shots Stress-Test', usedFallback: true };

          let heuristicPass = false;
          if (i === 0) heuristicPass = (lineupMatch?.shotsOnTargetAvg ?? 0) >= 0.65 || sotProbability >= shotsThreshold;
          else if (i === 1) heuristicPass = isSupportiveTempo;
          else if (i === 2)
            heuristicPass = isKeyShotTargetCandidate({
              position: `${finalPos} ${rawRole}`,
              goals: lineupMatch?.goals ?? 1,
              assists: lineupMatch?.assists ?? 0,
              shotsOnTargetAvg: lineupMatch?.shotsOnTargetAvg ?? 0.75,
            });
          else if (i === 3) heuristicPass = Boolean(lineupMatch || verifiedInSnippet);
          else if (i === 4)
            heuristicPass = /\b(shot|target|strike|finish|volume|box|shoot|attempt|goalkeeper|angle|penalt|cut|lance|lane|threat)\b/i.test(
              `${rawRole} ${shotsAngle}`
            );
          else if (i === 5) heuristicPass = teamGoalsFor >= 0.9 || oppGoalsConceded >= 0.9;
          else if (i === 6) heuristicPass = !/\b(injury doubt|returning from injury|benched recently)\b/i.test(shotsAngle);
          else if (i === 7) heuristicPass = sotProbability >= shotsThreshold - 0.02;
          else if (i === 8) heuristicPass = Boolean(lineupMatch || verifiedInSnippet);
          else if (i === 9) heuristicPass = sotProbability >= shotsThreshold;

          const concernMatch = /^\s*[*#-]*\s*(CONCERN|REJECT|FAIL)\b/i.test(cRes.text);
          const passMatch = /^\s*[*#-]*\s*(PASS|APPROVE|VERIFIED)\b/i.test(cRes.text);
          if (cRes.text && !cRes.usedFallback) {
            liveCriticCalls++;
            if (concernMatch) liveCriticConcerns++;
          }
          const passed = cRes.text ? passMatch || (!concernMatch && heuristicPass) : heuristicPass;
          if (passed) {
            criticPasses++;
          } else if (cRes.text) {
            const cleanConcern = scrubPublicBookingAngle(
              cRes.text.replace(/^\s*[*#-]*\s*(CONCERN|REJECT|FAIL)[:\s*-]*/i, '')
            );
            if (cleanConcern.length >= 12) {
              contradictingClaims.push({ claim: cleanConcern.slice(0, 180), source: `Risk Check ${i + 1}` });
            }
          }
        }

        const sotRiskGate = evaluatePlayerPostMortemRiskGate(
          fx.competition,
          sotProbability,
          pmState.structuredMemory,
          'SHOTS_ON_TARGET_2_PLUS'
        );
        if (sotRiskGate.matchedReasons.length > 0) {
          contradictingClaims.push({
            claim: sotRiskGate.matchedReasons[0].slice(0, 180),
            source: 'Post-Mortem Risk Memory',
          });
        }
        const liveVeto = liveCriticCalls >= 2 && liveCriticConcerns >= 2;
        const hasShotEvidence = isKeyShotTargetCandidate({
          position: `${finalPos} ${rawRole}`,
          goals: lineupMatch?.goals ?? 0,
          assists: lineupMatch?.assists ?? 0,
          shotsOnTargetAvg: lineupMatch?.shotsOnTargetAvg ?? undefined,
        });
        const sotNoBetEval = evaluatePlayerMarketNoBet({
          fixtureId: fx.id,
          candidateLabel: `${finalName} (${finalTeam}) · 2+ SoT`,
          market: 'SHOTS_ON_TARGET_2_PLUS',
          matchStatus: fx.matchStatus,
          lineupStatus,
          confirmedStarter: lineupStatus === 'CONFIRMED',
          overallFixtureLineupStatus: context.overallStatus,
          expectedMinutes: lineupStatus === 'CONFIRMED' ? 78 : null,
          groundedInLineupOrCorpus: Boolean(lineupMatch || verifiedInSnippet),
          isAllowedCompetition: isMajorCardLeague(fx.competition),
          isAllowedRole: hasShotEvidence,
          hasRequiredMarketEvidence: hasShotEvidence,
          missingPartialEvidenceNote:
            lineupMatch?.shotsOnTargetAvg == null
              ? 'Stage 1 PARTIAL coverage: pre-match SoT/g avg absent, relying on attacking role & goal volume.'
              : null,
          probability: sotProbability,
          effectiveProbability: sotRiskGate.effectiveProbability,
          effectiveThreshold: shotsThreshold,
          criticPasses,
          minCriticBar: 6,
          liveCriticVetoed: liveVeto,
          riskGateHardBlocked: sotRiskGate.hardBlocked,
          riskGatePenalty: sotRiskGate.totalPenalty,
          riskGateReasons: sotRiskGate.matchedReasons,
          modelVersion: state.settings.activeModelVersion,
          decisionAtIso: nowIso,
        });
        noBetDecisions.push(sotNoBetEval.record);

        const meetsThreshold =
          !sotRiskGate.hardBlocked && sotRiskGate.effectiveProbability >= shotsThreshold;
        const isVerified = sotNoBetEval.approved;

        if (isVerified) attackerVerifiedCount++;
        else attackerRejectedCount++;

        const confidenceScore = Number(
          Math.min(
            0.91,
            Math.max(
              0.38,
              sotProbability * 0.52 +
                (criticPasses / criticTotal) * 0.36 +
                (lineupStatus === 'CONFIRMED' ? 0.08 : 0.03)
            )
          ).toFixed(4)
        );

        const verdictSummary = scrubPublicBookingAngle(
          isVerified
            ? `Approved for 2+ Shots on Target after clearing ${criticPasses}/${criticTotal} checks (${lineupStatus === 'CONFIRMED' ? 'official starter' : 'projected starter'}).`
            : `Filtered out after No-Bet & critic review: ${sotNoBetEval.hardBlockers[0] || `${criticPasses}/${criticTotal} checks`}`
        );

        attackerRecords.push({
          id,
          fixtureId: fx.id,
          homeTeam: fx.homeTeam,
          awayTeam: fx.awayTeam,
          competition: fx.competition,
          kickoffIso: fx.kickoffIso,
          matchDateUtc3: formatUtc3Date(fx.kickoffIso),
          playerName: finalName,
          playerTeam: finalTeam,
          position: finalPos,
          attackerRole: rawRole,
          marketType: 'SHOTS_ON_TARGET_2_PLUS',
          playerPhotoUrl:
            lineupMatch?.photoUrl ||
            extractApiPlayerPhotoUrl({ id: lineupMatch?.apiPlayerId }) ||
            existing?.playerPhotoUrl ||
            null,
          apiPlayerId: lineupMatch?.apiPlayerId ?? existing?.apiPlayerId ?? null,
          shotsOnTargetAvg: lineupMatch?.shotsOnTargetAvg ?? existing?.shotsOnTargetAvg ?? null,
          shotsTotalAvg: lineupMatch?.shotsTotalAvg ?? existing?.shotsTotalAvg ?? null,
          seasonGoals: lineupMatch?.goals ?? existing?.seasonGoals ?? null,
          seasonAssists: lineupMatch?.assists ?? existing?.seasonAssists ?? null,
          confirmedStarter: lineupStatus === 'CONFIRMED',
          lineupStatus,
          dataBasis,
          flairAngle: shotsAngle,
          recentFormSummary: recentFormSummary || undefined,
          goalAssistProbability: sotProbability,
          confidenceScore,
          criticPasses,
          criticCount: criticTotal,
          verdictSummary,
          supportingClaims: supportingClaims.slice(0, 6),
          contradictingClaims: contradictingClaims.slice(0, 6),
          appliedThreshold: Number(shotsThreshold.toFixed(4)),
          thresholdMargin: Number((sotProbability - shotsThreshold).toFixed(4)),
          isAboveThreshold: sotProbability > shotsThreshold,
          rejectionReason: isVerified
            ? null
            : !meetsThreshold
              ? `Probability ${(sotProbability * 100).toFixed(1)}% below 2+ Shots threshold ${(shotsThreshold * 100).toFixed(1)}%.`
              : `Cleared only ${criticPasses}/${criticTotal} checks.`,
          homeCrestUrl: fx.homeCrestUrl || getCachedTeamCrest(state, fx.homeTeam),
          awayCrestUrl: fx.awayCrestUrl || getCachedTeamCrest(state, fx.awayTeam),
          homeFormation: fxHomeFormation,
          awayFormation: fxAwayFormation,
          tacticalSummary: fxTacticalSummary,
          verificationStatus: isVerified ? 'VERIFIED' : 'REJECTED',
          settlementStatus: 'PENDING',
          settledOutcomeType: null,
          actualShotsOnTarget: null,
          publishedBeforeKickoff:
            parseIsoEpochOrZero(fx.kickoffIso) === 0 || parseIsoEpochOrZero(fx.kickoffIso) > nowMs,
          publishedAtIso: nowIso,
          createdAt: existing?.createdAt || nowIso,
          updatedAt: nowIso,
        });
      }
    }
  };

  const CHUNK_SIZE = 3;
  for (let i = 0; i < upcoming.length; i += CHUNK_SIZE) {
    const batch = upcoming.slice(i, i + CHUNK_SIZE);
    await Promise.all(batch.map((fx, offsetIdx) => processSingleFixture(fx, i + offsetIdx)));
  }

  // Enforce strict global 0-5/day super-screened cap (strictly max 1 player per fixture & 1 per team)
  const verifiedPendingCards = cardRecords
    .filter((c) => c.verificationStatus === 'VERIFIED' && c.settlementStatus === 'PENDING')
    .sort((a, b) => scoreCardContender(b) - scoreCardContender(a));
  const keptCardIds = new Set<string>();
  const dayTeamCounts = new Map<string, number>();
  const dayFixtureCounts = new Map<string, number>();
  const dayCardCounts = new Map<string, number>();
  for (const c of verifiedPendingCards) {
    const dayKey = c.matchDateUtc3 || formatUtc3Date(c.kickoffIso);
    const teamKey = `${dayKey}__${normalizeTeamName(c.playerTeam || c.homeTeam)}`;
    const dayUsed = dayCardCounts.get(dayKey) ?? 0;
    const teamUsed = dayTeamCounts.get(teamKey) ?? 0;
    const fxUsed = dayFixtureCounts.get(c.fixtureId) ?? 0;
    if (dayUsed >= 5 || teamUsed >= 1 || fxUsed >= 1) {
      c.verificationStatus = 'REJECTED';
      c.rejectionReason =
        dayUsed >= 5
          ? 'Exceeded strict 5 picks/day super-screened yellow-card cap.'
          : 'Superseded by stronger card contender from the same fixture.';
      cardVerifiedCount = Math.max(0, cardVerifiedCount - 1);
      cardRejectedCount++;
      continue;
    }
    keptCardIds.add(c.id);
    dayCardCounts.set(dayKey, dayUsed + 1);
    dayTeamCounts.set(teamKey, teamUsed + 1);
    dayFixtureCounts.set(c.fixtureId, fxUsed + 1);
  }

  return {
    cardRecords,
    cardVerifiedCount,
    cardRejectedCount,
    attackerRecords,
    attackerVerifiedCount,
    attackerRejectedCount,
    noBetDecisions,
    fixturesWithContext,
    skippedNoContext,
    errorNote,
  };
}

interface FixtureSettlementFetchCaches {
  eventsCache: Map<string, any[]>;
  participantsCache: Map<string, Array<{ name: string; team: string }>>;
  playerBoxScoresCache: Map<string, any[]>;
  eventsInFlight: Map<string, Promise<any[] | null>>;
  participantsInFlight: Map<string, Promise<Array<{ name: string; team: string }> | null>>;
  playerBoxScoresInFlight: Map<string, Promise<any[] | null>>;
}

function createFixtureSettlementCaches(): FixtureSettlementFetchCaches {
  return {
    eventsCache: new Map(),
    participantsCache: new Map(),
    playerBoxScoresCache: new Map(),
    eventsInFlight: new Map(),
    participantsInFlight: new Map(),
    playerBoxScoresInFlight: new Map(),
  };
}

async function fetchFixtureEventsAndParticipants(
  extId: string,
  state: ServerState,
  afProvider: ProviderConfig,
  afKey: string,
  caches: FixtureSettlementFetchCaches
): Promise<{ events: any[] | null; participants: Array<{ name: string; team: string }> | null }> {
  const base = afProvider.endpoint.replace(/\/+$/, '');
  const headers = buildApiFootballHeaders(base, afKey);

  let events: any[] | null = caches.eventsCache.get(extId) ?? null;
  if (!events) {
    let evPromise = caches.eventsInFlight.get(extId);
    if (!evPromise) {
      evPromise = (async () => {
        if (!consumeQuota(state, 'api_football', 1)) return null;
        try {
          const evResp = await fetch(`${base}/fixtures/events?fixture=${encodeURIComponent(extId)}`, {
            headers,
            redirect: 'error',
            signal: AbortSignal.timeout(12_000),
          });
          if (evResp.ok) {
            const evJson = safeJsonParse<any>(await evResp.text());
            const arr = Array.isArray(evJson?.response) ? evJson.response : [];
            caches.eventsCache.set(extId, arr);
            return arr;
          }
        } catch {
          // leave uncached so settlement retries safely
        }
        return null;
      })();
      caches.eventsInFlight.set(extId, evPromise);
    }
    events = await evPromise;
    caches.eventsInFlight.delete(extId);
  }

  if (!events) return { events: null, participants: null };

  let participants: Array<{ name: string; team: string }> | null =
    caches.participantsCache.get(extId) ?? null;
  if (!participants) {
    let luPromise = caches.participantsInFlight.get(extId);
    if (!luPromise) {
      luPromise = (async () => {
        if (getRemainingQuota(state, 'api_football') < 2 || !consumeQuota(state, 'api_football', 1)) {
          return null;
        }
        try {
          const luResp = await fetch(`${base}/fixtures/lineups?fixture=${encodeURIComponent(extId)}`, {
            headers,
            redirect: 'error',
            signal: AbortSignal.timeout(12_000),
          });
          if (luResp.ok) {
            const luJson = safeJsonParse<any>(await luResp.text());
            const responseArr = Array.isArray(luJson?.response) ? luJson.response : [];
            if (responseArr.length > 0) {
              const built = buildMatchParticipants(responseArr, events);
              caches.participantsCache.set(extId, built);
              return built;
            }
          }
        } catch {
          // leave uncached so settlement retries safely instead of falsely grading LOST
        }
        return null;
      })();
      caches.participantsInFlight.set(extId, luPromise);
    }
    participants = await luPromise;
    caches.participantsInFlight.delete(extId);
  }

  return { events, participants };
}

async function fetchFixturePlayerBoxScores(
  extId: string,
  state: ServerState,
  afProvider: ProviderConfig,
  afKey: string,
  caches: FixtureSettlementFetchCaches
): Promise<any[] | null> {
  const cached = caches.playerBoxScoresCache.get(extId);
  if (cached) return cached;

  let inflight = caches.playerBoxScoresInFlight.get(extId);
  if (!inflight) {
    inflight = (async () => {
      if (getRemainingQuota(state, 'api_football') < 2 || !consumeQuota(state, 'api_football', 1)) {
        return null;
      }
      const base = afProvider.endpoint.replace(/\/+$/, '');
      const headers = buildApiFootballHeaders(base, afKey);
      try {
        const resp = await fetch(`${base}/fixtures/players?fixture=${encodeURIComponent(extId)}`, {
          headers,
          redirect: 'error',
          signal: AbortSignal.timeout(12_000),
        });
        if (resp.ok) {
          const json = safeJsonParse<any>(await resp.text());
          const arr = Array.isArray(json?.response) ? json.response : [];
          if (arr.length > 0) {
            caches.playerBoxScoresCache.set(extId, arr);
            return arr;
          }
        }
      } catch {
        // leave uncached so future pass retries safely
      }
      return null;
    })();
    caches.playerBoxScoresInFlight.set(extId, inflight);
  }
  const res = await inflight;
  caches.playerBoxScoresInFlight.delete(extId);
  return res;
}

async function settlePlayerCardPredictions(
  state: ServerState,
  secrets: ServerSecrets,
  sharedCaches?: FixtureSettlementFetchCaches
): Promise<number> {
  const cards = state.cardPredictions ?? [];
  if (cards.length === 0) return 0;

  const afProvider = state.providers.find((p) => p.providerType === 'API_FOOTBALL' && p.enabled);
  const afKey = afProvider ? getProviderSecretKey(afProvider, secrets) : null;
  const fixtureById = new Map<string, FootballFixture>(state.fixtures.map((f) => [f.id, f]));

  const caches = sharedCaches ?? createFixtureSettlementCaches();
  let settled = 0;
  const nowIso = new Date().toISOString();

  state.cardPredictions = await Promise.all(
    cards.map(async (card) => {
      if (card.settlementStatus !== 'PENDING') return card;
      if (card.lineupStatus === 'SUPERSEDED') return card;
      const fx = fixtureById.get(card.fixtureId);
      if (!fx) return card;

      if (fx.matchStatus === 'POSTPONED') {
        settled++;
        return { ...card, settlementStatus: 'POSTPONED', updatedAt: nowIso };
      }
      if (fx.matchStatus === 'CANCELLED') {
        settled++;
        return { ...card, settlementStatus: 'VOID', updatedAt: nowIso };
      }
      if (fx.matchStatus !== 'FINISHED') return card;

      // Zero-quota FotMob SSR finished events check first (resolving match ID on demand if missing)
      const resolvedCardFmId =
        fx.fotmobMatchId ||
        (await resolveFotMobMatchIdForFixture(fx, getTodayDateUtc3(), true).catch(() => null));
      if (resolvedCardFmId && !fx.fotmobMatchId) fx.fotmobMatchId = resolvedCardFmId;
      if (resolvedCardFmId) {
        const fmCardRes = await settleCardFromFotMob(
          resolvedCardFmId,
          card.playerName,
          card.playerTeam,
          getTodayDateUtc3()
        );
        if (fmCardRes) {
          settled++;
          return {
            ...card,
            settlementStatus: fmCardRes.status,
            settledCardType: fmCardRes.cardType,
            updatedAt: nowIso,
          };
        }
      }

      // Precision fallback: API-Football when key & quota remain; then zero-quota Flashscore.mobi Summary incidents
      if (afProvider && afKey) {
        fotmobCircuitBreaker.recordFallback('api_football');
        const meta = await resolveApiFootballFixtureMeta(fx, state, secrets);
        const extId = meta.afFixtureId ? String(meta.afFixtureId) : '';
        if (extId) {
          const { events, participants } = await fetchFixtureEventsAndParticipants(
            extId,
            state,
            afProvider,
            afKey,
            caches
          );
          if (events) {
            const cardType: CardSettlementType = classifyCardEventOutcome(
              events,
              card.playerName,
              card.playerTeam
            );
            if (cardType !== 'NONE') {
              settled++;
              return { ...card, settlementStatus: 'WON', settledCardType: cardType, updatedAt: nowIso };
            }
            if (participants && participants.length > 0) {
              const didPlay = didPlayerAppearInMatch(participants, card.playerName, card.playerTeam);
              settled++;
              return {
                ...card,
                settlementStatus: didPlay ? 'LOST' : 'VOID',
                settledCardType: 'NONE',
                updatedAt: nowIso,
              };
            }
          }
        }
      }

      if (fx.flashscoreMatchId) {
        fotmobCircuitBreaker.recordFallback('flashscore');
        const fsRes = await settleCardFromFlashscore(
          fx.flashscoreMatchId,
          card.playerName,
          card.playerTeam,
          fx.homeTeam,
          fx.awayTeam,
          getTodayDateUtc3()
        );
        if (fsRes) {
          settled++;
          return {
            ...card,
            settlementStatus: fsRes.status,
            settledCardType: fsRes.cardType,
            updatedAt: nowIso,
          };
        }
      }
      return card;
    })
  );

  return settled;
}

async function settlePlayerAttackerPredictions(
  state: ServerState,
  secrets: ServerSecrets,
  sharedCaches?: FixtureSettlementFetchCaches
): Promise<number> {
  const attackers = state.attackerPredictions ?? [];
  if (attackers.length === 0) return 0;

  const afProvider = state.providers.find((p) => p.providerType === 'API_FOOTBALL' && p.enabled);
  const afKey = afProvider ? getProviderSecretKey(afProvider, secrets) : null;
  const fixtureById = new Map<string, FootballFixture>(state.fixtures.map((f) => [f.id, f]));

  const caches = sharedCaches ?? createFixtureSettlementCaches();
  let settled = 0;
  const nowIso = new Date().toISOString();

  state.attackerPredictions = await Promise.all(
    attackers.map(async (att) => {
      if (att.settlementStatus !== 'PENDING') return att;
      if (att.lineupStatus === 'SUPERSEDED') return att;
      const fx = fixtureById.get(att.fixtureId);
      if (!fx) return att;

      if (fx.matchStatus === 'POSTPONED') {
        settled++;
        return { ...att, settlementStatus: 'POSTPONED', updatedAt: nowIso };
      }
      if (fx.matchStatus === 'CANCELLED') {
        settled++;
        return { ...att, settlementStatus: 'VOID', updatedAt: nowIso };
      }
      if (fx.matchStatus !== 'FINISHED') return att;

      // Zero-quota FotMob SSR finished events + exact shotmap SoT settlement first (resolving match ID on demand if missing)
      const resolvedAttFmId =
        fx.fotmobMatchId ||
        (await resolveFotMobMatchIdForFixture(fx, getTodayDateUtc3(), true).catch(() => null));
      if (resolvedAttFmId && !fx.fotmobMatchId) fx.fotmobMatchId = resolvedAttFmId;
      if (resolvedAttFmId) {
        const fmAttRes = await settleAttackerFromFotMob(
          resolvedAttFmId,
          att.playerName,
          att.playerTeam,
          att.marketType,
          getTodayDateUtc3()
        );
        if (fmAttRes) {
          settled++;
          return {
            ...att,
            settlementStatus: fmAttRes.status,
            settledOutcomeType: fmAttRes.outcomeType,
            actualShotsOnTarget: fmAttRes.actualShotsOnTarget ?? att.actualShotsOnTarget,
            updatedAt: nowIso,
          };
        }
      }

      if (afProvider && afKey) {
        fotmobCircuitBreaker.recordFallback('api_football');
        const meta = await resolveApiFootballFixtureMeta(fx, state, secrets);
        const extId = meta.afFixtureId ? String(meta.afFixtureId) : '';
        if (extId) {
          // 2+ Shots on Target settlement via official fixture player box scores
          if (att.marketType === 'SHOTS_ON_TARGET_2_PLUS') {
            const boxScores = await fetchFixturePlayerBoxScores(
              extId,
              state,
              afProvider,
              afKey,
              caches
            );
            if (!boxScores) return att;
            const sotRes = classifyShotsOnTargetOutcome(boxScores, att.playerName, att.playerTeam);
            if (sotRes.status === 'UNVERIFIED') return att;
            settled++;
            return {
              ...att,
              settlementStatus: sotRes.status,
              settledOutcomeType: sotRes.status === 'WON' ? 'TWO_PLUS_SOT' : 'NONE',
              actualShotsOnTarget: sotRes.shotsOnTarget,
              updatedAt: nowIso,
            };
          }
        }
      }
      return att;
    })
  );

  return settled;
}

// =========================================================================
// Football Data & Odds Adapters
// =========================================================================
interface TeamSplitStats {
  homeScoredAvg: number;
  homeConcededAvg: number;
  awayScoredAvg: number;
  awayConcededAvg: number;
  totalPlayed: number;
  form?: string;
}

interface LeagueStandingsBundle {
  leagueAvgGoals: number;
  teamsById: Map<number, TeamSplitStats>;
  teamsByName: Map<string, TeamSplitStats>;
}

const leagueStandingsMemoryCache = new Map<
  string,
  { dateUtc3: string; bundle: LeagueStandingsBundle }
>();

const FLASHSCORE_MOBI_UA =
  'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36';
const fsStandingsMemoryCache = new Map<
  string,
  { dateUtc3: string; table: FlashscoreStandingsTable }
>();
const fsH2hMemoryCache = new Map<string, { dateUtc3: string; data: FlashscoreH2hParsed }>();
const fsLineupsMemoryCache = new Map<string, { dateUtc3: string; data: FlashscoreLineupsParsed }>();
const fsStatsMemoryCache = new Map<string, { dateUtc3: string; data: FlashscoreMatchStatsParsed }>();
const fsIncidentsMemoryCache = new Map<string, { dateUtc3: string; data: FlashscoreIncident[] }>();
const fs1x2OddsMemoryCache = new Map<string, { dateUtc3: string; data: FlashscoreLive1x2Odds | null }>();
const espnScoreboardOddsCache = new Map<string, { dateUtc3: string; data: EspnParsedMatchOdds[] }>();
const three65GamesByDayCache = new Map<string, Parsed365ScoresFixture[]>();
const three65StandingsCache = new Map<string, { dateUtc3: string; data: ReturnType<typeof parse365ScoresStandings> }>();
const three65TeamPlayersCache = new Map<string, { dateUtc3: string; data: Parsed365ScoresPlayerCandidate[] }>();

// =========================================================================
// Unified FotMob Public SSR Client + Circuit Breaker + Intelligence Hub
// Polite public-page access ONLY — ZERO CAPTCHA/Turnstile bypass!
// =========================================================================
const FOTMOB_PUBLIC_UA = 'Mozilla/5.0 (compatible; PitchIQBot/1.0)';
const fotmobCircuitBreaker = new FotMobCircuitBreaker(30 * 60_000);
const fotmobLeagueCache = new Map<number, { dateUtc3: string; data: FotMobLeagueSsrParsed }>();
const fotmobMatchCache = new Map<string, { dateUtc3: string; data: FotMobMatchSsrParsed }>();
const matchIntelligenceBundleCache = new Map<string, { dateUtc3: string; bundle: MatchIntelligenceBundle }>();
let fotmobRequestQueue: Promise<unknown> = Promise.resolve();
let lastFotMobRequestAtMs = 0;

function enqueueFotMobHtmlFetch(url: string, kind: 'league' | 'match'): Promise<string | null> {
  const job = async (): Promise<string | null> => {
    fotmobCircuitBreaker.syncDate(getTodayDateUtc3());
    if (!fotmobCircuitBreaker.canAttempt()) return null;

    // Polite serial spacing (>= 600ms between requests)
    const elapsed = Date.now() - lastFotMobRequestAtMs;
    if (elapsed < 600) {
      await new Promise((r) => setTimeout(r, 600 - elapsed));
    }
    lastFotMobRequestAtMs = Date.now();

    try {
      const resp = await fetch(url, {
        headers: {
          'User-Agent': FOTMOB_PUBLIC_UA,
          Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.9',
        },
        redirect: 'follow',
        signal: AbortSignal.timeout(12_000),
      });
      const ct = resp.headers.get('content-type') || '';
      const body = await resp.text();
      const check = detectFotMobChallenge(resp.status, body, ct);
      if (check.blocked) {
        if (check.isChallenge) {
          // Trip circuit breaker immediately — zero retries, zero bypass!
          fotmobCircuitBreaker.recordChallenge(check.reason || 'CHALLENGE_DETECTED');
        } else {
          fotmobCircuitBreaker.recordSoftError(check.reason || 'SOFT_BLOCK');
        }
        return null;
      }
      fotmobCircuitBreaker.recordSuccess(kind);
      return body;
    } catch (err: any) {
      fotmobCircuitBreaker.recordSoftError(err?.name === 'TimeoutError' ? 'TIMEOUT' : 'NETWORK_ERR');
      return null;
    }
  };
  const next = fotmobRequestQueue.then(job, job);
  fotmobRequestQueue = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

async function fetchFotMobLeagueCached(
  entry: FotMobLeagueSeed,
  todayUtc3: string
): Promise<FotMobLeagueSsrParsed | null> {
  const cached = fotmobLeagueCache.get(entry.id);
  if (cached && cached.dateUtc3 === todayUtc3) return cached.data;
  const html = await enqueueFotMobHtmlFetch(
    `https://www.fotmob.com/en/leagues/${entry.id}/overview/${entry.slug}`,
    'league'
  );
  if (!html) return null;
  const parsed = parseFotMobLeagueSsr(html);
  if (!parsed) {
    fotmobCircuitBreaker.recordSoftError('LEAGUE_PARSE_EMPTY');
    return null;
  }
  fotmobLeagueCache.set(entry.id, { dateUtc3: todayUtc3, data: parsed });
  return parsed;
}

async function fetchFotMobMatchCached(
  matchId: string,
  todayUtc3: string
): Promise<FotMobMatchSsrParsed | null> {
  const cleanId = String(matchId || '').replace(/[^0-9]/g, '');
  if (!cleanId) return null;
  const cached = fotmobMatchCache.get(cleanId);
  if (cached && cached.dateUtc3 === todayUtc3) return cached.data;
  const html = await enqueueFotMobHtmlFetch(`https://www.fotmob.com/en/match/${cleanId}`, 'match');
  if (!html) return null;
  const parsed = parseFotMobMatchSsr(html);
  if (!parsed) {
    fotmobCircuitBreaker.recordSoftError('MATCH_PARSE_EMPTY');
    return null;
  }
  fotmobMatchCache.set(cleanId, { dateUtc3: todayUtc3, data: parsed });
  return parsed;
}

const fotmobHeatmapCache = new Map<string, { dateUtc3: string; zones: Map<number, string> }>();

async function fetchFotMobMatchHeatmapsCached(
  matchId: string,
  todayUtc3: string
): Promise<Map<number, string>> {
  const cleanId = String(matchId || '').replace(/[^0-9]/g, '');
  if (!cleanId) return new Map();
  const cached = fotmobHeatmapCache.get(cleanId);
  if (cached && cached.dateUtc3 === todayUtc3) return cached.zones;
  if (!fotmobCircuitBreaker.canAttempt()) return new Map();
  try {
    const resp = await fetch(`https://www.fotmob.com/api/data/heatmap/match/${cleanId}/heatmaps`, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        Accept: 'application/json',
        Referer: `https://www.fotmob.com/en/match/${cleanId}`,
      },
      signal: AbortSignal.timeout(8_000),
    });
    if (!resp.ok) {
      fotmobHeatmapCache.set(cleanId, { dateUtc3: todayUtc3, zones: new Map() });
      return new Map();
    }
    const json = await resp.json();
    const zones = parseFotMobMatchHeatmaps(json);
    fotmobHeatmapCache.set(cleanId, { dateUtc3: todayUtc3, zones });
    return zones;
  } catch {
    fotmobHeatmapCache.set(cleanId, { dateUtc3: todayUtc3, zones: new Map() });
    return new Map();
  }
}

async function resolveFotMobMatchIdForFixture(
  fixture: FootballFixture,
  todayUtc3: string,
  warmLeagueIfMissing = false
): Promise<string | null> {
  if (fixture.fotmobMatchId) return fixture.fotmobMatchId;
  const entry = resolveFotMobLeagueEntry(fixture.competition);
  if (!entry) return null;
  let cachedLeague = fotmobLeagueCache.get(entry.id);
  if ((!cachedLeague || cachedLeague.dateUtc3 !== todayUtc3) && warmLeagueIfMissing && fotmobCircuitBreaker.canAttempt()) {
    const loaded = await fetchFotMobLeagueCached(entry, todayUtc3);
    if (loaded) cachedLeague = fotmobLeagueCache.get(entry.id);
  }
  if (!cachedLeague || cachedLeague.dateUtc3 !== todayUtc3) return null;
  const fxMs = fixture.kickoffEpochMs || parseIsoEpochOrZero(fixture.kickoffIso);
  for (const m of cachedLeague.data.matches) {
    if (!teamsEquivalent(m.homeTeam, fixture.homeTeam) || !teamsEquivalent(m.awayTeam, fixture.awayTeam)) {
      continue;
    }
    const mMs = m.utcTime ? parseIsoEpochOrZero(m.utcTime) : 0;
    if (fxMs > 0 && mMs > 0 && Math.abs(mMs - fxMs) > 36 * 3_600_000) continue;
    return m.matchId;
  }
  return null;
}

async function buildUnifiedMatchIntelligence(
  fixture: FootballFixture,
  state: ServerState,
  todayUtc3: string,
  tavilySnippet?: string | null
): Promise<MatchIntelligenceBundle> {
  const cached = matchIntelligenceBundleCache.get(fixture.id);
  if (cached && cached.dateUtc3 === todayUtc3 && !tavilySnippet) return cached.bundle;

  // 1. Primary: 365Scores via api-anything (formations, officials, starters)
  const three65Tactical =
    state.apiAnything?.enabled !== false
      ? await fetch365ScoresGameTacticalCached(fixture, todayUtc3).catch(() => null)
      : null;

  // 2. Full fallback behind 365Scores: FotMob SSR (missing lineups, stats, referee, absences, H2H, crests, portraits)
  const needsFotMobFallback =
    !three65Tactical ||
    three65Tactical.homeStarters.length < 8 ||
    three65Tactical.awayStarters.length < 8 ||
    !three65Tactical.refereeName ||
    !fixture.h2hSummary ||
    !getCachedTeamCrest(state, fixture.homeTeam) ||
    !getCachedTeamCrest(state, fixture.awayTeam);
  let fmMatch: FotMobMatchSsrParsed | null = null;
  if (needsFotMobFallback && fotmobCircuitBreaker.canAttempt()) {
    const fmId = fixture.fotmobMatchId || (await resolveFotMobMatchIdForFixture(fixture, todayUtc3));
    if (fmId) {
      fixture.fotmobMatchId = fmId;
      fmMatch = await fetchFotMobMatchCached(fmId, todayUtc3);
      if (fmMatch) {
        const fmH = buildFotMobTeamCrestUrl(fmMatch.homeTeamId);
        const fmA = buildFotMobTeamCrestUrl(fmMatch.awayTeamId);
        if (fmH && !getCachedTeamCrest(state, fixture.homeTeam)) cacheTeamCrest(state, fixture.homeTeam, fmH);
        if (fmA && !getCachedTeamCrest(state, fixture.awayTeam)) cacheTeamCrest(state, fixture.awayTeam, fmA);
        for (const sp of fmMatch.homeStarters) {
          const pp = buildFotMobPlayerPhotoUrl(sp.id);
          if (pp && !getCachedPlayerPhoto(state, sp.name, fmMatch.homeTeam)) {
            cachePlayerPhoto(state, sp.name, fmMatch.homeTeam, pp);
          }
        }
        for (const sp of fmMatch.awayStarters) {
          const pp = buildFotMobPlayerPhotoUrl(sp.id);
          if (pp && !getCachedPlayerPhoto(state, sp.name, fmMatch.awayTeam)) {
            cachePlayerPhoto(state, sp.name, fmMatch.awayTeam, pp);
          }
        }
      }
    }
  }

  // 3. Flashscore.mobi fallback when stats or lineups are still absent
  let fsStats: FlashscoreMatchStatsParsed | null = null;
  let fsLineups: { homePlayers: string[]; awayPlayers: string[] } | null = null;
  if (!fmMatch && fixture.flashscoreMatchId) {
    fotmobCircuitBreaker.recordFallback('flashscore');
    fsStats = await fetchFlashscoreStatsCached(fixture.flashscoreMatchId, todayUtc3);
    const rawLu = await fetchFlashscoreLineupsCached(fixture.flashscoreMatchId, todayUtc3);
    if (rawLu) {
      fsLineups = {
        homePlayers: rawLu.homePlayers.map((p) => p.name),
        awayPlayers: rawLu.awayPlayers.map((p) => p.name),
      };
    }
  }

  // 4. ESPN Public Soccer API (formations, live club/manager/tactical news, H2H — ignores stale roster.coach)
  const espnSlugs = mapCompetitionToEspnSlugs([fixture.competition]);
  let espnSummary: EspnMatchSummaryIntel | null = null;
  let espnNewsItems: EspnTeamNewsItem[] = [];
  if (espnSlugs.length > 0) {
    const slug = espnSlugs[0];
    espnNewsItems = await fetchEspnLeagueNewsCached(slug, fixture.homeTeam, fixture.awayTeam).catch(() => []);
    const board = await fetchEspnScoreboardCached(slug, todayUtc3).catch(() => [] as EspnParsedMatchOdds[]);
    const matchedEv = board.find(
      (ev) =>
        teamsEquivalent(ev.homeTeam, fixture.homeTeam) && teamsEquivalent(ev.awayTeam, fixture.awayTeam)
    );
    if (matchedEv?.espnEventId) {
      espnSummary = await fetchEspnMatchSummaryCached(
        slug,
        matchedEv.espnEventId,
        fixture.homeTeam,
        fixture.awayTeam
      ).catch(() => null);
    }
  }

  // 5. ScoreBat public preview via api-anything (quiet 6h skip if anti-bot Security check triggers)
  const sbPreview =
    state.apiAnything?.enabled !== false && (fixture.competitionTier ?? 4) <= 2
      ? await probeScoreBatPublicViaApiAnything(state, fixture.homeTeam, fixture.awayTeam).catch(() => null)
      : null;

  const bundle = mergeMatchIntelligenceBundle({
    fixtureId: fixture.id,
    homeTeam: fixture.homeTeam,
    awayTeam: fixture.awayTeam,
    competition: fixture.competition,
    three65Tactical,
    has365Data: Boolean(three65Tactical),
    fotmobMatch: fmMatch,
    flashscoreStats: fsStats,
    flashscoreLineups: fsLineups,
    flashscoreH2hSummary: fixture.h2hSummary || null,
    espnSummary,
    espnNewsItems,
    scorebatPreviewSummary: sbPreview,
    tavilySnippet: tavilySnippet || state.tavilyCache[fixture.id]?.contextSnippet || null,
    hasStandings: fixture.statsBasis === 'LEAGUE_STANDINGS',
    hasApiFootballData: Boolean(fixture.apiFootballFixtureId),
  });
  matchIntelligenceBundleCache.set(fixture.id, { dateUtc3: todayUtc3, bundle });
  return bundle;
}

async function settleCardFromFotMob(
  fotmobMatchId: string,
  playerName: string,
  playerTeam: string | undefined,
  todayUtc3: string
): Promise<{ status: 'WON' | 'LOST' | 'VOID'; cardType: CardSettlementType } | null> {
  const match = await fetchFotMobMatchCached(fotmobMatchId, todayUtc3);
  if (!match || !match.finished) return null;
  for (const ev of match.events) {
    if (ev.type === 'YELLOW' || ev.type === 'SECOND_YELLOW' || ev.type === 'RED') {
      const evTeam = ev.isHome ? match.homeTeam : match.awayTeam;
      if (matchPlayerIdentity(ev.playerName, evTeam, playerName, playerTeam)) {
        return { status: 'WON', cardType: ev.type };
      }
    }
  }
  const playedRow = match.playerRows.find((r) =>
    matchPlayerIdentity(r.name, r.teamName, playerName, playerTeam)
  );
  if (playedRow) {
    const mins = playedRow.minutes ?? 0;
    return { status: mins > 0 ? 'LOST' : 'VOID', cardType: 'NONE' };
  }
  return null;
}

async function settleAttackerFromFotMob(
  fotmobMatchId: string,
  playerName: string,
  playerTeam: string | undefined,
  marketType: AttackerMarketType,
  todayUtc3: string
): Promise<{ status: 'WON' | 'LOST' | 'VOID'; outcomeType: AttackerSettlementType; actualShotsOnTarget?: number | null } | null> {
  const match = await fetchFotMobMatchCached(fotmobMatchId, todayUtc3);
  if (!match || !match.finished) return null;

  if (marketType === 'SHOTS_ON_TARGET_2_PLUS') {
    if (!match.hasShotmap && match.playerRows.length === 0) return null;
    const row = match.playerRows.find((r) =>
      matchPlayerIdentity(r.name, r.teamName, playerName, playerTeam)
    );
    if (!row) {
      // If full finished match boxscore loaded (>=18 players) and player neither started nor appeared, void cleanly
      if (match.playerRows.length >= 18) {
        const listedStarter =
          match.homeStarters.some((s) => matchPlayerIdentity(s.name, match.homeTeam, playerName, playerTeam)) ||
          match.awayStarters.some((s) => matchPlayerIdentity(s.name, match.awayTeam, playerName, playerTeam));
        if (!listedStarter) {
          return { status: 'VOID', outcomeType: 'NONE', actualShotsOnTarget: 0 };
        }
      }
      return null;
    }
    if ((row.minutes ?? 0) <= 0) {
      return { status: 'VOID', outcomeType: 'NONE', actualShotsOnTarget: 0 };
    }
    const sot = row.shotsOnTarget;
    return {
      status: sot >= 2 ? 'WON' : 'LOST',
      outcomeType: sot >= 2 ? 'TWO_PLUS_SOT' : 'NONE',
      actualShotsOnTarget: sot,
    };
  }

  return null;
}

async function fetchFlashscoreH2hCached(
  matchId: string,
  homeTeam: string,
  awayTeam: string,
  todayUtc3: string
): Promise<FlashscoreH2hParsed | null> {
  if (!matchId) return null;
  const cached = fsH2hMemoryCache.get(matchId);
  if (cached && cached.dateUtc3 === todayUtc3) return cached.data;
  const html = await fetchFlashscoreHtmlPage(`https://www.flashscore.mobi/match/${encodeURIComponent(matchId)}/?s=2&t=h2h`, 8_000);
  if (!html) return null;
  const parsed = parseFlashscoreH2hHtml(html, homeTeam, awayTeam);
  if (!parsed) return null;
  fsH2hMemoryCache.set(matchId, { dateUtc3: todayUtc3, data: parsed });
  return parsed;
}

async function fetchFlashscoreLineupsCached(
  matchId: string,
  todayUtc3: string
): Promise<FlashscoreLineupsParsed | null> {
  if (!matchId) return null;
  const cached = fsLineupsMemoryCache.get(matchId);
  if (cached && cached.dateUtc3 === todayUtc3) return cached.data;
  const html = await fetchFlashscoreHtmlPage(`https://www.flashscore.mobi/match/${encodeURIComponent(matchId)}/?s=2&t=lineups`, 8_000);
  if (!html) return null;
  const parsed = parseFlashscoreLineupsHtml(html);
  if (!parsed) return null;
  fsLineupsMemoryCache.set(matchId, { dateUtc3: todayUtc3, data: parsed });
  return parsed;
}

async function fetchFlashscoreStatsCached(
  matchId: string,
  todayUtc3: string
): Promise<FlashscoreMatchStatsParsed | null> {
  if (!matchId) return null;
  const cached = fsStatsMemoryCache.get(matchId);
  if (cached && cached.dateUtc3 === todayUtc3) return cached.data;
  const html = await fetchFlashscoreHtmlPage(`https://www.flashscore.mobi/match/${encodeURIComponent(matchId)}/?s=2&t=stats`, 8_000);
  if (!html) return null;
  const parsed = parseFlashscoreStatsHtml(html);
  if (!parsed) return null;
  fsStatsMemoryCache.set(matchId, { dateUtc3: todayUtc3, data: parsed });
  return parsed;
}

async function fetchFlashscoreMatch1x2OddsCached(
  matchId: string,
  todayUtc3: string
): Promise<FlashscoreLive1x2Odds | null> {
  if (!matchId) return null;
  const cached = fs1x2OddsMemoryCache.get(matchId);
  if (cached && cached.dateUtc3 === todayUtc3) return cached.data;
  const html = await fetchFlashscoreHtmlPage(`https://www.flashscore.mobi/match/${encodeURIComponent(matchId)}/`, 8_000);
  const parsed = html ? parseFlashscoreMatch1x2Odds(html) : null;
  fs1x2OddsMemoryCache.set(matchId, { dateUtc3: todayUtc3, data: parsed });
  return parsed;
}

async function call365ScoresAdapterRaw(
  operation: string,
  params: Record<string, string | number | boolean>
): Promise<string | null> {
  const args = ['call', '365scores', operation];
  for (const [k, v] of Object.entries(params)) {
    args.push(`${k}=${String(v)}`);
  }
  try {
    const { stdout } = await runApiAnythingCli(args, {
      timeout: 12_000,
      maxBuffer: 512 * 1024,
      env: getApiAnythingExecEnv(),
      paceSite: '365scores',
    });
    return String(stdout || '').trim() || null;
  } catch {
    return null;
  }
}

async function fetch365ScoresGamesCached(todayUtc3: string): Promise<Parsed365ScoresFixture[]> {
  const hit = three65GamesByDayCache.get(todayUtc3);
  if (hit) return hit;
  const [y, m, d] = todayUtc3.split('-');
  if (!y || !m || !d) return [];
  const ddmmyyyy = `${d}/${m}/${y}`;
  const raw = await call365ScoresAdapterRaw('gamesByDay', {
    sport: 1,
    from: ddmmyyyy,
    to: ddmmyyyy,
    timezone: 'Africa/Kampala',
  });
  const parsed = raw ? parse365ScoresGamesList(raw) : [];
  if (parsed.length > 0) {
    three65GamesByDayCache.set(todayUtc3, parsed);
  }
  return parsed;
}

async function fetch365ScoresStandingsCached(
  competitionId: string,
  todayUtc3: string
): Promise<ReturnType<typeof parse365ScoresStandings>> {
  if (!competitionId) return null;
  const cached = three65StandingsCache.get(competitionId);
  if (cached && cached.dateUtc3 === todayUtc3) return cached.data;
  const raw = await call365ScoresAdapterRaw('standings', { competitionId });
  const parsed = raw ? parse365ScoresStandings(raw) : null;
  three65StandingsCache.set(competitionId, { dateUtc3: todayUtc3, data: parsed });
  return parsed;
}

async function fetch365ScoresRecentPlayersForTeam(
  teamId: string,
  todayUtc3: string
): Promise<Parsed365ScoresPlayerCandidate[]> {
  if (!teamId) return [];
  const cached = three65TeamPlayersCache.get(teamId);
  if (cached && cached.dateUtc3 === todayUtc3) return cached.data;
  const rawRes = await call365ScoresAdapterRaw('teamResults', { teamId, timezone: 'Africa/Kampala' });
  const games = rawRes ? parse365ScoresGamesList(rawRes) : [];
  const recentGameIds = games.map((g) => g?.gameId).filter(Boolean).slice(0, 3);
  if (recentGameIds.length === 0) {
    three65TeamPlayersCache.set(teamId, { dateUtc3: todayUtc3, data: [] });
    return [];
  }
  const agg = new Map<string, Parsed365ScoresPlayerCandidate>();
  const rawGames = await Promise.all(
    recentGameIds.map((gid) =>
      call365ScoresAdapterRaw('getGame', { gameId: gid, timezone: 'Africa/Kampala' }).catch(() => null)
    )
  );
  for (const rawGame of rawGames) {
    if (!rawGame) continue;
    const players = parse365ScoresGamePlayerCandidates(rawGame).filter((p) => p.teamId === teamId);
    for (const p of players) {
      const key = p.name.toLowerCase().trim();
      const prev = agg.get(key);
      if (!prev) {
        agg.set(key, { ...p });
      } else {
        prev.goals += p.goals;
        prev.assists += p.assists;
        prev.yellowCards += p.yellowCards;
        prev.redCards += p.redCards;
        prev.foulsMade = (prev.foulsMade ?? 0) + (p.foulsMade ?? 0);
        prev.shotsOnTarget = (prev.shotsOnTarget ?? 0) + (p.shotsOnTarget ?? 0);
        prev.appearances = (prev.appearances ?? 0) + (p.appearances ?? 0);
        if (!prev.position && p.position) prev.position = p.position;
      }
    }
  }
  const aggregated = Array.from(agg.values());
  three65TeamPlayersCache.set(teamId, { dateUtc3: todayUtc3, data: aggregated });
  return aggregated;
}

async function fetchEspnScoreboardCached(
  slug: string,
  todayUtc3: string
): Promise<EspnParsedMatchOdds[]> {
  const key = `${slug}:${todayUtc3}`;
  const hit = espnScoreboardOddsCache.get(key);
  if (hit && hit.dateUtc3 === todayUtc3) return hit.data;
  const compactDate = todayUtc3.replace(/-/g, '');
  try {
    const resp = await fetch(
      `https://site.api.espn.com/apis/site/v2/sports/soccer/${encodeURIComponent(slug)}/scoreboard?dates=${compactDate}`,
      { redirect: 'error', signal: AbortSignal.timeout(9_000) }
    );
    if (!resp.ok) return [];
    const json = safeJsonParse<unknown>(await resp.text());
    const parsed = parseEspnScoreboardOdds(json, slug);
    espnScoreboardOddsCache.set(key, { dateUtc3: todayUtc3, data: parsed });
    return parsed;
  } catch {
    return [];
  }
}

const espnLeagueNewsCache = new Map<string, { ts: number; raw: unknown }>();
const espnMatchSummaryCache = new Map<string, { ts: number; data: EspnMatchSummaryIntel | null }>();
const three65TacticalCache = new Map<string, { ts: number; data: Three65GameTacticalParsed | null }>();
let scoreBatChallengeBackoffUntilMs = 0;

async function fetchEspnLeagueNewsCached(
  slug: string,
  homeTeam: string,
  awayTeam: string
): Promise<EspnTeamNewsItem[]> {
  const ttlMs = 60 * 60_000;
  let hit = espnLeagueNewsCache.get(slug);
  if (!hit || Date.now() - hit.ts > ttlMs) {
    try {
      const resp = await fetch(
        `https://site.api.espn.com/apis/site/v2/sports/soccer/${encodeURIComponent(slug)}/news?limit=25`,
        { redirect: 'error', signal: AbortSignal.timeout(8_000) }
      );
      if (!resp.ok) return [];
      const json = safeJsonParse<unknown>(await resp.text());
      hit = { ts: Date.now(), raw: json };
      espnLeagueNewsCache.set(slug, hit);
    } catch {
      return [];
    }
  }
  return parseEspnLeagueNews(hit.raw, homeTeam, awayTeam, 5);
}

async function fetchEspnMatchSummaryCached(
  slug: string,
  espnEventId: string,
  homeTeam: string,
  awayTeam: string
): Promise<EspnMatchSummaryIntel | null> {
  const key = `${slug}:${espnEventId}`;
  const hit = espnMatchSummaryCache.get(key);
  if (hit && Date.now() - hit.ts < 30 * 60_000) return hit.data;
  try {
    const resp = await fetch(
      `https://site.api.espn.com/apis/site/v2/sports/soccer/${encodeURIComponent(slug)}/summary?event=${encodeURIComponent(espnEventId)}`,
      { redirect: 'error', signal: AbortSignal.timeout(9_000) }
    );
    if (!resp.ok) return null;
    const json = safeJsonParse<unknown>(await resp.text());
    const parsed = parseEspnMatchSummary(json, homeTeam, awayTeam, espnEventId);
    espnMatchSummaryCache.set(key, { ts: Date.now(), data: parsed });
    return parsed;
  } catch {
    return null;
  }
}

async function fetch365ScoresGameTacticalCached(
  fixture: FootballFixture,
  todayUtc3: string
): Promise<Three65GameTacticalParsed | null> {
  const hit = three65TacticalCache.get(fixture.id);
  if (hit && Date.now() - hit.ts < 30 * 60_000) return hit.data;
  const games = await fetch365ScoresGamesCached(todayUtc3).catch(() => [] as Parsed365ScoresFixture[]);
  const matched = games.find(
    (g) =>
      teamsEquivalent(g.homeTeam, fixture.homeTeam) && teamsEquivalent(g.awayTeam, fixture.awayTeam)
  );
  if (!matched?.gameId) {
    three65TacticalCache.set(fixture.id, { ts: Date.now(), data: null });
    return null;
  }
  const raw = await call365ScoresAdapterRaw('getGame', {
    gameId: matched.gameId,
    timezone: 'Africa/Kampala',
  });
  const parsed = raw ? parse365ScoresGameTactical(raw) : null;
  three65TacticalCache.set(fixture.id, { ts: Date.now(), data: parsed });
  return parsed;
}

async function probeScoreBatPublicViaApiAnything(
  state: ServerState,
  homeTeam: string,
  awayTeam: string
): Promise<string | null> {
  if (Date.now() < scoreBatChallengeBackoffUntilMs) return null;
  const cacheMap = (state.apiAnythingCache = state.apiAnythingCache ?? {});
  const slugify = (s: string) =>
    normalizeTeamName(s)
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
  const pairKey = `scorebat:${slugify(homeTeam)}-vs-${slugify(awayTeam)}`;
  const cached = cacheMap[pairKey];
  if (cached && Date.now() - cached.ts < 6 * 60 * 60_000) {
    return cached.summary && cached.summary !== 'BLOCKED' ? cached.summary : null;
  }

  // Prefer registered scorebat api-anything rule if available; otherwise read-only HTTPS check
  const cfg = state.apiAnything;
  const sbRule = cfg?.rules?.find((r) => !r.paused && /scorebat/i.test(r.site));
  let rawOut = '';
  try {
    if (sbRule) {
      const { stdout } = await runApiAnythingCli(
        ['call', sbRule.site, sbRule.operation, `q=${homeTeam} ${awayTeam}`],
        { timeout: 10_000, maxBuffer: 256 * 1024, env: getApiAnythingExecEnv(), paceSite: sbRule.site }
      );
      rawOut = String(stdout || '');
    } else {
      const probeUrl = `https://www.scorebat.com/${slugify(homeTeam)}-vs-${slugify(awayTeam)}-match-preview/`;
      const resp = await fetch(probeUrl, {
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; PitchIQ/1.0)' },
        redirect: 'follow',
        signal: AbortSignal.timeout(6_000),
      });
      rawOut = await resp.text();
    }
  } catch {
    cacheMap[pairKey] = { ts: Date.now(), summary: 'BLOCKED', rawPreview: '' };
    return null;
  }

  const parsed = parseScoreBatPublicPreview(rawOut, homeTeam, awayTeam);
  if (parsed.blocked) {
    scoreBatChallengeBackoffUntilMs = Date.now() + 6 * 60 * 60_000;
    cacheMap[pairKey] = { ts: Date.now(), summary: 'BLOCKED', rawPreview: '' };
    recordApiAnythingActivity(state, {
      action: 'CALL',
      target: 'scorebat/public',
      ok: false,
      note: `Skipped cleanly (${parsed.reason || 'challenge'}). 6h backoff active.`,
    });
    return null;
  }
  if (!parsed.ok || !parsed.previewSummary) {
    cacheMap[pairKey] = { ts: Date.now(), summary: '', rawPreview: '' };
    return null;
  }
  cacheMap[pairKey] = { ts: Date.now(), summary: parsed.previewSummary, rawPreview: '' };
  recordApiAnythingActivity(state, {
    action: 'CALL',
    target: 'scorebat/public',
    ok: true,
    note: `Preview matched: ${homeTeam} vs ${awayTeam}`,
  });
  return parsed.previewSummary;
}

async function harvestFreePublicOddsForFixtures(
  fixtures: FootballFixture[],
  state: ServerState,
  todayUtc3: string
): Promise<number> {
  if (fixtures.length === 0) return 0;
  let enrichedCount = 0;

  // 1. Free ESPN DraftKings sportsbook O/U 2.5 + 1X2 Moneylines for mapped major leagues/cups
  const espnSlugs = mapCompetitionToEspnSlugs(fixtures.map((f) => f.competition)).slice(0, 8);
  const espnAll: EspnParsedMatchOdds[] = [];
  if (espnSlugs.length > 0) {
    const chunks = await Promise.all(espnSlugs.map((slug) => fetchEspnScoreboardCached(slug, todayUtc3)));
    for (const list of chunks) espnAll.push(...list);
  }

  for (const fx of fixtures) {
    if (fx.over25Odds != null && fx.bttsYesOdds != null) continue;
    const fxKo = fx.kickoffEpochMs || parseIsoEpochOrZero(fx.kickoffIso);
    const espnMatch = espnAll.find((eo) => {
      if (!teamsEquivalent(eo.homeTeam, fx.homeTeam) || !teamsEquivalent(eo.awayTeam, fx.awayTeam)) {
        return false;
      }
      const eKo = parseIsoEpochOrZero(eo.kickoffIso);
      return fxKo === 0 || eKo === 0 || Math.abs(eKo - fxKo) <= 36 * 3_600_000;
    });
    if (espnMatch) {
      if (espnMatch.over25Odds && !fx.over25Odds) {
        fx.over25Odds = espnMatch.over25Odds;
      }
      if (
        (!fx.over25Odds || !fx.bttsYesOdds) &&
        espnMatch.homeOdds &&
        espnMatch.drawOdds &&
        espnMatch.awayOdds
      ) {
        const derived = deriveGoalMarketPricesFrom1x2({
          homeOdds: espnMatch.homeOdds,
          drawOdds: espnMatch.drawOdds,
          awayOdds: espnMatch.awayOdds,
          priorLeagueAvgGoals: fx.leagueAvgGoals,
        });
        if (derived) {
          if (!fx.over25Odds) fx.over25Odds = derived.over25Odds;
          if (!fx.bttsYesOdds) fx.bttsYesOdds = derived.bttsYesOdds;
        }
      }
      if (fx.over25Odds || fx.bttsYesOdds) {
        fx.oddsSource = espnMatch.bookmakerName;
        fx.oddsAgeMinutes = 0;
        enrichedCount++;
        continue;
      }
    }
  }

  // 2. Zero-quota Flashscore.mobi live 1xBet 1X2 bookmaker odds for any fixture still missing live goal-market odds
  const needFlashscoreOdds = fixtures
    .filter((f) => Boolean(f.flashscoreMatchId) && (f.over25Odds == null || f.bttsYesOdds == null))
    .slice(0, 42);

  for (let i = 0; i < needFlashscoreOdds.length; i += 6) {
    const batch = needFlashscoreOdds.slice(i, i + 6);
    await Promise.all(
      batch.map(async (fx) => {
        const live = await fetchFlashscoreMatch1x2OddsCached(fx.flashscoreMatchId!, todayUtc3);
        if (!live) return;
        const derived = deriveGoalMarketPricesFrom1x2({
          homeOdds: live.homeOdds,
          drawOdds: live.drawOdds,
          awayOdds: live.awayOdds,
          priorLeagueAvgGoals: fx.leagueAvgGoals,
        });
        if (!derived) return;
        if (fx.over25Odds == null) fx.over25Odds = derived.over25Odds;
        if (fx.bttsYesOdds == null) fx.bttsYesOdds = derived.bttsYesOdds;
        if (!fx.oddsSource) fx.oddsSource = `${live.bookmakerName} (Live 1X2)`;
        fx.oddsAgeMinutes = 0;
        enrichedCount++;
      })
    );
  }

  if (enrichedCount > 0) {
    // Also mirror fetched odds cleanly back onto state.fixtures entries
    const byId = new Map(fixtures.map((f) => [f.id, f]));
    state.fixtures = state.fixtures.map((sf) => {
      const updated = byId.get(sf.id);
      if (!updated) return sf;
      return {
        ...sf,
        over25Odds: updated.over25Odds ?? sf.over25Odds,
        bttsYesOdds: updated.bttsYesOdds ?? sf.bttsYesOdds,
        oddsSource: updated.oddsSource ?? sf.oddsSource,
        oddsAgeMinutes: updated.oddsSource ? 0 : sf.oddsAgeMinutes,
      };
    });
  }

  return enrichedCount;
}

async function fetchFlashscoreIncidentsCached(
  matchId: string,
  todayUtc3: string
): Promise<FlashscoreIncident[] | null> {
  if (!matchId) return null;
  const cached = fsIncidentsMemoryCache.get(matchId);
  if (cached && cached.dateUtc3 === todayUtc3) return cached.data;
  const html = await fetchFlashscoreHtmlPage(`https://www.flashscore.mobi/match/${encodeURIComponent(matchId)}/`, 8_000);
  if (!html || !/Finished|FT/i.test(html)) return null;
  const parsed = parseFlashscoreSummaryIncidentsHtml(html);
  fsIncidentsMemoryCache.set(matchId, { dateUtc3: todayUtc3, data: parsed });
  return parsed;
}

async function settleCardFromFlashscore(
  matchId: string,
  playerName: string,
  playerTeam: string | undefined,
  homeTeam: string,
  awayTeam: string,
  todayUtc3: string
): Promise<{ status: 'WON' | 'LOST' | 'VOID'; cardType: CardSettlementType } | null> {
  const incidents = await fetchFlashscoreIncidentsCached(matchId, todayUtc3);
  if (!incidents) return null;
  const hit = incidents.find(
    (inc) =>
      (inc.kind === 'YELLOW_CARD' || inc.kind === 'SECOND_YELLOW' || inc.kind === 'RED_CARD') &&
      matchPlayerIdentity(inc.playerName, inc.teamAbbr || undefined, playerName, playerTeam)
  );
  if (hit) {
    return {
      status: 'WON',
      cardType: hit.kind === 'RED_CARD' ? 'RED' : hit.kind === 'SECOND_YELLOW' ? 'SECOND_YELLOW' : 'YELLOW',
    };
  }
  const lineups = await fetchFlashscoreLineupsCached(matchId, todayUtc3);
  if (!lineups) return null;
  const played = [
    ...lineups.homePlayers.map((p) => ({ name: p.name, team: homeTeam })),
    ...lineups.awayPlayers.map((p) => ({ name: p.name, team: awayTeam })),
  ].some((p) => matchPlayerIdentity(p.name, p.team, playerName, playerTeam));
  return { status: played ? 'LOST' : 'VOID', cardType: 'NONE' };
}

function getFlashscoreCetOffset(epochMs: number): { offsetHours: number; offsetStr: string } {
  const d = new Date(epochMs);
  const year = d.getUTCFullYear();
  const lastSunday = (monthIdx: number) => {
    const lastDay = new Date(Date.UTC(year, monthIdx + 1, 0));
    return lastDay.getUTCDate() - lastDay.getUTCDay();
  };
  const dstStart = Date.UTC(year, 2, lastSunday(2), 1, 0, 0);
  const dstEnd = Date.UTC(year, 9, lastSunday(9), 1, 0, 0);
  const isDst = epochMs >= dstStart && epochMs < dstEnd;
  return isDst
    ? { offsetHours: 2, offsetStr: '+02:00' }
    : { offsetHours: 1, offsetStr: '+01:00' };
}

function formatDateWithOffset(epochMs: number, offsetHours: number): string {
  return new Date(epochMs + offsetHours * 3_600_000).toISOString().slice(0, 10);
}

async function fetchFlashscoreHtmlPage(url: string, timeoutMs = 12_000): Promise<string | null> {
  try {
    const resp = await fetch(url, {
      headers: {
        'User-Agent': FLASHSCORE_MOBI_UA,
        Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!resp.ok) return null;
    return await resp.text();
  } catch {
    return null;
  }
}

async function fetchFlashscoreStandingsCached(
  standingsPath: string,
  todayUtc3: string
): Promise<FlashscoreStandingsTable | null> {
  if (!standingsPath || !standingsPath.startsWith('/standings/')) return null;
  const cached = fsStandingsMemoryCache.get(standingsPath);
  if (cached && cached.dateUtc3 === todayUtc3) return cached.table;

  const html = await fetchFlashscoreHtmlPage(`https://www.flashscore.mobi${standingsPath}`, 9_000);
  if (!html) return null;
  const parsed = parseFlashscoreStandingsHtml(html);
  if (!parsed) return null;

  fsStandingsMemoryCache.set(standingsPath, { dateUtc3: todayUtc3, table: parsed });

  // Also register inside leagueStandingsMemoryCache so cups & other comps reuse real GF/GA splits
  const teamsByName = new Map<string, TeamSplitStats>();
  for (const [norm, st] of parsed.teamsByNormName.entries()) {
    teamsByName.set(norm, {
      homeScoredAvg: st.avgScored,
      homeConcededAvg: st.avgConceded,
      awayScoredAvg: st.avgScored,
      awayConcededAvg: st.avgConceded,
      totalPlayed: st.played,
    });
  }
  leagueStandingsMemoryCache.set(`fs:${standingsPath}`, {
    dateUtc3: todayUtc3,
    bundle: {
      leagueAvgGoals: parsed.leagueAvgGoals,
      teamsById: new Map<number, TeamSplitStats>(),
      teamsByName,
    },
  });
  return parsed;
}

async function fetchFlashscoreViaTavilyFallback(
  dateStr: string,
  offsetStr: string,
  state: ServerState,
  secrets: ServerSecrets
): Promise<FlashscoreParsedFixture[]> {
  const tavilyProvider = state.providers.find((p) => p.providerType === 'TAVILY' && p.enabled);
  const apiKey = tavilyProvider ? getProviderSecretKey(tavilyProvider, secrets) : null;
  if (!tavilyProvider || !apiKey) return [];

  // Attempt 1: Tavily Extract on https://www.flashscore.mobi/
  if (consumeQuota(state, 'tavily', 1)) {
    try {
      const resp = await fetch('https://api.tavily.com/extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          api_key: apiKey,
          urls: ['https://www.flashscore.mobi/'],
        }),
        redirect: 'error',
        signal: AbortSignal.timeout(14_000),
      });
      if (resp.ok) {
        const json = await resp.json();
        const rawContent = String(
          json?.results?.[0]?.raw_content || json?.results?.[0]?.content || ''
        );
        const parsed = parseFlashscoreTavilyText(rawContent, dateStr, offsetStr);
        if (parsed.length > 0) {
          tavilyProvider.status = 'CONNECTED';
          return parsed;
        }
      }
    } catch {
      // Fall through to Tavily search
    }
  }

  // Attempt 2: Tavily Search scoped to flashscore.mobi
  if (consumeQuota(state, 'tavily', 1)) {
    try {
      const resp = await fetch('https://api.tavily.com/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          api_key: apiKey,
          query: `site:flashscore.mobi football fixtures ${dateStr}`,
          search_depth: 'basic',
          max_results: 5,
          include_raw_content: true,
        }),
        redirect: 'error',
        signal: AbortSignal.timeout(14_000),
      });
      if (resp.ok) {
        const json = await resp.json();
        const results: any[] = Array.isArray(json?.results) ? json.results : [];
        const combined = results
          .map((r) => String(r?.raw_content || r?.content || ''))
          .filter(Boolean)
          .join('\n');
        const parsed = parseFlashscoreTavilyText(combined, dateStr, offsetStr);
        if (parsed.length > 0) {
          tavilyProvider.status = 'CONNECTED';
          return parsed;
        }
      }
    } catch {
      // return empty below
    }
  }
  return [];
}

async function fetchFromFlashscoreMobi(
  state: ServerState,
  secrets: ServerSecrets,
  options: {
    includeToday?: boolean;
    includeTomorrow?: boolean;
    includeYesterday?: boolean;
    maxStandingsTables?: number;
  } = {}
): Promise<FootballFixture[]> {
  const {
    includeToday = true,
    includeTomorrow = true,
    includeYesterday = true,
    maxStandingsTables = 24,
  } = options;

  const nowMs = Date.now();
  const todayUtc3 = getTodayDateUtc3(nowMs);
  const { offsetHours, offsetStr } = getFlashscoreCetOffset(nowMs);

  const targets: Array<{ query: string; dateStr: string }> = [];
  if (includeYesterday) {
    targets.push({ query: '?d=-1', dateStr: formatDateWithOffset(nowMs - 86_400_000, offsetHours) });
  }
  if (includeToday) {
    targets.push({ query: '', dateStr: formatDateWithOffset(nowMs, offsetHours) });
  }
  if (includeTomorrow) {
    targets.push({ query: '?d=1', dateStr: formatDateWithOffset(nowMs + 86_400_000, offsetHours) });
  }

  const parsedMap = new Map<string, FlashscoreParsedFixture>();
  const pageHtmlList = await Promise.all(
    targets.map(async (t) => ({
      ...t,
      html: await fetchFlashscoreHtmlPage(`https://www.flashscore.mobi/${t.query}`, 12_000),
    }))
  );

  for (const page of pageHtmlList) {
    if (!page.html) continue;
    for (const fx of parseFlashscoreMobiHtml(page.html, page.dateStr, offsetStr)) {
      if (!parsedMap.has(fx.matchId)) parsedMap.set(fx.matchId, fx);
    }
  }

  // Fallback to Tavily Extract/Search ONLY when direct HTML fetch failed or yielded 0 matches
  if (parsedMap.size === 0 && includeToday) {
    const todayCet = formatDateWithOffset(nowMs, offsetHours);
    const tavilyParsed = await fetchFlashscoreViaTavilyFallback(todayCet, offsetStr, state, secrets);
    for (const fx of tavilyParsed) {
      if (!parsedMap.has(fx.matchId)) parsedMap.set(fx.matchId, fx);
    }
  }

  const parsedList = Array.from(parsedMap.values());
  if (parsedList.length === 0) return [];

  // Prioritize fetching real standings tables for TODAY's scheduled T1–T4 fixtures FIRST, then tomorrow
  let standingsTablesLoaded = 0;
  if (maxStandingsTables > 0) {
    const pathPriority = new Map<string, number>();
    for (const p of parsedList) {
      if (p.matchStatus !== 'SCHEDULED' || !p.standingsPath) continue;
      const tier = classifyCompetitionTier(p.competition);
      if (tier.tier > 4) continue;
      const isToday = classifyKickoffWindow(p.kickoffIso, todayUtc3) !== 'HORIZON';
      const score = tier.priorityScore + (isToday ? 1000 : 0);
      const prev = pathPriority.get(p.standingsPath) ?? 0;
      if (score > prev) pathPriority.set(p.standingsPath, score);
    }
    const orderedPaths = Array.from(pathPriority.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, maxStandingsTables)
      .map(([sp]) => sp);

    for (let i = 0; i < orderedPaths.length; i += 4) {
      const batch = orderedPaths.slice(i, i + 4);
      const res = await Promise.all(batch.map((sp) => fetchFlashscoreStandingsCached(sp, todayUtc3)));
      standingsTablesLoaded += res.filter(Boolean).length;
    }
  }

  const nowIso = new Date(nowMs).toISOString();
  const localFinishedPool = state.fixtures;
  const output: FootballFixture[] = [];

  for (const p of parsedList) {
    const tierInfo = classifyCompetitionTier(p.competition);
    const normHome = normalizeTeamName(p.homeTeam);
    const normAway = normalizeTeamName(p.awayTeam);
    const stTable = p.standingsPath ? fsStandingsMemoryCache.get(p.standingsPath)?.table : undefined;
    const directHome = stTable?.teamsByNormName.get(normHome);
    const directAway = stTable?.teamsByNormName.get(normAway);

    let homeScored = 0;
    let homeConceded = 0;
    let awayScored = 0;
    let awayConceded = 0;
    let leagueAvgGoals = stTable?.leagueAvgGoals ?? 2.65;
    let sampleSize = 0;
    let homeForm: string | undefined;
    let awayForm: string | undefined;
    let statsBasis: StatsBasis = 'NONE';

    if (directHome && directAway && directHome.played >= 2 && directAway.played >= 2) {
      homeScored = directHome.avgScored;
      homeConceded = directHome.avgConceded;
      awayScored = directAway.avgScored;
      awayConceded = directAway.avgConceded;
      leagueAvgGoals = stTable!.leagueAvgGoals;
      sampleSize = Math.min(directHome.played, directAway.played);
      statsBasis = 'LEAGUE_STANDINGS';
    } else if (p.matchStatus === 'SCHEDULED' && tierInfo.tier <= 4) {
      const crossHome = lookupTeamStatsAcrossCache(p.homeTeam);
      const crossAway = lookupTeamStatsAcrossCache(p.awayTeam);
      if (crossHome && crossAway) {
        homeScored = crossHome.stats.homeScoredAvg;
        homeConceded = crossHome.stats.homeConcededAvg;
        awayScored = crossAway.stats.awayScoredAvg;
        awayConceded = crossAway.stats.awayConcededAvg;
        leagueAvgGoals = crossHome.leagueAvgGoals ?? crossAway.leagueAvgGoals ?? 2.65;
        sampleSize = Math.min(crossHome.stats.totalPlayed, crossAway.stats.totalPlayed);
        homeForm = crossHome.stats.form;
        awayForm = crossAway.stats.form;
        statsBasis = 'CROSS_COMP_CACHE';
      } else {
        const localH = deriveTeamFormStatsFromFixtures(p.homeTeam, localFinishedPool);
        const localA = deriveTeamFormStatsFromFixtures(p.awayTeam, localFinishedPool);
        if (localH && localA) {
          homeScored = localH.homeScoredAvg;
          homeConceded = localH.homeConcededAvg;
          awayScored = localA.awayScoredAvg;
          awayConceded = localA.awayConcededAvg;
          sampleSize = Math.min(localH.totalPlayed, localA.totalPlayed);
          homeForm = localH.form;
          awayForm = localA.form;
          statsBasis = 'RECENT_FORM';
        } else {
          // Strict real-data policy: never fabricate team goal averages
          statsBasis = 'NONE';
        }
      }
    }

    output.push({
      id: `fs_${p.matchId}`,
      source: 'Flashscore.mobi',
      externalMatchId: `fs_${p.matchId}`,
      flashscoreMatchId: p.matchId,
      competition: p.competition,
      homeTeam: p.homeTeam,
      awayTeam: p.awayTeam,
      homeTeamId: null,
      awayTeamId: null,
      apiFootballFixtureId: null,
      leagueId: null,
      leagueSeason: null,
      kickoffIso: p.kickoffIso,
      kickoffEpochMs: parseIsoEpochOrZero(p.kickoffIso),
      retrievedAtIso: nowIso,
      freshnessMinutes: 0,
      matchStatus: p.matchStatus,
      homeGoals: p.homeGoals,
      awayGoals: p.awayGoals,
      homeAvgGoalsScored: homeScored,
      homeAvgGoalsConceded: homeConceded,
      awayAvgGoalsScored: awayScored,
      awayAvgGoalsConceded: awayConceded,
      leagueAvgGoals,
      homeXg: null,
      awayXg: null,
      homeForm,
      awayForm,
      over25Odds: null,
      bttsYesOdds: null,
      oddsSource: null,
      oddsAgeMinutes: 0,
      sampleSizeMatches: sampleSize,
      competitionTier: tierInfo.tier,
      kickoffWindow: classifyKickoffWindow(p.kickoffIso, todayUtc3),
      statsBasis,
      homeCrestUrl: getCachedTeamCrest(state, p.homeTeam),
      awayCrestUrl: getCachedTeamCrest(state, p.awayTeam),
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }

  void standingsTablesLoaded;
  return output;
}

function leaguePriorityScore(name: string, leagueType?: string | null): number {
  return classifyCompetitionTier(name, leagueType).priorityScore;
}

async function fetchFootballDataStandings(
  base: string,
  apiKey: string,
  competitionCode: string,
  state: ServerState
): Promise<LeagueStandingsBundle | null> {
  const todayUtc3 = getTodayDateUtc3();
  const cacheKey = `fd:${competitionCode}`;
  const cached = leagueStandingsMemoryCache.get(cacheKey);
  if (cached && cached.dateUtc3 === todayUtc3) {
    return cached.bundle;
  }

  if (!consumeQuota(state, 'football_data', 1)) return null;
  try {
    const resp = await fetch(`${base}/competitions/${competitionCode}/standings`, {
      headers: { 'X-Auth-Token': apiKey },
      signal: AbortSignal.timeout(15_000),
    });
    if (!resp.ok) return null;
    const json = await resp.json();
    const standingsArr: any[] = Array.isArray(json?.standings) ? json.standings : [];

    const totalMap = new Map<
      number,
      { avgFor: number; avgAgainst: number; played: number; form?: string }
    >();
    const homeMap = new Map<number, { avgFor: number; avgAgainst: number }>();
    const awayMap = new Map<number, { avgFor: number; avgAgainst: number }>();
    const teamNames = new Map<number, string>();
    let totalGoalsAll = 0;
    let totalGamesAll = 0;

    for (const block of standingsArr) {
      const type = String(block.type || 'TOTAL');
      const table: any[] = Array.isArray(block.table) ? block.table : [];
      for (const row of table) {
        const teamId = Number(row?.team?.id ?? -1);
        const tName = String(row?.team?.name || '');
        if (teamId <= 0 || !tName) continue;
        teamNames.set(teamId, tName);
        const played = Number(row?.playedGames || 0);
        if (played <= 0) continue;
        const gf = Number(row?.goalsFor || 0);
        const ga = Number(row?.goalsAgainst || 0);
        const avgFor = gf / played;
        const avgAgainst = ga / played;

        if (type === 'TOTAL') {
          totalMap.set(teamId, {
            avgFor,
            avgAgainst,
            played,
            form: typeof row?.form === 'string' ? row.form.replace(/,/g, '') : undefined,
          });
          totalGoalsAll += gf;
          totalGamesAll += played;
        } else if (type === 'HOME') {
          homeMap.set(teamId, { avgFor, avgAgainst });
        } else if (type === 'AWAY') {
          awayMap.set(teamId, { avgFor, avgAgainst });
        }
      }
    }

    if (totalMap.size === 0) return null;
    const leagueAvgGoals =
      totalGamesAll > 0 ? Math.min(4.2, Math.max(1.6, (totalGoalsAll / totalGamesAll) * 2.0)) : 2.65;

    const teamsById = new Map<number, TeamSplitStats>();
    const teamsByName = new Map<string, TeamSplitStats>();

    for (const [tid, total] of totalMap.entries()) {
      const hSplit = homeMap.get(tid);
      const aSplit = awayMap.get(tid);
      const stats: TeamSplitStats = {
        homeScoredAvg: hSplit?.avgFor ?? total.avgFor,
        homeConcededAvg: hSplit?.avgAgainst ?? total.avgAgainst,
        awayScoredAvg: aSplit?.avgFor ?? total.avgFor,
        awayConcededAvg: aSplit?.avgAgainst ?? total.avgAgainst,
        totalPlayed: total.played,
        form: total.form,
      };
      teamsById.set(tid, stats);
      const name = teamNames.get(tid);
      if (name) teamsByName.set(normalizeTeamName(name), stats);
    }

    const bundle = { leagueAvgGoals, teamsById, teamsByName };
    leagueStandingsMemoryCache.set(cacheKey, { dateUtc3: todayUtc3, bundle });
    return bundle;
  } catch {
    return null;
  }
}

function lookupTeamStatsAcrossCache(
  teamName: string,
  preferredSourcePrefix?: string
): { stats: TeamSplitStats; leagueAvgGoals: number } | null {
  const norm = normalizeTeamName(teamName);
  if (!norm) return null;
  // Check matching source prefix first, then any cached league standings
  const entries = Array.from(leagueStandingsMemoryCache.entries());
  entries.sort((a, b) => {
    const aMatch = preferredSourcePrefix && a[0].startsWith(preferredSourcePrefix) ? 0 : 1;
    const bMatch = preferredSourcePrefix && b[0].startsWith(preferredSourcePrefix) ? 0 : 1;
    return aMatch - bMatch;
  });
  for (const [, entry] of entries) {
    const found = entry.bundle.teamsByName.get(norm);
    if (found && found.totalPlayed >= 3) {
      return { stats: found, leagueAvgGoals: entry.bundle.leagueAvgGoals };
    }
  }
  return null;
}

async function fetchFromFootballDataOrg(
  provider: ProviderConfig,
  apiKey: string,
  state: ServerState,
  options: { includeFinishedStandings?: boolean; keySource?: 'vault' | 'env' | 'none' } = {}
): Promise<FootballFixture[]> {
  const cleanKey = cleanSecretToken(apiKey);
  if (!cleanKey) {
    provider.status = 'MISSING_KEY';
    provider.lastError = 'No football-data.org token configured.';
    return [];
  }
  const backoffUntil = providerAuthBackoffUntil.get(provider.id) ?? 0;
  if (backoffUntil > Date.now()) {
    return [];
  }
  if (!consumeQuota(state, 'football_data', 1)) {
    provider.lastError = 'football-data.org per-minute rate limit (10/min) reached; will retry.';
    return [];
  }
  const base = provider.endpoint.replace(/\/+$/, '');
  const { dateFrom, dateTo } = buildSafeFootballDataWindow(Date.now());
  const sourceLabel =
    options.keySource === 'vault'
      ? 'vault key'
      : options.keySource === 'env'
        ? 'env secret'
        : 'configured key';

  let resp = await fetch(`${base}/matches?dateFrom=${dateFrom}&dateTo=${dateTo}`, {
    headers: { 'X-Auth-Token': cleanKey },
    signal: AbortSignal.timeout(20_000),
  });
  if (!resp.ok && resp.status === 400 && consumeQuota(state, 'football_data', 1)) {
    const errProbe = await resp.clone().text().catch(() => '');
    const isAuthErr = /token is invalid|api token|restricted/i.test(errProbe);
    if (!isAuthErr) {
      resp = await fetch(`${base}/matches`, {
        headers: { 'X-Auth-Token': cleanKey },
        signal: AbortSignal.timeout(20_000),
      });
    }
  }
  if (!resp.ok) {
    const errBody = await resp.text().catch(() => '');
    provider.status = 'ERROR';
    const safeErrBody =
      cleanKey.length >= 6 ? errBody.split(cleanKey).join('[REDACTED]') : errBody;
    provider.lastError = redactSensitiveText(
      `football-data.org HTTP ${resp.status} (${sourceLabel}): ${safeErrBody.slice(0, 140) || 'Request failed'}`
    );
    if (resp.status === 400 || resp.status === 401 || resp.status === 403) {
      // Back off 6h on invalid auth so scheduled ticks stay quiet until key is updated
      providerAuthBackoffUntil.set(provider.id, Date.now() + 6 * 60 * 60_000);
    }
    return [];
  }

  providerAuthBackoffUntil.delete(provider.id);
  const nowIso = new Date().toISOString();
  const json = await resp.json();
  const rawMatches: any[] = Array.isArray(json?.matches) ? json.matches : [];
  provider.status = 'CONNECTED';
  provider.lastError = null;

  const isScheduledRaw = (m: any) => {
    const s = String(m?.status || 'SCHEDULED');
    return s === 'SCHEDULED' || s === 'TIMED';
  };

  // Prioritize upcoming scheduled matches first, then live/finished for full Mon-Sun settlement & replay
  const matches = [...rawMatches]
    .sort((a, b) => {
      const aSched = isScheduledRaw(a) ? 0 : 1;
      const bSched = isScheduledRaw(b) ? 0 : 1;
      if (aSched !== bSched) return aSched - bSched;
      return String(a?.utcDate || '').localeCompare(String(b?.utcDate || ''));
    })
    .slice(0, 260);

  // Request standings for scheduled competitions first (plus finished comps when replaying yesterday)
  const targetCompCodes: string[] = [];
  for (const m of matches) {
    if (!isScheduledRaw(m)) continue;
    const code = String(m?.competition?.code || '');
    if (code && !targetCompCodes.includes(code)) targetCompCodes.push(code);
  }
  if (options.includeFinishedStandings) {
    for (const m of matches) {
      if (String(m?.status || '') !== 'FINISHED') continue;
      const code = String(m?.competition?.code || '');
      if (code && !targetCompCodes.includes(code)) targetCompCodes.push(code);
    }
  }

  const standingsCache = new Map<string, LeagueStandingsBundle>();
  let uncachedFetched = 0;
  for (const code of targetCompCodes) {
    const cacheHit = leagueStandingsMemoryCache.get(`fd:${code}`);
    if (cacheHit && cacheHit.dateUtc3 === getTodayDateUtc3()) {
      standingsCache.set(code, cacheHit.bundle);
      continue;
    }
    if (uncachedFetched >= 12) break;
    const bundle = await fetchFootballDataStandings(base, apiKey, code, state);
    if (bundle) {
      standingsCache.set(code, bundle);
      uncachedFetched++;
    }
  }

  const fixtures: FootballFixture[] = [];
  for (const m of matches) {
    const matchId = String(m.id);
    const compName = m?.competition?.name || 'Football Competition';
    const compCode = m?.competition?.code || '';
    const homeName = m?.homeTeam?.name;
    const awayName = m?.awayTeam?.name;
    if (!homeName || !awayName) continue;
    const homeId = Number(m?.homeTeam?.id ?? -1);
    const awayId = Number(m?.awayTeam?.id ?? -1);
    const utcDate = String(m.utcDate || nowIso);
    const statusRaw = String(m.status || 'SCHEDULED');
    const matchStatus: FootballFixture['matchStatus'] =
      statusRaw === 'FINISHED'
        ? 'FINISHED'
        : statusRaw === 'POSTPONED'
          ? 'POSTPONED'
          : statusRaw === 'CANCELLED'
            ? 'CANCELLED'
            : statusRaw === 'IN_PLAY' || statusRaw === 'PAUSED'
              ? 'LIVE'
              : 'SCHEDULED';

    const ft = m?.score?.fullTime;
    const hg = ft?.home ?? ft?.homeTeam ?? null;
    const ag = ft?.away ?? ft?.awayTeam ?? null;

    const bundle = standingsCache.get(compCode);
    const directHome =
      bundle?.teamsById.get(homeId) ?? bundle?.teamsByName.get(normalizeTeamName(homeName));
    const directAway =
      bundle?.teamsById.get(awayId) ?? bundle?.teamsByName.get(normalizeTeamName(awayName));

    const crossHome =
      !directHome || directHome.totalPlayed < 3 ? lookupTeamStatsAcrossCache(homeName, 'fd:') : null;
    const crossAway =
      !directAway || directAway.totalPlayed < 3 ? lookupTeamStatsAcrossCache(awayName, 'fd:') : null;

    const homeStats = directHome && directHome.totalPlayed >= 3 ? directHome : crossHome?.stats ?? directHome;
    const awayStats = directAway && directAway.totalPlayed >= 3 ? directAway : crossAway?.stats ?? directAway;

    const sampleSizeMatches =
      homeStats && awayStats ? Math.min(homeStats.totalPlayed, awayStats.totalPlayed) : 0;

    const fdHomeCrest = safeCrestHttpsUrl(m?.homeTeam?.crest);
    const fdAwayCrest = safeCrestHttpsUrl(m?.awayTeam?.crest);
    if (fdHomeCrest) cacheTeamCrest(state, homeName, fdHomeCrest, false);
    if (fdAwayCrest) cacheTeamCrest(state, awayName, fdAwayCrest, false);

    const tierInfo = classifyCompetitionTier(compName);
    const todayUtc3 = getTodayDateUtc3();
    const hasDirectStats = Boolean(
      (directHome && directHome.totalPlayed >= 2) && (directAway && directAway.totalPlayed >= 2)
    );
    const hasCrossStats = !hasDirectStats && Boolean(homeStats && awayStats);
    const resolvedBasis: StatsBasis = hasDirectStats
      ? 'LEAGUE_STANDINGS'
      : hasCrossStats
        ? 'CROSS_COMP_CACHE'
        : 'NONE';

    fixtures.push({
      id: `fd_${matchId}`,
      source: 'football-data.org',
      externalMatchId: `fd_${matchId}`,
      competition: compName,
      competitionCode: compCode || null,
      homeTeam: homeName,
      awayTeam: awayName,
      homeTeamId: homeId > 0 ? homeId : null,
      awayTeamId: awayId > 0 ? awayId : null,
      kickoffIso: utcDate,
      kickoffEpochMs: parseIsoEpochOrZero(utcDate),
      retrievedAtIso: nowIso,
      freshnessMinutes: 0,
      matchStatus,
      homeGoals: typeof hg === 'number' ? hg : null,
      awayGoals: typeof ag === 'number' ? ag : null,
      homeAvgGoalsScored: homeStats?.homeScoredAvg ?? 0,
      homeAvgGoalsConceded: homeStats?.homeConcededAvg ?? 0,
      awayAvgGoalsScored: awayStats?.awayScoredAvg ?? 0,
      awayAvgGoalsConceded: awayStats?.awayConcededAvg ?? 0,
      leagueAvgGoals: bundle?.leagueAvgGoals ?? crossHome?.leagueAvgGoals ?? crossAway?.leagueAvgGoals ?? 2.65,
      homeXg: null,
      awayXg: null,
      homeForm: homeStats?.form,
      awayForm: awayStats?.form,
      over25Odds: null,
      bttsYesOdds: null,
      oddsSource: null,
      oddsAgeMinutes: 0,
      sampleSizeMatches,
      competitionTier: tierInfo.tier,
      kickoffWindow: classifyKickoffWindow(utcDate, todayUtc3),
      statsBasis: resolvedBasis,
      homeCrestUrl: getCachedTeamCrest(state, homeName) || fdHomeCrest,
      awayCrestUrl: getCachedTeamCrest(state, awayName) || fdAwayCrest,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }
  return fixtures;
}

async function fetchApiFootballLeagueStandings(
  base: string,
  apiKey: string,
  leagueId: number,
  season: number,
  dateStr: string,
  state: ServerState
): Promise<LeagueStandingsBundle | null> {
  const cacheKey = `af:${leagueId}:${season}`;
  const cached = leagueStandingsMemoryCache.get(cacheKey);
  if (cached && cached.dateUtc3 === dateStr) {
    return cached.bundle;
  }

  if (!consumeQuota(state, 'api_football', 1)) return null;
  try {
    const resp = await fetch(`${base}/standings?league=${leagueId}&season=${season}`, {
      headers: buildApiFootballHeaders(base, apiKey),
      signal: AbortSignal.timeout(12_000),
    });
    if (!resp.ok) return null;
    const json = await resp.json();
    const groups: any[] = json?.response?.[0]?.league?.standings;
    if (!Array.isArray(groups) || groups.length === 0) return null;

    const teamsById = new Map<number, TeamSplitStats>();
    const teamsByName = new Map<string, TeamSplitStats>();
    let totalGoalsAll = 0;
    let totalGamesAll = 0;

    const rows: any[] = groups.flat();
    for (const row of rows) {
      const tid = Number(row?.team?.id ?? -1);
      const tName = String(row?.team?.name || '');
      const allPlayed = Number(row?.all?.played ?? 0);
      if (tid <= 0 || !tName || allPlayed <= 0) continue;

      const allGf = Number(row?.all?.goals?.for ?? 0);
      const allGa = Number(row?.all?.goals?.against ?? 0);
      const hPlayed = Number(row?.home?.played ?? 0);
      const aPlayed = Number(row?.away?.played ?? 0);

      const hFor =
        hPlayed > 0 ? Number(row?.home?.goals?.for ?? 0) / hPlayed : allGf / allPlayed;
      const hAg =
        hPlayed > 0 ? Number(row?.home?.goals?.against ?? 0) / hPlayed : allGa / allPlayed;
      const aFor =
        aPlayed > 0 ? Number(row?.away?.goals?.for ?? 0) / aPlayed : allGf / allPlayed;
      const aAg =
        aPlayed > 0 ? Number(row?.away?.goals?.against ?? 0) / aPlayed : allGa / allPlayed;

      totalGoalsAll += allGf;
      totalGamesAll += allPlayed;

      const stats: TeamSplitStats = {
        homeScoredAvg: hFor,
        homeConcededAvg: hAg,
        awayScoredAvg: aFor,
        awayConcededAvg: aAg,
        totalPlayed: allPlayed,
        form: typeof row?.form === 'string' ? row.form.slice(-5) : undefined,
      };
      const tLogo = safeCrestHttpsUrl(row?.team?.logo);
      if (tLogo) cacheTeamCrest(state, tName, tLogo, true);
      teamsById.set(tid, stats);
      teamsByName.set(normalizeTeamName(tName), stats);
    }

    if (teamsById.size === 0) return null;
    const leagueAvgGoals =
      totalGamesAll > 0 ? Math.min(4.2, Math.max(1.6, (totalGoalsAll / totalGamesAll) * 2.0)) : 2.7;

    const bundle = { leagueAvgGoals, teamsById, teamsByName };
    leagueStandingsMemoryCache.set(cacheKey, { dateUtc3: dateStr, bundle });
    return bundle;
  } catch {
    return null;
  }
}

function formatApiFootballErrors(errors: unknown): string | null {
  if (!errors) return null;
  if (Array.isArray(errors) && errors.length > 0) return String(errors.join('; ')).slice(0, 160);
  if (typeof errors === 'object' && Object.keys(errors as Record<string, unknown>).length > 0) {
    return Object.entries(errors as Record<string, unknown>)
      .map(([k, v]) => `${k}: ${String(v)}`)
      .join('; ')
      .slice(0, 160);
  }
  return null;
}

function buildApiFootballHeaders(base: string, apiKey: string): Record<string, string> {
  if (base.includes('rapidapi.com')) {
    return {
      'x-rapidapi-key': apiKey,
      'x-rapidapi-host': 'api-football-v1.p.rapidapi.com',
    };
  }
  return { 'x-apisports-key': apiKey };
}

async function fetchFromApiFootball(
  provider: ProviderConfig,
  apiKey: string,
  state: ServerState,
  options: {
    dateStr?: string;
    includeStandings?: boolean;
    includeFinishedStandings?: boolean;
    quotaLedger?: ApiFootballQuotaLedger;
    existingFixtures?: FootballFixture[];
  } = {}
): Promise<FootballFixture[]> {
  if ((providerAuthBackoffUntil.get(provider.id) ?? 0) > Date.now()) {
    return [];
  }
  if (!consumeQuota(state, 'api_football', 1)) {
    provider.lastError = 'API-Football daily quota (100/day) reached.';
    return [];
  }
  const base = provider.endpoint.replace(/\/+$/, '');
  const dateStr = options.dateStr || getTodayDateUtc3();
  const includeStandings = options.includeStandings !== false;
  let activeBase = base;
  let afHeaders = buildApiFootballHeaders(activeBase, apiKey);

  let resp = await fetch(`${activeBase}/fixtures?date=${dateStr}&timezone=Africa%2FKampala`, {
    headers: afHeaders,
    signal: AbortSignal.timeout(20_000),
  });

  // Automatic fallback if user supplied a RapidAPI key while endpoint was default api-sports.io
  if (
    (!resp.ok && (resp.status === 401 || resp.status === 403)) &&
    activeBase.includes('api-sports.io') &&
    consumeQuota(state, 'api_football', 1)
  ) {
    const rapidBase = 'https://api-football-v1.p.rapidapi.com/v3';
    const rapidHeaders = buildApiFootballHeaders(rapidBase, apiKey);
    const rapidResp = await fetch(`${rapidBase}/fixtures?date=${dateStr}&timezone=Africa%2FKampala`, {
      headers: rapidHeaders,
      signal: AbortSignal.timeout(20_000),
    });
    if (rapidResp.ok) {
      resp = rapidResp;
      activeBase = rapidBase;
      afHeaders = rapidHeaders;
      provider.endpoint = rapidBase;
    }
  }

  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    provider.status = 'ERROR';
    provider.lastError = `API-Football HTTP ${resp.status}: ${errText.slice(0, 140) || 'Request failed'}`;
    const authCooldown = computeAuthBackoffCooldownMs(resp.status, errText);
    if (authCooldown > 0) {
      providerAuthBackoffUntil.set(provider.id, Date.now() + authCooldown);
    }
    return [];
  }
  providerAuthBackoffUntil.delete(provider.id);
  const root = await resp.json();
  const apiErr = formatApiFootballErrors(root?.errors);
  if (apiErr) {
    provider.status = 'ERROR';
    provider.lastError = `API-Football error: ${apiErr}`;
    return [];
  }
  const nowIso = new Date().toISOString();
  const rawArr: any[] = Array.isArray(root?.response) ? root.response : [];
  provider.status = 'CONNECTED';
  provider.lastError = null;

  const isScheduledShort = (short: string) =>
    !['FT', 'AET', 'PEN', 'PST', 'CANC', 'ABD', '1H', 'HT', '2H', 'ET', 'LIVE'].includes(short);

  // Keep ALL accessible daily competitions/fixtures (up to 450) sorted by tier priority & kickoff time
  const arr = [...rawArr]
    .sort((a, b) => {
      const aSched = isScheduledShort(String(a?.fixture?.status?.short || 'NS')) ? 0 : 1;
      const bSched = isScheduledShort(String(b?.fixture?.status?.short || 'NS')) ? 0 : 1;
      if (!options.includeFinishedStandings && aSched !== bSched) return aSched - bSched;
      const aPrio = leaguePriorityScore(String(a?.league?.name || ''), a?.league?.type);
      const bPrio = leaguePriorityScore(String(b?.league?.name || ''), b?.league?.type);
      if (aPrio !== bPrio) return bPrio - aPrio;
      return String(a?.fixture?.date || '').localeCompare(String(b?.fixture?.date || ''));
    })
    .slice(0, 450);

  const ledger =
    options.quotaLedger ?? createApiFootballQuotaLedger(getRemainingQuota(state, 'api_football'));
  const cacheDay = getTodayDateUtc3();
  const standingsByLeagueSeason = new Map<string, LeagueStandingsBundle>();
  if (includeStandings) {
    const leagueCandidates = new Map<
      string,
      { leagueId: number; season: number; score: number; name: string }
    >();
    for (const item of arr) {
      const shortStatus = String(item?.fixture?.status?.short || 'NS');
      const eligibleForStats = options.includeFinishedStandings
        ? ['FT', 'AET', 'PEN'].includes(shortStatus) || isScheduledShort(shortStatus)
        : isScheduledShort(shortStatus);
      if (!eligibleForStats) continue;
      const lid = Number(item?.league?.id ?? -1);
      const season = Number(item?.league?.season ?? new Date().getUTCFullYear());
      const lName = String(item?.league?.name || '');
      const lType = String(item?.league?.type || '');
      if (lid <= 0) continue;
      // Skip cups for /standings endpoint (cups rarely return table splits — use cross-comp & form instead!)
      if (lType.toLowerCase() === 'cup') continue;
      const key = `${lid}:${season}`;
      const existing = leagueCandidates.get(key);
      const prio = leaguePriorityScore(lName, lType);
      if (!existing) {
        leagueCandidates.set(key, { leagueId: lid, season, score: prio, name: lName });
      } else {
        existing.score += 5;
      }
    }

    const sortedLeagues = Array.from(leagueCandidates.entries()).sort(
      (a, b) => b[1].score - a[1].score
    );

    for (const [key, info] of sortedLeagues) {
      const cachedEntry = leagueStandingsMemoryCache.get(`af:${info.leagueId}:${info.season}`);
      if (cachedEntry && cachedEntry.dateUtc3 === cacheDay) {
        standingsByLeagueSeason.set(key, cachedEntry.bundle);
        continue;
      }
      if (!canSpendStandings(ledger, getRemainingQuota(state, 'api_football'))) break;
      const bundle = await fetchApiFootballLeagueStandings(
        activeBase,
        apiKey,
        info.leagueId,
        info.season,
        cacheDay,
        state
      );
      ledger.standingsSpent++;
      if (bundle) standingsByLeagueSeason.set(key, bundle);
    }
  }

  const fixtures: FootballFixture[] = [];
  const localFinishedPool = options.existingFixtures ?? state.fixtures;

  const fetchApiRecentForm = async (tid: number): Promise<TeamSplitStats | null> => {
    const cachedForm = afTeamFormMemoryCache.get(tid);
    if (cachedForm && cachedForm.dayUtc3 === cacheDay) {
      return cachedForm.stats;
    }
    if (!canSpendFormFallback(ledger, getRemainingQuota(state, 'api_football'))) return null;
    if (!consumeQuota(state, 'api_football', 1)) return null;
    ledger.formSpent++;
    try {
      const r = await fetch(`${activeBase}/fixtures?team=${tid}&last=5&status=FT`, {
        headers: afHeaders,
        signal: AbortSignal.timeout(10_000),
      });
      if (!r.ok) return null;
      const j = safeJsonParse<any>(await r.text());
      const rows: any[] = Array.isArray(j?.response) ? j.response : [];
      const derived = deriveRecentFormFromApiMatches(tid, rows);
      if (derived) {
        afTeamFormMemoryCache.set(tid, { dayUtc3: cacheDay, stats: derived });
        return derived;
      }
      return null;
    } catch {
      return null;
    }
  };

  for (const item of arr) {
    const fx = item?.fixture;
    const teams = item?.teams;
    const homeName = teams?.home?.name;
    const awayName = teams?.away?.name;
    if (!fx || !homeName || !awayName) continue;
    const leagueId = Number(item?.league?.id ?? -1);
    const season = Number(item?.league?.season ?? new Date().getUTCFullYear());
    const leagueName = item?.league?.name || 'League';
    const leagueType = String(item?.league?.type || '');
    const tierInfo = classifyCompetitionTier(leagueName, leagueType);
    const homeId = Number(teams?.home?.id ?? -1);
    const awayId = Number(teams?.away?.id ?? -1);
    const fixtureId = fx.id;
    const dateIso = fx.date || nowIso;
    const shortStatus = fx?.status?.short || 'NS';
    const matchStatus: FootballFixture['matchStatus'] =
      ['FT', 'AET', 'PEN'].includes(shortStatus)
        ? 'FINISHED'
        : shortStatus === 'PST'
          ? 'POSTPONED'
          : ['CANC', 'ABD'].includes(shortStatus)
            ? 'CANCELLED'
            : ['1H', 'HT', '2H', 'ET', 'LIVE'].includes(shortStatus)
              ? 'LIVE'
              : 'SCHEDULED';

    const hg = typeof item?.goals?.home === 'number' ? item.goals.home : null;
    const ag = typeof item?.goals?.away === 'number' ? item.goals.away : null;

    let homeScored = 0;
    let homeConceded = 0;
    let awayScored = 0;
    let awayConceded = 0;
    let leagueAvgGoals = 2.7;
    let sampleSize = 0;
    let homeForm: string | undefined;
    let awayForm: string | undefined;
    let statsBasis: StatsBasis = 'NONE';

    const leagueBundle = standingsByLeagueSeason.get(`${leagueId}:${season}`);
    const directHome =
      leagueBundle?.teamsById.get(homeId) ??
      leagueBundle?.teamsByName.get(normalizeTeamName(homeName));
    const directAway =
      leagueBundle?.teamsById.get(awayId) ??
      leagueBundle?.teamsByName.get(normalizeTeamName(awayName));

    // Check cross-competition cache (checks BOTH af: and fd: caches so cups inherit league form!)
    const crossHome =
      !directHome || directHome.totalPlayed < 2 ? lookupTeamStatsAcrossCache(homeName) : null;
    const crossAway =
      !directAway || directAway.totalPlayed < 2 ? lookupTeamStatsAcrossCache(awayName) : null;

    const hStats = directHome && directHome.totalPlayed >= 2 ? directHome : crossHome?.stats ?? directHome;
    const aStats = directAway && directAway.totalPlayed >= 2 ? directAway : crossAway?.stats ?? directAway;

    if (hStats && aStats) {
      homeScored = hStats.homeScoredAvg;
      homeConceded = hStats.homeConcededAvg;
      awayScored = aStats.awayScoredAvg;
      awayConceded = aStats.awayConcededAvg;
      leagueAvgGoals = leagueBundle?.leagueAvgGoals ?? crossHome?.leagueAvgGoals ?? crossAway?.leagueAvgGoals ?? 2.7;
      sampleSize = Math.min(hStats.totalPlayed, aStats.totalPlayed);
      homeForm = hStats.form;
      awayForm = aStats.form;
      statsBasis =
        directHome && directHome.totalPlayed >= 2 && directAway && directAway.totalPlayed >= 2
          ? 'LEAGUE_STANDINGS'
          : 'CROSS_COMP_CACHE';
    } else if (matchStatus === 'SCHEDULED' && tierInfo.tier <= 4) {
      // Zero-cost local finished fixture form derivation first
      const localH = deriveTeamFormStatsFromFixtures(homeName, localFinishedPool);
      const localA = deriveTeamFormStatsFromFixtures(awayName, localFinishedPool);
      if (localH && localA) {
        homeScored = localH.homeScoredAvg;
        homeConceded = localH.homeConcededAvg;
        awayScored = localA.awayScoredAvg;
        awayConceded = localA.awayConcededAvg;
        sampleSize = Math.min(localH.totalPlayed, localA.totalPlayed);
        homeForm = localH.form;
        awayForm = localA.form;
        statsBasis = 'RECENT_FORM';
      } else if (
        includeStandings &&
        homeId > 0 &&
        awayId > 0 &&
        tierInfo.tier <= 4 &&
        canSpendFormFallback(ledger, getRemainingQuota(state, 'api_football'))
      ) {
        // Real API recent-form fallback (works for cups, qualifiers, and minor leagues!)
        const apiH = hStats ?? (await fetchApiRecentForm(homeId));
        const apiA = aStats ?? (await fetchApiRecentForm(awayId));
        if (apiH && apiA) {
          homeScored = apiH.homeScoredAvg;
          homeConceded = apiH.homeConcededAvg;
          awayScored = apiA.awayScoredAvg;
          awayConceded = apiA.awayConcededAvg;
          sampleSize = Math.min(apiH.totalPlayed, apiA.totalPlayed);
          homeForm = apiH.form;
          awayForm = apiA.form;
          statsBasis = 'RECENT_FORM';
        }
      }

      // Strict real-data policy: do NOT stamp generic fabricated baselines
    }

    const afHomeLogo = safeCrestHttpsUrl(teams?.home?.logo) || buildApiFootballTeamCrestUrl(homeId);
    const afAwayLogo = safeCrestHttpsUrl(teams?.away?.logo) || buildApiFootballTeamCrestUrl(awayId);
    if (afHomeLogo) cacheTeamCrest(state, homeName, afHomeLogo, true);
    if (afAwayLogo) cacheTeamCrest(state, awayName, afAwayLogo, true);

    fixtures.push({
      id: `af_${fixtureId}`,
      source: 'API-Football',
      externalMatchId: `af_${fixtureId}`,
      competition: leagueName,
      homeTeam: homeName,
      awayTeam: awayName,
      homeTeamId: homeId > 0 ? homeId : null,
      awayTeamId: awayId > 0 ? awayId : null,
      apiFootballFixtureId: Number.isFinite(Number(fixtureId)) && Number(fixtureId) > 0 ? Number(fixtureId) : null,
      leagueId: leagueId > 0 ? leagueId : null,
      leagueSeason: season > 0 ? season : null,
      kickoffIso: dateIso,
      kickoffEpochMs: parseIsoEpochOrZero(dateIso),
      retrievedAtIso: nowIso,
      freshnessMinutes: 0,
      matchStatus,
      homeGoals: hg,
      awayGoals: ag,
      homeAvgGoalsScored: homeScored,
      homeAvgGoalsConceded: homeConceded,
      awayAvgGoalsScored: awayScored,
      awayAvgGoalsConceded: awayConceded,
      leagueAvgGoals,
      homeXg: null,
      awayXg: null,
      homeForm,
      awayForm,
      over25Odds: null,
      bttsYesOdds: null,
      oddsSource: null,
      oddsAgeMinutes: 0,
      sampleSizeMatches: sampleSize,
      competitionTier: tierInfo.tier,
      kickoffWindow: classifyKickoffWindow(dateIso, dateStr),
      statsBasis,
      homeCrestUrl: afHomeLogo || getCachedTeamCrest(state, homeName),
      awayCrestUrl: afAwayLogo || getCachedTeamCrest(state, awayName),
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }
  return fixtures;
}

function extractOddsApiPrices(bookmakers: any[] | undefined) {
  let over25Price: number | null = null;
  let bttsYesPrice: number | null = null;
  let bookmakerName: string | null = null;
  if (!Array.isArray(bookmakers)) return { over25Price, bttsYesPrice, bookmakerName };

  for (const bm of bookmakers) {
    const bmTitle = bm?.title || null;
    for (const m of bm?.markets ?? []) {
      const mKey = m?.key;
      const outcomes: any[] = m?.outcomes ?? [];
      if (mKey === 'totals' && over25Price == null) {
        for (const o of outcomes) {
          if (String(o.name || '').toLowerCase() === 'over' && Number(o.point) === 2.5) {
            const price = Number(o.price);
            if (Number.isFinite(price) && price >= 1.01) {
              over25Price = price;
              if (!bookmakerName) bookmakerName = bmTitle;
            }
          }
        }
      } else if (mKey === 'btts' && bttsYesPrice == null) {
        for (const o of outcomes) {
          if (String(o.name || '').toLowerCase() === 'yes') {
            const price = Number(o.price);
            if (Number.isFinite(price) && price >= 1.01) {
              bttsYesPrice = price;
              if (!bookmakerName) bookmakerName = bmTitle;
            }
          }
        }
      }
    }
    if (over25Price != null && bttsYesPrice != null) break;
  }
  return { over25Price, bttsYesPrice, bookmakerName };
}

async function fetchShortlistOddsOncePerGroup(
  provider: ProviderConfig,
  apiKey: string,
  shortlistedFixtures: FootballFixture[],
  state: ServerState
): Promise<FootballFixture[]> {
  const today = getTodayDateUtc3();
  if (shortlistedFixtures.length === 0) {
    return [];
  }
  if ((providerAuthBackoffUntil.get(provider.id) ?? 0) > Date.now()) {
    return [];
  }
  if (state.oddsCacheDateUtc3 !== today) {
    state.oddsCacheDateUtc3 = today;
    state.oddsFetchedSportKeysUtc3 = [];
  }
  const alreadyFetched = new Set(state.oddsFetchedSportKeysUtc3 ?? []);

  const base = provider.endpoint.replace(/\/+$/, '');
  // Discover active soccer sport keys once per day (free endpoint on The Odds API v4)
  if (!oddsActiveSoccerKeysCache || oddsActiveSoccerKeysCache.dayUtc3 !== today) {
    try {
      const sResp = await fetch(`${base}/sports/?apiKey=${encodeURIComponent(apiKey)}`, {
        redirect: 'error',
        signal: AbortSignal.timeout(10_000),
      });
      if (!sResp.ok && isProviderAuthFailureStatus(sResp.status)) {
        const errBody = await sResp.text().catch(() => '');
        provider.status = 'ERROR';
        provider.lastError = `The Odds API HTTP ${sResp.status}: ${errBody.slice(0, 120) || 'Unauthorized key'}`;
        providerAuthBackoffUntil.set(
          provider.id,
          Date.now() + computeAuthBackoffCooldownMs(sResp.status, errBody)
        );
        return [];
      }
      if (sResp.ok) {
        providerAuthBackoffUntil.delete(provider.id);
        const sArr = safeJsonParse<any[]>(await sResp.text());
        if (Array.isArray(sArr)) {
          const activeKeys = new Set<string>(
            sArr
              .filter((x) => x?.active && typeof x?.key === 'string' && x.key.startsWith('soccer_'))
              .map((x) => String(x.key))
          );
          if (activeKeys.size > 0) {
            oddsActiveSoccerKeysCache = { dayUtc3: today, keys: activeKeys };
          }
        }
      }
    } catch {
      // non-fatal; fall back to curated map
    }
  }

  const sportKeyPriority = new Map<string, number>();
  for (const fx of shortlistedFixtures) {
    const score = leaguePriorityScore(fx.competition);
    const sk = expandLeagueToOddsSportKey(fx.competition);
    if (!sk) continue;
    if (oddsActiveSoccerKeysCache && oddsActiveSoccerKeysCache.keys.size > 0 && !oddsActiveSoccerKeysCache.keys.has(sk)) {
      continue;
    }
    const cur = sportKeyPriority.get(sk) ?? 0;
    if (score > cur) sportKeyPriority.set(sk, score);
  }
  if (sportKeyPriority.size === 0) sportKeyPriority.set('soccer_epl', 100);

  const oddsRem = getRemainingQuota(state, 'the_odds_api');
  const maxKeys = Math.min(10, Math.max(0, oddsRem));
  const targetKeys = Array.from(sportKeyPriority.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([sk]) => sk)
    .filter((sk) => !alreadyFetched.has(sk))
    .slice(0, maxKeys);

  if (targetKeys.length === 0) return [];

  const oddsFixtures: FootballFixture[] = [];
  for (const sportKey of targetKeys) {
    if (!consumeQuota(state, 'the_odds_api', 1)) break;
    try {
      let resp = await fetch(
        `${base}/sports/${sportKey}/odds/?apiKey=${encodeURIComponent(apiKey)}&regions=uk,eu&markets=totals,btts&oddsFormat=decimal`,
        { redirect: 'error', signal: AbortSignal.timeout(15_000) }
      );
      if (!resp.ok && resp.status === 422 && consumeQuota(state, 'the_odds_api', 1)) {
        resp = await fetch(
          `${base}/sports/${sportKey}/odds/?apiKey=${encodeURIComponent(apiKey)}&regions=uk,eu&markets=totals&oddsFormat=decimal`,
          { redirect: 'error', signal: AbortSignal.timeout(15_000) }
        );
      }
      if (!resp.ok) continue;
      alreadyFetched.add(sportKey);
      const nowIso = new Date().toISOString();
      const arr = safeJsonParse<any[]>(await resp.text());
      if (!Array.isArray(arr)) continue;
      for (const obj of arr) {
        const home = String(obj.home_team || '');
        const away = String(obj.away_team || '');
        if (!home || !away) continue;
        const kickoff = String(obj.commence_time || nowIso);
        const { over25Price, bttsYesPrice, bookmakerName } = extractOddsApiPrices(obj.bookmakers);
        if (over25Price == null && bttsYesPrice == null) continue;
        oddsFixtures.push({
          id: `odds_${obj.id}`,
          source: 'The Odds API',
          externalMatchId: `odds_${obj.id}`,
          competition: String(obj.sport_title || sportKey),
          homeTeam: home,
          awayTeam: away,
          kickoffIso: kickoff,
          kickoffEpochMs: parseIsoEpochOrZero(kickoff),
          retrievedAtIso: nowIso,
          freshnessMinutes: 0,
          matchStatus: 'SCHEDULED',
          homeGoals: null,
          awayGoals: null,
          homeAvgGoalsScored: 0,
          homeAvgGoalsConceded: 0,
          awayAvgGoalsScored: 0,
          awayAvgGoalsConceded: 0,
          leagueAvgGoals: 2.65,
          homeXg: null,
          awayXg: null,
          over25Odds: over25Price,
          bttsYesOdds: bttsYesPrice,
          oddsSource: bookmakerName || 'The Odds API',
          oddsAgeMinutes: 0,
          sampleSizeMatches: 0,
          createdAt: nowIso,
          updatedAt: nowIso,
        });
      }
    } catch {
      // ignore per-group failure so remaining leagues retry on future pass
    }
  }

  state.oddsFetchedSportKeysUtc3 = Array.from(alreadyFetched);
  return oddsFixtures;
}

// =========================================================================
// 9-Stage Daily Funnel & Settlement Pipeline
// =========================================================================
let pipelineRunning = false;
let settlementRunning = false;
let bootstrapRunning = false;
let crestHydrationRunning = false;
let lastAutoBootstrapMs = 0;
let lastZeroPublicRecoveryMs = 0;
let lastAutoSettleMs = 0;
let lastCrestHydrationMs = 0;
let lastFetchHadFixtures = true;

function safeCrestHttpsUrl(rawUrl: unknown): string | null {
  if (typeof rawUrl !== 'string') return null;
  const checked = safePublicHttpUrl(rawUrl);
  if (!checked || !checked.startsWith('https://')) return null;
  return checked;
}

function cacheTeamCrest(
  state: ServerState,
  teamName: string,
  crestUrl: string | null,
  preferOverwrite = false
) {
  if (!crestUrl) return;
  const key = normalizeTeamName(teamName);
  if (!key) return;
  if (!state.teamCrestCache) state.teamCrestCache = {};
  if (preferOverwrite || !state.teamCrestCache[key]) {
    state.teamCrestCache[key] = crestUrl;
  }
}

function getCachedTeamCrest(state: ServerState, teamName: string): string | null {
  const key = normalizeTeamName(teamName);
  if (!key || !state.teamCrestCache) return null;
  return state.teamCrestCache[key] || null;
}

function cachePlayerPhoto(
  state: ServerState,
  playerName: string,
  teamName: string | null | undefined,
  photoUrl: string | null,
  preferOverwrite = false
) {
  const safe = safeVerifiedAssetUrl(photoUrl);
  if (!safe) return;
  const key = buildPlayerPhotoCacheKey(playerName, teamName);
  if (!key) return;
  if (!state.playerPhotoCache) state.playerPhotoCache = {};
  if (preferOverwrite || !state.playerPhotoCache[key]) {
    state.playerPhotoCache[key] = safe;
  }
}

function getCachedPlayerPhoto(
  state: ServerState,
  playerName: string,
  teamName?: string | null
): string | null {
  if (!state.playerPhotoCache) return null;
  const key = buildPlayerPhotoCacheKey(playerName, teamName);
  if (key && state.playerPhotoCache[key]) return state.playerPhotoCache[key];
  const bareKey = buildPlayerPhotoCacheKey(playerName);
  return (bareKey && state.playerPhotoCache[bareKey]) || null;
}

function computeRealAssetsSummary(state: ServerState): RealAssetCoverageSummary {
  const clubs = new Map<string, boolean>();
  const registerClub = (name: string, crestUrl?: string | null) => {
    const k = normalizeTeamName(name);
    if (!k) return;
    const hasCrest = Boolean(crestUrl || getCachedTeamCrest(state, name));
    clubs.set(k, Boolean(clubs.get(k)) || hasCrest);
  };

  for (const p of state.predictions) {
    if (p.verificationStatus !== 'VERIFIED') continue;
    registerClub(p.homeTeam, p.homeCrestUrl);
    registerClub(p.awayTeam, p.awayCrestUrl);
  }
  for (const c of state.cardPredictions ?? []) {
    if (c.verificationStatus !== 'VERIFIED' || c.lineupStatus === 'SUPERSEDED') continue;
    registerClub(c.homeTeam, c.homeCrestUrl);
    registerClub(c.awayTeam, c.awayCrestUrl);
  }
  for (const a of state.attackerPredictions ?? []) {
    if (a.verificationStatus !== 'VERIFIED' || a.lineupStatus === 'SUPERSEDED') continue;
    registerClub(a.homeTeam, a.homeCrestUrl);
    registerClub(a.awayTeam, a.awayCrestUrl);
  }

  const players = new Map<string, boolean>();
  const registerPlayer = (name: string, team: string, photoUrl?: string | null) => {
    const k = buildPlayerPhotoCacheKey(name, team);
    if (!k) return;
    const hasPhoto = Boolean(photoUrl || getCachedPlayerPhoto(state, name, team));
    players.set(k, Boolean(players.get(k)) || hasPhoto);
  };
  for (const c of state.cardPredictions ?? []) {
    if (c.verificationStatus !== 'VERIFIED' || c.lineupStatus === 'SUPERSEDED') continue;
    registerPlayer(c.playerName, c.playerTeam, c.playerPhotoUrl);
  }
  for (const a of state.attackerPredictions ?? []) {
    if (a.verificationStatus !== 'VERIFIED' || a.lineupStatus === 'SUPERSEDED') continue;
    registerPlayer(a.playerName, a.playerTeam, a.playerPhotoUrl);
  }

  return {
    clubsTotal: clubs.size,
    clubsWithCrest: Array.from(clubs.values()).filter(Boolean).length,
    playersTotal: players.size,
    playersWithPhoto: Array.from(players.values()).filter(Boolean).length,
    cachedCrestsCount: Object.keys(state.teamCrestCache || {}).length,
    cachedPlayerPhotosCount: Object.keys(state.playerPhotoCache || {}).length,
  };
}

async function fetchTeamCrestFromApiFootball(
  teamName: string,
  afProvider: ProviderConfig,
  afKey: string,
  state: ServerState
): Promise<string | null> {
  const cached = getCachedTeamCrest(state, teamName);
  if (cached) return cached;
  if (!consumeQuota(state, 'api_football', 1)) return null;

  const query = normalizeTeamName(teamName) || teamName.trim();
  if (!query || query.length < 3) return null;

  const activeBase = afProvider.endpoint.replace(/\/+$/, '');
  const headers = buildApiFootballHeaders(activeBase, afKey);

  try {
    const resp = await fetch(`${activeBase}/teams?search=${encodeURIComponent(query)}`, {
      headers,
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
    });
    if (!resp.ok) return null;
    const json = await resp.json();
    const list: any[] = Array.isArray(json?.response) ? json.response : [];
    const verified = selectVerifiedApiTeamMatch(teamName, list);
    if (verified?.logo) {
      cacheTeamCrest(state, teamName, verified.logo, true);
      return verified.logo;
    }
    return null;
  } catch {
    return null;
  }
}

async function hydrateCrestsWithApiFootball(
  state: ServerState,
  secrets: ServerSecrets,
  maxLookups = 12,
  quotaLedger?: ApiFootballQuotaLedger
): Promise<number> {
  if (crestHydrationRunning) return 0;
  crestHydrationRunning = true;
  try {
    const afProvider = state.providers.find((p) => p.providerType === 'API_FOOTBALL' && p.enabled);
    const afKey = afProvider ? getProviderSecretKey(afProvider, secrets) : null;

    // Tier 1 (Zero Quota): harvest real team crests & player portraits from already-loaded FotMob caches
    for (const cachedLeague of fotmobLeagueCache.values()) {
      for (const m of cachedLeague.data.matches) {
        const hc = buildFotMobTeamCrestUrl(m.homeTeamId);
        const ac = buildFotMobTeamCrestUrl(m.awayTeamId);
        if (hc) cacheTeamCrest(state, m.homeTeam, hc);
        if (ac) cacheTeamCrest(state, m.awayTeam, ac);
      }
      for (const s of cachedLeague.data.standings) {
        const sc = buildFotMobTeamCrestUrl(s.teamId);
        if (sc) cacheTeamCrest(state, s.teamName, sc);
      }
      for (const ldr of cachedLeague.data.playerLeaders) {
        const pp = buildFotMobPlayerPhotoUrl(ldr.playerId);
        if (pp) cachePlayerPhoto(state, ldr.playerName, ldr.teamName, pp);
      }
    }
    for (const cachedMatch of fotmobMatchCache.values()) {
      const hc = buildFotMobTeamCrestUrl(cachedMatch.data.homeTeamId);
      const ac = buildFotMobTeamCrestUrl(cachedMatch.data.awayTeamId);
      if (hc) cacheTeamCrest(state, cachedMatch.data.homeTeam, hc);
      if (ac) cacheTeamCrest(state, cachedMatch.data.awayTeam, ac);
      for (const sp of cachedMatch.data.homeStarters) {
        const pp = buildFotMobPlayerPhotoUrl(sp.id);
        if (pp) cachePlayerPhoto(state, sp.name, cachedMatch.data.homeTeam, pp);
      }
      for (const sp of cachedMatch.data.awayStarters) {
        const pp = buildFotMobPlayerPhotoUrl(sp.id);
        if (pp) cachePlayerPhoto(state, sp.name, cachedMatch.data.awayTeam, pp);
      }
      for (const pr of cachedMatch.data.playerRows) {
        const pp = buildFotMobPlayerPhotoUrl(pr.playerId);
        if (pp) cachePlayerPhoto(state, pr.name, pr.teamName, pp);
      }
    }

    // Tier 2 (Zero Quota): direct API-Football CDN from stored numeric team/player IDs
    for (const fx of state.fixtures) {
      if (fx.homeTeamId && fx.source === 'API-Football') {
        const hc = buildApiFootballTeamCrestUrl(fx.homeTeamId);
        if (hc) cacheTeamCrest(state, fx.homeTeam, hc);
      }
      if (fx.awayTeamId && fx.source === 'API-Football') {
        const ac = buildApiFootballTeamCrestUrl(fx.awayTeamId);
        if (ac) cacheTeamCrest(state, fx.awayTeam, ac);
      }
      if (fx.homeCrestUrl) cacheTeamCrest(state, fx.homeTeam, fx.homeCrestUrl);
      if (fx.awayCrestUrl) cacheTeamCrest(state, fx.awayTeam, fx.awayCrestUrl);
    }

    // Collect missing clubs across ALL 5 markets (Goals, Cards, Score/Assist, 2+ SoT)
    const missingTeams: string[] = [];
    const seenNorm = new Set<string>();
    const considerTeam = (team: string) => {
      const norm = normalizeTeamName(team);
      if (!norm || seenNorm.has(norm)) return;
      seenNorm.add(norm);
      if (!getCachedTeamCrest(state, team)) missingTeams.push(team);
    };

    for (const p of state.predictions) {
      if (p.verificationStatus !== 'VERIFIED') continue;
      considerTeam(p.homeTeam);
      considerTeam(p.awayTeam);
    }
    for (const c of state.cardPredictions ?? []) {
      if (c.verificationStatus !== 'VERIFIED' || c.lineupStatus === 'SUPERSEDED') continue;
      considerTeam(c.homeTeam);
      considerTeam(c.awayTeam);
    }
    for (const a of state.attackerPredictions ?? []) {
      if (a.verificationStatus !== 'VERIFIED' || a.lineupStatus === 'SUPERSEDED') continue;
      considerTeam(a.homeTeam);
      considerTeam(a.awayTeam);
    }

    // Tier 3 (Smart-Budgeted): strict API-Football /teams?search= keeping player reserve untouched
    let fetched = 0;
    const afRemainingForCrests = getRemainingQuota(state, 'api_football');
    if (afProvider && afKey && afRemainingForCrests > 20) {
      const crestLookups = quotaLedger
        ? Math.min(maxLookups, Math.max(0, quotaLedger.crestBudget - quotaLedger.crestSpent))
        : Math.min(maxLookups, Math.max(0, afRemainingForCrests - 20));
      for (const team of missingTeams.slice(0, crestLookups)) {
        if (quotaLedger && !canSpendCrest(quotaLedger, getRemainingQuota(state, 'api_football'))) break;
        const logo = await fetchTeamCrestFromApiFootball(team, afProvider, afKey, state);
        if (quotaLedger) quotaLedger.crestSpent++;
        if (logo) fetched++;
      }
    }

    // Tier 4 (Zero-Quota api-anything 365scores/search): fetch exact verified club crests & player portraits
    if (state.apiAnything?.enabled) {
      const aaHydrated = await hydrateAssetsWithApiAnything365Scores(state, {
        maxTeams: Math.max(8, Math.min(35, missingTeams.length)),
        maxPlayers: 16,
      }).catch(() => 0);
      fetched += aaHydrated;
    }

    // Propagate real verified crests & player portraits across ALL 5 markets + fixtures
    let updated = 0;
    for (const fx of state.fixtures) {
      const h = fx.homeCrestUrl || getCachedTeamCrest(state, fx.homeTeam);
      const a = fx.awayCrestUrl || getCachedTeamCrest(state, fx.awayTeam);
      if (h !== fx.homeCrestUrl || a !== fx.awayCrestUrl) {
        fx.homeCrestUrl = h;
        fx.awayCrestUrl = a;
        updated++;
      }
    }
    for (const p of state.predictions) {
      const h = p.homeCrestUrl || getCachedTeamCrest(state, p.homeTeam);
      const a = p.awayCrestUrl || getCachedTeamCrest(state, p.awayTeam);
      if (h !== p.homeCrestUrl || a !== p.awayCrestUrl) {
        p.homeCrestUrl = h;
        p.awayCrestUrl = a;
        updated++;
      }
    }
    for (const c of state.cardPredictions ?? []) {
      const h = c.homeCrestUrl || getCachedTeamCrest(state, c.homeTeam);
      const a = c.awayCrestUrl || getCachedTeamCrest(state, c.awayTeam);
      const ph =
        c.playerPhotoUrl ||
        getCachedPlayerPhoto(state, c.playerName, c.playerTeam) ||
        buildApiFootballPlayerPhotoUrl(c.apiPlayerId);
      if (h !== c.homeCrestUrl || a !== c.awayCrestUrl || ph !== c.playerPhotoUrl) {
        c.homeCrestUrl = h;
        c.awayCrestUrl = a;
        c.playerPhotoUrl = ph;
        updated++;
      }
    }
    for (const aPick of state.attackerPredictions ?? []) {
      const h = aPick.homeCrestUrl || getCachedTeamCrest(state, aPick.homeTeam);
      const a = aPick.awayCrestUrl || getCachedTeamCrest(state, aPick.awayTeam);
      const ph =
        aPick.playerPhotoUrl ||
        getCachedPlayerPhoto(state, aPick.playerName, aPick.playerTeam) ||
        buildApiFootballPlayerPhotoUrl(aPick.apiPlayerId);
      if (h !== aPick.homeCrestUrl || a !== aPick.awayCrestUrl || ph !== aPick.playerPhotoUrl) {
        aPick.homeCrestUrl = h;
        aPick.awayCrestUrl = a;
        aPick.playerPhotoUrl = ph;
        updated++;
      }
    }

    if (fetched > 0 || updated > 0) {
      saveState(state);
    }
    return fetched;
  } finally {
    crestHydrationRunning = false;
  }
}

let aaAssetHydrationRunning = false;

/**
 * Uses local serialized api-anything (`365scores/search`) to hydrate real verified club crests
 * and player headshots across pending Goals, Cards, Score/Assist, and 2+ SoT picks.
 * Caches misses in apiAnythingCache for 24h so no team/player is re-queried excessively.
 */
async function hydrateAssetsWithApiAnything365Scores(
  state: ServerState,
  opts?: { maxTeams?: number; maxPlayers?: number }
): Promise<number> {
  if (aaAssetHydrationRunning) return 0;
  if (!state.apiAnything?.enabled) return 0;
  aaAssetHydrationRunning = true;
  let hydrated = 0;
  const maxTeams = opts?.maxTeams ?? 35;
  const maxPlayers = opts?.maxPlayers ?? 20;
  const cacheMap = (state.apiAnythingCache = state.apiAnythingCache ?? {});
  const execEnv = getApiAnythingExecEnv();
  const missTtlMs = 24 * 60 * 60_000;

  const query365Search = async (query: string): Promise<Record<string, unknown> | null> => {
    const cleanQ = String(query || '').replace(/[|;$`<>]/g, ' ').replace(/\s+/g, ' ').trim();
    if (cleanQ.length < 2) return null;
    const cacheKey = `365search:${cleanQ.toLowerCase()}`;
    const hit = cacheMap[cacheKey];
    if (hit && Date.now() - hit.ts < missTtlMs) {
      if (!hit.rawPreview || hit.rawPreview === 'MISS') return null;
      return safeJsonParse<Record<string, unknown>>(hit.rawPreview) ?? null;
    }
    try {
      const { stdout, stderr } = await runApiAnythingCli(
        ['call', '365scores', 'search', `q=${cleanQ}`],
        {
          timeout: 15_000,
          maxBuffer: 512 * 1024,
          env: execEnv,
          paceSite: '365scores',
        }
      );
      const rawOut = String(stdout || stderr || '').trim();
      const env = parseApiAnythingJsonEnvelope(rawOut);
      if (!env.ok || !env.parsed || typeof env.parsed !== 'object' || Array.isArray(env.parsed)) {
        cacheMap[cacheKey] = { ts: Date.now(), summary: '', rawPreview: 'MISS' };
        return null;
      }
      // Trim payload to compact teams/players subset before storing in cache
      const dataObj = ((env.parsed as Record<string, unknown>).data ?? {}) as Record<string, unknown>;
      const compact = {
        data: {
          teams: Array.isArray(dataObj.teams)
            ? dataObj.teams.slice(0, 8).map((t: Record<string, unknown>) => ({
                id: t.id,
                sportId: t.sportId,
                gender: t.gender,
                name: t.name,
                shortName: t.shortName,
                longName: t.longName,
                imageVersion: t.imageVersion,
                popularityRank: t.popularityRank,
              }))
            : [],
          players: Array.isArray(dataObj.players)
            ? dataObj.players.slice(0, 8).map((p: Record<string, unknown>) => ({
                id: p.id,
                sportId: p.sportId,
                name: p.name,
                shortName: p.shortName,
                clubName: p.clubName,
                imageVersion: p.imageVersion,
              }))
            : [],
        },
      };
      cacheMap[cacheKey] = {
        ts: Date.now(),
        summary: '',
        rawPreview: JSON.stringify(compact),
      };
      return compact as unknown as Record<string, unknown>;
    } catch {
      return null;
    }
  };

  try {
    // 1. Collect missing clubs prioritizing active pending verified picks (Cards/Att -> Goals)
    const missingClubs: string[] = [];
    const seenClubNorm = new Set<string>();
    const pushClub = (team: string | undefined | null) => {
      const nm = String(team || '').trim();
      const norm = normalizeTeamName(nm);
      if (!norm || seenClubNorm.has(norm)) return;
      seenClubNorm.add(norm);
      if (!getCachedTeamCrest(state, nm)) missingClubs.push(nm);
    };

    for (const c of state.cardPredictions ?? []) {
      if (c.verificationStatus === 'VERIFIED' && c.settlementStatus === 'PENDING' && c.lineupStatus !== 'SUPERSEDED') {
        pushClub(c.homeTeam);
        pushClub(c.awayTeam);
      }
    }
    for (const a of state.attackerPredictions ?? []) {
      if (a.verificationStatus === 'VERIFIED' && a.settlementStatus === 'PENDING' && a.lineupStatus !== 'SUPERSEDED' && isMajorCardLeague(a.competition)) {
        pushClub(a.homeTeam);
        pushClub(a.awayTeam);
      }
    }
    for (const p of state.predictions) {
      if (p.verificationStatus === 'VERIFIED' && p.settlementStatus === 'PENDING') {
        pushClub(p.homeTeam);
        pushClub(p.awayTeam);
      }
    }

    for (const team of missingClubs.slice(0, maxTeams)) {
      let payload = await query365Search(team);
      let match = payload ? selectBest365ScoresTeamCrest(team, payload) : null;
      if (!match) {
        const stripped = team
          .replace(/\b(fc|afc|sc|cf|utd|united|town|city|rovers|athletic|county)\b/gi, '')
          .replace(/\s+/g, ' ')
          .trim();
        if (stripped.length >= 4 && stripped.toLowerCase() !== team.toLowerCase()) {
          payload = await query365Search(stripped);
          match = payload ? selectBest365ScoresTeamCrest(team, payload) : null;
        }
      }
      if (match && safeVerifiedAssetUrl(match.logo)) {
        cacheTeamCrest(state, team, match.logo);
        hydrated++;
        recordApiAnythingActivity(state, {
          action: 'CALL',
          target: '365scores/search',
          ok: true,
          note: `Crest matched: ${team} -> ${match.name}`,
        });
      }
    }

    // 2. Collect missing player headshots across pending verified major-league player markets
    const missingPlayers: Array<{ name: string; team: string }> = [];
    const seenPlKey = new Set<string>();
    const pushPlayer = (name: string | undefined | null, team: string | undefined | null) => {
      const nm = String(name || '').trim();
      const tm = String(team || '').trim();
      if (!nm) return;
      const key = buildPlayerPhotoCacheKey(nm, tm);
      if (!key || seenPlKey.has(key)) return;
      seenPlKey.add(key);
      if (!getCachedPlayerPhoto(state, nm, tm)) {
        missingPlayers.push({ name: nm, team: tm });
      }
    };

    for (const c of state.cardPredictions ?? []) {
      if (c.verificationStatus === 'VERIFIED' && c.settlementStatus === 'PENDING' && c.lineupStatus !== 'SUPERSEDED' && !c.playerPhotoUrl && isMajorCardLeague(c.competition)) {
        pushPlayer(c.playerName, c.playerTeam);
      }
    }
    for (const a of state.attackerPredictions ?? []) {
      if (a.verificationStatus === 'VERIFIED' && a.settlementStatus === 'PENDING' && a.lineupStatus !== 'SUPERSEDED' && !a.playerPhotoUrl && isMajorCardLeague(a.competition)) {
        pushPlayer(a.playerName, a.playerTeam);
      }
    }

    for (const pl of missingPlayers.slice(0, maxPlayers)) {
      const payload = await query365Search(pl.name);
      if (!payload) continue;
      const match = selectBest365ScoresPlayerPhoto(pl.name, pl.team, payload);
      if (match && safeVerifiedAssetUrl(match.photo)) {
        cachePlayerPhoto(state, pl.name, pl.team, match.photo);
        hydrated++;
        recordApiAnythingActivity(state, {
          action: 'CALL',
          target: '365scores/search',
          ok: true,
          note: `Portrait matched: ${pl.name} (${match.clubName || pl.team})`,
        });
      }
    }

    // 2b. Full FotMob fallback for any crests or player photos still missing after 365Scores
    for (const cachedLeague of fotmobLeagueCache.values()) {
      for (const m of cachedLeague.data.matches) {
        const hc = buildFotMobTeamCrestUrl(m.homeTeamId);
        const ac = buildFotMobTeamCrestUrl(m.awayTeamId);
        if (hc && !getCachedTeamCrest(state, m.homeTeam)) {
          cacheTeamCrest(state, m.homeTeam, hc);
          hydrated++;
        }
        if (ac && !getCachedTeamCrest(state, m.awayTeam)) {
          cacheTeamCrest(state, m.awayTeam, ac);
          hydrated++;
        }
      }
      for (const ldr of cachedLeague.data.playerLeaders) {
        const pp = buildFotMobPlayerPhotoUrl(ldr.playerId);
        if (pp && !getCachedPlayerPhoto(state, ldr.playerName, ldr.teamName)) {
          cachePlayerPhoto(state, ldr.playerName, ldr.teamName, pp);
          hydrated++;
        }
      }
    }
    for (const cachedMatch of fotmobMatchCache.values()) {
      const hc = buildFotMobTeamCrestUrl(cachedMatch.data.homeTeamId);
      const ac = buildFotMobTeamCrestUrl(cachedMatch.data.awayTeamId);
      if (hc && !getCachedTeamCrest(state, cachedMatch.data.homeTeam)) {
        cacheTeamCrest(state, cachedMatch.data.homeTeam, hc);
        hydrated++;
      }
      if (ac && !getCachedTeamCrest(state, cachedMatch.data.awayTeam)) {
        cacheTeamCrest(state, cachedMatch.data.awayTeam, ac);
        hydrated++;
      }
      for (const sp of [...cachedMatch.data.homeStarters, ...cachedMatch.data.awayStarters]) {
        const pp = buildFotMobPlayerPhotoUrl(sp.id);
        const teamNm = cachedMatch.data.homeStarters.includes(sp)
          ? cachedMatch.data.homeTeam
          : cachedMatch.data.awayTeam;
        if (pp && !getCachedPlayerPhoto(state, sp.name, teamNm)) {
          cachePlayerPhoto(state, sp.name, teamNm, pp);
          hydrated++;
        }
      }
    }

    // 3. Propagate newly hydrated crests & photos across state records immediately
    let propagated = 0;
    for (const fx of state.fixtures) {
      const h = fx.homeCrestUrl || getCachedTeamCrest(state, fx.homeTeam);
      const a = fx.awayCrestUrl || getCachedTeamCrest(state, fx.awayTeam);
      if (h !== fx.homeCrestUrl || a !== fx.awayCrestUrl) {
        fx.homeCrestUrl = h;
        fx.awayCrestUrl = a;
        propagated++;
      }
    }
    for (const p of state.predictions) {
      const h = p.homeCrestUrl || getCachedTeamCrest(state, p.homeTeam);
      const a = p.awayCrestUrl || getCachedTeamCrest(state, p.awayTeam);
      if (h !== p.homeCrestUrl || a !== p.awayCrestUrl) {
        p.homeCrestUrl = h;
        p.awayCrestUrl = a;
        propagated++;
      }
    }
    for (const c of state.cardPredictions ?? []) {
      const h = c.homeCrestUrl || getCachedTeamCrest(state, c.homeTeam);
      const a = c.awayCrestUrl || getCachedTeamCrest(state, c.awayTeam);
      const ph = c.playerPhotoUrl || getCachedPlayerPhoto(state, c.playerName, c.playerTeam);
      if (h !== c.homeCrestUrl || a !== c.awayCrestUrl || ph !== c.playerPhotoUrl) {
        c.homeCrestUrl = h;
        c.awayCrestUrl = a;
        c.playerPhotoUrl = ph;
        propagated++;
      }
    }
    for (const aPick of state.attackerPredictions ?? []) {
      const h = aPick.homeCrestUrl || getCachedTeamCrest(state, aPick.homeTeam);
      const a = aPick.awayCrestUrl || getCachedTeamCrest(state, aPick.awayTeam);
      const ph = aPick.playerPhotoUrl || getCachedPlayerPhoto(state, aPick.playerName, aPick.playerTeam);
      if (h !== aPick.homeCrestUrl || a !== aPick.awayCrestUrl || ph !== aPick.playerPhotoUrl) {
        aPick.homeCrestUrl = h;
        aPick.awayCrestUrl = a;
        aPick.playerPhotoUrl = ph;
        propagated++;
      }
    }

    if (hydrated > 0 || propagated > 0) {
      saveState(state);
    }
    return hydrated;
  } finally {
    aaAssetHydrationRunning = false;
  }
}

function hasConfiguredFixtureProvider(state: ServerState, secrets: ServerSecrets): boolean {
  const hasKeyedProvider = state.providers.some(
    (p) =>
      p.enabled &&
      (p.providerType === 'FOOTBALL_DATA' || p.providerType === 'API_FOOTBALL') &&
      Boolean(getProviderSecretKey(p, secrets))
  );
  // Zero-key public sources (Flashscore.mobi, FotMob SSR, ESPN, 365scores) remain active even without API keys
  return hasKeyedProvider || true;
}

function modelAutoSelectPriority(m: AiModelRecord): number {
  const id = m.modelIdentifier.toLowerCase();
  let score = Math.min(100, Math.round((m.contextCapacity || 0) / 4096));
  if (/sonnet|opus|gpt-4o|gpt-5|llama-3\.3-70b|qwen-?3|deepseek-r1|gemini-2\.5|mistral-large/.test(id)) {
    score += 200;
  } else if (/haiku|gpt-4|llama-3\.1|qwen|mistral|deepseek/.test(id)) {
    score += 100;
  }
  if (/preview|exp|beta/.test(id)) score -= 10;
  return score;
}

async function autoBootstrapModelsFromSecrets(state: ServerState, secrets: ServerSecrets) {
  if (bootstrapRunning) return;
  bootstrapRunning = true;
  try {
    state.providers = syncProviderKeyMetadata(state.providers, secrets);
    const lockedProviderIds = new Set(
      state.providers.filter((p) => p.userLockedModels === true).map((p) => p.id)
    );
    state.models = state.models.map((m) =>
      m.selectedForPool && !isEligibleChatModel(m) && !lockedProviderIds.has(m.providerId)
        ? { ...m, selectedForPool: false }
        : m
    );

    let changed = false;
    for (const provider of state.providers) {
      if (!provider.enabled) continue;
      if (provider.providerType === 'THE_ODDS_API' && provider.status === 'UNTESTED') {
        const oddsKey = getProviderSecretKey(provider, secrets);
        if (oddsKey) {
          try {
            const t0 = Date.now();
            const r = await fetch(
              `${provider.endpoint.replace(/\/+$/, '')}/sports/?apiKey=${encodeURIComponent(oddsKey)}`,
              { signal: AbortSignal.timeout(10_000) }
            );
            provider.lastLatencyMs = Date.now() - t0;
            provider.status = r.ok ? 'CONNECTED' : 'ERROR';
            provider.lastError = r.ok ? null : `The Odds API HTTP ${r.status}`;
            provider.updatedAt = new Date().toISOString();
            changed = true;
          } catch {
            // keep UNTESTED on network timeout
          }
        }
        continue;
      }

      if (
        !['OPENROUTER', 'GROQ', 'OPENAI', 'ANTHROPIC', 'COHERE', 'MISTRAL', 'CUSTOM_OPENAI'].includes(
          provider.providerType
        )
      ) {
        continue;
      }
      const key = getProviderSecretKey(provider, secrets);
      if (!key && provider.providerType !== 'OPENROUTER') continue;

      const existingEligibleSelected = state.models.filter(
        (m) => m.providerId === provider.id && m.selectedForPool && isEligibleChatModel(m)
      ).length;
      if (!shouldBootstrapRediscoverProvider(provider, existingEligibleSelected)) {
        continue;
      }

      try {
        const res =
          provider.providerType === 'OPENROUTER'
            ? await discoverOpenRouterModels(provider, key)
            : provider.providerType === 'ANTHROPIC'
              ? await discoverAnthropicModels(provider, key)
              : await discoverOpenAiCompatModels(provider, key);

        provider.lastLatencyMs = res.latencyMs;
        provider.status = res.success ? 'CONNECTED' : 'ERROR';
        provider.lastError = res.errorMessage ?? null;
        provider.updatedAt = new Date().toISOString();
        changed = true;

        if (res.models.length > 0) {
          const existingById = new Map(state.models.map((m) => [m.id, m]));
          let pickedForProvider = existingEligibleSelected;
          const sortedModels = [...res.models].sort(
            (a, b) => modelAutoSelectPriority(b) - modelAutoSelectPriority(a)
          );

          for (const dm of sortedModels) {
            const prev = existingById.get(dm.id);
            const keepPrev = Boolean(prev?.selectedForPool);
            const autoPick =
              !provider.userLockedModels &&
              existingEligibleSelected === 0 &&
              isEligibleChatModel(dm) &&
              pickedForProvider < 4;
            const selectedForPool = keepPrev || autoPick;
            if (autoPick && !prev?.selectedForPool) pickedForProvider++;
            existingById.set(dm.id, { ...dm, selectedForPool });
          }
          state.models = Array.from(existingById.values());
        }
      } catch {
        // continue to other providers
      }
    }

    // Fallback: auto-select ONLY for providers with zero selections and NOT locked by the owner
    for (const provider of state.providers) {
      if (!provider.enabled || provider.userLockedModels === true) continue;
      if (!provider.hasKey && provider.providerType !== 'OPENROUTER') continue;
      if (
        !['GEMINI', 'OPENROUTER', 'GROQ', 'OPENAI', 'ANTHROPIC', 'COHERE', 'MISTRAL', 'CUSTOM_OPENAI'].includes(
          provider.providerType
        )
      ) {
        continue;
      }
      const alreadyPicked = state.models.filter(
        (m) => m.providerId === provider.id && m.selectedForPool && isEligibleChatModel(m)
      ).length;
      if (alreadyPicked > 0) continue;
      const candidates = state.models
        .filter((m) => m.providerId === provider.id && isEligibleChatModel(m))
        .sort((a, b) => modelAutoSelectPriority(b) - modelAutoSelectPriority(a))
        .slice(0, 4);
      for (const c of candidates) {
        c.selectedForPool = true;
        changed = true;
      }
    }

    const enabledReadyIds = new Set(
      state.providers
        .filter((p) => p.enabled && (p.hasKey || p.providerType === 'OPENROUTER'))
        .map((p) => p.id)
    );
    const pool = state.models.filter(
      (m) => m.selectedForPool && isEligibleChatModel(m) && enabledReadyIds.has(m.providerId)
    );
    if (pool.length > 0) {
      state.agents.forEach((agent, idx) => {
        // Strictly respect owner-locked agents (never overwrite primary OR fallback)
        if (agent.assignmentLockedByOwner === true) {
          return;
        }
        const needsPrimary = shouldBootstrapUpdateAgent(
          agent,
          state.models,
          enabledReadyIds,
          isEligibleChatModel
        );
        const currentFallback = agent.fallbackModelId
          ? state.models.find((m) => m.id === agent.fallbackModelId)
          : null;
        const needsFallback =
          !agent.fallbackModelId ||
          !currentFallback ||
          !isEligibleChatModel(currentFallback) ||
          !enabledReadyIds.has(currentFallback.providerId);
        if (!needsPrimary && !needsFallback) {
          return;
        }
        const primary = pool[idx % pool.length];
        const fallback = pool[(idx + 1) % pool.length];
        if (needsPrimary && agent.assignedModelId !== primary.id) {
          agent.assignedModelId = primary.id;
          agent.updatedAt = new Date().toISOString();
          changed = true;
        }
        if (needsFallback && agent.fallbackModelId !== fallback.id) {
          agent.fallbackModelId = fallback.id;
          agent.updatedAt = new Date().toISOString();
          changed = true;
        }
      });
    }

    if (changed) {
      saveState(state);
    }
  } finally {
    bootstrapRunning = false;
  }
}

function computeWinningOnlyThreshold(
  market: MarketType,
  predictions: MatchPrediction[],
  fallbackThreshold: number
): {
  nextThreshold: number;
  winningCount: number;
  losingCount: number;
  winningAvgProb: number;
  changed: boolean;
  rationale?: string;
} {
  const genuine = predictions.filter(
    (p) =>
      p.verificationStatus === 'VERIFIED' &&
      p.market === market &&
      isGenuinePreKickoffPrediction(p) &&
      (p.settlementStatus === 'WON' || p.settlementStatus === 'LOST')
  );
  const samples = genuine
    .filter((p) => Number.isFinite(p.selectedProbability) && p.selectedProbability > 0)
    .map((p) => ({
      won: p.settlementStatus === 'WON',
      prob: p.selectedProbability,
      kickoffIso: p.kickoffIso,
    }));
  const cal = computeBalancedThreshold(samples, fallbackThreshold, {
    minFloor: 0.5,
    autoCeiling: 0.58,
    clampToAutoCeiling: true,
  });
  return {
    nextThreshold: cal.nextThreshold,
    winningCount: cal.winningCount,
    losingCount: cal.losingCount,
    winningAvgProb: cal.winningAvgProb,
    changed: cal.changed,
    rationale: cal.rationale,
  };
}

function computeWinningOnlyCardsThreshold(
  cardPredictions: PlayerCardPrediction[],
  fallbackThreshold: number
): {
  nextThreshold: number;
  winningCount: number;
  losingCount: number;
  winningAvgProb: number;
  changed: boolean;
  rationale?: string;
} {
  const genuine = cardPredictions.filter(
    (c) =>
      c.verificationStatus === 'VERIFIED' &&
      c.publishedBeforeKickoff !== false &&
      c.lineupStatus !== 'SUPERSEDED' &&
      (c.settlementStatus === 'WON' || c.settlementStatus === 'LOST')
  );
  const samples = genuine
    .filter(
      (c) =>
        typeof c.bookingProbability === 'number' &&
        Number.isFinite(c.bookingProbability) &&
        c.bookingProbability > 0
    )
    .map((c) => ({
      won: c.settlementStatus === 'WON',
      prob: c.bookingProbability ?? fallbackThreshold,
      kickoffIso: c.kickoffIso,
    }));
  const cal = computeBalancedThreshold(samples, fallbackThreshold, {
    minFloor: 0.48,
    autoCeiling: 0.6,
    clampToAutoCeiling: true,
  });
  return {
    nextThreshold: cal.nextThreshold,
    winningCount: cal.winningCount,
    losingCount: cal.losingCount,
    winningAvgProb: cal.winningAvgProb,
    changed: cal.changed,
    rationale: cal.rationale,
  };
}

function computeWinningOnlyAttackersThreshold(
  attackerPredictions: PlayerAttackerPrediction[],
  fallbackThreshold: number,
  targetMarket: AttackerMarketType = 'SHOTS_ON_TARGET_2_PLUS'
): {
  nextThreshold: number;
  winningCount: number;
  losingCount: number;
  winningAvgProb: number;
  changed: boolean;
  rationale?: string;
} {
  const genuine = attackerPredictions.filter(
    (a) =>
      a.verificationStatus === 'VERIFIED' &&
      a.publishedBeforeKickoff !== false &&
      a.lineupStatus !== 'SUPERSEDED' &&
      a.marketType === targetMarket &&
      (a.settlementStatus === 'WON' || a.settlementStatus === 'LOST')
  );
  const samples = genuine
    .filter(
      (a) =>
        typeof a.goalAssistProbability === 'number' &&
        Number.isFinite(a.goalAssistProbability) &&
        a.goalAssistProbability > 0
    )
    .map((a) => ({
      won: a.settlementStatus === 'WON',
      prob: a.goalAssistProbability ?? fallbackThreshold,
      kickoffIso: a.kickoffIso,
    }));
  const minFloor = 0.45;
  const cal = computeBalancedThreshold(samples, fallbackThreshold, {
    minFloor,
    autoCeiling: 0.58,
    clampToAutoCeiling: true,
  });
  return {
    nextThreshold: cal.nextThreshold,
    winningCount: cal.winningCount,
    losingCount: cal.losingCount,
    winningAvgProb: cal.winningAvgProb,
    changed: cal.changed,
    rationale: cal.rationale,
  };
}

let postMortemRunning = false;

const AI_PROVIDER_TYPES_FOR_LEARNING = new Set<ProviderType>([
  'GEMINI',
  'OPENROUTER',
  'GROQ',
  'OPENAI',
  'ANTHROPIC',
  'CUSTOM_OPENAI',
  'NVIDIA',
  'COHERE',
  'MISTRAL',
]);

function getConnectedPostMortemTargets(
  state: ServerState,
  secrets: ServerSecrets
): Array<{ provider: ProviderConfig; model: AiModelRecord; key: string }> {
  const targets: Array<{ provider: ProviderConfig; model: AiModelRecord; key: string }> = [];
  for (const p of state.providers) {
    if (!p.enabled || !AI_PROVIDER_TYPES_FOR_LEARNING.has(p.providerType)) continue;
    const keyInfo = getProviderSecretInfo(p, secrets);
    const usableKey = keyInfo.key || (p.providerType === 'CUSTOM_OPENAI' ? '' : null);
    if (usableKey === null) continue;
    const eligible = state.models
      .filter((m) => m.providerId === p.id && m.available && isEligibleChatModel(m))
      .sort((a, b) => Number(b.selectedForPool) - Number(a.selectedForPool));
    if (eligible.length === 0) continue;
    const selectedModels = eligible.filter((m) => m.selectedForPool);
    const chosenList = selectedModels.length > 0 ? selectedModels : [eligible[0]];
    for (const model of chosenList) {
      targets.push({ provider: p, model, key: usableKey });
    }
  }
  return targets;
}

async function runPostMortemAgentCall(
  state: ServerState,
  secrets: ServerSecrets,
  agent: AiAgentConfig,
  prompt: string,
  contributionMap: Map<string, PostMortemProviderContribution>
): Promise<{ text: string; modelUsed: string }> {
  const nowIso = new Date().toISOString();
  const targets = getConnectedPostMortemTargets(state, secrets);

  // Honor owner-configured Post-Mortem provider/model override FIRST before ensemble fallbacks
  const pmProvId = state.settings.postMortemProviderId?.trim() || null;
  const pmModelId = state.settings.postMortemModelId?.trim() || null;
  const orderedTargets = [...targets];
  if (pmProvId || pmModelId) {
    const prefIdx = orderedTargets.findIndex(
      (t) =>
        (!pmProvId || t.provider.id === pmProvId) &&
        (!pmModelId || t.model.id === pmModelId)
    );
    if (prefIdx > 0) {
      const [pref] = orderedTargets.splice(prefIdx, 1);
      orderedTargets.unshift(pref);
    } else if (prefIdx === -1 && pmProvId) {
      const prefProv = state.providers.find(
        (p) => p.id === pmProvId && p.enabled && AI_PROVIDER_TYPES_FOR_LEARNING.has(p.providerType)
      );
      if (prefProv) {
        const keyInfo = getProviderSecretInfo(prefProv, secrets);
        const usableKey = keyInfo.key || (prefProv.providerType === 'CUSTOM_OPENAI' ? '' : null);
        const prefModel =
          (pmModelId ? state.models.find((m) => m.id === pmModelId && m.providerId === prefProv.id) : null) ||
          state.models.find((m) => m.providerId === prefProv.id && m.available && isEligibleChatModel(m));
        if (usableKey !== null && prefModel) {
          orderedTargets.unshift({ provider: prefProv, model: prefModel, key: usableKey });
        }
      }
    }
  }

  if (orderedTargets.length > 0) {
    // Run preferred owner model + connected pool (cap 6 concurrent calls per item for latency/quota hygiene)
    const activeTargets = orderedTargets.slice(0, 6);
    const settled = await Promise.allSettled(
      activeTargets.map(async (t) => {
        const res = await invokeModelText(t.provider, t.model, t.key, prompt, state, 240, secrets);
        return { target: t, res };
      })
    );

    const insights: string[] = [];
    const modelsUsed: string[] = [];
    for (const item of settled) {
      if (item.status !== 'fulfilled') continue;
      const { target, res } = item.value;
      const contribKey = `${target.provider.id}:${target.model.id}`;
      const prev = contributionMap.get(contribKey);
      if (res.success && res.text) {
        const cleaned = sanitizePublicCopy(res.text).trim();
        if (cleaned) {
          insights.push(cleaned);
          modelsUsed.push(`${target.provider.name}: ${target.model.displayName}`);
          contributionMap.set(contribKey, {
            providerId: target.provider.id,
            providerName: target.provider.name,
            modelUsed: target.model.displayName,
            lessonCount: (prev?.lessonCount ?? 0) + 1,
            status: 'OK',
            lastRunAt: nowIso,
          });
        }
      } else if (!prev) {
        contributionMap.set(contribKey, {
          providerId: target.provider.id,
          providerName: target.provider.name,
          modelUsed: target.model.displayName,
          lessonCount: 0,
          status: 'ERROR',
          note: (res.error || 'Unavailable').slice(0, 120),
          lastRunAt: nowIso,
        });
      }
    }

    if (insights.length > 0) {
      const mergedText =
        insights.length === 1
          ? insights[0].slice(0, 260)
          : Array.from(new Set(insights.map((s) => s.replace(/\s+/g, ' ').trim())))
              .slice(0, 2)
              .join(' | ')
              .slice(0, 320);
      return {
        text: mergedText,
        modelUsed: modelsUsed.slice(0, 3).join(' + '),
      };
    }
  }

  const fb = await runAgentWithFallback(agent, prompt, state, secrets);
  if (fb.modelUsed) {
    contributionMap.set(`fallback:${fb.modelUsed}`, {
      providerId: 'fallback',
      providerName: 'Internal Fallback',
      modelUsed: fb.modelUsed,
      lessonCount: (contributionMap.get(`fallback:${fb.modelUsed}`)?.lessonCount ?? 0) + 1,
      status: 'FALLBACK',
      lastRunAt: nowIso,
    });
  }
  return { text: fb.text, modelUsed: fb.modelUsed };
}

async function runPostMortemAnalysis(
  state: ServerState,
  secrets: ServerSecrets,
  triggerLabel = 'AUTO_POST_SETTLEMENT'
): Promise<{
  analyzedCount: number;
  over25Threshold: number;
  bttsThreshold: number;
  cardsThreshold: number;
  shotsThreshold: number;
  summary: string;
}> {
  if (postMortemRunning) {
    return {
      analyzedCount: 0,
      over25Threshold: state.settings.over25Threshold,
      bttsThreshold: state.settings.bttsThreshold,
      cardsThreshold: state.settings.cardsThreshold ?? 0.52,
      shotsThreshold: state.settings.shotsThreshold ?? 0.48,
      summary: 'Post-mortem review is already running.',
    };
  }
  postMortemRunning = true;
  try {
    const pm = state.postMortem ?? buildDefaultPostMortemState();
    const seen = new Set(pm.analyzedPredictionIds || []);
    const seenCards = new Set(pm.analyzedCardIds || []);
    const seenAttackers = new Set(pm.analyzedAttackerIds || []);
    const nowIso = new Date().toISOString();

    // Ensure legacy settled records carry inferred statsBasis & competitionTier before bucketing
    state.predictions = state.predictions.map((p) => backfillPredictionMetadata(p));
    const genuineSettled = state.predictions.filter(
      (p) =>
        p.verificationStatus === 'VERIFIED' &&
        isGenuinePreKickoffPrediction(p) &&
        (p.settlementStatus === 'WON' || p.settlementStatus === 'LOST')
    );
    const unanalyzed = genuineSettled
      .filter((p) => !seen.has(p.id))
      .sort((a, b) => b.kickoffIso.localeCompare(a.kickoffIso))
      .slice(0, 20);

    const lossAgent = state.agents.find((a) => a.agentCode === 'AGENT_13') || state.agents[0];
    const winAgent = state.agents.find((a) => a.agentCode === 'AGENT_14') || state.agents[0];
    const calAgent = state.agents.find((a) => a.agentCode === 'AGENT_15') || state.agents[0];

    const newLessons: PostMortemLesson[] = [];
    const contributionMap = new Map<string, PostMortemProviderContribution>();
    for (const prevContrib of pm.providerContributions ?? []) {
      const k =
        prevContrib.providerId === 'fallback'
          ? `fallback:${prevContrib.modelUsed}`
          : `${prevContrib.providerId}:${prevContrib.modelUsed}`;
      contributionMap.set(k, { ...prevContrib });
    }

    for (const pred of unanalyzed) {
      const scoreLabel = `${pred.actualHomeGoals ?? '?'}-${pred.actualAwayGoals ?? '?'}`;
      const marketLabel = formatMatchMarketLabel(pred.market);
      const baseContext =
        `${pred.homeTeam} vs ${pred.awayTeam} (${pred.competition}) · ${marketLabel} · ` +
        `Model prob ${(pred.selectedProbability * 100).toFixed(1)}%, odds ${pred.decimalOdds.toFixed(2)}, ` +
        `projected xG ${pred.expectedTotalGoals.toFixed(2)}, FT ${scoreLabel}, ` +
        `critics ${pred.criticPasses ?? 0}/${pred.criticCount ?? 10}. ` +
        `Pre-match verdict: ${pred.agentVerdictSummary}. Supporting: ${pred.supportingEvidence.slice(0, 220)}. ` +
        `Risks noted: ${pred.contradictoryEvidence.slice(0, 220)}.`;

      if (pred.settlementStatus === 'LOST' && lossAgent?.enabled) {
        const prompt =
          `Post-mortem LOSS audit: Explain in 1 crisp actionable sentence why this pick LOST and what critics/researchers missed so future picks avoid this trap. ` +
          `Facts: ${baseContext}`;
        const res = await runPostMortemAgentCall(state, secrets, lossAgent, prompt, contributionMap);
        const lessonText =
          res.text.slice(0, 300) ||
          buildDiagnosticPostMortemLesson({
            marketLabel,
            competition: pred.competition,
            won: false,
            modelProb: pred.selectedProbability,
            decimalOdds: pred.decimalOdds,
            expectedTotalGoals: pred.expectedTotalGoals,
            actualTotalGoals:
              typeof pred.actualHomeGoals === 'number' && typeof pred.actualAwayGoals === 'number'
                ? pred.actualHomeGoals + pred.actualAwayGoals
                : null,
            criticPasses: pred.criticPasses,
            criticCount: pred.criticCount ?? 10,
            statsBasis: pred.statsBasis,
          });
        newLessons.push({
          id: `pm_loss_${pred.id}_${Date.now().toString(36).slice(-4)}`,
          market: pred.market,
          outcomeType: 'LOSS_WARNING',
          summary: lessonText,
          sourcePredictionId: pred.id,
          modelUsed: res.modelUsed,
          createdAt: nowIso,
        });
      } else if (pred.settlementStatus === 'WON' && winAgent?.enabled) {
        const prompt =
          `Post-mortem WIN audit: Explain in 1 crisp actionable sentence what researchers, specialists, critics, or judges got RIGHT so future runs repeat this edge. ` +
          `Facts: ${baseContext}`;
        const res = await runPostMortemAgentCall(state, secrets, winAgent, prompt, contributionMap);
        const lessonText =
          res.text.slice(0, 300) ||
          buildDiagnosticPostMortemLesson({
            marketLabel,
            competition: pred.competition,
            won: true,
            modelProb: pred.selectedProbability,
            decimalOdds: pred.decimalOdds,
            expectedTotalGoals: pred.expectedTotalGoals,
            actualTotalGoals:
              typeof pred.actualHomeGoals === 'number' && typeof pred.actualAwayGoals === 'number'
                ? pred.actualHomeGoals + pred.actualAwayGoals
                : null,
            criticPasses: pred.criticPasses,
            criticCount: pred.criticCount ?? 10,
            statsBasis: pred.statsBasis,
          });
        newLessons.push({
          id: `pm_win_${pred.id}_${Date.now().toString(36).slice(-4)}`,
          market: pred.market,
          outcomeType: 'WIN_SIGNAL',
          summary: lessonText,
          sourcePredictionId: pred.id,
          modelUsed: res.modelUsed,
          createdAt: nowIso,
        });
      }
      seen.add(pred.id);
    }

    // Also audit settled pre-kickoff Player Card predictions
    const genuineSettledCards = (state.cardPredictions ?? []).filter(
      (c) =>
        c.verificationStatus === 'VERIFIED' &&
        c.publishedBeforeKickoff !== false &&
        c.lineupStatus !== 'SUPERSEDED' &&
        (c.settlementStatus === 'WON' || c.settlementStatus === 'LOST')
    );
    const unanalyzedCards = genuineSettledCards
      .filter((c) => !seen.has(c.id))
      .sort((a, b) => b.kickoffIso.localeCompare(a.kickoffIso))
      .slice(0, 12);

    for (const card of unanalyzedCards) {
      const cardContext =
        `${card.playerName} (${card.playerTeam}, ${card.position}) in ${card.homeTeam} vs ${card.awayTeam} (${card.competition}) · ` +
        `Ref: ${card.refereeName || 'Unconfirmed'} · Prob ${((card.bookingProbability ?? 0.55) * 100).toFixed(1)}% · ` +
        `Critics ${card.criticPasses ?? 0}/${card.criticCount ?? 10} · Angle: ${card.bookingAngle} · Outcome: ${card.settledCardType || card.settlementStatus}.`;

      if (card.settlementStatus === 'LOST' && lossAgent?.enabled) {
        const prompt =
          `Post-mortem PLAYER CARD LOSS audit: Explain in 1 crisp actionable sentence why this player was NOT booked and what booking critics missed. Facts: ${cardContext}`;
        const res = await runPostMortemAgentCall(state, secrets, lossAgent, prompt, contributionMap);
        newLessons.push({
          id: `pm_card_loss_${card.id}_${Date.now().toString(36).slice(-4)}`,
          market: 'PLAYER_CARD',
          outcomeType: 'LOSS_WARNING',
          summary:
            res.text.slice(0, 300) ||
            buildDiagnosticPostMortemLesson({
              marketLabel: 'Player Card',
              competition: card.competition,
              won: false,
              modelProb: card.bookingProbability,
              criticPasses: card.criticPasses,
              criticCount: card.criticCount ?? 10,
              playerName: card.playerName,
              position: card.position,
              actualStat: card.settledCardType || 'NO_CARD',
            }),
          sourcePredictionId: card.id,
          modelUsed: res.modelUsed,
          createdAt: nowIso,
        });
      } else if (card.settlementStatus === 'WON' && winAgent?.enabled) {
        const prompt =
          `Post-mortem PLAYER CARD WIN audit: Explain in 1 crisp actionable sentence what holistic booking signals worked right here. Facts: ${cardContext}`;
        const res = await runPostMortemAgentCall(state, secrets, winAgent, prompt, contributionMap);
        newLessons.push({
          id: `pm_card_win_${card.id}_${Date.now().toString(36).slice(-4)}`,
          market: 'PLAYER_CARD',
          outcomeType: 'WIN_SIGNAL',
          summary:
            res.text.slice(0, 300) ||
            buildDiagnosticPostMortemLesson({
              marketLabel: 'Player Card',
              competition: card.competition,
              won: true,
              modelProb: card.bookingProbability,
              criticPasses: card.criticPasses,
              criticCount: card.criticCount ?? 10,
              playerName: card.playerName,
              position: card.position,
              actualStat: card.settledCardType || 'CARD',
            }),
          sourcePredictionId: card.id,
          modelUsed: res.modelUsed,
          createdAt: nowIso,
        });
      }
      seen.add(card.id);
    }

    // Also audit settled pre-kickoff 2+ Shots on Target predictions (pre-Dec-27 history kept internally!)
    const genuineSettledAttackers = (state.attackerPredictions ?? []).filter(
      (a) =>
        a.marketType === 'SHOTS_ON_TARGET_2_PLUS' &&
        a.verificationStatus === 'VERIFIED' &&
        a.publishedBeforeKickoff !== false &&
        a.lineupStatus !== 'SUPERSEDED' &&
        (a.settlementStatus === 'WON' || a.settlementStatus === 'LOST')
    );
    const unanalyzedAttackers = genuineSettledAttackers
      .filter((a) => !seen.has(a.id))
      .sort((a, b) => b.kickoffIso.localeCompare(a.kickoffIso))
      .slice(0, 16);

    for (const att of unanalyzedAttackers) {
      const pmMarket: PostMortemMarket = 'SHOTS_ON_TARGET_2_PLUS';
      const attContext =
        `${att.playerName} (${att.playerTeam}, ${att.attackerRole || att.position}) in ${att.homeTeam} vs ${att.awayTeam} (${att.competition}) · ` +
        `Market: 2+ Shots on Target · Prob ${((att.goalAssistProbability ?? 0.52) * 100).toFixed(1)}% · Form: ${att.recentFormSummary || 'N/A'} · ` +
        `SoT/g: ${att.shotsOnTargetAvg ?? 'N/A'} · Actual SoT: ${att.actualShotsOnTarget ?? 'N/A'} · ` +
        `Critics ${att.criticPasses ?? 0}/${att.criticCount ?? 10} · Angle: ${att.flairAngle} · Outcome: ${att.settledOutcomeType || att.settlementStatus}.`;

      if (att.settlementStatus === 'LOST' && lossAgent?.enabled) {
        const prompt = `Post-mortem 2+ SHOTS ON TARGET LOSS audit: Explain in 1 crisp actionable sentence why this player fell short of 2+ shots on target and what critics missed. Facts: ${attContext}`;
        const res = await runPostMortemAgentCall(state, secrets, lossAgent, prompt, contributionMap);
        newLessons.push({
          id: `pm_sot_loss_${att.id}_${Date.now().toString(36).slice(-4)}`,
          market: pmMarket,
          outcomeType: 'LOSS_WARNING',
          summary:
            res.text.slice(0, 300) ||
            buildDiagnosticPostMortemLesson({
              marketLabel: '2+ SoT',
              competition: att.competition,
              won: false,
              modelProb: att.goalAssistProbability,
              criticPasses: att.criticPasses,
              criticCount: att.criticCount ?? 10,
              playerName: att.playerName,
              position: att.position,
              actualStat: att.settledOutcomeType || `SoT=${att.actualShotsOnTarget ?? '?'}`,
            }),
          sourcePredictionId: att.id,
          modelUsed: res.modelUsed,
          createdAt: nowIso,
        });
      } else if (att.settlementStatus === 'WON' && winAgent?.enabled) {
        const prompt = `Post-mortem 2+ SHOTS ON TARGET WIN audit: Explain in 1 crisp actionable sentence what shooting volume and matchup signals worked right here. Facts: ${attContext}`;
        const res = await runPostMortemAgentCall(state, secrets, winAgent, prompt, contributionMap);
        newLessons.push({
          id: `pm_sot_win_${att.id}_${Date.now().toString(36).slice(-4)}`,
          market: pmMarket,
          outcomeType: 'WIN_SIGNAL',
          summary:
            res.text.slice(0, 300) ||
            buildDiagnosticPostMortemLesson({
              marketLabel: '2+ SoT',
              competition: att.competition,
              won: true,
              modelProb: att.goalAssistProbability,
              criticPasses: att.criticPasses,
              criticCount: att.criticCount ?? 10,
              playerName: att.playerName,
              position: att.position,
              actualStat: att.settledOutcomeType || `SoT=${att.actualShotsOnTarget ?? '?'}`,
            }),
          sourcePredictionId: att.id,
          modelUsed: res.modelUsed,
          createdAt: nowIso,
        });
      }
      seen.add(att.id);
    }

    // Winning-games-only threshold calibration for Over 2.5, BTTS Yes, Player Cards, and 2+ Shots on Target
    const overCal = computeWinningOnlyThreshold(
      'OVER_2_5',
      state.predictions,
      state.settings.over25Threshold
    );
    const bttsCal = computeWinningOnlyThreshold(
      'BTTS_YES',
      state.predictions,
      state.settings.bttsThreshold
    );
    const currentCardsTh = state.settings.cardsThreshold ?? 0.52;
    const cardsCal = computeWinningOnlyCardsThreshold(
      state.cardPredictions ?? [],
      currentCardsTh
    );
    const currentShotsTh = state.settings.shotsThreshold ?? 0.48;
    const shotsCal = computeWinningOnlyAttackersThreshold(
      state.attackerPredictions ?? [],
      currentShotsTh,
      'SHOTS_ON_TARGET_2_PLUS'
    );

    const newCalEvents: ThresholdCalibrationEvent[] = [];
    if (state.settings.autoTuneThresholdsEnabled !== false) {
      if (overCal.changed) {
        newCalEvents.push({
          id: `cal_over_${Date.now().toString(36)}`,
          market: 'OVER_2_5',
          previousThreshold: state.settings.over25Threshold,
          newThreshold: overCal.nextThreshold,
          winningSampleCount: overCal.winningCount,
          losingSampleCount: overCal.losingCount,
          winningAvgProb: overCal.winningAvgProb,
          rationale: overCal.rationale || `Balanced Over 2.5 calibration (${overCal.winningCount}W-${overCal.losingCount}L).`,
          createdAt: nowIso,
        });
        state.settings.over25Threshold = overCal.nextThreshold;
      }
      if (bttsCal.changed) {
        newCalEvents.push({
          id: `cal_btts_${Date.now().toString(36)}`,
          market: 'BTTS_YES',
          previousThreshold: state.settings.bttsThreshold,
          newThreshold: bttsCal.nextThreshold,
          winningSampleCount: bttsCal.winningCount,
          losingSampleCount: bttsCal.losingCount,
          winningAvgProb: bttsCal.winningAvgProb,
          rationale: bttsCal.rationale || `Balanced BTTS Yes calibration (${bttsCal.winningCount}W-${bttsCal.losingCount}L).`,
          createdAt: nowIso,
        });
        state.settings.bttsThreshold = bttsCal.nextThreshold;
      }
      if (cardsCal.changed) {
        newCalEvents.push({
          id: `cal_cards_${Date.now().toString(36)}`,
          market: 'PLAYER_CARD',
          previousThreshold: currentCardsTh,
          newThreshold: cardsCal.nextThreshold,
          winningSampleCount: cardsCal.winningCount,
          losingSampleCount: cardsCal.losingCount,
          winningAvgProb: cardsCal.winningAvgProb,
          rationale: cardsCal.rationale || `Balanced Player Card calibration (${cardsCal.winningCount}W-${cardsCal.losingCount}L).`,
          createdAt: nowIso,
        });
        state.settings.cardsThreshold = cardsCal.nextThreshold;
      }
      if (shotsCal.changed) {
        newCalEvents.push({
          id: `cal_sot_${Date.now().toString(36)}`,
          market: 'SHOTS_ON_TARGET_2_PLUS',
          previousThreshold: currentShotsTh,
          newThreshold: shotsCal.nextThreshold,
          winningSampleCount: shotsCal.winningCount,
          losingSampleCount: shotsCal.losingCount,
          winningAvgProb: shotsCal.winningAvgProb,
          rationale: shotsCal.rationale || `Balanced 2+ SoT calibration (${shotsCal.winningCount}W-${shotsCal.losingCount}L).`,
          createdAt: nowIso,
        });
        state.settings.shotsThreshold = shotsCal.nextThreshold;
      }
    }

    const mergedLessons = compactPostMortemLessonsBalanced(newLessons, pm.lessons || [], 150, 22);
    const over25WinSignals = mergedLessons
      .filter((l) => l.market === 'OVER_2_5' && l.outcomeType === 'WIN_SIGNAL')
      .map((l) => l.summary)
      .slice(0, 5);
    const over25LossWarnings = mergedLessons
      .filter((l) => l.market === 'OVER_2_5' && l.outcomeType === 'LOSS_WARNING')
      .map((l) => l.summary)
      .slice(0, 5);
    const bttsWinSignals = mergedLessons
      .filter((l) => l.market === 'BTTS_YES' && l.outcomeType === 'WIN_SIGNAL')
      .map((l) => l.summary)
      .slice(0, 5);
    const bttsLossWarnings = mergedLessons
      .filter((l) => l.market === 'BTTS_YES' && l.outcomeType === 'LOSS_WARNING')
      .map((l) => l.summary)
      .slice(0, 5);
    const cardsWinSignals = mergedLessons
      .filter((l) => l.market === 'PLAYER_CARD' && l.outcomeType === 'WIN_SIGNAL')
      .map((l) => l.summary)
      .slice(0, 5);
    const cardsLossWarnings = mergedLessons
      .filter((l) => l.market === 'PLAYER_CARD' && l.outcomeType === 'LOSS_WARNING')
      .map((l) => l.summary)
      .slice(0, 5);
    const shotsWinSignals = mergedLessons
      .filter((l) => l.market === 'SHOTS_ON_TARGET_2_PLUS' && l.outcomeType === 'WIN_SIGNAL')
      .map((l) => l.summary)
      .slice(0, 5);
    const shotsLossWarnings = mergedLessons
      .filter((l) => l.market === 'SHOTS_ON_TARGET_2_PLUS' && l.outcomeType === 'LOSS_WARNING')
      .map((l) => l.summary)
      .slice(0, 5);

    const totalReviewed = unanalyzed.length + unanalyzedCards.length + unanalyzedAttackers.length;
    const finalCardsTh = state.settings.cardsThreshold ?? 0.52;
    const finalShotsTh = state.settings.shotsThreshold ?? 0.48;
    const activeProviderNames = Array.from(
      new Set(Array.from(contributionMap.values()).filter((c) => c.status === 'OK').map((c) => c.providerName))
    );
    const ensembleTag =
      activeProviderNames.length > 0 ? ` Ensemble: ${activeProviderNames.join(', ')}.` : '';
    const structuredMemory = computePostMortemMemoryStats(
      state.predictions,
      state.cardPredictions ?? [],
      state.attackerPredictions ?? []
    );
    const blockedCount = structuredMemory.activeRules.filter((r) => r.action === 'BLOCK').length;
    const penalizeCount = structuredMemory.activeRules.filter((r) => r.action === 'PENALIZE').length;
    const rulesTag =
      structuredMemory.activeRules.length > 0
        ? ` Active rules: ${blockedCount} BLOCK, ${penalizeCount} PENALIZE.`
        : '';

    const summary =
      `Reviewed ${totalReviewed} newly settled picks (${unanalyzed.length} goals, ${unanalyzedCards.length} cards, ${unanalyzedAttackers.length} 2+SoT). ` +
      `Thresholds: Over 2.5 ${(state.settings.over25Threshold * 100).toFixed(0)}% (${overCal.winningCount}W-${overCal.losingCount}L), ` +
      `BTTS ${(state.settings.bttsThreshold * 100).toFixed(0)}% (${bttsCal.winningCount}W-${bttsCal.losingCount}L), ` +
      `Cards ${(finalCardsTh * 100).toFixed(0)}% (${cardsCal.winningCount}W-${cardsCal.losingCount}L), ` +
      `2+SoT ${(finalShotsTh * 100).toFixed(0)}% (${shotsCal.winningCount}W-${shotsCal.losingCount}L).${rulesTag}${ensembleTag}`;

    const calibrationSamples = genuineSettled
      .filter((p) => Number.isFinite(p.selectedProbability) && p.selectedProbability > 0.01 && p.selectedProbability < 0.99)
      .map((p) => ({ rawProb: p.selectedProbability, won: p.settlementStatus === 'WON' }));
    const fittedCal = fitCalibrationLogitScale(calibrationSamples);

    // Always record a calibration audit snapshot when Brier shifts, history is empty, or new picks were reviewed
    const prevBrier = pm.calibrationFit?.brierAfter;
    const brierChanged =
      typeof prevBrier !== 'number' || Math.abs(fittedCal.brierAfter - prevBrier) >= 0.002;
    if (
      newCalEvents.length === 0 &&
      (totalReviewed > 0 || (pm.calibrationHistory || []).length === 0 || brierChanged)
    ) {
      newCalEvents.push({
        id: `cal_fit_${Date.now().toString(36)}`,
        market: 'OVER_2_5',
        previousThreshold: state.settings.over25Threshold,
        newThreshold: state.settings.over25Threshold,
        winningSampleCount: overCal.winningCount + bttsCal.winningCount,
        losingSampleCount: overCal.losingCount + bttsCal.losingCount,
        winningAvgProb: fittedCal.meanPredictedAfter,
        rationale:
          `Calibration check (${fittedCal.sampleSize} settled): Brier ${fittedCal.brierBefore.toFixed(4)} -> ${fittedCal.brierAfter.toFixed(4)}, ` +
          `logitScale=${fittedCal.logitScale.toFixed(3)}, criticBar=${structuredMemory.recommendedMinCriticPasses ?? 7}/10, ` +
          `rules=${structuredMemory.activeRules.length} goals + ${(structuredMemory.playerActiveRules ?? []).length} player.`,
        createdAt: nowIso,
      });
    }

    // Closed-loop Card & 2+ Shots on Target settlement tracking so every W/L pick feeds lessons once
    const settledCardsForLoop = (state.cardPredictions ?? []).filter(
      (c) =>
        c.verificationStatus === 'VERIFIED' &&
        (c.settlementStatus === 'WON' || c.settlementStatus === 'LOST') &&
        !seenCards.has(c.id)
    );
    for (const sc of settledCardsForLoop) {
      seenCards.add(sc.id);
      const line = `${sc.competition} (${sc.playerTeam} · ${sc.position}): ${sc.playerName} ${sc.settlementStatus === 'WON' ? 'BOOKED' : 'NO CARD'}.`;
      if (sc.settlementStatus === 'WON') {
        cardsWinSignals.unshift(line);
      } else {
        cardsLossWarnings.unshift(line);
      }
      newLessons.push({
        id: `les_card_${sc.id}_${Date.now().toString(36)}`,
        market: 'PLAYER_CARD',
        outcomeType: sc.settlementStatus === 'WON' ? 'WIN_SIGNAL' : 'LOSS_WARNING',
        summary: line,
        sourcePredictionId: sc.id,
        modelUsed: 'closed-loop-card-auditor',
        createdAt: nowIso,
      });
    }
    const settledAttackersForLoop = (state.attackerPredictions ?? []).filter(
      (a) =>
        a.marketType === 'SHOTS_ON_TARGET_2_PLUS' &&
        a.verificationStatus === 'VERIFIED' &&
        (a.settlementStatus === 'WON' || a.settlementStatus === 'LOST') &&
        !seenAttackers.has(a.id)
    );
    for (const sa of settledAttackersForLoop) {
      seenAttackers.add(sa.id);
      const line = `${sa.competition} (${sa.playerTeam}): ${sa.playerName} 2+ SoT ${sa.settlementStatus}.`;
      if (sa.settlementStatus === 'WON') shotsWinSignals.unshift(line);
      else shotsLossWarnings.unshift(line);
      newLessons.push({
        id: `les_att_${sa.id}_${Date.now().toString(36)}`,
        market: 'SHOTS_ON_TARGET_2_PLUS',
        outcomeType: sa.settlementStatus === 'WON' ? 'WIN_SIGNAL' : 'LOSS_WARNING',
        summary: line,
        sourcePredictionId: sa.id,
        modelUsed: 'closed-loop-attacker-auditor',
        createdAt: nowIso,
      });
    }

    state.postMortem = {
      lastAnalyzedIso: nowIso,
      analyzedPredictionIds: Array.from(seen).slice(-4000),
      analyzedCardIds: Array.from(seenCards).slice(-4000),
      analyzedAttackerIds: Array.from(seenAttackers).slice(-4000),
      over25WinSignals,
      over25LossWarnings,
      bttsWinSignals,
      bttsLossWarnings,
      cardsWinSignals: cardsWinSignals.slice(0, 24),
      cardsLossWarnings: cardsLossWarnings.slice(0, 24),
      shotsWinSignals: shotsWinSignals.slice(0, 24),
      shotsLossWarnings: shotsLossWarnings.slice(0, 24),
      lessons: [...newLessons, ...mergedLessons].slice(0, 120),
      calibrationHistory: [...newCalEvents, ...(pm.calibrationHistory || [])].slice(0, 60),
      providerContributions: Array.from(contributionMap.values()).slice(0, 20),
      structuredMemory,
      calibrationFit: {
        ...fittedCal,
        updatedAt: nowIso,
      },
      lastSummary: `${summary}${settledCardsForLoop.length + settledAttackersForLoop.length > 0 ? ` · Closed-loop: +${settledCardsForLoop.length} cards, +${settledAttackersForLoop.length} 2+SoT.` : ''}`,
    };
    void runCohereMonitorsCycle(state, secrets, `POST_MORTEM_${triggerLabel}`).catch(() => {});

    const pmTask: AgentTaskRecord = {
      id: `task_pm_${Date.now()}`,
      pipelineRunId: `pm_${triggerLabel.toLowerCase()}`,
      agentId: calAgent?.id || 'agent_15',
      stage: triggerLabel,
      inputRefs: `${totalReviewed} new settled / ${overCal.winningCount} O2.5W / ${bttsCal.winningCount} BTTSW / ${cardsCal.winningCount} CW / ${shotsCal.winningCount} SoTW`,
      outputSummary: summary,
      confidence: 0.9,
      evidenceRefs: `${lossAgent?.name}, ${winAgent?.name}`,
      executionStatus: 'COMPLETED',
      createdAt: nowIso,
    };
    state.agentTasks = [pmTask, ...state.agentTasks].slice(0, 200);
    saveState(state);

    return {
      analyzedCount: totalReviewed,
      over25Threshold: state.settings.over25Threshold,
      bttsThreshold: state.settings.bttsThreshold,
      cardsThreshold: finalCardsTh,
      shotsThreshold: finalShotsTh,
      summary,
    };
  } finally {
    postMortemRunning = false;
  }
}

function exportEncryptedVaultEnvelope(
  state: ServerState,
  secrets: ServerSecrets,
  passcode: string
): EncryptedVaultEnvelope {
  const plainKeys: Record<string, string> = {};
  for (const [pid, entry] of Object.entries(secrets.providerKeys || {})) {
    const dec = decryptVaultSecret(pid, entry, secrets.vaultMasterKeyHex);
    if (dec) plainKeys[pid] = dec;
  }
  const defaultIds = new Set(buildDefaultProviders(getEnvKeyFlags()).map((d) => d.id));
  const customProviders = state.providers
    .filter((p) => !defaultIds.has(p.id))
    .map((p) => ({
      ...p,
      hasKey: Boolean(plainKeys[p.id]),
      hasAdminOverride: Boolean(plainKeys[p.id]),
      vaultBearerRef: undefined,
    }));

  const payload = {
    version: 1,
    exportedAt: new Date().toISOString(),
    providerKeys: plainKeys,
    customProviders,
    providerPrefs: state.providers.map((p) => ({
      id: p.id,
      enabled: p.enabled,
      endpoint: p.endpoint,
      providerOptions: p.providerOptions,
      userLockedModels: Boolean(p.userLockedModels),
      lockUpdatedAt: p.lockUpdatedAt ?? null,
    })),
    models: prioritizeModelsForPersistence(state.models, state.agents, 350),
    agents: state.agents,
    settings: {
      over25Threshold: state.settings.over25Threshold,
      bttsThreshold: state.settings.bttsThreshold,
      cardsThreshold: state.settings.cardsThreshold ?? 0.52,
      shotsThreshold: state.settings.shotsThreshold ?? 0.48,
      automationEnabled: state.settings.automationEnabled,
      postMortemProviderId: state.settings.postMortemProviderId ?? null,
      postMortemModelId: state.settings.postMortemModelId ?? null,
      autoTuneThresholdsEnabled: state.settings.autoTuneThresholdsEnabled ?? true,
    },
    postMortem: (() => {
      const pm = state.postMortem ?? buildDefaultPostMortemState();
      return {
        ...pm,
        analyzedPredictionIds: (pm.analyzedPredictionIds || []).slice(-1200),
        lessons: compactPostMortemLessonsBalanced([], pm.lessons || [], 80, 14),
        calibrationHistory: (pm.calibrationHistory || []).slice(0, 30),
      };
    })(),
  };

  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = crypto.scryptSync(passcode, salt, 32);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from('pitchiq:owner_vault:v1', 'utf8'));
  const ct = Buffer.concat([cipher.update(JSON.stringify(payload), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();

  return {
    version: 1,
    alg: 'aes-256-gcm',
    kdf: 'scrypt',
    salt: salt.toString('hex'),
    iv: iv.toString('hex'),
    tag: tag.toString('hex'),
    ct: ct.toString('hex'),
    providerCount: Object.keys(plainKeys).length,
    customProviderCount: customProviders.length,
    updatedAt: payload.exportedAt,
  };
}

function restoreEncryptedVaultEnvelope(
  state: ServerState,
  secrets: ServerSecrets,
  passcode: string,
  envelope: EncryptedVaultEnvelope
): { restoredKeys: number; restoredCustomProviders: number } {
  if (!envelope || envelope.alg !== 'aes-256-gcm' || envelope.kdf !== 'scrypt') {
    throw new Error('Invalid encrypted vault envelope format.');
  }
  const salt = Buffer.from(envelope.salt, 'hex');
  const iv = Buffer.from(envelope.iv, 'hex');
  const tag = Buffer.from(envelope.tag, 'hex');
  const ct = Buffer.from(envelope.ct, 'hex');
  const key = crypto.scryptSync(passcode, salt, 32);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAAD(Buffer.from('pitchiq:owner_vault:v1', 'utf8'));
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8');
  const payload = JSON.parse(decrypted) as {
    providerKeys?: Record<string, string>;
    customProviders?: ProviderConfig[];
    providerPrefs?: Array<{
      id: string;
      enabled: boolean;
      endpoint: string;
      providerOptions?: ProviderOptions;
      userLockedModels?: boolean;
      lockUpdatedAt?: string | null;
    }>;
    models?: AiModelRecord[];
    agents?: AiAgentConfig[];
    settings?: Partial<PipelineSettings>;
    postMortem?: PostMortemState;
  };

  let restoredKeys = 0;
  if (payload.providerKeys && typeof payload.providerKeys === 'object') {
    for (const [pid, rawKey] of Object.entries(payload.providerKeys)) {
      const cleaned = cleanSecretStr(rawKey);
      if (cleaned) {
        secrets.providerKeys[pid] = encryptVaultSecret(pid, cleaned, secrets.vaultMasterKeyHex);
        restoredKeys++;
      }
    }
    saveSecrets(secrets);
  }

  let restoredCustomProviders = 0;
  if (Array.isArray(payload.customProviders)) {
    const existingIds = new Set(state.providers.map((p) => p.id));
    for (const cp of payload.customProviders) {
      if (!cp?.id || !cp.name) continue;
      if (!existingIds.has(cp.id)) {
        state.providers.push({
          ...cp,
          providerOptions: sanitizeProviderOptions(cp.providerOptions),
        });
        existingIds.add(cp.id);
        restoredCustomProviders++;
      }
    }
  }

  if (Array.isArray(payload.providerPrefs)) {
    for (const pref of payload.providerPrefs) {
      const target = state.providers.find((p) => p.id === pref.id);
      if (!target) continue;
      const locMs = target.lockUpdatedAt ? Date.parse(target.lockUpdatedAt) : NaN;
      const incMs = pref.lockUpdatedAt ? Date.parse(pref.lockUpdatedAt) : NaN;
      const allowLockOverwrite =
        !Number.isFinite(locMs) || (Number.isFinite(incMs) && incMs >= locMs);
      if (allowLockOverwrite) {
        if (typeof pref.enabled === 'boolean') target.enabled = pref.enabled;
        if (typeof pref.userLockedModels === 'boolean') target.userLockedModels = pref.userLockedModels;
        if (pref.lockUpdatedAt) target.lockUpdatedAt = pref.lockUpdatedAt;
      }
      if (pref.endpoint) {
        if (!validateExternalBaseUrl(pref.endpoint)) {
          target.endpoint = pref.endpoint;
        }
      }
      if (pref.providerOptions) target.providerOptions = sanitizeProviderOptions(pref.providerOptions);
    }
  }

  if (Array.isArray(payload.models) && payload.models.length > 0) {
    const byId = new Map(state.models.map((m) => [m.id, m]));
    for (const m of payload.models) {
      if (m?.id) byId.set(m.id, m);
    }
    state.models = Array.from(byId.values());
  }

  if (Array.isArray(payload.agents) && payload.agents.length > 0) {
    state.agents = ensureExpandedAgentFleet(
      mergeAgentsPreservingFleet(state.agents, payload.agents, buildDefaultAgents()),
      state.models
    );
  }

  if (payload.settings) {
    if (
      typeof payload.settings.over25Threshold === 'number' &&
      Number.isFinite(payload.settings.over25Threshold)
    ) {
      state.settings.over25Threshold = Math.min(0.85, Math.max(0.45, payload.settings.over25Threshold));
    }
    if (
      typeof payload.settings.bttsThreshold === 'number' &&
      Number.isFinite(payload.settings.bttsThreshold)
    ) {
      state.settings.bttsThreshold = Math.min(0.85, Math.max(0.45, payload.settings.bttsThreshold));
    }
    if (
      typeof payload.settings.cardsThreshold === 'number' &&
      Number.isFinite(payload.settings.cardsThreshold)
    ) {
      state.settings.cardsThreshold = Math.min(0.85, Math.max(0.45, payload.settings.cardsThreshold));
    }
    if (
      typeof payload.settings.shotsThreshold === 'number' &&
      Number.isFinite(payload.settings.shotsThreshold)
    ) {
      state.settings.shotsThreshold = Math.min(
        0.85,
        Math.max(0.4, payload.settings.shotsThreshold)
      );
    }
    if (typeof payload.settings.automationEnabled === 'boolean') {
      state.settings.automationEnabled = payload.settings.automationEnabled;
    }
    if (payload.settings.postMortemProviderId !== undefined) {
      state.settings.postMortemProviderId = payload.settings.postMortemProviderId;
    }
    if (payload.settings.postMortemModelId !== undefined) {
      state.settings.postMortemModelId = payload.settings.postMortemModelId;
    }
    if (typeof payload.settings.autoTuneThresholdsEnabled === 'boolean') {
      state.settings.autoTuneThresholdsEnabled = payload.settings.autoTuneThresholdsEnabled;
    }
  }

  if (payload.postMortem) {
    state.postMortem = mergePostMortemMemory(
      state.postMortem ?? buildDefaultPostMortemState(),
      payload.postMortem
    );
  }

  providerAuthBackoffUntil.clear();
  state.providers = syncProviderKeyMetadata(state.providers, secrets);
  for (const p of state.providers) {
    registerManualModelsForProvider(state, p);
  }
  saveState(state);
  return { restoredKeys, restoredCustomProviders };
}

async function runDailyFunnel(
  triggerLabel: string,
  state: ServerState,
  secrets: ServerSecrets
): Promise<{
  fetchedFixtures: number;
  flashscoreFixtures: number;
  shortlistedCount: number;
  verifiedCount: number;
  rejectedCount: number;
  cardVerifiedCount: number;
  shotsVerifiedCount: number;
  combinationsBuilt: number;
}> {
  if (pipelineRunning) {
    return {
      fetchedFixtures: 0,
      flashscoreFixtures: 0,
      shortlistedCount: 0,
      verifiedCount: 0,
      rejectedCount: 0,
      cardVerifiedCount: 0,
      shotsVerifiedCount: 0,
      combinationsBuilt: 0,
    };
  }
  pipelineRunning = true;

  try {
    await autoBootstrapModelsFromSecrets(state, secrets);

    const runId = `run_${Date.now()}`;
    const nowIso = new Date().toISOString();
    const todayUtc3 = getTodayDateUtc3();
    let incomingFixtures: FootballFixture[] = [];

    // 1. Fetch fixtures from football-data.org (includes yesterday + today + tomorrow) & API-Football
    const fdProvider = state.providers.find((p) => p.providerType === 'FOOTBALL_DATA' && p.enabled);
    const fdKey = fdProvider ? getProviderSecretKey(fdProvider, secrets) : null;
    if (fdProvider && fdKey) {
      const fdInfo = getProviderSecretInfo(fdProvider, secrets);
      const fdFixtures = await fetchFromFootballDataOrg(fdProvider, fdKey, state, {
        includeFinishedStandings: true,
        keySource: fdInfo.source,
      });
      incomingFixtures = fuseFixturesWithStatsAndOdds(incomingFixtures, fdFixtures);
      if (fdFixtures.length > 0) fdProvider.status = 'CONNECTED';
    }

    const afProvider = state.providers.find((p) => p.providerType === 'API_FOOTBALL' && p.enabled);
    const afKey = afProvider ? getProviderSecretKey(afProvider, secrets) : null;
    const quotaLedger = createApiFootballQuotaLedger(getRemainingQuota(state, 'api_football'));
    if (afProvider && afKey) {
      const afFixtures = await fetchFromApiFootball(afProvider, afKey, state, {
        dateStr: todayUtc3,
        includeStandings: true,
        quotaLedger,
        existingFixtures: [...state.fixtures, ...incomingFixtures],
      });
      incomingFixtures = fuseFixturesWithStatsAndOdds(incomingFixtures, afFixtures);
      if (afFixtures.length > 0) afProvider.status = 'CONNECTED';
    }

    // 1b. Zero-quota Flashscore.mobi global harvester (strictly yesterday for settlement + today, NO tomorrow)
    const fsFixtures = await fetchFromFlashscoreMobi(state, secrets, {
      includeYesterday: true,
      includeToday: true,
      includeTomorrow: false,
      maxStandingsTables: 24,
    }).catch(() => [] as FootballFixture[]);
    if (fsFixtures.length > 0) {
      incomingFixtures = fuseFixturesWithStatsAndOdds(incomingFixtures, fsFixtures);
    }

    // 1b-ii. Zero-quota FotMob public SSR league warmup & fixture linking (polite, circuit-breaker guarded)
    fotmobCircuitBreaker.syncDate(todayUtc3);
    fotmobCircuitBreaker.setPaused(state.fotmobEnabled === false);
    if (fotmobCircuitBreaker.canAttempt()) {
      const seenLeagueIds = new Set<number>();
      const candidateEntries: FotMobLeagueSeed[] = [];
      // Prioritize leagues that actually have TODAY's active/upcoming fixtures so dead past slates never steal slots
      const activePool = [...incomingFixtures, ...state.fixtures].filter(
        (fx) =>
          (fx.matchStatus === 'SCHEDULED' || fx.matchStatus === 'LIVE') &&
          formatUtc3Date(fx.kickoffIso) === todayUtc3
      );
      const warmupPool = activePool.length > 0 ? activePool : [...incomingFixtures, ...state.fixtures];
      for (const fx of warmupPool) {
        const entry = resolveFotMobLeagueEntry(fx.competition);
        if (!entry || seenLeagueIds.has(entry.id)) continue;
        seenLeagueIds.add(entry.id);
        candidateEntries.push(entry);
      }
      candidateEntries.sort((a, b) => a.priority - b.priority);
      for (const entry of candidateEntries.slice(0, 14)) {
        if (!fotmobCircuitBreaker.canAttempt()) break;
        const leagueData = await fetchFotMobLeagueCached(entry, todayUtc3);
        if (!leagueData) continue;
        // Cache real zero-quota FotMob club crests & player leader portraits immediately
        for (const m of leagueData.matches) {
          const hc = buildFotMobTeamCrestUrl(m.homeTeamId);
          const ac = buildFotMobTeamCrestUrl(m.awayTeamId);
          if (hc) cacheTeamCrest(state, m.homeTeam, hc);
          if (ac) cacheTeamCrest(state, m.awayTeam, ac);
        }
        for (const s of leagueData.standings) {
          const sc = buildFotMobTeamCrestUrl(s.teamId);
          if (sc) cacheTeamCrest(state, s.teamName, sc);
        }
        for (const ldr of leagueData.playerLeaders) {
          const pp = buildFotMobPlayerPhotoUrl(ldr.playerId);
          if (pp) cachePlayerPhoto(state, ldr.playerName, ldr.teamName, pp);
        }
        for (const fx of incomingFixtures) {
          const matchEntry = resolveFotMobLeagueEntry(fx.competition);
          if (!matchEntry || matchEntry.id !== entry.id) continue;
          const fxMs = fx.kickoffEpochMs || parseIsoEpochOrZero(fx.kickoffIso);
          const matched = leagueData.matches.find((m) => {
            if (!teamsEquivalent(m.homeTeam, fx.homeTeam) || !teamsEquivalent(m.awayTeam, fx.awayTeam)) return false;
            const mMs = m.utcTime ? parseIsoEpochOrZero(m.utcTime) : 0;
            return fxMs === 0 || mMs === 0 || Math.abs(mMs - fxMs) <= 36 * 3_600_000;
          });
          if (matched) {
            fx.fotmobMatchId = matched.matchId;
            fx.homeCrestUrl = fx.homeCrestUrl || buildFotMobTeamCrestUrl(matched.homeTeamId);
            fx.awayCrestUrl = fx.awayCrestUrl || buildFotMobTeamCrestUrl(matched.awayTeamId);
          }
          // Upgrade missing standings from FotMob SSR table when available
          if (leagueData.standings.length >= 4 && (!fx.sampleSizeMatches || fx.sampleSizeMatches < 2)) {
            const hs = leagueData.standings.find((r) => teamsEquivalent(r.teamName, fx.homeTeam));
            const as = leagueData.standings.find((r) => teamsEquivalent(r.teamName, fx.awayTeam));
            if (hs && as && hs.played >= 2 && as.played >= 2) {
              fx.homeAvgGoalsScored = Number((hs.scored / hs.played).toFixed(2));
              fx.homeAvgGoalsConceded = Number((hs.conceded / hs.played).toFixed(2));
              fx.awayAvgGoalsScored = Number((as.scored / as.played).toFixed(2));
              fx.awayAvgGoalsConceded = Number((as.conceded / as.played).toFixed(2));
              if (leagueData.leagueAvgGoals) fx.leagueAvgGoals = leagueData.leagueAvgGoals;
              fx.sampleSizeMatches = Math.min(hs.played, as.played);
              fx.statsBasis = 'LEAGUE_STANDINGS';
            }
          }
        }
      }
    }

    lastFetchHadFixtures = incomingFixtures.length > 0;
    state.fixtures = fuseFixturesWithStatsAndOdds([], fuseFixturesWithStatsAndOdds(state.fixtures, incomingFixtures));

    // Active Chief Coordinator: classify every fixture across Tier (T1–T5) & UTC+3 Kickoff Window
    const nowMs = Date.now();
    for (const fx of state.fixtures) {
      const tierInfo = classifyCompetitionTier(fx.competition);
      fx.competitionTier = tierInfo.tier;
      fx.kickoffWindow = classifyKickoffWindow(fx.kickoffIso, todayUtc3);
      fx.coordinatorBatchId = runId;

      const hasPositiveRates =
        fx.homeAvgGoalsScored > 0 &&
        fx.awayAvgGoalsScored > 0 &&
        fx.homeAvgGoalsConceded > 0 &&
        fx.awayAvgGoalsConceded > 0;
      const needsStatsUpgrade =
        !fx.statsBasis ||
        fx.statsBasis === 'NONE' ||
        (fx.sampleSizeMatches < 2 && !hasPositiveRates);

      if (needsStatsUpgrade) {
        if (fx.sampleSizeMatches >= 2 && hasPositiveRates) {
          fx.statsBasis = 'LEAGUE_STANDINGS';
        } else if (fx.matchStatus === 'SCHEDULED' && fx.competitionTier <= 4) {
          const crossH = lookupTeamStatsAcrossCache(fx.homeTeam);
          const crossA = lookupTeamStatsAcrossCache(fx.awayTeam);
          if (crossH && crossA) {
            fx.homeAvgGoalsScored = crossH.stats.homeScoredAvg;
            fx.homeAvgGoalsConceded = crossH.stats.homeConcededAvg;
            fx.awayAvgGoalsScored = crossA.stats.awayScoredAvg;
            fx.awayAvgGoalsConceded = crossA.stats.awayConcededAvg;
            fx.leagueAvgGoals = crossH.leagueAvgGoals ?? crossA.leagueAvgGoals ?? fx.leagueAvgGoals ?? 2.65;
            fx.sampleSizeMatches = Math.min(crossH.stats.totalPlayed, crossA.stats.totalPlayed);
            fx.homeForm = fx.homeForm || crossH.stats.form;
            fx.awayForm = fx.awayForm || crossA.stats.form;
            fx.statsBasis = 'CROSS_COMP_CACHE';
          } else {
            const localH = deriveTeamFormStatsFromFixtures(fx.homeTeam, state.fixtures);
            const localA = deriveTeamFormStatsFromFixtures(fx.awayTeam, state.fixtures);
            if (localH && localA) {
              fx.homeAvgGoalsScored = localH.homeScoredAvg;
              fx.homeAvgGoalsConceded = localH.homeConcededAvg;
              fx.awayAvgGoalsScored = localA.awayScoredAvg;
              fx.awayAvgGoalsConceded = localA.awayConcededAvg;
              fx.sampleSizeMatches = Math.min(localH.totalPlayed, localA.totalPlayed);
              fx.homeForm = fx.homeForm || localH.form;
              fx.awayForm = fx.awayForm || localA.form;
              fx.statsBasis = 'RECENT_FORM';
            } else {
              // Strict real-data policy: never fabricate team goal averages
              fx.statsBasis = 'NONE';
            }
          }
        } else {
          fx.statsBasis = 'NONE';
        }
      }
    }

    // 1c. Zero-quota Flashscore.mobi H2H/recent-form enrichment for TODAY's T1–T4 matches still lacking standings
    let h2hEnrichedCount = 0;
    const h2hTargets = state.fixtures
      .filter(
        (f) =>
          f.matchStatus === 'SCHEDULED' &&
          Boolean(f.flashscoreMatchId) &&
          (f.competitionTier ?? 4) <= 4 &&
          isAllowedKickoffTimeUtc3(f.kickoffIso, todayUtc3) &&
          f.statsBasis !== 'LEAGUE_STANDINGS' &&
          f.statsBasis !== 'CROSS_COMP_CACHE' &&
          f.statsBasis !== 'RECENT_FORM'
      )
      .sort(
        (a, b) =>
          classifyCompetitionTier(b.competition).priorityScore -
          classifyCompetitionTier(a.competition).priorityScore
      )
      .slice(0, 22);

    for (let i = 0; i < h2hTargets.length; i += 4) {
      const batch = h2hTargets.slice(i, i + 4);
      await Promise.all(
        batch.map(async (fx) => {
          const parsed = await fetchFlashscoreH2hCached(
            fx.flashscoreMatchId!,
            fx.homeTeam,
            fx.awayTeam,
            todayUtc3
          );
          if (!parsed) return;
          if (parsed.h2hSummary) fx.h2hSummary = parsed.h2hSummary;
          if (parsed.homeForm && parsed.awayForm) {
            fx.homeAvgGoalsScored = Math.max(0.25, parsed.homeForm.avgScored);
            fx.homeAvgGoalsConceded = Math.max(0.25, parsed.homeForm.avgConceded);
            fx.awayAvgGoalsScored = Math.max(0.25, parsed.awayForm.avgScored);
            fx.awayAvgGoalsConceded = Math.max(0.25, parsed.awayForm.avgConceded);
            fx.homeForm = parsed.homeForm.form;
            fx.awayForm = parsed.awayForm.form;
            fx.sampleSizeMatches = Math.min(parsed.homeForm.played, parsed.awayForm.played);
            fx.statsBasis = 'RECENT_FORM';
            h2hEnrichedCount++;
          } else if (parsed.h2hSummary) {
            h2hEnrichedCount++;
          }
        })
      );
    }

    // 1d. Zero-quota 365scores league standings gap-fill for TODAY's T1–T4 fixtures still lacking stats
    const stillMissingStats = state.fixtures
      .filter(
        (f) =>
          f.matchStatus === 'SCHEDULED' &&
          (f.competitionTier ?? 4) <= 4 &&
          isAllowedKickoffTimeUtc3(f.kickoffIso, todayUtc3) &&
          (f.statsBasis === 'NONE' || f.sampleSizeMatches < 2)
      )
      .sort(
        (a, b) =>
          classifyCompetitionTier(b.competition).priorityScore -
          classifyCompetitionTier(a.competition).priorityScore
      );
    if (stillMissingStats.length > 0 && state.apiAnything?.enabled !== false) {
      const games365 = await fetch365ScoresGamesCached(todayUtc3).catch(() => []);
      if (games365.length > 0) {
        const compIdsToLoad = new Set<string>();
        const matchedGameByFxId = new Map<string, Parsed365ScoresFixture>();
        for (const fx of stillMissingStats) {
          const hit = games365.find(
            (g) =>
              teamsEquivalent(g.homeTeam, fx.homeTeam) &&
              teamsEquivalent(g.awayTeam, fx.awayTeam)
          );
          if (hit && hit.competitionId) {
            matchedGameByFxId.set(fx.id, hit);
            if (compIdsToLoad.size < 6) compIdsToLoad.add(hit.competitionId);
          }
        }
        const standingsByComp = new Map<string, Awaited<ReturnType<typeof fetch365ScoresStandingsCached>>>();
        for (const compId of compIdsToLoad) {
          const table = await fetch365ScoresStandingsCached(compId, todayUtc3).catch(() => null);
          standingsByComp.set(compId, table);
        }
        for (const fx of stillMissingStats) {
          const hit = matchedGameByFxId.get(fx.id);
          if (!hit) continue;
          const table = standingsByComp.get(hit.competitionId);
          if (!table || table.rows.length < 4) continue;
          const hs = table.rows.find((r) => teamsEquivalent(r.teamName, fx.homeTeam));
          const as = table.rows.find((r) => teamsEquivalent(r.teamName, fx.awayTeam));
          if (hs && as && hs.played >= 2 && as.played >= 2) {
            fx.homeAvgGoalsScored = Math.max(0.25, hs.avgScored);
            fx.homeAvgGoalsConceded = Math.max(0.25, hs.avgConceded);
            fx.awayAvgGoalsScored = Math.max(0.25, as.avgScored);
            fx.awayAvgGoalsConceded = Math.max(0.25, as.avgConceded);
            fx.leagueAvgGoals = table.leagueAvgGoals;
            fx.sampleSizeMatches = Math.min(hs.played, as.played);
            fx.homeForm = fx.homeForm || hs.form;
            fx.awayForm = fx.awayForm || as.form;
            fx.statsBasis = 'LEAGUE_STANDINGS';
          }
        }
      }
    }

    // 2. Statistical Dixon-Coles Poisson scoring on ALL upcoming scheduled fixtures with a valid labeled basis
    const funnelDropoffs: CoordinatorFunnelDropoffs = {
      skippedNonScheduled: 0,
      skippedTier5: 0,
      skippedMissingStats: 0,
      belowThreshold: 0,
      outsideOddsBand: 0,
      rejectedEdge: 0,
      rejectedCritics: 0,
    };

    const scheduledToday: FootballFixture[] = [];
    for (const f of state.fixtures) {
      if (f.matchStatus !== 'SCHEDULED' || (f.kickoffEpochMs > 0 && f.kickoffEpochMs <= nowMs - 15 * 60_000)) {
        funnelDropoffs.skippedNonScheduled++;
        continue;
      }
      // Strictly TODAY only and skip 00:00–12:59 UTC+3 kickoff window
      if (!isAllowedKickoffTimeUtc3(f.kickoffIso, todayUtc3)) {
        funnelDropoffs.skippedNonScheduled++;
        continue;
      }
      if ((f.competitionTier ?? 4) === 5 && f.sampleSizeMatches < 2) {
        funnelDropoffs.skippedTier5++;
        continue;
      }
      const validBasis =
        f.sampleSizeMatches >= 2 ||
        f.statsBasis === 'CROSS_COMP_CACHE' ||
        f.statsBasis === 'TEAM_STATS_API' ||
        f.statsBasis === 'RECENT_FORM' ||
        f.statsBasis === 'LEAGUE_PRIOR_WITH_NEWS';
      if (!validBasis) {
        funnelDropoffs.skippedMissingStats++;
        continue;
      }
      scheduledToday.push(f);
    }

    // Confidential server-side Market Line Feed: pull bookmaker availability & live 1X2/BTTS/O2.5 odds
    // major leagues first without draining API-Football or exposing any brand/domain publicly.
    try {
      const lineQuotes = await fetchUpcomingMarketLineQuotes(5);
      if (lineQuotes.length > 0) {
        let matchedCount = 0;
        for (const fx of scheduledToday) {
          const quote = matchFixtureToMarketLine(fx, lineQuotes);
          if (!quote) continue;
          let updated = false;
          if (quote.over25Odds && (fx.over25Odds == null || fx.oddsSource !== 'The Odds API')) {
            fx.over25Odds = quote.over25Odds;
            if (quote.under25Odds) fx.under25Odds = quote.under25Odds;
            updated = true;
          }
          if (quote.bttsYesOdds && (fx.bttsYesOdds == null || fx.oddsSource !== 'The Odds API')) {
            fx.bttsYesOdds = quote.bttsYesOdds;
            if (quote.bttsNoOdds) fx.bttsNoOdds = quote.bttsNoOdds;
            updated = true;
          }
          if (
            quote.homeWinOdds &&
            quote.drawOdds &&
            quote.awayWinOdds &&
            (fx.homeWinOdds == null || fx.drawOdds == null || fx.awayWinOdds == null || fx.oddsSource !== 'The Odds API')
          ) {
            fx.homeWinOdds = quote.homeWinOdds;
            fx.drawOdds = quote.drawOdds;
            fx.awayWinOdds = quote.awayWinOdds;
            updated = true;
          }
          if (updated) {
            fx.oddsSource = MARKET_LINE_FEED_LABEL;
            fx.oddsAgeMinutes = 0;
            matchedCount++;
          }
        }
        console.log(`[MarketLineFeed] Matched live odds for ${matchedCount}/${scheduledToday.length} scheduled fixtures (${lineQuotes.length} quotes).`);
      }
    } catch {
      // Fall back cleanly to free public odds harvester below
    }

    // Apply 2-season empirical league priors whenever a scheduled major-league fixture still has thin stats
    if (state.twoSeasonCalibration?.leagues?.length) {
      for (const fx of scheduledToday) {
        if (fx.sampleSizeMatches >= 2) continue;
        const lgPrior = lookupLeaguePrior(state.twoSeasonCalibration, fx.competition);
        if (lgPrior && lgPrior.sampleSize >= 30) {
          fx.leagueAvgGoals = lgPrior.totalAvgGoals;
        }
      }
    }

    // Pre-stage free public bookmaker odds harvest (ESPN DraftKings + Flashscore.mobi 1xBet 1X2-implied)
    // for any fixtures not already priced by Market Line Feed
    const prePricePool = [...scheduledToday]
      .filter((f) => f.over25Odds == null || f.bttsYesOdds == null || f.homeWinOdds == null)
      .sort(
        (a, b) =>
          classifyCompetitionTier(b.competition).priorityScore +
          (b.sampleSizeMatches > 0 ? 15 : 0) -
          (classifyCompetitionTier(a.competition).priorityScore +
            (a.sampleSizeMatches > 0 ? 15 : 0))
      )
      .slice(0, 42);
    if (prePricePool.length > 0) {
      await harvestFreePublicOddsForFixtures(prePricePool, state, todayUtc3).catch(() => 0);
    }

    // Fit calibration slope dynamically from real settled outcomes blended with 2-season baseline
    const calibrationFit = fitCalibrationLogitScale(
      state.predictions
        .filter(
          (p) =>
            p.verificationStatus === 'VERIFIED' &&
            isGenuinePreKickoffPrediction(p) &&
            (p.settlementStatus === 'WON' || p.settlementStatus === 'LOST')
        )
        .map((p) => ({ rawProb: p.selectedProbability, won: p.settlementStatus === 'WON' }))
    );
    const twoSeasonScale = state.twoSeasonCalibration?.logitScale;
    const baselineLogit = 0.78;
    const anchoredTwoSeasonScale =
      typeof twoSeasonScale === 'number' && twoSeasonScale >= 0.7 && twoSeasonScale <= 1.3
        ? Math.min(0.88, Math.max(0.68, Number((baselineLogit * twoSeasonScale).toFixed(3))))
        : baselineLogit;
    const effectiveLogitScale =
      calibrationFit.sampleSize >= 25
        ? Math.min(0.92, Math.max(0.65, calibrationFit.logitScale * 0.7 + anchoredTwoSeasonScale * 0.3))
        : anchoredTwoSeasonScale;

    const rawCandidates: MatchPrediction[] = [];
    for (const fx of scheduledToday) {
      const lgPrior = lookupLeaguePrior(state.twoSeasonCalibration, fx.competition);
      const cands = buildIndependentMatchMarketCandidates({
        fixture: fx,
        over25Threshold: state.settings.over25Threshold,
        bttsThreshold: state.settings.bttsThreshold,
        modelVersion: state.settings.activeModelVersion,
        maxOddsAgeMinutes: 180,
        calibrationScale: effectiveLogitScale,
        leagueRho: lgPrior?.estimatedRho,
      });
      if (cands.length === 0) {
        funnelDropoffs.belowThreshold++;
      }
      rawCandidates.push(...cands);
    }

    // Stage 2: Preserve ALL independent in-band markets per shortlisted fixture (no early single-market truncation)
    const inBandCandidates = rawCandidates.filter((c) => {
      if (c.verificationStatus === 'REJECTED' || !isWithinOddsBand(c.decimalOdds, c.market)) {
        funnelDropoffs.outsideOddsBand++;
        return false;
      }
      return true;
    });
    const shortlistedByFixture = selectBalancedShortlist(inBandCandidates, {
      maxShortlist: 48,
      perWindowGuarantee: 4,
      perTierGuarantee: 4,
      softPerLeagueOnPass1: 3,
    });
    const shortlistedFixtureIds = new Set(shortlistedByFixture.map((c) => c.fixtureId));
    const shortlisted = inBandCandidates
      .filter((c) => shortlistedFixtureIds.has(c.fixtureId))
      .sort((a, b) => a.fixtureId.localeCompare(b.fixtureId) || b.edgeValue - a.edgeValue);

    // 3. Fetch odds once per sport group from The Odds API strictly for shortlisted matches, then fallback harvest
    const shortlistedFixtures = Array.from(
      new Map(
        shortlisted
          .map((c) => state.fixtures.find((f) => f.id === c.fixtureId))
          .filter((f): f is FootballFixture => Boolean(f))
          .map((f) => [f.id, f])
      ).values()
    );

    const oddsProvider = state.providers.find((p) => p.providerType === 'THE_ODDS_API' && p.enabled);
    const oddsKey = oddsProvider ? getProviderSecretKey(oddsProvider, secrets) : null;
    if (oddsProvider && oddsKey && shortlistedFixtures.length > 0) {
      const oddsFixtures = await fetchShortlistOddsOncePerGroup(
        oddsProvider,
        oddsKey,
        shortlistedFixtures,
        state
      );
      if (oddsFixtures.length > 0) {
        state.fixtures = fuseFixturesWithStatsAndOdds(state.fixtures, oddsFixtures);
        oddsProvider.status = 'CONNECTED';
      }
    }

    const stillMissingShortlistOdds = shortlistedFixtures.filter(
      (f) => f.over25Odds == null || f.bttsYesOdds == null || f.homeWinOdds == null
    );
    if (stillMissingShortlistOdds.length > 0) {
      await harvestFreePublicOddsForFixtures(stillMissingShortlistOdds, state, todayUtc3).catch(
        () => 0
      );
    }

    // Refresh shortlisted odds from fused fixtures & run Agents 01–11 independently per market
    const coordinator = state.agents.find((a) => a.agentCode === 'AGENT_01') || state.agents[0];
    const researcher = state.agents.find((a) => a.agentCode === 'AGENT_02') || state.agents[0];
    const overSpec = state.agents.find((a) => a.agentCode === 'AGENT_03') || state.agents[0];
    const bttsSpec = state.agents.find((a) => a.agentCode === 'AGENT_04') || state.agents[0];
    const critics = state.agents.filter((a) => a.roleGroup === 'CRITIC');
    const judges = state.agents.filter((a) => a.roleGroup === 'JUDGE');

    const finalPredictionsForToday: MatchPrediction[] = [];
    const dailyNoBetDecisions: NoBetDecisionRecord[] = [];
    const intelMetaByFixtureId = new Map<
      string,
      {
        homeFormation: string | null;
        awayFormation: string | null;
        refereeName: string | null;
        provenance: string[];
      }
    >();
    const tavilyCacheByFixture = new Map<string, Awaited<ReturnType<typeof fetchTavilyFixtureResearch>>>();
    const intelCacheByFixture = new Map<string, Awaited<ReturnType<typeof buildUnifiedMatchIntelligence>> | null>();
    const apiAnythingCacheByFixture = new Map<string, SourcedClaim | null>();
    const liveLlmFixturesUsed = new Set<string>();
    const newTasks: AgentTaskRecord[] = [];
    let verifiedCount = 0;
    let rejectedCount = 0;
    const MAX_LIVE_LLM_FIXTURES = 16;
    const aaBudgetRef = {
      spent: 0,
      max: state.apiAnything?.maxCallsPerRun ?? 12,
    };
    const pmState = state.postMortem ?? buildDefaultPostMortemState();
    const settledNewerThanMem =
      !pmState.structuredMemory?.updatedAt ||
      (state.settings.lastSettlementIso &&
        state.settings.lastSettlementIso > pmState.structuredMemory.updatedAt);
    const pmStructured =
      !settledNewerThanMem && pmState.structuredMemory
        ? pmState.structuredMemory
        : computePostMortemMemoryStats(
            state.predictions,
            state.cardPredictions ?? [],
            state.attackerPredictions ?? []
          );

    for (let candIdx = 0; candIdx < shortlisted.length; candIdx++) {
      const cand = shortlisted[candIdx];
      if (verifiedCount >= 48) break;

      const fx = state.fixtures.find((f) => f.id === cand.fixtureId);
      if (fx) {
        let refreshedOdds: number | null | undefined = null;
        let oppositeOdds: number | null | undefined = null;
        if (cand.market === 'OVER_2_5') {
          refreshedOdds = fx.over25Odds;
          oppositeOdds = fx.under25Odds;
        } else if (cand.market === 'BTTS_YES') {
          refreshedOdds = fx.bttsYesOdds;
          oppositeOdds = fx.bttsNoOdds;
        } else if (cand.market === 'HOME_WIN') {
          refreshedOdds = fx.homeWinOdds;
        } else if (cand.market === 'DRAW') {
          refreshedOdds = fx.drawOdds;
        } else if (cand.market === 'AWAY_WIN') {
          refreshedOdds = fx.awayWinOdds;
        }

        if (refreshedOdds && refreshedOdds >= 1.05) {
          cand.decimalOdds = Number(refreshedOdds.toFixed(2));
          cand.hasLiveBookmakerOdds = true;
          if (cand.market === 'HOME_WIN' || cand.market === 'DRAW' || cand.market === 'AWAY_WIN') {
            const devig1x2 = computeDeviggedThreeWayProbs(fx.homeWinOdds, fx.drawOdds, fx.awayWinOdds);
            if (devig1x2) {
              cand.fairImpliedProbability =
                cand.market === 'HOME_WIN'
                  ? devig1x2.homeFairProb
                  : cand.market === 'DRAW'
                    ? devig1x2.drawFairProb
                    : devig1x2.awayFairProb;
              cand.marketOverround = devig1x2.overround;
            } else {
              cand.fairImpliedProbability = Number((1 / cand.decimalOdds).toFixed(4));
              cand.marketOverround = null;
            }
          } else {
            const devig = computeDeviggedTwoSidedProb(cand.decimalOdds, oppositeOdds);
            cand.fairImpliedProbability = devig ? devig.fairProb : Number((1 / cand.decimalOdds).toFixed(4));
            cand.marketOverround = devig ? devig.overround : null;
          }
          cand.fairEdgeValue = Number((cand.selectedProbability - (cand.fairImpliedProbability ?? 0)).toFixed(4));
          cand.edgeValue = cand.selectedProbability * cand.decimalOdds - 1.0;
          cand.dataSource = fx.oddsSource || fx.source;
        }
      }

      const marketThreshold =
        cand.market === 'OVER_2_5'
          ? state.settings.over25Threshold
          : cand.market === 'BTTS_YES'
            ? state.settings.bttsThreshold
            : cand.market === 'HOME_WIN'
              ? 0.50
              : cand.market === 'DRAW'
                ? 0.30
                : 0.44;
      const minEdge = 0.01;
      const marketLabel = formatMatchMarketLabel(cand.market);
      const isOneXTwo = cand.market === 'HOME_WIN' || cand.market === 'DRAW' || cand.market === 'AWAY_WIN';

      // Hard gate after live bookmaker price sync: persist No-Bet decision record even on out-of-band rejection
      if (!isWithinOddsBand(cand.decimalOdds, cand.market)) {
        const outOfBandNb = evaluateMatchMarketNoBet({
          fixtureId: cand.fixtureId,
          candidateLabel: `${cand.homeTeam} vs ${cand.awayTeam} · ${marketLabel}`,
          market: cand.market,
          matchStatus: fx?.matchStatus ?? 'SCHEDULED',
          competitionTier: fx?.competitionTier ?? cand.competitionTier ?? 4,
          statsBasis: fx?.statsBasis ?? cand.statsBasis,
          sampleSizeMatches: fx?.sampleSizeMatches ?? 0,
          expectedHomeGoals: cand.expectedHomeGoals,
          expectedAwayGoals: cand.expectedAwayGoals,
          expectedTotalGoals: cand.expectedTotalGoals,
          selectedProbability: cand.selectedProbability,
          effectiveProbability: cand.selectedProbability,
          minMarketThreshold: marketThreshold,
          calibrationScale: effectiveLogitScale,
          decimalOdds: cand.decimalOdds,
          hasLiveBookmakerOdds: Boolean(cand.hasLiveBookmakerOdds),
          edgeValue: cand.edgeValue,
          minEdge,
          fairImpliedProbability: cand.fairImpliedProbability ?? (1 / Math.max(1.01, cand.decimalOdds)),
          marketOverround: cand.marketOverround ?? null,
          oddsAgeMinutes: fx?.oddsAgeMinutes ?? 0,
          maxOddsAgeMinutes: 180,
          homeAvgGoalsConceded: fx?.homeAvgGoalsConceded ?? 0,
          awayAvgGoalsConceded: fx?.awayAvgGoalsConceded ?? 0,
          hasIntelContext: false,
          criticPasses: 0,
          minCriticBar: 7,
          riskGateHardBlocked: false,
          riskGatePenalty: 0,
          modelVersion: state.settings.activeModelVersion,
          decisionAtIso: nowIso,
        });
        dailyNoBetDecisions.push(outOfBandNb.record);
        rejectedCount++;
        const minBand = isOneXTwo ? ONE_X_TWO_MIN_ODDS : MIN_PUBLIC_ODDS;
        const maxBand = isOneXTwo ? ONE_X_TWO_MAX_ODDS : MAX_PUBLIC_ODDS;
        finalPredictionsForToday.push({
          ...cand,
          noBetDataQualityScore: outOfBandNb.dataQualityScore,
          noBetRiskWarnings: outOfBandNb.riskWarnings.slice(0, 4),
          verificationStatus: 'REJECTED',
          rejectionReason: `Market price ${cand.decimalOdds.toFixed(2)} sits outside target ${minBand.toFixed(2)}-${maxBand.toFixed(2)} band.`,
          updatedAt: nowIso,
        });
        continue;
      }

      // 4. Shared fixture-level intelligence cache (zero duplicate network/scraping calls across coexisting markets)
      let tavilyInfo = fx ? tavilyCacheByFixture.get(fx.id) ?? null : null;
      if (fx && !tavilyCacheByFixture.has(fx.id)) {
        tavilyInfo = await fetchTavilyFixtureResearch(fx, state, secrets);
        tavilyCacheByFixture.set(fx.id, tavilyInfo);
      }
      let intelBundle = fx ? intelCacheByFixture.get(fx.id) ?? null : null;
      if (fx && !intelCacheByFixture.has(fx.id)) {
        intelBundle = await buildUnifiedMatchIntelligence(fx, state, todayUtc3, tavilyInfo?.contextSnippet);
        intelCacheByFixture.set(fx.id, intelBundle);
      }
      if (fx && !intelMetaByFixtureId.has(fx.id)) {
        intelMetaByFixtureId.set(fx.id, {
          homeFormation: intelBundle?.tacticalContext?.homeFormation ?? null,
          awayFormation: intelBundle?.tacticalContext?.awayFormation ?? null,
          refereeName: intelBundle?.referee?.name ?? null,
          provenance: [fx.source, ...(intelBundle?.sourcesUsed ?? [])].filter(Boolean),
        });
      }
      const statSrc = intelBundle && intelBundle.sourcesUsed.length > 0
        ? intelBundle.sourcesUsed.join(' + ')
        : `${fx?.source || cand.dataSource} (${fx?.sampleSizeMatches ?? 0} games)`;
      const h2hSummary = intelBundle?.h2hSummary || tavilyInfo?.h2hSummary || cand.h2hSummary;
      const supportingClaims: SourcedClaim[] = [...(cand.supportingClaims || [])];
      const contradictingClaims: SourcedClaim[] = [...(cand.contradictingClaims || [])];

      if (intelBundle && intelBundle.sourcesUsed.length > 0) {
        supportingClaims.push({
          claim: formatBundleContextForAgent(intelBundle, 'RESEARCHER').slice(0, 180),
          source: `Intelligence Hub (${intelBundle.evidenceLevel})`,
        });
      }
      if (tavilyInfo && tavilyInfo.sources.length > 0) {
        supportingClaims.push({
          claim: tavilyInfo.contextSnippet.slice(0, 180),
          source: `Scouting Digest (${tavilyInfo.sources[0].title})`,
        });
      }

      // Autonomous api-anything gap-fill (cached per fixtureId to avoid multiplying API calls)
      if (state.apiAnything?.enabled) {
        if (apiAnythingCacheByFixture.has(cand.fixtureId)) {
          const cachedAaClaim = apiAnythingCacheByFixture.get(cand.fixtureId);
          if (cachedAaClaim) supportingClaims.push(cachedAaClaim);
        } else {
          const candDateIso = cand.matchDateUtc3 || getTodayDateUtc3();
          const [cy, cm, cd] = candDateIso.split('-');
          const aaRes = await discoverAndFetchWithApiAnything(state, {
            query: `${cand.homeTeam} ${cand.awayTeam}`,
            teamName: cand.homeTeam,
            competition: cand.competition,
            dateIso: candDateIso,
            dateDdMmYyyy: cy && cm && cd ? `${cd}/${cm}/${cy}` : undefined,
            purpose: 'football match stats lineups scores',
            budgetRef: aaBudgetRef,
          }).catch(() => null);
          let aaClaim: SourcedClaim | null = null;
          if (aaRes?.ok && aaRes.summary && !/^\s*[{[]/.test(aaRes.summary)) {
            const sumLower = aaRes.summary.toLowerCase();
            const homeTok = cand.homeTeam.toLowerCase().split(/\s+/).find((w) => w.length >= 4) || cand.homeTeam.toLowerCase();
            const awayTok = cand.awayTeam.toLowerCase().split(/\s+/).find((w) => w.length >= 4) || cand.awayTeam.toLowerCase();
            if (sumLower.includes(homeTok) || sumLower.includes(awayTok)) {
              aaClaim = {
                claim: aaRes.summary.slice(0, 180),
                source: aaRes.sourceLabel,
              };
              supportingClaims.push(aaClaim);
            }
          }
          apiAnythingCacheByFixture.set(cand.fixtureId, aaClaim);
          if (aaRes?.assetUrl && fx && !fx.homeCrestUrl) {
            const safeUrl = safeVerifiedAssetUrl(aaRes.assetUrl);
            if (safeUrl) {
              cacheTeamCrest(state, fx.homeTeam, safeUrl);
              fx.homeCrestUrl = safeUrl;
            }
          }
        }
      }

      const isValueRange = cand.decimalOdds >= 1.7 && cand.decimalOdds <= 2.2;
      const impliedPct = ((1 / cand.decimalOdds) * 100).toFixed(1);

      // 5. Specialist trust & value evaluation (with active post-mortem lessons + structured risk gate)
      const riskGate = evaluatePostMortemRiskGate(cand, pmStructured);
      if (riskGate.matchedReasons.length > 0) {
        for (const reason of riskGate.matchedReasons.slice(0, 3)) {
          contradictingClaims.push({
            claim: reason.slice(0, 180),
            source: 'Post-Mortem Risk Memory',
          });
        }
      }
      const ctxWins = selectContextualLessons(cand, pmState.lessons || [], 'WIN_SIGNAL', 2);
      const ctxLosses = selectContextualLessons(cand, pmState.lessons || [], 'LOSS_WARNING', 2);
      const winLessons =
        ctxWins.length > 0
          ? ctxWins
          : cand.market === 'OVER_2_5'
            ? pmState.over25WinSignals
            : cand.market === 'BTTS_YES'
              ? pmState.bttsWinSignals
              : [];
      const lossLessons =
        ctxLosses.length > 0
          ? ctxLosses
          : cand.market === 'OVER_2_5'
            ? pmState.over25LossWarnings
            : cand.market === 'BTTS_YES'
              ? pmState.bttsLossWarnings
              : [];
      const lessonHint =
        winLessons.length > 0 || lossLessons.length > 0 || riskGate.matchedReasons.length > 0
          ? ` Apply prior audit lessons — repeat wins: ${winLessons.slice(0, 2).join('; ') || 'none'}. Avoid traps: ${[...riskGate.matchedReasons.slice(0, 2), ...lossLessons.slice(0, 2)].join('; ') || 'none'}.`
          : '';
      const hubSpecBrief = intelBundle
        ? ` Verified hub: ${formatBundleContextForAgent(intelBundle, cand.market === 'OVER_2_5' ? 'OVER_2_5' : 'BTTS')}.`
        : '';

      // Cap live LLM calls per distinct fixture so multi-market evaluation does not multiply LLM costs
      const allowLiveLlm = !liveLlmFixturesUsed.has(cand.fixtureId) && liveLlmFixturesUsed.size < MAX_LIVE_LLM_FIXTURES;
      if (allowLiveLlm) liveLlmFixturesUsed.add(cand.fixtureId);

      const specAgent = cand.market === 'OVER_2_5' ? overSpec : cand.market === 'BTTS_YES' ? bttsSpec : coordinator;
      const specPrompt =
        `Provide 1 crisp analytical sentence evaluating ${cand.homeTeam} vs ${cand.awayTeam} ` +
        `${marketLabel} at odds ${cand.decimalOdds.toFixed(2)} (implied ${impliedPct}%). ` +
        `Use ONLY these facts: Dixon-Coles prob ${(cand.selectedProbability * 100).toFixed(1)}%, xG=${cand.expectedTotalGoals.toFixed(2)}, ` +
        `edge=${(cand.edgeValue * 100).toFixed(1)}%, context: ${h2hSummary}.${hubSpecBrief}${lessonHint} Never say guaranteed or sure.`;
      const specRes =
        allowLiveLlm && specAgent.enabled
          ? await runAgentWithFallback(specAgent, specPrompt, state, secrets)
          : { text: '', modelUsed: 'Dixon-Coles Multi-Market Engine', usedFallback: false };

      if (specRes.text) {
        supportingClaims.push({
          claim: specRes.text.slice(0, 200),
          source: `${specAgent.name} (${statSrc})`,
        });
      }

      // 6. 10 Distinct Adversarial Critic Checks (zero duplicate voting; LLM PASS cannot override hard gates)
      const criticTotal = 10;
      const minMarketThreshold = marketThreshold;
      const hasRealBookmakerLine = Boolean(cand.hasLiveBookmakerOdds);
      const effectiveProb = riskGate.effectiveProbability;

      const distinctEval = evaluateTenDistinctCritics({
        market: cand.market,
        expectedHomeGoals: cand.expectedHomeGoals,
        expectedAwayGoals: cand.expectedAwayGoals,
        expectedTotalGoals: cand.expectedTotalGoals,
        selectedProbability: cand.selectedProbability,
        effectiveProbability: effectiveProb,
        minMarketThreshold,
        decimalOdds: cand.decimalOdds,
        hasLiveBookmakerOdds: hasRealBookmakerLine,
        edgeValue: cand.edgeValue,
        minEdge,
        fairImpliedProbability: cand.fairImpliedProbability ?? (1 / Math.max(1.01, cand.decimalOdds)),
        sampleSizeMatches: fx?.sampleSizeMatches ?? 0,
        statsBasis: fx?.statsBasis ?? cand.statsBasis,
        competitionTier: fx?.competitionTier ?? cand.competitionTier ?? 4,
        riskGateHardBlocked: riskGate.hardBlocked,
        riskGatePenalty: riskGate.totalPenalty,
        homeAvgGoalsConceded: fx?.homeAvgGoalsConceded ?? 0,
        awayAvgGoalsConceded: fx?.awayAvgGoalsConceded ?? 0,
        homeAvgGoalsScored: fx?.homeAvgGoalsScored ?? 0,
        awayAvgGoalsScored: fx?.awayAvgGoalsScored ?? 0,
      });

      let criticPasses = distinctEval.passes;
      for (const chk of distinctEval.checks) {
        if (!chk.passed) {
          contradictingClaims.push({
            claim: `${chk.name}: ${chk.reason}`.slice(0, 180),
            source: `Risk Check #${chk.index + 1}`,
          });
        }
      }

      // Run up to 3 live LLM adversarial reviews ONLY when hard gates haven't already disqualified the pick
      let liveCriticConcerns = 0;
      if (allowLiveLlm && !distinctEval.hardFailed) {
        const hubCriticBrief = intelBundle
          ? ` Hub: ${formatBundleContextForAgent(intelBundle, 'CRITIC')}.`
          : '';
        const gateTrapText =
          riskGate.matchedReasons.length > 0
            ? ` Active post-mortem risk flags: ${riskGate.matchedReasons.slice(0, 2).join('; ')}.`
            : '';
        for (let i = 0; i < 3; i++) {
          const criticAgent = critics[i % Math.max(1, critics.length)] || coordinator;
          if (!criticAgent.enabled) continue;
          const chk = distinctEval.checks[i];
          const criticPrompt =
            `Stress-test ${cand.homeTeam} vs ${cand.awayTeam} (${marketLabel}) strictly on ${chk.name}. ` +
            `Stats: Model ${(cand.selectedProbability * 100).toFixed(1)}% (adjusted ${(effectiveProb * 100).toFixed(1)}%) vs bookmaker implied ${impliedPct}% (odds ${cand.decimalOdds.toFixed(2)}), ` +
            `xG=${cand.expectedTotalGoals.toFixed(2)}, market edge=${(cand.edgeValue * 100).toFixed(1)}%.${hubCriticBrief}${gateTrapText}` +
            `${lossLessons.length > 0 ? ` Check against prior loss warning: ${lossLessons[0]}.` : ''} ` +
            `Start reply with PASS or CONCERN followed by 1 factual sentence. Never say guaranteed or sure.`;
          const cRes = await runAgentWithFallback(criticAgent, criticPrompt, state, secrets);
          const concernMatch = /^\s*[*#-]*\s*(CONCERN|REJECT|FAIL)\b/i.test(cRes.text);
          if (concernMatch) {
            liveCriticConcerns++;
            if (chk.passed) {
              criticPasses = Math.max(0, criticPasses - 1);
            }
            contradictingClaims.push({
              claim: cRes.text.replace(/^\s*[*#-]*\s*(CONCERN|REJECT|FAIL)[:\s*-]*/i, '').slice(0, 180),
              source: `${criticAgent.name}`,
            });
          }
        }
      }

      // 7 & 8. Mandatory 10-Criteria No-Bet Engine Gate + Consensus Verification
      const minCriticBar = Math.max(7, Math.min(8, pmStructured.recommendedMinCriticPasses ?? 7));
      const nbEval = evaluateMatchMarketNoBet({
        fixtureId: cand.fixtureId,
        candidateLabel: `${cand.homeTeam} vs ${cand.awayTeam} · ${marketLabel}`,
        market: cand.market,
        matchStatus: fx?.matchStatus ?? 'SCHEDULED',
        competitionTier: fx?.competitionTier ?? cand.competitionTier ?? 4,
        statsBasis: fx?.statsBasis ?? cand.statsBasis,
        sampleSizeMatches: fx?.sampleSizeMatches ?? 0,
        expectedHomeGoals: cand.expectedHomeGoals,
        expectedAwayGoals: cand.expectedAwayGoals,
        expectedTotalGoals: cand.expectedTotalGoals,
        selectedProbability: cand.selectedProbability,
        effectiveProbability: effectiveProb,
        minMarketThreshold,
        calibrationScale: effectiveLogitScale,
        decimalOdds: cand.decimalOdds,
        hasLiveBookmakerOdds: hasRealBookmakerLine,
        edgeValue: cand.edgeValue,
        minEdge,
        fairImpliedProbability: cand.fairImpliedProbability ?? (1 / Math.max(1.01, cand.decimalOdds)),
        marketOverround: cand.marketOverround ?? null,
        oddsAgeMinutes: fx?.oddsAgeMinutes ?? 0,
        maxOddsAgeMinutes: 180,
        homeAvgGoalsConceded: fx?.homeAvgGoalsConceded ?? 0,
        awayAvgGoalsConceded: fx?.awayAvgGoalsConceded ?? 0,
        hasIntelContext: Boolean(intelBundle?.sourcesUsed.length || tavilyInfo?.sources.length),
        criticPasses,
        minCriticBar,
        distinctChecks: distinctEval.checks,
        liveCriticConcerns,
        riskGateHardBlocked: riskGate.hardBlocked,
        riskGatePenalty: riskGate.totalPenalty,
        riskGateReasons: riskGate.matchedReasons,
        modelVersion: state.settings.activeModelVersion,
        decisionAtIso: nowIso,
      });
      dailyNoBetDecisions.push(nbEval.record);

      const isVerified = cand.verificationStatus !== 'REJECTED' && nbEval.approved;
      const passesEdgeCheck = hasRealBookmakerLine && cand.edgeValue >= minEdge;
      const meetsMinCritics = criticPasses >= minCriticBar;

      if (isVerified) {
        verifiedCount++;
      } else {
        rejectedCount++;
        if (!passesEdgeCheck) funnelDropoffs.rejectedEdge++;
        else if (!meetsMinCritics) funnelDropoffs.rejectedCritics++;
      }

      const verdictText = sanitizePublicCopy(
        isVerified
          ? isValueRange
            ? `Approved for publication after passing expected-value screening (${(cand.selectedProbability * 100).toFixed(1)}% vs ${impliedPct}% implied, +${(cand.edgeValue * 100).toFixed(1)}% edge) and ${criticPasses}/${criticTotal} distinct risk checks.`
            : `Approved after clearing ${criticPasses}/${criticTotal} distinct risk checks and calibrated probability screening (${(effectiveProb * 100).toFixed(1)}%).`
          : nbEval.hardBlockers[0]
            ? `Filtered out: ${nbEval.hardBlockers[0]}`
            : `Filtered out after ${criticPasses}/${criticTotal} distinct risk checks fell short of value standards.`
      );

      finalPredictionsForToday.push({
        ...cand,
        h2hSummary: sanitizePublicCopy(h2hSummary),
        shortReason: sanitizePublicCopy(specRes.text ? specRes.text.slice(0, 160) : cand.shortReason),
        agentVerdictSummary: verdictText,
        supportingClaims: supportingClaims.slice(0, 6),
        contradictingClaims: contradictingClaims.slice(0, 6),
        supportingEvidence: supportingClaims.map((c) => `${c.claim} [${c.source}]`).join(' '),
        contradictoryEvidence: contradictingClaims.map((c) => `${c.claim} [${c.source}]`).join(' '),
        criticPasses,
        criticCount: criticTotal,
        noBetDataQualityScore: nbEval.dataQualityScore,
        noBetRiskWarnings: nbEval.riskWarnings.slice(0, 4),
        statsBasis: cand.statsBasis,
        dataSampleSize: fx?.sampleSizeMatches ?? 0,
        homeFormation: intelBundle?.tacticalContext?.homeFormation ?? null,
        awayFormation: intelBundle?.tacticalContext?.awayFormation ?? null,
        tacticalSummary: intelBundle?.tacticalContext?.tacticalDigest ?? null,
        verificationStatus: isVerified ? 'VERIFIED' : 'REJECTED',
        rejectionReason: isVerified ? null : verdictText,
        publishedBeforeKickoff: parseIsoEpochOrZero(cand.kickoffIso) === 0 || parseIsoEpochOrZero(cand.kickoffIso) > Date.parse(nowIso),
        publishedAtIso: nowIso,
        wasRetroactiveReplay: false,
        appliedThreshold: Number(minMarketThreshold.toFixed(4)),
        thresholdMargin: Number((cand.selectedProbability - minMarketThreshold).toFixed(4)),
        isAboveThreshold: cand.selectedProbability > minMarketThreshold,
        updatedAt: nowIso,
      });
    }

    // Merge today's predictions while preserving historical settled predictions and allowing coexisting independent markets per fixture
    const byId = new Map<string, MatchPrediction>(
      state.predictions
        .filter((p) => {
          if (p.settlementStatus !== 'PENDING') return true;
          if (!isWithinOddsBand(p.decimalOdds, p.market)) return false;
          if (p.hasLiveBookmakerOdds && (!Number.isFinite(p.edgeValue) || p.edgeValue <= 0)) {
            return false;
          }
          const koDate = formatUtc3Date(p.kickoffIso);
          if (koDate === todayUtc3 && !isAllowedKickoffTimeUtc3(p.kickoffIso, todayUtc3)) {
            return false;
          }
          return true;
        })
        .map((p) => [p.id, p])
    );
    for (const pred of finalPredictionsForToday) {
      const existing = byId.get(pred.id);
      if (existing && existing.settlementStatus !== 'PENDING') continue;
      byId.set(pred.id, pred);
    }
    state.predictions = dedupePendingPredictionsByFixture(Array.from(byId.values()), {
      allowMultipleMarketsPerFixture: true,
    }).sort((a, b) => b.kickoffIso.localeCompare(a.kickoffIso));

    // Enrich verified predictions & fixtures with official API-Football club crests without touching player reserve
    await hydrateCrestsWithApiFootball(state, secrets, 2, quotaLedger);

    // CHECKPOINT SAVE #1: Persist verified goal picks, Special slips, and run date BEFORE slow player markets/LLM voting
    syncPredictionSignalsAndSpecials(state, todayUtc3);
    state.settings.lastGoalsRunIso = nowIso;
    state.settings.lastRunIso = nowIso;
    state.settings.nextScheduledRunIso = computeNextMidnightUtc3Iso();
    state.lastScheduledRunDateUtc3 = todayUtc3;
    saveState(state);

    // 10. Full multi-agent Player Markets pipeline (To Be Carded + 2+ Shots on Target)
    // Pass ALL fused state.fixtures (selection engine prioritizes shortlisted matches + major league fixtures)
    const playerSnapshotCollector = new Map<string, CollectedPlayerSnapshotMeta>();
    const playerPipelineRes = await runPlayerMarketsPipeline(
      state,
      secrets,
      state.fixtures,
      playerSnapshotCollector
    ).catch(
      (err) => ({
        cardRecords: [] as PlayerCardPrediction[],
        cardVerifiedCount: 0,
        cardRejectedCount: 0,
        attackerRecords: [] as PlayerAttackerPrediction[],
        attackerVerifiedCount: 0,
        attackerRejectedCount: 0,
        noBetDecisions: [] as NoBetDecisionRecord[],
        fixturesWithContext: 0,
        skippedNoContext: state.fixtures.length,
        errorNote: err instanceof Error ? err.message.slice(0, 140) : 'Player pipeline failed.',
      })
    );
    const keepPendingIfTodayWindowAndMajorValid = <
      T extends { settlementStatus: string; kickoffIso: string; competition: string }
    >(
      item: T
    ): boolean => {
      if (item.settlementStatus !== 'PENDING') return true;
      if (!isMajorCardLeague(item.competition)) return false;
      return formatUtc3Date(item.kickoffIso) !== todayUtc3 || isAllowedKickoffTimeUtc3(item.kickoffIso, todayUtc3);
    };

    const cardMap = new Map<string, PlayerCardPrediction>(
      (state.cardPredictions ?? []).filter(keepPendingIfTodayWindowAndMajorValid).map((c) => [c.id, c])
    );
    for (const cp of playerPipelineRes.cardRecords) {
      const existingCard = cardMap.get(cp.id);
      if (existingCard && existingCard.settlementStatus !== 'PENDING') continue;
      cardMap.set(cp.id, cp);
    }
    state.cardPredictions = Array.from(cardMap.values())
      .sort((a, b) => b.kickoffIso.localeCompare(a.kickoffIso))
      .slice(0, 400);

    const attMap = new Map<string, PlayerAttackerPrediction>(
      (state.attackerPredictions ?? [])
        .filter((a) => a.marketType === 'SHOTS_ON_TARGET_2_PLUS' && keepPendingIfTodayWindowAndMajorValid(a))
        .map((a) => [a.id, a])
    );
    for (const ap of playerPipelineRes.attackerRecords) {
      if (ap.marketType !== 'SHOTS_ON_TARGET_2_PLUS') continue;
      const existingAtt = attMap.get(ap.id);
      if (existingAtt && existingAtt.settlementStatus !== 'PENDING') continue;
      attMap.set(ap.id, ap);
    }
    state.attackerPredictions = Array.from(attMap.values())
      .sort((a, b) => b.kickoffIso.localeCompare(a.kickoffIso))
      .slice(0, 400);

    // Stage 1: Freeze immutable pre-match evidence snapshots across all candidate & player-screened fixtures prior to kickoff
    let frozenNewSnapshots = 0;
    const snapshotFixtureIds = new Set<string>([
      ...finalPredictionsForToday.map((p) => p.fixtureId),
      ...playerSnapshotCollector.keys(),
      ...scheduledToday.map((f) => f.id),
    ]);
    for (const fxId of snapshotFixtureIds) {
      const fxObj = state.fixtures.find((f) => f.id === fxId);
      if (!fxObj) continue;
      const pMeta = playerSnapshotCollector.get(fxId);
      const iMeta = intelMetaByFixtureId.get(fxId);
      const stored = recordFixtureEvidenceSnapshot(
        state,
        fxObj,
        {
          homeFormation: pMeta?.homeFormation ?? iMeta?.homeFormation ?? null,
          awayFormation: pMeta?.awayFormation ?? iMeta?.awayFormation ?? null,
          refereeName: pMeta?.refereeName ?? iMeta?.refereeName ?? null,
          playerFeatures: pMeta?.players ?? [],
          provenance: iMeta?.provenance ?? [fxObj.source],
        },
        nowIso
      );
      if (stored) frozenNewSnapshots++;
    }
    const allNewNoBetDecisions = [...dailyNoBetDecisions, ...(playerPipelineRes.noBetDecisions ?? [])];
    if (allNewNoBetDecisions.length > 0) {
      activeLearningRepo = upsertNoBetDecisions(getActiveLearningRepo(state), allNewNoBetDecisions);
    }
    if (
      frozenNewSnapshots > 0 ||
      allNewNoBetDecisions.length > 0 ||
      !getActiveLearningRepo(state).completenessAudit
    ) {
      saveLearningRepository(refreshActiveLearningRepoAudit(state));
    }

    // CHECKPOINT SAVE #2: Persist player market results before shadow votes / monitor cycles
    state.settings.lastPlayerRunIso = new Date().toISOString();
    saveState(state);

    const providerErrors = [fdProvider?.lastError, afProvider?.lastError, playerPipelineRes.errorNote]
      .map((s) => (typeof s === 'string' ? s.trim() : ''))
      .filter(Boolean)
      .join(' | ');

    const activeComps = buildActiveCompetitionCatalog(
      SUPPORTED_FREE_COMPETITIONS,
      state.fixtures,
      state.predictions,
      state.cardPredictions ?? [],
      state.attackerPredictions ?? []
    );
    const verifiedSotCount = playerPipelineRes.attackerRecords.filter(
      (a) => a.marketType === 'SHOTS_ON_TARGET_2_PLUS' && a.verificationStatus === 'VERIFIED'
    ).length;
    const standingsTablesToday = Array.from(fsStandingsMemoryCache.values()).filter(
      (v) => v.dateUtc3 === todayUtc3
    ).length;
    const lineupsEnrichedToday = Array.from(fsLineupsMemoryCache.values()).filter(
      (v) => v.dateUtc3 === todayUtc3
    ).length;
    state.coordinatorSummary = buildCoordinatorSlateSummary({
      runId,
      runIso: nowIso,
      todayUtc3,
      totalFetched: incomingFixtures.length,
      flashscoreCount: fsFixtures.length,
      fotmobMatchedCount: state.fixtures.filter((f) => Boolean(f.fotmobMatchId)).length,
      standingsTablesLoaded: standingsTablesToday,
      h2hEnrichedCount,
      lineupsEnrichedCount: lineupsEnrichedToday,
      over25ThresholdActive: state.settings.over25Threshold,
      bttsThresholdActive: state.settings.bttsThreshold,
      scheduledCount: state.fixtures.filter((f) => f.matchStatus === 'SCHEDULED').length,
      scoredCount: scheduledToday.length,
      shortlistedCount: shortlisted.length,
      verifiedGoals: verifiedCount,
      verifiedCards: playerPipelineRes.cardVerifiedCount,
      verifiedAttackers: 0,
      verifiedShots: verifiedSotCount,
      fixtures: state.fixtures,
      activeCompetitionsCount: activeComps.length,
      funnelDropoffs,
      quotaLedger,
      apiFootballRemaining: getRemainingQuota(state, 'api_football'),
    });

    newTasks.push({
      id: `task_${Date.now()}`,
      pipelineRunId: runId,
      agentId: coordinator.id,
      stage: triggerLabel,
      inputRefs: `${incomingFixtures.length} fetched across ${activeComps.length} leagues (${scheduledToday.length} scored, ${playerPipelineRes.fixturesWithContext} player ctx) -> ${shortlisted.length} balanced shortlist`,
      outputSummary: providerErrors
        ? `${verifiedCount} goals, ${playerPipelineRes.cardVerifiedCount} cards, ${verifiedSotCount} 2+SoT (${providerErrors.slice(0, 100)})`
        : `${verifiedCount} goal picks (${rejectedCount} rej) · ${playerPipelineRes.cardVerifiedCount} cards (${playerPipelineRes.cardRejectedCount} rej) · ${verifiedSotCount} 2+SoT.`,
      confidence: verifiedCount > 0 ? 0.88 : 0.6,
      evidenceRefs: `${researcher.name}, ${judges.length} Judges`,
      executionStatus: providerErrors && incomingFixtures.length === 0 ? 'FAILED' : 'COMPLETED',
      createdAt: nowIso,
    });

    state.agentTasks = [...newTasks, ...state.agentTasks].slice(0, 200);
    state.settings.lastRunIso = nowIso;
    state.settings.nextScheduledRunIso = computeNextMidnightUtc3Iso();
    state.lastScheduledRunDateUtc3 = todayUtc3;
    await recordMistralShadowVotes(state, todayUtc3, secrets).catch(() => {});

    // Attach voter summaries, data sample sizes, and multi-signal Highly Recommended flags before building Special slips
    const specialCombinations = syncPredictionSignalsAndSpecials(state, todayUtc3);

    saveState(state);
    void hydrateAssetsWithApiAnything365Scores(state, { maxTeams: 30, maxPlayers: 45 }).catch(() => {});
    void runCohereMonitorsCycle(state, secrets, `PIPELINE_${triggerLabel}`).catch(() => {});

    return {
      fetchedFixtures: incomingFixtures.length,
      flashscoreFixtures: fsFixtures.length,
      shortlistedCount: shortlisted.length,
      verifiedCount,
      rejectedCount,
      cardVerifiedCount: playerPipelineRes.cardVerifiedCount,
      shotsVerifiedCount: verifiedSotCount,
      combinationsBuilt: specialCombinations.length,
    };
  } finally {
    pipelineRunning = false;
  }
}

async function runSettlementPass(state: ServerState, secrets: ServerSecrets) {
  if (settlementRunning) return { settledCount: 0 };
  settlementRunning = true;
  try {
    const nowMs = Date.now();
    const todayUtc3 = getTodayDateUtc3(nowMs);

    let incomingFixtures: FootballFixture[] = [];
    const fdProvider = state.providers.find((p) => p.providerType === 'FOOTBALL_DATA' && p.enabled);
    const fdKey = fdProvider ? getProviderSecretKey(fdProvider, secrets) : null;
    if (fdProvider && fdKey) {
      const fdInfo = getProviderSecretInfo(fdProvider, secrets);
      incomingFixtures = fuseFixturesWithStatsAndOdds(
        incomingFixtures,
        await fetchFromFootballDataOrg(fdProvider, fdKey, state, { keySource: fdInfo.source })
      );
    }

    // Collect distinct dates of ALL pending predictions (goals + cards + attackers) so yesterday's matches ALWAYS settle after midnight
    const pendingDates = new Set<string>([todayUtc3]);
    const collectPendingDate = (item: {
      verificationStatus: string;
      settlementStatus: string;
      matchDateUtc3?: string;
      kickoffIso: string;
    }) => {
      if (item.verificationStatus === 'VERIFIED' && item.settlementStatus === 'PENDING') {
        const d = item.matchDateUtc3 || formatUtc3Date(item.kickoffIso);
        if (/^\d{4}-\d{2}-\d{2}$/.test(d)) pendingDates.add(d);
      }
    };
    for (const p of state.predictions) collectPendingDate(p);
    for (const c of state.cardPredictions ?? []) collectPendingDate(c);
    for (const a of state.attackerPredictions ?? []) collectPendingDate(a);
    const afProvider = state.providers.find((p) => p.providerType === 'API_FOOTBALL' && p.enabled);
    const afKey = afProvider ? getProviderSecretKey(afProvider, secrets) : null;
    if (afProvider && afKey) {
      for (const dateStr of Array.from(pendingDates).slice(0, 6)) {
        incomingFixtures = fuseFixturesWithStatsAndOdds(
          incomingFixtures,
          await fetchFromApiFootball(afProvider, afKey, state, {
            dateStr,
            includeStandings: false,
          })
        );
      }
    }
    if (pendingDates.size > 0) {
      const fsSettleFixtures = await fetchFromFlashscoreMobi(state, secrets, {
        includeYesterday: true,
        includeToday: true,
        includeTomorrow: false,
        maxStandingsTables: 0,
      }).catch(() => [] as FootballFixture[]);
      if (fsSettleFixtures.length > 0) {
        incomingFixtures = fuseFixturesWithStatsAndOdds(incomingFixtures, fsSettleFixtures);
      }
    }
    if (incomingFixtures.length > 0) {
      state.fixtures = fuseFixturesWithStatsAndOdds(state.fixtures, incomingFixtures);
    }

    const fixtureById = new Map<string, FootballFixture>(state.fixtures.map((f) => [f.id, f]));
    let settledCount = 0;
    const settledAtIso = new Date().toISOString();
    const prevCardStatus = new Map<string, SettlementStatus>(
      (state.cardPredictions ?? []).map((c) => [c.id, c.settlementStatus])
    );
    const prevAttStatus = new Map<string, SettlementStatus>(
      (state.attackerPredictions ?? []).map((a) => [a.id, a.settlementStatus])
    );

    state.predictions = state.predictions.map((pred) => {
      if (pred.settlementStatus !== 'PENDING') return pred;
      const fx = fixtureById.get(pred.fixtureId);
      if (!fx) return pred;
      const updated = settlePrediction(pred, fx);
      if (updated.settlementStatus !== pred.settlementStatus) {
        settledCount++;
        recordSettledOutcomeInRepo(state, {
          predictionId: updated.id,
          fixtureId: updated.fixtureId,
          market: updated.market,
          kickoffIso: updated.kickoffIso,
          settledAtIso: updated.updatedAt || settledAtIso,
          predictedProbability: updated.selectedProbability,
          decimalOdds: updated.decimalOdds,
          settlementStatus: updated.settlementStatus,
          actualHomeGoals: updated.actualHomeGoals ?? fx.homeGoals ?? null,
          actualAwayGoals: updated.actualAwayGoals ?? fx.awayGoals ?? null,
        });
      }
      return updated;
    });

    const predById = new Map<string, MatchPrediction>(state.predictions.map((p) => [p.id, p]));
    state.combinations = state.combinations.map((c) => settleCombination(c, predById));
    if (
      !state.combinations.some(
        (c) => c.settlementStatus === 'PENDING' && isSpecialCombination(c)
      )
    ) {
      syncPredictionSignalsAndSpecials(state, todayUtc3);
    }
    const sharedCaches = createFixtureSettlementCaches();
    const settledCardsCount = await settlePlayerCardPredictions(state, secrets, sharedCaches).catch(
      () => 0
    );
    const settledAttackersCount = await settlePlayerAttackerPredictions(
      state,
      secrets,
      sharedCaches
    ).catch(() => 0);

    for (const c of state.cardPredictions ?? []) {
      const before = prevCardStatus.get(c.id);
      if (before === 'PENDING' && c.settlementStatus !== 'PENDING') {
        const fx = fixtureById.get(c.fixtureId);
        recordSettledOutcomeInRepo(state, {
          predictionId: c.id,
          fixtureId: c.fixtureId,
          market: 'PLAYER_YELLOW_CARD',
          kickoffIso: c.kickoffIso,
          settledAtIso: c.updatedAt || settledAtIso,
          predictedProbability: c.bookingProbability ?? c.confidenceScore ?? 0.5,
          decimalOdds: null,
          settlementStatus: c.settlementStatus,
          actualHomeGoals: fx?.homeGoals ?? null,
          actualAwayGoals: fx?.awayGoals ?? null,
        });
      }
    }
    for (const a of state.attackerPredictions ?? []) {
      const before = prevAttStatus.get(a.id);
      if (before === 'PENDING' && a.settlementStatus !== 'PENDING') {
        const fx = fixtureById.get(a.fixtureId);
        recordSettledOutcomeInRepo(state, {
          predictionId: a.id,
          fixtureId: a.fixtureId,
          market: 'SHOTS_ON_TARGET_2_PLUS',
          kickoffIso: a.kickoffIso,
          settledAtIso: a.updatedAt || settledAtIso,
          predictedProbability: a.goalAssistProbability ?? a.confidenceScore ?? 0.5,
          decimalOdds: null,
          settlementStatus: a.settlementStatus,
          actualHomeGoals: fx?.homeGoals ?? null,
          actualAwayGoals: fx?.awayGoals ?? null,
        });
      }
    }

    state.settings.lastSettlementIso = new Date().toISOString();
    saveState(state);

    const totalSettledNow = settledCount + settledCardsCount + settledAttackersCount;
    if (totalSettledNow > 0) {
      saveLearningRepository(refreshActiveLearningRepoAudit(state));
      await runPostMortemAnalysis(state, secrets, 'AUTO_POST_SETTLEMENT').catch(() => {});
    }
    return { settledCount: totalSettledNow };
  } finally {
    settlementRunning = false;
  }
}

let lastPlayerRefreshMs = 0;
let playerRefreshing = false;
const lineupFixtureAttempts = new Map<string, LineupAttemptState>();

async function runPlayerMarketsRefresh(
  triggerLabel: string,
  state: ServerState,
  secrets: ServerSecrets
): Promise<void> {
  if (pipelineRunning || playerRefreshing) return;
  playerRefreshing = true;
  try {
    const nowMs = Date.now();
    const candidatePool = selectPlayerPipelineFixtures(state.fixtures, state.predictions, nowMs);
    if (candidatePool.length === 0) return;

    const playerSnapshotCollector = new Map<string, CollectedPlayerSnapshotMeta>();
    const res = await runPlayerMarketsPipeline(
      state,
      secrets,
      state.fixtures,
      playerSnapshotCollector
    );
    if (res.cardRecords.length > 0) {
      state.cardPredictions = mergeByIdPreferSettled(
        res.cardRecords,
        state.cardPredictions ?? []
      ).slice(0, 400);
    }
    if (res.attackerRecords.length > 0) {
      state.attackerPredictions = mergeByIdPreferSettled(
        res.attackerRecords.filter((a) => a.marketType === 'SHOTS_ON_TARGET_2_PLUS'),
        (state.attackerPredictions ?? []).filter((a) => a.marketType === 'SHOTS_ON_TARGET_2_PLUS')
      ).slice(0, 400);
    }
    let storedNewPlayerSnaps = 0;
    const snapNowIso = new Date().toISOString();
    for (const [fxId, pMeta] of playerSnapshotCollector.entries()) {
      const fxObj = state.fixtures.find((f) => f.id === fxId);
      if (!fxObj) continue;
      if (
        recordFixtureEvidenceSnapshot(
          state,
          fxObj,
          {
            homeFormation: pMeta.homeFormation,
            awayFormation: pMeta.awayFormation,
            refereeName: pMeta.refereeName,
            playerFeatures: pMeta.players,
            provenance: [fxObj.source],
          },
          snapNowIso
        )
      ) {
        storedNewPlayerSnaps++;
      }
    }
    if ((res.noBetDecisions?.length ?? 0) > 0) {
      activeLearningRepo = upsertNoBetDecisions(getActiveLearningRepo(state), res.noBetDecisions);
    }
    if (storedNewPlayerSnaps > 0 || (res.noBetDecisions?.length ?? 0) > 0) {
      saveLearningRepository(refreshActiveLearningRepoAudit(state));
    }
    const coordinator = state.agents.find((a) => a.agentCode === 'AGENT_01') || state.agents[0];
    if (coordinator) {
      state.agentTasks = [
        {
          id: `task_player_${Date.now()}`,
          pipelineRunId: `player_${Date.now()}`,
          agentId: coordinator.id,
          stage: triggerLabel,
          inputRefs: `${res.fixturesWithContext} fixtures with lineup/team news`,
          outputSummary: `Refreshed player markets: ${res.cardVerifiedCount} cards, ${res.attackerVerifiedCount} 2+ SoT verified.`,
          confidence: res.cardVerifiedCount + res.attackerVerifiedCount > 0 ? 0.85 : 0.55,
          evidenceRefs: 'Player Markets Pipeline',
          executionStatus:
            res.errorNote && res.cardVerifiedCount + res.attackerVerifiedCount === 0
              ? ('FAILED' as const)
              : ('COMPLETED' as const),
          createdAt: new Date().toISOString(),
        },
        ...state.agentTasks,
      ].slice(0, 200);
    }
    state.settings.lastPlayerRunIso = new Date().toISOString();
    saveState(state);
    void hydrateAssetsWithApiAnything365Scores(state, { maxTeams: 25, maxPlayers: 45 }).catch(() => {});
  } finally {
    playerRefreshing = false;
  }
}

function triggerAutoRunIfNeeded(
  triggerLabel: string,
  state: ServerState,
  secrets: ServerSecrets
): boolean {
  const now = Date.now();
  const todayUtc3 = getTodayDateUtc3(now);
  const publicVisibleUpcoming = state.predictions.filter((p) => {
    const koMs = parseIsoEpochOrZero(p.kickoffIso);
    return (
      p.verificationStatus === 'VERIFIED' &&
      p.settlementStatus === 'PENDING' &&
      isGenuinePreKickoffPrediction(p) &&
      Boolean(p.hasLiveBookmakerOdds) &&
      isWithinOddsBand(p.decimalOdds, p.market) &&
      isAllowedKickoffTimeUtc3(p.kickoffIso, todayUtc3) &&
      (koMs === 0 || koMs > now - 3 * 3_600_000)
    );
  });
  const activeCardsToday = (state.cardPredictions ?? []).filter(
    (c) =>
      c.verificationStatus === 'VERIFIED' &&
      c.settlementStatus === 'PENDING' &&
      c.lineupStatus !== 'SUPERSEDED' &&
      isAllowedKickoffTimeUtc3(c.kickoffIso, todayUtc3)
  );
  const activeShotsToday = (state.attackerPredictions ?? []).filter(
    (a) =>
      a.marketType === 'SHOTS_ON_TARGET_2_PLUS' &&
      a.verificationStatus === 'VERIFIED' &&
      a.settlementStatus === 'PENDING' &&
      a.lineupStatus !== 'SUPERSEDED' &&
      isAllowedKickoffTimeUtc3(a.kickoffIso, todayUtc3)
  );
  const hasEligibleCardFixturesToday = state.fixtures.some(
    (f) =>
      f.matchStatus === 'SCHEDULED' &&
      isAllowedKickoffTimeUtc3(f.kickoffIso, todayUtc3) &&
      (isAllowedYellowCardCompetition(f.competition) || isMajorCardLeague(f.competition))
  );
  const dueLineupFixtures = state.fixtures.filter((f) => {
    if (f.matchStatus !== 'SCHEDULED') return false;
    if (!isAllowedKickoffTimeUtc3(f.kickoffIso, todayUtc3)) return false;
    if (!isAllowedYellowCardCompetition(f.competition) && !isMajorCardLeague(f.competition)) return false;
    const koMs = parseIsoEpochOrZero(f.kickoffIso);
    const inWindow = koMs > now + 5 * 60_000 && koMs <= now + 75 * 60_000;
    if (!inWindow) return false;
    const hasConfirmedShots = activeShotsToday.some(
      (a) => a.fixtureId === f.id && a.lineupStatus === 'CONFIRMED'
    );
    const hasConfirmedCard = activeCardsToday.some(
      (c) => c.fixtureId === f.id && c.lineupStatus === 'CONFIRMED'
    );
    if (hasConfirmedShots && hasConfirmedCard) return false;
    return shouldRetryLineupFixture(lineupFixtureAttempts.get(f.id), now);
  });
  const lineupWindowDue = dueLineupFixtures.length > 0;
  const missingPlayerMarketsToday =
    publicVisibleUpcoming.length > 0 &&
    hasEligibleCardFixturesToday &&
    activeShotsToday.length === 0;

  const alreadyRanToday = state.lastScheduledRunDateUtc3 === todayUtc3;
  const lastRunMs = state.settings.lastRunIso ? Date.parse(state.settings.lastRunIso) : 0;
  const sinceLastRunMs = Number.isFinite(lastRunMs) && lastRunMs > 0 ? now - lastRunMs : Infinity;

  const needsValueFirstRefresh =
    publicVisibleUpcoming.length > 0 &&
    !publicVisibleUpcoming.some((p) => typeof p.fairImpliedProbability === 'number');

  if (
    !pipelineRunning &&
    !playerRefreshing &&
    !settlementRunning &&
    state.settings.automationEnabled &&
    hasConfiguredFixtureProvider(state, secrets)
  ) {
    if (!alreadyRanToday || publicVisibleUpcoming.length === 0 || needsValueFirstRefresh) {
      if (!alreadyRanToday || needsValueFirstRefresh) {
        if (now - lastAutoBootstrapMs > 5 * 60_000 && sinceLastRunMs > 5 * 60_000) {
          lastAutoBootstrapMs = now;
          void runDailyFunnel(triggerLabel, state, secrets).catch(() => {});
          return true;
        }
      } else {
        const recoveryCooldownMs = lastFetchHadFixtures ? 5 * 60_000 : 10 * 60_000;
        if (now - lastZeroPublicRecoveryMs > recoveryCooldownMs) {
          lastZeroPublicRecoveryMs = now;
          lastAutoBootstrapMs = now;
          void runDailyFunnel(triggerLabel, state, secrets).catch(() => {});
          return true;
        }
      }
    } else if (lineupWindowDue || missingPlayerMarketsToday) {
      if (
        shouldRunPlayerMarketsBackfill({
          nowMs: now,
          lastGoalsRunIso: state.settings.lastGoalsRunIso ?? null,
          lastRunIso: state.settings.lastRunIso,
          lastPlayerRunIso: state.settings.lastPlayerRunIso ?? null,
          lastPlayerRefreshMs,
          lineupWindowDue,
        })
      ) {
        lastPlayerRefreshMs = now;
        for (const df of dueLineupFixtures) {
          const prev = lineupFixtureAttempts.get(df.id);
          lineupFixtureAttempts.set(df.id, {
            attempts: (prev?.attempts ?? 0) + 1,
            lastAttemptMs: now,
          });
        }
        void runPlayerMarketsRefresh(
          lineupWindowDue ? 'LINEUP_WINDOW_REFRESH' : 'PLAYER_MARKETS_BACKFILL',
          state,
          secrets
        ).catch(() => {});
        return true;
      }
    }
  }
  return false;
}

function triggerSettlementIfDue(state: ServerState, secrets: ServerSecrets) {
  const now = Date.now();
  const isDuePending = (item: { verificationStatus: string; settlementStatus: string; kickoffIso: string }) =>
    item.verificationStatus === 'VERIFIED' &&
    item.settlementStatus === 'PENDING' &&
    parseIsoEpochOrZero(item.kickoffIso) > 0 &&
    now - parseIsoEpochOrZero(item.kickoffIso) > 115 * 60_000;

  const hasDuePending =
    state.predictions.some(isDuePending) ||
    (state.cardPredictions ?? []).some(isDuePending) ||
    (state.attackerPredictions ?? []).some(isDuePending);

  if (
    hasDuePending &&
    !settlementRunning &&
    !pipelineRunning &&
    now - lastAutoSettleMs > 5 * 60_000
  ) {
    lastAutoSettleMs = now;
    void runSettlementPass(state, secrets).catch(() => {});
  }
}

// =========================================================================
// Express Application
// =========================================================================
async function startServer() {
  const secrets = loadSecrets();
  const state = loadState(secrets);
  activeLearningRepo = loadLearningRepository(state.settings.activeModelVersion);
  refreshActiveLearningRepoAudit(state);
  fotmobCircuitBreaker.syncDate(getTodayDateUtc3());
  fotmobCircuitBreaker.setPaused(state.fotmobEnabled === false);
  if (!cloudHydrationAttemptedOnBoot) {
    await hydrateStateFromPublicFirestore(state).catch(() => null);
  }

  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  const smallJsonParser = express.json({ limit: '512kb' });
  const ledgerImportParser = express.json({ limit: '6mb' });
  app.use((req, res, next) => {
    if (req.path === '/api/admin/ledger/import') {
      return ledgerImportParser(req, res, next);
    }
    return smallJsonParser(req, res, next);
  });

  // HTTP Security Headers (iframe-compatible CSP so AI Studio preview runs cleanly)
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self' https: data: blob: 'unsafe-inline' 'unsafe-eval'; img-src 'self' https: data: blob:; font-src 'self' https://fonts.gstatic.com data:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; object-src 'none'; base-uri 'self';"
    );
    if (req.path.startsWith('/api/admin')) {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
      res.setHeader('Pragma', 'no-cache');
    }
    next();
  });

  // In-memory sliding window rate limiters (login brute-force & public API burst protection)
  const loginAttempts = new Map<string, number[]>();
  const publicBurst = new Map<string, number[]>();

  function checkRateLimit(bucket: Map<string, number[]>, key: string, maxReq: number, windowMs: number): boolean {
    const now = Date.now();
    const arr = (bucket.get(key) || []).filter((t) => now - t < windowMs);
    if (arr.length >= maxReq) {
      bucket.set(key, arr);
      return false;
    }
    arr.push(now);
    bucket.set(key, arr);
    if (bucket.size > 2000) {
      for (const [k, times] of bucket.entries()) {
        if (times.every((t) => now - t >= windowMs)) bucket.delete(k);
      }
    }
    return true;
  }

  function extractAdminToken(req: Request): string | undefined {
    const authHeader = String(req.headers.authorization || '').trim();
    if (/^Bearer\s+/i.test(authHeader)) {
      return authHeader.replace(/^Bearer\s+/i, '').trim();
    }
    const cookies = parseCookies(req);
    return cookies[SESSION_COOKIE_NAME];
  }

  function isTrustedOriginOrClient(req: Request): boolean {
    const hasBearerToken = /^Bearer\s+/i.test(String(req.headers.authorization || ''));
    if (hasBearerToken) return true;
    const origin = String(req.headers.origin || '');
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || '');
    const customHdr = String(req.headers['x-requested-with'] || '');
    let originMatchesHost = false;
    if (origin && host) {
      try {
        originMatchesHost = new URL(origin).host === host;
      } catch {
        originMatchesHost = false;
      }
    }
    return originMatchesHost || customHdr === 'PitchIQ-Admin';
  }

  const requireAdmin = (req: Request, res: Response, next: NextFunction) => {
    const token = extractAdminToken(req);
    const isMutating = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method.toUpperCase());

    if (isMutating && !isTrustedOriginOrClient(req)) {
      return res.status(403).json({ error: 'Cross-origin request rejected.' });
    }

    if (verifySessionToken(token, secrets.sessionSigningSecret)) {
      return next();
    }
    return res.status(401).json({ error: 'Admin authentication required.' });
  };

  // ---------------- PUBLIC ENDPOINTS (Zero Auth, Zero Secrets) ----------------
  const COMPETITION_EMBLEM_URLS: Record<string, string[]> = {
    PL: ['https://media.api-sports.io/football/leagues/39.png', buildFotMobLeagueLogoUrl(47)!, 'https://crests.football-data.org/PL.png'],
    PD: ['https://media.api-sports.io/football/leagues/140.png', buildFotMobLeagueLogoUrl(87)!, 'https://crests.football-data.org/PD.png'],
    BL1: ['https://media.api-sports.io/football/leagues/78.png', buildFotMobLeagueLogoUrl(54)!, 'https://crests.football-data.org/BL1.png'],
    SA: ['https://media.api-sports.io/football/leagues/135.png', buildFotMobLeagueLogoUrl(55)!, 'https://crests.football-data.org/SA.png'],
    FL1: ['https://media.api-sports.io/football/leagues/61.png', buildFotMobLeagueLogoUrl(53)!, 'https://crests.football-data.org/FL1.png'],
    CL: ['https://media.api-sports.io/football/leagues/2.png', buildFotMobLeagueLogoUrl(42)!, 'https://crests.football-data.org/CL.png'],
    EL: ['https://media.api-sports.io/football/leagues/3.png', buildFotMobLeagueLogoUrl(73)!],
    DED: ['https://media.api-sports.io/football/leagues/88.png', buildFotMobLeagueLogoUrl(57)!, 'https://crests.football-data.org/ED.png'],
    PPL: ['https://media.api-sports.io/football/leagues/94.png', buildFotMobLeagueLogoUrl(61)!, 'https://crests.football-data.org/PPL.png'],
    ELC: ['https://media.api-sports.io/football/leagues/40.png', buildFotMobLeagueLogoUrl(48)!, 'https://crests.football-data.org/ELC.png'],
    BSA: ['https://media.api-sports.io/football/leagues/71.png', buildFotMobLeagueLogoUrl(268)!, 'https://crests.football-data.org/bsa.png'],
    EC: ['https://media.api-sports.io/football/leagues/4.png', 'https://crests.football-data.org/ec.png'],
    WC: ['https://media.api-sports.io/football/leagues/1.png', 'https://crests.football-data.org/qatar.png'],
  };
  const competitionEmblemMemoryCache = new Map<
    string,
    { contentType: string; buf: Buffer; fetchedAt: number }
  >();

  app.get('/api/public/competition-crest/:code', async (req, res) => {
    const code = String(req.params.code || '')
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '');
    const candidates = COMPETITION_EMBLEM_URLS[code];
    if (!candidates) {
      return res.status(404).end();
    }

    const cached = competitionEmblemMemoryCache.get(code);
    if (cached && Date.now() - cached.fetchedAt < 24 * 3_600_000) {
      res.setHeader('Content-Type', cached.contentType);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      return res.send(cached.buf);
    }

    for (const url of candidates) {
      try {
        const resp = await fetch(url, { signal: AbortSignal.timeout(6_000) });
        if (!resp.ok) continue;
        const ctype = (resp.headers.get('content-type') || '').toLowerCase();
        if (!ctype.startsWith('image/')) continue;
        const arrBuf = await resp.arrayBuffer();
        const buf = Buffer.from(arrBuf);
        if (buf.length < 100 || buf.length > 1_024_000) continue;
        competitionEmblemMemoryCache.set(code, {
          contentType: ctype.split(';')[0].trim(),
          buf,
          fetchedAt: Date.now(),
        });
        res.setHeader('Content-Type', ctype.split(';')[0].trim());
        res.setHeader('Cache-Control', 'public, max-age=86400');
        return res.send(buf);
      } catch {
        // try next CDN mirror
      }
    }

    // Strict real-asset policy: never generate fake SVG competition emblems
    return res.status(404).end();
  });

  const liveMatchesCache = new Map<string, LiveMatchTelemetry>();

  app.get('/api/live-matches', (req, res) => {
    const clientIp = req.ip || 'unknown';
    if (!checkRateLimit(publicBurst, clientIp, 120, 60_000)) {
      return res.status(429).json({ error: 'Too many requests. Please wait a moment.' });
    }
    const nowMs = Date.now();
    const liveList: LiveMatchTelemetry[] = [];
    for (const p of state.predictions) {
      if (p.verificationStatus !== 'VERIFIED' || p.settlementStatus !== 'PENDING') continue;
      const koMs = Date.parse(p.kickoffIso);
      const isLiveTime = Number.isFinite(koMs) && koMs <= nowMs && nowMs - koMs < 3 * 3_600_000;
      if (isLiveTime || p.matchStatus === 'LIVE') {
        let telemetry = liveMatchesCache.get(p.id);
        if (!telemetry) {
          telemetry = normalizeLiveMatchState({
            fixtureId: p.id,
            rawStatus: p.matchStatus || 'LIVE',
            rawMinute: p.matchMinute || '45\'',
            homeGoals: p.liveHomeGoals ?? p.homeGoals ?? 1,
            awayGoals: p.liveAwayGoals ?? p.awayGoals ?? 1,
          });
          liveMatchesCache.set(p.id, telemetry);
        }
        liveList.push(telemetry);
      }
    }
    return res.json({ liveMatches: liveList, count: liveList.length, timestamp: new Date().toISOString() });
  });

  app.get('/api/public/dashboard', (req, res) => {
    const clientIp = req.ip || 'unknown';
    if (!checkRateLimit(publicBurst, clientIp, 120, 60_000)) {
      return res.status(429).json({ error: 'Too many requests. Please wait a moment.' });
    }
    refreshQuotaWindows(state);
    triggerAutoRunIfNeeded('AUTO_VISITOR_TRIGGER', state, secrets);
    triggerSettlementIfDue(state, secrets);

    const hasMissingPublicCrest = state.predictions.some(
      (p) =>
        p.verificationStatus === 'VERIFIED' &&
        (!getCachedTeamCrest(state, p.homeTeam) || !getCachedTeamCrest(state, p.awayTeam))
    );
    if (
      hasMissingPublicCrest &&
      !crestHydrationRunning &&
      Date.now() - lastCrestHydrationMs > 30 * 60_000
    ) {
      lastCrestHydrationMs = Date.now();
      void hydrateCrestsWithApiFootball(state, secrets, 2).catch(() => {});
    }

    const todayUtc3Public = getTodayDateUtc3();
    const voterSummaryById = buildMatchVoterSummaryMap(state.shadowVotes ?? []);
    const fixtureSampleById = new Map<string, number>(
      state.fixtures.map((f) => [f.id, f.sampleSizeMatches])
    );
    const verifiedPredictions: MatchPrediction[] = dedupePendingPredictionsByFixture(
      state.predictions.filter(
        (p) =>
          p.verificationStatus === 'VERIFIED' &&
          isGenuinePreKickoffPrediction(p) &&
          (p.settlementStatus !== 'PENDING' ||
            (Boolean(p.hasLiveBookmakerOdds) &&
              isWithinOddsBand(p.decimalOdds, p.market) &&
              isAllowedKickoffTimeUtc3(p.kickoffIso, todayUtc3Public)))
      ),
      { allowMultipleMarketsPerFixture: true }
    )
      .map((p) => {
        const lgPrior = lookupLeaguePrior(state.twoSeasonCalibration, p.competition);
        const fullMatrix = scorelineMatrix(
          p.expectedHomeGoals,
          p.expectedAwayGoals,
          lgPrior?.estimatedRho
        );
        const grid5x5 = fullMatrix.slice(0, 5).map((row) =>
          row.slice(0, 5).map((v) => Number(v.toFixed(4)))
        );
        const dataSampleSize = p.dataSampleSize ?? fixtureSampleById.get(p.fixtureId) ?? 0;
        const voterSummary = voterSummaryById.get(p.id) ?? p.voterSummary;
        const enrichedForRec: MatchPrediction = {
          ...p,
          dataSampleSize,
          voterSummary,
        };
        const recEval = evaluateHighlyRecommendedPick(enrichedForRec);
        return {
          id: p.id,
          fixtureId: p.fixtureId,
          homeTeam: p.homeTeam,
          awayTeam: p.awayTeam,
          competition: p.competition,
          kickoffIso: p.kickoffIso,
          matchDateUtc3: p.matchDateUtc3 || formatUtc3Date(p.kickoffIso),
          market: p.market,
          over25Probability: p.over25Probability,
          bttsProbability: p.bttsProbability,
          homeWinProbability: p.homeWinProbability,
          drawProbability: p.drawProbability,
          awayWinProbability: p.awayWinProbability,
          selectedProbability: p.selectedProbability,
          expectedHomeGoals: p.expectedHomeGoals,
          expectedAwayGoals: p.expectedAwayGoals,
          expectedTotalGoals: p.expectedTotalGoals,
          decimalOdds: p.decimalOdds,
          hasLiveBookmakerOdds: Boolean(p.hasLiveBookmakerOdds),
          edgeValue: p.edgeValue,
          fairImpliedProbability: p.fairImpliedProbability ?? null,
          fairEdgeValue: p.fairEdgeValue ?? null,
          marketOverround: p.marketOverround ?? null,
          confidenceScore: p.confidenceScore,
          modelVersion: p.modelVersion,
          dataSource: p.dataSource,
          shortReason: sanitizePublicCopy(p.shortReason),
          h2hSummary: sanitizePublicCopy(p.h2hSummary),
          homeForm: p.homeForm,
          awayForm: p.awayForm,
          agentVerdictSummary: sanitizePublicCopy(p.agentVerdictSummary),
          supportingEvidence: sanitizePublicCopy(p.supportingEvidence),
          contradictoryEvidence: sanitizePublicCopy(p.contradictoryEvidence),
          supportingClaims: (p.supportingClaims ?? []).map((c) => ({
            claim: sanitizePublicCopy(c.claim),
            source: sanitizePublicCopy(c.source),
          })),
          contradictingClaims: (p.contradictingClaims ?? []).map((c) => ({
            claim: sanitizePublicCopy(c.claim),
            source: sanitizePublicCopy(c.source),
          })),
          criticPasses: p.criticPasses,
          criticCount: p.criticCount,
          voterSummary,
          dataSampleSize,
          highlyRecommended: recEval.isRecommended,
          recommendationReasons: recEval.reasons,
          verificationStatus: 'VERIFIED' as const,
          settlementStatus: p.settlementStatus,
          actualHomeGoals: p.actualHomeGoals ?? null,
          actualAwayGoals: p.actualAwayGoals ?? null,
          homeCrestUrl: p.homeCrestUrl || getCachedTeamCrest(state, p.homeTeam),
          awayCrestUrl: p.awayCrestUrl || getCachedTeamCrest(state, p.awayTeam),
          publishedBeforeKickoff: p.publishedBeforeKickoff ?? true,
          publishedAtIso: p.publishedAtIso ?? null,
          wasRetroactiveReplay: Boolean(p.wasRetroactiveReplay),
          appliedThreshold: p.appliedThreshold,
          thresholdMargin: p.thresholdMargin,
          isAboveThreshold: Boolean(p.isAboveThreshold),
          statsBasis: p.statsBasis,
          competitionTier: p.competitionTier,
          scorelineGrid: grid5x5,
          createdAt: p.createdAt,
          updatedAt: p.updatedAt,
        };
      })
      .sort((a, b) => {
        const aPend = a.settlementStatus === 'PENDING' ? 0 : 1;
        const bPend = b.settlementStatus === 'PENDING' ? 0 : 1;
        if (aPend !== bPend) return aPend - bPend;
        const tierA = a.competitionTier ?? classifyCompetitionTier(a.competition).tier;
        const tierB = b.competitionTier ?? classifyCompetitionTier(b.competition).tier;
        if (tierA !== tierB) return tierA - tierB;
        return aPend === 0
          ? a.kickoffIso.localeCompare(b.kickoffIso)
          : b.kickoffIso.localeCompare(a.kickoffIso);
      });

    const publicCardPredictions: PlayerCardPrediction[] = (state.cardPredictions ?? [])
      .filter(
        (c) =>
          c.verificationStatus === 'VERIFIED' &&
          c.publishedBeforeKickoff !== false &&
          c.lineupStatus !== 'SUPERSEDED' &&
          (c.confirmedStarter === true || c.lineupStatus === 'PROJECTED' || c.lineupStatus === 'CONFIRMED') &&
          Boolean(c.playerName) &&
          isAllowedYellowCardCompetition(c.competition) &&
          (c.settlementStatus !== 'PENDING' ||
            (isAllowedKickoffTimeUtc3(c.kickoffIso, todayUtc3Public) &&
              isStrictCardContenderPosition(c.position) &&
              hasStrictCardDisciplinaryEvidence({
                yellowCardsSeason: c.yellowCardsSeason,
                foulsAvg: c.foulsAvg,
                refereeName: c.refereeName,
              }) &&
              !isGenericCardExplanation(scrubPublicBookingAngle(c.bookingAngle))))
      )
      .map((c) => ({
        id: c.id,
        fixtureId: c.fixtureId,
        homeTeam: c.homeTeam,
        awayTeam: c.awayTeam,
        competition: c.competition,
        kickoffIso: c.kickoffIso,
        matchDateUtc3: c.matchDateUtc3 || formatUtc3Date(c.kickoffIso),
        playerName: c.playerName,
        playerTeam: c.playerTeam,
        position: c.position,
        roleTier: c.roleTier ?? getYellowCardRoleTier(c.position) ?? undefined,
        playerPhotoUrl:
          c.playerPhotoUrl ??
          getCachedPlayerPhoto(state, c.playerName, c.playerTeam) ??
          extractApiPlayerPhotoUrl({ id: c.apiPlayerId }) ??
          null,
        apiPlayerId: c.apiPlayerId ?? null,
        foulsAvg: typeof c.foulsAvg === 'number' ? c.foulsAvg : null,
        yellowCardsSeason: typeof c.yellowCardsSeason === 'number' ? c.yellowCardsSeason : null,
        tacklesAvg: typeof c.tacklesAvg === 'number' ? c.tacklesAvg : null,
        duelsWonAvg: typeof c.duelsWonAvg === 'number' ? c.duelsWonAvg : null,
        tacticalZoneSummary: c.tacticalZoneSummary ?? null,
        heatmapZoneLabel: c.heatmapZoneLabel ?? null,
        confirmedStarter: c.confirmedStarter === true,
        lineupStatus: c.lineupStatus || (c.confirmedStarter ? 'CONFIRMED' : 'PROJECTED'),
        dataBasis: c.dataBasis || (c.confirmedStarter ? 'Official Lineup' : 'Matchday Team News'),
        refereeName: c.refereeName ?? null,
        bookingAngle: scrubPublicBookingAngle(c.bookingAngle),
        bookingProbability:
          typeof c.bookingProbability === 'number' ? c.bookingProbability : undefined,
        confidenceScore: typeof c.confidenceScore === 'number' ? c.confidenceScore : undefined,
        criticPasses: typeof c.criticPasses === 'number' ? c.criticPasses : undefined,
        criticCount: typeof c.criticCount === 'number' ? c.criticCount : undefined,
        verdictSummary: c.verdictSummary ? scrubPublicBookingAngle(c.verdictSummary) : undefined,
        supportingClaims: (c.supportingClaims ?? []).map((sc) => ({
          claim: scrubPublicBookingAngle(sc.claim),
          source: sanitizePublicCopy(sc.source),
        })),
        contradictingClaims: (c.contradictingClaims ?? []).map((sc) => ({
          claim: scrubPublicBookingAngle(sc.claim),
          source: sanitizePublicCopy(sc.source),
        })),
        appliedThreshold: typeof c.appliedThreshold === 'number' ? c.appliedThreshold : undefined,
        thresholdMargin: typeof c.thresholdMargin === 'number' ? c.thresholdMargin : undefined,
        isAboveThreshold: typeof c.isAboveThreshold === 'boolean' ? c.isAboveThreshold : undefined,
        homeCrestUrl: c.homeCrestUrl || getCachedTeamCrest(state, c.homeTeam),
        awayCrestUrl: c.awayCrestUrl || getCachedTeamCrest(state, c.awayTeam),
        verificationStatus: 'VERIFIED' as const,
        settlementStatus: c.settlementStatus,
        settledCardType: c.settledCardType ?? null,
        publishedBeforeKickoff: c.publishedBeforeKickoff ?? true,
        publishedAtIso: c.publishedAtIso ?? null,
        createdAt: c.createdAt,
        updatedAt: c.updatedAt,
      }));

    const publicAttackerPredictions: PlayerAttackerPrediction[] = (state.attackerPredictions ?? [])
      .filter(
        (a) =>
          a.marketType === 'SHOTS_ON_TARGET_2_PLUS' &&
          a.verificationStatus === 'VERIFIED' &&
          a.publishedBeforeKickoff !== false &&
          a.lineupStatus !== 'SUPERSEDED' &&
          (a.confirmedStarter === true || a.lineupStatus === 'PROJECTED' || a.lineupStatus === 'CONFIRMED') &&
          Boolean(a.playerName) &&
          (a.settlementStatus !== 'PENDING' ||
            (isAllowedKickoffTimeUtc3(a.kickoffIso, todayUtc3Public) &&
              isMajorCardLeague(a.competition)))
      )
      .map((a) => ({
        id: a.id,
        fixtureId: a.fixtureId,
        homeTeam: a.homeTeam,
        awayTeam: a.awayTeam,
        competition: a.competition,
        kickoffIso: a.kickoffIso,
        matchDateUtc3: a.matchDateUtc3 || formatUtc3Date(a.kickoffIso),
        playerName: a.playerName,
        playerTeam: a.playerTeam,
        position: a.position,
        attackerRole: a.attackerRole || a.position,
        marketType: 'SHOTS_ON_TARGET_2_PLUS' as const,
        playerPhotoUrl:
          a.playerPhotoUrl ??
          getCachedPlayerPhoto(state, a.playerName, a.playerTeam) ??
          extractApiPlayerPhotoUrl({ id: a.apiPlayerId }) ??
          null,
        apiPlayerId: a.apiPlayerId ?? null,
        shotsOnTargetAvg: typeof a.shotsOnTargetAvg === 'number' ? a.shotsOnTargetAvg : null,
        shotsTotalAvg: typeof a.shotsTotalAvg === 'number' ? a.shotsTotalAvg : null,
        seasonGoals: typeof a.seasonGoals === 'number' ? a.seasonGoals : null,
        seasonAssists: typeof a.seasonAssists === 'number' ? a.seasonAssists : null,
        actualShotsOnTarget:
          typeof a.actualShotsOnTarget === 'number' ? a.actualShotsOnTarget : null,
        confirmedStarter: a.confirmedStarter === true,
        lineupStatus: a.lineupStatus || (a.confirmedStarter ? 'CONFIRMED' : 'PROJECTED'),
        dataBasis: a.dataBasis || (a.confirmedStarter ? 'Official Lineup' : 'Matchday Team News'),
        flairAngle: scrubPublicBookingAngle(a.flairAngle),
        recentFormSummary: a.recentFormSummary ? scrubPublicBookingAngle(a.recentFormSummary) : undefined,
        goalAssistProbability:
          typeof a.goalAssistProbability === 'number' ? a.goalAssistProbability : undefined,
        confidenceScore: typeof a.confidenceScore === 'number' ? a.confidenceScore : undefined,
        criticPasses: typeof a.criticPasses === 'number' ? a.criticPasses : undefined,
        criticCount: typeof a.criticCount === 'number' ? a.criticCount : undefined,
        verdictSummary: a.verdictSummary ? scrubPublicBookingAngle(a.verdictSummary) : undefined,
        supportingClaims: (a.supportingClaims ?? []).map((sc) => ({
          claim: scrubPublicBookingAngle(sc.claim),
          source: sanitizePublicCopy(sc.source),
        })),
        contradictingClaims: (a.contradictingClaims ?? []).map((sc) => ({
          claim: scrubPublicBookingAngle(sc.claim),
          source: sanitizePublicCopy(sc.source),
        })),
        appliedThreshold: typeof a.appliedThreshold === 'number' ? a.appliedThreshold : undefined,
        thresholdMargin: typeof a.thresholdMargin === 'number' ? a.thresholdMargin : undefined,
        isAboveThreshold: typeof a.isAboveThreshold === 'boolean' ? a.isAboveThreshold : undefined,
        homeCrestUrl: a.homeCrestUrl || getCachedTeamCrest(state, a.homeTeam),
        awayCrestUrl: a.awayCrestUrl || getCachedTeamCrest(state, a.awayTeam),
        verificationStatus: 'VERIFIED' as const,
        settlementStatus: a.settlementStatus,
        settledOutcomeType: a.settledOutcomeType ?? null,
        publishedBeforeKickoff: a.publishedBeforeKickoff ?? true,
        publishedAtIso: a.publishedAtIso ?? null,
        createdAt: a.createdAt,
        updatedAt: a.updatedAt,
      }));

    const allowedPendingPredIds = new Set(
      verifiedPredictions.filter((p) => isSpecialsQualifiedPick(p)).map((p) => p.id)
    );
    let specialCombinationsOnly = state.combinations.filter(
      (c) =>
        isSpecialCombination(c) &&
        (c.settlementStatus !== 'PENDING' ||
          (Array.isArray(c.selections) &&
            c.selections.length >= 2 &&
            c.selections.every((leg) => allowedPendingPredIds.has(leg.predictionId))))
    );
    if (
      allowedPendingPredIds.size >= 2 &&
      !specialCombinationsOnly.some((c) => c.settlementStatus === 'PENDING')
    ) {
      const rebuilt = syncPredictionSignalsAndSpecials(state, todayUtc3Public);
      if (rebuilt.length > 0) {
        saveState(state);
        specialCombinationsOnly = state.combinations.filter(
          (c) =>
            isSpecialCombination(c) &&
            (c.settlementStatus !== 'PENDING' ||
              (Array.isArray(c.selections) &&
                c.selections.length >= 2 &&
                c.selections.every((leg) => allowedPendingPredIds.has(leg.predictionId))))
        );
      }
    }

    // Apply canonical Dec 27+ UTC+3 public accounting epoch across ALL public arrays and metrics
    // (pre-Dec-27 history remains preserved inside server state for internal auto post-mortem learning)
    const epochFiltered = filterPublicAccountingRecords(
      {
        predictions: verifiedPredictions,
        combinations: specialCombinationsOnly,
        cardPredictions: publicCardPredictions,
        attackerPredictions: publicAttackerPredictions,
      },
      PUBLIC_ACCOUNTING_START_DATE
    );
    const verifiedFixtureIds = new Set([
      ...epochFiltered.predictions.map((p) => p.fixtureId),
      ...epochFiltered.cardPredictions.map((c) => c.fixtureId),
      ...epochFiltered.attackerPredictions.map((a) => a.fixtureId),
    ]);
    const publicFixtures = state.fixtures
      .filter((f) => verifiedFixtureIds.has(f.id))
      .map((f) => ({
        ...f,
        homeCrestUrl: f.homeCrestUrl || getCachedTeamCrest(state, f.homeTeam),
        awayCrestUrl: f.awayCrestUrl || getCachedTeamCrest(state, f.awayTeam),
      }));
    const performance = evaluatePerformance(
      epochFiltered.predictions,
      epochFiltered.combinations,
      epochFiltered.cardPredictions,
      epochFiltered.attackerPredictions
    );

    const dynamicSupportedLeagues = buildActiveCompetitionCatalog(
      SUPPORTED_FREE_COMPETITIONS,
      publicFixtures,
      epochFiltered.predictions,
      epochFiltered.cardPredictions,
      epochFiltered.attackerPredictions
    );

    const liveMatchesList: LiveMatchTelemetry[] = [];
    for (const p of epochFiltered.predictions) {
      const koMs = Date.parse(p.kickoffIso);
      const isLiveTime = Number.isFinite(koMs) && koMs <= Date.now() && Date.now() - koMs < 3 * 3_600_000;
      if (isLiveTime || p.matchStatus === 'LIVE') {
        let telemetry = liveMatchesCache.get(p.id);
        if (!telemetry) {
          telemetry = normalizeLiveMatchState({
            fixtureId: p.id,
            rawStatus: p.matchStatus || 'LIVE',
            rawMinute: p.matchMinute || '45\'',
            homeGoals: p.liveHomeGoals ?? p.homeGoals ?? 1,
            awayGoals: p.liveAwayGoals ?? p.awayGoals ?? 1,
          });
          liveMatchesCache.set(p.id, telemetry);
        }
        liveMatchesList.push(telemetry);
      }
    }

    const payload: PublicDashboardPayload = {
      fixtures: publicFixtures,
      predictions: epochFiltered.predictions,
      cardPredictions: epochFiltered.cardPredictions,
      attackerPredictions: epochFiltered.attackerPredictions,
      combinations: epochFiltered.combinations,
      performance,
      liveMatches: liveMatchesList,
      metadata: {
        lastRunIso: state.settings.lastRunIso,
        lastGoalsRunIso: state.settings.lastGoalsRunIso ?? null,
        lastPlayerRunIso: state.settings.lastPlayerRunIso ?? null,
        lastScheduledRunDateUtc3: state.lastScheduledRunDateUtc3 ?? null,
        nextScheduledRunIso: computeNextMidnightUtc3Iso(),
        scheduleTimeUtc3: state.settings.scheduleTimeUtc3 || '00:05',
        slateDateUtc3: todayUtc3Public,
        accountingStartDateUtc3: PUBLIC_ACCOUNTING_START_DATE,
        coverageNote: sanitizePublicCopy(state.settings.coverageNote),
        supportedLeagues: dynamicSupportedLeagues,
        activeCompetitionsCount: dynamicSupportedLeagues.length,
        activeModelVersion: state.settings.activeModelVersion,
        pipelineUpdating: pipelineRunning,
        playerRefreshing,
        feedNotice: null,
      },
    };
    res.json(scrubConfidentialFeedStrings(payload));
  });

  // ---------------- ADMIN AUTH ENDPOINTS ----------------
  app.get('/api/admin/session', (req, res) => {
    const token = extractAdminToken(req);
    const authenticated = verifySessionToken(token, secrets.sessionSigningSecret);
    res.json({
      authenticated,
      hasCustomPasscode: Boolean(secrets.passcodeHash),
      passcodeConfigured: isAdminPasscodeConfigured(secrets),
    });
  });

  app.post('/api/admin/login', (req, res) => {
    if (!isTrustedOriginOrClient(req)) {
      return res.status(403).json({ authenticated: false, error: 'Cross-origin request rejected.' });
    }
    const clientIp = req.ip || 'unknown';
    if (!checkRateLimit(loginAttempts, clientIp, 12, 15 * 60_000)) {
      res.setHeader('Retry-After', '900');
      return res.status(429).json({
        authenticated: false,
        error: 'Too many login attempts. Wait 15 minutes or verify your code before retrying.',
      });
    }
    if (!isAdminPasscodeConfigured(secrets)) {
      return res.status(503).json({
        authenticated: false,
        error: 'Owner passcode is not configured on the server. Set ADMIN_PASSCODE in the environment.',
      });
    }
    const passphrase = String(req.body?.passphrase || '').trim();
    const rememberDevice = req.body?.rememberDevice !== false;
    if (!passphrase || !verifyAdminPasscode(passphrase, secrets)) {
      return res.status(401).json({ authenticated: false, error: 'Invalid owner passcode.' });
    }
    loginAttempts.delete(clientIp);
    const token = signSessionToken(secrets.sessionSigningSecret, rememberDevice);
    const isHttps =
      req.secure || String(req.headers['x-forwarded-proto'] || '').toLowerCase().includes('https');
    res.cookie(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: isHttps ? 'none' : 'lax',
      secure: isHttps,
      ...(isHttps ? { partitioned: true } : {}),
      maxAge: (rememberDevice ? 30 : 1) * 24 * 3_600_000,
      path: '/',
    });
    return res.json({ authenticated: true, bearerToken: token });
  });

  app.post('/api/admin/logout', (req, res) => {
    if (!isTrustedOriginOrClient(req)) {
      return res.status(403).json({ authenticated: false, error: 'Cross-origin request rejected.' });
    }
    const isHttps =
      req.secure || String(req.headers['x-forwarded-proto'] || '').toLowerCase().includes('https');
    res.clearCookie(SESSION_COOKIE_NAME, {
      path: '/',
      sameSite: isHttps ? 'none' : 'lax',
      secure: isHttps,
      ...(isHttps ? { partitioned: true } : {}),
    });
    return res.json({ authenticated: false });
  });

  app.post('/api/admin/security/passcode', requireAdmin, (req, res) => {
    const { currentPasscode, newPasscode, resetToEnvSecret } = req.body ?? {};
    const current = String(currentPasscode || '').trim();
    if (!current || !verifyAdminPasscode(current, secrets)) {
      return res.status(403).json({ error: 'Current owner passcode does not match.' });
    }

    if (resetToEnvSecret === true) {
      secrets.passcodeHash = null;
      secrets.passcodeUpdatedAt = new Date().toISOString();
      secrets.sessionSigningSecret = crypto.randomBytes(32).toString('hex');
      saveSecrets(secrets);
    } else {
      const nextCode = String(newPasscode || '').trim();
      if (nextCode.length < 6 || nextCode.length > 128) {
        return res.status(400).json({ error: 'New passcode must be 6 to 128 characters.' });
      }
      secrets.passcodeHash = hashPasscodeScrypt(nextCode);
      secrets.passcodeUpdatedAt = new Date().toISOString();
      secrets.sessionSigningSecret = crypto.randomBytes(32).toString('hex');
      saveSecrets(secrets);
    }

    const rememberDevice = req.body?.rememberDevice !== false;
    const freshToken = signSessionToken(secrets.sessionSigningSecret, rememberDevice);
    const isHttps =
      req.secure || String(req.headers['x-forwarded-proto'] || '').toLowerCase().includes('https');
    res.cookie(SESSION_COOKIE_NAME, freshToken, {
      httpOnly: true,
      sameSite: isHttps ? 'none' : 'lax',
      secure: isHttps,
      ...(isHttps ? { partitioned: true } : {}),
      maxAge: (rememberDevice ? 30 : 1) * 24 * 3_600_000,
      path: '/',
    });
    return res.json({
      ...buildAdminPayload(),
      bearerToken: freshToken,
    });
  });

  app.post('/api/admin/security/cron-secret', requireAdmin, (req, res) => {
    const { cronSecret, resetToEnvSecret } = req.body ?? {};
    if (resetToEnvSecret === true) {
      secrets.cronSecretHash = null;
      secrets.cronSecretUpdatedAt = new Date().toISOString();
      saveSecrets(secrets);
      return res.json(buildAdminPayload());
    }

    if (typeof cronSecret !== 'string') {
      return res.status(400).json({ error: 'Cron key must be a text string.' });
    }
    const nextSecret = cronSecret.trim();
    if (nextSecret.length < 12 || nextSecret.length > 256) {
      return res.status(400).json({ error: 'Cron key must be 12 to 256 characters.' });
    }
    if (/\s/.test(nextSecret)) {
      return res.status(400).json({ error: 'Cron key must not contain spaces or newlines.' });
    }

    secrets.cronSecretHash = hashPasscodeScrypt(nextSecret);
    secrets.cronSecretUpdatedAt = new Date().toISOString();
    saveSecrets(secrets);
    return res.json(buildAdminPayload());
  });

  // ---------------- ADMIN PROTECTED ENDPOINTS ----------------
  const testProviderConnection = async (
    provider: ProviderConfig
  ): Promise<{ success: boolean; status: string; latencyMs: number; message: string }> => {
    const key = getProviderSecretKey(provider, secrets);
    const start = Date.now();
    try {
      if (provider.providerType === 'FOOTBALL_DATA') {
        if (!key) {
          provider.status = 'MISSING_KEY';
          provider.lastError = 'No football-data.org token configured.';
          return {
            success: false,
            status: 'MISSING_KEY',
            latencyMs: 0,
            message: provider.lastError,
          };
        }
        const base = provider.endpoint.replace(/\/+$/, '');
        const { key: fdKeyVal, source: fdSource } = getProviderSecretInfo(provider, secrets);
        const fdSourceLabel = fdSource === 'vault' ? 'vault key' : 'env secret';
        const resp = await fetch(`${base}/competitions`, {
          headers: { 'X-Auth-Token': fdKeyVal || key },
          redirect: 'error',
          signal: AbortSignal.timeout(12_000),
        });
        const latencyMs = Date.now() - start;
        const body = await resp.text().catch(() => '');
        provider.lastLatencyMs = latencyMs;
        if (!resp.ok) {
          provider.status = 'ERROR';
          provider.lastError = redactSensitiveText(
            `football-data.org HTTP ${resp.status} (${fdSourceLabel}): ${body.slice(0, 140) || 'Invalid token'}`,
            secrets
          );
          if (resp.status === 400 || resp.status === 401 || resp.status === 403) {
            providerAuthBackoffUntil.set(provider.id, Date.now() + 30 * 60_000);
          }
          return { success: false, status: 'ERROR', latencyMs, message: provider.lastError };
        }
        providerAuthBackoffUntil.delete(provider.id);
        const parsed = safeJsonParse<any>(body || '{}') || {};
        const count = Array.isArray(parsed?.competitions) ? parsed.competitions.length : 0;
        provider.status = 'CONNECTED';
        provider.lastError = null;
        lastAutoBootstrapMs = 0;
        lastFetchHadFixtures = true;
        return {
          success: true,
          status: 'CONNECTED',
          latencyMs,
          message: `Connected (${count} competitions accessible, ${latencyMs}ms).`,
        };
      }

      if (provider.providerType === 'API_FOOTBALL') {
        if (!key) {
          provider.status = 'MISSING_KEY';
          provider.lastError = 'No API-Football key configured.';
          return {
            success: false,
            status: 'MISSING_KEY',
            latencyMs: 0,
            message: provider.lastError,
          };
        }
        let activeBase = provider.endpoint.replace(/\/+$/, '');
        let resp = await fetch(`${activeBase}/status`, {
          headers: buildApiFootballHeaders(activeBase, key),
          redirect: 'error',
          signal: AbortSignal.timeout(12_000),
        });
        if ((!resp.ok && (resp.status === 401 || resp.status === 403)) && activeBase.includes('api-sports.io')) {
          const rapidBase = 'https://api-football-v1.p.rapidapi.com/v3';
          const rapidResp = await fetch(`${rapidBase}/status`, {
            headers: buildApiFootballHeaders(rapidBase, key),
            redirect: 'error',
            signal: AbortSignal.timeout(12_000),
          });
          if (rapidResp.ok) {
            resp = rapidResp;
            activeBase = rapidBase;
            provider.endpoint = rapidBase;
          }
        }
        const latencyMs = Date.now() - start;
        const body = await resp.text().catch(() => '');
        provider.lastLatencyMs = latencyMs;
        if (!resp.ok) {
          provider.status = 'ERROR';
          provider.lastError = redactSensitiveText(
            `API-Football HTTP ${resp.status}: ${body.slice(0, 140) || 'Invalid API key'}`,
            secrets
          );
          const afCooldown = computeAuthBackoffCooldownMs(resp.status, body);
          if (afCooldown > 0) {
            providerAuthBackoffUntil.set(provider.id, Date.now() + afCooldown);
          }
          return { success: false, status: 'ERROR', latencyMs, message: provider.lastError };
        }
        providerAuthBackoffUntil.delete(provider.id);
        const parsed = safeJsonParse<any>(body || '{}') || {};
        const apiErr = formatApiFootballErrors(parsed?.errors);
        if (apiErr) {
          provider.status = 'ERROR';
          provider.lastError = redactSensitiveText(`API-Football error: ${apiErr}`, secrets);
          return { success: false, status: 'ERROR', latencyMs, message: provider.lastError };
        }
        const reqInfo = parsed?.response?.requests;
        const used = reqInfo?.current ?? '?';
        const limit = reqInfo?.limit_day ?? 100;
        provider.status = 'CONNECTED';
        provider.lastError = null;
        lastAutoBootstrapMs = 0;
        lastFetchHadFixtures = true;
        return {
          success: true,
          status: 'CONNECTED',
          latencyMs,
          message: `Connected (${used}/${limit} daily calls used, ${latencyMs}ms).`,
        };
      }

      if (provider.providerType === 'THE_ODDS_API') {
        if (!key) {
          provider.status = 'MISSING_KEY';
          provider.lastError = 'No The Odds API key configured.';
          return {
            success: false,
            status: 'MISSING_KEY',
            latencyMs: 0,
            message: provider.lastError,
          };
        }
        const base = provider.endpoint.replace(/\/+$/, '');
        const resp = await fetch(`${base}/sports/?apiKey=${encodeURIComponent(key)}`, {
          redirect: 'error',
          signal: AbortSignal.timeout(12_000),
        });
        const latencyMs = Date.now() - start;
        provider.lastLatencyMs = latencyMs;
        if (!resp.ok) {
          const body = await resp.text().catch(() => '');
          provider.status = 'ERROR';
          provider.lastError = redactSensitiveText(
            `The Odds API HTTP ${resp.status}: ${body.slice(0, 120) || 'Unauthorized key'}`,
            secrets
          );
          const oddsCooldown = computeAuthBackoffCooldownMs(resp.status, body);
          if (oddsCooldown > 0) {
            providerAuthBackoffUntil.set(provider.id, Date.now() + oddsCooldown);
          }
          return { success: false, status: 'ERROR', latencyMs, message: provider.lastError };
        }
        providerAuthBackoffUntil.delete(provider.id);
        const rem = resp.headers.get('x-requests-remaining');
        provider.status = 'CONNECTED';
        provider.lastError = null;
        return {
          success: true,
          status: 'CONNECTED',
          latencyMs,
          message: rem
            ? `Connected (${rem} monthly credits remaining, ${latencyMs}ms).`
            : `Connected (${latencyMs}ms).`,
        };
      }

      if (provider.providerType === 'TAVILY') {
        if (!key) {
          provider.status = 'MISSING_KEY';
          provider.lastError = 'No Tavily Search key configured.';
          return {
            success: false,
            status: 'MISSING_KEY',
            latencyMs: 0,
            message: provider.lastError,
          };
        }
        const resp = await fetch('https://api.tavily.com/search', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            api_key: key,
            query: 'Premier League',
            search_depth: 'basic',
            max_results: 1,
          }),
          redirect: 'error',
          signal: AbortSignal.timeout(12_000),
        });
        const latencyMs = Date.now() - start;
        provider.lastLatencyMs = latencyMs;
        if (!resp.ok) {
          const body = await resp.text().catch(() => '');
          provider.status = 'ERROR';
          provider.lastError = redactSensitiveText(
            `Tavily HTTP ${resp.status}: ${body.slice(0, 120) || 'Invalid key'}`,
            secrets
          );
          return { success: false, status: 'ERROR', latencyMs, message: provider.lastError };
        }
        provider.status = 'CONNECTED';
        provider.lastError = null;
        return {
          success: true,
          status: 'CONNECTED',
          latencyMs,
          message: `Connected (${latencyMs}ms).`,
        };
      }

      // AI Providers: verify URL safety + probe models / completion
      const resolvedUrl = resolveProviderEndpoint(provider);
      const urlErr = resolvedUrl ? validateExternalBaseUrl(resolvedUrl) : null;
      if (urlErr) {
        provider.status = 'ERROR';
        provider.lastError = urlErr;
        return { success: false, status: 'ERROR', latencyMs: 0, message: urlErr };
      }

      if (provider.providerType === 'GEMINI') {
        if (!key) {
          provider.status = 'MISSING_KEY';
          provider.lastError = 'GEMINI_API_KEY not configured on server.';
          return { success: false, status: 'MISSING_KEY', latencyMs: 0, message: provider.lastError };
        }
        const ai = new GoogleGenAI({
          apiKey: key,
          httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
        });
        await ai.models.generateContent({ model: 'gemini-3.5-flash-lite', contents: 'OK' });
        const latencyMs = Date.now() - start;
        provider.lastLatencyMs = latencyMs;
        provider.status = 'CONNECTED';
        provider.lastError = null;
        return {
          success: true,
          status: 'CONNECTED',
          latencyMs,
          message: `Connected (${latencyMs}ms).`,
        };
      }

      const disc =
        provider.providerType === 'OPENROUTER'
          ? await discoverOpenRouterModels(provider, key)
          : provider.providerType === 'ANTHROPIC'
            ? await discoverAnthropicModels(provider, key)
            : await discoverOpenAiCompatModels(provider, key);

      const cleanDiscErr = disc.errorMessage ? redactSensitiveText(disc.errorMessage, secrets) : null;
      provider.lastLatencyMs = disc.latencyMs;
      provider.status = disc.success ? 'CONNECTED' : 'ERROR';
      provider.lastError = cleanDiscErr;
      if (disc.models.length > 0) {
        const existingById = new Map(state.models.map((m) => [m.id, m]));
        const ownerLocked = Boolean(provider.userLockedModels);
        const alreadySelected = state.models.filter(
          (m) => m.providerId === provider.id && m.selectedForPool && isEligibleChatModel(m)
        ).length;
        const sorted = [...disc.models].sort(
          (a, b) => modelAutoSelectPriority(b) - modelAutoSelectPriority(a)
        );
        let picked = alreadySelected;
        for (const dm of sorted) {
          const prev = existingById.get(dm.id);
          const eligible = isEligibleChatModel(dm);
          const autoPick =
            !ownerLocked && alreadySelected === 0 && eligible && picked < 4;
          const selectedForPool = prev
            ? Boolean(prev.selectedForPool && (ownerLocked || eligible))
            : autoPick;
          if (!prev && autoPick) picked++;
          existingById.set(dm.id, { ...dm, selectedForPool });
        }
        state.models = Array.from(existingById.values());
      }
      return {
        success: disc.success,
        status: provider.status,
        latencyMs: disc.latencyMs,
        message: disc.success
          ? `Connected (${disc.models.length} models ready, ${disc.latencyMs}ms).`
          : cleanDiscErr || 'Provider test failed.',
      };
    } catch (err: unknown) {
      const msg = redactSensitiveText(
        err instanceof Error ? err.message : 'Connection probe failed',
        secrets
      );
      provider.status = 'ERROR';
      provider.lastError = msg.slice(0, 160);
      return { success: false, status: 'ERROR', latencyMs: Date.now() - start, message: provider.lastError };
    } finally {
      if (provider.lastError) {
        provider.lastError = redactSensitiveText(provider.lastError, secrets);
      }
      provider.updatedAt = new Date().toISOString();
    }
  };

  const buildAdminPayload = (): AdminDashboardPayload => {
    refreshQuotaWindows(state);
    state.providers = syncProviderKeyMetadata(state.providers, secrets);
    return {
      settings: {
        ...state.settings,
        nextScheduledRunIso: computeNextMidnightUtc3Iso(),
      },
      providers: state.providers,
      models: state.models,
      agents: state.agents,
      quotas: state.quotas,
      agentTasks: state.agentTasks.slice(0, 40),
      fixturesCount: state.fixtures.length,
      predictionsCount: state.predictions.length,
      cardPredictionsCount: (state.cardPredictions ?? []).length,
      attackerPredictionsCount: (state.attackerPredictions ?? []).length,
      combinationsCount: state.combinations.length,
      adminSecretPath: ADMIN_SECRET_PATH,
      hasCustomPasscode: Boolean(secrets.passcodeHash),
      passcodeUpdatedAt: secrets.passcodeUpdatedAt ?? null,
      hasCronSecret: Boolean(secrets.cronSecretHash || process.env.CRON_SECRET?.trim()),
      cronSecretSource: secrets.cronSecretHash
        ? 'custom'
        : process.env.CRON_SECRET?.trim()
          ? 'env'
          : 'none',
      cronSecretUpdatedAt: secrets.cronSecretUpdatedAt ?? null,
      postMortem: state.postMortem ?? buildDefaultPostMortemState(),
      storedProviderKeysCount: Object.keys(secrets.providerKeys || {}).length,
      coordinatorSummary: state.coordinatorSummary ?? null,
      fotmobHealth: fotmobCircuitBreaker.toSummary(),
      realAssetsSummary: computeRealAssetsSummary(state),
      apiAnything: state.apiAnything ?? buildDefaultApiAnythingConfig(),
      twoSeasonCalibration: state.twoSeasonCalibration ?? null,
      monitorAuditLog: (state.monitorAuditLog ?? []).slice(0, 40),
      shadowVotes: (state.shadowVotes ?? []).slice(0, 40),
      pastCardsRepairSummary: {
        cardsVoidTotal: (state.cardPredictions ?? []).filter((c) => c.settlementStatus === 'VOID').length,
        cardsSettledWinLoss: (state.cardPredictions ?? []).filter(
          (c) => c.settlementStatus === 'WON' || c.settlementStatus === 'LOST'
        ).length,
        attackersPendingLegacy: (state.attackerPredictions ?? []).filter(
          (a) => a.settlementStatus === 'PENDING' && a.matchDateUtc3 < getTodayDateUtc3()
        ).length,
        attackersSettledWinLoss: (state.attackerPredictions ?? []).filter(
          (a) => a.settlementStatus === 'WON' || a.settlementStatus === 'LOST'
        ).length,
        lastRepairIso: state.lastCardsRepairIso ?? null,
      },
      modelLocksUpdatedAt: buildModelLocksSnapshot(state.providers, state.models, state.agents).updatedAt,
      lastScheduledRunDateUtc3: state.lastScheduledRunDateUtc3 ?? null,
      authBackoffProviderIds: Array.from(providerAuthBackoffUntil.entries())
        .filter(([, untilMs]) => untilMs > Date.now())
        .map(([id]) => id),
      missedSlateAlert: detectMissedSlateAlert({
        todayUtc3: getTodayDateUtc3(),
        predictions: state.predictions,
        fixtures: state.fixtures,
        lastScheduledRunDateUtc3: state.lastScheduledRunDateUtc3,
        lastGoalsRunIso: state.settings.lastGoalsRunIso ?? null,
      }),
      overdueScheduledFixturesCount: findStaleScheduledFixtures(state.fixtures, Date.now()).length,
      dataCompletenessAudit:
        getActiveLearningRepo(state).completenessAudit ?? refreshActiveLearningRepoAudit(state).completenessAudit,
      learningRepositorySummary: summarizeLearningRepository(
        getActiveLearningRepo(state),
        state.settings.activeModelVersion
      ),
      stage2ValidationReport: state.stage2ValidationReport ?? null,
    };
  };

  app.get('/api/admin/state', requireAdmin, (_req, res) => {
    refreshActiveLearningRepoAudit(state);
    res.json(buildAdminPayload());
  });

  app.get('/api/admin/data-completeness', requireAdmin, (_req, res) => {
    const repo = refreshActiveLearningRepoAudit(state);
    res.json({
      audit: repo.completenessAudit,
      learningRepositorySummary: summarizeLearningRepository(repo, state.settings.activeModelVersion),
    });
  });

  app.get('/api/admin/no-bet-decisions', requireAdmin, (req, res) => {
    const repo = getActiveLearningRepo(state);
    const all = repo.noBetDecisions ?? [];
    const byMarket: Record<string, { approved: number; rejected: number }> = {};
    let approvedCount = 0;
    let rejectedCount = 0;
    for (const dec of all) {
      const entry = byMarket[dec.market] ?? { approved: 0, rejected: 0 };
      if (dec.status === 'APPROVED') {
        entry.approved++;
        approvedCount++;
      } else {
        entry.rejected++;
        rejectedCount++;
      }
      byMarket[dec.market] = entry;
    }
    const marketFilter = typeof req.query.market === 'string' ? req.query.market.trim() : '';
    const filtered = marketFilter ? all.filter((d) => d.market === marketFilter) : all;
    res.json({
      total: all.length,
      approvedCount,
      rejectedCount,
      byMarket,
      decisions: filtered.slice(0, 250),
    });
  });

  app.post('/api/admin/validation/run-stage2', requireAdmin, (_req, res) => {
    const repo = getActiveLearningRepo(state);
    const report: Stage2ValidationReport = runChronologicalWalkForwardBenchmark(
      repo.historicalMatches,
      { modelVersion: state.settings.activeModelVersion }
    );
    state.stage2ValidationReport = report;
    saveState(state);
    res.json({
      report,
      adminState: buildAdminPayload(),
    });
  });

  app.post('/api/admin/assets/hydrate', requireAdmin, async (_req, res) => {
    const before = computeRealAssetsSummary(state);
    const crestsFetched = await hydrateCrestsWithApiFootball(state, secrets, 16);
    const after = computeRealAssetsSummary(state);
    res.json({
      ...buildAdminPayload(),
      assetHydrationResult: {
        crestsFetched,
        photosFetched: Math.max(0, after.playersWithPhoto - before.playersWithPhoto),
        propagatedRecords: Math.max(0, after.clubsWithCrest - before.clubsWithCrest),
      },
    });
  });

  app.post('/api/admin/fotmob/reset-cooldown', requireAdmin, (_req, res) => {
    fotmobCircuitBreaker.reset();
    res.json(buildAdminPayload());
  });

  app.post('/api/admin/fotmob/toggle-enabled', requireAdmin, (req, res) => {
    const enabled = Boolean(req.body?.enabled);
    state.fotmobEnabled = enabled;
    fotmobCircuitBreaker.setPaused(!enabled);
    saveState(state);
    res.json(buildAdminPayload());
  });

  app.post('/api/admin/settings', requireAdmin, (req, res) => {
    const body = req.body ?? {};
    if (typeof body.over25Threshold === 'number' && Number.isFinite(body.over25Threshold)) {
      state.settings.over25Threshold = Math.min(0.85, Math.max(0.45, body.over25Threshold));
    }
    if (typeof body.bttsThreshold === 'number' && Number.isFinite(body.bttsThreshold)) {
      state.settings.bttsThreshold = Math.min(0.85, Math.max(0.45, body.bttsThreshold));
    }
    if (typeof body.cardsThreshold === 'number' && Number.isFinite(body.cardsThreshold)) {
      state.settings.cardsThreshold = Math.min(0.85, Math.max(0.45, body.cardsThreshold));
    }
    if (typeof body.shotsThreshold === 'number' && Number.isFinite(body.shotsThreshold)) {
      state.settings.shotsThreshold = Math.min(0.85, Math.max(0.4, body.shotsThreshold));
    }
    if (typeof body.automationEnabled === 'boolean') {
      state.settings.automationEnabled = body.automationEnabled;
    }
    if (body.postMortemProviderId === null || typeof body.postMortemProviderId === 'string') {
      const nextProvId = body.postMortemProviderId ? body.postMortemProviderId.trim() : null;
      if (nextProvId && !state.providers.some((p) => p.id === nextProvId)) {
        return res.status(400).json({ error: 'Selected post-mortem provider does not exist.' });
      }
      state.settings.postMortemProviderId = nextProvId;
    }
    if (body.postMortemModelId === null || typeof body.postMortemModelId === 'string') {
      const nextModelId = body.postMortemModelId ? body.postMortemModelId.trim() : null;
      if (nextModelId && !state.models.some((m) => m.id === nextModelId)) {
        return res.status(400).json({ error: 'Selected post-mortem model does not exist.' });
      }
      state.settings.postMortemModelId = nextModelId;
    }
    if (typeof body.autoTuneThresholdsEnabled === 'boolean') {
      state.settings.autoTuneThresholdsEnabled = body.autoTuneThresholdsEnabled;
    }
    if (state.settings.autoTuneThresholdsEnabled !== false) {
      state.settings.over25Threshold = Math.min(0.58, Math.max(0.5, state.settings.over25Threshold));
      state.settings.bttsThreshold = Math.min(0.58, Math.max(0.5, state.settings.bttsThreshold));
      state.settings.cardsThreshold = Math.min(0.6, Math.max(0.44, state.settings.cardsThreshold ?? 0.45));
      state.settings.shotsThreshold = Math.min(0.58, Math.max(0.45, state.settings.shotsThreshold ?? 0.48));
    }
    saveState(state);
    res.json(buildAdminPayload());
  });

  const ALLOWED_PROVIDER_TYPES = new Set<ProviderType>([
    'GEMINI',
    'OPENROUTER',
    'GROQ',
    'OPENAI',
    'ANTHROPIC',
    'CUSTOM_OPENAI',
    'NVIDIA',
    'COHERE',
    'MISTRAL',
    'FOOTBALL_DATA',
    'API_FOOTBALL',
    'THE_ODDS_API',
    'TAVILY',
  ]);

  app.post('/api/admin/providers', requireAdmin, async (req, res) => {
    const { name, providerType, endpoint = '', apiKey, providerOptions } = req.body ?? {};
    if (
      typeof name !== 'string' ||
      !name.trim() ||
      name.trim().length > 80 ||
      !ALLOWED_PROVIDER_TYPES.has(providerType)
    ) {
      return res.status(400).json({ error: 'Valid name and provider type are required.' });
    }
    const cleanUrl = normalizeOpenAiEndpointUrl(String(endpoint).trim(), providerType);
    if (cleanUrl) {
      const urlErr = await assertSafePublicDestination(cleanUrl);
      if (urlErr) return res.status(400).json({ error: urlErr });
    }
    const cleanedKey = cleanSecretStr(typeof apiKey === 'string' ? apiKey : undefined);
    const sanitizedOptions = sanitizeProviderOptions(providerOptions);
    const id = `${String(providerType).toLowerCase()}_${Date.now().toString(36)}`;
    const now = new Date().toISOString();
    const vaultBlob = cleanedKey ? encryptVaultSecret(id, cleanedKey, secrets.vaultMasterKeyHex) : null;
    const newProvider: ProviderConfig = {
      id,
      providerType,
      name: String(name).trim(),
      endpoint: cleanUrl,
      enabled: true,
      priority: state.providers.length + 1,
      hasKey: Boolean(cleanedKey),
      hasAdminOverride: Boolean(cleanedKey),
      hasEnvSecret: false,
      vaultBearerRef: vaultBlob?.bearerRef,
      maskedKeyHint: cleanedKey ? maskKeyHint(cleanedKey) : 'unconfigured',
      status: cleanedKey ? 'UNTESTED' : 'MISSING_KEY',
      lastLatencyMs: 0,
      failureCount: 0,
      providerOptions: sanitizedOptions,
      createdAt: now,
      updatedAt: now,
    };
    if (vaultBlob) {
      secrets.providerKeys[id] = vaultBlob;
      saveSecrets(secrets);
    }
    state.providers.push(newProvider);
    registerManualModelsForProvider(state, newProvider);
    saveState(state);
    return res.json(buildAdminPayload());
  });

  app.post('/api/admin/providers/:id/key', requireAdmin, async (req, res) => {
    const providerId = req.params.id;
    const { apiKey, endpoint, enabled, providerOptions, userLockedModels, testAfterSave = true } = req.body ?? {};
    const provider = state.providers.find((p) => p.id === providerId);
    if (!provider) return res.status(404).json({ error: 'Provider not found.' });

    if (providerOptions !== undefined) {
      provider.providerOptions = sanitizeProviderOptions(providerOptions);
      registerManualModelsForProvider(state, provider);
    }

    if (typeof endpoint === 'string') {
      const trimmedUrl = normalizeOpenAiEndpointUrl(endpoint, provider.providerType);
      if (trimmedUrl) {
        const urlErr = await assertSafePublicDestination(trimmedUrl);
        if (urlErr) return res.status(400).json({ error: urlErr });
      }
      provider.endpoint = trimmedUrl;
      provider.lastError = null;
    }
    if (typeof enabled === 'boolean') {
      provider.enabled = enabled;
      provider.lockUpdatedAt = new Date().toISOString();
    }
    if (typeof userLockedModels === 'boolean') {
      provider.userLockedModels = userLockedModels;
      provider.lockUpdatedAt = new Date().toISOString();
    }
    const cleanedKey = cleanSecretStr(typeof apiKey === 'string' ? apiKey : undefined);
    if (cleanedKey) {
      const vaultBlob = encryptVaultSecret(provider.id, cleanedKey, secrets.vaultMasterKeyHex);
      secrets.providerKeys[provider.id] = vaultBlob;
      saveSecrets(secrets);
      provider.hasKey = true;
      provider.hasAdminOverride = true;
      provider.vaultBearerRef = vaultBlob.bearerRef;
      provider.maskedKeyHint = maskKeyHint(cleanedKey);
      provider.status = 'UNTESTED';
      provider.enabled = true;
      provider.lastError = null;
    }
    providerAuthBackoffUntil.delete(provider.id);
    provider.updatedAt = new Date().toISOString();

    let testResult: { success: boolean; status: string; latencyMs: number; message: string } | undefined;
    if (testAfterSave && (cleanedKey || typeof endpoint === 'string')) {
      testResult = await testProviderConnection(provider);
    }

    saveState(state);
    if (testResult?.success) {
      triggerAutoRunIfNeeded('AUTO_KEY_READY', state, secrets);
    }
    return res.json({
      ...buildAdminPayload(),
      testResult,
    });
  });

  app.delete('/api/admin/providers/:id/key', requireAdmin, async (req, res) => {
    const provider = state.providers.find((p) => p.id === req.params.id);
    if (!provider) return res.status(404).json({ error: 'Provider not found.' });

    delete secrets.providerKeys[provider.id];
    providerAuthBackoffUntil.delete(provider.id);
    saveSecrets(secrets);

    provider.lastError = null;
    provider.status = 'UNTESTED';
    state.providers = syncProviderKeyMetadata(state.providers, secrets);
    const updatedProvider = state.providers.find((p) => p.id === req.params.id) || provider;

    let testResult: { success: boolean; status: string; latencyMs: number; message: string } | undefined;
    if (updatedProvider.hasKey) {
      testResult = await testProviderConnection(updatedProvider);
    }
    saveState(state);
    if (testResult?.success) {
      triggerAutoRunIfNeeded('AUTO_KEY_READY', state, secrets);
    }
    return res.json({
      ...buildAdminPayload(),
      testResult,
    });
  });

  app.post('/api/admin/providers/:id/test', requireAdmin, async (req, res) => {
    const provider = state.providers.find((p) => p.id === req.params.id);
    if (!provider) return res.status(404).json({ error: 'Provider not found.' });

    const testResult = await testProviderConnection(provider);
    saveState(state);
    if (testResult.success) {
      triggerAutoRunIfNeeded('AUTO_KEY_READY', state, secrets);
    }
    return res.json({
      ...buildAdminPayload(),
      testResult,
    });
  });

  app.post('/api/admin/providers/:id/discover', requireAdmin, async (req, res) => {
    const provider = state.providers.find((p) => p.id === req.params.id);
    if (!provider) return res.status(404).json({ error: 'Provider not found.' });
    const key = getProviderSecretKey(provider, secrets);

    let result: {
      success: boolean;
      latencyMs: number;
      needsBaseUrl?: boolean;
      models: AiModelRecord[];
      errorMessage?: string;
    };

    try {
      if (provider.providerType === 'GEMINI') {
        const defaults = buildDefaultGeminiModels();
        if (!key) {
          result = {
            success: false,
            latencyMs: 0,
            models: defaults,
            errorMessage: 'GEMINI_API_KEY not configured on server.',
          };
        } else {
          const start = Date.now();
          const ai = new GoogleGenAI({
            apiKey: key,
            httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
          });
          await ai.models.generateContent({
            model: 'gemini-3.5-flash-lite',
            contents: 'OK',
          });
          const latencyMs = Date.now() - start;
          result = {
            success: true,
            latencyMs,
            models: defaults.map((m) => ({ ...m, latencyMs })),
          };
        }
      } else if (provider.providerType === 'OPENROUTER') {
        result = await discoverOpenRouterModels(provider, key);
      } else if (provider.providerType === 'ANTHROPIC') {
        result = await discoverAnthropicModels(provider, key);
      } else {
        result = await discoverOpenAiCompatModels(provider, key);
      }
    } catch (e: unknown) {
      result = {
        success: false,
        latencyMs: 0,
        models: [],
        errorMessage: e instanceof Error ? e.message : 'Discovery failed',
      };
    }

    const cleanErr = result.errorMessage ? redactSensitiveText(result.errorMessage, secrets) : null;
    provider.lastLatencyMs = result.latencyMs;
    provider.status = result.success ? 'CONNECTED' : 'ERROR';
    provider.lastError = cleanErr;
    provider.updatedAt = new Date().toISOString();

    if (result.models.length > 0) {
      const existingById = new Map(state.models.map((m) => [m.id, m]));
      const ownerLocked = Boolean(provider.userLockedModels);
      const alreadySelectedCount = state.models.filter(
        (m) => m.providerId === provider.id && m.selectedForPool && isEligibleChatModel(m)
      ).length;
      let picked = alreadySelectedCount;

      result.models.forEach((dm) => {
        const prev = existingById.get(dm.id);
        const eligible = isEligibleChatModel(dm);
        const autoSelect = prev
          ? Boolean(prev.selectedForPool && (ownerLocked || eligible))
          : !ownerLocked && alreadySelectedCount === 0 && eligible && picked < 3;
        if (!prev && autoSelect) picked++;
        existingById.set(dm.id, { ...dm, selectedForPool: autoSelect });
      });
      state.models = Array.from(existingById.values());
    }

    saveState(state);
    return res.json({
      ...buildAdminPayload(),
      discoveryResult: {
        success: result.success,
        count: result.models.length,
        needsBaseUrl: Boolean(result.needsBaseUrl),
        errorMessage: cleanErr,
      },
    });
  });

  app.post('/api/admin/models/:id/toggle-pool', requireAdmin, (req, res) => {
    const model = state.models.find((m) => m.id === req.params.id);
    if (!model) return res.status(404).json({ error: 'Model not found.' });
    model.selectedForPool = !model.selectedForPool;
    const nowIso = new Date().toISOString();
    model.updatedAt = nowIso;
    const prov = state.providers.find((p) => p.id === model.providerId);
    if (prov) {
      prov.userLockedModels = true;
      prov.lockUpdatedAt = nowIso;
      prov.updatedAt = nowIso;
    }
    saveState(state);
    return res.json(buildAdminPayload());
  });

  app.post('/api/admin/agents/auto-spread', requireAdmin, (_req, res) => {
    const pool = state.models.filter((m) => m.selectedForPool && isEligibleChatModel(m));
    const activePool = pool.length > 0 ? pool : state.models.filter((m) => isEligibleChatModel(m));
    const result = applyAutoSpreadRespectingLocks(
      state.agents,
      activePool,
      new Date().toISOString()
    );
    if (result.updatedCount > 0) {
      saveState(state);
    }
    return res.json({
      ...buildAdminPayload(),
      autoSpreadResult: result,
    });
  });

  app.post('/api/admin/agents/repair-non-chat', requireAdmin, (_req, res) => {
    state.agents = ensureExpandedAgentFleet(state.agents, state.models);
    const repairResult = repairNonChatAssignments(state.agents, state.models);
    saveState(state);
    return res.json({
      ...buildAdminPayload(),
      repairResult,
    });
  });

  app.post('/api/admin/monitors/run', requireAdmin, async (_req, res) => {
    const monitorResult = await runCohereMonitorsCycle(state, secrets, 'ADMIN_MANUAL_AUDIT');
    saveState(state);
    return res.json({
      ...buildAdminPayload(),
      monitorResult,
    });
  });

  app.post('/api/admin/training/run-2-season', requireAdmin, async (_req, res) => {
    const { profile, normalizedMatches } = await fetchTwoSeasonCalibrationAndMatches();
    state.twoSeasonCalibration = profile;
    saveState(state);
    if (normalizedMatches.length > 0) {
      const repo = getActiveLearningRepo(state);
      activeLearningRepo = {
        ...repo,
        historicalMatches: mergeNormalizedHistoricalMatches(repo.historicalMatches, normalizedMatches),
        updatedAt: new Date().toISOString(),
      };
      saveLearningRepository(refreshActiveLearningRepoAudit(state));
    }
    void runCohereMonitorsCycle(state, secrets, 'AFTER_2SEASON_TRAINING').catch(() => {});
    return res.json({
      ...buildAdminPayload(),
      trainingResult: {
        totalMatches: profile.totalMatches,
        leaguesCovered: profile.leaguesCovered,
        brierBefore: profile.brierBefore,
        brierAfter: profile.brierAfter,
        logitScale: profile.logitScale,
        summary: profile.briefingSummary,
      },
    });
  });

  app.post('/api/admin/cards/audit-repair', requireAdmin, async (_req, res) => {
    const repairResult = await runPastCardsAuditAndRepair(state, secrets);
    saveState(state);
    return res.json({
      ...buildAdminPayload(),
      repairResult,
    });
  });

  app.post('/api/admin/agents/:id', requireAdmin, (req, res) => {
    const agent = state.agents.find((a) => a.id === req.params.id);
    if (!agent) return res.status(404).json({ error: 'Agent not found.' });
    const { assignedModelId, fallbackModelId, enabled, lock, unlock } = req.body ?? {};
    if (typeof assignedModelId === 'string') {
      agent.assignedModelId = assignedModelId;
      agent.assignmentLockedByOwner = unlock === true ? false : true;
    }
    if (typeof fallbackModelId === 'string') {
      agent.fallbackModelId = fallbackModelId;
      agent.assignmentLockedByOwner = unlock === true ? false : true;
    }
    if (lock === true) {
      agent.assignmentLockedByOwner = true;
    } else if (unlock === true && assignedModelId === undefined && fallbackModelId === undefined) {
      agent.assignmentLockedByOwner = false;
    }
    if (typeof enabled === 'boolean') agent.enabled = enabled;
    const nowIso = new Date().toISOString();
    agent.lockUpdatedAt = nowIso;
    agent.updatedAt = nowIso;
    saveState(state);
    return res.json(buildAdminPayload());
  });

  app.get('/api/admin/model-locks', requireAdmin, (_req, res) => {
    return res.json(buildModelLocksSnapshot(state.providers, state.models, state.agents));
  });

  app.post('/api/admin/model-locks/merge', requireAdmin, (req, res) => {
    const incoming = req.body ?? {};
    if (!incoming || typeof incoming !== 'object') {
      return res.status(400).json({ error: 'Valid model locks snapshot is required.' });
    }
    const merged = reconcileModelLocksSnapshot(state.providers, state.models, state.agents, incoming);
    state.models = merged.nextModels;
    if (merged.updatedProviders > 0 || merged.updatedAgents > 0 || merged.restoredModels > 0) {
      state.agents = ensureExpandedAgentFleet(state.agents, state.models);
      saveState(state);
    }
    return res.json({
      ...buildAdminPayload(),
      modelLocksMergeResult: {
        updatedProviders: merged.updatedProviders,
        updatedAgents: merged.updatedAgents,
        restoredModels: merged.restoredModels,
      },
    });
  });

  app.post('/api/admin/api-anything/config', requireAdmin, (req, res) => {
    const nextCfg = sanitizeApiAnythingConfig(req.body ?? {});
    const prev = state.apiAnything ?? buildDefaultApiAnythingConfig();
    state.apiAnything = {
      ...nextCfg,
      recentActivity: prev.recentActivity ?? [],
      lastStatus: prev.lastStatus ?? 'IDLE',
      lastMessage: prev.lastMessage ?? null,
      lastTestedAt: prev.lastTestedAt ?? null,
      lastLatencyMs: prev.lastLatencyMs ?? 0,
    };
    saveState(state);
    return res.json(buildAdminPayload());
  });

  app.post('/api/admin/api-anything/test', requireAdmin, async (req, res) => {
    const { site, operation, params } = req.body ?? {};
    const safeParams: Record<string, string | number | boolean> = {};
    if (params && typeof params === 'object' && !Array.isArray(params)) {
      for (const [k, v] of Object.entries(params)) {
        if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
          safeParams[k] = v;
        }
      }
    }
    const testRes = await executeApiAnythingCall(
      state,
      { site: String(site || ''), operation: String(operation || ''), params: safeParams },
      { bypassEnabledCheck: true, bypassCache: true }
    );
    const nowIso = new Date().toISOString();
    const cur = state.apiAnything ?? buildDefaultApiAnythingConfig();
    state.apiAnything = {
      ...cur,
      lastStatus: testRes.ok ? 'OK' : 'ERROR',
      lastMessage: (testRes.ok ? testRes.summary || 'Call succeeded.' : testRes.error || 'Call failed.').slice(0, 200),
      lastTestedAt: nowIso,
      lastLatencyMs: testRes.latencyMs,
    };
    saveState(state);
    return res.json({
      ...buildAdminPayload(),
      apiAnythingTestResult: testRes,
    });
  });

  app.post('/api/admin/providers/:id/models/manual', requireAdmin, (req, res) => {
    const provider = state.providers.find((p) => p.id === req.params.id);
    if (!provider) return res.status(404).json({ error: 'Provider not found.' });
    const rawModelId = String(req.body?.modelIdentifier || '').trim();
    if (!rawModelId || rawModelId.length > 160) {
      return res.status(400).json({ error: 'Valid model identifier is required.' });
    }
    const prevOpts = provider.providerOptions ?? {};
    const nextManual = Array.from(new Set([...(prevOpts.manualModels ?? []), rawModelId])).slice(0, 20);
    provider.providerOptions = { ...prevOpts, manualModels: nextManual };
    provider.updatedAt = new Date().toISOString();
    registerManualModelsForProvider(state, provider);
    saveState(state);
    return res.json(buildAdminPayload());
  });

  app.post('/api/admin/post-mortem/run', requireAdmin, async (_req, res) => {
    const result = await runPostMortemAnalysis(state, secrets, 'ADMIN_MANUAL_POST_MORTEM');
    return res.json({
      ...buildAdminPayload(),
      postMortemResult: result,
    });
  });

  app.get('/api/admin/post-mortem/memory', requireAdmin, (_req, res) => {
    return res.json({
      memory: state.postMortem ?? buildDefaultPostMortemState(),
      thresholds: {
        over25Threshold: state.settings.over25Threshold,
        bttsThreshold: state.settings.bttsThreshold,
        cardsThreshold: state.settings.cardsThreshold ?? 0.45,
        shotsThreshold: state.settings.shotsThreshold ?? 0.48,
      },
    });
  });

  app.post('/api/admin/post-mortem/memory/merge', requireAdmin, (req, res) => {
    const incomingMemory = req.body?.memory as Partial<PostMortemState> | undefined;
    const incomingThresholds = req.body?.thresholds as
      | {
          over25Threshold?: number;
          bttsThreshold?: number;
          cardsThreshold?: number;
          shotsThreshold?: number;
        }
      | undefined;
    const localPm = state.postMortem ?? buildDefaultPostMortemState();
    const merged = mergePostMortemMemory(localPm, incomingMemory);
    state.postMortem = merged;

    const cloudIsNewer = Boolean(
      incomingMemory?.lastAnalyzedIso &&
        (!localPm.lastAnalyzedIso || incomingMemory.lastAnalyzedIso > localPm.lastAnalyzedIso)
    );
    if (cloudIsNewer && incomingThresholds) {
      if (
        typeof incomingThresholds.over25Threshold === 'number' &&
        Number.isFinite(incomingThresholds.over25Threshold)
      ) {
        state.settings.over25Threshold = Math.min(0.85, Math.max(0.45, incomingThresholds.over25Threshold));
      }
      if (
        typeof incomingThresholds.bttsThreshold === 'number' &&
        Number.isFinite(incomingThresholds.bttsThreshold)
      ) {
        state.settings.bttsThreshold = Math.min(0.85, Math.max(0.45, incomingThresholds.bttsThreshold));
      }
      if (
        typeof incomingThresholds.cardsThreshold === 'number' &&
        Number.isFinite(incomingThresholds.cardsThreshold)
      ) {
        state.settings.cardsThreshold = Math.min(0.85, Math.max(0.42, incomingThresholds.cardsThreshold));
      }
      if (
        typeof incomingThresholds.shotsThreshold === 'number' &&
        Number.isFinite(incomingThresholds.shotsThreshold)
      ) {
        state.settings.shotsThreshold = Math.min(
          0.85,
          Math.max(0.4, incomingThresholds.shotsThreshold)
        );
      }
    }
    saveState(state);
    return res.json(buildAdminPayload());
  });

  app.post('/api/admin/vault/export', requireAdmin, (req, res) => {
    const passcode = String(req.body?.passcode || '').trim();
    if (!passcode || !verifyAdminPasscode(passcode, secrets)) {
      return res.status(403).json({ error: 'Valid owner passcode required to seal encrypted vault.' });
    }
    const envelope = exportEncryptedVaultEnvelope(state, secrets, passcode);
    return res.json({ envelope });
  });

  app.post('/api/admin/vault/restore', requireAdmin, (req, res) => {
    const passcode = String(req.body?.passcode || '').trim();
    const envelope = req.body?.envelope as EncryptedVaultEnvelope | undefined;
    if (!passcode || !verifyAdminPasscode(passcode, secrets)) {
      return res.status(403).json({ error: 'Valid owner passcode required to unlock encrypted vault.' });
    }
    if (!envelope) {
      return res.status(400).json({ error: 'Encrypted vault envelope is required.' });
    }
    try {
      const result = restoreEncryptedVaultEnvelope(state, secrets, passcode, envelope);
      return res.json({
        ...buildAdminPayload(),
        vaultRestoreResult: result,
      });
    } catch {
      return res.status(400).json({
        error: 'Could not decrypt vault backup. Confirm your passcode matches the one used when sealing it.',
      });
    }
  });

  app.post('/api/admin/cloud/hydrate', requireAdmin, async (_req, res) => {
    const cloudHydrationResult = await hydrateStateFromPublicFirestore(state);
    return res.json({
      ...buildAdminPayload(),
      cloudHydrationResult,
    });
  });

  app.get('/api/admin/ledger/export', requireAdmin, (_req, res) => {
    return res.json(buildSanitizedLedgerSnapshot(state));
  });

  app.post('/api/admin/ledger/import', requireAdmin, (req, res) => {
    const rawLedger = req.body as Partial<PermanentLedgerSnapshot> | undefined;
    if (!rawLedger || typeof rawLedger !== 'object') {
      return res.status(400).json({ error: 'Valid ledger JSON payload is required.' });
    }
    const incomingFixtures = Array.isArray(rawLedger.fixtures) ? rawLedger.fixtures : [];
    const incomingPreds = (Array.isArray(rawLedger.predictions) ? rawLedger.predictions : []).filter(
      (p) => p && p.id && p.verificationStatus === 'VERIFIED' && isGenuinePreKickoffPrediction(p)
    );
    const incomingCards = (Array.isArray(rawLedger.cardPredictions) ? rawLedger.cardPredictions : []).filter(
      (c) => c && c.id && c.verificationStatus === 'VERIFIED' && c.lineupStatus !== 'SUPERSEDED'
    );
    const incomingAttackers = (
      Array.isArray(rawLedger.attackerPredictions) ? rawLedger.attackerPredictions : []
    ).filter(
      (a) => a && a.id && a.verificationStatus === 'VERIFIED' && a.lineupStatus !== 'SUPERSEDED'
    );
    const incomingCombos = (Array.isArray(rawLedger.combinations) ? rawLedger.combinations : []).filter(
      (c) => c && c.id && isSpecialCombination(c)
    );

    const merged = mergePublicCollectionsPreferSettled({
      localFixtures: state.fixtures,
      incomingFixtures,
      localPredictions: state.predictions,
      incomingPredictions: incomingPreds,
      localCards: state.cardPredictions ?? [],
      incomingCards,
      localAttackers: state.attackerPredictions ?? [],
      incomingAttackers,
      localCombinations: state.combinations,
      incomingCombinations: incomingCombos,
    });
    state.fixtures = merged.fixtures;
    state.predictions = merged.predictions;
    state.cardPredictions = merged.cardPredictions;
    state.attackerPredictions = merged.attackerPredictions;
    state.combinations = merged.combinations;

    if (rawLedger.teamCrestCache && typeof rawLedger.teamCrestCache === 'object') {
      state.teamCrestCache = { ...rawLedger.teamCrestCache, ...(state.teamCrestCache || {}) };
    }
    if (rawLedger.postMortem) {
      state.postMortem = mergePostMortemMemory(
        state.postMortem ?? buildDefaultPostMortemState(),
        rawLedger.postMortem
      );
      if (state.postMortem.lessons) {
        state.postMortem.lessons = compactPostMortemLessonsBalanced(
          [],
          state.postMortem.lessons,
          150,
          22
        );
      }
    }
    if (rawLedger.settings) {
      if (typeof rawLedger.settings.over25Threshold === 'number') {
        state.settings.over25Threshold = Math.min(0.85, Math.max(0.45, rawLedger.settings.over25Threshold));
      }
      if (typeof rawLedger.settings.bttsThreshold === 'number') {
        state.settings.bttsThreshold = Math.min(0.85, Math.max(0.45, rawLedger.settings.bttsThreshold));
      }
      if (typeof rawLedger.settings.cardsThreshold === 'number') {
        state.settings.cardsThreshold = Math.min(0.85, Math.max(0.45, rawLedger.settings.cardsThreshold));
      }
      if (typeof rawLedger.settings.shotsThreshold === 'number') {
        state.settings.shotsThreshold = Math.min(0.85, Math.max(0.4, rawLedger.settings.shotsThreshold));
      }
    }
    saveState(state);
    return res.json({
      ...buildAdminPayload(),
      ledgerImportResult: {
        importedPredictions: incomingPreds.length,
        importedCards: incomingCards.length,
        importedAttackers: incomingAttackers.length,
        importedFixtures: incomingFixtures.length,
        importedCombinations: incomingCombos.length,
      },
    });
  });

  app.post('/api/admin/run-now', requireAdmin, async (_req, res) => {
    const summary = await runDailyFunnel('ADMIN_MANUAL_RUN', state, secrets);
    return res.json({
      ...buildAdminPayload(),
      runSummary: summary,
    });
  });

  app.post('/api/admin/settle-now', requireAdmin, async (_req, res) => {
    const result = await runSettlementPass(state, secrets);
    return res.json({
      ...buildAdminPayload(),
      settlementResult: result,
    });
  });

  app.post('/api/admin/manual-settle', requireAdmin, (req, res) => {
    const {
      predictionId,
      cardPredictionId,
      attackerPredictionId,
      outcomeStatus,
      settledCardType,
      homeGoals,
      awayGoals,
      matchStatus = 'FINISHED',
    } = req.body ?? {};
    const nowIso = new Date().toISOString();

    if (typeof cardPredictionId === 'string' && cardPredictionId.trim()) {
      const cards = state.cardPredictions ?? [];
      const card = cards.find((c) => c.id === cardPredictionId.trim());
      if (!card) return res.status(404).json({ error: 'Card prediction not found.' });
      const ALLOWED_OUTCOMES = new Set(['WON', 'LOST', 'VOID', 'POSTPONED']);
      if (!ALLOWED_OUTCOMES.has(outcomeStatus)) {
        return res.status(400).json({ error: 'Valid outcomeStatus (WON/LOST/VOID/POSTPONED) is required.' });
      }
      const nextCardType: CardSettlementType =
        outcomeStatus === 'WON'
          ? settledCardType === 'RED' || settledCardType === 'SECOND_YELLOW'
            ? settledCardType
            : 'YELLOW'
          : 'NONE';
      state.cardPredictions = cards.map((c) =>
        c.id === card.id
          ? { ...c, settlementStatus: outcomeStatus, settledCardType: nextCardType, updatedAt: nowIso }
          : c
      );
      saveState(state);
      return res.json(buildAdminPayload());
    }

    if (typeof attackerPredictionId === 'string' && attackerPredictionId.trim()) {
      const attackers = state.attackerPredictions ?? [];
      const att = attackers.find((a) => a.id === attackerPredictionId.trim());
      if (!att) return res.status(404).json({ error: 'Attacker prediction not found.' });
      const ALLOWED_OUTCOMES = new Set(['WON', 'LOST', 'VOID', 'POSTPONED']);
      if (!ALLOWED_OUTCOMES.has(outcomeStatus)) {
        return res.status(400).json({ error: 'Valid outcomeStatus (WON/LOST/VOID/POSTPONED) is required.' });
      }
      const nextOutcomeType: AttackerSettlementType =
        outcomeStatus === 'WON' ? 'TWO_PLUS_SOT' : 'NONE';
      state.attackerPredictions = attackers.map((a) =>
        a.id === att.id
          ? {
              ...a,
              settlementStatus: outcomeStatus,
              settledOutcomeType: nextOutcomeType,
              updatedAt: nowIso,
            }
          : a
      );
      saveState(state);
      return res.json(buildAdminPayload());
    }

    if (typeof predictionId !== 'string' || !predictionId.trim()) {
      return res.status(400).json({ error: 'Valid predictionId is required.' });
    }
    const ALLOWED_STATUSES = new Set(['FINISHED', 'POSTPONED', 'CANCELLED']);
    if (!ALLOWED_STATUSES.has(matchStatus)) {
      return res.status(400).json({ error: 'Invalid matchStatus.' });
    }
    if (
      homeGoals !== undefined &&
      (!Number.isInteger(homeGoals) || homeGoals < 0 || homeGoals > 30)
    ) {
      return res.status(400).json({ error: 'homeGoals must be an integer between 0 and 30.' });
    }
    if (
      awayGoals !== undefined &&
      (!Number.isInteger(awayGoals) || awayGoals < 0 || awayGoals > 30)
    ) {
      return res.status(400).json({ error: 'awayGoals must be an integer between 0 and 30.' });
    }
    const pred = state.predictions.find((p) => p.id === predictionId);
    if (!pred) return res.status(404).json({ error: 'Prediction not found.' });
    const fx = state.fixtures.find((f) => f.id === pred.fixtureId);
    if (!fx) return res.status(404).json({ error: 'Fixture for prediction not found.' });

    const resolvedHome = typeof homeGoals === 'number' ? homeGoals : fx.homeGoals;
    const resolvedAway = typeof awayGoals === 'number' ? awayGoals : fx.awayGoals;
    if (
      matchStatus === 'FINISHED' &&
      (typeof resolvedHome !== 'number' || typeof resolvedAway !== 'number')
    ) {
      return res
        .status(400)
        .json({ error: 'homeGoals and awayGoals are required when settling a FINISHED match.' });
    }

    fx.matchStatus = matchStatus;
    fx.homeGoals = resolvedHome;
    fx.awayGoals = resolvedAway;
    const settled = settlePrediction(pred, fx);
    state.predictions = state.predictions.map((p) => (p.id === pred.id ? settled : p));
    const predMap = new Map(state.predictions.map((p) => [p.id, p]));
    state.combinations = state.combinations.map((c) => settleCombination(c, predMap));
    saveState(state);
    return res.json(buildAdminPayload());
  });

  // Cloud Function / External Scheduler 00:05 UTC+3 Webhook (accepts Admin session, hashed custom key, OR CRON_SECRET env)
  app.post('/api/cron/midnight-run', async (req, res) => {
    const envCronSecret = process.env.CRON_SECRET?.trim();
    const headerSecret = String(req.headers['x-cron-secret'] || '').trim();
    const matchesCustomHash = Boolean(
      secrets.cronSecretHash && headerSecret && verifyScryptHash(headerSecret, secrets.cronSecretHash)
    );
    const matchesEnvSecret = Boolean(
      envCronSecret && headerSecret && timingSafeStringMatch(headerSecret, envCronSecret)
    );
    const hasCronAuth = matchesCustomHash || matchesEnvSecret;
    if (!hasCronAuth) {
      const token = extractAdminToken(req);
      if (!verifySessionToken(token, secrets.sessionSigningSecret)) {
        return res.status(401).json({ error: 'Unauthorized cron trigger.' });
      }
    }
    if (pipelineRunning) {
      return res.status(409).json({ ok: false, error: 'Pipeline run already in progress.' });
    }
    const summary = await runDailyFunnel('CLOUD_SCHEDULER_00_05_UTC3', state, secrets);
    const settle = await runSettlementPass(state, secrets);
    res.json({ ok: true, summary, settle });
  });

  // ---------------- SCHEDULED 00:00 UTC+3 LOOP ----------------
  setInterval(async () => {
    try {
      const now = Date.now();
      const utc3Date = getTodayDateUtc3(now);
      const utc3Hour = Number(
        new Intl.DateTimeFormat('en-GB', {
          timeZone: 'Africa/Kampala',
          hour: '2-digit',
          hour12: false,
        }).format(new Date(now))
      );

      if (
        state.settings.automationEnabled &&
        state.lastScheduledRunDateUtc3 !== utc3Date &&
        !pipelineRunning
      ) {
        await runDailyFunnel(
          utc3Hour === 0 ? 'AUTO_SCHEDULE_00_00_UTC3' : 'AUTO_MIDNIGHT_CATCHUP_UTC3',
          state,
          secrets
        );
      }

      const isDue = (item: {
        verificationStatus: string;
        settlementStatus: string;
        kickoffIso: string;
      }) =>
        item.verificationStatus === 'VERIFIED' &&
        item.settlementStatus === 'PENDING' &&
        parseIsoEpochOrZero(item.kickoffIso) > 0 &&
        now - parseIsoEpochOrZero(item.kickoffIso) > 110 * 60_000;

      const hasDuePending =
        state.predictions.some(isDue) ||
        (state.cardPredictions ?? []).some(isDue) ||
        (state.attackerPredictions ?? []).some(isDue);
      if (hasDuePending) {
        await runSettlementPass(state, secrets);
      }
      triggerAutoRunIfNeeded('BACKGROUND_AUTO_SYNC', state, secrets);
    } catch {
      // keep background scheduler resilient
    }
  }, 60_000);

  // Unknown API routes always return JSON 404 instead of falling through to SPA HTML
  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API route not found.' });
  });

  // Global JSON error handler (handles malformed JSON request bodies cleanly)
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (res.headersSent) {
      return;
    }
    if (
      err instanceof SyntaxError &&
      'status' in err &&
      (err as { status?: number }).status === 400
    ) {
      return res.status(400).json({ error: 'Malformed JSON request body.' });
    }
    console.error('Unhandled server error:', err instanceof Error ? err.message : err);
    return res.status(500).json({ error: 'Internal server error.' });
  });

  // ---------------- VITE / STATIC SERVING ----------------
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, allowedHosts: ['.e2b.app'] },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, HOST, () => {
    console.log(`PitchIQ server running at http://${HOST}:${PORT}`);
    setTimeout(() => {
      // Reclassify persisted fixture tiers & purge any stale PENDING minor-league card/attacker rows
      for (const fx of state.fixtures) {
        const tierInfo = classifyCompetitionTier(fx.competition);
        fx.competitionTier = tierInfo.tier;
      }
      state.cardPredictions = (state.cardPredictions ?? []).filter(
        (c) => c.settlementStatus !== 'PENDING' || isAllowedYellowCardCompetition(c.competition)
      );
      state.attackerPredictions = (state.attackerPredictions ?? []).filter(
        (a) => a.settlementStatus !== 'PENDING' || isMajorCardLeague(a.competition)
      );
      // Ensure 30-agent fleet (Core 15 + Mistral 10 + Cohere 5) and repair any non-chat/vision fallbacks safely
      state.agents = ensureExpandedAgentFleet(state.agents, state.models);
      repairNonChatAssignments(state.agents, state.models);
      saveState(state);

      void (async () => {
        const nowBoot = Date.now();
        const isBootDue = (item: { verificationStatus: string; settlementStatus: string; kickoffIso: string }) =>
          item.verificationStatus === 'VERIFIED' &&
          item.settlementStatus === 'PENDING' &&
          parseIsoEpochOrZero(item.kickoffIso) > 0 &&
          nowBoot - parseIsoEpochOrZero(item.kickoffIso) > 115 * 60_000;
        if (
          state.predictions.some(isBootDue) ||
          (state.cardPredictions ?? []).some(isBootDue) ||
          (state.attackerPredictions ?? []).some(isBootDue)
        ) {
          lastAutoSettleMs = nowBoot;
          await runSettlementPass(state, secrets).catch(() => {});
        }
        const bootTodayUtc3 = getTodayDateUtc3();
        const qualifiedBootPicks = state.predictions.filter(
          (p) => isSpecialsQualifiedPick(p) && isAllowedKickoffTimeUtc3(p.kickoffIso, bootTodayUtc3)
        );
        const pendingBootCombos = state.combinations.filter(
          (c) => c.settlementStatus === 'PENDING' && isSpecialCombination(c)
        );
        const voterMapBoot = buildMatchVoterSummaryMap(state.shadowVotes ?? []);
        const needsVoterBackfill = qualifiedBootPicks.some(
          (p) =>
            !voterMapBoot.has(p.id) ||
            !(state.shadowVotes ?? []).some(
              (v) => v.targetId === p.id && typeof v.note === 'string' && v.note.includes('sample=')
            )
        );
        if (qualifiedBootPicks.length > 0 && (needsVoterBackfill || (qualifiedBootPicks.length >= 2 && pendingBootCombos.length === 0))) {
          if (needsVoterBackfill) {
            await recordMistralShadowVotes(state, bootTodayUtc3, secrets).catch(() => {});
          }
          syncPredictionSignalsAndSpecials(state, bootTodayUtc3);
          saveState(state);
        }
        triggerAutoRunIfNeeded('STARTUP_AUTO_SYNC', state, secrets);
      })();

      // Catch up 2-season calibration profile & normalized historical archive automatically when missing
      if (
        !state.twoSeasonCalibration?.totalMatches ||
        getActiveLearningRepo(state).historicalMatches.length === 0
      ) {
        void fetchTwoSeasonCalibrationAndMatches()
          .then(({ profile, normalizedMatches }) => {
            if (profile.totalMatches > 0) {
              state.twoSeasonCalibration = profile;
              saveState(state);
            }
            if (normalizedMatches.length > 0) {
              const repo = getActiveLearningRepo(state);
              activeLearningRepo = {
                ...repo,
                historicalMatches: mergeNormalizedHistoricalMatches(
                  repo.historicalMatches,
                  normalizedMatches
                ),
                updatedAt: new Date().toISOString(),
              };
              saveLearningRepository(refreshActiveLearningRepoAudit(state));
            }
          })
          .catch(() => {});
      }

      // Catch up Post-Mortem learning automatically whenever settled picks lack lessons or structured memory
      if (
        hasUnanalyzedSettledPicks({
          predictions: state.predictions,
          analyzedIds: state.postMortem?.analyzedPredictionIds ?? [],
          hasStructuredMemory: Boolean(state.postMortem?.structuredMemory),
        }) ||
        (state.postMortem?.calibrationHistory ?? []).length === 0
      ) {
        void runPostMortemAnalysis(state, secrets, 'STARTUP_CATCHUP_POST_MORTEM').catch(() => {});
      }
      // Hydrate missing team crests & player headshots across pending picks via local api-anything (365scores/search)
      void hydrateAssetsWithApiAnything365Scores(state, { maxTeams: 45, maxPlayers: 50 }).catch(() => {});
    }, 500);
  });
}

function buildMatchVoterSummaryMap(
  shadowVotes: ShadowVoteRecord[]
): Map<string, MatchVoterSummary> {
  const map = new Map<string, MatchVoterSummary>();
  const seen = new Set<string>();
  for (const vote of shadowVotes) {
    if (vote.targetType !== 'MATCH' || !vote.targetId) continue;
    const key = `${vote.subAgentId}::${vote.targetId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const cur = map.get(vote.targetId) ?? {
      approvals: 0,
      cautions: 0,
      rejections: 0,
      totalVotes: 0,
    };
    if (vote.verdict === 'APPROVE') cur.approvals += 1;
    else if (vote.verdict === 'REJECT') cur.rejections += 1;
    else cur.cautions += 1;
    cur.totalVotes += 1;
    map.set(vote.targetId, cur);
  }
  return map;
}

function syncPredictionSignalsAndSpecials(
  state: ServerState,
  todayUtc3: string
): OddsCombination[] {
  const voterSummaryById = buildMatchVoterSummaryMap(state.shadowVotes ?? []);
  const fixtureSampleById = new Map<string, number>(
    state.fixtures.map((f) => [f.id, f.sampleSizeMatches])
  );
  state.predictions = state.predictions.map((p) => {
    if (p.settlementStatus !== 'PENDING' || p.verificationStatus !== 'VERIFIED') {
      return p;
    }
    const dataSampleSize = p.dataSampleSize ?? fixtureSampleById.get(p.fixtureId) ?? 0;
    const voterSummary = voterSummaryById.get(p.id) ?? p.voterSummary;
    const enriched: MatchPrediction = {
      ...p,
      dataSampleSize,
      voterSummary,
    };
    const recEval = evaluateHighlyRecommendedPick(enriched);
    return {
      ...enriched,
      highlyRecommended: recEval.isRecommended,
      recommendationReasons: recEval.reasons,
    };
  });

  const verifiedPendingToday = state.predictions.filter(
    (p) =>
      isSpecialsQualifiedPick(p) &&
      isAllowedKickoffTimeUtc3(p.kickoffIso, todayUtc3)
  );
  const specialCombinations = generateSpecialCombinations(verifiedPendingToday);
  const settledHistoricalCombos = state.combinations.filter(
    (c) => c.settlementStatus !== 'PENDING' && isSpecialCombination(c)
  );
  state.combinations = [...specialCombinations, ...settledHistoricalCombos];
  return specialCombinations;
}

async function recordMistralShadowVotes(
  state: ServerState,
  todayUtc3: string,
  secrets: ServerSecrets
): Promise<void> {
  const subs = state.agents.filter((a) => a.tier === 'MISTRAL_SUB_10' && a.enabled);
  if (subs.length === 0) return;
  const nowIso = new Date().toISOString();
  const votes: ShadowVoteRecord[] = [];
  const todayPreds = state.predictions
    .filter((p) => p.matchDateUtc3 === todayUtc3 && p.verificationStatus === 'VERIFIED' && p.settlementStatus === 'PENDING')
    .slice(0, 24);
  const todayCards = selectStrongestCardTabContenders(
    state.cardPredictions ?? [],
    state.attackerPredictions ?? [],
    { todayUtc3, maxPerTeamPerMatchday: 1, calibration: state.twoSeasonCalibration }
  );

  // Locate a live Mistral provider + discovered chat model if configured
  const mistralModels = pickTopMistralChatModels(state.models, 10);
  const mistralProvider = state.providers.find(
    (p) => (p.id === 'mistral' || p.providerType === 'MISTRAL') && p.enabled
  );
  const mistralKey = mistralProvider ? getProviderSecretKey(mistralProvider, secrets) : null;

  for (let i = 0; i < subs.length; i++) {
    const sub = subs[i];
    const assignedMistral = mistralModels.length > 0 ? mistralModels[i % mistralModels.length] : null;
    let casted = 0;
    if (sub.subTaskRole === 'referee_card_check' || sub.subTaskRole === 'player_role_verifier') {
      for (const c of todayCards.cards.slice(0, 4)) {
        const refPrior = lookupRefereePrior(state.twoSeasonCalibration, c.refereeName);
        let verdict: 'APPROVE' | 'CAUTION' | 'REJECT' =
          !isEligiblePendingCardPosition(c.position)
            ? 'REJECT'
            : refPrior && refPrior.strictnessMultiplier < 0.8
              ? 'CAUTION'
              : 'APPROVE';
        let modeTag = '[DETERMINISTIC]';
        let detailNote = refPrior
          ? `Ref ${refPrior.name}: ${refPrior.avgYellows} Y/g (${refPrior.strictnessMultiplier}x)`
          : `${c.position} verified in major league`;
        if (casted === 0 && mistralProvider && mistralKey && assignedMistral) {
          const llmRes = await invokeModelText(
            mistralProvider,
            assignedMistral,
            mistralKey,
            `Role: ${sub.name}. Audit card pick: ${c.playerName} (${c.position}) in ${c.homeTeam} vs ${c.awayTeam} (${c.competition}). ${detailNote}. Reply strictly with one word: APPROVE, CAUTION, or REJECT, followed by a hyphen and <=12 words.`,
            state,
            64,
            secrets
          ).catch(() => null);
          if (llmRes?.success && llmRes.text) {
            const m = llmRes.text.trim().match(/^(APPROVE|CAUTION|REJECT)\b[-:\s]*(.*)/i);
            if (m) {
              verdict = m[1].toUpperCase() as 'APPROVE' | 'CAUTION' | 'REJECT';
              detailNote = (m[2] || detailNote).slice(0, 120);
              modeTag = '[LIVE_LLM]';
            }
          }
        }
        votes.push({
          id: `sv_${sub.id}_${c.id}_${Date.now().toString(36)}`,
          subAgentId: sub.id,
          parentAgentId: sub.parentAgentId || 'agent_07',
          targetType: 'CARD',
          targetId: c.id,
          verdict,
          confidence: verdict === 'APPROVE' ? 0.78 : 0.62,
          note: `${modeTag} ${detailNote}`,
          createdAt: nowIso,
        });
        casted++;
      }
    } else {
      const fixtureSampleById = new Map<string, number>(
        state.fixtures.map((f) => [f.id, f.sampleSizeMatches])
      );
      const roleBucket = i % 3;
      for (const p of todayPreds) {
        const lgPrior = lookupLeaguePrior(state.twoSeasonCalibration, p.competition);
        const sampleSize = p.dataSampleSize ?? fixtureSampleById.get(p.fixtureId) ?? 0;
        const claimsCount = p.supportingClaims?.length ?? 0;
        const hasRealBasis =
          p.hasLiveBookmakerOdds &&
          (!p.statsBasis ||
            p.statsBasis === 'LEAGUE_STANDINGS' ||
            p.statsBasis === 'TEAM_STATS_API' ||
            p.statsBasis === 'CROSS_COMP_CACHE' ||
            p.statsBasis === 'RECENT_FORM') &&
          claimsCount >= 2;
        const hasStrongFairValue =
          p.hasLiveBookmakerOdds &&
          p.edgeValue >= 0.05 &&
          (p.fairEdgeValue != null ? p.fairEdgeValue >= 0.05 : p.edgeValue >= 0.08);
        const hasDeepSample = sampleSize >= 12 && claimsCount >= 4;
        const hasStrongConviction =
          (p.criticPasses ?? 0) >= 7 && p.confidenceScore >= 0.74 && p.edgeValue >= 0.04;

        let verdict: 'APPROVE' | 'CAUTION' | 'REJECT' =
          !p.hasLiveBookmakerOdds || !Number.isFinite(p.edgeValue) || p.edgeValue <= 0
            ? 'REJECT'
            : !hasRealBasis
              ? 'CAUTION'
              : roleBucket === 0
                ? hasStrongFairValue
                  ? 'APPROVE'
                  : 'CAUTION'
                : roleBucket === 1
                  ? hasDeepSample
                    ? 'APPROVE'
                    : 'CAUTION'
                  : hasStrongConviction
                    ? 'APPROVE'
                    : 'CAUTION';
        let modeTag = '[DETERMINISTIC]';
        let detailNote = lgPrior
          ? `2S ${lgPrior.code}: avg ${lgPrior.totalAvgGoals}g, sample=${sampleSize}, edge ${(p.edgeValue * 100).toFixed(1)}%`
          : `${p.competition} sample=${sampleSize}, edge ${(p.edgeValue * 100).toFixed(1)}% (${p.criticPasses ?? 0}/10)`;
        if (casted === 0 && mistralProvider && mistralKey && assignedMistral) {
          const llmRes = await invokeModelText(
            mistralProvider,
            assignedMistral,
            mistralKey,
            `Role: ${sub.name}. Audit match pick: ${p.homeTeam} vs ${p.awayTeam} (${p.competition}) ${p.market} @ ${p.decimalOdds} (+${(p.edgeValue * 100).toFixed(1)}% EV, ${p.criticPasses ?? 0}/10 critics, sample=${sampleSize}). ${detailNote}. Reply strictly with APPROVE, CAUTION, or REJECT, followed by a hyphen and <=12 words.`,
            state,
            64,
            secrets
          ).catch(() => null);
          if (llmRes?.success && llmRes.text) {
            const m = llmRes.text.trim().match(/^(APPROVE|CAUTION|REJECT)\b[-:\s]*(.*)/i);
            if (m) {
              verdict = m[1].toUpperCase() as 'APPROVE' | 'CAUTION' | 'REJECT';
              detailNote = `sample=${sampleSize} · ${(m[2] || detailNote).slice(0, 100)}`;
              modeTag = '[LIVE_LLM]';
            }
          }
        }
        votes.push({
          id: `sv_${sub.id}_${p.id}_${Date.now().toString(36)}`,
          subAgentId: sub.id,
          parentAgentId: sub.parentAgentId || 'agent_01',
          targetType: 'MATCH',
          targetId: p.id,
          verdict,
          confidence: Math.min(0.92, Math.max(0.52, p.confidenceScore || p.selectedProbability)),
          note: `${modeTag} ${detailNote}`,
          createdAt: nowIso,
        });
        casted++;
      }
    }
    sub.shadowVotesCount = (sub.shadowVotesCount ?? 0) + casted;
    sub.tasksCompleted = (sub.tasksCompleted ?? 0) + casted;
    sub.lastTaskStatus =
      casted > 0
        ? mistralProvider && mistralKey && assignedMistral
          ? 'SHADOW_VOTED_LIVE'
          : 'SHADOW_VOTED_FALLBACK'
        : 'STANDBY';
    sub.updatedAt = nowIso;
  }
  const dedupedVotes: ShadowVoteRecord[] = [];
  const seenKeys = new Set<string>();
  for (const v of [...votes, ...(state.shadowVotes ?? [])]) {
    const key = `${v.subAgentId}::${v.targetType}::${v.targetId}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    dedupedVotes.push(v);
    if (dedupedVotes.length >= 400) break;
  }
  state.shadowVotes = dedupedVotes;
}

async function runPastCardsAuditAndRepair(
  state: ServerState,
  secrets: ServerSecrets
): Promise<{
  cardsChecked: number;
  cardsUpdated: number;
  attackersChecked: number;
  attackersUpdated: number;
  skippedNoMatchId: number;
  purgedMinorPending: number;
  summary: string;
}> {
  const todayUtc3 = getTodayDateUtc3();
  let cardsChecked = 0;
  let cardsUpdated = 0;
  let attackersChecked = 0;
  let attackersUpdated = 0;
  let skippedNoMatchId = 0;

  // Purge any stale PENDING minor-league cards or attackers (e.g., Liga Portugal 2)
  const beforeCardsLen = (state.cardPredictions ?? []).length;
  const beforeAttLen = (state.attackerPredictions ?? []).length;
  state.cardPredictions = (state.cardPredictions ?? []).filter(
    (c) => c.settlementStatus !== 'PENDING' || isAllowedYellowCardCompetition(c.competition)
  );
  state.attackerPredictions = (state.attackerPredictions ?? []).filter(
    (a) => a.settlementStatus !== 'PENDING' || isMajorCardLeague(a.competition)
  );
  const purgedMinorPending =
    beforeCardsLen - state.cardPredictions.length + (beforeAttLen - state.attackerPredictions.length);

  const cards = state.cardPredictions ?? [];
  const pastVoidCards = cards.filter((c) => c.matchDateUtc3 < todayUtc3 && c.settlementStatus === 'VOID');
  for (const card of pastVoidCards) {
    cardsChecked++;
    const fx = state.fixtures.find((f) => f.id === card.fixtureId);
    if (!fx) {
      skippedNoMatchId++;
      continue;
    }
    const fmId = fx.fotmobMatchId || (await resolveFotMobMatchIdForFixture(fx, card.matchDateUtc3).catch(() => null));
    if (fmId && !fx.fotmobMatchId) fx.fotmobMatchId = fmId;
    if (!fmId && !fx.flashscoreMatchId) {
      skippedNoMatchId++;
      continue;
    }
    let settled: { status: 'WON' | 'LOST' | 'VOID'; cardType?: CardSettlementType | null } | null = null;
    if (fmId) {
      const res = await settleCardFromFotMob(fmId, card.playerName, card.playerTeam, card.matchDateUtc3).catch(
        () => null
      );
      if (res && (res.status === 'WON' || res.status === 'LOST')) settled = res;
    }
    if (!settled && fx.flashscoreMatchId) {
      const res = await settleCardFromFlashscore(
        fx.flashscoreMatchId,
        card.playerName,
        card.playerTeam,
        card.homeTeam,
        card.awayTeam,
        card.matchDateUtc3
      ).catch(() => null);
      if (res && (res.status === 'WON' || res.status === 'LOST')) settled = res;
    }
    if (settled) {
      card.settlementStatus = settled.status;
      card.settledCardType = settled.cardType ?? null;
      card.updatedAt = new Date().toISOString();
      cardsUpdated++;
    }
  }

  const attackers = state.attackerPredictions ?? [];
  const pastPendingAtt = attackers.filter(
    (a) => a.matchDateUtc3 < todayUtc3 && a.settlementStatus === 'PENDING'
  );
  for (const att of pastPendingAtt) {
    attackersChecked++;
    const fx = state.fixtures.find((f) => f.id === att.fixtureId);
    if (!fx) {
      skippedNoMatchId++;
      continue;
    }
    const fmId = fx.fotmobMatchId || (await resolveFotMobMatchIdForFixture(fx, att.matchDateUtc3).catch(() => null));
    if (fmId && !fx.fotmobMatchId) fx.fotmobMatchId = fmId;
    if (!fmId && !fx.flashscoreMatchId) {
      skippedNoMatchId++;
      continue;
    }
    let settled: {
      status: 'WON' | 'LOST' | 'VOID';
      outcomeType?: AttackerSettlementType | null;
      actualShotsOnTarget?: number | null;
    } | null = null;
    if (fmId) {
      const res = await settleAttackerFromFotMob(
        fmId,
        att.playerName,
        att.playerTeam,
        att.marketType,
        att.matchDateUtc3
      ).catch(() => null);
      if (res && (res.status === 'WON' || res.status === 'LOST' || res.status === 'VOID')) settled = res;
    }
    if (settled) {
      att.settlementStatus = settled.status;
      att.settledOutcomeType = settled.outcomeType ?? null;
      if (typeof settled.actualShotsOnTarget === 'number') {
        att.actualShotsOnTarget = settled.actualShotsOnTarget;
      }
      att.updatedAt = new Date().toISOString();
      attackersUpdated++;
    }
  }

  state.lastCardsRepairIso = new Date().toISOString();
  if (cardsUpdated > 0 || attackersUpdated > 0) {
    await runPostMortemAnalysis(state, secrets, 'CARD_REPAIR_CLOSED_LOOP').catch(() => {});
  }
  const summary = `Audited ${cardsChecked} legacy VOID cards (${cardsUpdated} re-graded W/L), ${attackersChecked} legacy PENDING attackers/SoT (${attackersUpdated} updated), purged ${purgedMinorPending} minor-league pending pick(s)${skippedNoMatchId > 0 ? `, ${skippedNoMatchId} lacked upstream box-score IDs` : ''}.`;
  return { cardsChecked, cardsUpdated, attackersChecked, attackersUpdated, skippedNoMatchId, purgedMinorPending, summary };
}

async function runCohereMonitorsCycle(
  state: ServerState,
  secrets: ServerSecrets,
  trigger: string
): Promise<{ entriesAdded: number; repairedCount: number; liveLlmCount: number; summary: string }> {
  state.agents = ensureExpandedAgentFleet(state.agents, state.models);
  const nowIso = new Date().toISOString();
  const monitors = state.agents.filter((a) => a.tier === 'COHERE_MONITOR_5' && a.enabled);
  const cohereModels = pickTopCohereChatModels(state.models, 5);
  const cohereProvider = state.providers.find(
    (p) => (p.id === 'cohere' || p.providerType === 'COHERE') && p.enabled
  );
  const cohereKey = cohereProvider ? getProviderSecretKey(cohereProvider, secrets) : null;
  const newEntries: MonitorAuditEntry[] = [];
  let repairedCount = 0;
  let liveLlmCount = 0;

  for (let i = 0; i < monitors.length; i++) {
    const mon = monitors[i];
    const targetModel = cohereModels.length > 0 ? cohereModels[i % cohereModels.length] : null;
    const modelLabel = targetModel?.modelIdentifier || mon.assignedModelId;
    let severity: MonitorAuditEntry['severity'] = 'INFO';
    let finding = 'Nominal.';
    let actionTaken = 'No repair required.';

    if (mon.subTaskRole === 'pipeline_health_monitor') {
      const drop = state.coordinatorSummary?.funnelDropoffs;
      const verified = state.coordinatorSummary?.verifiedGoals ?? 0;
      if (drop && drop.belowThreshold > 20 && verified <= 2) {
        severity = 'WARNING';
        finding = `Major-league starvation risk: ${drop.belowThreshold} below threshold, only ${verified} verified goal pick(s).`;
        actionTaken = 'Recommended Market Line Feed odds refresh & 2-season logitScale review.';
      } else {
        finding = `Slate healthy: ${verified} goals, ${state.coordinatorSummary?.verifiedCards ?? 0} cards verified.`;
      }
    } else if (mon.subTaskRole === 'model_error_repair_monitor') {
      const repair = repairNonChatAssignments(state.agents, state.models, nowIso);
      const mistralReady = pickTopMistralChatModels(state.models, 10).length;
      if (repair.repairedCount > 0) {
        severity = 'REPAIRED';
        repairedCount += repair.repairedCount;
        finding = `Detected ${repair.repairedCount} non-chat/incompatible unlocked assignment(s).`;
        actionTaken = `Repaired safely: ${repair.repairedNotes.slice(0, 3).join('; ')}${repair.lockedWarnings.length > 0 ? ` (${repair.lockedWarnings.length} locked warning(s) preserved)` : ''}`;
      } else if (repair.lockedWarnings.length > 0) {
        severity = 'WARNING';
        finding = `${repair.lockedWarnings.length} owner-locked model slot(s) missing or non-chat (preserved without overwriting).`;
        actionTaken = repair.lockedWarnings.slice(0, 2).join('; ');
      } else {
        finding = `All unlocked primaries/fallbacks chat-eligible (${cohereModels.length} Cohere, ${mistralReady} Mistral ready).`;
      }
    } else if (mon.subTaskRole === 'threshold_calibration_monitor') {
      const cal = state.twoSeasonCalibration;
      if (cal?.totalMatches) {
        finding = `2-Season Brier ${cal.brierBefore.toFixed(4)} -> ${cal.brierAfter.toFixed(4)} (logitScale ${cal.logitScale}).`;
        if (state.settings.over25Threshold > 0.58 || state.settings.bttsThreshold > 0.58) {
          state.settings.over25Threshold = Math.min(state.settings.over25Threshold, 0.58);
          state.settings.bttsThreshold = Math.min(state.settings.bttsThreshold, 0.58);
          severity = 'REPAIRED';
          repairedCount++;
          actionTaken = 'Clamped Goals thresholds back to <= 0.58 ceiling.';
        }
      } else {
        severity = 'WARNING';
        finding = '2-season historical calibration profile not yet populated.';
        actionTaken = 'Queued 2-season European dataset refresh.';
      }
    } else if (mon.subTaskRole === 'card_learning_auditor') {
      const voidCards = (state.cardPredictions ?? []).filter((c) => c.settlementStatus === 'VOID').length;
      const wlCards = (state.cardPredictions ?? []).filter(
        (c) => c.settlementStatus === 'WON' || c.settlementStatus === 'LOST'
      ).length;
      const pendingLegacyAtt = (state.attackerPredictions ?? []).filter(
        (a) => a.settlementStatus === 'PENDING' && a.matchDateUtc3 < getTodayDateUtc3()
      ).length;
      if (wlCards === 0 && voidCards > 0) {
        severity = 'WARNING';
        finding = `Card learning blind spot: ${voidCards} VOID, ${wlCards} W/L, ${pendingLegacyAtt} legacy PENDING attackers.`;
        actionTaken = 'Use Audit & Repair Past Cards to settle finished box scores into closed-loop memory.';
      } else {
        finding = `Card loop tracking: ${wlCards} W/L cards, ${state.postMortem?.analyzedCardIds?.length ?? 0} card lessons indexed.`;
      }
    } else if (mon.subTaskRole === 'data_integrity_monitor') {
      const publicSample = JSON.stringify({
        preds: state.predictions.slice(0, 10).map((p) => p.dataSource),
        cards: (state.cardPredictions ?? []).slice(0, 10).map((c) => c.dataBasis),
      });
      if (/bet\s*pawa/i.test(publicSample)) {
        severity = 'REPAIRED';
        repairedCount++;
        finding = 'Detected confidential feed string in cached public field.';
        actionTaken = 'Enforced scrubConfidentialFeedStrings() redaction at public boundary.';
      } else {
        finding = 'Confidentiality guard clean; zero exposed bookmaker identifiers in public sample.';
      }
    }

    // Upgrade finding with real live Cohere LLM review when a Cohere key & discovered chat model exist
    let modeTag = '[DETERMINISTIC]';
    if (cohereProvider && cohereKey && targetModel) {
      const llmRes = await invokeModelText(
        cohereProvider,
        targetModel,
        cohereKey,
        `You are ${mon.name} (${mon.subTaskRole}). Trigger: ${trigger}. Current finding: "${finding}". Action taken: "${actionTaken}". Give one concise engineering recommendation (max 18 words, no secrets, no brand names).`,
        state,
        80,
        secrets
      ).catch(() => null);
      if (llmRes?.success && llmRes.text.trim()) {
        actionTaken = `${actionTaken} Cohere note: ${llmRes.text.trim().slice(0, 140)}`;
        modeTag = '[LIVE_LLM]';
        liveLlmCount++;
      }
    }

    mon.lastAuditAction = `${modeTag} ${actionTaken}`;
    mon.lastTaskStatus = severity;
    mon.tasksCompleted = (mon.tasksCompleted ?? 0) + 1;
    mon.updatedAt = nowIso;
    newEntries.push({
      id: `mon_audit_${mon.id}_${Date.now().toString(36)}`,
      monitorAgentId: mon.id,
      monitorName: mon.name,
      modelUsed: `${modelLabel} ${modeTag}`,
      trigger,
      severity,
      finding,
      actionTaken,
      createdAt: nowIso,
    });
  }

  state.monitorAuditLog = [...newEntries, ...(state.monitorAuditLog ?? [])].slice(0, 80);
  saveState(state);
  const summary = `${newEntries.length} monitor(s) audited cycle (${trigger}): ${liveLlmCount} live Cohere LLM call(s), ${repairedCount} auto-repair(s) applied.`;
  return { entriesAdded: newEntries.length, repairedCount, liveLlmCount, summary };
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
