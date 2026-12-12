package com.example.domain.model

import androidx.annotation.Keep
import com.google.firebase.Timestamp
import com.google.firebase.firestore.DocumentId
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.IgnoreExtraProperties
import com.google.firebase.firestore.ServerTimestamp

enum class OperatingMode { AUTONOMOUS, HYBRID, MANUAL }
enum class MarketType(val label: String) {
    OVER_2_5("Over 2.5 Goals"),
    BTTS_YES("BTTS – Yes")
}
enum class VerificationStatus { PENDING_REVIEW, VERIFIED, REJECTED }
enum class SettlementStatus { PENDING, WON, LOST, VOID, POSTPONED, UNVERIFIED }
enum class RiskRating { LOW, MEDIUM, HIGH, ELEVATED }

@Keep
@IgnoreExtraProperties
data class UserWorkspace(
    @DocumentId val id: String = "",
    val userId: String = "",
    val displayName: String = "",
    val email: String = "",
    val role: String = "ADMIN",
    val operatingMode: String = "AUTONOMOUS",
    val timezone: String = "Africa/Kampala",
    val over25Threshold: Double = 0.56,
    val bttsThreshold: Double = 0.55,
    val dailyCombinationTarget: Long = 20L,
    val minOdds: Double = 3.00,
    val maxOdds: Double = 20.00,
    val automationActive: Boolean = true,
    val darkTheme: Boolean = true,
    val activeModelVersion: String = "poisson-dc-v1.2",
    @ServerTimestamp val createdAt: Timestamp? = null,
    @ServerTimestamp val updatedAt: Timestamp? = null
) {
    fun toCreateMap(): Map<String, Any> = mapOf(
        "userId" to userId,
        "displayName" to displayName.take(120),
        "email" to email.take(160),
        "role" to role,
        "operatingMode" to operatingMode,
        "timezone" to timezone.take(64),
        "over25Threshold" to over25Threshold.coerceIn(0.4, 0.95),
        "bttsThreshold" to bttsThreshold.coerceIn(0.4, 0.95),
        "dailyCombinationTarget" to dailyCombinationTarget.coerceIn(1L, 50L),
        "minOdds" to minOdds.coerceIn(1.5, 20.0),
        "maxOdds" to maxOdds.coerceIn(minOdds, 50.0),
        "automationActive" to automationActive,
        "darkTheme" to darkTheme,
        "activeModelVersion" to activeModelVersion.take(40),
        "createdAt" to FieldValue.serverTimestamp(),
        "updatedAt" to FieldValue.serverTimestamp()
    )
}

@Keep
@IgnoreExtraProperties
data class ProviderConfig(
    @DocumentId val id: String = "",
    val providerType: String = "OPENROUTER",
    val name: String = "",
    val endpoint: String = "",
    val enabled: Boolean = true,
    val priority: Long = 1L,
    val maskedKeyHint: String = "unconfigured",
    val status: String = "UNTESTED",
    val lastLatencyMs: Long = 0L,
    val failureCount: Long = 0L,
    val lastError: String? = null,
    @ServerTimestamp val createdAt: Timestamp? = null,
    @ServerTimestamp val updatedAt: Timestamp? = null
) {
    fun toCreateMap(): Map<String, Any> = mapOf(
        "providerType" to providerType.take(40),
        "name" to name.take(80),
        "endpoint" to endpoint.take(300),
        "enabled" to enabled,
        "priority" to priority.coerceIn(1L, 100L),
        "maskedKeyHint" to maskedKeyHint.take(40),
        "status" to status,
        "lastLatencyMs" to lastLatencyMs.coerceAtLeast(0L),
        "failureCount" to failureCount.coerceAtLeast(0L),
        "lastError" to lastError?.take(300),
        "createdAt" to FieldValue.serverTimestamp(),
        "updatedAt" to FieldValue.serverTimestamp()
    ).filterValues { it != null } as Map<String, Any>
}

