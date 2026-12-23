"""Чистый доменный сервис шахматных правил на базе python-chess.

python-chess является единственным источником истины относительно:
- легальности ходов (включая рокировку, взятие на проходе, превращение пешки);
- шаха, мата, пата;
- ничьих по троекратному/пятикратному повторению, правилу 50 и 75 ходов и недостатку материала;
- валидации FEN и генерации PGN;
- форматирования английской, русской и фигурной нотации.
"""

from __future__ import annotations

import datetime as dt
import math
from dataclasses import dataclass, field

import chess
import chess.pgn

from app.schemas.chess import (
    GameResultSchema,
    MaterialStateSchema,
    MoveRecordSchema,
    PieceColor,
)


@dataclass(frozen=True, slots=True)
class FenLegalMovesAnalysis:
    """Чистый доменный результат расчёта легальных ходов позиции FEN (без HTTP DTO)."""

    valid: bool
    turn: PieceColor | None = None
    legal_dests: dict[str, list[str]] = field(default_factory=dict)
    is_check: bool = False
    error_ru: str | None = None


PIECE_VALUES: dict[int, int] = {
    chess.PAWN: 1,
    chess.KNIGHT: 3,
    chess.BISHOP: 3,
    chess.ROOK: 5,
    chess.QUEEN: 9,
}

CAPTURE_DISPLAY_ORDER: dict[str, int] = {
    "q": 0,
    "r": 1,
    "b": 2,
    "n": 3,
    "p": 4,
    "Q": 0,
    "R": 1,
    "B": 2,
    "N": 3,
    "P": 4,
}

SAN_TO_RU_MAP: tuple[tuple[str, str], ...] = (
    ("O-O-O", "0-0-0"),
    ("O-O", "0-0"),
    ("K", "Кр"),
    ("Q", "Ф"),
    ("R", "Л"),
    ("B", "С"),
    ("N", "К"),
)

SAN_TO_FIGURINE_MAP: tuple[tuple[str, str], ...] = (
    ("O-O-O", "0-0-0"),
    ("O-O", "0-0"),
    ("K", "♔"),
    ("Q", "♕"),
    ("R", "♖"),
    ("B", "♗"),
    ("N", "♘"),
)


def _build_status_errors_ru() -> list[tuple[int, str]]:
    candidates: list[tuple[str, str]] = [
        ("STATUS_MISSING_KING", "На доске отсутствует один из королей."),
        ("STATUS_NO_WHITE_KING", "На доске отсутствует белый король."),
        ("STATUS_NO_BLACK_KING", "На доске отсутствует чёрный король."),
        ("STATUS_TOO_MANY_KINGS", "На доске слишком много королей."),
        (
            "STATUS_PAWNS_ON_BACKRANK",
            "Пешки не могут находиться на 1-й или 8-й горизонтали.",
        ),
        (
            "STATUS_TOO_MUCH_MATERIAL",
            "Превышено допустимое количество фигур или пешек на доске.",
        ),
        ("STATUS_TOO_MANY_WHITE_PAWNS", "У белых больше 8 пешек."),
        ("STATUS_TOO_MANY_BLACK_PAWNS", "У чёрных больше 8 пешек."),
        ("STATUS_TOO_MANY_WHITE_PIECES", "У белых слишком много фигур."),
        ("STATUS_TOO_MANY_BLACK_PIECES", "У чёрных слишком много фигур."),
        (
            "STATUS_INVALID_CASTLING_RIGHTS",
            "Некорректные флаги рокировки в строке FEN.",
        ),
        ("STATUS_BAD_CASTLING_RIGHTS", "Некорректные флаги рокировки в строке FEN."),
        (
            "STATUS_INVALID_EP_SQUARE",
            "Некорректное поле взятия на проходе в строке FEN.",
        ),
        (
            "STATUS_OPPOSITE_CHECK",
            "Сторона, которой не принадлежит ход, уже находится под шахом.",
        ),
        ("STATUS_IMPOSSIBLE_CHECK", "Невозможная геометрия шаха на доске."),
        ("STATUS_EMPTY_BOARD", "Доска полностью пуста."),
        ("STATUS_EMPTY", "Доска полностью пуста."),
    ]
    result: list[tuple[int, str]] = []
    for attr_name, message in candidates:
        mask = getattr(chess, attr_name, None)
        if mask is not None:
            result.append((int(mask), message))
    return result


STATUS_ERRORS_RU: list[tuple[int, str]] = _build_status_errors_ru()


