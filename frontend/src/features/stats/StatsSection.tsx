import { Award, BookOpen, Flame, Swords, TrendingUp } from 'lucide-react';
import { useEffect, useState } from 'react';
import { apiClient } from '../../api/client';
import type { ColorPerformance, StatsOverviewResponse } from '../../types/chess';

function PerfCard({ title, perf }: { title: string; perf: ColorPerformance }) {
  return (
    <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-4">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-[var(--text-secondary)]">{title}</span>
        <span className="font-mono text-xs font-bold text-[#9bd45a] tabular-nums">
          {perf.win_rate_pct}% побед
        </span>
      </div>
      <div className="mt-2 font-mono text-lg font-bold text-[var(--text-primary)] tabular-nums">
        {perf.games} парт.
      </div>
      <div className="mt-2 flex h-2 w-full overflow-hidden rounded-full bg-[var(--bg-app)]">
        {perf.games > 0 && (
          <>
            <div
              style={{ width: `${(perf.wins / perf.games) * 100}%` }}
              className="bg-[#6da632]"
              title={`Побед: ${perf.wins}`}
            />
            <div
              style={{ width: `${(perf.draws / perf.games) * 100}%` }}
              className="bg-[#8b929e]"
              title={`Ничьих: ${perf.draws}`}
            />
            <div
              style={{ width: `${(perf.losses / perf.games) * 100}%` }}
              className="bg-[#d64541]"
              title={`Поражений: ${perf.losses}`}
            />
          </>
        )}
      </div>
      <div className="mt-2 flex items-center justify-between text-[11px] text-[var(--text-secondary)] tabular-nums">
        <span className="text-[#9bd45a]">+{perf.wins}</span>
        <span>={perf.draws}</span>
        <span className="text-[#f29d99]">−{perf.losses}</span>
      </div>
    </div>
  );
}

