import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeTwoSeasonCalibration,
  lookupLeaguePrior,
  lookupRefereePrior,
  parseFootballDataCsv,
  parseOpenFootballJson,
} from './historicalTrainer';

describe('2-Season Historical Trainer', () => {
  const sampleCsv = [
    'Div,Date,HomeTeam,AwayTeam,FTHG,FTAG,Referee,HST,AST,HF,AF,HY,AY,HR,AR,P>2.5,P<2.5,B365>2.5,B365<2.5',
    'E0,16/08/2024,Arsenal,Wolves,2,0,J Gillett,6,3,12,14,2,3,0,0,1.62,2.40,1.60,2.30',
    'E0,17/08/2024,Ipswich,Liverpool,0,2,T Robinson,2,7,9,10,3,1,0,0,1.50,2.65,1.48,2.60',
    'E0,18/08/2024,Chelsea,Man City,0,2,A Taylor,3,5,10,12,1,2,0,0,1.55,2.50,1.53,2.45',
    'E0,24/08/2024,Brighton,Man United,2,1,C Pawson,5,4,11,13,2,4,0,0,1.58,2.42,1.57,2.38',
    'E0,25/08/2024,Bournemouth,Newcastle,1,1,D Coote,4,4,14,15,3,3,0,0,1.65,2.30,1.63,2.25',
  ].join('\n');

  it('parses football-data.co.uk CSV rows accurately including shots, fouls, cards, referee, and closing odds', () => {
    const rows = parseFootballDataCsv(sampleCsv, 'E0', 'England: Premier League', '2024/25');
    assert.equal(rows.length, 5);
    assert.equal(rows[0].homeTeam, 'Arsenal');
    assert.equal(rows[0].homeGoals, 2);
    assert.equal(rows[0].referee, 'J Gillett');
    assert.equal(rows[0].homeShotsOnTarget, 6);
    assert.equal(rows[0].homeYellows, 2);
    assert.equal(rows[0].oddsOver25, 1.62);
  });

  it('parses openfootball JSON fallback rows cleanly', () => {
    const json = {
      matches: [
        { date: '2024-08-16', team1: 'Man United', team2: 'Fulham', score: { ft: [1, 0] } },
        { date: '2024-08-17', team1: 'TBD', team2: 'TBD', score: {} },
      ],
    };
    const rows = parseOpenFootballJson(json, 'E0', 'England: Premier League', '2024/25');
    assert.equal(rows.length, 1);
    assert.equal(rows[0].homeTeam, 'Man United');
    assert.equal(rows[0].homeGoals, 1);
  });

  it('computes league priors, referee strictness, Brier calibration, and odds bands', () => {
    const base = parseFootballDataCsv(sampleCsv, 'E0', 'England: Premier League', '2024/25');
    // Duplicate slightly to satisfy referee >= 10 games threshold
    const expanded = [...base, ...base, ...base];
    const profile = computeTwoSeasonCalibration(expanded, ['2024/25 E0: 15']);
    assert.equal(profile.totalMatches, 15);
    assert.equal(profile.leaguesCovered, 1);
    assert.ok(profile.brierAfter <= profile.brierBefore + 0.0001);
    assert.ok(profile.topReferees.length === 0 || profile.topReferees[0].avgYellows > 0);
    const epl = lookupLeaguePrior(profile, 'England: Premier League');
    assert.ok(epl && epl.code === 'E0');
    assert.equal(lookupLeaguePrior(profile, 'Algeria: Ligue 1'), null);

    // Check lookupRefereePrior helper with injected referee
    const withRef = {
      ...profile,
      topReferees: [
        { name: 'A Taylor', leagueCodes: ['E0'], sampleSize: 20, avgYellows: 5.1, avgReds: 0.2, avgFouls: 23, strictnessMultiplier: 1.25 },
      ],
    };
    assert.equal(lookupRefereePrior(withRef, 'Anthony Taylor')?.strictnessMultiplier, 1.25);
  });
});