@Keep
@IgnoreExtraProperties
data class AiModelRecord(
    @DocumentId val id: String = "",
    val providerId: String = "",
    val providerName: String = "",
    val modelIdentifier: String = "",
    val displayName: String = "",
    val freeAvailable: Boolean = false,
    val contextCapacity: Long = 0L,
    val supportsReasoning: Boolean = false,
    val supportsStructuredOutput: Boolean = false,
    val supportsTools: Boolean = false,
    val available: Boolean = true,
    val latencyMs: Long = 0L,
    val assignedAgentId: String? = null,
    val lastTestedStatus: String = "DISCOVERED",
    @ServerTimestamp val createdAt: Timestamp? = null,
    @ServerTimestamp val updatedAt: Timestamp? = null
) {
    fun toCreateMap(): Map<String, Any> = mapOf(
        "providerId" to providerId.take(128),
        "providerName" to providerName.take(80),
        "modelIdentifier" to modelIdentifier.take(160),
        "displayName" to displayName.take(160),
        "freeAvailable" to freeAvailable,
        "contextCapacity" to contextCapacity.coerceAtLeast(0L),
        "supportsReasoning" to supportsReasoning,
        "supportsStructuredOutput" to supportsStructuredOutput,
        "supportsTools" to supportsTools,
        "available" to available,
        "latencyMs" to latencyMs.coerceAtLeast(0L),
        "assignedAgentId" to assignedAgentId?.take(80),
        "lastTestedStatus" to lastTestedStatus.take(40),
        "createdAt" to FieldValue.serverTimestamp(),
        "updatedAt" to FieldValue.serverTimestamp()
    ).filterValues { it != null } as Map<String, Any>
}

@Keep
@IgnoreExtraProperties
data class AiAgentConfig(
    @DocumentId val id: String = "",
    val agentCode: String = "",
    val name: String = "",
    val roleDescription: String = "",
    val enabled: Boolean = true,
    val assignedModelId: String = "gemini-4-carbon (Firebase AI Logic)",
    val fallbackModelId: String = "gemini-3.5-flash-lite (Firebase AI Logic)",
    val lastTaskStatus: String = "READY",
    val tasksCompleted: Long = 0L,
    @ServerTimestamp val createdAt: Timestamp? = null,
    @ServerTimestamp val updatedAt: Timestamp? = null
) {
    fun toCreateMap(): Map<String, Any> = mapOf(
        "agentCode" to agentCode.take(40),
        "name" to name.take(80),
        "roleDescription" to roleDescription.take(300),
        "enabled" to enabled,
        "assignedModelId" to assignedModelId.take(160),
        "fallbackModelId" to fallbackModelId.take(160),
        "lastTaskStatus" to lastTaskStatus.take(40),
        "tasksCompleted" to tasksCompleted.coerceAtLeast(0L),
        "createdAt" to FieldValue.serverTimestamp(),
        "updatedAt" to FieldValue.serverTimestamp()
    )
}

@Keep
@IgnoreExtraProperties
data class FootballFixture(
    @DocumentId val id: String = "",
    val source: String = "",
    val externalMatchId: String = "",
    val competition: String = "",
    val homeTeam: String = "",
    val awayTeam: String = "",
    val kickoffIso: String = "",
    val kickoffEpochMs: Long = 0L,
    val retrievedAtIso: String = "",
    val freshnessMinutes: Long = 0L,
    val matchStatus: String = "SCHEDULED",
    val homeGoals: Long? = null,
    val awayGoals: Long? = null,
    val homeAvgGoalsScored: Double = 0.0,
    val homeAvgGoalsConceded: Double = 0.0,
    val awayAvgGoalsScored: Double = 0.0,
    val awayAvgGoalsConceded: Double = 0.0,
    val leagueAvgGoals: Double = 2.65,
    val homeXg: Double? = null,
    val awayXg: Double? = null,
    val over25Odds: Double? = null,
    val bttsYesOdds: Double? = null,
    val oddsSource: String? = null,
    val oddsAgeMinutes: Long = 0L,
    val sampleSizeMatches: Long = 0L,
    @ServerTimestamp val createdAt: Timestamp? = null,
    @ServerTimestamp val updatedAt: Timestamp? = null
) {
    fun toCreateMap(): Map<String, Any> = mapOf(
        "source" to source.take(80),
        "externalMatchId" to externalMatchId.take(128),
        "competition" to competition.take(120),
        "homeTeam" to homeTeam.take(100),
        "awayTeam" to awayTeam.take(100),
        "kickoffIso" to kickoffIso.take(64),
        "kickoffEpochMs" to kickoffEpochMs.coerceAtLeast(0L),
        "retrievedAtIso" to retrievedAtIso.take(64),
        "freshnessMinutes" to freshnessMinutes.coerceAtLeast(0L),
        "matchStatus" to matchStatus,
        "homeGoals" to homeGoals,
        "awayGoals" to awayGoals,
        "homeAvgGoalsScored" to homeAvgGoalsScored.coerceAtLeast(0.0),
        "homeAvgGoalsConceded" to homeAvgGoalsConceded.coerceAtLeast(0.0),
        "awayAvgGoalsScored" to awayAvgGoalsScored.coerceAtLeast(0.0),
        "awayAvgGoalsConceded" to awayAvgGoalsConceded.coerceAtLeast(0.0),
        "leagueAvgGoals" to leagueAvgGoals.coerceAtLeast(0.1),
        "homeXg" to homeXg?.coerceAtLeast(0.0),
        "awayXg" to awayXg?.coerceAtLeast(0.0),
        "over25Odds" to over25Odds?.takeIf { it >= 1.01 },
        "bttsYesOdds" to bttsYesOdds?.takeIf { it >= 1.01 },
        "oddsSource" to oddsSource?.take(80),
        "oddsAgeMinutes" to oddsAgeMinutes.coerceAtLeast(0L),
        "sampleSizeMatches" to sampleSizeMatches.coerceAtLeast(0L),
        "createdAt" to FieldValue.serverTimestamp(),
        "updatedAt" to FieldValue.serverTimestamp()
    ).filterValues { it != null } as Map<String, Any>
}

