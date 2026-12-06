"""Performance statistics over closed paper trades."""

from collections import defaultdict
from collections.abc import Sequence
from datetime import UTC, datetime
from typing import Any

from app.features.paper.models import PaperTrade


def _ms(dt: datetime) -> int:
    return int((dt if dt.tzinfo else dt.replace(tzinfo=UTC)).timestamp() * 1000)


def _group(trades: Sequence[PaperTrade]) -> dict[str, Any]:
    wins = [t.net_pnl for t in trades if t.net_pnl > 0]
    losses = [t.net_pnl for t in trades if t.net_pnl < 0]
    gross_profit, gross_loss = sum(wins), -sum(losses)
    n = len(trades)
    net = sum(t.net_pnl for t in trades)
    return {
        "trades": n,
        "wins": len(wins),
        "losses": len(losses),
        "win_rate": len(wins) / n * 100 if n else None,
        "net_pnl": net,
        "gross_profit": gross_profit,
        "gross_loss": gross_loss,
        "profit_factor": gross_profit / gross_loss if gross_loss else None,
        "avg_trade": net / n if n else None,
        "avg_win": gross_profit / len(wins) if wins else None,
        "avg_loss": -gross_loss / len(losses) if losses else None,
        "largest_win": max(wins) if wins else None,
        "largest_loss": min(losses) if losses else None,
    }


def _streaks(trades: Sequence[PaperTrade]) -> tuple[int, int, int]:
    """(longest winning run, longest losing run, current run: +wins / −losses)."""
    best_w = best_l = run = 0
    for t in trades:
        if t.net_pnl > 0:
            run = run + 1 if run > 0 else 1
        elif t.net_pnl < 0:
            run = run - 1 if run < 0 else -1
        else:
            run = 0
        best_w, best_l = max(best_w, run), max(best_l, -run)
    return best_w, best_l, run


def compute_stats(trades: Sequence[PaperTrade], initial: float, start: datetime) -> dict[str, Any]:
    """`trades` oldest first. Equity here is realized only: start balance plus closed net P&L."""
    trades = sorted(trades, key=lambda t: (t.closed_at, t.id))
    summary = _group(trades)

    equity_points = [{"time": _ms(start), "equity": initial, "drawdown": 0.0, "pnl": 0.0}]
    equity = peak = initial
    max_dd = max_dd_pct = 0.0
    for t in trades:
        equity += t.net_pnl
        peak = max(peak, equity)
        dd = peak - equity
        dd_pct = dd / peak * 100 if peak > 0 else 0.0
        max_dd, max_dd_pct = max(max_dd, dd), max(max_dd_pct, dd_pct)
        equity_points.append({"time": _ms(t.closed_at), "equity": equity, "drawdown": -dd_pct, "pnl": t.net_pnl})

    daily: dict[int, dict[str, float]] = defaultdict(lambda: {"pnl": 0.0, "trades": 0})
    for t in trades:
        day = _ms(t.closed_at) // 86_400_000 * 86_400_000
        daily[day]["pnl"] += t.net_pnl
        daily[day]["trades"] += 1

    by_symbol: dict[str, list[PaperTrade]] = defaultdict(list)
    exits: dict[str, int] = defaultdict(int)
    for t in trades:
        by_symbol[t.symbol].append(t)
        exits[t.reason] += 1

    holds = [(_ms(t.closed_at) - _ms(t.opened_at)) / 1000 for t in trades]
    returns = [t.net_pnl / t.margin * 100 for t in trades if t.margin > 0]
    best_w, best_l, current = _streaks(trades)
    n = len(trades)
    win_rate = summary["win_rate"]
    avg_win, avg_loss = summary["avg_win"], summary["avg_loss"]

    return {
        **summary,
        "initial_balance": initial,
        "realized_equity": equity,
        "return_pct": (equity / initial - 1) * 100 if initial else None,
        "fees": sum(t.fees for t in trades),
        "max_drawdown": max_dd,
        "max_drawdown_pct": max_dd_pct,
        "payoff_ratio": avg_win / -avg_loss if avg_win and avg_loss else None,
        # Expected P&L per trade from the win rate and the average win and loss.
        "expectancy": (win_rate / 100 * (avg_win or 0) + (1 - win_rate / 100) * (avg_loss or 0))
        if win_rate is not None else None,
        "avg_hold_seconds": sum(holds) / n if n else None,
        "avg_leverage": sum(t.leverage for t in trades) / n if n else None,
        "avg_return_on_margin": sum(returns) / len(returns) if returns else None,
        "best_return_on_margin": max(returns) if returns else None,
        "worst_return_on_margin": min(returns) if returns else None,
        "max_consecutive_wins": best_w,
        "max_consecutive_losses": best_l,
        "current_streak": current,
        "long": _group([t for t in trades if t.side == "long"]),
        "short": _group([t for t in trades if t.side == "short"]),
        "by_symbol": sorted(({"symbol": sym, **_group(ts)} for sym, ts in by_symbol.items()),
                            key=lambda g: g["net_pnl"], reverse=True),
        "exits": dict(exits),
        "equity": equity_points,
        "daily": [{"time": day, **v} for day, v in sorted(daily.items())],
    }
