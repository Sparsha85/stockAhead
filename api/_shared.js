"use strict";

const YAHOO_HOSTS = ["query1.finance.yahoo.com", "query2.finance.yahoo.com"];
const HORIZONS = [3, 6, 9, 12];
const TRADING_DAYS = 252;

const SUPPORTED_MARKETS = ["ALL", "US", "EUROPE", "INDIA", "JAPAN"];
const MARKET_SEARCH_REGIONS = {
  ALL: ["US", "IN", "GB", "DE", "JP"],
  US: ["US"],
  EUROPE: ["GB", "DE", "FR", "IT"],
  INDIA: ["IN"],
  JAPAN: ["JP"]
};

const REGION_BENCHMARKS = {
  US: ["^GSPC", "^IXIC", "^DJI"],
  EUROPE: ["^STOXX50E", "^FTSE", "^GDAXI"],
  INDIA: ["^NSEI", "^BSESN"],
  JAPAN: ["^N225", "^TOPX"]
};

const SEARCH_ALIASES = {
  SOCGEN: "GLE.PA",
  "SOCIETE GENERALE": "GLE.PA",
  SBI: "SBIN.NS",
  HDFC: "HDFCBANK.NS",
  ICICI: "ICICIBANK.NS",
  NIFTY: "^NSEI",
  SENSEX: "^BSESN"
};

const FALLBACK_UNIVERSE = [
  { symbol: "^GSPC", name: "S&P 500", exchange: "INDEX", region: "US", currency: "USD" },
  { symbol: "^IXIC", name: "Nasdaq Composite", exchange: "INDEX", region: "US", currency: "USD" },
  { symbol: "^STOXX50E", name: "EURO STOXX 50", exchange: "INDEX", region: "EUROPE", currency: "EUR" },
  { symbol: "^FTSE", name: "FTSE 100", exchange: "INDEX", region: "EUROPE", currency: "GBP" },
  { symbol: "^NSEI", name: "NIFTY 50", exchange: "INDEX", region: "INDIA", currency: "INR" },
  { symbol: "^BSESN", name: "SENSEX", exchange: "INDEX", region: "INDIA", currency: "INR" },
  { symbol: "^N225", name: "Nikkei 225", exchange: "INDEX", region: "JAPAN", currency: "JPY" },
  { symbol: "AAPL", name: "Apple Inc.", exchange: "NASDAQ", region: "US", currency: "USD" },
  { symbol: "MSFT", name: "Microsoft Corporation", exchange: "NASDAQ", region: "US", currency: "USD" },
  { symbol: "NVDA", name: "NVIDIA Corporation", exchange: "NASDAQ", region: "US", currency: "USD" },
  { symbol: "SAP.DE", name: "SAP SE", exchange: "XETRA", region: "EUROPE", currency: "EUR" },
  { symbol: "SIE.DE", name: "Siemens AG", exchange: "XETRA", region: "EUROPE", currency: "EUR" },
  { symbol: "MC.PA", name: "LVMH", exchange: "EURONEXT", region: "EUROPE", currency: "EUR" },
  { symbol: "GLE.PA", name: "Societe Generale (SocGen)", exchange: "EURONEXT", region: "EUROPE", currency: "EUR" },
  { symbol: "NOVN.SW", name: "Novartis AG", exchange: "SIX", region: "EUROPE", currency: "CHF" },
  { symbol: "RELIANCE.NS", name: "Reliance Industries Limited", exchange: "NSE", region: "INDIA", currency: "INR" },
  { symbol: "TCS.NS", name: "Tata Consultancy Services Limited", exchange: "NSE", region: "INDIA", currency: "INR" },
  { symbol: "HDFCBANK.NS", name: "HDFC Bank Limited", exchange: "NSE", region: "INDIA", currency: "INR" },
  { symbol: "ICICIBANK.NS", name: "ICICI Bank Limited", exchange: "NSE", region: "INDIA", currency: "INR" },
  { symbol: "INFY.NS", name: "Infosys Limited", exchange: "NSE", region: "INDIA", currency: "INR" },
  { symbol: "SBIN.NS", name: "State Bank of India", exchange: "NSE", region: "INDIA", currency: "INR" },
  { symbol: "7203.T", name: "Toyota Motor Corporation", exchange: "TSE", region: "JAPAN", currency: "JPY" },
  { symbol: "6758.T", name: "Sony Group Corporation", exchange: "TSE", region: "JAPAN", currency: "JPY" }
];

