package com.example.domain.model

object DefaultCatalogs {

    fun defaultProviders(): List<Pair<String, ProviderConfig>> {
        val openRouterEnv = com.example.security.SecureKeyVault.buildConfigSecretFor("OPENROUTER") != null
        val fdEnv = com.example.security.SecureKeyVault.buildConfigSecretFor("FOOTBALL_DATA") != null
        val afEnv = com.example.security.SecureKeyVault.buildConfigSecretFor("API_FOOTBALL") != null
        val oddsEnv = com.example.security.SecureKeyVault.buildConfigSecretFor("THE_ODDS_API") != null

        return listOf(
            "openrouter" to ProviderConfig(
                providerType = "OPENROUTER",
                name = "OpenRouter (Primary Gateway)",
                endpoint = "https://openrouter.ai/api/v1",
                enabled = true,
                priority = 1L,
                maskedKeyHint = if (openRouterEnv) "SecretsPanel" else "public-discovery",
                status = "CONNECTED"
            ),
            "firebase_gemini" to ProviderConfig(
                providerType = "GEMINI",
                name = "Google Gemini (App Check)",
                endpoint = "firebase-ai-logic://gemini-4-hydrogen",
                enabled = true,
                priority = 2L,
                maskedKeyHint = "AppCheck-Verified",
                status = "CONNECTED"
            ),
            "groq" to ProviderConfig(
                providerType = "GROQ",
                name = "Groq Cloud",
                endpoint = "https://api.groq.com/openai/v1",
                enabled = false,
                priority = 3L,
                maskedKeyHint = "unconfigured",
                status = "MISSING_KEY"
            ),
            "nvidia" to ProviderConfig(
                providerType = "NVIDIA",
                name = "NVIDIA NIM",
                endpoint = "https://integrate.api.nvidia.com/v1",
                enabled = false,
                priority = 4L,
                maskedKeyHint = "unconfigured",
                status = "MISSING_KEY"
            ),
            "ollama" to ProviderConfig(
                providerType = "OLLAMA",
                name = "Ollama Local / Remote",
                endpoint = "http://10.0.2.2:11434/api",
                enabled = false,
                priority = 5L,
                maskedKeyHint = "local-no-key",
                status = "UNTESTED"
            ),
            "football_data_org" to ProviderConfig(
                providerType = "FOOTBALL_DATA",
                name = "football-data.org v4",
                endpoint = "https://api.football-data.org/v4",
                enabled = true,
                priority = 10L,
                maskedKeyHint = if (fdEnv) "SecretsPanel" else "unconfigured",
                status = if (fdEnv) "UNTESTED" else "MISSING_KEY"
            ),
            "api_football" to ProviderConfig(
                providerType = "API_FOOTBALL",
                name = "API-Football v3",
                endpoint = "https://v3.football.api-sports.io",
                enabled = afEnv,
                priority = 11L,
                maskedKeyHint = if (afEnv) "SecretsPanel" else "unconfigured",
                status = if (afEnv) "UNTESTED" else "MISSING_KEY"
            ),
            "the_odds_api" to ProviderConfig(
                providerType = "THE_ODDS_API",
                name = "The Odds API v4",
                endpoint = "https://api.the-odds-api.com/v4",
                enabled = oddsEnv,
                priority = 12L,
                maskedKeyHint = if (oddsEnv) "SecretsPanel" else "unconfigured",
                status = if (oddsEnv) "UNTESTED" else "MISSING_KEY"
            )
        )
    }

