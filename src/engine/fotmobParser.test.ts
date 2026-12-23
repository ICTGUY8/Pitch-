import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FotMobCircuitBreaker,
  detectFotMobChallenge,
  parseFotMobLeagueSsr,
  parseFotMobMatchSsr,
  resolveFotMobLeagueEntry,
} from './fotmobParser';
import {
  formatBundleContextForAgent,
  mergeMatchIntelligenceBundle,
} from './intelligenceHub';

const makeNextHtml = (pageProps: Record<string, unknown>, extraBody = '') =>
  `<!doctype html><html><head><title>FotMob</title></head><body>${extraBody}<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps } })}</script></body></html>`;

test('detectFotMobChallenge ignores i18n turnstile strings inside HTTP 200 __NEXT_DATA__', () => {
  const html = makeNextHtml({
    appFallback: {
      '/api/translationmapping?locale=en': {
        turnstile_checking_title: 'Checking your browser',
      },
    },
  });
  const res = detectFotMobChallenge(200, html, 'text/html; charset=utf-8');
  assert.equal(res.blocked, false);
  assert.equal(res.isChallenge, false);
});

test('detectFotMobChallenge catches real 403 TURNSTILE_SILENT, 429, and Cloudflare HTML interstitials', () => {
  const api403 = detectFotMobChallenge(403, '{"code":"TURNSTILE_SILENT"}', 'application/json');
  assert.equal(api403.blocked, true);
  assert.equal(api403.isChallenge, true);
  assert.equal(api403.reason, 'HTTP_403_TURNSTILE');

  const rate429 = detectFotMobChallenge(429, 'Too Many Requests', 'text/plain');
  assert.equal(rate429.blocked, true);
  assert.equal(rate429.isChallenge, true);
  assert.equal(rate429.reason, 'HTTP_429_RATE_LIMIT');

  const cfHtml = `<!doctype html><html><head><title>Just a moment...</title></head><body><div class="cf-turnstile"></div></body></html>`;
  const cfRes = detectFotMobChallenge(200, cfHtml, 'text/html');
  assert.equal(cfRes.blocked, true);
  assert.equal(cfRes.isChallenge, true);
  assert.equal(cfRes.reason, 'HTML_CHALLENGE_INTERSTITIAL');

  const missingNext = `<!doctype html><html><head><title>Empty</title></head><body>Hello</body></html>`;
  const missRes = detectFotMobChallenge(200, missingNext, 'text/html');
  assert.equal(missRes.blocked, true);
  assert.equal(missRes.isChallenge, false);
  assert.equal(missRes.reason, 'MISSING_NEXT_DATA');
});

test('FotMobCircuitBreaker trips immediately on challenge, auto-expires, pauses, and resets cleanly', () => {
  const cb = new FotMobCircuitBreaker(30 * 60_000);
  cb.syncDate('2026-12-23');
  assert.equal(cb.canAttempt(1_000), true);

  cb.recordSuccess('league', 1_000);
  cb.recordSuccess('match', 2_000);
  assert.equal(cb.toSummary(2_000).leaguePagesLoaded, 1);
  assert.equal(cb.toSummary(2_000).matchPagesLoaded, 1);

  cb.recordChallenge('HTTP_403_TURNSTILE', 10_000);
  assert.equal(cb.canAttempt(10_001), false);
  const sum = cb.toSummary(10_001);
  assert.equal(sum.status, 'CHALLENGE_SKIPPED');
  assert.equal(sum.challengesSkipped, 1);
  assert.equal(sum.cooldownRemainingMinutes, 30);

  // Cooldown expires after 30m
  assert.equal(cb.canAttempt(10_000 + 30 * 60_000 + 1), true);
  assert.equal(cb.toSummary(10_000 + 30 * 60_000 + 1).status, 'ACTIVE');

  // Pause & reset
  cb.recordChallenge('HTTP_429_RATE_LIMIT', 50_000);
  cb.reset();
  assert.equal(cb.canAttempt(50_001), true);
  cb.setPaused(true);
  assert.equal(cb.canAttempt(50_002), false);
  assert.equal(cb.toSummary(50_002).status, 'PAUSED');
  cb.setPaused(false);
  assert.equal(cb.canAttempt(50_003), true);
});

