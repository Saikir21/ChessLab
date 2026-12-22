import { useEffect, useMemo, useRef } from 'react';
import { Chessground } from '@lichess-org/chessground';
import type { Api } from '@lichess-org/chessground/api';
import type { Config } from '@lichess-org/chessground/config';
import type { DrawShape } from '@lichess-org/chessground/draw';
import type * as cg from '@lichess-org/chessground/types';
import type { PieceColor } from '../../types/chess';

export interface ChessgroundBoardProps {
  fen: string;
  orientation: PieceColor;
  turnColor: PieceColor;
  movableColor?: PieceColor | 'both';
  legalDests: Record<string, string[]>;
  lastMove: [string, string] | null;
  isCheck: boolean;
  interactive: boolean;
  showLegalMoves: boolean;
  showLastMove: boolean;
  showCoordinates: boolean;
  animationsEnabled: boolean;
  animationDurationMs: number;
  clearShapesToken: number;
  autoShapes?: DrawShape[];
  snapbackToken?: number;
  onMoveAttempt: (orig: string, dest: string) => void;
  onUserShapesChange?: (count: number) => void;
}

function recordToDestsMap(record: Record<string, string[]>): cg.Dests {
  const map: cg.Dests = new Map();
  for (const [orig, targets] of Object.entries(record)) {
    map.set(orig as cg.Key, targets as cg.Key[]);
  }
  return map;
}

export function ChessgroundBoard({
  fen,
  orientation,
  turnColor,
  movableColor,
  legalDests,
  lastMove,
  isCheck,
  interactive,
  showLegalMoves,
  showLastMove,
  showCoordinates,
  animationsEnabled,
  animationDurationMs,
  clearShapesToken,
  autoShapes,
  snapbackToken = 0,
  onMoveAttempt,
  onUserShapesChange,
}: ChessgroundBoardProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const apiRef = useRef<Api | null>(null);
  const onMoveRef = useRef(onMoveAttempt);
  const onShapesRef = useRef(onUserShapesChange);

  useEffect(() => {
    onMoveRef.current = onMoveAttempt;
    onShapesRef.current = onUserShapesChange;
  }, [onMoveAttempt, onUserShapesChange]);

  const destsMap = useMemo(() => recordToDestsMap(legalDests), [legalDests]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const initialConfig: Config = {
      fen,
      orientation,
      turnColor,
      check: isCheck ? turnColor : false,
      lastMove: lastMove ? ([lastMove[0], lastMove[1]] as cg.Key[]) : undefined,
      coordinates: showCoordinates,
      autoCastle: true,
      disableContextMenu: true,
      highlight: {
        lastMove: showLastMove,
        check: true,
      },
      animation: {
        enabled: animationsEnabled,
        duration: animationDurationMs,
      },
      draggable: {
        enabled: true,
        showGhost: true,
      },
      selectable: {
        enabled: true,
      },
      movable: {
        free: false,
        color: interactive ? movableColor : undefined,
        dests: interactive ? destsMap : new Map(),
        showDests: showLegalMoves,
        rookCastle: true,
        events: {
          after: (orig, dest) => {
            onMoveRef.current(orig, dest);
          },
        },
      },
      premovable: {
        enabled: false,
      },
      drawable: {
        enabled: true,
        visible: true,
        defaultSnapToValidMove: false,
        eraseOnMovablePieceClick: false,
        autoShapes: autoShapes ?? [],
        onChange: (shapes) => {
          onShapesRef.current?.(shapes.length);
        },
      },
    };

    const api = Chessground(el, initialConfig);
    apiRef.current = api;

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => {
        api.redrawAll();
      });
      observer.observe(el);
    }

    return () => {
      observer?.disconnect();
      api.destroy();
      apiRef.current = null;
    };
    // Инициализируем экземпляр Chessground один раз, далее обновляем через api.set(...)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const api = apiRef.current;
    if (!api) return;

    api.set({
      fen,
      orientation,
      turnColor,
      check: isCheck ? turnColor : false,
      lastMove: lastMove ? ([lastMove[0], lastMove[1]] as cg.Key[]) : undefined,
      coordinates: showCoordinates,
      highlight: {
        lastMove: showLastMove,
        check: true,
      },
      animation: {
        enabled: animationsEnabled,
        duration: animationDurationMs,
      },
      movable: {
        free: false,
        color: interactive ? movableColor : undefined,
        dests: interactive ? destsMap : new Map(),
        showDests: showLegalMoves,
        rookCastle: true,
        events: {
          after: (orig, dest) => {
            onMoveRef.current(orig, dest);
          },
        },
      },
      drawable: {
        enabled: true,
        visible: true,
        autoShapes: autoShapes ?? [],
        onChange: (shapes) => {
          onShapesRef.current?.(shapes.length);
        },
      },
    });
  }, [
    fen,
    orientation,
    turnColor,
    movableColor,
    destsMap,
    lastMove,
    isCheck,
    interactive,
    showLegalMoves,
    showLastMove,
    showCoordinates,
    animationsEnabled,
    animationDurationMs,
    autoShapes,
    snapbackToken,
  ]);

  useEffect(() => {
    if (clearShapesToken === 0) return;
    apiRef.current?.setShapes([]);
    onShapesRef.current?.(0);
  }, [clearShapesToken]);

  return (
    <div
      className="chesslab-board-shell relative aspect-square w-full select-none"
      data-testid="chessground-board"
    >
      <div ref={containerRef} className="h-full w-full" />
    </div>
  );
}
