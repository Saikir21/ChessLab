import { useEffect, useState } from 'react';
import { Sidebar } from './components/layout/Sidebar';
import { HomeSection } from './features/home/HomeSection';
import { InDevelopmentSection } from './features/placeholder/InDevelopmentSection';
import { PlayWorkspace } from './features/play/PlayWorkspace';
import { SettingsSection } from './features/settings/SettingsSection';
import { useGameStore } from './stores/gameStore';
import type { NavSectionId } from './types/chess';

const PAGE_TITLES: Record<NavSectionId, string> = {
  home: 'ChessLab — Главная',
  play: 'ChessLab — Играть против Stockfish',
  puzzles: 'ChessLab — Задачи (в разработке)',
  lessons: 'ChessLab — Обучение (в разработке)',
  openings: 'ChessLab — Дебюты (в разработке)',
  analysis: 'ChessLab — Анализ (в разработке)',
  coach: 'ChessLab — ИИ-тренер (в разработке)',
  stats: 'ChessLab — Статистика (в разработке)',
  archive: 'ChessLab — Архив партий (в разработке)',
  settings: 'ChessLab — Настройки',
};

export function App() {
  const [activeSection, setActiveSection] = useState<NavSectionId>('play');
  const initializeApp = useGameStore((s) => s.initializeApp);
  const engineStatus = useGameStore((s) => s.engineStatus);
  const isInitializing = useGameStore((s) => s.isInitializing);

  useEffect(() => {
    void initializeApp();
  }, [initializeApp]);

  useEffect(() => {
    document.title = PAGE_TITLES[activeSection];
  }, [activeSection]);

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[var(--bg-app)] text-[var(--text-primary)] lg:flex-row">
      <Sidebar
        activeSection={activeSection}
        onSelectSection={setActiveSection}
        engineStatus={engineStatus}
      />

      <main className="relative flex-1 overflow-hidden">
        {isInitializing ? (
          <div className="flex h-full w-full items-center justify-center text-sm text-[var(--text-secondary)]">
            Загрузка ChessLab…
          </div>
        ) : activeSection === 'play' ? (
          <PlayWorkspace onOpenSettings={() => setActiveSection('settings')} />
        ) : activeSection === 'home' ? (
          <HomeSection onNavigate={setActiveSection} />
        ) : activeSection === 'settings' ? (
          <SettingsSection />
        ) : (
          <InDevelopmentSection
            sectionId={activeSection}
            onBackToPlay={() => setActiveSection('play')}
          />
        )}
      </main>
    </div>
  );
}
