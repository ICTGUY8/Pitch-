package com.example.domain.engine

import com.example.domain.model.FootballFixture
import com.example.domain.model.MarketType
import com.example.domain.model.MatchPrediction
import kotlin.math.exp
import kotlin.math.ln
import kotlin.math.max
import kotlin.math.min

/**
 * Authoritative mathematical statistical engine independent of LLM guesses.
 * Implements a Dixon-Coles bivariate-adjusted Poisson goal model for
 * Over 2.5 Goals and Both Teams To Score (BTTS - Yes).
 */
object PoissonEngine {

    private const val MAX_GOALS = 10
    private const val HOME_ADVANTAGE_FACTOR = 1.08
    private const val DIXON_COLES_RHO = -0.075

    data class CalculationResult(
        val expectedHomeGoals: Double,
        val expectedAwayGoals: Double,
        val expectedTotalGoals: Double,
        val over25Probability: Double,
        val bttsProbability: Double,
        val confidenceScore: Double,
        val supportingEvidence: String,
        val contradictoryEvidence: String,
        val goalMatrix: Array<DoubleArray>
    )

    fun analyzeFixture(
        fixture: FootballFixture,
        modelVersion: String = "poisson-dc-v1.2"
    ): CalculationResult {
        val halfLeagueAvg = (fixture.leagueAvgGoals / 2.0).coerceIn(0.85, 2.2)

        // Attacking & defensive strength ratios relative to league baseline
        val homeAttack = (fixture.homeAvgGoalsScored / halfLeagueAvg).coerceIn(0.45, 2.4)
        val homeDefense = (fixture.homeAvgGoalsConceded / halfLeagueAvg).coerceIn(0.45, 2.4)
        val awayAttack = (fixture.awayAvgGoalsScored / halfLeagueAvg).coerceIn(0.45, 2.4)
        val awayDefense = (fixture.awayAvgGoalsConceded / halfLeagueAvg).coerceIn(0.45, 2.4)

        var lambdaHome = halfLeagueAvg * homeAttack * awayDefense * HOME_ADVANTAGE_FACTOR
        var lambdaAway = halfLeagueAvg * awayAttack * homeDefense

        // Blend with Expected Goals (xG) when verified xG inputs exist (never invented)
        if (fixture.homeXg != null && fixture.homeXg > 0.0) {
            lambdaHome = 0.55 * lambdaHome + 0.45 * fixture.homeXg
        }
        if (fixture.awayXg != null && fixture.awayXg > 0.0) {
            lambdaAway = 0.55 * lambdaAway + 0.45 * fixture.awayXg
        }

        lambdaHome = lambdaHome.coerceIn(0.25, 4.5)
        lambdaAway = lambdaAway.coerceIn(0.20, 4.2)

        val matrix = scorelineMatrix(lambdaHome, lambdaAway)

        var pOver25 = 0.0
        var pBtts = 0.0
        for (h in 0..MAX_GOALS) {
            for (a in 0..MAX_GOALS) {
                val p = matrix[h][a]
                if (h + a >= 3) pOver25 += p
                if (h >= 1 && a >= 1) pBtts += p
            }
        }

        // Empirical calibration shrinkage toward league base rates to prevent overconfidence
        val calibratedOver25 = calibrateProbability(pOver25)
        val calibratedBtts = calibrateProbability(pBtts)

        val confidence = computeDataConfidence(fixture)
        val expectedTotal = lambdaHome + lambdaAway

        val supporting = buildString {
            append("λH=${format2(lambdaHome)}, λA=${format2(lambdaAway)} (Total xG=${format2(expectedTotal)}). ")
            append("Sample=${fixture.sampleSizeMatches} matches; league avg=${format2(fixture.leagueAvgGoals)}. ")
            if (fixture.homeAvgGoalsScored >= 1.5 && fixture.awayAvgGoalsScored >= 1.2) {
                append("Both attacks average ≥1.20 goals/game. ")
            }
            if (fixture.homeAvgGoalsConceded >= 1.1 && fixture.awayAvgGoalsConceded >= 1.1) {
                append("Both defenses concede ≥1.10 goals/game.")
            }
        }.trim()

        val contradictory = buildString {
            if (fixture.sampleSizeMatches < 8) {
                append("Small sample size (${fixture.sampleSizeMatches} matches) increases variance. ")
            }
            if (fixture.homeXg == null || fixture.awayXg == null) {
                append("No xG feed attached; relying on actual goal averages. ")
            }
            if (fixture.homeAvgGoalsConceded < 0.85 || fixture.awayAvgGoalsConceded < 0.85) {
                append("At least one side concedes <0.85 goals/game (clean-sheet risk). ")
            }
            if (fixture.oddsAgeMinutes > 60) {
                append("Market odds age is ${fixture.oddsAgeMinutes}m (approaching staleness).")
            }
            if (isEmpty()) append("No critical statistical contradictions detected.")
        }.trim()

        return CalculationResult(
            expectedHomeGoals = lambdaHome,
            expectedAwayGoals = lambdaAway,
            expectedTotalGoals = expectedTotal,
            over25Probability = calibratedOver25,
            bttsProbability = calibratedBtts,
            confidenceScore = confidence,
            supportingEvidence = supporting,
            contradictoryEvidence = contradictory,
            goalMatrix = matrix
        )
    }

