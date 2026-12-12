package com.example.ui.theme

import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp

private val PitchDarkColorScheme = darkColorScheme(
    primary = EmeraldPrimary,
    onPrimary = OnEmerald,
    primaryContainer = EmeraldContainer,
    onPrimaryContainer = EmeraldPrimary,
    secondary = CyanTelemetry,
    onSecondary = Color(0xFF042030),
    secondaryContainer = CyanContainer,
    onSecondaryContainer = CyanTelemetry,
    tertiary = AmberRisk,
    onTertiary = Color(0xFF281900),
    tertiaryContainer = AmberContainer,
    onTertiaryContainer = AmberRisk,
    error = CrimsonLoss,
    onError = Color.White,
    errorContainer = CrimsonContainer,
    onErrorContainer = Color(0xFFFCA5A5),
    background = PitchVoid,
    onBackground = TextPrimaryDark,
    surface = PitchSurface,
    onSurface = TextPrimaryDark,
    surfaceVariant = PitchCard,
    onSurfaceVariant = TextSecondaryDark,
    surfaceContainerLow = PitchSurface,
    surfaceContainer = PitchCard,
    surfaceContainerHigh = PitchCardElevated,
    outline = PitchOutline
)

private val PitchLightColorScheme = lightColorScheme(
    primary = EmeraldLightPrimary,
    onPrimary = Color.White,
    primaryContainer = EmeraldLightContainer,
    onPrimaryContainer = Color(0xFF00210E),
    secondary = Color(0xFF0284C7),
    onSecondary = Color.White,
    secondaryContainer = Color(0xFFE0F2FE),
    onSecondaryContainer = Color(0xFF075985),
    tertiary = Color(0xFFD97706),
    onTertiary = Color.White,
    tertiaryContainer = Color(0xFFFEF3C7),
    onTertiaryContainer = Color(0xFF78350F),
    error = Color(0xFFDC2626),
    onError = Color.White,
    errorContainer = Color(0xFFFEE2E2),
    onErrorContainer = Color(0xFF7F1D1D),
    background = LightBg,
    onBackground = TextPrimaryLight,
    surface = LightSurface,
    onSurface = TextPrimaryLight,
    surfaceVariant = LightSurfaceVariant,
    onSurfaceVariant = TextSecondaryLight,
    surfaceContainerLow = LightSurface,
    surfaceContainer = LightSurfaceVariant,
    surfaceContainerHigh = Color(0xFFE2E8F0),
    outline = Color(0xFFCBD5E1)
)

val PitchShapes = Shapes(
    small = RoundedCornerShape(8.dp),
    medium = RoundedCornerShape(14.dp),
    large = RoundedCornerShape(20.dp),
    extraLarge = RoundedCornerShape(26.dp)
)

@Composable
fun PitchIQTheme(
    darkTheme: Boolean = true,
    content: @Composable () -> Unit
) {
    val colorScheme = if (darkTheme) PitchDarkColorScheme else PitchLightColorScheme
    MaterialTheme(
        colorScheme = colorScheme,
        typography = PitchTypography,
        shapes = PitchShapes,
        content = content
    )
}
