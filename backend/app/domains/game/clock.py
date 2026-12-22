"""Шахматные часы с добавлением времени (Фишер). Серверный источник истины."""

from __future__ import annotations

import time
from dataclasses import dataclass
from typing import Any

from app.schemas.chess import ClockStateSchema, PieceColor


def _other(color: PieceColor) -> PieceColor:
    return "black" if color == "white" else "white"


@dataclass
class ChessClock:
    initial_ms: int
    increment_ms: int
    white_ms: int
    black_ms: int
    running: PieceColor | None = None
    started_at: float | None = None  # time.time() момента запуска текущего отсчёта

    @classmethod
    def create(cls, initial_seconds: int, increment_seconds: int) -> ChessClock:
        ms = initial_seconds * 1000
        return cls(ms, increment_seconds * 1000, ms, ms)

    def remaining(self, color: PieceColor, now: float | None = None) -> int:
        base = self.white_ms if color == "white" else self.black_ms
        if self.running == color and self.started_at is not None:
            now = time.time() if now is None else now
            base -= int((now - self.started_at) * 1000)
        return max(0, base)

    def _set(self, color: PieceColor, value: int) -> None:
        if color == "white":
            self.white_ms = value
        else:
            self.black_ms = value

    def start(self, color: PieceColor, now: float | None = None) -> None:
        self.running = color
        self.started_at = time.time() if now is None else now

    def stop(self, now: float | None = None) -> None:
        if self.running is not None:
            self._set(self.running, self.remaining(self.running, now))
        self.running = None
        self.started_at = None

    def press(self, mover: PieceColor, now: float | None = None) -> bool:
        """Фиксирует ход стороны mover. Возвращает False, если её время уже истекло."""
        now = time.time() if now is None else now
        left = self.remaining(mover, now)
        if self.running is not None and left <= 0:
            self.stop(now)
            return False
        # До первого нажатия часы не идут, добавление начисляется за каждый сделанный ход
        self._set(mover, left + self.increment_ms)
        self.start(_other(mover), now)
        return True

    def flagged(self, now: float | None = None) -> PieceColor | None:
        if self.running is not None and self.remaining(self.running, now) <= 0:
            return self.running
        return None

    def to_schema(self, now: float | None = None) -> ClockStateSchema:
        return ClockStateSchema(
            initial_ms=self.initial_ms,
            increment_ms=self.increment_ms,
            white_ms=self.remaining("white", now),
            black_ms=self.remaining("black", now),
            running=self.running,
        )

    def to_dict(self) -> dict[str, Any]:
        return {
            "initial_ms": self.initial_ms,
            "increment_ms": self.increment_ms,
            "white_ms": self.remaining("white"),
            "black_ms": self.remaining("black"),
            "running": self.running,
        }

    @classmethod
    def from_dict(cls, raw: dict[str, Any]) -> ChessClock:
        clock = cls(
            int(raw["initial_ms"]),
            int(raw["increment_ms"]),
            int(raw["white_ms"]),
            int(raw["black_ms"]),
        )
        # Пока сервер был выключен, часы стояли — продолжаем с момента загрузки
        running = raw.get("running")
        if running in ("white", "black"):
            clock.start(running)
        return clock
