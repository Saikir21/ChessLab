import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Lightbulb,
  Play,
  RotateCcw,
  Target,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { apiClient } from '../../api/client';
import { ChessgroundBoard } from '../../components/board/ChessgroundBoard';
import type {
  CheckOpeningMoveResponse,
  OpeningDetail,
  OpeningListItem,
  PieceColor,
} from '../../types/chess';

type TrainerMode = 'demo' | 'train';

interface FeedbackState {
  kind: 'success' | 'error' | 'info';
  text: string;
}

const EMPTY_DESTS: Record<string, string[]> = {};

function fenTurnColor(fen: string): PieceColor {
  return (fen.split(' ')[1] ?? 'w') === 'b' ? 'black' : 'white';
}

function ProgressBadge({ completed, total }: { completed: number; total: number }) {
  const pct = total > 0 ? Math.round((completed / total) * 100) : 0;
  return (
    <div className="flex items-center gap-2">
      <div className="h-1.5 w-16 overflow-hidden rounded-full bg-[var(--bg-app)]">
        <div className="h-full rounded-full bg-[#7eba3b]" style={{ width: `${pct}%` }} />
      </div>
      <span className="font-mono text-[11px] text-[var(--text-secondary)] tabular-nums">
        {completed}/{total}
      </span>
    </div>
  );
}

