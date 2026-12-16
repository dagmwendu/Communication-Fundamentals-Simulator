/**
 * Dedicated DSP Web Worker for the Flexible RTL-SDR Laboratory.
 * Runs binary validation, live front-end architectures, shared 10-stage WBFM
 * demodulation, and STFT waterfall / audio spectrogram computations off the UI thread.
 */
import {
  computeAudioSpectrogramFrames,
  computeWaterfallFrames,
  decodeIqb2BinaryFrame,
  runLiveFrontEnd,
  runSharedWbfmReceiver,
  validateAndParseCFile,
  type CFileValidationResult,
  type FirWindowKind,
  type LiveFrontEndConfig,
  type LiveFrontEndResult,
  type NormalizedIqBuffer,
  type SpectrogramMatrix,
  type WbfmConfig,
  type WbfmPipelineResult,
} from './rtlSdrLab';

export type LabWorkerRequest =
  | {
      type: 'validate_and_process_cfile';
      requestId: number;
      buffer: ArrayBuffer;
      contentType?: string | null;
      recordedSampleRateHz: number;
      centerFreqHz: number;
      originalCaptureRateHz: number;
      decimationApplied: number;
      expectedSha256?: string | null;
      wbfm: WbfmConfig;
      waterfallFftSize: number;
      waterfallOverlap: number;
      waterfallWindow: FirWindowKind;
    }
  | {
      type: 'reprocess_iq';
      requestId: number;
      source: 'recorded' | 'live';
      i: Float32Array;
      q: Float32Array;
      sampleRateHz: number;
      centerFreqHz: number;
      originalCaptureRateHz?: number;
      decimationApplied?: number;
      wbfm: WbfmConfig;
      waterfallFftSize: number;
      waterfallOverlap: number;
      waterfallWindow: FirWindowKind;
    }
  | {
      type: 'process_live_frame';
      requestId: number;
      buffer: ArrayBuffer;
      frontEnd: LiveFrontEndConfig;
      wbfm: WbfmConfig;
      waterfallFftSize: number;
      waterfallOverlap: number;
      waterfallWindow: FirWindowKind;
    };

export type LabWorkerResponse =
  | {
      type: 'cfile_result';
      requestId: number;
      validation: Omit<CFileValidationResult, 'i' | 'q'>;
      iqSampleRateHz?: number;
      iqCenterFreqHz?: number;
      i?: Float32Array;
      q?: Float32Array;
      wbfm?: WbfmPipelineResult;
      rfWaterfall?: SpectrogramMatrix;
      audioSpectrogram?: SpectrogramMatrix;
    }
  | {
      type: 'live_result';
      requestId: number;
      frameMeta: {
        seq: number;
        sampleRateHz: number;
        centerFreqHz: number;
        chunkSamples: number;
        droppedTotal: number;
        overflow: boolean;
        clipping: boolean;
        directSampling: boolean;
        configChanged: boolean;
        configId: number;
      };
      frontEnd: LiveFrontEndResult;
      wbfm: WbfmPipelineResult;
      rfWaterfall: SpectrogramMatrix;
      audioSpectrogram: SpectrogramMatrix;
    }
  | {
      type: 'error';
      requestId: number;
      message: string;
    };

const ctx = self as unknown as {
  onmessage: ((ev: MessageEvent<LabWorkerRequest>) => void) | null;
  postMessage: (msg: LabWorkerResponse) => void;
};

