import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildApiFootballPlayerPhotoUrl,
  buildApiFootballTeamCrestUrl,
  buildFotMobLeagueLogoUrl,
  buildFotMobPlayerPhotoUrl,
  buildFotMobTeamCrestUrl,
  buildPlayerPhotoCacheKey,
  safeVerifiedAssetUrl,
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
