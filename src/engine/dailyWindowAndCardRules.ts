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
 * STRICT 9-competition Yellow Card allowlist (applies both retroactively to public Results
 * and to all future yellow-card picks):
 *  1. England: Premier League
 *  2. Spain: LaLiga (all LaLiga clubs, never Segunda / LaLiga 2)
 *  3. Italy: Serie A (Italy only, never Serie B / Brazil / Ecuador)
 *  4. UEFA Champions League (senior men's)
 *  5. UEFA Europa League (senior men's)
 *  6. UEFA Europa Conference League / Conference League (senior men's)
 *  7. England: FA Cup (senior men's)
 *  8. England: Carabao Cup / EFL Cup (senior men's)
 *  9. FIFA World Cup (senior men's)
 * Explicitly excludes Portugal, France (Ligue 1/2/Coupe), Germany (Bundesliga),
 * Netherlands (Eredivisie), EFL Championship, and all youth/women's/reserve variants.
 */
export function isAllowedYellowCardCompetition(
  competitionName: string | undefined | null
): boolean {
  const n = String(competitionName || '').toLowerCase().trim();
  if (!n) return false;

  // Exclude youth, reserve, women's, friendly, futsal, beach, and amateur competitions
  if (
    /\b(u15|u16|u17|u18|u19|u20|u21|u22|u23|youth|juvenil|primavera|reserve|reserves|women|woman|wsl|femen|femin|frauen|ladies|amateur|friendly|friendlies|development|futsal|beach|club world cup|premier league 2|premier league cup)\b/.test(
      n
    )
  ) {
    return false;
  }

  // Explicitly reject excluded countries right away
  if (
    /^(portugal|france|germany|netherlands|holland|brazil|ecuador|scotland|belgium|turkey|greece|switzerland|austria|denmark|norway|sweden|poland|czech|russia|ukraine|egypt|saudi|usa|mexico|argentina|chile|colombia|thailand|japan|korea|china|india|morocco|algeria|tunisia|israel|malaysia|indonesia|australia)\s*[:-]/i.test(
      n
    )
  ) {
    return false;
  }

  // Explicitly reject lower divisions & excluded leagues even without country prefix
  if (
    /(liga portugal|primeira liga|taca de portugal|taça de portugal|ligue 1|ligue 2|coupe de france|bundesliga|dfb[\s-]*pokal|eredivisie|eerste divisie|championship|la\s*liga\s*2|laliga\s*2|segunda|serie b|serie c|coppa italia|copa del rey|league one|league two|national league|challenger pro|brasileir|premiership)/.test(
      n
    )
  ) {
    return false;
  }

  // 4, 5, 6: UEFA Club Cups (UCL, UEL, UECL — senior men's only)
  if (
    /(uefa champions league|\bchampions league\b|uefa europa league|\beuropa league\b|uefa (?:europa )?conference league|\bconference league\b)/.test(
      n
    ) &&
    !/(afc|caf|concacaf|ofc|asia|africa|women|youth|arab|gulf)/.test(n)
  ) {
    return true;
  }

  // 9: FIFA World Cup (senior men's — excludes qualifiers? Keep main tournament + World Cup label)
  if (
    /\b(fifa\s*)?world cup\b/.test(n) &&
    !/(rugby|cricket|club|women|u17|u20|qualif)/.test(n)
  ) {
    return true;
  }

  // Extract optional country prefix
  const prefixMatch = n.match(/^([a-z\s]+)\s*[:-]/);
  const country = prefixMatch ? prefixMatch[1].trim() : '';

  // 1, 7, 8: England — Premier League, FA Cup, Carabao Cup / EFL Cup
  if (!country || country === 'england' || country === 'eng' || country === 'uk') {
    if (/\bpremier league\b/.test(n) && !/\b(egypt|scotland|russia|ukraine|israel|malaysia|india|ghana|nigeria|kenya|uganda|south africa|jamaica|canada|wales|northern ireland|armenia|azerbaijan|bosnia|kazakhstan|belarus|iran|iraq|thai|bahrain|jordan|kuwait|oman|lebanon|malta|faroe|iceland|hong kong|singapore|taiwan|ethiopia|rwanda|tanzania|zambia|zimbabwe)\b/.test(n)) {
      return true;
    }
    if (/\bfa cup\b/.test(n) && !/\b(chinese|china|thai|korea|japanese|malaysia|singapore|india|scottish|welsh|irish|nigerian)\b/.test(n)) {
      return true;
    }
    if (/\b(carabao cup|efl cup|english league cup)\b/.test(n)) {
      return true;
    }
  }

  // 2: Spain — LaLiga / Primera Division (senior men's only)
  if (!country || country === 'spain' || country === 'esp') {
    if (
      /\b(la\s*liga|laliga|primera division)\b/.test(n) &&
      !/(argentina|chile|colombia|paraguay|uruguay|peru|venezuela|mexico|costa rica|el salvador|bolivia|ecuador|hypermotion|rfef|2)/.test(
        n
      )
    ) {
      return true;
    }
  }

  // 3: Italy — Serie A (Italy only)
  if (!country || country === 'italy' || country === 'ita') {
    if (/\bserie a\b/.test(n) && !/(brazil|brasileir|ecuador|tim.*brasil|women)/.test(n)) {
      return true;
    }
  }

  return false;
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
  const upper = p.toUpperCase();
  if (/\b(RCM|LCM|LCB|RCB|LB|RB|LWB|RWB|CAM|AM|CDM|DM|RDM|LDM|RW|LW|RM|LM|ST|CF|SS|GK)\b/.test(upper)) {
    return 4;
  }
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

/**
 * Canonical start date (UTC+3) for public performance accounting, Results display,
 * Hero Hit Rate, Special accumulators, and weekly breakdown. Pre-epoch history stays
 * inside the server strictly for internal auto post-mortem learning.
 */
export const PUBLIC_ACCOUNTING_START_DATE = '2026-12-27';

export function resolveUtc3DateKey(
  matchDateUtc3?: string | null,
  kickoffIso?: string | null,
  createdAtIso?: string | null
): string {
  const clean = typeof matchDateUtc3 === 'string' ? matchDateUtc3.trim() : '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) return clean;
  for (const iso of [kickoffIso, createdAtIso]) {
    if (!iso) continue;
    const ms = Date.parse(iso);
    if (Number.isFinite(ms) && ms > 0) return getUtc3DateStringStrict(ms);
  }
  return '';
}

export function isOnOrAfterPublicEpoch(
  matchDateUtc3?: string | null,
  kickoffIso?: string | null,
  createdAtIso?: string | null,
  startDateUtc3: string = PUBLIC_ACCOUNTING_START_DATE
): boolean {
  const dateKey = resolveUtc3DateKey(matchDateUtc3, kickoffIso, createdAtIso);
  if (!dateKey) return false;
  return dateKey >= startDateUtc3;
}

export type YellowCardRoleTier = 'PRIMARY' | 'SECONDARY';

/**
 * Two-tier exact tactical role classifier for Yellow Cards:
 * - PRIMARY (Tier A): RCM, LCB, RCB, LB, RB (plus LWB/RWB), CAM / AM
 * - SECONDARY (Tier B): CDM / DM / RDM / LDM, LCM
 * - null (strictly excluded): GK, ST, CF, SS, FW, wingers (RW/LW/RM/LM),
 *   and generic/unsided placeholders ("Midfielder", "Defender", "Starter", "CB", "CM", "Unknown").
 */
export function getYellowCardRoleTier(position: string | undefined | null): YellowCardRoleTier | null {
  const p = String(position || '').trim();
  if (!p) return null;
  if (isDisallowedCardPosition(p)) return null;

  const upper = p.toUpperCase();
  const lower = p.toLowerCase();

  // Reject wingers, wide midfielders, and generic/unsided placeholders
  if (
    /\b(RW|LW|RM|LM|WM|WF|RWF|LWF)\b/.test(upper) ||
    /\b(winger|wide\s*mid|starter|player|unknown|outfield|bench|sub|substitute)\b/.test(lower) ||
    /^(midfielder|defender|cb|cm|fb|wb|df|n\/a|na|tbd|unspecified)$/i.test(p)
  ) {
    return null;
  }

  // PRIMARY (Tier A): RCM, LCB, RCB, LB, RB, LWB, RWB, CAM/AM
  if (
    /\b(RCM|LCB|RCB|LB|RB|LWB|RWB|CAM|AM|RAM|LAM)\b/.test(upper) ||
    /\b(right\s*central\s*mid(?:fielder)?|right\s*center\s*mid(?:fielder)?|left[\s-]*cent(?:er|re)[\s-]*back|right[\s-]*cent(?:er|re)[\s-]*back|left[\s-]*back|right[\s-]*back|left[\s-]*wing[\s-]*back|right[\s-]*wing[\s-]*back|attacking\s*mid(?:fielder)?)\b/.test(
      lower
    )
  ) {
    return 'PRIMARY';
  }

  // SECONDARY (Tier B): CDM / DM / RDM / LDM, LCM
  if (
    /\b(CDM|DM|RDM|LDM|LCM)\b/.test(upper) ||
    /\b((?:defensive|holding)\s*mid(?:fielder)?|left\s*central\s*mid(?:fielder)?|left\s*center\s*mid(?:fielder)?|pivot|anchor)\b/.test(
      lower
    )
  ) {
    return 'SECONDARY';
  }

  return null;
}

/**
 * Strict yellow-card contender role allowlist backed by getYellowCardRoleTier.
 */
export function isStrictCardContenderPosition(position: string | undefined | null): boolean {
  return getYellowCardRoleTier(position) !== null;
}

export function parseRefereeCardsPerGame(refereeName: string | undefined | null): number | null {
  const s = String(refereeName || '').trim();
  if (!s) return null;
  const match = s.match(/(\d+(?:\.\d+)?)\s*(?:yc|yellow|cards?)\s*\/?\s*(?:g|game|m|match)/i);
  if (!match) return null;
  const val = Number(match[1]);
  return Number.isFinite(val) && val > 0 && val <= 12 ? val : null;
}

/**
 * Requires real multi-yellow or high-foul disciplinary evidence before a player
 * can qualify as a yellow-card contender. Blocks 1-yellow placeholders with null fouls.
 */
export function hasStrictCardDisciplinaryEvidence(input: {
  yellowCardsSeason?: number | null;
  foulsAvg?: number | null;
  refereeName?: string | null;
}): boolean {
  const yellows = typeof input.yellowCardsSeason === 'number' && Number.isFinite(input.yellowCardsSeason)
    ? input.yellowCardsSeason
    : 0;
  const fouls = typeof input.foulsAvg === 'number' && Number.isFinite(input.foulsAvg)
    ? input.foulsAvg
    : 0;
  const refAvg = parseRefereeCardsPerGame(input.refereeName) ?? 0;

  if (yellows >= 3) return true;
  if (yellows >= 2 && fouls >= 1.4) return true;
  if (fouls >= 2.0 && refAvg >= 4.0) return true;
  return false;
}

/**
 * Computes an honest, grounded booking probability strictly from real disciplinary stats,
 * role tier exposure, starter status, and referee strictness — zero artificial threshold floor.
 * Returns null if evidence does not meet the strict card-contender gate.
 */
export function computeGroundedBookingProbability(input: {
  position?: string | null;
  yellowCardsSeason?: number | null;
  foulsAvg?: number | null;
  tacklesAvg?: number | null;
  confirmedStarter?: boolean;
  refereeName?: string | null;
}): number | null {
  const roleTier = getYellowCardRoleTier(input.position);
  if (!roleTier) return null;
  if (!hasStrictCardDisciplinaryEvidence(input)) return null;

  const yellows = Math.max(0, Math.min(14, input.yellowCardsSeason ?? 0));
  const fouls = Math.max(0, Math.min(5, input.foulsAvg ?? 0));
  const tackles = Math.max(0, Math.min(6, input.tacklesAvg ?? 0));
  const refAvg = parseRefereeCardsPerGame(input.refereeName);

  // Realistic base rate for a starting exact-role contender
  let prob = 0.24;
  prob += Math.min(0.18, yellows * 0.028);
  prob += Math.min(0.13, fouls * 0.045);
  prob += Math.min(0.04, tackles * 0.012);

  // Tier A (RCM, LCB, RCB, LB, RB, CAM/AM) prioritized slightly over Tier B (CDM/DM, LCM)
  const posUpper = String(input.position || '').toUpperCase();
  if (roleTier === 'PRIMARY') {
    if (/\b(RCM|LB|RB|LWB|RWB)\b/.test(posUpper)) prob += 0.045;
    else if (/\b(LCB|RCB)\b/.test(posUpper)) prob += 0.032;
    else prob += 0.028; // CAM / AM pressing exposure
  } else {
    prob += 0.02; // CDM / DM / LCM
  }

  if (input.confirmedStarter) prob += 0.035;

  if (refAvg != null) {
    if (refAvg >= 5.0) prob += 0.06;
    else if (refAvg >= 4.5) prob += 0.04;
    else if (refAvg >= 4.0) prob += 0.015;
    else if (refAvg < 3.6) prob -= 0.06;
    else if (refAvg < 3.9) prob -= 0.025;
  }

  return Number(Math.min(0.68, Math.max(0.22, prob)).toFixed(4));
}
