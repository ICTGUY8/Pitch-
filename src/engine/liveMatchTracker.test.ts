import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeLiveMatchState } from './liveMatchTracker';

test('normalizeLiveMatchState correctly parses live status, goals, and deduplicates events', () => {
  const res1 = normalizeLiveMatchState({
    fixtureId: 'fx_live_1',
    rawStatus: 'LIVE - 2nd Half',
    rawMinute: '68\'',
    homeGoals: 2,
    awayGoals: 1,
    rawEvents: [
      { type: 'Goal', time: 15, fullName: 'Bukayo Saka', isHome: true },
      { type: 'Goal', time: 15, fullName: 'Bukayo Saka', isHome: true }, // duplicate
      { type: 'Card', time: 42, fullName: 'William Saliba', isHome: true, card: 'Yellow' },
    ],
  });

  assert.equal(res1.matchStatus, 'LIVE');
  assert.equal(res1.matchMinute, '68\'');
  assert.equal(res1.liveHomeGoals, 2);
  assert.equal(res1.liveAwayGoals, 1);
  assert.equal(res1.events.length, 2); // deduplicated
  assert.equal(res1.events[0].playerName, 'Bukayo Saka');
  assert.equal(res1.events[1].type, 'YELLOW');
});
