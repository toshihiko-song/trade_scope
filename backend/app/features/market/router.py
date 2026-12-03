from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.features.exchange.ccxt_client import ExchangeError
from app.features.market.providers.base import Bar
from app.features.market.service import market
from app.features.settings.service import get_preferences

router = APIRouter(prefix="/market", tags=["market"])


@router.get("/search")
async def search(q: str = Query("", max_length=40), limit: int = 30, db: Session = Depends(get_db)) -> list[dict]:
    if not q.strip():
        return []
    exchanges = get_preferences(db).crypto_exchanges
    return [s.to_dict() for s in await market.search(q.strip(), exchanges, limit)]


@router.get("/bars")
async def bars(symbol: str, tf: str = "1h", end: int | None = None, limit: int = 500) -> list[dict]:
    try:
        result: list[Bar] = await market.bars(symbol, tf, end=end, limit=limit)
    except (ValueError, LookupError) as exc:
        raise HTTPException(400, str(exc)) from exc
    except ExchangeError as exc:
        raise HTTPException(502, str(exc)) from exc
    return [b.to_dict() for b in result]


@router.get("/quotes")
async def quotes(symbols: str) -> dict[str, dict]:
    wanted = [s for s in symbols.split(",") if s]
    return {k: q.to_dict() for k, q in (await market.quotes(wanted)).items()}


@router.get("/timeframes")
def timeframes(symbol: str) -> list[str]:
    try:
        provider, _ = market.provider(symbol)
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    return provider.timeframes
