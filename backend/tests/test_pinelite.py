"""Parser and runtime semantics."""

import pytest

from app.features.scripts.pinelite.errors import PineError
from app.features.scripts.pinelite.runtime import run_script
from app.features.scripts.presets import PRESETS
from tests.conftest import make_bars, to_bardata

DATA = to_bardata(make_bars(120))


def run(src: str, **kw):  # type: ignore[no-untyped-def]
    return run_script(src, DATA, **kw)


def last(res, i: int = 0):  # type: ignore[no-untyped-def]
    return res["plots"][i]["values"][-1]


def test_var_persists_and_plain_reinitialises() -> None:
    res = run("indicator('t')\nvar total = 0\ntotal += 1\nn = 0\nn += 1\nplot(total)\nplot(n)")
    assert last(res, 0) == 120
    assert last(res, 1) == 1


def test_history_of_variables_and_expressions() -> None:
    res = run("indicator('t')\nx = bar_index * 2\nplot(x[3])\nplot((x + 1)[1])")
    assert last(res, 0) == (119 - 3) * 2
    assert last(res, 1) == 118 * 2 + 1


def test_if_else_chain_and_if_expression() -> None:
    src = """indicator('t')
label = if bar_index % 3 == 0
    1
else if bar_index % 3 == 1
    2
else
    3
plot(label)"""
    res = run(src)
    assert res["plots"][0]["values"][:6] == [1, 2, 3, 1, 2, 3]


def test_switch() -> None:
    src = """indicator('t')
mode = input.string("b", "Mode", options=["a", "b"])
v = switch mode
    "a" => 1
    "b" => 2
    => 0
plot(v)"""
    assert last(run(src)) == 2
    assert last(run(src, inputs={"Mode": "a"})) == 1


def test_functions_have_per_call_site_state() -> None:
    src = """indicator('t')
counter(step) =>
    var c = 0
    c += step
    c
plot(counter(1))
plot(counter(10))"""
    res = run(src)
    assert last(res, 0) == 120
    assert last(res, 1) == 1200


def test_multiline_function_and_tuple_return() -> None:
    src = """indicator('t')
f(a, b = 2) =>
    s = a + b
    [s, s * 2]
[p, q] = f(1)
plot(p)
plot(q)"""
    res = run(src)
    assert (last(res, 0), last(res, 1)) == (3, 6)


def test_line_continuation() -> None:
    src = """indicator('t')
x = 1 +
  2
y = math.max(1,
     5)
plot(x + y)"""
    assert last(run(src)) == 8


def test_for_loop_with_break() -> None:
    src = """indicator('t')
s = 0
for i = 1 to 10
    if i > 4
        break
    s += i
plot(s)"""
    assert last(run(src)) == 10


def test_na_propagation() -> None:
    res = run("indicator('t')\nplot(close[500] + 1)\nplot(na(close[500]) ? 1 : 0)\nplot(nz(close[500], 7))")
    assert last(res, 0) is None
    assert last(res, 1) == 1
    assert last(res, 2) == 7


def test_inputs_override_by_id_and_title() -> None:
    src = "indicator('t')\nlen = input.int(14, 'Length', minval=2)\nplot(len)"
    res = run(src)
    spec = res["inputs"][0]
    assert spec["title"] == "Length" and spec["value"] == 14
    assert last(run(src, inputs={spec["id"]: 30})) == 30
    assert last(run(src, inputs={"Length": 1})) == 2  # clamped to minval


def test_input_source_switches_series() -> None:
    src = "indicator('t')\ns = input.source(close, 'Src')\nplot(s)"
    assert last(run(src)) == DATA.close[-1]
    assert last(run(src, inputs={"Src": "high"})) == DATA.high[-1]


def test_outputs_shapes_hlines_alertconditions() -> None:
    src = """indicator('t', overlay=true)
up = close > open
plotshape(up, "Up", shape.triangleup, location.belowbar, color.green)
h = hline(50, "Mid")
alertcondition(up, "Bull bar", "close above open")"""
    res = run(src)
    assert res["meta"]["overlay"] is True
    assert res["hlines"][0]["price"] == 50
    n_up = sum(1 for c, o in zip(DATA.close, DATA.open, strict=True) if c > o)
    assert len(res["shapes"][0]["points"]) == n_up
    assert sum(res["alertconditions"][0]["values"]) == n_up


def test_dynamic_plot_colors() -> None:
    res = run("indicator('t')\nplot(close, color=close > open ? color.green : color.red)")
    assert "colors" in res["plots"][0]
    res = run("indicator('t')\nplot(close, color=color.new(color.red, 50))")
    assert res["plots"][0]["color"] == "#ff525280"


@pytest.mark.parametrize(
    ("src", "line", "fragment"),
    [
        ("indicator('t')\nplot(foo(close))", 2, "unknown function"),
        ("indicator('t')\nplot(close", 2, "unexpected end"),
        ("indicator('t')\nx := 1", 2, "must be declared"),
        ("indicator('t')\nplot(undefinedvar)", 2, "undeclared identifier"),
        ("indicator('t')\ntable.new(position.top_right, 2, 2)", 2, "not supported"),
        ("indicator('t')\n    x = 1", 2, "indentation"),
    ],
)
def test_errors_have_positions(src: str, line: int, fragment: str) -> None:
    with pytest.raises(PineError) as info:
        run(src)
    assert fragment in info.value.message
    assert info.value.line == line


def test_infinite_loop_is_stopped() -> None:
    with pytest.raises(PineError, match="iteration limit"):
        run("indicator('t')\nwhile true\n    x = 1")


@pytest.mark.parametrize("name", list(PRESETS))
def test_presets_run(name: str) -> None:
    res = run(PRESETS[name])
    assert res["plots"], name
    assert any(v is not None for v in res["plots"][0]["values"])