def san_to_russian(san: str) -> str:
    """Преобразует стандартную SAN-запись хода в русскую алгебраическую нотацию."""
    result = san
    for src, dst in SAN_TO_RU_MAP:
        result = result.replace(src, dst)
    return result


def san_to_figurine(san: str) -> str:
    """Преобразует стандартную SAN-запись хода в фигурную нотацию."""
    result = san
    for src, dst in SAN_TO_FIGURINE_MAP:
        result = result.replace(src, dst)
    return result


def cp_to_win_percent(cp: int | None = None, mate: int | None = None) -> float:
    """Переводит оценку Stockfish (с точки зрения белых) в вероятность победы белых [0..100]."""
    if mate is not None:
        if mate > 0:
            return 100.0
        if mate < 0:
            return 0.0
    if cp is None:
        return 50.0
    clamped = max(-2500, min(2500, cp))
    win = 50.0 + 50.0 * (2.0 / (1.0 + math.exp(-0.00368208 * clamped)) - 1.0)
    return round(max(0.0, min(100.0, win)), 1)


def validate_fen_string(fen: str) -> tuple[bool, str | None, str | None]:
    """Проверяет корректность и легальность позиции FEN через python-chess."""
    cleaned = fen.strip()
    if not cleaned:
        return False, None, "Строка FEN не должна быть пустой."
    try:
        board = chess.Board(cleaned)
    except ValueError:
        return False, None, "Неверный синтаксис строки FEN."

    status = board.status()
    if status != chess.STATUS_VALID:
        reasons = [msg for mask, msg in STATUS_ERRORS_RU if status & mask]
        reason_text = " ".join(reasons) if reasons else "Позиция нарушает правила шахмат."
        return False, None, reason_text

    if board.is_checkmate() or board.is_stalemate():
        # Разрешаем просмотр финальных позиций, нормализуя FEN
        return True, board.fen(), None

    return True, board.fen(), None


def compute_legal_moves_for_fen(fen: str) -> FenLegalMovesAnalysis:
    """Валидирует FEN и возвращает чистый доменный результат легальных ходов и статуса шаха."""
    valid, norm_fen, err = validate_fen_string(fen)
    if not valid or norm_fen is None:
        return FenLegalMovesAnalysis(valid=False, error_ru=err)
    board = chess.Board(norm_fen)
    dests, _ = compute_legal_destinations(board)
    return FenLegalMovesAnalysis(
        valid=True,
        turn="white" if board.turn == chess.WHITE else "black",
        legal_dests=dests,
        is_check=board.is_check(),
    )


def compute_legal_destinations(
    board: chess.Board,
) -> tuple[dict[str, list[str]], list[str]]:
    """Формирует карту допустимых полей назначения для Chessground и список пар превращения пешки."""
    dests: dict[str, list[str]] = {}
    promotion_pairs: set[str] = set()

    for move in board.legal_moves:
        from_sq = chess.square_name(move.from_square)
        to_sq = chess.square_name(move.to_square)
        bucket = dests.setdefault(from_sq, [])
        if to_sq not in bucket:
            bucket.append(to_sq)
        if move.promotion is not None:
            promotion_pairs.add(f"{from_sq}{to_sq}")

        # Поддержка жеста Chessground рокировки перетаскиванием короля на свою ладью
        if board.is_castling(move):
            is_kingside = chess.square_file(move.to_square) > chess.square_file(move.from_square)
            rook_file = 7 if is_kingside else 0
            rook_sq = chess.square_name(
                chess.square(rook_file, chess.square_rank(move.from_square))
            )
            if rook_sq not in bucket:
                bucket.append(rook_sq)

    return dests, sorted(promotion_pairs)


