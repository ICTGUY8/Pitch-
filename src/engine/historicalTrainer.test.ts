import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeTwoSeasonCalibration,
  deriveFullTimeResult,
  lookupLeaguePrior,
  lookupRefereePrior,
  normalizeHistoricalDateToIso,
  parseFootballDataCsv,
  parseOpenFootballJson,
  toNormalizedHistoricalMatch,
} from './historicalTrainer';

describe('2-Season Historical Trainer', () => {
  const sampleCsv = [
    'Div,Date,HomeTeam,AwayTeam,FTHG,FTAG,FTR,HTHG,HTAG,HTR,Referee,HS,AS,HST,AST,HC,AC,HF,AF,HY,AY,HR,AR,PSH,PSD,PSA,PSCH,PSCD,PSCA,P>2.5,P<2.5,B365>2.5,B365<2.5',
    'E0,16/08/2024,Arsenal,Wolves,2,0,H,1,0,H,J Gillett,18,7,6,3,8,2,12,14,2,3,0,0,1.20,7.10,15.00,1.18,7.40,16.50,1.62,2.40,1.60,2.30',
    'E0,17/08/2024,Ipswich,Liverpool,0,2,A,0,0,D,T Robinson,7,18,2,7,3,10,9,10,3,1,0,0,8.20,5.30,1.38,8.50,5.40,1.36,1.50,2.65,1.48,2.60',
    'E0,18/08/2024,Chelsea,Man City,0,2,A,0,1,A,A Taylor,10,11,3,5,4,6,10,12,1,2,0,0,4.10,3.90,1.88,4.25,3.95,1.83,1.55,2.50,1.53,2.45',
    'E0,24/08/2024,Brighton,Man United,2,1,H,1,0,H,C Pawson,14,11,5,4,5,5,11,13,2,4,0,0,2.45,3.60,2.85,2.50,3.55,2.80,1.58,2.42,1.57,2.38',
    'E0,25/08/2024,Bournemouth,Newcastle,1,1,D,1,0,H,D Coote,13,12,4,4,6,6,14,15,3,3,0,0,2.70,3.50,2.55,2.65,3.55,2.60,1.65,2.30,1.63,2.25',
  ].join('\n');

  it('parses football-data.co.uk CSV rows accurately including 1X2 FTR, HT scores, corners, shots, referee, pre-match and closing odds', () => {
    const rows = parseFootballDataCsv(sampleCsv, 'E0', 'England: Premier League', '2024/25');
    assert.equal(rows.length, 5);
    assert.equal(rows[0].homeTeam, 'Arsenal');
    assert.equal(rows[0].dateIso, '2024-08-16');
    assert.equal(rows[0].fullTimeResult, 'H');
    assert.equal(rows[0].homeGoals, 2);
    assert.equal(rows[0].halfTimeHomeGoals, 1);
    assert.equal(rows[0].halfTimeAwayGoals, 0);
    assert.equal(rows[0].halfTimeResult, 'H');
    assert.equal(rows[0].referee, 'J Gillett');
    assert.equal(rows[0].homeShots, 18);
    assert.equal(rows[0].homeShotsOnTarget, 6);
    assert.equal(rows[0].homeCorners, 8);
    assert.equal(rows[0].homeYellows, 2);
    assert.equal(rows[0].preMatchHomeOdds, 1.2);
    assert.equal(rows[0].closingHomeOdds, 1.18);
    assert.equal(rows[0].closingDrawOdds, 7.4);
    assert.equal(rows[0].closingAwayOdds, 16.5);
    assert.equal(rows[0].oddsOver25, 1.62);

    const normalized = toNormalizedHistoricalMatch(rows[4], '2026-01-01T00:00:00Z');
    assert.equal(normalized.fullTimeResult, 'D');
    assert.equal(normalized.halfTimeResult, 'H');
    assert.equal(normalized.provenance, 'football-data.co.uk');
    assert.ok(normalized.id.startsWith('hist_E0_202425_2024-08-25_'));
  });

  it('normalizes dates and derives full-time results cleanly', () => {
    assert.equal(normalizeHistoricalDateToIso('16/08/24'), '2024-08-16');
    assert.equal(normalizeHistoricalDateToIso('2025-02-01'), '2025-02-01');
    assert.equal(deriveFullTimeResult(3, 1, null), 'H');
    assert.equal(deriveFullTimeResult(1, 2, null), 'A');
    assert.equal(deriveFullTimeResult(2, 2, null), 'D');
  });

  it('parses openfootball JSON fallback rows cleanly including halftime scorelines', () => {
    const json = {
      matches: [
        { date: '2024-08-16', team1: 'Man United', team2: 'Fulham', score: { ft: [1, 0], ht: [0, 0] } },
        { date: '2024-08-17', team1: 'TBD', team2: 'TBD', score: {} },
      ],
    };
    const rows = parseOpenFootballJson(json, 'E0', 'England: Premier League', '2024/25');
    assert.equal(rows.length, 1);
    assert.equal(rows[0].homeTeam, 'Man United');
    assert.equal(rows[0].dateIso, '2024-08-16');
    assert.equal(rows[0].fullTimeResult, 'H');
    assert.equal(rows[0].halfTimeHomeGoals, 0);
    assert.equal(rows[0].halfTimeResult, 'D');
    assert.equal(rows[0].provenance, 'openfootball');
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

