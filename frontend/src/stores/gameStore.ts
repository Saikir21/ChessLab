import { create } from 'zustand';
import { apiClient, ApiError } from '../api/client';
import type {
  DifficultyId,
  DifficultyPreset,
  EngineStatus,
  EvaluatePositionResponse,
  GameMode,
  GameState,
  PieceColor,
  PlayerColorChoice,
  PromotionRole,
} from '../types/chess';
import { pickMoveSound, playChessSound } from '../utils/chessHelpers';
import { useSettingsStore } from './settingsStore';

export interface PendingPromotion {
  from: string;
  to: string;
  color: PieceColor;
}

interface GameStoreState {
  game: GameState | null;
  viewedPly: number;
  orientation: PieceColor;
  isSetupOpen: boolean;
  setupMode: GameMode;
  setupColor: PlayerColorChoice;
  setupDifficulty: DifficultyId;
  setupFen: string;

  presets: DifficultyPreset[];
  engineStatus: EngineStatus | null;
  dataDir: string;

  isInitializing: boolean;
  isSubmittingMove: boolean;
  isEngineThinking: boolean;
  errorBanner: string | null;

  pendingPromotion: PendingPromotion | null;
  clearShapesToken: number;
  userShapesCount: number;

  showEvalPanel: boolean;
  evaluation: EvaluatePositionResponse | null;
  isEvaluating: boolean;

  initializeApp: () => Promise<void>;
  refreshEngineStatus: () => Promise<void>;
  updateEngineSettings: (payload: {
    custom_path?: string | null;
    threads?: number;
    hash_mb?: number;
  }) => Promise<boolean>;

  setSetupMode: (mode: GameMode) => void;
  setSetupColor: (color: PlayerColorChoice) => void;
  setSetupDifficulty: (difficulty: DifficultyId) => void;
  setSetupFen: (fen: string) => void;
  openNewGameSetup: () => void;
  closeNewGameSetup: () => void;

  startNewGame: () => Promise<boolean>;
  importFenPosition: (fen: string, mode?: GameMode) => Promise<boolean>;
  handleBoardMoveAttempt: (orig: string, dest: string) => Promise<void>;
  confirmPromotion: (role: PromotionRole) => Promise<void>;
  cancelPromotion: () => void;

  undoLastMove: () => Promise<void>;
  resignCurrentGame: () => Promise<void>;
  rematchCurrentGame: () => Promise<void>;

  flipBoard: () => void;
  clearUserShapes: () => void;
  setUserShapesCount: (count: number) => void;

  goToPly: (ply: number) => void;
  goFirstPly: () => void;
  goPrevPly: () => void;
  goNextPly: () => void;
  goLatestPly: () => void;

  toggleEvalPanel: () => void;
  evaluateViewedPosition: () => Promise<void>;
  clearError: () => void;
  claimDraw: () => Promise<void>;
  syncWithServer: () => Promise<void>;
  openGame: (game: GameState) => void;
}

let activeEngineAbort: AbortController | null = null;
let activeEvalAbort: AbortController | null = null;

function cancelInFlightEngine(): void {
  if (activeEngineAbort) {
    activeEngineAbort.abort();
    activeEngineAbort = null;
  }
}

function cancelInFlightEval(): void {
  if (activeEvalAbort) {
    activeEvalAbort.abort();
    activeEvalAbort = null;
  }
}

