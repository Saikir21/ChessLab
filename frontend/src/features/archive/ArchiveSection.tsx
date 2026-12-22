import {
  Check,
  CloudDownload,
  Download,
  ExternalLink,
  FileUp,
  Play,
  Search,
  Star,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { apiClient } from '../../api/client';
import { useGameStore } from '../../stores/gameStore';
import type { ArchiveGameDetail, ArchiveGameSummary } from '../../types/chess';

const SOURCE_LABELS_RU: Record<string, string> = {
  bot_match: 'Матч с ботом',
  chesscom_import: 'Chess.com',
  pgn_import: 'Импорт PGN',
  custom_position: 'Свободная доска',
  opening_sparring: 'Дебютный спарринг',
};

function formatDateRu(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString('ru-RU', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return iso;
  }
}

export function ArchiveSection({ onOpenOnBoard }: { onOpenOnBoard: () => void }) {
  const openArchiveGame = useGameStore((s) => s.openArchiveGame);

  const [games, setGames] = useState<ArchiveGameSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Фильтры
  const [search, setSearch] = useState('');
  const [source, setSource] = useState('all');
  const [color, setColor] = useState('all');
  const [outcome, setOutcome] = useState('all');
  const [favoritesOnly, setFavoritesOnly] = useState(false);

  // Выбранная партия
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [detail, setDetail] = useState<ArchiveGameDetail | null>(null);
  const [notesDraft, setNotesDraft] = useState('');
  const [tagInput, setTagInput] = useState('');
  const [savingMeta, setSavingMeta] = useState(false);

  // Панель импорта PGN и Chess.com
  const [importDrawer, setImportDrawer] = useState<'none' | 'pgn' | 'chesscom'>('none');
  const [pgnText, setPgnText] = useState('');
  const [pgnPlayerName, setPgnPlayerName] = useState('Sainkir');
  const [chessComUsername, setChessComUsername] = useState('Sainkir');
  const [chessComMonths, setChessComMonths] = useState(6);
  const [isImporting, setIsImporting] = useState(false);
  const pgnFileRef = useRef<HTMLInputElement | null>(null);

  const reloadList = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiClient.listArchiveGames({
        search: search.trim() || undefined,
        source,
        color,
        outcome,
        favorites_only: favoritesOnly,
        limit: 150,
      });
      setGames(res.items);
      setTotal(res.total);
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Ошибка загрузки архива партий.',
      });
    } finally {
      setLoading(false);
    }
  }, [search, source, color, outcome, favoritesOnly]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await apiClient.listArchiveGames({
          search: search.trim() || undefined,
          source,
          color,
          outcome,
          favorites_only: favoritesOnly,
          limit: 150,
        });
        if (!cancelled) {
          setGames(res.items);
          setTotal(res.total);
          setLoading(false);
        }
      } catch (err) {
        if (!cancelled) {
          setBanner({
            type: 'err',
            text: err instanceof Error ? err.message : 'Ошибка загрузки архива партий.',
          });
          setLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [search, source, color, outcome, favoritesOnly]);

  useEffect(() => {
    if (selectedId === null) {
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const d = await apiClient.getArchiveGame(selectedId);
        if (!cancelled) {
          setDetail(d);
          setNotesDraft(d.user_notes);
        }
      } catch {
        if (!cancelled) setDetail(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [selectedId]);

  const handleToggleFavorite = async (item: ArchiveGameSummary) => {
    try {
      const updated = await apiClient.updateArchiveGame(item.id, {
        is_favorite: !item.is_favorite,
      });
      setGames((prev) => prev.map((g) => (g.id === item.id ? updated : g)));
      if (detail?.id === item.id) setDetail(updated);
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Не удалось обновить избранное.',
      });
    }
  };

  const handleSaveNotes = async () => {
    if (!detail) return;
    setSavingMeta(true);
    try {
      const updated = await apiClient.updateArchiveGame(detail.id, {
        user_notes: notesDraft,
      });
      setDetail(updated);
      setGames((prev) => prev.map((g) => (g.id === updated.id ? updated : g)));
      setBanner({ type: 'ok', text: 'Заметка к партии сохранена.' });
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Ошибка сохранения заметки.',
      });
    } finally {
      setSavingMeta(false);
    }
  };

  const handleAddTag = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || !tagInput.trim()) return;
    const nextTags = Array.from(new Set([...detail.tags, tagInput.trim()]));
    setTagInput('');
    try {
      const updated = await apiClient.updateArchiveGame(detail.id, { tags: nextTags });
      setDetail(updated);
      setGames((prev) => prev.map((g) => (g.id === updated.id ? updated : g)));
    } catch {
      // ignore
    }
  };

  const handleRemoveTag = async (tagToRemove: string) => {
    if (!detail) return;
    const nextTags = detail.tags.filter((t) => t !== tagToRemove);
    try {
      const updated = await apiClient.updateArchiveGame(detail.id, { tags: nextTags });
      setDetail(updated);
      setGames((prev) => prev.map((g) => (g.id === updated.id ? updated : g)));
    } catch {
      // ignore
    }
  };

  const handleDeleteGame = async (id: number) => {
    try {
      await apiClient.deleteArchiveGame(id);
      if (selectedId === id) {
        setSelectedId(null);
        setDetail(null);
      }
      await reloadList();
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Не удалось удалить партию.',
      });
    }
  };

  const handleOpenGameOnBoard = async (id: number) => {
    const ok = await openArchiveGame(id);
    if (ok) onOpenOnBoard();
  };

  const handleExportPgn = async (ids?: number[]) => {
    try {
      const text = await apiClient.exportArchivePgnText(ids);
      const blob = new Blob([text], { type: 'application/x-chess-pgn;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = ids?.length === 1 ? `chesslab-game-${ids[0]}.pgn` : 'chesslab-archive.pgn';
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Не удалось экспортировать PGN.',
      });
    }
  };

  const handlePgnFilePicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const content = await file.text();
    setPgnText(content);
    e.target.value = '';
  };

  const handleSubmitPgnImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pgnText.trim()) return;
    setIsImporting(true);
    setBanner(null);
    try {
      const res = await apiClient.importPgn({
        pgn_text: pgnText,
        default_player_name: pgnPlayerName.trim() || null,
      });
      setBanner({ type: 'ok', text: res.message_ru });
      setPgnText('');
      setImportDrawer('none');
      await reloadList();
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Ошибка импорта PGN.',
      });
    } finally {
      setIsImporting(false);
    }
  };

  const handleSubmitChessComImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chessComUsername.trim()) return;
    setIsImporting(true);
    setBanner(null);
    try {
      const res = await apiClient.importChessCom({
        username: chessComUsername.trim(),
        max_archives: chessComMonths,
      });
      setBanner({ type: 'ok', text: res.message_ru });
      setImportDrawer('none');
      await reloadList();
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Ошибка загрузки из Chess.com.',
      });
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <div
      className="mx-auto flex h-full w-full max-w-6xl flex-col overflow-hidden px-4 py-5 lg:px-7 lg:py-6"
      data-testid="archive-section"
    >
      {/* Шапка и действия импорта/экспорта */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] pb-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)]">
            Архив партий ({total})
          </h1>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            Автосохранение партий в SQLite, импорт истории Chess.com и локальных файлов PGN без дубликатов
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() =>
              setImportDrawer((prev) => (prev === 'chesscom' ? 'none' : 'chesscom'))
            }
            className="btn-chess-primary flex items-center gap-1.5 rounded-md px-3 py-2 text-xs font-semibold"
            data-testid="open-chesscom-import-btn"
          >
            <CloudDownload className="h-3.5 w-3.5" />
            Импорт с Chess.com
          </button>

          <button
            type="button"
            onClick={() => setImportDrawer((prev) => (prev === 'pgn' ? 'none' : 'pgn'))}
            className="btn-chess-secondary flex items-center gap-1.5 rounded-md px-3 py-2 text-xs font-medium"
            data-testid="open-pgn-import-btn"
          >
            <FileUp className="h-3.5 w-3.5" />
            Импорт PGN
          </button>

          <button
            type="button"
            disabled={total === 0}
            onClick={() => void handleExportPgn()}
            className="btn-chess-secondary flex items-center gap-1.5 rounded-md px-3 py-2 text-xs font-medium disabled:opacity-40"
            data-testid="export-all-pgn-btn"
          >
            <Download className="h-3.5 w-3.5" />
            Экспорт .pgn
          </button>
        </div>
      </header>

      {banner && (
        <div
          className={`mt-3 flex items-center justify-between rounded-md border px-3 py-2 text-xs ${
            banner.type === 'ok'
              ? 'border-[#5d892c] bg-[var(--accent-green-soft)] text-[#d8f3b8]'
              : 'border-[var(--danger)]/60 bg-[var(--danger-soft)] text-white'
          }`}
          data-testid="archive-banner"
        >
          <span>{banner.text}</span>
          <button type="button" onClick={() => setBanner(null)} className="p-0.5">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Выдвижная панель импорта с Chess.com */}
      {importDrawer === 'chesscom' && (
        <form
          onSubmit={handleSubmitChessComImport}
          className="mt-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-4"
          data-testid="chesscom-import-form"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-[var(--text-primary)]">
              Импорт из официального публичного архива Chess.com
            </h2>
            <button
              type="button"
              onClick={() => setImportDrawer('none')}
              className="text-xs text-[var(--text-secondary)] hover:text-white"
            >
              Закрыть
            </button>
          </div>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            Загружает партии через бесплатный Published-Data API без паролей и ключей. Повторно загруженные партии автоматически пропускаются.
          </p>
          <div className="mt-3 flex flex-wrap items-end gap-3">
            <div className="min-w-[200px] flex-1">
              <label className="block text-[11px] font-medium text-[var(--text-secondary)]">
                Имя профиля Chess.com
              </label>
              <input
                type="text"
                value={chessComUsername}
                onChange={(e) => setChessComUsername(e.target.value)}
                placeholder="Sainkir"
                className="mt-1 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-app)] px-3 py-1.5 text-xs text-[var(--text-primary)] focus:border-[#82bc3f] focus:outline-none"
                data-testid="chesscom-username-input"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-[var(--text-secondary)]">
                Месячных архивов
              </label>
              <select
                value={chessComMonths}
                onChange={(e) => setChessComMonths(Number(e.target.value))}
                className="mt-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-app)] px-3 py-1.5 text-xs text-[var(--text-primary)] focus:border-[#82bc3f] focus:outline-none"
              >
                <option value={3}>Последние 3 мес.</option>
                <option value={6}>Последние 6 мес.</option>
                <option value={12}>Последние 12 мес.</option>
                <option value={36}>Все (до 36 мес.)</option>
              </select>
            </div>

            <button
              type="submit"
              disabled={isImporting}
              className="btn-chess-primary rounded-md px-4 py-1.5 text-xs font-semibold"
              data-testid="chesscom-import-submit"
            >
              {isImporting ? 'Загрузка…' : 'Загрузить партии'}
            </button>
          </div>
        </form>
      )}

      {/* Выдвижная панель импорта PGN */}
      {importDrawer === 'pgn' && (
        <form
          onSubmit={handleSubmitPgnImport}
          className="mt-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-4"
          data-testid="pgn-import-form"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-[var(--text-primary)]">
              Импорт партий из файла или текста PGN
            </h2>
            <div className="flex items-center gap-2">
              <input
                ref={pgnFileRef}
                type="file"
                accept=".pgn,text/plain"
                onChange={(e) => void handlePgnFilePicked(e)}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => pgnFileRef.current?.click()}
                className="btn-chess-secondary rounded px-2.5 py-1 text-xs"
              >
                Выбрать файл .pgn
              </button>
              <button
                type="button"
                onClick={() => setImportDrawer('none')}
                className="text-xs text-[var(--text-secondary)] hover:text-white"
              >
                Закрыть
              </button>
            </div>
          </div>

          <textarea
            rows={5}
            value={pgnText}
            onChange={(e) => setPgnText(e.target.value)}
            placeholder="Вставьте одну или несколько партий в формате PGN…"
            className="mt-2.5 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-app)] p-2.5 font-mono text-xs text-[var(--text-primary)] focus:border-[#82bc3f] focus:outline-none"
            data-testid="pgn-import-textarea"
          />

          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
              <span>Ваш ник в PGN (для определения цвета):</span>
              <input
                type="text"
                value={pgnPlayerName}
                onChange={(e) => setPgnPlayerName(e.target.value)}
                className="w-36 rounded border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2 py-1 text-xs text-[var(--text-primary)]"
              />
            </div>

            <button
              type="submit"
              disabled={isImporting || !pgnText.trim()}
              className="btn-chess-primary rounded-md px-4 py-1.5 text-xs font-semibold"
              data-testid="pgn-import-submit"
            >
              {isImporting ? 'Импорт…' : 'Сохранить в архив'}
            </button>
          </div>
        </form>
      )}

      {/* Строка фильтров и поиска */}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[var(--text-muted)]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Поиск по сопернику, дебюту ECO, тегам или заметкам…"
            className="w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-panel)] py-1.5 pl-8 pr-3 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[#82bc3f] focus:outline-none"
            data-testid="archive-search-input"
          />
        </div>

        <select
          value={source}
          onChange={(e) => setSource(e.target.value)}
          aria-label="Фильтр по источнику"
          className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
        >
          <option value="all">Все источники</option>
          <option value="bot_match">Матчи с ботами</option>
          <option value="chesscom_import">Chess.com</option>
          <option value="pgn_import">Импорт PGN</option>
          <option value="custom_position">Свободная доска</option>
        </select>

        <select
          value={color}
          onChange={(e) => setColor(e.target.value)}
          aria-label="Фильтр по цвету"
          className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
        >
          <option value="all">Любой цвет</option>
          <option value="white">За белых</option>
          <option value="black">За чёрных</option>
        </select>

        <select
          value={outcome}
          onChange={(e) => setOutcome(e.target.value)}
          aria-label="Фильтр по исходу"
          className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
        >
          <option value="all">Любой исход</option>
          <option value="win">Победы</option>
          <option value="draw">Ничьи</option>
          <option value="loss">Поражения</option>
        </select>

        <button
          type="button"
          onClick={() => setFavoritesOnly((v) => !v)}
          className={`flex items-center gap-1 rounded-md border px-2.5 py-1.5 text-xs font-medium transition ${
            favoritesOnly
              ? 'border-[#e6b422] bg-[#362e18] text-[#ffd966]'
              : 'border-[var(--border-subtle)] bg-[var(--bg-panel)] text-[var(--text-secondary)] hover:text-white'
          }`}
          data-testid="archive-filter-favorites"
        >
          <Star className="h-3.5 w-3.5" />
          Избранные
        </button>
      </div>

      {/* Основная сетка: список партий + карточка деталей */}
      <div className="mt-3 grid min-h-0 flex-1 gap-4 lg:grid-cols-[1fr_360px]">
        <div className="overflow-y-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)]">
          {loading ? (
            <div className="flex h-44 items-center justify-center text-xs text-[var(--text-secondary)]">
              Загрузка архива…
            </div>
          ) : games.length === 0 ? (
            <div className="flex h-48 flex-col items-center justify-center px-6 text-center text-xs text-[var(--text-muted)]">
              В архиве пока нет партий по выбранным фильтрам. Сыграйте партию с ботом или загрузите историю из Chess.com / PGN.
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-subtle)]">
              {games.map((g) => {
                const isSelected = selectedId === g.id;
                const isWin =
                  (g.player_color === 'white' && g.result === '1-0') ||
                  (g.player_color === 'black' && g.result === '0-1');
                const isLoss =
                  (g.player_color === 'white' && g.result === '0-1') ||
                  (g.player_color === 'black' && g.result === '1-0');

                return (
                  <div
                    key={g.id}
                    onClick={() => setSelectedId(g.id)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') setSelectedId(g.id);
                    }}
                    className={`flex cursor-pointer items-center justify-between gap-3 px-3.5 py-2.5 text-xs transition ${
                      isSelected
                        ? 'bg-[var(--bg-elevated)]'
                        : 'hover:bg-[var(--bg-elevated)]/60'
                    }`}
                    data-testid={`archive-row-${g.id}`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`inline-block h-2.5 w-2.5 shrink-0 rounded-sm border ${
                            g.player_color === 'white'
                              ? 'border-[#cfcfcf] bg-[#f1f3f5]'
                              : g.player_color === 'black'
                                ? 'border-[#555] bg-[#16171a]'
                                : 'border-[#82bc3f] bg-[#6da632]'
                          }`}
                          title={
                            g.player_color === 'white'
                              ? 'За белых'
                              : g.player_color === 'black'
                                ? 'За чёрных'
                                : 'Оба цвета'
                          }
                        />
                        <span className="truncate font-semibold text-[var(--text-primary)]">
                          {g.opponent_name}
                        </span>
                        {g.opponent_elo && (
                          <span className="font-mono text-[11px] text-[var(--text-muted)]">
                            ({g.opponent_elo})
                          </span>
                        )}
                        <span className="rounded bg-[var(--bg-app)] px-1.5 py-0.5 text-[10px] text-[var(--text-secondary)]">
                          {SOURCE_LABELS_RU[g.source] ?? g.source}
                        </span>
                        {g.is_rated && (
                          <span className="rounded bg-[#3b3119] px-1.5 py-0.5 text-[10px] text-[#f3cf7a]">
                            Рейтинг
                          </span>
                        )}
                      </div>

                      <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-secondary)]">
                        <span>{formatDateRu(g.started_at)}</span>
                        <span>·</span>
                        <span>{Math.ceil(g.ply_count / 2)} х.</span>
                        {g.opening_name_ru && (
                          <>
                            <span>·</span>
                            <span className="truncate text-[var(--text-muted)]">
                              {g.eco_code ? `${g.eco_code} ` : ''}
                              {g.opening_name_ru}
                            </span>
                          </>
                        )}
                        {g.tags.map((tag) => (
                          <span
                            key={tag}
                            className="rounded bg-[var(--accent-green-soft)] px-1.5 py-0.2 text-[10px] text-[#a5de62]"
                          >
                            #{tag}
                          </span>
                        ))}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      <span
                        className={`rounded px-2 py-0.5 font-mono text-xs font-bold tabular-nums ${
                          g.status !== 'completed'
                            ? 'bg-[var(--bg-app)] text-[var(--text-secondary)]'
                            : isWin
                              ? 'bg-[var(--accent-green-soft)] text-[#9bd45a]'
                              : isLoss
                                ? 'bg-[var(--danger-soft)] text-[#f2a09c]'
                                : 'bg-[var(--bg-app)] text-[var(--text-primary)]'
                        }`}
                      >
                        {g.status === 'completed' ? (g.result ?? '*') : 'В игре'}
                      </span>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleToggleFavorite(g);
                        }}
                        className={`rounded p-1 ${
                          g.is_favorite
                            ? 'text-[#f3c642]'
                            : 'text-[var(--text-muted)] hover:text-white'
                        }`}
                        aria-label="В избранное"
                      >
                        <Star className={`h-4 w-4 ${g.is_favorite ? 'fill-current' : ''}`} />
                      </button>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleOpenGameOnBoard(g.id);
                        }}
                        className="btn-chess-secondary flex items-center gap-1 rounded px-2 py-1 text-[11px]"
                        title="Открыть партию на доске"
                      >
                        <Play className="h-3 w-3" />
                        На доску
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Правая панель деталей выбранной партии */}
        <aside className="flex flex-col justify-between overflow-y-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-4">
          {selectedId !== null && detail ? (
            <div className="space-y-3.5 text-xs">
              <div className="flex items-start justify-between gap-2 border-b border-[var(--border-subtle)] pb-2.5">
                <div>
                  <div className="text-sm font-bold text-[var(--text-primary)]">
                    {detail.opponent_name}
                  </div>
                  <div className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                    {formatDateRu(detail.started_at)} · {detail.result ?? '*'}
                    {detail.time_control ? ` · Контроль ${detail.time_control}` : ''}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleOpenGameOnBoard(detail.id)}
                  className="btn-chess-primary flex items-center gap-1 rounded px-2.5 py-1.5 text-xs font-semibold"
                  data-testid="detail-open-board-btn"
                >
                  <Play className="h-3.5 w-3.5 fill-current" />
                  Открыть
                </button>
              </div>

              {detail.external_game_url && detail.external_game_url.startsWith('http') && (
                <a
                  href={detail.external_game_url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] text-[#89c446] hover:underline"
                >
                  <ExternalLink className="h-3 w-3" />
                  Источник партии
                </a>
              )}

              {/* Теги */}
              <div>
                <div className="mb-1 flex items-center gap-1 font-semibold text-[var(--text-secondary)]">
                  <Tag className="h-3.5 w-3.5" />
                  Теги
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {detail.tags.map((t) => (
                    <span
                      key={t}
                      className="inline-flex items-center gap-1 rounded bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] text-[var(--text-primary)]"
                    >
                      #{t}
                      <button
                        type="button"
                        onClick={() => void handleRemoveTag(t)}
                        className="text-[var(--text-muted)] hover:text-white"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
                <form onSubmit={handleAddTag} className="mt-1.5 flex gap-1.5">
                  <input
                    type="text"
                    value={tagInput}
                    onChange={(e) => setTagInput(e.target.value)}
                    placeholder="Добавить тег…"
                    className="min-w-0 flex-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2 py-1 text-xs text-[var(--text-primary)]"
                  />
                  <button
                    type="submit"
                    className="btn-chess-secondary rounded px-2.5 py-1 text-xs"
                  >
                    +
                  </button>
                </form>
              </div>

              {/* Заметки игрока */}
              <div>
                <div className="mb-1 font-semibold text-[var(--text-secondary)]">
                  Личные заметки по партии
                </div>
                <textarea
                  rows={3}
                  value={notesDraft}
                  onChange={(e) => setNotesDraft(e.target.value)}
                  placeholder="Запишите главную мысль или ключевой момент партии…"
                  className="w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-app)] p-2 text-xs text-[var(--text-primary)] focus:border-[#82bc3f] focus:outline-none"
                />
                <button
                  type="button"
                  disabled={savingMeta}
                  onClick={() => void handleSaveNotes()}
                  className="btn-chess-secondary mt-1.5 flex items-center gap-1 rounded px-2.5 py-1 text-xs"
                >
                  <Check className="h-3.5 w-3.5 text-[#89c446]" />
                  Сохранить заметку
                </button>
              </div>

              {/* PGN текст */}
              <div>
                <div className="mb-1 flex items-center justify-between font-semibold text-[var(--text-secondary)]">
                  <span>Запись PGN</span>
                  <button
                    type="button"
                    onClick={() => void handleExportPgn([detail.id])}
                    className="text-[11px] text-[#89c446] hover:underline"
                  >
                    Скачать .pgn
                  </button>
                </div>
                <pre className="max-h-36 overflow-y-auto whitespace-pre-wrap rounded border border-[var(--border-subtle)] bg-[var(--bg-app)] p-2 font-mono text-[10px] text-[var(--text-secondary)]">
                  {detail.pgn_text}
                </pre>
              </div>

              <div className="border-t border-[var(--border-subtle)] pt-2.5">
                <button
                  type="button"
                  onClick={() => void handleDeleteGame(detail.id)}
                  className="flex items-center gap-1.5 text-xs text-[#eb9b97] hover:text-white"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Удалить партию из архива
                </button>
              </div>
            </div>
          ) : (
            <div className="flex h-full items-center justify-center text-center text-xs text-[var(--text-muted)]">
              Выберите партию слева, чтобы просмотреть PGN, добавить теги, заметку или открыть её на доске.
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
