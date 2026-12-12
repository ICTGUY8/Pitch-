package com.example.data.remote

import android.util.Log
import com.example.domain.model.AiModelRecord
import com.example.domain.model.ProviderConfig
import com.google.firebase.Firebase
import com.google.firebase.ai.GenerativeModel
import com.google.firebase.ai.ai
import com.google.firebase.ai.type.Content
import com.google.firebase.ai.type.QuotaExceededException
import com.google.firebase.ai.type.RequestTimeoutException
import com.google.firebase.ai.type.ServerException
import com.google.firebase.ai.type.ThinkingLevel
import com.google.firebase.ai.type.content
import com.google.firebase.ai.type.generationConfig
import com.google.firebase.ai.type.thinkingConfig
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.TimeoutCancellationException
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeout
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.TimeUnit

data class ProviderDiscoveryResult(
    val success: Boolean,
    val latencyMs: Long,
    val models: List<AiModelRecord> = emptyList(),
    val errorMessage: String? = null
)

data class AiCompletionResult(
    val success: Boolean,
    val text: String,
    val modelUsed: String,
    val latencyMs: Long,
    val usedFallback: Boolean = false,
    val errorMessage: String? = null
)

/**
 * Unified AI Provider Gateway supporting:
 * 1. Firebase AI Logic (gemini-4-hydrogen with ThinkingLevel.MEDIUM/LOW and
 *    gemini-3.5-flash-lite with ThinkingLevel.MINIMAL failover).
 * 2. OpenRouter live /models discovery & Free-Model-Only enforcement.
 * 3. Groq, NVIDIA NIM, Ollama, and OpenAI-compatible provider adapters.
 */
class AiProviderGateway {