function clamp(v, min, max) {
  return Math.min(max, Math.max(min, v));
}

function mean(values) {
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;
}

function round(value, digits = 2) {
  if (!Number.isFinite(value)) return null;
  const p = 10 ** digits;
  return Math.round(value * p) / p;
}

function sanitizeSymbol(symbol) {
  if (!symbol) return "";
  const cleaned = String(symbol).trim().toUpperCase();
  return /^[A-Z0-9^.\-=]{1,20}$/.test(cleaned) ? cleaned : "";
}

function normalizeMarket(market) {
  const m = String(market || "ALL").trim().toUpperCase();
  return SUPPORTED_MARKETS.includes(m) ? m : "ALL";
}

function inferRegion(symbol, exchange) {
  if (symbol.includes(".NS") || symbol.includes(".BO") || symbol === "^NSEI" || symbol === "^BSESN") return "INDIA";
  if (symbol.endsWith(".T") || symbol === "^N225") return "JAPAN";
  if (symbol.match(/\.(PA|DE|AS|L|MI|MC|SW)$/) || symbol === "^STOXX50E" || symbol === "^FTSE") return "EUROPE";
  const ex = String(exchange || "").toUpperCase();
  if (ex.includes("NSE") || ex.includes("BSE")) return "INDIA";
  if (ex.includes("TOKYO") || ex.includes("TSE")) return "JAPAN";
  if (ex.includes("EURONEXT") || ex.includes("XETRA") || ex.includes("LSE")) return "EUROPE";
  return "US";
}

function inferCurrency(symbol) {
  if (symbol.match(/\.(NS|BO)$/) || symbol === "^NSEI" || symbol === "^BSESN") return "INR";
  if (symbol.endsWith(".T") || symbol === "^N225") return "JPY";
  if (symbol.endsWith(".L") || symbol === "^FTSE") return "GBP";
  if (symbol.endsWith(".SW")) return "CHF";
  if (symbol.match(/\.(PA|DE|AS|MI|MC)$/)) return "EUR";
  return "USD";
}

function normalizeTicker(entry) {
  if (!entry || !entry.symbol) return null;
  const symbol = sanitizeSymbol(entry.symbol);
  if (!symbol) return null;
  const exchange = entry.exchange || entry.exchDisp || entry.fullExchangeName || "";
  return {
    symbol,
    name: entry.name || entry.longname || entry.shortname || symbol,
    exchange,
    region: entry.region || inferRegion(symbol, exchange),
    currency: entry.currency || inferCurrency(symbol),
    type: entry.type || entry.quoteType || "EQUITY"
  };
}

