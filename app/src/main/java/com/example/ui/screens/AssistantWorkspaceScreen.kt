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
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.Send
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Psychology
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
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
import androidx.compose.ui.unit.dp
import com.example.domain.model.AssistantMemoryEntry
import com.example.domain.model.AssistantMessage
import com.example.domain.model.OperatingMode
import com.example.domain.model.UserWorkspace
import com.example.ui.components.StatusPill
import com.example.viewmodel.StreamState

private val QUICK_COMMANDS = listOf(
    "Analyse all today's football fixtures.",
    "Generate today's Over 2.5 predictions.",
    "Create 20 betting combinations with odds between 3 and 20.",
    "Compare all connected AI models.",
    "Run a complete system audit.",
    "Prepare the daily performance report.",
    "Why did you reject this match?"
)

@Composable
fun AssistantWorkspaceScreen(
    workspace: UserWorkspace,
    messagesState: StreamState<List<AssistantMessage>>,
    memoryState: StreamState<List<AssistantMemoryEntry>>,
    streamingText: String?,
    isThinking: Boolean,
    onSetOperatingMode: (String) -> Unit,
    onSendCommand: (String) -> Unit,
    onApproveAction: (AssistantMessage, Boolean) -> Unit,
    modifier: Modifier = Modifier
) {
    var inputText by remember { mutableStateOf("") }
    var showMemoryTab by remember { mutableStateOf(false) }

    val messages = (messagesState as? StreamState.Success)?.data.orEmpty()
    val memories = (memoryState as? StreamState.Success)?.data.orEmpty()

    Column(modifier = modifier.fillMaxSize()) {
        // Header + Mode Selector
        Surface(
            color = MaterialTheme.colorScheme.surfaceVariant,
            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline.copy(alpha = 0.45f)),
            modifier = Modifier.fillMaxWidth()
        ) {
            Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(
                            Icons.Rounded.Psychology,
                            contentDescription = "High Thinking AI",
                            tint = MaterialTheme.colorScheme.primary
                        )
                        Spacer(Modifier.width(8.dp))
                        Column {
                            Text("Autonomous AI Operations Manager", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                            Text("gemini-4-hydrogen • Thinking + Free Failover", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.primary)
                        }
                    }
                    FilterChip(
                        selected = showMemoryTab,
                        onClick = { showMemoryTab = !showMemoryTab },
                        label = { Text(if (showMemoryTab) "Chat" else "Memory (${memories.size})") },
                        modifier = Modifier.testTag("toggle_memory_tab")
                    )
                }

                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    OperatingMode.entries.forEach { mode ->
                        FilterChip(
                            selected = workspace.operatingMode == mode.name,
                            onClick = { onSetOperatingMode(mode.name) },
                            label = { Text(mode.name.lowercase().replaceFirstChar { it.uppercase() }) },
                            modifier = Modifier.testTag("mode_chip_${mode.name}")
                        )
                    }
                }
            }
        }

        if (showMemoryTab) {
            LazyColumn(
                modifier = Modifier.weight(1f),
                contentPadding = PaddingValues(16.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                if (memories.isEmpty()) {
                    item {
                        Text(
                            "Operational memory records decisions, model performance, rejected picks, and audit reports while distinguishing LIVE vs HISTORICAL scope.",
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                } else {
                    items(memories, key = { it.id }) { mem ->
                        Surface(
                            shape = MaterialTheme.shapes.medium,
                            color = MaterialTheme.colorScheme.surfaceVariant,
                            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline.copy(alpha = 0.4f)),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    StatusPill(
                                        text = mem.temporalScope,
                                        containerColor = if (mem.temporalScope == "LIVE") MaterialTheme.colorScheme.primaryContainer else MaterialTheme.colorScheme.secondaryContainer,
                                        contentColor = if (mem.temporalScope == "LIVE") MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.secondary
                                    )
                                    StatusPill(
                                        text = mem.category,
                                        containerColor = MaterialTheme.colorScheme.surface,
                                        contentColor = MaterialTheme.colorScheme.onSurface
                                    )
                                }
                                Text(mem.summary, style = MaterialTheme.typography.bodyMedium)
                            }
                        }
                    }
                }
            }
        } else {
            LazyColumn(
                modifier = Modifier.weight(1f),
                contentPadding = PaddingValues(16.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                item {
                    LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        items(QUICK_COMMANDS) { cmd ->
                            FilterChip(
                                selected = false,
                                onClick = { onSendCommand(cmd) },
                                label = { Text(cmd, maxLines = 1) },
                                leadingIcon = {
                                    Icon(Icons.Rounded.AutoAwesome, contentDescription = null, modifier = Modifier.size(16.dp))
                                }
                            )
                        }
                    }
                }

                if (messages.isEmpty() && !isThinking) {
                    item {
                        Surface(
                            shape = MaterialTheme.shapes.large,
                            color = MaterialTheme.colorScheme.surfaceVariant,
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Column(modifier = Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                Text("Ready for Operational Commands", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                                Text(
                                    "Tap a quick command above or ask the Autonomous AI Manager to analyze fixtures, discover free OpenRouter models, run system audits, or prepare performance reports.",
                                    style = MaterialTheme.typography.bodyMedium,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                            }
                        }
                    }
                }

                items(messages, key = { it.id }) { msg ->
                    val isUser = msg.role == "USER"
                    Surface(
                        shape = MaterialTheme.shapes.large,
                        color = if (isUser) MaterialTheme.colorScheme.primaryContainer else MaterialTheme.colorScheme.surfaceVariant,
                        border = BorderStroke(
                            1.dp,
                            if (msg.requiresApproval && msg.approvalStatus == "PENDING") {
                                MaterialTheme.colorScheme.tertiary
                            } else {
                                MaterialTheme.colorScheme.outline.copy(alpha = 0.4f)
                            }
                        ),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(modifier = Modifier.padding(14.dp)) {
                            Text(
                                text = when (msg.role) {
                                    "USER" -> "Administrator"
                                    "SYSTEM_TOOL" -> "Governance Tool"
                                    else -> "PitchIQ Autonomous AI"
                                },
                                style = MaterialTheme.typography.labelSmall,
                                color = if (isUser) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.secondary,
                                fontWeight = FontWeight.Bold
                            )
                            Spacer(Modifier.height(4.dp))
                            Text(msg.content, style = MaterialTheme.typography.bodyMedium)

                            if (msg.requiresApproval) {
                                Spacer(Modifier.height(10.dp))
                                if (msg.approvalStatus == "PENDING") {
                                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                        Button(
                                            onClick = { onApproveAction(msg, true) },
                                            modifier = Modifier.minimumInteractiveComponentSize().testTag("approve_action_${msg.id}")
                                        ) {
                                            Icon(Icons.Rounded.Check, contentDescription = null)
                                            Spacer(Modifier.width(4.dp))
                                            Text("Approve")
                                        }
                                        OutlinedButton(
                                            onClick = { onApproveAction(msg, false) },
                                            modifier = Modifier.minimumInteractiveComponentSize().testTag("deny_action_${msg.id}")
                                        ) {
                                            Icon(Icons.Rounded.Close, contentDescription = null)
                                            Spacer(Modifier.width(4.dp))
                                            Text("Deny")
                                        }
                                    }
                                } else {
                                    StatusPill(
                                        text = "Decision: ${msg.approvalStatus}",
                                        containerColor = MaterialTheme.colorScheme.surface,
                                        contentColor = MaterialTheme.colorScheme.primary
                                    )
                                }
                            }
                        }
                    }
                }

                if (isThinking) {
                    item {
                        Surface(
                            shape = MaterialTheme.shapes.large,
                            color = MaterialTheme.colorScheme.surfaceVariant,
                            border = BorderStroke(1.dp, MaterialTheme.colorScheme.primary.copy(alpha = 0.5f)),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Column(modifier = Modifier.padding(14.dp)) {
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    CircularProgressIndicator(modifier = Modifier.size(16.dp), strokeWidth = 2.dp)
                                    Spacer(Modifier.width(8.dp))
                                    Text(
                                        "gemini-4-hydrogen Thinking...",
                                        style = MaterialTheme.typography.labelMedium,
                                        color = MaterialTheme.colorScheme.primary
                                    )
                                }
                                if (!streamingText.isNullOrBlank()) {
                                    Spacer(Modifier.height(8.dp))
                                    Text(streamingText, style = MaterialTheme.typography.bodyMedium)
                                }
                            }
                        }
                    }
                }
            }
        }

        // Input Composer
        Surface(
            color = MaterialTheme.colorScheme.surface,
            tonalElevation = 4.dp,
            modifier = Modifier.fillMaxWidth()
        ) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(12.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                OutlinedTextField(
                    value = inputText,
                    onValueChange = { inputText = it },
                    placeholder = { Text("Instruct Autonomous AI Manager...") },
                    singleLine = false,
                    maxLines = 3,
                    modifier = Modifier
                        .weight(1f)
                        .testTag("assistant_input")
                )
                Spacer(Modifier.width(8.dp))
                IconButton(
                    onClick = {
                        val cmd = inputText.trim()
                        if (cmd.isNotEmpty()) {
                            inputText = ""
                            onSendCommand(cmd)
                        }
                    },
                    enabled = inputText.isNotBlank() && !isThinking,
                    modifier = Modifier
                        .minimumInteractiveComponentSize()
                        .testTag("assistant_send_button")
                ) {
                    Icon(
                        Icons.AutoMirrored.Rounded.Send,
                        contentDescription = "Send command",
                        tint = MaterialTheme.colorScheme.primary
                    )
                }
            }
        }
    }
}
