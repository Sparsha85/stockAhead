"use strict";

const fs = require("fs/promises");
const http = require("http");
const https = require("https");
const path = require("path");
const { URL } = require("url");

const HOST = "0.0.0.0";
const PORT = Number(process.env.PORT || 4173);
const PUBLIC_DIR = path.join(__dirname, "public");
const CACHE_DIR = path.join(__dirname, ".cache", "analysis");
const MS_PER_DAY = 24 * 60 * 60 * 1000;
const TRADING_DAYS = 252;
const HORIZONS = [3, 6, 9, 12];
const YAHOO_HOSTS = ["query1.finance.yahoo.com", "query2.finance.yahoo.com"];
const SUPPORTED_MARKETS = ["ALL", "US", "EUROPE", "INDIA", "JAPAN"];
const MARKET_SEARCH_REGIONS = {
  ALL: ["US", "IN", "GB", "DE", "JP"],
  US: ["US"],
  EUROPE: ["GB", "DE", "FR", "IT"],
  INDIA: ["IN"],
  JAPAN: ["JP"]
};

const CONTENT_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png"
};

const REGION_BENCHMARKS = {
  US: ["^GSPC", "^IXIC", "^DJI"],
  EUROPE: ["^STOXX50E", "^FTSE", "^GDAXI"],
  INDIA: ["^NSEI", "^BSESN"],
  JAPAN: ["^N225", "^TOPX"]
};

const POSITIVE_NEWS_WORDS = [
  "beat",
  "growth",
  "surge",
  "bullish",
  "strong",
  "expands",
  "upgrade",
  "record",
  "outperform",
  "profit",
  "acquire",
  "approval",
  "optimistic",
  "improves"
];

const NEGATIVE_NEWS_WORDS = [
  "miss",
  "drop",
  "weak",
  "bearish",
  "downgrade",
  "lawsuit",
  "investigation",
  "cuts",
  "warning",
  "decline",
  "loss",
  "recession",
  "default",
  "volatility"
];