export const useGameStore = create<GameStoreState>((set, get) => {
  const triggerEngineIfNeeded = async (stateSnapshot: GameState) => {
    if (!stateSnapshot.awaiting_engine || stateSnapshot.status !== 'active') {
      set({ isEngineThinking: false });
      return;
    }

    cancelInFlightEngine();
    const controller = new AbortController();
    activeEngineAbort = controller;
    set({ isEngineThinking: true });

    try {
      const updated = await apiClient.requestEngineMove(
        stateSnapshot.game_id,
        stateSnapshot.version,
        controller.signal,
      );
      if (controller.signal.aborted) return;

      const currentGame = get().game;
      if (!currentGame || currentGame.game_id !== updated.game_id) {
        return;
      }

      if (updated.ply_count > currentGame.ply_count) {
        const lastMove = updated.moves[updated.moves.length - 1];
        if (lastMove) {
          const soundEnabled = useSettingsStore.getState().soundEnabled;
          playChessSound(pickMoveSound(lastMove, updated.status === 'finished'), soundEnabled);
        }
      }

      set({
        game: updated,
        viewedPly: updated.ply_count,
        isEngineThinking: false,
      });

      if (get().showEvalPanel) {
        void get().evaluateViewedPosition();
      }
    } catch (err) {
      if (controller.signal.aborted) return;
      if (err instanceof ApiError && err.status === 499) {
        return;
      }
      const message =
        err instanceof Error ? err.message : 'Не удалось получить ответный ход Stockfish.';
      set({
        isEngineThinking: false,
        errorBanner: message,
      });
    } finally {
      if (activeEngineAbort === controller) {
        activeEngineAbort = null;
      }
    }
  };

  return {
    game: null,
    viewedPly: 0,
    orientation: 'white',
    isSetupOpen: true,
    setupMode: 'vs_computer',
    setupColor: 'white',
    setupDifficulty: 'beginner',
    setupFen: '',

    presets: [],
    engineStatus: null,
    dataDir: '~/.local/share/chesslab',

    isInitializing: true,
    isSubmittingMove: false,
    isEngineThinking: false,
    errorBanner: null,

    pendingPromotion: null,
    clearShapesToken: 0,
    userShapesCount: 0,

    showEvalPanel: false,
    evaluation: null,
    isEvaluating: false,

    initializeApp: async () => {
      set({ isInitializing: true, errorBanner: null });
      try {
        const [health, presets, currentGame] = await Promise.all([
          apiClient.getHealth(),
          apiClient.getPresets(),
          apiClient.getCurrentGame(),
        ]);

        if (currentGame) {
          set({
            engineStatus: health.engine,
            dataDir: health.data_dir,
            presets,
            game: currentGame,
            viewedPly: currentGame.ply_count,
            orientation: currentGame.player_color,
            isSetupOpen: false,
            setupMode: currentGame.mode,
            setupDifficulty: currentGame.difficulty,
            isInitializing: false,
          });
          if (currentGame.awaiting_engine && health.engine.available) {
            void triggerEngineIfNeeded(currentGame);
          }
        } else {
          set({
            engineStatus: health.engine,
            dataDir: health.data_dir,
            presets,
            setupMode: health.engine.available ? 'vs_computer' : 'free_play',
            isSetupOpen: true,
            isInitializing: false,
          });
        }
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : 'Не удалось подключиться к локальному серверу ChessLab (127.0.0.1).';
        set({ isInitializing: false, errorBanner: message });
      }
    },

    refreshEngineStatus: async () => {
      try {
        const status = await apiClient.getEngineStatus();
        set({ engineStatus: status });
      } catch {
        // ignore transient polling failure
      }
    },

    updateEngineSettings: async (payload) => {
      set({ errorBanner: null });
      try {
        const status = await apiClient.updateEngineConfig(payload);
        set({ engineStatus: status });
        return true;
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Ошибка обновления настроек Stockfish.';
        set({ errorBanner: message });
        return false;
      }
    },

    setSetupMode: (setupMode) => set({ setupMode }),
    setSetupColor: (setupColor) => set({ setupColor }),
    setSetupDifficulty: (setupDifficulty) => set({ setupDifficulty }),
    setSetupFen: (setupFen) => set({ setupFen }),

    openNewGameSetup: () => {
      set({ isSetupOpen: true, pendingPromotion: null, errorBanner: null });
    },

    closeNewGameSetup: () => {
      if (get().game) {
        set({ isSetupOpen: false, errorBanner: null });
      }
    },

    startNewGame: async () => {
      cancelInFlightEngine();
      cancelInFlightEval();
      const { setupMode, setupColor, setupDifficulty, setupFen } = get();
      set({ errorBanner: null, pendingPromotion: null, isEngineThinking: false });

      try {
        const created = await apiClient.createGame({
          mode: setupMode,
          color: setupColor,
          difficulty: setupDifficulty,
          initial_fen: setupFen.trim() || null,
        });

        set((s) => ({
          game: created,
          viewedPly: created.ply_count,
          orientation: created.player_color,
          isSetupOpen: false,
          evaluation: null,
          showEvalPanel: created.mode === 'free_play' ? s.showEvalPanel : false,
          clearShapesToken: s.clearShapesToken + 1,
          userShapesCount: 0,
        }));

        const soundEnabled = useSettingsStore.getState().soundEnabled;
        playChessSound('move', soundEnabled);

        if (created.awaiting_engine) {
          void triggerEngineIfNeeded(created);
        } else if (get().showEvalPanel) {
          void get().evaluateViewedPosition();
        }
        return true;
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Не удалось создать новую партию.';
        set({ errorBanner: message });
        return false;
      }
    },

    importFenPosition: async (fen, mode) => {
      cancelInFlightEngine();
      cancelInFlightEval();
      const targetMode = mode ?? (get().game?.mode ?? 'free_play');
      const { setupColor, setupDifficulty } = get();
      set({ errorBanner: null, pendingPromotion: null, isEngineThinking: false });

      try {
        const imported = await apiClient.importFen({
          fen: fen.trim(),
          mode: targetMode,
          color: get().game?.player_color ?? setupColor,
          difficulty: get().game?.difficulty ?? setupDifficulty,
        });

        set((s) => ({
          game: imported,
          viewedPly: imported.ply_count,
          orientation:
            targetMode === 'free_play' ? imported.turn : imported.player_color,
          isSetupOpen: false,
          setupFen: '',
          evaluation: null,
          clearShapesToken: s.clearShapesToken + 1,
          userShapesCount: 0,
        }));

        if (imported.awaiting_engine) {
          void triggerEngineIfNeeded(imported);
        } else if (get().showEvalPanel) {
          void get().evaluateViewedPosition();
        }
        return true;
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Некорректная строка FEN.';
        set({ errorBanner: message });
        return false;
      }
    },

    handleBoardMoveAttempt: async (orig, dest) => {
      const { game, viewedPly, isSubmittingMove, isEngineThinking } = get();
      if (!game || game.status !== 'active' || isSubmittingMove || isEngineThinking) {
        return;
      }
      if (viewedPly !== game.ply_count) {
        return;
      }

      const pair = `${orig}${dest}`;
      if (game.promotion_dests.includes(pair)) {
        set({
          pendingPromotion: {
            from: orig,
            to: dest,
            color: game.turn,
          },
        });
        return;
      }

      set({ isSubmittingMove: true, errorBanner: null });
      try {
        const updated = await apiClient.makeMove(game.game_id, {
          from_square: orig,
          to_square: dest,
        });
        const lastMove = updated.moves[updated.moves.length - 1];
        if (lastMove) {
          const soundEnabled = useSettingsStore.getState().soundEnabled;
          playChessSound(pickMoveSound(lastMove, updated.status === 'finished'), soundEnabled);
        }

        set({
          game: updated,
          viewedPly: updated.ply_count,
          isSubmittingMove: false,
        });

        if (updated.awaiting_engine) {
          void triggerEngineIfNeeded(updated);
        } else if (get().showEvalPanel) {
          void get().evaluateViewedPosition();
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Недопустимый ход.';
        set({ isSubmittingMove: false, errorBanner: message });
      }
    },

    confirmPromotion: async (role) => {
      const { game, pendingPromotion } = get();
      if (!game || !pendingPromotion) return;

      set({ pendingPromotion: null, isSubmittingMove: true, errorBanner: null });
      try {
        const updated = await apiClient.makeMove(game.game_id, {
          from_square: pendingPromotion.from,
          to_square: pendingPromotion.to,
          promotion: role,
        });
        const lastMove = updated.moves[updated.moves.length - 1];
        if (lastMove) {
          const soundEnabled = useSettingsStore.getState().soundEnabled;
          playChessSound(pickMoveSound(lastMove, updated.status === 'finished'), soundEnabled);
        }

        set({
          game: updated,
          viewedPly: updated.ply_count,
          isSubmittingMove: false,
        });

        if (updated.awaiting_engine) {
          void triggerEngineIfNeeded(updated);
        } else if (get().showEvalPanel) {
          void get().evaluateViewedPosition();
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Ошибка превращения пешки.';
        set({ isSubmittingMove: false, errorBanner: message });
      }
    },

    cancelPromotion: () => {
      set({ pendingPromotion: null });
    },

    undoLastMove: async () => {
      const { game } = get();
      if (!game || !game.can_undo) return;

      cancelInFlightEngine();
      set({ isEngineThinking: false, pendingPromotion: null, errorBanner: null });

      try {
        const updated = await apiClient.undoMove(game.game_id);
        set({
          game: updated,
          viewedPly: updated.ply_count,
        });
        playChessSound('move', useSettingsStore.getState().soundEnabled);
        if (get().showEvalPanel) {
          void get().evaluateViewedPosition();
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Не удалось отменить ход.';
        set({ errorBanner: message });
      }
    },

    resignCurrentGame: async () => {
      const { game } = get();
      if (!game || game.status !== 'active') return;

      cancelInFlightEngine();
      set({ isEngineThinking: false, pendingPromotion: null, errorBanner: null });

      try {
        const updated = await apiClient.resignGame(game.game_id);
        set({
          game: updated,
          viewedPly: updated.ply_count,
        });
        playChessSound('gameEnd', useSettingsStore.getState().soundEnabled);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Не удалось завершить партию.';
        set({ errorBanner: message });
      }
    },

    rematchCurrentGame: async () => {
      const { game } = get();
      if (!game) return;

      cancelInFlightEngine();
      cancelInFlightEval();
      set({ isEngineThinking: false, pendingPromotion: null, errorBanner: null });

      try {
        const created = await apiClient.rematchGame(game.game_id);
        set((s) => ({
          game: created,
          viewedPly: created.ply_count,
          orientation: created.player_color,
          isSetupOpen: false,
          evaluation: null,
          clearShapesToken: s.clearShapesToken + 1,
          userShapesCount: 0,
        }));
        playChessSound('move', useSettingsStore.getState().soundEnabled);
        if (created.awaiting_engine) {
          void triggerEngineIfNeeded(created);
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Не удалось начать повторную партию.';
        set({ errorBanner: message });
      }
    },

    flipBoard: () => {
      set((s) => ({ orientation: s.orientation === 'white' ? 'black' : 'white' }));
    },

    clearUserShapes: () => {
      set((s) => ({ clearShapesToken: s.clearShapesToken + 1, userShapesCount: 0 }));
    },

    setUserShapesCount: (userShapesCount) => set({ userShapesCount }),

    goToPly: (ply) => {
      const { game } = get();
      if (!game) return;
      const clamped = Math.max(0, Math.min(game.ply_count, ply));
      if (clamped === get().viewedPly) return;
      set({ viewedPly: clamped, pendingPromotion: null });
      if (get().showEvalPanel) {
        void get().evaluateViewedPosition();
      }
    },

    goFirstPly: () => get().goToPly(0),
    goPrevPly: () => get().goToPly(get().viewedPly - 1),
    goNextPly: () => get().goToPly(get().viewedPly + 1),
    goLatestPly: () => {
      const { game } = get();
      if (game) get().goToPly(game.ply_count);
    },

    toggleEvalPanel: () => {
      const next = !get().showEvalPanel;
      set({ showEvalPanel: next });
      if (next) {
        void get().evaluateViewedPosition();
      } else {
        cancelInFlightEval();
        set({ isEvaluating: false });
      }
    },

    evaluateViewedPosition: async () => {
      const { game, viewedPly, engineStatus } = get();
      if (!game || !engineStatus?.available) return;

      cancelInFlightEval();
      const controller = new AbortController();
      activeEvalAbort = controller;

      const targetFen =
        viewedPly === 0 ? game.initial_fen : game.moves[viewedPly - 1]?.fen_after ?? game.fen;

      set({ isEvaluating: true });
      try {
        const res = await apiClient.evaluatePosition(
          { fen: targetFen, multipv: 3, depth: 12 },
          controller.signal,
        );
        if (controller.signal.aborted) return;
        set({ evaluation: res, isEvaluating: false });
      } catch (err) {
        if (controller.signal.aborted) return;
        if (err instanceof ApiError && err.status === 499) return;
        set({ isEvaluating: false });
      } finally {
        if (activeEvalAbort === controller) {
          activeEvalAbort = null;
        }
      }
    },

    clearError: () => set({ errorBanner: null }),

    claimDraw: async () => {
      const { game } = get();
      if (!game || game.status !== 'active') return;
      cancelInFlightEngine();
      set({ isEngineThinking: false, pendingPromotion: null, errorBanner: null });
      try {
        const updated = await apiClient.claimDraw(game.game_id);
        set({ game: updated, viewedPly: updated.ply_count });
        playChessSound('gameEnd', useSettingsStore.getState().soundEnabled);
      } catch (err) {
        set({ errorBanner: err instanceof Error ? err.message : 'Не удалось заявить ничью.' });
        void get().syncWithServer();
      }
    },

    openGame: (g) => {
      cancelInFlightEngine();
      set({
        game: g,
        viewedPly: g.ply_count,
        orientation: g.player_color,
        isSetupOpen: false,
        setupMode: g.mode,
        setupDifficulty: g.difficulty,
        isEngineThinking: false,
        pendingPromotion: null,
        errorBanner: null,
      });
      if (g.awaiting_engine && get().engineStatus?.available) void triggerEngineIfNeeded(g);
    },

    // Повторно синхронизируется с сервером при возврате на вкладку/в раздел «Играть»,
    // чтобы партия не терялась и ход компьютера не «зависал».
    syncWithServer: async () => {
      const { isInitializing, isSubmittingMove, isEngineThinking } = get();
      if (isInitializing || isSubmittingMove) return;
      try {
        const server = await apiClient.getCurrentGame();
        const local = get().game;
        if (!server) return;
        if (!local) {
          get().openGame(server);
          return;
        }
        if (server.game_id === local.game_id && server.version > local.version && !isEngineThinking) {
          set({ game: server, viewedPly: server.ply_count });
        }
        const cur = get().game;
        if (cur && cur.awaiting_engine && cur.status === 'active' && !get().isEngineThinking) {
          void triggerEngineIfNeeded(cur);
        }
      } catch {
        // временная ошибка сети — игнорируем
      }
    },
  };
});
