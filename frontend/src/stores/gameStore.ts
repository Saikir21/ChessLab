import { create } from 'zustand';
import { apiClient, ApiError } from '../api/client';
import type {
  BotProfile,
  DifficultyId,
  DifficultyPreset,
  EngineStatus,
  EvaluatePositionResponse,
  GameMode,
  GameState,
  HintResponse,
  PlayMode,
  PieceColor,
  PlayerColorChoice,
  PlayerProfile,
  PromotionRole,
  TimeControl,
} from '../types/chess';
import { pickMoveSound, playChessSound } from '../utils/chessHelpers';
import { useSettingsStore } from './settingsStore';

export interface PendingPromotion {
  from: string;
  to: string;
  color: PieceColor;
}

export interface TimeControlOption {
  id: string;
  label_ru: string;
  category_ru: string;
  value: TimeControl | null;
}

export const TIME_CONTROL_PRESETS: TimeControlOption[] = [
  { id: 'none', label_ru: 'Без часов', category_ru: 'Спокойно', value: null },
  {
    id: '10+0',
    label_ru: '10 мин',
    category_ru: 'Рапид',
    value: { initial_seconds: 600, increment_seconds: 0 },
  },
  {
    id: '10+5',
    label_ru: '10 + 5',
    category_ru: 'Рапид',
    value: { initial_seconds: 600, increment_seconds: 5 },
  },
  {
    id: '15+10',
    label_ru: '15 + 10',
    category_ru: 'Рапид',
    value: { initial_seconds: 900, increment_seconds: 10 },
  },
  {
    id: '30+0',
    label_ru: '30 мин',
    category_ru: 'Классика',
    value: { initial_seconds: 1800, increment_seconds: 0 },
  },
];

interface GameStoreState {
  game: GameState | null;
  viewedPly: number;
  orientation: PieceColor;
  isSetupOpen: boolean;

  setupMode: GameMode;
  setupColor: PlayerColorChoice;
  setupDifficulty: DifficultyId;
  setupBotId: string;
  setupPlayMode: PlayMode;
  setupTimeControlId: string;
  setupFen: string;

  bots: BotProfile[];
  presets: DifficultyPreset[];
  profile: PlayerProfile | null;
  engineStatus: EngineStatus | null;
  dataDir: string;

  isInitializing: boolean;
  isSubmittingMove: boolean;
  isEngineThinking: boolean;
  errorBanner: string | null;

  pendingPromotion: PendingPromotion | null;
  clearShapesToken: number;
  userShapesCount: number;

  // Двухступенчатая подсказка тренировочного режима (1 — поле фигуры, 2 — стрелка хода)
  activeHint: HintResponse | null;
  hintStage: 0 | 1 | 2;
  isLoadingHint: boolean;
  dismissedBlunderPly: number | null;
  isResultModalOpen: boolean;
  clockSyncedAtMs: number;

  showEvalPanel: boolean;
  evaluation: EvaluatePositionResponse | null;
  isEvaluating: boolean;

  initializeApp: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  refreshEngineStatus: () => Promise<void>;
  updateEngineSettings: (payload: {
    custom_path?: string | null;
    threads?: number;
    hash_mb?: number;
  }) => Promise<boolean>;

  setSetupMode: (mode: GameMode) => void;
  setSetupColor: (color: PlayerColorChoice) => void;
  setSetupDifficulty: (difficulty: DifficultyId) => void;
  setSetupBotId: (botId: string) => void;
  setSetupPlayMode: (playMode: PlayMode) => void;
  setSetupTimeControlId: (tcId: string) => void;
  setSetupFen: (fen: string) => void;
  openNewGameSetup: () => void;
  closeNewGameSetup: () => void;

  startNewGame: () => Promise<boolean>;
  importFenPosition: (fen: string, mode?: GameMode) => Promise<boolean>;
  openArchiveGame: (archiveId: number) => Promise<boolean>;
  handleBoardMoveAttempt: (orig: string, dest: string) => Promise<void>;
  confirmPromotion: (role: PromotionRole) => Promise<void>;
  cancelPromotion: () => void;

