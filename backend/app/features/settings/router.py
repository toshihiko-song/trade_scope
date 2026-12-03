from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.db import get_db
from app.features.exchange.ccxt_client import supported_exchanges
from app.features.exchange.trading import active_mode
from app.features.settings import service
from app.features.settings.schemas import Preferences, PreferencesUpdate, SystemInfo

router = APIRouter(prefix="/settings", tags=["settings"])


@router.get("/preferences", response_model=Preferences, response_model_by_alias=True)
def get_preferences(db: Session = Depends(get_db)) -> Preferences:
    return service.get_preferences(db)


@router.patch("/preferences", response_model=Preferences, response_model_by_alias=True)
def update_preferences(update: PreferencesUpdate, db: Session = Depends(get_db)) -> Preferences:
    return service.update_preferences(db, update)


@router.get("/system", response_model=SystemInfo, response_model_by_alias=True)
def system_info() -> SystemInfo:
    return SystemInfo(
        trading_mode=active_mode(),
        live_trading_enabled=get_settings().live_trading_enabled,
        supported_exchanges=supported_exchanges(),
    )
