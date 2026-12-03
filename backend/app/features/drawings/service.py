from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.features.drawings.models import Drawing
from app.features.drawings.schemas import DrawingIn


def list_for_symbol(db: Session, symbol: str) -> list[Drawing]:
    return list(db.scalars(select(Drawing).where(Drawing.symbol == symbol).order_by(Drawing.created_at)).all())


def get(db: Session, drawing_id: str) -> Drawing | None:
    return db.get(Drawing, drawing_id)


def upsert(db: Session, drawing_id: str, body: DrawingIn) -> Drawing:
    data = body.model_dump(exclude_none=False)
    data["points"] = [p.model_dump(exclude_none=True) for p in body.points]
    drawing = db.get(Drawing, drawing_id)
    if drawing is None:
        drawing = Drawing(id=drawing_id, **data)
        db.add(drawing)
    else:
        for k, v in data.items():
            setattr(drawing, k, v)
    db.commit()
    return drawing


def remove(db: Session, drawing_id: str) -> None:
    db.execute(delete(Drawing).where(Drawing.id == drawing_id))
    db.commit()


def clear(db: Session, symbol: str) -> int:
    result = db.execute(delete(Drawing).where(Drawing.symbol == symbol))
    db.commit()
    return result.rowcount or 0  # type: ignore[attr-defined]
