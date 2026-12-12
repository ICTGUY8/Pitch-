package com.example.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.Logout
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.Analytics
import androidx.compose.material.icons.rounded.Delete
import androidx.compose.material.icons.rounded.Key
import androidx.compose.material.icons.rounded.Layers
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.SportsSoccer
import androidx.compose.material.icons.rounded.Sync
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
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
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import com.example.domain.model.AgentTaskRecord
import com.example.domain.model.AiAgentConfig
import com.example.domain.model.AiModelRecord
import com.example.domain.model.AuditLogRecord
import com.example.domain.model.ProviderConfig
import com.example.domain.model.SystemErrorRecord
import com.example.domain.model.UserWorkspace
import com.example.ui.components.StatTile
import com.example.ui.components.StatusPill
import com.example.viewmodel.StreamState

private enum class AdminSection(val label: String) {
    SCHEDULE("Automation & Config"),
    PROVIDERS("AI Providers & Models"),
    AGENTS("12 Agents"),
    DATA_HEALTH("Data Sources & Logs")
}

private val AUTOMATION_TIMELINE = listOf(
    "00:30" to "Collect upcoming fixtures",
    "01:00" to "Refresh historical statistics",
    "02:00" to "Run preliminary Poisson predictions",
    "03:00" to "Perform independent critic & QA verification",
    "04:00" to "Generate 3.00–20.00 daily odds combinations",
    "05:00" to "Publish verified daily predictions",
    "Live" to "Refresh odds, monitor postponements & settle finished matches",
    "23:30" to "Generate daily performance & calibration report"
)

