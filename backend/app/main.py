"""FastAPI app factory. Each feature contributes a router mounted under /api/v1."""

import logging
import warnings
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import APIRouter, FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.core.config import get_settings
from app.core.db import init_db
from app.features.alerts.engine import engine as alert_engine
from app.features.alerts.notifiers import channels as notifier_channels
from app.features.alerts.router import router as alerts_router
from app.features.backtest.router import router as backtest_router
from app.features.drawings.router import router as drawings_router
from app.features.market.live import bar_streams, quote_streams
from app.features.market.providers.registry import registry
from app.features.market.router import router as market_router
from app.features.paper.engine import engine as paper_engine
from app.features.paper.router import router as paper_router
from app.features.realtime.router import router as realtime_router
from app.features.scripts.router import router as scripts_router
from app.features.settings.router import router as settings_router
from app.features.watchlists.router import router as watchlists_router

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
logging.getLogger("yfinance").setLevel(logging.CRITICAL)
# yfinance still uses pandas APIs deprecated in pandas 3; the warnings are noise for us.
warnings.filterwarnings("ignore", module="yfinance")
warnings.filterwarnings("ignore", message=".*inplace keyword.*")


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    init_db()
    settings = get_settings()
    if settings.background_enabled:
        await alert_engine.start()
        await paper_engine.start()
    try:
        yield
    finally:
        await alert_engine.stop()
        await paper_engine.stop()
        await bar_streams.aclose()
        await quote_streams.aclose()
        await notifier_channels.aclose()
        await registry.aclose()


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(title="TradeScope", version="0.1.0", lifespan=lifespan)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    api = APIRouter(prefix="/api/v1")
    for router in (market_router, watchlists_router, drawings_router, scripts_router, alerts_router,
                   settings_router, backtest_router, paper_router):
        api.include_router(router)

    @api.get("/health", tags=["system"])
    def health() -> dict[str, str]:
        return {"status": "ok"}

    app.include_router(api)
    app.include_router(realtime_router)
    return app


app = create_app()
