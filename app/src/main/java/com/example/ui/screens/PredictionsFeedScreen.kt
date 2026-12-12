package com.example.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowForward
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Info
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material.icons.rounded.Settings
import androidx.compose.material.icons.rounded.Sync
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.minimumInteractiveComponentSize
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.example.R
import com.example.data.remote.FootballDataGateway
import com.example.domain.model.FootballFixture
import com.example.domain.model.MarketType
import com.example.domain.model.MatchPrediction
import com.example.domain.model.UserWorkspace
import com.example.ui.components.PredictionCard
import com.example.ui.components.ScorelineHeatmapCard
import com.example.ui.components.SettlementBadge
import com.example.ui.components.StatTile
import com.example.ui.components.StatusPill
import com.example.ui.components.TeamCrestBadge
import com.example.ui.components.VerificationBadge
import com.example.viewmodel.StreamState
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

private enum class FeedFilter(val label: String) {
    TODAY("Upcoming All"),
    OVER_25("Over 2.5"),
    BTTS("BTTS Yes"),
    REJECTED("Rejected QA"),
    ABOUT("Methodology")
}

private enum class KickoffHorizon(val label: String) {
    ALL("All Pre-KO"),
    NEXT_6H("Next 6h"),
    TODAY("Today"),
    H24("24h"),
    H48("48h")
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PredictionsFeedScreen(
    workspace: UserWorkspace,
    fixturesState: StreamState<List<FootballFixture>>,
    predictionsState: StreamState<List<MatchPrediction>>,
    isPipelineRunning: Boolean,
    onRunPipeline: () -> Unit,
    onSyncAllAndRun: () -> Unit = onRunPipeline,
    onOpenControlCentre: () -> Unit = {},
    onOpenLiveResults: () -> Unit = {},
    nowMs: Long = System.currentTimeMillis(),
    onAddFixture: (
        competition: String,
        homeTeam: String,
        awayTeam: String,
        kickoffIso: String,
        homeScored: Double,
        homeConceded: Double,
        awayScored: Double,
        awayConceded: Double,
        leagueAvg: Double,
        homeXg: Double?,
        awayXg: Double?,
        over25Odds: Double?,
        bttsOdds: Double?,
        bookmaker: String,
        sampleSize: Long
    ) -> Unit,
    modifier: Modifier = Modifier
) {
    var selectedFilter by remember { mutableStateOf(FeedFilter.TODAY) }
    var selectedHorizon by remember { mutableStateOf(KickoffHorizon.ALL) }
    var showAddFixtureSheet by remember { mutableStateOf(false) }
    var inspectedPrediction by remember { mutableStateOf<MatchPrediction?>(null) }

    val fixtures = (fixturesState as? StreamState.Success)?.data.orEmpty()
    val predictions = (predictionsState as? StreamState.Success)?.data.orEmpty()

    val fixtureById = remember(fixtures) {
        buildMap {
            fixtures.forEach { fx ->
                if (fx.id.isNotBlank()) put(fx.id, fx)
                if (fx.externalMatchId.isNotBlank()) put(fx.externalMatchId, fx)
            }
        }
    }

    val liveFixturesCount = remember(fixtures, nowMs) {
        fixtures.count { fx ->
            fx.matchStatus == "LIVE" || (fx.matchStatus == "SCHEDULED" && fx.kickoffEpochMs in 1L..nowMs)
        }
    }

    val todayPrefix = remember(workspace.timezone, nowMs) {
        SimpleDateFormat("yyyy-MM-dd", Locale.US).apply {
            timeZone = TimeZone.getTimeZone(workspace.timezone.ifBlank { "UTC" })
        }.format(Date(nowMs))
    }

    // Strict pre-kickoff gate: only matches NOT yet kicked off appear in upcoming picks
    val preKickoffVerified = remember(predictions, fixtureById, nowMs, selectedHorizon, todayPrefix) {
        predictions.filter { pred ->
            if (pred.verificationStatus != "VERIFIED" || pred.settlementStatus != "PENDING") return@filter false
            val linked = fixtureById[pred.fixtureId]
            if (linked != null && linked.matchStatus != "SCHEDULED") return@filter false
            val koMs = linked?.kickoffEpochMs?.takeIf { it > 0L }
                ?: FootballDataGateway.parseIsoEpochOrZero(pred.kickoffIso)
            if (koMs in 1L..nowMs) return@filter false

            when (selectedHorizon) {
                KickoffHorizon.ALL -> true
                KickoffHorizon.NEXT_6H -> koMs > nowMs && koMs <= nowMs + 6 * 3_600_000L
                KickoffHorizon.TODAY -> pred.kickoffIso.startsWith(todayPrefix) || (koMs > nowMs && koMs <= nowMs + 24 * 3_600_000L)
                KickoffHorizon.H24 -> koMs > nowMs && koMs <= nowMs + 24 * 3_600_000L
                KickoffHorizon.H48 -> koMs > nowMs && koMs <= nowMs + 48 * 3_600_000L
            }
        }
    }

    val rejectedPreds = remember(predictions) {
        predictions.filter { it.verificationStatus == "REJECTED" }
    }

    val filtered = when (selectedFilter) {
        FeedFilter.TODAY -> preKickoffVerified
        FeedFilter.OVER_25 -> preKickoffVerified.filter { it.market == MarketType.OVER_2_5.name }
        FeedFilter.BTTS -> preKickoffVerified.filter { it.market == MarketType.BTTS_YES.name }
        FeedFilter.REJECTED -> rejectedPreds
        FeedFilter.ABOUT -> emptyList()
    }
    val groupedByLeague = remember(filtered) {
        filtered.groupBy { it.competition.ifBlank { "Verified Competitions" } }
    }

    LazyColumn(
        modifier = modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        item {
            MatchdayHeroBanner(
                workspace = workspace,
                upcomingFixturesCount = fixtures.count { it.matchStatus == "SCHEDULED" && (it.kickoffEpochMs == 0L || it.kickoffEpochMs > nowMs) },
                liveCount = liveFixturesCount,
                verifiedCount = preKickoffVerified.size,
                rejectedCount = rejectedPreds.size,
                isPipelineRunning = isPipelineRunning,
                onSyncAllAndRun = onSyncAllAndRun,
                onRunPipeline = onRunPipeline,
                onOpenAddFixture = { showAddFixtureSheet = true }
            )
        }

        if (liveFixturesCount > 0) {
            item {
                Surface(
                    shape = MaterialTheme.shapes.medium,
                    color = MaterialTheme.colorScheme.errorContainer,
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.error.copy(alpha = 0.6f)),
                    modifier = Modifier
                        .fillMaxWidth()
                        .clickable { onOpenLiveResults() }
                        .testTag("live_matches_banner")
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 14.dp, vertical = 10.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            modifier = Modifier.weight(1f)
                        ) {
                            Box(
                                modifier = Modifier
                                    .size(8.dp)
                                    .clip(CircleShape)
                                    .background(MaterialTheme.colorScheme.error)
                            )
                            Text(
                                text = "$liveFixturesCount kicked-off match(es) moved to Live & Real-Time Tracker",
                                style = MaterialTheme.typography.labelMedium,
                                color = MaterialTheme.colorScheme.onErrorContainer,
                                fontWeight = FontWeight.Bold
                            )
                        }
                        Icon(
                            Icons.AutoMirrored.Rounded.ArrowForward,
                            contentDescription = "View live matches",
                            tint = MaterialTheme.colorScheme.error,
                            modifier = Modifier.size(18.dp)
                        )
                    }
                }
            }
        }

        item {
            LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                items(FeedFilter.entries) { filter ->
                    FilterChip(
                        selected = selectedFilter == filter,
                        onClick = { selectedFilter = filter },
                        label = { Text(filter.label) },
                        modifier = Modifier.testTag("feed_filter_${filter.name}")
                    )
                }
            }
        }

        if (selectedFilter != FeedFilter.REJECTED && selectedFilter != FeedFilter.ABOUT) {
            item {
                LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    items(KickoffHorizon.entries) { horizon ->
                        FilterChip(
                            selected = selectedHorizon == horizon,
                            onClick = { selectedHorizon = horizon },
                            label = { Text(horizon.label) },
                            modifier = Modifier.testTag("horizon_filter_${horizon.name}")
                        )
                    }
                }
            }
        }

        if (selectedFilter == FeedFilter.ABOUT) {
            item { AboutAndResponsibleGamblingCard() }
        } else if (filtered.isEmpty()) {
            item {
                EmptyMatchdayCard(
                    isRejectedTab = selectedFilter == FeedFilter.REJECTED,
                    isPipelineRunning = isPipelineRunning,
                    onSyncAllAndRun = onSyncAllAndRun,
                    onAddFixture = { showAddFixtureSheet = true },
                    onOpenControlCentre = onOpenControlCentre
                )
            }
        } else {
            groupedByLeague.forEach { (leagueName, leaguePreds) ->
                item(key = "league_header_$leagueName") {
                    LeagueGroupHeader(leagueName = leagueName, count = leaguePreds.size)
                }
                items(leaguePreds, key = { it.id.ifBlank { "${it.fixtureId}_${it.market}" } }) { prediction ->
                    PredictionCard(
                        prediction = prediction,
                        nowMs = nowMs,
                        onInspectClick = { inspectedPrediction = prediction }
                    )
                }
            }
        }
    }

    if (showAddFixtureSheet) {
        AddVerifiedFixtureSheet(
            onDismiss = { showAddFixtureSheet = false },
            onSave = { comp, home, away, kickoff, hS, hC, aS, aC, lAvg, hXg, aXg, o25, btts, bm, sample ->
                onAddFixture(comp, home, away, kickoff, hS, hC, aS, aC, lAvg, hXg, aXg, o25, btts, bm, sample)
                showAddFixtureSheet = false
            }
        )
    }

    inspectedPrediction?.let { pred ->
        val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
        ModalBottomSheet(
            onDismissRequest = { inspectedPrediction = null },
            sheetState = sheetState
        ) {
            MatchAnalysisDetailSheetContent(
                prediction = pred,
                onDismiss = { inspectedPrediction = null }
            )
        }
    }
}

