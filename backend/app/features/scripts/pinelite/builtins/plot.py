"""Visual outputs: plot, plotshape, plotchar, hline, fill, bgcolor, barcolor."""

from typing import Any

from app.features.scripts.pinelite.builtins import Ctx, builtin


def _register(c: Ctx, store: dict[str, dict[str, Any]], prefix: str, make: Any) -> dict[str, Any]:
    entry = store.get(c.key)
    if entry is None:
        entry = store[c.key] = make(f"{prefix}{len(store)}")
    return entry


@builtin("plot")
def plot(c: Ctx, series: Any, title: Any = None, color: Any = None, linewidth: Any = 1, style: Any = "line",
         trackprice: Any = False, histbase: Any = 0, offset: Any = 0, join: Any = False, editable: Any = True,
         show_last: Any = None, display: Any = "all", **_ignored: Any) -> str:
    rt = c.rt

    def make(pid: str) -> dict[str, Any]:
        return {
            "id": pid, "title": title or f"Plot {pid[1:]}", "style": style or "line",
            "linewidth": linewidth or 1, "offset": int(offset or 0), "histbase": histbase or 0,
            "display": display, "values": [None] * rt.n, "colors": [None] * rt.n, "color": None,
        }

    entry = _register(c, rt.plots, "p", make)
    if isinstance(series, bool):
        series = 1.0 if series else 0.0
    entry["values"][rt.bar] = series
    entry["colors"][rt.bar] = color
    return entry["id"]


def _shape(c: Ctx, series: Any, title: Any, shape: str, location: Any, color: Any, text: Any,
           textcolor: Any, size: Any, offset: Any, char: str | None = None) -> None:
    rt = c.rt
    entry = _register(
        c, rt.shapes, "s",
        lambda sid: {"id": sid, "title": title or f"Shape {sid[1:]}", "points": []},
    )
    hit = series if isinstance(series, bool) else series is not None and series != 0
    if not hit:
        return
    i = rt.bar + int(offset or 0)
    if not 0 <= i < rt.n:
        return
    loc = location or "abovebar"
    value = None
    if loc == "absolute":
        # A bool series has no price to place the shape at; use the bar's close.
        value = rt.series["close"][i] if isinstance(series, bool) else series
    elif loc == "abovebar":
        value = rt.series["high"][i]
    elif loc == "belowbar":
        value = rt.series["low"][i]
    entry["points"].append({
        "index": i, "time": rt.series["time"][i], "shape": shape, "location": loc, "value": value,
        "color": color, "text": text or "", "textColor": textcolor, "size": size or "auto", "char": char,
    })


@builtin("plotshape")
def plotshape(c: Ctx, series: Any, title: Any = None, style: Any = "xcross", location: Any = "abovebar",
              color: Any = None, offset: Any = 0, text: Any = "", textcolor: Any = None, editable: Any = True,
              size: Any = "auto", **_ignored: Any) -> None:
    _shape(c, series, title, style or "xcross", location, color, text, textcolor, size, offset)


@builtin("plotchar")
def plotchar(c: Ctx, series: Any, title: Any = None, char: Any = "★", location: Any = "abovebar",
             color: Any = None, offset: Any = 0, text: Any = "", textcolor: Any = None, editable: Any = True,
             size: Any = "auto", **_ignored: Any) -> None:
    _shape(c, series, title, "char", location, color, text, textcolor, size, offset, char=str(char or "★"))


@builtin("plotarrow")
def plotarrow(c: Ctx, series: Any, title: Any = None, colorup: Any = None, colordown: Any = None,
              offset: Any = 0, **_ignored: Any) -> None:
    if series is None or series == 0:
        return
    up = series > 0
    _shape(c, True, title, "arrowup" if up else "arrowdown", "belowbar" if up else "abovebar",
           colorup if up else colordown, "", None, "auto", offset)


@builtin("hline")
def hline(c: Ctx, price: Any, title: Any = None, color: Any = None, linestyle: Any = "dashed",
          linewidth: Any = 1, editable: Any = True, display: Any = "all", **_ignored: Any) -> str:
    entry = _register(
        c, c.rt.hlines, "h",
        lambda hid: {"id": hid, "title": title or "", "price": price, "color": color,
                     "linestyle": linestyle or "dashed", "linewidth": linewidth or 1},
    )
    return entry["id"]


@builtin("fill")
def fill(c: Ctx, hline1: Any = None, hline2: Any = None, color: Any = None, title: Any = None,
         editable: Any = True, fillgaps: Any = False, display: Any = "all", **kwargs: Any) -> None:
    a = hline1 if hline1 is not None else kwargs.get("plot1")
    b = hline2 if hline2 is not None else kwargs.get("plot2")
    entry = _register(
        c, c.rt.fills, "f",
        lambda fid: {"id": fid, "a": a, "b": b, "color": color, "title": title or "",
                     "colors": [None] * c.rt.n},
    )
    entry["colors"][c.rt.bar] = color
    if entry["color"] is None and color is not None:
        entry["color"] = color


@builtin("bgcolor")
def bgcolor(c: Ctx, color: Any, offset: Any = 0, editable: Any = True, title: Any = None,
            **_ignored: Any) -> None:
    rt = c.rt
    entry = _register(
        c, rt.bgcolors, "b", lambda bid: {"id": bid, "title": title or "", "colors": [None] * rt.n}
    )
    i = rt.bar + int(offset or 0)
    if 0 <= i < rt.n:
        entry["colors"][i] = color


@builtin("barcolor")
def barcolor(c: Ctx, color: Any, offset: Any = 0, editable: Any = True, title: Any = None,
             **_ignored: Any) -> None:
    i = c.rt.bar + int(offset or 0)
    if 0 <= i < c.rt.n:
        c.rt.barcolors[i] = color
