#!/usr/bin/env python3
"""StockAhead Python server.

Serves:
- static frontend from ./public
- GET /api/search?q=...
- GET /api/analyze?symbol=...
"""

from __future__ import annotations

import json
import math
import mimetypes
import os
from pathlib import Path
import random
import re
import time
import urllib.error
import urllib.parse
import urllib.request
import ssl
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any

HOST = "0.0.0.0"
PORT = int(os.environ.get("PORT", "4173"))
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
PUBLIC_DIR = os.path.join(BASE_DIR, "public")
CACHE_DIR = os.path.join(BASE_DIR, ".cache", "analysis")
MS_PER_DAY = 24 * 60 * 60
TRADING_DAYS = 252
HORIZONS = (3, 6, 9, 12)
YAHOO_HOSTS = ("query1.finance.yahoo.com", "query2.finance.yahoo.com")
SUPPORTED_MARKETS = ("ALL", "US", "EUROPE", "INDIA", "JAPAN")
MARKET_SEARCH_REGIONS = {
    "ALL": ("US", "IN", "GB", "DE", "JP"),
    "US": ("US",),
    "EUROPE": ("GB", "DE", "FR", "IT"),
    "INDIA": ("IN",),
    "JAPAN": ("JP",),
}
PRIMARY_REGION_CODE = {
    "US": "US",
    "EUROPE": "GB",
    "INDIA": "IN",
    "JAPAN": "JP",
}

REGION_BENCHMARKS = {
    "US": ["^GSPC", "^IXIC", "^DJI"],
    "EUROPE": ["^STOXX50E", "^FTSE", "^GDAXI"],
    "INDIA": ["^NSEI", "^BSESN"],
    "JAPAN": ["^N225", "^TOPX"],
}

POSITIVE_NEWS_WORDS = {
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
    "improves",
}

NEGATIVE_NEWS_WORDS = {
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
    "volatility",
}

