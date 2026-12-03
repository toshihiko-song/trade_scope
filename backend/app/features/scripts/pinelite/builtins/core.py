"""Core built-ins: na/nz, colors, strings, declarations (`indicator`, `strategy`)."""

from decimal import Decimal
from typing import Any

from app.features.scripts.pinelite.builtins import CONSTANTS, Ctx, builtin
from app.features.scripts.pinelite.errors import PineError

# Pine's named colors.
COLORS = {
    "aqua": "#00bcd4", "black": "#363a45", "blue": "#2962ff", "fuchsia": "#e040fb", "gray": "#787b86",
    "green": "#4caf50", "lime": "#00e676", "maroon": "#880e4f", "navy": "#311b92", "olive": "#808000",
    "orange": "#ff9800", "purple": "#9c27b0", "red": "#ff5252", "silver": "#b2b5be", "teal": "#00897b",
    "white": "#ffffff", "yellow": "#ffeb3b",
}
CONSTANTS.update({f"color.{k}": v for k, v in COLORS.items()})
CONSTANTS.update({
    "plot.style_line": "line", "plot.style_linebr": "line", "plot.style_stepline": "stepline",
    "plot.style_stepline_diamond": "stepline", "plot.style_histogram": "histogram",
    "plot.style_columns": "columns", "plot.style_circles": "circles", "plot.style_cross": "cross",
    "plot.style_area": "area", "plot.style_areabr": "area",
    "shape.triangleup": "triangleup", "shape.triangledown": "triangledown", "shape.arrowup": "arrowup",
    "shape.arrowdown": "arrowdown", "shape.circle": "circle", "shape.cross": "cross", "shape.xcross": "xcross",
    "shape.diamond": "diamond", "shape.square": "square", "shape.flag": "flag",
    "shape.labelup": "labelup", "shape.labeldown": "labeldown",
    "location.abovebar": "abovebar", "location.belowbar": "belowbar", "location.top": "top",
    "location.bottom": "bottom", "location.absolute": "absolute",
    "size.auto": "auto", "size.tiny": "tiny", "size.small": "small", "size.normal": "normal",
    "size.large": "large", "size.huge": "huge",
    "hline.style_solid": "solid", "hline.style_dashed": "dashed", "hline.style_dotted": "dotted",
    "line.style_solid": "solid", "line.style_dashed": "dashed", "line.style_dotted": "dotted",
    "display.all": "all", "display.none": "none", "display.pane": "pane", "display.data_window": "data_window",
    "display.price_scale": "price_scale", "display.status_line": "status_line",
    "format.price": "price", "format.volume": "volume", "format.percent": "percent", "format.inherit": "inherit",
    "format.mintick": "mintick",
    "scale.right": "right", "scale.left": "left", "scale.none": "none",
    "alert.freq_once_per_bar": "once_per_bar", "alert.freq_once_per_bar_close": "once_per_bar_close",
    "alert.freq_all": "all",
    "barmerge.lookahead_on": "lookahead_on", "barmerge.lookahead_off": "lookahead_off",
    "barmerge.gaps_on": "gaps_on", "barmerge.gaps_off": "gaps_off",
})


# ---- na handling ---------------------------------------------------------------------------


@builtin("na")
def na(c: Ctx, x: Any) -> bool:
    return x is None


@builtin("nz")
def nz(c: Ctx, source: Any, replacement: Any = 0) -> Any:
    return replacement if source is None else source


@builtin("fixnan")
def fixnan(c: Ctx, source: Any) -> Any:
    if source is not None:
        c.state["last"] = source
        return source
    return c.state.get("last")


# ---- colors --------------------------------------------------------------------------------


def parse_color(value: Any) -> tuple[int, int, int, float] | None:
    if value is None:
        return None
    if not isinstance(value, str) or not value.startswith("#") or len(value) not in (7, 9):
        raise PineError(f"invalid color {value!r}")
    r, g, b = int(value[1:3], 16), int(value[3:5], 16), int(value[5:7], 16)
    a = int(value[7:9], 16) / 255 if len(value) == 9 else 1.0
    return r, g, b, a


