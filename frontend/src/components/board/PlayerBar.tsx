import { Cpu, User } from 'lucide-react';
import type { PieceColor } from '../../types/chess';
import { pieceSymbolToAsset, pieceSymbolToRuName } from '../../utils/chessHelpers';
import { ChessClockBadge } from './ChessClockBadge';

interface PlayerBarProps {
  name: string;
  subtitle?: string;
  ratingBadge?: string;
  color: PieceColor;
  isBot: boolean;
  isActiveTurn: boolean;
  isThinking?: boolean;
  hasClock?: boolean;
  capturedPieces: string[];
  materialAdvantage: number;
}

export function PlayerBar({
  name,
  subtitle,
  ratingBadge,
  color,
  isBot,
  isActiveTurn,
  isThinking = false,
  hasClock = false,
  capturedPieces,
  materialAdvantage,
}: PlayerBarProps) {
  return (
    <div
      className={`flex min-h-[48px] w-full items-center justify-between gap-2 rounded-md border px-3 py-1.5 transition-colors ${
        isActiveTurn
          ? 'border-[var(--border-strong)] bg-[var(--bg-panel)]'
          : 'border-transparent bg-[var(--bg-panel)]/75'
      }`}
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <div
          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-md border ${
            color === 'white'
              ? 'border-[#d6d7bc] bg-[#ebecd0] text-[#22201d]'
              : 'border-[#4a4742] bg-[#181715] text-[#e5e2dc]'
          }`}
          title={color === 'white' ? 'Белые фигуры' : 'Чёрные фигуры'}
        >
          {isBot ? <Cpu className="h-4 w-4" /> : <User className="h-4 w-4" />}
        </div>

        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="truncate text-sm font-semibold text-[var(--text-primary)]">
              {name}
            </span>
            {ratingBadge && (
              <span className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[#9bd45a] tabular-nums">
                {ratingBadge}
              </span>
            )}
            {subtitle && (
              <span className="hidden rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--text-secondary)] sm:inline-block">
                {subtitle}
              </span>
            )}
            {isThinking && (
              <span
                className="inline-flex items-center gap-1.5 rounded bg-[var(--accent-green-soft)] px-2 py-0.5 text-xs font-medium text-[#9bd45a]"
                data-testid="engine-thinking-badge"
              >
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#8bc947]" />
                Думает…
              </span>
            )}
          </div>

          <div className="mt-0.5 flex min-h-[18px] items-center gap-1">
            {capturedPieces.length > 0 ? (
              <div className="flex flex-wrap items-center -space-x-1">
                {capturedPieces.map((sym, idx) => (
                  <img
                    key={`${sym}-${idx}`}
                    src={pieceSymbolToAsset(sym)}
                    alt={pieceSymbolToRuName(sym)}
                    className="h-4 w-4 drop-shadow-sm"
                  />
                ))}
              </div>
            ) : (
              <span className="text-[11px] text-[var(--text-muted)]">Нет взятых фигур</span>
            )}

            {materialAdvantage > 0 && (
              <span
                className="ml-1.5 rounded bg-[var(--bg-elevated)] px-1.5 py-0.2 text-[11px] font-semibold text-[var(--text-secondary)] tabular-nums"
                data-testid={`material-adv-${color}`}
              >
                +{materialAdvantage}
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        {!hasClock && isActiveTurn && !isThinking && (
          <span className="shrink-0 rounded bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]">
            Очередь хода
          </span>
        )}
        {hasClock && <ChessClockBadge side={color} />}
      </div>
    </div>
  );
}