FALLBACK_UNIVERSE: list[dict[str, Any]] = [
    {"symbol": "^GSPC", "name": "S&P 500", "exchange": "INDEX", "region": "US", "currency": "USD", "type": "INDEX"},
    {"symbol": "^IXIC", "name": "Nasdaq Composite", "exchange": "INDEX", "region": "US", "currency": "USD", "type": "INDEX"},
    {"symbol": "^DJI", "name": "Dow Jones Industrial Average", "exchange": "INDEX", "region": "US", "currency": "USD", "type": "INDEX"},
    {"symbol": "^RUT", "name": "Russell 2000", "exchange": "INDEX", "region": "US", "currency": "USD", "type": "INDEX"},
    {"symbol": "^STOXX50E", "name": "EURO STOXX 50", "exchange": "INDEX", "region": "EUROPE", "currency": "EUR", "type": "INDEX"},
    {"symbol": "^FTSE", "name": "FTSE 100", "exchange": "INDEX", "region": "EUROPE", "currency": "GBP", "type": "INDEX"},
    {"symbol": "^GDAXI", "name": "DAX", "exchange": "INDEX", "region": "EUROPE", "currency": "EUR", "type": "INDEX"},
    {"symbol": "^FCHI", "name": "CAC 40", "exchange": "INDEX", "region": "EUROPE", "currency": "EUR", "type": "INDEX"},
    {"symbol": "^NSEI", "name": "NIFTY 50", "exchange": "INDEX", "region": "INDIA", "currency": "INR", "type": "INDEX"},
    {"symbol": "^BSESN", "name": "SENSEX", "exchange": "INDEX", "region": "INDIA", "currency": "INR", "type": "INDEX"},
    {"symbol": "^N225", "name": "Nikkei 225", "exchange": "INDEX", "region": "JAPAN", "currency": "JPY", "type": "INDEX"},
    {"symbol": "^TOPX", "name": "TOPIX", "exchange": "INDEX", "region": "JAPAN", "currency": "JPY", "type": "INDEX"},
    {"symbol": "AAPL", "name": "Apple Inc.", "exchange": "NASDAQ", "region": "US", "currency": "USD", "type": "EQUITY"},
    {"symbol": "MSFT", "name": "Microsoft Corporation", "exchange": "NASDAQ", "region": "US", "currency": "USD", "type": "EQUITY"},
    {"symbol": "NVDA", "name": "NVIDIA Corporation", "exchange": "NASDAQ", "region": "US", "currency": "USD", "type": "EQUITY"},
    {"symbol": "AMZN", "name": "Amazon.com, Inc.", "exchange": "NASDAQ", "region": "US", "currency": "USD", "type": "EQUITY"},
    {"symbol": "GOOGL", "name": "Alphabet Inc.", "exchange": "NASDAQ", "region": "US", "currency": "USD", "type": "EQUITY"},
    {"symbol": "META", "name": "Meta Platforms, Inc.", "exchange": "NASDAQ", "region": "US", "currency": "USD", "type": "EQUITY"},
    {"symbol": "TSLA", "name": "Tesla, Inc.", "exchange": "NASDAQ", "region": "US", "currency": "USD", "type": "EQUITY"},
    {"symbol": "AMD", "name": "Advanced Micro Devices, Inc.", "exchange": "NASDAQ", "region": "US", "currency": "USD", "type": "EQUITY"},
    {"symbol": "ASML.AS", "name": "ASML Holding N.V.", "exchange": "EURONEXT", "region": "EUROPE", "currency": "EUR", "type": "EQUITY"},
    {"symbol": "SIE.DE", "name": "Siemens AG", "exchange": "XETRA", "region": "EUROPE", "currency": "EUR", "type": "EQUITY"},
    {"symbol": "ALV.DE", "name": "Allianz SE", "exchange": "XETRA", "region": "EUROPE", "currency": "EUR", "type": "EQUITY"},
    {"symbol": "BAS.DE", "name": "BASF SE", "exchange": "XETRA", "region": "EUROPE", "currency": "EUR", "type": "EQUITY"},
    {"symbol": "SAP.DE", "name": "SAP SE", "exchange": "XETRA", "region": "EUROPE", "currency": "EUR", "type": "EQUITY"},
    {"symbol": "MC.PA", "name": "LVMH", "exchange": "EURONEXT", "region": "EUROPE", "currency": "EUR", "type": "EQUITY"},
    {"symbol": "GLE.PA", "name": "Societe Generale (SocGen)", "exchange": "EURONEXT", "region": "EUROPE", "currency": "EUR", "type": "EQUITY"},
    {"symbol": "OR.PA", "name": "L'Oreal S.A.", "exchange": "EURONEXT", "region": "EUROPE", "currency": "EUR", "type": "EQUITY"},
    {"symbol": "AIR.PA", "name": "Airbus SE", "exchange": "EURONEXT", "region": "EUROPE", "currency": "EUR", "type": "EQUITY"},
    {"symbol": "SHEL.L", "name": "Shell plc", "exchange": "LSE", "region": "EUROPE", "currency": "GBP", "type": "EQUITY"},
    {"symbol": "AZN.L", "name": "AstraZeneca PLC", "exchange": "LSE", "region": "EUROPE", "currency": "GBP", "type": "EQUITY"},
    {"symbol": "HSBA.L", "name": "HSBC Holdings plc", "exchange": "LSE", "region": "EUROPE", "currency": "GBP", "type": "EQUITY"},
    {"symbol": "BP.L", "name": "BP p.l.c.", "exchange": "LSE", "region": "EUROPE", "currency": "GBP", "type": "EQUITY"},
    {"symbol": "NESN.SW", "name": "Nestle S.A.", "exchange": "SIX", "region": "EUROPE", "currency": "CHF", "type": "EQUITY"},
    {"symbol": "NOVN.SW", "name": "Novartis AG", "exchange": "SIX", "region": "EUROPE", "currency": "CHF", "type": "EQUITY"},
    {"symbol": "ROG.SW", "name": "Roche Holding AG", "exchange": "SIX", "region": "EUROPE", "currency": "CHF", "type": "EQUITY"},
    {"symbol": "RELIANCE.NS", "name": "Reliance Industries Limited", "exchange": "NSE", "region": "INDIA", "currency": "INR", "type": "EQUITY"},
    {"symbol": "TCS.NS", "name": "Tata Consultancy Services Limited", "exchange": "NSE", "region": "INDIA", "currency": "INR", "type": "EQUITY"},
    {"symbol": "HDFCBANK.NS", "name": "HDFC Bank Limited", "exchange": "NSE", "region": "INDIA", "currency": "INR", "type": "EQUITY"},
    {"symbol": "INFY.NS", "name": "Infosys Limited", "exchange": "NSE", "region": "INDIA", "currency": "INR", "type": "EQUITY"},
    {"symbol": "ICICIBANK.NS", "name": "ICICI Bank Limited", "exchange": "NSE", "region": "INDIA", "currency": "INR", "type": "EQUITY"},
    {"symbol": "LT.NS", "name": "Larsen & Toubro Limited", "exchange": "NSE", "region": "INDIA", "currency": "INR", "type": "EQUITY"},
    {"symbol": "SBIN.NS", "name": "State Bank of India", "exchange": "NSE", "region": "INDIA", "currency": "INR", "type": "EQUITY"},
    {"symbol": "ITC.NS", "name": "ITC Limited", "exchange": "NSE", "region": "INDIA", "currency": "INR", "type": "EQUITY"},
    {"symbol": "HINDUNILVR.NS", "name": "Hindustan Unilever Limited", "exchange": "NSE", "region": "INDIA", "currency": "INR", "type": "EQUITY"},
    {"symbol": "BHARTIARTL.NS", "name": "Bharti Airtel Limited", "exchange": "NSE", "region": "INDIA", "currency": "INR", "type": "EQUITY"},
    {"symbol": "AXISBANK.NS", "name": "Axis Bank Limited", "exchange": "NSE", "region": "INDIA", "currency": "INR", "type": "EQUITY"},
    {"symbol": "KOTAKBANK.NS", "name": "Kotak Mahindra Bank Limited", "exchange": "NSE", "region": "INDIA", "currency": "INR", "type": "EQUITY"},
    {"symbol": "BAJFINANCE.NS", "name": "Bajaj Finance Limited", "exchange": "NSE", "region": "INDIA", "currency": "INR", "type": "EQUITY"},
    {"symbol": "MARUTI.NS", "name": "Maruti Suzuki India Limited", "exchange": "NSE", "region": "INDIA", "currency": "INR", "type": "EQUITY"},
    {"symbol": "TATAMOTORS.NS", "name": "Tata Motors Limited", "exchange": "NSE", "region": "INDIA", "currency": "INR", "type": "EQUITY"},
    {"symbol": "7203.T", "name": "Toyota Motor Corporation", "exchange": "TSE", "region": "JAPAN", "currency": "JPY", "type": "EQUITY"},
    {"symbol": "6758.T", "name": "Sony Group Corporation", "exchange": "TSE", "region": "JAPAN", "currency": "JPY", "type": "EQUITY"},
    {"symbol": "9984.T", "name": "SoftBank Group Corp.", "exchange": "TSE", "region": "JAPAN", "currency": "JPY", "type": "EQUITY"},
]

SEARCH_ALIASES = {
    "SOCGEN": "GLE.PA",
    "SOCIETE GENERALE": "GLE.PA",
    "SBI": "SBIN.NS",
    "HDFC": "HDFCBANK.NS",
    "ICICI": "ICICIBANK.NS",
    "NIFTY": "^NSEI",
    "SENSEX": "^BSESN",
}


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def ensure_cache_dir() -> None:
    Path(CACHE_DIR).mkdir(parents=True, exist_ok=True)


def cache_file(symbol: str) -> str:
    safe = sanitize_symbol(symbol) or "UNKNOWN"
    return os.path.join(CACHE_DIR, f"{safe}.json")


def save_cached_analysis(symbol: str, payload: dict[str, Any]) -> None:
    try:
        ensure_cache_dir()
        record = {"cachedAt": now_iso(), "payload": payload}
        with open(cache_file(symbol), "w", encoding="utf-8") as f:
            json.dump(record, f)
    except Exception:
        return


