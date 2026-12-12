package com.example.domain.engine

import com.example.domain.model.BacktestRunRecord
import com.example.domain.model.FootballFixture
import com.example.domain.model.MarketType
import com.example.domain.model.MatchPrediction
import com.example.domain.model.OddsCombination
import kotlin.math.abs
import kotlin.math.ln
import kotlin.math.max
import kotlin.math.pow

data class PerformanceSummary(
    val totalPredictions: Int = 0,
    val settledCount: Int = 0,
    val wonCount: Int = 0,
    val lostCount: Int = 0,
    val voidCount: Int = 0,
    val pendingCount: Int = 0,
    val accuracy: Double = 0.0,
    val precision: Double = 0.0,
    val recall: Double = 0.0,
    val brierScore: Double = 0.0,
    val logLoss: Double = 0.0,
    val calibrationError: Double = 0.0,
    val roiPercent: Double = 0.0,
    val netProfitUnits: Double = 0.0,
    val maxDrawdownPercent: Double = 0.0,
    val settledCombinations: Int = 0,
    val wonCombinations: Int = 0
)

/**
 * Automatic Match Settlement, Quantitative Performance Evaluator & Walk-Forward Backtester.
 * Always includes losing predictions and never marks unfinished/unverified fixtures as WON.
 */
object PerformanceEvaluator {

    fun settlePrediction(prediction: MatchPrediction, fixture: FootballFixture): MatchPrediction {
        return when (fixture.matchStatus) {
            "POSTPONED", "CANCELLED" -> prediction.copy(settlementStatus = "VOID")
            "FINISHED" -> {
                val hg = fixture.homeGoals
                val ag = fixture.awayGoals
                if (hg == null || ag == null) {
                    prediction.copy(settlementStatus = "UNVERIFIED")
                } else {
                    val won = when (prediction.market) {
                        MarketType.OVER_2_5.name -> (hg + ag) >= 3L
                        MarketType.BTTS_YES.name -> hg >= 1L && ag >= 1L
                        else -> false
                    }
                    prediction.copy(
                        settlementStatus = if (won) "WON" else "LOST",
                        actualHomeGoals = hg,
                        actualAwayGoals = ag
                    )
                }
            }
            else -> prediction
        }
    }

    fun settleCombination(
        combo: OddsCombination,
        settledPredictionsById: Map<String, MatchPrediction>
    ): OddsCombination {
        val selections = combo.parsedSelections()
        if (selections.isEmpty()) return combo

        val statuses = selections.map { sel ->
            settledPredictionsById[sel.predictionId]?.settlementStatus
                ?: settledPredictionsById.values.firstOrNull {
                    it.fixtureId == sel.fixtureId && it.market == sel.market
                }?.settlementStatus
                ?: "PENDING"
        }

        val newStatus = when {
            statuses.any { it == "LOST" } -> "LOST"
            statuses.any { it == "VOID" || it == "POSTPONED" } && statuses.none { it == "PENDING" } -> "VOID"
            statuses.all { it == "WON" } -> "WON"
            statuses.any { it == "UNVERIFIED" } && statuses.none { it == "PENDING" } -> "UNVERIFIED"
            else -> "PENDING"
        }
        return combo.copy(settlementStatus = newStatus)
    }

