import { Award, Plus, RefreshCw, Trophy, X } from 'lucide-react';
import { useGameStore } from '../../stores/gameStore';

export function GameResultModal() {
  const game = useGameStore((s) => s.game);
  const isResultModalOpen = useGameStore((s) => s.isResultModalOpen);
  const closeResultModal = useGameStore((s) => s.closeResultModal);
  const rematchCurrentGame = useGameStore((s) => s.rematchCurrentGame);
  const openNewGameSetup = useGameStore((s) => s.openNewGameSetup);

  if (!isResultModalOpen || !game || game.status !== 'finished' || !game.result) {
    return null;
  }

  const { result } = game;
  const isPlayerWin =
    game.mode === 'vs_computer' && result.winner !== null && result.winner === game.player_color;
  const isDraw = result.winner === null;

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/65 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="game-result-modal-title"
      data-testid="game-result-modal"
    >
      <div className="relative w-full max-w-sm rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-5 shadow-2xl">
        <button
          type="button"
          onClick={closeResultModal}
          className="absolute right-3 top-3 rounded-md p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-white"
          aria-label="Закрыть окно результата"
          data-testid="close-result-modal-btn"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="flex flex-col items-center text-center">
          <div
            className={`flex h-12 w-12 items-center justify-center rounded-full border ${
              isPlayerWin
                ? 'border-[#82bc3f] bg-[var(--accent-green-soft)] text-[#a3de5f]'
                : isDraw
                  ? 'border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--text-primary)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-app)] text-[var(--text-secondary)]'
            }`}
          >
            {isPlayerWin ? <Trophy className="h-6 w-6" /> : <Award className="h-6 w-6" />}
          </div>

          <h2
            id="game-result-modal-title"
            className="mt-3 text-lg font-bold text-[var(--text-primary)]"
          >
            {result.title_ru}
          </h2>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">{result.reason_ru}</p>

          <div className="mt-3 inline-flex items-center gap-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-app)] px-3 py-1 text-xs">
            <span className="font-mono font-bold text-[#9bd45a]">{result.result_pgn}</span>
            <span className="text-[var(--text-muted)]">·</span>
            <span className="text-[var(--text-secondary)]">
              {game.opponent_name_ru} ({game.ply_count} полуходов)
            </span>
          </div>

          {game.rating_delta !== null && game.player_rating_after !== null && (
            <div
              className="mt-3 flex items-center gap-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5 text-xs"
              data-testid="modal-rating-change"
            >
              <span className="text-[var(--text-secondary)]">Рейтинг Elo:</span>
              <span className="font-mono font-bold text-[var(--text-primary)] tabular-nums">
                {game.player_rating_after}
              </span>
              <span
                className={`font-mono font-bold tabular-nums ${
                  game.rating_delta >= 0 ? 'text-[#9bd45a]' : 'text-[#f29d99]'
                }`}
              >
                ({game.rating_delta >= 0 ? `+${game.rating_delta}` : game.rating_delta})
              </span>
            </div>
          )}
        </div>

        <div className="mt-5 grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => void rematchCurrentGame()}
            className="btn-chess-primary flex items-center justify-center gap-1.5 rounded-md py-2.5 text-xs font-semibold"
            data-testid="modal-rematch-btn"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Реванш
          </button>
          <button
            type="button"
            onClick={openNewGameSetup}
            className="btn-chess-secondary flex items-center justify-center gap-1.5 rounded-md py-2.5 text-xs font-medium"
            data-testid="modal-new-game-btn"
          >
            <Plus className="h-3.5 w-3.5" />
            Новая партия
          </button>
        </div>
      </div>
    </div>
  );
}
