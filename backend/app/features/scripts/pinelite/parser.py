"""Recursive-descent parser for the supported Pine subset."""

from app.features.scripts.pinelite import ast as A
from app.features.scripts.pinelite.errors import PineError
from app.features.scripts.pinelite.lexer import TYPE_WORDS, Line, Token, logical_lines

ASSIGN_OPS = {":=", "+=", "-=", "*=", "/=", "%="}
COMPARE_OPS = {"==", "!=", "<", ">", "<=", ">="}


class Tokens:
    def __init__(self, tokens: list[Token], lineno: int) -> None:
        self.toks = tokens
        self.pos = 0
        self.lineno = lineno

    def peek(self, offset: int = 0) -> Token | None:
        i = self.pos + offset
        return self.toks[i] if i < len(self.toks) else None

    def at_end(self) -> bool:
        return self.pos >= len(self.toks)

    def next(self) -> Token:
        tok = self.peek()
        if tok is None:
            raise PineError("unexpected end of line", self.lineno, 0)
        self.pos += 1
        return tok

    def is_op(self, value: str, offset: int = 0) -> bool:
        tok = self.peek(offset)
        return tok is not None and tok.kind == "op" and tok.value == value

    def is_kw(self, value: str, offset: int = 0) -> bool:
        tok = self.peek(offset)
        return tok is not None and tok.kind == "kw" and tok.value == value

    def expect_op(self, value: str) -> Token:
        tok = self.next()
        if tok.kind != "op" or tok.value != value:
            raise PineError(f"expected {value!r}, got {tok.value!r}", tok.line, tok.col)
        return tok

    def expect_name(self) -> Token:
        tok = self.next()
        if tok.kind != "name":
            raise PineError(f"expected a name, got {tok.value!r}", tok.line, tok.col)
        return tok


