/**
 * Market Data Service
 * Fetches live OHLCV candles and 24h ticker stats from Binance public REST/WS API.
 * Automatically falls back to realistic simulated live data if offline/blocked.
 */

export const SYMBOLS = [
  { symbol: 'BTCUSDT', name: 'Bitcoin / TetherUS', category: 'Crypto', basePrice: 96500, decimals: 2 },
  { symbol: 'ETHUSDT', name: 'Ethereum / TetherUS', category: 'Crypto', basePrice: 3650, decimals: 2 },
  { symbol: 'SOLUSDT', name: 'Solana / TetherUS', category: 'Crypto', basePrice: 228, decimals: 2 },
  { symbol: 'BNBUSDT', name: 'BNB / TetherUS', category: 'Crypto', basePrice: 685, decimals: 2 },
  { symbol: 'PAXGUSDT', name: 'PAX Gold / TetherUS', category: 'Gold', basePrice: 2680, decimals: 2 },
  { symbol: 'XRPUSDT', name: 'XRP / TetherUS', category: 'Crypto', basePrice: 2.35, decimals: 4 },
  { symbol: 'ADAUSDT', name: 'Cardano / TetherUS', category: 'Crypto', basePrice: 1.08, decimals: 4 },
  { symbol: 'DOGEUSDT', name: 'Dogecoin / TetherUS', category: 'Crypto', basePrice: 0.41, decimals: 5 },
  { symbol: 'AVAXUSDT', name: 'Avalanche / TetherUS', category: 'Crypto', basePrice: 48.5, decimals: 2 },
  { symbol: 'LINKUSDT', name: 'Chainlink / TetherUS', category: 'Crypto', basePrice: 24.2, decimals: 3 },
];

export const TIMEFRAME_SECONDS = {
  '1m': 60,
  '5m': 300,
  '15m': 900,
  '45m': 2700,
  '1h': 3600,
  '4h': 14400,
  '1d': 86400,
  '1w': 604800,
};

const BINANCE_REST = 'https://api.binance.com/api/v3';
const BINANCE_WS = 'wss://stream.binance.com:9443';

export function getSymbolMeta(symbol) {
  return (
    SYMBOLS.find((s) => s.symbol === symbol) || {
      symbol,
      name: symbol,
      category: 'Market',
      basePrice: 100,
      decimals: 2,
    }
  );
}

/**
 * Generate realistic fallback historical OHLCV candles
 */
export function generateSimulatedCandles(symbol, interval, count = 300) {
  const meta = getSymbolMeta(symbol);
  const step = TIMEFRAME_SECONDS[interval] || 900;
  const nowSec = Math.floor(Date.now() / 1000);
  const endAligned = nowSec - (nowSec % step);

  let price = meta.basePrice * (0.94 + Math.random() * 0.12);
  const volatility = 0.0045 * Math.sqrt(step / 900);
  const candles = [];

  for (let i = count - 1; i >= 0; i--) {
    const time = endAligned - i * step;
    const drift = (Math.random() - 0.495) * volatility;
    const open = price;
    const close = Math.max(open * (1 + drift), 0.0001);
    const wickUp = Math.random() * volatility * 0.85;
    const wickDown = Math.random() * volatility * 0.85;
    const high = Math.max(open, close) * (1 + wickUp);
    const low = Math.min(open, close) * (1 - wickDown);
    const volume = (50 + Math.random() * 450) * (meta.basePrice > 1000 ? 1 : 500);

    candles.push({ time, open, high, low, close, volume });
    price = close;
  }

  return candles;
}

/**
 * Aggregate lower-timeframe candles (e.g. 15m) into a custom timeframe (e.g. 45m)
 */
export function aggregateCandles(candles, targetSeconds) {
  const buckets = new Map();
  for (const c of candles) {
    const bucketTime = Math.floor(c.time / targetSeconds) * targetSeconds;
    const existing = buckets.get(bucketTime);
    if (!existing) {
      buckets.set(bucketTime, {
        time: bucketTime,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
        volume: c.volume,
      });
    } else {
      existing.high = Math.max(existing.high, c.high);
      existing.low = Math.min(existing.low, c.low);
      existing.close = c.close;
      existing.volume += c.volume;
    }
  }
  return Array.from(buckets.values()).sort((a, b) => a.time - b.time);
}