test('resolveFotMobLeagueEntry prevents cross-country Premier League collisions', () => {
  assert.equal(resolveFotMobLeagueEntry('ENGLAND: Premier League')?.id, 47);
  assert.equal(resolveFotMobLeagueEntry('Premier League')?.id, 47);
  assert.equal(resolveFotMobLeagueEntry('EGYPT: Premier League'), null);
  assert.equal(resolveFotMobLeagueEntry('ENGLAND: Premier League Women'), null);
  assert.equal(resolveFotMobLeagueEntry('SPAIN: LaLiga')?.id, 87);
  assert.equal(resolveFotMobLeagueEntry('UEFA: Champions League')?.id, 42);
  assert.equal(resolveFotMobLeagueEntry('GERMANY: 2. Bundesliga')?.id, 146);
  assert.equal(resolveFotMobLeagueEntry('AUSTRIA: Bundesliga')?.id, 38);
});

test('parseFotMobLeagueSsr parses schedule, standings, leagueAvgGoals, and player leaders', () => {
  const html = makeNextHtml({
    details: { id: 47, name: 'Premier League', country: 'ENG', selectedSeason: '2026/2027' },
    fixtures: {
      allMatches: [
        {
          id: '5795363',
          home: { id: 9825, name: 'Arsenal' },
          away: { id: 8669, name: 'Coventry City' },
          status: { utcTime: '2026-08-21T19:00:00Z', finished: true, started: true, cancelled: false, scoreStr: '3 - 0' },
          pageUrl: '/matches/coventry-city-vs-arsenal/2tttz6#5795363',
        },
      ],
    },
    table: [
      {
        data: {
          table: {
            all: [
              { id: 9825, name: 'Arsenal', shortName: 'Arsenal', played: 15, scoresStr: '28-14', pts: 37 },
              { id: 8456, name: 'Manchester City', shortName: 'Man City', played: 15, scoresStr: '32-16', pts: 35 },
            ],
          },
        },
      },
    ],
    stats: {
      players: [
        {
          header: 'Top scorer',
          fetchAllUrl: 'https://data.fotmob.com/stats/47/season/36781/goals.json',
          topThree: [
            { id: 737066, name: 'Erling Haaland', teamName: 'Manchester City', teamId: 8456, value: 15, stat: { name: 'goals', value: 15 } },
          ],
        },
      ],
    },
  });

  const parsed = parseFotMobLeagueSsr(html);
  assert.ok(parsed);
  assert.equal(parsed.leagueId, 47);
  assert.equal(parsed.seasonId, '36781');
  assert.equal(parsed.matches.length, 1);
  assert.equal(parsed.matches[0].homeGoals, 3);
  assert.equal(parsed.matches[0].awayGoals, 0);
  assert.equal(parsed.standings.length, 2);
  assert.equal(parsed.leagueAvgGoals, 4.0);
  assert.equal(parsed.playerLeaders[0].playerName, 'Erling Haaland');
  assert.equal(parsed.playerLeaders[0].value, 15);
});

test('parseFotMobMatchSsr extracts referee strictness, xG, shotmap SoT, events, lineups, and playerStats', () => {
  const html = makeNextHtml({
    general: {
      matchId: 5795363,
      homeTeam: { id: 9825, name: 'Arsenal' },
      awayTeam: { id: 8669, name: 'Coventry City' },
    },
    header: { status: { finished: true, started: true, scoreStr: '3 - 0' } },
    content: {
      matchFacts: {
        infoBox: {
          Referee: {
            text: 'Thomas Bramall',
            stats: [
              { type: 'matches', value: 33 },
              { type: 'yellowCards', value: 3.91 },
              { type: 'redCards', value: 4 },
              { type: 'fouls', value: 21.03 },
            ],
          },
        },
        events: {
          events: [
            { type: 'Goal', time: 15, playerId: 749736, fullName: 'Kai Havertz', isHome: true, assistInput: 'Riccardo Calafiori', assistPlayerId: 1105912 },
            { type: 'Card', time: 27, playerId: 1615927, fullName: 'Caleb Yirenkyi', isHome: false, card: 'Yellow' },
          ],
        },
      },
      stats: {
        Periods: {
          All: {
            stats: [
              {
                title: 'Top stats',
                stats: [
                  { key: 'expected_goals', stats: ['1.88', '0.20'] },
                  { key: 'total_shots', stats: [17, 4] },
                  { key: 'ShotsOnTarget', stats: [7, 1] },
                  { key: 'BallPossesion', stats: [64, 36] },
                  { key: 'yellow_cards', stats: [1, 2] },
                ],
              },
            ],
          },
        },
      },
      lineup: {
        homeTeam: { starters: [{ id: 562727, name: 'David Raya', positionId: 11 }], unavailable: [{ name: 'Martin Odegaard' }] },
        awayTeam: { starters: [{ id: 1615927, name: 'Caleb Yirenkyi', positionId: 75 }], unavailable: [] },
      },
      shotmap: {
        shots: [
          { playerId: 749736, isOnTarget: true, expectedGoals: 0.26 },
          { playerId: 749736, isOnTarget: true, expectedGoals: 0.35 },
          { playerId: 749736, isOnTarget: false, expectedGoals: 0.08 },
        ],
      },
      playerStats: {
        '749736': {
          id: 749736,
          name: 'Kai Havertz',
          teamId: 9825,
          isGoalkeeper: false,
          stats: [
            {
              title: 'Top stats',
              stats: {
                rating: { key: 'rating_title', stat: { value: 8.4 } },
                mins: { key: 'minutes_played', stat: { value: 90 } },
                goals: { key: 'goals', stat: { value: 1 } },
                assists: { key: 'assists', stat: { value: 0 } },
              },
            },
          ],
        },
      },
      h2h: {
        matches: [{ status: { scoreStr: '3 - 0' } }, { status: { scoreStr: '2 - 1' } }],
      },
    },
  });

  const parsed = parseFotMobMatchSsr(html);
  assert.ok(parsed);
  assert.equal(parsed.referee?.name, 'Thomas Bramall');
  assert.equal(parsed.referee?.yellowCardsPerMatch, 3.91);
  assert.equal(parsed.teamStats?.homeXg, 1.88);
  assert.equal(parsed.teamStats?.awayShotsOnTarget, 1);
  assert.equal(parsed.events.length, 2);
  assert.equal(parsed.events[0].assistName, 'Riccardo Calafiori');
  assert.equal(parsed.events[1].type, 'YELLOW');
  assert.deepEqual(parsed.homeUnavailable, ['Martin Odegaard']);
  assert.equal(parsed.playerRows[0].shotsTotal, 3);
  assert.equal(parsed.playerRows[0].shotsOnTarget, 2);
  assert.equal(parsed.h2hSummary, 'Last 2 H2H averaged 3.0 goals');
});