@Keep
@IgnoreExtraProperties
data class MatchPrediction(
    @DocumentId val id: String = "",
    val fixtureId: String = "",
    val homeTeam: String = "",
    val awayTeam: String = "",
    val competition: String = "",
    val kickoffIso: String = "",
    val market: String = "OVER_2_5",
    val over25Probability: Double = 0.0,
    val bttsProbability: Double = 0.0,
    val selectedProbability: Double = 0.0,
    val expectedHomeGoals: Double = 0.0,
    val expectedAwayGoals: Double = 0.0,
    val expectedTotalGoals: Double = 0.0,
    val decimalOdds: Double = 1.0,
    val edgeValue: Double = 0.0,
    val confidenceScore: Double = 0.0,
    val modelVersion: String = "poisson-dc-v1.2",
    val dataSource: String = "",
    val supportingEvidence: String = "",
    val contradictoryEvidence: String = "",
    val verificationStatus: String = "PENDING_REVIEW",
    val rejectionReason: String? = null,
    val settlementStatus: String = "PENDING",
    val actualHomeGoals: Long? = null,
    val actualAwayGoals: Long? = null,
    @ServerTimestamp val createdAt: Timestamp? = null,
    @ServerTimestamp val updatedAt: Timestamp? = null
) {
    fun toCreateMap(): Map<String, Any> = mapOf(
        "fixtureId" to fixtureId.take(128),
        "homeTeam" to homeTeam.take(100),
        "awayTeam" to awayTeam.take(100),
        "competition" to competition.take(120),
        "kickoffIso" to kickoffIso.take(64),
        "market" to market,
        "over25Probability" to over25Probability.coerceIn(0.0, 1.0),
        "bttsProbability" to bttsProbability.coerceIn(0.0, 1.0),
        "selectedProbability" to selectedProbability.coerceIn(0.0, 1.0),
        "expectedHomeGoals" to expectedHomeGoals.coerceAtLeast(0.0),
        "expectedAwayGoals" to expectedAwayGoals.coerceAtLeast(0.0),
        "expectedTotalGoals" to expectedTotalGoals.coerceAtLeast(0.0),
        "decimalOdds" to decimalOdds.coerceAtLeast(1.0),
        "edgeValue" to edgeValue,
        "confidenceScore" to confidenceScore.coerceIn(0.0, 1.0),
        "modelVersion" to modelVersion.take(40),
        "dataSource" to dataSource.take(80),
        "supportingEvidence" to supportingEvidence.take(800),
        "contradictoryEvidence" to contradictoryEvidence.take(800),
        "verificationStatus" to verificationStatus,
        "rejectionReason" to rejectionReason?.take(300),
        "settlementStatus" to settlementStatus,
        "actualHomeGoals" to actualHomeGoals,
        "actualAwayGoals" to actualAwayGoals,
        "createdAt" to FieldValue.serverTimestamp(),
        "updatedAt" to FieldValue.serverTimestamp()
    ).filterValues { it != null } as Map<String, Any>
}

