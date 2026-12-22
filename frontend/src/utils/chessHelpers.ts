import type { MoveRecord, MaterialState, NotationFormat } from '../types/chess';

export type SoundKind = 'move' | 'capture' | 'check' | 'castle' | 'promote' | 'gameEnd';

const SOUND_URLS: Record<SoundKind, string> = {
  move: '/sounds/move.wav',
  capture: '/sounds/capture.wav',
  check: '/sounds/check.wav',
  castle: '/sounds/castle.wav',
  promote: '/sounds/promote.wav',
  gameEnd: '/sounds/game-end.wav',
};

const audioCache = new Map<SoundKind, HTMLAudioElement>();

export function playChessSound(kind: SoundKind, enabled: boolean): void {
  if (!enabled || typeof window === 'undefined' || typeof Audio === 'undefined') {
    return;
  }
  try {
    let base = audioCache.get(kind);
    if (!base) {
      base = new Audio(SOUND_URLS[kind]);
      base.preload = 'auto';
      audioCache.set(kind, base);
    }
    const clone = base.cloneNode(true) as HTMLAudioElement;
    clone.volume = 0.65;
    void clone.play().catch(() => {
      // Браузер может заблокировать автовоспроизведение до первого клика пользователя
    });
  } catch {
    // Беззвучный fallback в тестовой среде (jsdom)
  }
}

export function pickMoveSound(move: MoveRecord, gameFinished: boolean): SoundKind {
  if (gameFinished || move.is_checkmate) return 'gameEnd';
  if (move.is_check) return 'check';
  if (move.promotion) return 'promote';
  if (move.is_castling) return 'castle';
  if (move.is_capture) return 'capture';
  return 'move';
}

export function formatMoveNotation(move: MoveRecord, format: NotationFormat): string {
  if (format === 'figurine') return move.san_figurine;
  if (format === 'ru') return move.san_ru;
  return move.san;
}

const PIECE_VALUES: Record<string, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  P: 1,
  N: 3,
  B: 3,
  R: 5,
  Q: 9,
};

const CAPTURE_ORDER: Record<string, number> = {
  q: 0,
  r: 1,
  b: 2,
  n: 3,
  p: 4,
  Q: 0,
  R: 1,
  B: 2,
  N: 3,
  P: 4,
};

/**
 * Вычисляет материальный баланс и взятые фигуры на произвольном историческом полуходе viewedPly,
 * чтобы при просмотре истории партии плашки игроков отображали точный баланс того момента.
 */
export function computeMaterialAtPly(
  initialFen: string,
  moves: MoveRecord[],
  viewedPly: number,
  latestMaterial: MaterialState,
): MaterialState {
  if (viewedPly >= moves.length) {
    return latestMaterial;
  }

  const targetFen = viewedPly === 0 ? initialFen : moves[viewedPly - 1].fen_after;
  const boardPart = targetFen.split(' ')[0] ?? '';

  const counts: Record<string, number> = {
    P: 0,
    N: 0,
    B: 0,
    R: 0,
    Q: 0,
    p: 0,
    n: 0,
    b: 0,
    r: 0,
    q: 0,
  };

  for (const ch of boardPart) {
    if (ch in counts) {
      counts[ch] += 1;
    }
  }

  const whiteScore =
    counts.P * 1 + counts.N * 3 + counts.B * 3 + counts.R * 5 + counts.Q * 9;
  const blackScore =
    counts.p * 1 + counts.n * 3 + counts.b * 3 + counts.r * 5 + counts.q * 9;

  const standard: Array<[string, string, number]> = [
    ['q', 'Q', 1],
    ['r', 'R', 2],
    ['b', 'B', 2],
    ['n', 'N', 2],
    ['p', 'P', 8],
  ];

  const capturedByWhite: string[] = [];
  const capturedByBlack: string[] = [];

  for (const [blackSym, whiteSym, startCount] of standard) {
    const missingBlack = Math.max(0, startCount - counts[blackSym]);
    const missingWhite = Math.max(0, startCount - counts[whiteSym]);
    for (let i = 0; i < missingBlack; i += 1) capturedByWhite.push(blackSym);
    for (let i = 0; i < missingWhite; i += 1) capturedByBlack.push(whiteSym);
  }

  capturedByWhite.sort((a, b) => (CAPTURE_ORDER[a] ?? 9) - (CAPTURE_ORDER[b] ?? 9));
  capturedByBlack.sort((a, b) => (CAPTURE_ORDER[a] ?? 9) - (CAPTURE_ORDER[b] ?? 9));

  return {
    captured_by_white: capturedByWhite,
    captured_by_black: capturedByBlack,
    white_advantage: whiteScore - blackScore,
  };
}

export function pieceSymbolToAsset(symbol: string): string {
  const isWhite = symbol === symbol.toUpperCase();
  const prefix = isWhite ? 'w' : 'b';
  const role = symbol.toUpperCase();
  return `/pieces/cburnett/${prefix}${role}.svg`;
}

export function pieceSymbolToRuName(symbol: string): string {
  const map: Record<string, string> = {
    p: 'пешка',
    n: 'конь',
    b: 'слон',
    r: 'ладья',
    q: 'ферзь',
    k: 'король',
  };
  return map[symbol.toLowerCase()] ?? 'фигура';
}

export function getPiecePointValue(symbol: string): number {
  return PIECE_VALUES[symbol] ?? 0;
}
