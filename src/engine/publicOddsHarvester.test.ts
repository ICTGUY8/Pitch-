import assert from 'node:assert/strict';
import test from 'node:test';
import {
  americanOddsToDecimal,
  deriveGoalMarketPricesFrom1x2,
  mapCompetitionToEspnSlugs,
  parse365ScoresGamePlayerCandidates,
  parse365ScoresGamesList,
  parse365ScoresStandings,
  parseEspnScoreboardOdds,
} from './publicOddsHarvester.ts';
import { parseFlashscoreMatch1x2Odds } from './flashscoreParser.ts';

test('parseFlashscoreMatch1x2Odds parses live 1xBet 1X2 odds from match summary HTML', () => {
  const html = `
    <h5 class="bookmarker-417 odds-geo-restrictions">Odds</h5>
    <p class="p-set odds-detail odds-geo-restrictions"><a href="https://ref.test">2.49</a> | <a href="https://ref.test">3.44</a> | <a href="https://ref.test">2.33</a></p>
    <p class="p-set advert-detail odds-geo-restrictions">Odds provided by 1xBet - <a href="https://ref.test">Bet now</a>!</p>
  `;
  const parsed = parseFlashscoreMatch1x2Odds(html);
  assert.ok(parsed);
  assert.equal(parsed.homeOdds, 2.49);
  assert.equal(parsed.drawOdds, 3.44);
  assert.equal(parsed.awayOdds, 2.33);
  assert.equal(parsed.bookmakerName, '1xBet');
  assert.equal(parseFlashscoreMatch1x2Odds('<div>No odds</div>'), null);
});

test('americanOddsToDecimal and parseEspnScoreboardOdds extract DraftKings O/U 2.5 and 1X2 prices', () => {
  assert.equal(americanOddsToDecimal('-120'), 1.83);
  assert.equal(americanOddsToDecimal('+125'), 2.25);
  assert.equal(americanOddsToDecimal('EVEN'), 2.0);
  assert.deepEqual(
    mapCompetitionToEspnSlugs(['ENGLAND: Premier League', 'SPAIN: LaLiga', 'AFRICA: AFCON']).sort(),
    ['eng.1', 'esp.1']
  );

  const sampleJson = {
    events: [
      {
        id: '401878737',
        date: '2026-12-26T15:00Z',
        competitions: [
          {
            date: '2026-12-26T15:00Z',
            competitors: [
              { homeAway: 'home', team: { displayName: 'Aston Villa' } },
              { homeAway: 'away', team: { displayName: 'Leeds United' } },
            ],
            odds: [
              {
                overUnder: 2.5,
                provider: { displayName: 'DraftKings' },
                total: {
                  over: { close: { line: 'o2.5', odds: '-120' } },
                  under: { close: { line: 'u2.5', odds: '-105' } },
                },
                moneyline: {
                  home: { close: { odds: '+120' } },
                  draw: { close: { odds: '+250' } },
                  away: { close: { odds: '+225' } },
                },
              },
            ],
          },
        ],
      },
    ],
  };

  const parsed = parseEspnScoreboardOdds(sampleJson, 'eng.1');
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].homeTeam, 'Aston Villa');
  assert.equal(parsed[0].awayTeam, 'Leeds United');
  assert.equal(parsed[0].over25Odds, 1.83);
  assert.equal(parsed[0].under25Odds, 1.95);
  assert.equal(parsed[0].homeOdds, 2.2);
  assert.equal(parsed[0].drawOdds, 3.5);
  assert.equal(parsed[0].awayOdds, 3.25);
  assert.equal(parsed[0].bookmakerName, 'DraftKings (ESPN)');
});

