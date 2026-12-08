import { useCallback, useEffect, useRef, useState } from 'react';
import {
  buildSyntheticRfIq,
  demodulateIqToStereoAudio,
  type AmDemodMethod,
  type DeemphasisProfile,
  type SdrModScheme,
  type SdrSourceMode,
  type SyntheticRfGenParams,
} from '../../engine/rtlSdr';

export interface SdrAudioConfig {
  sourceMode: SdrSourceMode;
  liveHasData: boolean;
  scheme: SdrModScheme;
  cellularLocked: boolean;
  sampleRateHz: number;
  tuningOffsetHz: number;
  deemphasisProfile: DeemphasisProfile;
  stereoMode: 'stereo' | 'mono';
  pilotPhaseErrorDeg: number;
  nfmDeviationHz: number;
  amDemodMethod: AmDemodMethod;
  amSyncCarrierErrorHz: number;
  squelchMuted: boolean;
  audioGain: number;
  syntheticGenConfig: Omit<SyntheticRfGenParams, 'frameTick' | 'numComplexSamples'>;
}

const RING_SIZE = 96_000;

export function useSdrAudio(config: SdrAudioConfig) {
  const [playing, setPlaying] = useState(false);
  const [audioClipped, setAudioClipped] = useState(false);
  const [audioRateHz, setAudioRateHz] = useState(48_000);

  const ctxRef = useRef<AudioContext | null>(null);
  const gainRef = useRef<GainNode | null>(null);
  const procRef = useRef<ScriptProcessorNode | null>(null);

  const playingRef = useRef(playing);
  const cfgRef = useRef(config);
  playingRef.current = playing;
  cfgRef.current = config;

  // Dual-channel ring buffers populated purely by demodulateIqToStereoAudio(...)
  const ringLRef = useRef(new Float32Array(RING_SIZE));
  const ringRRef = useRef(new Float32Array(RING_SIZE));
  const writePosRef = useRef(0);
  const readPosRef = useRef(0);
  const synthTickRef = useRef(0);

  const pushStereoChunk = useCallback((left: Float32Array, right: Float32Array, clipped: boolean) => {
    const rL = ringLRef.current;
    const rR = ringRRef.current;
    let w = writePosRef.current;
    const len = Math.min(left.length, right.length);
    for (let i = 0; i < len; i++) {
      rL[w] = left[i];
      rR[w] = right[i];
      w = (w + 1) % RING_SIZE;
    }
    writePosRef.current = w;
    setAudioClipped(clipped);
  }, []);

  // Live hardware I/Q stream audio feeder (WebUSB or Local Bridge)
  const pushLiveIqPacket = useCallback(
    (iqUint8: Uint8Array) => {
      if (!playingRef.current) return;
      const c = cfgRef.current;
      if (c.sourceMode !== 'live' || c.cellularLocked || c.scheme === 'SPECTRUM_ONLY') return;
      const targetRate = ctxRef.current?.sampleRate ?? 48_000;
      const chunk = demodulateIqToStereoAudio(
        iqUint8,
        c.sampleRateHz,
        c.tuningOffsetHz,
        c.scheme,
        c.cellularLocked,
        {
          targetAudioRateHz: targetRate,
          deemphasisProfile: c.deemphasisProfile,
          stereoMode: c.stereoMode,
          pilotPhaseErrorDeg: c.pilotPhaseErrorDeg,
          nfmDeviationHz: c.nfmDeviationHz,
          amDemodMethod: c.amDemodMethod,
          amSyncCarrierErrorHz: c.amSyncCarrierErrorHz,
          audioGain: c.audioGain,
          squelchMuted: c.squelchMuted,
        },
      );
      pushStereoChunk(chunk.left, chunk.right, chunk.clipped);
    },
    [pushStereoChunk],
  );

  // Immediately silence & flush buffers if cellular band is tuned or audio muted
  useEffect(() => {
    if (config.cellularLocked || config.scheme === 'SPECTRUM_ONLY') {
      readPosRef.current = writePosRef.current;
      ringLRef.current.fill(0);
      ringRRef.current.fill(0);
      if (playing) {
        setPlaying(false);
        if (gainRef.current && ctxRef.current) {
          gainRef.current.gain.setTargetAtTime(0, ctxRef.current.currentTime, 0.015);
        }
      }
    }
  }, [config.cellularLocked, config.scheme, playing]);

  // Flush stale buffered audio when changing source mode / scheme
  useEffect(() => {
    readPosRef.current = writePosRef.current;
    ringLRef.current.fill(0);
    ringRRef.current.fill(0);
    setAudioClipped(false);
  }, [config.sourceMode, config.scheme]);

  // Sync output volume dynamically without restarting audio node
  useEffect(() => {
    if (gainRef.current && ctxRef.current && playingRef.current) {
      const targetGain = config.squelchMuted || config.cellularLocked ? 0 : 0.4;
      gainRef.current.gain.setTargetAtTime(targetGain, ctxRef.current.currentTime, 0.02);
    }
  }, [config.squelchMuted, config.cellularLocked, config.audioGain]);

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
    const cur = cfgRef.current;
    if (cur.cellularLocked || cur.scheme === 'SPECTRUM_ONLY') return;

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
      setAudioRateHz(ctx.sampleRate);
      const gain = ctx.createGain();
      gain.gain.value = 0;
      const proc = ctx.createScriptProcessor(2048, 0, 2);

      proc.onaudioprocess = (ev) => {
        const outL = ev.outputBuffer.getChannelData(0);
        const outR = ev.outputBuffer.getChannelData(1);
        const fs = ev.outputBuffer.sampleRate;
        const c = cfgRef.current;

        if (!playingRef.current || c.cellularLocked || c.scheme === 'SPECTRUM_ONLY' || c.squelchMuted) {
          outL.fill(0);
          outR.fill(0);
          return;
        }

        // LIVE mode: ONLY demodulated live hardware I/Q audio; zero fallback audio!
        if (c.sourceMode === 'live') {
          if (!c.liveHasData) {
            outL.fill(0);
            outR.fill(0);
            return;
          }
          const rL = ringLRef.current;
          const rR = ringRRef.current;
          let r = readPosRef.current;
          const w = writePosRef.current;
          for (let i = 0; i < outL.length; i++) {
            if (r !== w) {
              outL[i] = rL[r];
              outR[i] = rR[r];
              r = (r + 1) % RING_SIZE;
            } else {
              outL[i] = i > 0 ? outL[i - 1] * 0.92 : 0;
              outR[i] = i > 0 ? outR[i - 1] * 0.92 : 0;
            }
          }
          readPosRef.current = r;
          return;
        }

        // SYNTHETIC mode: top up stereo ring from the SAME I/Q demodulator pipeline
        let buffered = (writePosRef.current - readPosRef.current + RING_SIZE) % RING_SIZE;
        let guard = 0;
        while (buffered < outL.length * 2 && guard < 4) {
          guard++;
          const iqComplexCount = Math.max(4096, Math.round(c.sampleRateHz * (outL.length / fs)));
          // Cap per chunk for smooth CPU load while keeping integer sample block
          const cappedComplex = Math.min(32_768, Math.max(4096, iqComplexCount));
          const tick = synthTickRef.current++;
          const synthOut = buildSyntheticRfIq({
            ...c.syntheticGenConfig,
            frameTick: tick,
            numComplexSamples: cappedComplex,
          });
          const chunk = demodulateIqToStereoAudio(
            synthOut.iqUint8,
            c.sampleRateHz,
            c.tuningOffsetHz,
            c.scheme,
            c.cellularLocked,
            {
              targetAudioRateHz: fs,
              deemphasisProfile: c.deemphasisProfile,
              stereoMode: c.stereoMode,
              pilotPhaseErrorDeg: c.pilotPhaseErrorDeg,
              nfmDeviationHz: c.nfmDeviationHz,
              amDemodMethod: c.amDemodMethod,
              amSyncCarrierErrorHz: c.amSyncCarrierErrorHz,
              audioGain: c.audioGain,
              squelchMuted: c.squelchMuted,
            },
          );
          const rL = ringLRef.current;
          const rR = ringRRef.current;
          let w = writePosRef.current;
          for (let p = 0; p < chunk.left.length; p++) {
            rL[w] = chunk.left[p];
            rR[w] = chunk.right[p];
            w = (w + 1) % RING_SIZE;
          }
          writePosRef.current = w;
          setAudioClipped(chunk.clipped);
          buffered = (writePosRef.current - readPosRef.current + RING_SIZE) % RING_SIZE;
        }

        const rL = ringLRef.current;
        const rR = ringRRef.current;
        let r = readPosRef.current;
        const w = writePosRef.current;
        for (let i = 0; i < outL.length; i++) {
          if (r !== w) {
            outL[i] = rL[r];
            outR[i] = rR[r];
            r = (r + 1) % RING_SIZE;
          } else {
            outL[i] = 0;
            outR[i] = 0;
          }
        }
        readPosRef.current = r;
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
      gainRef.current.gain.setTargetAtTime(0.4, ctxRef.current.currentTime, 0.02);
    }
  }, []);

  const stop = useCallback(() => {
    setPlaying(false);
    if (gainRef.current && ctxRef.current) {
      gainRef.current.gain.setTargetAtTime(0, ctxRef.current.currentTime, 0.02);
    }
  }, []);

  return {
    playing,
    audioClipped,
    audioRateHz,
    toggleListen,
    stop,
    pushLiveIqPacket,
  };
}
