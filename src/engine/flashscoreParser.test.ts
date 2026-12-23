import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseFlashscoreH2hHtml,
  parseFlashscoreLineupsHtml,
  parseFlashscoreMobiHtml,
  parseFlashscoreStandingsHtml,
  parseFlashscoreStatsHtml,
  parseFlashscoreSummaryIncidentsHtml,
  parseFlashscoreTavilyText,
} from './flashscoreParser.ts';
import { classifyCompetitionTier } from './coordinatorEngine.ts';
import { fuseFixturesWithStatsAndOdds } from './fixtureFusion.ts';
import { prioritizeFixturesForPersistence } from './persistenceHelpers.ts';
import type { FootballFixture } from '../types/pitch.ts';

function makeFixture(partial: Partial<FootballFixture>): FootballFixture {
  return {
    id: partial.id || 'fx_1',
    source: partial.source || 'Flashscore.mobi',
    externalMatchId: partial.externalMatchId || 'ext_1',
    competition: partial.competition || 'ENGLAND: Premier League',
    homeTeam: partial.homeTeam || 'Arsenal',
    awayTeam: partial.awayTeam || 'Chelsea',
    kickoffIso: partial.kickoffIso || '2026-12-23T19:00:00.000Z',
    kickoffEpochMs: partial.kickoffEpochMs ?? Date.parse('2026-12-23T19:00:00.000Z'),
    retrievedAtIso: partial.retrievedAtIso || '2026-12-23T10:00:00.000Z',
    freshnessMinutes: 0,
    matchStatus: partial.matchStatus || 'SCHEDULED',
    homeGoals: partial.homeGoals ?? null,
    awayGoals: partial.awayGoals ?? null,
    homeAvgGoalsScored: partial.homeAvgGoalsScored ?? 0,
    homeAvgGoalsConceded: partial.homeAvgGoalsConceded ?? 0,
    awayAvgGoalsScored: partial.awayAvgGoalsScored ?? 0,
    awayAvgGoalsConceded: partial.awayAvgGoalsConceded ?? 0,
    leagueAvgGoals: partial.leagueAvgGoals ?? 2.65,
    homeXg: null,
    awayXg: null,
    over25Odds: null,
    bttsYesOdds: null,
    oddsSource: null,
    oddsAgeMinutes: 0,
    sampleSizeMatches: partial.sampleSizeMatches ?? 0,
    statsBasis: partial.statsBasis,
    competitionTier: partial.competitionTier,
    kickoffWindow: partial.kickoffWindow,
    coordinatorBatchId: partial.coordinatorBatchId,
    createdAt: '2026-12-23T10:00:00.000Z',
    updatedAt: '2026-12-23T10:00:00.000Z',
  };
}

test('parseFlashscoreMobiHtml parses scheduled, live, finished, and hyphenated club names', () => {
  const sampleHtml = `
    <html><body><div id="score-data">
      <h4>ALBANIA: Abissnet Superiore <a href="/standings/hKLv1TGj/OzxkICOp/">Standings</a></h4>
      <span>13:30</span>Laci - Skenderbeu <a href="/match/dbHdJePM/" class="sched">&nbsp;-&nbsp;</a><br />
      <span>15:00</span>Saint-Etienne - Al-Hilal <a href="/match/xy123456/" class="fin">2-1</a><br />
      <h4>ENGLAND: Premier League <a href="/standings/abc/def/">Standings</a></h4>
      <span class="live">67'</span>Arsenal - Chelsea <a href="/match/liv98765/" class="live">1-1</a><br />
    </div></body></html>
  `;
  const fixtures = parseFlashscoreMobiHtml(sampleHtml, '2026-12-23', '+01:00');
  assert.equal(fixtures.length, 3);

  assert.equal(fixtures[0].matchId, 'dbHdJePM');
  assert.equal(fixtures[0].competition, 'ALBANIA: Abissnet Superiore');
  assert.equal(fixtures[0].standingsPath, '/standings/hKLv1TGj/OzxkICOp/');
  assert.equal(fixtures[0].homeTeam, 'Laci');
  assert.equal(fixtures[0].awayTeam, 'Skenderbeu');
  assert.equal(fixtures[0].matchStatus, 'SCHEDULED');
  assert.equal(fixtures[0].kickoffIso, '2026-12-23T12:30:00.000Z');

  assert.equal(fixtures[1].homeTeam, 'Saint-Etienne');
  assert.equal(fixtures[1].awayTeam, 'Al-Hilal');
  assert.equal(fixtures[1].matchStatus, 'FINISHED');
  assert.equal(fixtures[1].homeGoals, 2);
  assert.equal(fixtures[1].awayGoals, 1);

  assert.equal(fixtures[2].competition, 'ENGLAND: Premier League');
  assert.equal(fixtures[2].matchStatus, 'LIVE');
  assert.equal(fixtures[2].homeGoals, 1);
  assert.equal(fixtures[2].awayGoals, 1);
});

