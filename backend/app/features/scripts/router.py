from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import JSONResponse
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.features.exchange.ccxt_client import ExchangeError
from app.features.scripts import service
from app.features.scripts.pinelite.errors import PineError
from app.features.scripts.pinelite.runtime import inspect_script
from app.features.scripts.schemas import RunRequest, ScriptCreate, ScriptOut, ScriptUpdate

router = APIRouter(prefix="/scripts", tags=["scripts"])
OUT = {"response_model": ScriptOut, "response_model_by_alias": True}


def _found(fn, *args):  # type: ignore[no-untyped-def]
    try:
        return fn(*args)
    except service.NotFound as exc:
        raise HTTPException(404, str(exc)) from exc


@router.get("", response_model=list[ScriptOut], response_model_by_alias=True)
def list_scripts(db: Session = Depends(get_db)):  # type: ignore[no-untyped-def]
    return service.list_scripts(db)


@router.post("", status_code=201, **OUT)
def create(body: ScriptCreate, db: Session = Depends(get_db)):  # type: ignore[no-untyped-def]
    return service.create(db, body.name, body.source)


@router.get("/{script_id}", **OUT)
def get(script_id: int, db: Session = Depends(get_db)):  # type: ignore[no-untyped-def]
    return _found(service.get, db, script_id)


@router.patch("/{script_id}", **OUT)
def update(script_id: int, body: ScriptUpdate, db: Session = Depends(get_db)):  # type: ignore[no-untyped-def]
    return _found(service.update, db, script_id, body.name, body.source)


@router.delete("/{script_id}", status_code=204)
def delete(script_id: int, db: Session = Depends(get_db)) -> None:
    _found(service.delete, db, script_id)


@router.post("/check")
def check(body: ScriptCreate) -> Any:
    try:
        return {"ok": True, **inspect_script(body.source)}
    except PineError as exc:
        return {"ok": False, "error": exc.to_dict()}


async def _run(source: str, body: RunRequest) -> Any:
    try:
        result = await service.execute(source, body.symbol, body.timeframe, body.inputs, body.limit, start=body.start)
        if result.get("strategy"):
            # The chart only draws trades; the strategy tester fetches the curve itself.
            result["strategy"].pop("equity", None)
            result.pop("closes", None)
        return result
    except PineError as exc:
        return JSONResponse(status_code=422, content={"error": exc.to_dict()})
    except (ValueError, LookupError) as exc:
        raise HTTPException(400, str(exc)) from exc
    except ExchangeError as exc:
        raise HTTPException(502, str(exc)) from exc


@router.post("/run")
async def run_adhoc(body: RunRequest) -> Any:
    if not body.source:
        raise HTTPException(400, "source is required")
    return await _run(body.source, body)


@router.post("/{script_id}/run")
async def run_saved(script_id: int, body: RunRequest, db: Session = Depends(get_db)) -> Any:
    script = _found(service.get, db, script_id)
    return await _run(body.source or script.source, body)