  requestStepHint: () => Promise<void>;
  dismissBlunderWarning: () => void;
  reportClockFlag: () => Promise<void>;
  closeResultModal: () => void;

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
  const applyIncomingGameState = (
    updated: GameState,
    prevStatus: string | undefined,
    extra?: Partial<GameStoreState>,
  ) => {
    const justFinished = prevStatus === 'active' && updated.status === 'finished';
    const nextProfile =
      updated.player_rating_after !== null && get().profile
        ? { ...get().profile!, bot_rating_elo: updated.player_rating_after }
        : get().profile;

    set({
      game: updated,
      viewedPly: updated.ply_count,
      clockSyncedAtMs: performance.now(),
      activeHint: null,
      hintStage: 0,
      profile: nextProfile,
      ...(justFinished ? { isResultModalOpen: true } : {}),
      ...extra,
    });
  };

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

      applyIncomingGameState(updated, currentGame.status, { isEngineThinking: false });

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
    setupBotId: 'petya',
    setupPlayMode: 'training',
    setupTimeControlId: 'none',
    setupFen: '',

    bots: [],
    presets: [],
    profile: null,
    engineStatus: null,
    dataDir: '~/.local/share/chesslab',

    isInitializing: true,
    isSubmittingMove: false,
    isEngineThinking: false,
    errorBanner: null,

    pendingPromotion: null,
    clearShapesToken: 0,
    userShapesCount: 0,

    activeHint: null,
    hintStage: 0,
    isLoadingHint: false,
    dismissedBlunderPly: null,
    isResultModalOpen: false,
    clockSyncedAtMs: 0,

    showEvalPanel: false,
    evaluation: null,
    isEvaluating: false,

