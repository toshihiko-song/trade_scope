from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.features.alerts.engine import engine
from app.features.alerts.models import Alert, AlertEvent
from app.features.alerts.notifiers.base import Notification
from app.features.alerts.notifiers.channels import dispatch
from app.features.alerts.schemas import AlertCreate, AlertEventOut, AlertOut, AlertUpdate, NotifierTest
from app.features.settings.service import get_preferences

router = APIRouter(prefix="/alerts", tags=["alerts"])
OUT = {"response_model": AlertOut, "response_model_by_alias": True}


def _get(db: Session, alert_id: int) -> Alert:
    alert = db.get(Alert, alert_id)
    if alert is None:
        raise HTTPException(404, f"alert {alert_id} not found")
    return alert


@router.get("", response_model=list[AlertOut], response_model_by_alias=True)
def list_alerts(symbol: str | None = None, db: Session = Depends(get_db)):  # type: ignore[no-untyped-def]
    q = select(Alert).order_by(Alert.active.desc(), Alert.created_at.desc())
    if symbol:
        q = q.where(Alert.symbol == symbol)
    return db.scalars(q).all()


@router.post("", status_code=201, **OUT)
def create(body: AlertCreate, tasks: BackgroundTasks, db: Session = Depends(get_db)):  # type: ignore[no-untyped-def]
    alert = Alert(**body.model_dump(), active=True, status="active")
    db.add(alert)
    db.commit()
    db.refresh(alert)
    tasks.add_task(engine.sync)
    return alert


@router.get("/events", response_model=list[AlertEventOut], response_model_by_alias=True)
def events(limit: int = 100, db: Session = Depends(get_db)):  # type: ignore[no-untyped-def]
    return db.scalars(select(AlertEvent).order_by(AlertEvent.created_at.desc()).limit(min(limit, 500))).all()


@router.delete("/events", status_code=204)
def clear_events(db: Session = Depends(get_db)) -> None:
    db.execute(delete(AlertEvent))
    db.commit()


@router.patch("/{alert_id}", **OUT)
def update(alert_id: int, body: AlertUpdate, tasks: BackgroundTasks,  # type: ignore[no-untyped-def]
           db: Session = Depends(get_db)):
    alert = _get(db, alert_id)
    for k, v in body.model_dump(exclude_unset=True).items():
        setattr(alert, k, v)
    if body.active is not None:
        alert.status = "active" if body.active else "paused"
        alert.last_error = None
    db.commit()
    tasks.add_task(engine.sync)
    return alert


@router.delete("/{alert_id}", status_code=204)
def remove(alert_id: int, tasks: BackgroundTasks, db: Session = Depends(get_db)) -> None:
    db.delete(_get(db, alert_id))
    db.commit()
    tasks.add_task(engine.sync)


@router.post("/notifiers/test")
async def test_notifier(body: NotifierTest, db: Session = Depends(get_db)) -> dict[str, str]:
    prefs = get_preferences(db)
    note = Notification("TradeScope test", "If you can read this, notifications are working.")
    result = await dispatch(note, [body.channel], prefs)
    return {"channel": body.channel, "result": result[body.channel]}