def load_cached_analysis(symbol: str) -> dict[str, Any] | None:
    try:
        with open(cache_file(symbol), "r", encoding="utf-8") as f:
            record = json.load(f)
        payload = record.get("payload")
        cached_at = record.get("cachedAt")
        if not isinstance(payload, dict):
            return None
        payload["dataMode"] = "cached-stale"
        stale_note = f"Live data unavailable. Showing cached analysis from {cached_at}."
        payload["warning"] = stale_note
        return payload
    except Exception:
        return None


def clamp(value: float, low: float, high: float) -> float:
    return min(high, max(low, value))


def round_num(value: float | None, ndigits: int = 2) -> float | None:
    if value is None or not math.isfinite(value):
        return None
    return round(value, ndigits)


def mean(values: list[float]) -> float:
    if not values:
        return 0.0
    return sum(values) / len(values)


def infer_region(symbol: str, exchange: str) -> str:
    if symbol in {"^NSEI", "^BSESN", "^NSEBANK"} or ".NS" in symbol or ".BO" in symbol:
        return "INDIA"
    if symbol in {"^N225", "^TOPX"} or symbol.endswith(".T"):
        return "JAPAN"
    if symbol in {"^STOXX50E", "^FTSE", "^GDAXI", "^FCHI", "^AEX"} or re.search(r"\.(PA|DE|AS|L|MI|MC|SW)$", symbol):
        return "EUROPE"
    exchange_upper = (exchange or "").upper()
    if "NSE" in exchange_upper or "BSE" in exchange_upper:
        return "INDIA"
    if "TOKYO" in exchange_upper or "TSE" in exchange_upper:
        return "JAPAN"
    if "EURONEXT" in exchange_upper or "XETRA" in exchange_upper or "LSE" in exchange_upper:
        return "EUROPE"
    return "US"


def infer_currency(symbol: str) -> str:
    if symbol in {"^NSEI", "^BSESN", "^NSEBANK"} or re.search(r"\.(NS|BO)$", symbol):
        return "INR"
    if symbol in {"^N225", "^TOPX"} or symbol.endswith(".T"):
        return "JPY"
    if symbol == "^FTSE" or symbol.endswith(".L"):
        return "GBP"
    if symbol.endswith(".SW"):
        return "CHF"
    if re.search(r"\.(PA|DE|AS|MI|MC)$", symbol):
        return "EUR"
    return "USD"


SYMBOL_RE = re.compile(r"^[A-Z0-9^\.\-=]{1,20}$")


def sanitize_symbol(symbol: str | None) -> str:
    cleaned = (symbol or "").strip().upper()
    return cleaned if SYMBOL_RE.fullmatch(cleaned) else ""


def normalize_market(market: str | None) -> str:
    candidate = (market or "ALL").strip().upper()
    return candidate if candidate in SUPPORTED_MARKETS else "ALL"


def normalize_ticker(entry: dict[str, Any]) -> dict[str, Any] | None:
    symbol = sanitize_symbol(str(entry.get("symbol", "")))
    if not symbol:
        return None
    exchange = str(entry.get("exchange") or entry.get("exchDisp") or entry.get("fullExchangeName") or "")
    name = str(entry.get("name") or entry.get("longname") or entry.get("shortname") or symbol)
    return {
        "symbol": symbol,
        "name": name,
        "exchange": exchange,
        "region": entry.get("region") or infer_region(symbol, exchange),
        "currency": entry.get("currency") or infer_currency(symbol),
        "type": entry.get("type") or entry.get("quoteType") or "EQUITY",
    }


def _fallback_pool(market: str) -> list[dict[str, Any]]:
    if market == "ALL":
        return FALLBACK_UNIVERSE
    return [item for item in FALLBACK_UNIVERSE if item["region"] == market]


def _balanced_fallback(limit: int = 48) -> list[dict[str, Any]]:
    buckets = {
        "US": [item for item in FALLBACK_UNIVERSE if item["region"] == "US"],
        "EUROPE": [item for item in FALLBACK_UNIVERSE if item["region"] == "EUROPE"],
        "INDIA": [item for item in FALLBACK_UNIVERSE if item["region"] == "INDIA"],
        "JAPAN": [item for item in FALLBACK_UNIVERSE if item["region"] == "JAPAN"],
    }
    order = ["US", "EUROPE", "INDIA", "JAPAN"]
    indices = {key: 0 for key in buckets}
    out: list[dict[str, Any]] = []
    while len(out) < limit:
        progressed = False
        for region in order:
            idx = indices[region]
            region_items = buckets[region]
            if idx < len(region_items):
                out.append(region_items[idx])
                indices[region] += 1
                progressed = True
                if len(out) >= limit:
                    break
        if not progressed:
            break
    return out


def search_fallback(query: str, market: str = "ALL") -> list[dict[str, Any]]:
    pool = _fallback_pool(market)
    alias_symbol = SEARCH_ALIASES.get(query.strip().upper(), "")
    alias_item = next((item for item in FALLBACK_UNIVERSE if item["symbol"] == alias_symbol), None) if alias_symbol else None
    if not query:
        if market == "ALL":
            return _balanced_fallback(48)
        return pool[:48]
    q = query.lower()
    matches = [
        item
        for item in pool
        if q in item["symbol"].lower() or q in item["name"].lower()
    ]
    if alias_item and all(item["symbol"] != alias_item["symbol"] for item in matches):
        matches.insert(0, alias_item)
    return matches[:60]


def merge_suggestions(primary: list[dict[str, Any]], secondary: list[dict[str, Any]], max_items: int = 40) -> list[dict[str, Any]]:
    merged: list[dict[str, Any]] = []
    seen: set[str] = set()
    for item in [*primary, *secondary]:
        normalized = normalize_ticker(item)
        if not normalized:
            continue
        symbol = normalized["symbol"]
        if symbol in seen:
            continue
        seen.add(symbol)
        merged.append(normalized)
        if len(merged) >= max_items:
            break
    return merged


def request_json(url: str, timeout: float = 11.0) -> dict[str, Any]:
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": "Mozilla/5.0 StockAhead/1.0",
            "Accept": "application/json",
            "Accept-Encoding": "identity",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as response:
            raw = response.read().decode("utf-8", errors="replace")
        return json.loads(raw)
    except Exception as first_error:
        # Fallback path for environments missing CA bundles.
        try:
            insecure_ctx = ssl._create_unverified_context()
            with urllib.request.urlopen(req, timeout=timeout, context=insecure_ctx) as response:
                raw = response.read().decode("utf-8", errors="replace")
            return json.loads(raw)
        except Exception:
            raise first_error


