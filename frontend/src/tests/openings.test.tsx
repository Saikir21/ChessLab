import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiClient } from '../api/client';
import { OpeningsSection } from '../features/openings/OpeningsSection';
import type { LegalMovesResponse, OpeningDetail, OpeningListItem } from '../types/chess';

vi.mock('../components/board/ChessgroundBoard', () => ({
  ChessgroundBoard: ({
    fen,
    turnColor,
    movableColor,
    interactive,
    onMoveAttempt,
  }: {
    fen: string;
    turnColor: string;
    movableColor?: string;
    interactive: boolean;
    onMoveAttempt: (orig: string, dest: string) => void;
  }) => (
    <div
      data-testid="mock-cg-board"
      data-fen={fen}
      data-turn={turnColor}
      data-movable={movableColor ?? 'none'}
      data-interactive={String(interactive)}
    >
      <button
        type="button"
        data-testid="mock-play-e2e4"
        onClick={() => onMoveAttempt('e2', 'e4')}
      >
        e2-e4
      </button>
      <button
        type="button"
        data-testid="mock-play-e7e5"
        onClick={() => onMoveAttempt('e7', 'e5')}
      >
        e7-e5
      </button>
    </div>
  ),
}));

const INITIAL_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const AFTER_E4_FEN = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
const AFTER_E5_FEN = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2';

const MOCK_LIST: OpeningListItem[] = [
  {
    id: 'italian',
    name_ru: 'Итальянская партия',
    eco: 'C50',
    description_ru: 'Классическое открытое начало.',
    ideas_ru: ['Захватить центр пешками и быстро развить лёгкие фигуры.'],
    move_count: 2,
    completed_plies: 0,
    is_completed: false,
  },
];

const MOCK_DETAIL: OpeningDetail = {
  id: 'italian',
  name_ru: 'Итальянская партия',
  eco: 'C50',
  description_ru: 'Классическое открытое начало.',
  ideas_ru: ['Захватить центр пешками и быстро развить лёгкие фигуры.'],
  initial_fen: INITIAL_FEN,
  fens: [AFTER_E4_FEN, AFTER_E5_FEN],
  moves: [
    {
      ply: 1,
      san: 'e4',
      from_square: 'e2',
      to_square: 'e4',
      explanation_ru: 'Захват центра пешкой.',
      hint_ru: 'Ход e2–e4.',
    },
    {
      ply: 2,
      san: 'e5',
      from_square: 'e7',
      to_square: 'e5',
      explanation_ru: 'Симметричный ответ чёрных.',
      hint_ru: 'Ход e7–e5.',
    },
  ],
  completed_plies: 0,
  is_completed: false,
};

describe('OpeningsSection — Тренажёр дебютов', () => {
  beforeEach(() => {
    // Чистый сброс всех моков и явное восстановление дефолтных заглушек API.
    vi.restoreAllMocks();
    vi.clearAllMocks();
    vi.spyOn(apiClient, 'getOpenings').mockResolvedValue(MOCK_LIST);
    vi.spyOn(apiClient, 'getOpeningDetail').mockResolvedValue(MOCK_DETAIL);
    vi.spyOn(apiClient, 'getLegalMoves').mockImplementation(
      async (fen: string): Promise<LegalMovesResponse> => {
        const isBlack = fen.includes(' b ');
        const dests: Record<string, string[]> = isBlack ? { e7: ['e5'] } : { e2: ['e4'] };
        return {
          valid: true,
          turn: isBlack ? 'black' : 'white',
          legal_dests: dests,
          is_check: false,
          error_ru: null,
        };
      },
    );
  });

  it('renders opening list, steps through demo mode and saves demo completion', async () => {
    const saveSpy = vi.spyOn(apiClient, 'saveOpeningProgress').mockResolvedValue({
      opening_id: 'italian',
      completed_plies: 2,
      is_completed: true,
      attempts: 1,
      updated_at: '2026-12-23T18:00:00Z',
    });

    render(<OpeningsSection />);
    await waitFor(() => {
      expect(screen.getByTestId('demo-forward')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId('demo-forward'));
    expect(screen.getByText('Захват центра пешкой.')).toBeInTheDocument();
    expect(screen.getByTestId('mock-cg-board')).toHaveAttribute('data-fen', AFTER_E4_FEN);

    fireEvent.click(screen.getByTestId('demo-forward'));
    await waitFor(() => {
      expect(saveSpy).toHaveBeenCalledWith('italian', { completed_plies: 2 });
    });
  });

  it('updates board FEN and switches movableColor from white to black in train mode', async () => {
    const checkSpy = vi
      .spyOn(apiClient, 'checkOpeningMoveBySquares')
      .mockResolvedValueOnce({
        correct: true,
        message_ru: 'Верно!',
        expected_san: null,
        hint_ru: 'Ход e2–e4.',
        explanation_ru: 'Захват центра пешкой.',
        completed_plies: 1,
        is_finished: false,
      })
      .mockResolvedValueOnce({
        correct: true,
        message_ru: 'Линия завершена!',
        expected_san: null,
        hint_ru: 'Ход e7–e5.',
        explanation_ru: 'Симметричный ответ чёрных.',
        completed_plies: 2,
        is_finished: true,
      });

    render(<OpeningsSection />);
    await waitFor(() => {
      expect(screen.getByTestId('mode-train')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId('mode-train'));
    await waitFor(() => {
      expect(screen.getByTestId('mock-cg-board')).toHaveAttribute('data-fen', INITIAL_FEN);
      expect(screen.getByTestId('mock-cg-board')).toHaveAttribute('data-movable', 'white');
    });

    fireEvent.click(screen.getByTestId('mock-play-e2e4'));
    await waitFor(() => {
      expect(checkSpy).toHaveBeenCalledWith('italian', {
        ply: 1,
        from_square: 'e2',
        to_square: 'e4',
      });
      expect(screen.getByTestId('mock-cg-board')).toHaveAttribute('data-fen', AFTER_E4_FEN);
      expect(screen.getByTestId('mock-cg-board')).toHaveAttribute('data-movable', 'black');
    });

    fireEvent.click(screen.getByTestId('mock-play-e7e5'));
    await waitFor(() => {
      expect(screen.getByText('Отлично! Линия воспроизведена полностью.')).toBeInTheDocument();
    });
  });

  it('displays Russian error states when list or detail requests fail', async () => {
    vi.spyOn(apiClient, 'getOpenings').mockRejectedValueOnce(new Error('network error'));
    const { unmount } = render(<OpeningsSection />);
    await waitFor(() => {
      expect(screen.getByTestId('openings-list-error')).toBeInTheDocument();
    });
    unmount();

    vi.spyOn(apiClient, 'getOpenings').mockResolvedValueOnce(MOCK_LIST);
    vi.spyOn(apiClient, 'getOpeningDetail').mockRejectedValueOnce(new Error('detail 500'));
    render(<OpeningsSection />);
    await waitFor(() => {
      expect(screen.getByTestId('opening-detail-error')).toBeInTheDocument();
    });
  });
});
