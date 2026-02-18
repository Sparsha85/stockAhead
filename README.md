# StockAhead

Mobile-first stock forecast web app with:

- Large ticker search bar + forced ticker selection from autocomplete list.
- Cross-market symbol support (US, Europe, India, Japan indices and equities).
- 3/6/9/12 month projected prices in the symbol's native currency.
- Action guidance: buy / hold / sell / partial sell, including target price and expected timing.
- Robinhood-inspired dark UI with green accent visual language.

## Run (Python, no Node required)

```bash
python3 server.py
```

Then open [http://localhost:4173](http://localhost:4173).

## Alternative Run (Node)

```bash
npm start
```

## Deploy On Vercel

- This repo now includes Vercel Serverless API routes:
  - `/api/search`
  - `/api/analyze`
- `vercel.json` routes static UI from `public/` and API from `api/`.
- In Vercel Project Settings:
  - Build Command: leave empty
  - Output Directory: leave empty (do **not** set to `public`)
  - Node.js Runtime: 20.x (or newer supported by Vercel)

## Notes

- Live data is pulled from Yahoo Finance endpoints at runtime.
- Analysis is now live-only: if live feeds are unreachable for the selected ticker, the API returns an explicit error instead of synthetic data.
- Search supports explicit market filters (`US`, `Europe`, `India`, `Japan`) and includes suffix-based tickers like `.NS`, `.DE`, `.L`, `.T`.
- Reliability fallback: if live chart fetch fails, the app now returns a degraded estimate and caches it; later outages can return cached-stale analysis instead of failing.
- Output is a statistical estimate, not investment advice.