@Composable
fun AdminControlCentreScreen(
    workspace: UserWorkspace,
    providersState: StreamState<List<ProviderConfig>>,
    modelsState: StreamState<List<AiModelRecord>>,
    agentsState: StreamState<List<AiAgentConfig>>,
    agentTasksState: StreamState<List<AgentTaskRecord>>,
    errorsState: StreamState<List<SystemErrorRecord>>,
    auditLogsState: StreamState<List<AuditLogRecord>>,
    upcomingPicksCount: Int = 0,
    liveMatchesCount: Int = 0,
    combosCount: Int = 0,
    isPipelineRunning: Boolean = false,
    onOpenPicks: () -> Unit = {},
    onOpenOdds: () -> Unit = {},
    onOpenLiveResults: () -> Unit = {},
    onToggleTheme: (Boolean) -> Unit,
    onToggleAutomation: (Boolean) -> Unit,
    onUpdateThresholds: (Double, Double, Long, Double, Double, String) -> Unit,
    onAddOrUpdateProvider: (String?, String, String, String, String?, Long, Boolean) -> Unit,
    onRotateKey: (ProviderConfig, String) -> Unit,
    onDeleteProvider: (ProviderConfig) -> Unit,
    onTestDiscoverProvider: (ProviderConfig) -> Unit,
    onTestFreeModel: (AiModelRecord) -> Unit,
    onAssignModelToAgent: (AiModelRecord, AiAgentConfig) -> Unit,
    onToggleAgent: (AiAgentConfig, Boolean) -> Unit,
    onFetchFootballSource: (ProviderConfig) -> Unit,
    onSyncAllFeeds: () -> Unit = {},
    onResolveError: (SystemErrorRecord) -> Unit,
    onSignOut: () -> Unit,
    modifier: Modifier = Modifier
) {
    var section by remember { mutableStateOf(AdminSection.SCHEDULE) }
    var showAddProviderDialog by remember { mutableStateOf(false) }
    var rotateTarget by remember { mutableStateOf<ProviderConfig?>(null) }
    var assignModelTarget by remember { mutableStateOf<AiModelRecord?>(null) }
    var freeModelsOnlyFilter by remember { mutableStateOf(true) }

    val providers = (providersState as? StreamState.Success)?.data.orEmpty()
    val models = (modelsState as? StreamState.Success)?.data.orEmpty()
    val agents = (agentsState as? StreamState.Success)?.data.orEmpty()
    val tasks = (agentTasksState as? StreamState.Success)?.data.orEmpty()
    val errors = (errorsState as? StreamState.Success)?.data.orEmpty()
    val audits = (auditLogsState as? StreamState.Success)?.data.orEmpty()

    val footballTypes = setOf("FOOTBALL_DATA", "API_FOOTBALL", "THE_ODDS_API")
    val aiProviders = providers.filter { it.providerType !in footballTypes }
    val footballProviders = providers.filter { it.providerType in footballTypes }
    val connectedCount = providers.count { it.status == "CONNECTED" }

    LazyColumn(
        modifier = modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item {
            Surface(
                shape = MaterialTheme.shapes.large,
                color = MaterialTheme.colorScheme.surfaceVariant,
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline.copy(alpha = 0.7f)),
                modifier = Modifier.fillMaxWidth().testTag("control_homepage_header")
            ) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = "BROADCAST COMMAND CENTER",
                                style = MaterialTheme.typography.labelMedium,
                                color = MaterialTheme.colorScheme.secondary,
                                fontWeight = FontWeight.ExtraBold
                            )
                            Text(
                                text = "Live Ops, APIs & Pre-Kickoff Engine",
                                style = MaterialTheme.typography.titleMedium,
                                fontWeight = FontWeight.Bold
                            )
                        }
                        StatusPill(
                            text = if (workspace.automationActive) "AUTO ON" else "MANUAL",
                            containerColor = if (workspace.automationActive) MaterialTheme.colorScheme.primaryContainer else MaterialTheme.colorScheme.tertiaryContainer,
                            contentColor = if (workspace.automationActive) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.tertiary
                        )
                    }

                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                        StatTile(
                            label = "Pre-KO Picks",
                            value = upcomingPicksCount.toString(),
                            subtitle = "Not started",
                            accentColor = MaterialTheme.colorScheme.primary,
                            modifier = Modifier.weight(1f)
                        )
                        StatTile(
                            label = "Live Now",
                            value = liveMatchesCount.toString(),
                            subtitle = "In-play tracker",
                            accentColor = if (liveMatchesCount > 0) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.secondary,
                            modifier = Modifier.weight(1f)
                        )
                        StatTile(
                            label = "3-20x Slips",
                            value = combosCount.toString(),
                            subtitle = "Pre-KO accum.",
                            accentColor = MaterialTheme.colorScheme.secondary,
                            modifier = Modifier.weight(1f)
                        )
                        StatTile(
                            label = "APIs",
                            value = "$connectedCount/${providers.size}",
                            subtitle = "Connected",
                            accentColor = MaterialTheme.colorScheme.primary,
                            modifier = Modifier.weight(1f)
                        )
                    }

                    Button(
                        onClick = onSyncAllFeeds,
                        enabled = !isPipelineRunning,
                        modifier = Modifier
                            .fillMaxWidth()
                            .minimumInteractiveComponentSize()
                            .testTag("home_sync_run_button")
                    ) {
                        if (isPipelineRunning) {
                            CircularProgressIndicator(
                                modifier = Modifier.size(18.dp),
                                strokeWidth = 2.dp,
                                color = MaterialTheme.colorScheme.onPrimary
                            )
                            Spacer(Modifier.width(8.dp))
                            Text("Syncing Providers & Running Agents...")
                        } else {
                            Icon(Icons.Rounded.Sync, contentDescription = null)
                            Spacer(Modifier.width(8.dp))
                            Text("Sync All Feeds & Run Pre-KO Pipeline")
                        }
                    }

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        OutlinedButton(
                            onClick = onOpenPicks,
                            modifier = Modifier.weight(1f).minimumInteractiveComponentSize().testTag("quick_nav_picks")
                        ) {
                            Icon(Icons.Rounded.SportsSoccer, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(4.dp))
                            Text("Picks", maxLines = 1)
                        }
                        OutlinedButton(
                            onClick = onOpenOdds,
                            modifier = Modifier.weight(1f).minimumInteractiveComponentSize().testTag("quick_nav_odds")
                        ) {
                            Icon(Icons.Rounded.Layers, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(4.dp))
                            Text("3-20x", maxLines = 1)
                        }
                        OutlinedButton(
                            onClick = onOpenLiveResults,
                            modifier = Modifier.weight(1f).minimumInteractiveComponentSize().testTag("quick_nav_live")
                        ) {
                            Icon(Icons.Rounded.Analytics, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(4.dp))
                            Text("Live", maxLines = 1)
                        }
                    }
                }
            }
        }

        item {
            LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                items(AdminSection.entries) { sec ->
                    FilterChip(
                        selected = section == sec,
                        onClick = { section = sec },
                        label = { Text(sec.label) },
                        modifier = Modifier.testTag("admin_tab_${sec.name}")
                    )
                }
            }
        }

        when (section) {
            AdminSection.SCHEDULE -> {
                item {
                    WorkspaceConfigCard(
                        workspace = workspace,
                        onToggleTheme = onToggleTheme,
                        onToggleAutomation = onToggleAutomation,
                        onUpdateThresholds = onUpdateThresholds,
                        onSignOut = onSignOut
                    )
                }
                item {
                    Surface(
                        shape = MaterialTheme.shapes.large,
                        color = MaterialTheme.colorScheme.surfaceVariant,
                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline.copy(alpha = 0.45f)),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Text("Daily Automation Schedule (${workspace.timezone})", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                            AUTOMATION_TIMELINE.forEach { (time, desc) ->
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    StatusPill(
                                        text = time,
                                        containerColor = MaterialTheme.colorScheme.primaryContainer,
                                        contentColor = MaterialTheme.colorScheme.primary
                                    )
                                    Spacer(Modifier.width(10.dp))
                                    Text(desc, style = MaterialTheme.typography.bodyMedium)
                                }
                            }
                        }
                    }
                }
            }

            AdminSection.PROVIDERS -> {
                item {
                    Surface(
                        shape = MaterialTheme.shapes.medium,
                        color = MaterialTheme.colorScheme.primaryContainer.copy(alpha = 0.55f),
                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.primary.copy(alpha = 0.4f)),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Text(
                                "Hybrid AI Routing Active (Free-Only Policy)",
                                style = MaterialTheme.typography.labelLarge,
                                color = MaterialTheme.colorScheme.primary,
                                fontWeight = FontWeight.Bold
                            )
                            Text(
                                "Gemini runs via Firebase AI Logic (App Check, no API key needed). OpenRouter uses verified-free models via Secrets Panel (OPENROUTER_API_KEY) or encrypted Vault below.",
                                style = MaterialTheme.typography.bodyMedium,
                                color = MaterialTheme.colorScheme.onSurface
                            )
                        }
                    }
                }
                item {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text("AI Gateway & Providers", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                        Button(
                            onClick = { showAddProviderDialog = true },
                            modifier = Modifier.minimumInteractiveComponentSize().testTag("add_ai_provider_button")
                        ) {
                            Icon(Icons.Rounded.Add, contentDescription = null)
                            Spacer(Modifier.width(4.dp))
                            Text("Add Provider")
                        }
                    }
                }

                items(aiProviders, key = { it.id }) { p ->
                    ProviderCard(
                        provider = p,
                        onTest = { onTestDiscoverProvider(p) },
                        onRotateKey = { rotateTarget = p },
                        onDelete = { onDeleteProvider(p) }
                    )
                }

                item {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text("Free-Model Marketplace (${models.count { it.freeAvailable }} Free)", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                        FilterChip(
                            selected = freeModelsOnlyFilter,
                            onClick = { freeModelsOnlyFilter = !freeModelsOnlyFilter },
                            label = { Text("Free Only") },
                            modifier = Modifier.testTag("free_models_only_chip")
                        )
                    }
                }

                val displayedModels = if (freeModelsOnlyFilter) models.filter { it.freeAvailable } else models
                items(displayedModels, key = { it.id }) { model ->
                    Surface(
                        shape = MaterialTheme.shapes.medium,
                        color = MaterialTheme.colorScheme.surfaceVariant,
                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline.copy(alpha = 0.45f)),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(model.displayName, style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.Bold)
                                    Text("${model.providerName} • ${model.modelIdentifier}", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                }
                                StatusPill(
                                    text = if (model.freeAvailable) "FREE" else "PAID BLOCKED",
                                    containerColor = if (model.freeAvailable) MaterialTheme.colorScheme.primaryContainer else MaterialTheme.colorScheme.errorContainer,
                                    contentColor = if (model.freeAvailable) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.error
                                )
                            }
                            Text(
                                "Ctx=${model.contextCapacity} • Tools=${model.supportsTools} • JSON=${model.supportsStructuredOutput} • Latency=${model.latencyMs}ms • ${model.lastTestedStatus}",
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.secondary
                            )
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                OutlinedButton(onClick = { onTestFreeModel(model) }, modifier = Modifier.minimumInteractiveComponentSize()) {
                                    Text("Test Model")
                                }
                                Button(
                                    onClick = { assignModelTarget = model },
                                    enabled = model.freeAvailable,
                                    modifier = Modifier.minimumInteractiveComponentSize()
                                ) {
                                    Text("Assign to Agent")
                                }
                            }
                        }
                    }
                }
            }

            AdminSection.AGENTS -> {
                item {
                    Text("12 Coordinated Specialist Agents", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                }
                items(agents, key = { it.id }) { agent ->
                    Surface(
                        shape = MaterialTheme.shapes.medium,
                        color = MaterialTheme.colorScheme.surfaceVariant,
                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline.copy(alpha = 0.45f)),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Row(
                            modifier = Modifier.padding(14.dp),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text("${agent.agentCode}: ${agent.name}", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                                Text(agent.roleDescription, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                Spacer(Modifier.height(4.dp))
                                Text(
                                    "Primary: ${agent.assignedModelId.replace("gemini-4-carbon", "gemini-4-hydrogen")}",
                                    style = MaterialTheme.typography.labelSmall,
                                    color = MaterialTheme.colorScheme.primary
                                )
                                Text(
                                    "Fallback: ${agent.fallbackModelId.replace("gemini-4-carbon", "gemini-4-hydrogen")}",
                                    style = MaterialTheme.typography.labelSmall,
                                    color = MaterialTheme.colorScheme.secondary
                                )
                            }
                            Switch(
                                checked = agent.enabled,
                                onCheckedChange = { onToggleAgent(agent, it) }
                            )
                        }
                    }
                }

                item {
                    Text("Recent Structured Agent Pipeline Logs (${tasks.size})", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                }
                items(tasks.take(15), key = { it.id }) { task ->
                    Surface(
                        shape = MaterialTheme.shapes.medium,
                        color = MaterialTheme.colorScheme.surfaceVariant,
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(modifier = Modifier.padding(12.dp)) {
                            Text("${task.stage} • ${task.agentId}", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.primary)
                            Text(task.outputSummary, style = MaterialTheme.typography.bodyMedium)
                            Text("Confidence ${(task.confidence * 100).toInt()}% • ${task.executionStatus}", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                }
            }

            AdminSection.DATA_HEALTH -> {
                item {
                    Surface(
                        shape = MaterialTheme.shapes.medium,
                        color = MaterialTheme.colorScheme.secondaryContainer.copy(alpha = 0.55f),
                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.secondary.copy(alpha = 0.4f)),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Text(
                                "Cross-Provider Fixture & Odds Fusion",
                                style = MaterialTheme.typography.labelLarge,
                                color = MaterialTheme.colorScheme.secondary,
                                fontWeight = FontWeight.Bold
                            )
                            Text(
                                "Configure keys in AI Studio Secrets (FOOTBALL_DATA_API_KEY, API_FOOTBALL_KEY, THE_ODDS_API_KEY) or tap Set Key to encrypt locally.",
                                style = MaterialTheme.typography.bodyMedium
                            )
                            Button(
                                onClick = onSyncAllFeeds,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .minimumInteractiveComponentSize()
                                    .testTag("sync_all_football_feeds_button")
                            ) {
                                Icon(Icons.Rounded.Sync, contentDescription = null)
                                Spacer(Modifier.width(6.dp))
                                Text("Sync All Football & Odds Feeds")
                            }
                        }
                    }
                }
                item {
                    Text("Football Data Adapters", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                }
                items(footballProviders, key = { it.id }) { p ->
                    ProviderCard(
                        provider = p,
                        onTest = { onFetchFootballSource(p) },
                        onRotateKey = { rotateTarget = p },
                        onDelete = { onDeleteProvider(p) },
                        testLabel = "Sync & Test"
                    )
                }

                item {
                    Text("System Error Dashboard (${errors.size})", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                }
                if (errors.isEmpty()) {
                    item {
                        Text("No open system errors recorded.", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.primary)
                    }
                } else {
                    items(errors.take(15), key = { it.id }) { err ->
                        Surface(
                            shape = MaterialTheme.shapes.medium,
                            color = MaterialTheme.colorScheme.surfaceVariant,
                            border = BorderStroke(1.dp, MaterialTheme.colorScheme.error.copy(alpha = 0.4f)),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Row(
                                modifier = Modifier.padding(12.dp),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Column(modifier = Modifier.weight(1f)) {
                                    Text("[${err.severity}] ${err.sourceComponent}", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.error)
                                    Text(err.diagnosis, style = MaterialTheme.typography.bodyMedium)
                                    Text("Status: ${err.resolutionStatus}", style = MaterialTheme.typography.labelSmall)
                                }
                                if (err.resolutionStatus != "RESOLVED") {
                                    TextButton(onClick = { onResolveError(err) }) { Text("Resolve") }
                                }
                            }
                        }
                    }
                }

                item {
                    Text("Immutable Security & Audit Trail (${audits.size})", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                }
                items(audits.take(15), key = { it.id }) { log ->
                    Surface(shape = MaterialTheme.shapes.small, color = MaterialTheme.colorScheme.surfaceVariant, modifier = Modifier.fillMaxWidth()) {
                        Column(modifier = Modifier.padding(10.dp)) {
                            Text("${log.actor} • ${log.action}", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.primary)
                            Text(log.details, style = MaterialTheme.typography.bodyMedium)
                        }
                    }
                }
            }
        }
    }

    if (showAddProviderDialog) {
        AddProviderDialog(
            onDismiss = { showAddProviderDialog = false },
            onSave = { type, name, endpoint, key, prio ->
                onAddOrUpdateProvider(null, type, name, endpoint, key, prio, true)
                showAddProviderDialog = false
            }
        )
    }

    rotateTarget?.let { p ->
        RotateKeyDialog(
            provider = p,
            onDismiss = { rotateTarget = null },
            onSave = { newKey ->
                onRotateKey(p, newKey)
                rotateTarget = null
            }
        )
    }

    assignModelTarget?.let { model ->
        AssignModelDialog(
            model = model,
            agents = agents,
            onDismiss = { assignModelTarget = null },
            onAssign = { agent ->
                onAssignModelToAgent(model, agent)
                assignModelTarget = null
            }
        )
    }
}

@Composable
private fun WorkspaceConfigCard(
    workspace: UserWorkspace,
    onToggleTheme: (Boolean) -> Unit,
    onToggleAutomation: (Boolean) -> Unit,
    onUpdateThresholds: (Double, Double, Long, Double, Double, String) -> Unit,
    onSignOut: () -> Unit
) {
    var over25 by remember(workspace.over25Threshold) { mutableStateOf(workspace.over25Threshold.toString()) }
    var btts by remember(workspace.bttsThreshold) { mutableStateOf(workspace.bttsThreshold.toString()) }
    var target by remember(workspace.dailyCombinationTarget) { mutableStateOf(workspace.dailyCombinationTarget.toString()) }
    var minOdds by remember(workspace.minOdds) { mutableStateOf(workspace.minOdds.toString()) }
    var maxOdds by remember(workspace.maxOdds) { mutableStateOf(workspace.maxOdds.toString()) }
    var tz by remember(workspace.timezone) { mutableStateOf(workspace.timezone) }
    var showThresholdEditor by remember { mutableStateOf(false) }

    Surface(
        shape = MaterialTheme.shapes.large,
        color = MaterialTheme.colorScheme.surfaceVariant,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline.copy(alpha = 0.45f)),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                Column {
                    Text(workspace.displayName.ifBlank { "Administrator" }, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                    Text(workspace.email, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                OutlinedButton(onClick = onSignOut, modifier = Modifier.minimumInteractiveComponentSize().testTag("sign_out_button")) {
                    Icon(Icons.AutoMirrored.Rounded.Logout, contentDescription = "Sign out")
                    Spacer(Modifier.width(4.dp))
                    Text("Sign Out")
                }
            }

            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                Text("Daily Autonomous Schedule", style = MaterialTheme.typography.bodyLarge)
                Switch(checked = workspace.automationActive, onCheckedChange = onToggleAutomation)
            }
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                Text("Dark Intelligence Theme", style = MaterialTheme.typography.bodyLarge)
                Switch(checked = workspace.darkTheme, onCheckedChange = onToggleTheme)
            }

            Surface(
                shape = MaterialTheme.shapes.medium,
                color = MaterialTheme.colorScheme.surface,
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline.copy(alpha = 0.35f)),
                modifier = Modifier.fillMaxWidth()
            ) {
                Row(
                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            "Over 2.5 >= ${(workspace.over25Threshold * 100).toInt()}% • BTTS >= ${(workspace.bttsThreshold * 100).toInt()}%",
                            style = MaterialTheme.typography.labelLarge,
                            color = MaterialTheme.colorScheme.primary
                        )
                        Text(
                            "Odds ${workspace.minOdds}–${workspace.maxOdds}x • Target ${workspace.dailyCombinationTarget} • ${workspace.timezone}",
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                    TextButton(
                        onClick = { showThresholdEditor = !showThresholdEditor },
                        modifier = Modifier.minimumInteractiveComponentSize().testTag("toggle_thresholds_editor")
                    ) {
                        Text(if (showThresholdEditor) "Hide" else "Edit")
                    }
                }
            }

            if (showThresholdEditor) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(value = over25, onValueChange = { over25 = it }, label = { Text("Over 2.5 Min Prob") }, modifier = Modifier.weight(1f))
                    OutlinedTextField(value = btts, onValueChange = { btts = it }, label = { Text("BTTS Min Prob") }, modifier = Modifier.weight(1f))
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(value = minOdds, onValueChange = { minOdds = it }, label = { Text("Min Odds") }, modifier = Modifier.weight(1f))
                    OutlinedTextField(value = maxOdds, onValueChange = { maxOdds = it }, label = { Text("Max Odds") }, modifier = Modifier.weight(1f))
                    OutlinedTextField(value = target, onValueChange = { target = it }, label = { Text("Daily Target") }, modifier = Modifier.weight(1f))
                }
                OutlinedTextField(value = tz, onValueChange = { tz = it }, label = { Text("Configured Timezone") }, modifier = Modifier.fillMaxWidth())

                Button(
                    onClick = {
                        onUpdateThresholds(
                            over25.toDoubleOrNull() ?: workspace.over25Threshold,
                            btts.toDoubleOrNull() ?: workspace.bttsThreshold,
                            target.toLongOrNull() ?: workspace.dailyCombinationTarget,
                            minOdds.toDoubleOrNull() ?: workspace.minOdds,
                            maxOdds.toDoubleOrNull() ?: workspace.maxOdds,
                            tz.ifBlank { "Africa/Kampala" }
                        )
                        showThresholdEditor = false
                    },
                    modifier = Modifier.fillMaxWidth().minimumInteractiveComponentSize().testTag("save_config_button")
                ) {
                    Text("Save Thresholds & Settings")
                }
            }
        }
    }
}

