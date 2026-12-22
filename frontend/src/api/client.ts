import type {
  ArchiveDetail,
  ArchiveItem,
  StatsResponse,
  DifficultyId,
  DifficultyPreset,
  EngineStatus,
  EvaluatePositionResponse,
  GameMode,
  GameState,
  PlayerColorChoice,
  PromotionRole,
  SystemHealthResponse,
} from '../types/chess';

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });

  if (!response.ok) {
    let detail = `Ошибка запроса (${response.status})`;
    try {
      const data = (await response.json()) as { detail?: string };
      if (data?.detail) {
        detail = data.detail;
      }
    } catch {
      // ignore JSON parse failure
    }
    throw new ApiError(detail, response.status);
  }

  return (await response.json()) as T;
}

export const apiClient = {
  getHealth: () => requestJson<SystemHealthResponse>('/api/v1/system/health'),

  getEngineStatus: () => requestJson<EngineStatus>('/api/v1/engine/status'),

  getPresets: () => requestJson<DifficultyPreset[]>('/api/v1/engine/presets'),

  updateEngineConfig: (payload: {
    custom_path?: string | null;
    threads?: number;
    hash_mb?: number;
  }) =>
    requestJson<EngineStatus>('/api/v1/engine/config', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  evaluatePosition: (
    payload: { fen: string; multipv?: number; depth?: number },
    signal?: AbortSignal,
  ) =>
    requestJson<EvaluatePositionResponse>('/api/v1/engine/evaluate', {
      method: 'POST',
      body: JSON.stringify(payload),
      signal,
    }),

  validateFen: (fen: string) =>
    requestJson<{ valid: boolean; normalized_fen: string | null; error_ru: string | null }>(
      '/api/v1/chess/validate-fen',
      {
        method: 'POST',
        body: JSON.stringify({ fen }),
      },
    ),

  getCurrentGame: () => requestJson<GameState | null>('/api/v1/games/current'),

  createGame: (payload: {
    mode: GameMode;
    color: PlayerColorChoice;
    difficulty: DifficultyId;
    initial_fen?: string | null;
  }) =>
    requestJson<GameState>('/api/v1/games', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  importFen: (payload: {
    fen: string;
    mode: GameMode;
    color: PlayerColorChoice;
    difficulty: DifficultyId;
  }) =>
    requestJson<GameState>('/api/v1/games/import-fen', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  makeMove: (
    gameId: string,
    payload: { from_square: string; to_square: string; promotion?: PromotionRole | null },
  ) =>
    requestJson<GameState>(`/api/v1/games/${gameId}/moves`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  requestEngineMove: (gameId: string, expectedVersion: number, signal?: AbortSignal) =>
    requestJson<GameState>(`/api/v1/games/${gameId}/engine-move`, {
      method: 'POST',
      body: JSON.stringify({ expected_version: expectedVersion }),
      signal,
    }),

  undoMove: (gameId: string) =>
    requestJson<GameState>(`/api/v1/games/${gameId}/undo`, {
      method: 'POST',
    }),

  resignGame: (gameId: string) =>
    requestJson<GameState>(`/api/v1/games/${gameId}/resign`, {
      method: 'POST',
    }),

  rematchGame: (gameId: string) =>
    requestJson<GameState>(`/api/v1/games/${gameId}/rematch`, {
      method: 'POST',
    }),

  claimDraw: (gameId: string) =>
    requestJson<GameState>(`/api/v1/games/${gameId}/claim-draw`, { method: 'POST' }),

  listArchive: () => requestJson<ArchiveItem[]>('/api/v1/archive'),
  getArchiveGame: (id: string) => requestJson<ArchiveDetail>(`/api/v1/archive/${id}`),
  deleteArchiveGame: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/v1/archive/${id}`, { method: 'DELETE' }),
  resumeArchiveGame: (id: string) =>
    requestJson<GameState>(`/api/v1/archive/${id}/resume`, { method: 'POST' }),
  importPgn: (pgn: string) =>
    requestJson<{ imported: number; skipped: number }>('/api/v1/archive/import-pgn', {
      method: 'POST',
      body: JSON.stringify({ pgn }),
    }),
  createBackup: () =>
    requestJson<{ path: string; size_bytes: number }>('/api/v1/backup', { method: 'POST' }),
  getStats: () => requestJson<StatsResponse>('/api/v1/stats'),
};
