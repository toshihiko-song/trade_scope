"""Process-level configuration from the environment / .env.

User-editable preferences (exchanges, notifier credentials) live in the settings feature
(database); this module only holds deploy-time defaults.
"""

from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parents[2]
DATA_DIR = BACKEND_DIR / "data"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=(BACKEND_DIR.parent / ".env", BACKEND_DIR / ".env"), extra="ignore")

    database_url: str = f"sqlite:///{DATA_DIR / 'tradescope.db'}"
    cors_origins: list[str] = ["http://localhost:5173", "http://127.0.0.1:5173"]

    # Crypto via CCXT. mexc.co mirrors mexc.com and resolves where .com is blocked.
    default_exchange: str = "mexc"
    mexc_domain: str = "mexc.co"
    http_proxy: str | None = None

    # Phase 2 seam: trading stays on paper until explicitly enabled.
    trading_mode: Literal["paper", "live"] = "paper"
    live_trading_enabled: bool = False

    # Background services (live streams, quote polling, alert engine).
    background_enabled: bool = True
    crypto_quote_interval: float = 3.0
    stock_quote_interval: float = 15.0
    pse_quote_interval: float = 60.0


@lru_cache
def get_settings() -> Settings:
    return Settings()