test('parseFlashscoreStandingsHtml computes exact per-match averages and leagueAvgGoals', () => {
  const html = `
    <table class="standings">
      <tbody>
        <tr><td>1.</td><td>Laci</td><td>10</td><td>6</td><td>2</td><td>2</td><td>18:10</td><td>20</td></tr>
        <tr><td>2.</td><td>Skenderbeu</td><td>10</td><td>4</td><td>3</td><td>3</td><td>14:12</td><td>15</td></tr>
      </tbody>
    </table>
  `;
  const table = parseFlashscoreStandingsHtml(html);
  assert.ok(table);
  const laci = table.teamsByNormName.get('laci');
  assert.ok(laci);
  assert.equal(laci.played, 10);
  assert.equal(laci.avgScored, 1.8);
  assert.equal(laci.avgConceded, 1.0);
  assert.ok(Math.abs(table.leagueAvgGoals - 3.2) < 1e-6);
});

test('parseFlashscoreTavilyText extracts fixtures and scores from fallback text', () => {
  const text = `
    ITALY: Serie A
    18:30 Inter - AC Milan
    20:45 Roma - Napoli 2-2
  `;
  const rows = parseFlashscoreTavilyText(text, '2026-12-23', '+01:00');
  assert.equal(rows.length, 2);
  assert.equal(rows[0].competition, 'ITALY: Serie A');
  assert.equal(rows[0].homeTeam, 'Inter');
  assert.equal(rows[0].awayTeam, 'AC Milan');
  assert.equal(rows[0].matchStatus, 'SCHEDULED');
  assert.equal(rows[1].matchStatus, 'FINISHED');
  assert.equal(rows[1].homeGoals, 2);
  assert.equal(rows[1].awayGoals, 2);
});

test('parseFlashscoreH2hHtml derives real recent-form splits and H2H summary', () => {
  const html = `
    <div id="commentary-mobi">
      <h4>Last matches: Inter</h4>
      <table class="h2h">
        <tr><td class="data"><span>22.12.2026</span><span>Inter<!-- --> - <!-- -->Lazio</span><a><b>1-2</b></a></td></tr>
        <tr><td class="data"><span>18.12.2026</span><span>Lecce<!-- --> - <!-- -->Inter</span><a><b>1-5</b></a></td></tr>
      </table>
      <h4>Last matches: Lazio</h4>
      <table class="h2h">
        <tr><td class="data"><span>22.12.2026</span><span>Inter<!-- --> - <!-- -->Lazio</span><a><b>1-2</b></a></td></tr>
        <tr><td class="data"><span>17.12.2026</span><span>Lazio<!-- --> - <!-- -->Roma</span><a><b>2-0</b></a></td></tr>
      </table>
      <h4>Head-to-head matches</h4>
      <table class="h2h">
        <tr><td><a><b>1-2</b></a></td></tr>
      </table>
    </div>
  `;
  const parsed = parseFlashscoreH2hHtml(html, 'Inter', 'Lazio');
  assert.ok(parsed?.homeForm);
  assert.ok(parsed?.awayForm);
  assert.equal(parsed.homeForm.played, 2);
  assert.equal(parsed.homeForm.avgScored, 3.0);
  assert.equal(parsed.homeForm.avgConceded, 1.5);
  assert.equal(parsed.awayForm.played, 2);
  assert.equal(parsed.awayForm.avgScored, 2.0);
  assert.equal(parsed.awayForm.avgConceded, 0.5);
  assert.match(parsed.h2hSummary, /H2H:\s*1-2/);
});

