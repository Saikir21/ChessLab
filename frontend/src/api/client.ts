import type {
  ArchiveGameDetail,
  ArchiveListResponse,
  BackupCreateResponse,
  BackupInfo,
  BackupRestoreResponse,
  BotProfile,
  CheckOpeningMoveResponse,
  DifficultyId,
  DifficultyPreset,
  EngineStatus,
  EvaluatePositionResponse,
  GameMode,
  GameState,
  HintResponse,
  ImportGamesResponse,
  LegalMovesResponse,
  OpeningDetail,
  OpeningListItem,
  OpeningProgress,
  PlayMode,
  PlayerColorChoice,
  PlayerProfile,
  PromotionRole,
  StatsOverviewResponse,
  SystemHealthResponse,
  TimeControl,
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

  getBots: () => requestJson<BotProfile[]>('/api/v1/bots'),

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
    difficulty?: DifficultyId;
    bot_id?: string | null;
    play_mode?: PlayMode;
    time_control?: TimeControl | null;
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

  claimFlag: (gameId: string) =>
    requestJson<GameState>(`/api/v1/games/${gameId}/flag`, {
      method: 'POST',
    }),

  requestHint: (gameId: string) =>
    requestJson<HintResponse>(`/api/v1/games/${gameId}/hint`, {
      method: 'POST',
    }),

  // Профиль и статистика (Этап 4)
  getProfile: () => requestJson<PlayerProfile>('/api/v1/profile'),

  getStatsOverview: () => requestJson<StatsOverviewResponse>('/api/v1/stats/overview'),

  // Тренажёр дебютов (Этап 6)
  getOpenings: () => requestJson<OpeningListItem[]>('/api/v1/openings'),

  getOpeningDetail: (id: string) =>
    requestJson<OpeningDetail>(`/api/v1/openings/${id}`),

  checkOpeningMove: (id: string, payload: { ply: number; san: string }) =>
    requestJson<CheckOpeningMoveResponse>(`/api/v1/openings/${id}/check`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  checkOpeningMoveBySquares: (
    id: string,
    payload: { ply: number; from_square: string; to_square: string; promotion?: string | null },
  ) =>
    requestJson<CheckOpeningMoveResponse>(`/api/v1/openings/${id}/check-square`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  saveOpeningProgress: (id: string, payload: { completed_plies: number }) =>
    requestJson<OpeningProgress>(`/api/v1/openings/${id}/progress`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getLegalMoves: (fen: string) =>
    requestJson<LegalMovesResponse>('/api/v1/chess/legal-moves', {
      method: 'POST',
      body: JSON.stringify({ fen }),
    }),

  // Архив партий (Этап 4)
  listArchiveGames: (params?: {
    search?: string;
    source?: string;
    color?: string;
    outcome?: string;
    favorites_only?: boolean;
    tag?: string;
    limit?: number;
    offset?: number;
  }) => {
    const qs = new URLSearchParams();
    if (params?.search) qs.set('search', params.search);
    if (params?.source && params.source !== 'all') qs.set('source', params.source);
    if (params?.color && params.color !== 'all') qs.set('color', params.color);
    if (params?.outcome && params.outcome !== 'all') qs.set('outcome', params.outcome);
    if (params?.favorites_only) qs.set('favorites_only', 'true');
    if (params?.tag) qs.set('tag', params.tag);
    if (params?.limit) qs.set('limit', String(params.limit));
    if (params?.offset) qs.set('offset', String(params.offset));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return requestJson<ArchiveListResponse>(`/api/v1/archive/games${suffix}`);
  },

  getArchiveGame: (archiveId: number) =>
    requestJson<ArchiveGameDetail>(`/api/v1/archive/games/${archiveId}`),

  updateArchiveGame: (
    archiveId: number,
    payload: { is_favorite?: boolean; tags?: string[]; user_notes?: string },
  ) =>
    requestJson<ArchiveGameDetail>(`/api/v1/archive/games/${archiveId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteArchiveGame: (archiveId: number) =>
    requestJson<{ deleted: boolean }>(`/api/v1/archive/games/${archiveId}`, {
      method: 'DELETE',
    }),

  openArchiveGameOnBoard: (archiveId: number) =>
    requestJson<GameState>(`/api/v1/archive/games/${archiveId}/open`, {
      method: 'POST',
    }),

  importPgn: (payload: {
    pgn_text: string;
    default_player_name?: string | null;
    tags?: string[];
  }) =>
    requestJson<ImportGamesResponse>('/api/v1/archive/import/pgn', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  importChessCom: (payload: { username: string; max_archives?: number }) =>
    requestJson<ImportGamesResponse>('/api/v1/archive/import/chesscom', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  exportArchivePgnText: async (ids?: number[]): Promise<string> => {
    const suffix = ids && ids.length > 0 ? `?ids=${ids.join(',')}` : '';
    const response = await fetch(`/api/v1/archive/export.pgn${suffix}`);
    if (!response.ok) {
      throw new ApiError('Не удалось экспортировать PGN.', response.status);
    }
    return await response.text();
  },

  // Резервное копирование (Этап 4)
  listBackups: () => requestJson<BackupInfo[]>('/api/v1/system/backups'),

  createBackup: () =>
    requestJson<BackupCreateResponse>('/api/v1/system/backups', {
      method: 'POST',
    }),

  restoreBackup: (filename: string) =>
    requestJson<BackupRestoreResponse>('/api/v1/system/backups/restore', {
      method: 'POST',
      body: JSON.stringify({ filename }),
    }),

  restoreBackupUpload: async (file: File): Promise<BackupRestoreResponse> => {
    const formData = new FormData();
    formData.append('file', file);
    const response = await fetch('/api/v1/system/backups/restore-upload', {
      method: 'POST',
      body: formData,
    });
    if (!response.ok) {
      let detail = `Ошибка восстановления (${response.status})`;
      try {
        const data = (await response.json()) as { detail?: string };
        if (data?.detail) detail = data.detail;
      } catch {
        // ignore
      }
      throw new ApiError(detail, response.status);
    }
    return (await response.json()) as BackupRestoreResponse;
  },
};
