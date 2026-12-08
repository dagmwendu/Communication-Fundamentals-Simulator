import { create } from 'zustand';
import type { SignalWaveform } from '../engine/types';

export type ThemeMode = 'light' | 'dark';

export type ActiveRoute =
  | { kind: 'home' }
  | { kind: 'topic'; topicId: string; focusStage?: number }
  | { kind: 'engine-demo' };

export interface EngineDemoParams {
  waveform: SignalWaveform;
  frequencyHz: number;
  amplitudeV: number;
  dutyCycle: number;
  attenuationDb: number;
  noiseRmsV: number;
  seed: number;
  isStreaming: boolean;
}

export const DEFAULT_ENGINE_DEMO_PARAMS: EngineDemoParams = {
  waveform: 'sinusoid',
  frequencyHz: 250,
  amplitudeV: 1.2,
  dutyCycle: 0.5,
  attenuationDb: 3.0,
  noiseRmsV: 0.04,
  seed: 101,
  isStreaming: true,
};

export interface LinkChannelSyncPayload {
  attenuationDb: number;
  noiseRmsV: number;
  linkSnrDb: number;
  summaryLabel: string;
  version: number;
}

interface SimulatorState {
  theme: ThemeMode;
  route: ActiveRoute;
  mobileNavOpen: boolean;
  helpOpen: boolean;
  resetCounter: number;
  engineDemo: EngineDemoParams;
  linkChannelSync: LinkChannelSyncPayload | null;
  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
  navigateHome: () => void;
  navigateTopic: (topicId: string, focusStage?: number) => void;
  navigateEngineDemo: () => void;
  setMobileNavOpen: (open: boolean) => void;
  setHelpOpen: (open: boolean) => void;
  updateEngineDemo: (patch: Partial<EngineDemoParams>) => void;
  applyLinkBudgetToChains: (payload: Omit<LinkChannelSyncPayload, 'version'>) => void;
  resetEngineDemo: () => void;
  resetAll: () => void;
}

function applyThemeToDocument(theme: ThemeMode): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (theme === 'dark') {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }
}

export const useSimulatorStore = create<SimulatorState>((set) => ({
  theme: 'light',
  route: { kind: 'home' },
  mobileNavOpen: false,
  helpOpen: false,
  resetCounter: 0,
  engineDemo: { ...DEFAULT_ENGINE_DEMO_PARAMS },
  linkChannelSync: null,

  setTheme: (theme) => {
    applyThemeToDocument(theme);
    set({ theme });
  },

  toggleTheme: () =>
    set((state) => {
      const next: ThemeMode = state.theme === 'light' ? 'dark' : 'light';
      applyThemeToDocument(next);
      return { theme: next };
    }),

  navigateHome: () => set({ route: { kind: 'home' }, mobileNavOpen: false }),
  navigateTopic: (topicId, focusStage) =>
    set({ route: { kind: 'topic', topicId, focusStage }, mobileNavOpen: false }),
  navigateEngineDemo: () => set({ route: { kind: 'engine-demo' }, mobileNavOpen: false }),
  setMobileNavOpen: (mobileNavOpen) => set({ mobileNavOpen }),
  setHelpOpen: (helpOpen) => set({ helpOpen }),

  updateEngineDemo: (patch) =>
    set((state) => ({
      engineDemo: { ...state.engineDemo, ...patch },
    })),

  applyLinkBudgetToChains: (payload) =>
    set((state) => ({
      engineDemo: {
        ...state.engineDemo,
        attenuationDb: payload.attenuationDb,
        noiseRmsV: payload.noiseRmsV,
      },
      linkChannelSync: {
        ...payload,
        version: (state.linkChannelSync?.version ?? 0) + 1,
      },
    })),

  resetEngineDemo: () =>
    set({
      engineDemo: { ...DEFAULT_ENGINE_DEMO_PARAMS },
    }),

  resetAll: () =>
    set((state) => ({
      engineDemo: { ...DEFAULT_ENGINE_DEMO_PARAMS },
      linkChannelSync: null,
      resetCounter: state.resetCounter + 1,
    })),
}));

