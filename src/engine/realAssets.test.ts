import test from 'node:test';
import assert from 'node:assert/strict';
import {
  build365ScoresPlayerPhotoUrl,
  build365ScoresTeamCrestUrl,
  buildApiFootballPlayerPhotoUrl,
  buildApiFootballTeamCrestUrl,
  buildFotMobLeagueLogoUrl,
  buildFotMobPlayerPhotoUrl,
  buildFotMobTeamCrestUrl,
  buildPlayerPhotoCacheKey,
  safeVerifiedAssetUrl,
  selectBest365ScoresPlayerPhoto,
  selectBest365ScoresTeamCrest,
  selectVerifiedApiTeamMatch,
} from './realAssets';
import { buildCandidatePredictions } from './poissonEngine';
import type { FootballFixture } from '../types/pitch';

test('zero-quota FotMob & API-Football real asset URL builders produce valid HTTPS URLs', () => {
  assert.equal(buildFotMobTeamCrestUrl(9825), 'https://images.fotmob.com/image_resources/logo/teamlogo/9825.png');
  assert.equal(buildFotMobLeagueLogoUrl(47), 'https://images.fotmob.com/image_resources/logo/leaguelogo/47.png');
  assert.equal(buildFotMobPlayerPhotoUrl(749736), 'https://images.fotmob.com/image_resources/playerimages/749736.png');
  assert.equal(buildApiFootballTeamCrestUrl(42), 'https://media.api-sports.io/football/teams/42.png');
  assert.equal(buildApiFootballPlayerPhotoUrl(1460), 'https://media.api-sports.io/football/players/1460.png');
  assert.equal(buildFotMobTeamCrestUrl(null), null);
  assert.equal(buildFotMobTeamCrestUrl(0), null);
});

test('safeVerifiedAssetUrl only allows trusted official sports image CDNs', () => {
  assert.ok(safeVerifiedAssetUrl('https://images.fotmob.com/image_resources/logo/teamlogo/9825.png'));
  assert.ok(safeVerifiedAssetUrl('https://media.api-sports.io/football/teams/42.png'));
  assert.ok(safeVerifiedAssetUrl('https://crests.football-data.org/64.png'));
  assert.ok(
    safeVerifiedAssetUrl(
      'https://imagecache.365scores.com/image/upload/f_png,w_128,h_128,c_limit,q_auto:eco,dpr_2,d_Competitors:default1.png/v6/Competitors/36'
    )
  );
  assert.ok(
    safeVerifiedAssetUrl(
      'https://imagecache.365scores.com/image/upload/f_png,w_160,h_160,c_limit,q_auto:eco,dpr_2,d_Athletes:default.png/v91/Athletes/100597'
    )
  );
  assert.equal(safeVerifiedAssetUrl('https://imagecache.365scores.com/evil/script.js'), null);
  assert.equal(safeVerifiedAssetUrl('https://evil.example.com/logo.png'), null);
  assert.equal(safeVerifiedAssetUrl('http://media.api-sports.io/football/teams/42.png'), null);
  assert.equal(safeVerifiedAssetUrl('data:image/svg+xml,<svg/>'), null);
});

test('selectVerifiedApiTeamMatch rejects unrelated clubs and reserve/women mismatches', () => {
  const wrongOnly = [
    { team: { id: 999, name: 'Arsenal Women', logo: 'https://media.api-sports.io/football/teams/999.png' } },
    { team: { id: 998, name: 'Arsenal U21', logo: 'https://media.api-sports.io/football/teams/998.png' } },
    { team: { id: 997, name: 'Arsenal Tula', logo: 'https://media.api-sports.io/football/teams/997.png' } },
  ];
  assert.equal(selectVerifiedApiTeamMatch('Arsenal', wrongOnly), null);

  const withExact = [
    ...wrongOnly,
    { team: { id: 42, name: 'Arsenal', logo: 'https://media.api-sports.io/football/teams/42.png' } },
  ];
  const matched = selectVerifiedApiTeamMatch('Arsenal', withExact);
  assert.equal(matched?.id, 42);
  assert.equal(matched?.logo, 'https://media.api-sports.io/football/teams/42.png');

  // Falls back to direct CDN from numeric team id when logo string is blank
  const idOnly = [{ team: { id: 50, name: 'Manchester City', logo: '' } }];
  assert.equal(
    selectVerifiedApiTeamMatch('Man City', idOnly)?.logo,
    'https://media.api-sports.io/football/teams/50.png'
  );
});

