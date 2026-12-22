import {
  Archive,
  BarChart3,
  BookOpen,
  Bot,
  Compass,
  GraduationCap,
  History,
  Home,
  Menu,
  Puzzle,
  SearchCheck,
  Settings,
  Swords,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useState } from 'react';
import type { EngineStatus, NavSectionId } from '../../types/chess';
import { useSettingsStore } from '../../stores/settingsStore';

interface NavItem {
  id: NavSectionId;
  labelRu: string;
  icon: typeof Home;
  ready: boolean;
  stageBadge?: string;
}

export const NAV_ITEMS: NavItem[] = [
  { id: 'home', labelRu: 'Главная', icon: Home, ready: true },
  { id: 'play', labelRu: 'Играть', icon: Swords, ready: true },
  { id: 'history', labelRu: 'История боёв', icon: History, ready: true },
  { id: 'puzzles', labelRu: 'Задачи', icon: Puzzle, ready: false, stageBadge: 'Эт. 6' },
  { id: 'lessons', labelRu: 'Обучение', icon: GraduationCap, ready: false, stageBadge: 'Эт. 6' },
  { id: 'openings', labelRu: 'Дебюты', icon: BookOpen, ready: false, stageBadge: 'Эт. 6' },
  { id: 'analysis', labelRu: 'Анализ', icon: SearchCheck, ready: false, stageBadge: 'Эт. 5' },
  { id: 'coach', labelRu: 'ИИ-тренер', icon: Bot, ready: false, stageBadge: 'Эт. 8' },
  { id: 'stats', labelRu: 'Статистика', icon: BarChart3, ready: true },
  { id: 'archive', labelRu: 'Архив', icon: Archive, ready: true },
  { id: 'settings', labelRu: 'Настройки', icon: Settings, ready: true },
];

interface SidebarProps {
  activeSection: NavSectionId;
  onSelectSection: (section: NavSectionId) => void;
  engineStatus: EngineStatus | null;
}