@Composable
private fun MatchdayHeroBanner(
    workspace: UserWorkspace,
    upcomingFixturesCount: Int,
    liveCount: Int,
    verifiedCount: Int,
    rejectedCount: Int,
    isPipelineRunning: Boolean,
    onSyncAllAndRun: () -> Unit,
    onRunPipeline: () -> Unit,
    onOpenAddFixture: () -> Unit
) {
    Surface(
        shape = MaterialTheme.shapes.large,
        color = MaterialTheme.colorScheme.surfaceVariant,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
        modifier = Modifier.fillMaxWidth()
    ) {
        Box(modifier = Modifier.fillMaxWidth()) {
            Image(
                painter = painterResource(id = R.drawable.img_stadium_hero_1796918992163),
                contentDescription = null,
                contentScale = ContentScale.Crop,
                modifier = Modifier.matchParentSize()
            )
            Box(
                modifier = Modifier
                    .matchParentSize()
                    .background(
                        Brush.verticalGradient(
                            colors = listOf(
                                MaterialTheme.colorScheme.background.copy(alpha = 0.78f),
                                MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.96f)
                            )
                        )
                    )
            )
            Column(modifier = Modifier.padding(16.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = "PRE-KICKOFF MATCH FEED",
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.primary,
                            fontWeight = FontWeight.Bold
                        )
                        Spacer(Modifier.height(2.dp))
                        Text(
                            text = "${workspace.timezone} • ${workspace.activeModelVersion}",
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.ExtraBold,
                            color = MaterialTheme.colorScheme.onSurface
                        )
                    }
                    StatusPill(
                        text = if (liveCount > 0) "$liveCount LIVE" else if (workspace.automationActive) "AUTO ON" else "PAUSED",
                        containerColor = if (liveCount > 0) MaterialTheme.colorScheme.errorContainer else MaterialTheme.colorScheme.primaryContainer,
                        contentColor = if (liveCount > 0) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.primary
                    )
                }

                Spacer(Modifier.height(12.dp))

                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    StatTile(
                        label = "Pre-KO",
                        value = "$upcomingFixturesCount",
                        subtitle = "Not started",
                        modifier = Modifier.weight(1f)
                    )
                    StatTile(
                        label = "Verified",
                        value = "$verifiedCount",
                        subtitle = "O2.5≥${(workspace.over25Threshold * 100).toInt()}%",
                        modifier = Modifier.weight(1f)
                    )
                    StatTile(
                        label = "QA Gate",
                        value = "$rejectedCount",
                        subtitle = "Blocked picks",
                        accentColor = MaterialTheme.colorScheme.tertiary,
                        modifier = Modifier.weight(1f)
                    )
                }

                Spacer(Modifier.height(12.dp))

                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(
                        onClick = onSyncAllAndRun,
                        enabled = !isPipelineRunning,
                        modifier = Modifier
                            .weight(1.25f)
                            .minimumInteractiveComponentSize()
                            .testTag("sync_all_button")
                    ) {
                        if (isPipelineRunning) {
                            CircularProgressIndicator(
                                modifier = Modifier.size(16.dp),
                                strokeWidth = 2.dp,
                                color = MaterialTheme.colorScheme.onPrimary
                            )
                            Spacer(Modifier.width(6.dp))
                            Text("Syncing...", maxLines = 1)
                        } else {
                            Icon(Icons.Rounded.Sync, contentDescription = null, modifier = Modifier.size(18.dp))
                            Spacer(Modifier.width(6.dp))
                            Text("Sync APIs", maxLines = 1)
                        }
                    }
                    OutlinedButton(
                        onClick = onRunPipeline,
                        enabled = !isPipelineRunning,
                        modifier = Modifier
                            .weight(1.05f)
                            .minimumInteractiveComponentSize()
                            .testTag("run_pipeline_button")
                    ) {
                        Icon(Icons.Rounded.PlayArrow, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(4.dp))
                        Text("Run Model", maxLines = 1)
                    }
                    OutlinedButton(
                        onClick = onOpenAddFixture,
                        modifier = Modifier
                            .minimumInteractiveComponentSize()
                            .testTag("add_fixture_button")
                    ) {
                        Icon(Icons.Rounded.Add, contentDescription = "Add fixture")
                    }
                }
            }
        }
    }
}