    fun buildCandidatePredictions(
        fixture: FootballFixture,
        over25Threshold: Double,
        bttsThreshold: Double,
        modelVersion: String,
        maxOddsAgeMinutes: Long = 120L
    ): List<MatchPrediction> {
        if (fixture.matchStatus != "SCHEDULED") return emptyList()
        if (fixture.sampleSizeMatches < 3) return emptyList()

        val calc = analyzeFixture(fixture, modelVersion)
        val candidates = mutableListOf<MatchPrediction>()

        val overOdds = fixture.over25Odds
        if (overOdds != null && overOdds >= 1.01 && calc.over25Probability >= over25Threshold) {
            val edge = (calc.over25Probability * overOdds) - 1.0
            val stale = fixture.oddsAgeMinutes > maxOddsAgeMinutes
            val lowSample = fixture.sampleSizeMatches < 5
            val rejectedReason = when {
                stale -> "Rejected by QA: Stale odds (${fixture.oddsAgeMinutes}m > ${maxOddsAgeMinutes}m)"
                lowSample -> "Rejected by QA: Insufficient historical sample (${fixture.sampleSizeMatches} < 5)"
                else -> null
            }
            candidates.add(
                MatchPrediction(
                    fixtureId = fixture.id.ifBlank { fixture.externalMatchId },
                    homeTeam = fixture.homeTeam,
                    awayTeam = fixture.awayTeam,
                    competition = fixture.competition,
                    kickoffIso = fixture.kickoffIso,
                    market = MarketType.OVER_2_5.name,
                    over25Probability = calc.over25Probability,
                    bttsProbability = calc.bttsProbability,
                    selectedProbability = calc.over25Probability,
                    expectedHomeGoals = calc.expectedHomeGoals,
                    expectedAwayGoals = calc.expectedAwayGoals,
                    expectedTotalGoals = calc.expectedTotalGoals,
                    decimalOdds = overOdds,
                    edgeValue = edge,
                    confidenceScore = calc.confidenceScore,
                    modelVersion = modelVersion,
                    dataSource = fixture.oddsSource ?: fixture.source,
                    supportingEvidence = calc.supportingEvidence,
                    contradictoryEvidence = calc.contradictoryEvidence,
                    verificationStatus = if (rejectedReason == null) "PENDING_REVIEW" else "REJECTED",
                    rejectionReason = rejectedReason,
                    settlementStatus = "PENDING"
                )
            )
        }

        val bttsOdds = fixture.bttsYesOdds
        if (bttsOdds != null && bttsOdds >= 1.01 && calc.bttsProbability >= bttsThreshold) {
            val edge = (calc.bttsProbability * bttsOdds) - 1.0
            val stale = fixture.oddsAgeMinutes > maxOddsAgeMinutes
            val lowSample = fixture.sampleSizeMatches < 5
            val rejectedReason = when {
                stale -> "Rejected by QA: Stale odds (${fixture.oddsAgeMinutes}m > ${maxOddsAgeMinutes}m)"
                lowSample -> "Rejected by QA: Insufficient historical sample (${fixture.sampleSizeMatches} < 5)"
                else -> null
            }
            candidates.add(
                MatchPrediction(
                    fixtureId = fixture.id.ifBlank { fixture.externalMatchId },
                    homeTeam = fixture.homeTeam,
                    awayTeam = fixture.awayTeam,
                    competition = fixture.competition,
                    kickoffIso = fixture.kickoffIso,
                    market = MarketType.BTTS_YES.name,
                    over25Probability = calc.over25Probability,
                    bttsProbability = calc.bttsProbability,
                    selectedProbability = calc.bttsProbability,
                    expectedHomeGoals = calc.expectedHomeGoals,
                    expectedAwayGoals = calc.expectedAwayGoals,
                    expectedTotalGoals = calc.expectedTotalGoals,
                    decimalOdds = bttsOdds,
                    edgeValue = edge,
                    confidenceScore = calc.confidenceScore,
                    modelVersion = modelVersion,
                    dataSource = fixture.oddsSource ?: fixture.source,
                    supportingEvidence = calc.supportingEvidence,
                    contradictoryEvidence = calc.contradictoryEvidence,
                    verificationStatus = if (rejectedReason == null) "PENDING_REVIEW" else "REJECTED",
                    rejectionReason = rejectedReason,
                    settlementStatus = "PENDING"
                )
            )
        }

        return candidates
    }

