import test from 'node:test';
import assert from 'node:assert/strict';
import {
  autoRegisterApiAnythingRule,
  buildSafeApiAnythingArgs,
  buildSafeLearnArgs,
  buildSafePullArgs,
  extractCleanParamName,
  parseApiAnythingJsonEnvelope,
  parseApiAnythingOpsOutput,
  parseApiAnythingSearchOutput,
  sanitizeApiAnythingConfig,
  selectBestApiAnythingOperation,
  summarizeApiAnythingOutput,
} from './apiAnythingAdapter';

test('parseApiAnythingSearchOutput parses v0.12.0 matches payload and ranks installed/bundled live sites first', () => {
  const realCliOutput = JSON.stringify({
    ok: true,
    query: 'football',
    matches: [
      {
        site: 'flashscore',
        source: 'bundled',
        installed: true,
        status: 'live',
        description: 'Flashscore.com match metadata',
      },
      {
        site: '365scores',
        source: 'bundled',
        installed: true,
        status: 'live',
        description: 'Live scores, line-ups, tables and match stats for football',
      },
      {
        site: 'espn',
        source: 'registry',
        installed: false,
        status: 'live',
        description: 'ESPN football fixtures',
      },
    ],
  });

  const parsed = parseApiAnythingSearchOutput(realCliOutput);
  assert.equal(parsed.length, 3);
  assert.deepEqual(
    parsed.map((x) => x.site),
    ['flashscore', '365scores', 'espn']
  );
  assert.equal(parsed[2].installed, false);
});

test('parseApiAnythingOpsOutput extracts camelCase operations and cleans param:type (desc) entries', () => {
  const realOpsJson = JSON.stringify({
    site: '365scores',
    operations: [
      {
        name: 'gamesByDay',
        description: 'A sport games between two days',
        readOnly: true,
        params: [
          'sport:string (1 football (soccer))',
          'from:string (First day; DD/MM/YYYY)',
          'to:string (Last day; DD/MM/YYYY)',
          'majorOnly:boolean? (true for main competitions)',
        ],
      },
      {
        name: 'search',
        description: 'Find a team, competition or player by name',
        readOnly: true,
        params: ['q:string (Name of a team; e.g. "arsenal")'],
      },
    ],
  });

  const ops = parseApiAnythingOpsOutput(realOpsJson);
  assert.equal(ops.length, 2);
  assert.equal(ops[0].operation, 'gamesByDay');
  assert.deepEqual(ops[0].params, ['sport', 'from', 'to', 'majorOnly']);
  assert.equal(ops[1].operation, 'search');
  assert.deepEqual(ops[1].params, ['q']);
  assert.equal(extractCleanParamName('playerId:string? (Numeric id)'), 'playerId');
});

test('buildSafeApiAnythingArgs preserves camelCase operation names on CLI call args', () => {
  const cfg = sanitizeApiAnythingConfig({
    enabled: true,
    rules: [
      {
        id: '365scores_gamesByDay',
        site: '365scores',
        operation: 'gamesByDay',
        allowedParams: ['sport', 'from', 'to'],
        cacheMinutes: 60,
      },
    ],
  });

  const res = buildSafeApiAnythingArgs(cfg, {
    site: '365scores',
    operation: 'gamesByDay',
    params: { sport: '1', from: '24/12/2026', to: '24/12/2026' },
  });
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.deepEqual(res.args, ['call', '365scores', 'gamesByDay', 'from=24/12/2026', 'sport=1', 'to=24/12/2026']);
  }
});

test('parseApiAnythingJsonEnvelope detects ok=false with preceding CLI warning lines', () => {
  const drifted = `api-anything: sessions and captures are stored unsealed\n{"ok":false,"class":"drift","reason":"the trigger fired no request","nextCall":{"action":"heal"}}`;
  const env = parseApiAnythingJsonEnvelope(drifted);
  assert.equal(env.ok, false);
  assert.match(env.error || '', /trigger fired no request/i);
  assert.equal(env.nextAction, 'heal');

  const valid = `{"ok":true,"data":{"teams":[{"id":104,"name":"Arsenal"}]}}`;
  const envOk = parseApiAnythingJsonEnvelope(valid);
  assert.equal(envOk.ok, true);
  assert.ok(envOk.parsed);
});

test('selectBestApiAnythingOperation skips ID-bound ops when IDs are absent and maps search params cleanly', () => {
  const ops = [
    { operation: 'getSquad', description: 'Team squad by numeric ID', readOnly: true, params: ['teamId'] },
    { operation: 'search', description: 'Find a team by name', readOnly: true, params: ['q'] },
  ];
  const picked = selectBestApiAnythingOperation(ops, {
    query: 'Arsenal vs Chelsea',
    purpose: 'football team squad search',
    teamName: 'Arsenal',
  });
  assert.ok(picked);
  assert.equal(picked?.operation, 'search');
  assert.deepEqual(picked?.callParams, { q: 'Arsenal' });
});

test('sanitizeApiAnythingConfig upgrades untouched legacy disabled config while preserving explicit owner opt-out', () => {
  const legacyDisabled = sanitizeApiAnythingConfig({ enabled: false, rules: [], lastStatus: 'IDLE' });
  assert.equal(legacyDisabled.enabled, true);

  const explicitDisable = sanitizeApiAnythingConfig({
    enabled: false,
    lastStatus: 'OK',
    lastTestedAt: '2026-12-24T12:00:00Z',
    rules: [],
  });
  assert.equal(explicitDisable.enabled, false);
});

test('buildSafePullArgs, buildSafeLearnArgs, and autoRegisterApiAnythingRule enforce safe CLI flags', () => {
  assert.deepEqual(buildSafePullArgs('Sofascore'), { ok: true, args: ['pull', 'sofascore'] });
  const learn = buildSafeLearnArgs('https://www.espn.com/soccer/search?q={q}', {
    args: 'q=arsenal',
    args2: 'q=chelsea',
    args3: 'q=liverpool',
  });
  assert.equal(learn.ok, true);
  if (learn.ok) {
    assert.ok(learn.args.includes('--args'));
    assert.ok(learn.args.includes('q=arsenal'));
  }
  const privLearn = buildSafeLearnArgs('http://127.0.0.1:8080/internal');
  assert.equal(privLearn.ok, false);

  const cfg = sanitizeApiAnythingConfig(undefined);
  const existing = autoRegisterApiAnythingRule(cfg, {
    site: '365scores',
    operation: 'search',
    allowedParams: ['q:string (Search query)'],
  });
  assert.equal(existing.added, false);
  assert.deepEqual(existing.rule?.allowedParams, ['q']);

  const reg = autoRegisterApiAnythingRule(cfg, {
    site: 'fotmob',
    operation: 'matchDetails',
    allowedParams: ['matchId:string (Match identifier)'],
  });
  assert.equal(reg.added, true);
  assert.deepEqual(reg.rule?.allowedParams, ['matchId']);
});

test('summarizeApiAnythingOutput formats structured JSON payloads into readable text without raw JSON', () => {
  const rawGames = JSON.stringify({
    ok: true,
    class: 'ok',
    tier: 1,
    data: [
      { id: 4925256, competition: 'Premier League', homeTeam: 'Arsenal', awayTeam: 'Chelsea' },
    ],
  });
  const out = summarizeApiAnythingOutput(rawGames);
  assert.equal(out, 'Arsenal vs Chelsea (Premier League)');
  assert.ok(!out.startsWith('{'));

  const opaqueJson = JSON.stringify({ ok: true, class: 'ok', meta: { count: 0 } });
  assert.equal(summarizeApiAnythingOutput(opaqueJson), '');
});

