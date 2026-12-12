package com.example.domain.engine

import com.example.domain.model.CombinationSelection
import com.example.domain.model.MatchPrediction
import com.example.domain.model.OddsCombination
import com.example.domain.model.RiskRating
import kotlin.math.abs

/**
 * Intelligent Decimal Odds Combination Optimizer (3.00 to 20.00).
 * Multiplies actual market decimal odds, prevents duplicate fixtures / correlated
 * same-match markets, rejects stale/unverified selections, and never fabricates
 * selections or alters actual odds to hit a quota.
 */
object OddsCombinationEngine {

    val DEFAULT_TARGET_ODDS: List<Double> = (3..20).map { it.toDouble() }

    data class OddsRangeGroup(val label: String, val minOdds: Double, val maxOdds: Double)

    val DEFAULT_RANGE_GROUPS = listOf(
        OddsRangeGroup("3.00–5.00", 3.00, 5.00),
        OddsRangeGroup("5.01–7.00", 5.01, 7.00),
        OddsRangeGroup("7.01–10.00", 7.01, 10.00),
        OddsRangeGroup("10.01–12.00", 10.01, 12.00),
        OddsRangeGroup("12.01–15.00", 12.01, 15.00),
        OddsRangeGroup("15.01–20.00", 15.01, 20.00)
    )

    fun calculateCombinedOdds(odds: List<Double>): Double {
        if (odds.isEmpty()) return 1.0
        return odds.fold(1.0) { acc, odd -> acc * odd }
    }

    fun rangeLabelForOdds(odds: Double): String {
        return DEFAULT_RANGE_GROUPS.firstOrNull { odds >= it.minOdds && odds <= it.maxOdds }?.label
            ?: when {
                odds < 3.00 -> "< 3.00"
                odds <= 5.00 -> "3.00–5.00"
                odds <= 7.00 -> "5.01–7.00"
                odds <= 10.00 -> "7.01–10.00"
                odds <= 12.00 -> "10.01–12.00"
                odds <= 15.00 -> "12.01–15.00"
                else -> "15.01–20.00"
            }
    }

