/**
 * Multi-Timeframe 3-Phase RSI Mô Hình (MH) Strategy Engine
 *
 * Rules:
 * 1. RSI Indicator Trio: RSI(14) [Black], EMA(9) of RSI [Blue], WMA(45) of RSI [Red].
 * 2. 3-Phase Mô Hình (MH) Structure:
 *    - Phase A (Expansion / Tõe ra): 3 lines separate & expand outward
 *      * MH BUY: splay downward (EMA9 < WMA45, RSI/EMA9 dipping below WMA45)
 *      * MH SELL: splay upward (EMA9 > WMA45, RSI/EMA9 rising above WMA45)
 *    - Phase B (Plateau / Đi ngang tà tà): holds separation across several bars
 *    - Phase C (Contraction / Thu hẹp dần): 3 lines converge back toward each other
 * 3. Valid MH Filter:
 *    - At least part of the MH must lie OUTSIDE the 40–60 zone (< 40 or > 60 or both).
 * 4. Multi-Timeframe Execution (45m -> 5m):
 *    - LONG (BUY):
 *      a) 45m completes a valid MH BUY (3 phases A -> B -> C, outside 40-60).
 *      b) On 5m, locate the prior MH SELL formed while price was dropping.
 *      c) Entry BUY when a 5m candle CLOSES ABOVE the highest wick (highestHigh) of that 5m MH SELL.
 *    - SHORT (SELL) — exact mirror:
 *      a) 45m completes a valid MH SELL (3 phases A -> B -> C, outside 40-60).
 *      b) On 5m, locate the prior MH BUY formed while price was rising.
 *      c) Entry SELL when a 5m candle CLOSES BELOW the lowest wick (lowestLow) of that 5m MH BUY.
 */

import {
  calculateRSI,
  calculateEMAFromSeries,
  calculateWMAFromSeries,
} from './indicators.js';

/**
 * Align candles with RSI(14), EMA(9 of RSI), WMA(45 of RSI)
 */
export function buildRsiTrioTimeline(candles) {
  const rsiArr = calculateRSI(candles, 14);
  const emaArr = calculateEMAFromSeries(rsiArr, 9);
  const wmaArr = calculateWMAFromSeries(rsiArr, 45);

  const rsiMap = new Map(rsiArr.map((p) => [p.time, p.value]));
  const emaMap = new Map(emaArr.map((p) => [p.time, p.value]));
  const wmaMap = new Map(wmaArr.map((p) => [p.time, p.value]));

  return candles.map((c, idx) => {
    const rsi = rsiMap.get(c.time) ?? null;
    const ema9 = emaMap.get(c.time) ?? null;
    const wma45 = wmaMap.get(c.time) ?? null;
    const ready = rsi !== null && ema9 !== null && wma45 !== null;
    const spread = ready ? Math.max(rsi, ema9, wma45) - Math.min(rsi, ema9, wma45) : 0;
    const maGap = ready ? Math.abs(ema9 - wma45) : 0;
    const emaDiff = ready ? ema9 - wma45 : 0;

    return {
      idx,
      time: c.time,
      open: c.open,
      high: c.high,
      low: c.low,
      close: c.close,
      rsi,
      ema9,
      wma45,
      ready,
      spread,
      maGap,
      emaDiff,
    };
  });
}

/**
 * Detect valid 3-phase MH BUY and MH SELL models on a single timeframe.
 *
 * Each returned MH object:
 * {
 *   id, type ('BUY' | 'SELL'),
 *   startIndex, endIndex, completedIndex,
 *   startTime, endTime, completedTime,
 *   phaseAIndex, phaseBIndex, phaseCIndex,
 *   highestHigh, highestHighTime,
 *   lowestLow, lowestLowTime,
 *   minRsi, maxRsi, maxSpread,
 *   outside40, outside60
 * }
 */
