package com.example.data.repository

import android.content.Context
import com.example.R
import com.example.domain.model.AgentTaskRecord
import com.example.domain.model.AiAgentConfig
import com.example.domain.model.AiModelRecord
import com.example.domain.model.AssistantMemoryEntry
import com.example.domain.model.AssistantMessage
import com.example.domain.model.AuditLogRecord
import com.example.domain.model.BacktestRunRecord
import com.example.domain.model.DefaultCatalogs
import com.example.domain.model.FootballFixture
import com.example.domain.model.MatchPrediction
import com.example.domain.model.OddsCombination
import com.example.domain.model.ProviderConfig
import com.example.domain.model.SystemErrorRecord
import com.example.domain.model.UserWorkspace
import com.google.firebase.Firebase
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.auth.auth
import com.google.firebase.firestore.DocumentSnapshot
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.FirebaseFirestoreException
import com.google.firebase.firestore.Query
import com.google.firebase.firestore.snapshots
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.flow.emitAll
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.flowOn
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withContext
import java.util.UUID

class PitchRepository(
    private val db: FirebaseFirestore,
    private val auth: FirebaseAuth = Firebase.auth
) {
    constructor(context: Context) : this(
        FirebaseFirestore.getInstance(
            context.applicationContext.getString(R.string.firestore_database_id)
        )
    )

    private fun requireUserId(): String {
        return auth.currentUser?.uid
            ?: throw IllegalStateException("User must be signed in with Google before accessing Firestore.")
    }

    private fun userDoc(uid: String) = db.collection("users").document(uid)

    private fun <T> observeSubcollection(
        collectionName: String,
        clazz: Class<T>,
        orderByField: String? = "createdAt",
        descending: Boolean = true,
        limitCount: Long = 100L
    ): Flow<List<T>> = flow {
        val uid = requireUserId()
        val path = "users/$uid/$collectionName"
        var query: Query = userDoc(uid).collection(collectionName)
        if (orderByField != null) {
            query = query.orderBy(
                orderByField,
                if (descending) Query.Direction.DESCENDING else Query.Direction.ASCENDING
            )
        }
        query = query.limit(limitCount)
        emitAll(
            query.snapshots()
                .map { snap ->
                    snap.toObjects(clazz, DocumentSnapshot.ServerTimestampBehavior.ESTIMATE)
                }
                .catch { error ->
                    val firestoreError = generateSequence(error) { it.cause }
                        .filterIsInstance<FirebaseFirestoreException>()
                        .firstOrNull()
                    if (firestoreError == null && error is CancellationException) throw error
                    val toLog = firestoreError ?: (error as? Exception)
                    if (toLog != null && auth.currentUser?.uid == uid) {
                        handleFirestoreError(toLog, OperationType.LIST, path)
                    }
                    throw error
                }
        )
    }.flowOn(Dispatchers.Default)

    fun observeWorkspace(): Flow<UserWorkspace?> = flow {
        val uid = requireUserId()
        val path = "users/$uid"
        emitAll(
            userDoc(uid).snapshots()
                .map { snap ->
                    if (snap.exists()) {
                        snap.toObject(UserWorkspace::class.java, DocumentSnapshot.ServerTimestampBehavior.ESTIMATE)
                    } else null
                }
                .catch { error ->
                    val firestoreError = generateSequence(error) { it.cause }
                        .filterIsInstance<FirebaseFirestoreException>()
                        .firstOrNull()
                    if (firestoreError == null && error is CancellationException) throw error
                    val toLog = firestoreError ?: (error as? Exception)
                    if (toLog != null && auth.currentUser?.uid == uid) {
                        handleFirestoreError(toLog, OperationType.GET, path)
                    }
                    throw error
                }
        )
    }.flowOn(Dispatchers.Default)

    fun observeProviders(): Flow<List<ProviderConfig>> =
        observeSubcollection("providers", ProviderConfig::class.java, "priority", descending = false)

    fun observeAiModels(): Flow<List<AiModelRecord>> =
        observeSubcollection("ai_models", AiModelRecord::class.java, "createdAt", descending = true)

    fun observeAgents(): Flow<List<AiAgentConfig>> =
        observeSubcollection("ai_agents", AiAgentConfig::class.java, "agentCode", descending = false)

    fun observeFixtures(): Flow<List<FootballFixture>> =
        observeSubcollection("fixtures", FootballFixture::class.java, "kickoffEpochMs", descending = false)

    fun observePredictions(): Flow<List<MatchPrediction>> =
        observeSubcollection("predictions", MatchPrediction::class.java, "createdAt", descending = true)

    fun observeCombinations(): Flow<List<OddsCombination>> =
        observeSubcollection("combinations", OddsCombination::class.java, "combinedOdds", descending = false)

    fun observeAgentTasks(): Flow<List<AgentTaskRecord>> =
        observeSubcollection("agent_tasks", AgentTaskRecord::class.java, "createdAt", descending = true, limitCount = 60L)

    fun observeAssistantMemory(): Flow<List<AssistantMemoryEntry>> =
        observeSubcollection("assistant_memory", AssistantMemoryEntry::class.java, "createdAt", descending = true, limitCount = 50L)

    fun observeAssistantMessages(): Flow<List<AssistantMessage>> =
        observeSubcollection("assistant_messages", AssistantMessage::class.java, "createdAt", descending = false, limitCount = 80L)

    fun observeSystemErrors(): Flow<List<SystemErrorRecord>> =
        observeSubcollection("system_errors", SystemErrorRecord::class.java, "createdAt", descending = true, limitCount = 50L)

    fun observeAuditLogs(): Flow<List<AuditLogRecord>> =
        observeSubcollection("audit_logs", AuditLogRecord::class.java, "createdAt", descending = true, limitCount = 60L)

    fun observeBacktestRuns(): Flow<List<BacktestRunRecord>> =
        observeSubcollection("backtest_runs", BacktestRunRecord::class.java, "createdAt", descending = true, limitCount = 25L)

    suspend fun ensureWorkspaceBootstrapped(): Result<Unit> = withContext(Dispatchers.IO) {
        val uid = auth.currentUser?.uid ?: return@withContext Result.failure(IllegalStateException("Not signed in"))
        val userPath = "users/$uid"
        try {
            val snap = userDoc(uid).get().await()
            if (!snap.exists()) {
                val user = auth.currentUser
                val initial = UserWorkspace(
                    userId = uid,
                    displayName = user?.displayName ?: "PitchIQ Admin",
                    email = user?.email ?: "admin@pitchiq.local"
                )
                val batch = db.batch()
                batch.set(userDoc(uid), initial.toCreateMap())

                // Seed default providers (real endpoints, MISSING_KEY until configured)
                DefaultCatalogs.defaultProviders().forEach { (id, cfg) ->
                    batch.set(userDoc(uid).collection("providers").document(id), cfg.toCreateMap())
                }
                // Seed default 12 Specialist Agents
                DefaultCatalogs.defaultAgents().forEach { (id, agent) ->
                    batch.set(userDoc(uid).collection("ai_agents").document(id), agent.toCreateMap())
                }
                // Seed verified Firebase AI Logic Gemini models
                DefaultCatalogs.defaultGeminiModels().forEach { (id, model) ->
                    batch.set(userDoc(uid).collection("ai_models").document(id), model.toCreateMap())
                }
                batch.commit().await()
                logAudit("SYSTEM", "WORKSPACE_INITIALIZED", "Initialized PitchIQ workspace, 12 specialist agents, and App Check Gemini models.")
            }
            Result.success(Unit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.WRITE, userPath)
            Result.failure(e)
        }
    }

    suspend fun updateWorkspaceSettings(updates: Map<String, Any>): Result<Unit> {
        val uid = auth.currentUser?.uid ?: return Result.failure(IllegalStateException("Not signed in"))
        val path = "users/$uid"
        return try {
            val payload = updates.toMutableMap().apply {
                put("updatedAt", FieldValue.serverTimestamp())
            }
            userDoc(uid).update(payload).await()
            Result.success(Unit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.UPDATE, path)
            Result.failure(e)
        }
    }

    suspend fun saveProvider(providerId: String, provider: ProviderConfig, isNew: Boolean): Result<Unit> {
        val uid = auth.currentUser?.uid ?: return Result.failure(IllegalStateException("Not signed in"))
        val safeId = sanitizeDocId(providerId)
        val path = "users/$uid/providers/$safeId"
        return try {
            val ref = userDoc(uid).collection("providers").document(safeId)
            if (isNew) {
                ref.set(provider.toCreateMap()).await()
            } else {
                val updateMap = mapOf(
                    "name" to provider.name.take(80),
                    "endpoint" to provider.endpoint.take(300),
                    "enabled" to provider.enabled,
                    "priority" to provider.priority.coerceIn(1L, 100L),
                    "maskedKeyHint" to provider.maskedKeyHint.take(40),
                    "status" to provider.status,
                    "lastLatencyMs" to provider.lastLatencyMs.coerceAtLeast(0L),
                    "failureCount" to provider.failureCount.coerceAtLeast(0L),
                    "lastError" to provider.lastError?.take(300),
                    "updatedAt" to FieldValue.serverTimestamp()
                ).filterValues { it != null } as Map<String, Any>
                ref.update(updateMap).await()
            }
            Result.success(Unit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.WRITE, path)
            Result.failure(e)
        }
    }

    suspend fun deleteProvider(providerId: String): Result<Unit> {
        val uid = auth.currentUser?.uid ?: return Result.failure(IllegalStateException("Not signed in"))
        val safeId = sanitizeDocId(providerId)
        val path = "users/$uid/providers/$safeId"
        return try {
            userDoc(uid).collection("providers").document(safeId).delete().await()
            Result.success(Unit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.DELETE, path)
            Result.failure(e)
        }
    }

    suspend fun upsertAiModels(models: List<AiModelRecord>): Result<Unit> {
        val uid = auth.currentUser?.uid ?: return Result.failure(IllegalStateException("Not signed in"))
        return try {
            models.forEach { m ->
                val docId = sanitizeDocId(m.id.ifBlank { "${m.providerId}_${m.modelIdentifier}" })
                val ref = userDoc(uid).collection("ai_models").document(docId)
                val snap = ref.get().await()
                if (!snap.exists()) {
                    ref.set(m.toCreateMap()).await()
                } else {
                    val updateMap = mutableMapOf<String, Any>(
                        "freeAvailable" to m.freeAvailable,
                        "contextCapacity" to m.contextCapacity,
                        "supportsReasoning" to m.supportsReasoning,
                        "supportsStructuredOutput" to m.supportsStructuredOutput,
                        "supportsTools" to m.supportsTools,
                        "available" to m.available,
                        "latencyMs" to m.latencyMs,
                        "lastTestedStatus" to m.lastTestedStatus,
                        "updatedAt" to FieldValue.serverTimestamp()
                    )
                    m.assignedAgentId?.let { updateMap["assignedAgentId"] = it.take(80) }
                    ref.update(updateMap).await()
                }
            }
            Result.success(Unit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.WRITE, "users/$uid/ai_models")
            Result.failure(e)
        }
    }

    suspend fun updateAgent(agentId: String, updates: Map<String, Any>): Result<Unit> {
        val uid = auth.currentUser?.uid ?: return Result.failure(IllegalStateException("Not signed in"))
        val safeId = sanitizeDocId(agentId)
        val path = "users/$uid/ai_agents/$safeId"
        return try {
            val payload = updates.toMutableMap().apply {
                put("updatedAt", FieldValue.serverTimestamp())
            }
            userDoc(uid).collection("ai_agents").document(safeId).update(payload).await()
            Result.success(Unit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.UPDATE, path)
            Result.failure(e)
        }
    }

    suspend fun saveFixture(fixture: FootballFixture): Result<String> {
        val uid = auth.currentUser?.uid ?: return Result.failure(IllegalStateException("Not signed in"))
        val docId = sanitizeDocId(fixture.id.ifBlank { "${fixture.source}_${fixture.externalMatchId}" })
        val path = "users/$uid/fixtures/$docId"
        return try {
            val ref = userDoc(uid).collection("fixtures").document(docId)
            val snap = ref.get().await()
            if (!snap.exists()) {
                ref.set(fixture.toCreateMap()).await()
            } else {
                val updateMap = mapOf(
                    "retrievedAtIso" to fixture.retrievedAtIso.take(64),
                    "freshnessMinutes" to fixture.freshnessMinutes.coerceAtLeast(0L),
                    "matchStatus" to fixture.matchStatus,
                    "homeGoals" to fixture.homeGoals,
                    "awayGoals" to fixture.awayGoals,
                    "homeAvgGoalsScored" to fixture.homeAvgGoalsScored.coerceAtLeast(0.0),
                    "homeAvgGoalsConceded" to fixture.homeAvgGoalsConceded.coerceAtLeast(0.0),
                    "awayAvgGoalsScored" to fixture.awayAvgGoalsScored.coerceAtLeast(0.0),
                    "awayAvgGoalsConceded" to fixture.awayAvgGoalsConceded.coerceAtLeast(0.0),
                    "leagueAvgGoals" to fixture.leagueAvgGoals.coerceAtLeast(0.1),
                    "homeXg" to fixture.homeXg?.coerceAtLeast(0.0),
                    "awayXg" to fixture.awayXg?.coerceAtLeast(0.0),
                    "over25Odds" to fixture.over25Odds?.takeIf { it >= 1.01 },
                    "bttsYesOdds" to fixture.bttsYesOdds?.takeIf { it >= 1.01 },
                    "oddsSource" to fixture.oddsSource?.take(80),
                    "oddsAgeMinutes" to fixture.oddsAgeMinutes.coerceAtLeast(0L),
                    "sampleSizeMatches" to fixture.sampleSizeMatches.coerceAtLeast(0L),
                    "updatedAt" to FieldValue.serverTimestamp()
                ).filterValues { it != null } as Map<String, Any>
                ref.update(updateMap).await()
            }
            Result.success(docId)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.WRITE, path)
            Result.failure(e)
        }
    }

    suspend fun createPrediction(prediction: MatchPrediction): Result<String> {
        val uid = auth.currentUser?.uid ?: return Result.failure(IllegalStateException("Not signed in"))
        val docId = sanitizeDocId("pred_${prediction.fixtureId}_${prediction.market}")
        val path = "users/$uid/predictions/$docId"
        return try {
            val ref = userDoc(uid).collection("predictions").document(docId)
            val snap = ref.get().await()
            if (!snap.exists()) {
                ref.set(prediction.toCreateMap()).await()
            }
            Result.success(docId)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.CREATE, path)
            Result.failure(e)
        }
    }

    suspend fun updatePredictionStatus(
        predictionId: String,
        verificationStatus: String? = null,
        rejectionReason: String? = null,
        settlementStatus: String? = null,
        actualHomeGoals: Long? = null,
        actualAwayGoals: Long? = null
    ): Result<Unit> {
        val uid = auth.currentUser?.uid ?: return Result.failure(IllegalStateException("Not signed in"))
        val safeId = sanitizeDocId(predictionId)
        val path = "users/$uid/predictions/$safeId"
        return try {
            val map = mutableMapOf<String, Any>("updatedAt" to FieldValue.serverTimestamp())
            verificationStatus?.let { map["verificationStatus"] = it }
            rejectionReason?.let { map["rejectionReason"] = it.take(300) }
            settlementStatus?.let { map["settlementStatus"] = it }
            actualHomeGoals?.let { map["actualHomeGoals"] = it }
            actualAwayGoals?.let { map["actualAwayGoals"] = it }
            userDoc(uid).collection("predictions").document(safeId).update(map).await()
            Result.success(Unit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.UPDATE, path)
            Result.failure(e)
        }
    }

    suspend fun saveCombination(combination: OddsCombination): Result<String> {
        val uid = auth.currentUser?.uid ?: return Result.failure(IllegalStateException("Not signed in"))
        val docId = sanitizeDocId(combination.id.ifBlank { "combo_${UUID.randomUUID().toString().take(12)}" })
        val path = "users/$uid/combinations/$docId"
        return try {
            userDoc(uid).collection("combinations").document(docId).set(combination.toCreateMap()).await()
            Result.success(docId)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.CREATE, path)
            Result.failure(e)
        }
    }

    suspend fun updateCombinationStatus(combinationId: String, settlementStatus: String): Result<Unit> {
        val uid = auth.currentUser?.uid ?: return Result.failure(IllegalStateException("Not signed in"))
        val safeId = sanitizeDocId(combinationId)
        val path = "users/$uid/combinations/$safeId"
        return try {
            userDoc(uid).collection("combinations").document(safeId).update(
                mapOf(
                    "settlementStatus" to settlementStatus,
                    "updatedAt" to FieldValue.serverTimestamp()
                )
            ).await()
            Result.success(Unit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.UPDATE, path)
            Result.failure(e)
        }
    }

    suspend fun recordAgentTask(task: AgentTaskRecord): Result<Unit> {
        val uid = auth.currentUser?.uid ?: return Result.failure(IllegalStateException("Not signed in"))
        val docId = sanitizeDocId("task_${UUID.randomUUID().toString().take(12)}")
        return try {
            userDoc(uid).collection("agent_tasks").document(docId).set(task.toCreateMap()).await()
            Result.success(Unit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.CREATE, "users/$uid/agent_tasks/$docId")
            Result.failure(e)
        }
    }

    suspend fun addAssistantMemory(entry: AssistantMemoryEntry): Result<Unit> {
        val uid = auth.currentUser?.uid ?: return Result.failure(IllegalStateException("Not signed in"))
        val docId = sanitizeDocId("mem_${UUID.randomUUID().toString().take(12)}")
        return try {
            userDoc(uid).collection("assistant_memory").document(docId).set(entry.toCreateMap()).await()
            Result.success(Unit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.CREATE, "users/$uid/assistant_memory/$docId")
            Result.failure(e)
        }
    }

    suspend fun addAssistantMessage(msg: AssistantMessage): Result<String> {
        val uid = auth.currentUser?.uid ?: return Result.failure(IllegalStateException("Not signed in"))
        val docId = sanitizeDocId("msg_${System.currentTimeMillis()}_${UUID.randomUUID().toString().take(6)}")
        return try {
            userDoc(uid).collection("assistant_messages").document(docId).set(msg.toCreateMap()).await()
            Result.success(docId)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.CREATE, "users/$uid/assistant_messages/$docId")
            Result.failure(e)
        }
    }

    suspend fun updateMessageApproval(messageId: String, approvalStatus: String): Result<Unit> {
        val uid = auth.currentUser?.uid ?: return Result.failure(IllegalStateException("Not signed in"))
        val safeId = sanitizeDocId(messageId)
        return try {
            userDoc(uid).collection("assistant_messages").document(safeId)
                .update("approvalStatus", approvalStatus).await()
            Result.success(Unit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.UPDATE, "users/$uid/assistant_messages/$safeId")
            Result.failure(e)
        }
    }

    suspend fun logSystemError(severity: String, sourceComponent: String, diagnosis: String): Result<Unit> {
        val uid = auth.currentUser?.uid ?: return Result.failure(IllegalStateException("Not signed in"))
        val docId = sanitizeDocId("err_${System.currentTimeMillis()}_${UUID.randomUUID().toString().take(6)}")
        return try {
            val record = SystemErrorRecord(
                severity = severity,
                sourceComponent = sourceComponent,
                diagnosis = diagnosis,
                resolutionStatus = "OPEN"
            )
            userDoc(uid).collection("system_errors").document(docId).set(record.toCreateMap()).await()
            Result.success(Unit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.CREATE, "users/$uid/system_errors/$docId")
            Result.failure(e)
        }
    }

    suspend fun resolveSystemError(errorId: String, status: String): Result<Unit> {
        val uid = auth.currentUser?.uid ?: return Result.failure(IllegalStateException("Not signed in"))
        val safeId = sanitizeDocId(errorId)
        return try {
            userDoc(uid).collection("system_errors").document(safeId).update(
                mapOf(
                    "resolutionStatus" to status,
                    "updatedAt" to FieldValue.serverTimestamp()
                )
            ).await()
            Result.success(Unit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.UPDATE, "users/$uid/system_errors/$safeId")
            Result.failure(e)
        }
    }

    suspend fun logAudit(actor: String, action: String, details: String): Result<Unit> {
        val uid = auth.currentUser?.uid ?: return Result.failure(IllegalStateException("Not signed in"))
        val docId = sanitizeDocId("aud_${System.currentTimeMillis()}_${UUID.randomUUID().toString().take(6)}")
        return try {
            val rec = AuditLogRecord(actor = actor, action = action, details = details)
            userDoc(uid).collection("audit_logs").document(docId).set(rec.toCreateMap()).await()
            Result.success(Unit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.CREATE, "users/$uid/audit_logs/$docId")
            Result.failure(e)
        }
    }

    suspend fun saveBacktestRun(run: BacktestRunRecord): Result<String> {
        val uid = auth.currentUser?.uid ?: return Result.failure(IllegalStateException("Not signed in"))
        val docId = sanitizeDocId("bt_${System.currentTimeMillis()}")
        return try {
            userDoc(uid).collection("backtest_runs").document(docId).set(run.toCreateMap()).await()
            Result.success(docId)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.CREATE, "users/$uid/backtest_runs/$docId")
            Result.failure(e)
        }
    }

    suspend fun promoteBacktestRun(runId: String, promoted: Boolean): Result<Unit> {
        val uid = auth.currentUser?.uid ?: return Result.failure(IllegalStateException("Not signed in"))
        val safeId = sanitizeDocId(runId)
        return try {
            userDoc(uid).collection("backtest_runs").document(safeId).update(
                mapOf(
                    "promoted" to promoted,
                    "updatedAt" to FieldValue.serverTimestamp()
                )
            ).await()
            Result.success(Unit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.UPDATE, "users/$uid/backtest_runs/$safeId")
            Result.failure(e)
        }
    }

    private fun sanitizeDocId(raw: String): String {
        val cleaned = raw.replace(Regex("[^a-zA-Z0-9_\\-]"), "_").take(120)
        return cleaned.ifBlank { "doc_${UUID.randomUUID().toString().take(8)}" }
    }
}