export function Sidebar({ activeSection, onSelectSection, engineStatus }: SidebarProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const soundEnabled = useSettingsStore((s) => s.soundEnabled);
  const toggleSound = useSettingsStore((s) => s.toggleSound);

  const handleSelect = (id: NavSectionId) => {
    onSelectSection(id);
    setMobileOpen(false);
  };

  const renderNavContent = (forceExpanded: boolean) => (
    <div className="flex h-full flex-col justify-between bg-[var(--bg-sidebar)] border-r border-[var(--border-subtle)]">
      <div>
        {/* Логотип ChessLab */}
        <div
          className={`flex h-14 items-center border-b border-[var(--border-subtle)] px-3.5 ${
            forceExpanded ? 'justify-between' : 'justify-center xl:justify-start'
          }`}
        >
          <button
            type="button"
            onClick={() => handleSelect('play')}
            className="flex items-center gap-2.5 text-left focus:outline-none"
          >
            <div className="grid h-8 w-8 shrink-0 grid-cols-2 overflow-hidden rounded-md border border-[var(--border-strong)]">
              <span className="bg-[#ebecd0]" />
              <span className="bg-[#739552]" />
              <span className="bg-[#739552]" />
              <span className="bg-[#ebecd0]" />
            </div>
            <div className={forceExpanded ? 'block' : 'hidden xl:block'}>
              <div className="text-[15px] font-bold tracking-tight text-[var(--text-primary)]">
                ChessLab
              </div>
              <div className="text-[10px] font-medium text-[var(--text-muted)]">
                Локальная платформа
              </div>
            </div>
          </button>

          {forceExpanded && (
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              className="rounded-md p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] lg:hidden"
              aria-label="Закрыть меню"
            >
              <X className="h-5 w-5" />
            </button>
          )}
        </div>

        {/* Список разделов */}
        <nav className="mt-2 flex flex-col gap-0.5 px-2" aria-label="Основная навигация">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeSection === item.id;
            return (
              <button
                key={item.id}
                id={`nav-${item.id}`}
                type="button"
                onClick={() => handleSelect(item.id)}
                title={item.labelRu}
                className={`group flex items-center rounded-md px-2.5 py-2 text-sm font-medium transition-colors ${
                  forceExpanded ? 'justify-between' : 'justify-center xl:justify-between'
                } ${
                  isActive
                    ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)]'
                    : item.ready
                      ? 'text-[var(--text-secondary)] hover:bg-[var(--bg-panel)] hover:text-[var(--text-primary)]'
                      : 'text-[var(--text-muted)] hover:bg-[var(--bg-panel)]/60 hover:text-[var(--text-secondary)]'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon
                    className={`h-[18px] w-[18px] shrink-0 ${
                      isActive
                        ? 'text-[#89c446]'
                        : item.ready
                          ? 'text-[var(--text-secondary)] group-hover:text-[var(--text-primary)]'
                          : 'text-[var(--text-muted)]'
                    }`}
                  />
                  <span className={forceExpanded ? 'inline' : 'hidden xl:inline'}>
                    {item.labelRu}
                  </span>
                </span>

                {!item.ready && (
                  <span
                    className={`rounded bg-[var(--bg-panel)] px-1.5 py-0.5 text-[10px] font-normal text-[var(--text-muted)] ${
                      forceExpanded ? 'inline-block' : 'hidden xl:inline-block'
                    }`}
                  >
                    скоро
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Нижняя панель статуса Stockfish и звука */}
      <div className="border-t border-[var(--border-subtle)] p-2.5">
        <div className="flex flex-col gap-1.5">
          <button
            type="button"
            onClick={toggleSound}
            title={soundEnabled ? 'Звук включён (нажмите для отключения)' : 'Звук отключён'}
            className={`flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-panel)] hover:text-[var(--text-primary)] ${
              forceExpanded ? 'justify-start' : 'justify-center xl:justify-start'
            }`}
            data-testid="sidebar-sound-toggle"
          >
            {soundEnabled ? (
              <Volume2 className="h-4 w-4 shrink-0 text-[#89c446]" />
            ) : (
              <VolumeX className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
            )}
            <span className={forceExpanded ? 'inline' : 'hidden xl:inline'}>
              {soundEnabled ? 'Звук включён' : 'Звук выключен'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => handleSelect('settings')}
            title={
              engineStatus?.available
                ? `${engineStatus.engine_name ?? 'Stockfish'} подключён`
                : 'Stockfish не найден — открыть настройки'
            }
            className={`flex items-center gap-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-panel)]/70 px-2.5 py-2 text-left text-xs transition hover:border-[var(--border-strong)] ${
              forceExpanded ? 'justify-start' : 'justify-center xl:justify-start'
            }`}
            data-testid="engine-status-pill"
          >
            <span
              className={`h-2 w-2 shrink-0 rounded-full ${
                engineStatus?.available ? 'bg-[#7eba3b]' : 'bg-[var(--danger)]'
              }`}
            />
            <div className={`min-w-0 ${forceExpanded ? 'block' : 'hidden xl:block'}`}>
              <div className="truncate font-medium text-[var(--text-primary)]">
                {engineStatus?.available
                  ? (engineStatus.engine_name ?? 'Stockfish')
                  : 'Движок не найден'}
              </div>
              <div className="truncate text-[10px] text-[var(--text-muted)]">
                127.0.0.1 · локально
              </div>
            </div>
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Верхняя компактная шапка на мобильных/узких экранах (< lg) */}
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-sidebar)] px-3 lg:hidden">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            className="rounded-md p-1.5 text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
            aria-label="Открыть навигацию"
          >
            <Menu className="h-5 w-5" />
          </button>
          <span className="text-sm font-bold text-[var(--text-primary)]">ChessLab</span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => handleSelect('play')}
            className="flex items-center gap-1 rounded bg-[var(--bg-elevated)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)]"
          >
            <Compass className="h-3.5 w-3.5 text-[#89c446]" />
            Играть
          </button>
          <button
            type="button"
            onClick={toggleSound}
            className="rounded p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)]"
            aria-label="Переключить звук"
          >
            {soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
          </button>
        </div>
      </header>

      {/* Выдвижное мобильное меню */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/65"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 h-full w-60">{renderNavContent(true)}</aside>
        </div>
      )}

      {/* Постоянный левый сайдбар на десктопе (узкий 64px на lg, полный 212px на xl+) */}
      <aside className="hidden h-full w-16 shrink-0 lg:block xl:w-[212px]">
        {renderNavContent(false)}
      </aside>
    </>
  );
}
