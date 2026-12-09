import { createChart, CrosshairMode, LineStyle, PriceScaleMode } from 'lightweight-charts';
import {
  SYMBOLS,
  getSymbolMeta,
  fetchHistoricalCandles,
  fetchWatchlistTickers,
  subscribeKline,
  subscribeWatchlistStream,
} from './marketData.js';
import {
  calculateEMA,
  calculateSMA,
  calculateBollingerBands,
  calculateRSI,
  calculateEMAFromSeries,
  calculateWMAFromSeries,
} from './indicators.js';
import {
  analyzeMultiTimeframeSignals,
} from './mhStrategy.js';

// Crisp inline SVG icons (TradingView style)
const ICONS = {
  candles: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M9 4v3m0 10v3m-2-13h4v10H7zM17 2v4m0 10v6m-2-16h4v10h-4z"/></svg>`,
  indicators: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3v18h18"/><path d="m19 9-5 5-4-4-3 3"/></svg>`,
  camera: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="3"/></svg>`,
  sun: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>`,
  moon: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>`,
  sidebar: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="18" x="3" y="3" rx="2"/><path d="M15 3v18"/></svg>`,
  crosshair: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="1"/><path d="M12 2v7m0 6v7M2 12h7m6 0h7"/></svg>`,
  hline: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 12h18"/><circle cx="12" cy="12" r="2.5" fill="currentColor"/></svg>`,
  marker: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg>`,
  fit: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"/></svg>`,
  trash: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18m-2 0v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6m3 0V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg>`,
};

// Application State
const state = {
  symbol: 'BTCUSDT',
  interval: '5m',
  chartType: 'candlestick',
  theme: 'dark',
  tool: 'crosshair',
  logScale: false,
  autoScale: true,
  mhEnabled: true,
  indicators: {
    volume: true,
    ema20: true,
    ema50: false,
    sma200: false,
    bb: false,
    rsi: true,
  },
  candles: [],
  mtfCandles45m: [],
  mtfCandles5m: [],
  mtfResult: null,
  tickers: new Map(),
  priceLines: [],
  markers: [],
};

// Chart & Series References
let mainChart = null;
let rsiChart = null;
let mainSeries = null;
let volumeSeries = null;
let ema20Series = null;
let ema50Series = null;
let sma200Series = null;
let bbUpperSeries = null;
let bbMidSeries = null;
let bbLowerSeries = null;
let rsiSeries = null;
let rsiEma9Series = null;
let rsiWma45Series = null;
let latestRsiPoints = [];
let latestRsiEma9Points = [];
let latestRsiWma45Points = [];
let strategyLineSeries = [];
let pendingPriceLine = null;
let rsiPhaseRafId = null;

let unsubscribeKline = null;
let unsubscribeWatchlist = null;
let isSyncingRange = false;
const lastCandleRef = { current: null };

// DOM Elements
const els = {
  activeSymbolName: document.getElementById('activeSymbolName'),
  timeframeGroup: document.getElementById('timeframeGroup'),
  chartTypeDropdown: document.getElementById('chartTypeDropdown'),
  chartTypeBtn: document.getElementById('chartTypeBtn'),
  chartTypeIcon: document.getElementById('chartTypeIcon'),
  chartTypeLabel: document.getElementById('chartTypeLabel'),
  chartTypeMenu: document.getElementById('chartTypeMenu'),
  indicatorsDropdown: document.getElementById('indicatorsDropdown'),
  indicatorsBtn: document.getElementById('indicatorsBtn'),
  indicatorsIcon: document.getElementById('indicatorsIcon'),
  indicatorsMenu: document.getElementById('indicatorsMenu'),
  indicatorCountBadge: document.getElementById('indicatorCountBadge'),
  mhStrategyBtn: document.getElementById('mhStrategyBtn'),
  mhSignalCountBadge: document.getElementById('mhSignalCountBadge'),
  tabSignalCount: document.getElementById('tabSignalCount'),
  tabWatchlist: document.getElementById('tabWatchlist'),
  tabSignals: document.getElementById('tabSignals'),
  mhStatusText: document.getElementById('mhStatusText'),
  mhSignalList: document.getElementById('mhSignalList'),
  jump45mBtn: document.getElementById('jump45mBtn'),
  jump5mBtn: document.getElementById('jump5mBtn'),
  liveStatus: document.getElementById('liveStatus'),
  liveStatusText: document.getElementById('liveStatusText'),
  screenshotBtn: document.getElementById('screenshotBtn'),
  themeToggleBtn: document.getElementById('themeToggleBtn'),
  sidebarToggleBtn: document.getElementById('sidebarToggleBtn'),
  rightSidebar: document.getElementById('rightSidebar'),
  mainChartContainer: document.getElementById('mainChartContainer'),
  rsiPaneWrap: document.getElementById('rsiPaneWrap'),
  rsiChartContainer: document.getElementById('rsiChartContainer'),
  rsiPhaseCanvas: document.getElementById('rsiPhaseCanvas'),
  legendSymbol: document.getElementById('legendSymbol'),
  legendTf: document.getElementById('legendTf'),
  legendO: document.getElementById('legendO'),
  legendH: document.getElementById('legendH'),
  legendL: document.getElementById('legendL'),
  legendC: document.getElementById('legendC'),
  legendChg: document.getElementById('legendChg'),
  legendIndicators: document.getElementById('legendIndicators'),
  legendRsiVal: document.getElementById('legendRsiVal'),
  legendRsiEmaVal: document.getElementById('legendRsiEmaVal'),
  legendRsiWmaVal: document.getElementById('legendRsiWmaVal'),
  toolHint: document.getElementById('toolHint'),
  fitContentBtn: document.getElementById('fitContentBtn'),
  clearDrawingsBtn: document.getElementById('clearDrawingsBtn'),
  clockDisplay: document.getElementById('clockDisplay'),
  logScaleBtn: document.getElementById('logScaleBtn'),
  autoScaleBtn: document.getElementById('autoScaleBtn'),
  watchlistFilter: document.getElementById('watchlistFilter'),
  watchlistBody: document.getElementById('watchlistBody'),
  detailSymbol: document.getElementById('detailSymbol'),
  detailDesc: document.getElementById('detailDesc'),
  detailPrice: document.getElementById('detailPrice'),
  detailPct: document.getElementById('detailPct'),
  detailHigh: document.getElementById('detailHigh'),
  detailLow: document.getElementById('detailLow'),
  detailVol: document.getElementById('detailVol'),
  detailQuoteVol: document.getElementById('detailQuoteVol'),
  symbolBtn: document.getElementById('symbolBtn'),
  symbolModal: document.getElementById('symbolModal'),
  symbolModalBackdrop: document.getElementById('symbolModalBackdrop'),
  closeSymbolModal: document.getElementById('closeSymbolModal'),
  modalSearchInput: document.getElementById('modalSearchInput'),
  modalSymbolList: document.getElementById('modalSymbolList'),
};

function formatPrice(val, symbol = state.symbol) {
  if (val == null || Number.isNaN(val)) return '--';
  const meta = getSymbolMeta(symbol);
  return val.toLocaleString('en-US', {
    minimumFractionDigits: meta.decimals,
    maximumFractionDigits: meta.decimals,
  });
}

function formatCompact(val) {
  if (val == null || Number.isNaN(val)) return '--';
  if (val >= 1e9) return `${(val / 1e9).toFixed(2)}B`;
  if (val >= 1e6) return `${(val / 1e6).toFixed(2)}M`;
  if (val >= 1e3) return `${(val / 1e3).toFixed(2)}K`;
  return val.toFixed(2);
}

function getThemeOptions(theme) {
  const isDark = theme === 'dark';
  return {
    layout: {
      background: { color: isDark ? '#131722' : '#ffffff' },
      textColor: isDark ? '#d1d4dc' : '#131722',
      fontFamily: "'Inter', -apple-system, sans-serif",
      fontSize: 12,
    },
    grid: {
      vertLines: { color: isDark ? '#1f2430' : '#f0f3fa' },
      horzLines: { color: isDark ? '#1f2430' : '#f0f3fa' },
    },
    crosshair: {
      mode: CrosshairMode.Normal,
      vertLine: {
        color: isDark ? '#758696' : '#9598a1',
        width: 1,
        style: LineStyle.Dashed,
        labelBackgroundColor: '#2962ff',
      },
      horzLine: {
        color: isDark ? '#758696' : '#9598a1',
        width: 1,
        style: LineStyle.Dashed,
        labelBackgroundColor: '#2962ff',
      },
    },
    rightPriceScale: {
      borderColor: isDark ? '#2a2e39' : '#e0e3eb',
      autoScale: state.autoScale,
      mode: state.logScale ? PriceScaleMode.Logarithmic : PriceScaleMode.Normal,
    },
    timeScale: {
      borderColor: isDark ? '#2a2e39' : '#e0e3eb',
      timeVisible: true,
      secondsVisible: false,
      rightOffset: 8,
    },
  };
}

function initIcons() {
  els.chartTypeIcon.innerHTML = ICONS.candles;
  els.indicatorsIcon.innerHTML = ICONS.indicators;
  els.screenshotBtn.innerHTML = ICONS.camera;
  els.themeToggleBtn.innerHTML = ICONS.sun;
  els.sidebarToggleBtn.innerHTML = ICONS.sidebar;

  document.querySelector('[data-tool="crosshair"]').innerHTML = ICONS.crosshair;
  document.querySelector('[data-tool="hline"]').innerHTML = ICONS.hline;
  document.querySelector('[data-tool="marker"]').innerHTML = ICONS.marker;
  els.fitContentBtn.innerHTML = ICONS.fit;
  els.clearDrawingsBtn.innerHTML = ICONS.trash;
}

function initCharts() {
  const opts = getThemeOptions(state.theme);

  mainChart = createChart(els.mainChartContainer, {
    ...opts,
    width: els.mainChartContainer.clientWidth,
    height: els.mainChartContainer.clientHeight,
  });

  rsiChart = createChart(els.rsiChartContainer, {
    ...opts,
    width: els.rsiChartContainer.clientWidth,
    height: els.rsiChartContainer.clientHeight,
    rightPriceScale: {
      borderColor: opts.rightPriceScale.borderColor,
      scaleMargins: { top: 0.12, bottom: 0.12 },
    },
    timeScale: {
      ...opts.timeScale,
      visible: true,
    },
  });

  // Synchronize time scales between mainChart and rsiChart
  mainChart.timeScale().subscribeVisibleLogicalRangeChange((range) => {
    if (isSyncingRange || !range || !state.indicators.rsi) return;
    isSyncingRange = true;
    rsiChart.timeScale().setVisibleLogicalRange(range);
    isSyncingRange = false;
    scheduleDrawRsiPhaseBands();
  });

  rsiChart.timeScale().subscribeVisibleLogicalRangeChange((range) => {
    if (isSyncingRange || !range) return;
    isSyncingRange = true;
    mainChart.timeScale().setVisibleLogicalRange(range);
    isSyncingRange = false;
    scheduleDrawRsiPhaseBands();
  });

  // Crosshair legend updates
  mainChart.subscribeCrosshairMove((param) => {
    if (!param || !param.time || !mainSeries) {
      updateLegendWithLatest();
      updateRsiLegend();
      return;
    }
    const candle = state.candles.find((c) => c.time === param.time);
    if (candle) {
      renderLegend(candle, param.seriesData);
    }
    updateRsiLegend(param.time);
  });

  rsiChart.subscribeCrosshairMove((param) => {
    if (!param || !param.time) {
      updateRsiLegend();
      return;
    }
    updateRsiLegend(param.time);
  });

  // Click handler for drawing tools (Horizontal Line & Marker)
  mainChart.subscribeClick((param) => {
    if (!mainSeries || !param.point) return;

    if (state.tool === 'hline') {
      const price = mainSeries.coordinateToPrice(param.point.y);
      if (price != null) {
        const line = mainSeries.createPriceLine({
          price,
          color: '#2962ff',
          lineWidth: 1.5,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          title: `Level ${formatPrice(price)}`,
        });
        state.priceLines.push(line);
        setActiveTool('crosshair');
      }
    } else if (state.tool === 'marker' && param.time) {
      const clickedCandle = state.candles.find((c) => c.time === param.time);
      const isBull = clickedCandle ? clickedCandle.close >= clickedCandle.open : true;
      state.markers.push({
        time: param.time,
        position: isBull ? 'belowBar' : 'aboveBar',
        color: '#2962ff',
        shape: isBull ? 'arrowUp' : 'arrowDown',
        text: `Note ${formatPrice(clickedCandle?.close ?? 0)}`,
      });
      state.markers.sort((a, b) => a.time - b.time);
      mainSeries.setMarkers(state.markers);
      setActiveTool('crosshair');
    }
  });

  // Responsive ResizeObserver
  const resizeObserver = new ResizeObserver(() => {
    if (mainChart && els.mainChartContainer.clientWidth > 0) {
      mainChart.applyOptions({
        width: els.mainChartContainer.clientWidth,
        height: els.mainChartContainer.clientHeight,
      });
    }
    if (rsiChart && els.rsiChartContainer.clientWidth > 0 && state.indicators.rsi) {
      rsiChart.applyOptions({
        width: els.rsiChartContainer.clientWidth,
        height: els.rsiChartContainer.clientHeight,
      });
      scheduleDrawRsiPhaseBands();
    }
  });
  resizeObserver.observe(els.mainChartContainer);
  resizeObserver.observe(els.rsiChartContainer);

  setupMainSeries();
  setupRsiSeries();
}

function setupMainSeries() {
  if (mainSeries) {
    mainChart.removeSeries(mainSeries);
    mainSeries = null;
  }
  state.priceLines = [];
  state.markers = [];

  const bull = '#26a69a';
  const bear = '#ef5350';
  const meta = getSymbolMeta(state.symbol);
  const priceFormat = {
    type: 'price',
    precision: meta.decimals,
    minMove: Number((1 / Math.pow(10, meta.decimals)).toFixed(meta.decimals)),
  };

  switch (state.chartType) {
    case 'hollow':
      mainSeries = mainChart.addCandlestickSeries({
        upColor: 'transparent',
        downColor: bear,
        borderUpColor: bull,
        borderDownColor: bear,
        wickUpColor: bull,
        wickDownColor: bear,
        priceFormat,
      });
      break;
    case 'bar':
      mainSeries = mainChart.addBarSeries({
        upColor: bull,
        downColor: bear,
        priceFormat,
      });
      break;
    case 'line':
      mainSeries = mainChart.addLineSeries({
        color: '#2962ff',
        lineWidth: 2,
        priceFormat,
      });
      break;
    case 'area':
      mainSeries = mainChart.addAreaSeries({
        lineColor: '#2962ff',
        topColor: 'rgba(41, 98, 255, 0.35)',
        bottomColor: 'rgba(41, 98, 255, 0.02)',
        lineWidth: 2,
        priceFormat,
      });
      break;
    case 'candlestick':
    default:
      mainSeries = mainChart.addCandlestickSeries({
        upColor: bull,
        downColor: bear,
        borderVisible: false,
        wickUpColor: bull,
        wickDownColor: bear,
        priceFormat,
      });
      break;
  }
}

function getRsiMainColor(theme = state.theme) {
  return theme === 'dark' ? '#f0f3fa' : '#131722';
}

function setupRsiSeries() {
  for (const s of [rsiSeries, rsiEma9Series, rsiWma45Series]) {
    if (s) {
      try {
        rsiChart.removeSeries(s);
      } catch {
        // ignore
      }
    }
  }
  rsiSeries = null;
  rsiEma9Series = null;
  rsiWma45Series = null;

  // RSI (14) — Black in light theme, crisp white in dark theme
  rsiSeries = rsiChart.addLineSeries({
    color: getRsiMainColor(),
    lineWidth: 1.5,
    priceLineVisible: false,
    lastValueVisible: true,
    crosshairMarkerRadius: 3,
  });

  // EMA (9) of RSI (14) — Blue
  rsiEma9Series = rsiChart.addLineSeries({
    color: '#2962ff',
    lineWidth: 1.5,
    priceLineVisible: false,
    lastValueVisible: true,
    crosshairMarkerRadius: 3,
  });

  // WMA (45) of RSI (14) — Red
  rsiWma45Series = rsiChart.addLineSeries({
    color: '#f23645',
    lineWidth: 1.5,
    priceLineVisible: false,
    lastValueVisible: true,
    crosshairMarkerRadius: 3,
  });

  // Horizontal RSI levels: 70, 60, 40, 30
  rsiSeries.createPriceLine({
    price: 70,
    color: 'rgba(120, 123, 134, 0.55)',
    lineWidth: 1,
    lineStyle: LineStyle.Dashed,
    axisLabelVisible: true,
    title: '',
  });
  rsiSeries.createPriceLine({
    price: 60,
    color: 'rgba(120, 123, 134, 0.35)',
    lineWidth: 1,
    lineStyle: LineStyle.Dotted,
    axisLabelVisible: true,
    title: '',
  });
  rsiSeries.createPriceLine({
    price: 40,
    color: 'rgba(120, 123, 134, 0.35)',
    lineWidth: 1,
    lineStyle: LineStyle.Dotted,
    axisLabelVisible: true,
    title: '',
  });
  rsiSeries.createPriceLine({
    price: 30,
    color: 'rgba(120, 123, 134, 0.55)',
    lineWidth: 1,
    lineStyle: LineStyle.Dashed,
    axisLabelVisible: true,
    title: '',
  });
}

function updateRsiLegend(targetTime = null) {
  if (!state.indicators.rsi) return;
  const rsiPt = targetTime
    ? latestRsiPoints.find((p) => p.time === targetTime)
    : latestRsiPoints.at(-1);
  const emaPt = targetTime
    ? latestRsiEma9Points.find((p) => p.time === targetTime)
    : latestRsiEma9Points.at(-1);
  const wmaPt = targetTime
    ? latestRsiWma45Points.find((p) => p.time === targetTime)
    : latestRsiWma45Points.at(-1);

  els.legendRsiVal.textContent = rsiPt ? rsiPt.value.toFixed(2) : '--';
  els.legendRsiEmaVal.textContent = emaPt ? emaPt.value.toFixed(2) : '--';
  els.legendRsiWmaVal.textContent = wmaPt ? wmaPt.value.toFixed(2) : '--';
}

function clearIndicatorSeries() {
  const list = [
    volumeSeries,
    ema20Series,
    ema50Series,
    sma200Series,
    bbUpperSeries,
    bbMidSeries,
    bbLowerSeries,
  ];
  for (const s of list) {
    if (s) {
      try {
        mainChart.removeSeries(s);
      } catch {
        // ignore
      }
    }
  }
  volumeSeries = null;
  ema20Series = null;
  ema50Series = null;
  sma200Series = null;
  bbUpperSeries = null;
  bbMidSeries = null;
  bbLowerSeries = null;
}

function clearStrategyOverlays() {
  for (const s of strategyLineSeries) {
    try {
      mainChart?.removeSeries(s);
    } catch {
      // ignore
    }
  }
  strategyLineSeries = [];
  if (pendingPriceLine && mainSeries) {
    try {
      mainSeries.removePriceLine(pendingPriceLine);
    } catch {
      // ignore
    }
  }
  pendingPriceLine = null;
}

function formatDateTimeVN(unixSec) {
  const d = new Date(unixSec * 1000);
  return d.toLocaleString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Ho_Chi_Minh',
  });
}

function findNearestCandleIndex(candles, targetTime) {
  if (!candles || candles.length === 0) return -1;
  if (targetTime <= candles[0].time) return 0;
  if (targetTime >= candles[candles.length - 1].time) return candles.length - 1;
  let lo = 0;
  let hi = candles.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (candles[mid].time < targetTime) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function scheduleDrawRsiPhaseBands() {
  if (rsiPhaseRafId !== null) return;
  rsiPhaseRafId = requestAnimationFrame(() => {
    rsiPhaseRafId = null;
    drawRsiPhaseBands();
  });
}

function drawRsiPhaseBands() {
  const canvas = els.rsiPhaseCanvas;
  if (!canvas || !rsiChart || !rsiSeries) return;

  const width = els.rsiChartContainer.clientWidth;
  const height = els.rsiChartContainer.clientHeight;
  if (width <= 0 || height <= 0) return;

  const dpr = window.devicePixelRatio || 1;
  const targetW = Math.round(width * dpr);
  const targetH = Math.round(height * dpr);
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }

  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);

  if (
    !state.mhEnabled ||
    !state.indicators.rsi ||
    !state.mtfResult ||
    !state.candles.length ||
    (state.interval !== '5m' && state.interval !== '45m')
  ) {
    return;
  }

  const { mh45List } = state.mtfResult;
  if (!mh45List || mh45List.length === 0) return;

  const rightAxisW = rsiChart.priceScale('right').width() || 58;
  const bottomAxisH = rsiChart.timeScale().height() || 26;
  const plotW = Math.max(0, width - rightAxisW);
  const plotH = Math.max(0, height - bottomAxisH);
  if (plotW <= 0 || plotH <= 0) return;

  const timeScale = rsiChart.timeScale();
  const isDark = state.theme === 'dark';
  const candles = state.candles;
  const firstCandleTime = candles[0].time;
  const lastCandleTime = candles[candles.length - 1].time;

  // Build quick lookup map for local RSI values to place diamond accurately on the curve
  const rsiValMap = new Map(latestRsiPoints.map((p) => [p.time, p.value]));

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, plotW, plotH);
  ctx.clip();

  for (const m45 of mh45List) {
    // Exact 2 boundaries: startTime (9 crosses 45 to start MH) -> endTime (9 crosses back 45 to end MH)
    const bandStartTime = m45.startTime;
    const bandEndTime = m45.endTime;
    const confirmTime = m45.completedTime;

    if (bandEndTime < firstCandleTime || bandStartTime > lastCandleTime) continue;

    const idxStart = findNearestCandleIndex(candles, bandStartTime);
    const idxEnd = findNearestCandleIndex(candles, bandEndTime);
    const idxConfirm = findNearestCandleIndex(candles, confirmTime);

    const x1Raw = timeScale.logicalToCoordinate(idxStart);
    const x2Raw = timeScale.logicalToCoordinate(idxEnd);
    const xConfirm = timeScale.logicalToCoordinate(idxConfirm);

    if (x1Raw === null || x2Raw === null) continue;

    const x1 = Math.min(x1Raw, x2Raw);
    const x2 = Math.max(x1Raw, x2Raw);
    if (x2 < 0 || x1 > plotW) continue;

    const drawX1 = Math.max(0, x1);
    const drawX2 = Math.min(plotW, x2);
    const drawW = drawX2 - drawX1;
    if (drawW < 1) continue;

    const isBuy = m45.type === 'BUY';
    const fillColor = isBuy
      ? isDark
        ? 'rgba(38, 166, 154, 0.13)'
        : 'rgba(8, 153, 129, 0.10)'
      : isDark
      ? 'rgba(239, 83, 80, 0.13)'
      : 'rgba(242, 54, 69, 0.10)';
    const accentColor = isBuy ? '#26a69a' : '#ef5350';
    const borderSideColor = isBuy
      ? 'rgba(38, 166, 154, 0.35)'
      : 'rgba(239, 83, 80, 0.35)';

    // 1. Shaded background rectangle (start cross -> end cross)
    ctx.fillStyle = fillColor;
    ctx.fillRect(drawX1, 0, drawW, plotH);

    // 2. Crisp 2px top border bar
    ctx.fillStyle = accentColor;
    ctx.fillRect(drawX1, 0, drawW, 2);

    // 3. Vertical boundary edges at Start Cross & End Cross
    ctx.strokeStyle = borderSideColor;
    ctx.lineWidth = 1;
    ctx.setLineDash([]);
    if (x1 >= 0 && x1 <= plotW) {
      ctx.beginPath();
      ctx.moveTo(x1 + 0.5, 0);
      ctx.lineTo(x1 + 0.5, plotH);
      ctx.stroke();
    }

    // 4. Subtle internal Pha A | Pha B | Pha C dividers & labels at bottom when band is wide enough
    if (drawW >= 64 && m45.phaseAEndTime && m45.phaseBEndTime) {
      const idxA = findNearestCandleIndex(candles, m45.phaseAEndTime);
      const idxB = findNearestCandleIndex(candles, m45.phaseBEndTime);
      const xA = timeScale.logicalToCoordinate(idxA);
      const xB = timeScale.logicalToCoordinate(idxB);

      ctx.strokeStyle = isDark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(19, 23, 34, 0.12)';
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 3]);
      if (xA !== null && xA > drawX1 + 6 && xA < drawX2 - 6) {
        ctx.beginPath();
        ctx.moveTo(xA + 0.5, 20);
        ctx.lineTo(xA + 0.5, plotH);
        ctx.stroke();
      }
      if (xB !== null && xB > drawX1 + 6 && xB < drawX2 - 6) {
        ctx.beginPath();
        ctx.moveTo(xB + 0.5, 20);
        ctx.lineTo(xB + 0.5, plotH);
        ctx.stroke();
      }
      ctx.setLineDash([]);

      // Draw small A / B / C labels at bottom of each sub-phase
      if (xA !== null && xB !== null) {
        const clampedA = Math.max(drawX1, Math.min(drawX2, xA));
        const clampedB = Math.max(clampedA, Math.min(drawX2, xB));
        ctx.font = "600 10px 'Inter', -apple-system, sans-serif";
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillStyle = isDark ? 'rgba(209, 212, 220, 0.72)' : 'rgba(19, 23, 34, 0.65)';
        if (clampedA - drawX1 >= 14) ctx.fillText('A', (drawX1 + clampedA) / 2, plotH - 4);
        if (clampedB - clampedA >= 14) ctx.fillText('B', (clampedA + clampedB) / 2, plotH - 4);
        if (drawX2 - clampedB >= 14) ctx.fillText('C', (clampedB + drawX2) / 2, plotH - 4);
      }
    }

    // 5. Vertical dashed confirmation line + Diamond marker (◆) at exact End Cross
    if (xConfirm !== null && xConfirm >= 0 && xConfirm <= plotW) {
      ctx.strokeStyle = accentColor;
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(xConfirm + 0.5, 18);
      ctx.lineTo(xConfirm + 0.5, plotH);
      ctx.stroke();
      ctx.setLineDash([]);

      const matchedTime = candles[idxConfirm]?.time;
      const rsiAtConfirm =
        (state.interval === '45m' ? m45.completedRsi : null) ??
        (matchedTime != null ? rsiValMap.get(matchedTime) : null) ??
        m45.completedRsi ??
        50;
      const yDiamond = rsiSeries.priceToCoordinate(rsiAtConfirm);
      if (yDiamond !== null && yDiamond >= 4 && yDiamond <= plotH - 4) {
        const r = 4.5;
        ctx.fillStyle = accentColor;
        ctx.beginPath();
        ctx.moveTo(xConfirm, yDiamond - r);
        ctx.lineTo(xConfirm + r, yDiamond);
        ctx.lineTo(xConfirm, yDiamond + r);
        ctx.lineTo(xConfirm - r, yDiamond);
        ctx.closePath();
        ctx.fill();
      }
    }

    // 6. Centered top phase header label: "FB 100%★" / "FS 100%★"
    const star = m45.outside40 || m45.outside60 ? '★' : '';
    const pct = m45.progressPct ?? 100;
    const label = `${isBuy ? 'FB' : 'FS'} ${pct}%${star}`;
    const shortLabel = isBuy ? 'FB' : 'FS';

    ctx.font = "700 11px 'Inter', -apple-system, sans-serif";
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillStyle = accentColor;

    const textW = ctx.measureText(label).width;
    const centerX = drawX1 + drawW / 2;
    if (drawW >= textW + 8) {
      ctx.fillText(label, centerX, 5);
    } else if (drawW >= 22) {
      ctx.fillText(shortLabel, centerX, 5);
    }
  }

  ctx.restore();
}

function renderStrategyOverlays() {
  clearStrategyOverlays();
  if (!mainSeries) return;

  if (!state.mhEnabled || !state.mtfResult) {
    mainSeries.setMarkers([...state.markers]);
    rsiSeries?.setMarkers([]);
    scheduleDrawRsiPhaseBands();
    return;
  }

  const { signals, pendingSetup } = state.mtfResult;
  const priceMarkers = [...state.markers];

  if (state.interval === '5m') {
    // Price pane ONLY: Entry, SL, and Exit (TP / SL hit) — NO MH markers on price
    const recentSignalsForLines = signals.slice(-25);
    const lineSet = new Set(recentSignalsForLines.map((s) => s.id));

    for (const sig of signals) {
      const isBuy = sig.side === 'BUY';
      const entryColor = isBuy ? '#26a69a' : '#ef5350';

      // Entry marker
      priceMarkers.push({
        time: sig.entryTime,
        position: isBuy ? 'belowBar' : 'aboveBar',
        color: entryColor,
        shape: isBuy ? 'arrowUp' : 'arrowDown',
        text: `ENTRY ${sig.side} @ ${formatPrice(sig.entryPrice)}`,
      });

      // Exit (ra lệnh) marker
      if (sig.exitTime && sig.exitReason !== 'OPEN') {
        const isWin = sig.exitReason === 'TP';
        priceMarkers.push({
          time: sig.exitTime,
          position: isBuy ? 'aboveBar' : 'belowBar',
          color: isWin ? '#00c853' : '#ff1744',
          shape: 'circle',
          text: isWin ? `OUT TP (+${sig.pnlR.toFixed(1)}R)` : `OUT SL (-1R)`,
        });
      }

      // Draw SL horizontal dashed segment (Entry -> Exit or latest bar) for recent 25 trades
      if (lineSet.has(sig.id)) {
        const endTime = sig.exitTime || state.candles[state.candles.length - 1]?.time;
        if (endTime && endTime > sig.entryTime) {
          const slLine = mainChart.addLineSeries({
            color: '#ef5350',
            lineWidth: 1.25,
            lineStyle: LineStyle.Dotted,
            priceLineVisible: false,
            lastValueVisible: false,
            crosshairMarkerVisible: false,
          });
          slLine.setData([
            { time: sig.entryTime, value: sig.slPrice },
            { time: endTime, value: sig.slPrice },
          ]);
          strategyLineSeries.push(slLine);
        }

        // If trade is still OPEN, show live SL price line on right axis
        if (sig.exitReason === 'OPEN') {
          pendingPriceLine = mainSeries.createPriceLine({
            price: sig.slPrice,
            color: '#ef5350',
            lineWidth: 1.5,
            lineStyle: LineStyle.Dashed,
            axisLabelVisible: true,
            title: `SL ${sig.side}`,
          });
        }
      }
    }

    // Draw pending breakout level if no open trade line is active and 45m MH is waiting for 5m close
    if (pendingSetup && !pendingPriceLine) {
      const isBuy = pendingSetup.side === 'BUY';
      const color = isBuy ? '#26a69a' : '#ef5350';
      pendingPriceLine = mainSeries.createPriceLine({
        price: pendingSetup.breakoutLevel,
        color,
        lineWidth: 1.5,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
        title: isBuy ? 'CHỜ ENTRY BUY (> RÂU)' : 'CHỜ ENTRY SELL (< RÂU)',
      });
    }
  }

  priceMarkers.sort((a, b) => a.time - b.time);
  mainSeries.setMarkers(priceMarkers);
  // Clear old dot markers on RSI — replaced by shaded phase bands (FB / FS) on rsiPhaseCanvas
  rsiSeries?.setMarkers([]);
  scheduleDrawRsiPhaseBands();
}

function renderStrategyPanel() {
  if (!state.mtfResult) {
    els.mhSignalCountBadge.textContent = '0';
    els.tabSignalCount.textContent = '0';
    els.mhStatusText.textContent = 'Đang tải 5,000 nến & phân tích 45m → 5m...';
    els.mhSignalList.innerHTML = '';
    return;
  }

  const { mh45List, signals, pendingSetup } = state.mtfResult;
  els.mhSignalCountBadge.textContent = String(signals.length);
  els.tabSignalCount.textContent = String(signals.length);

  const closed = signals.filter((s) => s.exitReason !== 'OPEN');
  const wins = closed.filter((s) => s.exitReason === 'TP').length;
  const losses = closed.filter((s) => s.exitReason === 'SL').length;
  const winrate = closed.length > 0 ? ((wins / closed.length) * 100).toFixed(1) : '0.0';
  const netR = closed.reduce((acc, s) => acc + s.pnlR, 0);
  const netRStr = `${netR >= 0 ? '+' : ''}${netR.toFixed(1)}R`;

  const last45 = mh45List.at(-1);
  let statusHtml = `<div style="margin-bottom:4px;color:var(--text-secondary)">Dữ liệu: <strong style="color:var(--text-strong)">${state.mtfCandles5m.length.toLocaleString('en-US')}</strong> nến 5m · <strong>${mh45List.length}</strong> MH 45m</div>`;
  statusHtml += `<div style="margin-bottom:6px">Lệnh: <strong>${signals.length}</strong> · Win: <span style="color:var(--bull);font-weight:700">${wins}</span> / Loss: <span style="color:var(--bear);font-weight:700">${losses}</span> (${winrate}%) · Net: <span class="mono" style="color:${netR >= 0 ? 'var(--bull)' : 'var(--bear)'};font-weight:700">${netRStr}</span></div>`;

  if (pendingSetup) {
    const isBuy = pendingSetup.side === 'BUY';
    statusHtml += `
      <div><strong>Đang chờ 5m:</strong> Đóng nến ${isBuy ? 'trên' : 'dưới'} râu <span class="mono" style="font-weight:700">${formatPrice(pendingSetup.breakoutLevel)}</span> (MH ${pendingSetup.side} 45m)</div>
    `;
  } else if (last45) {
    const isBuy = last45.type === 'BUY';
    statusHtml += `
      <div><strong>MH 45m gần nhất:</strong> <span style="color:${isBuy ? 'var(--bull)' : 'var(--bear)'};font-weight:700">MH ${last45.type}</span> (${formatDateTimeVN(last45.completedTime)})</div>
    `;
  }
  els.mhStatusText.innerHTML = statusHtml;

  if (signals.length === 0) {
    els.mhSignalList.innerHTML = `<div class="mh-empty">Chưa có lệnh Entry 5m đóng nến phá râu trong ${state.mtfCandles5m.length} nến gần nhất của ${state.symbol}.</div>`;
    return;
  }

  els.mhSignalList.innerHTML = [...signals]
    .reverse()
    .map((sig) => {
      const cls = sig.side === 'BUY' ? 'buy' : 'sell';
      const exitColor =
        sig.exitReason === 'TP'
          ? 'var(--bull)'
          : sig.exitReason === 'SL'
          ? 'var(--bear)'
          : 'var(--warn)';
      const exitLabel =
        sig.exitReason === 'TP'
          ? `TP (+${sig.pnlR.toFixed(1)}R) @ ${formatPrice(sig.exitPrice)}`
          : sig.exitReason === 'SL'
          ? `SL (-1.0R) @ ${formatPrice(sig.exitPrice)}`
          : `Đang chạy (${sig.pnlR >= 0 ? '+' : ''}${sig.pnlR.toFixed(1)}R)`;

      return `
        <div class="tv-mh-card ${cls}" data-entry-time="${sig.entryTime}">
          <div class="mh-card-top">
            <span class="mh-side-tag ${cls}">${sig.side} ENTRY</span>
            <span class="mono mh-card-time">${formatDateTimeVN(sig.entryTime)}</span>
          </div>
          <div class="mh-card-row">
            <span>Entry (Đóng nến)</span>
            <span class="mono">${formatPrice(sig.entryPrice)}</span>
          </div>
          <div class="mh-card-row">
            <span>Stop Loss (SL)</span>
            <span class="mono" style="color:var(--bear)">${formatPrice(sig.slPrice)}</span>
          </div>
          <div class="mh-card-row">
            <span>Ra lệnh (Exit)</span>
            <span class="mono" style="color:${exitColor}">${exitLabel}</span>
          </div>
        </div>
      `;
    })
    .join('');
}

async function refreshMultiTimeframeStrategy(symbol) {
  if (!state.mhEnabled) {
    renderStrategyOverlays();
    return;
  }

  const [res45, res5] = await Promise.all([
    state.interval === '45m' && state.candles.length >= 700
      ? Promise.resolve({ candles: state.candles })
      : fetchHistoricalCandles(symbol, '45m', 750),
    state.interval === '5m' && state.candles.length >= 4500
      ? Promise.resolve({ candles: state.candles })
      : fetchHistoricalCandles(symbol, '5m', 5000),
  ]);

  if (symbol !== state.symbol) return;

  state.mtfCandles45m = res45.candles;
  state.mtfCandles5m = res5.candles;
  state.mtfResult = analyzeMultiTimeframeSignals(state.mtfCandles45m, state.mtfCandles5m);

  renderStrategyPanel();
  renderStrategyOverlays();
}

function formatSeriesPoint(candle) {
  if (state.chartType === 'line' || state.chartType === 'area') {
    return { time: candle.time, value: candle.close };
  }
  return {
    time: candle.time,
    open: candle.open,
    high: candle.high,
    low: candle.low,
    close: candle.close,
  };
}

function renderAllData() {
  if (!mainSeries || !state.candles.length) return;

  mainSeries.setData(state.candles.map(formatSeriesPoint));

  // Rebuild indicators
  clearIndicatorSeries();

  if (state.indicators.volume) {
    volumeSeries = mainChart.addHistogramSeries({
      priceFormat: { type: 'volume' },
      priceScaleId: '',
    });
    volumeSeries.priceScale().applyOptions({
      scaleMargins: { top: 0.8, bottom: 0 },
    });
    volumeSeries.setData(
      state.candles.map((c) => ({
        time: c.time,
        value: c.volume,
        color: c.close >= c.open ? 'rgba(38, 166, 154, 0.42)' : 'rgba(239, 83, 80, 0.42)',
      }))
    );
  }

  if (state.indicators.ema20) {
    ema20Series = mainChart.addLineSeries({
      color: '#f59e0b',
      lineWidth: 1.5,
      priceLineVisible: false,
      lastValueVisible: false,
    });
    ema20Series.setData(calculateEMA(state.candles, 20));
  }

  if (state.indicators.ema50) {
    ema50Series = mainChart.addLineSeries({
      color: '#3b82f6',
      lineWidth: 1.5,
      priceLineVisible: false,
      lastValueVisible: false,
    });
    ema50Series.setData(calculateEMA(state.candles, 50));
  }

  if (state.indicators.sma200) {
    sma200Series = mainChart.addLineSeries({
      color: '#a855f7',
      lineWidth: 1.75,
      priceLineVisible: false,
      lastValueVisible: false,
    });
    sma200Series.setData(calculateSMA(state.candles, 200));
  }

  if (state.indicators.bb) {
    const bb = calculateBollingerBands(state.candles, 20, 2);
    bbUpperSeries = mainChart.addLineSeries({
      color: 'rgba(6, 182, 212, 0.75)',
      lineWidth: 1,
      priceLineVisible: false,
      lastValueVisible: false,
    });
    bbMidSeries = mainChart.addLineSeries({
      color: 'rgba(6, 182, 212, 0.45)',
      lineWidth: 1,
      lineStyle: LineStyle.Dashed,
      priceLineVisible: false,
      lastValueVisible: false,
    });
    bbLowerSeries = mainChart.addLineSeries({
      color: 'rgba(6, 182, 212, 0.75)',
      lineWidth: 1,
      priceLineVisible: false,
      lastValueVisible: false,
    });
    bbUpperSeries.setData(bb.upper);
    bbMidSeries.setData(bb.middle);
    bbLowerSeries.setData(bb.lower);
  }

  // RSI sub-pane visibility & data (RSI 14 + EMA 9 of RSI + WMA 45 of RSI)
  els.rsiPaneWrap.classList.toggle('hidden', !state.indicators.rsi);
  if (state.indicators.rsi && rsiSeries && rsiEma9Series && rsiWma45Series) {
    latestRsiPoints = calculateRSI(state.candles, 14);
    latestRsiEma9Points = calculateEMAFromSeries(latestRsiPoints, 9);
    latestRsiWma45Points = calculateWMAFromSeries(latestRsiPoints, 45);

    rsiSeries.setData(latestRsiPoints);
    rsiEma9Series.setData(latestRsiEma9Points);
    rsiWma45Series.setData(latestRsiWma45Points);
    updateRsiLegend();
  }

  updateIndicatorBadge();
  updateLegendWithLatest();
  renderStrategyOverlays();
}

function updateIndicatorBadge() {
  const activeCount = Object.values(state.indicators).filter(Boolean).length;
  els.indicatorCountBadge.textContent = String(activeCount);
}

function renderLegend(candle, seriesDataMap = null) {
  if (!candle) return;
  els.legendSymbol.textContent = state.symbol;
  els.legendTf.textContent = state.interval.toUpperCase();
  els.legendO.textContent = formatPrice(candle.open);
  els.legendH.textContent = formatPrice(candle.high);
  els.legendL.textContent = formatPrice(candle.low);
  els.legendC.textContent = formatPrice(candle.close);

  const diff = candle.close - candle.open;
  const pct = candle.open ? (diff / candle.open) * 100 : 0;
  const sign = diff >= 0 ? '+' : '';
  els.legendChg.textContent = `${sign}${formatPrice(diff)} (${sign}${pct.toFixed(2)}%)`;
  els.legendChg.className = `mono legend-chg ${diff >= 0 ? 'up' : 'down'}`;

  const pills = [];
  if (state.indicators.volume) {
    pills.push(`<span class="ind-pill" style="color:#26a69a">Vol <span class="mono">${formatCompact(candle.volume)}</span></span>`);
  }
  if (state.indicators.ema20 && ema20Series) {
    const val = seriesDataMap?.get(ema20Series)?.value ?? calculateEMA(state.candles, 20).at(-1)?.value;
    if (val != null) pills.push(`<span class="ind-pill" style="color:#f59e0b">EMA20 <span class="mono">${formatPrice(val)}</span></span>`);
  }
  if (state.indicators.ema50 && ema50Series) {
    const val = seriesDataMap?.get(ema50Series)?.value ?? calculateEMA(state.candles, 50).at(-1)?.value;
    if (val != null) pills.push(`<span class="ind-pill" style="color:#3b82f6">EMA50 <span class="mono">${formatPrice(val)}</span></span>`);
  }
  if (state.indicators.sma200 && sma200Series) {
    const val = seriesDataMap?.get(sma200Series)?.value ?? calculateSMA(state.candles, 200).at(-1)?.value;
    if (val != null) pills.push(`<span class="ind-pill" style="color:#a855f7">SMA200 <span class="mono">${formatPrice(val)}</span></span>`);
  }
  els.legendIndicators.innerHTML = pills.join('');
}

function updateLegendWithLatest() {
  const last = state.candles[state.candles.length - 1];
  if (last) renderLegend(last);
}

function setLiveStatus(mode) {
  els.liveStatus.className = `tv-live-pill ${mode}`;
  if (mode === 'live') {
    els.liveStatusText.textContent = 'LIVE · Binance';
  } else if (mode === 'simulated') {
    els.liveStatusText.textContent = 'MÔ PHỎNG';
  } else {
    els.liveStatusText.textContent = 'Đang kết nối...';
  }
}

async function loadSymbolData(symbol, interval) {
  state.symbol = symbol;
  state.interval = interval;
  els.activeSymbolName.textContent = symbol;

  if (unsubscribeKline) {
    unsubscribeKline();
    unsubscribeKline = null;
  }

  setLiveStatus('connecting');
  const fetchLimit = interval === '45m' ? 1500 : 5000;
  const { candles, isLive } = await fetchHistoricalCandles(symbol, interval, fetchLimit);
  state.candles = candles;
  lastCandleRef.current = candles[candles.length - 1] || null;

  setupMainSeries();
  renderAllData();
  if (candles.length > 200) {
    mainChart.timeScale().setVisibleLogicalRange({
      from: candles.length - 180,
      to: candles.length + 10,
    });
  } else {
    mainChart.timeScale().fitContent();
  }
  if (state.indicators.rsi) {
    const range = mainChart.timeScale().getVisibleLogicalRange();
    if (range) rsiChart.timeScale().setVisibleLogicalRange(range);
  }

  renderWatchlist();
  updateDetailsPanel();
  refreshMultiTimeframeStrategy(symbol);

  if (!isLive) {
    setLiveStatus('simulated');
  }

  unsubscribeKline = subscribeKline(
    symbol,
    interval,
    lastCandleRef,
    (updatedCandle) => {
      if (!state.candles.length) return;
      const lastIdx = state.candles.length - 1;
      if (state.candles[lastIdx].time === updatedCandle.time) {
        state.candles[lastIdx] = updatedCandle;
      } else if (updatedCandle.time > state.candles[lastIdx].time) {
        state.candles.push(updatedCandle);
        if (state.candles.length > 5200) state.candles.shift();
        // A candle just closed -> re-evaluate MH 45m -> 5m signals on candle close
        if (state.mhEnabled && (state.interval === '5m' || state.interval === '45m')) {
          refreshMultiTimeframeStrategy(state.symbol);
        }
      }

      mainSeries?.update(formatSeriesPoint(updatedCandle));
      if (volumeSeries) {
        volumeSeries.update({
          time: updatedCandle.time,
          value: updatedCandle.volume,
          color:
            updatedCandle.close >= updatedCandle.open
              ? 'rgba(38, 166, 154, 0.42)'
              : 'rgba(239, 83, 80, 0.42)',
        });
      }

      // Live update active overlays
      if (ema20Series) {
        const pt = calculateEMA(state.candles, 20).at(-1);
        if (pt) ema20Series.update(pt);
      }
      if (ema50Series) {
        const pt = calculateEMA(state.candles, 50).at(-1);
        if (pt) ema50Series.update(pt);
      }
      if (sma200Series) {
        const pt = calculateSMA(state.candles, 200).at(-1);
        if (pt) sma200Series.update(pt);
      }
      if (state.indicators.rsi && rsiSeries && rsiEma9Series && rsiWma45Series) {
        latestRsiPoints = calculateRSI(state.candles, 14);
        latestRsiEma9Points = calculateEMAFromSeries(latestRsiPoints, 9);
        latestRsiWma45Points = calculateWMAFromSeries(latestRsiPoints, 45);

        const lastRsi = latestRsiPoints.at(-1);
        const lastEma = latestRsiEma9Points.at(-1);
        const lastWma = latestRsiWma45Points.at(-1);

        if (lastRsi) rsiSeries.update(lastRsi);
        if (lastEma) rsiEma9Series.update(lastEma);
        if (lastWma) rsiWma45Series.update(lastWma);
        updateRsiLegend();
      }

      updateLegendWithLatest();
    },
    (status) => setLiveStatus(status)
  );
}

function setActiveTool(tool) {
  state.tool = tool;
  document.querySelectorAll('.tv-tool-btn[data-tool]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tool === tool);
  });

  if (tool === 'hline') {
    els.toolHint.textContent = 'Đường ngang: Click vào biểu đồ để đặt mức giá (Esc để hủy)';
    els.toolHint.classList.remove('hidden');
  } else if (tool === 'marker') {
    els.toolHint.textContent = 'Ghi chú: Click vào cây nến để gắn điểm đánh dấu (Esc để hủy)';
    els.toolHint.classList.remove('hidden');
  } else {
    els.toolHint.classList.add('hidden');
  }
}

function renderWatchlist() {
  const filter = els.watchlistFilter.value.trim().toUpperCase();
  const rows = SYMBOLS.filter(
    (s) => s.symbol.includes(filter) || s.name.toUpperCase().includes(filter)
  );

  els.watchlistBody.innerHTML = rows
    .map((s) => {
      const t = state.tickers.get(s.symbol);
      const priceStr = t ? formatPrice(t.lastPrice, s.symbol) : '--';
      const pct = t ? t.priceChangePercent : 0;
      const pctStr = t ? `${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%` : '--';
      const cls = pct >= 0 ? 'up' : 'down';
      const activeCls = s.symbol === state.symbol ? 'active' : '';
      return `
        <div class="tv-watchlist-row ${activeCls}" data-symbol="${s.symbol}">
          <div>
            <span class="wl-sym">${s.symbol}</span>
            <span class="wl-cat">${s.category}</span>
          </div>
          <span class="mono wl-price">${priceStr}</span>
          <span class="mono wl-pct ${cls}">${pctStr}</span>
        </div>
      `;
    })
    .join('');
}

function updateDetailsPanel() {
  const meta = getSymbolMeta(state.symbol);
  const t = state.tickers.get(state.symbol);
  els.detailSymbol.textContent = meta.symbol;
  els.detailDesc.textContent = meta.name;

  if (!t) {
    els.detailPrice.textContent = '--';
    els.detailPct.textContent = '--';
    return;
  }
  els.detailPrice.textContent = formatPrice(t.lastPrice, meta.symbol);
  const sign = t.priceChangePercent >= 0 ? '+' : '';
  els.detailPct.textContent = `${sign}${t.priceChangePercent.toFixed(2)}%`;
  els.detailPct.className = `mono tv-details-pct ${t.priceChangePercent >= 0 ? 'up' : 'down'}`;
  els.detailHigh.textContent = formatPrice(t.highPrice, meta.symbol);
  els.detailLow.textContent = formatPrice(t.lowPrice, meta.symbol);
  els.detailVol.textContent = formatCompact(t.volume);
  els.detailQuoteVol.textContent = `$${formatCompact(t.quoteVolume)}`;
}

function renderSymbolModalList(query = '') {
  const q = query.trim().toUpperCase();
  const filtered = SYMBOLS.filter(
    (s) => s.symbol.includes(q) || s.name.toUpperCase().includes(q) || s.category.toUpperCase().includes(q)
  );
  els.modalSymbolList.innerHTML = filtered
    .map(
      (s) => `
      <div class="tv-modal-item" data-symbol="${s.symbol}">
        <div class="tv-modal-item-left">
          <span class="tv-modal-item-sym">${s.symbol}</span>
          <span class="tv-modal-item-name">${s.name}</span>
        </div>
        <span class="tv-modal-item-cat">${s.category}</span>
      </div>
    `
    )
    .join('');
}

function openSymbolModal() {
  els.symbolModal.classList.remove('hidden');
  els.modalSearchInput.value = '';
  renderSymbolModalList('');
  setTimeout(() => els.modalSearchInput.focus(), 30);
}

function closeSymbolModal() {
  els.symbolModal.classList.add('hidden');
}

function bindEvents() {
  // Timeframe buttons
  els.timeframeGroup.addEventListener('click', (e) => {
    const btn = e.target.closest('.tv-tf-btn');
    if (!btn) return;
    const tf = btn.dataset.tf;
    if (tf === state.interval) return;
    document.querySelectorAll('.tv-tf-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    loadSymbolData(state.symbol, tf);
  });

  // Dropdown toggles
  const closeAllDropdowns = () => {
    els.chartTypeDropdown.classList.remove('open');
    els.indicatorsDropdown.classList.remove('open');
  };

  els.chartTypeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const wasOpen = els.chartTypeDropdown.classList.contains('open');
    closeAllDropdowns();
    if (!wasOpen) els.chartTypeDropdown.classList.add('open');
  });

  els.indicatorsBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const wasOpen = els.indicatorsDropdown.classList.contains('open');
    closeAllDropdowns();
    if (!wasOpen) els.indicatorsDropdown.classList.add('open');
  });

  document.addEventListener('click', (e) => {
    if (!e.target.closest('.tv-dropdown')) closeAllDropdowns();
  });

  // Chart Type selection
  const chartTypeLabels = {
    candlestick: 'Nến',
    hollow: 'Nến rỗng',
    bar: 'OHLC',
    line: 'Đường',
    area: 'Vùng',
  };

  els.chartTypeMenu.addEventListener('click', (e) => {
    const item = e.target.closest('.tv-menu-item');
    if (!item) return;
    const type = item.dataset.type;
    state.chartType = type;
    els.chartTypeLabel.textContent = chartTypeLabels[type] || 'Nến';
    els.chartTypeMenu.querySelectorAll('.tv-menu-item').forEach((i) => i.classList.remove('active'));
    item.classList.add('active');
    closeAllDropdowns();
    setupMainSeries();
    renderAllData();
  });

  // Indicator checkboxes
  els.indicatorsMenu.addEventListener('change', (e) => {
    const input = e.target.closest('input[data-indicator]');
    if (!input) return;
    state.indicators[input.dataset.indicator] = input.checked;
    renderAllData();
  });

  // Left toolbar drawing tools
  document.querySelectorAll('.tv-tool-btn[data-tool]').forEach((btn) => {
    btn.addEventListener('click', () => setActiveTool(btn.dataset.tool));
  });

  els.fitContentBtn.addEventListener('click', () => {
    mainChart?.timeScale().fitContent();
  });

  els.clearDrawingsBtn.addEventListener('click', () => {
    if (mainSeries) {
      for (const line of state.priceLines) {
        try {
          mainSeries.removePriceLine(line);
        } catch {
          // ignore
        }
      }
      state.priceLines = [];
      state.markers = [];
      mainSeries.setMarkers([]);
    }
  });

  // Theme Toggle
  els.themeToggleBtn.addEventListener('click', () => {
    state.theme = state.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', state.theme);
    els.themeToggleBtn.innerHTML = state.theme === 'dark' ? ICONS.sun : ICONS.moon;
    const opts = getThemeOptions(state.theme);
    mainChart?.applyOptions(opts);
    rsiChart?.applyOptions({
      ...opts,
      rightPriceScale: {
        borderColor: opts.rightPriceScale.borderColor,
        scaleMargins: { top: 0.12, bottom: 0.12 },
      },
    });
    rsiSeries?.applyOptions({ color: getRsiMainColor(state.theme) });
    scheduleDrawRsiPhaseBands();
  });

  // Sidebar Toggle
  els.sidebarToggleBtn.addEventListener('click', () => {
    const hidden = els.rightSidebar.classList.toggle('hidden');
    els.sidebarToggleBtn.classList.toggle('active', !hidden);
  });

  // Screenshot Export
  els.screenshotBtn.addEventListener('click', () => {
    if (!mainChart) return;
    const canvas = mainChart.takeScreenshot();
    const link = document.createElement('a');
    link.download = `${state.symbol}_${state.interval}_chart.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
  });

  // Bottom quick range buttons
  document.querySelectorAll('.tv-range-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!mainChart || !state.candles.length) return;
      const bars = btn.dataset.bars;
      if (bars === 'all') {
        mainChart.timeScale().fitContent();
      } else {
        const count = Number(bars);
        const total = state.candles.length;
        mainChart.timeScale().setVisibleLogicalRange({
          from: Math.max(0, total - count),
          to: total + 5,
        });
      }
    });
  });

  // Log & Auto Scale
  els.logScaleBtn.addEventListener('click', () => {
    state.logScale = !state.logScale;
    els.logScaleBtn.classList.toggle('active', state.logScale);
    mainChart?.priceScale('right').applyOptions({
      mode: state.logScale ? PriceScaleMode.Logarithmic : PriceScaleMode.Normal,
    });
  });

  els.autoScaleBtn.addEventListener('click', () => {
    state.autoScale = !state.autoScale;
    els.autoScaleBtn.classList.toggle('active', state.autoScale);
    mainChart?.priceScale('right').applyOptions({
      autoScale: state.autoScale,
    });
  });

  // MH 45m -> 5m Strategy Toggle
  els.mhStrategyBtn.addEventListener('click', () => {
    state.mhEnabled = !state.mhEnabled;
    els.mhStrategyBtn.classList.toggle('active', state.mhEnabled);
    if (state.mhEnabled) {
      refreshMultiTimeframeStrategy(state.symbol);
    } else {
      renderStrategyOverlays();
    }
  });

  // Right Sidebar Tabs (Watchlist / Tín hiệu MH)
  document.querySelectorAll('.tv-stab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tab = btn.dataset.tab;
      document.querySelectorAll('.tv-stab-btn').forEach((b) => b.classList.toggle('active', b === btn));
      els.tabWatchlist.classList.toggle('hidden', tab !== 'watchlist');
      els.tabSignals.classList.toggle('hidden', tab !== 'signals');
    });
  });

  const switchTimeframe = (tf) => {
    if (tf === state.interval) return;
    document.querySelectorAll('.tv-tf-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.tf === tf);
    });
    loadSymbolData(state.symbol, tf);
  };

  els.jump45mBtn.addEventListener('click', () => switchTimeframe('45m'));
  els.jump5mBtn.addEventListener('click', () => switchTimeframe('5m'));

  // Click on any MH signal card -> jump to 5m chart & focus on that entry candle
  els.mhSignalList.addEventListener('click', async (e) => {
    const card = e.target.closest('.tv-mh-card');
    if (!card) return;
    const entryTime = Number(card.dataset.entryTime);
    if (state.interval !== '5m') {
      document.querySelectorAll('.tv-tf-btn').forEach((b) => {
        b.classList.toggle('active', b.dataset.tf === '5m');
      });
      await loadSymbolData(state.symbol, '5m');
    }
    const idx = state.candles.findIndex((c) => c.time === entryTime);
    if (idx !== -1 && mainChart) {
      mainChart.timeScale().setVisibleLogicalRange({
        from: Math.max(0, idx - 45),
        to: Math.min(state.candles.length + 5, idx + 25),
      });
    }
  });

  // Watchlist click & filter
  els.watchlistFilter.addEventListener('input', renderWatchlist);
  els.watchlistBody.addEventListener('click', (e) => {
    const row = e.target.closest('.tv-watchlist-row');
    if (!row) return;
    const sym = row.dataset.symbol;
    if (sym && sym !== state.symbol) {
      loadSymbolData(sym, state.interval);
    }
  });

  // Symbol Search Modal
  els.symbolBtn.addEventListener('click', openSymbolModal);
  els.closeSymbolModal.addEventListener('click', closeSymbolModal);
  els.symbolModalBackdrop.addEventListener('click', closeSymbolModal);
  els.modalSearchInput.addEventListener('input', (e) => renderSymbolModalList(e.target.value));
  els.modalSymbolList.addEventListener('click', (e) => {
    const item = e.target.closest('.tv-modal-item');
    if (!item) return;
    const sym = item.dataset.symbol;
    closeSymbolModal();
    if (sym && sym !== state.symbol) {
      loadSymbolData(sym, state.interval);
    }
  });

  // Global keyboard shortcuts
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      openSymbolModal();
    } else if (e.key === 'Escape') {
      closeSymbolModal();
      closeAllDropdowns();
      setActiveTool('crosshair');
    }
  });
}

function startClock() {
  const tick = () => {
    const now = new Date();
    const timeStr = now.toLocaleTimeString('vi-VN', {
      hour12: false,
      timeZone: 'Asia/Ho_Chi_Minh',
    });
    els.clockDisplay.textContent = `${timeStr} (UTC+7)`;
  };
  tick();
  setInterval(tick, 1000);
}

async function bootstrap() {
  initIcons();
  initCharts();
  bindEvents();
  startClock();

  // Load watchlist tickers & subscribe to live updates
  const { tickerMap } = await fetchWatchlistTickers();
  state.tickers = tickerMap;
  renderWatchlist();
  updateDetailsPanel();

  unsubscribeWatchlist = subscribeWatchlistStream((ticker) => {
    state.tickers.set(ticker.symbol, ticker);
    renderWatchlist();
    if (ticker.symbol === state.symbol) {
      updateDetailsPanel();
    }
  });

  // Load default symbol chart
  await loadSymbolData(state.symbol, state.interval);
}

bootstrap();

window.addEventListener('beforeunload', () => {
  unsubscribeKline?.();
  unsubscribeWatchlist?.();
});
