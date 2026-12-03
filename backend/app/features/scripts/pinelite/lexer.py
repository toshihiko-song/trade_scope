"""Tokenizer. Physical lines are first joined into logical lines (Pine continuation rules),
then each logical line is tokenized. Block structure comes from each logical line's indent."""

import re
from dataclasses import dataclass

from app.features.scripts.pinelite.errors import PineError

KEYWORDS = {
    "if", "else", "for", "to", "by", "while", "break", "continue", "var", "varip",
    "and", "or", "not", "true", "false", "na", "switch", "in",
}
TYPE_WORDS = {"int", "float", "bool", "string", "color", "series", "simple", "const", "input",
              "line", "box", "label", "linefill", "table"}

TOKEN_RE = re.compile(
    r"""
    (?P<ws>[ \t]+)
  | (?P<color>\#[0-9a-fA-F]{8}\b|\#[0-9a-fA-F]{6}\b)
  | (?P<number>(?:\d+\.\d*|\.\d+|\d+)(?:[eE][+-]?\d+)?)
  | (?P<string>"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')
  | (?P<name>[A-Za-z_][A-Za-z_0-9]*)
  | (?P<op>:=|\+=|-=|\*=|/=|%=|=>|==|!=|<=|>=|[-+*/%<>=?:()\[\],.])
    """,
    re.VERBOSE,
)

CONTINUE_ENDINGS = (",", "(", "[", "+", "-", "*", "/", "%", "?", ":", "=", "==", "!=", "<", ">", "<=", ">=", ":=")
CONTINUE_WORDS = ("and", "or", "not")


@dataclass(frozen=True, slots=True)
class Token:
    kind: str  # number | string | color | name | op | kw
    value: str
    line: int
    col: int


@dataclass(slots=True)
class Line:
    indent: int  # block level (4 spaces or 1 tab per level)
    tokens: list[Token]
    lineno: int


def _strip_comment(text: str) -> str:
    out, quote, i = [], None, 0
    while i < len(text):
        ch = text[i]
        if quote:
            out.append(ch)
            if ch == "\\" and i + 1 < len(text):
                out.append(text[i + 1])
                i += 2
                continue
            if ch == quote:
                quote = None
        elif ch in "\"'":
            quote = ch
            out.append(ch)
        elif text.startswith("//", i):
            break
        else:
            out.append(ch)
        i += 1
    return "".join(out).rstrip()


def _indent_width(text: str) -> int:
    width = 0
    for ch in text:
        if ch == " ":
            width += 1
        elif ch == "\t":
            width += 4
        else:
            break
    return width


def tokenize_line(text: str, lineno: int, col_offset: int = 0) -> list[Token]:
    tokens: list[Token] = []
    pos = 0
    while pos < len(text):
        m = TOKEN_RE.match(text, pos)
        if not m:
            raise PineError(f"unexpected character {text[pos]!r}", lineno, pos + 1 + col_offset)
        kind = m.lastgroup or ""
        value = m.group()
        if kind != "ws":
            if kind == "name" and value in KEYWORDS:
                kind = "kw"
            tokens.append(Token(kind, value, lineno, m.start() + 1 + col_offset))
        pos = m.end()
    return tokens


def _bracket_delta(tokens: list[Token]) -> int:
    depth = 0
    for t in tokens:
        if t.kind == "op":
            if t.value in "([":
                depth += 1
            elif t.value in ")]":
                depth -= 1
    return depth


def logical_lines(source: str) -> list[Line]:
    lines: list[Line] = []
    depth = 0
    for idx, raw in enumerate(source.splitlines(), start=1):
        text = _strip_comment(raw)
        if not text.strip():
            continue
        width = _indent_width(text)
        tokens = tokenize_line(text, idx)
        if lines:
            prev = lines[-1]
            last = prev.tokens[-1]
            ends_open = (last.kind == "op" and last.value in CONTINUE_ENDINGS) or (
                last.kind == "kw" and last.value in CONTINUE_WORDS
            )
            # Pine: a continuation line is indented by a non-multiple of 4.
            if depth > 0 or ends_open or width % 4 != 0:
                prev.tokens.extend(tokens)
                depth += _bracket_delta(tokens)
                continue
        if width % 4 != 0:
            raise PineError("indentation must be a multiple of 4 spaces (or tabs)", idx, 1)
        lines.append(Line(width // 4, tokens, idx))
        depth = _bracket_delta(tokens)
    return lines
