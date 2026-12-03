"""`alertcondition` (named conditions users can alert on) and `alert()` (runtime alert calls)."""

from typing import Any

from app.features.scripts.pinelite.builtins import Ctx, builtin


@builtin("alertcondition")
def alertcondition(c: Ctx, condition: Any, title: Any = None, message: Any = None) -> None:
    rt = c.rt
    entry = rt.alertconditions.get(c.key)
    if entry is None:
        entry = rt.alertconditions[c.key] = {
            "id": f"ac{c.node_id}",
            "title": title or f"Condition {len(rt.alertconditions) + 1}",
            "message": message or "",
            "values": [False] * rt.n,
        }
    entry["values"][rt.bar] = bool(condition)


@builtin("alert")
def alert(c: Ctx, message: Any, freq: Any = "once_per_bar") -> None:
    rt = c.rt
    rt.alert_calls.append({"index": rt.bar, "time": rt.series["time"][rt.bar], "message": str(message),
                           "freq": freq or "once_per_bar"})
