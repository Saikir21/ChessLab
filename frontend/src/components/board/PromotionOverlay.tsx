import { useEffect } from 'react';
import type { PieceColor, PromotionRole } from '../../types/chess';

interface PromotionOverlayProps {
  color: PieceColor;
  onSelect: (role: PromotionRole) => void;
  onCancel: () => void;
}

const PROMOTION_OPTIONS: Array<{ role: PromotionRole; labelRu: string; code: string }> = [
  { role: 'q', labelRu: 'Ферзь', code: 'Q' },
  { role: 'r', labelRu: 'Ладья', code: 'R' },
  { role: 'b', labelRu: 'Слон', code: 'B' },
  { role: 'n', labelRu: 'Конь', code: 'N' },
];

export function PromotionOverlay({ color, onSelect, onCancel }: PromotionOverlayProps) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onCancel]);

  const prefix = color === 'white' ? 'w' : 'b';

  return (
    <div
      className="absolute inset-0 z-30 flex items-center justify-center rounded-md bg-black/60"
      onClick={onCancel}
      role="dialog"
      aria-modal="true"
      aria-label="Выбор фигуры для превращения пешки"
    >
      <div
        className="w-72 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-panel)] p-4 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 text-center text-sm font-semibold text-[var(--text-primary)]">
          Выберите фигуру превращения
        </div>
        <div className="grid grid-cols-4 gap-2">
          {PROMOTION_OPTIONS.map((opt) => (
            <button
              key={opt.role}
              type="button"
              onClick={() => onSelect(opt.role)}
              className="flex flex-col items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5 transition hover:border-[var(--accent-green)] hover:bg-[var(--bg-hover)]"
              data-testid={`promote-${opt.role}`}
            >
              <img
                src={`/pieces/cburnett/${prefix}${opt.code}.svg`}
                alt={opt.labelRu}
                className="h-11 w-11"
              />
              <span className="text-xs font-medium text-[var(--text-secondary)]">
                {opt.labelRu}
              </span>
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={onCancel}
          className="mt-3 w-full rounded-md py-1.5 text-xs text-[var(--text-secondary)] transition hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
        >
          Отмена (Esc)
        </button>
      </div>
    </div>
  );
}
