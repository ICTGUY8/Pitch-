package com.example.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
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
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.AutoGraph
import androidx.compose.material3.Button
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.minimumInteractiveComponentSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.example.R
import com.example.data.remote.FootballDataGateway
import com.example.domain.engine.OddsCombinationEngine
import com.example.domain.model.FootballFixture
import com.example.domain.model.MatchPrediction
import com.example.domain.model.OddsCombination
import com.example.domain.model.UserWorkspace
import com.example.ui.components.OddsCombinationCard
import com.example.ui.components.StatTile
import com.example.viewmodel.StreamState

@Composable
fun OddsGroupsScreen(
    workspace: UserWorkspace,
    combinationsState: StreamState<List<OddsCombination>>,
    fixturesState: StreamState<List<FootballFixture>> = StreamState.Success(emptyList()),
    predictionsState: StreamState<List<MatchPrediction>> = StreamState.Success(emptyList()),
    nowMs: Long = System.currentTimeMillis(),
    onRegenerateCombos: () -> Unit,
    onShowMessage: (String) -> Unit,
    modifier: Modifier = Modifier
) {
    val combos = (combinationsState as? StreamState.Success)?.data.orEmpty()
    val fixtures = (fixturesState as? StreamState.Success)?.data.orEmpty()
    val predictions = (predictionsState as? StreamState.Success)?.data.orEmpty()
    var selectedRange by remember { mutableStateOf("ALL") }
    var aboveTenOnly by remember { mutableStateOf(false) }

    val rangeChips = listOf("ALL") + OddsCombinationEngine.DEFAULT_RANGE_GROUPS.map { it.label }

    val fixtureById = remember(fixtures) {
        buildMap {
            fixtures.forEach { fx ->
                if (fx.id.isNotBlank()) put(fx.id, fx)
                if (fx.externalMatchId.isNotBlank()) put(fx.externalMatchId, fx)
            }
        }
    }
    val predById = remember(predictions) {
        predictions.associateBy { it.id }
    }

    // Strict Pre-Kickoff Slip Gate: exclude any combo whose legs already kicked off
    val preKickoffCombos = remember(combos, fixtureById, predById, nowMs) {
        combos.filter { combo ->
            if (combo.settlementStatus != "PENDING") return@filter false
            val legs = combo.parsedSelections()
            legs.all { leg ->
                val fx = fixtureById[leg.fixtureId]
                if (fx != null) {
                    fx.matchStatus == "SCHEDULED" && (fx.kickoffEpochMs == 0L || fx.kickoffEpochMs > nowMs)
                } else {
                    val p = predById[leg.predictionId]
                    val ko = p?.kickoffIso?.let { FootballDataGateway.parseIsoEpochOrZero(it) } ?: 0L
                    (p == null || p.settlementStatus == "PENDING") && (ko == 0L || ko > nowMs)
                }
            }
        }
    }

    val filtered = preKickoffCombos.filter { c ->
        val rangeOk = selectedRange == "ALL" || c.rangeGroup == selectedRange
        val aboveOk = !aboveTenOnly || c.combinedOdds >= 10.0
        rangeOk && aboveOk
    }

    LazyColumn(
        modifier = modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item {
            Surface(
                shape = MaterialTheme.shapes.large,
                color = MaterialTheme.colorScheme.surfaceVariant,
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(16.dp)) {
                    Text(
                        text = "PRE-KICKOFF SLIP STUDIO • 3.00–20.00x",
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.primary,
                        fontWeight = FontWeight.Bold
                    )
                    Spacer(Modifier.height(4.dp))
                    Text(
                        text = "Range ${workspace.minOdds}0–${workspace.maxOdds}0x • ${workspace.dailyCombinationTarget} Daily Tickets",
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.ExtraBold
                    )
                    Spacer(Modifier.height(4.dp))
                    Text(
                        text = "Only pre-kickoff matches are eligible. Multiplies verified prices (max 1 leg/match).",
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    Spacer(Modifier.height(12.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        StatTile(
                            label = "Pre-KO Slips",
                            value = "${preKickoffCombos.size}",
                            subtitle = "Target ${workspace.dailyCombinationTarget}",
                            modifier = Modifier.weight(1f)
                        )
                        StatTile(
                            label = "10.00x+ Tier",
                            value = "${preKickoffCombos.count { it.combinedOdds >= 10.0 }}",
                            subtitle = "High-multiplier",
                            accentColor = MaterialTheme.colorScheme.secondary,
                            modifier = Modifier.weight(1f)
                        )
                    }
                    Spacer(Modifier.height(12.dp))
                    Button(
                        onClick = onRegenerateCombos,
                        modifier = Modifier
                            .fillMaxWidth()
                            .minimumInteractiveComponentSize()
                            .testTag("generate_combos_button")
                    ) {
                        Icon(Icons.Rounded.AutoGraph, contentDescription = null)
                        Spacer(Modifier.width(8.dp))
                        Text("Build Pre-KO Slips (3.00–20.00x)")
                    }
                }
            }
        }

        item {
            LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                item {
                    FilterChip(
                        selected = aboveTenOnly,
                        onClick = { aboveTenOnly = !aboveTenOnly },
                        label = { Text("10.00x+") },
                        modifier = Modifier.testTag("filter_above_10")
                    )
                }
                items(rangeChips) { range ->
                    FilterChip(
                        selected = selectedRange == range,
                        onClick = { selectedRange = range },
                        label = { Text(range) },
                        modifier = Modifier.testTag("filter_range_$range")
                    )
                }
            }
        }

        if (filtered.isEmpty()) {
            item {
                Surface(
                    shape = MaterialTheme.shapes.large,
                    color = MaterialTheme.colorScheme.surfaceVariant,
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column {
                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(128.dp)
                        ) {
                            Image(
                                painter = painterResource(id = R.drawable.img_empty_pitch_1796918991836),
                                contentDescription = null,
                                contentScale = ContentScale.Crop,
                                modifier = Modifier.fillMaxSize()
                            )
                            Box(
                                modifier = Modifier
                                    .fillMaxSize()
                                    .background(
                                        Brush.verticalGradient(
                                            listOf(
                                                MaterialTheme.colorScheme.background.copy(alpha = 0.2f),
                                                MaterialTheme.colorScheme.surfaceVariant
                                            )
                                        )
                                    )
                            )
                        }
                        Column(
                            modifier = Modifier.padding(18.dp),
                            verticalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            Text(
                                text = "No Upcoming Slips in Selected Bracket",
                                style = MaterialTheme.typography.titleMedium,
                                fontWeight = FontWeight.Bold
                            )
                            Text(
                                text = "At least 2 upcoming pre-kickoff fixtures with real decimal odds are required to generate 3.00–20.00x tickets.",
                                style = MaterialTheme.typography.bodyMedium,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                    }
                }
            }
        } else {
            items(filtered, key = { it.id.ifBlank { "${it.targetGroup}_${it.combinedOdds}" } }) { combo ->
                OddsCombinationCard(
                    combo = combo,
                    onCopied = onShowMessage
                )
            }
        }
    }
}