test('buildPlayerPhotoCacheKey normalizes player name and team cleanly', () => {
  assert.equal(buildPlayerPhotoCacheKey('Martin Ødegaard', 'Arsenal FC'), 'martin odegaard|arsenal');
  assert.equal(buildPlayerPhotoCacheKey('Bukayo Saka', 'Arsenal'), 'bukayo saka|arsenal');
});

test('buildCandidatePredictions rejects fabricated LEAGUE_PRIOR_WITH_NEWS fixtures', () => {
  const fakePriorFixture: FootballFixture = {
    id: 'fx_prior',
    source: 'Flashscore.mobi',
    externalMatchId: 'fs_1',
    competition: 'Regional Cup',
    homeTeam: 'Club A',
    awayTeam: 'Club B',
    kickoffIso: new Date(Date.now() + 3600_000).toISOString(),
    kickoffEpochMs: Date.now() + 3600_000,
    retrievedAtIso: new Date().toISOString(),
    freshnessMinutes: 0,
    matchStatus: 'SCHEDULED',
    homeAvgGoalsScored: 1.44,
    homeAvgGoalsConceded: 1.18,
    awayAvgGoalsScored: 1.18,
    awayAvgGoalsConceded: 1.44,
    leagueAvgGoals: 2.62,
    oddsAgeMinutes: 0,
    sampleSizeMatches: 0,
    statsBasis: 'LEAGUE_PRIOR_WITH_NEWS',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  assert.deepEqual(buildCandidatePredictions(fakePriorFixture, 0.5, 0.5, 'v2'), []);

  const realFormFixture: FootballFixture = {
    ...fakePriorFixture,
    id: 'fx_real',
    sampleSizeMatches: 5,
    statsBasis: 'RECENT_FORM',
    homeAvgGoalsScored: 1.8,
    homeAvgGoalsConceded: 1.2,
    awayAvgGoalsScored: 1.4,
    awayAvgGoalsConceded: 1.6,
  };
  assert.ok(buildCandidatePredictions(realFormFixture, 0.5, 0.5, 'v2').length > 0);
});

test('365scores search matchers select exact football clubs and club-matched players only', () => {
  const clubPayload = {
    data: {
      teams: [
        { id: 91360, sportId: 1, gender: 2, name: 'Gateshead Rutherford (W)', imageVersion: 1 },
        { id: 13852, sportId: 9, gender: 1, name: 'Gateshead Rugby', imageVersion: 1 },
        { id: 6053, sportId: 1, gender: 1, name: 'Gateshead', imageVersion: 2, popularityRank: 40 },
      ],
    },
  };
  const club = selectBest365ScoresTeamCrest('Gateshead', clubPayload);
  assert.equal(club?.id, 6053);
  assert.equal(club?.logo, build365ScoresTeamCrestUrl(6053, 2));

  const playerPayload = {
    data: {
      players: [
        { id: 108358, sportId: 1, name: 'Diego Gomez', clubName: 'Phoenix Rising FC', imageVersion: 11 },
        { id: 110342, sportId: 1, name: 'Diego Gomez', clubName: 'Brighton', imageVersion: 57 },
      ],
    },
  };
  const pl = selectBest365ScoresPlayerPhoto('Diego Gomez', 'Brighton', playerPayload);
  assert.equal(pl?.id, 110342);
  assert.equal(pl?.photo, build365ScoresPlayerPhotoUrl(110342, 57));
  assert.equal(selectBest365ScoresPlayerPhoto('Diego Gomez', 'Liverpool', playerPayload), null);

  const warringtonPayload = {
    data: {
      teams: [
        { id: 56912, sportId: 1, gender: 1, name: 'Warrington Rylands', imageVersion: 3, popularityRank: 0 },
        { id: 22049, sportId: 1, gender: 1, name: 'Warrington Town', imageVersion: 1, popularityRank: 3 },
      ],
    },
  };
  assert.equal(selectBest365ScoresTeamCrest('Warrington', warringtonPayload)?.id, 22049);
});