def yahoo_request_json(path: str, params: dict[str, str], timeout: float = 11.0) -> dict[str, Any]:
    query = urllib.parse.urlencode(params)
    last_error: Exception | None = None
    for host in YAHOO_HOSTS:
        try:
            return request_json(f"https://{host}{path}?{query}", timeout=timeout)
        except Exception as exc:
            last_error = exc
    if last_error is not None:
        raise last_error
    raise RuntimeError("Yahoo request failed")


def _yahoo_search_once(query: str, region_code: str, include_news: bool) -> dict[str, Any]:
    return yahoo_request_json(
        "/v1/finance/search",
        {
            "q": query,
            "quotesCount": "35",
            "newsCount": "20" if include_news else "0",
            "enableFuzzyQuery": "true",
            "lang": "en-US",
            "region": region_code,
        },
        timeout=11.0,
    )


def fetch_yahoo_search(query: str, market: str = "ALL", include_news: bool = True) -> dict[str, Any]:
    selected_market = normalize_market(market)
    region_codes = MARKET_SEARCH_REGIONS[selected_market]

    raw_quotes: list[dict[str, Any]] = []
    raw_news: list[dict[str, Any]] = []
    for idx, region_code in enumerate(region_codes):
        payload = _yahoo_search_once(query, region_code, include_news and idx == 0)
        quotes = payload.get("quotes")
        news = payload.get("news")
        if isinstance(quotes, list):
            raw_quotes.extend(quotes)
        if isinstance(news, list):
            raw_news.extend(news)

    normalized_quotes: list[dict[str, Any]] = []
    for quote in raw_quotes:
        normalized = normalize_ticker(
            {
                "symbol": quote.get("symbol"),
                "name": quote.get("longname") or quote.get("shortname"),
                "exchange": quote.get("exchDisp") or quote.get("exchange"),
                "currency": quote.get("currency"),
                "quoteType": quote.get("quoteType"),
            }
        )
        if normalized:
            normalized_quotes.append(normalized)

    normalized_news: list[dict[str, Any]] = []
    for item in raw_news:
        title = str(item.get("title") or "").strip()
        if not title:
            continue
        publish_epoch = item.get("providerPublishTime")
        published_at = None
        if isinstance(publish_epoch, (int, float)):
            published_at = datetime.fromtimestamp(float(publish_epoch), tz=timezone.utc).isoformat().replace("+00:00", "Z")
        normalized_news.append(
            {
                "title": title,
                "publisher": str(item.get("publisher") or ""),
                "link": item.get("link") or item.get("url") or "",
                "publishedAt": published_at,
            }
        )

    return {"quotes": normalized_quotes, "news": normalized_news}


def fetch_yahoo_quote(symbol: str) -> dict[str, Any] | None:
    payload = yahoo_request_json("/v7/finance/quote", {"symbols": symbol}, timeout=11.0)
    quote_response = payload.get("quoteResponse", {})
    results = quote_response.get("result", [])
    if not isinstance(results, list) or not results:
        return None
    raw = results[0]
    return {
        "symbol": sanitize_symbol(str(raw.get("symbol") or symbol)) or symbol,
        "name": raw.get("longName") or raw.get("shortName") or symbol,
        "exchange": raw.get("fullExchangeName") or raw.get("exchange") or "",
        "currency": raw.get("currency") or infer_currency(symbol),
        "regularMarketPrice": to_float(raw.get("regularMarketPrice")),
        "marketCap": to_float(raw.get("marketCap")),
        "trailingPE": to_float(raw.get("trailingPE")),
        "forwardPE": to_float(raw.get("forwardPE")),
        "priceToBook": to_float(raw.get("priceToBook")),
        "fiftyTwoWeekHigh": to_float(raw.get("fiftyTwoWeekHigh")),
        "fiftyTwoWeekLow": to_float(raw.get("fiftyTwoWeekLow")),
        "averageAnalystRating": raw.get("averageAnalystRating"),
    }


def fetch_yahoo_chart(symbol: str, range_period: str = "2y", interval: str = "1d") -> dict[str, Any]:
    encoded_symbol = urllib.parse.quote(symbol, safe="")
    return yahoo_request_json(
        f"/v8/finance/chart/{encoded_symbol}",
        {
            "range": range_period,
            "interval": interval,
            "includePrePost": "false",
            "events": "div,split",
        },
        timeout=11.0,
    )


def to_float(value: Any) -> float:
    try:
        as_float = float(value)
    except (TypeError, ValueError):
        return float("nan")
    return as_float


@dataclass
class ChartPoint:
    date: str
    open: float
    high: float
    low: float
    close: float
    volume: float


@dataclass
class ChartData:
    symbol: str
    exchange_name: str
    currency: str
    regular_market_price: float
    points: list[ChartPoint]


def parse_chart_payload(symbol: str, payload: dict[str, Any]) -> ChartData | None:
    result_list = payload.get("chart", {}).get("result", [])
    if not isinstance(result_list, list) or not result_list:
        return None
    result = result_list[0] or {}
    timestamps = result.get("timestamp")
    indicators = result.get("indicators", {})
    quote_list = indicators.get("quote", []) if isinstance(indicators, dict) else []
    quote = quote_list[0] if isinstance(quote_list, list) and quote_list else {}
    if not isinstance(timestamps, list) or not isinstance(quote, dict):
        return None

    closes = quote.get("close") or []
    opens = quote.get("open") or []
    highs = quote.get("high") or []
    lows = quote.get("low") or []
    volumes = quote.get("volume") or []

    points: list[ChartPoint] = []
    for idx, stamp in enumerate(timestamps):
        close = to_float(closes[idx] if idx < len(closes) else None)
        if not math.isfinite(close) or close <= 0:
            continue
        open_ = to_float(opens[idx] if idx < len(opens) else close)
        high = to_float(highs[idx] if idx < len(highs) else close)
        low = to_float(lows[idx] if idx < len(lows) else close)
        volume = to_float(volumes[idx] if idx < len(volumes) else 0)
        date_str = datetime.fromtimestamp(float(stamp), tz=timezone.utc).date().isoformat()
        points.append(
            ChartPoint(
                date=date_str,
                open=open_ if math.isfinite(open_) else close,
                high=high if math.isfinite(high) else close,
                low=low if math.isfinite(low) else close,
                close=close,
                volume=volume if math.isfinite(volume) else 0.0,
            )
        )

    meta = result.get("meta", {})
    return ChartData(
        symbol=sanitize_symbol(str(meta.get("symbol") or symbol)) or symbol,
        exchange_name=str(meta.get("exchangeName") or ""),
        currency=str(meta.get("currency") or infer_currency(symbol)),
        regular_market_price=to_float(meta.get("regularMarketPrice")),
        points=points,
    )


