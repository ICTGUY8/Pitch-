const UTC3_OFFSET_MS = 3 * 3_600_000;

export function getUtc3DateStringStrict(epochMs: number): string {
  const shifted = new Date(epochMs + UTC3_OFFSET_MS);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getUtc3Hour(epochMs: number): number {
  const shifted = new Date(epochMs + UTC3_OFFSET_MS);
  return shifted.getUTCHours();
}

/**
 * Enforces strictly TODAY (in UTC+3) AND skips the 00:00–13:59 UTC+3 window.
 * Only fixtures kicking off 14:00–23:59 UTC+3 on todayUtc3 are eligible.
 */
export function isAllowedKickoffTimeUtc3(
  kickoffIso: string | undefined | null,
  todayUtc3: string
): boolean {
  if (!kickoffIso || !todayUtc3) return false;
  const epochMs = Date.parse(kickoffIso);
  if (!Number.isFinite(epochMs) || epochMs <= 0) return false;
  const matchDate = getUtc3DateStringStrict(epochMs);
  if (matchDate !== todayUtc3) return false;
  const hour = getUtc3Hour(epochMs);
  return hour >= 14 && hour <= 23;
}

/**
 * Resolves the authoritative UTC+3 matchday date string from server metadata
 * or falls back cleanly to getUtc3DateStringStrict(nowMs).
 */
export function resolveActiveSlateDateUtc3(
  slateDateUtc3: string | undefined | null,
  nowMs = Date.now()
): string {
  if (slateDateUtc3 && /^\d{4}-\d{2}-\d{2}$/.test(slateDateUtc3.trim())) {
    return slateDateUtc3.trim();
  }
  return getUtc3DateStringStrict(nowMs);
}

/**
 * Strict Cards-tab major league allowlist:
 * - Top 5 domestic leagues (excluding regional namesakes)
 * - UEFA club cups (Champions League, Europa League, Conference League — senior men's)
 * - EFL Championship, Eredivisie, Liga Portugal / Primeira Liga
 */
export function isMajorCardLeague(competitionName: string | undefined | null): boolean {
  const n = String(competitionName || '').toLowerCase().trim();
  if (!n) return false;

  // Exclude youth, reserve, women's, friendly, and amateur variants
  if (
    /\b(u17|u18|u19|u20|u21|u22|u23|youth|juvenil|primavera|reserve|reserves|women|femen|femin|frauen|ladies|amateur|friendly|friendlies|development|premier league 2|premier league cup)\b/.test(
      n
    )
  ) {
    return false;
  }

  // UEFA Club Cups (UCL, UEL, UECL)
  if (
    /(uefa champions league|\bchampions league\b|uefa europa league|\beuropa league\b|uefa (?:europa )?conference league|\bconference league\b)/.test(
      n
    ) &&
    !/(afc|caf|concacaf|ofc|asia|africa|women|youth)/.test(n)
  ) {
    return true;
  }

  // Reject lower divisions or regional namesakes before any league allowlist check
  const isLowerOrRegional =
    /(2\. bundesliga|bundesliga 2|austria.*bundesliga|bundesliga.*austria|serie a brazil|brasileir|serie a.*ecuador|serie b|la liga 2|laliga 2|segunda|ligue 2|ligue 1\s+(?:algeria|tunisia|senegal|ivory|cameroon|congo|guinea|mali|morocco)|liga portugal\s*(?:2|ii|b|sabseg|meu super)|primeira liga\s*2|eredivisie\s*(?:2|vrouwen)|eerste divisie|challenger pro league|national league|league one|league two)/.test(
      n
    );
  if (isLowerOrRegional) return false;

  // Named secondary European leagues: Championship, Eredivisie, Liga Portugal / Primeira Liga
  if (
    /\b(eredivisie|primeira liga|liga portugal|efl championship)\b/.test(n) ||
    (/\bchampionship\b/.test(n) &&
      /(england|english|efl)/.test(n) &&
      !/(scotland|scottish|south africa|india|usl|women|u21|rugby)/.test(n))
  ) {
    return true;
  }
  if (
    /^championship$/i.test(n) ||
    /^(?:netherlands:\s*)?eredivisie$/i.test(n) ||
    /^(?:portugal:\s*)?(?:primeira liga|liga portugal)$/i.test(n)
  ) {
    return true;
  }

  const isNonEnglishPremierLeague =
    /premier league/.test(n) &&
    /(?:^|[\s:])(egypt|russia|ukraine|kazakhstan|azerbaijan|bosnia|armenia|kenya|uganda|ethiopia|nigeria|ghana|rwanda|tanzania|india|singapore|bahrain|jordan|kuwait|oman|lebanon|israel|malta|faroe|wales|northern ireland|scotland|south africa|burkina faso|bangladesh|zambia|zimbabwe|malawi|botswana|namibia|mozambique|algeria|tunisia|morocco|antigua|jamaica|libya|sudan|iraq|syria|yemen|pakistan|nepal|maldives|cambodia|myanmar|thailand|taiwan|canada|barbad|belize|bermuda|dominic|fiji|haiti|trinidad|iran|belarus|iceland|hong kong)\b/.test(
      n
    );
  if (isNonEnglishPremierLeague) return false;

  // Reject non-Top-5 country prefixes like "THAILAND:", "TURKEY:", "INDONESIA:", "BRAZIL:", etc.
  const prefixMatch = n.match(/^([a-z\s]+):/);
  if (prefixMatch) {
    const country = prefixMatch[1].trim();
    const allowedPrefixes = new Set([
      'england',
      'spain',
      'germany',
      'italy',
      'france',
      'netherlands',
      'portugal',
      'europe',
      'uefa',
    ]);
    if (!allowedPrefixes.has(country)) return false;
  }

  return /\b(premier league|la liga|laliga|primera division|bundesliga|serie a|ligue 1)\b/.test(n) &&
    !(/(primera division)/.test(n) && !/(spain|spanish|laliga|la liga)/.test(n));
}

/**
 * Excludes goalkeepers AND strikers / center-forwards (CF, ST, SS, Striker, Center Forward, Forward)
 * from the yellow card market. Midfielders, wingbacks, and defenders are allowed.
 */
export function isDisallowedCardPosition(position: string | undefined | null): boolean {
  const p = String(position || '').trim();
  if (!p) return false;
  const upper = p.toUpperCase();
  const lower = p.toLowerCase();

  // Exact short codes
  if (/^(GK|G|ST|CF|SS|FW|F|LS|RS|LF|RF)$/i.test(upper)) return true;

  // Tokenized short codes like "ST/CF", "CF (Attacker)", "Forward (ST)"
  if (/\b(GK|ST|CF|SS|FW)\b/.test(upper)) return true;

  // Full position descriptions
  if (
    /\b(goalkeeper|keeper|striker|cent(?:er|re)[\s-]*forward|target[\s-]*man|second[\s-]*striker|forward|attacker)\b/.test(
      lower
    )
  ) {
    return true;
  }

  return false;
}

/**
 * Stricter pending-card role check: rejects both disallowed roles (GK/ST/CF/SS/FW)
 * AND unverified generic placeholders ("Starter", "Player", "Unknown", blank) so a
 * striker with a missing position tag can never slip into the yellow-card market.
 */
export function isEligiblePendingCardPosition(position: string | undefined | null): boolean {
  const p = String(position || '').trim();
  if (!p) return false;
  if (isDisallowedCardPosition(p)) return false;
  if (/^(starter|player|unknown|n\/a|na|tbd|unspecified|outfield|bench|sub|substitute)$/i.test(p)) {
    return false;
  }
  return true;
}

export function getPlayerPositionSpecificityRank(position: string | undefined | null): number {
  const p = String(position || '').trim();
  if (!p || /^(unknown|n\/a|na|tbd|unspecified)$/i.test(p)) return 0;
  if (/^(starter|player|outfield|bench|sub|substitute)$/i.test(p)) return 1;
  if (/^(goalkeeper|defender|midfielder|forward|attacker)$/i.test(p)) return 2;
  return 3;
}

export function mergePlayerPosition(
  existingPos: string | undefined | null,
  incomingPos: string | undefined | null
): string {
  const cur = String(existingPos || '').trim();
  const inc = String(incomingPos || '').trim();
  if (!inc) return cur || 'Starter';
  if (!cur) return inc;
  return getPlayerPositionSpecificityRank(inc) > getPlayerPositionSpecificityRank(cur) ? inc : cur;
}

/**
 * Detects generic/canned boilerplate card explanations that do not convey real player-specific evidence.
 */
export function isGenericCardExplanation(text: string | undefined | null): boolean {
  const s = String(text || '').toLowerCase().trim();
  if (!s) return true;
  if (s.length < 24) return true;
  return (
    s.includes('high defensive duel workload') ||
    s.includes('tactical recovery foul risk over 75+') ||
    s.includes('increases tactical recovery foul risk') ||
    s.includes('high-tempo league duel') ||
    s.includes('competitive match tempo with midfield and wide overload')
  );
}

export interface GroundedCardExplanationInput {
  playerName: string;
  playerTeam: string;
  opponent: string;
  competition: string;
  position: string;
  lineupStatus: 'CONFIRMED' | 'PROJECTED';
  dataBasis: string;
  yellowCardsSeason?: number | null;
  foulsAvg?: number | null;
  refereeName?: string | null;
}

/**
 * Builds a concise, factual yellow-card explanation strictly from REAL fetched telemetry.
 * Returns null when there are zero real player disciplinary stats AND no confirmed referee,
 * so the pipeline skips the pick instead of fabricating generic boilerplate text.
 */
export function buildGroundedCardExplanation(
  input: GroundedCardExplanationInput
): string | null {
  const hasYellows = typeof input.yellowCardsSeason === 'number' && input.yellowCardsSeason > 0;
  const hasFouls = typeof input.foulsAvg === 'number' && input.foulsAvg > 0;
  const hasRef = Boolean(input.refereeName && input.refereeName.trim().length >= 4);

  // Require at least one concrete disciplinary stat (yellows or fouls/game) to justify a fallback explanation
  if (!hasYellows && !hasFouls) {
    return null;
  }

  const statParts: string[] = [];
  if (hasYellows) {
    statParts.push(
      `${input.yellowCardsSeason} yellow ${input.yellowCardsSeason === 1 ? 'card' : 'cards'} this season`
    );
  }
  if (hasFouls) {
    statParts.push(`${input.foulsAvg!.toFixed(2)} fouls per game`);
  }

  const starterLabel =
    input.lineupStatus === 'CONFIRMED' ? 'confirmed starter' : 'projected starter';
  const refClause = hasRef
    ? ` with official ${input.refereeName!.trim()} appointed`
    : '';

  return `${input.playerName} (${input.position}, ${starterLabel}) enters ${input.playerTeam} vs ${input.opponent} carrying ${statParts.join(' and ')}${refClause}.`;
}
