package com.example.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Science
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.minimumInteractiveComponentSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.example.domain.engine.PerformanceSummary
import com.example.domain.model.BacktestRunRecord
import com.example.domain.model.FootballFixture
import com.example.domain.model.MatchPrediction
import com.example.ui.components.LiveMatchPredictionCard
import com.example.ui.components.StatTile
import com.example.ui.components.StatusPill
import com.example.viewmodel.StreamState
import java.util.Locale

private enum class ResultsTab(val label: String) {
    SETTLEMENT("Live & Results"),
    ANALYTICS("Analytics"),
    BACKTEST("Backtesting")
}

@Composable
fun ResultsAndPerformanceScreen(
    fixturesState: StreamState<List<FootballFixture>>,
    predictionsState: StreamState<List<MatchPrediction>>,
    backtestRunsState: StreamState<List<BacktestRunRecord>>,
    summary: PerformanceSummary,
    nowMs: Long = System.currentTimeMillis(),
    onRefreshLive: () -> Unit = {},
    onSettleMatch: (FootballFixture, Long, Long) -> Unit,
    onRunBacktest: () -> Unit,
    onPromoteOrRollback: (BacktestRunRecord, Boolean) -> Unit,
    modifier: Modifier = Modifier
) {
    var selectedTab by remember { mutableStateOf(ResultsTab.SETTLEMENT) }
    var settlingFixture by remember { mutableStateOf<FootballFixture?>(null) }

    val fixtures = (fixturesState as? StreamState.Success)?.data.orEmpty()
    val predictions = (predictionsState as? StreamState.Success)?.data.orEmpty()
    val backtests = (backtestRunsState as? StreamState.Success)?.data.orEmpty()

    val liveFixtures = remember(fixtures, nowMs) {
        fixtures.filter { fx ->
            fx.matchStatus == "LIVE" || (fx.matchStatus == "SCHEDULED" && fx.kickoffEpochMs in 1L..nowMs)
        }
    }
    val nonLiveFixtures = remember(fixtures, liveFixtures) {
        val liveIds = liveFixtures.map { it.id }.toSet()
        fixtures.filter { it.id !in liveIds }
    }

    LazyColumn(
        modifier = modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                ResultsTab.entries.forEach { tab ->
                    FilterChip(
                        selected = selectedTab == tab,
                        onClick = { selectedTab = tab },
                        label = { Text(tab.label) },
                        modifier = Modifier.testTag("results_tab_${tab.name}")
                    )
                }
            }
        }

        when (selectedTab) {
            ResultsTab.SETTLEMENT -> {
                item {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        StatTile("Live", "${liveFixtures.size}", "In-play now", accentColor = MaterialTheme.colorScheme.error, modifier = Modifier.weight(1f))
                        StatTile("Won", "${summary.wonCount}", "${summary.settledCount} settled", modifier = Modifier.weight(1f))
                        StatTile("Lost", "${summary.lostCount}", "Immutable", accentColor = MaterialTheme.colorScheme.tertiary, modifier = Modifier.weight(1f))
                    }
                }

                item {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            text = "LIVE NOW & REAL-TIME TRACKER (${liveFixtures.size})",
                            style = MaterialTheme.typography.labelMedium,
                            color = MaterialTheme.colorScheme.error,
                            fontWeight = FontWeight.Bold
                        )
                        OutlinedButton(
                            onClick = onRefreshLive,
                            modifier = Modifier
                                .minimumInteractiveComponentSize()
                                .testTag("refresh_live_button")
                        ) {
                            Icon(Icons.Rounded.Refresh, contentDescription = null)
                            Spacer(Modifier.width(4.dp))
                            Text("Refresh Live")
                        }
                    }
                }

                if (liveFixtures.isEmpty()) {
                    item {
                        Surface(
                            shape = MaterialTheme.shapes.medium,
                            color = MaterialTheme.colorScheme.surfaceVariant,
                            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Text(
                                text = "No matches are currently in play. Once a scheduled fixture kicks off, it automatically transitions here for real-time Over 2.5 & BTTS hit tracking.",
                                style = MaterialTheme.typography.bodyMedium,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                modifier = Modifier.padding(14.dp)
                            )
                        }
                    }
                } else {
                    items(liveFixtures, key = { "live_${it.id}" }) { fx ->
                        val linked = predictions.filter {
                            it.fixtureId == fx.id || it.fixtureId == fx.externalMatchId
                        }
                        LiveMatchPredictionCard(
                            fixture = fx,
                            linkedPredictions = linked,
                            onSettleClick = { settlingFixture = fx }
                        )
                    }
                }

                item {
                    Text(
                        text = "ALL FIXTURES & SETTLEMENT ARCHIVE (${nonLiveFixtures.size})",
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.secondary,
                        fontWeight = FontWeight.Bold
                    )
                }

                if (nonLiveFixtures.isEmpty()) {
                    item {
                        Surface(
                            shape = MaterialTheme.shapes.medium,
                            color = MaterialTheme.colorScheme.surfaceVariant,
                            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Text(
                                "No settled or upcoming fixtures recorded yet.",
                                style = MaterialTheme.typography.bodyMedium,
                                modifier = Modifier.padding(16.dp)
                            )
                        }
                    }
                } else {
                    items(nonLiveFixtures, key = { it.id }) { fx ->
                        Surface(
                            shape = MaterialTheme.shapes.medium,
                            color = MaterialTheme.colorScheme.surfaceVariant,
                            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Row(
                                modifier = Modifier.padding(14.dp),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Column(modifier = Modifier.weight(1f)) {
                                    Text("${fx.homeTeam} vs ${fx.awayTeam}", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                                    Text("${fx.competition} • ${fx.matchStatus}", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                    if (fx.homeGoals != null && fx.awayGoals != null) {
                                        Text(
                                            "Final Score: ${fx.homeGoals} - ${fx.awayGoals}",
                                            style = MaterialTheme.typography.labelMedium,
                                            color = MaterialTheme.colorScheme.primary
                                        )
                                    }
                                }
                                if (fx.matchStatus != "FINISHED") {
                                    OutlinedButton(
                                        onClick = { settlingFixture = fx },
                                        modifier = Modifier.minimumInteractiveComponentSize()
                                    ) {
                                        Text("Settle Score")
                                    }
                                } else {
                                    StatusPill(
                                        text = "FT ${fx.homeGoals ?: 0}-${fx.awayGoals ?: 0}",
                                        containerColor = MaterialTheme.colorScheme.primaryContainer,
                                        contentColor = MaterialTheme.colorScheme.primary
                                    )
                                }
                            }
                        }
                    }
                }
            }

            ResultsTab.ANALYTICS -> {
                item {
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            StatTile("Accuracy", String.format(Locale.US, "%.1f%%", summary.accuracy * 100), "${summary.wonCount}/${summary.settledCount}", modifier = Modifier.weight(1f))
                            StatTile("Brier Score", String.format(Locale.US, "%.4f", summary.brierScore), "Lower is better", accentColor = MaterialTheme.colorScheme.secondary, modifier = Modifier.weight(1f))
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            StatTile("Log Loss", String.format(Locale.US, "%.4f", summary.logLoss), "Calibration ${String.format(Locale.US, "%.3f", summary.calibrationError)}", modifier = Modifier.weight(1f))
                            StatTile("Flat-Unit ROI", String.format(Locale.US, "%+.2f%%", summary.roiPercent), "P/L ${String.format(Locale.US, "%+.2f u", summary.netProfitUnits)}", accentColor = if (summary.roiPercent >= 0) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.error, modifier = Modifier.weight(1f))
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            StatTile("Precision / Recall", "${String.format(Locale.US, "%.1f%%", summary.precision * 100)} / ${String.format(Locale.US, "%.1f%%", summary.recall * 100)}", "Positive selections", modifier = Modifier.weight(1f))
                            StatTile("Max Drawdown", String.format(Locale.US, "%.2f%%", summary.maxDrawdownPercent), "${summary.settledCombinations} combos settled", accentColor = MaterialTheme.colorScheme.tertiary, modifier = Modifier.weight(1f))
                        }
                    }
                }

                item {
                    EquityCurveChart(predictions = predictions)
                }
            }

            ResultsTab.BACKTEST -> {
                item {
                    Surface(
                        shape = MaterialTheme.shapes.large,
                        color = MaterialTheme.colorScheme.surfaceVariant,
                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Text("Controlled Self-Improvement Engine", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                            Text(
                                "Walk-forward validation evaluates settled predictions without modifying production rules until statistically verified and promoted.",
                                style = MaterialTheme.typography.bodyMedium,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                            Button(
                                onClick = onRunBacktest,
                                modifier = Modifier.fillMaxWidth().minimumInteractiveComponentSize().testTag("run_backtest_button")
                            ) {
                                Icon(Icons.Rounded.Science, contentDescription = null)
                                Spacer(Modifier.width(8.dp))
                                Text("Run Walk-Forward Backtest")
                            }
                        }
                    }
                }

                items(backtests, key = { it.id }) { run ->
                    Surface(
                        shape = MaterialTheme.shapes.large,
                        color = MaterialTheme.colorScheme.surfaceVariant,
                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Text("${run.modelVersion} (${run.sampleCount} samples)", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                                StatusPill(
                                    text = if (run.promoted) "PROMOTED" else "CANDIDATE",
                                    containerColor = if (run.promoted) MaterialTheme.colorScheme.primaryContainer else MaterialTheme.colorScheme.surface,
                                    contentColor = if (run.promoted) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurface
                                )
                            }
                            Text(run.notes, style = MaterialTheme.typography.bodyMedium)
                            Text(
                                "Brier=${String.format(Locale.US, "%.4f", run.brierScore)} • ROI=${String.format(Locale.US, "%+.2f%%", run.roiPercent)} • MaxDD=${String.format(Locale.US, "%.2f%%", run.maxDrawdownPercent)}",
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.secondary
                            )
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                if (!run.promoted) {
                                    Button(onClick = { onPromoteOrRollback(run, true) }, modifier = Modifier.minimumInteractiveComponentSize()) {
                                        Text("Promote Thresholds")
                                    }
                                } else {
                                    OutlinedButton(onClick = { onPromoteOrRollback(run, false) }, modifier = Modifier.minimumInteractiveComponentSize()) {
                                        Text("Rollback")
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    settlingFixture?.let { fx ->
        SettleScoreDialog(
            fixture = fx,
            onDismiss = { settlingFixture = null },
            onConfirm = { hg, ag ->
                onSettleMatch(fx, hg, ag)
                settlingFixture = null
            }
        )
    }
}

@Composable
private fun EquityCurveChart(predictions: List<MatchPrediction>) {
    val settled = remember(predictions) {
        predictions.filter { it.settlementStatus == "WON" || it.settlementStatus == "LOST" }.reversed()
    }
    val lineColor = MaterialTheme.colorScheme.primary
    val axisColor = MaterialTheme.colorScheme.outline

    Surface(
        shape = MaterialTheme.shapes.large,
        color = MaterialTheme.colorScheme.surfaceVariant,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(modifier = Modifier.padding(16.dp)) {
            Text("Cumulative Unit Equity Curve", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
            Spacer(Modifier.height(8.dp))
            if (settled.size < 2) {
                Text(
                    "Settle at least 2 predictions to render the verified cumulative equity curve.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            } else {
                val points = remember(settled) {
                    var eq = 0f
                    listOf(0f) + settled.map { p ->
                        eq += if (p.settlementStatus == "WON") (p.decimalOdds.toFloat() - 1f) else -1f
                        eq
                    }
                }
                Canvas(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(140.dp)
                ) {
                    val minY = points.minOrNull() ?: 0f
                    val maxY = points.maxOrNull() ?: 1f
                    val spanY = (maxY - minY).takeIf { it > 0.01f } ?: 1f
                    val zeroY = size.height - ((0f - minY) / spanY) * size.height
                    drawLine(
                        color = axisColor,
                        start = Offset(0f, zeroY.coerceIn(0f, size.height)),
                        end = Offset(size.width, zeroY.coerceIn(0f, size.height)),
                        strokeWidth = 2f
                    )
                    val path = Path()
                    points.forEachIndexed { idx, yVal ->
                        val x = (idx.toFloat() / (points.size - 1)) * size.width
                        val y = size.height - ((yVal - minY) / spanY) * size.height
                        if (idx == 0) path.moveTo(x, y) else path.lineTo(x, y)
                    }
                    drawPath(
                        path = path,
                        color = lineColor,
                        style = Stroke(width = 5f, cap = StrokeCap.Round)
                    )
                }
            }
        }
    }
}

@Composable
private fun SettleScoreDialog(
    fixture: FootballFixture,
    onDismiss: () -> Unit,
    onConfirm: (Long, Long) -> Unit
) {
    var homeGoals by remember { mutableStateOf((fixture.homeGoals ?: 2L).toString()) }
    var awayGoals by remember { mutableStateOf((fixture.awayGoals ?: 1L).toString()) }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Settle Official Final Score") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("${fixture.homeTeam} vs ${fixture.awayTeam}", fontWeight = FontWeight.Bold)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(value = homeGoals, onValueChange = { homeGoals = it }, label = { Text("Home Goals") }, modifier = Modifier.weight(1f))
                    OutlinedTextField(value = awayGoals, onValueChange = { awayGoals = it }, label = { Text("Away Goals") }, modifier = Modifier.weight(1f))
                }
            }
        },
        confirmButton = {
            Button(onClick = {
                val hg = homeGoals.toLongOrNull() ?: 0L
                val ag = awayGoals.toLongOrNull() ?: 0L
                onConfirm(hg.coerceAtLeast(0L), ag.coerceAtLeast(0L))
            }) { Text("Confirm Result") }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text("Cancel") }
        }
    )
}
