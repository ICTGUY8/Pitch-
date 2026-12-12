package com.example

import android.content.Context
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.test.core.app.ApplicationProvider
import com.example.domain.model.FootballFixture
import com.example.domain.model.MarketType
import com.example.domain.model.MatchPrediction
import com.example.domain.model.UserWorkspace
import com.example.security.SecureKeyVault
import com.example.ui.screens.PredictionsFeedScreen
import com.example.ui.theme.PitchIQTheme
import com.example.viewmodel.StreamState
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36])
class ExampleRobolectricTest {

    @get:Rule
    val composeRule = createComposeRule()

    @Test
    fun `verify PitchIQ branding and firebase config resources`() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val appName = context.getString(R.string.app_name)
        val dbId = context.getString(R.string.firestore_database_id)
        assertEquals("PitchIQ", appName)
        assertTrue(dbId.isNotBlank())
    }

    @Test
    fun `verify api key masking never exposes middle secret characters`() {
        val masked = SecureKeyVault.maskSecret("sk-or-v1-1234567890abcdef")
        assertEquals("sk-o••••cdef", masked)
        assertTrue(!masked.contains("1234567890"))
    }

    @Test
    fun `predictions feed displays verified over 2_5 prediction card`() {
        val fx = FootballFixture(
            id = "fx_1",
            competition = "Premier League",
            homeTeam = "Liverpool",
            awayTeam = "Chelsea",
            kickoffIso = "2026-12-10T20:00:00Z"
        )
        val pred = MatchPrediction(
            id = "pred_1",
            fixtureId = "fx_1",
            homeTeam = "Liverpool",
            awayTeam = "Chelsea",
            competition = "Premier League",
            kickoffIso = "2026-12-10T20:00:00Z",
            market = MarketType.OVER_2_5.name,
            over25Probability = 0.66,
            bttsProbability = 0.61,
            selectedProbability = 0.66,
            decimalOdds = 1.75,
            edgeValue = 0.155,
            confidenceScore = 0.89,
            verificationStatus = "VERIFIED",
            settlementStatus = "PENDING"
        )

        composeRule.setContent {
            PitchIQTheme(darkTheme = true) {
                PredictionsFeedScreen(
                    workspace = UserWorkspace(),
                    fixturesState = StreamState.Success(listOf(fx)),
                    predictionsState = StreamState.Success(listOf(pred)),
                    isPipelineRunning = false,
                    onRunPipeline = {},
                    onAddFixture = { _, _, _, _, _, _, _, _, _, _, _, _, _, _, _ -> }
                )
            }
        }

        composeRule.onNodeWithTag("run_pipeline_button").assertIsDisplayed()
        composeRule.onNodeWithTag("prediction_card_pred_1").assertIsDisplayed()
        composeRule.onNodeWithText("Liverpool vs Chelsea").assertIsDisplayed()
        composeRule.onNodeWithText("Over 2.5 Goals").assertIsDisplayed()
    }
}
