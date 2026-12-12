package com.example

import com.example.domain.engine.PoissonEngine
import com.example.domain.model.FootballFixture
import com.example.domain.model.MarketType
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class PoissonEngineTest {

    private fun attackFixture(
        id: String = "fx_1",
        homeScored: Double = 2.1,
        homeConceded: Double = 1.4,
        awayScored: Double = 1.8,
        awayConceded: Double = 1.5,
        homeXg: Double? = 2.0,
        awayXg: Double? = 1.7,
        oddsAgeMinutes: Long = 10L,
        sampleSizeMatches: Long = 18L,
        matchStatus: String = "SCHEDULED"
    ) = FootballFixture(
        id = id,
        source = "football-data.org",
        externalMatchId = id,
        competition = "Premier League",
        homeTeam = "Arsenal",
        awayTeam = "Tottenham",
        kickoffIso = "2026-12-10T19:30:00Z",
        kickoffEpochMs = 1796931000000L,
        retrievedAtIso = "2026-12-10T18:00:00Z",
        freshnessMinutes = 5L,
        matchStatus = matchStatus,
        homeAvgGoalsScored = homeScored,
        homeAvgGoalsConceded = homeConceded,
        awayAvgGoalsScored = awayScored,
        awayAvgGoalsConceded = awayConceded,
        leagueAvgGoals = 2.8,
        homeXg = homeXg,
        awayXg = awayXg,
        over25Odds = 1.72,
        bttsYesOdds = 1.68,
        oddsSource = "The Odds API",
        oddsAgeMinutes = oddsAgeMinutes,
        sampleSizeMatches = sampleSizeMatches
    )

    @Test
    fun `dixon coles matrix probabilities normalize to one`() {
        val calc = PoissonEngine.analyzeFixture(attackFixture())
        var sum = 0.0
        for (row in calc.goalMatrix) {
            for (cell in row) sum += cell
        }
        assertEquals(1.0, sum, 1e-6)
        assertTrue(calc.over25Probability in 0.02..0.96)
        assertTrue(calc.bttsProbability in 0.02..0.96)
        assertTrue(calc.expectedTotalGoals > 2.5)
    }

    @Test
    fun `high scoring fixture yields higher probabilities than low scoring defensive fixture`() {
        val high = PoissonEngine.analyzeFixture(attackFixture())
        val low = PoissonEngine.analyzeFixture(
            attackFixture(
                homeScored = 0.9,
                homeConceded = 0.7,
                awayScored = 0.8,
                awayConceded = 0.7,
                homeXg = 0.85,
                awayXg = 0.75
            )
        )
        assertTrue(high.over25Probability > low.over25Probability)
        assertTrue(high.bttsProbability > low.bttsProbability)
    }

    @Test
    fun `qa gate rejects stale odds and small sample sizes`() {
        val stale = attackFixture(oddsAgeMinutes = 180L)
        val staleCandidates = PoissonEngine.buildCandidatePredictions(stale, 0.50, 0.50, "poisson-dc-v1.2")
        assertTrue(staleCandidates.isNotEmpty())
        assertTrue(staleCandidates.all { it.verificationStatus == "REJECTED" })
        assertTrue(staleCandidates.all { it.rejectionReason?.contains("Stale odds") == true })

        val lowSample = attackFixture(sampleSizeMatches = 3L)
        val lowSampleCandidates = PoissonEngine.buildCandidatePredictions(lowSample, 0.50, 0.50, "poisson-dc-v1.2")
        assertTrue(lowSampleCandidates.all { it.verificationStatus == "REJECTED" })

        val insufficient = attackFixture(sampleSizeMatches = 2L)
        assertTrue(PoissonEngine.buildCandidatePredictions(insufficient, 0.50, 0.50, "poisson-dc-v1.2").isEmpty())
    }

    @Test
    fun `finished fixture yields no pre-kickoff predictions`() {
        val finished = attackFixture(matchStatus = "FINISHED")
        val candidates = PoissonEngine.buildCandidatePredictions(finished, 0.50, 0.50, "poisson-dc-v1.2")
        assertTrue(candidates.isEmpty())
    }

    @Test
    fun `verified fixture produces pending review predictions for qualifying markets`() {
        val fx = attackFixture()
        val candidates = PoissonEngine.buildCandidatePredictions(fx, 0.55, 0.54, "poisson-dc-v1.2")
        assertTrue(candidates.any { it.market == MarketType.OVER_2_5.name })
        assertTrue(candidates.any { it.market == MarketType.BTTS_YES.name })
        assertTrue(candidates.all { it.verificationStatus == "PENDING_REVIEW" && it.rejectionReason == null })
    }
}
