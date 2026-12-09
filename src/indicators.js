/**
 * Technical indicators calculation module
 * Pure functions operating on OHLCV candle arrays:
 * [{ time, open, high, low, close, volume }, ...]
 */

export function calculateSMA(candles, period) {
  const result = [];
  if (!candles || candles.length < period) return result;

  let sum = 0;
  for (let i = 0; i < candles.length; i++) {
    sum += candles[i].close;
    if (i >= period) {
      sum -= candles[i - period].close;
    }
    if (i >= period - 1) {
      result.push({
        time: candles[i].time,
        value: sum / period,
      });
    }
  }
  return result;
}

export function calculateEMA(candles, period) {
  const result = [];
  if (!candles || candles.length < period) return result;

  const k = 2 / (period + 1);
  let sum = 0;
  for (let i = 0; i < period; i++) {
    sum += candles[i].close;
  }
  let ema = sum / period;
  result.push({ time: candles[period - 1].time, value: ema });

  for (let i = period; i < candles.length; i++) {
    ema = candles[i].close * k + ema * (1 - k);
    result.push({
      time: candles[i].time,
      value: ema,
    });
  }
  return result;
}

export function calculateBollingerBands(candles, period = 20, multiplier = 2) {
  const upper = [];
  const middle = [];
  const lower = [];
  if (!candles || candles.length < period) {
    return { upper, middle, lower };
  }

  for (let i = period - 1; i < candles.length; i++) {
    let sum = 0;
    for (let j = i - period + 1; j <= i; j++) {
      sum += candles[j].close;
    }
    const mean = sum / period;

    let sqDiffSum = 0;
    for (let j = i - period + 1; j <= i; j++) {
      const diff = candles[j].close - mean;
      sqDiffSum += diff * diff;
    }
    const stdDev = Math.sqrt(sqDiffSum / period);

    const time = candles[i].time;
    middle.push({ time, value: mean });
    upper.push({ time, value: mean + multiplier * stdDev });
    lower.push({ time, value: mean - multiplier * stdDev });
  }

  return { upper, middle, lower };
}

export function calculateRSI(candles, period = 14) {
  const result = [];
  if (!candles || candles.length <= period) return result;

  let gainSum = 0;
  let lossSum = 0;

  for (let i = 1; i <= period; i++) {
    const change = candles[i].close - candles[i - 1].close;
    if (change >= 0) gainSum += change;
    else lossSum += Math.abs(change);
  }

  let avgGain = gainSum / period;
  let avgLoss = lossSum / period;

  const firstRsi = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  result.push({ time: candles[period].time, value: firstRsi });

  for (let i = period + 1; i < candles.length; i++) {
    const change = candles[i].close - candles[i - 1].close;
    const gain = change > 0 ? change : 0;
    const loss = change < 0 ? Math.abs(change) : 0;

    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;

    const rsi = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
    result.push({ time: candles[i].time, value: rsi });
  }

  return result;
}

/**
 * Exponential Moving Average (EMA) on a generic [{ time, value }] series (e.g. RSI)
 */
export function calculateEMAFromSeries(points, period) {
  const result = [];
  if (!points || points.length < period) return result;

  const k = 2 / (period + 1);
  let sum = 0;
  for (let i = 0; i < period; i++) {
    sum += points[i].value;
  }
  let ema = sum / period;
  result.push({ time: points[period - 1].time, value: ema });

  for (let i = period; i < points.length; i++) {
    ema = points[i].value * k + ema * (1 - k);
    result.push({
      time: points[i].time,
      value: ema,
    });
  }
  return result;
}

/**
 * Weighted Moving Average (WMA) on a generic [{ time, value }] series (e.g. RSI)
 * Matches TradingView ta.wma(src, length)
 */
export function calculateWMAFromSeries(points, period) {
  const result = [];
  if (!points || points.length < period) return result;

  const weightSum = (period * (period + 1)) / 2;

  for (let i = period - 1; i < points.length; i++) {
    let weightedTotal = 0;
    for (let j = 0; j < period; j++) {
      weightedTotal += points[i - j].value * (period - j);
    }
    result.push({
      time: points[i].time,
      value: weightedTotal / weightSum,
    });
  }
  return result;
}