test('parseFlashscoreLineupsHtml extracts full names from profile slugs for both teams', () => {
  const makeRows = (prefix: string) =>
    Array.from({ length: 11 }, (_, i) => `<tr><td class="number">${i + 1}</td><td><a href="https://www.flashscore.com/player/surname${i}-${prefix}${i}/">${prefix} S.</a></td></tr>`).join('');
  const html = `
    <div id="detail-tab-content">
      <h4>Inter</h4><table class="lineup">${makeRows('home')}</table>
      <h4>Lazio</h4><table class="lineup">${makeRows('away')}</table>
    </div>
  `;
  const parsed = parseFlashscoreLineupsHtml(html);
  assert.ok(parsed);
  assert.equal(parsed.homePlayers.length, 11);
  assert.equal(parsed.awayPlayers.length, 11);
  assert.equal(parsed.homePlayers[0].name, 'Home0 Surname0');
  assert.equal(parsed.awayPlayers[0].name, 'Away0 Surname0');
});

test('parseFlashscoreStatsHtml and parseFlashscoreSummaryIncidentsHtml parse real match metrics and incidents', () => {
  const statsHtml = `
    <div class="wcl-labelRow_x">
      <div><div class="wcl-value_y">1.41</div></div>
      <div class="wcl-label_z"><span class="wcl-name_k">Expected goals (xG)</span></div>
      <div class="wcl-awayValue_w"><div class="wcl-value_y">0.92</div></div>
    </div>
    <div class="wcl-labelRow_x">
      <div><div class="wcl-value_y">5</div></div>
      <div class="wcl-label_z"><span class="wcl-name_k">Shots on goal</span></div>
      <div class="wcl-awayValue_w"><div class="wcl-value_y">3</div></div>
    </div>
  `;
  const stats = parseFlashscoreStatsHtml(statsHtml);
  assert.ok(stats);
  assert.equal(stats.homeXg, 1.41);
  assert.equal(stats.awayXg, 0.92);
  assert.equal(stats.homeShotsOnTarget, 5);
  assert.equal(stats.awayShotsOnTarget, 3);

  const summaryHtml = `
    <div id="detail-tab-content">
      <div class="incident soccer"><p class="i-field time">27'</p><p class="i-field icon y-card">&nbsp;</p>Pavard B. [INT]</div>
      <div class="incident soccer"><p class="i-field time">29'</p><p class="i-field icon ball">&nbsp;</p>Isaksen G. (Frattesi D.) [LAZ]</div>
      <div class="incident soccer"><p class="i-field time">88'</p><p class="i-field icon r-card">&nbsp;</p>Dumfries D. [INT]</div>
    </div>
  `;
  const incs = parseFlashscoreSummaryIncidentsHtml(summaryHtml);
  assert.equal(incs.length, 3);
  assert.equal(incs[0].kind, 'YELLOW_CARD');
  assert.equal(incs[0].playerName, 'Pavard B.');
  assert.equal(incs[1].kind, 'GOAL');
  assert.equal(incs[1].playerName, 'Isaksen G.');
  assert.equal(incs[1].assistName, 'Frattesi D.');
  assert.equal(incs[2].kind, 'RED_CARD');
});

