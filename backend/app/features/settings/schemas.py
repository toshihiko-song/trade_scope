from pydantic import Field

from app.core.schemas import CamelModel


class Preferences(CamelModel):
    """User-editable preferences, persisted in the database."""

    crypto_exchanges: list[str] = Field(default_factory=lambda: ["mexc"])
    default_symbol: str = "MEXC:BTC/USDT"
    default_timeframe: str = "1h"

    # Notifiers
    telegram_enabled: bool = False
    telegram_bot_token: str = ""
    telegram_chat_id: str = ""
    discord_enabled: bool = False
    discord_webhook_url: str = ""
    desktop_enabled: bool = True
    email_enabled: bool = False
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_username: str = ""
    smtp_password: str = ""
    email_from: str = ""
    email_to: str = ""


class PreferencesUpdate(CamelModel):
    crypto_exchanges: list[str] | None = None
    default_symbol: str | None = None
    default_timeframe: str | None = None
    telegram_enabled: bool | None = None
    telegram_bot_token: str | None = None
    telegram_chat_id: str | None = None
    discord_enabled: bool | None = None
    discord_webhook_url: str | None = None
    desktop_enabled: bool | None = None
    email_enabled: bool | None = None
    smtp_host: str | None = None
    smtp_port: int | None = None
    smtp_username: str | None = None
    smtp_password: str | None = None
    email_from: str | None = None
    email_to: str | None = None


class SystemInfo(CamelModel):
    trading_mode: str
    live_trading_enabled: bool
    supported_exchanges: list[str]
