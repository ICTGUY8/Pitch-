import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isAllowedKickoffTimeUtc3,
  isMajorCardLeague,
  isDisallowedCardPosition,
  isEligiblePendingCardPosition,
  mergePlayerPosition,
  isGenericCardExplanation,
  buildGroundedCardExplanation,
  resolveActiveSlateDateUtc3,
} from './dailyWindowAndCardRules.js';
import {
  buildDefaultApiAnythingConfig,
  buildSafeApiAnythingArgs,
  buildSafeSearchArgs,
  buildSafeOpsArgs,
  buildSafeLearnArgs,
  parseApiAnythingSearchOutput,
  parseApiAnythingOpsOutput,
  autoRegisterApiAnythingRule,
  extractAssetUrlFromJson,
} from './apiAnythingAdapter.js';

test('isAllowedKickoffTimeUtc3 enforces strictly today and 14:00-23:59 UTC+3', () => {
  const todayUtc3 = '2026-12-25';
  // 00:00 UTC+3 == 2026-12-24T21:00:00Z -> skipped
  assert.equal(isAllowedKickoffTimeUtc3('2026-12-24T21:00:00Z', todayUtc3), false);
  // 05:30 UTC+3 == 2026-12-25T02:30:00Z -> skipped
  assert.equal(isAllowedKickoffTimeUtc3('2026-12-25T02:30:00Z', todayUtc3), false);
  // 13:00 UTC+3 == 2026-12-25T10:00:00Z -> skipped
  assert.equal(isAllowedKickoffTimeUtc3('2026-12-25T10:00:00Z', todayUtc3), false);
  // 13:59 UTC+3 == 2026-12-25T10:59:59Z -> skipped
  assert.equal(isAllowedKickoffTimeUtc3('2026-12-25T10:59:59Z', todayUtc3), false);
  // 14:00 UTC+3 == 2026-12-25T11:00:00Z -> allowed
  assert.equal(isAllowedKickoffTimeUtc3('2026-12-25T11:00:00Z', todayUtc3), true);
  // 18:45 UTC+3 == 2026-12-25T15:45:00Z -> allowed
  assert.equal(isAllowedKickoffTimeUtc3('2026-12-25T15:45:00Z', todayUtc3), true);
  // 23:00 UTC+3 == 2026-12-25T20:00:00Z -> allowed
  assert.equal(isAllowedKickoffTimeUtc3('2026-12-25T20:00:00Z', todayUtc3), true);
  // 23:30 UTC+3 == 2026-12-25T20:30:00Z -> allowed
  assert.equal(isAllowedKickoffTimeUtc3('2026-12-25T20:30:00Z', todayUtc3), true);
  // 23:59 UTC+3 == 2026-12-25T20:59:59Z -> allowed (full 23:00-23:59 hour)
  assert.equal(isAllowedKickoffTimeUtc3('2026-12-25T20:59:59Z', todayUtc3), true);
  // Next day 00:00 UTC+3 == 2026-12-25T21:00:00Z -> rejected
  assert.equal(isAllowedKickoffTimeUtc3('2026-12-25T21:00:00Z', todayUtc3), false);
  // Next day 18:00 UTC+3 -> rejected
  assert.equal(isAllowedKickoffTimeUtc3('2026-12-26T15:00:00Z', todayUtc3), false);
  // Yesterday 18:00 UTC+3 -> rejected
  assert.equal(isAllowedKickoffTimeUtc3('2026-12-24T15:00:00Z', todayUtc3), false);
  // Empty / invalid -> rejected
  assert.equal(isAllowedKickoffTimeUtc3('', todayUtc3), false);
  assert.equal(isAllowedKickoffTimeUtc3('not-a-date', todayUtc3), false);
});

test('isMajorCardLeague accepts only Top 5, UEFA club cups, Championship, Eredivisie, Liga Portugal', () => {
  const allowed = [
    'Premier League',
    'ENGLAND: Premier League',
    'La Liga',
    'SPAIN: LaLiga',
    'Bundesliga',
    'GERMANY: Bundesliga',
    'Serie A',
    'ITALY: Serie A',
    'Ligue 1',
    'FRANCE: Ligue 1',
    'UEFA Champions League',
    'UEFA Europa League',
    'UEFA Conference League',
    'EFL Championship',
    'ENGLAND: Championship',
    'Eredivisie',
    'NETHERLANDS: Eredivisie',
    'Liga Portugal',
    'PORTUGAL: Primeira Liga',
  ];
  for (const league of allowed) {
    assert.equal(isMajorCardLeague(league), true, `Expected allowed: ${league}`);
  }

  const rejected = [
    'THAILAND: Thai League 1',
    'TURKEY: Turkish Cup - Qualification',
    'EGYPT: Premier League',
    'AUSTRIA: Bundesliga',
    'GERMANY: 2. Bundesliga',
    'BRAZIL: Serie A',
    'AFC Champions League',
    'CAF Champions League',
    'ENGLAND: Premier League 2',
    'ENGLAND: Women Super League',
    'Premier League U21',
    'Club Friendly',
    'SCOTLAND: Championship',
  ];
  for (const league of rejected) {
    assert.equal(isMajorCardLeague(league), false, `Expected rejected: ${league}`);
  }
});

