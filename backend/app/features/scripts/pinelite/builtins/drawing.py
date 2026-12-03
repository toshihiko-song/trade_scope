"""Drawing objects created from scripts: line.*, box.* and label.*.

Objects are stored with absolute times (`t1`, `t2`, `t`) so the frontend can place them regardless of xloc.
"""

from typing import Any

from app.features.scripts.pinelite.builtins import CONSTANTS, Ctx, builtin
from app.features.scripts.pinelite.errors import PineError

CONSTANTS.update({
    "xloc.bar_index": "bar_index", "xloc.bar_time": "bar_time",
    "extend.none": "none", "extend.left": "left", "extend.right": "right", "extend.both": "both",
    "line.style_arrow_left": "solid", "line.style_arrow_right": "solid", "line.style_arrow_both": "solid",
})


def _to_time(c: Ctx, x: Any, xloc: str) -> int | None:
    if x is None:
        return None
    if xloc == "bar_time":
        return int(x)
    times = c.rt.series["time"]
    i = int(x)
    if 0 <= i < len(times):
        return times[i]
    if not times:
        return None
    step = c.rt._tf_ms()
    return times[-1] + (i - (len(times) - 1)) * step if i >= len(times) else times[0] + i * step


def _line(c: Ctx, line_id: Any) -> dict[str, Any] | None:
    if line_id is None:
        return None
    return c.rt.lines.get(line_id)


def _sync(c: Ctx, ln: dict[str, Any]) -> None:
    ln["t1"] = _to_time(c, ln["x1"], ln["xloc"])
    ln["t2"] = _to_time(c, ln["x2"], ln["xloc"])


@builtin("line.new")
def line_new(c: Ctx, x1: Any, y1: Any, x2: Any = None, y2: Any = None, xloc: Any = "bar_index",
             extend: Any = "none", color: Any = None, style: Any = "solid", width: Any = 1,
             force_overlay: Any = False, **_ignored: Any) -> int:
    if x2 is None or y2 is None:
        raise PineError("line.new(first_point, second_point) with chart.point is not supported; "
                        "use line.new(x1, y1, x2, y2)")
    rt = c.rt
    line_id = rt.next_object_id
    rt.next_object_id += 1
    ln = {"id": line_id, "x1": x1, "y1": y1, "x2": x2, "y2": y2, "xloc": xloc or "bar_index",
          "extend": extend or "none", "color": color or "#2962ff", "style": style or "solid",
          "width": width or 1}
    _sync(c, ln)
    rt.lines[line_id] = ln
    while len(rt.lines) > rt.max_lines:  # Pine drops the oldest lines past max_lines_count
        del rt.lines[next(iter(rt.lines))]
    return line_id


@builtin("line.delete")
def line_delete(c: Ctx, id: Any) -> None:
    if id is not None:
        c.rt.lines.pop(id, None)


def _setter(*fields: str) -> Any:
    def fn(c: Ctx, id: Any, *values: Any) -> None:
        ln = _line(c, id)
        if ln is None:
            return
        for field, value in zip(fields, values, strict=False):
            ln[field] = value
        if any(f in ("x1", "x2", "xloc") for f in fields):
            _sync(c, ln)

    return fn


for _name, _fields in {
    "set_x1": ("x1",), "set_x2": ("x2",), "set_y1": ("y1",), "set_y2": ("y2",),
    "set_xy1": ("x1", "y1"), "set_xy2": ("x2", "y2"), "set_color": ("color",), "set_width": ("width",),
    "set_style": ("style",), "set_extend": ("extend",), "set_xloc": ("x1", "x2", "xloc"),
}.items():
    builtin(f"line.{_name}")(_setter(*_fields))


def _getter(field: str) -> Any:
    def fn(c: Ctx, id: Any) -> Any:
        ln = _line(c, id)
        return None if ln is None else ln[field]

    return fn


for _field in ("x1", "x2", "y1", "y2"):
    builtin(f"line.get_{_field}")(_getter(_field))


