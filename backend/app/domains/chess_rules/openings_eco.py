"""Классификатор базовых дебютов ECO (на русском языке) и фазы партии по материалу."""

from __future__ import annotations

import chess

# Компактный справочник распространённых дебютов (префикс ходов UCI -> (ECO, название))
OPENING_BOOK_UCI: list[tuple[tuple[str, ...], str, str]] = [
    (("e2e4", "e7e5", "g1f3", "b8c6", "f1c4", "f8c5"), "C50", "Итальянская партия"),
    (("e2e4", "e7e5", "g1f3", "b8c6", "f1c4", "g8f6"), "C55", "Защита двух коней"),
    (("e2e4", "e7e5", "g1f3", "b8c6", "f1c4"), "C50", "Итальянская партия"),
    (("e2e4", "e7e5", "g1f3", "b8c6", "f1b5"), "C60", "Испанская партия"),
    (("e2e4", "e7e5", "g1f3", "b8c6", "d2d4"), "C44", "Шотландская партия"),
    (("e2e4", "e7e5", "g1f3", "g8f6"), "C42", "Русская партия (защита Петрова)"),
    (("e2e4", "e7e5", "g1f3", "d7d6"), "C41", "Защита Филидора"),
    (("e2e4", "e7e5", "f2f4"), "C30", "Королевский гамбит"),
    (("e2e4", "e7e5", "b1c3"), "C25", "Венская партия"),
    (("e2e4", "e7e5", "f1c4"), "C23", "Дебют слона"),
    (("e2e4", "e7e5"), "C20", "Открытый дебют"),
    (
        ("e2e4", "c7c5", "g1f3", "d7d6", "d2d4", "c5d4", "f3d4"),
        "B50",
        "Сицилианская защита (открытая)",
    ),
    (("e2e4", "c7c5", "c2c3"), "B22", "Сицилианская защита (вариант Алапина)"),
    (("e2e4", "c7c5"), "B20", "Сицилианская защита"),
    (("e2e4", "e7e6", "d2d4", "d7d5"), "C00", "Французская защита"),
    (("e2e4", "e7e6"), "C00", "Французская защита"),
    (("e2e4", "c7c6", "d2d4", "d7d5"), "B12", "Защита Каро — Канн"),
    (("e2e4", "c7c6"), "B10", "Защита Каро — Канн"),
    (("e2e4", "d7d5"), "B01", "Скандинавская защита"),
    (("e2e4", "d7d6", "d2d4", "g8f6"), "B07", "Защита Пирца — Уфимцева"),
    (("e2e4", "g8f6"), "B02", "Защита Алехина"),
    (("d2d4", "d7d5", "c2c4", "e7e6"), "D30", "Отказанный ферзевый гамбит"),
    (("d2d4", "d7d5", "c2c4", "c7c6"), "D10", "Славянская защита"),
    (("d2d4", "d7d5", "c2c4", "d5c4"), "D20", "Принятый ферзевый гамбит"),
    (("d2d4", "d7d5", "c2c4"), "D06", "Ферзевый гамбит"),
    (("d2d4", "d7d5", "c1f4"), "D00", "Лондонская система"),
    (("d2d4", "g8f6", "c2c4", "g7g6"), "E60", "Староиндийская защита"),
    (("d2d4", "g8f6", "c2c4", "e7e6", "b1c3", "f8b4"), "E20", "Защита Нимцовича"),
    (("d2d4", "g8f6", "c1f4"), "A45", "Лондонская система"),
    (("d2d4", "f7f5"), "A80", "Голландская защита"),
    (("c2c4",), "A10", "Английское начало"),
    (("g1f3",), "A04", "Дебют Рети"),
    (("e2e4",), "B00", "Дебют королевской пешки"),
    (("d2d4",), "A40", "Дебют ферзевой пешки"),
]


def detect_opening(initial_fen: str, uci_moves: list[str]) -> tuple[str | None, str | None]:
    """Определяет ECO-код и русскоязычное название дебюта для стандартной начальной позиции."""
    if initial_fen.split(" ")[0] != chess.STARTING_BOARD_FEN or not uci_moves:
        return None, None
    seq = tuple(uci_moves)
    for prefix, eco, title_ru in OPENING_BOOK_UCI:
        if len(seq) >= len(prefix) and seq[: len(prefix)] == prefix:
            return eco, title_ru
    return "A00", "Нестандартное начало"


def classify_game_phase(board: chess.Board, ply: int) -> str:
    """Классифицирует фазу партии: 'opening' | 'middlegame' | 'endgame'."""
    non_pawn_material = 0
    weights = {chess.KNIGHT: 3, chess.BISHOP: 3, chess.ROOK: 5, chess.QUEEN: 9}
    for piece_type, weight in weights.items():
        non_pawn_material += (
            len(board.pieces(piece_type, chess.WHITE)) + len(board.pieces(piece_type, chess.BLACK))
        ) * weight

    if non_pawn_material <= 26:
        return "endgame"
    if ply <= 16:
        return "opening"
    return "middlegame"