def daily_returns(closes: list[float]) -> list[float]:
    out: list[float] = []
    for idx in range(1, len(closes)):
        prev_, curr = closes[idx - 1], closes[idx]
        if prev_ <= 0 or curr <= 0:
            continue
        out.append(math.log(curr / prev_))
    return out


def sma(values: list[float], period: int) -> float | None:
    if len(values) < period:
        return None
    return mean(values[-period:])


def ema(values: list[float], period: int) -> float | None:
    if not values:
        return None
    alpha = 2 / (period + 1)
    value = values[0]
    for item in values[1:]:
        value = alpha * item + (1 - alpha) * value
    return value


def rsi(values: list[float], period: int = 14) -> float:
    if len(values) <= period + 1:
        return 50.0
    gains = 0.0
    losses = 0.0
    for idx in range(len(values) - period, len(values)):
        delta = values[idx] - values[idx - 1]
        if delta >= 0:
            gains += delta
        else:
            losses -= delta
    if losses == 0:
        return 100.0
    rs = gains / losses
    return 100 - (100 / (1 + rs))


def annualized_volatility(closes: list[float]) -> float:
    returns = daily_returns(closes)
    if len(returns) < 20:
        return 0.28
    avg = mean(returns)
    var = mean([(value - avg) ** 2 for value in returns])
    return math.sqrt(var) * math.sqrt(TRADING_DAYS)


def trend_slope(closes: list[float], lookback: int = 120) -> float:
    if len(closes) < lookback:
        return 0.0
    values = [math.log(item) for item in closes[-lookback:]]
    n = len(values)
    x_avg = (n - 1) / 2
    y_avg = mean(values)
    numerator = 0.0
    denominator = 0.0
    for idx, y in enumerate(values):
        x = idx - x_avg
        numerator += x * (y - y_avg)
        denominator += x * x
    if denominator == 0:
        return 0.0
    return (numerator / denominator) * TRADING_DAYS


def quantile(values: list[float], q: float) -> float | None:
    if not values:
        return None
    sorted_values = sorted(values)
    position = clamp(q, 0.0, 1.0) * (len(sorted_values) - 1)
    lower = int(math.floor(position))
    upper = int(math.ceil(position))
    if lower == upper:
        return sorted_values[lower]
    weight = position - lower
    return sorted_values[lower] + (sorted_values[upper] - sorted_values[lower]) * weight


def score_headline(headline: str) -> float:
    text = headline.lower()
    score = 0
    for word in POSITIVE_NEWS_WORDS:
        if word in text:
            score += 1
    for word in NEGATIVE_NEWS_WORDS:
        if word in text:
            score -= 1
    return clamp(score / 4, -1.0, 1.0)


def analyze_news(news_items: list[dict[str, Any]]) -> dict[str, Any]:
    scored = []
    for item in news_items[:40]:
        title = str(item.get("title") or "")
        score = score_headline(title)
        enriched = dict(item)
        enriched["score"] = score
        scored.append(enriched)
    if not scored:
        return {"sentiment": 0.0, "scanned": 0, "topHeadlines": []}
    aggregate = mean([entry["score"] for entry in scored])
    scored.sort(key=lambda entry: abs(entry["score"]), reverse=True)
    return {
        "sentiment": clamp(aggregate, -1.0, 1.0),
        "scanned": len(scored),
        "topHeadlines": scored[:8],
    }


def compute_technical_snapshot(closes: list[float]) -> dict[str, float]:
    latest = closes[-1]
    ema21 = ema(closes, 21) or latest
    ema55 = ema(closes, 55) or latest
    ema144 = ema(closes, 144) or ema55
    sma20 = sma(closes, 20) or latest
    vol = clamp(annualized_volatility(closes), 0.08, 1.2)
    rsi_value = clamp(rsi(closes, 14), 0.0, 100.0)
    ret63 = closes[-1] / closes[-63] - 1 if len(closes) > 63 else 0.0
    ret126 = closes[-1] / closes[-126] - 1 if len(closes) > 126 else ret63
    regression = trend_slope(closes, 120)
    trend_score = (
        ((latest - ema55) / ema55) * 2.2
        + ((ema21 - ema55) / ema55) * 1.8
        + ((ema55 - ema144) / ema144) * 1.2
        + regression * 0.4
    )
    support = quantile(closes[-90:], 0.2) or latest * 0.95
    resistance = quantile(closes[-90:], 0.8) or latest * 1.05
    return {
        "latest": latest,
        "ema21": ema21,
        "ema55": ema55,
        "ema144": ema144,
        "sma20": sma20,
        "volatility": vol,
        "rsi": rsi_value,
        "momentum63": ret63,
        "momentum126": ret126,
        "trendScore": trend_score,
        "support": support,
        "resistance": resistance,
    }


def compute_valuation_signal(quote: dict[str, Any] | None) -> float:
    if not quote:
        return 0.0
    trailing = to_float(quote.get("trailingPE"))
    forward = to_float(quote.get("forwardPE"))
    pb = to_float(quote.get("priceToBook"))
    score = 0.0
    if math.isfinite(forward):
        if forward < 18:
            score += 0.06
        if forward > 35:
            score -= 0.06
    if math.isfinite(trailing):
        if trailing < 16:
            score += 0.05
        if trailing > 38:
            score -= 0.05
    if math.isfinite(pb) and pb > 12:
        score -= 0.03
    return clamp(score, -0.12, 0.12)