export function detectMHModels(candles, options = {}) {
  const minBars = options.minBars ?? 8;
  const minMaGapPeak = options.minMaGapPeak ?? 5.5;

  const timeline = buildRsiTrioTimeline(candles);
  const models = [];

  // Track exact EMA9/WMA45 crossover regimes:
  // MH BUY starts when EMA9 crosses DOWN below WMA45 (with RSI below both) and ends when EMA9 crosses UP back above WMA45.
  // MH SELL is the exact mirror.
  let segStart = -1;
  let segType = null;
  let hasRealStartCross = false;

  const finalizeSegment = (startIdx, endIdx, type) => {
    // Require a true crossover at the start and end (exact 2 boundaries of 1 MH)
    if (!hasRealStartCross) return;
    const length = endIdx - startIdx + 1;
    if (length < minBars) return;

    // Verify Pha A start trigger: around startIdx (±2 bars), RSI crossed & stayed below both EMA9 & WMA45 (BUY) or above both (SELL)
    const checkFrom = Math.max(0, startIdx - 2);
    const checkTo = Math.min(endIdx, startIdx + 3);
    let rsiAlignedAtStart = false;
    for (let i = checkFrom; i <= checkTo; i++) {
      const pt = timeline[i];
      if (!pt.ready) continue;
      if (type === 'BUY' && pt.rsi < pt.ema9 && pt.rsi < pt.wma45) {
        rsiAlignedAtStart = true;
        break;
      }
      if (type === 'SELL' && pt.rsi > pt.ema9 && pt.rsi > pt.wma45) {
        rsiAlignedAtStart = true;
        break;
      }
    }
    if (!rsiAlignedAtStart) return;

    let maxMaGap = 0;
    let peakMaGapIdx = startIdx;
    let maxSpread = 0;
    let minRsi = Infinity;
    let maxRsi = -Infinity;
    let outside40 = false;
    let outside60 = false;

    let highestHigh = -Infinity;
    let highestHighTime = timeline[startIdx].time;
    let lowestLow = Infinity;
    let lowestLowTime = timeline[startIdx].time;

    for (let i = startIdx; i <= endIdx; i++) {
      const pt = timeline[i];
      // Measure gap strictly inside the regime before the closing crossover bar
      if (i < endIdx && pt.maGap > maxMaGap) {
        maxMaGap = pt.maGap;
        peakMaGapIdx = i;
      }
      if (pt.spread > maxSpread) {
        maxSpread = pt.spread;
      }
      if (pt.rsi < minRsi) minRsi = pt.rsi;
      if (pt.rsi > maxRsi) maxRsi = pt.rsi;

      if (pt.rsi < 40 || pt.ema9 < 40) outside40 = true;
      if (pt.rsi > 60 || pt.ema9 > 60) outside60 = true;

      if (pt.high > highestHigh) {
        highestHigh = pt.high;
        highestHighTime = pt.time;
      }
      if (pt.low < lowestLow) {
        lowestLow = pt.low;
        lowestLowTime = pt.time;
      }
    }

    // Must have meaningful expansion between EMA9 & WMA45
    if (maxMaGap < minMaGapPeak) return;

    // Must have at least part of the MH outside the 40-60 zone
    if (!outside40 && !outside60) return;

    // Partition into 3 clear phases between startIdx and endIdx:
    // - Pha A (Mở rộng): startIdx -> phaseAEndIdx (first bar reaching >= 65% of maxMaGap)
    // - Pha B (Đi ngang tà tà): phaseAEndIdx -> phaseBEndIdx (last bar holding >= 65% of maxMaGap)
    // - Pha C (Thu hẹp 3 đường TB lại): phaseBEndIdx -> endIdx (converges & crosses back at endIdx)
    const wideThreshold = maxMaGap * 0.65;
    let phaseAEndIdx = peakMaGapIdx;
    for (let i = startIdx + 1; i < endIdx; i++) {
      if (timeline[i].maGap >= wideThreshold) {
        phaseAEndIdx = i;
        break;
      }
    }

    let phaseBEndIdx = peakMaGapIdx;
    for (let i = endIdx - 1; i >= phaseAEndIdx; i--) {
      if (timeline[i].maGap >= wideThreshold) {
        phaseBEndIdx = i;
        break;
      }
    }

    // Require distinct Pha A, Pha B (at least 2 bars holding expansion), and Pha C (contraction to cross)
    if (phaseAEndIdx <= startIdx) return;
    if (phaseBEndIdx - phaseAEndIdx < 1) return;
    if (endIdx <= phaseBEndIdx) return;

    models.push({
      id: `${type}_${timeline[startIdx].time}`,
      type,
      startIndex: startIdx,
      endIndex: endIdx,
      completedIndex: endIdx,
      startTime: timeline[startIdx].time,
      endTime: timeline[endIdx].time,
      completedTime: timeline[endIdx].time,
      completedRsi: timeline[endIdx].wma45,
      completedEma9: timeline[endIdx].ema9,
      phaseAEndIndex: phaseAEndIdx,
      phaseBEndIndex: phaseBEndIdx,
      phaseAEndTime: timeline[phaseAEndIdx].time,
      phaseBEndTime: timeline[phaseBEndIdx].time,
      highestHigh,
      highestHighTime,
      lowestLow,
      lowestLowTime,
      minRsi,
      maxRsi,
      maxSpread,
      maxMaGap,
      outside40,
      outside60,
      progressPct: 100,
    });
  };

  for (let i = 0; i < timeline.length; i++) {
    const pt = timeline[i];
    if (!pt.ready) continue;

    const dir = pt.ema9 < pt.wma45 ? 'BUY' : pt.ema9 > pt.wma45 ? 'SELL' : null;
    if (dir === null) continue;

    if (segType === null) {
      segType = dir;
      segStart = i;
      hasRealStartCross = false;
    } else if (dir !== segType) {
      // Exact crossover bar i ends the previous MH and starts the next MH
      finalizeSegment(segStart, i, segType);
      segType = dir;
      segStart = i;
      hasRealStartCross = true;
    }
  }

  return models;
}

