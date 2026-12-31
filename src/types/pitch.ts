export type PitchTheme = 'frost-sky' | 'midnight' | 'panther-black';
export type PitchAccent = 'blue' | 'violet' | 'rose' | 'amber' | 'teal';

export type MarketType = 'OVER_2_5' | 'BTTS_YES' | 'HOME_WIN' | 'DRAW' | 'AWAY_WIN';
export type VerificationStatus = 'PENDING_REVIEW' | 'VERIFIED' | 'REJECTED';
export type SettlementStatus = 'PENDING' | 'WON' | 'LOST' | 'VOID' | 'POSTPONED' | 'UNVERIFIED';
export type CardSettlementType = 'YELLOW' | 'SECOND_YELLOW' | 'RED' | 'NONE';
export type AttackerSettlementType = 'TWO_PLUS_SOT' | 'NONE';
export type AttackerMarketType = 'SHOTS_ON_TARGET_2_PLUS';
export type PlayerLineupStatus = 'CONFIRMED' | 'PROJECTED' | 'SUPERSEDED';
export type RiskRating = 'LOW' | 'MEDIUM' | 'HIGH' | 'ELEVATED';
export type ProviderStatus = 'CONNECTED' | 'MISSING_KEY' | 'ERROR' | 'UNTESTED';

export type ProviderType =
  | 'GEMINI'
  | 'OPENROUTER'
  | 'GROQ'
  | 'OPENAI'
  | 'ANTHROPIC'
  | 'COHERE'
  | 'MISTRAL'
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