test('isDisallowedCardPosition blocks goalkeepers and strikers/forwards while allowing midfielders and defenders', () => {
  const blocked = [
    'GK',
    'G',
    'ST',
    'CF',
    'SS',
    'FW',
    'F',
    'ST/CF',
    'CF (Attacker)',
    'Striker',
    'Center Forward',
    'Centre-Forward',
    'Second Striker',
    'Target Man',
    'Forward',
    'Goalkeeper',
  ];
  for (const pos of blocked) {
    assert.equal(isDisallowedCardPosition(pos), true, `Expected blocked: ${pos}`);
  }

  const allowed = ['CDM', 'CM', 'CAM', 'DM', 'Midfielder', 'CB', 'RB', 'LB', 'RWB', 'LWB', 'Defender'];
  for (const pos of allowed) {
    assert.equal(isDisallowedCardPosition(pos), false, `Expected allowed: ${pos}`);
  }
});

test('isEligiblePendingCardPosition also blocks ambiguous placeholders like Starter, Player, Unknown, blank', () => {
  for (const pos of ['Starter', 'starter', 'Player', 'Unknown', 'N/A', 'TBD', '', '   ', 'ST', 'CF', 'GK']) {
    assert.equal(isEligiblePendingCardPosition(pos), false, `Expected ineligible: "${pos}"`);
  }
  for (const pos of ['Midfielder', 'CDM', 'CM', 'Defender', 'CB', 'RB', 'LB', 'RWB', 'LWB']) {
    assert.equal(isEligiblePendingCardPosition(pos), true, `Expected eligible: "${pos}"`);
  }
});

test('mergePlayerPosition ensures explicit roles overwrite Starter/Outfield without losing specificity', () => {
  assert.equal(mergePlayerPosition('Starter', 'Goalkeeper'), 'Goalkeeper');
  assert.equal(mergePlayerPosition('Starter', 'Defender'), 'Defender');
  assert.equal(mergePlayerPosition('Starter', 'Forward'), 'Forward');
  assert.equal(mergePlayerPosition('Outfield', 'CDM'), 'CDM');
  assert.equal(mergePlayerPosition('Defender', 'Outfield'), 'Defender');
  assert.equal(mergePlayerPosition('Goalkeeper', 'Starter'), 'Goalkeeper');
  assert.equal(mergePlayerPosition('CDM', 'Midfielder'), 'CDM');
  assert.equal(mergePlayerPosition('Midfielder', 'CDM'), 'CDM');
});

test('isGenericCardExplanation and buildGroundedCardExplanation prevent boilerplate fabrication', () => {
  assert.equal(
    isGenericCardExplanation(
      'High defensive duel workload in ENGLAND: Premier League transitions against Leeds increases tactical recovery foul risk over 75+ minutes.'
    ),
    true
  );
  assert.equal(
    isGenericCardExplanation('Competitive match tempo with midfield and wide overload.'),
    true
  );
  assert.equal(isGenericCardExplanation('Too short'), true);
  assert.equal(
    isGenericCardExplanation(
      'Declan Rice (CDM, confirmed starter) enters Arsenal vs Leeds carrying 6 yellow cards this season and 1.85 fouls per game.'
    ),
    false
  );

  // Missing real stats -> must return null instead of canned text
  assert.equal(
    buildGroundedCardExplanation({
      playerName: 'Test Player',
      playerTeam: 'Arsenal',
      opponent: 'Leeds',
      competition: 'Premier League',
      position: 'CDM',
      lineupStatus: 'CONFIRMED',
      dataBasis: 'REAL_FEED',
      yellowCardsSeason: 0,
      foulsAvg: 0,
      refereeName: 'Michael Oliver',
    }),
    null
  );

  const realText = buildGroundedCardExplanation({
    playerName: 'Bruno Guimaraes',
    playerTeam: 'Newcastle',
    opponent: 'Chelsea',
    competition: 'Premier League',
    position: 'CM',
    lineupStatus: 'CONFIRMED',
    dataBasis: 'REAL_FEED',
    yellowCardsSeason: 7,
    foulsAvg: 2.1,
    refereeName: 'Anthony Taylor',
  });
  assert.ok(realText);
  assert.equal(isGenericCardExplanation(realText), false);
  assert.match(realText, /7 yellow cards/);
  assert.match(realText, /2\.10 fouls per game/);
  assert.match(realText, /Anthony Taylor/);
});

