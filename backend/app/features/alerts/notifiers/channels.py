"""Notification channels. Each is optional and configured in Settings."""

import asyncio
import shutil
from email.message import EmailMessage

import aiosmtplib
import httpx

from app.core.events import bus
from app.features.alerts.notifiers.base import Notification, Notifier, NotifierError
from app.features.settings.schemas import Preferences

_http: httpx.AsyncClient | None = None


def http() -> httpx.AsyncClient:
    global _http
    if _http is None:
        _http = httpx.AsyncClient(timeout=15)
    return _http


async def aclose() -> None:
    global _http
    if _http is not None:
        await _http.aclose()
        _http = None


class InAppNotifier:
    channel = "inapp"

    def configured(self, prefs: Preferences) -> bool:
        return True

    async def send(self, note: Notification, prefs: Preferences) -> None:
        await bus.publish({
            "type": "alert", "title": note.title, "message": note.message, "symbol": note.symbol,
            "price": note.price, "alertId": note.alert_id,
        })


class TelegramNotifier:
    channel = "telegram"

    def configured(self, prefs: Preferences) -> bool:
        return prefs.telegram_enabled and bool(prefs.telegram_bot_token and prefs.telegram_chat_id)

    async def send(self, note: Notification, prefs: Preferences) -> None:
        if not self.configured(prefs):
            raise NotifierError("Telegram is not configured")
        url = f"https://api.telegram.org/bot{prefs.telegram_bot_token}/sendMessage"
        text = f"🔔 {note.title}\n{note.message}"
        try:
            r = await http().post(url, json={"chat_id": prefs.telegram_chat_id, "text": text,
                                             "disable_web_page_preview": True})
        except httpx.HTTPError as exc:
            raise NotifierError(f"Telegram request failed: {exc}") from exc
        if r.status_code != 200:
            raise NotifierError(f"Telegram error {r.status_code}: {r.json().get('description', r.text)[:200]}")


class DiscordNotifier:
    channel = "discord"

    def configured(self, prefs: Preferences) -> bool:
        return prefs.discord_enabled and prefs.discord_webhook_url.startswith("https://")

    async def send(self, note: Notification, prefs: Preferences) -> None:
        if not self.configured(prefs):
            raise NotifierError("Discord is not configured")
        try:
            r = await http().post(prefs.discord_webhook_url, json={
                "username": "TradeScope",
                "embeds": [{"title": note.title, "description": note.message, "color": 0x7C6CFF}],
            })
        except httpx.HTTPError as exc:
            raise NotifierError(f"Discord request failed: {exc}") from exc
        if r.status_code >= 300:
            raise NotifierError(f"Discord error {r.status_code}: {r.text[:200]}")


class DesktopNotifier:
    channel = "desktop"

    def configured(self, prefs: Preferences) -> bool:
        return prefs.desktop_enabled and shutil.which("notify-send") is not None

    async def send(self, note: Notification, prefs: Preferences) -> None:
        if not self.configured(prefs):
            raise NotifierError("desktop notifications need notify-send (libnotify)")
        proc = await asyncio.create_subprocess_exec(
            "notify-send", "--app-name=TradeScope", "--urgency=critical", note.title, note.message,
            stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.PIPE,
        )
        _, err = await proc.communicate()
        if proc.returncode:
            raise NotifierError(f"notify-send failed: {err.decode()[:200]}")


class EmailNotifier:
    channel = "email"

    def configured(self, prefs: Preferences) -> bool:
        return prefs.email_enabled and bool(prefs.smtp_host and prefs.email_to and prefs.email_from)

    async def send(self, note: Notification, prefs: Preferences) -> None:
        if not self.configured(prefs):
            raise NotifierError("email is not configured")
        msg = EmailMessage()
        msg["Subject"] = f"[TradeScope] {note.title}"
        msg["From"] = prefs.email_from
        msg["To"] = prefs.email_to
        msg.set_content(note.message)
        try:
            await aiosmtplib.send(
                msg, hostname=prefs.smtp_host, port=prefs.smtp_port,
                username=prefs.smtp_username or None, password=prefs.smtp_password or None,
                start_tls=prefs.smtp_port == 587, use_tls=prefs.smtp_port == 465, timeout=20,
            )
        except (aiosmtplib.SMTPException, OSError) as exc:
            raise NotifierError(f"SMTP failed: {exc}") from exc


NOTIFIERS: dict[str, Notifier] = {
    n.channel: n
    for n in (InAppNotifier(), TelegramNotifier(), DiscordNotifier(), DesktopNotifier(), EmailNotifier())
}


async def dispatch(note: Notification, channels: list[str], prefs: Preferences) -> dict[str, str]:
    """Send on every channel concurrently; returns channel -> "ok" or the error."""

    async def one(channel: str) -> tuple[str, str]:
        notifier = NOTIFIERS.get(channel)
        if notifier is None:
            return channel, "unknown channel"
        try:
            await notifier.send(note, prefs)
            return channel, "ok"
        except NotifierError as exc:
            return channel, str(exc)
        except Exception as exc:  # never let one channel break the others
            return channel, f"unexpected error: {exc}"

    results = await asyncio.gather(*(one(ch) for ch in dict.fromkeys(channels)))
    return dict(results)
