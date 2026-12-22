"""Алгоритмы безопасности хода без LLM и без движка (python-chess).

- детектор одноходового зевка (мат в 1, потеря незащищённой/недостаточно защищённой фигуры);
- эвристическая подсказка, работающая даже при недоступном Stockfish.
"""

from __future__ import annotations

import chess

from app.schemas.chess import BlunderWarningSchema

PIECE_VALUES: dict[chess.PieceType, int] = {
    chess.PAWN: 1,
    chess.KNIGHT: 3,
    chess.BISHOP: 3,
    chess.ROOK: 5,
    chess.QUEEN: 9,
    chess.KING: 0,
}

PIECE_ACC_RU: dict[chess.PieceType, str] = {
    chess.PAWN: "пешку",
    chess.KNIGHT: "коня",
    chess.BISHOP: "слона",
    chess.ROOK: "ладью",
    chess.QUEEN: "ферзя",
    chess.KING: "короля",
}

GROSS_BLUNDER_THRESHOLD = 3  # минимум лёгкая фигура


def _captured_value(board: chess.Board, move: chess.Move) -> int:
    if board.is_en_passant(move):
        return PIECE_VALUES[chess.PAWN]
    victim = board.piece_at(move.to_square)
    return PIECE_VALUES[victim.piece_type] if victim else 0


def is_square_hanging(board: chess.Board, square: chess.Square) -> bool:
    """Фигура на поле атакована и не защищена (или атакована более дешёвой фигурой)."""
    piece = board.piece_at(square)
    if piece is None or piece.piece_type == chess.KING:
        return False
    enemy = not piece.color
    attackers = board.attackers(enemy, square)
    if not attackers:
        return False
    if not board.is_attacked_by(piece.color, square):
        return True
    cheapest = min(
        PIECE_VALUES[p.piece_type] for sq in attackers if (p := board.piece_at(sq)) is not None
    )
    return cheapest < PIECE_VALUES[piece.piece_type]


def max_capture_gain(board: chess.Board) -> tuple[int, chess.Move | None]:
    """Максимальный немедленный выигрыш материала стороной очереди хода (упрощённый SEE)."""
    best_gain = 0
    best_move: chess.Move | None = None
    for move in board.legal_moves:
        if not board.is_capture(move):
            continue
        victim_value = _captured_value(board, move)
        attacker = board.piece_at(move.from_square)
        attacker_value = PIECE_VALUES[attacker.piece_type] if attacker else 0
        if attacker is not None and attacker.piece_type == chess.KING:
            attacker_value = 100  # король не может бить защищённую фигуру
        after = board.copy(stack=False)
        after.push(move)
        defended = after.is_attacked_by(after.turn, move.to_square)
        gain = victim_value - attacker_value if defended else victim_value
        if gain > best_gain:
            best_gain = gain
            best_move = move
    return best_gain, best_move


def find_mate_in_one(board: chess.Board) -> chess.Move | None:
    for move in board.legal_moves:
        board.push(move)
        mate = board.is_checkmate()
        board.pop()
        if mate:
            return move
    return None


def _opponent_gain_if_passed(board: chess.Board) -> int:
    """Что соперник мог бы выиграть, если бы ход был у него (до нашего хода)."""
    if board.is_check():
        return 0
    probe = board.copy(stack=False)
    probe.push(chess.Move.null())
    return max_capture_gain(probe)[0]


def detect_blunder(board_before: chess.Board, move: chess.Move) -> BlunderWarningSchema | None:
    """Проверяет, не является ли ход игрока грубым одноходовым зевком."""
    if move not in board_before.legal_moves:
        return None
    san = board_before.san(move)
    captured = _captured_value(board_before, move)
    after = board_before.copy(stack=False)
    after.push(move)
    if after.is_game_over(claim_draw=False):
        return None

    mate_move = find_mate_in_one(after)
    if mate_move is not None:
        return BlunderWarningSchema(
            move_san=san,
            severity="mate",
            message_ru=f"Осторожно: после {san} соперник ставит мат одним ходом!",
            threat_uci=mate_move.uci(),
            squares=[chess.square_name(mate_move.to_square)],
        )

    gain_after, threat = max_capture_gain(after)
    if threat is None:
        return None
    net_loss = gain_after - captured
    if net_loss < GROSS_BLUNDER_THRESHOLD:
        return None
    if gain_after <= _opponent_gain_if_passed(board_before):
        return None  # фигура висела и до хода — это не новый зевок этим ходом

    victim = after.piece_at(threat.to_square)
    victim_name = PIECE_ACC_RU[victim.piece_type] if victim else "фигуру"
    sq = chess.square_name(threat.to_square)
    return BlunderWarningSchema(
        move_san=san,
        severity="material",
        message_ru=(
            f"Возможно, зевок: после {san} соперник может забрать {victim_name} на {sq}. "
            "Проверьте шахи, взятия и угрозы."
        ),
        threat_uci=threat.uci(),
        squares=[sq],
    )


def _positional_score(board: chess.Board, move: chess.Move) -> float:
    piece = board.piece_at(move.from_square)
    if piece is None:
        return 0.0
    score = 0.0
    if board.is_castling(move):
        score += 0.6
    if (
        board.fullmove_number <= 10
        and piece.piece_type in (chess.KNIGHT, chess.BISHOP)
        and chess.square_rank(move.from_square) in (0, 7)
    ):
        score += 0.5
    if move.to_square in (chess.D4, chess.E4, chess.D5, chess.E5):
        score += 0.3
    if board.fullmove_number <= 8 and piece.piece_type in (chess.QUEEN, chess.KING):
        score -= 0.5
    return score


def heuristic_hint(board: chess.Board) -> tuple[chess.Move, str]:
    """Подсказка без движка: мат → выигрыш материала → безопасный полезный ход."""
    moves = list(board.legal_moves)
    if not moves:
        raise ValueError("В позиции нет допустимых ходов.")

    mate = find_mate_in_one(board)
    if mate is not None:
        return mate, "Есть мат в один ход!"

    best: tuple[float, chess.Move] | None = None
    for move in moves:
        gain = _captured_value(board, move) if board.is_capture(move) else 0
        after = board.copy(stack=False)
        after.push(move)
        if find_mate_in_one(after) is not None:
            score = -1000.0
        else:
            opp_gain, _ = max_capture_gain(after)
            score = gain - opp_gain + _positional_score(board, move)
            if after.is_check():
                score += 0.2
        if best is None or score > best[0]:
            best = (score, move)

    assert best is not None
    score, move = best
    if board.is_capture(move) and score >= 1:
        text = "Можно выиграть материал — посмотрите на незащищённые фигуры соперника."
    elif _opponent_gain_if_passed(board) >= GROSS_BLUNDER_THRESHOLD:
        text = "Ваша фигура под ударом — сначала позаботьтесь о её безопасности."
    else:
        text = "Безопасный ход: развивайте фигуры и не оставляйте их без защиты."
    return move, text
