from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from app.features.watchlists.models import Watchlist, WatchlistItem

SEED = {
    "Crypto": ["MEXC:BTC/USDT", "MEXC:ETH/USDT", "MEXC:SOL/USDT", "MEXC:XRP/USDT", "MEXC:BTC/USDT:USDT"],
    "US": ["US:SPY", "US:QQQ", "US:AAPL", "US:NVDA", "US:MSFT", "US:TSLA"],
    "PSE": ["PSE:JFC", "PSE:BDO", "PSE:SM", "PSE:ALI", "PSE:ICT"],
}


class NotFound(LookupError):
    pass


def list_watchlists(db: Session) -> list[Watchlist]:
    lists = db.scalars(
        select(Watchlist).options(selectinload(Watchlist.items)).order_by(Watchlist.position, Watchlist.id)
    ).all()
    if not lists and not db.scalar(select(func.count()).select_from(Watchlist)):
        for i, (name, symbols) in enumerate(SEED.items()):
            create(db, name, symbols, position=i)
        return list_watchlists(db)
    return list(lists)


def get(db: Session, watchlist_id: int) -> Watchlist:
    wl = db.get(Watchlist, watchlist_id)
    if wl is None:
        raise NotFound(f"watchlist {watchlist_id} not found")
    return wl


def create(db: Session, name: str, symbols: list[str], position: int | None = None) -> Watchlist:
    if position is None:
        position = (db.scalar(select(func.max(Watchlist.position))) or 0) + 1
    wl = Watchlist(name=name, position=position)
    seen: set[str] = set()
    for i, sym in enumerate(s for s in symbols if not (s in seen or seen.add(s))):
        wl.items.append(WatchlistItem(symbol=sym, position=i))
    db.add(wl)
    db.commit()
    db.refresh(wl)
    return wl


def rename(db: Session, watchlist_id: int, name: str) -> Watchlist:
    wl = get(db, watchlist_id)
    wl.name = name
    db.commit()
    return wl


def delete(db: Session, watchlist_id: int) -> None:
    db.delete(get(db, watchlist_id))
    db.commit()


def reorder_lists(db: Session, ids: list[int]) -> None:
    for pos, wid in enumerate(ids):
        wl = db.get(Watchlist, wid)
        if wl is not None:
            wl.position = pos
    db.commit()


def add_item(db: Session, watchlist_id: int, symbol: str) -> Watchlist:
    wl = get(db, watchlist_id)
    if not any(i.symbol == symbol for i in wl.items):
        wl.items.append(WatchlistItem(symbol=symbol, position=max((i.position for i in wl.items), default=-1) + 1))
        db.commit()
    db.refresh(wl)
    return wl


def remove_item(db: Session, watchlist_id: int, item_id: int) -> Watchlist:
    wl = get(db, watchlist_id)
    item = db.get(WatchlistItem, item_id)
    if item is None or item.watchlist_id != wl.id:
        raise NotFound(f"item {item_id} not found")
    db.delete(item)
    db.commit()
    db.refresh(wl)
    return wl


def reorder_items(db: Session, watchlist_id: int, ids: list[int]) -> Watchlist:
    wl = get(db, watchlist_id)
    by_id = {i.id: i for i in wl.items}
    for pos, iid in enumerate(ids):
        if iid in by_id:
            by_id[iid].position = pos
    db.commit()
    db.refresh(wl)
    return wl