def benchmark_return(region: str) -> float:
    symbols = REGION_BENCHMARKS.get(region, REGION_BENCHMARKS["US"])
    returns: list[float] = []
    for symbol in symbols:
        try:
            payload = fetch_yahoo_chart(symbol, "6mo", "1d")
            chart = parse_chart_payload(symbol, payload)
        except Exception:
            chart = None
        if not chart or len(chart.points) < 63:
            continue
        closes = [point.close for point in chart.points]
        six_month = closes[-1] / closes[-63] - 1
        if math.isfinite(six_month):
            returns.append(six_month)
    return mean(returns) if returns else 0.0


def project_price(current_price: float, annual_return: float, annual_vol: float, months: int) -> dict[str, Any]:
    years = months / 12
    drift = annual_return - 0.5 * annual_vol * annual_vol
    expected = current_price * math.exp(drift * years)
    envelope = annual_vol * math.sqrt(years) * 0.85
    low = expected * math.exp(-envelope)
    high = expected * math.exp(envelope)
    target_date = (datetime.now(timezone.utc) + timedelta(days=round(years * 365))).date().isoformat()
    return {
        "months": months,
        "price": round_num(expected, 2),
        "low": round_num(low, 2),
        "high": round_num(high, 2),
        "changePct": round_num((expected / current_price - 1) * 100, 2),
        "targetDate": target_date,
    }


def estimate_target_date(current_price: float, target_price: float, annual_return: float, annual_vol: float, fallback_months: int) -> str:
    drift = annual_return - 0.5 * annual_vol * annual_vol
    years = fallback_months / 12
    if math.isfinite(drift) and abs(drift) > 0.0001 and target_price > 0 and current_price > 0:
        years = math.log(target_price / current_price) / drift
    if not math.isfinite(years) or years < 0:
        years = fallback_months / 12
    years = clamp(years, 15 / 365, 2)
    return (datetime.now(timezone.utc) + timedelta(days=round(years * 365))).date().isoformat()


def action_bucket(prediction_12m: float, trend_score: float, sentiment: float) -> str:
    if prediction_12m >= 0.2 and trend_score > 0.03 and sentiment > -0.05:
        return "BUY"
    if prediction_12m >= 0.08 and trend_score > -0.01:
        return "HOLD"
    if prediction_12m >= -0.03:
        return "HOLD / PARTIAL SELL"
    if prediction_12m < -0.12 or trend_score < -0.08:
        return "SELL"
    return "PARTIAL SELL"


def build_advice(current_price: float, predictions: list[dict[str, Any]], technicals: dict[str, float], news_sentiment: dict[str, Any], annual_return: float, annual_vol: float) -> dict[str, Any]:
    p3 = next(item for item in predictions if item["months"] == 3)
    p6 = next(item for item in predictions if item["months"] == 6)
    p9 = next(item for item in predictions if item["months"] == 9)
    p12 = next(item for item in predictions if item["months"] == 12)
    up12 = p12["price"] / current_price - 1
    action = action_bucket(up12, technicals["trendScore"], news_sentiment["sentiment"])

    if p12["price"] >= max(p3["price"], p6["price"], p9["price"]):
        hold_duration_months = 12
    elif p9["price"] >= max(p3["price"], p6["price"]):
        hold_duration_months = 9
    elif p6["price"] >= p3["price"]:
        hold_duration_months = 6
    else:
        hold_duration_months = 3

    rationale = "Signal mix is neutral. Manage position size and wait for cleaner trend confirmation."
    buy_plan = None
    sell_plan = None

    if action.startswith("BUY"):
        buy_target = min(current_price * 0.99, technicals["support"] * 1.01)
        sell_target = max(current_price * 1.12, p9["price"])
        buy_plan = {
            "targetPrice": round_num(buy_target, 2),
            "expectedBy": estimate_target_date(current_price, buy_target, annual_return, annual_vol, 2),
            "note": "Scale in with 2-3 tranches near support.",
        }
        sell_plan = {
            "targetPrice": round_num(sell_target, 2),
            "expectedBy": estimate_target_date(current_price, sell_target, annual_return, annual_vol, 7),
            "note": "Book partial profits into projected resistance.",
        }
        rationale = "Trend, momentum, and sentiment are aligned enough to justify accumulation on pullbacks."
    elif action == "HOLD":
        buy_target = min(current_price * 0.985, technicals["support"] * 1.02)
        sell_target = max(current_price * 1.08, p6["price"])
        buy_plan = {
            "targetPrice": round_num(buy_target, 2),
            "expectedBy": estimate_target_date(current_price, buy_target, annual_return, annual_vol, 3),
            "note": "Add only if price retests support with stable volume.",
        }
        sell_plan = {
            "targetPrice": round_num(sell_target, 2),
            "expectedBy": estimate_target_date(current_price, sell_target, annual_return, annual_vol, 6),
            "note": "Take partial gains if price reaches this zone.",
        }
        rationale = "Expected return remains positive but not high-conviction. Hold and rebalance opportunistically."
    elif "PARTIAL" in action:
        target = max(current_price * 1.02, technicals["resistance"] * 0.99)
        sell_plan = {
            "targetPrice": round_num(target, 2),
            "expectedBy": estimate_target_date(current_price, target, annual_return, annual_vol, 2),
            "note": "Trim 20-35% into strength and keep core exposure.",
        }
        rationale = "Upside looks capped versus risk. Partial de-risking is preferred."
        hold_duration_months = 3
    else:
        target = max(current_price * 0.995, technicals["sma20"] * 0.995)
        sell_plan = {
            "targetPrice": round_num(target, 2),
            "expectedBy": estimate_target_date(current_price, target, annual_return, annual_vol, 1),
            "note": "Exit on any recovery bounce to protect downside.",
        }
        rationale = "Negative trend and weak risk/reward favor capital preservation over holding."
        hold_duration_months = 1

    confidence = int(
        clamp(
            round(
                50
                + abs(technicals["trendScore"]) * 110
                + abs(news_sentiment["sentiment"]) * 12
                - max(0, (technicals["volatility"] - 0.35) * 30)
            ),
            35,
            88,
        )
    )
    hold_until = (datetime.now(timezone.utc) + timedelta(days=round((hold_duration_months / 12) * 365))).date().isoformat()
    return {
        "action": action,
        "confidence": confidence,
        "rationale": rationale,
        "holdDurationMonths": hold_duration_months,
        "holdUntil": hold_until,
        "buyPlan": buy_plan,
        "sellPlan": sell_plan,
    }


