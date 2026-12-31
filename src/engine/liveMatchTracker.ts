import type { LiveMatchEvent, LiveMatchTelemetry } from '../types/pitch';

export type { LiveMatchEvent, LiveMatchTelemetry };

export function normalizeLiveMatchState(params: {
  fixtureId: string;
  rawStatus?: string;
  rawMinute?: string | number;
  homeGoals?: number | null;
  awayGoals?: number | null;
  rawEvents?: Array<{ type?: string; time?: number | string; fullName?: string; isHome?: boolean; card?: string }>;
  existingEvents?: LiveMatchEvent[];
}): LiveMatchTelemetry {
  const statusUpper = String(params.rawStatus || 'PENDING').toUpperCase();
  let matchStatus: LiveMatchTelemetry['matchStatus'] = 'PENDING';
  if (statusUpper.includes('LIVE') || statusUpper.includes('IN_PLAY') || statusUpper.includes('HT') || statusUpper.includes('1H') || statusUpper.includes('2H')) {
    matchStatus = 'LIVE';
  } else if (statusUpper.includes('FT') || statusUpper.includes('FINISHED') || statusUpper.includes('AET') || statusUpper.includes('PEN')) {
    matchStatus = 'FINISHED';
  } else if (statusUpper.includes('POSTP')) {
    matchStatus = 'POSTPONED';
  } else if (statusUpper.includes('CANC') || statusUpper.includes('ABAND')) {
    matchStatus = 'CANCELLED';
  }

  const matchMinute = String(params.rawMinute || (matchStatus === 'LIVE' ? '45\'' : matchStatus === 'FINISHED' ? 'FT' : '0\''));
  const liveHomeGoals = Math.max(0, Number(params.homeGoals ?? 0));
  const liveAwayGoals = Math.max(0, Number(params.awayGoals ?? 0));

  const existingMap = new Map<string, LiveMatchEvent>();
  for (const ev of params.existingEvents ?? []) {
    if (ev?.id) existingMap.set(ev.id, ev);
  }

  for (const raw of params.rawEvents ?? []) {
    const typeStr = String(raw.type || '').toUpperCase();
    let type: LiveMatchEvent['type'] = 'GOAL';
    if (typeStr.includes('CARD') || String(raw.card || '').toUpperCase().includes('YELLOW')) type = 'YELLOW';
    if (typeStr.includes('RED') || String(raw.card || '').toUpperCase().includes('RED')) type = 'RED';
    if (typeStr.includes('SUB')) type = 'SUB';

    const minute = Number(raw.time ?? 0);
    const playerName = String(raw.fullName || 'Player').trim();
    const team = raw.isHome === false ? 'away' : 'home';
    const id = `${params.fixtureId}_${type}_${minute}_${playerName.toLowerCase().replace(/[^a-z0-9]/g, '_')}`;

    if (!existingMap.has(id)) {
      existingMap.set(id, { id, type, minute, playerName, team });
    }
  }

  const events = Array.from(existingMap.values()).sort((a, b) => a.minute - b.minute);

  return {
    fixtureId: params.fixtureId,
    matchStatus,
    matchMinute,
    liveHomeGoals,
    liveAwayGoals,
    events,
    freshnessIso: new Date().toISOString(),
    staleFeed: false,
  };
}
