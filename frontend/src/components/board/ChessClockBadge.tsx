import { Clock } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useGameStore } from '../../stores/gameStore';
import type { PieceColor } from '../../types/chess';

export function formatClockMs(ms: number): string {
  const clamped = Math.max(0, ms);
  const totalSeconds = Math.floor(clamped / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;

  if (clamped < 10_000) {
    const tenths = Math.floor((clamped % 1000) / 100);
    return `0:0${seconds}.${tenths}`;
  }
  return `${minutes}:${seconds.toString().padStart(2, '0')}`;
}

export function ChessClockBadge({ side }: { side: PieceColor }) {
  const clock = useGameStore((s) => s.game?.clock ?? null);
  const gameStatus = useGameStore((s) => s.game?.status ?? null);
  const syncedAtMs = useGameStore((s) => s.clockSyncedAtMs);
  const reportClockFlag = useGameStore((s) => s.reportClockFlag);

  const baseMs = clock ? (side === 'white' ? clock.white_ms : clock.black_ms) : 0;
  const isRunning = Boolean(clock && gameStatus === 'active' && clock.running === side);

  const [nowPerfMs, setNowPerfMs] = useState<number>(() => performance.now());
  const flagReportedKeyRef = useRef<string>('');

  useEffect(() => {
    if (!isRunning || !clock) return;

    const syncKey = `${side}:${baseMs}:${syncedAtMs}`;
    const intervalId = window.setInterval(() => {
      const current = performance.now();
      setNowPerfMs(current);
      const remaining = Math.max(0, baseMs - Math.max(0, current - syncedAtMs));
      if (remaining <= 0 && flagReportedKeyRef.current !== syncKey) {
        flagReportedKeyRef.current = syncKey;
        void reportClockFlag();
      }
    }, 120);

    return () => window.clearInterval(intervalId);
  }, [isRunning, clock, side, baseMs, syncedAtMs, reportClockFlag]);

  if (!clock) return null;

  const displayMs = isRunning
    ? Math.max(0, baseMs - Math.max(0, nowPerfMs - syncedAtMs))
    : baseMs;
  const isLowTime = displayMs < 20_000;

  return (
    <div
      className={`flex shrink-0 items-center gap-1.5 rounded-md border px-2.5 py-1 font-mono text-sm font-bold tabular-nums transition-colors ${
        isRunning
          ? isLowTime
            ? 'border-[var(--danger)] bg-[var(--danger-soft)] text-white'
            : 'border-[#82bc3f] bg-[var(--bg-elevated)] text-[var(--text-primary)]'
          : 'border-[var(--border-subtle)] bg-[var(--bg-app)]/70 text-[var(--text-secondary)]'
      }`}
      data-testid={`chess-clock-${side}`}
    >
      <Clock
        className={`h-3.5 w-3.5 ${isRunning ? 'text-[#9bd45a]' : 'text-[var(--text-muted)]'}`}
      />
      <span>{formatClockMs(displayMs)}</span>
    </div>
  );
}