@builtin("line.get_price")
def line_get_price(c: Ctx, id: Any, x: Any) -> Any:
    ln = _line(c, id)
    if ln is None or x is None or None in (ln["x1"], ln["x2"], ln["y1"], ln["y2"]):
        return None
    if ln["x2"] == ln["x1"]:
        return ln["y1"]
    return ln["y1"] + (ln["y2"] - ln["y1"]) * (x - ln["x1"]) / (ln["x2"] - ln["x1"])


@builtin("line.copy")
def line_copy(c: Ctx, id: Any) -> Any:
    ln = _line(c, id)
    if ln is None:
        return None
    return line_new(c, ln["x1"], ln["y1"], ln["x2"], ln["y2"], ln["xloc"], ln["extend"], ln["color"],
                    ln["style"], ln["width"])


# ---- shared helpers for box / label ---------------------------------------------------------------


def _store(c: Ctx, kind: str) -> dict[int, dict[str, Any]]:
    return c.rt.boxes if kind == "box" else c.rt.labels


def _add(c: Ctx, kind: str, obj: dict[str, Any]) -> int:
    rt = c.rt
    obj_id = rt.next_object_id
    rt.next_object_id += 1
    obj["id"] = obj_id
    store = _store(c, kind)
    store[obj_id] = obj
    limit = rt.max_boxes if kind == "box" else rt.max_labels
    while len(store) > limit:  # Pine drops the oldest objects past max_*_count
        del store[next(iter(store))]
    return obj_id


def _get(c: Ctx, kind: str, obj_id: Any) -> dict[str, Any] | None:
    return None if obj_id is None else _store(c, kind).get(obj_id)


def _register_accessors(kind: str, setters: dict[str, tuple[str, ...]], getters: tuple[str, ...],
                        sync: Any) -> None:
    def make_setter(fields: tuple[str, ...]) -> Any:
        def fn(c: Ctx, id: Any, *values: Any) -> None:
            obj = _get(c, kind, id)
            if obj is None:
                return
            for field, value in zip(fields, values, strict=False):
                obj[field] = value
            sync(c, obj)

        return fn

    def make_getter(field: str) -> Any:
        def fn(c: Ctx, id: Any) -> Any:
            obj = _get(c, kind, id)
            return None if obj is None else obj[field]

        return fn

    for name, fields in setters.items():
        builtin(f"{kind}.{name}")(make_setter(fields))
    for field in getters:
        builtin(f"{kind}.get_{field}")(make_getter(field))

    @builtin(f"{kind}.delete")
    def delete(c: Ctx, id: Any) -> None:
        if id is not None:
            _store(c, kind).pop(id, None)


# ---- box.* ---------------------------------------------------------------------------------------

CONSTANTS.update({
    "text.align_left": "left", "text.align_center": "center", "text.align_right": "right",
    "text.align_top": "top", "text.align_bottom": "bottom",
    "text.wrap_auto": "auto", "text.wrap_none": "none",
    "font.family_default": "default", "font.family_monospace": "monospace",
    "text.format_none": "none", "text.format_bold": "bold", "text.format_italic": "italic",
})


def _box_sync(c: Ctx, bx: dict[str, Any]) -> None:
    bx["t1"] = _to_time(c, bx["left"], bx["xloc"])
    bx["t2"] = _to_time(c, bx["right"], bx["xloc"])


@builtin("box.new")
def box_new(c: Ctx, left: Any, top: Any = None, right: Any = None, bottom: Any = None, border_color: Any = None,
            border_width: Any = 1, border_style: Any = "solid", extend: Any = "none", xloc: Any = "bar_index",
            bgcolor: Any = None, text: Any = "", text_size: Any = "auto", text_color: Any = None,
            text_halign: Any = "center", text_valign: Any = "center", **_ignored: Any) -> int:
    if right is None and bottom is None and top is not None and not isinstance(top, int | float):
        raise PineError("box.new(top_left, bottom_right) with chart.point is not supported; "
                        "use box.new(left, top, right, bottom)")
    bx = {"left": left, "top": top, "right": right, "bottom": bottom, "xloc": xloc or "bar_index",
          "border_color": border_color if border_color is not None else "#2196f3",
          "border_width": 1 if border_width is None else border_width, "border_style": border_style or "solid",
          "extend": extend or "none", "bgcolor": bgcolor if bgcolor is not None else "#2196f31a",
          "text": text or "", "text_size": text_size or "auto", "text_color": text_color or "#000000",
          "text_halign": text_halign or "center", "text_valign": text_valign or "center"}
    _box_sync(c, bx)
    return _add(c, "box", bx)


