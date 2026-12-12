package com.example

import com.example.domain.engine.OddsCombinationEngine
import com.example.domain.model.MarketType
import com.example.domain.model.MatchPrediction
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class OddsCombinationEngineTest {

    private fun verifiedPick(
        id: String,
        fixtureId: String,
        league: String,
        market: MarketType = MarketType.OVER_2_5,
        odds: Double,
        prob: Double = 0.64,
        verificationStatus: String = "VERIFIED",
        settlementStatus: String = "PENDING"
    ) = MatchPrediction(
        id = id,
        fixtureId = fixtureId,
        homeTeam = "Home_$fixtureId",
        awayTeam = "Away_$fixtureId",
        competition = league,
        kickoffIso = "2026-12-10T20:00:00Z",
        market = market.name,
        over25Probability = prob,
        bttsProbability = prob - 0.04,
        selectedProbability = prob,
        decimalOdds = odds,
        edgeValue = (prob * odds) - 1.0,
        confidenceScore = 0.85,
        dataSource = "The Odds API",
        verificationStatus = verificationStatus,
        settlementStatus = settlementStatus
    )

    @Test
    fun `decimal odds multiply accurately`() {
        val combined = OddsCombinationEngine.calculateCombinedOdds(listOf(1.50, 1.80, 2.00))
        assertEquals(5.40, combined, 1e-6)
    }

    @Test
    fun `returns empty when fewer than two distinct verified fixtures exist`() {
        val sameFixturePicks = listOf(
            verifiedPick("p1", "fx_1", "EPL", MarketType.OVER_2_5, 1.80),
            verifiedPick("p2", "fx_1", "EPL", MarketType.BTTS_YES, 1.75)
        )
        val combos = OddsCombinationEngine.generateCombinations(sameFixturePicks)
        assertTrue(combos.isEmpty())
    }

    @Test
    fun `enforces max one selection per fixture and bounds odds within 3 to 20`() {
        val picks = listOf(
            verifiedPick("p1a", "fx_1", "EPL", MarketType.OVER_2_5, 1.75, 0.68),
            verifiedPick("p1b", "fx_1", "EPL", MarketType.BTTS_YES, 1.80, 0.60),
            verifiedPick("p2", "fx_2", "LaLiga", MarketType.OVER_2_5, 1.85, 0.66),
            verifiedPick("p3", "fx_3", "Bundesliga", MarketType.BTTS_YES, 1.70, 0.65),
            verifiedPick("p4", "fx_4", "Serie A", MarketType.OVER_2_5, 1.90, 0.62),
            verifiedPick("p5", "fx_5", "Ligue 1", MarketType.BTTS_YES, 1.65, 0.64),
            verifiedPick("p_rej", "fx_6", "Eredivisie", MarketType.OVER_2_5, 2.10, 0.63, verificationStatus = "REJECTED")
        )

        val combos = OddsCombinationEngine.generateCombinations(picks, minOdds = 3.00, maxOdds = 20.00, dailyTargetCount = 10)
        assertTrue(combos.isNotEmpty())
        for (combo in combos) {
            assertTrue("Odds ${combo.combinedOdds} out of 3..20 bounds", combo.combinedOdds in 3.00..20.00)
            val parsed = combo.parsedSelections()
            assertEquals(parsed.size, parsed.map { it.fixtureId }.distinct().size)
            assertTrue(parsed.none { it.fixtureId == "fx_6" })
            val recomputed = OddsCombinationEngine.calculateCombinedOdds(parsed.map { it.decimalOdds })
            assertEquals(recomputed, combo.combinedOdds, 0.02)
        }
    }
}
