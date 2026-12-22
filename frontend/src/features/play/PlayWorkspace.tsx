import { AlertCircle, AlertTriangle, Lightbulb, Undo2, X } from 'lucide-react';
import { useMemo } from 'react';
import type { DrawShape } from '@lichess-org/chessground/draw';
import type * as cg from '@lichess-org/chessground/types';
import { ChessgroundBoard } from '../../components/board/ChessgroundBoard';
import { EvaluationBar } from '../../components/board/EvaluationBar';
import { GameResultModal } from '../../components/board/GameResultModal';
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
  const profile = useGameStore((s) => s.profile);
  const viewedPly = useGameStore((s) => s.viewedPly);
  const orientation = useGameStore((s) => s.orientation);
  const isSetupOpen = useGameStore((s) => s.isSetupOpen);
  const setupColor = useGameStore((s) => s.setupColor);
  const isEngineThinking = useGameStore((s) => s.isEngineThinking);
  const isSubmittingMove = useGameStore((s) => s.isSubmittingMove);
  const pendingPromotion = useGameStore((s) => s.pendingPromotion);
  const clearShapesToken = useGameStore((s) => s.clearShapesToken);
  const activeHint = useGameStore((s) => s.activeHint);
  const hintStage = useGameStore((s) => s.hintStage);
  const dismissedBlunderPly = useGameStore((s) => s.dismissedBlunderPly);
  const showEvalPanel = useGameStore((s) => s.showEvalPanel);
  const evaluation = useGameStore((s) => s.evaluation);
  const isEvaluating = useGameStore((s) => s.isEvaluating);
  const errorBanner = useGameStore((s) => s.errorBanner);

  const handleBoardMoveAttempt = useGameStore((s) => s.handleBoardMoveAttempt);
  const confirmPromotion = useGameStore((s) => s.confirmPromotion);
  const cancelPromotion = useGameStore((s) => s.cancelPromotion);
  const setUserShapesCount = useGameStore((s) => s.setUserShapesCount);
  const dismissBlunderWarning = useGameStore((s) => s.dismissBlunderWarning);
  const undoLastMove = useGameStore((s) => s.undoLastMove);
  const requestStepHint = useGameStore((s) => s.requestStepHint);
  const clearError = useGameStore((s) => s.clearError);

  const animationsEnabled = useSettingsStore((s) => s.animationsEnabled);
  const animationSpeed = useSettingsStore((s) => s.animationSpeed);
  const showLegalMoves = useSettingsStore((s) => s.showLegalMoves);
  const showLastMove = useSettingsStore((s) => s.showLastMove);
  const showCoordinates = useSettingsStore((s) => s.showCoordinates);

  const animationDurationMs = getAnimationDurationMs(animationsEnabled, animationSpeed);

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
      viewedPly === 0 ? game.initial_fen : (game.moves[viewedPly - 1]?.fen_after ?? game.fen);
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

  const showBlunderBanner = Boolean(
    game &&
      game.status === 'active' &&
      game.play_mode === 'training' &&
      game.blunder_warning &&
      dismissedBlunderPly !== game.ply_count &&
      viewedPly === game.ply_count,
  );

  // Комбинируем стрелки оценки Stockfish, двухступенчатую подсказку и подсветку угрозы зевка
  const boardAutoShapes: DrawShape[] = useMemo(() => {
    const shapes: DrawShape[] = [];

    if (showEvalPanel && evaluation && evaluation.lines.length > 0) {
      const bestUci = evaluation.lines[0].pv_uci[0];
      if (bestUci && bestUci.length >= 4) {
        shapes.push({
          orig: bestUci.slice(0, 2) as cg.Key,
          dest: bestUci.slice(2, 4) as cg.Key,
          brush: 'green',
        });
      }
    }

    if (activeHint && game && viewedPly === game.ply_count) {
      if (hintStage === 1) {
        shapes.push({
          orig: activeHint.from_square as cg.Key,
          brush: 'blue',
        });
      } else if (hintStage === 2) {
        shapes.push({
          orig: activeHint.from_square as cg.Key,
          dest: activeHint.to_square as cg.Key,
          brush: 'green',
        });
      }
    }

    if (showBlunderBanner && game?.blunder_warning) {
      const threat = game.blunder_warning.threat_uci;
      if (threat && threat.length >= 4) {
        shapes.push({
          orig: threat.slice(0, 2) as cg.Key,
          dest: threat.slice(2, 4) as cg.Key,
          brush: 'red',
        });
      }
    }

    return shapes;
  }, [showEvalPanel, evaluation, activeHint, hintStage, game, viewedPly, showBlunderBanner]);

  const materialAtPly = useMemo(() => {
    if (!game) {
      return { captured_by_white: [], captured_by_black: [], white_advantage: 0 };
    }
    return computeMaterialAtPly(game.initial_fen, game.moves, viewedPly, game.material);
  }, [game, viewedPly]);

  const topColor: PieceColor = boardView.orientation === 'white' ? 'black' : 'white';
  const bottomColor: PieceColor = boardView.orientation;

  const getPlayerDescriptor = (side: PieceColor) => {
    if (!game) {
      return {
        name: side === 'white' ? 'Белые' : 'Чёрные',
        subtitle: undefined,
        ratingBadge: undefined,
        isBot: false,
        isThinking: false,
      };
    }
    if (game.mode === 'free_play') {
      return {
        name: side === 'white' ? 'Белые фигуры' : 'Чёрные фигуры',
        subtitle: 'Свободная игра',
        ratingBadge: undefined,
        isBot: false,
        isThinking: false,
      };
    }
    const isComputerSide = side !== game.player_color;
    if (isComputerSide) {
      return {
        name: game.bot?.name_ru ?? 'Stockfish',
        subtitle: game.bot ? `${game.bot.strength_ru} · ${game.bot.style_ru}` : game.difficulty_title_ru,
        ratingBadge: game.bot ? `Ур. ${game.bot.level}` : undefined,
        isBot: true,
        isThinking: isEngineThinking,
      };
    }
    return {
      name: profile?.display_name ?? 'Вы',
      subtitle: game.play_mode === 'rated' ? 'Рейтинговая' : 'Тренировочная',
      ratingBadge: profile ? `${profile.bot_rating_elo} Elo` : undefined,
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
    topColor === 'white' ? materialAtPly.captured_by_white : materialAtPly.captured_by_black;
  const bottomCaptured =
    bottomColor === 'white' ? materialAtPly.captured_by_white : materialAtPly.captured_by_black;

  const snapbackToken = pendingPromotion ? 1 : 2;
  const hasClock = Boolean(game?.clock);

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
          <div className="flex w-full max-w-[560px] flex-col gap-2 lg:max-w-[min(100%,calc(100vh-146px),760px)]">
            <PlayerBar
              name={topPlayer.name}
              subtitle={topPlayer.subtitle}
              ratingBadge={topPlayer.ratingBadge}
              color={topColor}
              isBot={topPlayer.isBot}
              hasClock={hasClock}
              isActiveTurn={Boolean(
                game && game.status === 'active' && boardView.turnColor === topColor,
              )}
              isThinking={topPlayer.isThinking}
              capturedPieces={topCaptured}
              materialAdvantage={topAdv}
            />

            {/* Ненавязчивые плашки тренировочного режима (двухступенчатая подсказка и зевок) */}
            {activeHint && hintStage > 0 && game && viewedPly === game.ply_count && (
              <div
                className="flex items-center justify-between gap-2 rounded-md border border-[#4a90e2]/60 bg-[#1c2b3d] px-3 py-1.5 text-xs text-[#d6e8ff]"
                data-testid="hint-banner"
              >
                <span className="flex items-center gap-2">
                  <Lightbulb className="h-3.5 w-3.5 shrink-0 text-[#66aaff]" />
                  {hintStage === 1 ? (
                    <span>
                      Подсказка (шаг 1/2): обратите внимание на фигуру на поле{' '}
                      <strong className="font-mono text-white">{activeHint.from_square}</strong>.
                    </span>
                  ) : (
                    <span>
                      Лучший ход:{' '}
                      <strong className="font-mono text-white">{activeHint.san_ru}</strong> —{' '}
                      {activeHint.explanation_ru}
                    </span>
                  )}
                </span>
                {hintStage === 1 && (
                  <button
                    type="button"
                    onClick={() => void requestStepHint()}
                    className="shrink-0 rounded bg-[#4a90e2]/30 px-2 py-0.5 font-semibold text-white hover:bg-[#4a90e2]/50"
                    data-testid="hint-reveal-arrow-btn"
                  >
                    Показать ход →
                  </button>
                )}
              </div>
            )}

            {showBlunderBanner && game?.blunder_warning && (
              <div
                className="flex items-center justify-between gap-2 rounded-md border border-[#e07a2b]/60 bg-[#352417] px-3 py-1.5 text-xs text-[#ffd9b8]"
                data-testid="blunder-warning-banner"
              >
                <span className="flex items-center gap-2">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#f39c4b]" />
                  <span>{game.blunder_warning.message_ru}</span>
                </span>
                <div className="flex shrink-0 items-center gap-1.5">
                  {game.can_undo && (
                    <button
                      type="button"
                      onClick={() => void undoLastMove()}
                      className="flex items-center gap-1 rounded bg-[#e07a2b]/30 px-2 py-0.5 font-semibold text-white hover:bg-[#e07a2b]/50"
                      data-testid="blunder-takeback-btn"
                    >
                      <Undo2 className="h-3 w-3" />
                      Вернуть ход
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={dismissBlunderWarning}
                    className="rounded p-0.5 text-[#ffd9b8]/80 hover:text-white"
                    aria-label="Скрыть предупреждение о зевке"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}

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
                  autoShapes={boardAutoShapes}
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
              ratingBadge={bottomPlayer.ratingBadge}
              color={bottomColor}
              isBot={bottomPlayer.isBot}
              hasClock={hasClock}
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
        <div className="w-full shrink-0 lg:h-full lg:w-[368px] xl:w-[404px]">
          <RightControlPanel onOpenSettings={onOpenSettings} />
        </div>
      </div>

      <GameResultModal />
    </div>
  );
}
