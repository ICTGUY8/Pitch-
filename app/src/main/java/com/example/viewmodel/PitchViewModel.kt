package com.example.viewmodel

import android.util.Log
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.example.data.remote.AiProviderGateway
import com.example.data.remote.FootballDataGateway
import com.example.data.repository.PitchRepository
import com.example.domain.engine.OddsCombinationEngine
import com.example.domain.engine.PerformanceEvaluator
import com.example.domain.engine.PerformanceSummary
import com.example.domain.engine.PoissonEngine
import com.example.domain.model.AgentTaskRecord
import com.example.domain.model.AiAgentConfig
import com.example.domain.model.AiModelRecord
import com.example.domain.model.AssistantMemoryEntry
import com.example.domain.model.AssistantMessage
import com.example.domain.model.AuditLogRecord
import com.example.domain.model.BacktestRunRecord
import com.example.domain.model.FootballFixture
import com.example.domain.model.MatchPrediction
import com.example.domain.model.OddsCombination
import com.example.domain.model.ProviderConfig
import com.example.domain.model.SystemErrorRecord
import com.example.domain.model.UserWorkspace
import com.example.security.SecureKeyVault
import com.google.firebase.ai.type.content
import com.google.firebase.firestore.FirebaseFirestoreException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.flowOn
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.UUID

sealed interface StreamState<out T> {
    data object Loading : StreamState<Nothing>
    data class Success<T>(val data: T) : StreamState<T>
    data class Error(val message: String) : StreamState<Nothing>
}

