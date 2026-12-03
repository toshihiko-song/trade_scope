"""Built-in function registry and the per-call-site context passed to every built-in."""

from collections.abc import Callable
from dataclasses import dataclass
from typing import TYPE_CHECKING, Any

if TYPE_CHECKING:
    from app.features.scripts.pinelite.runtime import Runtime

BUILTINS: dict[str, Callable[..., Any]] = {}
CONSTANTS: dict[str, Any] = {}


def builtin(*names: str) -> Callable[[Callable[..., Any]], Callable[..., Any]]:
    def register(fn: Callable[..., Any]) -> Callable[..., Any]:
        for name in names:
            BUILTINS[name] = fn
        return fn

    return register


@dataclass(frozen=True, slots=True)
class SourceRef:
    """A reference to a built-in price series (used by `input.source`)."""

    name: str


class Ctx:
    """State for one call site of a built-in (per calling scope)."""

    __slots__ = ("key", "node_id", "rt", "state")

    def __init__(self, rt: "Runtime", key: str, node_id: int) -> None:
        self.rt = rt
        self.key = key
        self.node_id = node_id
        self.state: dict[str, Any] = {}

    @property
    def bar(self) -> int:
        return self.rt.bar

    def series(self, name: str, value: Any) -> list[Any]:
        """Record `value` for the current bar in buffer `name` (re-runs on one bar overwrite)."""
        buf = self.state.get(name)
        mark = name + "#"
        if buf is None:
            buf = self.state[name] = []
            self.state[mark] = -1
        if self.state[mark] == self.rt.bar:
            buf[-1] = value
        else:
            buf.append(value)
            self.state[mark] = self.rt.bar
        return buf

    def prev(self, name: str) -> Any:
        """Value recorded in buffer `name` on the previous bar this call site ran."""
        buf = self.state.get(name)
        if not buf:
            return None
        if self.state[name + "#"] == self.rt.bar:
            return buf[-2] if len(buf) >= 2 else None
        return buf[-1]

    def sub(self, name: str) -> "Ctx":
        child = self.state.get("@" + name)
        if child is None:
            child = self.state["@" + name] = Ctx(self.rt, f"{self.key}.{name}", self.node_id)
        return child


# Register built-ins (import order matters only for name clashes).
from app.features.scripts.pinelite.builtins import (  # noqa: F401
    alert,
    core,
    drawing,
    input,
    math,
    plot,
    strategy,
    ta,
    time,
)
