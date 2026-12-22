import { Check, Cpu, DatabaseBackup, Download, RotateCcw, Upload, Volume2 } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { apiClient } from '../../api/client';
import { useGameStore } from '../../stores/gameStore';
import { useSettingsStore } from '../../stores/settingsStore';
import type { AnimationSpeed, BackupInfo, NotationFormat } from '../../types/chess';
import { playChessSound } from '../../utils/chessHelpers';

interface ToggleRowProps {
  id: string;
  label: string;
  description: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}

function ToggleRow({ id, label, description, checked, onChange }: ToggleRowProps) {
  return (
    <div className="flex items-center justify-between gap-4 py-3">
      <div>
        <label
          htmlFor={id}
          className="cursor-pointer text-sm font-medium text-[var(--text-primary)]"
        >
          {label}
        </label>
        <p className="mt-0.5 text-xs text-[var(--text-secondary)]">{description}</p>
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-colors ${
          checked
            ? 'border-[#6fa632] bg-[#6fa632]'
            : 'border-[var(--border-strong)] bg-[var(--bg-app)]'
        }`}
      >
        <span
          className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
            checked ? 'translate-x-5' : 'translate-x-1'
          }`}
        />
      </button>
    </div>
  );
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} КБ`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} МБ`;
}

export function SettingsSection() {
  const settings = useSettingsStore();
  const engineStatus = useGameStore((s) => s.engineStatus);
  const updateEngineSettings = useGameStore((s) => s.updateEngineSettings);
  const initializeApp = useGameStore((s) => s.initializeApp);
  const errorBanner = useGameStore((s) => s.errorBanner);
  const clearError = useGameStore((s) => s.clearError);

  const [customPathDraft, setCustomPathDraft] = useState<string | null>(null);
  const [threadsDraft, setThreadsDraft] = useState<number | null>(null);
  const [hashMbDraft, setHashMbDraft] = useState<number | null>(null);
  const customPath = customPathDraft ?? engineStatus?.custom_path ?? '';
  const threads = threadsDraft ?? engineStatus?.threads ?? 2;
  const hashMb = hashMbDraft ?? engineStatus?.hash_mb ?? 64;
  const setCustomPath = (v: string) => setCustomPathDraft(v);
  const setThreads = (v: number) => setThreadsDraft(v);
  const setHashMb = (v: number) => setHashMbDraft(v);
  const [engineSavedFeedback, setEngineSavedFeedback] = useState(false);

  // Резервные копии SQLite (Этап 4)
  const [backups, setBackups] = useState<BackupInfo[]>([]);
  const [backupBusy, setBackupBusy] = useState(false);
  const [backupMessage, setBackupMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null,
  );
  const restoreFileRef = useRef<HTMLInputElement | null>(null);

  const loadBackups = useCallback(async () => {
    try {
      const list = await apiClient.listBackups();
      setBackups(list);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const list = await apiClient.listBackups();
        if (!cancelled) setBackups(list);
      } catch {
        // ignore
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleSaveEngine = async (e: React.FormEvent) => {
    e.preventDefault();
    clearError();
    const ok = await updateEngineSettings({
      custom_path: customPath.trim() || null,
      threads,
      hash_mb: hashMb,
    });
    if (ok) {
      setEngineSavedFeedback(true);
      window.setTimeout(() => setEngineSavedFeedback(false), 2000);
    }
  };

  const handleAutoDetectEngine = async () => {
    clearError();
    setCustomPath('');
    const ok = await updateEngineSettings({
      custom_path: null,
      threads,
      hash_mb: hashMb,
    });
    if (ok) {
      setEngineSavedFeedback(true);
      window.setTimeout(() => setEngineSavedFeedback(false), 2000);
    }
  };

  const handleCreateBackup = async () => {
    setBackupBusy(true);
    setBackupMessage(null);
    try {
      const res = await apiClient.createBackup();
      setBackupMessage({ type: 'ok', text: res.message_ru });
      await loadBackups();
    } catch (err) {
      setBackupMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'Ошибка создания резервной копии.',
      });
    } finally {
      setBackupBusy(false);
    }
  };

  const handleRestoreByName = async (filename: string) => {
    setBackupBusy(true);
    setBackupMessage(null);
    try {
      const res = await apiClient.restoreBackup(filename);
      setBackupMessage({ type: 'ok', text: res.message_ru });
      await initializeApp();
      await loadBackups();
    } catch (err) {
      setBackupMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'Ошибка восстановления из резервной копии.',
      });
    } finally {
      setBackupBusy(false);
    }
  };

  const handleRestoreFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBackupBusy(true);
    setBackupMessage(null);
    try {
      const res = await apiClient.restoreBackupUpload(file);
      setBackupMessage({ type: 'ok', text: res.message_ru });
      await initializeApp();
      await loadBackups();
    } catch (err) {
      setBackupMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'Не удалось восстановить базу из файла.',
      });
    } finally {
      setBackupBusy(false);
    }
  };

  const notationOptions: Array<{ id: NotationFormat; label: string; sample: string }> = [
    { id: 'figurine', label: 'Фигурная', sample: '1. e4 e5 2. ♘f3 ♘c6 3. ♗b5' },
    { id: 'ru', label: 'Русская', sample: '1. e4 e5 2. Кf3 Кc6 3. Сb5' },
    { id: 'san', label: 'Английская SAN', sample: '1. e4 e5 2. Nf3 Nc6 3. Bb5' },
  ];

  const speedOptions: Array<{ id: AnimationSpeed; label: string }> = [
    { id: 'fast', label: 'Быстро (100 мс)' },
    { id: 'normal', label: 'Стандартно (180 мс)' },
    { id: 'smooth', label: 'Плавно (280 мс)' },
  ];

  return (
    <div className="mx-auto h-full w-full max-w-3xl overflow-y-auto px-5 py-6 lg:px-8 lg:py-8">
      <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)]">
            Настройки, движок и резервные копии
          </h1>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            Все параметры и база данных хранятся локально на вашей машине
          </p>
        </div>

        <button
          type="button"
          onClick={settings.resetDefaults}
          className="btn-chess-secondary flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium"
          data-testid="reset-settings-btn"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          По умолчанию
        </button>
      </div>

      <div className="mt-6 space-y-6 pb-8">
        {/* Блок 1: Доска и нотация */}
        <section className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-5">
          <h2 className="text-sm font-bold text-[var(--text-primary)]">
            Шахматная доска и нотация
          </h2>

          <div className="mt-3 divide-y divide-[var(--border-subtle)]">
            <div className="py-3">
              <div className="text-sm font-medium text-[var(--text-primary)]">
                Формат записи ходов
              </div>
              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                Используется в списке ходов партии и в линиях оценки Stockfish
              </p>
              <div className="mt-2.5 grid gap-2 sm:grid-cols-3">
                {notationOptions.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => settings.setNotationFormat(opt.id)}
                    className={`rounded-md border p-2.5 text-left transition ${
                      settings.notationFormat === opt.id
                        ? 'border-[#82bc3f] bg-[var(--bg-elevated)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-app)]/50 hover:bg-[var(--bg-elevated)]'
                    }`}
                    data-testid={`notation-${opt.id}`}
                  >
                    <div className="text-xs font-semibold text-[var(--text-primary)]">
                      {opt.label}
                    </div>
                    <div className="mt-1 font-mono text-[11px] text-[var(--text-secondary)]">
                      {opt.sample}
                    </div>
                  </button>
                ))}
              </div>
            </div>

            <ToggleRow
              id="setting-legal-moves"
              label="Подсветка доступных ходов"
              description="Показывать точки и кольца допустимых полей при выборе фигуры"
              checked={settings.showLegalMoves}
              onChange={settings.setShowLegalMoves}
            />

            <ToggleRow
              id="setting-last-move"
              label="Подсветка последнего хода"
              description="Выделять начальное и конечное поле последнего сделанного хода"
              checked={settings.showLastMove}
              onChange={settings.setShowLastMove}
            />

            <ToggleRow
              id="setting-coordinates"
              label="Координаты полей доски"
              description="Отображать вертикали (a–h) и горизонтали (1–8) на крайних клетках"
              checked={settings.showCoordinates}
              onChange={settings.setShowCoordinates}
            />

            <ToggleRow
              id="setting-confirm-resign"
              label="Подтверждение сдачи партии"
              description="Запрашивать повторное подтверждение перед нажатием кнопки «Сдаться»"
              checked={settings.confirmResign}
              onChange={settings.setConfirmResign}
            />
          </div>
        </section>

        {/* Блок 2: Звук и анимация */}
        <section className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-5">
          <h2 className="text-sm font-bold text-[var(--text-primary)]">Звук и анимация</h2>

          <div className="mt-3 divide-y divide-[var(--border-subtle)]">
            <div className="flex items-center justify-between gap-4 py-3">
              <div className="flex-1">
                <div className="text-sm font-medium text-[var(--text-primary)]">Звуки партии</div>
                <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                  Акустическое озвучивание ходов, взятий, рокировки, шаха и завершения игры
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => playChessSound('move', true)}
                  className="btn-chess-secondary flex items-center gap-1 rounded px-2.5 py-1 text-xs"
                >
                  <Volume2 className="h-3.5 w-3.5" />
                  Проверить
                </button>
                <button
                  id="setting-sound"
                  type="button"
                  role="switch"
                  aria-checked={settings.soundEnabled}
                  onClick={settings.toggleSound}
                  className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-colors ${
                    settings.soundEnabled
                      ? 'border-[#6fa632] bg-[#6fa632]'
                      : 'border-[var(--border-strong)] bg-[var(--bg-app)]'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                      settings.soundEnabled ? 'translate-x-5' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>
            </div>

            <ToggleRow
              id="setting-animations"
              label="Анимация перемещения фигур"
              description="Плавное скольжение фигур при ходах и навигации по истории партии"
              checked={settings.animationsEnabled}
              onChange={settings.setAnimationsEnabled}
            />

            {settings.animationsEnabled && (
              <div className="py-3">
                <div className="text-sm font-medium text-[var(--text-primary)]">
                  Скорость анимации
                </div>
                <div className="mt-2 grid grid-cols-3 gap-2">
                  {speedOptions.map((sp) => (
                    <button
                      key={sp.id}
                      type="button"
                      onClick={() => settings.setAnimationSpeed(sp.id)}
                      className={`rounded-md border px-3 py-2 text-xs font-medium transition ${
                        settings.animationSpeed === sp.id
                          ? 'border-[#82bc3f] bg-[var(--bg-elevated)] text-[var(--text-primary)]'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-app)]/50 text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)]'
                      }`}
                    >
                      {sp.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Блок 3: Подключение и ресурсы Stockfish */}
        <section className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Cpu className="h-4 w-4 text-[#89c446]" />
              <h2 className="text-sm font-bold text-[var(--text-primary)]">
                Шахматный движок Stockfish (UCI)
              </h2>
            </div>

            <span
              className={`rounded px-2 py-0.5 text-xs font-semibold ${
                engineStatus?.available
                  ? 'bg-[var(--accent-green-soft)] text-[#9ad356]'
                  : 'bg-[var(--danger-soft)] text-[#f2a09c]'
              }`}
            >
              {engineStatus?.available
                ? (engineStatus.engine_name ?? 'Подключён')
                : 'Не обнаружен'}
            </span>
          </div>

          {errorBanner && (
            <div className="mt-3 rounded border border-[var(--danger)]/60 bg-[var(--danger-soft)] px-3 py-2 text-xs text-white">
              {errorBanner}
            </div>
          )}

          {!engineStatus?.available && engineStatus?.install_hint_ru && (
            <div className="mt-3 rounded border border-[var(--border-subtle)] bg-[var(--bg-app)] p-3 text-xs text-[var(--text-secondary)]">
              {engineStatus.install_hint_ru}
            </div>
          )}

          <form onSubmit={handleSaveEngine} className="mt-4 space-y-4">
            <div>
              <label
                htmlFor="stockfish-path-input"
                className="block text-xs font-medium text-[var(--text-secondary)]"
              >
                Путь к исполняемому файлу Stockfish (оставьте пустым для автоматического поиска)
              </label>
              <div className="mt-1.5 flex gap-2">
                <input
                  id="stockfish-path-input"
                  type="text"
                  value={customPath}
                  onChange={(e) => setCustomPath(e.target.value)}
                  placeholder={engineStatus?.resolved_path ?? '/usr/games/stockfish'}
                  className="min-w-0 flex-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-app)] px-3 py-2 font-mono text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[#82bc3f] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => void handleAutoDetectEngine()}
                  className="btn-chess-secondary shrink-0 rounded-md px-3 py-2 text-xs font-medium"
                >
                  Автопоиск
                </button>
              </div>
              {engineStatus?.resolved_path && (
                <p className="mt-1 font-mono text-[11px] text-[var(--text-muted)]">
                  Активный файл: {engineStatus.resolved_path}
                </p>
              )}
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="stockfish-threads"
                  className="block text-xs font-medium text-[var(--text-secondary)]"
                >
                  Потоки процессора (Threads): {threads}
                </label>
                <input
                  id="stockfish-threads"
                  type="range"
                  min={1}
                  max={6}
                  value={threads}
                  onChange={(e) => setThreads(Number(e.target.value))}
                  className="mt-2 w-full accent-[#6fa632]"
                />
              </div>

              <div>
                <label
                  htmlFor="stockfish-hash"
                  className="block text-xs font-medium text-[var(--text-secondary)]"
                >
                  Память хеш-таблицы (Hash МБ)
                </label>
                <select
                  id="stockfish-hash"
                  value={hashMb}
                  onChange={(e) => setHashMb(Number(e.target.value))}
                  className="mt-1.5 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-app)] px-3 py-2 text-xs text-[var(--text-primary)] focus:border-[#82bc3f] focus:outline-none"
                >
                  <option value={32}>32 МБ (экономный)</option>
                  <option value={64}>64 МБ (рекомендуется)</option>
                  <option value={128}>128 МБ</option>
                  <option value={256}>256 МБ</option>
                </select>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-1">
              {engineSavedFeedback && (
                <span className="flex items-center gap-1 text-xs font-medium text-[#95cf51]">
                  <Check className="h-3.5 w-3.5" />
                  Параметры движка сохранены
                </span>
              )}
              <button
                type="submit"
                className="btn-chess-primary rounded-md px-4 py-2 text-xs"
                data-testid="save-engine-btn"
              >
                Применить настройки движка
              </button>
            </div>
          </form>
        </section>

        {/* Блок 4: Резервное копирование и восстановление SQLite (Этап 4) */}
        <section
          className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-5"
          data-testid="backups-settings-section"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <DatabaseBackup className="h-4 w-4 text-[#89c446]" />
              <div>
                <h2 className="text-sm font-bold text-[var(--text-primary)]">
                  Резервное копирование базы данных SQLite
                </h2>
                <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                  Горячий снимок через sqlite3.backup() + экспорт всех партий all_games.pgn и SHA-256 манифест
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <input
                ref={restoreFileRef}
                type="file"
                accept=".tar.gz,application/gzip"
                onChange={(e) => void handleRestoreFileSelected(e)}
                className="hidden"
              />
              <button
                type="button"
                disabled={backupBusy}
                onClick={() => restoreFileRef.current?.click()}
                className="btn-chess-secondary flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium"
                data-testid="restore-upload-btn"
              >
                <Upload className="h-3.5 w-3.5" />
                Из файла .tar.gz
              </button>

              <button
                type="button"
                disabled={backupBusy}
                onClick={() => void handleCreateBackup()}
                className="btn-chess-primary flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-semibold"
                data-testid="create-backup-btn"
              >
                <DatabaseBackup className="h-3.5 w-3.5" />
                {backupBusy ? 'Выполняется…' : 'Создать бэкап'}
              </button>
            </div>
          </div>

          {backupMessage && (
            <div
              className={`mt-3 rounded border px-3 py-2 text-xs ${
                backupMessage.type === 'ok'
                  ? 'border-[#5d892c] bg-[var(--accent-green-soft)] text-[#d8f3b8]'
                  : 'border-[var(--danger)]/60 bg-[var(--danger-soft)] text-white'
              }`}
              data-testid="backup-status-msg"
            >
              {backupMessage.text}
            </div>
          )}

          <div className="mt-4">
            {backups.length === 0 ? (
              <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-app)]/50 p-3 text-xs text-[var(--text-muted)]">
                Резервные копии ещё не создавались. Нажмите «Создать бэкап», чтобы сохранить архив в каталог backups/.
              </div>
            ) : (
              <div className="divide-y divide-[var(--border-subtle)] rounded border border-[var(--border-subtle)] bg-[var(--bg-app)]/50 text-xs">
                {backups.map((b) => (
                  <div
                    key={b.filename}
                    className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-mono font-semibold text-[var(--text-primary)]">
                        {b.filename}
                      </div>
                      <div className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                        Размер: {formatBytes(b.size_bytes)}
                        {b.games_count !== null ? ` · Партий: ${b.games_count}` : ''}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      <a
                        href={`/api/v1/system/backups/${encodeURIComponent(b.filename)}`}
                        download={b.filename}
                        className="btn-chess-secondary flex items-center gap-1 rounded px-2.5 py-1 text-[11px]"
                      >
                        <Download className="h-3 w-3" />
                        Скачать
                      </a>
                      <button
                        type="button"
                        disabled={backupBusy}
                        onClick={() => void handleRestoreByName(b.filename)}
                        className="btn-chess-secondary rounded px-2.5 py-1 text-[11px] text-[#f3cf7a] hover:text-white"
                      >
                        Восстановить
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