    fun scorelineMatrix(lambdaHome: Double, lambdaAway: Double): Array<DoubleArray> {
        val lh = lambdaHome.coerceIn(0.25, 4.5)
        val la = lambdaAway.coerceIn(0.20, 4.2)
        val matrix = Array(MAX_GOALS + 1) { DoubleArray(MAX_GOALS + 1) }
        var totalMass = 0.0
        for (h in 0..MAX_GOALS) {
            val pH = poissonPmf(lh, h)
            for (a in 0..MAX_GOALS) {
                val pA = poissonPmf(la, a)
                val tau = dixonColesTau(h, a, lh, la, DIXON_COLES_RHO)
                val cell = max(0.0, pH * pA * tau)
                matrix[h][a] = cell
                totalMass += cell
            }
        }
        if (totalMass > 0.0) {
            for (h in 0..MAX_GOALS) {
                for (a in 0..MAX_GOALS) {
                    matrix[h][a] /= totalMass
                }
            }
        }
        return matrix
    }

    internal fun poissonPmf(lambda: Double, k: Int): Double {
        if (k < 0 || lambda <= 0.0) return if (k == 0) 1.0 else 0.0
        var logFactorial = 0.0
        for (i in 2..k) logFactorial += ln(i.toDouble())
        return exp(-lambda + k * ln(lambda) - logFactorial)
    }

    private fun dixonColesTau(h: Int, a: Int, lh: Double, la: Double, rho: Double): Double {
        return when {
            h == 0 && a == 0 -> 1.0 - lh * la * rho
            h == 0 && a == 1 -> 1.0 + lh * rho
            h == 1 && a == 0 -> 1.0 + la * rho
            h == 1 && a == 1 -> 1.0 - rho
            else -> 1.0
        }
    }

    private fun calibrateProbability(raw: Double): Double {
        // Gentle temperature shrinkage in log-odds space to avoid extreme 0.99 overconfidence
        val clipped = raw.coerceIn(0.02, 0.98)
        val logit = ln(clipped / (1.0 - clipped))
        val scaled = logit * 0.92
        val prob = 1.0 / (1.0 + exp(-scaled))
        return prob.coerceIn(0.02, 0.96)
    }

    private fun computeDataConfidence(fixture: FootballFixture): Double {
        var score = 0.45
        score += min(0.25, (fixture.sampleSizeMatches.toDouble() / 20.0) * 0.25)
        if (fixture.homeXg != null && fixture.awayXg != null) score += 0.15
        if (fixture.oddsAgeMinutes <= 30) score += 0.10
        else if (fixture.oddsAgeMinutes <= 90) score += 0.05
        if (fixture.freshnessMinutes <= 60) score += 0.05
        return score.coerceIn(0.1, 0.98)
    }

    private fun format2(v: Double): String = String.format(java.util.Locale.US, "%.2f", v)
}
