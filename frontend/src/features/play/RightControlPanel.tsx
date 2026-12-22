import {
  AlertTriangle,
  Check,
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  Copy,
  Cpu,
  Eraser,
  FileInput,
  Flag,
  Gauge,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Shuffle,
  Undo2,
  Users,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useGameStore } from '../../stores/gameStore';
import { useSettingsStore } from '../../stores/settingsStore';
import type { MoveRecord, PlayerColorChoice } from '../../types/chess';
import { formatMoveNotation } from '../../utils/chessHelpers';

interface MovePairRow {
  moveNumber: number;
  white?: MoveRecord;
  black?: MoveRecord;
}

function groupMovesIntoPairs(moves: MoveRecord[]): MovePairRow[] {
  const rows: MovePairRow[] = [];
  for (const mv of moves) {
    if (mv.color === 'white') {
      rows.push({ moveNumber: mv.move_number, white: mv });
    } else {
      const last = rows[rows.length - 1];
      if (last && last.moveNumber === mv.move_number && !last.black) {
        last.black = mv;
      } else {
        rows.push({ moveNumber: mv.move_number, black: mv });
      }
    }
  }
  return rows;
}

export function RightControlPanel({ onOpenSettings }: { onOpenSettings: () => void }) {
  const game = useGameStore((s) => s.game);
  const viewedPly = useGameStore((s) => s.viewedPly);
  const isSetupOpen = useGameStore((s) => s.isSetupOpen);
  const setupMode = useGameStore((s) => s.setupMode);
  const setupColor = useGameStore((s) => s.setupColor);
  const setupDifficulty = useGameStore((s) => s.setupDifficulty);
  const setupFen = useGameStore((s) => s.setupFen);
  const presets = useGameStore((s) => s.presets);
  const engineStatus = useGameStore((s) => s.engineStatus);
  const isEngineThinking = useGameStore((s) => s.isEngineThinking);
  const userShapesCount = useGameStore((s) => s.userShapesCount);
  const showEvalPanel = useGameStore((s) => s.showEvalPanel);
  const evaluation = useGameStore((s) => s.evaluation);
  const isEvaluating = useGameStore((s) => s.isEvaluating);

  const setSetupMode = useGameStore((s) => s.setSetupMode);
  const setSetupColor = useGameStore((s) => s.setSetupColor);
  const setSetupDifficulty = useGameStore((s) => s.setSetupDifficulty);
  const setSetupFen = useGameStore((s) => s.setSetupFen);
  const openNewGameSetup = useGameStore((s) => s.openNewGameSetup);
  const closeNewGameSetup = useGameStore((s) => s.closeNewGameSetup);
  const startNewGame = useGameStore((s) => s.startNewGame);
  const importFenPosition = useGameStore((s) => s.importFenPosition);
  const undoLastMove = useGameStore((s) => s.undoLastMove);
  const resignCurrentGame = useGameStore((s) => s.resignCurrentGame);
  const claimDraw = useGameStore((s) => s.claimDraw);
  const rematchCurrentGame = useGameStore((s) => s.rematchCurrentGame);
  const flipBoard = useGameStore((s) => s.flipBoard);
  const clearUserShapes = useGameStore((s) => s.clearUserShapes);
  const goToPly = useGameStore((s) => s.goToPly);
  const goFirstPly = useGameStore((s) => s.goFirstPly);
  const goPrevPly = useGameStore((s) => s.goPrevPly);
  const goNextPly = useGameStore((s) => s.goNextPly);
  const goLatestPly = useGameStore((s) => s.goLatestPly);
  const toggleEvalPanel = useGameStore((s) => s.toggleEvalPanel);

  const notationFormat = useSettingsStore((s) => s.notationFormat);
  const confirmResignSetting = useSettingsStore((s) => s.confirmResign);

  const [awaitingResignConfirm, setAwaitingResignConfirm] = useState(false);
  const [fenToolsOpen, setFenToolsOpen] = useState(false);
  const [fenInput, setFenInput] = useState('');
  const [copiedKey, setCopiedKey] = useState<'fen' | 'pgn' | null>(null);
  const [showCustomStartFen, setShowCustomStartFen] = useState(false);

  const movesEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setAwaitingResignConfirm(false);
  }, [game?.game_id, game?.status]);

  useEffect(() => {
    if (!isSetupOpen) {
      movesEndRef.current?.scrollIntoView({ block: 'nearest' });
    }
  }, [game?.ply_count, isSetupOpen]);

  // Клавиатурная навигация по ходам (влево / вправо / Home / End)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isSetupOpen || !game) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        goPrevPly();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        goNextPly();
      } else if (e.key === 'Home') {
        e.preventDefault();
        goFirstPly();
      } else if (e.key === 'End') {
        e.preventDefault();
        goLatestPly();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isSetupOpen, game, goPrevPly, goNextPly, goFirstPly, goLatestPly]);

  const movePairs = useMemo(() => groupMovesIntoPairs(game?.moves ?? []), [game?.moves]);

  const selectedPreset = useMemo(
    () => presets.find((p) => p.id === setupDifficulty) ?? presets[0],
    [presets, setupDifficulty],
  );

  const viewedFen = useMemo(() => {
    if (!game) return 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    if (viewedPly === 0) return game.initial_fen;
    return game.moves[viewedPly - 1]?.fen_after ?? game.fen;
  }, [game, viewedPly]);

  const copyText = async (text: string, key: 'fen' | 'pgn') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // ignore clipboard errors in non-secure test harness
    }
  };

  const handleResignClick = () => {
    if (confirmResignSetting && !awaitingResignConfirm) {
      setAwaitingResignConfirm(true);
      return;
    }
    setAwaitingResignConfirm(false);
    void resignCurrentGame();
  };

  const handleImportFenSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fenInput.trim()) return;
    const ok = await importFenPosition(fenInput.trim());
    if (ok) {
      setFenInput('');
      setFenToolsOpen(false);
    }
  };

  // =========================================================================
  // РЕЖИМ 1: Панель настройки новой партии
  // =========================================================================
  if (isSetupOpen || !game) {
    const colorOptions: Array<{ id: PlayerColorChoice; label: string }> = [
      { id: 'white', label: 'Белые' },
      { id: 'random', label: 'Случайно' },
      { id: 'black', label: 'Чёрные' },
    ];

    return (
      <section
        className="flex h-full w-full flex-col justify-between rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-4"
        aria-label="Настройка новой партии"
        data-testid="game-setup-panel"
      >
        <div className="space-y-4 overflow-y-auto overflow-x-hidden pr-0.5">
          <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
            <h2 className="text-base font-bold text-[var(--text-primary)]">Новая партия</h2>
            {game && (
              <button
                type="button"
                onClick={closeNewGameSetup}
                className="text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                К текущей партии →
              </button>
            )}
          </div>

          {/* Выбор режима */}
          <div>
            <div className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
              Режим игры
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setSetupMode('vs_computer')}
                className={`flex items-center justify-center gap-2 rounded-md border px-3 py-2.5 text-xs font-semibold transition ${
                  setupMode === 'vs_computer'
                    ? 'border-[#82bc3f] bg-[var(--bg-elevated)] text-[var(--text-primary)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-app)]/50 text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)]'
                }`}
                data-testid="mode-vs-computer"
              >
                <Cpu className="h-4 w-4 text-[#89c446]" />
                Против Stockfish
              </button>
              <button
                type="button"
                onClick={() => setSetupMode('free_play')}
                className={`flex items-center justify-center gap-2 rounded-md border px-3 py-2.5 text-xs font-semibold transition ${
                  setupMode === 'free_play'
                    ? 'border-[#82bc3f] bg-[var(--bg-elevated)] text-[var(--text-primary)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-app)]/50 text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)]'
                }`}
                data-testid="mode-free-play"
              >
                <Users className="h-4 w-4 text-[#89c446]" />
                За обе стороны
              </button>
            </div>
          </div>

          {/* Предупреждение, если Stockfish отсутствует */}
          {setupMode === 'vs_computer' && engineStatus && !engineStatus.available && (
            <div className="rounded-md border border-[var(--danger)]/50 bg-[var(--danger-soft)] p-3 text-xs text-[#f2b8b5]">
              <div className="flex items-center gap-1.5 font-semibold text-white">
                <AlertTriangle className="h-4 w-4 text-[var(--danger)]" />
                Stockfish не обнаружен
              </div>
              <p className="mt-1 leading-relaxed">
                {engineStatus.error_ru ?? 'Установите пакет stockfish или укажите путь вручную.'}
              </p>
              <button
                type="button"
                onClick={onOpenSettings}
                className="mt-2 rounded bg-[var(--bg-elevated)] px-2.5 py-1 text-xs font-medium text-white hover:bg-[var(--bg-hover)]"
              >
                Открыть настройки движка
              </button>
            </div>
          )}

          {/* Выбор цвета */}
          <div>
            <div className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
              {setupMode === 'vs_computer' ? 'Ваш цвет' : 'Ориентация доски'}
            </div>
            <div className="grid grid-cols-3 gap-2">
              {colorOptions.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setSetupColor(opt.id)}
                  className={`flex flex-col items-center gap-1.5 rounded-md border py-2.5 text-xs font-medium transition ${
                    setupColor === opt.id
                      ? 'border-[#82bc3f] bg-[var(--bg-elevated)] text-[var(--text-primary)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-app)]/50 text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)]'
                  }`}
                  data-testid={`color-${opt.id}`}
                >
                  {opt.id === 'white' && (
                    <img src="/pieces/cburnett/wK.svg" alt="Белые" className="h-7 w-7" />
                  )}
                  {opt.id === 'black' && (
                    <img src="/pieces/cburnett/bK.svg" alt="Чёрные" className="h-7 w-7" />
                  )}
                  {opt.id === 'random' && (
                    <div className="flex h-7 w-7 items-center justify-center rounded-full bg-[var(--bg-hover)]">
                      <Shuffle className="h-4 w-4 text-[#89c446]" />
                    </div>
                  )}
                  <span>{opt.label}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Уровень силы Stockfish */}
          {setupMode === 'vs_computer' && (
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                  Сила соперника
                </span>
                <span className="text-xs font-semibold text-[#95cf51]">
                  {selectedPreset?.title_ru}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                {presets.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setSetupDifficulty(preset.id)}
                    className={`rounded-md border px-2.5 py-2 text-center text-xs font-semibold transition ${
                      setupDifficulty === preset.id
                        ? 'border-[#82bc3f] bg-[var(--bg-elevated)] text-[var(--text-primary)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-app)]/50 text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)]'
                    }`}
                    data-testid={`difficulty-${preset.id}`}
                  >
                    {preset.title_ru}
                  </button>
                ))}
              </div>

              {selectedPreset && (
                <div className="mt-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-app)]/60 p-2.5 text-xs leading-relaxed text-[var(--text-secondary)]">
                  <span className="font-semibold text-[var(--text-primary)]">
                    {selectedPreset.subtitle_ru}:{' '}
                  </span>
                  {selectedPreset.description_ru}
                </div>
              )}
            </div>
          )}

          {/* Опциональная стартовая позиция FEN */}
          <div className="pt-1">
            <button
              type="button"
              onClick={() => setShowCustomStartFen((v) => !v)}
              className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <FileInput className="h-3.5 w-3.5" />
              {showCustomStartFen
                ? 'Скрыть стартовую позицию FEN'
                : 'Начать со своей позиции (FEN)'}
            </button>

            {showCustomStartFen && (
              <div className="mt-2">
                <input
                  type="text"
                  value={setupFen}
                  onChange={(e) => setSetupFen(e.target.value)}
                  placeholder="Вставьте FEN или оставьте пустым для начальной расстановки"
                  className="w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2.5 py-2 font-mono text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[#82bc3f] focus:outline-none"
                  data-testid="setup-fen-input"
                />
              </div>
            )}
          </div>
        </div>

        {/* Кнопка запуска партии */}
        <div className="mt-4 border-t border-[var(--border-subtle)] pt-3">
          <button
            type="button"
            disabled={setupMode === 'vs_computer' && Boolean(engineStatus && !engineStatus.available)}
            onClick={() => void startNewGame()}
            className="btn-chess-primary flex w-full items-center justify-center gap-2 rounded-md py-3 text-sm"
            data-testid="start-game-btn"
          >
            <Play className="h-4 w-4 fill-current" />
            Начать партию
          </button>
        </div>
      </section>
    );
  }

  // =========================================================================
  // РЕЖИМ 2: Активная или завершённая партия
  // =========================================================================
  const isViewingHistory = viewedPly < game.ply_count;

  return (
    <section
      className="flex h-full w-full flex-col overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)]"
      aria-label="Управление партией"
      data-testid="active-game-panel"
    >
      {/* Шапка информации о партии */}
      <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-3.5 py-2.5">
        <div className="min-w-0">
          <div className="truncate text-sm font-bold text-[var(--text-primary)]">
            {game.opponent_name_ru}
          </div>
          <div className="text-[11px] text-[var(--text-secondary)]">
            {game.mode === 'vs_computer'
              ? `Вы играете за ${game.player_color === 'white' ? 'белых' : 'чёрных'}`
              : 'Свободный разбор и игра на одной доске'}
          </div>
        </div>

        <button
          type="button"
          onClick={toggleEvalPanel}
          disabled={!engineStatus?.available}
          title="Показать или скрыть шкалу и линии оценки Stockfish"
          className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition ${
            showEvalPanel
              ? 'border-[#82bc3f] bg-[var(--accent-green-soft)] text-[#a1db5e]'
              : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
          } disabled:opacity-40`}
          data-testid="toggle-eval-btn"
        >
          <Gauge className="h-3.5 w-3.5" />
          Оценка
        </button>
      </div>

      {/* Сворачиваемый блок топ-линий Stockfish (Этап 2) */}
      {showEvalPanel && (
        <div
          className="border-b border-[var(--border-subtle)] bg-[var(--bg-app)]/70 px-3.5 py-2 text-xs"
          data-testid="engine-lines-drawer"
        >
          <div className="mb-1 flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
            <span>Линии Stockfish</span>
            <span>{isEvaluating ? 'Расчёт…' : evaluation?.engine_name ?? 'Готово'}</span>
          </div>
          {evaluation && evaluation.lines.length > 0 ? (
            <div className="space-y-1 font-mono text-[11px]">
              {evaluation.lines.map((line) => {
                const scoreText =
                  line.eval_mate !== null
                    ? `М${line.eval_mate}`
                    : `${(line.eval_cp ?? 0) >= 0 ? '+' : ''}${((line.eval_cp ?? 0) / 100).toFixed(2)}`;
                const movesList =
                  notationFormat === 'figurine'
                    ? line.pv_figurine
                    : notationFormat === 'ru'
                      ? line.pv_ru
                      : line.pv_san;
                return (
                  <div
                    key={line.multipv}
                    className="flex items-baseline gap-2 truncate text-[var(--text-secondary)]"
                  >
                    <span className="w-11 shrink-0 rounded bg-[var(--bg-elevated)] px-1 py-0.5 text-center font-semibold text-[var(--text-primary)] tabular-nums">
                      {scoreText}
                    </span>
                    <span className="truncate">{movesList.join(' ')}</span>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="text-[11px] text-[var(--text-muted)]">
              {isEvaluating ? 'Вычисляется оценка позиции…' : 'Нет доступных линий для финальной позиции.'}
            </div>
          )}
        </div>
      )}

      {/* Итоговая карточка завершения партии */}
      {game.status === 'finished' && game.result && (
        <div
          className="border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]/80 px-3.5 py-3"
          data-testid="game-result-card"
        >
          <div className="flex items-center justify-between">
            <span className="text-sm font-bold text-[var(--text-primary)]">
              {game.result.title_ru}
            </span>
            <span className="rounded bg-[var(--bg-app)] px-2 py-0.5 font-mono text-xs font-bold text-[#95cf51]">
              {game.result.result_pgn}
            </span>
          </div>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">{game.result.reason_ru}</p>
          <div className="mt-2.5 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => void rematchCurrentGame()}
              className="btn-chess-primary flex items-center justify-center gap-1.5 rounded-md py-1.5 text-xs"
              data-testid="rematch-btn"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Повторная игра
            </button>
            <button
              type="button"
              onClick={openNewGameSetup}
              className="btn-chess-secondary flex items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-medium"
              data-testid="postgame-new-btn"
            >
              <Plus className="h-3.5 w-3.5" />
              Новая партия
            </button>
          </div>
        </div>
      )}

      {/* Предупреждение о повторении позиции / 50 ходах */}
      {game.status === 'active' && game.draw_warning_ru && (
        <div className="border-b border-[var(--border-subtle)] bg-[#3a311d] px-3.5 py-1.5 text-[11px] text-[#f2d07e]">
          {game.draw_warning_ru}
        </div>
      )}

      {/* Список ходов с нумерацией */}
      <div
        className="min-h-[140px] flex-1 overflow-y-auto px-2 py-2"
        data-testid="move-list-container"
      >
        {movePairs.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center px-4 text-center text-xs text-[var(--text-muted)]">
            {isEngineThinking
              ? 'Stockfish обдумывает первый ход…'
              : 'Сделайте ход на доске перетаскиванием фигуры или двумя кликами.'}
          </div>
        ) : (
          <div className="space-y-0.5 text-xs">
            {movePairs.map((row) => (
              <div
                key={row.moveNumber}
                className="grid grid-cols-[38px_1fr_1fr] items-center rounded px-1.5 py-0.5 odd:bg-[var(--bg-app)]/35"
              >
                <span className="font-mono text-[11px] text-[var(--text-muted)] tabular-nums">
                  {row.moveNumber}.
                </span>

                {row.white ? (
                  <button
                    type="button"
                    onClick={() => goToPly(row.white!.ply)}
                    className={`truncate rounded px-2 py-1 text-left font-medium tabular-nums transition ${
                      viewedPly === row.white.ply
                        ? 'bg-[var(--bg-active-ply)] font-semibold text-white'
                        : 'text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]'
                    }`}
                    data-testid={`move-ply-${row.white.ply}`}
                  >
                    {formatMoveNotation(row.white, notationFormat)}
                  </button>
                ) : (
                  <span className="px-2 py-1 text-[var(--text-muted)]">…</span>
                )}

                {row.black ? (
                  <button
                    type="button"
                    onClick={() => goToPly(row.black!.ply)}
                    className={`truncate rounded px-2 py-1 text-left font-medium tabular-nums transition ${
                      viewedPly === row.black.ply
                        ? 'bg-[var(--bg-active-ply)] font-semibold text-white'
                        : 'text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]'
                    }`}
                    data-testid={`move-ply-${row.black.ply}`}
                  >
                    {formatMoveNotation(row.black, notationFormat)}
                  </button>
                ) : (
                  <span />
                )}
              </div>
            ))}
            <div ref={movesEndRef} />
          </div>
        )}
      </div>

      {/* Плашка возврата из истории к текущей позиции */}
      {isViewingHistory && (
        <div className="flex items-center justify-between border-t border-[var(--border-subtle)] bg-[#2d3722] px-3 py-1.5 text-xs">
          <span className="text-[#cce8a9]">
            Ход {viewedPly} из {game.ply_count}
          </span>
          <button
            type="button"
            onClick={goLatestPly}
            className="font-semibold text-white underline decoration-[#89c446] underline-offset-2 hover:text-[#d8f3b8]"
            data-testid="return-current-pos-btn"
          >
            К текущей позиции
          </button>
        </div>
      )}

      {/* Навигация по ходам (|<  <  >  >|) */}
      <div className="grid grid-cols-4 gap-1 border-t border-[var(--border-subtle)] bg-[var(--bg-app)]/45 p-2">
        <button
          type="button"
          onClick={goFirstPly}
          disabled={viewedPly === 0}
          title="В начало партии (Home)"
          className="btn-chess-secondary flex items-center justify-center rounded py-1.5"
          data-testid="nav-first-ply"
        >
          <ChevronFirst className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={goPrevPly}
          disabled={viewedPly === 0}
          title="Предыдущий ход (←)"
          className="btn-chess-secondary flex items-center justify-center rounded py-1.5"
          data-testid="nav-prev-ply"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={goNextPly}
          disabled={viewedPly >= game.ply_count}
          title="Следующий ход (→)"
          className="btn-chess-secondary flex items-center justify-center rounded py-1.5"
          data-testid="nav-next-ply"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={goLatestPly}
          disabled={viewedPly >= game.ply_count}
          title="К последнему ходу (End)"
          className="btn-chess-secondary flex items-center justify-center rounded py-1.5"
          data-testid="nav-last-ply"
        >
          <ChevronLast className="h-4 w-4" />
        </button>
      </div>

      {/* Кнопки управления партией */}
      <div className="space-y-1.5 border-t border-[var(--border-subtle)] p-2.5">
        {awaitingResignConfirm ? (
          <div
            className="flex items-center justify-between gap-2 rounded-md border border-[var(--danger)]/60 bg-[var(--danger-soft)] px-2.5 py-2 text-xs"
            data-testid="resign-confirm-box"
          >
            <span className="font-medium text-white">Сдаться в этой партии?</span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleResignClick}
                className="rounded bg-[var(--danger)] px-2.5 py-1 font-semibold text-white hover:brightness-110"
                data-testid="confirm-resign-yes"
              >
                Да, сдаться
              </button>
              <button
                type="button"
                onClick={() => setAwaitingResignConfirm(false)}
                className="rounded bg-[var(--bg-elevated)] px-2 py-1 text-[var(--text-secondary)] hover:text-white"
                data-testid="confirm-resign-no"
              >
                Отмена
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              onClick={() => void undoLastMove()}
              disabled={!game.can_undo}
              title="Отменить последний ход"
              className="btn-chess-secondary flex items-center justify-center gap-1.5 rounded py-2 text-xs font-medium"
              data-testid="undo-move-btn"
            >
              <Undo2 className="h-3.5 w-3.5" />
              Отменить
            </button>

            <button
              type="button"
              onClick={flipBoard}
              title="Перевернуть доску"
              className="btn-chess-secondary flex items-center justify-center gap-1.5 rounded py-2 text-xs font-medium"
              data-testid="flip-board-btn"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Переворот
            </button>

            <button
              type="button"
              onClick={clearUserShapes}
              title="Очистить нарисованные стрелки и выделения полей"
              className="btn-chess-secondary flex items-center justify-center gap-1 rounded py-2 text-xs font-medium"
              data-testid="clear-arrows-btn"
            >
              <Eraser className="h-3.5 w-3.5" />
              Стрелки{userShapesCount > 0 ? ` (${userShapesCount})` : ''}
            </button>
          </div>
        )}

        {game.status === 'active' && game.can_claim_draw && (
          <button
            type="button"
            onClick={() => void claimDraw()}
            className="btn-chess-secondary mb-1.5 w-full rounded py-2 text-xs font-medium"
            data-testid="claim-draw-btn"
          >
            Заявить ничью
          </button>
        )}
        <div className="grid grid-cols-2 gap-1.5">
          {game.status === 'active' ? (
            <button
              type="button"
              onClick={handleResignClick}
              className="btn-chess-secondary flex items-center justify-center gap-1.5 rounded py-2 text-xs font-medium text-[#eb9b97] hover:text-white"
              data-testid="resign-btn"
            >
              <Flag className="h-3.5 w-3.5" />
              Сдаться
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void rematchCurrentGame()}
              className="btn-chess-secondary flex items-center justify-center gap-1.5 rounded py-2 text-xs font-medium"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Реванш
            </button>
          )}

          <button
            type="button"
            onClick={openNewGameSetup}
            className="btn-chess-secondary flex items-center justify-center gap-1.5 rounded py-2 text-xs font-medium"
            data-testid="open-new-game-btn"
          >
            <Plus className="h-3.5 w-3.5" />
            Новая партия
          </button>
        </div>
      </div>

      {/* Инструменты FEN и PGN */}
      <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-app)]/60 px-2.5 py-2">
        <div className="flex items-center justify-between gap-1.5">
          <button
            type="button"
            onClick={() => void copyText(viewedFen, 'fen')}
            className="btn-chess-secondary flex flex-1 items-center justify-center gap-1 rounded px-2 py-1.5 text-[11px] font-medium"
            data-testid="copy-fen-btn"
          >
            {copiedKey === 'fen' ? (
              <>
                <Check className="h-3.5 w-3.5 text-[#89c446]" />
                FEN скопирован
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" />
                Копировать FEN
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => void copyText(game.pgn, 'pgn')}
            className="btn-chess-secondary flex flex-1 items-center justify-center gap-1 rounded px-2 py-1.5 text-[11px] font-medium"
            data-testid="copy-pgn-btn"
          >
            {copiedKey === 'pgn' ? (
              <>
                <Check className="h-3.5 w-3.5 text-[#89c446]" />
                PGN скопирован
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" />
                Копировать PGN
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => setFenToolsOpen((v) => !v)}
            className={`btn-chess-secondary flex items-center justify-center gap-1 rounded px-2.5 py-1.5 text-[11px] font-medium ${
              fenToolsOpen ? 'border-[#82bc3f] text-white' : ''
            }`}
            data-testid="toggle-import-fen-btn"
          >
            <FileInput className="h-3.5 w-3.5" />
            Импорт FEN
          </button>
        </div>

        {fenToolsOpen && (
          <form onSubmit={handleImportFenSubmit} className="mt-2 flex gap-1.5">
            <input
              type="text"
              value={fenInput}
              onChange={(e) => setFenInput(e.target.value)}
              placeholder="Вставьте строку FEN для загрузки позиции…"
              className="min-w-0 flex-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-2 py-1.5 font-mono text-[11px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[#82bc3f] focus:outline-none"
              data-testid="import-fen-input"
            />
            <button
              type="submit"
              className="btn-chess-primary shrink-0 rounded px-2.5 py-1.5 text-[11px]"
              data-testid="import-fen-submit"
            >
              Загрузить
            </button>
          </form>
        )}
      </div>
    </section>
  );
}