@Keep
@IgnoreExtraProperties
data class CombinationSelection(
    val predictionId: String = "",
    val fixtureId: String = "",
    val matchLabel: String = "",
    val competition: String = "",
    val kickoffIso: String = "",
    val market: String = "",
    val decimalOdds: Double = 1.0,
    val probability: Double = 0.0
) {
    fun toMap(): Map<String, Any> = mapOf(
        "predictionId" to predictionId,
        "fixtureId" to fixtureId,
        "matchLabel" to matchLabel,
        "competition" to competition,
        "kickoffIso" to kickoffIso,
        "market" to market,
        "decimalOdds" to decimalOdds,
        "probability" to probability
    )
}

@Keep
@IgnoreExtraProperties
data class OddsCombination(
    @DocumentId val id: String = "",
    val targetGroup: String = "",
    val rangeGroup: String = "",
    val combinedOdds: Double = 1.0,
    val jointProbability: Double = 0.0,
    val riskRating: String = "MEDIUM",
    val verificationStatus: String = "VERIFIED",
    val settlementStatus: String = "PENDING",
    val selectionCount: Long = 1L,
    val selections: List<Map<String, Any>> = emptyList(),
    val bookmakerSource: String = "",
    val oddsTimestampIso: String = "",
    @ServerTimestamp val createdAt: Timestamp? = null,
    @ServerTimestamp val updatedAt: Timestamp? = null
) {
    fun parsedSelections(): List<CombinationSelection> = selections.map { raw ->
        CombinationSelection(
            predictionId = raw["predictionId"] as? String ?: "",
            fixtureId = raw["fixtureId"] as? String ?: "",
            matchLabel = raw["matchLabel"] as? String ?: "",
            competition = raw["competition"] as? String ?: "",
            kickoffIso = raw["kickoffIso"] as? String ?: "",
            market = raw["market"] as? String ?: "",
            decimalOdds = (raw["decimalOdds"] as? Number)?.toDouble() ?: 1.0,
            probability = (raw["probability"] as? Number)?.toDouble() ?: 0.0
        )
    }

    fun toCreateMap(): Map<String, Any> = mapOf(
        "targetGroup" to targetGroup.take(40),
        "rangeGroup" to rangeGroup.take(40),
        "combinedOdds" to combinedOdds.coerceAtLeast(1.01),
        "jointProbability" to jointProbability.coerceIn(0.0, 1.0),
        "riskRating" to riskRating,
        "verificationStatus" to verificationStatus,
        "settlementStatus" to settlementStatus,
        "selectionCount" to selectionCount.coerceIn(1L, 15L),
        "selections" to selections.take(15),
        "bookmakerSource" to bookmakerSource.take(80),
        "oddsTimestampIso" to oddsTimestampIso.take(64),
        "createdAt" to FieldValue.serverTimestamp(),
        "updatedAt" to FieldValue.serverTimestamp()
    )
}

@Keep
@IgnoreExtraProperties
data class AgentTaskRecord(
    @DocumentId val id: String = "",
    val pipelineRunId: String = "",
    val agentId: String = "",
    val stage: String = "",
    val inputRefs: String = "",
    val outputSummary: String = "",
    val confidence: Double = 0.0,
    val evidenceRefs: String = "",
    val executionStatus: String = "COMPLETED",
    @ServerTimestamp val createdAt: Timestamp? = null
) {
    fun toCreateMap(): Map<String, Any> = mapOf(
        "pipelineRunId" to pipelineRunId.take(128),
        "agentId" to agentId.take(64),
        "stage" to stage.take(64),
        "inputRefs" to inputRefs.take(500),
        "outputSummary" to outputSummary.take(1500),
        "confidence" to confidence.coerceIn(0.0, 1.0),
        "evidenceRefs" to evidenceRefs.take(500),
        "executionStatus" to executionStatus,
        "createdAt" to FieldValue.serverTimestamp()
    )
}