@Composable
private fun LeagueGroupHeader(leagueName: String, count: Int) {
    Surface(
        shape = MaterialTheme.shapes.small,
        color = MaterialTheme.colorScheme.surface,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
        modifier = Modifier.fillMaxWidth()
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text(
                text = leagueName.uppercase(Locale.US),
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.secondary,
                fontWeight = FontWeight.Bold,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f)
            )
            StatusPill(
                text = "$count picks",
                containerColor = MaterialTheme.colorScheme.secondaryContainer,
                contentColor = MaterialTheme.colorScheme.secondary
            )
        }
    }
}

@Composable
private fun EmptyMatchdayCard(
    isRejectedTab: Boolean,
    isPipelineRunning: Boolean,
    onSyncAllAndRun: () -> Unit,
    onAddFixture: () -> Unit,
    onOpenControlCentre: () -> Unit
) {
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
                    .height(140.dp)
            ) {
                Image(
                    painter = painterResource(id = R.drawable.img_empty_pitch_1796918991836),
                    contentDescription = "Tactical pitch radar",
                    contentScale = ContentScale.Crop,
                    modifier = Modifier.fillMaxSize()
                )
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .background(
                            Brush.verticalGradient(
                                listOf(
                                    MaterialTheme.colorScheme.background.copy(alpha = 0.25f),
                                    MaterialTheme.colorScheme.surfaceVariant
                                )
                            )
                        )
                )
            }
            Column(
                modifier = Modifier.padding(horizontal = 18.dp, vertical = 14.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                Text(
                    text = if (isRejectedTab) "No QA-Rejected Predictions" else "No Upcoming Pre-Kickoff Matches in Filter",
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.Bold
                )
                Text(
                    text = "Only verified fixtures that have not yet kicked off appear here. Sync your Football & Odds feeds or add a pre-kickoff fixture below.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(
                        onClick = onSyncAllAndRun,
                        enabled = !isPipelineRunning,
                        modifier = Modifier.weight(1f).minimumInteractiveComponentSize()
                    ) {
                        Icon(Icons.Rounded.Sync, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(6.dp))
                        Text("Sync Live APIs")
                    }
                    OutlinedButton(
                        onClick = onAddFixture,
                        modifier = Modifier.minimumInteractiveComponentSize()
                    ) {
                        Icon(Icons.Rounded.Add, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(4.dp))
                        Text("Add Match")
                    }
                    OutlinedButton(
                        onClick = onOpenControlCentre,
                        modifier = Modifier.minimumInteractiveComponentSize()
                    ) {
                        Icon(Icons.Rounded.Settings, contentDescription = "API Setup", modifier = Modifier.size(16.dp))
                    }
                }
            }
        }
    }
}