const FALLBACK_UNIVERSE = [
  { symbol: "^GSPC", name: "S&P 500", exchange: "INDEX", region: "US", currency: "USD", type: "INDEX" },
  { symbol: "^IXIC", name: "Nasdaq Composite", exchange: "INDEX", region: "US", currency: "USD", type: "INDEX" },
  { symbol: "^DJI", name: "Dow Jones Industrial Average", exchange: "INDEX", region: "US", currency: "USD", type: "INDEX" },
  { symbol: "^RUT", name: "Russell 2000", exchange: "INDEX", region: "US", currency: "USD", type: "INDEX" },
  { symbol: "^VIX", name: "CBOE Volatility Index", exchange: "INDEX", region: "US", currency: "USD", type: "INDEX" },
  { symbol: "^STOXX50E", name: "EURO STOXX 50", exchange: "INDEX", region: "EUROPE", currency: "EUR", type: "INDEX" },
  { symbol: "^FTSE", name: "FTSE 100", exchange: "INDEX", region: "EUROPE", currency: "GBP", type: "INDEX" },
  { symbol: "^GDAXI", name: "DAX", exchange: "INDEX", region: "EUROPE", currency: "EUR", type: "INDEX" },
  { symbol: "^FCHI", name: "CAC 40", exchange: "INDEX", region: "EUROPE", currency: "EUR", type: "INDEX" },
  { symbol: "^AEX", name: "AEX Index", exchange: "INDEX", region: "EUROPE", currency: "EUR", type: "INDEX" },
  { symbol: "^NSEI", name: "NIFTY 50", exchange: "INDEX", region: "INDIA", currency: "INR", type: "INDEX" },
  { symbol: "^BSESN", name: "SENSEX", exchange: "INDEX", region: "INDIA", currency: "INR", type: "INDEX" },
  { symbol: "^NSEBANK", name: "NIFTY Bank", exchange: "INDEX", region: "INDIA", currency: "INR", type: "INDEX" },
  { symbol: "^N225", name: "Nikkei 225", exchange: "INDEX", region: "JAPAN", currency: "JPY", type: "INDEX" },
  { symbol: "^TOPX", name: "TOPIX", exchange: "INDEX", region: "JAPAN", currency: "JPY", type: "INDEX" },
  { symbol: "AAPL", name: "Apple Inc.", exchange: "NASDAQ", region: "US", currency: "USD", type: "EQUITY" },
  { symbol: "MSFT", name: "Microsoft Corporation", exchange: "NASDAQ", region: "US", currency: "USD", type: "EQUITY" },
  { symbol: "NVDA", name: "NVIDIA Corporation", exchange: "NASDAQ", region: "US", currency: "USD", type: "EQUITY" },
  { symbol: "AMZN", name: "Amazon.com, Inc.", exchange: "NASDAQ", region: "US", currency: "USD", type: "EQUITY" },
  { symbol: "GOOGL", name: "Alphabet Inc.", exchange: "NASDAQ", region: "US", currency: "USD", type: "EQUITY" },
  { symbol: "META", name: "Meta Platforms, Inc.", exchange: "NASDAQ", region: "US", currency: "USD", type: "EQUITY" },
  { symbol: "TSLA", name: "Tesla, Inc.", exchange: "NASDAQ", region: "US", currency: "USD", type: "EQUITY" },
  { symbol: "AMD", name: "Advanced Micro Devices, Inc.", exchange: "NASDAQ", region: "US", currency: "USD", type: "EQUITY" },
  { symbol: "NFLX", name: "Netflix, Inc.", exchange: "NASDAQ", region: "US", currency: "USD", type: "EQUITY" },
  { symbol: "ADBE", name: "Adobe Inc.", exchange: "NASDAQ", region: "US", currency: "USD", type: "EQUITY" },
  { symbol: "ORCL", name: "Oracle Corporation", exchange: "NYSE", region: "US", currency: "USD", type: "EQUITY" },
  { symbol: "JPM", name: "JPMorgan Chase & Co.", exchange: "NYSE", region: "US", currency: "USD", type: "EQUITY" },
  { symbol: "V", name: "Visa Inc.", exchange: "NYSE", region: "US", currency: "USD", type: "EQUITY" },
  { symbol: "MA", name: "Mastercard Incorporated", exchange: "NYSE", region: "US", currency: "USD", type: "EQUITY" },
  { symbol: "BRK-B", name: "Berkshire Hathaway Inc.", exchange: "NYSE", region: "US", currency: "USD", type: "EQUITY" },
  { symbol: "XOM", name: "Exxon Mobil Corporation", exchange: "NYSE", region: "US", currency: "USD", type: "EQUITY" },
  { symbol: "UNH", name: "UnitedHealth Group Incorporated", exchange: "NYSE", region: "US", currency: "USD", type: "EQUITY" },
  { symbol: "JNJ", name: "Johnson & Johnson", exchange: "NYSE", region: "US", currency: "USD", type: "EQUITY" },
  { symbol: "PG", name: "Procter & Gamble Company", exchange: "NYSE", region: "US", currency: "USD", type: "EQUITY" },
  { symbol: "QQQ", name: "Invesco QQQ Trust", exchange: "NASDAQ", region: "US", currency: "USD", type: "ETF" },
  { symbol: "SPY", name: "SPDR S&P 500 ETF Trust", exchange: "NYSEARCA", region: "US", currency: "USD", type: "ETF" },
  { symbol: "ASML.AS", name: "ASML Holding N.V.", exchange: "EURONEXT", region: "EUROPE", currency: "EUR", type: "EQUITY" },
  { symbol: "SAP.DE", name: "SAP SE", exchange: "XETRA", region: "EUROPE", currency: "EUR", type: "EQUITY" },
  { symbol: "SIE.DE", name: "Siemens AG", exchange: "XETRA", region: "EUROPE", currency: "EUR", type: "EQUITY" },
  { symbol: "MC.PA", name: "LVMH Moet Hennessy Louis Vuitton SE", exchange: "EURONEXT", region: "EUROPE", currency: "EUR", type: "EQUITY" },
  { symbol: "GLE.PA", name: "Societe Generale (SocGen)", exchange: "EURONEXT", region: "EUROPE", currency: "EUR", type: "EQUITY" },
  { symbol: "OR.PA", name: "L'Oreal S.A.", exchange: "EURONEXT", region: "EUROPE", currency: "EUR", type: "EQUITY" },
  { symbol: "AIR.PA", name: "Airbus SE", exchange: "EURONEXT", region: "EUROPE", currency: "EUR", type: "EQUITY" },
  { symbol: "SHEL.L", name: "Shell plc", exchange: "LSE", region: "EUROPE", currency: "GBP", type: "EQUITY" },
  { symbol: "AZN.L", name: "AstraZeneca PLC", exchange: "LSE", region: "EUROPE", currency: "GBP", type: "EQUITY" },
  { symbol: "HSBA.L", name: "HSBC Holdings plc", exchange: "LSE", region: "EUROPE", currency: "GBP", type: "EQUITY" },
  { symbol: "NOVN.SW", name: "Novartis AG", exchange: "SIX", region: "EUROPE", currency: "CHF", type: "EQUITY" },
  { symbol: "RELIANCE.NS", name: "Reliance Industries Limited", exchange: "NSE", region: "INDIA", currency: "INR", type: "EQUITY" },
  { symbol: "TCS.NS", name: "Tata Consultancy Services Limited", exchange: "NSE", region: "INDIA", currency: "INR", type: "EQUITY" },
  { symbol: "INFY.NS", name: "Infosys Limited", exchange: "NSE", region: "INDIA", currency: "INR", type: "EQUITY" },
  { symbol: "HDFCBANK.NS", name: "HDFC Bank Limited", exchange: "NSE", region: "INDIA", currency: "INR", type: "EQUITY" },
  { symbol: "ICICIBANK.NS", name: "ICICI Bank Limited", exchange: "NSE", region: "INDIA", currency: "INR", type: "EQUITY" },
  { symbol: "BHARTIARTL.NS", name: "Bharti Airtel Limited", exchange: "NSE", region: "INDIA", currency: "INR", type: "EQUITY" },
  { symbol: "SBIN.NS", name: "State Bank of India", exchange: "NSE", region: "INDIA", currency: "INR", type: "EQUITY" },
  { symbol: "LT.NS", name: "Larsen & Toubro Limited", exchange: "NSE", region: "INDIA", currency: "INR", type: "EQUITY" },
  { symbol: "ITC.NS", name: "ITC Limited", exchange: "NSE", region: "INDIA", currency: "INR", type: "EQUITY" },
  { symbol: "HINDUNILVR.NS", name: "Hindustan Unilever Limited", exchange: "NSE", region: "INDIA", currency: "INR", type: "EQUITY" },
  { symbol: "7203.T", name: "Toyota Motor Corporation", exchange: "TSE", region: "JAPAN", currency: "JPY", type: "EQUITY" },
  { symbol: "6758.T", name: "Sony Group Corporation", exchange: "TSE", region: "JAPAN", currency: "JPY", type: "EQUITY" },
  { symbol: "9984.T", name: "SoftBank Group Corp.", exchange: "TSE", region: "JAPAN", currency: "JPY", type: "EQUITY" },
  { symbol: "8306.T", name: "Mitsubishi UFJ Financial Group, Inc.", exchange: "TSE", region: "JAPAN", currency: "JPY", type: "EQUITY" },
  { symbol: "8035.T", name: "Tokyo Electron Limited", exchange: "TSE", region: "JAPAN", currency: "JPY", type: "EQUITY" },
  { symbol: "6861.T", name: "Keyence Corporation", exchange: "TSE", region: "JAPAN", currency: "JPY", type: "EQUITY" }
];

const SEARCH_ALIASES = {
  SOCGEN: "GLE.PA",
  "SOCIETE GENERALE": "GLE.PA",
  SBI: "SBIN.NS",
  HDFC: "HDFCBANK.NS",
  ICICI: "ICICIBANK.NS",
  NIFTY: "^NSEI",
  SENSEX: "^BSESN"
};

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store"
  });
  res.end(body);
}

function sendText(res, statusCode, text, contentType = "text/plain; charset=utf-8") {
  res.writeHead(statusCode, {
    "Content-Type": contentType,
    "Content-Length": Buffer.byteLength(text),
    "Cache-Control": "no-store"
  });
  res.end(text);
}

