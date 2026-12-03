# TradeScope

A personal charting workspace for crypto, US stocks and Philippine (PSE) stocks. Market data needs no API keys.

- **Charts:** live candles, ten timeframes, and candle, hollow, OHLC and area styles.
- **Drawings:** lines (hold **Shift** to snap horizontal, vertical or 45°; drag an end to resize), trend lines, rays, horizontal and vertical lines, channels, Fibonacci, rectangles, text, brush and price range. There is no limit, and drawings are saved per symbol. Click a drawing to change its color, thickness and line style; the **eraser** deletes drawings one click at a time.
- **Pine-like scripts (pinelite):** a Monaco editor with syntax highlighting, error markers and 8 built-in indicators. Scripts render as overlays or in their own panes.
- **Alerts:** price, drawing (crossing a trend line or horizontal line), % change, and script `alertcondition()`. Notifications go in-app (toast and chime), to Telegram, Discord, desktop (`notify-send`) and email.
- **Strategy tester (backtesting):** run any `strategy()` script over up to about 25,000 bars of history. You get net profit, drawdown, profit factor, win rate, Sharpe and Sortino, and an equity curve against buy & hold. There is also a performance table (all, long and short trades) and a trade list; click a trade to jump to it on the chart. Trades are also drawn on the chart.
- **Watchlists:** unlimited lists with drag-to-reorder and live prices. They stay virtualised for very long lists.
- **⌘K command palette:** search every market at once, open recent symbols, and run commands.

Trading is **paper-only** for now. `TRADING_MODE=paper` is the default, and live trading is locked behind `LIVE_TRADING_ENABLED`.

## Data sources (all keyless)

| Market | Source | Symbol format |
|---|---|---|
| Crypto | CCXT public endpoints, with live WebSocket candles via `watch_ohlcv` | `MEXC:BTC/USDT`, `MEXC:BTC/USDT:USDT` (perp), `BINANCE:ETH/USDT` |
| US stocks | Yahoo Finance (yfinance), polled about every 15 s | `US:AAPL` |
| PH stocks | PSE Edge, daily and weekly bars only | `PSE:JFC` |

MEXC is reached through `mexc.co`, because `mexc.com` is blocked on some networks. In the search box, a prefix such as `binance:sol` searches one exchange only.

## Run it