/**
 * Simulate SL & Exit (TP 2R or SL hit) on subsequent 5m candles for a triggered entry.
 */
function resolveTradeLifecycle(candles5m, entryIndex, side, entryPrice, targetMh5, rrRatio = 2.0) {
  // Determine structural SL from the swing extreme between the 5m opposite MH start and the entry bar
  const searchStart = Math.max(0, targetMh5.startIndex);
  let slPrice;

  if (side === 'BUY') {
    let swingLow = Infinity;
    for (let k = searchStart; k <= entryIndex; k++) {
      if (candles5m[k].low < swingLow) swingLow = candles5m[k].low;
    }
    slPrice = swingLow < entryPrice ? swingLow : entryPrice * 0.996;
  } else {
    let swingHigh = -Infinity;
    for (let k = searchStart; k <= entryIndex; k++) {
      if (candles5m[k].high > swingHigh) swingHigh = candles5m[k].high;
    }
    slPrice = swingHigh > entryPrice ? swingHigh : entryPrice * 1.004;
  }

  const risk = Math.abs(entryPrice - slPrice);
  const tpPrice = side === 'BUY' ? entryPrice + risk * rrRatio : entryPrice - risk * rrRatio;

  let exitIndex = null;
  let exitTime = null;
  let exitPrice = null;
  let exitReason = 'OPEN';
  let pnlR = 0;

  for (let k = entryIndex + 1; k < candles5m.length; k++) {
    const bar = candles5m[k];
    if (side === 'BUY') {
      // Conservative order: check SL first if both hit in same candle
      if (bar.low <= slPrice) {
        exitIndex = k;
        exitTime = bar.time;
        exitPrice = slPrice;
        exitReason = 'SL';
        pnlR = -1;
        break;
      }
      if (bar.high >= tpPrice) {
        exitIndex = k;
        exitTime = bar.time;
        exitPrice = tpPrice;
        exitReason = 'TP';
        pnlR = rrRatio;
        break;
      }
    } else {
      if (bar.high >= slPrice) {
        exitIndex = k;
        exitTime = bar.time;
        exitPrice = slPrice;
        exitReason = 'SL';
        pnlR = -1;
        break;
      }
      if (bar.low <= tpPrice) {
        exitIndex = k;
        exitTime = bar.time;
        exitPrice = tpPrice;
        exitReason = 'TP';
        pnlR = rrRatio;
        break;
      }
    }
  }

  if (exitReason === 'OPEN' && risk > 0) {
    const lastClose = candles5m[candles5m.length - 1].close;
    pnlR = side === 'BUY' ? (lastClose - entryPrice) / risk : (entryPrice - lastClose) / risk;
  }

  return {
    slPrice,
    tpPrice,
    exitIndex,
    exitTime,
    exitPrice,
    exitReason,
    pnlR,
  };
}

/**
 * Multi-Timeframe Strategy Analyzer (45m MH -> 5m Opposite MH Wick Breakout on Candle Close)
 */