@Composable
private fun ProviderCard(
    provider: ProviderConfig,
    onTest: () -> Unit,
    onRotateKey: () -> Unit,
    onDelete: () -> Unit,
    testLabel: String = "Test & Discover"
) {
    Surface(
        shape = MaterialTheme.shapes.medium,
        color = MaterialTheme.colorScheme.surfaceVariant,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline.copy(alpha = 0.45f)),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                Column(modifier = Modifier.weight(1f)) {
                    Text(provider.name, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                    Text(provider.endpoint, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                StatusPill(
                    text = provider.status,
                    containerColor = if (provider.status == "CONNECTED") MaterialTheme.colorScheme.primaryContainer else MaterialTheme.colorScheme.tertiaryContainer,
                    contentColor = if (provider.status == "CONNECTED") MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.tertiary
                )
            }
            Text(
                "Key: ${provider.maskedKeyHint} • Priority: ${provider.priority} • Latency: ${provider.lastLatencyMs}ms • Failures: ${provider.failureCount}",
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.secondary
            )
            if (!provider.lastError.isNullOrBlank()) {
                Text(provider.lastError, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.error)
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                Button(onClick = onTest, modifier = Modifier.minimumInteractiveComponentSize()) {
                    Icon(Icons.Rounded.Refresh, contentDescription = null)
                    Spacer(Modifier.width(4.dp))
                    Text(testLabel)
                }
                OutlinedButton(onClick = onRotateKey, modifier = Modifier.minimumInteractiveComponentSize()) {
                    Icon(Icons.Rounded.Key, contentDescription = null)
                    Spacer(Modifier.width(4.dp))
                    Text("Set Key")
                }
                IconButton(onClick = onDelete, modifier = Modifier.minimumInteractiveComponentSize()) {
                    Icon(Icons.Rounded.Delete, contentDescription = "Delete provider")
                }
            }
        }
    }
}

