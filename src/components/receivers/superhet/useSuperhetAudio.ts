import { useCallback, useEffect, useRef, useState } from 'react';

export interface SuperhetAudioConfig {
  originalSamples: Float32Array;
  recoveredSamples: Float32Array;
  sampleRateHz: number;
}

/**
 * Plays the actual DSP simulation buffers (original messageSamples vs actual
 * detector recoveredSamples) so changing RF selectivity, LO error, IF bandwidth,
 * noise, or detector RC genuinely changes the audible recovered output.
 */
export function useSuperhetAudio(config: SuperhetAudioConfig) {
  const [playingTarget, setPlayingTarget] = useState<'original' | 'recovered' | null>(null);
  const ctxRef = useRef<AudioContext | null>(null);
  const gainRef = useRef<GainNode | null>(null);
  const procRef = useRef<ScriptProcessorNode | null>(null);
  const targetRef = useRef<'original' | 'recovered' | null>(null);
  const cfgRef = useRef<SuperhetAudioConfig>(config);
  const phaseRef = useRef(0);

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
        const outFs = ev.outputBuffer.sampleRate;
        const tgt = targetRef.current;
        if (!tgt) {
          out.fill(0);
          return;
        }
        const c = cfgRef.current;
        const src = tgt === 'original' ? c.originalSamples : c.recoveredSamples;
        if (!src || src.length < 64) {
          out.fill(0);
          return;
        }

        // Loop clean interior portion to avoid FFT boundary edge clicks
        const iStart = Math.floor(src.length * 0.14);
        const iEnd = Math.floor(src.length * 0.88);
        const loopLen = Math.max(64, iEnd - iStart);
        const step = c.sampleRateHz / outFs;
        const xfade = Math.min(96, Math.floor(loopLen * 0.08));

        for (let i = 0; i < out.length; i++) {
          const p = phaseRef.current;
          const idx0 = Math.floor(p) % loopLen;
          const idx1 = (idx0 + 1) % loopLen;
          const frac = p - Math.floor(p);
          let val = src[iStart + idx0] * (1 - frac) + src[iStart + idx1] * frac;

          // Smooth crossfade at loop seam so continuous listening has no clicks
          if (idx0 > loopLen - xfade) {
            const w = (loopLen - idx0) / xfade;
            const wrapVal = src[iStart + (loopLen - idx0)];
            val = val * w + wrapVal * (1 - w);
          }

          out[i] = Math.tanh(val * 0.45);
          phaseRef.current = (p + step) % loopLen;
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
      phaseRef.current = 0;
      setPlayingTarget(target);
      if (gainRef.current && ctxRef.current) {
        gainRef.current.gain.setTargetAtTime(0.32, ctxRef.current.currentTime, 0.025);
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
