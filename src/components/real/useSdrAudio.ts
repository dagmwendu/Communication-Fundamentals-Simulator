import { useCallback, useEffect, useRef, useState } from 'react';
import { createSeededRng } from '../../engine/dsp';
import { demodulateIqToAudioChunk, type SdrModScheme } from '../../engine/rtlSdr';

export interface SdrAudioConfig {
  scheme: SdrModScheme;
  cellularLocked: boolean;
  snrDb: number;
  tuningOffsetHz: number;
  sampleRateHz: number;
  hasCarrier: boolean;
  isLiveHardware: boolean;
  recordedIqBuffer: Uint8Array | null;
}

const RING_SIZE = 96_000;

export function useSdrAudio(config: SdrAudioConfig) {
  const [playing, setPlaying] = useState(false);
  const ctxRef = useRef<AudioContext | null>(null);
  const gainRef = useRef<GainNode | null>(null);
  const procRef = useRef<ScriptProcessorNode | null>(null);
  const playingRef = useRef(playing);
  const cfgRef = useRef(config);
  const idxRef = useRef(0);
  const recCursorRef = useRef(0);
  const rngRef = useRef(createSeededRng(981));

  // Ring buffer for real demodulated IQ audio (Live WebUSB + Recorded .cu8 captures)
  const ringRef = useRef(new Float32Array(RING_SIZE));
  const writePosRef = useRef(0);
  const readPosRef = useRef(0);

  playingRef.current = playing;
  cfgRef.current = config;

  const pushPcmSamples = useCallback((samples: Float32Array) => {
    const ring = ringRef.current;
    let w = writePosRef.current;
    for (let i = 0; i < samples.length; i++) {
      ring[w] = samples[i];
      w = (w + 1) % RING_SIZE;
    }
    writePosRef.current = w;
  }, []);

  const pushLiveIqPacket = useCallback(
    (iqUint8: Uint8Array) => {
      if (!playingRef.current) return;
      const c = cfgRef.current;
      if (c.cellularLocked || c.scheme === 'SPECTRUM_ONLY') return;
      const targetRate = ctxRef.current?.sampleRate ?? 48_000;
      const pcm = demodulateIqToAudioChunk(
        iqUint8,
        c.sampleRateHz,
        c.tuningOffsetHz,
        c.scheme,
        c.cellularLocked,
        targetRate,
      );
      pushPcmSamples(pcm);
    },
    [pushPcmSamples],
  );

  // Immediately stop and clear ring buffer if cellular band becomes active
  useEffect(() => {
    if (config.cellularLocked) {
      readPosRef.current = writePosRef.current;
      ringRef.current.fill(0);
      if (playing) {
        setPlaying(false);
        if (gainRef.current && ctxRef.current) {
          gainRef.current.gain.setTargetAtTime(0, ctxRef.current.currentTime, 0.015);
        }
      }
    }
  }, [config.cellularLocked, playing]);

  // Flush stale ring samples when switching source/capture
  useEffect(() => {
    readPosRef.current = writePosRef.current;
    recCursorRef.current = 0;
  }, [config.recordedIqBuffer, config.isLiveHardware, config.scheme]);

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

  const toggleListen = useCallback(async () => {
    if (cfgRef.current.cellularLocked) return;

    if (playingRef.current) {
      setPlaying(false);
      if (gainRef.current && ctxRef.current) {
        gainRef.current.gain.setTargetAtTime(0, ctxRef.current.currentTime, 0.02);
      }
      return;
    }

    if (typeof window === 'undefined') return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    if (!ctxRef.current) {
      const ctx = new AudioCtx();
      const gain = ctx.createGain();
      gain.gain.value = 0;
      const proc = ctx.createScriptProcessor(2048, 0, 1);

      proc.onaudioprocess = (ev) => {
        const out = ev.outputBuffer.getChannelData(0);
        const fs = ev.outputBuffer.sampleRate;
        const c = cfgRef.current;

        if (!playingRef.current || c.cellularLocked || c.scheme === 'SPECTRUM_ONLY') {
          out.fill(0);
          return;
        }

        // 1. Live RTL-SDR hardware ring buffer playback
        if (c.isLiveHardware) {
          const ring = ringRef.current;
          let r = readPosRef.current;
          const w = writePosRef.current;
          for (let i = 0; i < out.length; i++) {
            if (r !== w) {
              out[i] = ring[r];
              r = (r + 1) % RING_SIZE;
            } else {
              // Subtle underrun fade instead of harsh click
              out[i] = i > 0 ? out[i - 1] * 0.92 : 0;
            }
          }
          readPosRef.current = r;
          return;
        }

        // 2. Recorded .cu8 / .iq / .wav IQ-demodulated playback
        if (c.recordedIqBuffer && c.recordedIqBuffer.length >= 16_384) {
          const buf = c.recordedIqBuffer;
          const ring = ringRef.current;
          // Top up ring buffer with demodulated chunks straight from the .cu8 IQ buffer
          let buffered = (writePosRef.current - readPosRef.current + RING_SIZE) % RING_SIZE;
          let guard = 0;
          while (buffered < out.length * 2 && guard < 8) {
            guard++;
            const iqChunkComplex = 16_384;
            const chunkBytes = iqChunkComplex * 2;
            const totalBytes = buf.length - (buf.length % 2);
            const slice = new Uint8Array(chunkBytes);
            let cur = recCursorRef.current;
            for (let b = 0; b < chunkBytes; b++) {
              slice[b] = buf[(cur + b) % totalBytes];
            }
            recCursorRef.current = (cur + chunkBytes) % totalBytes;
            const pcm = demodulateIqToAudioChunk(
              slice,
              c.sampleRateHz,
              c.tuningOffsetHz,
              c.scheme,
              c.cellularLocked,
              fs,
            );
            let w = writePosRef.current;
            for (let p = 0; p < pcm.length; p++) {
              ring[w] = pcm[p];
              w = (w + 1) % RING_SIZE;
            }
            writePosRef.current = w;
            buffered = (writePosRef.current - readPosRef.current + RING_SIZE) % RING_SIZE;
          }

          let r = readPosRef.current;
          const w = writePosRef.current;
          for (let i = 0; i < out.length; i++) {
            if (r !== w) {
              out[i] = ring[r];
              r = (r + 1) % RING_SIZE;
            } else {
              out[i] = 0;
            }
          }
          readPosRef.current = r;
          return;
        }

        // 3. Simulated fallback audio monitor
        const snrLin = Math.pow(10, Math.max(0, c.snrDb) / 20);
        const noiseScale = c.hasCarrier ? Math.min(0.65, 1.4 / Math.max(1, snrLin)) : 0.55;

        for (let i = 0; i < out.length; i++) {
          const sampleIdx = idxRef.current++;
          const t = sampleIdx / fs;

          let sig = 0;
          if (c.hasCarrier) {
            if (c.scheme === 'FM') {
              const base = Math.abs(c.tuningOffsetHz) > 180_000 ? 330 : 440;
              sig =
                0.5 * Math.cos(2 * Math.PI * base * t) +
                0.3 * Math.cos(2 * Math.PI * (base * 1.25) * t) +
                0.2 * Math.cos(2 * Math.PI * (base * 1.5) * t);
            } else {
              const gate = 0.55 + 0.45 * Math.sin(2 * Math.PI * 2.2 * t);
              sig =
                gate *
                (0.65 * Math.cos(2 * Math.PI * 620 * t) + 0.35 * Math.cos(2 * Math.PI * 1240 * t));
            }
          }

          const u1 = Math.max(1e-9, rngRef.current());
          const u2 = rngRef.current();
          const hiss = noiseScale * Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
          out[i] = Math.tanh((sig + hiss) * 0.42);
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

    readPosRef.current = writePosRef.current;
    setPlaying(true);
    if (gainRef.current && ctxRef.current) {
      gainRef.current.gain.setTargetAtTime(0.32, ctxRef.current.currentTime, 0.02);
    }
  }, []);

  const stop = useCallback(() => {
    setPlaying(false);
    if (gainRef.current && ctxRef.current) {
      gainRef.current.gain.setTargetAtTime(0, ctxRef.current.currentTime, 0.02);
    }
  }, []);

  return { playing, toggleListen, stop, pushLiveIqPacket };
}
