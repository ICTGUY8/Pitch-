import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  MARKET_LINE_FEED_LABEL,
  computeDeviggedTwoSidedProb,
  matchFixtureToMarketLine,
  parseMarketLineEventsResponse,
  scrubConfidentialFeedStrings,
} from './marketLineFeed';
import { mapFotMobPositionId } from './fotmobParser';

describe('Confidential Market Line Feed', () => {
  const samplePayload = {
    responses: [
      {
        responses: [
          {
            id: '40088487',
            startTime: '2026-12-27T14:00:00Z',
            region: { name: 'England' },
            competition: { name: 'Premier League' },
            participants: [
              { id: '1', name: 'Coventry City', position: 1 },
              { id: '2', name: 'Chelsea FC', position: 2 },
            ],
            markets: [
              {
                marketType: { id: '3743' },
                row: [
                  {
                    prices: [
                      { name: '1', odds: 4.5, suspended: false },
                      { name: 'X', odds: 3.9, suspended: false },
                      { name: '2', odds: 1.72, suspended: false },
                    ],
                  },
                ],
              },
              {
                marketType: { id: '3795' },
                row: [
                  {
                    prices: [
                      { name: 'Yes', odds: 1.69, suspended: false },
                      { name: 'No', odds: 2.02, suspended: false },
                    ],
                  },
                ],
              },
              {
                marketType: { id: '5000' },
                row: [
                  {
                    specifier: { total: '1.5' },
                    prices: [
                      { name: 'Over', odds: 1.22, handicap: '1.5', suspended: false },
                      { name: 'Under', odds: 3.8, handicap: '1.5', suspended: false },
                    ],
                  },
                  {
                    specifier: { total: '2.5' },
                    prices: [
                      { name: 'Over', odds: 1.64, handicap: '2.5', suspended: false },
                      { name: 'Under', odds: 2.13, handicap: '2.5', suspended: false },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  };

  it('extracts verified 1X2, BTTS, and O/U 2.5 decimal odds with neutral sourceLabel', () => {
    const quotes = parseMarketLineEventsResponse(samplePayload);
    assert.equal(quotes.length, 1);
    assert.equal(quotes[0].homeWinOdds, 4.5);
    assert.equal(quotes[0].over25Odds, 1.64);
    assert.equal(quotes[0].under25Odds, 2.13);
    assert.equal(quotes[0].bttsYesOdds, 1.69);
    assert.equal(quotes[0].sourceLabel, MARKET_LINE_FEED_LABEL);
    assert.ok(!/betpawa/i.test(JSON.stringify(quotes)));
  });

  it('matches fixtures by normalized team names and kickoff window', () => {
    const quotes = parseMarketLineEventsResponse(samplePayload);
    const hit = matchFixtureToMarketLine(
      { homeTeam: 'Coventry', awayTeam: 'Chelsea', kickoffIso: '2026-12-27T14:00:00Z' },
      quotes
    );
    assert.ok(hit);
    assert.equal(hit?.over25Odds, 1.64);

    const wrongDay = matchFixtureToMarketLine(
      { homeTeam: 'Coventry', awayTeam: 'Chelsea', kickoffIso: '2026-12-28T14:00:00Z' },
      quotes
    );
    assert.equal(wrongDay, null);

    const rival = matchFixtureToMarketLine(
      { homeTeam: 'Manchester United', awayTeam: 'Chelsea', kickoffIso: '2026-12-27T14:00:00Z' },
      [{ ...quotes[0], homeTeam: 'Manchester City' }]
    );
    assert.equal(rival, null);
  });

  it('recursively scrubs confidential bookmaker identifiers from any public payload', () => {
    const dirty = {
      source: 'Odds from betpawa.ug live feed',
      nested: [{ note: 'Checked on BetPawa and bet pawa.ug' }],
    };
    const clean = scrubConfidentialFeedStrings(dirty);
    const serialized = JSON.stringify(clean);
    assert.ok(!/bet\s*pawa/i.test(serialized));
    assert.ok(serialized.includes(MARKET_LINE_FEED_LABEL));
  });

  it('devigs two-sided bookmaker odds accurately and maps FotMob positionId roles', () => {
    const devig = computeDeviggedTwoSidedProb(1.63, 2.24);
    assert.ok(devig);
    assert.equal(devig?.isTwoSided, true);
    assert.ok(Math.abs((devig?.fairProb ?? 0) - 0.5788) < 0.002);
    assert.ok((devig?.overround ?? 0) > 0.05);

    const single = computeDeviggedTwoSidedProb(2.0, null);
    assert.ok(single);
    assert.equal(single?.isTwoSided, false);
    assert.equal(single?.fairProb, 0.5);

    assert.equal(mapFotMobPositionId(11), 'Goalkeeper');
    assert.equal(mapFotMobPositionId(35), 'Defender');
    assert.equal(mapFotMobPositionId(64), 'Midfielder');
    assert.equal(mapFotMobPositionId(85), 'Attacking Midfielder');
    assert.equal(mapFotMobPositionId(115), 'Forward');
    assert.equal(mapFotMobPositionId(null), 'Starter');
  });
});
