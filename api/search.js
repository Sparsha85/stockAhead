"use strict";

const { searchFallback, fetchYahooSearch, mergeSuggestions, normalizeMarket } = require("./_shared");

module.exports = async (req, res) => {
  try {
    const query = String(req.query?.q || "").trim();
    const market = normalizeMarket(req.query?.market);
    const fallback = searchFallback(query, market);

    if (!query) {
      res.status(200).json({ query, market, results: fallback, source: "fallback" });
      return;
    }

    try {
      const live = await fetchYahooSearch(query, market, false);
      const merged = mergeSuggestions(live.quotes || [], fallback, 60);
      res.status(200).json({ query, market, results: merged, source: "live" });
    } catch (_error) {
      res.status(200).json({ query, market, results: fallback, source: "fallback" });
    }
  } catch (error) {
    res.status(500).json({ error: "Search failed", detail: error.message });
  }
};