async function requestJson(url, timeoutMs = 9000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: {
        "User-Agent": "StockAhead/1.0",
        Accept: "application/json"
      },
      signal: controller.signal
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function requestYahooJson(pathname, params, timeoutMs = 11000) {
  let lastError = null;
  for (const host of YAHOO_HOSTS) {
    const u = new URL(`https://${host}${pathname}`);
    for (const [k, v] of Object.entries(params || {})) u.searchParams.set(k, v);
    try {
      return await requestJson(u.toString(), timeoutMs);
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError || new Error("Yahoo request failed");
}

function searchFallback(query, market = "ALL") {
  const selected = normalizeMarket(market);
  const pool = selected === "ALL" ? FALLBACK_UNIVERSE : FALLBACK_UNIVERSE.filter((x) => x.region === selected);
  if (!query) return pool.slice(0, 50);

  const q = query.toLowerCase();
  const alias = SEARCH_ALIASES[String(query).trim().toUpperCase()] || "";
  const aliasEntry = alias ? FALLBACK_UNIVERSE.find((x) => x.symbol === alias) : null;

  const out = pool.filter((x) => x.symbol.toLowerCase().includes(q) || x.name.toLowerCase().includes(q));
  if (aliasEntry && !out.find((x) => x.symbol === aliasEntry.symbol)) out.unshift(aliasEntry);
  return out.slice(0, 60);
}

async function fetchYahooSearch(query, market = "ALL", includeNews = true) {
  const selected = normalizeMarket(market);
  const regions = MARKET_SEARCH_REGIONS[selected];
  const responses = await Promise.all(
    regions.map((region, i) =>
      requestYahooJson(
        "/v1/finance/search",
        {
          q: query,
          quotesCount: "35",
          newsCount: includeNews && i === 0 ? "20" : "0",
          enableFuzzyQuery: "true",
          lang: "en-US",
          region
        },
        11000
      )
    )
  );

  const rawQuotes = [];
  const rawNews = [];
  for (const p of responses) {
    if (Array.isArray(p.quotes)) rawQuotes.push(...p.quotes);
    if (Array.isArray(p.news)) rawNews.push(...p.news);
  }

  return {
    quotes: rawQuotes
      .map((item) =>
        normalizeTicker({
          symbol: item.symbol,
          name: item.longname || item.shortname,
          exchange: item.exchDisp || item.exchange,
          currency: item.currency,
          quoteType: item.quoteType
        })
      )
      .filter(Boolean),
    news: rawNews
      .map((n) => ({
        title: String(n.title || "").trim(),
        publisher: String(n.publisher || ""),
        link: n.link || n.url || "",
        publishedAt: Number.isFinite(n.providerPublishTime) ? new Date(n.providerPublishTime * 1000).toISOString() : null
      }))
      .filter((n) => n.title.length > 0)
  };
}

async function fetchYahooQuote(symbol) {
  const p = await requestYahooJson("/v7/finance/quote", { symbols: symbol }, 11000);
  const raw = p?.quoteResponse?.result?.[0];
  if (!raw) return null;
  return {
    symbol: sanitizeSymbol(raw.symbol || symbol) || symbol,
    name: raw.longName || raw.shortName || symbol,
    exchange: raw.fullExchangeName || raw.exchange || "",
    currency: raw.currency || inferCurrency(symbol),
    regularMarketPrice: Number(raw.regularMarketPrice),
    trailingPE: Number(raw.trailingPE),
    forwardPE: Number(raw.forwardPE),
    priceToBook: Number(raw.priceToBook)
  };
}

async function fetchYahooChart(symbol, range = "2y", interval = "1d") {
  return requestYahooJson(
    `/v8/finance/chart/${encodeURIComponent(symbol)}`,
    { range, interval, includePrePost: "false", events: "div,split" },
    11000
  );
}

function parseChart(payload, symbol) {
  const result = payload?.chart?.result?.[0];
  if (!result) return null;
  const ts = Array.isArray(result.timestamp) ? result.timestamp : [];
  const q = result?.indicators?.quote?.[0] || {};
  const close = Array.isArray(q.close) ? q.close : [];
  const points = [];
  for (let i = 0; i < ts.length; i += 1) {
    const c = Number(close[i]);
    if (!Number.isFinite(c) || c <= 0) continue;
    points.push({
      date: new Date(ts[i] * 1000).toISOString().slice(0, 10),
      close: c
    });
  }
  const meta = result.meta || {};
  return {
    symbol: sanitizeSymbol(meta.symbol || symbol) || symbol,
    currency: meta.currency || inferCurrency(symbol),
    exchangeName: meta.exchangeName || "",
    regularMarketPrice: Number(meta.regularMarketPrice),
    points
  };
}

function dailyReturns(closes) {
  const r = [];
  for (let i = 1; i < closes.length; i += 1) {
    if (closes[i - 1] > 0 && closes[i] > 0) r.push(Math.log(closes[i] / closes[i - 1]));
  }
  return r;
}

function ema(values, period) {
  if (!values.length) return null;
  const a = 2 / (period + 1);
  let e = values[0];
  for (let i = 1; i < values.length; i += 1) e = a * values[i] + (1 - a) * e;
  return e;
}

function rsi(values, period = 14) {
  if (values.length <= period + 1) return 50;
  let gains = 0;
  let losses = 0;
  for (let i = values.length - period; i < values.length; i += 1) {
    const d = values[i] - values[i - 1];
    if (d >= 0) gains += d;
    else losses -= d;
  }
  if (losses === 0) return 100;
  const rs = gains / losses;
  return 100 - 100 / (1 + rs);
}

function annualizedVolatility(closes) {
  const ret = dailyReturns(closes);
  if (ret.length < 20) return 0.28;
  const avg = mean(ret);
  const variance = mean(ret.map((x) => (x - avg) ** 2));
  return Math.sqrt(variance) * Math.sqrt(TRADING_DAYS);
}

async function benchmarkReturn(region) {
  const symbols = REGION_BENCHMARKS[region] || REGION_BENCHMARKS.US;
  const results = await Promise.allSettled(symbols.map((s) => fetchYahooChart(s, "6mo", "1d")));
  const vals = [];
  for (const r of results) {
    if (r.status !== "fulfilled") continue;
    const ch = parseChart(r.value, "INDEX");
    if (!ch || ch.points.length < 63) continue;
    const c = ch.points.map((p) => p.close);
    const perf = c[c.length - 1] / c[c.length - 63] - 1;
    if (Number.isFinite(perf)) vals.push(perf);
  }
  return vals.length ? mean(vals) : 0;
}

function projectPrice(currentPrice, annualReturn, annualVolatility, months) {
  const years = months / 12;
  const drift = annualReturn - 0.5 * annualVolatility * annualVolatility;
  const expected = currentPrice * Math.exp(drift * years);
  const envelope = annualVolatility * Math.sqrt(years) * 0.85;
  return {
    months,
    price: round(expected, 2),
    low: round(expected * Math.exp(-envelope), 2),
    high: round(expected * Math.exp(envelope), 2),
    changePct: round((expected / currentPrice - 1) * 100, 2),
    targetDate: new Date(Date.now() + Math.round(years * 365) * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
  };
}

function buildAdvice(currentPrice, predictions) {
  const p12 = predictions.find((x) => x.months === 12);
  const up = p12 ? p12.price / currentPrice - 1 : 0;
  let action = "HOLD";
  if (up >= 0.2) action = "BUY";
  else if (up <= -0.12) action = "SELL";
  else if (up <= -0.03) action = "HOLD / PARTIAL SELL";
  return {
    action,
    confidence: clamp(Math.round(55 + Math.abs(up) * 120), 40, 85),
    rationale: "Forecast blends trend, volatility, regime, and news/valuation signals.",
    holdDurationMonths: up >= 0.08 ? 9 : 3,
    holdUntil: new Date(Date.now() + (up >= 0.08 ? 270 : 90) * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
    buyPlan:
      action.includes("BUY")
        ? {
            targetPrice: round(currentPrice * 0.99, 2),
            expectedBy: new Date(Date.now() + 60 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
            note: "Scale in near pullbacks."
          }
        : null,
    sellPlan:
      action.includes("SELL") || action.includes("PARTIAL")
        ? {
            targetPrice: round(currentPrice * 1.03, 2),
            expectedBy: new Date(Date.now() + 75 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
            note: "Trim into strength."
          }
        : null
  };
}

function buildFactors(rsiVal, vol, regime, annualReturn, scannedNews) {
  return [
    { label: "Trend structure", score: round(annualReturn * 80, 1), detail: "Price trend slope and EMA structure." },
    { label: "Momentum", score: round((rsiVal - 50) * 1.8, 1), detail: "RSI and medium-term movement." },
    { label: "News sentiment", score: round(clamp(scannedNews * 1.2, -100, 100), 1), detail: `${Math.max(0, scannedNews)} headlines scanned.` },
    { label: "Market regime", score: round(regime * 100, 1), detail: "Regional benchmark direction." },
    { label: "Risk profile", score: round(-vol * 100, 1), detail: "Annualized volatility penalty." }
  ];
}

async function analyzeSymbol(symbol) {
  const cleaned = sanitizeSymbol(symbol);
  if (!cleaned) {
    const err = new Error("Please provide a valid ticker symbol.");
    err.statusCode = 400;
    throw err;
  }

  const hint = FALLBACK_UNIVERSE.find((x) => x.symbol === cleaned) || {
    symbol: cleaned,
    name: cleaned,
    exchange: "",
    currency: inferCurrency(cleaned),
    region: inferRegion(cleaned, "")
  };

  let chart;
  try {
    const chartPayload = await fetchYahooChart(cleaned, "2y", "1d");
    chart = parseChart(chartPayload, cleaned);
  } catch (error) {
    chart = null;
  }

  if (!chart || chart.points.length < 90) {
    const err = new Error("Live data is currently unavailable for this ticker.");
    err.statusCode = 503;
    throw err;
  }

  const closes = chart.points.map((p) => p.close);
  const latest = closes[closes.length - 1];
  const ema21 = ema(closes, 21) || latest;
  const ema55 = ema(closes, 55) || latest;
  const momentum = closes.length > 63 ? closes[closes.length - 1] / closes[closes.length - 63] - 1 : 0;
  const vol = clamp(annualizedVolatility(closes), 0.1, 1.0);
  const rsiVal = clamp(rsi(closes, 14), 0, 100);

  let quote = null;
  let news = [];
  let regime = 0;
  const warnings = [];

  try {
    quote = await fetchYahooQuote(cleaned);
  } catch {
    warnings.push("Quote snapshot unavailable");
  }
  try {
    const searchPayload = await fetchYahooSearch(cleaned, hint.region || "ALL", true);
    news = Array.isArray(searchPayload.news) ? searchPayload.news.slice(0, 8) : [];
  } catch {
    warnings.push("News feed unavailable");
  }
  try {
    regime = await benchmarkReturn(hint.region || "US");
  } catch {
    warnings.push("Benchmark regime unavailable");
  }

  const valuationSignal = quote && Number.isFinite(quote.forwardPE) ? (quote.forwardPE < 20 ? 0.04 : quote.forwardPE > 35 ? -0.04 : 0) : 0;
  const annualReturn = clamp(0.04 + ((latest - ema55) / ema55) * 0.4 + momentum * 0.7 + regime * 0.3 + valuationSignal + (rsiVal < 35 ? 0.05 : rsiVal > 70 ? -0.05 : 0), -0.45, 0.85);

  const currentPrice = Number.isFinite(quote?.regularMarketPrice) && quote.regularMarketPrice > 0 ? quote.regularMarketPrice : chart.regularMarketPrice || latest;
  const predictions = HORIZONS.map((months) => projectPrice(currentPrice, annualReturn, vol, months));
  const advice = buildAdvice(currentPrice, predictions);

  return {
    symbol: cleaned,
    name: quote?.name || hint.name || cleaned,
    exchange: quote?.exchange || chart.exchangeName || hint.exchange || "",
    region: inferRegion(cleaned, quote?.exchange || chart.exchangeName),
    currency: quote?.currency || chart.currency || hint.currency || inferCurrency(cleaned),
    asOf: new Date().toISOString(),
    dataMode: warnings.length ? "live-partial" : "live",
    warning: warnings.length ? warnings.join("; ") : null,
    currentPrice: round(currentPrice, 2),
    predictions,
    advice,
    factors: buildFactors(rsiVal, vol, regime, annualReturn, news.length),
    news,
    diagnostics: {
      expectedAnnualReturnPct: round(annualReturn * 100, 2),
      annualVolatilityPct: round(vol * 100, 2),
      rsi: round(rsiVal, 2),
      dataPoints: closes.length
    }
  };
}

module.exports = {
  FALLBACK_UNIVERSE,
  SEARCH_ALIASES,
  normalizeMarket,
  searchFallback,
  fetchYahooSearch,
  mergeSuggestions(primary, secondary, max = 60) {
    const merged = [];
    const seen = new Set();
    for (const item of [...primary, ...secondary]) {
      const n = normalizeTicker(item);
      if (!n) continue;
      if (seen.has(n.symbol)) continue;
      seen.add(n.symbol);
      merged.push(n);
      if (merged.length >= max) break;
    }
    return merged;
  },
  analyzeSymbol
};