test('mergeMatchIntelligenceBundle assigns FULL vs LIMITED evidence and formats role context', () => {
  const full = mergeMatchIntelligenceBundle({
    fixtureId: 'fx1',
    homeTeam: 'Arsenal',
    awayTeam: 'Coventry City',
    competition: 'Premier League',
    fotmobMatch: {
      matchId: '5795363',
      homeTeam: 'Arsenal',
      awayTeam: 'Coventry City',
      homeTeamId: 9825,
      awayTeamId: 8669,
      finished: false,
      started: false,
      homeGoals: null,
      awayGoals: null,
      scoreStr: null,
      referee: { name: 'Thomas Bramall', matches: 33, yellowCardsPerMatch: 3.91, redCardsTotal: 4, foulsPerMatch: 21.03 },
      teamStats: {
        homeXg: 1.88, awayXg: 0.2, homeShots: 17, awayShots: 4, homeShotsOnTarget: 7, awayShotsOnTarget: 1,
        homePossession: 64, awayPossession: 36, homeBigChances: 4, awayBigChances: 0,
        homeYellowCards: 1, awayYellowCards: 2, homeRedCards: 0, awayRedCards: 0, homeFouls: 9, awayFouls: 12,
      },
      events: [],
      homeStarters: Array.from({ length: 11 }, (_, i) => ({ id: i, name: `H${i}`, positionId: 50, rating: null })),
      awayStarters: Array.from({ length: 11 }, (_, i) => ({ id: i + 20, name: `A${i}`, positionId: 50, rating: null })),
      homeUnavailable: ['Martin Odegaard'],
      awayUnavailable: [],
      playerRows: [],
      h2hRecentCount: 3,
      h2hSummary: 'Last 3 H2H averaged 3.3 goals',
      hasShotmap: true,
    },
    hasStandings: true,
  });
  assert.equal(full.evidenceLevel, 'FULL');
  assert.deepEqual(full.sourcesUsed, ['FotMob SSR']);
  const criticBrief = formatBundleContextForAgent(full, 'CRITIC');
  assert.match(criticBrief, /Thomas Bramall/);
  assert.match(criticBrief, /Martin Odegaard/);

  const limited = mergeMatchIntelligenceBundle({
    fixtureId: 'fx2',
    homeTeam: 'Alpha FC',
    awayTeam: 'Beta FC',
    competition: 'Regional Cup',
    tavilySnippet: 'Both sides rotated in recent cup ties.',
  });
  assert.equal(limited.evidenceLevel, 'LIMITED');
  assert.deepEqual(limited.sourcesUsed, ['Tavily Indexed']);
  assert.match(formatBundleContextForAgent(limited, 'JUDGE'), /LIMITED_EVIDENCE/);
});
