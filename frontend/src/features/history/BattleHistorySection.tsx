import { Award, Clock, History, Play, Swords } from 'lucide-react';
import { useEffect, useState } from 'react';
import { apiClient } from '../../api/client';
import { useGameStore } from '../../stores/gameStore';
import type { ArchiveGameSummary, NavSectionId } from '../../types/chess';

const REASON_RU: Record<string, string> = {
  checkmate: 'Мат',
  stalemate: 'Пат',
  resignation: 'Сдача',
  timeout: 'Флаг времени',
  timeout_vs_insufficient_material: 'Флаг · ничья',
  insufficient_material: 'Недостаток материала',
  threefold_repetition: '3-кратное повторение',
  fivefold_repetition: '5-кратное повторение',
  fifty_moves: 'Правило 50 ходов',
  seventyfive_moves: 'Правило 75 ходов',
  draw: 'Ничья',
};

function formatDateTimeRu(iso: string): string {
  try {
    return new Date(iso).toLocaleString('ru-RU', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export function BattleHistorySection({
  onNavigate,
}: {
  onNavigate: (section: NavSectionId) => void;
}) {
  const openArchiveGame = useGameStore((s) => s.openArchiveGame);
  const [battles, setBattles] = useState<ArchiveGameSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterMode, setFilterMode] = useState<'all' | 'rated' | 'training'>('all');
  const [filterOutcome, setFilterOutcome] = useState<'all' | 'win' | 'draw' | 'loss'>('all');

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await apiClient.listArchiveGames({
          outcome: filterOutcome === 'all' ? undefined : filterOutcome,
          limit: 200,
        });
        if (!cancelled) {
          setBattles(res.items);
          setLoading(false);
        }
      } catch {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [filterOutcome]);

  const visible = battles.filter((b) => {
    if (filterMode === 'rated' && !b.is_rated) return false;
    if (filterMode === 'training' && b.is_rated) return false;
    return true;
  });

  const completed = visible.filter((b) => b.status === 'completed');
  const wins = completed.filter(
    (g) =>
      (g.player_color === 'white' && g.result === '1-0') ||
      (g.player_color === 'black' && g.result === '0-1'),
  ).length;
  const draws = completed.filter((g) => g.result === '1/2-1/2').length;
  const losses = completed.filter(
    (g) =>
      (g.player_color === 'white' && g.result === '0-1') ||
      (g.player_color === 'black' && g.result === '1-0'),
  ).length;

  const handleOpenBattle = async (id: number) => {
    const ok = await openArchiveGame(id);
    if (ok) onNavigate('play');
  };

  return (
    <div
      className="mx-auto flex h-full w-full max-w-5xl flex-col overflow-hidden px-4 py-5 lg:px-8 lg:py-7"
      data-testid="battle-history-section"
    >
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] pb-4">
        <div>
          <div className="flex items-center gap-2">
            <History className="h-5 w-5 text-[#89c446]" />
            <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)]">
              История боёв
            </h1>
          </div>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            Хронология сыгранных матчей с ботами и партий из вашей базы с быстрым переходом на доску
          </p>
        </div>

        <div className="flex items-center gap-2 font-mono text-xs tabular-nums">
          <span className="rounded bg-[var(--accent-green-soft)] px-2.5 py-1 font-bold text-[#9bd45a]">
            Побед: {wins}
          </span>
          <span className="rounded bg-[var(--bg-panel)] px-2.5 py-1 font-semibold text-[var(--text-secondary)]">
            Ничьих: {draws}
          </span>
          <span className="rounded bg-[var(--danger-soft)] px-2.5 py-1 font-bold text-[#f2a09c]">
            Поражений: {losses}
          </span>
        </div>
      </header>

      {/* Переключатели фильтров */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          {(
            [
              { id: 'all', label: 'Все бои' },
              { id: 'rated', label: 'Рейтинговые' },
              { id: 'training', label: 'Тренировочные' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilterMode(tab.id)}
              className={`rounded-md border px-3 py-1.5 text-xs font-medium transition ${
                filterMode === tab.id
                  ? 'border-[#82bc3f] bg-[var(--bg-elevated)] text-[var(--text-primary)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-panel)] text-[var(--text-secondary)] hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5">
          {(
            [
              { id: 'all', label: 'Любой исход' },
              { id: 'win', label: 'Победы' },
              { id: 'draw', label: 'Ничьи' },
              { id: 'loss', label: 'Поражения' },
            ] as const
          ).map((out) => (
            <button
              key={out.id}
              type="button"
              onClick={() => setFilterOutcome(out.id)}
              className={`rounded-md border px-2.5 py-1.5 text-xs font-medium transition ${
                filterOutcome === out.id
                  ? 'border-[#82bc3f] bg-[var(--bg-elevated)] text-[var(--text-primary)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-panel)] text-[var(--text-secondary)] hover:text-white'
              }`}
            >
              {out.label}
            </button>
          ))}
        </div>
      </div>

      {/* Лента боёв */}
      <div className="mt-3 flex-1 overflow-y-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)]">
        {loading ? (
          <div className="flex h-44 items-center justify-center text-xs text-[var(--text-secondary)]">
            Загрузка истории боёв…
          </div>
        ) : visible.length === 0 ? (
          <div className="flex h-52 flex-col items-center justify-center gap-3 px-6 text-center">
            <Swords className="h-8 w-8 text-[var(--text-muted)]" />
            <p className="text-xs text-[var(--text-muted)]">
              В истории пока нет завершённых или активных боёв по выбранному фильтру.
            </p>
            <button
              type="button"
              onClick={() => onNavigate('play')}
              className="btn-chess-primary rounded-md px-4 py-2 text-xs font-semibold"
            >
              Начать новый бой
            </button>
          </div>
        ) : (
          <div className="divide-y divide-[var(--border-subtle)]">
            {visible.map((g) => {
              const isWin =
                (g.player_color === 'white' && g.result === '1-0') ||
                (g.player_color === 'black' && g.result === '0-1');
              const isLoss =
                (g.player_color === 'white' && g.result === '0-1') ||
                (g.player_color === 'black' && g.result === '1-0');

              const badgeText =
                g.status !== 'completed'
                  ? 'В процессе'
                  : isWin
                    ? 'Победа'
                    : isLoss
                      ? 'Поражение'
                      : 'Ничья';

              return (
                <div
                  key={g.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs transition hover:bg-[var(--bg-elevated)]/60"
                  data-testid={`battle-item-${g.id}`}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span
                      className={`w-24 shrink-0 rounded py-1 text-center font-semibold ${
                        g.status !== 'completed'
                          ? 'bg-[var(--bg-app)] text-[var(--text-secondary)]'
                          : isWin
                            ? 'bg-[var(--accent-green-soft)] text-[#9bd45a]'
                            : isLoss
                              ? 'bg-[var(--danger-soft)] text-[#f2a09c]'
                              : 'bg-[var(--bg-elevated)] text-[var(--text-primary)]'
                      }`}
                    >
                      {badgeText}
                    </span>

                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-sm font-bold text-[var(--text-primary)]">
                          {g.opponent_name}
                        </span>
                        <span className="rounded bg-[var(--bg-app)] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[var(--text-secondary)]">
                          {g.result ?? '*'}
                        </span>
                        {g.is_rated && (
                          <span className="inline-flex items-center gap-1 rounded bg-[#3b3119] px-1.5 py-0.5 text-[10px] font-semibold text-[#f3cf7a]">
                            <Award className="h-3 w-3" />
                            Рейтинг
                          </span>
                        )}
                        {g.time_control && (
                          <span className="inline-flex items-center gap-1 rounded bg-[var(--bg-app)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-muted)]">
                            <Clock className="h-3 w-3" />
                            {g.time_control}
                          </span>
                        )}
                      </div>

                      <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-secondary)]">
                        <span>{formatDateTimeRu(g.started_at)}</span>
                        <span>·</span>
                        <span>
                          Цвет:{' '}
                          {g.player_color === 'white'
                            ? 'белые'
                            : g.player_color === 'black'
                              ? 'чёрные'
                              : 'оба'}
                        </span>
                        <span>·</span>
                        <span>{Math.ceil(g.ply_count / 2)} ходов</span>
                        {g.termination_reason && (
                          <>
                            <span>·</span>
                            <span>{REASON_RU[g.termination_reason] ?? g.termination_reason}</span>
                          </>
                        )}
                        {g.opening_name_ru && (
                          <>
                            <span>·</span>
                            <span className="truncate text-[var(--text-muted)]">
                              {g.eco_code ? `${g.eco_code} ` : ''}
                              {g.opening_name_ru}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleOpenBattle(g.id)}
                    className="btn-chess-secondary flex shrink-0 items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium"
                  >
                    <Play className="h-3.5 w-3.5 text-[#89c446]" />
                    {g.status === 'completed' ? 'Посмотреть бой' : 'Продолжить'}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