ctx.onmessage = (ev: MessageEvent<LabWorkerRequest>) => {
  const msg = ev.data;
  try {
    if (msg.type === 'validate_and_process_cfile') {
      const res = validateAndParseCFile(msg.buffer, msg.recordedSampleRateHz, {
        contentType: msg.contentType,
        expectedSha256: msg.expectedSha256,
        computeHash: true,
      });
      if (!res.ok || !res.i || !res.q) {
        ctx.postMessage({
          type: 'cfile_result',
          requestId: msg.requestId,
          validation: { ok: false, error: res.error, warnings: res.warnings },
        });
        return;
      }

      // Limit processing slice if huge file (> 12s @ 240 kS/s) while keeping full file validation stats
      const maxProcSamples = Math.min(res.i.length, Math.round(msg.recordedSampleRateHz * 12));
      const procI = maxProcSamples < res.i.length ? res.i.subarray(0, maxProcSamples) : res.i;
      const procQ = maxProcSamples < res.q.length ? res.q.subarray(0, maxProcSamples) : res.q;
      const warnings = [...res.warnings];
      if (maxProcSamples < res.i.length) {
        warnings.push(
          `File contains ${res.i.length.toLocaleString()} samples; first ${(maxProcSamples / msg.recordedSampleRateHz).toFixed(1)} s processed in memory for interactive responsiveness.`,
        );
      }

      const normIq: NormalizedIqBuffer = {
        source: 'recorded',
        i: procI,
        q: procQ,
        sampleRateHz: msg.recordedSampleRateHz,
        centerFreqHz: msg.centerFreqHz,
        alreadyChannelFiltered: true,
        alreadyDecimated: true,
        originalCaptureRateHz: msg.originalCaptureRateHz,
        decimationApplied: msg.decimationApplied,
        warnings,
      };

      const wbfm = runSharedWbfmReceiver(normIq, msg.wbfm);
      const rfWaterfall = computeWaterfallFrames(
        procI,
        procQ,
        msg.recordedSampleRateHz,
        msg.waterfallFftSize,
        msg.waterfallOverlap,
        msg.waterfallWindow,
        140,
        0,
      );
      const audioSpectrogram = computeAudioSpectrogramFrames(
        wbfm.audio.mono,
        wbfm.audio.sampleRateHz,
        512,
        0.5,
        140,
        Math.min(20_000, wbfm.audio.sampleRateHz / 2),
      );

      ctx.postMessage({
        type: 'cfile_result',
        requestId: msg.requestId,
        validation: { ok: true, warnings, stats: res.stats },
        iqSampleRateHz: msg.recordedSampleRateHz,
        iqCenterFreqHz: msg.centerFreqHz,
        i: procI,
        q: procQ,
        wbfm,
        rfWaterfall,
        audioSpectrogram,
      });
      return;
    }

    if (msg.type === 'reprocess_iq') {
      const normIq: NormalizedIqBuffer = {
        source: msg.source,
        i: msg.i,
        q: msg.q,
        sampleRateHz: msg.sampleRateHz,
        centerFreqHz: msg.centerFreqHz,
        alreadyChannelFiltered: true,
        alreadyDecimated: true,
        originalCaptureRateHz: msg.originalCaptureRateHz,
        decimationApplied: msg.decimationApplied,
        warnings: [],
      };
      const wbfm = runSharedWbfmReceiver(normIq, msg.wbfm);
      const rfWaterfall = computeWaterfallFrames(
        msg.i,
        msg.q,
        msg.sampleRateHz,
        msg.waterfallFftSize,
        msg.waterfallOverlap,
        msg.waterfallWindow,
        140,
        0,
      );
      const audioSpectrogram = computeAudioSpectrogramFrames(
        wbfm.audio.mono,
        wbfm.audio.sampleRateHz,
        512,
        0.5,
        140,
        Math.min(20_000, wbfm.audio.sampleRateHz / 2),
      );
      ctx.postMessage({
        type: 'cfile_result',
        requestId: msg.requestId,
        validation: { ok: true, warnings: [] },
        wbfm,
        rfWaterfall,
        audioSpectrogram,
      });
      return;
    }

    if (msg.type === 'process_live_frame') {
      const frame = decodeIqb2BinaryFrame(msg.buffer);
      const frontEnd = runLiveFrontEnd(frame.i, frame.q, frame.sampleRateHz, {
        ...msg.frontEnd,
        centerFreqHz: frame.centerFreqHz,
        sampleRateHz: frame.sampleRateHz,
      });
      const wbfm = runSharedWbfmReceiver(frontEnd.iq, msg.wbfm);
      const rfWaterfall = computeWaterfallFrames(
        frame.i,
        frame.q,
        frame.sampleRateHz,
        msg.waterfallFftSize,
        msg.waterfallOverlap,
        msg.waterfallWindow,
        48,
        0,
      );
      const audioSpectrogram = computeAudioSpectrogramFrames(
        wbfm.audio.mono,
        wbfm.audio.sampleRateHz,
        256,
        0.5,
        48,
        Math.min(20_000, wbfm.audio.sampleRateHz / 2),
      );

      ctx.postMessage({
        type: 'live_result',
        requestId: msg.requestId,
        frameMeta: {
          seq: frame.seq,
          sampleRateHz: frame.sampleRateHz,
          centerFreqHz: frame.centerFreqHz,
          chunkSamples: frame.chunkSamples,
          droppedTotal: frame.droppedTotal,
          overflow: frame.overflow,
          clipping: frame.clipping,
          directSampling: frame.directSampling,
          configChanged: frame.configChanged,
          configId: frame.configId,
        },
        frontEnd,
        wbfm,
        rfWaterfall,
        audioSpectrogram,
      });
    }
  } catch (err) {
    ctx.postMessage({
      type: 'error',
      requestId: msg.requestId,
      message: err instanceof Error ? err.message : String(err),
    });
  }
};