def resolve_user_move(
    board: chess.Board,
    from_square_name: str,
    to_square_name: str,
    promotion: str | None = None,
) -> chess.Move:
    """Преобразует пользовательский ввод в проверенный легальный chess.Move или выбрасывает ValueError."""
    try:
        from_sq = chess.parse_square(from_square_name.lower())
        to_sq = chess.parse_square(to_square_name.lower())
    except ValueError as exc:
        raise ValueError("Указаны некорректные координаты поля.") from exc

    piece = board.piece_at(from_sq)
    if piece is None:
        raise ValueError("На начальном поле нет фигуры.")
    if piece.color != board.turn:
        raise ValueError("Сейчас очередь хода другой стороны.")

    # Если пользователь перетащил короля прямо на собственную ладью — конвертируем в стандартный ход рокировки
    target_piece = board.piece_at(to_sq)
    if (
        piece.piece_type == chess.KING
        and target_piece is not None
        and target_piece.color == piece.color
        and target_piece.piece_type == chess.ROOK
    ):
        is_kingside = chess.square_file(to_sq) > chess.square_file(from_sq)
        king_target_file = 6 if is_kingside else 2
        to_sq = chess.square(king_target_file, chess.square_rank(from_sq))

    promo_type: int | None = None
    if promotion:
        promo_map = {
            "q": chess.QUEEN,
            "r": chess.ROOK,
            "b": chess.BISHOP,
            "n": chess.KNIGHT,
        }
        promo_type = promo_map.get(promotion.lower())
        if promo_type is None:
            raise ValueError("Некорректный тип фигуры для превращения пешки.")

    # Проверяем, требует ли ход выбора фигуры превращения
    needs_promotion = any(
        m.from_square == from_sq and m.to_square == to_sq and m.promotion is not None
        for m in board.legal_moves
    )
    if needs_promotion and promo_type is None:
        raise ValueError("Необходимо выбрать фигуру для превращения пешки.")

    candidate = chess.Move(from_sq, to_sq, promotion=promo_type if needs_promotion else None)
    if candidate not in board.legal_moves:
        raise ValueError("Этот ход нарушает правила шахмат.")

    return candidate


