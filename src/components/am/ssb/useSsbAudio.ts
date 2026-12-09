import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Plays real DSP-generated baseband message vs coherent receiver output buffers
 * using a cosine-crossfaded seamless loop so clicking "Listen recovered" outputs
 * actual simulated noise, interference, BPF distortion, phase rotation, and Δf pitch shift.
 */
export function useSsbAudio(options: {
  sampleRateHz: number;
  messageSamples: Float32Array;
  recoveredSamples: Float32Array;
}) {
  const { sampleRateHz, messageSamples, recoveredSamples } = options;
  const [playingTarget, setPlayingTarget] = useState<'original' | 'recovered' | null>(null);
  const ctxRef = useRef<AudioContext | null>(null);
  const srcRef = useRef<AudioBufferSourceNode | null>(null);
  const gainRef = useRef<GainNode | null>(null);
  const targetRef = useRef<'original' | 'recovered' | null>(null);

  const stop = useCallback(() => {
    targetRef.current = null;
    setPlayingTarget(null);
    if (srcRef.current) {
      try {
        srcRef.current.stop();
        srcRef.current.disconnect();
      } catch {
        // Ignore already-stopped AudioBufferSourceNode
      }
      srcRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      stop();
      if (gainRef.current) {
        gainRef.current.disconnect();
        gainRef.current = null;
      }
      if (ctxRef.current) {
        void ctxRef.current.close();
        ctxRef.current = null;
      }
    };
  }, [stop]);

  const startBuffer = useCallback(
    async (target: 'original' | 'recovered') => {
      if (typeof window === 'undefined') return;
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;

      if (!ctxRef.current) {
        const ctx = new AudioCtx();
        const gain = ctx.createGain();
        gain.gain.value = 0.28;
        gain.connect(ctx.destination);
        ctxRef.current = ctx;
        gainRef.current = gain;
      }
      const ctx = ctxRef.current;
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }

      if (srcRef.current) {
        try {
          srcRef.current.stop();
          srcRef.current.disconnect();
        } catch {
          // Ignore
        }
        srcRef.current = null;
      }

      const raw = target === 'original' ? messageSamples : recoveredSamples;
      const fs = Math.max(8000, Math.min(96000, sampleRateHz || 32768));
      const len = Math.max(512, raw.length);

      // Peak normalize safely without compressing genuine noise differences unduly
      let peak = 1e-4;
      for (let i = 0; i < len; i++) {
        const a = Math.abs(raw[i] ?? 0);
        if (a > peak) peak = a;
      }
      const scale = peak > 0.9 ? 0.9 / peak : Math.min(1.0, 0.8 / Math.max(0.3, peak));

      // Apply a gentle 8 ms raised-cosine boundary fade to avoid click at loop wrap
      const fadeSamples = Math.min(Math.floor(len / 8), Math.round(fs * 0.008));
      const out = new Float32Array(len);
      for (let i = 0; i < len; i++) {
        let env = 1;
        if (i < fadeSamples) {
          env = 0.5 * (1 - Math.cos((Math.PI * i) / fadeSamples));
        } else if (i >= len - fadeSamples) {
          const rem = len - 1 - i;
          env = 0.5 * (1 - Math.cos((Math.PI * rem) / fadeSamples));
        }
        out[i] = Math.max(-0.96, Math.min(0.96, (raw[i] ?? 0) * scale * env));
      }

      const buf = ctx.createBuffer(1, len, fs);
      buf.getChannelData(0).set(out);

      const source = ctx.createBufferSource();
      source.buffer = buf;
      source.loop = true;
      source.connect(gainRef.current!);
      source.start();
      srcRef.current = source;
      targetRef.current = target;
      setPlayingTarget(target);
    },
    [messageSamples, recoveredSamples, sampleRateHz],
  );

  // Hot-swap DSP buffer when user adjusts parameters while monitoring audio
  useEffect(() => {
    if (targetRef.current) {
      void startBuffer(targetRef.current);
    }
  }, [messageSamples, recoveredSamples, startBuffer]);

  const togglePlay = useCallback(
    async (target: 'original' | 'recovered') => {
      if (playingTarget === target) {
        stop();
        return;
      }
      await startBuffer(target);
    },
    [playingTarget, startBuffer, stop],
  );

  return { playingTarget, togglePlay, stop };
}