export interface ProviderOptions {
  streaming?: boolean;
  sendConversationIdHeader?: boolean;
  conversationIdHeaderName?: string;
  customHeaders?: Record<string, string>;
  temperature?: number;
  maxTokens?: number;
  enableThinking?: boolean | null;
  manualModels?: string[];
  includePaidModels?: boolean;
  authMode?: 'bearer' | 'x-api-key' | 'custom-header';
  authHeaderName?: string;
  protocol?: 'openai-compat' | 'anthropic-native';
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
  keySource?: 'vault' | 'env' | 'none';
  vaultBearerRef?: string;
  maskedKeyHint: string;
  status: ProviderStatus;
  lastLatencyMs: number;
  failureCount: number;
  lastError?: string | null;
  providerOptions?: ProviderOptions;
  userLockedModels?: boolean;
  lockUpdatedAt?: string | null;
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

export type AgentTier = 'CORE_15' | 'MISTRAL_SUB_10' | 'COHERE_MONITOR_5';

export interface AiAgentConfig {
  id: string;
  agentCode: string;
  name: string;
  roleGroup: 'COORDINATOR' | 'RESEARCHER' | 'SPECIALIST' | 'CRITIC' | 'JUDGE' | 'POST_MORTEM' | 'SUB_AGENT' | 'MONITOR';
  roleDescription: string;
  tier?: AgentTier;
  parentAgentId?: string | null;
  subTaskRole?: string | null;
  shadowVotesCount?: number;
  shadowHitsCount?: number;
  lastAuditAction?: string | null;
  enabled: boolean;
  assignedModelId: string;
  fallbackModelId: string;
  assignmentLockedByOwner?: boolean;
  lockUpdatedAt?: string | null;
  lastTaskStatus: string;
  tasksCompleted: number;
  createdAt: string;
  updatedAt: string;
}

export interface ModelLocksSnapshot {
  version: number;
  updatedAt: string;
  providerPrefs: Array<{
    id: string;
    enabled: boolean;
    userLockedModels: boolean;
    lockUpdatedAt: string;
  }>;
  agentLocks: Array<{
    id: string;
    tier?: AgentTier;
    assignedModelId: string;
    fallbackModelId: string;
    enabled: boolean;
    assignmentLockedByOwner: boolean;
    lockUpdatedAt: string;
  }>;
  selectedModels: AiModelRecord[];
}

export interface FootballFixture {
  id: string;
  source: string;
  externalMatchId: string;
  competition: string;
  competitionCode?: string | null;
  homeTeam: string;
  awayTeam: string;
  homeTeamId?: number | null;
  awayTeamId?: number | null;
  apiFootballFixtureId?: number | null;
  flashscoreMatchId?: string | null;
  fotmobMatchId?: string | null;
  leagueId?: number | null;
  leagueSeason?: number | null;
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
  under25Odds?: number | null;
  bttsYesOdds?: number | null;
  bttsNoOdds?: number | null;
  homeWinOdds?: number | null;
  drawOdds?: number | null;
  awayWinOdds?: number | null;
  oddsSource?: string | null;
  oddsAgeMinutes: number;
  sampleSizeMatches: number;
  competitionTier?: 1 | 2 | 3 | 4 | 5;
  kickoffWindow?: KickoffWindow;
  statsBasis?: StatsBasis;
  coordinatorBatchId?: string;
  homeCrestUrl?: string | null;
  awayCrestUrl?: string | null;
  createdAt: string;
  updatedAt: string;
}

export type FotMobBreakerStatus = 'ACTIVE' | 'COOLDOWN' | 'CHALLENGE_SKIPPED' | 'PAUSED';
export type EvidenceLevel = 'FULL' | 'STANDARD' | 'LIMITED';
export type IntelligenceSourceTag =
  | '365Scores'
  | 'FotMob SSR'
  | 'Flashscore.mobi'
  | 'ESPN Soccer'
  | 'ScoreBat'
  | 'Tavily Indexed'
  | 'API-Football'
  | 'football-data.org'
  | 'The Odds API';

export interface FotMobHealthSummary {
  enabled: boolean;
  status: FotMobBreakerStatus;
  consecutiveFailures: number;
  lastFailureCode: string | null;
  cooldownUntilIso: string | null;
  cooldownRemainingMinutes: number;
  lastSuccessIso: string | null;
  leaguePagesLoaded: number;
  matchPagesLoaded: number;
  challengesSkipped: number;
  tavilyFallbacks: number;
  flashscoreFallbacks: number;
  apiFootballFallbacks: number;
  dateUtc3: string;
}

export type KickoffWindow = 'EARLY' | 'MIDDAY' | 'PRIME' | 'LATE' | 'HORIZON';
export type StatsBasis =
  | 'LEAGUE_STANDINGS'
  | 'CROSS_COMP_CACHE'
  | 'TEAM_STATS_API'
  | 'RECENT_FORM'
  | 'LEAGUE_PRIOR_WITH_NEWS'
  | 'NONE';

export interface CoordinatorFunnelDropoffs {
  skippedNonScheduled: number;
  skippedTier5: number;
  skippedMissingStats: number;
  belowThreshold: number;
  outsideOddsBand: number;
  rejectedEdge: number;
  rejectedCritics: number;
}

export interface CoordinatorSlateSummary {
  runId: string;
  runIso: string;
  todayUtc3: string;
  totalFetched: number;
  flashscoreCount?: number;
  fotmobMatchedCount?: number;
  standingsTablesLoaded?: number;
  h2hEnrichedCount?: number;
  lineupsEnrichedCount?: number;
  over25ThresholdActive?: number;
  bttsThresholdActive?: number;
  scheduledCount: number;
  scoredCount: number;
  shortlistedCount: number;
  activeCompetitionsCount: number;
  verifiedGoals: number;
  verifiedCards: number;
  verifiedAttackers: number;
  verifiedShots: number;
  byTier: Record<string, number>;
  byWindow: Record<string, number>;
  byStatsBasis: Record<string, number>;
  funnelDropoffs?: CoordinatorFunnelDropoffs;
  quotaStandingsSpent: number;
  quotaFormSpent: number;
  quotaCrestSpent: number;
  apiFootballRemaining: number;
}

export interface MatchVoterSummary {
  approvals: number;
  cautions: number;
  rejections: number;
  totalVotes: number;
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
  homeWinProbability?: number;
  drawProbability?: number;
  awayWinProbability?: number;
  selectedProbability: number;
  expectedHomeGoals: number;
  expectedAwayGoals: number;
  expectedTotalGoals: number;
  noBetDataQualityScore?: number;
  noBetRiskWarnings?: string[];
  decimalOdds: number;
  hasLiveBookmakerOdds?: boolean;
  edgeValue: number;
  fairImpliedProbability?: number | null;
  fairEdgeValue?: number | null;
  marketOverround?: number | null;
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
  publishedBeforeKickoff?: boolean;
  publishedAtIso?: string | null;
  wasRetroactiveReplay?: boolean;
  appliedThreshold?: number;
  thresholdMargin?: number;
  isAboveThreshold?: boolean;
  competitionTier?: 1 | 2 | 3 | 4 | 5;
  kickoffWindow?: KickoffWindow;
  statsBasis?: StatsBasis;
  scorelineGrid?: number[][];
  homeFormation?: string | null;
  awayFormation?: string | null;
  tacticalSummary?: string | null;
  voterSummary?: MatchVoterSummary;
  dataSampleSize?: number;
  highlyRecommended?: boolean;
  recommendationReasons?: string[];
  createdAt: string;
  updatedAt: string;
}

export interface PlayerCardPrediction {
  id: string;
  fixtureId: string;
  homeTeam: string;
  awayTeam: string;
  competition: string;
  kickoffIso: string;
  matchDateUtc3: string;
  playerName: string;
  playerTeam: string;
  position: string;
  roleTier?: 'PRIMARY' | 'SECONDARY';
  playerPhotoUrl?: string | null;
  apiPlayerId?: number | null;
  foulsAvg?: number | null;
  yellowCardsSeason?: number | null;
  tacklesAvg?: number | null;
  duelsWonAvg?: number | null;
  refereeAvgCards?: number | null;
  tacticalZoneSummary?: string | null;
  heatmapZoneLabel?: string | null;
  supersededByPickId?: string | null;
  confirmedStarter: boolean;
  lineupStatus?: PlayerLineupStatus;
  dataBasis?: string;
  refereeName?: string | null;
  bookingAngle: string;
  bookingProbability?: number;
  confidenceScore?: number;
  criticPasses?: number;
  criticCount?: number;
  verdictSummary?: string;
  supportingClaims?: SourcedClaim[];
  contradictingClaims?: SourcedClaim[];
  appliedThreshold?: number;
  thresholdMargin?: number;
  isAboveThreshold?: boolean;
  rejectionReason?: string | null;
  homeCrestUrl?: string | null;
  awayCrestUrl?: string | null;
  verificationStatus: VerificationStatus;
  settlementStatus: SettlementStatus;
  settledCardType?: CardSettlementType | null;
  publishedBeforeKickoff?: boolean;
  publishedAtIso?: string | null;
  homeFormation?: string | null;
  awayFormation?: string | null;
  tacticalSummary?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PlayerAttackerPrediction {
  id: string;
  fixtureId: string;
  homeTeam: string;
  awayTeam: string;
  competition: string;
  kickoffIso: string;
  matchDateUtc3: string;
  playerName: string;
  playerTeam: string;
  position: string;
  attackerRole?: string;
  marketType: AttackerMarketType;
  playerPhotoUrl?: string | null;
  apiPlayerId?: number | null;
  shotsOnTargetAvg?: number | null;
  shotsTotalAvg?: number | null;
  seasonGoals?: number | null;
  seasonAssists?: number | null;
  actualShotsOnTarget?: number | null;
  supersededByPickId?: string | null;
  confirmedStarter: boolean;
  lineupStatus?: PlayerLineupStatus;
  dataBasis?: string;
  flairAngle: string;
  recentFormSummary?: string;
  goalAssistProbability?: number;
  confidenceScore?: number;
  criticPasses?: number;
  criticCount?: number;
  verdictSummary?: string;
  supportingClaims?: SourcedClaim[];
  contradictingClaims?: SourcedClaim[];
  appliedThreshold?: number;
  thresholdMargin?: number;
  isAboveThreshold?: boolean;
  rejectionReason?: string | null;
  homeCrestUrl?: string | null;
  awayCrestUrl?: string | null;
  verificationStatus: VerificationStatus;
  settlementStatus: SettlementStatus;
  settledOutcomeType?: AttackerSettlementType | null;
  publishedBeforeKickoff?: boolean;
  publishedAtIso?: string | null;
  homeFormation?: string | null;
  awayFormation?: string | null;
  tacticalSummary?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AppErrorState {
  title: string;
  message: string;
  recoveryHint?: string;
  technicalDetails?: string;
  retryLabel?: string;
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
  targetGroup: '2' | '3' | '5' | '10' | '20' | string;
  combinationKind?: 'STANDARD' | 'SPECIAL';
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
  cardsThreshold?: number;
  shotsThreshold?: number;
  scheduleTimeUtc3: string;
  automationEnabled: boolean;
  activeModelVersion: string;
  lastRunIso: string | null;
  lastGoalsRunIso?: string | null;
  lastPlayerRunIso?: string | null;
  lastScheduledRunDateUtc3?: string | null;
  lastSettlementIso: string | null;
  nextScheduledRunIso: string;
  coverageNote: string;
  postMortemProviderId?: string | null;
  postMortemModelId?: string | null;
  autoTuneThresholdsEnabled?: boolean;
}

export type PostMortemMarket = MarketType | 'PLAYER_CARD' | 'SHOTS_ON_TARGET_2_PLUS';

export interface PostMortemLesson {
  id: string;
  market: PostMortemMarket;
  outcomeType: 'WIN_SIGNAL' | 'LOSS_WARNING';
  summary: string;
  sourcePredictionId?: string;
  modelUsed: string;
  createdAt: string;
}

export interface ThresholdCalibrationEvent {
  id: string;
  market: PostMortemMarket;
  previousThreshold: number;
  newThreshold: number;
  winningSampleCount: number;
  losingSampleCount: number;
  winningAvgProb: number;
  rationale: string;
  createdAt: string;
}

export interface PostMortemProviderContribution {
  providerId: string;
  providerName: string;
  modelUsed: string;
  lessonCount: number;
  status: 'OK' | 'FALLBACK' | 'ERROR';
  note?: string;
  lastRunAt: string;
}

export interface PostMortemBucketStat {
  key: string;
  wins: number;
  losses: number;
  total: number;
  hitRate: number;
}

export interface PostMortemRiskRule {
  id: string;
  scope:
    | 'COMPETITION'
    | 'PRICING_SOURCE'
    | 'STATS_BASIS'
    | 'ODDS_BAND'
    | 'XG_BAND'
    | 'PLAYER_COMPETITION'
    | 'CRITIC_BAND';
  targetKey: string;
  action: 'PENALIZE' | 'BLOCK';
  hitRate: number;
  sampleSize: number;
  probPenalty: number;
  reason: string;
}

export interface PostMortemStructuredMemory {
  byCompetition: PostMortemBucketStat[];
  byMarket: PostMortemBucketStat[];
  byOddsBand: PostMortemBucketStat[];
  byStatsBasis: PostMortemBucketStat[];
  byPricingSource: PostMortemBucketStat[];
  byXgBand: PostMortemBucketStat[];
  byCriticBand?: PostMortemBucketStat[];
  byPlayerCompetition?: PostMortemBucketStat[];
  playerActiveRules?: PostMortemRiskRule[];
  recommendedMinCriticPasses?: number;
  activeRules: PostMortemRiskRule[];
  updatedAt: string;
}

export interface PostMortemState {
  lastAnalyzedIso: string | null;
  analyzedPredictionIds: string[];
  analyzedCardIds?: string[];
  analyzedAttackerIds?: string[];
  over25WinSignals: string[];
  over25LossWarnings: string[];
  bttsWinSignals: string[];
  bttsLossWarnings: string[];
  cardsWinSignals?: string[];
  cardsLossWarnings?: string[];
  shotsWinSignals?: string[];
  shotsLossWarnings?: string[];
  lessons: PostMortemLesson[];
  calibrationHistory: ThresholdCalibrationEvent[];
  providerContributions?: PostMortemProviderContribution[];
  structuredMemory?: PostMortemStructuredMemory;
  calibrationFit?: {
    logitScale: number;
    sampleSize: number;
    meanPredictedBefore: number;
    meanPredictedAfter: number;
    actualHitRate: number;
    brierBefore: number;
    brierAfter: number;
    updatedAt: string;
  };
  lastSummary: string | null;
}

export interface MonitorAuditEntry {
  id: string;
  monitorAgentId: string;
  monitorName: string;
  modelUsed: string;
  trigger: string;
  severity: 'INFO' | 'REPAIRED' | 'WARNING';
  finding: string;
  actionTaken: string;
  createdAt: string;
}

export interface ShadowVoteRecord {
  id: string;
  subAgentId: string;
  parentAgentId: string;
  targetType: 'MATCH' | 'CARD' | 'ATTACKER';
  targetId: string;
  verdict: 'APPROVE' | 'CAUTION' | 'REJECT';
  confidence: number;
  note: string;
  createdAt: string;
}

export interface LeagueSeasonPrior {
  code: string;
  leagueName: string;
  seasons: string[];
  sampleSize: number;
  avgHomeGoals: number;
  avgAwayGoals: number;
  totalAvgGoals: number;
  over25Rate: number;
  bttsRate: number;
  homeWinRate: number;
  drawRate: number;
  awayWinRate: number;
  avgTotalCards: number;
  avgTotalFouls: number;
  avgTotalShotsOnTarget: number;
  estimatedRho: number;
}

export interface RefereePrior {
  name: string;
  leagueCodes: string[];
  sampleSize: number;
  avgYellows: number;
  avgReds: number;
  avgFouls: number;
  strictnessMultiplier: number;
}

export interface OddsBandPrior {
  band: string;
  sampleSize: number;
  wins: number;
  hitRate: number;
  impliedProbAvg: number;
  roiPercent: number;
}

export interface TwoSeasonCalibrationProfile {
  seasons: string[];
  totalMatches: number;
  leaguesCovered: number;
  logitScale: number;
  over25Bias: number;
  bttsBias: number;
  brierBefore: number;
  brierAfter: number;
  avgGlobalGoals: number;
  avgGlobalYellowCards: number;
  avgGlobalFouls: number;
  avgGlobalShotsOnTarget: number;
  leagues: LeagueSeasonPrior[];
  topReferees: RefereePrior[];
  over25OddsBands: OddsBandPrior[];
  briefingSummary: string;
  sourceNotes: string[];
  updatedAt: string;
}

export interface EncryptedVaultEnvelope {
  version: number;
  alg: 'aes-256-gcm';
  kdf: 'scrypt';
  salt: string;
  iv: string;
  tag: string;
  ct: string;
  providerCount: number;
  customProviderCount: number;
  updatedAt: string;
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
  matchSettledCount?: number;
  matchWonCount?: number;
  matchLostCount?: number;
  cardSettledCount?: number;
  cardWonCount?: number;
  cardLostCount?: number;
  cardHitRate?: number;
  shotsSettledCount?: number;
  shotsWonCount?: number;
  shotsLostCount?: number;
  shotsHitRate?: number;
}

export interface LiveMatchEvent {
  id: string;
  type: 'GOAL' | 'YELLOW' | 'RED' | 'SUB';
  minute: number;
  playerName: string;
  team: 'home' | 'away';
  detail?: string;
}

export interface LiveMatchTelemetry {
  fixtureId: string;
  matchStatus: 'PENDING' | 'LIVE' | 'FINISHED' | 'SETTLED' | 'POSTPONED' | 'CANCELLED';
  matchMinute: string;
  liveHomeGoals: number;
  liveAwayGoals: number;
  events: LiveMatchEvent[];
  freshnessIso: string;
  staleFeed: boolean;
}

export interface PublicDashboardPayload {
  fixtures: FootballFixture[];
  predictions: MatchPrediction[];
  cardPredictions?: PlayerCardPrediction[];
  attackerPredictions?: PlayerAttackerPrediction[];
  combinations: OddsCombination[];
  performance: PerformanceSummary;
  liveMatches?: LiveMatchTelemetry[];
  metadata: {
    lastRunIso: string | null;
    lastGoalsRunIso?: string | null;
    lastPlayerRunIso?: string | null;
    lastScheduledRunDateUtc3?: string | null;
    accountingStartDateUtc3?: string;
    nextScheduledRunIso: string;
    scheduleTimeUtc3: string;
    slateDateUtc3?: string;
    coverageNote: string;
    supportedLeagues: string[];
    activeCompetitionsCount?: number;
    activeModelVersion: string;
    pipelineUpdating?: boolean;
    playerRefreshing?: boolean;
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
  cardPredictionsCount?: number;
  attackerPredictionsCount?: number;
  combinationsCount: number;
  adminSecretPath: string;
  hasCustomPasscode?: boolean;
  passcodeUpdatedAt?: string | null;
  postMortem?: PostMortemState;
  storedProviderKeysCount?: number;
  coordinatorSummary?: CoordinatorSlateSummary | null;
  fotmobHealth?: FotMobHealthSummary | null;
  realAssetsSummary?: {
    clubsTotal: number;
    clubsWithCrest: number;
    playersTotal: number;
    playersWithPhoto: number;
    cachedCrestsCount: number;
    cachedPlayerPhotosCount: number;
  } | null;
  apiAnything?: {
    enabled: boolean;
    autoDiscover?: boolean;
    autoLearn?: boolean;
    maxCallsPerRun?: number;
    rules: Array<{
      id: string;
      site: string;
      operation: string;
      allowedParams: string[];
      cacheMinutes: number;
      label?: string;
      origin?: 'MANUAL' | 'AUTO_AGENT';
      purpose?: string;
      paused?: boolean;
      hitCount?: number;
      lastUsedAt?: string | null;
    }>;
    recentActivity?: Array<{
      ts: string;
      action: 'SEARCH' | 'OPS' | 'REGISTER' | 'CALL' | 'LEARN';
      target: string;
      ok: boolean;
      note: string;
    }>;
    lastStatus?: 'IDLE' | 'OK' | 'ERROR';
    lastMessage?: string | null;
    lastTestedAt?: string | null;
    lastLatencyMs?: number;
  };
  twoSeasonCalibration?: TwoSeasonCalibrationProfile | null;
  monitorAuditLog?: MonitorAuditEntry[];
  shadowVotes?: ShadowVoteRecord[];
  pastCardsRepairSummary?: {
    cardsVoidTotal: number;
    cardsSettledWinLoss: number;
    attackersPendingLegacy: number;
    attackersSettledWinLoss: number;
    lastRepairIso?: string | null;
  };
  autoSpreadResult?: {
    updatedCount: number;
    skippedLockedCount: number;
  };
  repairResult?: {
    repairedCount: number;
    repairedNotes: string[];
    lockedWarnings?: string[];
  };
  modelLocksUpdatedAt?: string | null;
  hasCronSecret?: boolean;
  cronSecretSource?: 'custom' | 'env' | 'none';
  cronSecretUpdatedAt?: string | null;
  lastScheduledRunDateUtc3?: string | null;
  authBackoffProviderIds?: string[];
  missedSlateAlert?: {
    missedDateUtc3: string;
    fixtureCount: number;
    reason: string;
  } | null;
  overdueScheduledFixturesCount?: number;
  dataCompletenessAudit?: DataCompletenessAuditReport | null;
  learningRepositorySummary?: LearningRepositorySummary | null;
  stage2ValidationReport?: Stage2ValidationReport | null;
}

export type FullTimeOutcomeCode = 'H' | 'D' | 'A';

export type EvolutionMarketKey =
  | 'OVER_2_5'
  | 'BTTS_YES'
  | 'HOME_WIN'
  | 'DRAW'
  | 'AWAY_WIN'
  | 'ANYTIME_GOALSCORER'
  | 'POTENTIAL_GOALSCORER'
  | 'FIRST_GOALSCORER'
  | 'TWO_PLUS_GOALS'
  | 'PLAYER_ASSIST'
  | 'POTENTIAL_ASSIST'
  | 'SHOTS_ON_TARGET_2_PLUS'
  | 'PLAYER_YELLOW_CARD';

export type MarketCompletenessStatus =
  | 'READY'
  | 'PARTIAL'
  | 'BLOCKED_PENDING_FORWARD_COLLECTION';

export interface NormalizedHistoricalMatch {
  id: string;
  season: string;
  leagueCode: string;
  leagueName: string;
  date: string;
  dateIso: string;
  homeTeam: string;
  awayTeam: string;
  fullTimeResult: FullTimeOutcomeCode;
  homeGoals: number;
  awayGoals: number;
  halfTimeHomeGoals: number | null;
  halfTimeAwayGoals: number | null;
  halfTimeResult: FullTimeOutcomeCode | null;
  homeShots: number | null;
  awayShots: number | null;
  homeShotsOnTarget: number | null;
  awayShotsOnTarget: number | null;
  homeCorners: number | null;
  awayCorners: number | null;
  homeFouls: number | null;
  awayFouls: number | null;
  homeYellows: number | null;
  awayYellows: number | null;
  homeReds: number | null;
  awayReds: number | null;
  referee: string | null;
  preMatchHomeOdds: number | null;
  preMatchDrawOdds: number | null;
  preMatchAwayOdds: number | null;
  closingHomeOdds: number | null;
  closingDrawOdds: number | null;
  closingAwayOdds: number | null;
  oddsOver25: number | null;
  oddsUnder25: number | null;
  observedAtIso: string;
  provenance: 'football-data.co.uk' | 'openfootball' | 'live-settled';
}

export interface MarketCompletenessAudit {
  market: EvolutionMarketKey;
  label: string;
  status: MarketCompletenessStatus;
  historicalRowsTotal: number;
  historicalRowsUsable: number;
  liveRecordsTotal: number;
  liveRecordsWithKeyEvidence: number;
  missingCapabilities: string[];
  notes: string;
}

export interface DataCompletenessAuditReport {
  generatedAtIso: string;
  historicalMatchesTotal: number;
  historicalLeagues: string[];
  historicalSeasons: string[];
  historicalEarliestDateIso: string | null;
  historicalLatestDateIso: string | null;
  historicalFieldCoverage: {
    withFullTimeResult: number;
    withHalfTimeResult: number;
    withShots: number;
    withShotsOnTarget: number;
    withCorners: number;
    withFouls: number;
    withYellows: number;
    withReferee: number;
    withPreMatch1x2Odds: number;
    withClosing1x2Odds: number;
    withOver25Odds: number;
    withPlayerLevelStats: number;
  };
  liveFieldCoverage: {
    fixturesTotal: number;
    fixturesWithXg: number;
    fixturesWith1x2Odds: number;
    fixturesWithOver25Odds: number;
    fixturesWithBttsOdds: number;
    predictionsTotal: number;
    cardsTotal: number;
    cardsWithFoulsOrReferee: number;
    attackersTotal: number;
    attackersWithPreMatchSotAvg: number;
    immutableSnapshotsTotal: number;
  };
  markets: MarketCompletenessAudit[];
}

export interface PreMatchPlayerFeatureSnapshot {
  playerName: string;
  playerTeam: string;
  position: string | null;
  tacticalSlot: string | null;
  lineupStatus: 'CONFIRMED' | 'PROJECTED';
  starterLikelihood: number;
  expectedMinutes: number | null;
  seasonGoals: number | null;
  seasonAssists: number | null;
  shotsOnTargetAvg: number | null;
  shotsTotalAvg: number | null;
  xgPer90: number | null;
  xaPer90: number | null;
  foulsAvg: number | null;
  yellowCardsSeason: number | null;
  tacklesAvg: number | null;
  observedAtIso: string;
  dataSource: string;
}

export interface PreMatchEvidenceSnapshot {
  id: string;
  fixtureId: string;
  competition: string;
  homeTeam: string;
  awayTeam: string;
  kickoffIso: string;
  cutoffIso: string;
  observedAtIso: string;
  snapshotHash: string;
  immutable: true;
  provenance: string[];
  teamFeatures: {
    homeAvgGoalsScored: number;
    homeAvgGoalsConceded: number;
    awayAvgGoalsScored: number;
    awayAvgGoalsConceded: number;
    leagueAvgGoals: number;
    homeXg: number | null;
    awayXg: number | null;
    homeForm: string;
    awayForm: string;
    sampleSizeMatches: number;
    statsBasis: StatsBasis | 'NONE';
    homeFormation: string | null;
    awayFormation: string | null;
    refereeName: string | null;
    historicalSampleBeforeKickoff: number;
  };
  marketPrices: {
    homeWinOdds: number | null;
    drawOdds: number | null;
    awayWinOdds: number | null;
    over25Odds: number | null;
    under25Odds: number | null;
    bttsYesOdds: number | null;
    bttsNoOdds: number | null;
    oddsSource: string | null;
    oddsAgeMinutes: number;
  };
  playerFeatures: PreMatchPlayerFeatureSnapshot[];
  completenessScore: number;
  createdAt: string;
}

export interface NoBetDecisionRecord {
  id: string;
  fixtureId: string;
  market: EvolutionMarketKey;
  candidateLabel: string;
  modelProbability: number;
  availableOdds: number | null;
  impliedProbability: number | null;
  status: 'APPROVED' | 'REJECTED';
  hardBlockers: string[];
  riskWarnings: string[];
  rejectionReasons: string[];
  dataQualityScore: number;
  modelVersion: string;
  decisionAtIso: string;
  counterfactualOutcome?: 'WON' | 'LOST' | 'VOID' | 'PENDING';
}

export interface NoBetCriterionResult {
  index: number;
  name: string;
  passed: boolean;
  hardGate: boolean;
  reason: string;
}

export interface NoBetEvaluationResult {
  approved: boolean;
  hardBlockers: string[];
  riskWarnings: string[];
  rejectionReasons: string[];
  criteria: NoBetCriterionResult[];
  dataQualityScore: number;
  record: NoBetDecisionRecord;
}

export type WalkForwardReadinessVerdict =
  | 'VALIDATED'
  | 'NEEDS_CALIBRATION'
  | 'NO_ODDS_BENCHMARK'
  | 'INSUFFICIENT_SAMPLE';

export interface WalkForwardMarketBenchmark {
  market: 'HOME_WIN' | 'DRAW' | 'AWAY_WIN' | 'OVER_2_5' | 'BTTS_YES';
  label: string;
  sampleSize: number;
  wins: number;
  hitRate: number;
  brierScore: number;
  logLoss: number;
  calibrationError: number;
  oddsSampleSize: number;
  evQualifiedCount: number;
  evHitRate: number | null;
  evRoiPercent: number | null;
  readinessVerdict: WalkForwardReadinessVerdict;
  notes: string;
}

export interface Stage2ValidationReport {
  generatedAtIso: string;
  modelVersion: string;
  totalHistoricalMatches: number;
  evaluatedOutOfSampleCount: number;
  leakageViolationCount: number;
  sum1x2MaxDeviationPct: number;
  markets: WalkForwardMarketBenchmark[];
}

export interface SettledOutcomeRecord {
  id: string;
  predictionId: string;
  fixtureId: string;
  snapshotId: string | null;
  market: EvolutionMarketKey;
  kickoffIso: string;
  settledAtIso: string;
  predictedProbability: number;
  decimalOdds: number | null;
  settlementStatus: SettlementStatus;
  actualHomeGoals: number | null;
  actualAwayGoals: number | null;
}

export interface ForensicReportRecord {
  id: string;
  fixtureId: string;
  snapshotId: string | null;
  archetype: string;
  summary: string;
  preMatchSignals: string[];
  missingDataGaps: string[];
  modelLimitations: string[];
  unpredictableShocks: string[];
  hypothesisIds: string[];
  createdAt: string;
}

export interface HypothesisRecord {
  id: string;
  market: EvolutionMarketKey;
  title: string;
  status: 'PROPOSED' | 'VALIDATED' | 'FAILED';
  supportCount: number;
  outOfSampleDeltaBrier: number | null;
  createdAt: string;
  evaluatedAt: string | null;
}

export interface TrainingDatasetRecord {
  id: string;
  market: EvolutionMarketKey;
  sampleSize: number;
  dateRangeStartIso: string;
  dateRangeEndIso: string;
  createdAt: string;
  leakageChecked: boolean;
}

export interface ModelVersionRecord {
  versionId: string;
  market: EvolutionMarketKey | 'GLOBAL';
  role: 'CHAMPION' | 'CHALLENGER' | 'ARCHIVED';
  metrics: {
    brierScore: number | null;
    logLoss: number | null;
    calibrationError: number | null;
    hitRate: number | null;
    sampleSize: number;
  };
  promotedAtIso: string | null;
  createdAt: string;
}

export interface LearningRepositorySummary {
  version: number;
  updatedAt: string;
  historicalMatchesCount: number;
  evidenceSnapshotsCount: number;
  candidateEvaluationsCount: number;
  noBetDecisionsCount: number;
  settledOutcomesCount: number;
  forensicReportsCount: number;
  hypothesesCount: number;
  trainingDatasetsCount: number;
  modelVersionsCount: number;
  activeChampionVersion: string;
}

export interface LearningRepositoryState {
  version: number;
  updatedAt: string;
  historicalMatches: NormalizedHistoricalMatch[];
  completenessAudit: DataCompletenessAuditReport | null;
  evidenceSnapshots: PreMatchEvidenceSnapshot[];
  noBetDecisions: NoBetDecisionRecord[];
  settledOutcomes: SettledOutcomeRecord[];
  forensicReports: ForensicReportRecord[];
  hypotheses: HypothesisRecord[];
  trainingDatasets: TrainingDatasetRecord[];
  modelVersions: ModelVersionRecord[];
}

