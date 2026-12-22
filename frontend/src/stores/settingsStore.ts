import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { AnimationSpeed, NotationFormat } from '../types/chess';

export interface UiSettingsState {
  soundEnabled: boolean;
  animationsEnabled: boolean;
  animationSpeed: AnimationSpeed;
  showLegalMoves: boolean;
  showLastMove: boolean;
  showCoordinates: boolean;
  notationFormat: NotationFormat;
  confirmResign: boolean;

  setSoundEnabled: (enabled: boolean) => void;
  toggleSound: () => void;
  setAnimationsEnabled: (enabled: boolean) => void;
  setAnimationSpeed: (speed: AnimationSpeed) => void;
  setShowLegalMoves: (show: boolean) => void;
  setShowLastMove: (show: boolean) => void;
  setShowCoordinates: (show: boolean) => void;
  setNotationFormat: (format: NotationFormat) => void;
  setConfirmResign: (confirm: boolean) => void;
  resetDefaults: () => void;
}

const DEFAULT_SETTINGS = {
  soundEnabled: true,
  animationsEnabled: true,
  animationSpeed: 'normal' as AnimationSpeed,
  showLegalMoves: true,
  showLastMove: true,
  showCoordinates: true,
  notationFormat: 'figurine' as NotationFormat,
  confirmResign: true,
};

export function getAnimationDurationMs(enabled: boolean, speed: AnimationSpeed): number {
  if (!enabled) return 0;
  if (speed === 'fast') return 100;
  if (speed === 'smooth') return 280;
  return 180;
}

export const useSettingsStore = create<UiSettingsState>()(
  persist(
    (set) => ({
      ...DEFAULT_SETTINGS,
      setSoundEnabled: (soundEnabled) => set({ soundEnabled }),
      toggleSound: () => set((s) => ({ soundEnabled: !s.soundEnabled })),
      setAnimationsEnabled: (animationsEnabled) => set({ animationsEnabled }),
      setAnimationSpeed: (animationSpeed) => set({ animationSpeed }),
      setShowLegalMoves: (showLegalMoves) => set({ showLegalMoves }),
      setShowLastMove: (showLastMove) => set({ showLastMove }),
      setShowCoordinates: (showCoordinates) => set({ showCoordinates }),
      setNotationFormat: (notationFormat) => set({ notationFormat }),
      setConfirmResign: (confirmResign) => set({ confirmResign }),
      resetDefaults: () => set({ ...DEFAULT_SETTINGS }),
    }),
    {
      name: 'chesslab-ui-settings-v1',
    },
  ),
);