def to_hex(r: float, g: float, b: float, alpha: float = 1.0) -> str:
    def clamp(x: float) -> int:
        return max(0, min(255, int(round(x))))

    base = f"#{clamp(r):02x}{clamp(g):02x}{clamp(b):02x}"
    return base if alpha >= 1 else base + f"{clamp(alpha * 255):02x}"


@builtin("color.new")
def color_new(c: Ctx, color: Any, transp: Any = 0) -> Any:
    rgba = parse_color(color)
    if rgba is None:
        return None
    r, g, b, a = rgba
    return to_hex(r, g, b, a * (1 - (transp or 0) / 100))


@builtin("color.rgb")
def color_rgb(c: Ctx, red: Any, green: Any, blue: Any, transp: Any = 0) -> Any:
    if None in (red, green, blue):
        return None
    return to_hex(red, green, blue, 1 - (transp or 0) / 100)


@builtin("color.from_gradient")
def from_gradient(c: Ctx, value: Any, bottom_value: Any, top_value: Any, bottom_color: Any, top_color: Any) -> Any:
    if None in (value, bottom_value, top_value):
        return None
    lo, hi = parse_color(bottom_color), parse_color(top_color)
    if lo is None or hi is None:
        return None
    span = top_value - bottom_value
    t = 0.0 if span == 0 else max(0.0, min(1.0, (value - bottom_value) / span))
    return to_hex(*(lo[k] + (hi[k] - lo[k]) * t for k in range(4)))


def _component(index: int) -> Any:
    def get(c: Ctx, color: Any) -> Any:
        rgba = parse_color(color)
        if rgba is None:
            return None
        return (1 - rgba[3]) * 100 if index == 3 else rgba[index]
    return get


for _i, _n in enumerate(("r", "g", "b", "t")):
    builtin(f"color.{_n}")(_component(_i))


# ---- strings -------------------------------------------------------------------------------


def _fmt(value: Any) -> str:
    if value is None:
        return "NaN"
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, float):
        return f"{value:.8f}".rstrip("0").rstrip(".") if value != int(value) else str(int(value))
    return str(value)


@builtin("str.tostring")
def tostring(c: Ctx, value: Any, format: Any = None) -> str:
    if isinstance(value, float | int) and isinstance(format, str) and format.startswith("#"):
        decimals = len(format.split(".")[1]) if "." in format else 0
        return f"{value:.{decimals}f}"
    if isinstance(value, float | int) and not isinstance(value, bool) and format == "mintick":
        tick = c.rt.consts.get("syminfo.mintick") or 0.01
        decimals = max(0, -Decimal(str(tick)).normalize().as_tuple().exponent)  # type: ignore[operator]
        return f"{round(value / tick) * tick:.{decimals}f}"
    if isinstance(value, float | int) and format == "percent":
        return f"{value:.2f}%"
    return _fmt(value)


@builtin("str.format")
def str_format(c: Ctx, formatString: Any, *args: Any) -> str:
    out = str(formatString)
    for i, a in enumerate(args):
        out = out.replace("{" + str(i) + "}", _fmt(a))
    return out


@builtin("str.length")
def str_length(c: Ctx, string: Any) -> int:
    return len(string or "")


@builtin("str.upper")
def str_upper(c: Ctx, source: Any) -> str:
    return str(source or "").upper()


@builtin("str.lower")
def str_lower(c: Ctx, source: Any) -> str:
    return str(source or "").lower()


@builtin("str.contains")
def str_contains(c: Ctx, source: Any, str: Any) -> bool:
    return (str or "") in (source or "")


# ---- declarations --------------------------------------------------------------------------


@builtin("indicator", "study")
def indicator(c: Ctx, title: Any, shorttitle: Any = None, overlay: Any = False, format: Any = None,
              precision: Any = None, **_ignored: Any) -> None:
    if c.bar == 0:
        c.rt.meta.update({"title": title, "shortTitle": shorttitle, "overlay": bool(overlay),
                          "precision": precision, "format": format, "kind": "indicator"})
        c.rt.max_lines = max(1, min(500, int(_ignored.get("max_lines_count") or 50)))
        c.rt.max_boxes = max(1, min(500, int(_ignored.get("max_boxes_count") or 50)))
        c.rt.max_labels = max(1, min(500, int(_ignored.get("max_labels_count") or 50)))
