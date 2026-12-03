from sqlalchemy.orm import Session

from app.core.db import session_scope
from app.features.settings.models import AppSetting
from app.features.settings.schemas import Preferences, PreferencesUpdate

KEY = "preferences"


def get_preferences(session: Session) -> Preferences:
    row = session.get(AppSetting, KEY)
    return Preferences.model_validate(row.value) if row else Preferences()


def update_preferences(session: Session, update: PreferencesUpdate) -> Preferences:
    current = get_preferences(session)
    merged = current.model_copy(update=update.model_dump(exclude_unset=True, exclude_none=True))
    merged = Preferences.model_validate(merged.model_dump())
    row = session.get(AppSetting, KEY)
    if row is None:
        session.add(AppSetting(key=KEY, value=merged.model_dump()))
    else:
        row.value = merged.model_dump()
    session.commit()
    return merged


def load_preferences() -> Preferences:
    """For background tasks."""
    with session_scope() as session:
        return get_preferences(session)