export function analyzeMultiTimeframeSignals(candles45m, candles5m) {
  const mh45List = detectMHModels(candles45m, { minBars: 8, minMaGapPeak: 5.5, contractionRatio: 0.55 });
  const mh5List = detectMHModels(candles5m, { minBars: 6, minMaGapPeak: 4.5, contractionRatio: 0.55 });

  const signals = [];
  const used45Ids = new Set();

  // Maximum validity window for a 45m MH after completion (~18 bars of 45m = 13.5 hours)
  const MAX_VALID_SEC = 18 * 2700;

  for (let i = 1; i < candles5m.length; i++) {
    const candle = candles5m[i];
    const prevCandle = candles5m[i - 1];

    // Find the most recently completed 45m MH at or before this 5m candle
    let active45 = null;
    for (let j = mh45List.length - 1; j >= 0; j--) {
      const m45 = mh45List[j];
      // A 45m candle stamped at m45.completedTime closes at m45.completedTime + 2700
      const confirmTime = m45.completedTime + 2700;
      if (confirmTime <= candle.time) {
        if (candle.time - confirmTime <= MAX_VALID_SEC) {
          active45 = m45;
        }
        break;
      }
    }

    if (!active45 || used45Ids.has(active45.id)) continue;

    if (active45.type === 'BUY') {
      // Looking for a prior 5m MH SELL formed during the 45m downtrend
      const candidate5mSells = mh5List.filter(
        (m5) =>
          m5.type === 'SELL' &&
          m5.startTime >= active45.startTime - 2700 &&
          m5.completedTime < candle.time
      );
      if (candidate5mSells.length === 0) continue;

      const targetMh5 = candidate5mSells[candidate5mSells.length - 1];
      const breakoutLevel = targetMh5.highestHigh;

      // STRICT RULE: 5m candle CLOSES above the highest wick of the prior 5m MH SELL
      if (candle.close > breakoutLevel && prevCandle.close <= breakoutLevel) {
        const trade = resolveTradeLifecycle(candles5m, i, 'BUY', candle.close, targetMh5, 2.0);
        signals.push({
          id: `BUY_${candle.time}`,
          side: 'BUY',
          entryIndex: i,
          entryTime: candle.time,
          entryPrice: candle.close,
          breakoutLevel,
          breakoutFromTime: targetMh5.highestHighTime,
          mh45: active45,
          mh5: targetMh5,
          ...trade,
        });
        used45Ids.add(active45.id);
      }
    } else if (active45.type === 'SELL') {
      // Exact mirror for SELL: prior 5m MH BUY formed during the 45m uptrend
      const candidate5mBuys = mh5List.filter(
        (m5) =>
          m5.type === 'BUY' &&
          m5.startTime >= active45.startTime - 2700 &&
          m5.completedTime < candle.time
      );
      if (candidate5mBuys.length === 0) continue;

      const targetMh5 = candidate5mBuys[candidate5mBuys.length - 1];
      const breakoutLevel = targetMh5.lowestLow;

      // STRICT RULE: 5m candle CLOSES below the lowest wick of the prior 5m MH BUY
      if (candle.close < breakoutLevel && prevCandle.close >= breakoutLevel) {
        const trade = resolveTradeLifecycle(candles5m, i, 'SELL', candle.close, targetMh5, 2.0);
        signals.push({
          id: `SELL_${candle.time}`,
          side: 'SELL',
          entryIndex: i,
          entryTime: candle.time,
          entryPrice: candle.close,
          breakoutLevel,
          breakoutFromTime: targetMh5.lowestLowTime,
          mh45: active45,
          mh5: targetMh5,
          ...trade,
        });
        used45Ids.add(active45.id);
      }
    }
  }

  // Also detect any currently armed setup (45m MH completed, waiting for 5m close breakout)
  let pendingSetup = null;
  const last45 = mh45List.at(-1);
  const last5 = candles5m.at(-1);
  if (last45 && last5 && !used45Ids.has(last45.id)) {
    const confirmTime = last45.completedTime + 2700;
    if (last5.time >= confirmTime && last5.time - confirmTime <= MAX_VALID_SEC) {
      const oppType = last45.type === 'BUY' ? 'SELL' : 'BUY';
      const opp5List = mh5List.filter(
        (m5) => m5.type === oppType && m5.startTime >= last45.startTime - 2700
      );
      const latestOpp5 = opp5List.at(-1);
      if (latestOpp5) {
        pendingSetup = {
          side: last45.type,
          breakoutLevel: last45.type === 'BUY' ? latestOpp5.highestHigh : latestOpp5.lowestLow,
          breakoutFromTime: last45.type === 'BUY' ? latestOpp5.highestHighTime : latestOpp5.lowestLowTime,
          mh45: last45,
          mh5: latestOpp5,
        };
      }
    }
  }

  return {
    mh45List,
    mh5List,
    signals,
    pendingSetup,
  };
}