def build_factors(technicals: dict[str, float], news_sentiment: dict[str, Any], market_regime: float, valuation: float, data_count: int) -> list[dict[str, Any]]:
    return [
        {
            "label": "Trend structure",
            "score": round_num(clamp(technicals["trendScore"] * 100, -100, 100), 1),
            "detail": f"EMA stack and regression trend over the last {min(120, data_count)} sessions.",
        },
        {
            "label": "Momentum",
            "score": round_num(clamp((technicals["momentum63"] * 0.7 + technicals["momentum126"] * 0.3) * 100, -100, 100), 1),
            "detail": "63-day and 126-day price acceleration.",
        },
        {
            "label": "News sentiment",
            "score": round_num(news_sentiment["sentiment"] * 100, 1),
            "detail": f'{news_sentiment["scanned"]} recent headlines scored across bullish/bearish language.',
        },
        {
            "label": "Market regime",
            "score": round_num(market_regime * 100, 1),
            "detail": "Regional benchmark performance over roughly six months.",
        },
        {
            "label": "Valuation tilt",
            "score": round_num(valuation * 100, 1),
            "detail": "Relative PE/PB snapshot where available.",
        },
        {
            "label": "Risk profile",
            "score": round_num(-technicals["volatility"] * 100, 1),
            "detail": "Annualized volatility penalty.",
        },
    ]


def hash_symbol(symbol: str) -> int:
    value = 2166136261
    for ch in symbol:
        value ^= ord(ch)
        value = (value * 16777619) & 0xFFFFFFFF
    return value


def fallback_price_for_currency(currency: str) -> float:
    if currency == "JPY":
        return 2200.0
    if currency == "INR":
        return 1200.0
    if currency in {"EUR", "GBP", "CHF"}:
        return 110.0
    return 95.0


def build_proxy_points(symbol: str, region: str, base_price: float, sessions: int = 420) -> list[ChartPoint]:
    rng = random.Random(hash_symbol(symbol))
    vol = 0.007 + rng.random() * 0.015
    drift = (0.00018 if region in {"US", "EUROPE"} else 0.00014) + (rng.random() - 0.5) * 0.0003
    close = max(1.0, base_price)
    start_epoch = time.time() - sessions * MS_PER_DAY
    points: list[ChartPoint] = []
    for idx in range(sessions):
        noise = (rng.random() - 0.5) * 2
        close *= math.exp(drift + noise * vol)
        close = max(1.0, close)
        when = datetime.fromtimestamp(start_epoch + idx * MS_PER_DAY, tz=timezone.utc).date().isoformat()
        points.append(
            ChartPoint(
                date=when,
                open=close * (1 - vol * 0.25),
                high=close * (1 + vol * 0.6),
                low=close * (1 - vol * 0.7),
                close=close,
                volume=round(250_000 + rng.random() * 4_000_000),
            )
        )
    return points


def build_model_output(
    *,
    symbol: str,
    name: str,
    exchange: str,
    currency: str,
    region: str,
    points: list[ChartPoint],
    quote: dict[str, Any],
    news_items: list[dict[str, Any]],
    market_regime: float,
    data_mode: str,
    warning: str | None = None,
) -> dict[str, Any]:
    closes = [point.close for point in points]
    technicals = compute_technical_snapshot(closes)
    news_sentiment = analyze_news(news_items)
    valuation = compute_valuation_signal(quote)
    momentum = technicals["momentum63"] * 0.65 + technicals["momentum126"] * 0.35
    rsi_offset = -0.06 if technicals["rsi"] > 70 else (0.06 if technicals["rsi"] < 35 else 0.0)
    annual_return = clamp(
        0.04
        + technicals["trendScore"] * 0.5
        + momentum * 0.75
        + news_sentiment["sentiment"] * 0.1
        + market_regime * 0.35
        + valuation
        + rsi_offset,
        -0.45,
        0.85,
    )
    annual_vol = clamp(technicals["volatility"], 0.1, 1.0)
    quote_price = to_float(quote.get("regularMarketPrice"))
    current_price = quote_price if math.isfinite(quote_price) and quote_price > 0 else closes[-1]
    predictions = [project_price(current_price, annual_return, annual_vol, months) for months in HORIZONS]
    advice = build_advice(current_price, predictions, technicals, news_sentiment, annual_return, annual_vol)
    factors = build_factors(technicals, news_sentiment, market_regime, valuation, len(closes))
    return {
        "symbol": symbol,
        "name": name,
        "exchange": exchange,
        "region": region,
        "currency": currency,
        "asOf": now_iso(),
        "dataMode": data_mode,
        "warning": warning,
        "currentPrice": round_num(current_price, 2),
        "predictions": predictions,
        "advice": advice,
        "factors": factors,
        "news": news_sentiment["topHeadlines"],
        "diagnostics": {
            "expectedAnnualReturnPct": round_num(annual_return * 100, 2),
            "annualVolatilityPct": round_num(annual_vol * 100, 2),
            "rsi": round_num(technicals["rsi"], 2),
            "dataPoints": len(closes),
        },
    }


