import type { EvaluatePositionResponse, PieceColor } from '../../types/chess';

interface EvaluationBarProps {
  evaluation: EvaluatePositionResponse | null;
  orientation: PieceColor;
  isEvaluating: boolean;
}

function formatEvalLabel(evaluation: EvaluatePositionResponse | null): string {
  if (!evaluation) return '0.0';
  if (evaluation.eval_mate !== null) {
    if (evaluation.eval_mate === 0) return '#';
    return `М${Math.abs(evaluation.eval_mate)}`;
  }
  const cp = evaluation.eval_cp ?? 0;
  const pawns = Math.abs(cp) / 100;
  const sign = cp > 0 ? '+' : cp < 0 ? '−' : '';
  return `${sign}${pawns >= 10 ? pawns.toFixed(0) : pawns.toFixed(1)}`;
}

export function EvaluationBar({ evaluation, orientation, isEvaluating }: EvaluationBarProps) {
  const whitePercent = evaluation ? evaluation.win_percent_white : 50;
  const label = formatEvalLabel(evaluation);
  const whiteAhead = (evaluation?.eval_mate ?? 0) > 0 || (evaluation?.eval_cp ?? 0) >= 0;

  // При ориентации за белых светлая часть снизу; за чёрных — светлая часть сверху
  const bottomIsWhite = orientation === 'white';

  return (
    <div
      className="relative flex h-full w-6 shrink-0 flex-col overflow-hidden rounded border border-[var(--border-subtle)] bg-[#1c1b18] select-none"
      title={`Оценка Stockfish: ${label}`}
      data-testid="evaluation-bar"
    >
      {bottomIsWhite ? (
        <>
          <div
            className="w-full bg-[#2b2926] transition-all duration-300"
            style={{ height: `${100 - whitePercent}%` }}
          />
          <div
            className="w-full bg-[#ebecd0] transition-all duration-300"
            style={{ height: `${whitePercent}%` }}
          />
        </>
      ) : (
        <>
          <div
            className="w-full bg-[#ebecd0] transition-all duration-300"
            style={{ height: `${whitePercent}%` }}
          />
          <div
            className="w-full bg-[#2b2926] transition-all duration-300"
            style={{ height: `${100 - whitePercent}%` }}
          />
        </>
      )}

      <span
        className={`absolute left-0 right-0 text-center text-[9px] font-bold tracking-tight tabular-nums ${
          (whiteAhead && bottomIsWhite) || (!whiteAhead && !bottomIsWhite)
            ? 'bottom-1 text-[#22201d]'
            : 'top-1 text-[#ebecd0]'
        } ${isEvaluating ? 'opacity-70' : 'opacity-100'}`}
      >
        {label}
      </span>
    </div>
  );
}