async function serveStatic(pathname, res) {
  const safePath = pathname === "/" ? "/index.html" : pathname;
  const normalized = path
    .normalize(safePath)
    .replace(/^([/\\])+/, "")
    .replace(/^(\.\.(\/|\\|$))+/, "");
  const filePath = path.join(PUBLIC_DIR, normalized);

  if (!filePath.startsWith(PUBLIC_DIR)) {
    sendText(res, 403, "Forbidden");
    return;
  }

  try {
    const data = await fs.readFile(filePath);
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      "Content-Type": CONTENT_TYPES[ext] || "application/octet-stream",
      "Cache-Control": ext === ".html" ? "no-cache" : "public, max-age=300"
    });
    res.end(data);
  } catch (error) {
    if (error && error.code === "ENOENT") {
      sendText(res, 404, "Not found");
      return;
    }
    sendText(res, 500, "Unable to load file");
  }
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function round(value, digits = 2) {
  if (!Number.isFinite(value)) return null;
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function mean(values) {
  if (!Array.isArray(values) || values.length === 0) return 0;
  return values.reduce((acc, value) => acc + value, 0) / values.length;
}

function inferRegion(symbol, exchange) {
  if (symbol === "^NSEI" || symbol === "^BSESN" || symbol === "^NSEBANK") return "INDIA";
  if (symbol === "^N225" || symbol === "^TOPX") return "JAPAN";
  if (symbol === "^STOXX50E" || symbol === "^FTSE" || symbol === "^GDAXI" || symbol === "^FCHI" || symbol === "^AEX") {
    return "EUROPE";
  }
  if (symbol.includes(".NS") || symbol.includes(".BO")) return "INDIA";
  if (symbol.endsWith(".T")) return "JAPAN";
  if (symbol.match(/\.(PA|DE|AS|L|MI|MC|SW)$/)) return "EUROPE";

  const exchangeUpper = String(exchange || "").toUpperCase();
  if (exchangeUpper.includes("NSE") || exchangeUpper.includes("BSE")) return "INDIA";
  if (exchangeUpper.includes("TOKYO") || exchangeUpper.includes("TSE")) return "JAPAN";
  if (exchangeUpper.includes("EURONEXT") || exchangeUpper.includes("XETRA") || exchangeUpper.includes("LSE")) {
    return "EUROPE";
  }
  return "US";
}

function inferCurrency(symbol) {
  if (symbol === "^NSEI" || symbol === "^BSESN" || symbol === "^NSEBANK") return "INR";
  if (symbol === "^N225" || symbol === "^TOPX") return "JPY";
  if (symbol === "^FTSE") return "GBP";
  if (symbol.match(/\.(NS|BO)$/)) return "INR";
  if (symbol.endsWith(".T")) return "JPY";
  if (symbol.endsWith(".L")) return "GBP";
  if (symbol.endsWith(".SW")) return "CHF";
  if (symbol.match(/\.(PA|DE|AS|MI|MC)$/)) return "EUR";
  return "USD";
}

function sanitizeSymbol(symbol) {
  if (!symbol) return "";
  const cleaned = symbol.trim().toUpperCase();
  return /^[A-Z0-9^.\-=]{1,20}$/.test(cleaned) ? cleaned : "";
}

async function ensureCacheDir() {
  await fs.mkdir(CACHE_DIR, { recursive: true });
}

function cacheFile(symbol) {
  const safe = sanitizeSymbol(symbol) || "UNKNOWN";
  return path.join(CACHE_DIR, `${safe}.json`);
}

async function saveCachedAnalysis(symbol, payload) {
  try {
    await ensureCacheDir();
    await fs.writeFile(
      cacheFile(symbol),
      JSON.stringify({
        cachedAt: new Date().toISOString(),
        payload
      }),
      "utf8"
    );
  } catch (error) {
    return;
  }
}

async function loadCachedAnalysis(symbol) {
  try {
    const raw = await fs.readFile(cacheFile(symbol), "utf8");
    const record = JSON.parse(raw);
    if (!record || typeof record !== "object" || !record.payload || typeof record.payload !== "object") {
      return null;
    }
    const payload = record.payload;
    payload.dataMode = "cached-stale";
    const staleNote = `Live data unavailable. Showing cached analysis from ${record.cachedAt}.`;
    payload.warning = payload.warning ? `${staleNote} ${payload.warning}` : staleNote;
    return payload;
  } catch (error) {
    return null;
  }
}

function normalizeMarket(market) {
  const candidate = String(market || "ALL")
    .trim()
    .toUpperCase();
  return SUPPORTED_MARKETS.includes(candidate) ? candidate : "ALL";
}

function normalizeTicker(entry) {
  if (!entry || !entry.symbol) return null;
  const symbol = sanitizeSymbol(entry.symbol);
  if (!symbol) return null;

  const exchange = entry.exchange || entry.exchDisp || entry.fullExchangeName || "";
  const name = entry.name || entry.longname || entry.shortname || symbol;
  const type = entry.type || entry.quoteType || "EQUITY";
  const region = entry.region || inferRegion(symbol, exchange);
  const currency = entry.currency || inferCurrency(symbol);

  return { symbol, name, exchange, region, currency, type };
}

function fallbackPool(market = "ALL") {
  if (market === "ALL") return FALLBACK_UNIVERSE;
  return FALLBACK_UNIVERSE.filter((entry) => entry.region === market);
}

function balancedFallback(limit = 48) {
  const buckets = {
    US: FALLBACK_UNIVERSE.filter((entry) => entry.region === "US"),
    EUROPE: FALLBACK_UNIVERSE.filter((entry) => entry.region === "EUROPE"),
    INDIA: FALLBACK_UNIVERSE.filter((entry) => entry.region === "INDIA"),
    JAPAN: FALLBACK_UNIVERSE.filter((entry) => entry.region === "JAPAN")
  };
  const order = ["US", "EUROPE", "INDIA", "JAPAN"];
  const indices = { US: 0, EUROPE: 0, INDIA: 0, JAPAN: 0 };
  const out = [];

  while (out.length < limit) {
    let progressed = false;
    for (const region of order) {
      const regionItems = buckets[region];
      const index = indices[region];
      if (index < regionItems.length) {
        out.push(regionItems[index]);
        indices[region] += 1;
        progressed = true;
        if (out.length >= limit) break;
      }
    }
    if (!progressed) break;
  }
  return out;
}

function searchFallback(query, market = "ALL") {
  const pool = fallbackPool(market);
  const aliasSymbol = SEARCH_ALIASES[String(query || "").trim().toUpperCase()] || "";
  const aliasItem = aliasSymbol ? FALLBACK_UNIVERSE.find((entry) => entry.symbol === aliasSymbol) : null;
  if (!query) {
    return market === "ALL" ? balancedFallback(48) : pool.slice(0, 48);
  }
  const q = query.toLowerCase();
  const matches = pool.filter((entry) => entry.symbol.toLowerCase().includes(q) || entry.name.toLowerCase().includes(q));
  if (aliasItem && !matches.some((entry) => entry.symbol === aliasItem.symbol)) {
    matches.unshift(aliasItem);
  }
  return matches.slice(0, 60);
}

function mergeSuggestions(primary, secondary, max = 40) {
  const merged = [];
  const seen = new Set();

  for (const item of [...primary, ...secondary]) {
    const normalized = normalizeTicker(item);
    if (!normalized) continue;
    if (seen.has(normalized.symbol)) continue;
    seen.add(normalized.symbol);
    merged.push(normalized);
    if (merged.length >= max) break;
  }
  return merged;
}

function requestJson(urlString, timeoutMs = 9000) {
  return new Promise((resolve, reject) => {
    let timedOut = false;
    const request = https.get(
      urlString,
      {
        headers: {
          "User-Agent": "Mozilla/5.0 StockAhead/1.0",
          Accept: "application/json",
          "Accept-Encoding": "identity"
        }
      },
      (response) => {
        const chunks = [];
        response.on("data", (chunk) => chunks.push(chunk));
        response.on("end", () => {
          if (timedOut) return;
          const body = Buffer.concat(chunks).toString("utf8");
          const statusCode = response.statusCode || 500;

          if (statusCode < 200 || statusCode >= 300) {
            reject(new Error(`Upstream status ${statusCode}`));
            return;
          }
          try {
            resolve(JSON.parse(body));
          } catch (error) {
            reject(new Error("Invalid JSON from upstream"));
          }
        });
      }
    );

    request.setTimeout(timeoutMs, () => {
      timedOut = true;
      request.destroy(new Error("Request timeout"));
      reject(new Error("Request timeout"));
    });

    request.on("error", (error) => {
      if (timedOut) return;
      reject(error);
    });
  });
}

async function requestYahooJson(pathname, params, timeoutMs = 11000) {
  let lastError = null;
  for (const host of YAHOO_HOSTS) {
    const endpoint = new URL(`https://${host}${pathname}`);
    for (const [key, value] of Object.entries(params || {})) {
      endpoint.searchParams.set(key, value);
    }
    try {
      return await requestJson(endpoint.toString(), timeoutMs);
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError || new Error("Yahoo request failed");
}

async function fetchYahooSearchOnce(query, regionCode, includeNews) {
  return requestYahooJson(
    "/v1/finance/search",
    {
      q: query,
      quotesCount: "35",
      newsCount: includeNews ? "20" : "0",
      enableFuzzyQuery: "true",
      lang: "en-US",
      region: regionCode
    },
    11000
  );
}

async function fetchYahooSearch(query, market = "ALL", includeNews = true) {
  const selectedMarket = normalizeMarket(market);
  const regionCodes = MARKET_SEARCH_REGIONS[selectedMarket] || MARKET_SEARCH_REGIONS.ALL;

  const responses = await Promise.all(
    regionCodes.map((regionCode, index) => fetchYahooSearchOnce(query, regionCode, includeNews && index === 0))
  );
  const quotes = [];
  const news = [];
  for (const payload of responses) {
    if (Array.isArray(payload.quotes)) quotes.push(...payload.quotes);
    if (Array.isArray(payload.news)) news.push(...payload.news);
  }

  return {
    quotes: quotes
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
    news
      .map((item) => ({
        title: String(item.title || "").trim(),
        publisher: String(item.publisher || ""),
        link: item.link || item.url || "",
        publishedAt: Number.isFinite(item.providerPublishTime) ? new Date(item.providerPublishTime * 1000).toISOString() : null
      }))
      .filter((item) => item.title.length > 0)
  };
}

async function fetchYahooQuote(symbol) {
  const payload = await requestYahooJson("/v7/finance/quote", { symbols: symbol }, 11000);
  const raw = payload && payload.quoteResponse && Array.isArray(payload.quoteResponse.result) ? payload.quoteResponse.result[0] : null;
  if (!raw) return null;

  return {
    symbol: sanitizeSymbol(raw.symbol || symbol) || symbol,
    name: raw.longName || raw.shortName || symbol,
    exchange: raw.fullExchangeName || raw.exchange || "",
    currency: raw.currency || inferCurrency(symbol),
    regularMarketPrice: Number(raw.regularMarketPrice),
    marketCap: Number(raw.marketCap),
    trailingPE: Number(raw.trailingPE),
    forwardPE: Number(raw.forwardPE),
    priceToBook: Number(raw.priceToBook),
    fiftyTwoWeekHigh: Number(raw.fiftyTwoWeekHigh),
    fiftyTwoWeekLow: Number(raw.fiftyTwoWeekLow),
    averageAnalystRating: raw.averageAnalystRating || null
  };
}

async function fetchYahooChart(symbol, range = "2y", interval = "1d") {
  return requestYahooJson(
    `/v8/finance/chart/${encodeURIComponent(symbol)}`,
    {
      range,
      interval,
      includePrePost: "false",
      events: "div,split"
    },
    11000
  );
}

function parseChartPayload(symbol, payload) {
  const result = payload && payload.chart && Array.isArray(payload.chart.result) ? payload.chart.result[0] : null;
  if (!result) return null;

  const timestamps = Array.isArray(result.timestamp) ? result.timestamp : [];
  const quote = result.indicators && Array.isArray(result.indicators.quote) ? result.indicators.quote[0] : null;
  const closes = quote && Array.isArray(quote.close) ? quote.close : [];
  const opens = quote && Array.isArray(quote.open) ? quote.open : [];
  const highs = quote && Array.isArray(quote.high) ? quote.high : [];
  const lows = quote && Array.isArray(quote.low) ? quote.low : [];
  const volumes = quote && Array.isArray(quote.volume) ? quote.volume : [];

  const points = [];
  for (let index = 0; index < timestamps.length; index += 1) {
    const close = Number(closes[index]);
    if (!Number.isFinite(close) || close <= 0) continue;
    points.push({
      date: new Date(timestamps[index] * 1000).toISOString().slice(0, 10),
      open: Number.isFinite(opens[index]) ? Number(opens[index]) : close,
      high: Number.isFinite(highs[index]) ? Number(highs[index]) : close,
      low: Number.isFinite(lows[index]) ? Number(lows[index]) : close,
      close,
      volume: Number.isFinite(volumes[index]) ? Number(volumes[index]) : 0
    });
  }

  const meta = result.meta || {};
  return {
    symbol: sanitizeSymbol(meta.symbol || symbol) || symbol,
    exchangeName: meta.exchangeName || "",
    instrumentType: meta.instrumentType || "",
    currency: meta.currency || inferCurrency(symbol),
    regularMarketPrice: Number(meta.regularMarketPrice),
    points
  };
}

function dailyReturns(closes) {
  const values = [];
  for (let index = 1; index < closes.length; index += 1) {
    const prev = closes[index - 1];
    const next = closes[index];
    if (prev <= 0 || next <= 0) continue;
    values.push(Math.log(next / prev));
  }
  return values;
}

function sma(values, period) {
  if (values.length < period) return null;
  let sum = 0;
  for (let index = values.length - period; index < values.length; index += 1) {
    sum += values[index];
  }
  return sum / period;
}

function ema(values, period) {
  if (!values.length) return null;
  const alpha = 2 / (period + 1);
  let emaValue = values[0];
  for (let index = 1; index < values.length; index += 1) {
    emaValue = alpha * values[index] + (1 - alpha) * emaValue;
  }
  return emaValue;
}

function rsi(values, period = 14) {
  if (values.length <= period + 1) return 50;
  let gains = 0;
  let losses = 0;
  for (let index = values.length - period; index < values.length; index += 1) {
    const delta = values[index] - values[index - 1];
    if (delta >= 0) gains += delta;
    else losses -= delta;
  }
  if (losses === 0) return 100;
  const relativeStrength = gains / losses;
  return 100 - 100 / (1 + relativeStrength);
}

function annualizedVolatility(closes) {
  const returns = dailyReturns(closes);
  if (returns.length < 20) return 0.28;
  const avg = mean(returns);
  const variance = mean(returns.map((item) => (item - avg) ** 2));
  return Math.sqrt(variance) * Math.sqrt(TRADING_DAYS);
}

function trendSlope(closes, lookback = 120) {
  if (closes.length < lookback) return 0;
  const values = closes.slice(closes.length - lookback).map((value) => Math.log(value));
  const n = values.length;
  const xAvg = (n - 1) / 2;
  const yAvg = mean(values);
  let numerator = 0;
  let denominator = 0;
  for (let index = 0; index < n; index += 1) {
    const x = index - xAvg;
    numerator += x * (values[index] - yAvg);
    denominator += x ** 2;
  }
  if (!denominator) return 0;
  return (numerator / denominator) * TRADING_DAYS;
}

function quantile(values, q) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const position = clamp(q, 0, 1) * (sorted.length - 1);
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  if (lower === upper) return sorted[lower];
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (position - lower);
}

function scoreHeadline(headline) {
  const text = headline.toLowerCase();
  let score = 0;

  for (const word of POSITIVE_NEWS_WORDS) {
    if (text.includes(word)) score += 1;
  }
  for (const word of NEGATIVE_NEWS_WORDS) {
    if (text.includes(word)) score -= 1;
  }

  return clamp(score / 4, -1, 1);
}

function analyzeNews(newsItems) {
  const scored = newsItems.slice(0, 40).map((item) => {
    const sentimentScore = scoreHeadline(item.title || "");
    return {
      ...item,
      score: sentimentScore
    };
  });
  if (!scored.length) {
    return { sentiment: 0, scanned: 0, topHeadlines: [] };
  }

  const aggregate = mean(scored.map((item) => item.score));
  return {
    sentiment: clamp(aggregate, -1, 1),
    scanned: scored.length,
    topHeadlines: scored
      .slice()
      .sort((a, b) => Math.abs(b.score) - Math.abs(a.score))
      .slice(0, 8)
  };
}

function computeTechnicalSnapshot(closes) {
  const latest = closes[closes.length - 1];
  const ema21 = ema(closes, 21) || latest;
  const ema55 = ema(closes, 55) || latest;
  const ema144 = ema(closes, 144) || ema55;
  const sma20 = sma(closes, 20) || latest;
  const volatility = annualizedVolatility(closes);
  const rsiValue = rsi(closes, 14);

  const ret63 = closes.length > 63 ? closes[closes.length - 1] / closes[closes.length - 63] - 1 : 0;
  const ret126 = closes.length > 126 ? closes[closes.length - 1] / closes[closes.length - 126] - 1 : ret63;
  const regressionTrend = trendSlope(closes, 120);

  const trendScore =
    ((latest - ema55) / ema55) * 2.2 +
    ((ema21 - ema55) / ema55) * 1.8 +
    ((ema55 - ema144) / ema144) * 1.2 +
    regressionTrend * 0.4;

  return {
    latest,
    ema21,
    ema55,
    ema144,
    sma20,
    volatility: clamp(volatility, 0.08, 1.2),
    rsi: clamp(rsiValue, 0, 100),
    momentum63: ret63,
    momentum126: ret126,
    trendScore,
    support: quantile(closes.slice(-90), 0.2) || latest * 0.95,
    resistance: quantile(closes.slice(-90), 0.8) || latest * 1.05
  };
}

function computeValuationSignal(quote) {
  if (!quote) return 0;
  const trailingPE = Number(quote.trailingPE);
  const forwardPE = Number(quote.forwardPE);
  const pb = Number(quote.priceToBook);
  let score = 0;

  if (Number.isFinite(forwardPE)) {
    if (forwardPE < 18) score += 0.06;
    if (forwardPE > 35) score -= 0.06;
  }
  if (Number.isFinite(trailingPE)) {
    if (trailingPE < 16) score += 0.05;
    if (trailingPE > 38) score -= 0.05;
  }
  if (Number.isFinite(pb) && pb > 12) score -= 0.03;
  return clamp(score, -0.12, 0.12);
}

async function benchmarkReturn(region) {
  const symbols = REGION_BENCHMARKS[region] || REGION_BENCHMARKS.US;
  const responses = await Promise.allSettled(symbols.map((symbol) => fetchYahooChart(symbol, "6mo", "1d")));
  const returns = [];

  for (const response of responses) {
    if (response.status !== "fulfilled") continue;
    const chart = parseChartPayload("INDEX", response.value);
    if (!chart || chart.points.length < 63) continue;
    const closes = chart.points.map((point) => point.close);
    const sixMonthReturn = closes[closes.length - 1] / closes[Math.max(0, closes.length - 63)] - 1;
    if (Number.isFinite(sixMonthReturn)) returns.push(sixMonthReturn);
  }

  return returns.length ? mean(returns) : 0;
}

function projectPrice(currentPrice, annualReturn, annualVolatility, months) {
  const years = months / 12;
  const drift = annualReturn - 0.5 * annualVolatility * annualVolatility;
  const expected = currentPrice * Math.exp(drift * years);
  const envelope = annualVolatility * Math.sqrt(years) * 0.85;
  const low = expected * Math.exp(-envelope);
  const high = expected * Math.exp(envelope);
  const targetDate = new Date(Date.now() + Math.round(years * 365) * MS_PER_DAY).toISOString().slice(0, 10);

  return {
    months,
    price: round(expected, 2),
    low: round(low, 2),
    high: round(high, 2),
    changePct: round((expected / currentPrice - 1) * 100, 2),
    targetDate
  };
}

function estimateTargetDate(currentPrice, targetPrice, annualReturn, annualVolatility, fallbackMonths) {
  const drift = annualReturn - 0.5 * annualVolatility * annualVolatility;
  let years = fallbackMonths / 12;

  if (Number.isFinite(drift) && Math.abs(drift) > 0.0001 && targetPrice > 0 && currentPrice > 0) {
    years = Math.log(targetPrice / currentPrice) / drift;
  }

  if (!Number.isFinite(years) || years < 0) years = fallbackMonths / 12;
  years = clamp(years, 15 / 365, 2);
  return new Date(Date.now() + Math.round(years * 365) * MS_PER_DAY).toISOString().slice(0, 10);
}

function actionBucket(prediction12m, trendScore, sentimentScore) {
  if (prediction12m >= 0.2 && trendScore > 0.03 && sentimentScore > -0.05) return "BUY";
  if (prediction12m >= 0.08 && trendScore > -0.01) return "HOLD";
  if (prediction12m >= -0.03) return "HOLD / PARTIAL SELL";
  if (prediction12m < -0.12 || trendScore < -0.08) return "SELL";
  return "PARTIAL SELL";
}

function buildAdvice(currentPrice, predictions, technicals, newsSentiment, annualReturn, annualVolatility) {
  const p3 = predictions.find((item) => item.months === 3);
  const p6 = predictions.find((item) => item.months === 6);
  const p9 = predictions.find((item) => item.months === 9);
  const p12 = predictions.find((item) => item.months === 12);
  const up12 = p12 ? p12.price / currentPrice - 1 : 0;
  const action = actionBucket(up12, technicals.trendScore, newsSentiment.sentiment);

  let holdDurationMonths = 6;
  if (p12 && p12.price >= Math.max(p3.price, p6.price, p9.price)) holdDurationMonths = 12;
  else if (p9 && p9.price >= Math.max(p3.price, p6.price)) holdDurationMonths = 9;
  else if (p6 && p6.price >= p3.price) holdDurationMonths = 6;
  else holdDurationMonths = 3;

  let rationale = "Signal mix is neutral. Manage position size and wait for cleaner trend confirmation.";
  let buyPlan = null;
  let sellPlan = null;

  if (action.startsWith("BUY")) {
    const buyTarget = Math.min(currentPrice * 0.99, technicals.support * 1.01);
    const sellTarget = Math.max(currentPrice * 1.12, p9 ? p9.price : currentPrice * 1.1);
    buyPlan = {
      targetPrice: round(buyTarget, 2),
      expectedBy: estimateTargetDate(currentPrice, buyTarget, annualReturn, annualVolatility, 2),
      note: "Scale in with 2-3 tranches near support."
    };
    sellPlan = {
      targetPrice: round(sellTarget, 2),
      expectedBy: estimateTargetDate(currentPrice, sellTarget, annualReturn, annualVolatility, 7),
      note: "Book partial profits into projected resistance."
    };
    rationale = "Trend, momentum, and sentiment are aligned enough to justify accumulation on pullbacks.";
  } else if (action === "HOLD") {
    const buyTarget = Math.min(currentPrice * 0.985, technicals.support * 1.02);
    const sellTarget = Math.max(currentPrice * 1.08, p6 ? p6.price : currentPrice * 1.06);
    buyPlan = {
      targetPrice: round(buyTarget, 2),
      expectedBy: estimateTargetDate(currentPrice, buyTarget, annualReturn, annualVolatility, 3),
      note: "Add only if price retests support with stable volume."
    };
    sellPlan = {
      targetPrice: round(sellTarget, 2),
      expectedBy: estimateTargetDate(currentPrice, sellTarget, annualReturn, annualVolatility, 6),
      note: "Take partial gains if price reaches this zone."
    };
    rationale = "Expected return remains positive but not high-conviction. Hold and rebalance opportunistically.";
  } else if (action.includes("PARTIAL")) {
    sellPlan = {
      targetPrice: round(Math.max(currentPrice * 1.02, technicals.resistance * 0.99), 2),
      expectedBy: estimateTargetDate(currentPrice, Math.max(currentPrice * 1.02, technicals.resistance * 0.99), annualReturn, annualVolatility, 2),
      note: "Trim 20-35% into strength and keep core exposure."
    };
    rationale = "Upside looks capped versus risk. Partial de-risking is preferred.";
    holdDurationMonths = 3;
  } else {
    sellPlan = {
      targetPrice: round(Math.max(currentPrice * 0.995, technicals.sma20 * 0.995), 2),
      expectedBy: estimateTargetDate(currentPrice, Math.max(currentPrice * 0.995, technicals.sma20 * 0.995), annualReturn, annualVolatility, 1),
      note: "Exit on any recovery bounce to protect downside."
    };
    rationale = "Negative trend and weak risk/reward favor capital preservation over holding.";
    holdDurationMonths = 1;
  }

  const confidence = clamp(
    Math.round(
      50 +
        Math.abs(technicals.trendScore) * 110 +
        Math.abs(newsSentiment.sentiment) * 12 -
        Math.max(0, (technicals.volatility - 0.35) * 30)
    ),
    35,
    88
  );
  const holdUntil = new Date(Date.now() + Math.round((holdDurationMonths / 12) * 365) * MS_PER_DAY).toISOString().slice(0, 10);

  return {
    action,
    confidence,
    rationale,
    holdDurationMonths,
    holdUntil,
    buyPlan,
    sellPlan
  };
}

function buildFactors(technicals, newsSentiment, marketRegime, valuationSignal, dataCount) {
  return [
    {
      label: "Trend structure",
      score: round(clamp(technicals.trendScore * 100, -100, 100), 1),
      detail: `EMA stack and regression trend over the last ${Math.min(120, dataCount)} sessions.`
    },
    {
      label: "Momentum",
      score: round(clamp((technicals.momentum63 * 0.7 + technicals.momentum126 * 0.3) * 100, -100, 100), 1),
      detail: "63-day and 126-day price acceleration."
    },
    {
      label: "News sentiment",
      score: round(newsSentiment.sentiment * 100, 1),
      detail: `${newsSentiment.scanned} recent headlines scored across bullish/bearish language.`
    },
    {
      label: "Market regime",
      score: round(marketRegime * 100, 1),
      detail: "Regional benchmark performance over roughly six months."
    },
    {
      label: "Valuation tilt",
      score: round(valuationSignal * 100, 1),
      detail: "Relative PE/PB snapshot where available."
    },
    {
      label: "Risk profile",
      score: round(-technicals.volatility * 100, 1),
      detail: "Annualized volatility penalty."
    }
  ];
}

function hashSymbol(symbol) {
  let hash = 2166136261;
  for (let index = 0; index < symbol.length; index += 1) {
    hash ^= symbol.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function fallbackPriceForCurrency(currency) {
  if (currency === "JPY") return 2200;
  if (currency === "INR") return 1200;
  if (currency === "EUR" || currency === "GBP" || currency === "CHF") return 110;
  return 95;
}

function buildProxyPoints(symbol, region, basePrice, sessions = 420) {
  const rand = syntheticRandom(hashSymbol(symbol));
  const vol = 0.007 + rand() * 0.015;
  const drift = (region === "US" || region === "EUROPE" ? 0.00018 : 0.00014) + (rand() - 0.5) * 0.0003;
  const points = [];
  const start = Date.now() - sessions * MS_PER_DAY;
  let close = Math.max(1, basePrice);
  for (let index = 0; index < sessions; index += 1) {
    const noise = (rand() - 0.5) * 2;
    close *= Math.exp(drift + noise * vol);
    close = Math.max(1, close);
    points.push({
      date: new Date(start + index * MS_PER_DAY).toISOString().slice(0, 10),
      open: close * (1 - vol * 0.25),
      high: close * (1 + vol * 0.6),
      low: close * (1 - vol * 0.7),
      close,
      volume: Math.round(250000 + rand() * 4000000)
    });
  }
  return points;
}

function syntheticRandom(seed) {
  let value = seed >>> 0;
  return () => {
    value += 0x6d2b79f5;
    let t = value;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildSyntheticChart(symbol, region) {
  const seed = hashSymbol(symbol);
  const rand = syntheticRandom(seed);
  const basePrice = 25 + rand() * 480 + (region === "JAPAN" ? 1600 : 0);
  const drift = (rand() - 0.45) * 0.0009;
  const vol = 0.008 + rand() * 0.02;
  const points = [];
  const start = Date.now() - 520 * MS_PER_DAY;
  let close = basePrice;

  for (let index = 0; index < 520; index += 1) {
    const noise = (rand() - 0.5) * 2;
    close *= Math.exp(drift + noise * vol);
    close = Math.max(2, close);
    points.push({
      date: new Date(start + index * MS_PER_DAY).toISOString().slice(0, 10),
      open: close * (1 - vol * 0.3),
      high: close * (1 + vol * 0.8),
      low: close * (1 - vol * 0.9),
      close,
      volume: Math.round(500000 + rand() * 9000000)
    });
  }

  return points;
}

function syntheticNews(symbol, name) {
  const now = Date.now();
  return [
    {
      title: `${name} strategy update points to margin expansion and stronger cash flow`,
      publisher: "Market Wire",
      link: "",
      publishedAt: new Date(now - 2 * MS_PER_DAY).toISOString()
    },
    {
      title: `${symbol} volatility rises as investors reassess medium-term growth guidance`,
      publisher: "Global Finance Desk",
      link: "",
      publishedAt: new Date(now - 4 * MS_PER_DAY).toISOString()
    },
    {
      title: `Analysts remain split on ${symbol} after latest industry demand signals`,
      publisher: "Street Lens",
      link: "",
      publishedAt: new Date(now - 6 * MS_PER_DAY).toISOString()
    },
    {
      title: `${name} supply chain outlook improves on easing logistics costs`,
      publisher: "Macro Pulse",
      link: "",
      publishedAt: new Date(now - 8 * MS_PER_DAY).toISOString()
    }
  ];
}

async function buildAnalysis(symbol) {
  const fallbackHint = FALLBACK_UNIVERSE.find((item) => item.symbol === symbol) || { symbol, name: symbol, exchange: "", currency: inferCurrency(symbol) };
  const region = fallbackHint.region || inferRegion(symbol, fallbackHint.exchange);
  let chart = null;
  try {
    const chartPayload = await fetchYahooChart(symbol, "2y", "1d");
    chart = parseChartPayload(symbol, chartPayload);
    if (!chart || chart.points.length < 90) throw new Error("Insufficient live chart history for this ticker.");
  } catch (error) {
    const cached = await loadCachedAnalysis(symbol);
    if (cached) return cached;
    const warnings = [`Live chart unavailable: ${error.message}`];
    let quote = {};
    let newsItems = [];
    let marketRegime = 0;

    try {
      quote = (await fetchYahooQuote(symbol)) || {};
    } catch (quoteError) {
      warnings.push("Quote snapshot unavailable");
    }

    try {
      const marketNews = SUPPORTED_MARKETS.includes(region) ? region : "ALL";
      const searchPayload = await fetchYahooSearch(symbol, marketNews, true);
      newsItems = Array.isArray(searchPayload.news) ? searchPayload.news : [];
    } catch (newsError) {
      warnings.push("News feed unavailable");
    }

    try {
      marketRegime = await benchmarkReturn(region);
    } catch (regimeError) {
      warnings.push("Benchmark regime unavailable");
    }

    const currency = quote.currency || fallbackHint.currency || inferCurrency(symbol);
    const quotePrice = Number(quote.regularMarketPrice);
    const basePrice = Number.isFinite(quotePrice) && quotePrice > 0 ? quotePrice : fallbackPriceForCurrency(currency);
    const points = buildProxyPoints(symbol, region, basePrice);
    quote.regularMarketPrice = basePrice;

    const output = buildModelOutput({
      symbol,
      name: quote.name || fallbackHint.name || symbol,
      exchange: quote.exchange || fallbackHint.exchange || "DEGRADED",
      currency,
      region,
      points,
      quote,
      newsItems,
      marketRegime,
      dataMode: "live-degraded",
      warning: warnings.join("; ")
    });
    await saveCachedAnalysis(symbol, output);
    return output;
  }

  const warnings = [];
  let quote = {};
  let newsItems = [];
  let marketRegime = 0;

  try {
    quote = (await fetchYahooQuote(symbol)) || {};
  } catch (error) {
    warnings.push("Quote snapshot unavailable");
  }

  try {
    const marketNews = SUPPORTED_MARKETS.includes(region) ? region : "ALL";
    const searchPayload = await fetchYahooSearch(symbol, marketNews, true);
    newsItems = Array.isArray(searchPayload.news) ? searchPayload.news : [];
  } catch (error) {
    warnings.push("News feed unavailable");
  }

  try {
    marketRegime = await benchmarkReturn(region);
  } catch (error) {
    warnings.push("Benchmark regime unavailable");
  }

  if (!Number.isFinite(Number(quote.regularMarketPrice))) {
    quote.regularMarketPrice = chart.regularMarketPrice;
  }

  const output = buildModelOutput({
    symbol,
    name: quote.name || fallbackHint.name || symbol,
    exchange: quote.exchange || chart.exchangeName || fallbackHint.exchange || "",
    currency: quote.currency || chart.currency || fallbackHint.currency || inferCurrency(symbol),
    region: inferRegion(symbol, quote.exchange || chart.exchangeName),
    points: chart.points,
    quote,
    newsItems,
    marketRegime,
    dataMode: warnings.length ? "live-partial" : "live",
    warning: warnings.length ? warnings.join("; ") : null
  });
  await saveCachedAnalysis(symbol, output);
  return output;
}

function buildModelOutput(input) {
  const closes = input.points.map((point) => point.close);
  const technicals = computeTechnicalSnapshot(closes);
  const newsSentiment = analyzeNews(input.newsItems);
  const valuationSignal = computeValuationSignal(input.quote);

  const momentumBlend = technicals.momentum63 * 0.65 + technicals.momentum126 * 0.35;
  const rsiOffset = technicals.rsi > 70 ? -0.06 : technicals.rsi < 35 ? 0.06 : 0;
  const annualReturn = clamp(
    0.04 +
      technicals.trendScore * 0.5 +
      momentumBlend * 0.75 +
      newsSentiment.sentiment * 0.1 +
      input.marketRegime * 0.35 +
      valuationSignal +
      rsiOffset,
    -0.45,
    0.85
  );

  const annualVolatility = clamp(technicals.volatility, 0.1, 1);
  const currentPrice = Number.isFinite(input.quote.regularMarketPrice) && input.quote.regularMarketPrice > 0 ? input.quote.regularMarketPrice : closes[closes.length - 1];
  const predictions = HORIZONS.map((months) => projectPrice(currentPrice, annualReturn, annualVolatility, months));
  const advice = buildAdvice(currentPrice, predictions, technicals, newsSentiment, annualReturn, annualVolatility);
  const factors = buildFactors(technicals, newsSentiment, input.marketRegime, valuationSignal, closes.length);

  return {
    symbol: input.symbol,
    name: input.name,
    exchange: input.exchange,
    region: input.region,
    currency: input.currency,
    asOf: new Date().toISOString(),
    dataMode: input.dataMode,
    warning: input.warning || null,
    currentPrice: round(currentPrice, 2),
    predictions,
    advice,
    factors,
    news: newsSentiment.topHeadlines,
    diagnostics: {
      expectedAnnualReturnPct: round(annualReturn * 100, 2),
      annualVolatilityPct: round(annualVolatility * 100, 2),
      rsi: round(technicals.rsi, 2),
      dataPoints: closes.length
    }
  };
}

async function handleSearch(reqUrl, res) {
  const query = String(reqUrl.searchParams.get("q") || "").trim();
  const market = normalizeMarket(reqUrl.searchParams.get("market"));
  const fallback = searchFallback(query, market);

  if (!query) {
    sendJson(res, 200, { query, market, results: fallback, source: "fallback" });
    return;
  }

  try {
    const upstream = await fetchYahooSearch(query, market, false);
    const merged = mergeSuggestions(upstream.quotes, fallback, 60);
    sendJson(res, 200, {
      query,
      market,
      results: merged,
      source: "live"
    });
  } catch (error) {
    sendJson(res, 200, {
      query,
      market,
      results: fallback,
      source: "fallback"
    });
  }
}

async function handleAnalyze(reqUrl, res) {
  const symbol = sanitizeSymbol(reqUrl.searchParams.get("symbol"));
  if (!symbol) {
    sendJson(res, 400, { error: "Please provide a valid ticker symbol." });
    return;
  }

  try {
    const payload = await buildAnalysis(symbol);
    sendJson(res, 200, payload);
  } catch (error) {
    sendJson(res, 503, {
      error: "Live data is currently unavailable for this ticker.",
      detail: error.message
    });
  }
}

const server = http.createServer(async (req, res) => {
  try {
    const requestUrl = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);

    if (req.method === "GET" && requestUrl.pathname === "/api/search") {
      await handleSearch(requestUrl, res);
      return;
    }

    if (req.method === "GET" && requestUrl.pathname === "/api/analyze") {
      await handleAnalyze(requestUrl, res);
      return;
    }

    if (req.method === "GET") {
      await serveStatic(requestUrl.pathname, res);
      return;
    }

    sendText(res, 405, "Method not allowed");
  } catch (error) {
    sendJson(res, 500, { error: "Unexpected server error", detail: error.message });
  }
});

server.listen(PORT, HOST, () => {
  // eslint-disable-next-line no-console
  console.log(`StockAhead listening on http://${HOST}:${PORT}`);
});
