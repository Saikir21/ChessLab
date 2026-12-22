"""BotMoveSelector — чистый (без движка и ввода-вывода) выбор хода бота.

На вход подаются кандидаты MultiPV Stockfish (ход, оценка в cp с точки зрения стороны
очереди хода), на выходе — ход с учётом силы и характера бота.
"""

from __future__ import annotations

import math
import random

import chess

from app.domains.bots.profiles import BotProfile
from app.domains.training.safety import PIECE_VALUES, is_square_hanging

Candidate = tuple[chess.Move, int]
CENTER = {chess.D4, chess.E4, chess.D5, chess.E5}
MATE_THRESHOLD = 8500


def style_bonus(board: chess.Board, move: chess.Move, profile: BotProfile) -> float:
    """Стилевой бонус хода в долях от profile.style_weight (≈ -1.5..+1.5)."""
    if profile.style_weight <= 0:
        return 0.0
    piece = board.piece_at(move.from_square)
    if piece is None:
        return 0.0
    bonus = 0.0
    opening = board.fullmove_number <= 12

    if profile.style == "aggressive":
        if board.is_capture(move):
            bonus += 0.8
        if board.gives_check(move):
            bonus += 1.0
        enemy_king = board.king(not board.turn)
        if enemy_king is not None and chess.square_distance(move.to_square, enemy_king) <= 2:
            bonus += 0.4
    elif profile.style == "positional":
        if (
            opening
            and piece.piece_type in (chess.KNIGHT, chess.BISHOP)
            and chess.square_rank(move.from_square) in (0, 7)
        ):
            bonus += 0.9
        if board.is_castling(move):
            bonus += 1.2
        if move.to_square in CENTER:
            bonus += 0.5
        if opening and piece.piece_type == chess.QUEEN:
            bonus -= 0.6
    elif profile.style == "cautious":
        after = board.copy(stack=False)
        after.push(move)
        if is_square_hanging(after, move.to_square):
            bonus -= 1.5
        if board.is_castling(move):
            bonus += 0.8
        if board.is_capture(move) and not board.gives_check(move):
            bonus -= 0.2
    return bonus * profile.style_weight


class BotMoveSelector:
    """Выбирает ход из кандидатов по распределению Больцмана со стилевыми бонусами."""

    def __init__(self, profile: BotProfile, rng: random.Random | None = None) -> None:
        self.profile = profile
        self.rng = rng or random.Random()

    def choose(self, board: chess.Board, candidates: list[Candidate]) -> chess.Move:
        legal = [c for c in candidates if c[0] in board.legal_moves]
        if not legal:
            moves = list(board.legal_moves)
            if not moves:
                raise ValueError("В позиции нет допустимых ходов.")
            return self.rng.choice(moves)

        legal.sort(key=lambda c: c[1], reverse=True)
        best_move, best_cp = legal[0]
        p = self.profile

        if p.temperature <= 0 or len(legal) == 1:
            return best_move

        # Мат в один ход бот видит всегда — иначе игра выглядит неестественно.
        if best_cp >= MATE_THRESHOLD:
            return best_move

        # Случайный «человеческий» промах, но в разумных пределах потери
        if self.rng.random() < p.blunder_chance:
            pool = [
                m
                for m, cp in legal[1:]
                if best_cp - cp <= p.max_blunder_loss and cp > -MATE_THRESHOLD
            ]
            if pool:
                return self.rng.choice(pool)

        weights: list[float] = []
        for move, cp in legal:
            delta = max(0.0, float(best_cp - cp))
            utility = -delta + style_bonus(board, move, p)
            weights.append(math.exp(utility / p.temperature))
        top = max(weights)
        norm = [max(w / top, 1e-9) for w in weights]
        return self.rng.choices([m for m, _ in legal], weights=norm, k=1)[0]


def expected_cp_loss(
    profile: BotProfile,
    board: chess.Board,
    candidates: list[Candidate],
    trials: int,
    seed: int = 7,
) -> float:
    """Средняя потеря (cp) относительно лучшего хода — метрика для калибровки силы."""
    selector = BotMoveSelector(profile, random.Random(seed))
    best = max(cp for _, cp in candidates)
    cp_by_move = dict(candidates)
    total = 0.0
    for _ in range(trials):
        mv = selector.choose(board, candidates[: profile.multipv])
        total += best - cp_by_move[mv]
    return total / trials


__all__ = [
    "PIECE_VALUES",
    "BotMoveSelector",
    "Candidate",
    "expected_cp_loss",
    "style_bonus",
]
