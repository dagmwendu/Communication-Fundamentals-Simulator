import { useCallback, useEffect, useRef, useState } from 'react';
import type { AmSourceKind } from '../../engine/amplitudeModulation';
import { createSeededRng } from '../../engine/dsp';

export interface ChainAudioConfig {
  sourceKind: AmSourceKind;
  messageFreqHz: number;
  messageAmpV: number;
  attenuationDb: number;
  noiseRmsV: number;
  phaseErrorDeg?: number;
  freqOffsetHz?: number;
  /** Optional frequency-shift pitch offset in Hz (used by SSB LO detuning) */
  pitchShiftHz?: number;
  /** Optional envelope / RC distortion severity (0 = clean, >0 adds subtle harmonic sag) */
  clippingSeverity?: number;
  /** Optional FM threshold click impulse rate (clicks per second) */
  fmClickRatePerSec?: number;
  customAudioBuffer?: Float32Array | null;
  customSampleRate?: number;
}

export function useChainAudio(config: ChainAudioConfig) {
  const [playingTarget, setPlayingTarget] = useState<'original' | 'recovered' | null>(null);
  const ctxRef = useRef<AudioContext | null>(null);
  const gainRef = useRef<GainNode | null>(null);
  const procRef = useRef<ScriptProcessorNode | null>(null);
  const targetRef = useRef<'original' | 'recovered' | null>(null);
  const cfgRef = useRef<ChainAudioConfig>(config);
  const idxRef = useRef(0);
  const rngRef = useRef(createSeededRng(808));

  cfgRef.current = config;
  targetRef.current = playingTarget;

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
      const proc = ctx.createScriptProcessor(1024, 0, 1);

      proc.onaudioprocess = (ev) => {
        const out = ev.outputBuffer.getChannelData(0);
        const fs = ev.outputBuffer.sampleRate;
        const tgt = targetRef.current;
        const c = cfgRef.current;

        if (!tgt) {
          out.fill(0);
          return;
        }

        const f0 = Math.min(2000, Math.max(80, c.messageFreqHz));
        const amp = Math.min(1.5, Math.max(0.1, c.messageAmpV));
        const atten = Math.pow(10, -(c.attenuationDb || 0) / 20);
        const phiRad = ((c.phaseErrorDeg ?? 0) * Math.PI) / 180;
        const df = c.freqOffsetHz ?? 0;
        const pShift = c.pitchShiftHz ?? 0;

        for (let i = 0; i < out.length; i++) {
          const sampleIdx = idxRef.current++;
          const t = sampleIdx / fs;

          const evalMsg = (freqBase: number) => {
            if (c.sourceKind === 'audio-file' && c.customAudioBuffer && c.customAudioBuffer.length > 0) {
              const srcFs = c.customSampleRate || fs;
              const len = c.customAudioBuffer.length;
              const pos = (sampleIdx * (srcFs / fs)) % len;
              const i0 = Math.floor(pos);
              const i1 = (i0 + 1) % len;
              const frac = pos - i0;
              return (c.customAudioBuffer[i0] * (1 - frac) + c.customAudioBuffer[i1] * frac) * amp;
            }
            if (c.sourceKind === 'triangle') {
              const ph = ((t * freqBase) % 1 + 1) % 1;
              return amp * (ph < 0.5 ? -1 + 4 * ph : 1 - 4 * (ph - 0.5));
            }
            if (c.sourceKind === 'pulse') {
              const ph = ((t * freqBase) % 1 + 1) % 1;
              return ph < 0.35 ? amp : -amp;
            }
            if (c.sourceKind === 'audio-chord') {
              return (
                amp *
                (0.55 * Math.cos(2 * Math.PI * freqBase * t) +
                  0.3 * Math.cos(2 * Math.PI * (freqBase * 1.5) * t) +
                  0.15 * Math.cos(2 * Math.PI * (freqBase * 2.2) * t))
              );
            }
            return amp * Math.cos(2 * Math.PI * freqBase * t);
          };

          if (tgt === 'original') {
            out[i] = Math.tanh(evalMsg(f0) * 0.45);
          } else {
            const shiftedBase = Math.max(40, f0 + pShift);
            let rec =
              c.sourceKind === 'audio-chord'
                ? amp *
                  (0.55 * Math.cos(2 * Math.PI * Math.max(40, f0 + pShift) * t) +
                    0.3 * Math.cos(2 * Math.PI * Math.max(40, f0 * 1.5 + pShift) * t) +
                    0.15 * Math.cos(2 * Math.PI * Math.max(40, f0 * 2.2 + pShift) * t))
                : evalMsg(shiftedBase);
            rec = rec * Math.cos(phiRad);
            if (Math.abs(df) > 0.05) {
              // Frequency offset creates beating/amplitude fading in DSB-SC
              rec = rec * Math.cos(2 * Math.PI * df * t);
            }
            if ((c.clippingSeverity ?? 0) > 0) {
              const sev = c.clippingSeverity!;
              rec = Math.tanh(rec * (1 + sev * 1.8)) / (1 + sev * 0.5);
            }
            const noiseScale = (c.noiseRmsV || 0) / Math.max(0.1, atten);
            let noise = 0;
            if (noiseScale > 0) {
              const u1 = Math.max(1e-9, rngRef.current());
              const u2 = rngRef.current();
              noise = noiseScale * 0.65 * Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
            }
            const clickRate = c.fmClickRatePerSec ?? 0;
            let clickSpike = 0;
            if (clickRate > 0) {
              const pClick = Math.min(0.08, clickRate / fs);
              if (rngRef.current() < pClick) {
                clickSpike = (rngRef.current() > 0.5 ? 1 : -1) * Math.max(0.9, amp * 1.4);
              }
            }
            out[i] = Math.tanh((rec + noise + clickSpike) * 0.45);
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

  const togglePlay = useCallback(
    async (target: 'original' | 'recovered') => {
      if (playingTarget === target) {
        setPlayingTarget(null);
        if (gainRef.current && ctxRef.current) {
          gainRef.current.gain.setTargetAtTime(0, ctxRef.current.currentTime, 0.02);
        }
        return;
      }
      const ok = await ensureContext();
      if (!ok) return;
      idxRef.current = 0;
      setPlayingTarget(target);
      if (gainRef.current && ctxRef.current) {
        gainRef.current.gain.setTargetAtTime(0.28, ctxRef.current.currentTime, 0.02);
      }
    },
    [ensureContext, playingTarget],
  );

  const stop = useCallback(() => {
    setPlayingTarget(null);
    if (gainRef.current && ctxRef.current) {
      gainRef.current.gain.setTargetAtTime(0, ctxRef.current.currentTime, 0.02);
    }
  }, []);

  return { playingTarget, togglePlay, stop };
}
