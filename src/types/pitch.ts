export type PitchTheme = 'frost-sky' | 'midnight' | 'obsidian-gold';
export type PitchAccent = 'blue' | 'violet' | 'rose' | 'amber' | 'teal';

export type MarketType = 'OVER_2_5' | 'BTTS_YES';
export type VerificationStatus = 'PENDING_REVIEW' | 'VERIFIED' | 'REJECTED';
export type SettlementStatus = 'PENDING' | 'WON' | 'LOST' | 'VOID' | 'POSTPONED' | 'UNVERIFIED';
export type RiskRating = 'LOW' | 'MEDIUM' | 'HIGH' | 'ELEVATED';
export type ProviderStatus = 'CONNECTED' | 'MISSING_KEY' | 'ERROR' | 'UNTESTED';

export type ProviderType =
  | 'GEMINI'
  | 'OPENROUTER'
  | 'GROQ'
  | 'OPENAI'
  | 'ANTHROPIC'
  | 'OLLAMA'
  | 'CUSTOM_OPENAI'
  | 'NVIDIA'
  | 'FOOTBALL_DATA'
  | 'API_FOOTBALL'
  | 'THE_ODDS_API'
  | 'TAVILY';

export interface SourcedClaim {
  claim: string;
  source: string;
}

export interface ProviderConfig {
  id: string;
  providerType: ProviderType;
  name: string;
  endpoint: string;
  enabled: boolean;
  priority: number;
  hasKey: boolean;
  hasAdminOverride?: boolean;
  hasEnvSecret?: boolean;
  vaultBearerRef?: string;
  maskedKeyHint: string;
  status: ProviderStatus;
  lastLatencyMs: number;
  failureCount: number;
  lastError?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AiModelRecord {
  id: string;
  providerId: string;
  providerName: string;
  modelIdentifier: string;
  displayName: string;
  freeAvailable: boolean;
  selectedForPool: boolean;
  contextCapacity: number;
  supportsReasoning: boolean;
  supportsStructuredOutput: boolean;
  supportsTools: boolean;
  available: boolean;
  latencyMs: number;
  lastTestedStatus: string;
  createdAt: string;
  updatedAt: string;
}

export interface AiAgentConfig {
  id: string;
  agentCode: string;
  name: string;
  roleGroup: 'COORDINATOR' | 'RESEARCHER' | 'SPECIALIST' | 'CRITIC' | 'JUDGE';
  roleDescription: string;
  enabled: boolean;
  assignedModelId: string;
  fallbackModelId: string;
  lastTaskStatus: string;
  tasksCompleted: number;
  createdAt: string;
  updatedAt: string;
}

export interface FootballFixture {
  id: string;
  source: string;
  externalMatchId: string;
  competition: string;
  homeTeam: string;
  awayTeam: string;
  kickoffIso: string;
  kickoffEpochMs: number;
  retrievedAtIso: string;
  freshnessMinutes: number;
  matchStatus: 'SCHEDULED' | 'LIVE' | 'FINISHED' | 'POSTPONED' | 'CANCELLED' | 'RESCHEDULED';
  homeGoals?: number | null;
  awayGoals?: number | null;
  homeAvgGoalsScored: number;
  homeAvgGoalsConceded: number;
  awayAvgGoalsScored: number;
  awayAvgGoalsConceded: number;
  leagueAvgGoals: number;
  homeXg?: number | null;
  awayXg?: number | null;
  homeForm?: string;
  awayForm?: string;
  h2hSummary?: string;
  over25Odds?: number | null;
  bttsYesOdds?: number | null;
  oddsSource?: string | null;
  oddsAgeMinutes: number;
  sampleSizeMatches: number;
  homeCrestUrl?: string | null;
  awayCrestUrl?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MatchPrediction {
  id: string;
  fixtureId: string;
  homeTeam: string;
  awayTeam: string;
  competition: string;
  kickoffIso: string;
  matchDateUtc3: string;
  market: MarketType;
  over25Probability: number;
  bttsProbability: number;
  selectedProbability: number;
  expectedHomeGoals: number;
  expectedAwayGoals: number;
  expectedTotalGoals: number;
  decimalOdds: number;
  hasLiveBookmakerOdds?: boolean;
  edgeValue: number;
  confidenceScore: number;
  modelVersion: string;
  dataSource: string;
  shortReason: string;
  h2hSummary: string;
  homeForm: string;
  awayForm: string;
  agentVerdictSummary: string;
  supportingEvidence: string;
  contradictoryEvidence: string;
  supportingClaims?: SourcedClaim[];
  contradictingClaims?: SourcedClaim[];
  criticPasses?: number;
  criticCount?: number;
  verificationStatus: VerificationStatus;
  rejectionReason?: string | null;
  settlementStatus: SettlementStatus;
  actualHomeGoals?: number | null;
  actualAwayGoals?: number | null;
  homeCrestUrl?: string | null;
  awayCrestUrl?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CombinationSelection {
  predictionId: string;
  fixtureId: string;
  matchLabel: string;
  competition: string;
  kickoffIso: string;
  market: MarketType;
  decimalOdds: number;
  probability: number;
}

export interface OddsCombination {
  id: string;
  targetGroup: '3' | '5' | '10' | '20' | string;
  rangeGroup: string;
  combinedOdds: number;
  jointProbability: number;
  riskRating: RiskRating;
  verificationStatus: 'VERIFIED' | 'PENDING' | 'REJECTED';
  settlementStatus: SettlementStatus;
  selectionCount: number;
  selections: CombinationSelection[];
  bookmakerSource: string;
  oddsTimestampIso: string;
  createdAt: string;
  updatedAt: string;
}

export interface QuotaMetric {
  id: string;
  label: string;
  windowLabel: string;
  used: number;
  limit: number;
  note: string;
  updatedAt: string;
}

export interface AgentTaskRecord {
  id: string;
  pipelineRunId: string;
  agentId: string;
  stage: string;
  inputRefs: string;
  outputSummary: string;
  confidence: number;
  evidenceRefs: string;
  executionStatus: 'COMPLETED' | 'REJECTED' | 'FAILED' | 'FALLBACK';
  createdAt: string;
}

export interface PipelineSettings {
  over25Threshold: number;
  bttsThreshold: number;
  scheduleTimeUtc3: string;
  automationEnabled: boolean;
  activeModelVersion: string;
  lastRunIso: string | null;
  lastSettlementIso: string | null;
  nextScheduledRunIso: string;
  coverageNote: string;
}

export interface PerformanceSummary {
  totalPredictions: number;
  settledCount: number;
  wonCount: number;
  lostCount: number;
  voidCount: number;
  pendingCount: number;
  hitRatePercent: number;
  over25HitRate: number;
  bttsHitRate: number;
  accuracy: number;
  precision: number;
  recall: number;
  brierScore: number;
  logLoss: number;
  calibrationError: number;
  roiPercent: number;
  netProfitUnits: number;
  maxDrawdownPercent: number;
  settledCombinations: number;
  wonCombinations: number;
}

export interface PublicDashboardPayload {
  fixtures: FootballFixture[];
  predictions: MatchPrediction[];
  combinations: OddsCombination[];
  performance: PerformanceSummary;
  metadata: {
    lastRunIso: string | null;
    nextScheduledRunIso: string;
    scheduleTimeUtc3: string;
    coverageNote: string;
    supportedLeagues: string[];
    activeModelVersion: string;
    pipelineUpdating?: boolean;
    feedNotice?: string | null;
  };
}

export interface AdminDashboardPayload {
  settings: PipelineSettings;
  providers: ProviderConfig[];
  models: AiModelRecord[];
  agents: AiAgentConfig[];
  quotas: QuotaMetric[];
  agentTasks: AgentTaskRecord[];
  fixturesCount: number;
  predictionsCount: number;
  combinationsCount: number;
  adminSecretPath: string;
  hasCustomPasscode?: boolean;
  passcodeUpdatedAt?: string | null;
}
