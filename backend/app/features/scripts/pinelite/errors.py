class PineError(Exception):
    """A script error with a 1-based source position."""

    def __init__(self, message: str, line: int = 0, col: int = 0) -> None:
        super().__init__(message)
        self.message = message
        self.line = line
        self.col = col

    def to_dict(self) -> dict[str, str | int]:
        return {"message": self.message, "line": self.line, "col": self.col}

    def __str__(self) -> str:
        return f"{self.message} (line {self.line}:{self.col})" if self.line else self.message
