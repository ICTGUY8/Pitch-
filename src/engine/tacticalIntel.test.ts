import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTacticalContext,
  detectScoreBatChallengeOrNoise,
  parse365ScoresGameTactical,
  parseEspnLeagueNews,
  parseEspnMatchSummary,
  parseScoreBatPublicPreview,
} from './tacticalIntel';
import { formatBundleContextForAgent, mergeMatchIntelligenceBundle } from './intelligenceHub';

describe('Tactical Intelligence Parsers & Alignment', () => {
  it('filters ESPN league news to relevant clubs and prioritizes manager/tactics headlines', () => {
    const nowIso = new Date().toISOString();
    const staleIso = new Date(Date.now() - 40 * 86_400_000).toISOString();
    const sample = {
      articles: [
        {
          headline: 'Everton complete sponsorship renewal for next season',
          description: 'Commercial update unrelated to football tactics.',
          published: nowIso,
        },
        {
          headline: 'Liverpool manager confirms tactical rotation ahead of Leeds clash',
          description: 'Key winger returns to full fitness after minor injury.',
          published: nowIso,
        },
        {
          headline: 'Liverpool linked with summer striker transfer',
          description: 'Club monitoring options ahead of next window.',
          published: nowIso,
        },
        {
          headline: 'Arsenal manager praises high line defending',
          description: 'Unrelated match.',
          published: nowIso,
        },
        {
          headline: 'Old Liverpool coach interview',
          description: 'Outdated article should be ignored.',
          published: staleIso,
        },
      ],
    };

    const items = parseEspnLeagueNews(sample, 'Liverpool', 'Leeds', 5);
    assert.equal(items.length, 2);
    assert.equal(items[0].isManagerOrTactics, true);
    assert.match(items[0].headline, /manager confirms tactical rotation/i);
    assert.equal(items[1].isManagerOrTactics, false);
  });

  it('extracts formations and starters from ESPN match summary while ignoring stale roster.coach', () => {
    const summary = {
      rosters: [
        {
          homeAway: 'home',
          formation: '4-2-3-1',
          team: { displayName: 'Liverpool' },
          coach: [{ firstName: 'Jurgen', lastName: 'Klopp' }],
          roster: [
            { starter: true, athlete: { displayName: 'Alisson' } },
            { starter: true, athlete: { displayName: 'Mohamed Salah' } },
            { starter: false, athlete: { displayName: 'Bench Player' } },
          ],
        },
        {
          homeAway: 'away',
          formation: '4-3-3',
          team: { displayName: 'Tottenham Hotspur' },
          coach: [{ firstName: 'Antonio', lastName: 'Conte' }],
          roster: [{ starter: true, athlete: { displayName: 'Son Heung-min' } }],
        },
      ],
      news: {
        articles: [
          {
            headline: 'Liverpool coach previews high-pressing duel against Spurs',
            description: 'Expect open transitions in wide channels.',
            published: new Date().toISOString(),
          },
        ],
      },
      seasonseries: [{ summary: 'Liverpool won 2 of last 3 meetings.' }],
      lastFiveGames: [
        {
          team: { displayName: 'Liverpool' },
          events: [{ gameResult: 'W' }, { gameResult: 'D' }, { gameResult: 'W' }],
        },
      ],
    };

    const parsed = parseEspnMatchSummary(summary, 'Liverpool', 'Tottenham', '401879200');
    assert.ok(parsed);
    assert.equal(parsed.homeFormation, '4-2-3-1');
    assert.equal(parsed.awayFormation, '4-3-3');
    assert.deepEqual(parsed.homeStarters, ['Alisson', 'Mohamed Salah']);
    assert.deepEqual(parsed.awayStarters, ['Son Heung-min']);
    assert.equal(parsed.h2hSummary, 'Liverpool won 2 of last 3 meetings.');
    assert.match(parsed.recentFormSummary || '', /Liverpool WDW/);
    // Must NEVER leak stale coach names from roster.coach
    const serialized = JSON.stringify(parsed);
    assert.equal(/Klopp|Conte/i.test(serialized), false);
  });

  it('parses 365Scores getGame tactical formations, officials, and starting XI', () => {
    const raw = JSON.stringify({
      ok: true,
      data: {
        id: 9911,
        homeId: 100,
        awayId: 200,
        homeFormation: '3-4-2-1',
        awayFormation: '4-4-2',
        homeLineupStatus: 'CONFIRMED',
        awayLineupStatus: 'PROJECTED',
        officials: [{ name: 'Michael Oliver' }],
        players: [
          { name: 'Bukayo Saka', teamId: 100, starter: true },
          { name: 'Sub Keeper', teamId: 100, starter: false },
          { name: 'Ollie Watkins', teamId: 200, starter: true },
        ],
      },
    });
    const parsed = parse365ScoresGameTactical(raw);
    assert.ok(parsed);
    assert.equal(parsed.homeFormation, '3-4-2-1');
    assert.equal(parsed.awayFormation, '4-4-2');
    assert.equal(parsed.refereeName, 'Michael Oliver');
    assert.deepEqual(parsed.homeStarters, ['Bukayo Saka']);
    assert.deepEqual(parsed.awayStarters, ['Ollie Watkins']);
  });

  it('blocks ScoreBat Security check anti-bot HTML and extracts clean relevant previews', () => {
    const challengeHtml = '<html><head><title>Security check — ScoreBat</title></head><body>Please verify</body></html>';
    const check = detectScoreBatChallengeOrNoise(challengeHtml);
    assert.equal(check.blocked, true);
    assert.equal(check.reason, 'ANTI_BOT_CHALLENGE');

    const blockedRes = parseScoreBatPublicPreview(challengeHtml, 'Arsenal', 'Chelsea');
    assert.equal(blockedRes.ok, false);
    assert.equal(blockedRes.blocked, true);
    assert.equal(blockedRes.previewSummary, null);

    const validHtml =
      '<html><head><meta name="description" content="Arsenal host Chelsea in a high-tempo London derby with both attacks in strong form." /></head><body>Content</body></html>';
    const okRes = parseScoreBatPublicPreview(validHtml, 'Arsenal', 'Chelsea');
    assert.equal(okRes.ok, true);
    assert.equal(okRes.blocked, false);
    assert.match(okRes.previewSummary || '', /Arsenal host Chelsea/i);
  });

  it('merges ordered 365Scores -> FotMob -> ESPN -> ScoreBat bundle and aligns role briefings', () => {
    const bundle = mergeMatchIntelligenceBundle({
      fixtureId: 'fx_1',
      homeTeam: 'Arsenal',
      awayTeam: 'Chelsea',
      competition: 'ENGLAND: Premier League',
      three65Tactical: {
        gameId: '1',
        homeFormation: '4-3-3',
        awayFormation: null,
        homeLineupStatus: 'CONFIRMED',
        awayLineupStatus: 'PROJECTED',
        refereeName: 'Anthony Taylor',
        homeStarters: ['Saka'],
        awayStarters: [],
      },
      espnSummary: {
        espnEventId: 'e1',
        homeFormation: '4-2-3-1', // lower priority than 365Scores 4-3-3
        awayFormation: '3-4-2-1', // fills missing away formation!
        homeStarters: ['Odegaard'],
        awayStarters: ['Palmer'],
        newsItems: [
          {
            headline: 'Arsenal manager confirms Saka fitness boost before Chelsea derby',
            summary: 'Ready to start.',
            publishedIso: new Date().toISOString(),
            isManagerOrTactics: true,
          },
        ],
        h2hSummary: 'Last 4 meetings averaged 3.2 goals.',
        recentFormSummary: null,
      },
      scorebatPreviewSummary: 'Arsenal host Chelsea with both sides pressing aggressively.',
    });

    assert.equal(bundle.tacticalContext?.homeFormation, '4-3-3');
    assert.equal(bundle.tacticalContext?.awayFormation, '3-4-2-1');
    assert.equal(bundle.referee?.name, 'Anthony Taylor');
    assert.deepEqual(bundle.homeStarters, ['Saka']); // 365Scores wins over ESPN
    assert.deepEqual(bundle.awayStarters, ['Palmer']); // ESPN fills gap

    const researcherBrief = formatBundleContextForAgent(bundle, 'RESEARCHER');
    assert.match(researcherBrief, /365Scores/);
    assert.match(researcherBrief, /ESPN Soccer/);
    assert.match(researcherBrief, /ScoreBat/);
    assert.match(researcherBrief, /4-3-3 vs 3-4-2-1/);
    assert.match(researcherBrief, /Saka fitness boost/);

    const playerBrief = formatBundleContextForAgent(bundle, 'PLAYER_MARKET');
    assert.match(playerBrief, /Formations: 4-3-3 vs 3-4-2-1/);
    assert.match(playerBrief, /Ref: Anthony Taylor/);

    const criticBrief = formatBundleContextForAgent(bundle, 'CRITIC');
    assert.match(criticBrief, /Manager\/Tactics News:/);

    const ctx = buildTacticalContext({
      three65HomeFormation: '4-3-3',
      espnAwayFormation: '3-4-2-1',
      scorebatPreviewSummary: 'Security check — ScoreBat',
    });
    assert.equal(ctx?.scorebatPreviewSummary, null);
  });
});
