import { useCallback, useEffect, useRef, useState } from 'react';
import type { AmSourceKind } from '../../engine/amplitudeModulation';
import { createSeededRng } from '../../engine/dsp';
import {
  createBiquadLowpass,
  createHilbertShiftProcessor,
  sampleLinear,
  stepBiquad,
  stepHilbertShift,
  updateBiquadLowpass,
  type WholeSystemScheme,
} from '../../engine/wholeSystem';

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
  /** When true, reads live audio samples from the microphone input stream instead of a file/tone. */
  useMicInput?: boolean;
}

export type SyncMonitorMode = 'stereo-split' | 'summed';

const MIC_RING_LEN = 8192;

/** Map normalized channel BW [0.2 .. 1.0] to realistic receiver audio cutoff [450 Hz .. 7500 Hz]. */
function computeAudioCutoffHz(bwFactor: number): number {
  const f = Math.max(0.15, Math.min(1.0, bwFactor || 1.0));
  return 450 * Math.pow(7500 / 450, (f - 0.15) / 0.85);
}

export function useDualAudioPlayer(config: DualAudioConfig) {
  const [origPlaying, setOrigPlaying] = useState(false);
  const [recPlaying, setRecPlaying] = useState(false);
  const [syncEnabled, setSyncEnabled] = useState(false);
  const [monitorMode, setMonitorMode] = useState<SyncMonitorMode>('stereo-split');
  const [micActive, setMicActive] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const [audioCtxError, setAudioCtxError] = useState<string | null>(null);
  const [sampleRateHz, setSampleRateHz] = useState(48000);

  const ctxRef = useRef<AudioContext | null>(null);
  const gainRef = useRef<GainNode | null>(null);
  const procRef = useRef<ScriptProcessorNode | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const micSourceRef = useRef<MediaStreamAudioSourceNode | null>(null);

  const origPlayingRef = useRef(origPlaying);
  const recPlayingRef = useRef(recPlaying);
  const syncRef = useRef(syncEnabled);
  const modeRef = useRef(monitorMode);
  const micActiveRef = useRef(micActive);
  const cfgRef = useRef(config);

  const origCursorRef = useRef(0);
  const recCursorRef = useRef(0);
  const rngRef = useRef(createSeededRng(2026));
  const lastPrevRecRef = useRef(0);
  const levelPeakRef = useRef(0);

  // Sample-rate-aware Butterworth biquad LPFs (signal + noise both band-limited to receiver BW)
  const sigLpfRef = useRef(createBiquadLowpass(48000, 6800));
  const noiseLpfRef = useRef(createBiquadLowpass(48000, 6800));
  const hilbertRef = useRef(createHilbertShiftProcessor(47));

  // Ring buffer capturing the most recent live mic audio for oscilloscope display
  const micRingRef = useRef<Float32Array>(new Float32Array(MIC_RING_LEN));
  const micWriteRef = useRef(0);

  origPlayingRef.current = origPlaying;
  recPlayingRef.current = recPlaying;
  syncRef.current = syncEnabled;
  modeRef.current = monitorMode;
  micActiveRef.current = micActive;
  cfgRef.current = config;

  // Reset cursors & filter state whenever the loaded audio buffer changes
  useEffect(() => {
    origCursorRef.current = 0;
    recCursorRef.current = 0;
    lastPrevRecRef.current = 0;
    sigLpfRef.current.z1 = 0;
    sigLpfRef.current.z2 = 0;
    noiseLpfRef.current.z1 = 0;
    noiseLpfRef.current.z2 = 0;
  }, [config.customAudioBuffer]);

  const stopMicTracks = useCallback(() => {
    if (micSourceRef.current) {
      try {
        micSourceRef.current.disconnect();
      } catch {
        // Ignore disconnect errors on already torn-down nodes
      }
      micSourceRef.current = null;
    }
    if (micStreamRef.current) {
      for (const track of micStreamRef.current.getTracks()) {
        track.stop();
      }
      micStreamRef.current = null;
    }
    setMicActive(false);
  }, []);

  useEffect(() => {
    return () => {
      stopMicTracks();
      if (procRef.current) {
        procRef.current.onaudioprocess = null;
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
  }, [stopMicTracks]);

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
      const srcFs = Math.max(4000, c.customSampleRate || fs);
      const pos = sampleIdx * (srcFs / fs);
      return sampleLinear(c.customAudioBuffer, pos, true) * amp;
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
    if (!AudioCtx) {
      setAudioCtxError('Web Audio API is not supported in this browser.');
      return false;
    }

    setAudioCtxError(null);
    if (!ctxRef.current) {
      const ctx = new AudioCtx();
      setSampleRateHz(ctx.sampleRate);
      const gain = ctx.createGain();
      gain.gain.value = 0;
      const proc = ctx.createScriptProcessor(2048, 1, 2);

      proc.onaudioprocess = (ev) => {
        const micIn = ev.inputBuffer.numberOfChannels > 0 ? ev.inputBuffer.getChannelData(0) : null;
        const outL = ev.outputBuffer.getChannelData(0);
        const outR = ev.outputBuffer.getChannelData(1);
        const fs = ev.outputBuffer.sampleRate;
        const playO = origPlayingRef.current;
        const playR = recPlayingRef.current;
        const c = cfgRef.current;
        const usingMic = !!c.useMicInput && micActiveRef.current && micIn !== null;

        // Always keep live mic ring buffer fresh when mic is active so plots animate live
        if (usingMic && micIn) {
          const ring = micRingRef.current;
          let w = micWriteRef.current;
          for (let i = 0; i < micIn.length; i++) {
            ring[w] = micIn[i];
            w = (w + 1) % MIC_RING_LEN;
          }
          micWriteRef.current = w;
        }

        if (!playO && !playR) {
          outL.fill(0);
          outR.fill(0);
          levelPeakRef.current *= 0.85;
          return;
        }

        const atten = Math.pow(10, -(c.attenuationDb || 0) / 20);
        const effNoiseScale = (c.noiseRmsV || 0) / Math.max(0.08, atten);
        const cutoffHz = computeAudioCutoffHz(c.channelBwFactor);
        updateBiquadLowpass(sigLpfRef.current, fs, cutoffHz);
        updateBiquadLowpass(noiseLpfRef.current, fs, cutoffHz);

        const sigPowApprox = c.scheme === 'AM' ? 0.55 : c.scheme === 'FM' ? 0.5 : 0.25;
        const cnrDb =
          10 *
          Math.log10(
            (sigPowApprox * atten * atten) / Math.max(1e-8, (c.noiseRmsV || 1e-4) ** 2),
          );

        const isRealAudio = usingMic || (c.sourceKind === 'audio-file' && !!c.customAudioBuffer?.length);
        const fShift = c.scheme === 'SSB' ? c.ssbLoOffsetHz : 0;
        let blockPeak = 0;

        for (let i = 0; i < outL.length; i++) {
          let origVal = 0;
          if (playO) {
            if (usingMic && micIn) {
              origVal = Math.tanh(micIn[i] * 1.4);
            } else {
              const idxO = origCursorRef.current++;
              origVal = Math.tanh(evalBaseSignal(c, idxO, fs, 0) * 0.75);
            }
          }

          let recVal = 0;
          if (playR) {
            let rawRec: number;
            if (usingMic && micIn) {
              rawRec = micIn[i] * 1.65;
              if (c.scheme === 'SSB') {
                rawRec = stepHilbertShift(hilbertRef.current, rawRec, fs, fShift);
              }
            } else {
              const idxR = syncRef.current && playO ? origCursorRef.current - 1 : recCursorRef.current++;
              if (syncRef.current && playO) recCursorRef.current = origCursorRef.current;

              if (c.sourceKind === 'audio-file' && c.customAudioBuffer && c.customAudioBuffer.length > 0) {
                rawRec = evalBaseSignal(c, idxR, fs, 0);
                if (c.scheme === 'SSB') {
                  rawRec = stepHilbertShift(hilbertRef.current, rawRec, fs, fShift);
                }
              } else {
                rawRec = evalBaseSignal(c, idxR, fs, fShift);
              }
            }

            if (c.scheme === 'AM' && c.amModIndex > 1.0) {
              // Overmodulation folds negative envelope swings upward
              const env = 1 + c.amModIndex * (rawRec / Math.max(0.2, c.messageAmpV));
              rawRec = ((Math.abs(env) - 1) / c.amModIndex) * c.messageAmpV;
            } else if (c.scheme === 'DSB-SC') {
              rawRec *= Math.cos((c.dsbPhaseErrDeg * Math.PI) / 180);
            } else if (c.scheme === 'VSB' && Math.abs(c.vsbSymmetrySkew) > 0.01) {
              // Asymmetric vestige slope introduces high-frequency quadrature edge ghosting
              const deriv = rawRec - lastPrevRecRef.current;
              lastPrevRecRef.current = rawRec;
              rawRec += c.vsbSymmetrySkew * 0.85 * deriv;
            } else {
              lastPrevRecRef.current = rawRec;
            }

            // Sample-rate-aware Butterworth LPF for recovered signal
            rawRec = stepBiquad(sigLpfRef.current, rawRec);

            // Band-limited additive receiver noise (avoids harsh 24 kHz raw white static hiss)
            let noise = 0;
            if (effNoiseScale > 1e-4) {
              const u1 = Math.max(1e-9, rngRef.current());
              const u2 = rngRef.current();
              const g = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
              const fmDiv = c.scheme === 'FM' ? Math.max(1, 1.55 * c.fmBeta) : 1;
              const rawNoise = (effNoiseScale * (isRealAudio ? 0.38 : 0.42) * g) / fmDiv;
              noise = stepBiquad(noiseLpfRef.current, rawNoise);
            }

            // FM threshold clicks below ~11.5 dB CNR
            let click = 0;
            if (c.scheme === 'FM' && c.noiseRmsV > 1e-4 && cnrDb < 11.5) {
              const pClick = Math.min(0.025, 0.0018 * Math.exp((11.5 - cnrDb) * 0.32));
              if (rngRef.current() < pClick) {
                click = (rngRef.current() > 0.5 ? 1 : -1) * 0.9;
              }
            }

            recVal = Math.tanh((rawRec + noise + click) * 0.75);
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

          const ap = Math.max(Math.abs(outL[i]), Math.abs(outR[i]));
          if (ap > blockPeak) blockPeak = ap;
        }

        levelPeakRef.current = Math.max(blockPeak, levelPeakRef.current * 0.75);
      };

      proc.connect(gain);
      gain.connect(ctx.destination);
      ctxRef.current = ctx;
      gainRef.current = gain;
      procRef.current = proc;
    }

    if (ctxRef.current.state === 'suspended') {
      try {
        await ctxRef.current.resume();
      } catch {
        setAudioCtxError('Browser blocked audio playback. Click Play again to resume.');
        return false;
      }
    }
    return true;
  }, []);

  const updateOutputGain = useCallback((nextO: boolean, nextR: boolean) => {
    if (gainRef.current && ctxRef.current) {
      const target = nextO || nextR ? (micActiveRef.current ? 0.25 : 0.42) : 0;
      gainRef.current.gain.setTargetAtTime(target, ctxRef.current.currentTime, 0.025);
    }
  }, []);

  const startMic = useCallback(async () => {
    setMicError(null);
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setMicError('Live microphone capture is unavailable in this browser or context (requires HTTPS/localhost).');
      return false;
    }
    const ok = await ensureContext();
    if (!ok || !ctxRef.current || !procRef.current) return false;
    try {
      stopMicTracks();
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      const src = ctxRef.current.createMediaStreamSource(stream);
      src.connect(procRef.current);
      micStreamRef.current = stream;
      micSourceRef.current = src;
      setMicActive(true);
      setRecPlaying(true);
      setOrigPlaying(false);
      updateOutputGain(false, true);
      return true;
    } catch (err) {
      const msg =
        err instanceof Error && err.name === 'NotAllowedError'
          ? 'Microphone permission was denied. Allow mic access in your browser to stream live voice.'
          : 'Could not open microphone device. Check that a mic is connected and not in use.';
      setMicError(msg);
      return false;
    }
  }, [ensureContext, stopMicTracks, updateOutputGain]);

  const stopMic = useCallback(() => {
    stopMicTracks();
    setOrigPlaying(false);
    setRecPlaying(false);
    updateOutputGain(false, false);
  }, [stopMicTracks, updateOutputGain]);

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

  const seekToSec = useCallback((sec: number) => {
    const fs = ctxRef.current?.sampleRate ?? sampleRateHz;
    const targetSample = Math.max(0, Math.round(sec * fs));
    origCursorRef.current = targetSample;
    recCursorRef.current = targetSample;
  }, [sampleRateHz]);

  const getPlaybackPositionSec = useCallback((): number => {
    const fs = ctxRef.current?.sampleRate ?? sampleRateHz;
    const cur = origPlayingRef.current
      ? origCursorRef.current
      : recPlayingRef.current
      ? recCursorRef.current
      : origCursorRef.current;
    const bufLen = cfgRef.current.customAudioBuffer?.length;
    const bufFs = cfgRef.current.customSampleRate;
    if (bufLen && bufFs && bufFs > 0) {
      const durSec = bufLen / bufFs;
      return durSec > 0 ? (cur / fs) % durSec : 0;
    }
    return cur / fs;
  }, [sampleRateHz]);

  const getLevelPeak = useCallback(() => levelPeakRef.current, []);

  const getMicSnapshot = useCallback((length = 4096): Float32Array => {
    const out = new Float32Array(Math.min(length, MIC_RING_LEN));
    const ring = micRingRef.current;
    const start = (micWriteRef.current - out.length + MIC_RING_LEN) % MIC_RING_LEN;
    for (let i = 0; i < out.length; i++) {
      out[i] = ring[(start + i) % MIC_RING_LEN];
    }
    return out;
  }, []);

  return {
    origPlaying,
    recPlaying,
    syncEnabled,
    monitorMode,
    setMonitorMode,
    micActive,
    micError,
    audioCtxError,
    sampleRateHz,
    startMic,
    stopMic,
    toggleOriginal,
    toggleRecovered,
    toggleSync,
    pauseAll,
    seekToSec,
    getPlaybackPositionSec,
    getLevelPeak,
    getMicSnapshot,
  };
}