@Composable
private fun AddProviderDialog(
    onDismiss: () -> Unit,
    onSave: (String, String, String, String?, Long) -> Unit
) {
    var type by remember { mutableStateOf("OPENAI_COMPAT") }
    var name by remember { mutableStateOf("") }
    var endpoint by remember { mutableStateOf("https://openrouter.ai/api/v1") }
    var apiKey by remember { mutableStateOf("") }
    var priority by remember { mutableStateOf("5") }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Add AI or Data Provider") },
        text = {
            Column(modifier = Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(value = type, onValueChange = { type = it }, label = { Text("Type (OPENROUTER, GROQ, NVIDIA, OLLAMA, OPENAI_COMPAT)") })
                OutlinedTextField(value = name, onValueChange = { name = it }, label = { Text("Provider Name") })
                OutlinedTextField(value = endpoint, onValueChange = { endpoint = it }, label = { Text("API Base Endpoint") })
                OutlinedTextField(
                    value = apiKey,
                    onValueChange = { apiKey = it },
                    label = { Text("API Key (Encrypted at rest)") },
                    visualTransformation = PasswordVisualTransformation()
                )
                OutlinedTextField(value = priority, onValueChange = { priority = it }, label = { Text("Priority (1 = highest)") })
            }
        },
        confirmButton = {
            Button(onClick = {
                if (name.isNotBlank() && endpoint.isNotBlank()) {
                    onSave(type, name, endpoint, apiKey.takeIf { it.isNotBlank() }, priority.toLongOrNull() ?: 5L)
                }
            }) { Text("Save") }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text("Cancel") }
        }
    )
}