def build_analysis(symbol: str) -> dict[str, Any]:
    hint = next((item for item in FALLBACK_UNIVERSE if item["symbol"] == symbol), None)
    if not hint:
        hint = {"symbol": symbol, "name": symbol, "exchange": "", "currency": infer_currency(symbol), "region": infer_region(symbol, "")}
    region = hint.get("region") or infer_region(symbol, hint.get("exchange", ""))
    try:
        chart_payload = fetch_yahoo_chart(symbol, "2y", "1d")
        chart = parse_chart_payload(symbol, chart_payload)
        if not chart or len(chart.points) < 90:
            raise ValueError("Insufficient live chart history for this ticker.")
    except Exception as exc:
        cached = load_cached_analysis(symbol)
        if cached:
            return cached
        warnings = ["Live chart provider unavailable"]
        quote: dict[str, Any] = {}
        news_items: list[dict[str, Any]] = []
        market_regime = 0.0

        try:
            quote = fetch_yahoo_quote(symbol) or {}
        except Exception:
            warnings.append("Quote snapshot unavailable")

        try:
            market_news = region if region in SUPPORTED_MARKETS else "ALL"
            search_payload = fetch_yahoo_search(symbol, market=market_news, include_news=True)
            news_items = search_payload.get("news", [])
        except Exception:
            warnings.append("News feed unavailable")

        try:
            market_regime = benchmark_return(region)
        except Exception:
            warnings.append("Benchmark regime unavailable")

        currency = str(quote.get("currency") or hint.get("currency") or infer_currency(symbol))
        quote_price = to_float(quote.get("regularMarketPrice"))
        base_price = quote_price if math.isfinite(quote_price) and quote_price > 0 else fallback_price_for_currency(currency)
        points = build_proxy_points(symbol, region, base_price)
        quote["regularMarketPrice"] = base_price

        output = build_model_output(
            symbol=symbol,
            name=str(quote.get("name") or hint["name"] or symbol),
            exchange=str(quote.get("exchange") or hint.get("exchange") or "DEGRADED"),
            currency=currency,
            region=region,
            points=points,
            quote=quote,
            news_items=news_items,
            market_regime=market_regime,
            data_mode="live-degraded",
            warning="; ".join(warnings),
        )
        save_cached_analysis(symbol, output)
        return output

    warnings: list[str] = []
    quote: dict[str, Any] = {}
    news_items: list[dict[str, Any]] = []
    market_regime = 0.0

    try:
        quote = fetch_yahoo_quote(symbol) or {}
    except Exception:
        warnings.append("Quote snapshot unavailable")

    try:
        market_news = region if region in SUPPORTED_MARKETS else "ALL"
        search_payload = fetch_yahoo_search(symbol, market=market_news, include_news=True)
        news_items = search_payload.get("news", [])
    except Exception:
        warnings.append("News feed unavailable")

    try:
        market_regime = benchmark_return(region)
    except Exception:
        warnings.append("Benchmark regime unavailable")

    if not quote:
        quote = {}
    if not math.isfinite(to_float(quote.get("regularMarketPrice"))):
        quote["regularMarketPrice"] = chart.regular_market_price

    warning_message = "; ".join(warnings) if warnings else None
    data_mode = "live-partial" if warnings else "live"

    output = build_model_output(
        symbol=symbol,
        name=str(quote.get("name") or hint["name"] or symbol),
        exchange=str(quote.get("exchange") or chart.exchange_name or hint.get("exchange") or ""),
        currency=str(quote.get("currency") or chart.currency or hint.get("currency") or infer_currency(symbol)),
        region=infer_region(symbol, str(quote.get("exchange") or chart.exchange_name)),
        points=chart.points,
        quote=quote,
        news_items=news_items,
        market_regime=market_regime,
        data_mode=data_mode,
        warning=warning_message,
    )
    save_cached_analysis(symbol, output)
    return output


class StockAheadHandler(BaseHTTPRequestHandler):
    server_version = "StockAhead/1.0"

    def do_GET(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path == "/api/search":
            self.handle_search(parsed)
            return
        if parsed.path == "/api/analyze":
            self.handle_analyze(parsed)
            return
        self.serve_static(parsed.path)

    def log_message(self, fmt: str, *args: Any) -> None:
        # Keep server output concise.
        print(f"{self.address_string()} - - [{self.log_date_time_string()}] {fmt % args}")

    def send_json(self, payload: dict[str, Any], status_code: int = 200) -> None:
        raw = json.dumps(payload).encode("utf-8")
        self.send_response(status_code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def send_text(self, text: str, status_code: int = 200, content_type: str = "text/plain; charset=utf-8") -> None:
        raw = text.encode("utf-8")
        self.send_response(status_code)
        self.send_header("Content-Type", content_type)
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def handle_search(self, parsed: urllib.parse.ParseResult) -> None:
        params = urllib.parse.parse_qs(parsed.query)
        query = params.get("q", [""])[0].strip()
        market = normalize_market(params.get("market", ["ALL"])[0])
        fallback = search_fallback(query, market=market)
        if not query:
            self.send_json({"query": query, "market": market, "results": fallback, "source": "fallback"})
            return
        try:
            upstream = fetch_yahoo_search(query, market=market, include_news=False)
            merged = merge_suggestions(upstream["quotes"], fallback, 60)
            self.send_json({"query": query, "market": market, "results": merged, "source": "live"})
        except Exception:
            self.send_json({"query": query, "market": market, "results": fallback, "source": "fallback"})

    def handle_analyze(self, parsed: urllib.parse.ParseResult) -> None:
        params = urllib.parse.parse_qs(parsed.query)
        symbol = sanitize_symbol(params.get("symbol", [""])[0])
        if not symbol:
            self.send_json({"error": "Please provide a valid ticker symbol."}, status_code=400)
            return
        try:
            payload = build_analysis(symbol)
            self.send_json(payload)
        except Exception as exc:
            self.send_json(
                {
                    "error": "Live data is currently unavailable for this ticker.",
                    "detail": str(exc),
                },
                status_code=503,
            )

    def serve_static(self, req_path: str) -> None:
        safe = "/index.html" if req_path in {"", "/"} else req_path
        safe = os.path.normpath(safe.lstrip("/"))
        file_path = os.path.abspath(os.path.join(PUBLIC_DIR, safe))
        public_abs = os.path.abspath(PUBLIC_DIR)
        if not (file_path == public_abs or file_path.startswith(public_abs + os.sep)):
            self.send_text("Forbidden", status_code=403)
            return
        if not os.path.isfile(file_path):
            self.send_text("Not found", status_code=404)
            return
        with open(file_path, "rb") as f:
            raw = f.read()
        content_type, _ = mimetypes.guess_type(file_path)
        self.send_response(200)
        self.send_header("Content-Type", content_type or "application/octet-stream")
        self.send_header("Cache-Control", "no-cache" if file_path.endswith(".html") else "public, max-age=300")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)


def run() -> None:
    server = ThreadingHTTPServer((HOST, PORT), StockAheadHandler)
    print(f"StockAhead listening on http://{HOST}:{PORT}")
    server.serve_forever()


if __name__ == "__main__":
    run()