export function OpeningsSection() {
  const [openings, setOpenings] = useState<OpeningListItem[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<OpeningDetail | null>(null);
  const [detailErrorForId, setDetailErrorForId] = useState<string | null>(null);
  const [mode, setMode] = useState<TrainerMode>('demo');

  // Демонстрация: сколько полуходов линии показано (0 — начальная позиция).
  const [demoPly, setDemoPly] = useState(0);
  // Тренировка: сколько полуходов верно воспроизведено.
  const [trainPly, setTrainPly] = useState(0);
  const [feedback, setFeedback] = useState<FeedbackState | null>(null);
  const [hintShown, setHintShown] = useState(false);
  const [checking, setChecking] = useState(false);
  const [legalDestsByFen, setLegalDestsByFen] = useState<{
    fen: string;
    dests: Record<string, string[]>;
    isCheck: boolean;
    error: string | null;
  } | null>(null);

  const reloadOpeningsList = useCallback(async () => {
    try {
      const res = await apiClient.getOpenings();
      setOpenings(res);
      if (res.length > 0) setSelectedId((prev) => prev ?? res[0].id);
    } catch {
      setListError('Не удалось загрузить список дебютов. Проверьте, что сервер ChessLab запущен.');
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await apiClient.getOpenings();
        if (!cancelled) {
          setOpenings(res);
          if (res.length > 0) setSelectedId((prev) => prev ?? res[0].id);
        }
      } catch {
        if (!cancelled) {
          setListError(
            'Не удалось загрузить список дебютов. Проверьте, что сервер ChessLab запущен.',
          );
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Загрузка детали выбранного дебюта с обработкой сетевых ошибок.
  useEffect(() => {
    if (!selectedId) return;
    let cancelled = false;
    void (async () => {
      try {
        const res = await apiClient.getOpeningDetail(selectedId);
        if (!cancelled) {
          setDetail(res);
          setDetailErrorForId(null);
        }
      } catch {
        if (!cancelled) {
          setDetail(null);
          setDetailErrorForId(selectedId);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [selectedId]);

  const resetTrainerSession = useCallback(() => {
    setDemoPly(0);
    setTrainPly(0);
    setFeedback(null);
    setHintShown(false);
    setLegalDestsByFen(null);
  }, []);

  const handleSelectOpening = useCallback(
    (nextId: string) => {
      if (nextId === selectedId) return;
      setDetailErrorForId(null);
      setSelectedId(nextId);
      resetTrainerSession();
    },
    [selectedId, resetTrainerSession],
  );

  const handleSwitchMode = useCallback(
    (nextMode: TrainerMode) => {
      if (nextMode === mode) return;
      setMode(nextMode);
      resetTrainerSession();
    },
    [mode, resetTrainerSession],
  );

  const isDetailReady = Boolean(detail && detail.id === selectedId);
  const hasDetailError = Boolean(selectedId && detailErrorForId === selectedId);
  const totalPlies = isDetailReady && detail ? detail.moves.length : 0;

  const currentFen = useMemo(() => {
    if (!isDetailReady || !detail) return null;
    const ply = mode === 'demo' ? demoPly : trainPly;
    return ply === 0 ? detail.initial_fen : (detail.fens[ply - 1] ?? detail.initial_fen);
  }, [isDetailReady, detail, mode, demoPly, trainPly]);

  const activeTurnColor: PieceColor = currentFen ? fenTurnColor(currentFen) : 'white';

  const lastMove = useMemo<[string, string] | null>(() => {
    if (!isDetailReady || !detail) return null;
    const ply = mode === 'demo' ? demoPly : trainPly;
    if (ply === 0) return null;
    const mv = detail.moves[ply - 1];
    return mv ? [mv.from_square, mv.to_square] : null;
  }, [isDetailReady, detail, mode, demoPly, trainPly]);

  // Легальные ходы для интерактивной доски в режиме тренировки.
  useEffect(() => {
    if (mode !== 'train' || !currentFen || trainPly >= totalPlies) {
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const res = await apiClient.getLegalMoves(currentFen);
        if (cancelled) return;
        if (res.valid) {
          setLegalDestsByFen({
            fen: currentFen,
            dests: res.legal_dests,
            isCheck: res.is_check,
            error: null,
          });
        } else {
          setLegalDestsByFen({
            fen: currentFen,
            dests: EMPTY_DESTS,
            isCheck: false,
            error: res.error_ru ?? 'Позиция не распознана.',
          });
        }
      } catch {
        if (!cancelled) {
          setLegalDestsByFen({
            fen: currentFen,
            dests: EMPTY_DESTS,
            isCheck: false,
            error: 'Не удалось получить легальные ходы.',
          });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [mode, currentFen, trainPly, totalPlies]);

  const activeLegalDests = useMemo(
    () =>
      mode === 'train' && trainPly < totalPlies && legalDestsByFen?.fen === currentFen
        ? legalDestsByFen.dests
        : EMPTY_DESTS,
    [mode, trainPly, totalPlies, legalDestsByFen, currentFen],
  );

  const activeIsCheck =
    mode === 'train' && legalDestsByFen?.fen === currentFen ? legalDestsByFen.isCheck : false;
  const legalError =
    mode === 'train' && legalDestsByFen?.fen === currentFen ? legalDestsByFen.error : null;

  const handleDemoStep = useCallback(
    (delta: number) => {
      setFeedback(null);
      const next = Math.min(totalPlies, Math.max(0, demoPly + delta));
      setDemoPly(next);
      // Сохранение прогресса по завершении демонстрации линии (прогресс монотонно не убывает).
      if (next === totalPlies && totalPlies > 0 && detail && !detail.is_completed) {
        void apiClient
          .saveOpeningProgress(detail.id, { completed_plies: totalPlies })
          .then((saved) => {
            setDetail((prev) =>
              prev && prev.id === detail.id
                ? {
                    ...prev,
                    completed_plies: saved.completed_plies,
                    is_completed: saved.is_completed,
                  }
                : prev,
            );
            return reloadOpeningsList();
          })
          .catch(() => undefined);
      }
    },
    [demoPly, totalPlies, detail, reloadOpeningsList],
  );

  const handleTrainMove = useCallback(
    async (orig: string, dest: string) => {
      if (!detail || checking || trainPly >= totalPlies) return;
      const targetOpeningId = detail.id;
      setChecking(true);
      setHintShown(false);
      try {
        const res: CheckOpeningMoveResponse = await apiClient.checkOpeningMoveBySquares(
          targetOpeningId,
          { ply: trainPly + 1, from_square: orig, to_square: dest },
        );
        if (selectedId !== targetOpeningId) return;
        if (res.correct) {
          const nextPly = trainPly + 1;
          setTrainPly(nextPly);
          const mv = detail.moves[nextPly - 1];
          if (res.is_finished) {
            setFeedback({
              kind: 'success',
              text: `Линия воспроизведена полностью! ${mv ? mv.explanation_ru : ''}`.trim(),
            });
            setDetail((prev) =>
              prev && prev.id === targetOpeningId
                ? { ...prev, completed_plies: res.completed_plies, is_completed: true }
                : prev,
            );
            void reloadOpeningsList();
          } else {
            setFeedback({
              kind: 'success',
              text: mv ? `${mv.san} — верно. ${mv.explanation_ru}` : 'Верно!',
            });
          }
        } else {
          setFeedback({ kind: 'error', text: res.message_ru });
        }
      } catch {
        if (selectedId === targetOpeningId) {
          setFeedback({ kind: 'error', text: 'Не удалось проверить ход. Попробуйте ещё раз.' });
        }
      } finally {
        setChecking(false);
      }
    },
    [detail, checking, trainPly, totalPlies, selectedId, reloadOpeningsList],
  );

  const handleShowHint = () => {
    if (!detail || trainPly >= totalPlies) return;
    setHintShown(true);
    const mv = detail.moves[trainPly];
    setFeedback({ kind: 'info', text: `Подсказка: ${mv.hint_ru}` });
  };

  const handleResetTrain = () => {
    setTrainPly(0);
    setFeedback(null);
    setHintShown(false);
  };

  if (listError) {
    return (
      <div
        className="flex h-full items-center justify-center px-6 text-center text-sm text-[var(--text-muted)]"
        data-testid="openings-list-error"
      >
        {listError}
      </div>
    );
  }

  if (!openings) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-[var(--text-secondary)]">
        Загрузка списка дебютов…
      </div>
    );
  }

  const selectedOpening = openings.find((o) => o.id === selectedId) ?? null;

  return (
    <div
      className="mx-auto flex h-full w-full max-w-6xl flex-col overflow-hidden px-4 py-5 lg:px-8"
      data-testid="openings-section"
    >
      <header className="shrink-0 border-b border-[var(--border-subtle)] pb-3">
        <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)]">
          Тренажёр дебютов
        </h1>
        <p className="mt-1 text-xs text-[var(--text-secondary)]">
          Шесть базовых начал для игрока ~460 Elo: изучите идею линии в демонстрации и
          воспроизведите её ходами на доске в тренировке.
        </p>
      </header>

      <div className="mt-4 flex min-h-0 flex-1 gap-4">
        {/* Список дебютов */}
        <aside className="hidden w-64 shrink-0 flex-col gap-2 overflow-y-auto md:flex">
          {openings.map((op) => {
            const active = op.id === selectedId;
            return (
              <button
                key={op.id}
                type="button"
                data-testid={`opening-card-${op.id}`}
                onClick={() => handleSelectOpening(op.id)}
                className={`rounded-lg border p-3 text-left transition-colors ${
                  active
                    ? 'border-[#7eba3b] bg-[var(--bg-elevated)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-panel)] hover:border-[var(--border-strong)]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-sm font-semibold text-[var(--text-primary)]">
                    {op.name_ru}
                  </span>
                  {op.is_completed && (
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-[#7eba3b]" />
                  )}
                </div>
                <div className="mt-1 flex items-center gap-2">
                  <span className="rounded bg-[var(--bg-app)] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#9bd45a]">
                    {op.eco}
                  </span>
                  <ProgressBadge completed={op.completed_plies} total={op.move_count} />
                </div>
              </button>
            );
          })}
        </aside>

        {/* Правая часть: доска и управление */}
        <section className="flex min-h-0 min-w-0 flex-1 flex-col gap-3 overflow-y-auto">
          {/* Мобильный выпадающий список */}
          <div className="md:hidden">
            <label className="text-xs text-[var(--text-secondary)]" htmlFor="opening-select">
              Дебют:
            </label>
            <select
              id="opening-select"
              value={selectedId ?? ''}
              onChange={(e) => handleSelectOpening(e.target.value)}
              className="mt-1 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-2 py-1.5 text-sm text-[var(--text-primary)]"
            >
              {openings.map((op) => (
                <option key={op.id} value={op.id}>
                  {op.name_ru} ({op.eco})
                </option>
              ))}
            </select>
          </div>

          {/* Переключатель режима */}
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              data-testid="mode-demo"
              onClick={() => handleSwitchMode('demo')}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                mode === 'demo'
                  ? 'bg-[#7eba3b] text-white'
                  : 'bg-[var(--bg-panel)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Play className="h-3.5 w-3.5" />
              Демонстрация
            </button>
            <button
              type="button"
              data-testid="mode-train"
              onClick={() => handleSwitchMode('train')}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                mode === 'train'
                  ? 'bg-[#7eba3b] text-white'
                  : 'bg-[var(--bg-panel)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Target className="h-3.5 w-3.5" />
              Тренировка
            </button>
            {selectedOpening?.is_completed && (
              <span className="ml-auto flex items-center gap-1 text-[11px] font-medium text-[#7eba3b]">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Линия освоена
              </span>
            )}
          </div>

          {hasDetailError ? (
            <div
              className="flex flex-1 flex-col items-center justify-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-6 text-center text-xs text-[var(--text-secondary)]"
              data-testid="opening-detail-error"
            >
              <span>Не удалось загрузить данные выбранного дебюта.</span>
              <button
                type="button"
                onClick={() => {
                  if (!selectedId) return;
                  setDetailErrorForId(null);
                  void apiClient
                    .getOpeningDetail(selectedId)
                    .then((res) => setDetail(res))
                    .catch(() => setDetailErrorForId(selectedId));
                }}
                className="btn-chess-secondary rounded-md px-3 py-1.5 text-xs"
              >
                Повторить загрузку
              </button>
            </div>
          ) : !isDetailReady || !detail ? (
            <div className="flex flex-1 items-center justify-center text-sm text-[var(--text-secondary)]">
              Загрузка линии дебюта…
            </div>
          ) : (
            <div className="grid min-h-0 flex-1 gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
              {/* Доска */}
              <div className="mx-auto w-full max-w-[560px]">
                <ChessgroundBoard
                  fen={currentFen ?? detail.initial_fen}
                  orientation="white"
                  turnColor={activeTurnColor}
                  movableColor={
                    mode === 'train' && trainPly < totalPlies ? activeTurnColor : undefined
                  }
                  legalDests={activeLegalDests}
                  lastMove={lastMove}
                  isCheck={activeIsCheck}
                  interactive={mode === 'train' && trainPly < totalPlies && !checking}
                  showLegalMoves
                  showLastMove
                  showCoordinates
                  animationsEnabled
                  animationDurationMs={200}
                  clearShapesToken={0}
                  onMoveAttempt={(orig, dest) => void handleTrainMove(orig, dest)}
                />
              </div>

              {/* Панель информации */}
              <div className="flex min-w-0 flex-col gap-3">
                <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-3">
                  <div className="flex items-center gap-2">
                    <BookOpen className="h-4 w-4 shrink-0 text-[#89c446]" />
                    <h2 className="text-sm font-bold text-[var(--text-primary)]">
                      {detail.name_ru}
                    </h2>
                    <span className="rounded bg-[var(--bg-app)] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#9bd45a]">
                      {detail.eco}
                    </span>
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-[var(--text-secondary)]">
                    {detail.description_ru}
                  </p>
                  <ul className="mt-2 space-y-1">
                    {detail.ideas_ru.map((idea) => (
                      <li
                        key={idea}
                        className="flex gap-1.5 text-[11px] leading-snug text-[var(--text-secondary)]"
                      >
                        <span className="mt-1 h-1 w-1 shrink-0 rounded-full bg-[#7eba3b]" />
                        {idea}
                      </li>
                    ))}
                  </ul>
                </div>

                {/* Управление демонстрацией */}
                {mode === 'demo' && (
                  <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-3">
                    <div className="flex items-center justify-between text-xs font-semibold text-[var(--text-primary)]">
                      <span>Демонстрация линии</span>
                      <span className="font-mono text-[var(--text-secondary)] tabular-nums">
                        {demoPly}/{totalPlies}
                      </span>
                    </div>
                    <div className="mt-2 flex items-center gap-2">
                      <button
                        type="button"
                        data-testid="demo-back"
                        onClick={() => handleDemoStep(-1)}
                        disabled={demoPly === 0}
                        className="flex items-center gap-1 rounded-md bg-[var(--bg-elevated)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-primary)] transition hover:bg-[var(--bg-app)] disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <ArrowLeft className="h-3.5 w-3.5" />
                        Назад
                      </button>
                      <button
                        type="button"
                        data-testid="demo-forward"
                        onClick={() => handleDemoStep(1)}
                        disabled={demoPly >= totalPlies}
                        className="flex items-center gap-1 rounded-md bg-[#7eba3b] px-2.5 py-1.5 text-xs font-semibold text-white transition hover:bg-[#6da632] disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        Вперёд
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        data-testid="demo-reset"
                        onClick={() => {
                          setDemoPly(0);
                          setFeedback(null);
                        }}
                        className="flex items-center gap-1 rounded-md bg-[var(--bg-elevated)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition hover:text-[var(--text-primary)]"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Сброс
                      </button>
                    </div>
                    {demoPly > 0 && (
                      <div className="mt-3 rounded-md bg-[var(--bg-app)] p-2.5">
                        <div className="font-mono text-xs font-bold text-[#9bd45a]">
                          {demoPly}. {detail.moves[demoPly - 1]?.san}
                        </div>
                        <p className="mt-1 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                          {detail.moves[demoPly - 1]?.explanation_ru}
                        </p>
                      </div>
                    )}
                  </div>
                )}

                {/* Управление тренировкой */}
                {mode === 'train' && (
                  <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-3">
                    <div className="flex items-center justify-between text-xs font-semibold text-[var(--text-primary)]">
                      <span>Воспроизведите линию</span>
                      <span className="font-mono text-[var(--text-secondary)] tabular-nums">
                        {trainPly}/{totalPlies}
                      </span>
                    </div>

                    {trainPly >= totalPlies ? (
                      <div className="mt-2 rounded-md border border-[#7eba3b]/40 bg-[#7eba3b]/10 p-2.5">
                        <p className="flex items-center gap-1.5 text-xs font-semibold text-[#7eba3b]">
                          <CheckCircle2 className="h-4 w-4" />
                          Отлично! Линия воспроизведена полностью.
                        </p>
                        <button
                          type="button"
                          data-testid="train-restart"
                          onClick={handleResetTrain}
                          className="mt-2 flex items-center gap-1 rounded-md bg-[var(--bg-elevated)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-primary)] transition hover:bg-[var(--bg-app)]"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          Пройти ещё раз
                        </button>
                      </div>
                    ) : (
                      <>
                        <p className="mt-2 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                          Полуход №{trainPly + 1} за{' '}
                          <strong className="text-[var(--text-primary)]">
                            {activeTurnColor === 'white' ? 'белых' : 'чёрных'}
                          </strong>
                          . Сделайте ход на доске — сервер проверит его через python-chess.
                        </p>
                        <div className="mt-2 flex items-center gap-2">
                          <button
                            type="button"
                            data-testid="train-hint"
                            onClick={handleShowHint}
                            className="flex items-center gap-1 rounded-md bg-[var(--bg-elevated)] px-2.5 py-1.5 text-xs font-medium text-[#e0a83b] transition hover:bg-[var(--bg-app)]"
                          >
                            <Lightbulb className="h-3.5 w-3.5" />
                            Подсказка
                          </button>
                          <button
                            type="button"
                            data-testid="train-reset"
                            onClick={handleResetTrain}
                            className="flex items-center gap-1 rounded-md bg-[var(--bg-elevated)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition hover:text-[var(--text-primary)]"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            Сброс
                          </button>
                        </div>
                        {hintShown && trainPly < totalPlies && (
                          <div className="mt-2 rounded-md bg-[var(--bg-app)] p-2.5 text-[11px] leading-relaxed text-[#e0a83b]">
                            {detail.moves[trainPly]?.hint_ru}
                          </div>
                        )}
                      </>
                    )}

                    {legalError && (
                      <p className="mt-2 text-[11px] text-[var(--text-muted)]">{legalError}</p>
                    )}
                  </div>
                )}

                {/* Обратная связь после проверки хода */}
                {feedback && (
                  <div
                    data-testid="train-feedback"
                    className={`rounded-lg border p-3 text-xs leading-relaxed ${
                      feedback.kind === 'success'
                        ? 'border-[#7eba3b]/40 bg-[#7eba3b]/10 text-[#9bd45a]'
                        : feedback.kind === 'error'
                          ? 'border-[#d64541]/40 bg-[#d64541]/10 text-[#f29d99]'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-panel)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {feedback.text}
                  </div>
                )}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