/**
 * Fetch paginated historical klines from Binance REST API (up to 5000+ candles)
 * Supports custom '45m' by fetching 15m candles and aggregating 3x15m buckets.
 * Automatically falls back to realistic simulated data if offline/blocked.
 */
export async function fetchHistoricalCandles(symbol, interval = '5m', limit = 5000) {
  const is45m = interval === '45m';
  const fetchInterval = is45m ? '15m' : interval;
  const targetRawCount = is45m ? limit * 3 : limit;
  const batchSize = 1000;
  const maxRequests = Math.min(16, Math.ceil(targetRawCount / batchSize));

  try {
    let allRaw = [];
    let endTime = null;

    for (let req = 0; req < maxRequests; req++) {
      const remaining = targetRawCount - allRaw.length;
      if (remaining <= 0) break;

      const currentLimit = Math.min(batchSize, remaining);
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      let url = `${BINANCE_REST}/klines?symbol=${encodeURIComponent(symbol)}&interval=${encodeURIComponent(fetchInterval)}&limit=${currentLimit}`;
      if (endTime !== null) {
        url += `&endTime=${endTime}`;
      }

      const res = await fetch(url, { signal: controller.signal });
      clearTimeout(timeout);

      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (!Array.isArray(data) || data.length === 0) break;

      const batch = data.map((k) => ({
        time: Math.floor(k[0] / 1000),
        open: parseFloat(k[1]),
        high: parseFloat(k[2]),
        low: parseFloat(k[3]),
        close: parseFloat(k[4]),
        volume: parseFloat(k[5]),
      }));

      allRaw = batch.concat(allRaw);
      endTime = data[0][0] - 1;

      if (data.length < currentLimit) break;
    }

    if (allRaw.length === 0) throw new Error('Empty klines');

    // Deduplicate by timestamp and sort ascending
    const dedupMap = new Map();
    for (const c of allRaw) {
      dedupMap.set(c.time, c);
    }
    const rawCandles = Array.from(dedupMap.values()).sort((a, b) => a.time - b.time);

    let candles = is45m ? aggregateCandles(rawCandles, 2700) : rawCandles;
    if (candles.length > limit) {
      candles = candles.slice(candles.length - limit);
    }
    return { candles, isLive: true };
  } catch (err) {
    console.warn(`[MarketData] Falling back to simulated data for ${symbol} (${interval}):`, err.message);
    return { candles: generateSimulatedCandles(symbol, interval, limit), isLive: false };
  }
}

/**
 * Fetch initial 24hr ticker data for watchlist symbols
 */
