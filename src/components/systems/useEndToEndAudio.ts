import { useCallback, useEffect, useRef, useState } from 'react';

export interface EndToEndAudioState {
  playingTarget: 'original' | 'recovered' | null;
  error: string | null;
}

/**
 * Loops simulated baseband Mono or Stereo Left/Right audio buffers through Web Audio API.
 */
export function useEndToEndAudio(options: {
  sampleRateHz: number;
  originalLeft: Float32Array;
  recoveredLeft: Float32Array;
  originalRight?: Float32Array;
  recoveredRight?: Float32Array;
}) {
  const { sampleRateHz, originalLeft, recoveredLeft, originalRight, recoveredRight } = options;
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
        // Ignore already-stopped source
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
        gain.gain.value = 0.35;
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

      const leftSrc = target === 'original' ? originalLeft : recoveredLeft;
      const rightSrc = target === 'original' ? originalRight : recoveredRight;
      const numChannels = rightSrc ? 2 : 1;
      const fs = Math.max(8000, Math.min(96000, sampleRateHz || 44100));
      const len = Math.max(512, leftSrc.length);

      const buf = ctx.createBuffer(numChannels, len, fs);
      const normalize = (arr: Float32Array): Float32Array => {
        let peak = 1e-4;
        for (let i = 0; i < arr.length; i++) {
          const a = Math.abs(arr[i]);
          if (a > peak) peak = a;
        }
        const scale = peak > 0.92 ? 0.92 / peak : Math.min(1.0, 0.85 / Math.max(0.25, peak));
        const out = new Float32Array(len);
        for (let i = 0; i < len; i++) {
          const v = i < arr.length ? arr[i] : 0;
          out[i] = Math.max(-0.98, Math.min(0.98, v * scale));
        }
        return out;
      };

      buf.getChannelData(0).set(normalize(leftSrc));
      if (numChannels === 2 && rightSrc) {
        buf.getChannelData(1).set(normalize(rightSrc));
      }

      const source = ctx.createBufferSource();
      source.buffer = buf;
      source.loop = true;
      source.connect(gainRef.current!);
      source.start();
      srcRef.current = source;
      targetRef.current = target;
      setPlayingTarget(target);
    },
    [originalLeft, originalRight, recoveredLeft, recoveredRight, sampleRateHz],
  );

  // Hot-swap audio buffer cleanly when user tweaks parameters while playing
  useEffect(() => {
    if (targetRef.current) {
      void startBuffer(targetRef.current);
    }
  }, [originalLeft, recoveredLeft, originalRight, recoveredRight, startBuffer]);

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

/**
 * Decodes an uploaded WAV/MP3/OGG file via Web Audio API and downsamples/clips to
 * a clean ~1.6 s segment at 44.1 kHz for immediate modulation through the simulator.
 */
export async function decodeUploadedAudioFile(file: File): Promise<{
  left: Float32Array;
  right: Float32Array;
  fileName: string;
}> {
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const arrayBuf = await file.arrayBuffer();
  const ctx = new AudioCtx();
  try {
    const decoded = await ctx.decodeAudioData(arrayBuf);
    const ch0 = decoded.getChannelData(0);
    const ch1 = decoded.numberOfChannels > 1 ? decoded.getChannelData(1) : ch0;
    const targetCount = 16384;
    const maxSrcSamples = Math.min(ch0.length, Math.floor(decoded.sampleRate * 1.5));
    const left = new Float32Array(targetCount);
    const right = new Float32Array(targetCount);

    let peak = 1e-5;
    for (let i = 0; i < targetCount; i++) {
      const idx = Math.min(ch0.length - 1, Math.floor((i / targetCount) * maxSrcSamples));
      left[i] = ch0[idx];
      right[i] = ch1[idx];
      if (Math.abs(left[i]) > peak) peak = Math.abs(left[i]);
      if (Math.abs(right[i]) > peak) peak = Math.abs(right[i]);
    }
    for (let i = 0; i < targetCount; i++) {
      left[i] /= peak;
      right[i] /= peak;
    }
    return { left, right, fileName: file.name };
  } finally {
    await ctx.close();
  }
}
