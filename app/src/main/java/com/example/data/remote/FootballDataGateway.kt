package com.example.data.remote

import android.util.Log
import com.example.domain.model.FootballFixture
import com.example.domain.model.ProviderConfig
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONArray
import org.json.JSONObject
import java.text.Normalizer
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.concurrent.TimeUnit
import kotlin.math.abs

data class FootballFetchResult(
    val success: Boolean,
    val sourceName: String,
    val latencyMs: Long,
    val fixtures: List<FootballFixture> = emptyList(),
    val statsEnrichedCount: Int = 0,
    val oddsAttachedCount: Int = 0,
    val errorMessage: String? = null
)

/**
 * Provider-independent Football Data & Odds Integration Layer.
 * Wires real HTTP adapters for:
 *  1. football-data.org v4 (/matches + /competitions/{code}/standings for real Home/Away goal averages)
 *  2. API-Football v3 (/fixtures + /teams/statistics + /odds for Over 2.5 & BTTS Yes)
 *  3. The Odds API v4 (/sports + /odds totals + /events/{id}/odds totals,btts)
 * Never fabricates fixtures, team statistics, or decimal odds.
 */
class FootballDataGateway {

    private val httpClient: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(30, TimeUnit.SECONDS)
            .build()
    }

    suspend fun testAndFetchFixtures(
        provider: ProviderConfig,
        apiKey: String?,
        timezoneId: String = "Africa/Kampala"
    ): FootballFetchResult = withContext(Dispatchers.IO) {
        if (apiKey.isNullOrBlank()) {
            return@withContext FootballFetchResult(
                success = false,
                sourceName = provider.name,
                latencyMs = 0L,
                errorMessage = "Missing API key for ${provider.name}. Configure in Secrets panel or Provider Manager."
            )
        }
        val start = System.currentTimeMillis()
        try {
            when (provider.providerType) {
                "FOOTBALL_DATA" -> fetchFromFootballDataOrg(provider, apiKey, start)
                "API_FOOTBALL" -> fetchFromApiFootball(provider, apiKey, timezoneId, start)
                "THE_ODDS_API" -> fetchFromTheOddsApi(provider, apiKey, start)
                else -> FootballFetchResult(
                    success = false,
                    sourceName = provider.name,
                    latencyMs = 0L,
                    errorMessage = "Unsupported football data provider type: ${provider.providerType}"
                )
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Log.e(TAG, "Error fetching from ${provider.name}", e)
            FootballFetchResult(
                success = false,
                sourceName = provider.name,
                latencyMs = System.currentTimeMillis() - start,
                errorMessage = e.localizedMessage ?: "Network failure connecting to ${provider.name}"
            )
        }
    }

    // =========================================================================
    // 1. football-data.org v4: /matches + /competitions/{code}/standings
    // =========================================================================
    private data class TeamSplitStats(
        val homeScoredAvg: Double,
        val homeConcededAvg: Double,
        val awayScoredAvg: Double,
        val awayConcededAvg: Double,
        val totalPlayed: Long
    )

    private data class LeagueStandingsBundle(
        val leagueAvgGoals: Double,
        val teamsById: Map<Long, TeamSplitStats>,
        val teamsByName: Map<String, TeamSplitStats>
    )

    private fun fetchFromFootballDataOrg(
        provider: ProviderConfig,
        apiKey: String,
        startMs: Long
    ): FootballFetchResult {
        val base = provider.endpoint.trimEnd('/')
        val req = Request.Builder()
            .url("$base/matches")
            .header("X-Auth-Token", apiKey)
            .get()
            .build()

        httpClient.newCall(req).execute().use { resp ->
            val latency = System.currentTimeMillis() - startMs
            val body = resp.body?.string().orEmpty()
            if (!resp.isSuccessful) {
                return FootballFetchResult(
                    success = false,
                    sourceName = provider.name,
                    latencyMs = latency,
                    errorMessage = "football-data.org HTTP ${resp.code}: ${body.take(180)}"
                )
            }

            val nowIso = currentIsoUtc()
            val matches = JSONObject(body).optJSONArray("matches") ?: JSONArray()
            val rawMatches = mutableListOf<JSONObject>()
            val compCodes = LinkedHashSet<String>()

            for (i in 0 until minOf(matches.length(), 40)) {
                val m = matches.getJSONObject(i)
                rawMatches.add(m)
                val code = m.optJSONObject("competition")?.optString("code").orEmpty()
                if (code.isNotBlank() && compCodes.size < 5) {
                    compCodes.add(code)
                }
            }

            // Enrich competition standings (home/away goal splits + sample size)
            val standingsCache = mutableMapOf<String, LeagueStandingsBundle>()
            for (code in compCodes) {
                fetchFootballDataStandings(base, apiKey, code)?.let { bundle ->
                    standingsCache[code] = bundle
                }
            }

            var statsEnrichedCount = 0
            val fixtures = mutableListOf<FootballFixture>()
            for (m in rawMatches) {
                val matchId = m.optLong("id").toString()
                val compObj = m.optJSONObject("competition")
                val compName = compObj?.optString("name")?.takeIf { it.isNotBlank() } ?: "Football Competition"
                val compCode = compObj?.optString("code").orEmpty()
                val homeObj = m.optJSONObject("homeTeam") ?: continue
                val awayObj = m.optJSONObject("awayTeam") ?: continue
                val homeName = homeObj.optString("name").takeIf { it.isNotBlank() } ?: continue
                val awayName = awayObj.optString("name").takeIf { it.isNotBlank() } ?: continue
                val homeId = homeObj.optLong("id", -1L)
                val awayId = awayObj.optLong("id", -1L)
                val utcDate = m.optString("utcDate", nowIso)
                val statusRaw = m.optString("status", "SCHEDULED")
                val status = when (statusRaw) {
                    "FINISHED" -> "FINISHED"
                    "POSTPONED" -> "POSTPONED"
                    "CANCELLED" -> "CANCELLED"
                    "IN_PLAY", "PAUSED" -> "LIVE"
                    else -> "SCHEDULED"
                }

                val ftScore = m.optJSONObject("score")?.optJSONObject("fullTime")
                val hg = extractScoreInt(ftScore, "home", "homeTeam")
                val ag = extractScoreInt(ftScore, "away", "awayTeam")

                val bundle = standingsCache[compCode]
                val homeStats = bundle?.teamsById?.get(homeId) ?: bundle?.teamsByName?.get(normalizeTeamName(homeName))
                val awayStats = bundle?.teamsById?.get(awayId) ?: bundle?.teamsByName?.get(normalizeTeamName(awayName))

                val sampleSize = if (homeStats != null && awayStats != null) {
                    minOf(homeStats.totalPlayed, awayStats.totalPlayed)
                } else {
                    0L
                }
                if (sampleSize > 0) statsEnrichedCount++

                fixtures.add(
                    FootballFixture(
                        source = "football-data.org",
                        externalMatchId = "fd_$matchId",
                        competition = compName,
                        homeTeam = homeName,
                        awayTeam = awayName,
                        kickoffIso = utcDate,
                        kickoffEpochMs = parseIsoEpoch(utcDate),
                        retrievedAtIso = nowIso,
                        freshnessMinutes = 0L,
                        matchStatus = status,
                        homeGoals = hg,
                        awayGoals = ag,
                        homeAvgGoalsScored = homeStats?.homeScoredAvg ?: 0.0,
                        homeAvgGoalsConceded = homeStats?.homeConcededAvg ?: 0.0,
                        awayAvgGoalsScored = awayStats?.awayScoredAvg ?: 0.0,
                        awayAvgGoalsConceded = awayStats?.awayConcededAvg ?: 0.0,
                        leagueAvgGoals = bundle?.leagueAvgGoals ?: 2.65,
                        sampleSizeMatches = sampleSize
                    )
                )
            }

            return FootballFetchResult(
                success = true,
                sourceName = provider.name,
                latencyMs = System.currentTimeMillis() - startMs,
                fixtures = fixtures,
                statsEnrichedCount = statsEnrichedCount
            )
        }
    }

    private fun fetchFootballDataStandings(
        base: String,
        apiKey: String,
        competitionCode: String
    ): LeagueStandingsBundle? {
        return try {
            val req = Request.Builder()
                .url("$base/competitions/$competitionCode/standings")
                .header("X-Auth-Token", apiKey)
                .get()
                .build()
            httpClient.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) return null
                val json = JSONObject(resp.body?.string().orEmpty())
                val standingsArr = json.optJSONArray("standings") ?: return null

                val totalMap = mutableMapOf<Long, Triple<Double, Double, Long>>()
                val homeMap = mutableMapOf<Long, Pair<Double, Double>>()
                val awayMap = mutableMapOf<Long, Pair<Double, Double>>()
                val teamNames = mutableMapOf<Long, String>()

                var totalGoalsAll = 0.0
                var totalGamesAll = 0.0

                for (sIdx in 0 until standingsArr.length()) {
                    val block = standingsArr.getJSONObject(sIdx)
                    val type = block.optString("type", "TOTAL")
                    val table = block.optJSONArray("table") ?: continue
                    for (tIdx in 0 until table.length()) {
                        val row = table.getJSONObject(tIdx)
                        val teamObj = row.optJSONObject("team") ?: continue
                        val teamId = teamObj.optLong("id", -1L)
                        val tName = teamObj.optString("name")
                        if (teamId <= 0L || tName.isBlank()) continue
                        teamNames[teamId] = tName
                        val played = row.optLong("playedGames", 0L)
                        if (played <= 0L) continue
                        val gf = row.optDouble("goalsFor", 0.0)
                        val ga = row.optDouble("goalsAgainst", 0.0)
                        val avgFor = gf / played.toDouble()
                        val avgAgainst = ga / played.toDouble()

                        when (type) {
                            "TOTAL" -> {
                                totalMap[teamId] = Triple(avgFor, avgAgainst, played)
                                totalGoalsAll += gf
                                totalGamesAll += played.toDouble()
                            }
                            "HOME" -> homeMap[teamId] = avgFor to avgAgainst
                            "AWAY" -> awayMap[teamId] = avgFor to avgAgainst
                        }
                    }
                }

                if (totalMap.isEmpty()) return null
                val leagueAvg = if (totalGamesAll > 0.0) {
                    ((totalGoalsAll / totalGamesAll) * 2.0).coerceIn(1.6, 4.2)
                } else 2.65

                val byId = mutableMapOf<Long, TeamSplitStats>()
                val byName = mutableMapOf<String, TeamSplitStats>()

                for ((tid, totalTriple) in totalMap) {
                    val hSplit = homeMap[tid]
                    val aSplit = awayMap[tid]
                    val stats = TeamSplitStats(
                        homeScoredAvg = hSplit?.first ?: totalTriple.first,
                        homeConcededAvg = hSplit?.second ?: totalTriple.second,
                        awayScoredAvg = aSplit?.first ?: totalTriple.first,
                        awayConcededAvg = aSplit?.second ?: totalTriple.second,
                        totalPlayed = totalTriple.third
                    )
                    byId[tid] = stats
                    teamNames[tid]?.let { byName[normalizeTeamName(it)] = stats }
                }
                LeagueStandingsBundle(leagueAvg, byId, byName)
            }
        } catch (e: Exception) {
            Log.w(TAG, "Standings lookup skipped for $competitionCode: ${e.message}")
            null
        }
    }

    // =========================================================================
    // 2. API-Football v3: /fixtures + /teams/statistics + /odds
    // =========================================================================
    private data class ApiFootballTeamStats(
        val homeScoredAvg: Double,
        val homeConcededAvg: Double,
        val awayScoredAvg: Double,
        val awayConcededAvg: Double,
        val playedTotal: Long
    )

    private fun fetchFromApiFootball(
        provider: ProviderConfig,
        apiKey: String,
        timezoneId: String,
        startMs: Long
    ): FootballFetchResult {
        val base = provider.endpoint.trimEnd('/')
        val dateStr = SimpleDateFormat("yyyy-MM-dd", Locale.US).apply {
            timeZone = TimeZone.getTimeZone(timezoneId)
        }.format(Date())
        val req = Request.Builder()
            .url("$base/fixtures?date=$dateStr&timezone=$timezoneId")
            .header("x-apisports-key", apiKey)
            .get()
            .build()

        httpClient.newCall(req).execute().use { resp ->
            val latency = System.currentTimeMillis() - startMs
            val body = resp.body?.string().orEmpty()
            if (!resp.isSuccessful) {
                return FootballFetchResult(
                    success = false,
                    sourceName = provider.name,
                    latencyMs = latency,
                    errorMessage = "API-Football HTTP ${resp.code}: ${body.take(180)}"
                )
            }

            val root = JSONObject(body)
            val errorsObj = root.opt("errors")
            if (errorsObj is JSONObject && errorsObj.length() > 0) {
                return FootballFetchResult(
                    success = false,
                    sourceName = provider.name,
                    latencyMs = latency,
                    errorMessage = "API-Football error: ${errorsObj.toString().take(180)}"
                )
            }

            val nowIso = currentIsoUtc()
            val arr = root.optJSONArray("response") ?: JSONArray()
            val teamStatsCache = mutableMapOf<String, ApiFootballTeamStats?>()
            val fixtures = mutableListOf<FootballFixture>()

            var statsEnrichedCount = 0
            var oddsAttachedCount = 0
            var scheduledEnrichBudget = 6

            for (i in 0 until minOf(arr.length(), 35)) {
                val item = arr.getJSONObject(i)
                val fx = item.optJSONObject("fixture") ?: continue
                val leagueObj = item.optJSONObject("league")
                val leagueId = leagueObj?.optLong("id", -1L) ?: -1L
                val season = leagueObj?.optLong("season", 2026L) ?: 2026L
                val leagueName = leagueObj?.optString("name")?.takeIf { it.isNotBlank() } ?: "Unknown League"
                val teams = item.optJSONObject("teams") ?: continue
                val homeObj = teams.optJSONObject("home") ?: continue
                val awayObj = teams.optJSONObject("away") ?: continue
                val homeId = homeObj.optLong("id", -1L)
                val awayId = awayObj.optLong("id", -1L)
                val homeName = homeObj.optString("name").takeIf { it.isNotBlank() } ?: continue
                val awayName = awayObj.optString("name").takeIf { it.isNotBlank() } ?: continue
                val fixtureId = fx.optLong("id")
                val dateIso = fx.optString("date", nowIso)
                val shortStatus = fx.optJSONObject("status")?.optString("short") ?: "NS"
                val mappedStatus = when (shortStatus) {
                    "FT", "AET", "PEN" -> "FINISHED"
                    "PST" -> "POSTPONED"
                    "CANC", "ABD" -> "CANCELLED"
                    "1H", "HT", "2H", "ET", "LIVE" -> "LIVE"
                    else -> "SCHEDULED"
                }
                val goals = item.optJSONObject("goals")
                val hg = if (goals != null && !goals.isNull("home")) goals.optLong("home") else null
                val ag = if (goals != null && !goals.isNull("away")) goals.optLong("away") else null

                var homeScored = 0.0
                var homeConceded = 0.0
                var awayScored = 0.0
                var awayConceded = 0.0
                var sampleSize = 0L
                var over25Odds: Double? = null
                var bttsOdds: Double? = null
                var oddsSource: String? = null

                if (mappedStatus == "SCHEDULED" && scheduledEnrichBudget > 0 && leagueId > 0 && homeId > 0 && awayId > 0) {
                    scheduledEnrichBudget--
                    val hStats = teamStatsCache.getOrPut("$leagueId:$season:$homeId") {
                        fetchApiFootballTeamStats(base, apiKey, leagueId, season, homeId)
                    }
                    val aStats = teamStatsCache.getOrPut("$leagueId:$season:$awayId") {
                        fetchApiFootballTeamStats(base, apiKey, leagueId, season, awayId)
                    }
                    if (hStats != null && aStats != null) {
                        homeScored = hStats.homeScoredAvg
                        homeConceded = hStats.homeConcededAvg
                        awayScored = aStats.awayScoredAvg
                        awayConceded = aStats.awayConcededAvg
                        sampleSize = minOf(hStats.playedTotal, aStats.playedTotal)
                        if (sampleSize > 0) statsEnrichedCount++
                    }

                    val oddsTuple = fetchApiFootballOdds(base, apiKey, fixtureId)
                    if (oddsTuple != null) {
                        over25Odds = oddsTuple.first
                        bttsOdds = oddsTuple.second
                        oddsSource = oddsTuple.third
                        if (over25Odds != null || bttsOdds != null) oddsAttachedCount++
                    }
                }

                fixtures.add(
                    FootballFixture(
                        source = "API-Football",
                        externalMatchId = "af_$fixtureId",
                        competition = leagueName,
                        homeTeam = homeName,
                        awayTeam = awayName,
                        kickoffIso = dateIso,
                        kickoffEpochMs = parseIsoEpoch(dateIso),
                        retrievedAtIso = nowIso,
                        freshnessMinutes = 0L,
                        matchStatus = mappedStatus,
                        homeGoals = hg,
                        awayGoals = ag,
                        homeAvgGoalsScored = homeScored,
                        homeAvgGoalsConceded = homeConceded,
                        awayAvgGoalsScored = awayScored,
                        awayAvgGoalsConceded = awayConceded,
                        leagueAvgGoals = 2.70,
                        over25Odds = over25Odds,
                        bttsYesOdds = bttsOdds,
                        oddsSource = oddsSource,
                        oddsAgeMinutes = 0L,
                        sampleSizeMatches = sampleSize
                    )
                )
            }

            return FootballFetchResult(
                success = true,
                sourceName = provider.name,
                latencyMs = System.currentTimeMillis() - startMs,
                fixtures = fixtures,
                statsEnrichedCount = statsEnrichedCount,
                oddsAttachedCount = oddsAttachedCount
            )
        }
    }

    private fun fetchApiFootballTeamStats(
        base: String,
        apiKey: String,
        leagueId: Long,
        season: Long,
        teamId: Long
    ): ApiFootballTeamStats? {
        return try {
            val req = Request.Builder()
                .url("$base/teams/statistics?league=$leagueId&season=$season&team=$teamId")
                .header("x-apisports-key", apiKey)
                .get()
                .build()
            httpClient.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) return null
                val response = JSONObject(resp.body?.string().orEmpty()).optJSONObject("response") ?: return null
                val played = response.optJSONObject("fixtures")?.optJSONObject("played")?.optLong("total", 0L) ?: 0L
                val goalsForAvg = response.optJSONObject("goals")?.optJSONObject("for")?.optJSONObject("average")
                val goalsAgAvg = response.optJSONObject("goals")?.optJSONObject("against")?.optJSONObject("average")

                val hFor = goalsForAvg?.optString("home")?.toDoubleOrNull()
                    ?: goalsForAvg?.optString("total")?.toDoubleOrNull() ?: 0.0
                val aFor = goalsForAvg?.optString("away")?.toDoubleOrNull()
                    ?: goalsForAvg?.optString("total")?.toDoubleOrNull() ?: 0.0
                val hAg = goalsAgAvg?.optString("home")?.toDoubleOrNull()
                    ?: goalsAgAvg?.optString("total")?.toDoubleOrNull() ?: 0.0
                val aAg = goalsAgAvg?.optString("away")?.toDoubleOrNull()
                    ?: goalsAgAvg?.optString("total")?.toDoubleOrNull() ?: 0.0

                ApiFootballTeamStats(hFor, hAg, aFor, aAg, played)
            }
        } catch (_: Exception) {
            null
        }
    }

    private fun fetchApiFootballOdds(
        base: String,
        apiKey: String,
        fixtureId: Long
    ): Triple<Double?, Double?, String?>? {
        return try {
            val req = Request.Builder()
                .url("$base/odds?fixture=$fixtureId")
                .header("x-apisports-key", apiKey)
                .get()
                .build()
            httpClient.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) return null
                val arr = JSONObject(resp.body?.string().orEmpty()).optJSONArray("response") ?: return null
                if (arr.length() == 0) return null
                val bookmakers = arr.getJSONObject(0).optJSONArray("bookmakers") ?: return null
                var over25: Double? = null
                var bttsYes: Double? = null
                var bookmakerName: String? = null

                for (bIdx in 0 until bookmakers.length()) {
                    val bm = bookmakers.getJSONObject(bIdx)
                    val bmName = bm.optString("name").takeIf { it.isNotBlank() } ?: "API-Football Bookmaker"
                    val bets = bm.optJSONArray("bets") ?: continue
                    for (betIdx in 0 until bets.length()) {
                        val bet = bets.getJSONObject(betIdx)
                        val betName = bet.optString("name").lowercase()
                        val betId = bet.optInt("id", -1)
                        val values = bet.optJSONArray("values") ?: continue

                        if (betId == 5 || "over/under" in betName) {
                            for (vIdx in 0 until values.length()) {
                                val v = values.getJSONObject(vIdx)
                                val label = v.optString("value").lowercase()
                                val handicap = v.optString("handicap")
                                if (("over 2.5" in label || (label == "over" && handicap == "2.5")) && over25 == null) {
                                    over25 = v.optString("odd").toDoubleOrNull()?.takeIf { it >= 1.01 }
                                    if (over25 != null && bookmakerName == null) bookmakerName = bmName
                                }
                            }
                        } else if (betId == 8 || betId == 3 || "both teams" in betName) {
                            for (vIdx in 0 until values.length()) {
                                val v = values.getJSONObject(vIdx)
                                val label = v.optString("value").lowercase()
                                if (label == "yes" && bttsYes == null) {
                                    bttsYes = v.optString("odd").toDoubleOrNull()?.takeIf { it >= 1.01 }
                                    if (bttsYes != null && bookmakerName == null) bookmakerName = bmName
                                }
                            }
                        }
                    }
                    if (over25 != null && bttsYes != null) break
                }
                Triple(over25, bttsYes, bookmakerName)
            }
        } catch (_: Exception) {
            null
        }
    }

    // =========================================================================
    // 3. The Odds API v4: /sports + /odds (totals) + /events/{id}/odds (btts)
    // =========================================================================
    private fun fetchFromTheOddsApi(
        provider: ProviderConfig,
        apiKey: String,
        startMs: Long
    ): FootballFetchResult {
        val base = provider.endpoint.trimEnd('/')
        val activeSports = discoverActiveSoccerSports(base, apiKey)
            .ifEmpty { listOf("soccer_epl", "soccer_spain_la_liga", "soccer_germany_bundesliga", "soccer_italy_serie_a") }
            .take(4)

        val allFixtures = mutableListOf<FootballFixture>()
        var lastError: String? = null
        var eventBttsBudget = 6
        var oddsCount = 0

        for (sportKey in activeSports) {
            val req = Request.Builder()
                .url("$base/sports/$sportKey/odds/?apiKey=$apiKey&regions=uk,eu&markets=totals&oddsFormat=decimal")
                .get()
                .build()
            httpClient.newCall(req).execute().use { resp ->
                val body = resp.body?.string().orEmpty()
                if (!resp.isSuccessful) {
                    lastError = "The Odds API HTTP ${resp.code}: ${body.take(160)}"
                    return@use
                }
                val nowIso = currentIsoUtc()
                val arr = JSONArray(body)
                for (i in 0 until minOf(arr.length(), 15)) {
                    val obj = arr.getJSONObject(i)
                    val eventId = obj.optString("id")
                    val comp = obj.optString("sport_title", sportKey)
                    val home = obj.optString("home_team")
                    val away = obj.optString("away_team")
                    if (home.isBlank() || away.isBlank()) continue
                    val kickoff = obj.optString("commence_time", nowIso)

                    var (over25Price, bttsPrice, bookmakerName) = extractOddsApiPrices(obj.optJSONArray("bookmakers"))

                    // Fetch per-event BTTS + Totals markets for upcoming matches within budget
                    if (bttsPrice == null && eventBttsBudget > 0 && eventId.isNotBlank()) {
                        eventBttsBudget--
                        val evPrices = fetchOddsApiEventBtts(base, apiKey, sportKey, eventId)
                        if (evPrices != null) {
                            if (over25Price == null) over25Price = evPrices.first
                            bttsPrice = evPrices.second
                            if (bookmakerName == null) bookmakerName = evPrices.third
                        }
                    }

                    if (over25Price != null || bttsPrice != null) oddsCount++

                    allFixtures.add(
                        FootballFixture(
                            source = "The Odds API",
                            externalMatchId = "odds_$eventId",
                            competition = comp,
                            homeTeam = home,
                            awayTeam = away,
                            kickoffIso = kickoff,
                            kickoffEpochMs = parseIsoEpoch(kickoff),
                            retrievedAtIso = nowIso,
                            freshnessMinutes = 0L,
                            matchStatus = "SCHEDULED",
                            over25Odds = over25Price,
                            bttsYesOdds = bttsPrice,
                            oddsSource = bookmakerName ?: "The Odds API",
                            oddsAgeMinutes = 0L,
                            sampleSizeMatches = 0L
                        )
                    )
                }
            }
        }

        if (allFixtures.isEmpty() && lastError != null) {
            return FootballFetchResult(
                success = false,
                sourceName = provider.name,
                latencyMs = System.currentTimeMillis() - startMs,
                errorMessage = lastError
            )
        }

        return FootballFetchResult(
            success = true,
            sourceName = provider.name,
            latencyMs = System.currentTimeMillis() - startMs,
            fixtures = allFixtures,
            oddsAttachedCount = oddsCount
        )
    }

    private fun discoverActiveSoccerSports(base: String, apiKey: String): List<String> {
        return try {
            val req = Request.Builder().url("$base/sports?apiKey=$apiKey").get().build()
            httpClient.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) return emptyList()
                val arr = JSONArray(resp.body?.string().orEmpty())
                val preferredOrder = listOf(
                    "soccer_epl", "soccer_spain_la_liga", "soccer_germany_bundesliga",
                    "soccer_italy_serie_a", "soccer_france_ligue_one", "soccer_uefa_champs_league",
                    "soccer_uefa_europa_league", "soccer_netherlands_eredivisie"
                )
                val activeSoccer = mutableListOf<String>()
                for (i in 0 until arr.length()) {
                    val s = arr.getJSONObject(i)
                    val key = s.optString("key")
                    if (key.startsWith("soccer_") && s.optBoolean("active", false) && !s.optBoolean("has_outrights", false)) {
                        activeSoccer.add(key)
                    }
                }
                val sorted = preferredOrder.filter { it in activeSoccer } + activeSoccer.filter { it !in preferredOrder }
                sorted.distinct()
            }
        } catch (_: Exception) {
            emptyList()
        }
    }

    private fun fetchOddsApiEventBtts(
        base: String,
        apiKey: String,
        sportKey: String,
        eventId: String
    ): Triple<Double?, Double?, String?>? {
        return try {
            val req = Request.Builder()
                .url("$base/sports/$sportKey/events/$eventId/odds?apiKey=$apiKey&regions=uk,eu&markets=totals,btts&oddsFormat=decimal")
                .get()
                .build()
            httpClient.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) return null
                val json = JSONObject(resp.body?.string().orEmpty())
                extractOddsApiPrices(json.optJSONArray("bookmakers"))
            }
        } catch (_: Exception) {
            null
        }
    }

    private fun extractOddsApiPrices(bookmakers: JSONArray?): Triple<Double?, Double?, String?> {
        var over25Price: Double? = null
        var bttsYesPrice: Double? = null
        var bookmakerName: String? = null
        if (bookmakers == null) return Triple(null, null, null)

        for (bIdx in 0 until bookmakers.length()) {
            val bm = bookmakers.getJSONObject(bIdx)
            val bmTitle = bm.optString("title").takeIf { it.isNotBlank() }
            val markets = bm.optJSONArray("markets") ?: continue
            for (mIdx in 0 until markets.length()) {
                val m = markets.getJSONObject(mIdx)
                val mKey = m.optString("key")
                val outcomes = m.optJSONArray("outcomes") ?: continue
                if (mKey == "totals" && over25Price == null) {
                    for (oIdx in 0 until outcomes.length()) {
                        val o = outcomes.getJSONObject(oIdx)
                        if (o.optString("name").equals("Over", ignoreCase = true) && o.optDouble("point", -1.0) == 2.5) {
                            over25Price = o.optDouble("price", 0.0).takeIf { it >= 1.01 }
                            if (over25Price != null && bookmakerName == null) bookmakerName = bmTitle
                        }
                    }
                } else if (mKey == "btts" && bttsYesPrice == null) {
                    for (oIdx in 0 until outcomes.length()) {
                        val o = outcomes.getJSONObject(oIdx)
                        if (o.optString("name").equals("Yes", ignoreCase = true)) {
                            bttsYesPrice = o.optDouble("price", 0.0).takeIf { it >= 1.01 }
                            if (bttsYesPrice != null && bookmakerName == null) bookmakerName = bmTitle
                        }
                    }
                }
            }
            if (over25Price != null && bttsYesPrice != null) break
        }
        return Triple(over25Price, bttsYesPrice, bookmakerName)
    }

    // =========================================================================
    // 4. Cross-Provider Fixture Enrichment & Team Matching
    // =========================================================================
    fun fuseFixturesWithStatsAndOdds(
        existing: List<FootballFixture>,
        incoming: List<FootballFixture>
    ): List<FootballFixture> {
        val merged = existing.toMutableList()
        for (item in incoming) {
            val idx = merged.indexOfFirst { cand ->
                cand.externalMatchId == item.externalMatchId || matchesFixture(cand, item)
            }
            if (idx >= 0) {
                val cur = merged[idx]
                merged[idx] = cur.copy(
                    retrievedAtIso = item.retrievedAtIso.ifBlank { cur.retrievedAtIso },
                    freshnessMinutes = minOf(cur.freshnessMinutes, item.freshnessMinutes),
                    matchStatus = when (item.matchStatus) {
                        "FINISHED", "POSTPONED", "CANCELLED", "LIVE" -> item.matchStatus
                        else -> cur.matchStatus
                    },
                    homeGoals = item.homeGoals ?: cur.homeGoals,
                    awayGoals = item.awayGoals ?: cur.awayGoals,
                    homeAvgGoalsScored = if (item.homeAvgGoalsScored > 0.0) item.homeAvgGoalsScored else cur.homeAvgGoalsScored,
                    homeAvgGoalsConceded = if (item.homeAvgGoalsConceded > 0.0) item.homeAvgGoalsConceded else cur.homeAvgGoalsConceded,
                    awayAvgGoalsScored = if (item.awayAvgGoalsScored > 0.0) item.awayAvgGoalsScored else cur.awayAvgGoalsScored,
                    awayAvgGoalsConceded = if (item.awayAvgGoalsConceded > 0.0) item.awayAvgGoalsConceded else cur.awayAvgGoalsConceded,
                    leagueAvgGoals = if (item.sampleSizeMatches > 0L) item.leagueAvgGoals else cur.leagueAvgGoals,
                    homeXg = item.homeXg ?: cur.homeXg,
                    awayXg = item.awayXg ?: cur.awayXg,
                    over25Odds = item.over25Odds ?: cur.over25Odds,
                    bttsYesOdds = item.bttsYesOdds ?: cur.bttsYesOdds,
                    oddsSource = item.oddsSource ?: cur.oddsSource,
                    oddsAgeMinutes = if (item.over25Odds != null || item.bttsYesOdds != null) 0L else cur.oddsAgeMinutes,
                    sampleSizeMatches = maxOf(cur.sampleSizeMatches, item.sampleSizeMatches)
                )
            } else {
                merged.add(item)
            }
        }
        return merged
    }

    internal fun matchesFixture(a: FootballFixture, b: FootballFixture): Boolean {
        val timeDiffMs = abs(a.kickoffEpochMs - b.kickoffEpochMs)
        if (timeDiffMs > 86_400_000L) return false
        return teamsEquivalent(a.homeTeam, b.homeTeam) && teamsEquivalent(a.awayTeam, b.awayTeam)
    }

    internal fun teamsEquivalent(rawA: String, rawB: String): Boolean {
        val a = normalizeTeamName(rawA)
        val b = normalizeTeamName(rawB)
        if (a.isBlank() || b.isBlank()) return false
        if (a == b) return true
        if (a.length >= 5 && b.length >= 5 && (a in b || b in a)) return true
        val tokensA = a.split(" ").filter { it.length >= 3 }.toSet()
        val tokensB = b.split(" ").filter { it.length >= 3 }.toSet()
        return tokensA.isNotEmpty() && tokensA == tokensB
    }

    internal fun normalizeTeamName(raw: String): String {
        val noDiacritics = Normalizer.normalize(raw.lowercase(Locale.US), Normalizer.Form.NFD)
            .replace(Regex("\\p{InCombiningDiacriticalMarks}+"), "")
        val cleaned = noDiacritics
            .replace(Regex("\\b(fc|cf|sc|ac|afc|ssc|cd|ud|rc|rcd|as|us|fk|sk|bk|club|sporting)\\b"), " ")
            .replace(Regex("[^a-z0-9 ]"), " ")
            .replace(Regex("\\s+"), " ")
            .trim()
        return when (cleaned) {
            "man utd", "man united" -> "manchester united"
            "man city" -> "manchester city"
            "spurs" -> "tottenham hotspur"
            "wolves" -> "wolverhampton wanderers"
            "inter", "internazionale" -> "inter milan"
            "psg" -> "paris saint germain"
            "atletico" -> "atletico madrid"
            "bayern" -> "bayern munich"
            "dortmund" -> "borussia dortmund"
            else -> cleaned
        }
    }

    private fun extractScoreInt(obj: JSONObject?, key1: String, key2: String): Long? {
        if (obj == null) return null
        return when {
            !obj.isNull(key1) && obj.has(key1) -> obj.optLong(key1)
            !obj.isNull(key2) && obj.has(key2) -> obj.optLong(key2)
            else -> null
        }
    }

    private fun currentIsoUtc(): String {
        val sdf = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.US)
        sdf.timeZone = TimeZone.getTimeZone("UTC")
        return sdf.format(Date())
    }

    private fun parseIsoEpoch(iso: String): Long = parseIsoEpochOrZero(iso)

    companion object {
        private const val TAG = "FootballDataGateway"

        fun parseIsoEpochOrZero(iso: String): Long {
            val cleaned = iso.trim()
                .replace(Regex("\\.\\d+(?=(Z|[+-]\\d{2}:?\\d{2})$)"), "")
            val formats = listOf(
                "yyyy-MM-dd'T'HH:mm:ssXXX",
                "yyyy-MM-dd'T'HH:mm:ss'Z'",
                "yyyy-MM-dd'T'HH:mm:ssZ",
                "yyyy-MM-dd'T'HH:mm:ss",
                "yyyy-MM-dd HH:mm:ss"
            )
            for (pattern in formats) {
                try {
                    val sdf = SimpleDateFormat(pattern, Locale.US)
                    if (pattern.endsWith("'Z'") || !cleaned.contains("+") && !cleaned.drop(10).contains("-")) {
                        sdf.timeZone = TimeZone.getTimeZone("UTC")
                    }
                    val parsed = sdf.parse(cleaned)
                    if (parsed != null) return parsed.time
                } catch (_: Exception) {
                }
            }
            return 0L
        }
    }
}
