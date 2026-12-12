package com.example

import com.example.data.remote.FootballDataGateway
import com.example.domain.engine.PoissonEngine
import com.example.domain.model.FootballFixture
import com.example.security.SecureKeyVault
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class FootballDataGatewayTest {

    private val gateway = FootballDataGateway()

    @Test
    fun `teamsEquivalent matches club aliases and ignores prefixes`() {
        assertTrue(gateway.teamsEquivalent("Manchester United FC", "Man Utd"))
        assertTrue(gateway.teamsEquivalent("Atlético de Madrid", "Atletico Madrid"))
        assertTrue(gateway.teamsEquivalent("Paris Saint-Germain FC", "PSG"))
        assertFalse(gateway.teamsEquivalent("Arsenal FC", "Chelsea FC"))
    }

    @Test
    fun `fuseFixturesWithStatsAndOdds merges standings stats and bookmaker odds across providers`() {
        val kickoffMs = 1_796_930_000_000L
        val statsFixture = FootballFixture(
            source = "football-data.org",
            externalMatchId = "fd_991",
            competition = "Premier League",
            homeTeam = "Manchester United FC",
            awayTeam = "Tottenham Hotspur",
            kickoffIso = "2026-12-10T20:00:00Z",
            kickoffEpochMs = kickoffMs,
            matchStatus = "SCHEDULED",
            homeAvgGoalsScored = 1.92,
            homeAvgGoalsConceded = 1.15,
            awayAvgGoalsScored = 1.65,
            awayAvgGoalsConceded = 1.40,
            leagueAvgGoals = 2.84,
            sampleSizeMatches = 14L
        )
        val oddsFixture = FootballFixture(
            source = "The Odds API",
            externalMatchId = "odds_abc",
            competition = "EPL",
            homeTeam = "Man Utd",
            awayTeam = "Spurs",
            kickoffIso = "2026-12-10T20:00:00Z",
            kickoffEpochMs = kickoffMs + 120_000L,
            matchStatus = "SCHEDULED",
            over25Odds = 1.66,
            bttsYesOdds = 1.58,
            oddsSource = "Bet365",
            sampleSizeMatches = 0L
        )

        val fused = gateway.fuseFixturesWithStatsAndOdds(
            existing = listOf(statsFixture),
            incoming = listOf(oddsFixture)
        )

        assertEquals(1, fused.size)
        val merged = fused.first()
        assertEquals(1.92, merged.homeAvgGoalsScored, 0.001)
        assertEquals(1.65, merged.awayAvgGoalsScored, 0.001)
        assertEquals(14L, merged.sampleSizeMatches)
        assertEquals(1.66, merged.over25Odds ?: 0.0, 0.001)
        assertEquals(1.58, merged.bttsYesOdds ?: 0.0, 0.001)
        assertEquals("Bet365", merged.oddsSource)
    }

    @Test
    fun `fuseFixturesWithStatsAndOdds applies final score settlement status`() {
        val kickoffMs = 1_796_930_000_000L
        val scheduled = FootballFixture(
            externalMatchId = "fd_100",
            homeTeam = "Arsenal FC",
            awayTeam = "Chelsea FC",
            kickoffEpochMs = kickoffMs,
            matchStatus = "SCHEDULED",
            sampleSizeMatches = 15L
        )
        val finished = FootballFixture(
            externalMatchId = "fd_100",
            homeTeam = "Arsenal FC",
            awayTeam = "Chelsea FC",
            kickoffEpochMs = kickoffMs,
            matchStatus = "FINISHED",
            homeGoals = 2L,
            awayGoals = 1L
        )

        val fused = gateway.fuseFixturesWithStatsAndOdds(listOf(scheduled), listOf(finished))
        assertEquals(1, fused.size)
        assertEquals("FINISHED", fused.first().matchStatus)
        assertEquals(2L, fused.first().homeGoals)
        assertEquals(1L, fused.first().awayGoals)
    }

    @Test
    fun `scorelineMatrix produces valid normalized probability grid for heatmap`() {
        val matrix = PoissonEngine.scorelineMatrix(1.85, 1.35)
        var sum = 0.0
        for (h in matrix.indices) {
            for (a in matrix[h].indices) {
                assertTrue(matrix[h][a] >= 0.0)
                sum += matrix[h][a]
            }
        }
        assertEquals(1.0, sum, 0.001)
    }

    @Test
    fun `buildConfigSecretFor ignores template placeholder strings`() {
        assertNull(SecureKeyVault.buildConfigSecretFor("OPENROUTER"))
        assertNull(SecureKeyVault.buildConfigSecretFor("FOOTBALL_DATA"))
        assertNull(SecureKeyVault.buildConfigSecretFor("API_FOOTBALL"))
        assertNull(SecureKeyVault.buildConfigSecretFor("THE_ODDS_API"))
        assertEquals("sk-o••••cdef", SecureKeyVault.maskSecret("sk-or-v1-1234567890abcdef"))
    }

    @Test
    fun `parseIsoEpochOrZero parses standard, fractional, and offset timestamps cleanly`() {
        val utcEpoch = FootballDataGateway.parseIsoEpochOrZero("2026-12-10T20:00:00Z")
        val millisEpoch = FootballDataGateway.parseIsoEpochOrZero("2026-12-10T20:00:00.000Z")
        val offsetEpoch = FootballDataGateway.parseIsoEpochOrZero("2026-12-10T23:00:00+03:00")
        assertTrue(utcEpoch > 0L)
        assertEquals(utcEpoch, millisEpoch)
        assertEquals(utcEpoch, offsetEpoch)
        assertEquals(0L, FootballDataGateway.parseIsoEpochOrZero("not-a-timestamp"))
    }

    @Test
    fun `fuseFixturesWithStatsAndOdds promotes SCHEDULED match to LIVE with in-play score`() {
        val kickoffMs = 1_796_930_000_000L
        val scheduled = FootballFixture(
            externalMatchId = "fd_202",
            homeTeam = "Liverpool",
            awayTeam = "Everton",
            kickoffEpochMs = kickoffMs,
            matchStatus = "SCHEDULED",
            sampleSizeMatches = 12L
        )
        val inPlay = FootballFixture(
            externalMatchId = "fd_202",
            homeTeam = "Liverpool",
            awayTeam = "Everton",
            kickoffEpochMs = kickoffMs,
            matchStatus = "LIVE",
            homeGoals = 2L,
            awayGoals = 1L
        )

        val fused = gateway.fuseFixturesWithStatsAndOdds(listOf(scheduled), listOf(inPlay))
        assertEquals(1, fused.size)
        assertEquals("LIVE", fused.first().matchStatus)
        assertEquals(2L, fused.first().homeGoals)
        assertEquals(1L, fused.first().awayGoals)
    }
}
