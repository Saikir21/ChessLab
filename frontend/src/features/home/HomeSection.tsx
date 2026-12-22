import { ArrowRight, Cpu, FolderLock, Play, Settings, Swords, Users } from 'lucide-react';
import { useGameStore } from '../../stores/gameStore';
import type { DifficultyId, GameMode, NavSectionId } from '../../types/chess';

interface HomeSectionProps {
  onNavigate: (section: NavSectionId) => void;
}

export function HomeSection({ onNavigate }: HomeSectionProps) {
  const game = useGameStore((s) => s.game);
  const engineStatus = useGameStore((s) => s.engineStatus);
  const dataDir = useGameStore((s) => s.dataDir);
  const setSetupMode = useGameStore((s) => s.setSetupMode);
  const setSetupDifficulty = useGameStore((s) => s.setSetupDifficulty);
  const closeNewGameSetup = useGameStore((s) => s.closeNewGameSetup);
  const startNewGame = useGameStore((s) => s.startNewGame);

  const handleQuickLaunch = async (mode: GameMode, difficulty: DifficultyId) => {
    setSetupMode(mode);
    setSetupDifficulty(difficulty);
    const ok = await startNewGame();
    if (ok) {
      onNavigate('play');
    } else {
      onNavigate('play');
    }
  };

  const handleResumeGame = () => {
    closeNewGameSetup();
    onNavigate('play');
  };

  return (
    <div className="mx-auto flex h-full w-full max-w-5xl flex-col justify-between overflow-y-auto px-5 py-6 lg:px-8 lg:py-8">
      <div className="space-y-6">
        {/* Заголовок раздела */}
        <header className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border-subtle)] pb-4">
          <div>
            <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)]">
              Рабочее пространство ChessLab
            </h1>
            <p className="mt-1 text-sm text-[var(--text-secondary)]">
              Локальная платформа для игры со Stockfish, разбора позиций и планомерного обучения
            </p>
          </div>

          <div className="flex items-center gap-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-3 py-1.5 text-xs">
            <span className="text-[var(--text-muted)]">Ориентир обучения:</span>
            <span className="font-semibold text-[var(--text-primary)]">~450 Elo</span>
            <span className="text-[var(--border-strong)]">|</span>
            <span className="text-[var(--text-secondary)]">Rapid 460 · Blitz 163</span>
          </div>
        </header>

        {/* Продолжение текущей партии (показывается только при реальном наличии партии) */}
        {game && (
          <div
            className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-[#5d892c] bg-[var(--bg-panel)] p-4"
            data-testid="home-active-game-card"
          >
            <div>
              <div className="text-xs font-semibold uppercase tracking-wider text-[#9ad356]">
                {game.status === 'active' ? 'Незавершённая партия' : 'Последняя партия'}
              </div>
              <div className="mt-1 text-base font-bold text-[var(--text-primary)]">
                {game.opponent_name_ru}
              </div>
              <div className="mt-0.5 text-xs text-[var(--text-secondary)]">
                Сделано полуходов: {game.ply_count} ·{' '}
                {game.status === 'active'
                  ? `Очередь хода: ${game.turn === 'white' ? 'белые' : 'чёрные'}`
                  : (game.result?.title_ru ?? 'Завершена')}
              </div>
            </div>

            <button
              type="button"
              onClick={handleResumeGame}
              className="btn-chess-primary flex items-center gap-2 rounded-md px-4 py-2.5 text-sm"
            >
              <Play className="h-4 w-4 fill-current" />
              {game.status === 'active' ? 'Продолжить партию' : 'Открыть доску'}
            </button>
          </div>
        )}

        {/* Быстрый старт игры */}
        <section aria-labelledby="quick-start-heading">
          <h2
            id="quick-start-heading"
            className="mb-3 text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]"
          >
            Быстрый старт
          </h2>

          <div className="grid gap-3 md:grid-cols-3">
            <button
              type="button"
              disabled={Boolean(engineStatus && !engineStatus.available)}
              onClick={() => void handleQuickLaunch('vs_computer', 'beginner')}
              className="group flex flex-col justify-between rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-4 text-left transition hover:border-[#82bc3f] hover:bg-[var(--bg-elevated)] disabled:opacity-45"
              data-testid="quick-start-beginner"
            >
              <div>
                <div className="flex items-center justify-between">
                  <span className="flex h-9 w-9 items-center justify-center rounded-md bg-[var(--accent-green-soft)] text-[#97d153]">
                    <Swords className="h-5 w-5" />
                  </span>
                  <ArrowRight className="h-4 w-4 text-[var(--text-muted)] transition group-hover:translate-x-0.5 group-hover:text-[var(--text-primary)]" />
                </div>
                <div className="mt-3 text-sm font-bold text-[var(--text-primary)]">
                  Учебная партия
                </div>
                <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                  Мягкий режим Stockfish для спокойной отработки развития фигур и контроля угроз.
                </p>
              </div>
              <div className="mt-3 text-xs font-semibold text-[#95cf51]">
                Начать со Stockfish
              </div>
            </button>

            <button
              type="button"
              disabled={Boolean(engineStatus && !engineStatus.available)}
              onClick={() => void handleQuickLaunch('vs_computer', 'amateur')}
              className="group flex flex-col justify-between rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-4 text-left transition hover:border-[#82bc3f] hover:bg-[var(--bg-elevated)] disabled:opacity-45"
              data-testid="quick-start-amateur"
            >
              <div>
                <div className="flex items-center justify-between">
                  <span className="flex h-9 w-9 items-center justify-center rounded-md bg-[var(--bg-elevated)] text-[var(--text-primary)]">
                    <Cpu className="h-5 w-5" />
                  </span>
                  <ArrowRight className="h-4 w-4 text-[var(--text-muted)] transition group-hover:translate-x-0.5 group-hover:text-[var(--text-primary)]" />
                </div>
                <div className="mt-3 text-sm font-bold text-[var(--text-primary)]">
                  Спарринг «Любитель»
                </div>
                <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                  Более внимательный соперник, замечающий простые тактические удары в один-два хода.
                </p>
              </div>
              <div className="mt-3 text-xs font-semibold text-[var(--text-primary)]">
                Выбрать режим
              </div>
            </button>

            <button
              type="button"
              onClick={() => void handleQuickLaunch('free_play', 'beginner')}
              className="group flex flex-col justify-between rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-4 text-left transition hover:border-[#82bc3f] hover:bg-[var(--bg-elevated)]"
              data-testid="quick-start-free"
            >
              <div>
                <div className="flex items-center justify-between">
                  <span className="flex h-9 w-9 items-center justify-center rounded-md bg-[var(--bg-elevated)] text-[var(--text-primary)]">
                    <Users className="h-5 w-5" />
                  </span>
                  <ArrowRight className="h-4 w-4 text-[var(--text-muted)] transition group-hover:translate-x-0.5 group-hover:text-[var(--text-primary)]" />
                </div>
                <div className="mt-3 text-sm font-bold text-[var(--text-primary)]">
                  Свободная доска
                </div>
                <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                  Разыгрывание позиций за обе стороны, импорт FEN, проверка идей со шкалой Stockfish.
                </p>
              </div>
              <div className="mt-3 text-xs font-semibold text-[var(--text-primary)]">
                Открыть доску
              </div>
            </button>
          </div>
        </section>

        {/* Состояние локального окружения */}
        <section aria-labelledby="system-state-heading">
          <h2
            id="system-state-heading"
            className="mb-3 text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]"
          >
            Локальное окружение
          </h2>

          <div className="grid gap-3 md:grid-cols-2">
            <div className="flex items-start justify-between gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
                  <span
                    className={`h-2 w-2 rounded-full ${
                      engineStatus?.available ? 'bg-[#7eba3b]' : 'bg-[var(--danger)]'
                    }`}
                  />
                  {engineStatus?.available
                    ? (engineStatus.engine_name ?? 'Stockfish UCI')
                    : 'Stockfish не подключён'}
                </div>
                <p className="font-mono text-xs text-[var(--text-secondary)]">
                  {engineStatus?.resolved_path ?? 'Путь не определён'}
                </p>
                {engineStatus?.available && (
                  <p className="text-xs text-[var(--text-muted)]">
                    Лимиты: {engineStatus.threads} поток(а) CPU · {engineStatus.hash_mb} МБ Hash
                  </p>
                )}
              </div>

              <button
                type="button"
                onClick={() => onNavigate('settings')}
                className="btn-chess-secondary flex items-center gap-1.5 rounded px-2.5 py-1.5 text-xs font-medium"
              >
                <Settings className="h-3.5 w-3.5" />
                Настроить
              </button>
            </div>

            <div className="flex items-start gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-4">
              <FolderLock className="mt-0.5 h-5 w-5 shrink-0 text-[#89c446]" />
              <div className="min-w-0 space-y-1">
                <div className="text-sm font-semibold text-[var(--text-primary)]">
                  Хранилище и будущий импорт партий
                </div>
                <p className="truncate font-mono text-xs text-[var(--text-secondary)]">
                  {dataDir}
                </p>
                <p className="text-xs text-[var(--text-muted)]">
                  База SQLite и импорт истории партий профиля Chess.com (Sainkir) запланированы на
                  Этапе 4.
                </p>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