    fun defaultAgents(): List<Pair<String, AiAgentConfig>> = listOf(
        "agent_01" to AiAgentConfig(
            agentCode = "AGENT_01",
            name = "Chief Coordinator",
            roleDescription = "Coordinates all 12 specialist agents, resolves conflicts, prevents duplicate work, and compiles operational reports.",
            assignedModelId = "gemini-4-hydrogen (Thinking)",
            fallbackModelId = "gemini-3.5-flash-lite"
        ),
        "agent_02" to AiAgentConfig(
            agentCode = "AGENT_02",
            name = "Football Researcher",
            roleDescription = "Retrieves verified fixtures, team form, home/away splits, and availability context without inventing missing data.",
            assignedModelId = "gemini-4-hydrogen",
            fallbackModelId = "gemini-3.5-flash-lite"
        ),
        "agent_03" to AiAgentConfig(
            agentCode = "AGENT_03",
            name = "Statistical Analyst",
            roleDescription = "Computes Dixon-Coles Poisson goal distributions, xG blends, and calibrated probabilities.",
            assignedModelId = "Deterministic Poisson Engine + gemini-4-hydrogen",
            fallbackModelId = "Deterministic Poisson Engine"
        ),
        "agent_04" to AiAgentConfig(
            agentCode = "AGENT_04",
            name = "Over 2.5 Specialist",
            roleDescription = "Evaluates P(Total Goals >= 3), attacking tempo, and high-scoring variance patterns.",
            assignedModelId = "gemini-4-hydrogen (Thinking)",
            fallbackModelId = "gemini-3.5-flash-lite"
        ),
        "agent_05" to AiAgentConfig(
            agentCode = "AGENT_05",
            name = "BTTS Specialist",
            roleDescription = "Evaluates bivariate P(Home >= 1 & Away >= 1), clean-sheet fragility, and scoring consistency.",
            assignedModelId = "gemini-4-hydrogen (Thinking)",
            fallbackModelId = "gemini-3.5-flash-lite"
        ),
        "agent_06" to AiAgentConfig(
            agentCode = "AGENT_06",
            name = "Odds Strategist",
            roleDescription = "Compares decimal bookmaker prices against model probabilities and builds 3.00-20.00 combinations.",
            assignedModelId = "Deterministic Odds Optimizer + gemini-4-hydrogen",
            fallbackModelId = "Deterministic Odds Optimizer"
        ),
        "agent_07" to AiAgentConfig(
            agentCode = "AGENT_07",
            name = "Risk Analyst",
            roleDescription = "Detects weak legs, correlated selections, excessive accumulator legs, and rejects high-variance slips.",
            assignedModelId = "gemini-4-hydrogen (Thinking)",
            fallbackModelId = "gemini-3.5-flash-lite"
        ),
        "agent_08" to AiAgentConfig(
            agentCode = "AGENT_08",
            name = "Independent Critic",
            roleDescription = "Challenges specialist conclusions, flags small sample sizes, and demands contradictory evidence review.",
            assignedModelId = "gemini-4-hydrogen (Thinking)",
            fallbackModelId = "gemini-3.5-flash-lite"
        ),
        "agent_09" to AiAgentConfig(
            agentCode = "AGENT_09",
            name = "Data Verification Agent",
            roleDescription = "Audits fixture freshness, stale odds age, kickoff timestamps, and blocks unverifiable inputs.",
            assignedModelId = "Deterministic QA Gate",
            fallbackModelId = "Deterministic QA Gate"
        ),
        "agent_10" to AiAgentConfig(
            agentCode = "AGENT_10",
            name = "Final Judge",
            roleDescription = "Enforces mathematical consistency and independent review gates before publication.",
            assignedModelId = "gemini-4-hydrogen (Thinking)",
            fallbackModelId = "Deterministic QA Gate"
        ),
        "agent_11" to AiAgentConfig(
            agentCode = "AGENT_11",
            name = "Performance Analyst",
            roleDescription = "Monitors Brier score, Log Loss, calibration, ROI, max drawdown, and recommends backtested thresholds.",
            assignedModelId = "gemini-4-hydrogen (Thinking)",
            fallbackModelId = "Deterministic Evaluator"
        ),
        "agent_12" to AiAgentConfig(
            agentCode = "AGENT_12",
            name = "System Engineer",
            roleDescription = "Monitors provider latency, API errors, scheduled jobs, and runs regression checks.",
            assignedModelId = "gemini-3.5-flash-lite",
            fallbackModelId = "Deterministic Health Monitor"
        )
    )

    fun defaultGeminiModels(): List<Pair<String, AiModelRecord>> = listOf(
        "gemini_4_hydrogen" to AiModelRecord(
            providerId = "firebase_gemini",
            providerName = "Google Gemini (App Check)",
            modelIdentifier = "gemini-4-hydrogen",
            displayName = "Gemini 4 Hydrogen (ThinkingLevel.LOW/MED)",
            freeAvailable = true,
            contextCapacity = 1_000_000L,
            supportsReasoning = true,
            supportsStructuredOutput = true,
            supportsTools = true,
            available = true,
            latencyMs = 0L,
            assignedAgentId = "AGENT_01",
            lastTestedStatus = "ACTIVE_APP_CHECK"
        ),
        "gemini_35_flash_lite" to AiModelRecord(
            providerId = "firebase_gemini",
            providerName = "Google Gemini (App Check)",
            modelIdentifier = "gemini-3.5-flash-lite",
            displayName = "Gemini 3.5 Flash-Lite (Automatic Fallback)",
            freeAvailable = true,
            contextCapacity = 1_000_000L,
            supportsReasoning = true,
            supportsStructuredOutput = true,
            supportsTools = true,
            available = true,
            latencyMs = 0L,
            assignedAgentId = "AGENT_12",
            lastTestedStatus = "ACTIVE_APP_CHECK"
        )
    )
}