test('deriveGoalMarketPricesFrom1x2 differentiates high-draw tight matches from open matches', () => {
  const openMatch = deriveGoalMarketPricesFrom1x2({
    homeOdds: 2.49,
    drawOdds: 3.44,
    awayOdds: 2.33,
    priorLeagueAvgGoals: 2.6,
  });
  const tightDerby = deriveGoalMarketPricesFrom1x2({
    homeOdds: 2.62,
    drawOdds: 2.89,
    awayOdds: 2.56,
    priorLeagueAvgGoals: 2.4,
  });
  assert.ok(openMatch && tightDerby);
  assert.ok(
    openMatch.over25ImpliedProb > tightDerby.over25ImpliedProb,
    `Open match (${openMatch.over25ImpliedProb}) should imply higher Over 2.5 prob than tight derby (${tightDerby.over25ImpliedProb})`
  );
  assert.ok(openMatch.over25Odds < tightDerby.over25Odds);
});

test('365scores JSON parsers extract games, standings, and recent match player contributors', () => {
  const games = parse365ScoresGamesList(
    JSON.stringify({
      data: [
        {
          id: 4806914,
          competition: 'Iraqi League',
          competitionId: 6822,
          startTime: '2026-12-25T11:00:00+00:00',
          status: 'Scheduled',
          home: 'Al Shorta Baghdad',
          homeId: 8246,
          away: 'Quwa Al Jawiya',
          awayId: 11283,
        },
      ],
    })
  );
  assert.equal(games.length, 1);
  assert.equal(games[0].matchDateUtc3, '2026-12-25');
  assert.equal(games[0].homeId, '8246');

  const standings = parse365ScoresStandings(
    JSON.stringify({
      data: [
        { team: 'Al Karma', teamId: 78842, played: 17, for: 29, against: 16, recentForm: [1, 0, -1, 1, 1] },
      ],
    })
  );
  assert.ok(standings);
  assert.equal(standings.rows[0].form, 'WDLWW');
  assert.equal(standings.rows[0].avgScored, 1.71);

  const players = parse365ScoresGamePlayerCandidates(
    JSON.stringify({
      data: {
        players: [{ id: 101, competitorId: 8246, name: 'Ruben Ramirez' }],
        events: [
          { playerId: 101, eventType: { name: 'Goal' } },
          { playerId: 101, eventType: { name: 'Yellow Card' } },
        ],
      },
    })
  );
  assert.equal(players.length, 1);
  assert.equal(players[0].goals, 1);
  assert.equal(players[0].yellowCards, 1);

  const livePlayers = parse365ScoresGamePlayerCandidates(
    JSON.stringify({
      data: {
        game: {
          homeCompetitor: {
            id: 104,
            lineups: {
              members: [
                {
                  id: 3070470,
                  statusText: 'Starting',
                  position: { id: 2, name: 'Defender' },
                  formation: { shortName: 'Centre Back' },
                  stats: [
                    { name: 'Fouls Made', value: '2' },
                    { name: 'Shots On Target', value: '1' },
                  ],
                },
                {
                  id: 3135414,
                  statusText: 'Starting',
                  position: { id: 3, name: 'Midfielder' },
                  formation: { shortName: 'Central Midfielder' },
                  stats: [{ name: 'Fouls Made', value: '1' }],
                },
              ],
            },
          },
          members: [
            { id: 3070470, competitorId: 104, name: 'Gabriel Magalhaes' },
            { id: 3135414, competitorId: 104, name: 'Martin Zubimendi' },
          ],
          events: [
            { playerId: 3070470, extraPlayers: [3135414], eventType: { name: 'Goal' } },
            { playerId: 3070470, eventType: { name: 'Yellow Card' } },
          ],
        },
      },
    })
  );
  assert.equal(livePlayers.length, 2);
  const gabriel = livePlayers.find((p) => p.name === 'Gabriel Magalhaes');
  const zubi = livePlayers.find((p) => p.name === 'Martin Zubimendi');
  assert.equal(gabriel?.position, 'Centre Back');
  assert.equal(gabriel?.yellowCards, 1);
  assert.equal(gabriel?.foulsMade, 2);
  assert.equal(gabriel?.shotsOnTarget, 1);
  assert.equal(zubi?.assists, 1);
});
