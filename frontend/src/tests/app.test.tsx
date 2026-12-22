import { render, screen, fireEvent } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiClient } from '../api/client';
import { formatClockMs } from '../components/board/ChessClockBadge';
import { GameResultModal } from '../components/board/GameResultModal';
import { TIME_CONTROL_PRESETS, useGameStore } from '../stores/gameStore';
import { getAnimationDurationMs, useSettingsStore } from '../stores/settingsStore';
import type { GameState, MoveRecord } from '../types/chess';
import { computeMaterialAtPly, formatMoveNotation, pickMoveSound } from '../utils/chessHelpers';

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

const BASE_GAME: GameState = {
  game_id: 'g-stage34',
  version: 2,
  mode: 'vs_computer',
  player_color: 'white',
  difficulty: 'beginner',
  difficulty_title_ru: 'Новичок',
  opponent_name_ru: 'Петя · Новичок',
  status: 'active',
  initial_fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
  fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
  turn: 'white',
  ply_count: 0,
  fullmove_number: 1,
  is_check: false,
  check_square: null,
  last_move: null,
  legal_dests: { e2: ['e3', 'e4'] },
  promotion_dests: [],
  moves: [],
  material: { captured_by_white: [], captured_by_black: [], white_advantage: 0 },
  result: null,
  pgn: '*',
  awaiting_engine: false,
  can_undo: false,
  draw_warning_ru: null,
  play_mode: 'training',
  bot: {
    id: 'petya',
    name_ru: 'Петя',
    style: 'cautious',
    style_ru: 'Осторожный',
    level: 1,
    strength_ru: 'Новичок',
    description_ru: 'Бережёт фигуры.',
  },
  time_control: { initial_seconds: 600, increment_seconds: 5 },
  clock: {
    initial_ms: 600_000,
    increment_ms: 5_000,
    white_ms: 600_000,
    black_ms: 600_000,
    running: 'white',
  },
  blunder_warning: null,
  hints_used: 0,
  takebacks_used: 0,
  rating_delta: null,
  player_rating_after: null,
  eco_code: null,
  opening_name_ru: null,
  archive_game_id: 1,
};

describe('ChessLab Frontend — Stages 1–4', () => {
  beforeEach(() => {
    useSettingsStore.getState().resetDefaults();
    useGameStore.setState({
      game: null,
      activeHint: null,
      hintStage: 0,
      isResultModalOpen: false,
      dismissedBlunderPly: null,
    });
    vi.restoreAllMocks();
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
      {
        ...SAMPLE_MOVE,
        ply: 1,
        fen_after: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
      },
      {
        ...SAMPLE_MOVE,
        ply: 2,
        color: 'black',
        fen_after: 'rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2',
      },
      { ...SAMPLE_MOVE, ply: 3, is_capture: true, fen_after: afterCaptureFen },
    ];
    const latest = { captured_by_white: ['p'], captured_by_black: [], white_advantage: 1 };

    expect(computeMaterialAtPly(startFen, moves, 1, latest).white_advantage).toBe(0);
    expect(computeMaterialAtPly(startFen, moves, 3, latest).white_advantage).toBe(1);
  });

  it('selects appropriate sound effect for moves and termination', () => {
    expect(pickMoveSound(SAMPLE_MOVE, false)).toBe('move');
    expect(pickMoveSound({ ...SAMPLE_MOVE, is_capture: true }, false)).toBe('capture');
    expect(pickMoveSound({ ...SAMPLE_MOVE, is_castling: true }, false)).toBe('castle');
    expect(pickMoveSound({ ...SAMPLE_MOVE, is_check: true }, false)).toBe('check');
    expect(pickMoveSound(SAMPLE_MOVE, true)).toBe('gameEnd');
  });

  it('formats chess clock milliseconds and exposes all Stage 3 time controls', () => {
    expect(formatClockMs(600_000)).toBe('10:00');
    expect(formatClockMs(65_000)).toBe('1:05');
    expect(formatClockMs(9_420)).toBe('0:09.4');
    expect(TIME_CONTROL_PRESETS.map((p) => p.id)).toEqual([
      'none',
      '10+0',
      '10+5',
      '15+10',
      '30+0',
    ]);
  });

  it('runs two-step hint flow in training mode and blocks hints in rated mode', async () => {
    const spy = vi.spyOn(apiClient, 'requestHint').mockResolvedValue({
      uci: 'e2e4',
      from_square: 'e2',
      to_square: 'e4',
      san_ru: 'e4',
      explanation_ru: 'Контроль центра.',
      source: 'engine',
      hints_used: 1,
    });

    useGameStore.setState({ game: BASE_GAME, viewedPly: 0 });
    await useGameStore.getState().requestStepHint();
    expect(spy).toHaveBeenCalledTimes(1);
    expect(useGameStore.getState().hintStage).toBe(1);
    expect(useGameStore.getState().activeHint?.from_square).toBe('e2');

    // Второе нажатие переводит подсказку на стадию 2 (стрелка) без нового HTTP-запроса
    await useGameStore.getState().requestStepHint();
    expect(spy).toHaveBeenCalledTimes(1);
    expect(useGameStore.getState().hintStage).toBe(2);

    // В рейтинговой партии подсказка не запрашивается
    useGameStore.setState({
      game: { ...BASE_GAME, play_mode: 'rated' },
      activeHint: null,
      hintStage: 0,
    });
    await useGameStore.getState().requestStepHint();
    expect(spy).toHaveBeenCalledTimes(1);
    expect(useGameStore.getState().hintStage).toBe(0);
  });

  it('renders GameResultModal with rating delta and closes cleanly', () => {
    useGameStore.setState({
      isResultModalOpen: true,
      game: {
        ...BASE_GAME,
        status: 'finished',
        ply_count: 24,
        play_mode: 'rated',
        rating_delta: 14,
        player_rating_after: 464,
        result: {
          result_pgn: '1-0',
          winner: 'white',
          reason_code: 'checkmate',
          reason_ru: 'Мат на доске',
          title_ru: 'Победа белых',
        },
      },
    });

    render(<GameResultModal />);
    expect(screen.getByTestId('game-result-modal')).toBeInTheDocument();
    expect(screen.getByText('Победа белых')).toBeInTheDocument();
    expect(screen.getByTestId('modal-rating-change')).toHaveTextContent('464');
    expect(screen.getByTestId('modal-rating-change')).toHaveTextContent('+14');

    fireEvent.click(screen.getByTestId('close-result-modal-btn'));
    expect(useGameStore.getState().isResultModalOpen).toBe(false);
  });
});
