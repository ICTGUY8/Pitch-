package com.example

import com.example.domain.engine.PerformanceEvaluator
import com.example.domain.model.FootballFixture
import com.example.domain.model.MarketType
import com.example.domain.model.MatchPrediction
import com.example.domain.model.OddsCombination
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class PerformanceEvaluatorTest {

    @Test
    fun `settlePrediction handles won, lost, void, and unverified accurately`() {
        val overPick = MatchPrediction(id = "p1", fixtureId = "fx_1", market = MarketType.OVER_2_5.name, selectedProbability = 0.65, decimalOdds = 1.80)
        val bttsPick = MatchPrediction(id = "p2", fixtureId = "fx_1", market = MarketType.BTTS_YES.name, selectedProbability = 0.60, decimalOdds = 1.75)

        val finished21 = FootballFixture(id = "fx_1", matchStatus = "FINISHED", homeGoals = 2L, awayGoals = 1L)
        assertEquals("WON", PerformanceEvaluator.settlePrediction(overPick, finished21).settlementStatus)
        assertEquals("WON", PerformanceEvaluator.settlePrediction(bttsPick, finished21).settlementStatus)

        val finished30 = FootballFixture(id = "fx_1", matchStatus = "FINISHED", homeGoals = 3L, awayGoals = 0L)
        assertEquals("WON", PerformanceEvaluator.settlePrediction(overPick, finished30).settlementStatus)
        assertEquals("LOST", PerformanceEvaluator.settlePrediction(bttsPick, finished30).settlementStatus)

        val postponed = FootballFixture(id = "fx_1", matchStatus = "POSTPONED")
        assertEquals("VOID", PerformanceEvaluator.settlePrediction(overPick, postponed).settlementStatus)

        val unverified = FootballFixture(id = "fx_1", matchStatus = "FINISHED", homeGoals = null, awayGoals = null)
        assertEquals("UNVERIFIED", PerformanceEvaluator.settlePrediction(overPick, unverified).settlementStatus)
    }

    @Test
    fun `evaluate computes brier score, log loss, roi, and drawdown across wins and losses`() {
        val preds = listOf(
            MatchPrediction(id = "1", market = MarketType.OVER_2_5.name, selectedProbability = 0.70, decimalOdds = 2.00, settlementStatus = "WON"),
            MatchPrediction(id = "2", market = MarketType.OVER_2_5.name, selectedProbability = 0.60, decimalOdds = 1.80, settlementStatus = "LOST"),
            MatchPrediction(id = "3", market = MarketType.BTTS_YES.name, selectedProbability = 0.65, decimalOdds = 2.00, settlementStatus = "WON"),
            MatchPrediction(id = "4", market = MarketType.BTTS_YES.name, selectedProbability = 0.55, decimalOdds = 1.90, settlementStatus = "PENDING")
        )
        val summary = PerformanceEvaluator.evaluate(preds, emptyList())
        assertEquals(3, summary.settledCount)
        assertEquals(2, summary.wonCount)
        assertEquals(1, summary.lostCount)
        assertEquals(1, summary.pendingCount)
        assertEquals(2.0 / 3.0, summary.accuracy, 1e-6)
        // Net profit = +1.0 - 1.0 + 1.0 = +1.0 units over 3 settled = +33.33% ROI
        assertEquals(1.0, summary.netProfitUnits, 1e-6)
        assertEquals(33.3333, summary.roiPercent, 0.01)
        assertTrue(summary.brierScore in 0.0..0.5)
        assertTrue(summary.logLoss > 0.0)
        assertTrue(summary.maxDrawdownPercent > 0.0)
    }

    @Test
    fun `settleCombination marks lost if any leg lost and won only when all legs won`() {
        val p1 = MatchPrediction(id = "p1", fixtureId = "fx_1", market = MarketType.OVER_2_5.name, settlementStatus = "WON")
        val p2 = MatchPrediction(id = "p2", fixtureId = "fx_2", market = MarketType.BTTS_YES.name, settlementStatus = "LOST")
        val combo = OddsCombination(
            id = "c1",
            selections = listOf(
                mapOf("predictionId" to "p1", "fixtureId" to "fx_1", "market" to MarketType.OVER_2_5.name),
                mapOf("predictionId" to "p2", "fixtureId" to "fx_2", "market" to MarketType.BTTS_YES.name)
            )
        )
        val settledLost = PerformanceEvaluator.settleCombination(combo, mapOf("p1" to p1, "p2" to p2))
        assertEquals("LOST", settledLost.settlementStatus)

        val p2Won = p2.copy(settlementStatus = "WON")
        val settledWon = PerformanceEvaluator.settleCombination(combo, mapOf("p1" to p1, "p2" to p2Won))
        assertEquals("WON", settledWon.settlementStatus)
    }
}
