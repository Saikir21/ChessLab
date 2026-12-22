import { Download, FolderDown, Play, Trash2, Upload } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiClient } from '../../api/client';
import { ChessgroundBoard } from '../../components/board/ChessgroundBoard';
import { useGameStore } from '../../stores/gameStore';
import { useSettingsStore } from '../../stores/settingsStore';
import type { ArchiveDetail, ArchiveItem } from '../../types/chess';
import { formatMoveNotation } from '../../utils/chessHelpers';

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

function fmtDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' });
}

export function ArchiveSection({ onOpenPlay }: { onOpenPlay: () => void }) {
  const [items, setItems] = useState<ArchiveItem[]>([]);
  const [detail, setDetail] = useState<ArchiveDetail | null>(null);
  const [ply, setPly] = useState(0);
  const [msg, setMsg] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const notation = useSettingsStore((s) => s.notationFormat);
  const openGame = useGameStore((s) => s.openGame);

  const reload = useCallback(async () => {
    try {
      setItems(await apiClient.listArchive());
    } catch (e) {
      setMsg(e instanceof Error ? e.message : 'Не удалось загрузить архив.');
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const select = async (id: string) => {
    try {
      const d = await apiClient.getArchiveGame(id);
      setDetail(d);
      setPly(d.moves.length);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : 'Ошибка.');
    }
  };

  useEffect(() => {
    if (!detail) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') setPly((p) => Math.max(0, p - 1));
      if (e.key === 'ArrowRight') setPly((p) => Math.min(detail.moves.length, p + 1));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [detail]);

  const fen = useMemo(() => {
    if (!detail) return START_FEN;
    return ply === 0 ? detail.initial_fen : detail.moves[ply - 1].fen_after;
  }, [detail, ply]);
  const last = detail && ply > 0 ? detail.moves[ply - 1] : null;

  const download = (url: string) => {
    window.location.href = url;
  };

  const onImport = async (file: File | undefined) => {
    if (!file) return;
    try {
      const r = await apiClient.importPgn(await file.text());
      setMsg(`Импортировано партий: ${r.imported}${r.skipped ? `, пропущено: ${r.skipped}` : ''}.`);
      await reload();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : 'Ошибка импорта.');
    }
    if (fileRef.current) fileRef.current.value = '';
  };

  const backup = async () => {
    try {
      const r = await apiClient.createBackup();
      setMsg(`Резервная копия создана: ${r.path} (${Math.round(r.size_bytes / 1024)} КБ).`);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : 'Не удалось создать копию.');
    }
  };

  const resume = async (id: string) => {
    try {
      openGame(await apiClient.resumeArchiveGame(id));
      onOpenPlay();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : 'Не удалось продолжить партию.');
    }
  };

  const remove = async (id: string) => {
    if (!window.confirm('Удалить партию из архива безвозвратно?')) return;
    try {
      await apiClient.deleteArchiveGame(id);
      if (detail?.game_id === id) setDetail(null);
      await reload();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : 'Ошибка удаления.');
    }
  };

  const btn = 'btn-chess-secondary flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium';

  return (
    <div className="flex h-full flex-col gap-3 overflow-hidden p-4" data-testid="archive-section">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-base font-semibold">Архив партий</h1>
        <input ref={fileRef} type="file" accept=".pgn,text/plain" className="hidden"
          onChange={(e) => void onImport(e.target.files?.[0])} data-testid="pgn-file-input" />
        <button type="button" className={btn} onClick={() => fileRef.current?.click()}>
          <Upload className="h-3.5 w-3.5" /> Импорт PGN
        </button>
        <button type="button" className={btn} onClick={() => download('/api/v1/archive/export')}>
          <Download className="h-3.5 w-3.5" /> Экспорт всех
        </button>
        <button type="button" className={btn} onClick={() => void backup()} data-testid="backup-btn">
          <FolderDown className="h-3.5 w-3.5" /> Резервная копия
        </button>
        <button type="button" className={btn} onClick={() => download('/api/v1/backup/download')}>
          <Download className="h-3.5 w-3.5" /> Скачать копию БД
        </button>
      </div>
      {msg && (
        <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-3 py-1.5 text-xs text-[var(--text-secondary)]" data-testid="archive-msg">
          {msg}
        </div>
      )}
      <div className="flex min-h-0 flex-1 gap-4 max-lg:flex-col">
        <div className="min-h-0 w-full overflow-y-auto rounded border border-[var(--border-subtle)] bg-[var(--bg-panel)] lg:w-[380px] lg:shrink-0" data-testid="archive-list">
          {items.length === 0 ? (
            <div className="p-4 text-sm text-[var(--text-secondary)]">Архив пуст. Сыграйте партию или импортируйте PGN.</div>
          ) : (
            items.map((it) => (
              <button key={it.game_id} type="button" onClick={() => void select(it.game_id)}
                className={`block w-full border-b border-[var(--border-subtle)] px-3 py-2 text-left text-xs hover:bg-white/5 ${detail?.game_id === it.game_id ? 'bg-white/10' : ''}`}
                data-testid="archive-item">
                <div className="flex justify-between gap-2 font-medium">
                  <span className="truncate">{it.white} — {it.black}</span>
                  <span>{it.status === 'active' ? 'в процессе' : it.result_pgn}</span>
                </div>
                <div className="mt-0.5 text-[var(--text-secondary)]">
                  {fmtDate(it.updated_at)} · {Math.ceil(it.ply_count / 2)} ход.
                  {it.source === 'imported' ? ' · импорт' : ''}
                </div>
              </button>
            ))
          )}
        </div>

        <div className="flex min-h-0 flex-1 gap-4 overflow-hidden max-xl:flex-col max-xl:overflow-y-auto">
          {detail ? (
            <>
              <div className="w-full max-w-[min(560px,calc(100vh-190px))] shrink-0">
                <ChessgroundBoard fen={fen} orientation={detail.player_color === 'black' && detail.mode !== 'imported' ? 'black' : 'white'}
                  turnColor={fen.split(' ')[1] === 'b' ? 'black' : 'white'} legalDests={{}}
                  lastMove={last ? [last.from_square, last.to_square] : null} isCheck={Boolean(last?.is_check)}
                  interactive={false} showLegalMoves={false} showLastMove showCoordinates
                  animationsEnabled animationDurationMs={150} clearShapesToken={0} onMoveAttempt={() => undefined} />
                <div className="mt-2 flex justify-center gap-1.5">
                  {[['«', () => setPly(0)], ['‹', () => setPly((p) => Math.max(0, p - 1))],
                    ['›', () => setPly((p) => Math.min(detail.moves.length, p + 1))],
                    ['»', () => setPly(detail.moves.length)]].map(([l, fn]) => (
                    <button key={l as string} type="button" className={`${btn} w-10 justify-center`} onClick={fn as () => void}>{l as string}</button>
                  ))}
                </div>
              </div>
              <div className="flex min-h-0 min-w-[220px] flex-1 flex-col rounded border border-[var(--border-subtle)] bg-[var(--bg-panel)]">
                <div className="border-b border-[var(--border-subtle)] p-3 text-xs">
                  <div className="font-medium">{detail.white} — {detail.black}</div>
                  <div className="text-[var(--text-secondary)]">{detail.status === 'active' ? 'Партия не завершена' : `${detail.result_pgn} · ${detail.reason_ru ?? ''}`}</div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {detail.source === 'played' && detail.status === 'active' && (
                      <button type="button" className="btn-chess-primary flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium" onClick={() => void resume(detail.game_id)} data-testid="resume-btn">
                        <Play className="h-3.5 w-3.5" /> Продолжить
                      </button>
                    )}
                    <button type="button" className={btn} onClick={() => download(`/api/v1/archive/${detail.game_id}/pgn`)}>
                      <Download className="h-3.5 w-3.5" /> PGN
                    </button>
                    <button type="button" className={btn} onClick={() => void remove(detail.game_id)}>
                      <Trash2 className="h-3.5 w-3.5" /> Удалить
                    </button>
                  </div>
                </div>
                <div className="flex-1 overflow-y-auto p-2 text-xs" data-testid="archive-moves">
                  <div className="grid grid-cols-[2rem_1fr_1fr] gap-y-0.5">
                    {Array.from({ length: Math.ceil(detail.moves.length / 2) }, (_, i) => (
                      <div key={i} className="contents">
                        <span className="px-1 text-[var(--text-secondary)]">{i + 1}.</span>
                        {[detail.moves[2 * i], detail.moves[2 * i + 1]].map((m, j) => m ? (
                          <button key={j} type="button" onClick={() => setPly(2 * i + j + 1)}
                            className={`rounded px-1.5 py-0.5 text-left hover:bg-white/10 ${ply === 2 * i + j + 1 ? 'bg-[var(--accent)]/30' : ''}`}>
                            {formatMoveNotation(m, notation)}
                          </button>
                        ) : <span key={j} />)}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </>
          ) : (
            <div className="p-4 text-sm text-[var(--text-secondary)]">Выберите партию для просмотра.</div>
          )}
        </div>
      </div>
    </div>
  );
}
