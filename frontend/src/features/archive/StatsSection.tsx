import { useEffect, useState } from 'react';
import { apiClient } from '../../api/client';
import type { StatsResponse } from '../../types/chess';

const DIFF_RU: Record<string, string> = {
  beginner: 'Новичок',
  amateur: 'Любитель',
  club: 'Клубный',
  strong: 'Сильный',
  maximum: 'Максимум',
};

export function StatsSection() {
  const [s, setS] = useState<StatsResponse | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    apiClient.getStats().then(setS).catch((e: unknown) => setErr(e instanceof Error ? e.message : 'Ошибка'));
  }, []);

  if (err) return <div className="p-4 text-sm">{err}</div>;
  if (!s) return <div className="p-4 text-sm text-[var(--text-secondary)]">Загрузка…</div>;

  const cell = (label: string, value: string | number) => (
    <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-4 py-3">
      <div className="text-xl font-semibold">{value}</div>
      <div className="text-xs text-[var(--text-secondary)]">{label}</div>
    </div>
  );

  return (
    <div className="h-full overflow-y-auto p-4" data-testid="stats-section">
      <h1 className="mb-3 text-base font-semibold">Статистика</h1>
      <p className="mb-3 text-xs text-[var(--text-secondary)]">Учитываются партии против Stockfish.</p>
      {s.total_games === 0 ? (
        <div className="text-sm text-[var(--text-secondary)]">Данных пока нет — сыграйте партию против компьютера.</div>
      ) : (
        <>
          <div className="grid max-w-3xl grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
            {cell('Всего партий', s.total_games)}
            {cell('Победы', s.wins)}
            {cell('Ничьи', s.draws)}
            {cell('Поражения', s.losses)}
            {cell('Не завершены', s.unfinished)}
            {cell('Ср. длина (полуходы)', s.avg_plies)}
          </div>
          <table className="mt-4 w-full max-w-xl text-left text-xs">
            <thead className="text-[var(--text-secondary)]">
              <tr><th className="py-1">Уровень</th><th>Победы</th><th>Ничьи</th><th>Поражения</th></tr>
            </thead>
            <tbody>
              {Object.entries(s.by_difficulty).map(([k, v]) => (
                <tr key={k} className="border-t border-[var(--border-subtle)]">
                  <td className="py-1.5">{DIFF_RU[k] ?? k}</td><td>{v.wins}</td><td>{v.draws}</td><td>{v.losses}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </div>
  );
}
