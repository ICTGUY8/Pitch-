import type {
  NormalizedHistoricalMatch,
  Stage2ValidationReport,
  WalkForwardMarketBenchmark,
  WalkForwardReadinessVerdict,
} from '../types/pitch';
import { shrinkRateTowardPrior } from './hardeningEngines.ts';
import { computeDeviggedThreeWayProbs, computeDeviggedTwoSidedProb } from './marketLineFeed.ts';
import { normalizeDateKey } from './learningRepository.ts';
import { normalize1x2Probabilities, scorelineMatrix } from './poissonEngine.ts';

type WalkForwardMarketKey = 'HOME_WIN' | 'DRAW' | 'AWAY_WIN' | 'OVER_2_5' | 'BTTS_YES';

interface TeamRollingRecord {
  gfSum: number;
  gaSum: number;
  matches: number;
  lastDateIso: string;
}

interface LeagueAccumulator {
  matches: number;
  homeGoals: number;
  awayGoals: number;
  zeroZero: number;
  oneZero: number;
  zeroOne: number;
  oneOne: number;
}

interface PredictionSample {
  market: WalkForwardMarketKey;
  prob: number;
  won: boolean;
  odds: number | null;
  fairImpliedProb: number | null;
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function computeMarketBenchmark(
  market: WalkForwardMarketKey,
  label: string,
  samples: PredictionSample[]
): WalkForwardMarketBenchmark {
  const n = samples.length;
  if (n < 50) {
    return {
      market,
      label,
      sampleSize: n,
      wins: samples.filter((s) => s.won).length,
      hitRate: 0,
      brierScore: 0,
      logLoss: 0,
      calibrationError: 0,
      oddsSampleSize: 0,
      evQualifiedCount: 0,
      evHitRate: null,
      evRoiPercent: null,
      readinessVerdict: 'INSUFFICIENT_SAMPLE',
      notes: `Only ${n} out-of-sample rows available; minimum 50 required.`,
    };
  }

  let wins = 0;
  let brier = 0;
  let logLoss = 0;

  const bins = Array.from({ length: 10 }, () => ({ n: 0, pSum: 0, ySum: 0 }));

  let oddsSampleSize = 0;
  let evQualifiedCount = 0;
  let evWins = 0;
  let evPnl = 0;

  for (const s of samples) {
    const y = s.won ? 1 : 0;
    if (s.won) wins++;
    const p = clamp(s.prob, 0.01, 0.99);
    brier += (p - y) ** 2;
    logLoss += -(y * Math.log(p) + (1 - y) * Math.log(1 - p));

    const binIdx = Math.min(9, Math.max(0, Math.floor(p * 10)));
    bins[binIdx].n++;
    bins[binIdx].pSum += p;
    bins[binIdx].ySum += y;

    if (s.odds != null && Number.isFinite(s.odds) && s.odds >= 1.05) {
      oddsSampleSize++;
      const ev = p * s.odds - 1;
      const fairRef = s.fairImpliedProb ?? 1 / s.odds;
      if (ev >= 0.01 && p > fairRef) {
        evQualifiedCount++;
        if (s.won) {
          evWins++;
          evPnl += s.odds - 1;
        } else {
          evPnl -= 1;
        }
      }
    }
  }

  let ece = 0;
  for (const b of bins) {
    if (b.n === 0) continue;
    ece += (b.n / n) * Math.abs(b.pSum / b.n - b.ySum / b.n);
  }

  const hitRate = wins / n;
  const brierScore = brier / n;
  const avgLogLoss = logLoss / n;
  const evHitRate = evQualifiedCount > 0 ? Number((evWins / evQualifiedCount).toFixed(4)) : null;
  const evRoiPercent =
    evQualifiedCount > 0 ? Number(((evPnl / evQualifiedCount) * 100).toFixed(2)) : null;

  // Honest baseline Brier of constant empirical frequency
  const naiveBrier = hitRate * (1 - hitRate);

  let readinessVerdict: WalkForwardReadinessVerdict;
  let notes: string;
  if (oddsSampleSize === 0) {
    readinessVerdict = 'NO_ODDS_BENCHMARK';
    notes =
      brierScore < naiveBrier
        ? `Beats naive base-rate Brier (${brierScore.toFixed(4)} < ${naiveBrier.toFixed(4)}); historical odds unavailable for ROI benchmark.`
        : `Lacks historical bookmaker odds for EV verification (Brier ${brierScore.toFixed(4)} vs baseline ${naiveBrier.toFixed(4)}).`;
  } else if (
    brierScore < naiveBrier &&
    ece <= 0.045 &&
    evQualifiedCount >= 25 &&
    (evRoiPercent ?? -100) >= -2.5
  ) {
    readinessVerdict = 'VALIDATED';
    notes = `Out-of-sample Brier ${brierScore.toFixed(4)} < base-rate ${naiveBrier.toFixed(4)}, ECE ${(ece * 100).toFixed(2)}%, EV cohort n=${evQualifiedCount} (${(evRoiPercent ?? 0) >= 0 ? '+' : ''}${evRoiPercent}% ROI).`;
  } else {
    readinessVerdict = 'NEEDS_CALIBRATION';
    notes = `Out-of-sample Brier ${brierScore.toFixed(4)} (base-rate ${naiveBrier.toFixed(4)}), ECE ${(ece * 100).toFixed(2)}%, EV cohort n=${evQualifiedCount} (${evRoiPercent ?? 'n/a'}% ROI). Live No-Bet threshold + odds band gating still applies.`;
  }

  return {
    market,
    label,
    sampleSize: n,
    wins,
    hitRate: Number(hitRate.toFixed(4)),
    brierScore: Number(brierScore.toFixed(4)),
    logLoss: Number(avgLogLoss.toFixed(4)),
    calibrationError: Number(ece.toFixed(4)),
    oddsSampleSize,
    evQualifiedCount,
    evHitRate,
    evRoiPercent,
    readinessVerdict,
    notes,
  };
}

/**
 * Runs a strict chronological walk-forward out-of-sample benchmark across normalized historical matches.
 * Safety invariant: every fixture played on date D ONLY reads team & league accumulators built from dates strictly < D.
 * Never peeks at same-day finished results or future rounds.
 */
export function runChronologicalWalkForwardBenchmark(
  historicalMatches: NormalizedHistoricalMatch[],
  options?: {
    minTeamHistoryMatches?: number;
    modelVersion?: string;
    nowIso?: string;
  }
): Stage2ValidationReport {
  const minHistory = Math.max(2, options?.minTeamHistoryMatches ?? 4);
  const modelVersion = options?.modelVersion || 'v3.5-walkforward';
  const generatedAtIso = options?.nowIso || new Date().toISOString();

  const sorted = [...historicalMatches]
    .map((m) => ({ ...m, _dateKey: normalizeDateKey(m.dateIso || m.date) }))
    .filter((m) => Boolean(m._dateKey) && Number.isFinite(m.homeGoals) && Number.isFinite(m.awayGoals))
    .sort((a, b) => a._dateKey.localeCompare(b._dateKey) || a.id.localeCompare(b.id));

  // Group strictly by calendar date so same-day matches never leak into each other
  const dateGroups = new Map<string, typeof sorted>();
  for (const m of sorted) {
    const arr = dateGroups.get(m._dateKey) ?? [];
    arr.push(m);
    dateGroups.set(m._dateKey, arr);
  }

  const teamStats = new Map<string, TeamRollingRecord>();
  const leagueStats = new Map<string, LeagueAccumulator>();
  let leakageViolationCount = 0;
  let sum1x2MaxDeviationPct = 0;
  let evaluatedOutOfSampleCount = 0;

  const samplesByMarket: Record<WalkForwardMarketKey, PredictionSample[]> = {
    HOME_WIN: [],
    DRAW: [],
    AWAY_WIN: [],
    OVER_2_5: [],
    BTTS_YES: [],
  };

  for (const [dateKey, dayMatches] of dateGroups.entries()) {
    // STEP 1: Predict all fixtures on `dateKey` using ONLY accumulators frozen BEFORE `dateKey`
    for (const m of dayMatches) {
      const hKey = `${m.leagueCode}::${m.homeTeam.trim().toLowerCase()}`;
      const aKey = `${m.leagueCode}::${m.awayTeam.trim().toLowerCase()}`;
      const hRec = teamStats.get(hKey);
      const aRec = teamStats.get(aKey);
      const lRec = leagueStats.get(m.leagueCode);

      if (hRec && hRec.lastDateIso >= dateKey) leakageViolationCount++;
      if (aRec && aRec.lastDateIso >= dateKey) leakageViolationCount++;

      if (!hRec || !aRec || hRec.matches < minHistory || aRec.matches < minHistory) {
        continue;
      }

      const lMatches = lRec?.matches ?? 0;
      const priorHomeG = lMatches >= 15 ? lRec!.homeGoals / lMatches : 1.48;
      const priorAwayG = lMatches >= 15 ? lRec!.awayGoals / lMatches : 1.18;
      const halfLeagueAvg = clamp((priorHomeG + priorAwayG) / 2, 0.85, 2.2);

      const hScored = shrinkRateTowardPrior(hRec.gfSum / hRec.matches, halfLeagueAvg, hRec.matches);
      const hConceded = shrinkRateTowardPrior(hRec.gaSum / hRec.matches, halfLeagueAvg, hRec.matches);
      const aScored = shrinkRateTowardPrior(aRec.gfSum / aRec.matches, halfLeagueAvg, aRec.matches);
      const aConceded = shrinkRateTowardPrior(aRec.gaSum / aRec.matches, halfLeagueAvg, aRec.matches);

      const homeAtt = clamp(hScored / halfLeagueAvg, 0.5, 2.1);
      const homeDef = clamp(hConceded / halfLeagueAvg, 0.5, 2.1);
      const awayAtt = clamp(aScored / halfLeagueAvg, 0.5, 2.1);
      const awayDef = clamp(aConceded / halfLeagueAvg, 0.5, 2.1);

      const lambdaH = clamp(halfLeagueAvg * homeAtt * awayDef * 1.08, 0.25, 3.6);
      const lambdaA = clamp(halfLeagueAvg * awayAtt * homeDef, 0.2, 3.3);

      // Estimate strict pre-date Dixon-Coles rho prior from observed low-score counts
      let leagueRho = -0.075;
      if (lRec && lRec.matches >= 40) {
        const expectedDrawLow = (priorHomeG * priorAwayG * Math.exp(-(priorHomeG + priorAwayG)));
        const obsZeroZero = lRec.zeroZero / lRec.matches;
        if (expectedDrawLow > 0.01) {
          leagueRho = clamp((1 - obsZeroZero / expectedDrawLow) * -0.08, -0.18, 0.08);
        }
      }

      const matrix = scorelineMatrix(lambdaH, lambdaA, leagueRho);
      let rawH = 0;
      let rawD = 0;
      let rawA = 0;
      let rawO25 = 0;
      let rawBtts = 0;
      for (let h = 0; h < matrix.length; h++) {
        for (let a = 0; a < matrix[h].length; a++) {
          const cell = matrix[h][a];
          if (h > a) rawH += cell;
          else if (h === a) rawD += cell;
          else rawA += cell;
          if (h + a >= 3) rawO25 += cell;
          if (h >= 1 && a >= 1) rawBtts += cell;
        }
      }

      const norm1x2 = normalize1x2Probabilities(rawH, rawD, rawA, 0.86);
      const pctSum = Number((norm1x2.homeWinPct + norm1x2.drawPct + norm1x2.awayPct).toFixed(2));
      const dev = Math.abs(pctSum - 100);
      if (dev > sum1x2MaxDeviationPct) sum1x2MaxDeviationPct = Number(dev.toFixed(4));

      // Calibrated O2.5 & BTTS logit scaling matching poissonEngine
      const scaleLogit = (p: number) => {
        const clipped = clamp(p, 0.02, 0.98);
        const l = Math.log(clipped / (1 - clipped)) * 0.78;
        return clamp(1 / (1 + Math.exp(-l)), 0.02, 0.92);
      };
      const probO25 = scaleLogit(rawO25);
      const probBtts = scaleLogit(rawBtts);

      // Prefer preMatch odds strictly over closing odds to prevent lookahead price bias
      const hOdds = m.preMatchHomeOdds ?? m.closingHomeOdds;
      const dOdds = m.preMatchDrawOdds ?? m.closingDrawOdds;
      const aOdds = m.preMatchAwayOdds ?? m.closingAwayOdds;
      const devig1x2 = computeDeviggedThreeWayProbs(hOdds, dOdds, aOdds);
      const devigO25 = computeDeviggedTwoSidedProb(m.oddsOver25, m.oddsUnder25);

      evaluatedOutOfSampleCount++;

      samplesByMarket.HOME_WIN.push({
        market: 'HOME_WIN',
        prob: norm1x2.homeWinProbability,
        won: m.homeGoals > m.awayGoals,
        odds: hOdds,
        fairImpliedProb: devig1x2?.homeFairProb ?? null,
      });
      samplesByMarket.DRAW.push({
        market: 'DRAW',
        prob: norm1x2.drawProbability,
        won: m.homeGoals === m.awayGoals,
        odds: dOdds,
        fairImpliedProb: devig1x2?.drawFairProb ?? null,
      });
      samplesByMarket.AWAY_WIN.push({
        market: 'AWAY_WIN',
        prob: norm1x2.awayWinProbability,
        won: m.homeGoals < m.awayGoals,
        odds: aOdds,
        fairImpliedProb: devig1x2?.awayFairProb ?? null,
      });
      samplesByMarket.OVER_2_5.push({
        market: 'OVER_2_5',
        prob: probO25,
        won: m.homeGoals + m.awayGoals >= 3,
        odds: m.oddsOver25,
        fairImpliedProb: devigO25?.fairProb ?? null,
      });
      samplesByMarket.BTTS_YES.push({
        market: 'BTTS_YES',
        prob: probBtts,
        won: m.homeGoals >= 1 && m.awayGoals >= 1,
        odds: null,
        fairImpliedProb: null,
      });
    }

    // STEP 2: Only AFTER scoring `dateKey`, fold completed matches from `dateKey` into accumulators
    for (const m of dayMatches) {
      const hKey = `${m.leagueCode}::${m.homeTeam.trim().toLowerCase()}`;
      const aKey = `${m.leagueCode}::${m.awayTeam.trim().toLowerCase()}`;

      const prevH = teamStats.get(hKey) ?? { gfSum: 0, gaSum: 0, matches: 0, lastDateIso: '' };
      prevH.gfSum += m.homeGoals;
      prevH.gaSum += m.awayGoals;
      prevH.matches += 1;
      prevH.lastDateIso = dateKey;
      teamStats.set(hKey, prevH);

      const prevA = teamStats.get(aKey) ?? { gfSum: 0, gaSum: 0, matches: 0, lastDateIso: '' };
      prevA.gfSum += m.awayGoals;
      prevA.gaSum += m.homeGoals;
      prevA.matches += 1;
      prevA.lastDateIso = dateKey;
      teamStats.set(aKey, prevA);

      const prevL = leagueStats.get(m.leagueCode) ?? {
        matches: 0,
        homeGoals: 0,
        awayGoals: 0,
        zeroZero: 0,
        oneZero: 0,
        zeroOne: 0,
        oneOne: 0,
      };
      prevL.matches += 1;
      prevL.homeGoals += m.homeGoals;
      prevL.awayGoals += m.awayGoals;
      if (m.homeGoals === 0 && m.awayGoals === 0) prevL.zeroZero += 1;
      else if (m.homeGoals === 1 && m.awayGoals === 0) prevL.oneZero += 1;
      else if (m.homeGoals === 0 && m.awayGoals === 1) prevL.zeroOne += 1;
      else if (m.homeGoals === 1 && m.awayGoals === 1) prevL.oneOne += 1;
      leagueStats.set(m.leagueCode, prevL);
    }
  }

  return {
    generatedAtIso,
    modelVersion,
    totalHistoricalMatches: historicalMatches.length,
    evaluatedOutOfSampleCount,
    leakageViolationCount,
    sum1x2MaxDeviationPct,
    markets: [
      computeMarketBenchmark('HOME_WIN', 'Home Win (1)', samplesByMarket.HOME_WIN),
      computeMarketBenchmark('DRAW', 'Draw (X)', samplesByMarket.DRAW),
      computeMarketBenchmark('AWAY_WIN', 'Away Win (2)', samplesByMarket.AWAY_WIN),
      computeMarketBenchmark('OVER_2_5', 'Over 2.5 Goals', samplesByMarket.OVER_2_5),
      computeMarketBenchmark('BTTS_YES', 'Both Teams to Score (BTTS)', samplesByMarket.BTTS_YES),
    ],
  };
}