    initializeApp: async () => {
      set({ isInitializing: true, errorBanner: null });
      try {
        const [health, presets, bots, profile, currentGame] = await Promise.all([
          apiClient.getHealth(),
          apiClient.getPresets(),
          apiClient.getBots().catch(() => [] as BotProfile[]),
          apiClient.getProfile().catch(() => null),
          apiClient.getCurrentGame(),
        ]);

        const defaultBotId = bots[0]?.id ?? 'petya';

        if (currentGame) {
          set({
            engineStatus: health.engine,
            dataDir: health.data_dir,
            presets,
            bots,
            profile,
            game: currentGame,
            viewedPly: currentGame.ply_count,
            orientation: currentGame.player_color,
            isSetupOpen: false,
            setupMode: currentGame.mode,
            setupDifficulty: currentGame.difficulty,
            setupBotId: currentGame.bot?.id ?? defaultBotId,
            setupPlayMode: currentGame.play_mode ?? 'training',
            clockSyncedAtMs: performance.now(),
            isResultModalOpen: false,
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
            bots,
            profile,
            setupBotId: defaultBotId,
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

    refreshProfile: async () => {
      try {
        const profile = await apiClient.getProfile();
        set({ profile });
      } catch {
        // ignore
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
    setSetupBotId: (setupBotId) => set({ setupBotId }),
    setSetupPlayMode: (setupPlayMode) => set({ setupPlayMode }),
    setSetupTimeControlId: (setupTimeControlId) => set({ setupTimeControlId }),
    setSetupFen: (setupFen) => set({ setupFen }),

    openNewGameSetup: () => {
      set({
        isSetupOpen: true,
        isResultModalOpen: false,
        pendingPromotion: null,
        errorBanner: null,
      });
    },

    closeNewGameSetup: () => {
      if (get().game) {
        set({ isSetupOpen: false, errorBanner: null });
      }
    },

    startNewGame: async () => {
      cancelInFlightEngine();
      cancelInFlightEval();
      const {
        setupMode,
        setupColor,
        setupDifficulty,
        setupBotId,
        setupPlayMode,
        setupTimeControlId,
        setupFen,
      } = get();
      const tcOption = TIME_CONTROL_PRESETS.find((t) => t.id === setupTimeControlId);

      set({
        errorBanner: null,
        pendingPromotion: null,
        isEngineThinking: false,
        isResultModalOpen: false,
      });

      try {
        const created = await apiClient.createGame({
          mode: setupMode,
          color: setupColor,
          difficulty: setupDifficulty,
          bot_id: setupMode === 'vs_computer' ? setupBotId : null,
          play_mode: setupMode === 'vs_computer' ? setupPlayMode : 'training',
          time_control: tcOption?.value ?? null,
          initial_fen: setupFen.trim() || null,
        });

        set((s) => ({
          game: created,
          viewedPly: created.ply_count,
          orientation: created.player_color,
          isSetupOpen: false,
          isResultModalOpen: false,
          activeHint: null,
          hintStage: 0,
          dismissedBlunderPly: null,
          clockSyncedAtMs: performance.now(),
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
          orientation: targetMode === 'free_play' ? imported.turn : imported.player_color,
          isSetupOpen: false,
          isResultModalOpen: false,
          activeHint: null,
          hintStage: 0,
          dismissedBlunderPly: null,
          clockSyncedAtMs: performance.now(),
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

    openArchiveGame: async (archiveId) => {
      cancelInFlightEngine();
      cancelInFlightEval();
      set({ errorBanner: null, pendingPromotion: null, isEngineThinking: false });
      try {
        const loaded = await apiClient.openArchiveGameOnBoard(archiveId);
        set((s) => ({
          game: loaded,
          viewedPly: loaded.ply_count,
          orientation: loaded.player_color,
          isSetupOpen: false,
          isResultModalOpen: false,
          activeHint: null,
          hintStage: 0,
          dismissedBlunderPly: null,
          clockSyncedAtMs: performance.now(),
          evaluation: null,
          clearShapesToken: s.clearShapesToken + 1,
          userShapesCount: 0,
        }));
        return true;
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Не удалось открыть партию из архива.';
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

        applyIncomingGameState(updated, game.status, { isSubmittingMove: false });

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

        applyIncomingGameState(updated, game.status, { isSubmittingMove: false });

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

    requestStepHint: async () => {
      const { game, activeHint, hintStage, isLoadingHint, viewedPly } = get();
      if (!game || game.status !== 'active' || game.play_mode === 'rated' || isLoadingHint) {
        return;
      }
      if (viewedPly !== game.ply_count) {
        set({ viewedPly: game.ply_count });
      }

      // 2-е нажатие по уже полученной подсказке раскрывает полный ход стрелкой без нового запроса
      if (activeHint && hintStage === 1) {
        set({ hintStage: 2 });
        return;
      }

      set({ isLoadingHint: true, errorBanner: null });
      try {
        const hint = await apiClient.requestHint(game.game_id);
        set((s) => ({
          activeHint: hint,
          hintStage: 1,
          isLoadingHint: false,
          game: s.game ? { ...s.game, hints_used: hint.hints_used } : null,
        }));
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Не удалось получить подсказку.';
        set({ isLoadingHint: false, errorBanner: message });
      }
    },

    dismissBlunderWarning: () => {
      const ply = get().game?.ply_count ?? null;
      set({ dismissedBlunderPly: ply });
    },

    reportClockFlag: async () => {
      const { game } = get();
      if (!game || game.status !== 'active' || !game.clock?.running) return;
      try {
        const updated = await apiClient.claimFlag(game.game_id);
        if (updated.status === 'finished') {
          cancelInFlightEngine();
          playChessSound('gameEnd', useSettingsStore.getState().soundEnabled);
          applyIncomingGameState(updated, 'active', { isEngineThinking: false });
        } else {
          set({ game: updated, clockSyncedAtMs: performance.now() });
        }
      } catch {
        // ignore transient flag race
      }
    },

    closeResultModal: () => set({ isResultModalOpen: false }),

    undoLastMove: async () => {
      const { game } = get();
      if (!game || !game.can_undo) return;

      cancelInFlightEngine();
      set({
        isEngineThinking: false,
        pendingPromotion: null,
        errorBanner: null,
        isResultModalOpen: false,
      });

      try {
        const updated = await apiClient.undoMove(game.game_id);
        set({
          game: updated,
          viewedPly: updated.ply_count,
          clockSyncedAtMs: performance.now(),
          activeHint: null,
          hintStage: 0,
          dismissedBlunderPly: null,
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
        applyIncomingGameState(updated, 'active');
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
      set({
        isEngineThinking: false,
        pendingPromotion: null,
        errorBanner: null,
        isResultModalOpen: false,
      });

      try {
        const created = await apiClient.rematchGame(game.game_id);
        set((s) => ({
          game: created,
          viewedPly: created.ply_count,
          orientation: created.player_color,
          isSetupOpen: false,
          isResultModalOpen: false,
          activeHint: null,
          hintStage: 0,
          dismissedBlunderPly: null,
          clockSyncedAtMs: performance.now(),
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
        viewedPly === 0 ? game.initial_fen : (game.moves[viewedPly - 1]?.fen_after ?? game.fen);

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
  };
});