@Composable
private fun RotateKeyDialog(
    provider: ProviderConfig,
    onDismiss: () -> Unit,
    onSave: (String) -> Unit
) {
    var key by remember { mutableStateOf("") }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Encrypted Key for ${provider.name}") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("Keys are encrypted with Android Keystore AES-256-GCM and never written to Firestore or logs.", style = MaterialTheme.typography.bodyMedium)
                OutlinedTextField(
                    value = key,
                    onValueChange = { key = it },
                    label = { Text("New API Key") },
                    visualTransformation = PasswordVisualTransformation()
                )
            }
        },
        confirmButton = {
            Button(onClick = { if (key.isNotBlank()) onSave(key) }) { Text("Encrypt & Save") }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text("Cancel") }
        }
    )
}

@Composable
private fun AssignModelDialog(
    model: AiModelRecord,
    agents: List<AiAgentConfig>,
    onDismiss: () -> Unit,
    onAssign: (AiAgentConfig) -> Unit
) {
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Assign ${model.displayName}") },
        text = {
            Column(modifier = Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                agents.forEach { ag ->
                    OutlinedButton(
                        onClick = { onAssign(ag) },
                        modifier = Modifier.fillMaxWidth().minimumInteractiveComponentSize()
                    ) {
                        Text("${ag.agentCode}: ${ag.name}")
                    }
                }
            }
        },
        confirmButton = {
            TextButton(onClick = onDismiss) { Text("Close") }
        }
    )
}
