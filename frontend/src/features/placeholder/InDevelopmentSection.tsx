import { Construction, Swords } from 'lucide-react';
import type { NavSectionId } from '../../types/chess';

const SECTION_META: Record<
  Exclude<NavSectionId, 'home' | 'play' | 'settings'>,
  { title: string; stage: string; summary: string }
> = {
  puzzles: {
    title: 'Шахматные задачи',
    stage: 'Этап 6 дорожной карты',
    summary:
      'Раздел находится в разработке. Здесь появятся локальный тактический тренажёр по темам и персональная подборка задач из ваших партий.',
  },
  lessons: {
    title: 'Интерактивное обучение',
    stage: 'Этап 6 дорожной карты',
    summary:
      'Раздел находится в разработке. Здесь будут пошаговые практические курсы от базовой безопасности фигур до типовых эндшпилей.',
  },
  openings: {
    title: 'Тренажёр дебютов',
    stage: 'Этап 6 дорожной карты',
    summary:
      'Раздел находится в разработке. Здесь появится дерево личного дебютного репертуара с интервальным повторением ходов.',
  },
  analysis: {
    title: 'Глубокий анализ партий',
    stage: 'Этап 5 дорожной карты',
    summary:
      'Раздел находится в разработке. Прямо сейчас вы уже можете включить живую оценку позиции Stockfish и просмотр истории ходов в разделе «Играть».',
  },
  coach: {
    title: 'Персональный ИИ-тренер',
    stage: 'Этапы 7–9 дорожной карты',
    summary:
      'Раздел находится в разработке. Подключение сменяемой локальной языковой модели и диалоговый разбор позиций запланированы после завершения аналитического ядра.',
  },
  stats: {
    title: 'Статистика прогресса',
    stage: 'Этапы 4–5 дорожной карты',
    summary:
      'Раздел находится в разработке. Статистика будет строиться исключительно на реальных сыгранных и импортированных партиях из базы SQLite.',
  },
  archive: {
    title: 'Архив партий и импорт с Chess.com',
    stage: 'Этап 4 дорожной карты',
    summary:
      'Раздел находится в разработке. На Этапе 4 добавятся база SQLite, архив PGN и автоматическая загрузка истории партий вашего профиля Chess.com (Sainkir).',
  },
};

interface InDevelopmentSectionProps {
  sectionId: Exclude<NavSectionId, 'home' | 'play' | 'settings'>;
  onBackToPlay: () => void;
}

export function InDevelopmentSection({ sectionId, onBackToPlay }: InDevelopmentSectionProps) {
  const meta = SECTION_META[sectionId];

  return (
    <div className="flex h-full w-full items-center justify-center p-6">
      <div className="max-w-md rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-6 text-center">
        <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-md bg-[var(--bg-elevated)] text-[#89c446]">
          <Construction className="h-5 w-5" />
        </div>
        <div className="mt-3 text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
          {meta.stage}
        </div>
        <h1 className="mt-1 text-lg font-bold text-[var(--text-primary)]">{meta.title}</h1>
        <p className="mt-2 text-xs leading-relaxed text-[var(--text-secondary)]">{meta.summary}</p>
        <button
          type="button"
          onClick={onBackToPlay}
          className="btn-chess-primary mt-5 inline-flex items-center gap-2 rounded-md px-4 py-2.5 text-xs"
        >
          <Swords className="h-4 w-4" />
          Перейти в раздел «Играть»
        </button>
      </div>
    </div>
  );
}
