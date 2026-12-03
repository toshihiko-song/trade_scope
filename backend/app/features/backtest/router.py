from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import JSONResponse
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.features.backtest import service
from app.features.backtest.schemas import BacktestRequest
from app.features.exchange.ccxt_client import ExchangeError
from app.features.scripts import service as scripts
from app.features.scripts.pinelite.errors import PineError

router = APIRouter(prefix="/backtest", tags=["backtest"])


@router.post("")
async def run(body: BacktestRequest, db: Session = Depends(get_db)) -> Any:
    if body.source:
        source = body.source
    elif body.script_id is not None:
        try:
            source = scripts.get(db, body.script_id).source
        except scripts.NotFound as exc:
            raise HTTPException(404, str(exc)) from exc
    else:
        raise HTTPException(400, "scriptId or source is required")
    try:
        return await service.run(source, body.symbol, body.timeframe, body.inputs, body.start,
                                 body.overrides.model_dump(by_alias=True, exclude_none=True))
    except PineError as exc:
        return JSONResponse(status_code=422, content={"error": exc.to_dict()})
    except (ValueError, LookupError) as exc:
        raise HTTPException(400, str(exc)) from exc
    except ExchangeError as exc:
        raise HTTPException(502, str(exc)) from exc
