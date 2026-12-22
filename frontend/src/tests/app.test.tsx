import { describe, expect, it, beforeEach } from 'vitest';
import { getAnimationDurationMs, useSettingsStore } from '../stores/settingsStore';
import { computeMaterialAtPly, formatMoveNotation, pickMoveSound } from '../utils/chessHelpers';
import type { MoveRecord } from '../types/chess';

const SAMPLE_MOVE: MoveRecord = {
  ply: 3,
  move_number: 2,
  color: 'white',
  uci: 'g1f3',
  san: 'Nf3',
  san_ru: 'Кf3',
  san_figurine: '♘f3',
  from_square: 'g1',
  to_square: 'f3',
  fen_after: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2',
  is_capture: false,
  is_check: false,
  check_square: null,
  is_checkmate: false,
  is_castling: false,
  promotion: null,
};

describe('ChessLab Frontend Settings & Helpers', () => {
  beforeEach(() => {
    useSettingsStore.getState().resetDefaults();
  });

  it('uses figurine notation by default and switches between figurine, Russian, and SAN', () => {
    expect(useSettingsStore.getState().notationFormat).toBe('figurine');
    expect(formatMoveNotation(SAMPLE_MOVE, 'figurine')).toBe('♘f3');
    expect(formatMoveNotation(SAMPLE_MOVE, 'ru')).toBe('Кf3');
    expect(formatMoveNotation(SAMPLE_MOVE, 'san')).toBe('Nf3');

    useSettingsStore.getState().setNotationFormat('ru');
    expect(useSettingsStore.getState().notationFormat).toBe('ru');
  });

  it('computes animation duration according to enabled flag and speed preset', () => {
    expect(getAnimationDurationMs(false, 'normal')).toBe(0);
    expect(getAnimationDurationMs(true, 'fast')).toBe(100);
    expect(getAnimationDurationMs(true, 'normal')).toBe(180);
    expect(getAnimationDurationMs(true, 'smooth')).toBe(280);
  });

  it('calculates historical ply material balance accurately when scrubbing moves', () => {
    const startFen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    const afterCaptureFen = 'rnbqkbnr/ppp1pppp/8/3P4/8/8/PPPP1PPP/RNBQKBNR b KQkq - 0 2';
    const moves: MoveRecord[] = [
      { ...SAMPLE_MOVE, ply: 1, fen_after: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1' },
      { ...SAMPLE_MOVE, ply: 2, color: 'black', fen_after: 'rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2' },
      { ...SAMPLE_MOVE, ply: 3, is_capture: true, fen_after: afterCaptureFen },
    ];
    const latest = { captured_by_white: ['p'], captured_by_black: [], white_advantage: 1 };

    const atPly1 = computeMaterialAtPly(startFen, moves, 1, latest);
    expect(atPly1.white_advantage).toBe(0);
    expect(atPly1.captured_by_white).toEqual([]);

    const atPly3 = computeMaterialAtPly(startFen, moves, 3, latest);
    expect(atPly3.white_advantage).toBe(1);
    expect(atPly3.captured_by_white).toEqual(['p']);
  });

  it('selects appropriate sound effect for regular moves, captures, checks, and checkmate', () => {
    expect(pickMoveSound(SAMPLE_MOVE, false)).toBe('move');
    expect(pickMoveSound({ ...SAMPLE_MOVE, is_capture: true }, false)).toBe('capture');
    expect(pickMoveSound({ ...SAMPLE_MOVE, is_castling: true }, false)).toBe('castle');
    expect(pickMoveSound({ ...SAMPLE_MOVE, is_check: true }, false)).toBe('check');
    expect(pickMoveSound(SAMPLE_MOVE, true)).toBe('gameEnd');
  });
});