class PitchViewModel(
    private val repository: PitchRepository,
    private val keyVault: SecureKeyVault,
    private val aiGateway: AiProviderGateway,
    private val footballGateway: FootballDataGateway,
    private val currentUserId: String
) : ViewModel() {

    private fun <T> Flow<T>.asStreamState(label: String): StateFlow<StreamState<T>> =
        this.map<T, StreamState<T>> { StreamState.Success(it) }
            .catch { error ->
                val firestoreError = generateSequence(error) { it.cause }
                    .filterIsInstance<FirebaseFirestoreException>()
                    .firstOrNull()
                if (firestoreError == null && error is CancellationException) throw error
                val rootError = firestoreError ?: error
                Log.w(TAG, "Stream error in $label", rootError)
                emit(StreamState.Error(rootError.message ?: "Failed to load $label"))
            }
            .stateIn(
                scope = viewModelScope,
                started = SharingStarted.WhileSubscribed(5000L),
                initialValue = StreamState.Loading
            )

    val workspaceState: StateFlow<StreamState<UserWorkspace?>> =
        repository.observeWorkspace().asStreamState("workspace")

    val providersState: StateFlow<StreamState<List<ProviderConfig>>> =
        repository.observeProviders().asStreamState("providers")

    val modelsState: StateFlow<StreamState<List<AiModelRecord>>> =
        repository.observeAiModels().asStreamState("ai_models")

    val agentsState: StateFlow<StreamState<List<AiAgentConfig>>> =
        repository.observeAgents().asStreamState("ai_agents")

    val fixturesState: StateFlow<StreamState<List<FootballFixture>>> =
        repository.observeFixtures().asStreamState("fixtures")

    val predictionsState: StateFlow<StreamState<List<MatchPrediction>>> =
        repository.observePredictions().asStreamState("predictions")

    val combinationsState: StateFlow<StreamState<List<OddsCombination>>> =
        repository.observeCombinations().asStreamState("combinations")

    val agentTasksState: StateFlow<StreamState<List<AgentTaskRecord>>> =
        repository.observeAgentTasks().asStreamState("agent_tasks")

    val assistantMemoryState: StateFlow<StreamState<List<AssistantMemoryEntry>>> =
        repository.observeAssistantMemory().asStreamState("assistant_memory")

    val assistantMessagesState: StateFlow<StreamState<List<AssistantMessage>>> =
        repository.observeAssistantMessages().asStreamState("assistant_messages")

    val systemErrorsState: StateFlow<StreamState<List<SystemErrorRecord>>> =
        repository.observeSystemErrors().asStreamState("system_errors")

    val auditLogsState: StateFlow<StreamState<List<AuditLogRecord>>> =
        repository.observeAuditLogs().asStreamState("audit_logs")

    val backtestRunsState: StateFlow<StreamState<List<BacktestRunRecord>>> =
        repository.observeBacktestRuns().asStreamState("backtest_runs")

    val performanceSummary: StateFlow<PerformanceSummary> =
        combine(predictionsState, combinationsState) { predsSt, combosSt ->
            val preds = (predsSt as? StreamState.Success)?.data.orEmpty()
            val combos = (combosSt as? StreamState.Success)?.data.orEmpty()
            PerformanceEvaluator.evaluate(preds, combos)
        }
            .flowOn(Dispatchers.Default)
            .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000L), PerformanceSummary())

    private val _statusBanner = MutableStateFlow<String?>(null)
    val statusBanner: StateFlow<String?> = _statusBanner.asStateFlow()

    private val _isPipelineRunning = MutableStateFlow(false)
    val isPipelineRunning: StateFlow<Boolean> = _isPipelineRunning.asStateFlow()

    private val _streamingAssistantText = MutableStateFlow<String?>(null)
    val streamingAssistantText: StateFlow<String?> = _streamingAssistantText.asStateFlow()

    private val _isAssistantThinking = MutableStateFlow(false)
    val isAssistantThinking: StateFlow<Boolean> = _isAssistantThinking.asStateFlow()

    private val _currentClockMs = MutableStateFlow(System.currentTimeMillis())
    val currentClockMs: StateFlow<Long> = _currentClockMs.asStateFlow()

    init {
        viewModelScope.launch(Dispatchers.IO) {
            repository.ensureWorkspaceBootstrapped()
        }
        viewModelScope.launch {
            while (isActive) {
                _currentClockMs.value = System.currentTimeMillis()
                delay(30_000L)
            }
        }
    }

    fun clearBanner() {
        _statusBanner.value = null
    }

    fun showMessage(message: String) {
        _statusBanner.value = message
    }

    private fun <T> currentList(state: StateFlow<StreamState<List<T>>>): List<T> =
        (state.value as? StreamState.Success)?.data.orEmpty()

    private fun currentWorkspace(): UserWorkspace =
        (workspaceState.value as? StreamState.Success)?.data ?: UserWorkspace(userId = currentUserId)

    // --- SETTINGS & GOVERNANCE ---
    fun toggleDarkTheme(dark: Boolean) {
        viewModelScope.launch {
            repository.updateWorkspaceSettings(mapOf("darkTheme" to dark))
        }
    }

    fun setOperatingMode(mode: String) {
        viewModelScope.launch {
            repository.updateWorkspaceSettings(mapOf("operatingMode" to mode))
            repository.logAudit("ADMIN", "OPERATING_MODE_CHANGED", "Operating mode set to $mode")
        }
    }

    fun toggleAutomation(active: Boolean) {
        viewModelScope.launch {
            repository.updateWorkspaceSettings(mapOf("automationActive" to active))
            repository.logAudit(
                "ADMIN",
                if (active) "AUTOMATION_STARTED" else "AUTOMATION_PAUSED",
                "Daily autonomous pipeline ${if (active) "activated" else "paused"}"
            )
            _statusBanner.value = if (active) "Autonomous schedule active" else "Autonomous schedule paused"
        }
    }

    fun updateThresholds(
        over25Threshold: Double,
        bttsThreshold: Double,
        dailyTarget: Long,
        minOdds: Double,
        maxOdds: Double,
        timezone: String
    ) {
        viewModelScope.launch {
            val res = repository.updateWorkspaceSettings(
                mapOf(
                    "over25Threshold" to over25Threshold.coerceIn(0.4, 0.95),
                    "bttsThreshold" to bttsThreshold.coerceIn(0.4, 0.95),
                    "dailyCombinationTarget" to dailyTarget.coerceIn(1L, 50L),
                    "minOdds" to minOdds.coerceIn(1.5, 20.0),
                    "maxOdds" to maxOdds.coerceIn(minOdds, 50.0),
                    "timezone" to timezone
                )
            )
            if (res.isSuccess) {
                repository.logAudit(
                    "ADMIN",
                    "THRESHOLDS_UPDATED",
                    "Over2.5=$over25Threshold, BTTS=$bttsThreshold, Target=$dailyTarget, Odds=$minOdds..$maxOdds, TZ=$timezone"
                )
                _statusBanner.value = "Configuration saved and logged."
            } else {
                _statusBanner.value = res.exceptionOrNull()?.localizedMessage ?: "Failed to update settings"
            }
        }
    }

    // --- AI PROVIDERS & FREE MODEL MARKETPLACE ---
    fun addOrUpdateProvider(
        providerId: String?,
        providerType: String,
        name: String,
        endpoint: String,
        rawApiKey: String?,
        priority: Long,
        enabled: Boolean
    ) {
        viewModelScope.launch {
            val id = providerId?.takeIf { it.isNotBlank() }
                ?: "${providerType.lowercase()}_${UUID.randomUUID().toString().take(6)}"
            val masked = if (!rawApiKey.isNullOrBlank()) {
                withContext(Dispatchers.IO) { keyVault.saveSecret(id, rawApiKey) }
            } else {
                val existing = currentList(providersState).firstOrNull { it.id == id }
                existing?.maskedKeyHint ?: if (providerType == "OLLAMA") "local-no-key" else "unconfigured"
            }
            val cfg = ProviderConfig(
                id = id,
                providerType = providerType,
                name = name.trim(),
                endpoint = endpoint.trim(),
                enabled = enabled,
                priority = priority,
                maskedKeyHint = masked,
                status = if (!rawApiKey.isNullOrBlank() || providerType == "OLLAMA" || providerType == "OPENROUTER" || providerType == "GEMINI") "UNTESTED" else "MISSING_KEY"
            )
            repository.saveProvider(id, cfg, isNew = providerId.isNullOrBlank())
            repository.logAudit("ADMIN", "PROVIDER_SAVED", "Saved provider ${cfg.name} (${cfg.providerType}) key=${cfg.maskedKeyHint}")
            _statusBanner.value = "${cfg.name} saved (API key encrypted at rest)."
        }
    }

    fun rotateProviderKey(provider: ProviderConfig, newKey: String) {
        viewModelScope.launch {
            val masked = withContext(Dispatchers.IO) { keyVault.saveSecret(provider.id, newKey) }
            repository.saveProvider(
                provider.id,
                provider.copy(maskedKeyHint = masked, status = "UNTESTED"),
                isNew = false
            )
            repository.logAudit("ADMIN", "KEY_ROTATED", "Rotated encrypted credential for ${provider.name} ($masked)")
            _statusBanner.value = "Encrypted key rotated for ${provider.name}."
        }
    }

    fun deleteProvider(provider: ProviderConfig) {
        viewModelScope.launch {
            withContext(Dispatchers.IO) { keyVault.deleteSecret(provider.id) }
            repository.deleteProvider(provider.id)
            repository.logAudit("ADMIN", "PROVIDER_REMOVED", "Removed provider ${provider.name} and wiped encrypted key.")
            _statusBanner.value = "Removed ${provider.name}."
        }
    }

    fun testAndDiscoverProviderModels(provider: ProviderConfig) {
        viewModelScope.launch {
            _statusBanner.value = "Testing ${provider.name} & discovering models..."
            val apiKey = withContext(Dispatchers.IO) { keyVault.resolveSecret(provider.id, provider.providerType) }
            val result = aiGateway.discoverModels(provider, apiKey)
            val updated = provider.copy(
                status = if (result.success) "CONNECTED" else if (result.errorMessage?.contains("key", true) == true) "MISSING_KEY" else "ERROR",
                lastLatencyMs = result.latencyMs,
                failureCount = if (result.success) provider.failureCount else provider.failureCount + 1,
                lastError = result.errorMessage
            )
            repository.saveProvider(provider.id, updated, isNew = false)
            if (result.success && result.models.isNotEmpty()) {
                repository.upsertAiModels(result.models)
                val freeCount = result.models.count { it.freeAvailable }
                repository.logAudit(
                    "SYSTEM_ENGINEER",
                    "MODELS_DISCOVERED",
                    "${provider.name}: discovered ${result.models.size} models ($freeCount verified free) in ${result.latencyMs}ms"
                )
                _statusBanner.value = "${provider.name}: $freeCount free models verified (${result.latencyMs}ms)."
            } else {
                repository.logSystemError("WARNING", provider.name, result.errorMessage ?: "Discovery returned 0 models")
                _statusBanner.value = result.errorMessage ?: "Connection failed for ${provider.name}"
            }
        }
    }

    fun testFreeModel(model: AiModelRecord) {
        viewModelScope.launch {
            if (!model.freeAvailable) {
                _statusBanner.value = "Blocked by Free-Model-Only Policy: ${model.displayName} is paid."
                repository.logAudit("SECURITY", "PAID_MODEL_REJECTED", "Rejected paid model ${model.modelIdentifier}")
                return@launch
            }
            val provider = currentList(providersState).firstOrNull { it.id == model.providerId }
                ?: ProviderConfig(id = model.providerId, providerType = "OPENROUTER", name = model.providerName, endpoint = "https://openrouter.ai/api/v1")
            val apiKey = withContext(Dispatchers.IO) { keyVault.resolveSecret(provider.id, provider.providerType) }
            val res = aiGateway.testExternalFreeModel(provider, model, apiKey)
            val updated = model.copy(
                latencyMs = res.latencyMs,
                available = res.success,
                lastTestedStatus = if (res.success) "TEST_PASSED" else "TEST_FAILED"
            )
            repository.upsertAiModels(listOf(updated))
            if (res.success) {
                _statusBanner.value = "${model.displayName} passed live test (${res.latencyMs}ms)."
            } else {
                repository.logSystemError("WARNING", "ModelTest:${model.modelIdentifier}", res.errorMessage ?: "Test failed")
                _statusBanner.value = res.errorMessage ?: "Model test failed."
            }
        }
    }

    fun assignModelToAgent(model: AiModelRecord, agent: AiAgentConfig) {
        viewModelScope.launch {
            if (!model.freeAvailable) {
                _statusBanner.value = "Cannot assign paid model ${model.displayName}. Free models only."
                repository.logAudit("POLICY_GATE", "PAID_ASSIGNMENT_BLOCKED", "Blocked assigning ${model.modelIdentifier} to ${agent.name}")
                return@launch
            }
            repository.updateAgent(agent.id, mapOf("assignedModelId" to "${model.modelIdentifier} (${model.providerName})"))
            repository.upsertAiModels(listOf(model.copy(assignedAgentId = agent.agentCode)))
            repository.logAudit("ADMIN", "MODEL_ASSIGNED", "Assigned free model ${model.modelIdentifier} to ${agent.name}")
            _statusBanner.value = "Assigned ${model.displayName} to ${agent.name}."
        }
    }

    fun toggleAgentEnabled(agent: AiAgentConfig, enabled: Boolean) {
        viewModelScope.launch {
            repository.updateAgent(agent.id, mapOf("enabled" to enabled))
            repository.logAudit("ADMIN", "AGENT_TOGGLED", "${agent.name} ${if (enabled) "enabled" else "disabled"}")
        }
    }

    // --- FOOTBALL DATA SOURCES & FIXTURE INGESTION ---
    fun fetchFromFootballSource(provider: ProviderConfig) {
        viewModelScope.launch {
            val ws = currentWorkspace()
            val apiKey = withContext(Dispatchers.IO) { keyVault.resolveSecret(provider.id, provider.providerType) }
            _statusBanner.value = "Fetching & enriching fixtures from ${provider.name}..."
            val res = footballGateway.testAndFetchFixtures(provider, apiKey, ws.timezone)
            val updatedProvider = provider.copy(
                status = if (res.success) "CONNECTED" else if (res.errorMessage?.contains("Missing API key", true) == true) "MISSING_KEY" else "ERROR",
                lastLatencyMs = res.latencyMs,
                failureCount = if (res.success) provider.failureCount else provider.failureCount + 1,
                lastError = res.errorMessage
            )
            repository.saveProvider(provider.id, updatedProvider, isNew = false)
            if (res.success) {
                val fused = footballGateway.fuseFixturesWithStatsAndOdds(
                    existing = currentList(fixturesState),
                    incoming = res.fixtures
                )
                var saved = 0
                fused.forEach { fx ->
                    repository.saveFixture(fx)
                    saved++
                }
                autoSettleCompletedFixtures(fused)
                repository.logAudit(
                    "FOOTBALL_RESEARCHER",
                    "FIXTURES_SYNCED",
                    "${provider.name}: fused ${res.fixtures.size} fetched (${res.statsEnrichedCount} stats, ${res.oddsAttachedCount} odds) in ${res.latencyMs}ms"
                )
                _statusBanner.value = "${provider.name}: ${res.fixtures.size} matches synced (${res.statsEnrichedCount} w/ stats, ${res.oddsAttachedCount} w/ odds)."
            } else {
                repository.logSystemError("WARNING", provider.name, res.errorMessage ?: "Fixture fetch failed")
                _statusBanner.value = res.errorMessage ?: "Failed to fetch fixtures."
            }
        }
    }

    /**
     * One-tap sync across football-data.org, API-Football, and The Odds API,
     * fusing stats + decimal odds + auto-settlement, then running the 12-agent hybrid pipeline.
     */
    fun syncAllProvidersAndRunPipeline() {
        if (_isPipelineRunning.value) return
        viewModelScope.launch {
            _isPipelineRunning.value = true
            val ws = currentWorkspace()
            val providers = currentList(providersState)
            val footballProviders = providers.filter {
                it.providerType in setOf("FOOTBALL_DATA", "API_FOOTBALL", "THE_ODDS_API")
            }

            var workingFixtures = currentList(fixturesState)
            var connectedFeeds = 0
            var totalIncoming = 0

            try {
                _statusBanner.value = "Syncing football schedules, stats, and odds APIs..."
                for (provider in footballProviders) {
                    val key = withContext(Dispatchers.IO) {
                        keyVault.resolveSecret(provider.id, provider.providerType)
                    }
                    if (key.isNullOrBlank()) continue

                    val res = footballGateway.testAndFetchFixtures(provider, key, ws.timezone)
                    repository.saveProvider(
                        provider.id,
                        provider.copy(
                            status = if (res.success) "CONNECTED" else "ERROR",
                            lastLatencyMs = res.latencyMs,
                            failureCount = if (res.success) provider.failureCount else provider.failureCount + 1,
                            lastError = res.errorMessage
                        ),
                        isNew = false
                    )
                    if (res.success) {
                        connectedFeeds++
                        totalIncoming += res.fixtures.size
                        workingFixtures = footballGateway.fuseFixturesWithStatsAndOdds(workingFixtures, res.fixtures)
                    } else {
                        repository.logSystemError("WARNING", provider.name, res.errorMessage ?: "Sync error")
                    }
                }

                // Also refresh OpenRouter free model catalog if needed
                val openRouter = providers.firstOrNull { it.providerType == "OPENROUTER" }
                if (openRouter != null && currentList(modelsState).none { it.providerId == openRouter.id && it.freeAvailable }) {
                    val orKey = withContext(Dispatchers.IO) { keyVault.resolveSecret(openRouter.id, "OPENROUTER") }
                    val orRes = aiGateway.discoverModels(openRouter, orKey)
                    if (orRes.success && orRes.models.isNotEmpty()) {
                        repository.upsertAiModels(orRes.models)
                    }
                }

                if (connectedFeeds > 0) {
                    val nowSync = System.currentTimeMillis()
                    val normalized = workingFixtures.map { fx ->
                        if (fx.matchStatus == "SCHEDULED" && fx.kickoffEpochMs in 1L..nowSync) {
                            fx.copy(matchStatus = "LIVE")
                        } else fx
                    }
                    normalized.forEach { repository.saveFixture(it) }
                    autoSettleCompletedFixtures(normalized)
                    repository.logAudit(
                        "FOOTBALL_RESEARCHER",
                        "MULTI_API_FUSION",
                        "Synced $connectedFeeds football/odds APIs ($totalIncoming raw records -> ${normalized.size} fused fixtures)."
                    )
                    workingFixtures = normalized
                }

                runMultiAgentPipelineInternal(workingFixtures)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                repository.logSystemError("ERROR", "SyncAndPipeline", e.localizedMessage ?: "Sync failed")
                _statusBanner.value = "Sync error: ${e.localizedMessage}"
                _isPipelineRunning.value = false
            }
        }
    }

    /**
     * Refreshes live match scores, transitions started fixtures out of SCHEDULED into LIVE,
     * and auto-settles finished or postponed matches without inventing scores.
     */
    fun refreshLiveMatchesOnly() {
        viewModelScope.launch {
            _currentClockMs.value = System.currentTimeMillis()
            val ws = currentWorkspace()
            val providers = currentList(providersState).filter {
                it.providerType in setOf("FOOTBALL_DATA", "API_FOOTBALL")
            }
            var workingFixtures = currentList(fixturesState)
            var synced = 0
            for (provider in providers) {
                val key = withContext(Dispatchers.IO) { keyVault.resolveSecret(provider.id, provider.providerType) }
                if (key.isNullOrBlank()) continue
                val res = footballGateway.testAndFetchFixtures(provider, key, ws.timezone)
                if (res.success) {
                    synced++
                    workingFixtures = footballGateway.fuseFixturesWithStatsAndOdds(workingFixtures, res.fixtures)
                }
            }
            val nowMs = System.currentTimeMillis()
            val updated = workingFixtures.map { fx ->
                if (fx.matchStatus == "SCHEDULED" && fx.kickoffEpochMs in 1L..nowMs) {
                    fx.copy(matchStatus = "LIVE")
                } else fx
            }
            updated.forEach { repository.saveFixture(it) }
            autoSettleCompletedFixtures(updated)
            val liveCount = updated.count { it.matchStatus == "LIVE" || (it.matchStatus == "SCHEDULED" && it.kickoffEpochMs in 1L..nowMs) }
            _statusBanner.value = if (synced > 0) {
                "Live update complete ($synced feed${if (synced == 1) "" else "s"}): $liveCount live match(es) tracked."
            } else {
                "Checked match clocks ($liveCount live). Connect football-data.org or API-Football for live goal updates."
            }
        }
    }

    private suspend fun autoSettleCompletedFixtures(fixtures: List<FootballFixture>) {
        val finishedOrVoid = fixtures.filter {
            it.matchStatus == "FINISHED" || it.matchStatus == "POSTPONED" || it.matchStatus == "CANCELLED"
        }
        if (finishedOrVoid.isEmpty()) return

        val pendingPreds = currentList(predictionsState).filter {
            it.settlementStatus == "PENDING" || it.settlementStatus == "UNVERIFIED"
        }
        if (pendingPreds.isEmpty()) return

        val settledMap = mutableMapOf<String, MatchPrediction>()
        for (fx in finishedOrVoid) {
            val linked = pendingPreds.filter {
                it.fixtureId == fx.id || it.fixtureId == fx.externalMatchId ||
                    footballGateway.teamsEquivalent(it.homeTeam, fx.homeTeam) &&
                    footballGateway.teamsEquivalent(it.awayTeam, fx.awayTeam)
            }
            for (p in linked) {
                val settled = PerformanceEvaluator.settlePrediction(p, fx)
                if (settled.settlementStatus != p.settlementStatus) {
                    repository.updatePredictionStatus(
                        predictionId = p.id,
                        settlementStatus = settled.settlementStatus,
                        actualHomeGoals = settled.actualHomeGoals,
                        actualAwayGoals = settled.actualAwayGoals
                    )
                    settledMap[p.id] = settled
                }
            }
        }
        if (settledMap.isNotEmpty()) {
            val allPreds = currentList(predictionsState).associateBy { it.id }.toMutableMap().apply { putAll(settledMap) }
            currentList(combinationsState).forEach { combo ->
                val settledCombo = PerformanceEvaluator.settleCombination(combo, allPreds)
                if (settledCombo.settlementStatus != combo.settlementStatus) {
                    repository.updateCombinationStatus(combo.id, settledCombo.settlementStatus)
                }
            }
        }
    }

    fun addVerifiedFixture(
        competition: String,
        homeTeam: String,
        awayTeam: String,
        kickoffIso: String,
        homeAvgScored: Double,
        homeAvgConceded: Double,
        awayAvgScored: Double,
        awayAvgConceded: Double,
        leagueAvgGoals: Double,
        homeXg: Double?,
        awayXg: Double?,
        over25Odds: Double?,
        bttsYesOdds: Double?,
        bookmakerSource: String,
        sampleSize: Long
    ) {
        viewModelScope.launch {
            val nowMs = System.currentTimeMillis()
            val nowIso = currentIsoTimestamp(currentWorkspace().timezone)
            val cleanIso = kickoffIso.trim().ifBlank { nowIso }
            val parsedEpoch = FootballDataGateway.parseIsoEpochOrZero(cleanIso)
            val effectiveEpoch = if (parsedEpoch > 0L) parsedEpoch else nowMs + 3_600_000L
            val initialStatus = if (effectiveEpoch <= nowMs) "LIVE" else "SCHEDULED"

            val fixture = FootballFixture(
                source = "Verified Manual Feed ($bookmakerSource)",
                externalMatchId = "fx_${System.currentTimeMillis()}",
                competition = competition.trim(),
                homeTeam = homeTeam.trim(),
                awayTeam = awayTeam.trim(),
                kickoffIso = cleanIso,
                kickoffEpochMs = effectiveEpoch,
                retrievedAtIso = nowIso,
                freshnessMinutes = 0L,
                matchStatus = initialStatus,
                homeAvgGoalsScored = homeAvgScored,
                homeAvgGoalsConceded = homeAvgConceded,
                awayAvgGoalsScored = awayAvgScored,
                awayAvgGoalsConceded = awayAvgConceded,
                leagueAvgGoals = leagueAvgGoals,
                homeXg = homeXg,
                awayXg = awayXg,
                over25Odds = over25Odds,
                bttsYesOdds = bttsYesOdds,
                oddsSource = bookmakerSource.ifBlank { "Manual Bookmaker Input" },
                oddsAgeMinutes = 0L,
                sampleSizeMatches = sampleSize
            )
            val res = repository.saveFixture(fixture)
            if (res.isSuccess) {
                repository.logAudit("ADMIN", "FIXTURE_ADDED", "Added verified fixture ${fixture.homeTeam} vs ${fixture.awayTeam}")
                _statusBanner.value = if (initialStatus == "SCHEDULED") {
                    "Pre-kickoff fixture saved. Run Model to analyze."
                } else {
                    "Match already kicked off — routed to Live & Results."
                }
            } else {
                _statusBanner.value = res.exceptionOrNull()?.localizedMessage ?: "Failed to save fixture"
            }
        }
    }

    // --- MULTI-AGENT PREDICTION & ODDS COMBINATION PIPELINE ---
    fun runMultiAgentPipeline() {
        if (_isPipelineRunning.value) return
        viewModelScope.launch {
            _isPipelineRunning.value = true
            runMultiAgentPipelineInternal(currentList(fixturesState))
        }
    }

    private suspend fun runMultiAgentPipelineInternal(fixtures: List<FootballFixture>) {
        val runId = "run_${UUID.randomUUID().toString().take(8)}"
        val ws = currentWorkspace()
        val nowMs = System.currentTimeMillis()
        _currentClockMs.value = nowMs

        try {
            // Stage 1: RESEARCH (Agent 2) — strictly upcoming fixtures not yet kicked off
            val eligibleFixtures = fixtures.filter {
                it.matchStatus == "SCHEDULED" && it.kickoffEpochMs > nowMs
            }
            repository.recordAgentTask(
                AgentTaskRecord(
                    pipelineRunId = runId,
                    agentId = "AGENT_02 (Football Researcher)",
                    stage = "RESEARCH",
                    inputRefs = "${fixtures.size} stored fixtures",
                    outputSummary = "Validated ${eligibleFixtures.size} pre-kickoff scheduled fixtures.",
                    confidence = 0.95,
                    evidenceRefs = eligibleFixtures.joinToString { "${it.homeTeam} v ${it.awayTeam}" }.take(450),
                    executionStatus = "COMPLETED"
                )
            )

            if (eligibleFixtures.isEmpty()) {
                repository.logSystemError("INFO", "Pipeline:$runId", "No scheduled fixtures with statistics available. Pipeline halted safely without inventing data.")
                _statusBanner.value = "No eligible upcoming fixtures found. Add a fixture or configure football API keys in Control Centre."
                return
            }

            // Stage 2 & 3: STATISTICAL ANALYSIS (Agent 3) + SPECIALIST ANALYSIS (Agents 4 & 5)
            val allCandidates = mutableListOf<MatchPrediction>()
            for (fx in eligibleFixtures) {
                val candidates = PoissonEngine.buildCandidatePredictions(
                    fixture = fx,
                    over25Threshold = ws.over25Threshold,
                    bttsThreshold = ws.bttsThreshold,
                    modelVersion = ws.activeModelVersion
                )
                allCandidates.addAll(candidates)
            }

            repository.recordAgentTask(
                AgentTaskRecord(
                    pipelineRunId = runId,
                    agentId = "AGENT_03/04/05 (Stats & Specialists)",
                    stage = "STATISTICAL_ANALYSIS",
                    inputRefs = "${eligibleFixtures.size} fixtures, Over2.5>=${ws.over25Threshold}, BTTS>=${ws.bttsThreshold}",
                    outputSummary = "Dixon-Coles Poisson engine produced ${allCandidates.size} candidate selections.",
                    confidence = 0.88,
                    evidenceRefs = allCandidates.take(5).joinToString { "${it.homeTeam}-${it.awayTeam} (${it.market} ${(it.selectedProbability * 100).toInt()}%)" }.take(450),
                    executionStatus = "COMPLETED"
                )
            )

            // Stage 4, 5, 6: CRITIC REVIEW (Agent 8), RISK REVIEW (Agent 7), DATA VERIFICATION (Agent 9)
            val verifiedPredictions = mutableListOf<MatchPrediction>()
            val rejectedPredictions = mutableListOf<MatchPrediction>()

            for (cand in allCandidates) {
                val fx = eligibleFixtures.firstOrNull { (it.id == cand.fixtureId) || (it.externalMatchId == cand.fixtureId) }
                val qaFailure = when {
                    cand.verificationStatus == "REJECTED" -> cand.rejectionReason
                    fx == null -> "Rejected by Data Verification: Missing source fixture record."
                    fx.sampleSizeMatches < 5 -> "Rejected by Independent Critic: Sample size ${fx.sampleSizeMatches} < 5 matches."
                    fx.oddsAgeMinutes > 120 -> "Rejected by Data Verification: Stale odds (${fx.oddsAgeMinutes}m old)."
                    cand.decimalOdds < 1.10 -> "Rejected by Risk Analyst: Unviable decimal odds (${cand.decimalOdds})."
                    else -> null
                }
                if (qaFailure != null) {
                    val rej = cand.copy(verificationStatus = "REJECTED", rejectionReason = qaFailure)
                    rejectedPredictions.add(rej)
                    repository.createPrediction(rej)
                } else {
                    val ver = cand.copy(verificationStatus = "VERIFIED", rejectionReason = null)
                    val savedIdRes = repository.createPrediction(ver)
                    val savedId = savedIdRes.getOrNull() ?: "pred_${ver.fixtureId}_${ver.market}"
                    verifiedPredictions.add(ver.copy(id = savedId))
                }
            }

            // Hybrid Gemini + OpenRouter Free-Model Independent Critic synthesis
            val openRouter = currentList(providersState).firstOrNull { it.providerType == "OPENROUTER" }
            val orKey = if (openRouter != null) {
                withContext(Dispatchers.IO) { keyVault.resolveSecret(openRouter.id, "OPENROUTER") }
            } else null
            val freeOrModels = currentList(modelsState).filter {
                it.providerId == openRouter?.id && it.freeAvailable
            }
            val candidateDigest = (verifiedPredictions.take(5) + rejectedPredictions.take(2)).joinToString("\n") {
                "${it.homeTeam} vs ${it.awayTeam} [${it.market}] p=${(it.selectedProbability * 100).toInt()}% odds=${it.decimalOdds} status=${it.verificationStatus} (${it.rejectionReason ?: "OK"})"
            }.ifBlank { "No qualifying fixtures met thresholds." }

            val hybridVerdict = aiGateway.runHybridAgentSynthesis(
                candidatesSummary = candidateDigest,
                openRouterProvider = openRouter,
                openRouterApiKey = orKey,
                verifiedFreeModels = freeOrModels
            )

            repository.recordAgentTask(
                AgentTaskRecord(
                    pipelineRunId = runId,
                    agentId = "AGENT_08/09 (${hybridVerdict.modelUsed.take(36)})",
                    stage = "CRITIC_REVIEW",
                    inputRefs = "${allCandidates.size} candidates (${hybridVerdict.latencyMs}ms)",
                    outputSummary = "Approved ${verifiedPredictions.size}, rejected ${rejectedPredictions.size}. ${hybridVerdict.text}".take(1400),
                    confidence = 0.92,
                    evidenceRefs = rejectedPredictions.take(3).joinToString { "${it.homeTeam}: ${it.rejectionReason}" }.take(450).ifBlank { "Hybrid Critic passed QA checks" },
                    executionStatus = if (hybridVerdict.usedFallback) "FALLBACK" else "COMPLETED"
                )
            )

            // Stage 7: ODDS COMBINATION ENGINE (Agents 6 & 7)
            val combos = OddsCombinationEngine.generateCombinations(
                verifiedPredictions = verifiedPredictions,
                minOdds = ws.minOdds,
                maxOdds = ws.maxOdds,
                dailyTargetCount = ws.dailyCombinationTarget.toInt()
            )
            combos.forEach { combo ->
                repository.saveCombination(combo)
            }

            repository.recordAgentTask(
                AgentTaskRecord(
                    pipelineRunId = runId,
                    agentId = "AGENT_06/07 (Odds Strategist & Risk)",
                    stage = "RISK_REVIEW",
                    inputRefs = "${verifiedPredictions.size} verified picks, target=${ws.dailyCombinationTarget}",
                    outputSummary = "Generated ${combos.size} verified decimal odds combinations (${ws.minOdds}–${ws.maxOdds}) with max 1 selection/fixture.",
                    confidence = 0.90,
                    evidenceRefs = combos.take(4).joinToString { "Group ${it.targetGroup}: ${it.combinedOdds}x (${it.selectionCount} legs)" }.take(450),
                    executionStatus = "COMPLETED"
                )
            )

            // Stage 8: FINAL JUDGE & CHIEF COORDINATOR (Agents 10 & 1)
            repository.recordAgentTask(
                AgentTaskRecord(
                    pipelineRunId = runId,
                    agentId = "AGENT_01/10 (Coordinator & Final Judge)",
                    stage = "PUBLICATION",
                    inputRefs = "Pipeline $runId",
                    outputSummary = "Published ${verifiedPredictions.size} predictions & ${combos.size} combinations using ${hybridVerdict.modelUsed}. Zero fabricated picks.",
                    confidence = 0.94,
                    evidenceRefs = "Model=${ws.activeModelVersion}, TZ=${ws.timezone}",
                    executionStatus = "COMPLETED"
                )
            )

            repository.addAssistantMemory(
                AssistantMemoryEntry(
                    category = "DECISION",
                    temporalScope = "LIVE",
                    summary = "Pipeline $runId (${hybridVerdict.modelUsed}): analyzed ${eligibleFixtures.size} fixtures, verified ${verifiedPredictions.size}, rejected ${rejectedPredictions.size}, built ${combos.size} combos.",
                    relatedEntityId = runId
                )
            )
            repository.logAudit("MULTI_AGENT_SYSTEM", "PIPELINE_COMPLETED", "Run $runId published ${verifiedPredictions.size} predictions & ${combos.size} combos.")
            _statusBanner.value = "Pipeline complete: ${verifiedPredictions.size} verified picks, ${combos.size} odds combinations."
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            repository.logSystemError("ERROR", "Pipeline:$runId", e.localizedMessage ?: "Pipeline failure")
            _statusBanner.value = "Pipeline error logged: ${e.localizedMessage}"
        } finally {
            _isPipelineRunning.value = false
        }
    }

    fun settleMatchResult(fixture: FootballFixture, homeGoals: Long, awayGoals: Long) {
        viewModelScope.launch {
            val updatedFixture = fixture.copy(
                matchStatus = "FINISHED",
                homeGoals = homeGoals,
                awayGoals = awayGoals
            )
            repository.saveFixture(updatedFixture)

            val preds = currentList(predictionsState).filter {
                it.fixtureId == fixture.id || it.fixtureId == fixture.externalMatchId
            }
            val settledMap = mutableMapOf<String, MatchPrediction>()
            for (p in preds) {
                val settled = PerformanceEvaluator.settlePrediction(p, updatedFixture)
                repository.updatePredictionStatus(
                    predictionId = p.id,
                    settlementStatus = settled.settlementStatus,
                    actualHomeGoals = homeGoals,
                    actualAwayGoals = awayGoals
                )
                settledMap[p.id] = settled
            }

            // Re-settle combinations containing any settled prediction
            val allPreds = currentList(predictionsState).associateBy { it.id }.toMutableMap().apply {
                putAll(settledMap)
            }
            currentList(combinationsState).forEach { combo ->
                val settledCombo = PerformanceEvaluator.settleCombination(combo, allPreds)
                if (settledCombo.settlementStatus != combo.settlementStatus) {
                    repository.updateCombinationStatus(combo.id, settledCombo.settlementStatus)
                }
            }

            repository.logAudit(
                "SETTLEMENT_ENGINE",
                "MATCH_SETTLED",
                "${fixture.homeTeam} $homeGoals-$awayGoals ${fixture.awayTeam} settled (${preds.size} predictions updated)"
            )
            _statusBanner.value = "Settled ${fixture.homeTeam} $homeGoals-$awayGoals ${fixture.awayTeam}."
        }
    }

    fun runWalkForwardBacktest() {
        viewModelScope.launch {
            val ws = currentWorkspace()
            val preds = currentList(predictionsState)
            val run = PerformanceEvaluator.runWalkForwardBacktest(preds, ws.activeModelVersion)
            repository.saveBacktestRun(run)
            repository.addAssistantMemory(
                AssistantMemoryEntry(
                    category = "IMPROVEMENT",
                    temporalScope = "HISTORICAL",
                    summary = run.notes
                )
            )
            repository.logAudit("PERFORMANCE_ANALYST", "BACKTEST_EXECUTED", run.notes)
            _statusBanner.value = "Backtest saved (${run.sampleCount} settled predictions)."
        }
    }

    fun promoteOrRollbackBacktest(run: BacktestRunRecord, promote: Boolean) {
        viewModelScope.launch {
            if (promote) {
                repository.updateWorkspaceSettings(
                    mapOf(
                        "over25Threshold" to run.recommendedOver25Threshold,
                        "bttsThreshold" to run.recommendedBttsThreshold,
                        "activeModelVersion" to run.modelVersion
                    )
                )
            }
            repository.promoteBacktestRun(run.id, promote)
            repository.logAudit(
                "ADMIN",
                if (promote) "MODEL_PROMOTED" else "MODEL_ROLLED_BACK",
                "Version ${run.modelVersion}: thresholds Over2.5=${run.recommendedOver25Threshold}, BTTS=${run.recommendedBttsThreshold}"
            )
            _statusBanner.value = if (promote) "Promoted calibrated thresholds." else "Rolled back promotion flag."
        }
    }

    fun resolveError(err: SystemErrorRecord) {
        viewModelScope.launch {
            repository.resolveSystemError(err.id, "RESOLVED")
            repository.logAudit("ADMIN", "ERROR_RESOLVED", "Marked error from ${err.sourceComponent} as RESOLVED")
        }
    }

    // --- AUTONOMOUS AI ASSISTANT (gemini-4-carbon with ThinkingLevel.HIGH) ---
    fun sendAssistantCommand(rawInput: String) {
        val query = rawInput.trim()
        if (query.isBlank() || _isAssistantThinking.value) return

        viewModelScope.launch {
            _isAssistantThinking.value = true
            _streamingAssistantText.value = ""
            repository.addAssistantMessage(AssistantMessage(role = "USER", content = query))

            try {
                val lower = query.lowercase()
                val ws = currentWorkspace()

                // Check for sensitive operations requiring explicit Admin approval
                val requiresApproval = listOf(
                    "delete", "security", "publish unverified", "change threshold",
                    "replace production", "methodology"
                ).any { it in lower }

                if (requiresApproval && ws.operatingMode != "MANUAL") {
                    val approvalPrompt = "Sensitive Operation Approval Required:\n" +
                        "Command: \"$query\"\n\n" +
                        "Per PitchIQ Governance Rules, changing prediction methodology, modifying security settings, " +
                        "or publishing unverified data requires explicit administrator approval. Tap Approve or Deny below."
                    repository.addAssistantMessage(
                        AssistantMessage(
                            role = "ASSISTANT",
                            content = approvalPrompt,
                            requiresApproval = true,
                            approvalAction = query,
                            approvalStatus = "PENDING"
                        )
                    )
                    _isAssistantThinking.value = false
                    _streamingAssistantText.value = null
                    return@launch
                }

                // Execute permission-controlled deterministic backend tools when requested
                val toolReport = executeControlledBackendTools(lower)

                val contextSnapshot = buildAssistantContextPrompt(ws, toolReport)
                val recentMessages = currentList(assistantMessagesState).takeLast(6).map { msg ->
                    content(if (msg.role == "USER") "user" else "model") { text(msg.content) }
                }

                val aiPrompt = "$contextSnapshot\n\nAdministrator Command: $query\n" +
                    "Respond concisely with grounded facts from the live and historical data above. Never invent fixtures, stats, or odds."

                val openRouter = currentList(providersState).firstOrNull { it.providerType == "OPENROUTER" }
                val orKey = if (openRouter != null) {
                    withContext(Dispatchers.IO) { keyVault.resolveSecret(openRouter.id, "OPENROUTER") }
                } else null
                val freeOrModels = currentList(modelsState).filter {
                    it.providerId == openRouter?.id && it.freeAvailable
                }

                val result = aiGateway.streamHighThinkingResponse(
                    prompt = aiPrompt,
                    history = recentMessages,
                    openRouterProvider = openRouter,
                    openRouterApiKey = orKey,
                    verifiedFreeModels = freeOrModels
                ) { partial ->
                    _streamingAssistantText.value = partial
                }

                val finalContent = if (result.success) {
                    val prefix = if (toolReport.isNotBlank()) "Executed Tool Actions:\n$toolReport\n\n" else ""
                    "$prefix${result.text}\n\n[Model: ${result.modelUsed} • ${result.latencyMs}ms]"
                } else {
                    val fallbackMsg = if (toolReport.isNotBlank()) {
                        "Executed Tool Actions:\n$toolReport\n\n(AI Synthesis Unavailable: ${result.errorMessage})"
                    } else {
                        "AI Assistant Error: ${result.errorMessage ?: "Unknown failure"}"
                    }
                    repository.logSystemError("WARNING", "AutonomousAssistant", result.errorMessage ?: "Inference failed")
                    fallbackMsg
                }

                repository.addAssistantMessage(AssistantMessage(role = "ASSISTANT", content = finalContent))
                repository.addAssistantMemory(
                    AssistantMemoryEntry(
                        category = "REPORT",
                        temporalScope = "LIVE",
                        summary = "Cmd: ${query.take(80)} -> ${finalContent.take(200)}"
                    )
                )
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                repository.logSystemError("ERROR", "AutonomousAssistant", e.localizedMessage ?: "Assistant exception")
                repository.addAssistantMessage(
                    AssistantMessage(
                        role = "ASSISTANT",
                        content = "Operational Error: ${e.localizedMessage ?: "Unable to complete command"}"
                    )
                )
            } finally {
                _streamingAssistantText.value = null
                _isAssistantThinking.value = false
            }
        }
    }

    fun handleApprovalDecision(message: AssistantMessage, approved: Boolean) {
        viewModelScope.launch {
            repository.updateMessageApproval(message.id, if (approved) "APPROVED" else "DENIED")
            val action = message.approvalAction.orEmpty()
            repository.logAudit(
                "ADMIN",
                if (approved) "ASSISTANT_ACTION_APPROVED" else "ASSISTANT_ACTION_DENIED",
                "Action: $action"
            )
            if (approved) {
                repository.addAssistantMessage(
                    AssistantMessage(
                        role = "SYSTEM_TOOL",
                        content = "Administrator approved action: \"$action\". Audited and recorded."
                    )
                )
            } else {
                repository.addAssistantMessage(
                    AssistantMessage(
                        role = "SYSTEM_TOOL",
                        content = "Administrator denied action: \"$action\". No production configuration changed."
                    )
                )
            }
        }
    }

    private suspend fun executeControlledBackendTools(lowerCmd: String): String {
        val reports = mutableListOf<String>()
        if ("analyse" in lowerCmd || "analyze" in lowerCmd || "generate" in lowerCmd || "prediction" in lowerCmd) {
            if ("over 2.5" in lowerCmd || "btts" in lowerCmd || "fixture" in lowerCmd || "combination" in lowerCmd) {
                runMultiAgentPipeline()
                reports.add("• Triggered 12-Agent Statistical & QA Pipeline.")
            }
        }
        if ("find another" in lowerCmd || "free model" in lowerCmd || "compare" in lowerCmd) {
            val openRouter = currentList(providersState).firstOrNull { it.providerType == "OPENROUTER" }
            if (openRouter != null) {
                val key = withContext(Dispatchers.IO) { keyVault.resolveSecret(openRouter.id, "OPENROUTER") }
                val res = aiGateway.discoverModels(openRouter, key)
                if (res.success) {
                    repository.upsertAiModels(res.models)
                    val freeCount = res.models.count { it.freeAvailable }
                    reports.add("• Discovered $freeCount verified free models on OpenRouter (${res.latencyMs}ms).")
                } else {
                    reports.add("• OpenRouter discovery failed: ${res.errorMessage}")
                }
            }
        }
        if ("audit" in lowerCmd || "data source" in lowerCmd || "health" in lowerCmd) {
            val providers = currentList(providersState)
            val errCount = currentList(systemErrorsState).count { it.resolutionStatus == "OPEN" }
            val connected = providers.count { it.status == "CONNECTED" }
            reports.add("• System Audit: $connected/${providers.size} providers connected, $errCount open errors.")
        }
        if ("backtest" in lowerCmd || "performance report" in lowerCmd) {
            val ws = currentWorkspace()
            val bt = PerformanceEvaluator.runWalkForwardBacktest(currentList(predictionsState), ws.activeModelVersion)
            repository.saveBacktestRun(bt)
            reports.add("• Walk-forward backtest executed (${bt.sampleCount} settled predictions, Brier=${String.format(Locale.US, "%.3f", bt.brierScore)}).")
        }
        return reports.joinToString("\n")
    }

    private fun buildAssistantContextPrompt(ws: UserWorkspace, toolReport: String): String {
        val nowMs = System.currentTimeMillis()
        val allFixtures = currentList(fixturesState)
        val upcomingFixtures = allFixtures.filter {
            it.matchStatus == "SCHEDULED" && (it.kickoffEpochMs == 0L || it.kickoffEpochMs > nowMs)
        }
        val liveInPlayFixtures = allFixtures.filter {
            it.matchStatus == "LIVE" || (it.matchStatus == "SCHEDULED" && it.kickoffEpochMs in 1L..nowMs)
        }
        val preds = currentList(predictionsState)
        val pendingPreds = preds.filter { it.settlementStatus == "PENDING" }
        val rejectedPreds = preds.filter { it.verificationStatus == "REJECTED" }
        val settledPreds = preds.filter { it.settlementStatus == "WON" || it.settlementStatus == "LOST" }
        val combos = currentList(combinationsState)
        val providers = currentList(providersState)
        val models = currentList(modelsState).filter { it.freeAvailable }
        val errors = currentList(systemErrorsState).filter { it.resolutionStatus == "OPEN" }
        val perf = performanceSummary.value

        return buildString {
            appendLine("=== PITCHIQ LIVE OPERATIONAL STATE (Timezone: ${ws.timezone}) ===")
            appendLine("Mode=${ws.operatingMode}, Automation=${ws.automationActive}, ModelVersion=${ws.activeModelVersion}")
            appendLine("Thresholds: Over2.5>=${ws.over25Threshold}, BTTS>=${ws.bttsThreshold}, DailyTarget=${ws.dailyCombinationTarget}, Odds=${ws.minOdds}-${ws.maxOdds}")
            appendLine("Pre-Kickoff Upcoming Fixtures (${upcomingFixtures.size}): " + upcomingFixtures.take(10).joinToString { "${it.homeTeam} vs ${it.awayTeam} (${it.competition}, KO=${it.kickoffIso}, Over2.5=${it.over25Odds ?: "N/A"}, BTTS=${it.bttsYesOdds ?: "N/A"})" })
            appendLine("Live In-Play Matches (${liveInPlayFixtures.size}): " + liveInPlayFixtures.take(8).joinToString { "${it.homeTeam} ${it.homeGoals ?: 0}:${it.awayGoals ?: 0} ${it.awayTeam} (${it.matchStatus})" })
            appendLine("Pending Predictions (${pendingPreds.size}): " + pendingPreds.take(10).joinToString { "${it.homeTeam} v ${it.awayTeam} [${it.market} p=${(it.selectedProbability * 100).toInt()}% @ ${it.decimalOdds}, ${it.verificationStatus}]" })
            appendLine("Rejected Predictions (${rejectedPreds.size}): " + rejectedPreds.take(5).joinToString { "${it.homeTeam} v ${it.awayTeam}: ${it.rejectionReason}" })
            appendLine("Generated Odds Combinations (${combos.size}): " + combos.take(8).joinToString { "Target ${it.targetGroup} -> ${it.combinedOdds}x (${it.selectionCount} legs, ${it.riskRating})" })
            appendLine("Providers (${providers.size}): " + providers.joinToString { "${it.name}:${it.status}(${it.lastLatencyMs}ms)" })
            appendLine("Verified Free Models (${models.size}): " + models.take(8).joinToString { "${it.modelIdentifier}[${it.providerName}]" })
            appendLine("Open System Errors (${errors.size}): " + errors.take(5).joinToString { "${it.sourceComponent}:${it.diagnosis}" })
            appendLine("=== HISTORICAL SETTLED PERFORMANCE (DO NOT TREAT AS LIVE) ===")
            appendLine("Settled=${settledPreds.size} (Won=${perf.wonCount}, Lost=${perf.lostCount}), Accuracy=${String.format(Locale.US, "%.1f%%", perf.accuracy * 100)}, Brier=${String.format(Locale.US, "%.4f", perf.brierScore)}, LogLoss=${String.format(Locale.US, "%.4f", perf.logLoss)}, ROI=${String.format(Locale.US, "%.2f%%", perf.roiPercent)}")
            if (toolReport.isNotBlank()) {
                appendLine("=== JUST EXECUTED TOOLS ===")
                appendLine(toolReport)
            }
        }
    }

    private fun currentIsoTimestamp(timezoneId: String): String {
        val sdf = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ssXXX", Locale.US)
        sdf.timeZone = TimeZone.getTimeZone(timezoneId)
        return sdf.format(Date())
    }

    companion object {
        private const val TAG = "PitchViewModel"
    }
}
