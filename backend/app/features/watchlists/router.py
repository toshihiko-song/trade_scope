from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.features.watchlists import service
from app.features.watchlists.schemas import (
    ItemCreate,
    Reorder,
    WatchlistCreate,
    WatchlistOut,
    WatchlistRename,
)

router = APIRouter(prefix="/watchlists", tags=["watchlists"])
OUT = {"response_model": WatchlistOut, "response_model_by_alias": True}


def _guard(fn, *args):  # type: ignore[no-untyped-def]
    try:
        return fn(*args)
    except service.NotFound as exc:
        raise HTTPException(404, str(exc)) from exc


@router.get("", response_model=list[WatchlistOut], response_model_by_alias=True)
def list_watchlists(db: Session = Depends(get_db)):  # type: ignore[no-untyped-def]
    return service.list_watchlists(db)


@router.post("", status_code=201, **OUT)
def create(body: WatchlistCreate, db: Session = Depends(get_db)):  # type: ignore[no-untyped-def]
    return service.create(db, body.name, body.symbols)


@router.put("/order", status_code=204)
def reorder_lists(body: Reorder, db: Session = Depends(get_db)) -> None:
    service.reorder_lists(db, body.ids)


@router.patch("/{watchlist_id}", **OUT)
def rename(watchlist_id: int, body: WatchlistRename, db: Session = Depends(get_db)):  # type: ignore[no-untyped-def]
    return _guard(service.rename, db, watchlist_id, body.name)


@router.delete("/{watchlist_id}", status_code=204)
def delete(watchlist_id: int, db: Session = Depends(get_db)) -> None:
    _guard(service.delete, db, watchlist_id)


@router.post("/{watchlist_id}/items", **OUT)
def add_item(watchlist_id: int, body: ItemCreate, db: Session = Depends(get_db)):  # type: ignore[no-untyped-def]
    return _guard(service.add_item, db, watchlist_id, body.symbol)


@router.delete("/{watchlist_id}/items/{item_id}", **OUT)
def remove_item(watchlist_id: int, item_id: int, db: Session = Depends(get_db)):  # type: ignore[no-untyped-def]
    return _guard(service.remove_item, db, watchlist_id, item_id)


@router.put("/{watchlist_id}/items/order", **OUT)
def reorder_items(watchlist_id: int, body: Reorder, db: Session = Depends(get_db)):  # type: ignore[no-untyped-def]
    return _guard(service.reorder_items, db, watchlist_id, body.ids)