@Keep
@IgnoreExtraProperties
data class AssistantMemoryEntry(
    @DocumentId val id: String = "",
    val category: String = "DECISION",
    val temporalScope: String = "LIVE",
    val summary: String = "",
    val relatedEntityId: String? = null,
    @ServerTimestamp val createdAt: Timestamp? = null
) {
    fun toCreateMap(): Map<String, Any> = mapOf(
        "category" to category,
        "temporalScope" to temporalScope,
        "summary" to summary.take(1500),
        "relatedEntityId" to relatedEntityId?.take(128),
        "createdAt" to FieldValue.serverTimestamp()
    ).filterValues { it != null } as Map<String, Any>
}

@Keep
@IgnoreExtraProperties
data class AssistantMessage(
    @DocumentId val id: String = "",
    val role: String = "USER",
    val content: String = "",
    val requiresApproval: Boolean = false,
    val approvalAction: String? = null,
    val approvalStatus: String = "NONE",
    @ServerTimestamp val createdAt: Timestamp? = null
) {
    fun toCreateMap(): Map<String, Any> = mapOf(
        "role" to role,
        "content" to content.take(8000),
        "requiresApproval" to requiresApproval,
        "approvalAction" to approvalAction?.take(200),
        "approvalStatus" to approvalStatus,
        "createdAt" to FieldValue.serverTimestamp()
    ).filterValues { it != null } as Map<String, Any>
}

@Keep
@IgnoreExtraProperties
data class SystemErrorRecord(
    @DocumentId val id: String = "",
    val severity: String = "ERROR",
    val sourceComponent: String = "",
    val diagnosis: String = "",
    val resolutionStatus: String = "OPEN",
    @ServerTimestamp val createdAt: Timestamp? = null,
    @ServerTimestamp val updatedAt: Timestamp? = null
) {
    fun toCreateMap(): Map<String, Any> = mapOf(
        "severity" to severity,
        "sourceComponent" to sourceComponent.take(120),
        "diagnosis" to diagnosis.take(1000),
        "resolutionStatus" to resolutionStatus,
        "createdAt" to FieldValue.serverTimestamp(),
        "updatedAt" to FieldValue.serverTimestamp()
    )
}

@Keep
@IgnoreExtraProperties
data class AuditLogRecord(
    @DocumentId val id: String = "",
    val actor: String = "",
    val action: String = "",
    val details: String = "",
    @ServerTimestamp val createdAt: Timestamp? = null
) {
    fun toCreateMap(): Map<String, Any> = mapOf(
        "actor" to actor.take(120),
        "action" to action.take(160),
        "details" to details.take(1000),
        "createdAt" to FieldValue.serverTimestamp()
    )
}

@Keep
@IgnoreExtraProperties
data class BacktestRunRecord(
    @DocumentId val id: String = "",
    val modelVersion: String = "poisson-dc-v1.2",
    val sampleCount: Long = 0L,
    val accuracy: Double = 0.0,
    val precision: Double = 0.0,
    val recall: Double = 0.0,
    val brierScore: Double = 0.0,
    val logLoss: Double = 0.0,
    val roiPercent: Double = 0.0,
    val maxDrawdownPercent: Double = 0.0,
    val recommendedOver25Threshold: Double = 0.56,
    val recommendedBttsThreshold: Double = 0.55,
    val promoted: Boolean = false,
    val notes: String = "",
    @ServerTimestamp val createdAt: Timestamp? = null,
    @ServerTimestamp val updatedAt: Timestamp? = null
) {
    fun toCreateMap(): Map<String, Any> = mapOf(
        "modelVersion" to modelVersion.take(40),
        "sampleCount" to sampleCount.coerceAtLeast(0L),
        "accuracy" to accuracy,
        "precision" to precision,
        "recall" to recall,
        "brierScore" to brierScore,
        "logLoss" to logLoss,
        "roiPercent" to roiPercent,
        "maxDrawdownPercent" to maxDrawdownPercent,
        "recommendedOver25Threshold" to recommendedOver25Threshold,
        "recommendedBttsThreshold" to recommendedBttsThreshold,
        "promoted" to promoted,
        "notes" to notes.take(1000),
        "createdAt" to FieldValue.serverTimestamp(),
        "updatedAt" to FieldValue.serverTimestamp()
    )
}