_register_accessors(
    "box",
    {"set_left": ("left",), "set_right": ("right",), "set_top": ("top",), "set_bottom": ("bottom",),
     "set_lefttop": ("left", "top"), "set_rightbottom": ("right", "bottom"),
     "set_bgcolor": ("bgcolor",), "set_border_color": ("border_color",), "set_border_width": ("border_width",),
     "set_border_style": ("border_style",), "set_extend": ("extend",), "set_text": ("text",),
     "set_text_color": ("text_color",), "set_text_size": ("text_size",), "set_text_halign": ("text_halign",),
     "set_text_valign": ("text_valign",), "set_xloc": ("left", "right", "xloc")},
    ("left", "right", "top", "bottom"),
    _box_sync,
)


@builtin("box.copy")
def box_copy(c: Ctx, id: Any) -> Any:
    bx = _get(c, "box", id)
    if bx is None:
        return None
    return _add(c, "box", {k: v for k, v in bx.items() if k != "id"})


# ---- label.* -------------------------------------------------------------------------------------

_LABEL_STYLES = (
    "none", "xcross", "cross", "triangleup", "triangledown", "flag", "circle", "arrowup", "arrowdown",
    "label_up", "label_down", "label_left", "label_right", "label_lower_left", "label_lower_right",
    "label_upper_left", "label_upper_right", "label_center", "square", "diamond", "text_outline",
)
CONSTANTS.update({f"label.style_{s}": s for s in _LABEL_STYLES})
CONSTANTS.update({"yloc.price": "price", "yloc.abovebar": "abovebar", "yloc.belowbar": "belowbar"})


def _label_sync(c: Ctx, lb: dict[str, Any]) -> None:
    lb["t"] = _to_time(c, lb["x"], lb["xloc"])


@builtin("label.new")
def label_new(c: Ctx, x: Any, y: Any = None, text: Any = "", xloc: Any = "bar_index", yloc: Any = "price",
              color: Any = None, style: Any = "label_down", textcolor: Any = None, size: Any = "normal",
              textalign: Any = "center", tooltip: Any = None, **_ignored: Any) -> int:
    if y is None and not isinstance(x, int | float):
        raise PineError("label.new(point) with chart.point is not supported; use label.new(x, y, text)")
    lb = {"x": x, "y": y, "xloc": xloc or "bar_index", "yloc": yloc or "price", "text": "" if text is None else text,
          "color": color if color is not None else "#2196f3", "style": style or "label_down",
          "textcolor": textcolor if textcolor is not None else "#ffffff", "size": size or "normal",
          "textalign": textalign or "center", "tooltip": tooltip}
    _label_sync(c, lb)
    return _add(c, "label", lb)


_register_accessors(
    "label",
    {"set_x": ("x",), "set_y": ("y",), "set_xy": ("x", "y"), "set_text": ("text",), "set_color": ("color",),
     "set_textcolor": ("textcolor",), "set_style": ("style",), "set_size": ("size",), "set_yloc": ("yloc",),
     "set_textalign": ("textalign",), "set_tooltip": ("tooltip",), "set_xloc": ("x", "xloc")},
    ("x", "y", "text"),
    _label_sync,
)


@builtin("label.copy")
def label_copy(c: Ctx, id: Any) -> Any:
    lb = _get(c, "label", id)
    if lb is None:
        return None
    return _add(c, "label", {k: v for k, v in lb.items() if k != "id"})