def detect_game_termination(
    board: chess.Board,
) -> tuple[GameResultSchema | None, str | None]:
    """Проверяет завершение партии по всем правилам ФИДЕ и онлайн-шахмат.

    Возвращает (результат_если_завершена, предупреждение_о_приближении_ничьей).
    В соответствии с эргономикой современных платформ (Chess.com):
    - мат, пат, недостаток материала, 75 ходов, 5-кратное повторение завершают партию безусловно;
    - 3-кратное повторение позиции и правило 50 ходов фиксируют ничью автоматически.
    """
    # Сначала проверяем безусловные правила ФИДЕ (75 ходов и 5-кратное повторение)
    strict_outcome = board.outcome(claim_draw=False)
    outcome = strict_outcome or board.outcome(claim_draw=True)

    if outcome is not None:
        term = outcome.termination
        if term == chess.Termination.CHECKMATE:
            winner: PieceColor = "white" if outcome.winner == chess.WHITE else "black"
            winner_ru = "Победа белых" if winner == "white" else "Победа чёрных"
            return (
                GameResultSchema(
                    result_pgn=outcome.result(),  # type: ignore[arg-type]
                    winner=winner,
                    reason_code="checkmate",
                    reason_ru="Мат на доске",
                    title_ru=winner_ru,
                ),
                None,
            )

        reason_map: dict[chess.Termination, tuple[str, str]] = {
            chess.Termination.STALEMATE: (
                "stalemate",
                "Пат — у стороны очереди хода нет допустимых ходов",
            ),
            chess.Termination.INSUFFICIENT_MATERIAL: (
                "insufficient_material",
                "Ничья из-за недостаточности материала для мата",
            ),
            chess.Termination.SEVENTYFIVE_MOVES: (
                "seventyfive_moves",
                "Ничья по обязательному правилу 75 ходов без взятий и ходов пешками",
            ),
            chess.Termination.FIFTY_MOVES: (
                "fifty_moves",
                "Ничья по правилу 50 ходов без взятий и движения пешек",
            ),
            chess.Termination.FIVEFOLD_REPETITION: (
                "fivefold_repetition",
                "Ничья по пятикратному повторению позиции",
            ),
            chess.Termination.THREEFOLD_REPETITION: (
                "threefold_repetition",
                "Ничья по троекратному повторению позиции",
            ),
        }
        code, reason_ru = reason_map.get(term, ("draw", "Ничья по правилам шахмат"))
        return (
            GameResultSchema(
                result_pgn="1/2-1/2",
                winner=None,
                reason_code=code,
                reason_ru=reason_ru,
                title_ru="Ничья",
            ),
            None,
        )

    warning_ru: str | None = None
    if board.halfmove_clock >= 80:
        moves_left = max(0, (100 - board.halfmove_clock + 1) // 2)
        warning_ru = f"До ничьей по правилу 50 ходов осталось {moves_left} х."
    elif board.is_repetition(2):
        warning_ru = "Позиция повторилась дважды (при третьем повторении — ничья)."

    return None, warning_ru


def calculate_material_and_captures(
    initial_fen: str,
    uci_moves: list[str],
) -> MaterialStateSchema:
    """Точно вычисляет список взятых фигур и материальный баланс по истории партии и текущему FEN."""
    board = chess.Board(initial_fen)
    captured_by_white: list[str] = []
    captured_by_black: list[str] = []

    for uci in uci_moves:
        move = chess.Move.from_uci(uci)
        if board.is_capture(move):
            captured_piece: chess.Piece | None
            if board.is_en_passant(move):
                captured_piece = chess.Piece(chess.PAWN, not board.turn)
            else:
                captured_piece = board.piece_at(move.to_square)
            if captured_piece is not None and captured_piece.piece_type != chess.KING:
                symbol = captured_piece.symbol()
                if board.turn == chess.WHITE:
                    captured_by_white.append(symbol.lower())
                else:
                    captured_by_black.append(symbol.upper())
        board.push(move)

    # Если партия начата с произвольного FEN без истории взятий, дополняем дефицит относительно стандартного комплекта
    if not uci_moves and initial_fen != chess.STARTING_FEN:
        standard = {
            chess.PAWN: 8,
            chess.KNIGHT: 2,
            chess.BISHOP: 2,
            chess.ROOK: 2,
            chess.QUEEN: 1,
        }
        for ptype, std_count in standard.items():
            missing_black = max(0, std_count - len(board.pieces(ptype, chess.BLACK)))
            missing_white = max(0, std_count - len(board.pieces(ptype, chess.WHITE)))
            sym = chess.piece_symbol(ptype)
            captured_by_white.extend([sym.lower()] * missing_black)
            captured_by_black.extend([sym.upper()] * missing_white)

    captured_by_white.sort(key=lambda s: CAPTURE_DISPLAY_ORDER.get(s, 9))
    captured_by_black.sort(key=lambda s: CAPTURE_DISPLAY_ORDER.get(s, 9))

    white_score = sum(len(board.pieces(pt, chess.WHITE)) * val for pt, val in PIECE_VALUES.items())
    black_score = sum(len(board.pieces(pt, chess.BLACK)) * val for pt, val in PIECE_VALUES.items())

    return MaterialStateSchema(
        captured_by_white=captured_by_white,
        captured_by_black=captured_by_black,
        white_advantage=white_score - black_score,
    )


def build_move_record(board_before: chess.Board, move: chess.Move, ply: int) -> MoveRecordSchema:
    """Строит полную запись полухода (с SAN, русской и фигурной нотацией) и продвигает доску."""
    color: PieceColor = "white" if board_before.turn == chess.WHITE else "black"
    move_number = board_before.fullmove_number
    is_capture = board_before.is_capture(move)
    is_castling = board_before.is_castling(move)
    san = board_before.san(move)
    promo_symbol = chess.piece_symbol(move.promotion) if move.promotion else None

    board_before.push(move)
    is_chk = board_before.is_check()
    chk_sq: str | None = None
    if is_chk:
        king_sq = board_before.king(board_before.turn)
        if king_sq is not None:
            chk_sq = chess.square_name(king_sq)

    return MoveRecordSchema(
        ply=ply,
        move_number=move_number,
        color=color,
        uci=move.uci(),
        san=san,
        san_ru=san_to_russian(san),
        san_figurine=san_to_figurine(san),
        from_square=chess.square_name(move.from_square),
        to_square=chess.square_name(move.to_square),
        fen_after=board_before.fen(),
        is_capture=is_capture,
        is_check=is_chk,
        check_square=chk_sq,
        is_checkmate=board_before.is_checkmate(),
        is_castling=is_castling,
        promotion=promo_symbol,
    )


def export_game_pgn(
    initial_fen: str,
    uci_moves: list[str],
    white_name: str,
    black_name: str,
    result_pgn: str,
    started_date: dt.date | None = None,
) -> str:
    """Формирует валидный текст PGN со стандартными заголовками."""
    board = chess.Board(initial_fen)
    game = chess.pgn.Game()
    game.headers["Event"] = "Локальная партия ChessLab"
    game.headers["Site"] = "ChessLab (127.0.0.1)"
    game.headers["Date"] = (started_date or dt.date.today()).strftime("%Y.%m.%d")
    game.headers["Round"] = "1"
    game.headers["White"] = white_name
    game.headers["Black"] = black_name
    game.headers["Result"] = result_pgn

    if initial_fen != chess.STARTING_FEN:
        game.setup(board)

    node: chess.pgn.GameNode = game
    for uci in uci_moves:
        move = chess.Move.from_uci(uci)
        node = node.add_variation(move)
        board.push(move)

    exporter = chess.pgn.StringExporter(headers=True, variations=False, comments=False)
    return game.accept(exporter).strip()
