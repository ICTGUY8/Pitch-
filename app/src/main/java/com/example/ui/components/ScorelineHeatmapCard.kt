package com.example.ui.components

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.example.domain.engine.PoissonEngine
import java.util.Locale
import kotlin.math.abs

@Composable
fun TeamCrestBadge(
    teamName: String,
    isHome: Boolean,
    modifier: Modifier = Modifier
) {
    val initials = remember(teamName) { extractTeamMonogram(teamName) }
    val paletteSeed = remember(teamName) { abs(teamName.hashCode()) % 4 }

    val (containerColor, contentColor, ringColor) = when {
        isHome && paletteSeed % 2 == 0 -> Triple(
            MaterialTheme.colorScheme.primaryContainer,
            MaterialTheme.colorScheme.primary,
            MaterialTheme.colorScheme.primary.copy(alpha = 0.55f)
        )
        isHome -> Triple(
            MaterialTheme.colorScheme.secondaryContainer,
            MaterialTheme.colorScheme.secondary,
            MaterialTheme.colorScheme.secondary.copy(alpha = 0.55f)
        )
        paletteSeed % 2 == 0 -> Triple(
            MaterialTheme.colorScheme.tertiaryContainer,
            MaterialTheme.colorScheme.tertiary,
            MaterialTheme.colorScheme.tertiary.copy(alpha = 0.55f)
        )
        else -> Triple(
            MaterialTheme.colorScheme.surface,
            MaterialTheme.colorScheme.onSurface,
            MaterialTheme.colorScheme.outline
        )
    }

    Surface(
        modifier = modifier.size(36.dp),
        shape = CircleShape,
        color = containerColor,
        border = BorderStroke(1.5.dp, ringColor)
    ) {
        Box(contentAlignment = Alignment.Center) {
            Text(
                text = initials,
                style = MaterialTheme.typography.labelSmall,
                fontWeight = FontWeight.ExtraBold,
                color = contentColor,
                maxLines = 1
            )
        }
    }
}

private fun extractTeamMonogram(raw: String): String {
    val words = raw.trim()
        .split(Regex("\\s+"))
        .filter { it.isNotBlank() && it.lowercase(Locale.US) !in setOf("fc", "cf", "sc", "ac", "afc", "club") }
    return when {
        words.isEmpty() -> "IQ"
        words.size == 1 -> words[0].take(3).uppercase(Locale.US)
        words.size == 2 -> "${words[0].first()}${words[1].first()}".uppercase(Locale.US)
        else -> "${words[0].first()}${words[1].first()}${words[2].first()}".uppercase(Locale.US)
    }
}

@Composable
fun ScorelineHeatmapCard(
    homeTeam: String,
    awayTeam: String,
    expectedHomeGoals: Double,
    expectedAwayGoals: Double,
    modifier: Modifier = Modifier
) {
    val matrix = remember(expectedHomeGoals, expectedAwayGoals) {
        PoissonEngine.scorelineMatrix(expectedHomeGoals, expectedAwayGoals)
    }

    val (peakScore, peakProb, maxCellProb) = remember(matrix) {
        var bestH = 0
        var bestA = 0
        var bestP = 0.0
        for (h in 0..4) {
            for (a in 0..4) {
                val p = matrix[h][a]
                if (p > bestP) {
                    bestP = p
                    bestH = h
                    bestA = a
                }
            }
        }
        Triple("$bestH-$bestA", bestP, bestP.coerceAtLeast(0.05))
    }

    Surface(
        modifier = modifier
            .fillMaxWidth()
            .testTag("scoreline_heatmap_card"),
        shape = MaterialTheme.shapes.large,
        color = MaterialTheme.colorScheme.surface,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline.copy(alpha = 0.55f))
    ) {
        Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = "5×5 DIXON-COLES SCORELINE MATRIX",
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.primary,
                        fontWeight = FontWeight.Bold
                    )
                    Text(
                        text = "${homeTeam.take(14)} (Rows) vs ${awayTeam.take(14)} (Cols)",
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
                StatusPill(
                    text = "Peak $peakScore (${String.format(Locale.US, "%.1f%%", peakProb * 100)})",
                    containerColor = MaterialTheme.colorScheme.primaryContainer,
                    contentColor = MaterialTheme.colorScheme.primary
                )
            }

            // Column headers: Away goals 0..4
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(4.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = "H\\A",
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.width(28.dp)
                )
                for (a in 0..4) {
                    Text(
                        text = "$a",
                        style = MaterialTheme.typography.labelSmall,
                        fontWeight = FontWeight.Bold,
                        color = MaterialTheme.colorScheme.secondary,
                        textAlign = TextAlign.Center,
                        modifier = Modifier.weight(1f)
                    )
                }
            }

            // Rows 0..4 (Home goals)
            for (h in 0..4) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        text = "$h",
                        style = MaterialTheme.typography.labelSmall,
                        fontWeight = FontWeight.Bold,
                        color = MaterialTheme.colorScheme.primary,
                        textAlign = TextAlign.Center,
                        modifier = Modifier.width(28.dp)
                    )
                    for (a in 0..4) {
                        val p = matrix[h][a]
                        val intensity = (p / maxCellProb).toFloat().coerceIn(0.08f, 1f)
                        val isOver25 = (h + a) >= 3
                        val isPeak = "$h-$a" == peakScore
                        val baseColor = if (isOver25) {
                            MaterialTheme.colorScheme.primary
                        } else {
                            MaterialTheme.colorScheme.secondary
                        }
                        val cellBg = baseColor.copy(alpha = 0.08f + intensity * 0.34f)
                        val borderColor = if (isPeak) {
                            MaterialTheme.colorScheme.primary
                        } else {
                            MaterialTheme.colorScheme.outline.copy(alpha = 0.25f)
                        }

                        Box(
                            modifier = Modifier
                                .weight(1f)
                                .height(42.dp)
                                .clip(RoundedCornerShape(8.dp))
                                .background(cellBg)
                                .border(
                                    width = if (isPeak) 1.5.dp else 0.5.dp,
                                    color = borderColor,
                                    shape = RoundedCornerShape(8.dp)
                                ),
                            contentAlignment = Alignment.Center
                        ) {
                            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                                Text(
                                    text = "$h-$a",
                                    style = MaterialTheme.typography.labelSmall,
                                    fontWeight = if (isPeak) FontWeight.ExtraBold else FontWeight.SemiBold,
                                    color = MaterialTheme.colorScheme.onSurface
                                )
                                Text(
                                    text = String.format(Locale.US, "%.1f%%", p * 100.0),
                                    style = MaterialTheme.typography.labelSmall,
                                    color = if (isOver25) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant
                                )
                            }
                        }
                    }
                }
            }

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(12.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                LegendChip(color = MaterialTheme.colorScheme.primary, label = "Over 2.5 Cell")
                LegendChip(color = MaterialTheme.colorScheme.secondary, label = "Under 2.5 Cell")
                Spacer(Modifier.weight(1f))
                Text(
                    text = "ρ = -0.075 bivariate",
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        }
    }
}

@Composable
private fun LegendChip(color: androidx.compose.ui.graphics.Color, label: String) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
        Box(
            modifier = Modifier
                .size(8.dp)
                .clip(CircleShape)
                .background(color)
        )
        Text(
            text = label,
            style = MaterialTheme.typography.labelSmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
    }
}
