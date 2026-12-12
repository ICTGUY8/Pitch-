package com.example

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.AdminPanelSettings
import androidx.compose.material.icons.outlined.Analytics
import androidx.compose.material.icons.outlined.AutoAwesome
import androidx.compose.material.icons.outlined.Layers
import androidx.compose.material.icons.outlined.SportsSoccer
import androidx.compose.material.icons.rounded.AdminPanelSettings
import androidx.compose.material.icons.rounded.Analytics
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.DarkMode
import androidx.compose.material.icons.rounded.Layers
import androidx.compose.material.icons.rounded.LightMode
import androidx.compose.material.icons.rounded.Psychology
import androidx.compose.material.icons.rounded.SportsSoccer
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FloatingActionButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationRail
import androidx.compose.material3.NavigationRailItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.minimumInteractiveComponentSize
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.credentials.CredentialManager
import androidx.lifecycle.ViewModelProvider.AndroidViewModelFactory.Companion.APPLICATION_KEY
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import com.example.data.remote.AiProviderGateway
import com.example.data.remote.FootballDataGateway
import com.example.data.repository.PitchRepository
import com.example.domain.model.UserWorkspace
import com.example.security.SecureKeyVault
import com.example.security.configureAppCheck
import com.example.security.signOut
import com.example.ui.components.StatusPill
import com.example.ui.screens.AdminControlCentreScreen
import com.example.ui.screens.AssistantWorkspaceScreen
import com.example.ui.screens.AuthScreen
import com.example.ui.screens.OddsGroupsScreen
import com.example.ui.screens.PredictionsFeedScreen
import com.example.ui.screens.ResultsAndPerformanceScreen
import com.example.ui.theme.PitchIQTheme
import com.example.viewmodel.PitchViewModel
import com.example.viewmodel.StreamState
import com.google.firebase.Firebase
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.auth.auth
import com.google.firebase.firestore.FirebaseFirestore

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Surface
import androidx.compose.runtime.withFrameNanos
import com.google.firebase.auth.FirebaseUser
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

private enum class AppDestination(
    val label: String,
    val selectedIcon: ImageVector,
    val unselectedIcon: ImageVector
) {
    CONTROL("Control", Icons.Rounded.AdminPanelSettings, Icons.Outlined.AdminPanelSettings),
    INTELLIGENCE("Picks", Icons.Rounded.SportsSoccer, Icons.Outlined.SportsSoccer),
    ODDS("Odds 3-20", Icons.Rounded.Layers, Icons.Outlined.Layers),
    RESULTS("Live", Icons.Rounded.Analytics, Icons.Outlined.Analytics),
    ASSISTANT("AI Ops", Icons.Rounded.AutoAwesome, Icons.Outlined.AutoAwesome)
}

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(android.graphics.Color.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.dark(android.graphics.Color.TRANSPARENT)
        )

        val launchIntent = intent
        val appContext = applicationContext
        setContent {
            PitchIQAppRoot(
                launchIntent = launchIntent,
                appContext = appContext
            )
        }
    }
}