test('prioritizeFixturesForPersistence keeps Today and Yesterday FT ahead of Tomorrow horizon', () => {
  const nowMs = Date.parse('2026-12-23T12:00:00.000Z');
  const todayFx = makeFixture({ id: 'today', kickoffIso: '2026-12-23T15:00:00.000Z', kickoffEpochMs: Date.parse('2026-12-23T15:00:00.000Z'), matchStatus: 'SCHEDULED' });
  const yestFt = makeFixture({ id: 'yest_ft', kickoffIso: '2026-12-22T18:00:00.000Z', kickoffEpochMs: Date.parse('2026-12-22T18:00:00.000Z'), matchStatus: 'FINISHED' });
  const tom1 = makeFixture({ id: 'tom_1', kickoffIso: '2026-12-24T15:00:00.000Z', kickoffEpochMs: Date.parse('2026-12-24T15:00:00.000Z'), matchStatus: 'SCHEDULED' });
  const tom2 = makeFixture({ id: 'tom_2', kickoffIso: '2026-12-24T18:00:00.000Z', kickoffEpochMs: Date.parse('2026-12-24T18:00:00.000Z'), matchStatus: 'SCHEDULED' });
  const kept = prioritizeFixturesForPersistence([tom2, tom1, todayFx, yestFt], new Set(), 2, nowMs);
  const ids = kept.map((f) => f.id).sort();
  assert.deepEqual(ids, ['today', 'yest_ft']);
});

test('classifyCompetitionTier distinguishes country-prefixed Premier Leagues properly', () => {
  assert.equal(classifyCompetitionTier('EGYPT: Premier League').tier, 4);
  assert.equal(classifyCompetitionTier('BURKINA FASO: Premier League').tier, 4);
  assert.equal(classifyCompetitionTier('ENGLAND: Premier League').tier, 1);
  assert.equal(classifyCompetitionTier('ITALY: Super Cup').tier, 3);
  assert.equal(classifyCompetitionTier('AUSTRIA: Bundesliga').tier, 4);
});

test('fuseFixturesWithStatsAndOdds upgrades weaker statsBasis and preserves coordinator metadata', () => {
  const weak = makeFixture({
    id: 'fx_1',
    externalMatchId: 'ext_1',
    homeAvgGoalsScored: 1.4,
    homeAvgGoalsConceded: 1.2,
    awayAvgGoalsScored: 1.2,
    awayAvgGoalsConceded: 1.3,
    leagueAvgGoals: 2.6,
    sampleSizeMatches: 0,
    statsBasis: 'LEAGUE_PRIOR_WITH_NEWS',
  });
  const strong = makeFixture({
    id: 'fs_1',
    externalMatchId: 'ext_1',
    homeAvgGoalsScored: 2.1,
    homeAvgGoalsConceded: 0.9,
    awayAvgGoalsScored: 1.8,
    awayAvgGoalsConceded: 1.4,
    leagueAvgGoals: 3.1,
    sampleSizeMatches: 14,
    statsBasis: 'LEAGUE_STANDINGS',
    competitionTier: 1,
    kickoffWindow: 'PRIME',
    coordinatorBatchId: 'run_abc',
  });
  const fused = fuseFixturesWithStatsAndOdds([weak], [strong]);
  assert.equal(fused.length, 1);
  assert.equal(fused[0].statsBasis, 'LEAGUE_STANDINGS');
  assert.equal(fused[0].homeAvgGoalsScored, 2.1);
  assert.equal(fused[0].leagueAvgGoals, 3.1);
  assert.equal(fused[0].sampleSizeMatches, 14);
  assert.equal(fused[0].competitionTier, 1);
  assert.equal(fused[0].kickoffWindow, 'PRIME');
  assert.equal(fused[0].coordinatorBatchId, 'run_abc');

  // Reversing order must NOT downgrade LEAGUE_STANDINGS back to LEAGUE_PRIOR_WITH_NEWS
  const fusedReverse = fuseFixturesWithStatsAndOdds([strong], [weak]);
  assert.equal(fusedReverse[0].statsBasis, 'LEAGUE_STANDINGS');
  assert.equal(fusedReverse[0].homeAvgGoalsScored, 2.1);
  assert.equal(fusedReverse[0].leagueAvgGoals, 3.1);
});