export function StatsSection() {
  const [stats, setStats] = useState<StatsOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await apiClient.getStatsOverview();
        if (!cancelled) setStats(res);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-[var(--text-secondary)]">
        Загрузка статистики…
      </div>
    );
  }

  if (!stats) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-[var(--text-muted)]">
        Не удалось загрузить статистику профиля.
      </div>
    );
  }

  const ratingPoints = [
    450,
    ...stats.rating_history.map((pt) => pt.rating_after),
  ];
  const minR = Math.min(...ratingPoints) - 20;
  const maxR = Math.max(...ratingPoints) + 20;
  const spanR = Math.max(40, maxR - minR);

  return (
    <div
      className="mx-auto h-full w-full max-w-5xl overflow-y-auto px-5 py-6 lg:px-8 lg:py-8"
      data-testid="stats-section"
    >
      <header className="border-b border-[var(--border-subtle)] pb-4">
        <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)]">
          Статистика и динамика рейтинга
        </h1>
        <p className="mt-1 text-xs text-[var(--text-secondary)]">
          Агрегированные показатели сыгранных и импортированных партий из локальной базы SQLite
        </p>
      </header>

      <div className="mt-6 space-y-6 pb-8">
        {/* Верхние сводные метрики */}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-4">
            <div className="flex items-center gap-2 text-xs font-medium text-[var(--text-secondary)]">
              <Award className="h-4 w-4 text-[#89c446]" />
              Игровой рейтинг (боты)
            </div>
            <div
              className="mt-2 font-mono text-2xl font-bold text-[var(--text-primary)] tabular-nums"
              data-testid="stats-bot-rating"
            >
              {stats.profile.bot_rating_elo} Elo
            </div>
            <div className="mt-1 text-[11px] text-[var(--text-muted)]">
              Рейтинговых партий: {stats.rated_games}
            </div>
          </div>

          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-4">
            <div className="flex items-center gap-2 text-xs font-medium text-[var(--text-secondary)]">
              <Swords className="h-4 w-4 text-[#89c446]" />
              Всего партий в базе
            </div>
            <div className="mt-2 font-mono text-2xl font-bold text-[var(--text-primary)] tabular-nums">
              {stats.total_games}
            </div>
            <div className="mt-1 text-[11px] text-[var(--text-muted)]">
              Завершено: {stats.completed_games} · Импорт: {stats.imported_games}
            </div>
          </div>

          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-4">
            <div className="flex items-center gap-2 text-xs font-medium text-[var(--text-secondary)]">
              <Flame className="h-4 w-4 text-[#e07a2b]" />
              Серия дней занятий
            </div>
            <div className="mt-2 font-mono text-2xl font-bold text-[var(--text-primary)] tabular-nums">
              {stats.profile.streak_days} дн.
            </div>
            <div className="mt-1 text-[11px] text-[var(--text-muted)]">
              Активность: {stats.profile.last_active_date ?? 'сегодня'}
            </div>
          </div>

          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-4">
            <div className="flex items-center gap-2 text-xs font-medium text-[var(--text-secondary)]">
              <TrendingUp className="h-4 w-4 text-[#4a90e2]" />
              Тактический рейтинг
            </div>
            <div className="mt-2 font-mono text-2xl font-bold text-[var(--text-primary)] tabular-nums">
              {stats.profile.puzzle_rating}
            </div>
            <div className="mt-1 text-[11px] text-[var(--text-muted)]">
              Банк задач подключится на Этапе 6
            </div>
          </div>
        </div>

        {/* Результаты по цветам */}
        <div className="grid gap-3 md:grid-cols-3">
          <PerfCard title="Общий баланс" perf={stats.overall} />
          <PerfCard title="За белых" perf={stats.as_white} />
          <PerfCard title="За чёрных" perf={stats.as_black} />
        </div>

        {/* График истории рейтинга */}
        <section className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-[var(--text-primary)]">
              Динамика локального рейтинга Elo
            </h2>
            <span className="text-xs text-[var(--text-secondary)]">
              Старт: 450 Elo → Текущий: {stats.profile.bot_rating_elo} Elo
            </span>
          </div>

          {stats.rating_history.length === 0 ? (
            <p className="mt-4 text-xs text-[var(--text-muted)]">
              Сыграйте хотя бы одну партию с ботом в режиме «Рейтинговый», чтобы увидеть график изменения рейтинга.
            </p>
          ) : (
            <div className="mt-4">
              <svg viewBox="0 0 600 130" className="h-32 w-full overflow-visible">
                <polyline
                  fill="none"
                  stroke="#82bc3f"
                  strokeWidth="2.5"
                  points={ratingPoints
                    .map((val, idx) => {
                      const x =
                        ratingPoints.length === 1
                          ? 300
                          : (idx / (ratingPoints.length - 1)) * 580 + 10;
                      const y = 115 - ((val - minR) / spanR) * 100;
                      return `${x.toFixed(1)},${y.toFixed(1)}`;
                    })
                    .join(' ')}
                />
                {ratingPoints.map((val, idx) => {
                  const x =
                    ratingPoints.length === 1
                      ? 300
                      : (idx / (ratingPoints.length - 1)) * 580 + 10;
                  const y = 115 - ((val - minR) / spanR) * 100;
                  return (
                    <circle key={idx} cx={x} cy={y} r="3.5" fill="#a5de62">
                      <title>{`${val} Elo`}</title>
                    </circle>
                  );
                })}
              </svg>
            </div>
          )}
        </section>

        {/* Встречающиеся дебюты игрока */}
        <section className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-4">
          <div className="flex items-center gap-2">
            <BookOpen className="h-4 w-4 text-[#89c446]" />
            <h2 className="text-sm font-bold text-[var(--text-primary)]">
              Частые дебюты в ваших партиях
            </h2>
          </div>

          {stats.top_openings.length === 0 ? (
            <p className="mt-3 text-xs text-[var(--text-muted)]">
              После завершения или импорта партий здесь появится сводка результативности по дебютам ECO.
            </p>
          ) : (
            <div className="mt-3 divide-y divide-[var(--border-subtle)] text-xs">
              {stats.top_openings.map((op) => (
                <div
                  key={`${op.eco_code}-${op.opening_name_ru}`}
                  className="flex items-center justify-between gap-3 py-2"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[#9bd45a]">
                      {op.eco_code}
                    </span>
                    <span className="truncate font-medium text-[var(--text-primary)]">
                      {op.opening_name_ru}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-3 font-mono text-[11px] tabular-nums">
                    <span className="text-[var(--text-secondary)]">{op.games} парт.</span>
                    <span className="text-[#9bd45a]">+{op.wins}</span>
                    <span className="text-[var(--text-muted)]">={op.draws}</span>
                    <span className="text-[#f29d99]">−{op.losses}</span>
                    <span className="w-12 text-right font-semibold text-[var(--text-primary)]">
                      {op.win_rate_pct}%
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