class Parser:
    def __init__(self, source: str) -> None:
        self.lines = logical_lines(source)
        self.i = 0
        self._ids = 0
        self.functions: dict[str, A.FuncDef] = {}

    def nid(self) -> int:
        self._ids += 1
        return self._ids

    # ---- blocks ----------------------------------------------------------------------------

    def parse(self) -> A.Script:
        body = self.block(0)
        if self.i < len(self.lines):
            line = self.lines[self.i]
            raise PineError("unexpected indentation", line.lineno, 1)
        return A.Script(body, self.functions)

    def block(self, level: int) -> list[A.Node]:
        stmts: list[A.Node] = []
        while self.i < len(self.lines):
            line = self.lines[self.i]
            if line.indent < level:
                break
            if line.indent > level:
                raise PineError("unexpected indentation", line.lineno, 1)
            self.i += 1
            stmt = self.statement(line, level)
            if stmt is not None:
                stmts.append(stmt)
        return stmts

    def child_block(self, level: int, owner: Line) -> list[A.Node]:
        if self.i >= len(self.lines) or self.lines[self.i].indent != level + 1:
            raise PineError("expected an indented block", owner.lineno, 1)
        return self.block(level + 1)

    # ---- statements ------------------------------------------------------------------------

    def statement(self, line: Line, level: int) -> A.Node | None:
        ts = Tokens(line.tokens, line.lineno)
        first = ts.peek()
        assert first is not None
        pos = (first.line, first.col)

        if first.kind == "kw":
            if first.value == "if":
                return self.if_expr(ts, line, level)
            if first.value == "switch":
                return self.switch_expr(ts, line, level)
            if first.value == "for":
                return self.for_loop(ts, line, level)
            if first.value == "while":
                ts.next()
                cond = self.expr(ts)
                self._end(ts)
                return A.WhileLoop(self.nid(), *pos, cond, self.child_block(level, line))
            if first.value in ("break", "continue"):
                ts.next()
                self._end(ts)
                return (A.Break if first.value == "break" else A.Continue)(self.nid(), *pos)
            if first.value in ("var", "varip"):
                ts.next()
                self._skip_types(ts)
                name = ts.expect_name()
                ts.expect_op("=")
                return A.Decl(self.nid(), *pos, name.value, self.rhs(ts, line, level), persistent=True)
            if first.value == "else":
                raise PineError("'else' without a matching 'if'", *pos)

        if first.kind == "name" and ts.is_op("(", 1) and self._is_funcdef(ts):
            return self.func_def(ts, line, level)

        if first.kind == "op" and first.value == "[" and self._is_tuple_decl(ts):
            ts.next()
            names = [ts.expect_name().value]
            while ts.is_op(","):
                ts.next()
                names.append(ts.expect_name().value)
            ts.expect_op("]")
            ts.expect_op("=")
            return A.TupleDecl(self.nid(), *pos, names, self.rhs(ts, line, level))

        if first.kind == "name":
            save = ts.pos
            self._skip_types(ts)
            name = ts.peek()
            nxt = ts.peek(1)
            if name is not None and name.kind == "name" and nxt is not None and nxt.kind == "op":
                if nxt.value == "=":
                    ts.pos += 2
                    return A.Decl(self.nid(), *pos, name.value, self.rhs(ts, line, level))
                if nxt.value in ASSIGN_OPS and ts.pos == save:
                    ts.pos += 2
                    return A.Assign(self.nid(), *pos, name.value, nxt.value, self.rhs(ts, line, level))
            ts.pos = save

        expr = self.expr(ts)
        self._end(ts)
        return A.ExprStmt(self.nid(), *pos, expr)

    def _end(self, ts: Tokens) -> None:
        tok = ts.peek()
        if tok is not None:
            raise PineError(f"unexpected {tok.value!r}", tok.line, tok.col)

    def _skip_types(self, ts: Tokens) -> None:
        while True:
            tok, nxt = ts.peek(), ts.peek(1)
            if tok is not None and tok.kind == "name" and tok.value in TYPE_WORDS and nxt is not None and nxt.kind == "name":
                ts.next()
            else:
                return

    def _is_funcdef(self, ts: Tokens) -> bool:
        depth = 0
        for j in range(ts.pos + 1, len(ts.toks)):
            t = ts.toks[j]
            if t.kind == "op" and t.value in "([":
                depth += 1
            elif t.kind == "op" and t.value in ")]":
                depth -= 1
                if depth == 0:
                    nxt = ts.toks[j + 1] if j + 1 < len(ts.toks) else None
                    return nxt is not None and nxt.kind == "op" and nxt.value == "=>"
        return False

    def _is_tuple_decl(self, ts: Tokens) -> bool:
        for j in range(ts.pos, len(ts.toks) - 1):
            if ts.toks[j].kind == "op" and ts.toks[j].value == "]":
                nxt = ts.toks[j + 1]
                return nxt.kind == "op" and nxt.value == "="
        return False

    def rhs(self, ts: Tokens, line: Line, level: int) -> A.Node:
        if ts.is_kw("if"):
            return self.if_expr(ts, line, level)
        if ts.is_kw("switch"):
            return self.switch_expr(ts, line, level)
        value = self.expr(ts)
        self._end(ts)
        return value

    def if_expr(self, ts: Tokens, line: Line, level: int) -> A.IfExpr:
        tok = ts.next()  # 'if'
        cond = self.expr(ts)
        self._end(ts)
        branches: list[tuple[A.Node | None, list[A.Node]]] = [(cond, self.child_block(level, line))]
        while self.i < len(self.lines):
            nxt = self.lines[self.i]
            if nxt.indent != level or not nxt.tokens or nxt.tokens[0].kind != "kw" or nxt.tokens[0].value != "else":
                break
            self.i += 1
            ets = Tokens(nxt.tokens, nxt.lineno)
            ets.next()
            if ets.is_kw("if"):
                ets.next()
                econd = self.expr(ets)
                self._end(ets)
                branches.append((econd, self.child_block(level, nxt)))
            else:
                self._end(ets)
                branches.append((None, self.child_block(level, nxt)))
                break
        return A.IfExpr(self.nid(), tok.line, tok.col, branches)

    def switch_expr(self, ts: Tokens, line: Line, level: int) -> A.SwitchExpr:
        tok = ts.next()  # 'switch'
        subject = None if ts.at_end() else self.expr(ts)
        self._end(ts)
        cases: list[tuple[A.Node | None, list[A.Node]]] = []
        if self.i >= len(self.lines) or self.lines[self.i].indent != level + 1:
            raise PineError("switch needs indented cases", tok.line, tok.col)
        while self.i < len(self.lines) and self.lines[self.i].indent == level + 1:
            case_line = self.lines[self.i]
            self.i += 1
            arrow = next(
                (k for k, t in enumerate(case_line.tokens) if t.kind == "op" and t.value == "=>"), None
            )
            if arrow is None:
                raise PineError("switch case needs '=>'", case_line.lineno, 1)
            left = case_line.tokens[:arrow]
            right = case_line.tokens[arrow + 1 :]
            match: A.Node | None = None
            if left:
                lts = Tokens(left, case_line.lineno)
                match = self.expr(lts)
                self._end(lts)
            if right:
                rts = Tokens(right, case_line.lineno)
                body: list[A.Node] = [A.ExprStmt(self.nid(), right[0].line, right[0].col, self.expr(rts))]
                self._end(rts)
            else:
                body = self.child_block(level + 1, case_line)
            cases.append((match, body))
        return A.SwitchExpr(self.nid(), tok.line, tok.col, subject, cases)

    def for_loop(self, ts: Tokens, line: Line, level: int) -> A.ForLoop:
        tok = ts.next()  # 'for'
        if ts.is_op("[", 0) or ts.is_kw("in", 2):
            raise PineError("'for ... in' loops are not supported yet", tok.line, tok.col)
        var = ts.expect_name().value
        ts.expect_op("=")
        start = self.expr(ts)
        if not ts.is_kw("to"):
            raise PineError("expected 'to' in for loop", tok.line, tok.col)
        ts.next()
        end = self.expr(ts)
        step = None
        if ts.is_kw("by"):
            ts.next()
            step = self.expr(ts)
        self._end(ts)
        return A.ForLoop(self.nid(), tok.line, tok.col, var, start, end, step, self.child_block(level, line))

    def func_def(self, ts: Tokens, line: Line, level: int) -> A.FuncDef:
        name = ts.expect_name()
        ts.expect_op("(")
        params: list[tuple[str, A.Node | None]] = []
        while not ts.is_op(")"):
            self._skip_types(ts)
            pname = ts.expect_name().value
            default = None
            if ts.is_op("="):
                ts.next()
                default = self.expr(ts)
            params.append((pname, default))
            if ts.is_op(","):
                ts.next()
        ts.expect_op(")")
        ts.expect_op("=>")
        if ts.at_end():
            body = self.child_block(level, line)
        else:
            first = ts.peek()
            assert first is not None
            body = [A.ExprStmt(self.nid(), first.line, first.col, self.expr(ts))]
            self._end(ts)
        fn = A.FuncDef(self.nid(), name.line, name.col, name.value, params, body)
        self.functions[name.value] = fn
        return fn

    # ---- expressions -----------------------------------------------------------------------

    def expr(self, ts: Tokens) -> A.Node:
        return self.ternary(ts)

    def ternary(self, ts: Tokens) -> A.Node:
        cond = self.or_(ts)
        if ts.is_op("?"):
            tok = ts.next()
            then = self.ternary(ts)
            ts.expect_op(":")
            other = self.ternary(ts)
            return A.Ternary(self.nid(), tok.line, tok.col, cond, then, other)
        return cond

    def or_(self, ts: Tokens) -> A.Node:
        left = self.and_(ts)
        while ts.is_kw("or"):
            tok = ts.next()
            left = A.Binary(self.nid(), tok.line, tok.col, "or", left, self.and_(ts))
        return left

    def and_(self, ts: Tokens) -> A.Node:
        left = self.not_(ts)
        while ts.is_kw("and"):
            tok = ts.next()
            left = A.Binary(self.nid(), tok.line, tok.col, "and", left, self.not_(ts))
        return left

    def not_(self, ts: Tokens) -> A.Node:
        if ts.is_kw("not"):
            tok = ts.next()
            return A.Unary(self.nid(), tok.line, tok.col, "not", self.not_(ts))
        return self.compare(ts)

    def compare(self, ts: Tokens) -> A.Node:
        left = self.additive(ts)
        while (tok := ts.peek()) is not None and tok.kind == "op" and tok.value in COMPARE_OPS:
            ts.next()
            left = A.Binary(self.nid(), tok.line, tok.col, tok.value, left, self.additive(ts))
        return left

    def additive(self, ts: Tokens) -> A.Node:
        left = self.multiplicative(ts)
        while (tok := ts.peek()) is not None and tok.kind == "op" and tok.value in ("+", "-"):
            ts.next()
            left = A.Binary(self.nid(), tok.line, tok.col, tok.value, left, self.multiplicative(ts))
        return left

    def multiplicative(self, ts: Tokens) -> A.Node:
        left = self.unary(ts)
        while (tok := ts.peek()) is not None and tok.kind == "op" and tok.value in ("*", "/", "%"):
            ts.next()
            left = A.Binary(self.nid(), tok.line, tok.col, tok.value, left, self.unary(ts))
        return left

    def unary(self, ts: Tokens) -> A.Node:
        tok = ts.peek()
        if tok is not None and tok.kind == "op" and tok.value in ("-", "+"):
            ts.next()
            return A.Unary(self.nid(), tok.line, tok.col, tok.value, self.unary(ts))
        return self.postfix(ts)

    def postfix(self, ts: Tokens) -> A.Node:
        node = self.primary(ts)
        while True:
            if ts.is_op("."):
                dot = ts.next()
                attr = ts.next()
                if not isinstance(node, A.Name) or attr.kind not in ("name", "kw"):
                    raise PineError("unsupported member access", dot.line, dot.col)
                node = A.Name(node.id, node.line, node.col, f"{node.name}.{attr.value}")
            elif ts.is_op("("):
                if not isinstance(node, A.Name):
                    raise PineError("only named functions can be called", node.line, node.col)
                node = self.call(ts, node)
            elif ts.is_op("["):
                tok = ts.next()
                offset = self.expr(ts)
                ts.expect_op("]")
                node = A.Index(self.nid(), tok.line, tok.col, node, offset)
            else:
                return node

    def call(self, ts: Tokens, callee: A.Name) -> A.Call:
        ts.expect_op("(")
        args: list[A.Node] = []
        kwargs: dict[str, A.Node] = {}
        while not ts.is_op(")"):
            tok = ts.peek()
            if tok is not None and tok.kind == "name" and ts.is_op("=", 1):
                ts.next()
                ts.next()
                kwargs[tok.value] = self.expr(ts)
            else:
                if kwargs:
                    raise PineError("positional argument after keyword argument", callee.line, callee.col)
                args.append(self.expr(ts))
            if ts.is_op(","):
                ts.next()
            elif not ts.is_op(")"):
                bad = ts.next()
                raise PineError(f"expected ',' or ')', got {bad.value!r}", bad.line, bad.col)
        ts.expect_op(")")
        return A.Call(self.nid(), callee.line, callee.col, callee.name, args, kwargs)

    def primary(self, ts: Tokens) -> A.Node:
        tok = ts.next()
        if tok.kind == "number":
            text = tok.value
            value: float | int = int(text) if text.isdigit() else float(text)
            return A.Literal(self.nid(), tok.line, tok.col, value)
        if tok.kind == "string":
            raw = tok.value[1:-1]
            return A.Literal(self.nid(), tok.line, tok.col, bytes(raw, "utf-8").decode("unicode_escape"))
        if tok.kind == "color":
            return A.Literal(self.nid(), tok.line, tok.col, tok.value.lower())
        if tok.kind == "kw":
            if tok.value in ("true", "false"):
                return A.Literal(self.nid(), tok.line, tok.col, tok.value == "true")
            if tok.value == "na":
                return A.Name(self.nid(), tok.line, tok.col, "na")
            raise PineError(f"unexpected keyword {tok.value!r}", tok.line, tok.col)
        if tok.kind == "name":
            return A.Name(self.nid(), tok.line, tok.col, tok.value)
        if tok.kind == "op" and tok.value == "(":
            inner = self.expr(ts)
            ts.expect_op(")")
            return inner
        if tok.kind == "op" and tok.value == "[":
            items: list[A.Node] = []
            while not ts.is_op("]"):
                items.append(self.expr(ts))
                if ts.is_op(","):
                    ts.next()
            ts.expect_op("]")
            return A.ArrayLit(self.nid(), tok.line, tok.col, items)
        raise PineError(f"unexpected {tok.value!r}", tok.line, tok.col)


def parse(source: str) -> A.Script:
    return Parser(source).parse()