You need Python 3.12 with [uv](https://docs.astral.sh/uv/), and Node 20+.

```bash
# 1. Backend: http://127.0.0.1:8000, API docs at /docs
cd backend
uv sync
uv run uvicorn app.main:app --port 8000 --reload

# 2. Frontend: http://localhost:5173 (proxies /api and /ws to the backend)
cd frontend
npm install
npm run dev
```

Data lives in `backend/data/tradescope.db` (SQLite). Delete that file to start fresh.

### Optional backend settings (`.env` in the repo root or in `backend/`)

```ini
DEFAULT_EXCHANGE=mexc
MEXC_DOMAIN=mexc.co
HTTP_PROXY=socks5://127.0.0.1:1080   # if an exchange is geo-blocked
TRADING_MODE=paper
LIVE_TRADING_ENABLED=false
```

Notification credentials (Telegram bot token and chat id, Discord webhook, SMTP) are entered in the app under **Settings → Notifications**. Each channel has a **Test** button.

## Telegram setup

1. Message [@BotFather](https://t.me/BotFather) and send `/newbot`. Copy the token it gives you.
2. Send your new bot any message, then open `https://api.telegram.org/bot<TOKEN>/getUpdates` and copy `chat.id`.
3. In TradeScope, go to **Settings → Notifications → Telegram**. Paste both values, **Save**, then press **Test**.

## Writing scripts

Open the **Pine editor** from the left rail. The supported subset of Pine v5 covers:

- `indicator()` and the `input.*` functions
- `var` and `:=`, `if`/`else`, `for`, ternaries, user functions and tuples
- history references `x[1]`, and `na` / `nz`
- the `ta.*` library: sma, ema, rma, wma, vwma, hma, rsi, macd, bb, atr, stoch, cci, vwap, supertrend, pivots, crossover, crossunder and more
- `plot`, `plotshape`, `hline`, `fill`, `bgcolor`, `barcolor`, `alertcondition` and `alert`
- `request.security()` on the same or a higher timeframe (or another symbol), with `lookahead` and `gaps`
- `line.new()` and the `line.*` setters and getters, honouring `max_lines_count`
- `hour()`, `minute()`, `dayofweek()`, `year()` and the other calendar functions, with a timezone (`"America/New_York"`, `"UTC+8"`)
- `timestamp()`, `runtime.error()`, `chart.is_standard`, and Pine v5/v6 typed declarations (`int x = ...`)

### Strategies and backtesting

Declare the script with `strategy(...)` instead of `indicator(...)` and place orders. Open it from the **Strategy tester** button in the left rail, or the **Backtest** button in the editor.

- **Orders:** `strategy.entry`, `strategy.order`, `strategy.exit` (`stop`, `limit`, `loss`, `profit`, trailing stops, `qty_percent`), `strategy.close`, `strategy.close_all`, `strategy.cancel`, `strategy.cancel_all`, OCA cancel groups and `strategy.risk.allow_entry_in`.
- **State:** `strategy.position_size`, `position_avg_price`, `equity`, `netprofit`, `openprofit`, `closedtrades`, `wintrades` and the rest, with history (`strategy.position_size[1]`). Also `strategy.closedtrades.*(n)` and `strategy.opentrades.*(n)`.
- **Properties:** `initial_capital`, `default_qty_type` / `default_qty_value`, `pyramiding`, `commission_type` / `commission_value`, `slippage` and `process_orders_on_close`. All of them can be overridden in the tester's **Properties** without editing the script, and the script's own `input.*` values (lookbacks, multipliers, toggles) can be changed under **Inputs**.
- **Fills follow TradingView's rules.** Orders placed at a bar's close fill from the next bar. Market orders fill at the open. Stop and limit orders fill along the path open → nearer extreme → other extreme → close, and fill at the open when the price gaps past them. `immediately=true` and `process_orders_on_close` fill at the bar's close.
- **Ignored:** `strategy.risk.*` limits other than `allow_entry_in`, margin, and the bar magnifier.

`Turtle Breakout (Strategy)` is the strategy version of the Turtle Breakout indicator: the same signals, traded with stop orders. On BTC and ETH data its position matches the indicator on about 98–99% of bars.

Not supported yet: `label.*`, `box.*`, `table.*`, `array.*`/`map.*`, and lower-timeframe `request.security`.
Inside `request.security`, built-in series and `ta.*` run on the requested timeframe. Your own variables keep the value they had when the call was first reached, which is fine for inputs and constants.

Shortcuts: **⌘S** saves, **⌘↵** compiles and adds to the chart, **⇧⌘↵** compiles only.

Built-in indicators are read-only. Use **Make a copy** to edit one.

## Keyboard

| Key | Action |
|---|---|
| ⌘K / Ctrl+K | Search symbols and commands |
| Type a letter on the chart | Opens search with what you typed (`eth`, `aapl`) |
| Type a number on the chart | Change timeframe: `5`, `15`, `4h` or `240`, `1d`, `1w`, then ↵ |
| Alt+A | Create an alert at the current price |
| Delete | Remove the selected drawing |
| Shift (while drawing or dragging a line end) | Snap the line horizontal, vertical or 45° |
| Alt+R | Reset chart: back to the latest bar, current price and default zoom |
| Esc | Cancel the drawing in progress, or put the eraser away |

## Development

```bash
cd backend && uv run pytest && uv run ruff check app tests
cd frontend && npm run typecheck && npm run lint && npm test && npm run build
```

### Layout (feature-based)

```
backend/app/
  core/        config, db (SQLite WAL), event bus, shared schemas
  features/
    market/      providers (ccxt, yahoo, pse), bar cache, live streams, search
    exchange/    CCXT client factory, plus a paper-trading seam for phase 2
    watchlists/  drawings/  scripts/ (pinelite interpreter + strategy broker)  backtest/  alerts/ (engine + notifiers)
    settings/    realtime/ (WebSocket gateway)

frontend/src/
  app/         shell, providers
  shared/      ui kit (Radix + Tailwind), api/ws clients, formatting
  features/    chart, drawings, indicators, scripts, backtest, alerts, watchlists, symbols, settings, workspace
```

## Roadmap

1. **Paper trading:** orders from the chart and from scripts, positions, P&L.
2. **Auto-trading:** any script can place orders through pluggable CCXT exchanges (MEXC first), spot and futures.
3. ~~**Backtesting:**~~ done (strategy tester).