    private val httpClient: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(35, TimeUnit.SECONDS)
            .build()
    }

    // Lazy Firebase AI Logic models — never evaluated at class construction time.
    private val highThinkingModel: GenerativeModel by lazy {
        Firebase.ai.generativeModel(
            modelName = "gemini-4-hydrogen",
            generationConfig = generationConfig {
                thinkingConfig = thinkingConfig {
                    thinkingLevel = ThinkingLevel.MEDIUM
                }
            },
            systemInstruction = content {
                text(
                    "You are PitchIQ's Autonomous AI Operations & Multi-Agent Intelligence Engine. " +
                        "Never fabricate fixtures, statistics, bookmaker odds, or accuracy. " +
                        "The mathematical Dixon-Coles Poisson engine is authoritative for probabilities. " +
                        "Always distinguish historical settled records from live upcoming fixtures."
                )
            }
        )
    }

    private val fastGeminiModel: GenerativeModel by lazy {
        Firebase.ai.generativeModel(
            modelName = "gemini-4-hydrogen",
            generationConfig = generationConfig {
                thinkingConfig = thinkingConfig {
                    thinkingLevel = ThinkingLevel.LOW
                }
            }
        )
    }

    private val fallbackGeminiModel: GenerativeModel by lazy {
        Firebase.ai.generativeModel(
            modelName = "gemini-3.5-flash-lite",
            generationConfig = generationConfig {
                thinkingConfig = thinkingConfig {
                    thinkingLevel = ThinkingLevel.MINIMAL
                }
            },
            systemInstruction = content {
                text(
                    "You are PitchIQ's Autonomous AI Operations & Multi-Agent Intelligence Engine. " +
                        "Never fabricate fixtures, statistics, bookmaker odds, or accuracy. " +
                        "The mathematical Dixon-Coles Poisson engine is authoritative for probabilities."
                )
            }
        )
    }

    private fun isTransientAiFailure(e: Exception): Boolean {
        if (e is RequestTimeoutException || e is QuotaExceededException) return true
        if (e is ServerException) {
            val msg = e.message.orEmpty().lowercase()
            if ("app check" in msg || NON_TRANSIENT_HTTP_REGEX.containsMatchIn(msg)) return false
            return TRANSIENT_HTTP_REGEX.containsMatchIn(msg) ||
                TRANSIENT_PHRASES.any { it in msg }
        }
        return false
    }

    suspend fun streamHighThinkingResponse(
        prompt: String,
        history: List<Content> = emptyList(),
        openRouterProvider: ProviderConfig? = null,
        openRouterApiKey: String? = null,
        verifiedFreeModels: List<AiModelRecord> = emptyList(),
        onPartialChunk: (String) -> Unit
    ): AiCompletionResult {
        val start = System.currentTimeMillis()
        var usedFallback = false
        var modelUsed = "gemini-4-hydrogen (Thinking)"
        try {
            val fullText = try {
                withTimeout(HIGH_THINKING_TIMEOUT_MS) {
                    collectStream(highThinkingModel, prompt, history, onPartialChunk)
                }
            } catch (e: TimeoutCancellationException) {
                currentCoroutineContext().ensureActive()
                Log.w(TAG, "Primary Gemini model timed out; failing over to flash-lite", e)
                usedFallback = true
                modelUsed = "gemini-3.5-flash-lite (Fallback)"
                withTimeout(FALLBACK_TIMEOUT_MS) {
                    collectStream(fallbackGeminiModel, prompt, history, onPartialChunk)
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                if (!isTransientAiFailure(e)) throw e
                Log.w(TAG, "Primary Gemini model hit transient failure; failing over to flash-lite", e)
                usedFallback = true
                modelUsed = "gemini-3.5-flash-lite (Fallback)"
                withTimeout(FALLBACK_TIMEOUT_MS) {
                    collectStream(fallbackGeminiModel, prompt, history, onPartialChunk)
                }
            }
            val elapsed = System.currentTimeMillis() - start
            return if (fullText.isNotBlank()) {
                AiCompletionResult(
                    success = true,
                    text = fullText,
                    modelUsed = modelUsed,
                    latencyMs = elapsed,
                    usedFallback = usedFallback
                )
            } else {
                AiCompletionResult(
                    success = false,
                    text = "",
                    modelUsed = modelUsed,
                    latencyMs = elapsed,
                    usedFallback = usedFallback,
                    errorMessage = "Model returned an empty response."
                )
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Log.e(TAG, "Firebase AI Logic error, checking free OpenRouter fallback", e)
            val freeModel = verifiedFreeModels
                .filter { it.freeAvailable && it.available }
                .sortedByDescending { it.contextCapacity }
                .firstOrNull()
            if (openRouterProvider != null && !openRouterApiKey.isNullOrBlank() && freeModel != null) {
                val orFallback = withContext(Dispatchers.IO) {
                    invokeExternalFreeChat(
                        provider = openRouterProvider,
                        model = freeModel,
                        apiKey = openRouterApiKey,
                        prompt = prompt,
                        maxTokens = 450
                    )
                }
                if (orFallback.success) {
                    onPartialChunk(orFallback.text)
                    return orFallback.copy(
                        usedFallback = true,
                        latencyMs = System.currentTimeMillis() - start
                    )
                }
            }
            val errMsg = if (e is TimeoutCancellationException) {
                "AI thinking request timed out. Try again or configure a free OpenRouter fallback."
            } else {
                e.localizedMessage ?: "Firebase AI Logic request failed."
            }
            return AiCompletionResult(
                success = false,
                text = "",
                modelUsed = modelUsed,
                latencyMs = System.currentTimeMillis() - start,
                usedFallback = usedFallback,
                errorMessage = errMsg
            )
        }
    }

    private suspend fun collectStream(
        model: GenerativeModel,
        prompt: String,
        history: List<Content>,
        onPartialChunk: (String) -> Unit
    ): String {
        val sb = StringBuilder()
        val flow = if (history.isEmpty()) {
            model.generateContentStream(prompt)
        } else {
            model.startChat(history = history).sendMessageStream(prompt)
        }
        flow.collect { chunk ->
            val delta = chunk.text
            if (!delta.isNullOrEmpty()) {
                sb.append(delta)
                onPartialChunk(sb.toString())
            }
        }
        return sb.toString()
    }

    suspend fun testGeminiAppCheck(): AiCompletionResult {
        val start = System.currentTimeMillis()
        return try {
            val response = withTimeout(15_000L) {
                fastGeminiModel.generateContent("Reply with OK if operational.")
            }
            val text = response.text.orEmpty()
            AiCompletionResult(
                success = text.isNotBlank(),
                text = text,
                modelUsed = "gemini-4-hydrogen",
                latencyMs = System.currentTimeMillis() - start
            )
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Log.e(TAG, "Gemini App Check test failed", e)
            AiCompletionResult(
                success = false,
                text = "",
                modelUsed = "gemini-4-hydrogen",
                latencyMs = System.currentTimeMillis() - start,
                errorMessage = e.localizedMessage ?: "Gemini test failed"
            )
        }
    }

    /**
     * Queries real provider discovery endpoints and enforces Free-Model-Only classification.
     * OpenRouter `/models` is public and returns real prompt/completion pricing.
     */
    suspend fun discoverModels(provider: ProviderConfig, apiKey: String?): ProviderDiscoveryResult =
        withContext(Dispatchers.IO) {
            val start = System.currentTimeMillis()
            try {
                when (provider.providerType) {
                    "GEMINI" -> {
                        val ping = testGeminiAppCheck()
                        ProviderDiscoveryResult(
                            success = ping.success,
                            latencyMs = ping.latencyMs,
                            models = com.example.domain.model.DefaultCatalogs.defaultGeminiModels()
                                .map { it.second.copy(latencyMs = ping.latencyMs) },
                            errorMessage = ping.errorMessage
                        )
                    }
                    "OPENROUTER" -> discoverOpenRouterModels(provider, apiKey, start)
                    "OLLAMA" -> discoverOllamaModels(provider, start)
                    else -> discoverOpenAiCompatModels(provider, apiKey, start)
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                Log.e(TAG, "Provider discovery failed for ${provider.name}", e)
                ProviderDiscoveryResult(
                    success = false,
                    latencyMs = System.currentTimeMillis() - start,
                    errorMessage = e.localizedMessage ?: "Network error during model discovery"
                )
            }
        }

    private fun discoverOpenRouterModels(
        provider: ProviderConfig,
        apiKey: String?,
        startMs: Long
    ): ProviderDiscoveryResult {
        val base = provider.endpoint.trimEnd('/')
        val reqBuilder = Request.Builder()
            .url("$base/models")
            .get()
        if (!apiKey.isNullOrBlank()) {
            reqBuilder.header("Authorization", "Bearer $apiKey")
        }
        httpClient.newCall(reqBuilder.build()).execute().use { resp ->
            val latency = System.currentTimeMillis() - startMs
            val bodyStr = resp.body?.string().orEmpty()
            if (!resp.isSuccessful) {
                return ProviderDiscoveryResult(
                    success = false,
                    latencyMs = latency,
                    errorMessage = "OpenRouter HTTP ${resp.code}: ${bodyStr.take(180)}"
                )
            }
            val json = JSONObject(bodyStr)
            val data = json.optJSONArray("data") ?: JSONArray()
            val models = mutableListOf<AiModelRecord>()
            for (i in 0 until data.length()) {
                val item = data.getJSONObject(i)
                val id = item.optString("id")
                val name = item.optString("name", id)
                val contextLen = item.optLong("context_length", 0L)
                val pricing = item.optJSONObject("pricing")
                val promptPrice = pricing?.optString("prompt")?.toDoubleOrNull() ?: -1.0
                val completionPrice = pricing?.optString("completion")?.toDoubleOrNull() ?: -1.0
                // Strict Free-Model-Only verification: verify pricing == 0.0 (never trust name alone)
                val verifiedFree = (promptPrice == 0.0 && completionPrice == 0.0)
                val supportedParams = item.optJSONArray("supported_parameters")
                var tools = false
                var structured = false
                var reasoning = false
                if (supportedParams != null) {
                    for (pIdx in 0 until supportedParams.length()) {
                        when (supportedParams.optString(pIdx)) {
                            "tools" -> tools = true
                            "structured_outputs", "response_format" -> structured = true
                            "reasoning", "include_reasoning" -> reasoning = true
                        }
                    }
                }
                if (verifiedFree || models.size < 40) {
                    models.add(
                        AiModelRecord(
                            providerId = provider.id.ifBlank { "openrouter" },
                            providerName = provider.name,
                            modelIdentifier = id,
                            displayName = name,
                            freeAvailable = verifiedFree,
                            contextCapacity = contextLen,
                            supportsReasoning = reasoning,
                            supportsStructuredOutput = structured,
                            supportsTools = tools,
                            available = true,
                            latencyMs = latency,
                            lastTestedStatus = if (verifiedFree) "VERIFIED_FREE" else "PAID_BLOCKED"
                        )
                    )
                }
            }
            // Sort free models first
            val sorted = models.sortedWith(
                compareByDescending<AiModelRecord> { it.freeAvailable }
                    .thenByDescending { it.contextCapacity }
            ).take(45)
            return ProviderDiscoveryResult(
                success = true,
                latencyMs = latency,
                models = sorted
            )
        }
    }

    private fun discoverOllamaModels(provider: ProviderConfig, startMs: Long): ProviderDiscoveryResult {
        val base = provider.endpoint.trimEnd('/')
        val request = Request.Builder().url("$base/tags").get().build()
        httpClient.newCall(request).execute().use { resp ->
            val latency = System.currentTimeMillis() - startMs
            val bodyStr = resp.body?.string().orEmpty()
            if (!resp.isSuccessful) {
                return ProviderDiscoveryResult(
                    success = false,
                    latencyMs = latency,
                    errorMessage = "Ollama HTTP ${resp.code}: ${bodyStr.take(180)}"
                )
            }
            val arr = JSONObject(bodyStr).optJSONArray("models") ?: JSONArray()
            val list = (0 until arr.length()).map { idx ->
                val obj = arr.getJSONObject(idx)
                val modelName = obj.optString("name")
                AiModelRecord(
                    providerId = provider.id.ifBlank { "ollama" },
                    providerName = provider.name,
                    modelIdentifier = modelName,
                    displayName = modelName,
                    freeAvailable = true,
                    contextCapacity = 8192L,
                    supportsReasoning = false,
                    supportsStructuredOutput = true,
                    supportsTools = false,
                    available = true,
                    latencyMs = latency,
                    lastTestedStatus = "LOCAL_FREE"
                )
            }
            return ProviderDiscoveryResult(success = true, latencyMs = latency, models = list)
        }
    }

    private fun discoverOpenAiCompatModels(
        provider: ProviderConfig,
        apiKey: String?,
        startMs: Long
    ): ProviderDiscoveryResult {
        if (apiKey.isNullOrBlank()) {
            return ProviderDiscoveryResult(
                success = false,
                latencyMs = 0L,
                errorMessage = "API key required for ${provider.name}. Add encrypted key first."
            )
        }
        val base = provider.endpoint.trimEnd('/')
        val request = Request.Builder()
            .url("$base/models")
            .header("Authorization", "Bearer $apiKey")
            .get()
            .build()
        httpClient.newCall(request).execute().use { resp ->
            val latency = System.currentTimeMillis() - startMs
            val bodyStr = resp.body?.string().orEmpty()
            if (!resp.isSuccessful) {
                return ProviderDiscoveryResult(
                    success = false,
                    latencyMs = latency,
                    errorMessage = "${provider.name} HTTP ${resp.code}: ${bodyStr.take(180)}"
                )
            }
            val arr = JSONObject(bodyStr).optJSONArray("data") ?: JSONArray()
            val isFreeTierProvider = provider.providerType in setOf("GROQ", "NVIDIA")
            val list = (0 until minOf(arr.length(), 30)).map { idx ->
                val obj = arr.getJSONObject(idx)
                val id = obj.optString("id")
                AiModelRecord(
                    providerId = provider.id.ifBlank { provider.providerType.lowercase() },
                    providerName = provider.name,
                    modelIdentifier = id,
                    displayName = id,
                    freeAvailable = isFreeTierProvider || id.endsWith(":free"),
                    contextCapacity = obj.optLong("context_window", 8192L),
                    supportsReasoning = "r1" in id.lowercase() || "reason" in id.lowercase(),
                    supportsStructuredOutput = true,
                    supportsTools = true,
                    available = true,
                    latencyMs = latency,
                    lastTestedStatus = if (isFreeTierProvider || id.endsWith(":free")) "FREE_TIER" else "PAID_BLOCKED"
                )
            }
            return ProviderDiscoveryResult(success = true, latencyMs = latency, models = list)
        }
    }

    /**
     * Executes a single test prompt against an external OpenAI-compatible / OpenRouter FREE model.
     * Strictly rejects paid models!
     */
    suspend fun testExternalFreeModel(
        provider: ProviderConfig,
        model: AiModelRecord,
        apiKey: String?
    ): AiCompletionResult = withContext(Dispatchers.IO) {
        if (!model.freeAvailable) {
            return@withContext AiCompletionResult(
                success = false,
                text = "",
                modelUsed = model.modelIdentifier,
                latencyMs = 0L,
                errorMessage = "POLICY BLOCK: ${model.modelIdentifier} is a paid model. Free-model-only policy enforced."
            )
        }
        if (provider.providerType == "GEMINI") {
            return@withContext testGeminiAppCheck()
        }
        if (apiKey.isNullOrBlank() && provider.providerType != "OLLAMA") {
            return@withContext AiCompletionResult(
                success = false,
                text = "",
                modelUsed = model.modelIdentifier,
                latencyMs = 0L,
                errorMessage = "Missing API key for ${provider.name}. Configure encrypted key in Provider Manager."
            )
        }
        val start = System.currentTimeMillis()
        try {
            val base = provider.endpoint.trimEnd('/')
            val payload = JSONObject().apply {
                put("model", model.modelIdentifier)
                put("messages", JSONArray().put(JSONObject().apply {
                    put("role", "user")
                    put("content", "Respond with exactly: READY")
                }))
                put("max_tokens", 16)
            }.toString()
            val req = Request.Builder()
                .url("$base/chat/completions")
                .apply {
                    if (!apiKey.isNullOrBlank()) header("Authorization", "Bearer $apiKey")
                }
                .post(payload.toRequestBody("application/json".toMediaType()))
                .build()
            httpClient.newCall(req).execute().use { resp ->
                val latency = System.currentTimeMillis() - start
                val body = resp.body?.string().orEmpty()
                if (!resp.isSuccessful) {
                    return@withContext AiCompletionResult(
                        success = false,
                        text = "",
                        modelUsed = model.modelIdentifier,
                        latencyMs = latency,
                        errorMessage = "HTTP ${resp.code}: ${body.take(180)}"
                    )
                }
                val contentText = JSONObject(body)
                    .optJSONArray("choices")
                    ?.optJSONObject(0)
                    ?.optJSONObject("message")
                    ?.optString("content")
                    .orEmpty()
                AiCompletionResult(
                    success = contentText.isNotBlank(),
                    text = contentText,
                    modelUsed = model.modelIdentifier,
                    latencyMs = latency
                )
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            AiCompletionResult(
                success = false,
                text = "",
                modelUsed = model.modelIdentifier,
                latencyMs = System.currentTimeMillis() - start,
                errorMessage = e.localizedMessage ?: "Model test failed"
            )
        }
    }

    /**
     * Hybrid Gemini (App Check) + OpenRouter Free-Model Critic execution for the 12-Agent Pipeline.
     * Enforces Free-Model-Only policy on external calls and never overrides mathematical Poisson probabilities.
     */
    suspend fun runHybridAgentSynthesis(
        candidatesSummary: String,
        openRouterProvider: ProviderConfig?,
        openRouterApiKey: String?,
        verifiedFreeModels: List<AiModelRecord>
    ): AiCompletionResult = withContext(Dispatchers.IO) {
        val start = System.currentTimeMillis()
        val prompt = """
            You are PitchIQ's Independent Critic & Risk Judge (Agents 08 & 10).
            Mathematical Dixon-Coles probabilities are final and authoritative. Do NOT alter odds or probabilities.
            Review the following pre-kickoff Over 2.5 Goals & BTTS candidates and give a concise 2-sentence risk & quality verdict:
            $candidatesSummary
        """.trimIndent()

        // Step 1: Primary Gemini App Check reasoning
        val geminiResult = try {
            val resp = withTimeout(18_000L) {
                fastGeminiModel.generateContent(prompt)
            }
            val text = resp.text.orEmpty().trim()
            AiCompletionResult(
                success = text.isNotBlank(),
                text = text,
                modelUsed = "gemini-4-hydrogen (App Check)",
                latencyMs = System.currentTimeMillis() - start
            )
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            AiCompletionResult(
                success = false,
                text = "",
                modelUsed = "gemini-4-hydrogen",
                latencyMs = System.currentTimeMillis() - start,
                errorMessage = e.localizedMessage
            )
        }

        // Step 2: OpenRouter Verified-Free Co-Analyst / Failover (never paid!)
        val freeModel = verifiedFreeModels
            .filter { it.freeAvailable && it.available }
            .sortedWith(compareByDescending<AiModelRecord> { it.supportsReasoning }.thenByDescending { it.contextCapacity })
            .firstOrNull()

        if (openRouterProvider != null && !openRouterApiKey.isNullOrBlank() && freeModel != null) {
            val orRes = invokeExternalFreeChat(
                provider = openRouterProvider,
                model = freeModel,
                apiKey = openRouterApiKey,
                prompt = prompt
            )
            if (orRes.success) {
                val combined = if (geminiResult.success) {
                    "Gemini: ${geminiResult.text.take(260)} | OpenRouter (${freeModel.modelIdentifier}): ${orRes.text.take(240)}"
                } else {
                    "OpenRouter Failover (${freeModel.modelIdentifier}): ${orRes.text.take(360)}"
                }
                return@withContext AiCompletionResult(
                    success = true,
                    text = combined,
                    modelUsed = if (geminiResult.success) "Hybrid: Gemini + ${freeModel.modelIdentifier}" else freeModel.modelIdentifier,
                    latencyMs = System.currentTimeMillis() - start,
                    usedFallback = !geminiResult.success
                )
            }
        }

        if (geminiResult.success) return@withContext geminiResult

        AiCompletionResult(
            success = false,
            text = "Deterministic statistical & QA rules verified all selections (AI synthesis offline).",
            modelUsed = "Deterministic QA Fallback",
            latencyMs = System.currentTimeMillis() - start,
            usedFallback = true,
            errorMessage = geminiResult.errorMessage
        )
    }

    private fun invokeExternalFreeChat(
        provider: ProviderConfig,
        model: AiModelRecord,
        apiKey: String,
        prompt: String,
        maxTokens: Int = 180
    ): AiCompletionResult {
        if (!model.freeAvailable) {
            return AiCompletionResult(
                success = false,
                text = "",
                modelUsed = model.modelIdentifier,
                latencyMs = 0L,
                errorMessage = "Blocked paid model ${model.modelIdentifier}"
            )
        }
        val start = System.currentTimeMillis()
        return try {
            val base = provider.endpoint.trimEnd('/')
            val payload = JSONObject().apply {
                put("model", model.modelIdentifier)
                put("messages", JSONArray().put(JSONObject().apply {
                    put("role", "user")
                    put("content", prompt)
                }))
                put("max_tokens", maxTokens)
            }.toString()
            val req = Request.Builder()
                .url("$base/chat/completions")
                .header("Authorization", "Bearer $apiKey")
                .post(payload.toRequestBody("application/json".toMediaType()))
                .build()
            httpClient.newCall(req).execute().use { resp ->
                val latency = System.currentTimeMillis() - start
                val body = resp.body?.string().orEmpty()
                if (!resp.isSuccessful) {
                    return AiCompletionResult(
                        success = false,
                        text = "",
                        modelUsed = model.modelIdentifier,
                        latencyMs = latency,
                        errorMessage = "HTTP ${resp.code}: ${body.take(140)}"
                    )
                }
                val contentText = JSONObject(body)
                    .optJSONArray("choices")
                    ?.optJSONObject(0)
                    ?.optJSONObject("message")
                    ?.optString("content")
                    .orEmpty()
                AiCompletionResult(
                    success = contentText.isNotBlank(),
                    text = contentText.trim(),
                    modelUsed = model.modelIdentifier,
                    latencyMs = latency
                )
            }
        } catch (e: Exception) {
            AiCompletionResult(
                success = false,
                text = "",
                modelUsed = model.modelIdentifier,
                latencyMs = System.currentTimeMillis() - start,
                errorMessage = e.localizedMessage
            )
        }
    }

    companion object {
        private const val TAG = "AiProviderGateway"
        private const val HIGH_THINKING_TIMEOUT_MS = 35_000L
        private const val FALLBACK_TIMEOUT_MS = 25_000L
        private val TRANSIENT_HTTP_REGEX = Regex("\\b(?:429|503|504)\\b")
        private val NON_TRANSIENT_HTTP_REGEX = Regex("\\b(?:400|401|403)\\b")
        private val TRANSIENT_PHRASES = listOf(
            "unavailable", "overloaded", "high demand",
            "resource exhausted", "resource_exhausted",
            "quota", "rate limit", "too many requests", "deadline exceeded"
        )
    }
}