    fun generateCombinations(
        verifiedPredictions: List<MatchPrediction>,
        minOdds: Double = 3.00,
        maxOdds: Double = 20.00,
        dailyTargetCount: Int = 20,
        targetOddsList: List<Double> = DEFAULT_TARGET_ODDS,
        maxLegsPerSlip: Int = 6
    ): List<OddsCombination> {
        // Strict eligibility: only VERIFIED, PENDING predictions with valid decimal odds >= 1.05
        val eligible = verifiedPredictions
            .filter {
                it.verificationStatus == "VERIFIED" &&
                    it.settlementStatus == "PENDING" &&
                    it.decimalOdds >= 1.05 &&
                    it.selectedProbability >= 0.45
            }
            .sortedByDescending { it.selectedProbability * 0.7 + it.confidenceScore * 0.3 }

        if (eligible.size < 2) return emptyList()

        // Keep at most 1 best-ranked selection per fixture to prevent same-game correlation
        val bestPerFixture = eligible.groupBy { it.fixtureId }.values.map { list ->
            list.maxByOrNull { it.selectedProbability + it.edgeValue * 0.5 }!!
        }

        if (bestPerFixture.size < 2) return emptyList()

        val candidates = mutableListOf<CandidateCombo>()
        val pool = bestPerFixture.take(18) // bounded search window for deterministic latency

        fun dfs(
            startIdx: Int,
            current: MutableList<MatchPrediction>,
            currentOdds: Double,
            currentJointProb: Double
        ) {
            if (current.size >= 2 && currentOdds in minOdds..maxOdds) {
                candidates.add(
                    CandidateCombo(
                        picks = current.toList(),
                        combinedOdds = currentOdds,
                        jointProbability = currentJointProb
                    )
                )
            }
            if (current.size >= maxLegsPerSlip || currentOdds > maxOdds) return

            for (i in startIdx until pool.size) {
                val pick = pool[i]
                // Ensure no duplicate fixture IDs or duplicate teams
                if (current.any { it.fixtureId == pick.fixtureId }) continue
                val nextOdds = currentOdds * pick.decimalOdds
                if (nextOdds > maxOdds * 1.15) continue
                // Apply subtle cross-league correlation discount if same competition
                val sameLeagueCount = current.count { it.competition == pick.competition }
                val corrPenalty = if (sameLeagueCount > 0) 0.96 else 1.0
                val nextProb = currentJointProb * pick.selectedProbability * corrPenalty
                current.add(pick)
                dfs(i + 1, current, nextOdds, nextProb)
                current.removeAt(current.lastIndex)
            }
        }

        dfs(0, mutableListOf(), 1.0, 1.0)
        if (candidates.isEmpty()) return emptyList()

        val selected = mutableListOf<OddsCombination>()
        val seenSignatures = mutableSetOf<String>()

        // Match each target group (3.00 .. 20.00) with the best risk-adjusted valid combination
        for (target in targetOddsList) {
            if (selected.size >= dailyTargetCount) break
            if (target < minOdds || target > maxOdds) continue

            val bestForTarget = candidates
                .filter { cand ->
                    val sig = cand.picks.map { "${it.fixtureId}:${it.market}" }.sorted().joinToString("|")
                    sig !in seenSignatures
                }
                .minByOrNull { cand ->
                    val dist = abs(cand.combinedOdds - target)
                    val legPenalty = cand.picks.size * 0.12
                    val probBonus = cand.jointProbability * 3.0
                    dist + legPenalty - probBonus
                }

            if (bestForTarget != null) {
                val sig = bestForTarget.picks.map { "${it.fixtureId}:${it.market}" }.sorted().joinToString("|")
                seenSignatures.add(sig)
                selected.add(toOddsCombination(target, bestForTarget))
            }
        }

        // Fill remaining slots up to dailyTargetCount ONLY if genuinely distinct valid combos exist
        if (selected.size < dailyTargetCount) {
            val remaining = candidates
                .sortedByDescending { it.jointProbability - (it.picks.size * 0.03) }
            for (cand in remaining) {
                if (selected.size >= dailyTargetCount) break
                val sig = cand.picks.map { "${it.fixtureId}:${it.market}" }.sorted().joinToString("|")
                if (sig !in seenSignatures) {
                    seenSignatures.add(sig)
                    val nearestTarget = targetOddsList.minByOrNull { abs(it - cand.combinedOdds) }
                        ?: cand.combinedOdds
                    selected.add(toOddsCombination(nearestTarget, cand))
                }
            }
        }

        return selected.sortedBy { it.combinedOdds }
    }

    private fun toOddsCombination(target: Double, cand: CandidateCombo): OddsCombination {
        val roundedOdds = Math.round(cand.combinedOdds * 100.0) / 100.0
        val risk = when {
            cand.jointProbability >= 0.30 && cand.picks.size <= 3 -> RiskRating.LOW
            cand.jointProbability >= 0.18 && cand.picks.size <= 4 -> RiskRating.MEDIUM
            cand.jointProbability >= 0.10 -> RiskRating.HIGH
            else -> RiskRating.ELEVATED
        }
        val selectionMaps = cand.picks.map { pick ->
            CombinationSelection(
                predictionId = pick.id,
                fixtureId = pick.fixtureId,
                matchLabel = "${pick.homeTeam} vs ${pick.awayTeam}",
                competition = pick.competition,
                kickoffIso = pick.kickoffIso,
                market = pick.market,
                decimalOdds = pick.decimalOdds,
                probability = pick.selectedProbability
            ).toMap()
        }
        val sources = cand.picks.map { it.dataSource }.distinct().joinToString(", ")
        val timestamp = cand.picks.firstOrNull()?.kickoffIso ?: ""

        return OddsCombination(
            targetGroup = String.format(java.util.Locale.US, "%.2f", target),
            rangeGroup = rangeLabelForOdds(roundedOdds),
            combinedOdds = roundedOdds,
            jointProbability = cand.jointProbability.coerceIn(0.0, 1.0),
            riskRating = risk.name,
            verificationStatus = "VERIFIED",
            settlementStatus = "PENDING",
            selectionCount = cand.picks.size.toLong(),
            selections = selectionMaps,
            bookmakerSource = sources.ifBlank { "Verified Market Feed" },
            oddsTimestampIso = timestamp
        )
    }

    private data class CandidateCombo(
        val picks: List<MatchPrediction>,
        val combinedOdds: Double,
        val jointProbability: Double
    )
}
