import type { AttackerSettlementType, CardSettlementType } from '../types/pitch';

const CLUB_ALIAS_GROUPS: string[][] = [
  ['man utd', 'man united', 'manchester united'],
  ['man city', 'manchester city'],
  ['spurs', 'tottenham', 'tottenham hotspur'],
  ['wolves', 'wolverhampton', 'wolverhampton wanderers'],
  ['psg', 'paris sg', 'paris saint germain'],
  ['nottm forest', 'nottingham forest'],
  ['west ham', 'west ham united'],
  ['newcastle', 'newcastle united'],
  ['brighton', 'brighton hove albion'],
  ['inter', 'inter milan', 'internazionale'],
  ['ac milan', 'milan'],
  ['atletico', 'atletico madrid', 'atletico de madrid'],
  ['bayern', 'bayern munich', 'bayern munchen'],
  ['dortmund', 'borussia dortmund'],
  ['leverkusen', 'bayer leverkusen'],
  ['barca', 'barcelona', 'fc barcelona'],
];

export function normalizePlayerToken(name: string): string {
  return String(name || '')
    .toLowerCase()
    .replace(/ø/g, 'o')
    .replace(/ł/g, 'l')
    .replace(/ß/g, 'ss')
    .replace(/đ/g, 'd')
    .replace(/ð/g, 'd')
    .replace(/þ/g, 'th')
    .replace(/æ/g, 'ae')
    .replace(/œ/g, 'oe')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function teamsMatchLoosely(teamA?: string | null, teamB?: string | null): boolean {
  const a = normalizePlayerToken(teamA || '');
  const b = normalizePlayerToken(teamB || '');
  if (!a || !b) return true;
  if (a === b) return true;
  if (a.includes(b) || b.includes(a)) return true;

  for (const group of CLUB_ALIAS_GROUPS) {
    const aHits = group.some((alias) => a === alias || a.includes(alias));
    const bHits = group.some((alias) => b === alias || b.includes(alias));
    if (aHits && bHits) return true;
  }

  const ignore = new Set(['fc', 'cf', 'sc', 'afc', 'ac', 'united', 'city', 'club', 'de', 'la', 'el', 'real']);
  const aTokens = a.split(' ').filter((t) => t.length >= 3 && !ignore.has(t));
  const bTokens = b.split(' ').filter((t) => t.length >= 3 && !ignore.has(t));
  return aTokens.some((tok) => bTokens.includes(tok));
}

export function matchPlayerIdentity(
  candidateName: string,
  candidateTeam: string | null | undefined,
  targetName: string,
  targetTeam: string | null | undefined
): boolean {
  if (!teamsMatchLoosely(candidateTeam, targetTeam)) return false;

  const candNorm = normalizePlayerToken(candidateName);
  const targNorm = normalizePlayerToken(targetName);
  if (!candNorm || !targNorm) return false;
  if (candNorm === targNorm) return true;

  // Substring containment only for sufficiently specific names (e.g., "vinicius junior" / "vinicius")
  if (
    (candNorm.length >= 6 && targNorm.includes(candNorm)) ||
    (targNorm.length >= 6 && candNorm.includes(targNorm))
  ) {
    return true;
  }

  const candParts = candNorm.split(' ').filter(Boolean);
  const targParts = targNorm.split(' ').filter(Boolean);
  const candSurname = candParts[candParts.length - 1] || '';
  const targSurname = targParts[targParts.length - 1] || '';

  if (candSurname.length >= 4 && candSurname === targSurname) {
    const candInitial = candParts.length >= 2 ? candParts[0][0] : '';
    const targInitial = targParts.length >= 2 ? targParts[0][0] : '';
    // Require initial agreement whenever both names include a first name/initial
    if (!candInitial || !targInitial || candInitial === targInitial) {
      return true;
    }
  }

  return false;
}

export function playerMentionedInCorpus(playerName: string, corpus: string): boolean {
  const normName = normalizePlayerToken(playerName);
  const normCorpus = normalizePlayerToken(corpus);
  if (!normName || !normCorpus) return false;
  if (normName.length >= 4 && normCorpus.includes(normName)) return true;

  // Handle "B. Fernandes" or "Bruno Fernandes" appearing as surname with initial nearby
  const parts = normName.split(' ').filter(Boolean);
  const surname = parts[parts.length - 1] || '';
  if (surname.length >= 5) {
    const wordRegex = new RegExp(`\\b${surname}\\b`, 'i');
    return wordRegex.test(normCorpus);
  }
  return false;
}

export function classifyCardEventOutcome(
  events: any[],
  playerName: string,
  playerTeam?: string | null
): CardSettlementType {
  let cardType: CardSettlementType = 'NONE';
  for (const ev of events) {
    if (String(ev?.type || '').toLowerCase() !== 'card') continue;
    const evPlayer = String(ev?.player?.name || '').trim();
    const evTeam = String(ev?.team?.name || '').trim();
    if (!evPlayer || !matchPlayerIdentity(evPlayer, evTeam, playerName, playerTeam)) continue;

    const detail = String(ev?.detail || '').toLowerCase();
    if (detail.includes('second yellow') || (detail.includes('red') && detail.includes('yellow'))) {
      cardType = 'SECOND_YELLOW';
    } else if (detail.includes('red')) {
      cardType = 'RED';
    } else if (detail.includes('yellow') && cardType === 'NONE') {
      cardType = 'YELLOW';
    }
  }
  return cardType;
}

export function classifyAttackerEventOutcome(
  events: any[],
  playerName: string,
  playerTeam?: string | null
): AttackerSettlementType {
  let scored = false;
  let assisted = false;

  for (const ev of events) {
    if (String(ev?.type || '').toLowerCase() !== 'goal') continue;
    const detail = String(ev?.detail || '').toLowerCase();
    if (detail.includes('own goal') || detail.includes('missed penalty')) continue;

    const evTeam = String(ev?.team?.name || '').trim();
    const scorerName = String(ev?.player?.name || '').trim();
    const assistName = String(ev?.assist?.name || '').trim();

    if (scorerName && matchPlayerIdentity(scorerName, evTeam, playerName, playerTeam)) {
      scored = true;
    }
    if (assistName && matchPlayerIdentity(assistName, evTeam, playerName, playerTeam)) {
      assisted = true;
    }
  }

  if (scored && assisted) return 'GOAL_AND_ASSIST';
  if (scored) return 'GOAL';
  if (assisted) return 'ASSIST';
  return 'NONE';
}

export function buildMatchParticipants(
  lineupsResponse: any[],
  events: any[]
): Array<{ name: string; team: string }> {
  const list: Array<{ name: string; team: string }> = [];
  for (const teamBlock of lineupsResponse) {
    const teamName = String(teamBlock?.team?.name || '').trim();
    for (const entry of Array.isArray(teamBlock?.startXI) ? teamBlock.startXI : []) {
      const pName = String(entry?.player?.name || '').trim();
      if (pName) list.push({ name: pName, team: teamName });
    }
  }
  // API-Football subst events put outgoing player in `player` and incoming sub in `assist`
  for (const ev of events) {
    if (String(ev?.type || '').toLowerCase() !== 'subst') continue;
    const teamName = String(ev?.team?.name || '').trim();
    const subIn = String(ev?.assist?.name || '').trim();
    if (subIn) list.push({ name: subIn, team: teamName });
  }
  return list;
}

export function didPlayerAppearInMatch(
  participants: Array<{ name: string; team: string }>,
  playerName: string,
  playerTeam?: string | null
): boolean {
  return participants.some((p) =>
    matchPlayerIdentity(p.name, p.team, playerName, playerTeam)
  );
}

export function isKeyAttackingCandidate(params: {
  position: string;
  goals?: number;
  assists?: number;
  appearances?: number;
}): boolean {
  const pos = String(params.position || '').toLowerCase();
  const goals = Number.isFinite(params.goals) ? Number(params.goals) : 0;
  const assists = Number.isFinite(params.assists) ? Number(params.assists) : 0;
  const ga = goals + assists;

  if (/\b(goalkeeper|keeper|gk)\b/.test(pos)) return false;
  if (/\b(forward|striker|attacker|winger|centre-forward|center-forward|attacking midfielder)\b/.test(pos)) {
    return true;
  }
  // Allow creative midfielders or attacking wing-backs strictly when backed by real G/A output
  if (ga >= 2) return true;
  if (/\bmidfielder\b/.test(pos) && ga >= 1) return true;
  return false;
}
