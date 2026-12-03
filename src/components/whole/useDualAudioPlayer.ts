import { useCallback, useEffect, useRef, useState } from 'react';
import type { AmSourceKind } from '../../engine/amplitudeModulation';
import { createSeededRng } from '../../engine/dsp';
import type { WholeSystemScheme } from '../../engine/wholeSystem';

export interface DualAudioConfig {
  scheme: WholeSystemScheme;
  sourceKind: AmSourceKind;
  messageFreqHz: number;
  messageAmpV: number;
  amModIndex: number;
  dsbPhaseErrDeg: number;
  ssbLoOffsetHz: number;
  vsbSymmetrySkew: number;
  fmBeta: number;
  attenuationDb: number;
  noiseRmsV: number;
  channelBwFactor: number;
  customAudioBuffer?: Float32Array | null;
  customSampleRate?: number;
}

export type SyncMonitorMode = 'stereo-split' | 'summed';

export function useDualAudioPlayer(config: DualAudioConfig) {
  const [origPlaying, setOrigPlaying] = useState(false);
  const [recPlaying, setRecPlaying] = useState(false);
  const [syncEnabled, setSyncEnabled] = useState(false);
  const [monitorMode, setMonitorMode] = useState<SyncMonitorMode>('stereo-split');

  const ctxRef = useRef<AudioContext | null>(null);
  const gainRef = useRef<GainNode | null>(null);
  const procRef = useRef<ScriptProcessorNode | null>(null);

  const origPlayingRef = useRef(origPlaying);
  const recPlayingRef = useRef(recPlaying);
  const syncRef = useRef(syncEnabled);
  const modeRef = useRef(monitorMode);
  const cfgRef = useRef(config);

  const origCursorRef = useRef(0);
  const recCursorRef = useRef(0);
  const rngRef = useRef(createSeededRng(2026));
  const lpStateRef = useRef(0);

  origPlayingRef.current = origPlaying;
  recPlayingRef.current = recPlaying;
  syncRef.current = syncEnabled;
  modeRef.current = monitorMode;
  cfgRef.current = config;

  useEffect(() => {
    return () => {
      if (procRef.current) {
        procRef.current.disconnect();
        procRef.current = null;
      }
      if (gainRef.current) {
        gainRef.current.disconnect();
        gainRef.current = null;
      }
      if (ctxRef.current) {
        void ctxRef.current.close();
        ctxRef.current = null;
      }
    };
  }, []);

  const evalBaseSignal = (
    c: DualAudioConfig,
    sampleIdx: number,
    fs: number,
    freqShiftHz: number,
  ): number => {
    const t = sampleIdx / fs;
    const f0 = Math.min(2000, Math.max(80, c.messageFreqHz));
    const amp = Math.min(1.5, Math.max(0.1, c.messageAmpV));

    if (c.sourceKind === 'audio-file' && c.customAudioBuffer && c.customAudioBuffer.length > 0) {
      const srcFs = c.customSampleRate || fs;
      const srcIdx = Math.floor((sampleIdx * (srcFs / fs)) % c.customAudioBuffer.length);
      return (c.customAudioBuffer[srcIdx] ?? 0) * amp;
    }

    const shifted = Math.max(40, f0 + freqShiftHz);
    if (c.sourceKind === 'triangle') {
      const ph = ((t * shifted) % 1 + 1) % 1;
      return amp * (ph < 0.5 ? -1 + 4 * ph : 1 - 4 * (ph - 0.5));
    }
    if (c.sourceKind === 'pulse') {
      const ph = ((t * shifted) % 1 + 1) % 1;
      return ph < 0.35 ? amp : -amp;
    }
    if (c.sourceKind === 'audio-chord') {
      return (
        amp *
        (0.55 * Math.cos(2 * Math.PI * shifted * t) +
          0.3 * Math.cos(2 * Math.PI * Math.max(40, f0 * 1.5 + freqShiftHz) * t) +
          0.15 * Math.cos(2 * Math.PI * Math.max(40, f0 * 2.2 + freqShiftHz) * t))
      );
    }
    return amp * Math.cos(2 * Math.PI * shifted * t);
  };

  const ensureContext = useCallback(async () => {
    if (typeof window === 'undefined') return false;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return false;

    if (!ctxRef.current) {
      const ctx = new AudioCtx();
      const gain = ctx.createGain();
      gain.gain.value = 0;
      const proc = ctx.createScriptProcessor(1024, 0, 2);

      proc.onaudioprocess = (ev) => {
        const outL = ev.outputBuffer.getChannelData(0);
        const outR = ev.outputBuffer.getChannelData(1);
        const fs = ev.outputBuffer.sampleRate;
        const playO = origPlayingRef.current;
        const playR = recPlayingRef.current;
        const c = cfgRef.current;

        if (!playO && !playR) {
          outL.fill(0);
          outR.fill(0);
          return;
        }

        const atten = Math.pow(10, -(c.attenuationDb || 0) / 20);
        const effNoiseScale = (c.noiseRmsV || 0) / Math.max(0.08, atten);
        const bwAlpha = Math.max(0.08, Math.min(1.0, Math.pow(c.channelBwFactor || 1, 1.4)));
        const sigPowApprox = c.scheme === 'AM' ? 0.55 : c.scheme === 'FM' ? 0.5 : 0.25;
        const cnrDb =
          10 *
          Math.log10(
            (sigPowApprox * atten * atten) / Math.max(1e-8, (c.noiseRmsV || 1e-4) ** 2),
          );

        for (let i = 0; i < outL.length; i++) {
          let origVal = 0;
          if (playO) {
            const idxO = origCursorRef.current++;
            origVal = Math.tanh(evalBaseSignal(c, idxO, fs, 0) * 0.45);
          }

          let recVal = 0;
          if (playR) {
            const idxR = syncRef.current && playO ? origCursorRef.current - 1 : recCursorRef.current++;
            if (syncRef.current && playO) recCursorRef.current = origCursorRef.current;
            const fShift = c.scheme === 'SSB' ? c.ssbLoOffsetHz : 0;
            let rawRec = evalBaseSignal(c, idxR, fs, fShift);

            if (c.scheme === 'AM' && c.amModIndex > 1.0) {
              // Overmodulation folds negative envelope swings upward
              const env = 1 + c.amModIndex * (rawRec / Math.max(0.2, c.messageAmpV));
              rawRec = ((Math.abs(env) - 1) / c.amModIndex) * c.messageAmpV;
            } else if (c.scheme === 'DSB-SC') {
              rawRec *= Math.cos((c.dsbPhaseErrDeg * Math.PI) / 180);
            } else if (c.scheme === 'VSB' && Math.abs(c.vsbSymmetrySkew) > 0.01) {
              rawRec += c.vsbSymmetrySkew * 0.14 * rawRec;
            }

            // Channel BW smoothing
            lpStateRef.current = lpStateRef.current + bwAlpha * (rawRec - lpStateRef.current);
            rawRec = lpStateRef.current;

            // Additive demod noise
            let noise = 0;
            if (effNoiseScale > 0) {
              const u1 = Math.max(1e-9, rngRef.current());
              const u2 = rngRef.current();
              const g = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
              const fmDiv = c.scheme === 'FM' ? Math.max(1, 1.4 * c.fmBeta) : 1;
              noise = (effNoiseScale * 0.55 * g) / fmDiv;
            }

            // FM threshold clicks below ~11 dB CNR
            let click = 0;
            if (c.scheme === 'FM' && c.noiseRmsV > 1e-4 && cnrDb < 11.5) {
              const pClick = Math.min(0.06, (0.003 * Math.exp((11.5 - cnrDb) * 0.35)));
              if (rngRef.current() < pClick) {
                click = (rngRef.current() > 0.5 ? 1 : -1) * 1.1;
              }
            }

            recVal = Math.tanh((rawRec + noise + click) * 0.45);
          }

          if (playO && playR) {
            if (modeRef.current === 'stereo-split') {
              outL[i] = origVal;
              outR[i] = recVal;
            } else {
              const mix = (origVal + recVal) * 0.5;
              outL[i] = mix;
              outR[i] = mix;
            }
          } else if (playO) {
            outL[i] = origVal;
            outR[i] = origVal;
          } else {
            outL[i] = recVal;
            outR[i] = recVal;
          }
        }
      };

      proc.connect(gain);
      gain.connect(ctx.destination);
      ctxRef.current = ctx;
      gainRef.current = gain;
      procRef.current = proc;
    }

    if (ctxRef.current.state === 'suspended') {
      await ctxRef.current.resume();
    }
    return true;
  }, []);

  const updateOutputGain = useCallback((nextO: boolean, nextR: boolean) => {
    if (gainRef.current && ctxRef.current) {
      gainRef.current.gain.setTargetAtTime(nextO || nextR ? 0.28 : 0, ctxRef.current.currentTime, 0.02);
    }
  }, []);

  const toggleOriginal = useCallback(async () => {
    const ok = await ensureContext();
    if (!ok) return;
    if (syncRef.current) {
      const next = !(origPlayingRef.current && recPlayingRef.current);
      if (next) recCursorRef.current = origCursorRef.current;
      setOrigPlaying(next);
      setRecPlaying(next);
      updateOutputGain(next, next);
      return;
    }
    const nextO = !origPlayingRef.current;
    setOrigPlaying(nextO);
    updateOutputGain(nextO, recPlayingRef.current);
  }, [ensureContext, updateOutputGain]);

  const toggleRecovered = useCallback(async () => {
    const ok = await ensureContext();
    if (!ok) return;
    if (syncRef.current) {
      const next = !(origPlayingRef.current && recPlayingRef.current);
      if (next) recCursorRef.current = origCursorRef.current;
      setOrigPlaying(next);
      setRecPlaying(next);
      updateOutputGain(next, next);
      return;
    }
    const nextR = !recPlayingRef.current;
    setRecPlaying(nextR);
    updateOutputGain(origPlayingRef.current, nextR);
  }, [ensureContext, updateOutputGain]);

  const toggleSync = useCallback(() => {
    setSyncEnabled((prev) => {
      const next = !prev;
      if (next) {
        recCursorRef.current = origCursorRef.current;
        const either = origPlayingRef.current || recPlayingRef.current;
        if (either) {
          setOrigPlaying(true);
          setRecPlaying(true);
          updateOutputGain(true, true);
        }
      }
      return next;
    });
  }, [updateOutputGain]);

  const pauseAll = useCallback(() => {
    setOrigPlaying(false);
    setRecPlaying(false);
    updateOutputGain(false, false);
  }, [updateOutputGain]);

  return {
    origPlaying,
    recPlaying,
    syncEnabled,
    monitorMode,
    setMonitorMode,
    toggleOriginal,
    toggleRecovered,
    toggleSync,
    pauseAll,
  };
}
