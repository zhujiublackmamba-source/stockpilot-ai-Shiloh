# StockPilot AI

AI-driven US stock scanner, analysis, paper trading and backtesting.
FastAPI backend + React/Vite frontend, served as a single app.

## Run

```bash
# backend (serves the pre-built frontend from backend/static)
cd backend
cp .env.example .env          # add at least one of GROQ / GEMINI / ANTHROPIC keys
pip install -r requirements.txt
uvicorn main:app --port 8000  # → http://localhost:8000

# frontend development (hot reload, proxies /api and /ws to :8000)
cd frontend
npm install
npm run dev                   # → http://localhost:5174

# refresh the committed production build after frontend changes
npm run build && rm -rf ../backend/static && cp -r dist ../backend/static
```

Docker: `docker compose up --build`. Render / Railway / Fly configs are included.

## What is in the app

| Area | Details |
| --- | --- |
| Market overview | Breadth, average change, signal distribution, heat map, top AI opportunities, movers, risk watch, upcoming earnings, Fear & Greed, macro |
| Watchlist | Sparklines, sort (confidence / change / relative volume / ticker), signal filters, compact mode, pin, add with validation, live scanner status |
| Stock page | Overview (chart + AI verdict + trade plan + news), full chart, indicators with composite score, AI analysis, news, videos, fundamentals |
| Chart | 1D–1Y ranges, MA 20/50/200, Bollinger, AI buy zone / stop / targets drawn as price lines, OHLC legend |
| Search | `Ctrl/⌘ K` command palette: watchlist, scanner candidates, any US ticker, and every action |
| Alerts | Per-stock price alerts (stored in the browser) with toast + desktop notification |
| Trading | AI paper trading, strategy backtest, optional Robinhood order ticket (always manually confirmed) |
| Preferences | Green-up or red-up colours, list density, language (中文 / English) — all persisted |

## Keyboard shortcuts

| Key | Action |
| --- | --- |
| `Ctrl/⌘ K`, `/` | Search / command palette |
| `J` `K` or `↓` `↑` | Next / previous stock |
| `1`–`6` | Stock page tabs |
| `R` / `S` | Refresh / pin the current stock |
| `P` / `B` / `,` | Paper trading / backtest / settings |
| `Esc` | Close dialog, or back to the overview |
| `?` | Shortcut help |

## Notes

- Stock pages are linkable: `/#/s/NVDA`.
- Automatic trading runs in the paper account only. Real Robinhood orders always need manual confirmation.
- The app has no login. Do not expose it to the public internet with broker credentials or API keys configured.
- Signals and analysis are for research only and are not investment advice.