export async function fetchWatchlistTickers() {
  const tickerMap = new Map();
  try {
    const symbolsParam = encodeURIComponent(JSON.stringify(SYMBOLS.map((s) => s.symbol)));
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 6000);
    const res = await fetch(`${BINANCE_REST}/ticker/24hr?symbols=${symbolsParam}`, {
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const arr = await res.json();
    for (const item of arr) {
      tickerMap.set(item.symbol, {
        symbol: item.symbol,
        lastPrice: parseFloat(item.lastPrice),
        priceChangePercent: parseFloat(item.priceChangePercent),
        highPrice: parseFloat(item.highPrice),
        lowPrice: parseFloat(item.lowPrice),
        volume: parseFloat(item.volume),
        quoteVolume: parseFloat(item.quoteVolume),
      });
    }
    return { tickerMap, isLive: true };
  } catch {
    for (const s of SYMBOLS) {
      const pct = (Math.random() - 0.48) * 6;
      const last = s.basePrice * (1 + pct / 100);
      tickerMap.set(s.symbol, {
        symbol: s.symbol,
        lastPrice: last,
        priceChangePercent: pct,
        highPrice: last * 1.03,
        lowPrice: last * 0.97,
        volume: 12000 + Math.random() * 80000,
        quoteVolume: last * (12000 + Math.random() * 40000),
      });
    }
    return { tickerMap, isLive: false };
  }
}

/**
 * Subscribe to real-time kline updates for a symbol + interval.
 * Returns an unsubscribe cleanup function.
 */
export function subscribeKline(symbol, interval, lastCandleRef, onUpdate, onStatus) {
  let ws = null;
  let simTimer = null;
  let closed = false;

  const startSimulation = () => {
    if (closed || simTimer) return;
    onStatus?.('simulated');
    const step = TIMEFRAME_SECONDS[interval] || 900;
    simTimer = setInterval(() => {
      if (closed || !lastCandleRef.current) return;
      const prev = lastCandleRef.current;
      const nowSec = Math.floor(Date.now() / 1000);
      const bucket = nowSec - (nowSec % step);
      const delta = (Math.random() - 0.5) * prev.close * 0.0009;
      const nextClose = Math.max(prev.close + delta, 0.0001);

      let updated;
      if (bucket > prev.time) {
        updated = {
          time: bucket,
          open: prev.close,
          high: Math.max(prev.close, nextClose),
          low: Math.min(prev.close, nextClose),
          close: nextClose,
          volume: 10 + Math.random() * 80,
        };
      } else {
        updated = {
          time: prev.time,
          open: prev.open,
          high: Math.max(prev.high, nextClose),
          low: Math.min(prev.low, nextClose),
          close: nextClose,
          volume: prev.volume + Math.random() * 15,
        };
      }
      lastCandleRef.current = updated;
      onUpdate(updated);
    }, 1500);
  };

  try {
    onStatus?.('connecting');
    const is45m = interval === '45m';
    const wsInterval = is45m ? '15m' : interval;
    const stream = `${symbol.toLowerCase()}@kline_${wsInterval}`;
    ws = new WebSocket(`${BINANCE_WS}/ws/${stream}`);

    ws.onopen = () => {
      if (!closed) onStatus?.('live');
    };

    ws.onmessage = (event) => {
      if (closed) return;
      try {
        const msg = JSON.parse(event.data);
        if (!msg.k) return;
        const k = msg.k;
        const incoming = {
          time: Math.floor(k.t / 1000),
          open: parseFloat(k.o),
          high: parseFloat(k.h),
          low: parseFloat(k.l),
          close: parseFloat(k.c),
          volume: parseFloat(k.v),
        };

        let candle = incoming;
        if (is45m) {
          const bucketTime = Math.floor(incoming.time / 2700) * 2700;
          const prev = lastCandleRef.current;
          if (prev && prev.time === bucketTime) {
            candle = {
              time: bucketTime,
              open: prev.open,
              high: Math.max(prev.high, incoming.high),
              low: Math.min(prev.low, incoming.low),
              close: incoming.close,
              volume: prev.volume,
            };
          } else {
            candle = { ...incoming, time: bucketTime };
          }
        }

        lastCandleRef.current = candle;
        onUpdate(candle);
      } catch {
        // ignore malformed packets
      }
    };

    ws.onerror = () => {
      if (!closed) startSimulation();
    };

    ws.onclose = () => {
      if (!closed) startSimulation();
    };
  } catch {
    startSimulation();
  }

  return () => {
    closed = true;
    if (simTimer) clearInterval(simTimer);
    if (ws) {
      try {
        ws.close();
      } catch {
        // ignore
      }
    }
  };
}

/**
 * Subscribe to live 24hr ticker stream for all watchlist symbols.
 */
export function subscribeWatchlistStream(onTickerUpdate) {
  let ws = null;
  let closed = false;
  try {
    const streams = SYMBOLS.map((s) => `${s.symbol.toLowerCase()}@ticker`).join('/');
    ws = new WebSocket(`${BINANCE_WS}/stream?streams=${streams}`);
    ws.onmessage = (event) => {
      if (closed) return;
      try {
        const payload = JSON.parse(event.data);
        const d = payload.data;
        if (!d || !d.s) return;
        onTickerUpdate({
          symbol: d.s,
          lastPrice: parseFloat(d.c),
          priceChangePercent: parseFloat(d.P),
          highPrice: parseFloat(d.h),
          lowPrice: parseFloat(d.l),
          volume: parseFloat(d.v),
          quoteVolume: parseFloat(d.q),
        });
      } catch {
        // ignore
      }
    };
  } catch {
    // fallback handled silently
  }

  return () => {
    closed = true;
    if (ws) {
      try {
        ws.close();
      } catch {
        // ignore
      }
    }
  };
}
