from fastapi import APIRouter, Depends, Path
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.features.drawings import service
from app.features.drawings.schemas import DrawingIn, DrawingOut

router = APIRouter(prefix="/drawings", tags=["drawings"])


@router.get("", response_model=list[DrawingOut], response_model_by_alias=True)
def list_drawings(symbol: str, db: Session = Depends(get_db)):  # type: ignore[no-untyped-def]
    return service.list_for_symbol(db, symbol)


@router.put("/{drawing_id}", response_model=DrawingOut, response_model_by_alias=True)
def upsert(  # type: ignore[no-untyped-def]
    body: DrawingIn, drawing_id: str = Path(max_length=64), db: Session = Depends(get_db)
):
    return service.upsert(db, drawing_id, body)


@router.delete("/{drawing_id}", status_code=204)
def remove(drawing_id: str, db: Session = Depends(get_db)) -> None:
    service.remove(db, drawing_id)


@router.delete("", status_code=200)
def clear(symbol: str, db: Session = Depends(get_db)) -> dict[str, int]:
    return {"deleted": service.clear(db, symbol)}
