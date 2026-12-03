"""AST nodes. Every node carries a unique `id` (stable for the same source) used to key
per-call-site state, plus its source position."""

from dataclasses import dataclass, field
from typing import Any


@dataclass(slots=True)
class Node:
    id: int
    line: int
    col: int


# ---- expressions ---------------------------------------------------------------------------


@dataclass(slots=True)
class Literal(Node):
    value: Any


@dataclass(slots=True)
class Name(Node):
    name: str  # dotted names are kept whole: "ta.sma", "color.red"


@dataclass(slots=True)
class ArrayLit(Node):
    items: list[Node]


@dataclass(slots=True)
class Unary(Node):
    op: str
    operand: Node


@dataclass(slots=True)
class Binary(Node):
    op: str
    left: Node
    right: Node


@dataclass(slots=True)
class Ternary(Node):
    cond: Node
    then: Node
    other: Node


@dataclass(slots=True)
class Index(Node):
    target: Node
    offset: Node


@dataclass(slots=True)
class Call(Node):
    callee: str
    args: list[Node]
    kwargs: dict[str, Node]


@dataclass(slots=True)
class IfExpr(Node):
    """`if` used as a statement or as the value of an assignment."""

    branches: list[tuple[Node | None, list[Node]]]  # (condition or None for else, body)


@dataclass(slots=True)
class SwitchExpr(Node):
    subject: Node | None
    cases: list[tuple[Node | None, list[Node]]]  # (match value / condition or None for default, body)


# ---- statements ----------------------------------------------------------------------------


@dataclass(slots=True)
class Decl(Node):
    name: str
    value: Node
    persistent: bool = False  # `var`


@dataclass(slots=True)
class TupleDecl(Node):
    names: list[str]
    value: Node


@dataclass(slots=True)
class Assign(Node):
    name: str
    op: str  # ":=", "+=", ...
    value: Node


@dataclass(slots=True)
class ForLoop(Node):
    var: str
    start: Node
    end: Node
    step: Node | None
    body: list[Node]


@dataclass(slots=True)
class WhileLoop(Node):
    cond: Node
    body: list[Node]


@dataclass(slots=True)
class Break(Node):
    pass


@dataclass(slots=True)
class Continue(Node):
    pass


@dataclass(slots=True)
class FuncDef(Node):
    name: str
    params: list[tuple[str, Node | None]]
    body: list[Node]


@dataclass(slots=True)
class ExprStmt(Node):
    expr: Node


@dataclass(slots=True)
class Script:
    body: list[Node]
    functions: dict[str, FuncDef] = field(default_factory=dict)