@Composable
fun PitchIQAppRoot(
    launchIntent: Intent?,
    appContext: android.content.Context
) {
    var isBootReady by remember { mutableStateOf(false) }
    var currentUser by remember { mutableStateOf<FirebaseUser?>(null) }

    LaunchedEffect(Unit) {
        // Complete first surface transaction immediately before initializing Firebase SDKs
        withFrameNanos { }
        withContext(Dispatchers.IO) {
            configureAppCheck(appContext, launchIntent)
            val databaseId = appContext.getString(R.string.firestore_database_id)
            FirebaseFirestore.getInstance(databaseId)
        }
        currentUser = Firebase.auth.currentUser
        isBootReady = true
    }

    DisposableEffect(isBootReady) {
        if (!isBootReady) return@DisposableEffect onDispose { }
        val listener = FirebaseAuth.AuthStateListener { auth ->
            currentUser = auth.currentUser
        }
        Firebase.auth.addAuthStateListener(listener)
        onDispose { Firebase.auth.removeAuthStateListener(listener) }
    }

    if (!isBootReady) {
        PitchIQTheme(darkTheme = true) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(MaterialTheme.colorScheme.background),
                contentAlignment = Alignment.Center
            ) {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Surface(
                        modifier = Modifier.size(64.dp),
                        shape = CircleShape,
                        color = MaterialTheme.colorScheme.primaryContainer
                    ) {
                        Box(contentAlignment = Alignment.Center) {
                            Icon(
                                imageVector = Icons.Rounded.SportsSoccer,
                                contentDescription = "PitchIQ",
                                tint = MaterialTheme.colorScheme.primary,
                                modifier = Modifier.size(34.dp)
                            )
                        }
                    }
                    Spacer(Modifier.height(12.dp))
                    Text(
                        text = "PitchIQ",
                        style = MaterialTheme.typography.titleLarge,
                        color = MaterialTheme.colorScheme.primary,
                        fontWeight = FontWeight.ExtraBold
                    )
                }
            }
        }
        return
    }

    val user = currentUser
    if (user == null) {
        PitchIQTheme(darkTheme = true) {
            AuthScreen(
                onAuthSuccess = { currentUser = Firebase.auth.currentUser }
            )
        }
    } else {
        val uid = user.uid
        key(uid) {
            AuthenticatedPitchShell(currentUserId = uid)
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AuthenticatedPitchShell(currentUserId: String) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    val viewModel: PitchViewModel = viewModel(
        key = currentUserId,
        factory = viewModelFactory {
            initializer {
                val app = checkNotNull(this[APPLICATION_KEY]) {
                    "APPLICATION_KEY missing from CreationExtras"
                }
                val databaseId = app.getString(R.string.firestore_database_id)
                val db = FirebaseFirestore.getInstance(databaseId)
                PitchViewModel(
                    repository = PitchRepository(db),
                    keyVault = SecureKeyVault(app),
                    aiGateway = AiProviderGateway(),
                    footballGateway = FootballDataGateway(),
                    currentUserId = currentUserId
                )
            }
        }
    )

    val workspaceState by viewModel.workspaceState.collectAsStateWithLifecycle()
    val providersState by viewModel.providersState.collectAsStateWithLifecycle()
    val modelsState by viewModel.modelsState.collectAsStateWithLifecycle()
    val agentsState by viewModel.agentsState.collectAsStateWithLifecycle()
    val fixturesState by viewModel.fixturesState.collectAsStateWithLifecycle()
    val predictionsState by viewModel.predictionsState.collectAsStateWithLifecycle()
    val combinationsState by viewModel.combinationsState.collectAsStateWithLifecycle()
    val agentTasksState by viewModel.agentTasksState.collectAsStateWithLifecycle()
    val memoryState by viewModel.assistantMemoryState.collectAsStateWithLifecycle()
    val messagesState by viewModel.assistantMessagesState.collectAsStateWithLifecycle()
    val errorsState by viewModel.systemErrorsState.collectAsStateWithLifecycle()
    val auditLogsState by viewModel.auditLogsState.collectAsStateWithLifecycle()
    val backtestRunsState by viewModel.backtestRunsState.collectAsStateWithLifecycle()
    val summary by viewModel.performanceSummary.collectAsStateWithLifecycle()
    val banner by viewModel.statusBanner.collectAsStateWithLifecycle()
    val isPipelineRunning by viewModel.isPipelineRunning.collectAsStateWithLifecycle()
    val streamingText by viewModel.streamingAssistantText.collectAsStateWithLifecycle()
    val isAssistantThinking by viewModel.isAssistantThinking.collectAsStateWithLifecycle()
    val nowMs by viewModel.currentClockMs.collectAsStateWithLifecycle()

    val fixtures = (fixturesState as? StreamState.Success)?.data.orEmpty()
    val predictions = (predictionsState as? StreamState.Success)?.data.orEmpty()
    val combinations = (combinationsState as? StreamState.Success)?.data.orEmpty()

    val liveMatchesCount = remember(fixtures, nowMs) {
        fixtures.count { fx ->
            fx.matchStatus == "LIVE" || (fx.matchStatus == "SCHEDULED" && fx.kickoffEpochMs in 1L..nowMs)
        }
    }
    val upcomingPicksCount = remember(fixtures, predictions, nowMs) {
        val fxById = fixtures.associateBy { it.id }
        predictions.count { p ->
            if (p.settlementStatus != "PENDING" || p.verificationStatus == "REJECTED") return@count false
            val fx = fxById[p.fixtureId]
            if (fx != null) {
                fx.matchStatus == "SCHEDULED" && (fx.kickoffEpochMs == 0L || fx.kickoffEpochMs > nowMs)
            } else {
                val ko = FootballDataGateway.parseIsoEpochOrZero(p.kickoffIso)
                ko == 0L || ko > nowMs
            }
        }
    }
    val preKickoffCombosCount = remember(combinations, fixtures, nowMs) {
        val fxById = fixtures.associateBy { it.id }
        combinations.count { combo ->
            combo.settlementStatus == "PENDING" && combo.parsedSelections().all { leg ->
                val fx = fxById[leg.fixtureId]
                fx == null || (fx.matchStatus == "SCHEDULED" && (fx.kickoffEpochMs == 0L || fx.kickoffEpochMs > nowMs))
            }
        }
    }

    val workspace = (workspaceState as? StreamState.Success)?.data ?: UserWorkspace(userId = currentUserId)
    var currentDest by remember { mutableStateOf(AppDestination.CONTROL) }
    var showFloatingAssistant by remember { mutableStateOf(false) }

    val snackbarHostState = remember { SnackbarHostState() }
    LaunchedEffect(banner) {
        if (!banner.isNullOrBlank()) {
            snackbarHostState.showSnackbar(banner!!)
            viewModel.clearBanner()
        }
    }

    if (currentDest != AppDestination.CONTROL) {
        BackHandler { currentDest = AppDestination.CONTROL }
    }

    PitchIQTheme(darkTheme = workspace.darkTheme) {
        BoxWithConstraints(modifier = Modifier.fillMaxSize()) {
            val isCompact = maxWidth < 600.dp
            Scaffold(
            contentWindowInsets = WindowInsets.safeDrawing,
            snackbarHost = { SnackbarHost(snackbarHostState) },
            topBar = {
                Surface(color = MaterialTheme.colorScheme.surface) {
                    Column {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(horizontal = 16.dp, vertical = 10.dp),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Column {
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                                ) {
                                    Text(
                                        text = "PitchIQ",
                                        style = MaterialTheme.typography.titleLarge,
                                        color = MaterialTheme.colorScheme.primary,
                                        fontWeight = FontWeight.ExtraBold
                                    )
                                    StatusPill(
                                        text = "PRO QUANT",
                                        containerColor = MaterialTheme.colorScheme.primaryContainer,
                                        contentColor = MaterialTheme.colorScheme.primary
                                    )
                                    if (liveMatchesCount > 0) {
                                        StatusPill(
                                            text = "LIVE ($liveMatchesCount)",
                                            containerColor = MaterialTheme.colorScheme.errorContainer,
                                            contentColor = MaterialTheme.colorScheme.error,
                                            modifier = Modifier
                                                .clickable { currentDest = AppDestination.RESULTS }
                                                .testTag("topbar_live_pill")
                                        )
                                    }
                                }
                                Text(
                                    text = "${currentDest.label} • ${workspace.operatingMode}",
                                    style = MaterialTheme.typography.labelSmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                            }
                            IconButton(
                                onClick = { viewModel.toggleDarkTheme(!workspace.darkTheme) },
                                modifier = Modifier
                                    .minimumInteractiveComponentSize()
                                    .testTag("theme_toggle_button")
                            ) {
                                Icon(
                                    imageVector = if (workspace.darkTheme) Icons.Rounded.LightMode else Icons.Rounded.DarkMode,
                                    contentDescription = "Toggle dark or light theme",
                                    tint = MaterialTheme.colorScheme.secondary
                                )
                            }
                        }
                        HorizontalDivider(color = MaterialTheme.colorScheme.outline.copy(alpha = 0.45f))
                    }
                }
            },
            bottomBar = {
                if (isCompact) {
                    NavigationBar {
                        AppDestination.entries.forEach { dest ->
                            val selected = currentDest == dest
                            NavigationBarItem(
                                selected = selected,
                                onClick = { currentDest = dest },
                                icon = {
                                    Icon(
                                        imageVector = if (selected) dest.selectedIcon else dest.unselectedIcon,
                                        contentDescription = dest.label
                                    )
                                },
                                label = { Text(dest.label, maxLines = 1) },
                                modifier = Modifier.testTag("nav_${dest.name}")
                            )
                        }
                    }
                }
            },
            floatingActionButton = {
                if (currentDest != AppDestination.ASSISTANT) {
                    FloatingActionButton(
                        onClick = { showFloatingAssistant = true },
                        containerColor = MaterialTheme.colorScheme.primary,
                        contentColor = MaterialTheme.colorScheme.onPrimary,
                        modifier = Modifier.testTag("floating_ai_fab")
                    ) {
                        Icon(Icons.Rounded.Psychology, contentDescription = "Open Floating AI Assistant")
                    }
                }
            }
        ) { innerPadding ->
            Row(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(innerPadding)
            ) {
                if (!isCompact) {
                    NavigationRail {
                        AppDestination.entries.forEach { dest ->
                            val selected = currentDest == dest
                            NavigationRailItem(
                                selected = selected,
                                onClick = { currentDest = dest },
                                icon = {
                                    Icon(
                                        imageVector = if (selected) dest.selectedIcon else dest.unselectedIcon,
                                        contentDescription = dest.label
                                    )
                                },
                                label = { Text(dest.label) },
                                modifier = Modifier.testTag("rail_${dest.name}")
                            )
                        }
                    }
                }

                Box(
                    modifier = Modifier.fillMaxSize(),
                    contentAlignment = Alignment.TopCenter
                ) {
                    val contentModifier = Modifier
                        .widthIn(max = 960.dp)
                        .fillMaxSize()

                    when (currentDest) {
                        AppDestination.CONTROL -> AdminControlCentreScreen(
                            workspace = workspace,
                            providersState = providersState,
                            modelsState = modelsState,
                            agentsState = agentsState,
                            agentTasksState = agentTasksState,
                            errorsState = errorsState,
                            auditLogsState = auditLogsState,
                            upcomingPicksCount = upcomingPicksCount,
                            liveMatchesCount = liveMatchesCount,
                            combosCount = preKickoffCombosCount,
                            isPipelineRunning = isPipelineRunning,
                            onOpenPicks = { currentDest = AppDestination.INTELLIGENCE },
                            onOpenOdds = { currentDest = AppDestination.ODDS },
                            onOpenLiveResults = { currentDest = AppDestination.RESULTS },
                            onToggleTheme = viewModel::toggleDarkTheme,
                            onToggleAutomation = viewModel::toggleAutomation,
                            onUpdateThresholds = viewModel::updateThresholds,
                            onAddOrUpdateProvider = viewModel::addOrUpdateProvider,
                            onRotateKey = viewModel::rotateProviderKey,
                            onDeleteProvider = viewModel::deleteProvider,
                            onTestDiscoverProvider = viewModel::testAndDiscoverProviderModels,
                            onTestFreeModel = viewModel::testFreeModel,
                            onAssignModelToAgent = viewModel::assignModelToAgent,
                            onToggleAgent = viewModel::toggleAgentEnabled,
                            onFetchFootballSource = viewModel::fetchFromFootballSource,
                            onSyncAllFeeds = viewModel::syncAllProvidersAndRunPipeline,
                            onResolveError = viewModel::resolveError,
                            onSignOut = {
                                signOut(CredentialManager.create(context), scope)
                            },
                            modifier = contentModifier
                        )
                        AppDestination.INTELLIGENCE -> PredictionsFeedScreen(
                            workspace = workspace,
                            fixturesState = fixturesState,
                            predictionsState = predictionsState,
                            isPipelineRunning = isPipelineRunning,
                            onRunPipeline = viewModel::runMultiAgentPipeline,
                            onSyncAllAndRun = viewModel::syncAllProvidersAndRunPipeline,
                            onOpenControlCentre = { currentDest = AppDestination.CONTROL },
                            onOpenLiveResults = { currentDest = AppDestination.RESULTS },
                            nowMs = nowMs,
                            onAddFixture = viewModel::addVerifiedFixture,
                            modifier = contentModifier
                        )
                        AppDestination.ODDS -> OddsGroupsScreen(
                            workspace = workspace,
                            combinationsState = combinationsState,
                            fixturesState = fixturesState,
                            predictionsState = predictionsState,
                            nowMs = nowMs,
                            onRegenerateCombos = viewModel::runMultiAgentPipeline,
                            onShowMessage = viewModel::showMessage,
                            modifier = contentModifier
                        )
                        AppDestination.RESULTS -> ResultsAndPerformanceScreen(
                            fixturesState = fixturesState,
                            predictionsState = predictionsState,
                            backtestRunsState = backtestRunsState,
                            summary = summary,
                            nowMs = nowMs,
                            onRefreshLive = viewModel::refreshLiveMatchesOnly,
                            onSettleMatch = viewModel::settleMatchResult,
                            onRunBacktest = viewModel::runWalkForwardBacktest,
                            onPromoteOrRollback = viewModel::promoteOrRollbackBacktest,
                            modifier = contentModifier
                        )
                        AppDestination.ASSISTANT -> AssistantWorkspaceScreen(
                            workspace = workspace,
                            messagesState = messagesState,
                            memoryState = memoryState,
                            streamingText = streamingText,
                            isThinking = isAssistantThinking,
                            onSetOperatingMode = viewModel::setOperatingMode,
                            onSendCommand = viewModel::sendAssistantCommand,
                            onApproveAction = viewModel::handleApprovalDecision,
                            modifier = contentModifier
                        )
                    }
                }
            }
            }

            if (showFloatingAssistant) {
                val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
                ModalBottomSheet(
                    onDismissRequest = { showFloatingAssistant = false },
                    sheetState = sheetState
                ) {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .heightIn(min = 360.dp, max = 560.dp)
                            .padding(bottom = 16.dp)
                    ) {
                        AssistantWorkspaceScreen(
                            workspace = workspace,
                            messagesState = messagesState,
                            memoryState = memoryState,
                            streamingText = streamingText,
                            isThinking = isAssistantThinking,
                            onSetOperatingMode = viewModel::setOperatingMode,
                            onSendCommand = viewModel::sendAssistantCommand,
                            onApproveAction = viewModel::handleApprovalDecision,
                            modifier = Modifier.fillMaxSize()
                        )
                    }
                }
            }
        }
    }
}