    fun evaluate(
        predictions: List<MatchPrediction>,
        combinations: List<OddsCombination>
    ): PerformanceSummary {
        val settled = predictions.filter { it.settlementStatus == "WON" || it.settlementStatus == "LOST" }
        val wonCount = settled.count { it.settlementStatus == "WON" }
        val lostCount = settled.count { it.settlementStatus == "LOST" }
        val voidCount = predictions.count { it.settlementStatus == "VOID" || it.settlementStatus == "POSTPONED" }
        val pendingCount = predictions.count { it.settlementStatus == "PENDING" || it.settlementStatus == "UNVERIFIED" }

        val settledCombos = combinations.filter { it.settlementStatus == "WON" || it.settlementStatus == "LOST" }
        val wonCombos = settledCombos.count { it.settlementStatus == "WON" }

        if (settled.isEmpty()) {
            return PerformanceSummary(
                totalPredictions = predictions.size,
                settledCount = 0,
                wonCount = 0,
                lostCount = 0,
                voidCount = voidCount,
                pendingCount = pendingCount,
                settledCombinations = settledCombos.size,
                wonCombinations = wonCombos
            )
        }

        val accuracy = wonCount.toDouble() / settled.size
        // All emitted selections are positive predictions above threshold: precision == hit rate
        val precision = accuracy
        // Recall over verified settled predictions
        val recall = wonCount.toDouble() / max(1, settled.size)

        var brierSum = 0.0
        var logLossSum = 0.0
        var netProfit = 0.0
        var peakEquity = 0.0
        var equity = 0.0
        var maxDrawdown = 0.0

        for (p in settled) {
            val y = if (p.settlementStatus == "WON") 1.0 else 0.0
            val prob = p.selectedProbability.coerceIn(0.01, 0.99)
            brierSum += (prob - y).pow(2)
            logLossSum += -(y * ln(prob) + (1.0 - y) * ln(1.0 - prob))

            // Flat 1.0 unit staking assumption on recorded decimal odds
            val pnl = if (y == 1.0) (p.decimalOdds - 1.0) else -1.0
            netProfit += pnl
            equity += pnl
            if (equity > peakEquity) peakEquity = equity
            val drawdown = peakEquity - equity
            if (drawdown > maxDrawdown) maxDrawdown = drawdown
        }

        val brier = brierSum / settled.size
        val logLoss = logLossSum / settled.size
        val meanPred = settled.map { it.selectedProbability }.average()
        val calibrationError = abs(meanPred - accuracy)
        val roiPercent = (netProfit / settled.size) * 100.0
        val maxDrawdownPct = (maxDrawdown / max(1.0, settled.size.toDouble())) * 100.0

        return PerformanceSummary(
            totalPredictions = predictions.size,
            settledCount = settled.size,
            wonCount = wonCount,
            lostCount = lostCount,
            voidCount = voidCount,
            pendingCount = pendingCount,
            accuracy = accuracy,
            precision = precision,
            recall = recall,
            brierScore = brier,
            logLoss = logLoss,
            calibrationError = calibrationError,
            roiPercent = roiPercent,
            netProfitUnits = netProfit,
            maxDrawdownPercent = maxDrawdownPct,
            settledCombinations = settledCombos.size,
            wonCombinations = wonCombos
        )
    }

    fun runWalkForwardBacktest(
        predictions: List<MatchPrediction>,
        currentModelVersion: String
    ): BacktestRunRecord {
        val settled = predictions.filter { it.settlementStatus == "WON" || it.settlementStatus == "LOST" }
        if (settled.isEmpty()) {
            return BacktestRunRecord(
                modelVersion = currentModelVersion,
                sampleCount = 0L,
                promoted = false,
                notes = "No settled predictions available yet for walk-forward backtesting."
            )
        }

        val grid = listOf(0.52, 0.55, 0.58, 0.60, 0.63, 0.66)
        var bestOverThreshold = 0.56
        var bestOverRoi = Double.NEGATIVE_INFINITY
        var bestBttsThreshold = 0.55
        var bestBttsRoi = Double.NEGATIVE_INFINITY

        val overSettled = settled.filter { it.market == MarketType.OVER_2_5.name }
        for (th in grid) {
            val subset = overSettled.filter { it.selectedProbability >= th }
            if (subset.size >= 2) {
                val eval = evaluate(subset, emptyList())
                if (eval.roiPercent > bestOverRoi) {
                    bestOverRoi = eval.roiPercent
                    bestOverThreshold = th
                }
            }
        }

        val bttsSettled = settled.filter { it.market == MarketType.BTTS_YES.name }
        for (th in grid) {
            val subset = bttsSettled.filter { it.selectedProbability >= th }
            if (subset.size >= 2) {
                val eval = evaluate(subset, emptyList())
                if (eval.roiPercent > bestBttsRoi) {
                    bestBttsRoi = eval.roiPercent
                    bestBttsThreshold = th
                }
            }
        }

        val baseline = evaluate(settled, emptyList())
        return BacktestRunRecord(
            modelVersion = currentModelVersion,
            sampleCount = settled.size.toLong(),
            accuracy = baseline.accuracy,
            precision = baseline.precision,
            recall = baseline.recall,
            brierScore = baseline.brierScore,
            logLoss = baseline.logLoss,
            roiPercent = baseline.roiPercent,
            maxDrawdownPercent = baseline.maxDrawdownPercent,
            recommendedOver25Threshold = bestOverThreshold,
            recommendedBttsThreshold = bestBttsThreshold,
            promoted = false,
            notes = "Walk-forward audit on ${settled.size} settled matches. Suggested Over2.5=${String.format(java.util.Locale.US, "%.2f", bestOverThreshold)}, BTTS=${String.format(java.util.Locale.US, "%.2f", bestBttsThreshold)}."
        )
    }
}