test('autonomous api-anything helpers enforce safety, parsing, auto-registration, and HTTPS asset filtering', () => {
  assert.deepEqual(buildSafeSearchArgs('football crest'), {
    ok: true,
    args: ['search', 'football crest'],
  });
  assert.equal(buildSafeSearchArgs('football; rm -rf /').ok, false);
  assert.deepEqual(buildSafeOpsArgs('FotMob'), { ok: true, args: ['ops', 'fotmob'] });
  assert.equal(buildSafeOpsArgs('../evil').ok, false);

  // Learn blocks HTTP, localhost, private IPs, and shell metacharacters
  assert.equal(buildSafeLearnArgs('http://example.com').ok, false);
  assert.equal(buildSafeLearnArgs('https://localhost:3000/api').ok, false);
  assert.equal(buildSafeLearnArgs('https://127.0.0.1/secret').ok, false);
  assert.equal(buildSafeLearnArgs('https://192.168.1.10/data').ok, false);
  assert.equal(buildSafeLearnArgs('https://169.254.169.254/latest').ok, false);
  assert.equal(buildSafeLearnArgs('https://example.com/a;b').ok, false);
  const okLearn = buildSafeLearnArgs('https://www.espn.com/soccer/scoreboard');
  assert.equal(okLearn.ok, true);
  if (okLearn.ok) {
    assert.deepEqual(okLearn.args, ['learn', 'https://www.espn.com/soccer/scoreboard']);
    assert.equal(okLearn.hostSlug, 'espn-com');
  }

  // Parsing catalog search & ops outputs (JSON and text)
  const sites = parseApiAnythingSearchOutput(
    JSON.stringify({ sites: [{ site: 'espn', description: 'Sports scores' }, { site: 'bad slug!' }] })
  );
  assert.equal(sites.length, 1);
  assert.equal(sites[0]?.site, 'espn');
  assert.equal(sites[0]?.description, 'Sports scores');

  const ops = parseApiAnythingOpsOutput('scores (league, date)\nstandings (season)');
  assert.deepEqual(
    ops.map((o) => ({ operation: o.operation, params: o.params })),
    [
      { operation: 'scores', params: ['league', 'date'] },
      { operation: 'standings', params: ['season'] },
    ]
  );

  // Auto-registration marks AUTO_AGENT and respects paused rules
  const baseCfg = buildDefaultApiAnythingConfig();
  assert.equal(baseCfg.enabled, true);
  assert.equal(baseCfg.autoDiscover, true);
  assert.equal(baseCfg.autoLearn, false);

  const reg = autoRegisterApiAnythingRule(baseCfg, {
    site: 'espn',
    operation: 'scores',
    allowedParams: ['query', 'team'],
    purpose: 'football match stats',
  });
  assert.equal(reg.added, true);
  assert.equal(reg.rule?.origin, 'AUTO_AGENT');

  const callOk = buildSafeApiAnythingArgs(reg.config, {
    site: 'espn',
    operation: 'scores',
    params: { query: 'Arsenal Leeds' },
  });
  assert.equal(callOk.ok, true);

  const pausedCfg = {
    ...reg.config,
    rules: reg.config.rules.map((r) => ({ ...r, paused: true })),
  };
  assert.equal(
    buildSafeApiAnythingArgs(pausedCfg, {
      site: 'espn',
      operation: 'scores',
      params: { query: 'Arsenal Leeds' },
    }).ok,
    false
  );

  // Asset extraction returns safe HTTPS image URLs only
  assert.equal(
    extractAssetUrlFromJson('{"logo":"https://127.0.0.1/a.png","crest":"https://media.api-sports.io/football/teams/42.png"}'),
    'https://media.api-sports.io/football/teams/42.png'
  );
  assert.equal(extractAssetUrlFromJson('{"logo":"http://example.com/crest.png"}'), null);
});

test('resolveActiveSlateDateUtc3 locks client tabs to UTC+3 slate regardless of visitor timezone', () => {
  const dec25MorningUtc3Ms = Date.parse('2026-12-25T05:30:00Z'); // 08:30 UTC+3, 21:30 Dec 24 UTC-8
  assert.equal(resolveActiveSlateDateUtc3(undefined, dec25MorningUtc3Ms), '2026-12-25');
  assert.equal(resolveActiveSlateDateUtc3('2026-12-25', dec25MorningUtc3Ms), '2026-12-25');
  assert.equal(resolveActiveSlateDateUtc3('bad-date', dec25MorningUtc3Ms), '2026-12-25');

  const activeSlate = resolveActiveSlateDateUtc3('2026-12-25', dec25MorningUtc3Ms);
  // Early kickoff 13:59 UTC+3 eliminated
  assert.equal(isAllowedKickoffTimeUtc3('2026-12-25T10:59:59Z', activeSlate), false);
  // First valid window 14:00 UTC+3 included even if browser is on Dec 24 UTC-8
  assert.equal(isAllowedKickoffTimeUtc3('2026-12-25T11:00:00Z', activeSlate), true);
  // Full 23:00-23:59 UTC+3 late kickoff included
  assert.equal(isAllowedKickoffTimeUtc3('2026-12-25T20:59:00Z', activeSlate), true);
});