@Composable
private fun AboutAndResponsibleGamblingCard() {
    Surface(
        shape = MaterialTheme.shapes.large,
        color = MaterialTheme.colorScheme.surfaceVariant,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(modifier = Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Rounded.Info, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
                Spacer(Modifier.width(8.dp))
                Text("About PitchIQ & Hybrid Engine", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
            }
            Text(
                "PitchIQ fuses live schedules & standings from football-data.org, team statistics & odds from API-Football, and decimal lines from The Odds API into an authoritative Dixon-Coles bivariate Poisson engine audited by Gemini 4 Hydrogen + verified-free OpenRouter agents.",
                style = MaterialTheme.typography.bodyMedium
            )
            Text("Responsible Gambling & Risk Disclosure", style = MaterialTheme.typography.titleMedium, color = MaterialTheme.colorScheme.tertiary, fontWeight = FontWeight.Bold)
            Text(
                "• Only upcoming matches (before kickoff) appear in pre-match picks and 3–20x slips.\n" +
                    "• Kicked-off matches move immediately to Live & Stats for real-time tracking.\n" +
                    "• No prediction is guaranteed; Brier Score, Log Loss, and losing slips remain permanently preserved.",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
    }
}

@Composable
private fun MatchAnalysisDetailSheetContent(
    prediction: MatchPrediction,
    onDismiss: () -> Unit
) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .heightIn(min = 320.dp, max = 640.dp)
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 20.dp, vertical = 8.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = "${prediction.competition} • ${prediction.kickoffIso.take(16).replace("T", " ")}",
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.secondary
                )
                Spacer(Modifier.height(4.dp))
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    TeamCrestBadge(teamName = prediction.homeTeam, isHome = true)
                    TeamCrestBadge(teamName = prediction.awayTeam, isHome = false)
                    Text(
                        text = "${prediction.homeTeam} vs ${prediction.awayTeam}",
                        style = MaterialTheme.typography.titleLarge,
                        fontWeight = FontWeight.ExtraBold,
                        modifier = Modifier.weight(1f)
                    )
                }
            }
            IconButton(onClick = onDismiss, modifier = Modifier.minimumInteractiveComponentSize()) {
                Icon(Icons.Rounded.Close, contentDescription = "Close match details")
            }
        }

        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            VerificationBadge(prediction.verificationStatus)
            SettlementBadge(prediction.settlementStatus)
            StatusPill(
                text = String.format(Locale.US, "Odds %.2f", prediction.decimalOdds),
                containerColor = MaterialTheme.colorScheme.primaryContainer,
                contentColor = MaterialTheme.colorScheme.primary
            )
        }

        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            StatTile(
                label = "Over 2.5",
                value = "${(prediction.over25Probability * 100).toInt()}%",
                subtitle = "xG ${String.format(Locale.US, "%.2f", prediction.expectedTotalGoals)}",
                modifier = Modifier.weight(1f)
            )
            StatTile(
                label = "BTTS Yes",
                value = "${(prediction.bttsProbability * 100).toInt()}%",
                subtitle = "λH ${String.format(Locale.US, "%.2f", prediction.expectedHomeGoals)} / λA ${String.format(Locale.US, "%.2f", prediction.expectedAwayGoals)}",
                accentColor = MaterialTheme.colorScheme.secondary,
                modifier = Modifier.weight(1f)
            )
            StatTile(
                label = "Edge EV",
                value = String.format(Locale.US, "%+.1f%%", prediction.edgeValue * 100.0),
                subtitle = "Conf ${(prediction.confidenceScore * 100).toInt()}%",
                accentColor = if (prediction.edgeValue >= 0) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.tertiary,
                modifier = Modifier.weight(1f)
            )
        }

        ScorelineHeatmapCard(
            homeTeam = prediction.homeTeam,
            awayTeam = prediction.awayTeam,
            expectedHomeGoals = prediction.expectedHomeGoals,
            expectedAwayGoals = prediction.expectedAwayGoals
        )

        HorizontalDivider(color = MaterialTheme.colorScheme.outline.copy(alpha = 0.45f))

        Text("Supporting Evidence", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.primary)
        Text(prediction.supportingEvidence, style = MaterialTheme.typography.bodyMedium)

        Text("Contradictory & Risk Notes", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.tertiary)
        Text(prediction.contradictoryEvidence, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)

        Spacer(Modifier.height(16.dp))
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun AddVerifiedFixtureSheet(
    onDismiss: () -> Unit,
    onSave: (String, String, String, String, Double, Double, Double, Double, Double, Double?, Double?, Double?, Double?, String, Long) -> Unit
) {
    var competition by remember { mutableStateOf("") }
    var homeTeam by remember { mutableStateOf("") }
    var awayTeam by remember { mutableStateOf("") }
    var kickoffIso by remember {
        mutableStateOf(
            SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ssXXX", Locale.US).format(Date(System.currentTimeMillis() + 7_200_000L))
        )
    }
    var homeScored by remember { mutableStateOf("1.85") }
    var homeConceded by remember { mutableStateOf("1.10") }
    var awayScored by remember { mutableStateOf("1.55") }
    var awayConceded by remember { mutableStateOf("1.35") }
    var leagueAvg by remember { mutableStateOf("2.75") }
    var homeXg by remember { mutableStateOf("") }
    var awayXg by remember { mutableStateOf("") }
    var over25Odds by remember { mutableStateOf("1.72") }
    var bttsOdds by remember { mutableStateOf("1.68") }
    var bookmaker by remember { mutableStateOf("Verified Bookmaker") }
    var sampleSize by remember { mutableStateOf("12") }
    var validationError by remember { mutableStateOf<String?>(null) }

    ModalBottomSheet(onDismissRequest = onDismiss) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = 360.dp, max = 640.dp)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp, vertical = 12.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Text("Add Verified Pre-Kickoff Fixture", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
            Text(
                "Enter genuine upcoming pre-kickoff team averages and bookmaker decimal odds.",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )

            OutlinedTextField(value = competition, onValueChange = { competition = it }, label = { Text("Competition / League") }, modifier = Modifier.fillMaxWidth())
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(value = homeTeam, onValueChange = { homeTeam = it }, label = { Text("Home Team") }, modifier = Modifier.weight(1f))
                OutlinedTextField(value = awayTeam, onValueChange = { awayTeam = it }, label = { Text("Away Team") }, modifier = Modifier.weight(1f))
            }
            OutlinedTextField(value = kickoffIso, onValueChange = { kickoffIso = it }, label = { Text("Future Kickoff ISO Timestamp") }, modifier = Modifier.fillMaxWidth())

            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(value = homeScored, onValueChange = { homeScored = it }, label = { Text("Home Avg GF") }, modifier = Modifier.weight(1f))
                OutlinedTextField(value = homeConceded, onValueChange = { homeConceded = it }, label = { Text("Home Avg GA") }, modifier = Modifier.weight(1f))
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(value = awayScored, onValueChange = { awayScored = it }, label = { Text("Away Avg GF") }, modifier = Modifier.weight(1f))
                OutlinedTextField(value = awayConceded, onValueChange = { awayConceded = it }, label = { Text("Away Avg GA") }, modifier = Modifier.weight(1f))
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(value = homeXg, onValueChange = { homeXg = it }, label = { Text("Home xG (Opt)") }, modifier = Modifier.weight(1f))
                OutlinedTextField(value = awayXg, onValueChange = { awayXg = it }, label = { Text("Away xG (Opt)") }, modifier = Modifier.weight(1f))
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(value = over25Odds, onValueChange = { over25Odds = it }, label = { Text("Over 2.5 Odds") }, modifier = Modifier.weight(1f))
                OutlinedTextField(value = bttsOdds, onValueChange = { bttsOdds = it }, label = { Text("BTTS Yes Odds") }, modifier = Modifier.weight(1f))
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(value = leagueAvg, onValueChange = { leagueAvg = it }, label = { Text("League Avg Goals") }, modifier = Modifier.weight(1f))
                OutlinedTextField(value = sampleSize, onValueChange = { sampleSize = it }, label = { Text("Sample Matches") }, modifier = Modifier.weight(1f))
            }
            OutlinedTextField(value = bookmaker, onValueChange = { bookmaker = it }, label = { Text("Bookmaker / Source") }, modifier = Modifier.fillMaxWidth())

            if (validationError != null) {
                Text(validationError!!, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodyMedium)
            }

            Button(
                onClick = {
                    val hs = homeScored.toDoubleOrNull()
                    val hc = homeConceded.toDoubleOrNull()
                    val asg = awayScored.toDoubleOrNull()
                    val ac = awayConceded.toDoubleOrNull()
                    val la = leagueAvg.toDoubleOrNull()
                    val smp = sampleSize.toLongOrNull()
                    if (competition.isBlank() || homeTeam.isBlank() || awayTeam.isBlank()) {
                        validationError = "Competition, Home Team, and Away Team are required."
                        return@Button
                    }
                    if (hs == null || hc == null || asg == null || ac == null || la == null || smp == null) {
                        validationError = "Enter valid numeric goal averages, league average, and sample size."
                        return@Button
                    }
                    onSave(
                        competition, homeTeam, awayTeam, kickoffIso,
                        hs, hc, asg, ac, la,
                        homeXg.toDoubleOrNull(), awayXg.toDoubleOrNull(),
                        over25Odds.toDoubleOrNull(), bttsOdds.toDoubleOrNull(),
                        bookmaker, smp
                    )
                },
                modifier = Modifier
                    .fillMaxWidth()
                    .minimumInteractiveComponentSize()
                    .testTag("save_fixture_button")
            ) {
                Text("Save Verified Fixture")
            }
            Spacer(Modifier.height(16.dp))
        }
    }
}
