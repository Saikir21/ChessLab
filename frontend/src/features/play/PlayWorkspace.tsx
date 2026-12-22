import { AlertCircle, X } from 'lucide-react';
import { useEffect, useMemo } from 'react';
import type { DrawShape } from '@lichess-org/chessground/draw';
import type * as cg from '@lichess-org/chessground/types';
import { ChessgroundBoard } from '../../components/board/ChessgroundBoard';
import { EvaluationBar } from '../../components/board/EvaluationBar';
import { PlayerBar } from '../../components/board/PlayerBar';
import { PromotionOverlay } from '../../components/board/PromotionOverlay';
import { useGameStore } from '../../stores/gameStore';
import { getAnimationDurationMs, useSettingsStore } from '../../stores/settingsStore';
import type { PieceColor } from '../../types/chess';
import { computeMaterialAtPly } from '../../utils/chessHelpers';
import { RightControlPanel } from './RightControlPanel';

const STARTING_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

export function PlayWorkspace({ onOpenSettings }: { onOpenSettings: () => void }) {
  const game = useGameStore((s) => s.game);
  const viewedPly = useGameStore((s) => s.viewedPly);
  const orientation = useGameStore((s) => s.orientation);
  const isSetupOpen = useGameStore((s) => s.isSetupOpen);
  const setupColor = useGameStore((s) => s.setupColor);
  const isEngineThinking = useGameStore((s) => s.isEngineThinking);
  const isSubmittingMove = useGameStore((s) => s.isSubmittingMove);
  const pendingPromotion = useGameStore((s) => s.pendingPromotion);
  const clearShapesToken = useGameStore((s) => s.clearShapesToken);
  const showEvalPanel = useGameStore((s) => s.showEvalPanel);
  const evaluation = useGameStore((s) => s.evaluation);
  const isEvaluating = useGameStore((s) => s.isEvaluating);
  const errorBanner = useGameStore((s) => s.errorBanner);

  const handleBoardMoveAttempt = useGameStore((s) => s.handleBoardMoveAttempt);
  const confirmPromotion = useGameStore((s) => s.confirmPromotion);
  const cancelPromotion = useGameStore((s) => s.cancelPromotion);
  const setUserShapesCount = useGameStore((s) => s.setUserShapesCount);
  const clearError = useGameStore((s) => s.clearError);
  const syncWithServer = useGameStore((s) => s.syncWithServer);

  useEffect(() => {
    void syncWithServer();
  }, [syncWithServer]);

  const animationsEnabled = useSettingsStore((s) => s.animationsEnabled);
  const animationSpeed = useSettingsStore((s) => s.animationSpeed);
  const showLegalMoves = useSettingsStore((s) => s.showLegalMoves);
  const showLastMove = useSettingsStore((s) => s.showLastMove);
  const showCoordinates = useSettingsStore((s) => s.showCoordinates);

  const animationDurationMs = getAnimationDurationMs(animationsEnabled, animationSpeed);

  // Определяем отображаемую позицию на доске (текущая или историческая при просмотре ходов)
  const boardView = useMemo(() => {
    if (!game) {
      const previewOrientation: PieceColor = setupColor === 'black' ? 'black' : 'white';
      return {
        fen: STARTING_FEN,
        orientation: previewOrientation,
        turnColor: 'white' as PieceColor,
        lastMove: null as [string, string] | null,
        isCheck: false,
        interactive: false,
        movableColor: undefined as PieceColor | 'both' | undefined,
        legalDests: {},
      };
    }

    const isLatest = viewedPly === game.ply_count;
    const fenAtPly =
      viewedPly === 0 ? game.initial_fen : game.moves[viewedPly - 1]?.fen_after ?? game.fen;
    const fenTurn: PieceColor = (fenAtPly.split(' ')[1] ?? 'w') === 'b' ? 'black' : 'white';

    const lastMoveAtPly: [string, string] | null =
      viewedPly === 0
        ? null
        : game.moves[viewedPly - 1]
          ? [game.moves[viewedPly - 1].from_square, game.moves[viewedPly - 1].to_square]
          : game.last_move;

    const isCheckAtPly =
      viewedPly === game.ply_count
        ? game.is_check
        : Boolean(viewedPly > 0 && game.moves[viewedPly - 1]?.is_check);

    const canInteract =
      !isSetupOpen &&
      isLatest &&
      game.status === 'active' &&
      !isEngineThinking &&
      !isSubmittingMove &&
      !pendingPromotion &&
      (game.mode === 'free_play' || game.turn === game.player_color);

    const movableColor: PieceColor | 'both' | undefined = !canInteract
      ? undefined
      : game.mode === 'free_play'
        ? game.turn
        : game.player_color;

    return {
      fen: fenAtPly,
      orientation,
      turnColor: fenTurn,
      lastMove: lastMoveAtPly,
      isCheck: isCheckAtPly,
      interactive: canInteract,
      movableColor,
      legalDests: canInteract ? game.legal_dests : {},
    };
  }, [
    game,
    viewedPly,
    orientation,
    isSetupOpen,
    setupColor,
    isEngineThinking,
    isSubmittingMove,
    pendingPromotion,
  ]);

  // При включённой панели оценки рисуем полупрозрачную зелёную стрелку лучшего хода Stockfish
  const evalAutoShapes: DrawShape[] = useMemo(() => {
    if (!showEvalPanel || !evaluation || evaluation.lines.length === 0) return [];
    const bestUci = evaluation.lines[0].pv_uci[0];
    if (!bestUci || bestUci.length < 4) return [];
    return [
      {
        orig: bestUci.slice(0, 2) as cg.Key,
        dest: bestUci.slice(2, 4) as cg.Key,
        brush: 'green',
      },
    ];
  }, [showEvalPanel, evaluation]);

  const materialAtPly = useMemo(() => {
    if (!game) {
      return { captured_by_white: [], captured_by_black: [], white_advantage: 0 };
    }
    return computeMaterialAtPly(game.initial_fen, game.moves, viewedPly, game.material);
  }, [game, viewedPly]);

  // Верхняя плашка соответствует стороне сверху доски, нижняя — стороне снизу
  const topColor: PieceColor = boardView.orientation === 'white' ? 'black' : 'white';
  const bottomColor: PieceColor = boardView.orientation;

  const getPlayerDescriptor = (side: PieceColor) => {
    if (!game) {
      return {
        name: side === 'white' ? 'Белые' : 'Чёрные',
        subtitle: undefined,
        isBot: false,
        isThinking: false,
      };
    }
    if (game.mode === 'free_play') {
      return {
        name: side === 'white' ? 'Белые фигуры' : 'Чёрные фигуры',
        subtitle: 'Свободная игра',
        isBot: false,
        isThinking: false,
      };
    }
    const isComputerSide = side !== game.player_color;
    if (isComputerSide) {
      return {
        name: 'Stockfish',
        subtitle: game.difficulty_title_ru,
        isBot: true,
        isThinking: isEngineThinking,
      };
    }
    return {
      name: 'Вы',
      subtitle: 'Локальная партия',
      isBot: false,
      isThinking: false,
    };
  };

  const topPlayer = getPlayerDescriptor(topColor);
  const bottomPlayer = getPlayerDescriptor(bottomColor);

  const topAdv =
    topColor === 'white'
      ? Math.max(0, materialAtPly.white_advantage)
      : Math.max(0, -materialAtPly.white_advantage);
  const bottomAdv =
    bottomColor === 'white'
      ? Math.max(0, materialAtPly.white_advantage)
      : Math.max(0, -materialAtPly.white_advantage);

  const topCaptured =
    topColor === 'white'
      ? materialAtPly.captured_by_white
      : materialAtPly.captured_by_black;
  const bottomCaptured =
    bottomColor === 'white'
      ? materialAtPly.captured_by_white
      : materialAtPly.captured_by_black;

  // При отмене превращения пешки принудительно обновляем позицию на Chessground
  const snapbackToken = pendingPromotion ? 1 : 2;

  return (
    <div className="flex h-full w-full flex-col overflow-y-auto lg:overflow-hidden">
      <h1 className="sr-only">ChessLab — Игровая шахматная доска</h1>

      {errorBanner && (
        <div
          className="mx-4 mt-2 flex items-center justify-between gap-2 rounded-md border border-[var(--danger)]/60 bg-[var(--danger-soft)] px-3 py-2 text-xs text-white"
          role="alert"
        >
          <span className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 text-[var(--danger)]" />
            {errorBanner}
          </span>
          <button
            type="button"
            onClick={clearError}
            className="rounded p-1 hover:bg-black/20"
            aria-label="Скрыть уведомление"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <div className="mx-auto flex min-h-full w-full max-w-[1460px] flex-1 flex-col items-center justify-start gap-4 px-3 py-3 lg:h-full lg:min-h-0 lg:flex-row lg:items-stretch lg:justify-center lg:gap-5 lg:px-5 lg:py-3.5">
        {/* Центральная игровая сцена с большой шахматной доской */}
        <div className="flex w-full flex-1 flex-col items-center justify-center lg:min-w-0">
          <div
            className="flex w-full max-w-[560px] flex-col gap-2 lg:max-w-[min(100%,calc(100vh-134px),760px)]"
          >
            <PlayerBar
              name={topPlayer.name}
              subtitle={topPlayer.subtitle}
              color={topColor}
              isBot={topPlayer.isBot}
              isActiveTurn={Boolean(
                game && game.status === 'active' && boardView.turnColor === topColor,
              )}
              isThinking={topPlayer.isThinking}
              capturedPieces={topCaptured}
              materialAdvantage={topAdv}
            />

            <div className="relative flex w-full items-stretch gap-2">
              {showEvalPanel && (
                <EvaluationBar
                  evaluation={evaluation}
                  orientation={boardView.orientation}
                  isEvaluating={isEvaluating}
                />
              )}

              <div className="relative flex-1">
                <ChessgroundBoard
                  fen={boardView.fen}
                  orientation={boardView.orientation}
                  turnColor={boardView.turnColor}
                  movableColor={boardView.movableColor}
                  legalDests={boardView.legalDests}
                  lastMove={boardView.lastMove}
                  isCheck={boardView.isCheck}
                  interactive={boardView.interactive}
                  showLegalMoves={showLegalMoves}
                  showLastMove={showLastMove}
                  showCoordinates={showCoordinates}
                  animationsEnabled={animationsEnabled}
                  animationDurationMs={animationDurationMs}
                  clearShapesToken={clearShapesToken}
                  autoShapes={evalAutoShapes}
                  snapbackToken={snapbackToken}
                  onMoveAttempt={(orig, dest) => void handleBoardMoveAttempt(orig, dest)}
                  onUserShapesChange={setUserShapesCount}
                />

                {pendingPromotion && (
                  <PromotionOverlay
                    color={pendingPromotion.color}
                    onSelect={(role) => void confirmPromotion(role)}
                    onCancel={cancelPromotion}
                  />
                )}
              </div>
            </div>

            <PlayerBar
              name={bottomPlayer.name}
              subtitle={bottomPlayer.subtitle}
              color={bottomColor}
              isBot={bottomPlayer.isBot}
              isActiveTurn={Boolean(
                game && game.status === 'active' && boardView.turnColor === bottomColor,
              )}
              isThinking={bottomPlayer.isThinking}
              capturedPieces={bottomCaptured}
              materialAdvantage={bottomAdv}
            />
          </div>
        </div>

        {/* Правая контекстная панель управления партией */}
        <div className="w-full shrink-0 lg:h-full lg:w-[360px] xl:w-[392px]">
          <RightControlPanel onOpenSettings={onOpenSettings} />
        </div>
      </div>
    </div>
  );
}
