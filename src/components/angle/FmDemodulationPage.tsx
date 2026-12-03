import { useEffect, useMemo, useState } from 'react';
import { Pause, Play, RotateCw } from 'lucide-react';
import {
  computeStageSpectrum,
  type AmSourceKind,
} from '../../engine/amplitudeModulation';
import {
  evaluateFmDemodulationChain,
  type AngleMode,
  type FmDemodMethod,
} from '../../engine/angleModulation';
import { useSimulatorStore } from '../../store/useSimulatorStore';
import { BlockFlowExplorer, type BlockFlowNode } from '../am/BlockFlowExplorer';
import { SignalSourceCard } from '../am/SignalSourceCard';
import { useChainAudio } from '../am/useChainAudio';
import { PageTemplate, type ReadoutItem } from '../PageTemplate';
import {
  OriginalVsRecoveredPlot,
  TheoryCurvePlot,
} from '../plots';

export function FmDemodulationPage() {
  const resetCounter = useSimulatorStore((s) => s.resetCounter);
  const linkChannelSync = useSimulatorStore((s) => s.linkChannelSync);

  const [sourceKind, setSourceKind] = useState<AmSourceKind>('sinusoid');
  const [activeMethod, setActiveMethod] = useState<FmDemodMethod>('discriminator');
  const [demodAngleMode, setDemodAngleMode] = useState<AngleMode>('fm');
  const [limiterEnabled, setLimiterEnabled] = useState(true);
  const [amFadingPct, setAmFadingPct] = useState(28);
  const [messageFreqHz, setMessageFreqHz] = useState(160);
  const [messageAmpV, setMessageAmpV] = useState(1.0);
  const [carrierAmpV] = useState(1.5);
  const [carrierHz, setCarrierHz] = useState(4200);
  const [peakDevHz, setPeakDevHz] = useState(480);
  const [pllBandwidthHz, setPllBandwidthHz] = useState(640);
  const [pllKvScale, setPllKvScale] = useState(1.0);
  const [attenuationDb, setAttenuationDb] = useState(() => linkChannelSync?.attenuationDb ?? 2.0);
  const [noiseRmsV, setNoiseRmsV] = useState(() => linkChannelSync?.noiseRmsV ?? 0.05);
  const [pllAnimating, setPllAnimating] = useState(false);
  const [pllProgress, setPllProgress] = useState(1.0);
  const [customAudio, setCustomAudio] = useState<{
    samples: Float32Array;
    sampleRate: number;
    name: string;
  } | null>(null);

  const handleReset = () => {
    setSourceKind('sinusoid');
    setActiveMethod('discriminator');
    setDemodAngleMode('fm');
    setLimiterEnabled(true);
    setAmFadingPct(28);
    setMessageFreqHz(160);
    setMessageAmpV(1.0);
    setCarrierHz(4200);
    setPeakDevHz(480);
    setPllBandwidthHz(640);
    setPllKvScale(1.0);
    setAttenuationDb(2.0);
    setNoiseRmsV(0.05);
    setPllAnimating(false);
    setPllProgress(1.0);
  };

  useEffect(() => {
    if (resetCounter > 0) handleReset();
  }, [resetCounter]);

  useEffect(() => {
    if (!linkChannelSync) return;
    setAttenuationDb(linkChannelSync.attenuationDb);
    setNoiseRmsV(linkChannelSync.noiseRmsV);
  }, [linkChannelSync]);

  useEffect(() => {
    if (!pllAnimating) return;
    const id = window.setInterval(() => {
      setPllProgress((prev) => {
        const next = prev + 0.035;
        if (next >= 1) {
          setPllAnimating(false);
          return 1;
        }
        return next;
      });
    }, 55);
    return () => window.clearInterval(id);
  }, [pllAnimating]);

  const simData = useMemo(() => {
    return evaluateFmDemodulationChain({
      sourceKind,
      activeMethod,
      demodAngleMode,
      limiterEnabled,
      amFadingPct,
      messageFreqHz,
      messageAmpV,
      carrierAmpV,
      carrierHz,
      peakDevHz,
      pllBandwidthHz,
      pllKvScale,
      attenuationDb,
      noiseRmsV,
      customAudioSamples: customAudio?.samples ?? null,
    });
  }, [
    sourceKind,
    activeMethod,
    demodAngleMode,
    limiterEnabled,
    amFadingPct,
    messageFreqHz,
    messageAmpV,
    carrierAmpV,
    carrierHz,
    peakDevHz,
    pllBandwidthHz,
    pllKvScale,
    attenuationDb,
    noiseRmsV,
    customAudio,
  ]);

  const activeErrPct =
    activeMethod === 'slope'
      ? simData.slopeErrorPct
      : activeMethod === 'discriminator'
      ? simData.discriminatorErrorPct
      : simData.pllErrorPct;

  const { playingTarget, togglePlay } = useChainAudio({
    sourceKind,
    messageFreqHz,
    messageAmpV,
    attenuationDb,
    noiseRmsV:
      (activeMethod === 'slope' ? noiseRmsV * 1.5 : noiseRmsV * 0.45) +
      (!limiterEnabled ? (amFadingPct / 100) * 0.12 : 0),
    clippingSeverity: activeErrPct > 22 ? (activeErrPct - 22) / 55 : 0,
    customAudioBuffer: customAudio?.samples ?? null,
    customSampleRate: customAudio?.sampleRate,
  });

  const pllSlice = useMemo(() => {
    const count = Math.max(2, Math.round(pllProgress * simData.pllTimeMs.length));
    return {
      t: simData.pllTimeMs.slice(0, count),
      phi1: simData.pllPhi1Deg.slice(0, count),
      phi2: simData.pllPhi2Deg.slice(0, count),
      err: simData.pllPhaseErrDeg.slice(0, count),
      lastErr: simData.pllPhaseErrDeg[count - 1] ?? 0,
    };
  }, [pllProgress, simData]);

  // Intermediate spectra for every demodulator block
  const specs = useMemo(() => {
    const sr = simData.sampleRateHz;
    return {
      msg: computeStageSpectrum(simData.messageSamples, sr),
      txFm: computeStageSpectrum(simData.txFmSamples, sr),
      noisyRx: computeStageSpectrum(simData.noisyRfSamples, sr),
      clipped: computeStageSpectrum(simData.hardClippedRfSamples, sr),
      limBpf: computeStageSpectrum(simData.limiterBpfSamples, sr),
      fmToAm: computeStageSpectrum(simData.fmToAmConvSamples, sr),
      pllVco: computeStageSpectrum(simData.pllVcoSamples, sr),
      pllPd: computeStageSpectrum(simData.pllPhaseDetectorSamples, sr),
      pllLpf: computeStageSpectrum(simData.pllLoopLpfSamples, sr),
      out: computeStageSpectrum(simData.activeRecovered, sr),
    };
  }, [simData]);

  const rfSliceCount = Math.min(
    simData.timeAxisSec.length,
    Math.round(simData.sampleRateHz * 0.0075),
  );
  const fullSliceCount = Math.min(simData.timeAxisSec.length, 1100);
  const maxBandSpecHz = carrierHz + Math.max(2000, simData.carsonBwHz * 0.8);

  const blocks: BlockFlowNode[] = useMemo(() => {
    const limFrontEndSamples = limiterEnabled
      ? simData.hardClippedRfSamples
      : simData.noisyRfSamples;
    const bpfFrontEndSamples = limiterEnabled
      ? simData.limiterBpfSamples
      : simData.noisyRfSamples;

    const frontBlocks: BlockFlowNode[] = [
      {
        id: 'demod-rx',
        section: 'channel',
        diagramTitle: 'Block 1 · Rx r(t)',
        diagramSymbol: `AM ${amFadingPct}% + n`,
        outputWireLabel: 'r(t)',
        blockTitle: 'Noisy & Fading Channel Input r(t) (Before Limiter)',
        ioSummary: `Transmitted ${demodAngleMode.toUpperCase()} wave → −${attenuationDb.toFixed(1)} dB, AM interference ${amFadingPct}%, noise σn=${noiseRmsV.toFixed(2)} V`,
        explanation:
          'Channel fading, multipath interference, and additive noise corrupt the amplitude envelope of the incoming FM/PM wave, even though the message only lives in its zero crossings.',
        liveEffectNote:
          amFadingPct > 5
            ? `Observe ${amFadingPct}% amplitude modulation riding on top of r(t) compared to the dashed constant-envelope TX reference.`
            : 'Adjust AM fading % above zero to inject realistic envelope interference before the limiter.',
        statusLabel: amFadingPct > 10 ? `AM ripple ${amFadingPct}%` : 'Clean envelope',
        statusTone: amFadingPct > 10 ? 'warning' : 'nominal',
        formulaTex: `r(t) = A_c[1+m_{\\text{AM}}(t)]\\cos\\!\\big(2\\pi f_c t + \\phi_1(t)\\big) + n(t)`,
        timeAxisSec: simData.timeAxisSec,
        timeTraces: [
          { label: 'Corrupted Rx r(t)', role: 'noise', samples: simData.noisyRfSamples },
          { label: 'Clean TX Wave', role: 'theory', samples: simData.txFmSamples, dashed: true },
        ],
        rfSliceCount,
        basebandSliceCount: fullSliceCount,
        defaultZoom: 'baseband',
        timePlotTitle: 'Noisy Input r(t)',
        specPlotTitle: 'Rx Band |R(f)|',
        freqHz: specs.noisyRx.freqHz,
        specTraces: [
          { label: '|R(f)|', role: 'noise', magValues: specs.noisyRx.magV },
          { label: '|TX(f)|', role: 'theory', magValues: specs.txFm.magV, dashed: true },
        ],
        specMinFreqHz: Math.max(0, carrierHz - 2200),
        specMaxFreqHz: maxBandSpecHz,
      },
      {
        id: 'demod-lim',
        section: 'demodulator',
        diagramTitle: 'Block 2 · Limiter',
        diagramSymbol: limiterEnabled ? 'Hard ±Ac' : 'BYPASSED',
        outputWireLabel: 'v_lim(t)',
        blockTitle: limiterEnabled
          ? 'Hard Limiter (±Ac Clipper Preserving Zero Crossings → Odd Harmonics)'
          : 'Hard Limiter Bypassed (AM Ripple Leaks Downstream!)',
        ioSummary: limiterEnabled
          ? `Clips r(t) flat to ±${carrierAmpV.toFixed(2)} V → Preserves zero crossings, spawns 3fc (${carrierHz * 3} Hz)`
          : 'Switch is OFF: envelope variations pass straight into the discriminator',
        explanation:
          'A hard clipper clamps every amplitude peak to constant ±Ac. Because zero-crossing instants are untouched, FM angle stays intact while clipping creates odd harmonics at 3fc, 5fc.',
        liveEffectNote: limiterEnabled
          ? `Spectrum up to ${(carrierHz * 3.3).toFixed(0)} Hz clearly reveals the odd harmonic generated near 3fc = ${carrierHz * 3} Hz.`
          : 'Warning: with the limiter bypassed, amplitude fading enters the differentiator and corrupts m̂(t)!',
        statusLabel: limiterEnabled ? 'AM stripped (3fc spawned)' : 'Limiter OFF (AM leaks!)',
        statusTone: limiterEnabled ? 'nominal' : 'error',
        formulaTex: limiterEnabled
          ? 'v_{\\text{lim}}(t) = A_c\\,\\text{sgn}\\big(r(t)\\big) \\supset \\tfrac{4A_c}{\\pi}\\cos\\theta + \\tfrac{4A_c}{3\\pi}\\cos 3\\theta + \\cdots'
          : 'v_{\\text{lim}}(t) = r(t)\\quad (\\text{Bypassed})',
        timeAxisSec: simData.timeAxisSec,
        timeTraces: [
          {
            label: limiterEnabled ? 'Hard-Clipped ±Ac' : 'Unclipped r(t)',
            role: 'carrier',
            samples: limFrontEndSamples,
          },
          { label: 'Input r(t)', role: 'noise', samples: simData.noisyRfSamples, dashed: true },
        ],
        rfSliceCount,
        basebandSliceCount: rfSliceCount,
        defaultZoom: 'rf',
        timePlotTitle: limiterEnabled ? 'Hard Clipper ±Ac' : 'Bypassed r(t)',
        specPlotTitle: 'Clipper (fc & 3fc)',
        freqHz: limiterEnabled ? specs.clipped.freqHz : specs.noisyRx.freqHz,
        specTraces: [
          {
            label: limiterEnabled ? 'Clipped (fc + 3fc)' : 'Bypassed |R(f)|',
            role: 'carrier',
            magValues: limiterEnabled ? specs.clipped.magV : specs.noisyRx.magV,
          },
        ],
        specMaxFreqHz: Math.min(simData.sampleRateHz * 0.48, carrierHz * 3.3),
      },
      {
        id: 'demod-bpf',
        section: 'demodulator',
        diagramTitle: 'Block 3 · Lim. BPF',
        diagramSymbol: `BPF @ ${carrierHz}`,
        outputWireLabel: 's_clean(t)',
        blockTitle: `Limiter Zonal Bandpass Filter @ ${carrierHz} Hz → Clean Constant-Amplitude Wave`,
        ioSummary: `Input: v_lim(t) → Passband @ ${carrierHz} Hz → Strips 3fc harmonics`,
        explanation:
          'Selects only the fundamental zone around fc and strips the 3fc, 5fc odd harmonics created by hard limiting—leaving a smooth constant-envelope angle-modulated wave.',
        liveEffectNote: limiterEnabled
          ? `Restores smooth ±${carrierAmpV.toFixed(1)} V envelope across all RF cycles while preserving modulated zero crossings.`
          : 'Because the limiter is bypassed, this BPF cannot remove in-band AM fading ripple.',
        formulaTex: `s_{\\text{clean}}(t) = \\text{BPF}_{f_c}\\{v_{\\text{lim}}(t)\\} \\approx A_c\\cos\\big(2\\pi f_c t + \\phi_1(t)\\big)`,
        timeAxisSec: simData.timeAxisSec,
        timeTraces: [
          { label: 'Post-BPF Wave', role: 'modulated', samples: bpfFrontEndSamples },
          { label: 'Pre-Limiter r(t)', role: 'noise', samples: simData.noisyRfSamples, dashed: true },
        ],
        rfSliceCount,
        basebandSliceCount: fullSliceCount,
        defaultZoom: 'baseband',
        timePlotTitle: 'Restored Constant-Amp',
        specPlotTitle: 'Clean Band |S(f)|',
        freqHz: limiterEnabled ? specs.limBpf.freqHz : specs.noisyRx.freqHz,
        specTraces: [
          {
            label: '|S_clean(f)|',
            role: 'modulated',
            magValues: limiterEnabled ? specs.limBpf.magV : specs.noisyRx.magV,
          },
        ],
        specMinFreqHz: Math.max(0, carrierHz - 2200),
        specMaxFreqHz: maxBandSpecHz,
      },
    ];

    if (activeMethod === 'pll') {
      return [
        ...frontBlocks,
        {
          id: 'demod-vco',
          section: 'demodulator',
          diagramTitle: 'Block 4 · VCO r(t)',
          diagramSymbol: 'Av sin(ωc+φ2)',
          outputWireLabel: 'r_VCO(t)',
          blockTitle: 'Feedback Voltage-Controlled Oscillator r(t) = Av sin(2πfct + φ2(t))',
          ioSummary: `Loop Control v(t) → VCO Integrator φ2 = 2π kv ∫v dt → Quadrature Carrier`,
          explanation:
            'In a locked PLL, the VCO runs in 90° quadrature (sine vs cosine) relative to the incoming FM carrier, continuously adjusting φ2(t) to track φ1(t).',
          liveEffectNote: `Current phase tracking error settles to ${pllSlice.lastErr.toFixed(1)}° with loop bandwidth ${pllBandwidthHz} Hz.`,
          formulaTex: 'r(t)=A_v\\sin\\big(2\\pi f_c t + \\phi_2(t)\\big),\\quad \\phi_2(t)=2\\pi k_v\\!\\int_0^t v(\\tau)\\,d\\tau',
          timeAxisSec: simData.timeAxisSec,
          timeTraces: [
            { label: 'VCO Output r(t)', role: 'theory', samples: simData.pllVcoSamples },
            { label: 'Incoming FM s(t)', role: 'modulated', samples: bpfFrontEndSamples, dashed: true },
          ],
          rfSliceCount,
          basebandSliceCount: rfSliceCount,
          defaultZoom: 'rf',
          timePlotTitle: 'VCO r(t) vs Input s(t)',
          specPlotTitle: 'VCO Spectrum |R_VCO|',
          freqHz: specs.pllVco.freqHz,
          specTraces: [
            { label: '|R_VCO(f)|', role: 'theory', magValues: specs.pllVco.magV },
            { label: '|S_clean(f)|', role: 'modulated', magValues: specs.limBpf.magV, dashed: true },
          ],
          specMinFreqHz: Math.max(0, carrierHz - 2200),
          specMaxFreqHz: maxBandSpecHz,
        },
        {
          id: 'demod-pd',
          section: 'demodulator',
          diagramTitle: 'Block 5 · Mixer (×)',
          diagramSymbol: 'e(t) = r(t)·s(t)',
          outputWireLabel: 'e(t)',
          blockTitle: 'Phase Detector Multiplier e(t) = r(t)·s(t) (Baseband & 2fc Terms)',
          ioSummary: `Inputs: s(t) & r_VCO(t) → Multiplier (×) → Output e(t) containing sin(φ1−φ2) & 2fc`,
          explanation:
            'Multiplying incoming FM cos(ωct + φ1) by quadrature VCO sin(ωct + φ2) splits into a low-frequency error ½ kmAcAv sin(φ1 − φ2) AND a high-frequency sum term at 2fc!',
          liveEffectNote: `Inspect the right spectrum up to ${carrierHz * 2 + 1200} Hz: see BOTH the baseband error near 0 Hz AND the 2fc image at ${
            carrierHz * 2
          } Hz.`,
          formulaTex: 'e(t)=\\tfrac{1}{2}k_m A_c A_v\\sin(\\phi_1-\\phi_2) + \\tfrac{1}{2}k_m A_c A_v\\sin(4\\pi f_c t+\\phi_1+\\phi_2)',
          timeAxisSec: simData.timeAxisSec,
          timeTraces: [
            { label: 'Multiplier e(t)', role: 'carrier', samples: simData.pllPhaseDetectorSamples },
          ],
          rfSliceCount,
          basebandSliceCount: fullSliceCount,
          defaultZoom: 'rf',
          timePlotTitle: 'Phase Det. Output e(t)',
          specPlotTitle: 'PD (0 Hz & 2fc)',
          freqHz: specs.pllPd.freqHz,
          specTraces: [
            { label: 'Pre-LPF |E(f)| (0 & 2fc)', role: 'carrier', magValues: specs.pllPd.magV },
            { label: 'Post-LPF |V(f)|', role: 'recovered', magValues: specs.pllLpf.magV },
          ],
          specMaxFreqHz: Math.min(simData.sampleRateHz * 0.48, carrierHz * 2 + 1600),
        },
        {
          id: 'demod-lpf',
          section: 'demodulator',
          diagramTitle: 'Block 6 · Loop LPF',
          diagramSymbol: `LPF (${pllBandwidthHz} Hz)`,
          outputWireLabel: 'v(t)',
          blockTitle: 'Loop Low-Pass Filter → VCO Control Voltage v(t) = (kf/kv) m(t)',
          ioSummary: `Input: e(t) → LPF suppresses 2fc → Locks φ2 ≈ φ1 so v(t) ∝ m(t)`,
          explanation:
            'Strips the 2fc sum term and drives the VCO so phase error φe = φ1 − φ2 stays tiny. Differentiating φ1 = φ2 yields kf m(t) = kv v(t), making v(t) a scaled copy of m(t)!',
          liveEffectNote: `When kv scale = ${pllKvScale.toFixed(2)}, control voltage amplitude equals (kf/kv) = ${(1 / pllKvScale).toFixed(2)}× before normalization.`,
          statusLabel: `Locked (φe = ${pllSlice.lastErr.toFixed(1)}°)`,
          statusTone: Math.abs(pllSlice.lastErr) > 15 ? 'warning' : 'nominal',
          formulaTex: '\\phi_1(t)\\approx\\phi_2(t) \\implies v(t)=\\frac{k_f}{k_v}m(t)',
          timeAxisSec: simData.timeAxisSec,
          timeTraces: [
            { label: 'Control v(t)', role: 'recovered', samples: simData.pllLoopLpfSamples },
            { label: 'Message m(t)', role: 'message', samples: simData.messageSamples, dashed: true },
          ],
          rfSliceCount: fullSliceCount,
          basebandSliceCount: fullSliceCount,
          defaultZoom: 'baseband',
          timePlotTitle: 'Loop Control v(t)',
          specPlotTitle: 'Control |V(f)|',
          freqHz: specs.pllLpf.freqHz,
          specTraces: [
            { label: '|V(f)|', role: 'recovered', magValues: specs.pllLpf.magV },
            { label: '|M(f)|', role: 'message', magValues: specs.msg.magV, dashed: true },
          ],
          specMaxFreqHz: Math.max(900, messageFreqHz * 4),
          extraVisual: (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-[var(--text-secondary)]">
                  Animated PLL Phase-Lock Acquisition (φe(t) = φ1 − φ2)
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      if (pllProgress >= 0.99) setPllProgress(0.05);
                      setPllAnimating((v) => !v);
                    }}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-[var(--border-hairline)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)]"
                  >
                    {pllAnimating ? (
                      <>
                        <Pause className="h-3 w-3" aria-hidden="true" />
                        <span>Pause</span>
                      </>
                    ) : (
                      <>
                        <Play className="h-3 w-3" aria-hidden="true" />
                        <span>Animate lock</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPllProgress(0.05);
                      setPllAnimating(true);
                    }}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)]"
                  >
                    <RotateCw className="h-3 w-3" aria-hidden="true" />
                    <span>Replay</span>
                  </button>
                </div>
              </div>
              <TheoryCurvePlot
                title="PLL Phase Error φe(t) Lock"
                xLabel="Time (ms)"
                yLabel="Phase Error (deg)"
                xUnit="ms"
                yUnit="°"
                series={[
                  { label: 'Phase error φe(t)', role: 'recovered', x: pllSlice.t, y: pllSlice.err },
                ]}
                xRange={[0, simData.pllTimeMs[simData.pllTimeMs.length - 1] ?? 30]}
                yRange={[-45, 45]}
                kneeAnnotation={{
                  x: pllSlice.t[pllSlice.t.length - 1] ?? 0,
                  y: pllSlice.lastErr,
                  label: `${pllSlice.lastErr.toFixed(1)}°`,
                }}
                height={185}
              />
            </div>
          ),
          secondaryVisual: (
            <TheoryCurvePlot
              title="Output SNR vs Noise σn"
              xLabel="Channel Noise RMS σn (V)"
              yLabel="Output SNR (dB)"
              xUnit="V"
              yUnit="dB"
              series={[
                { label: 'PLL (lowest threshold)', role: 'recovered', x: simData.noiseCurveRmsV, y: simData.pllSnrCurveDb },
                { label: 'Limiter + Discriminator', role: 'modulated', x: simData.noiseCurveRmsV, y: simData.discSnrCurveDb, dashed: true },
                { label: 'Slope detector', role: 'noise', x: simData.noiseCurveRmsV, y: simData.slopeSnrCurveDb },
              ]}
              xRange={[0.02, 0.62]}
              yRange={[-5, 65]}
              kneeAnnotation={{
                x: Math.max(0.02, Math.min(0.62, noiseRmsV)),
                y: Math.max(-5, Math.min(65, simData.outputSnrDb)),
                label: `σn=${noiseRmsV.toFixed(2)}V`,
              }}
              height={215}
            />
          ),
        },
        {
          id: 'demod-out',
          section: 'demodulator',
          diagramTitle: 'Block 7 · Output m̂',
          diagramSymbol: `PLL (${simData.pllErrorPct.toFixed(1)}%)`,
          outputWireLabel: 'm̂(t)',
          blockTitle: `PLL Demodulator Final Recovered Output (${simData.pllErrorPct.toFixed(1)}% RMS Error)`,
          ioSummary: `Recovered ${demodAngleMode.toUpperCase()} message m̂(t) vs reference m(t)`,
          explanation:
            'Tracks the incoming frequency smoothly over wide dynamic ranges and extends the FM noise threshold roughly 3–4 dB below a conventional discriminator.',
          liveEffectNote: `Error comparison: PLL = ${simData.pllErrorPct.toFixed(1)}%, Discriminator = ${simData.discriminatorErrorPct.toFixed(
            1,
          )}%, Slope = ${simData.slopeErrorPct.toFixed(1)}%.`,
          formulaTex: '\\hat{m}(t) = \\text{LPF}\\{v(t)\\}',
          timeAxisSec: simData.timeAxisSec,
          timeTraces: [
            { label: 'PLL m̂(t)', role: 'recovered', samples: simData.pllRecovered },
            { label: 'Original m(t)', role: 'message', samples: simData.messageSamples, dashed: true },
          ],
          rfSliceCount: fullSliceCount,
          basebandSliceCount: fullSliceCount,
          defaultZoom: 'baseband',
          timePlotTitle: 'PLL Recovered vs m(t)',
          specPlotTitle: 'Recovered |M̂(f)|',
          freqHz: specs.out.freqHz,
          specTraces: [
            { label: '|M̂(f)|', role: 'recovered', magValues: specs.out.magV },
            { label: '|M(f)|', role: 'message', magValues: specs.msg.magV, dashed: true },
          ],
          specMaxFreqHz: Math.max(900, messageFreqHz * 4),
          extraVisual: (
            <OriginalVsRecoveredPlot
              title="PLL FM"
              timeAxisSec={simData.timeAxisSec.slice(0, fullSliceCount)}
              originalSamples={simData.messageSamples.slice(0, fullSliceCount)}
              recoveredSamples={simData.pllRecovered.slice(0, fullSliceCount)}
              height={200}
            />
          ),
        },
      ];
    }

    // Slope Detector / Discriminator Block 4 & 5 (Slides 60-62)
    return [
      ...frontBlocks,
      {
        id: 'demod-conv',
        section: 'demodulator',
        diagramTitle: activeMethod === 'slope' ? 'Block 4 · Slope RLC' : 'Block 4 · d/dt H1(f)',
        diagramSymbol: activeMethod === 'slope' ? 'Detuned Tank' : 'FM → AM d/dt',
        outputWireLabel: 'y_AM(t)',
        blockTitle:
          activeMethod === 'slope'
            ? 'Detuned Bandpass Tank (Curved Slope FM-to-AM Converter)'
            : 'Wideband Slope Differentiator H1(f) = j2π[f − (fc − BT/2)] (FM-to-AM)',
        ioSummary: `Input: s_clean(t) → Frequency-Dependent Gain |H(f)| → Amplitude-Modulated Wave y_AM(t)`,
        explanation:
          activeMethod === 'slope'
            ? 'Places fc on the skirt of a single detuned RLC tank so higher instantaneous frequencies get boosted amplitude—simple, but nonlinear over wide Δf.'
            : 'Multiplies amplitude linearly by instantaneous frequency deviation: ds/dt ≈ −2πAc[fc + kf m(t)] sin(ωct + φ). Frequency swings are now directly visible in the signal envelope!',
        liveEffectNote: limiterEnabled
          ? 'Watch the wave envelope swell smoothly whenever instantaneous frequency peaks—FM has been converted cleanly into AM!'
          : 'Notice AM fading distortion already distorting the converted wave because the Hard Limiter was bypassed!',
        formulaTex:
          activeMethod === 'slope'
            ? '|H_{\\text{tank}}(f_i)| \\approx |H(f_c)| + S\\,(f_i - f_c)'
            : 'H_1(f) = j2\\pi\\!\\left[f - \\left(f_c - \\tfrac{B_T}{2}\\right)\\right],\\quad \\frac{ds}{dt}\\propto [f_c+k_f m(t)]',
        timeAxisSec: simData.timeAxisSec,
        timeTraces: [
          { label: 'FM-to-AM Out', role: 'carrier', samples: simData.fmToAmConvSamples },
          { label: 'Envelope (scaled)', role: 'modulated', samples: simData.envelopeDetectedSamples },
        ],
        rfSliceCount,
        basebandSliceCount: fullSliceCount,
        defaultZoom: 'baseband',
        timePlotTitle: 'FM-to-AM Envelope',
        specPlotTitle: 'Converted |Y_AM(f)|',
        freqHz: specs.fmToAm.freqHz,
        specTraces: [
          { label: '|Y_AM(f)|', role: 'carrier', magValues: specs.fmToAm.magV },
          { label: '|S_clean(f)|', role: 'theory', magValues: specs.limBpf.magV, dashed: true },
        ],
        specMinFreqHz: Math.max(0, carrierHz - 2200),
        specMaxFreqHz: maxBandSpecHz,
        extraVisual: (
          <TheoryCurvePlot
            title="Slope Transfer |H1(f)| vs Tank"
            xLabel="Frequency f (Hz)"
            yLabel="Normalized Gain |H(f)|"
            xUnit="Hz"
            yUnit=""
            series={[
              { label: 'Linear Slope |H1(f)|', role: 'modulated', x: simData.slopeCurveFreqHz, y: simData.slopeCurveIdealGain },
              { label: 'Detuned Tank Skirt', role: 'noise', x: simData.slopeCurveFreqHz, y: simData.slopeCurveTankGain, dashed: true },
            ]}
            xRange={[simData.slopeCurveFreqHz[0] ?? carrierHz - 1500, simData.slopeCurveFreqHz[simData.slopeCurveFreqHz.length - 1] ?? carrierHz + 1500]}
            yRange={[0, 2.2]}
            kneeAnnotation={{
              x: carrierHz,
              y: 1.0,
              label: `fc = ${carrierHz} Hz`,
            }}
            height={195}
          />
        ),
      },
      {
        id: 'demod-out',
        section: 'demodulator',
        diagramTitle: demodAngleMode === 'pm' ? 'Block 5 · Env+∫dt' : 'Block 5 · Envelope',
        diagramSymbol: demodAngleMode === 'pm' ? 'Env → DC → ∫dt' : 'Env + DC Block',
        outputWireLabel: 'm̂(t)',
        blockTitle:
          demodAngleMode === 'pm'
            ? `Envelope Detector + DC Block + Integrator → Recovered PM Output (${activeErrPct.toFixed(1)}% err)`
            : `Envelope Detector + DC Block → Recovered FM Output (${activeErrPct.toFixed(1)}% err)`,
        ioSummary: `Input: y_AM(t) → Envelope Rectifier + DC Block ${demodAngleMode === 'pm' ? '+ Integrator ∫dt ' : ''}→ m̂(t)`,
        explanation:
          demodAngleMode === 'pm'
            ? 'For PM demodulation, the discriminator output is proportional to dm/dt, so adding a baseband integrator ∫dt after DC-blocking recovers m(t) cleanly!'
            : 'Follows the upper amplitude envelope of y_AM(t), removes the constant carrier DC offset, and low-pass filters to output m̂(t).',
        liveEffectNote: limiterEnabled
          ? `RMS error = ${activeErrPct.toFixed(1)}% (Slope: ${simData.slopeErrorPct.toFixed(
              1,
            )}%, Discriminator: ${simData.discriminatorErrorPct.toFixed(1)}%, PLL: ${simData.pllErrorPct.toFixed(1)}%).`
          : `AM interference leaked through: error jumped to ${activeErrPct.toFixed(1)}%! Turn Hard Limiter ON to strip AM fading.`,
        statusLabel:
          !limiterEnabled && amFadingPct > 10
            ? `AM corruption (${activeErrPct.toFixed(1)}% err)`
            : activeErrPct < 15
            ? `Clean recovery (${activeErrPct.toFixed(1)}%)`
            : `Distorted (${activeErrPct.toFixed(1)}%)`,
        statusTone: !limiterEnabled && amFadingPct > 10 ? 'error' : activeErrPct < 18 ? 'nominal' : 'warning',
        formulaTex:
          demodAngleMode === 'pm'
            ? '\\hat{m}(t) = \\int_0^t \\text{DC\\_Block}\\big\\{|H_1\\{s\\}|\\big\\}\\,d\\tau'
            : '\\hat{m}(t) = \\text{LPF}\\big\\{\\text{Envelope}(y_{\\text{AM}}) - V_{\\text{DC}}\\big\\}',
        timeAxisSec: simData.timeAxisSec,
        timeTraces: [
          { label: 'Recovered m̂(t)', role: 'recovered', samples: simData.activeRecovered },
          { label: 'Original m(t)', role: 'message', samples: simData.messageSamples, dashed: true },
        ],
        rfSliceCount: fullSliceCount,
        basebandSliceCount: fullSliceCount,
        defaultZoom: 'baseband',
        timePlotTitle: 'Recovered vs m(t)',
        specPlotTitle: 'Baseband |M̂(f)|',
        freqHz: specs.out.freqHz,
        specTraces: [
          { label: '|M̂(f)|', role: 'recovered', magValues: specs.out.magV },
          { label: '|M(f)|', role: 'message', magValues: specs.msg.magV, dashed: true },
        ],
        specMaxFreqHz: Math.max(900, messageFreqHz * 4),
        extraVisual: (
          <OriginalVsRecoveredPlot
            title={activeMethod === 'slope' ? 'Slope FM' : 'Discriminator'}
            timeAxisSec={simData.timeAxisSec.slice(0, fullSliceCount)}
            originalSamples={simData.messageSamples.slice(0, fullSliceCount)}
            recoveredSamples={simData.activeRecovered.slice(0, fullSliceCount)}
            height={200}
          />
        ),
        secondaryVisual: (
          <TheoryCurvePlot
            title="Output SNR vs Noise σn"
            xLabel="Channel Noise RMS σn (V)"
            yLabel="Output SNR (dB)"
            xUnit="V"
            yUnit="dB"
            series={[
              { label: 'PLL (lowest threshold)', role: 'recovered', x: simData.noiseCurveRmsV, y: simData.pllSnrCurveDb },
              { label: 'Limiter + Discriminator', role: 'modulated', x: simData.noiseCurveRmsV, y: simData.discSnrCurveDb, dashed: true },
              { label: 'Slope detector', role: 'noise', x: simData.noiseCurveRmsV, y: simData.slopeSnrCurveDb },
            ]}
            xRange={[0.02, 0.62]}
            yRange={[-5, 65]}
            kneeAnnotation={{
              x: Math.max(0.02, Math.min(0.62, noiseRmsV)),
              y: Math.max(-5, Math.min(65, simData.outputSnrDb)),
              label: `σn=${noiseRmsV.toFixed(2)}V`,
            }}
            height={200}
          />
        ),
      },
    ];
  }, [
    activeMethod,
    demodAngleMode,
    limiterEnabled,
    amFadingPct,
    attenuationDb,
    noiseRmsV,
    carrierAmpV,
    carrierHz,
    messageFreqHz,
    pllBandwidthHz,
    pllKvScale,
    pllSlice,
    pllAnimating,
    pllProgress,
    activeErrPct,
    simData,
    specs,
    rfSliceCount,
    fullSliceCount,
    maxBandSpecHz,
  ]);

  const readouts: ReadoutItem[] = [
    {
      id: 'beta',
      label: 'Modulation Index β',
      measured: simData.beta.toFixed(2),
      formula: (peakDevHz / Math.max(1, messageFreqHz)).toFixed(2),
      unit: '',
      definition: 'β = Δf / fm',
      matchesFormula: true,
    },
    {
      id: 'lim-err',
      label: `${activeMethod === 'pll' ? 'PLL' : activeMethod === 'slope' ? 'Slope' : 'Discriminator'} RMS Error`,
      measured: activeErrPct.toFixed(1),
      formula: limiterEnabled ? '< 15.0' : 'AM Leakage',
      unit: '%',
      definition: `Hard limiter is ${limiterEnabled ? 'ON (constant ±Ac)' : 'OFF (AM ripple passes)'}`,
      matchesFormula: limiterEnabled ? activeErrPct < 22 : null,
      toleranceNote: !limiterEnabled && amFadingPct > 10 ? 'AM interference!' : undefined,
    },
    {
      id: 'bw',
      label: 'Carson vs Measured 99% BW',
      measured: simData.measuredBw99Hz.toFixed(0),
      formula: simData.carsonBwHz.toFixed(0),
      unit: 'Hz',
      definition: 'BT = 2(Δf + W) vs 99% passband width',
      matchesFormula:
        Math.abs(simData.measuredBw99Hz - simData.carsonBwHz) <=
        Math.max(250, simData.carsonBwHz * 0.35),
    },
    {
      id: 'power-snr',
      label: 'Output SNR / CNR',
      measured: `${simData.outputSnrDb.toFixed(1)}`,
      formula: `${simData.channelSnrDb.toFixed(1)} CNR`,
      unit: 'dB',
      definition: `TX power Pt = ${simData.totalTxPowerW.toFixed(2)} W`,
      matchesFormula: true,
    },
  ];

  const observations = [
    limiterEnabled
      ? `With ${amFadingPct}% channel AM fading, the Hard Limiter clips peaks to ±${carrierAmpV.toFixed(
          2,
        )} V (generating a 3fc odd harmonic stripped by the BPF), holding ${activeMethod} error to ${activeErrPct.toFixed(1)}%.`
      : `With the Hard Limiter BYPASSED, ${amFadingPct}% AM fading enters the FM-to-AM converter directly and degrades recovery error to ${activeErrPct.toFixed(1)}%.`,
    activeMethod === 'pll'
      ? `In the PLL Phase Detector (e = r·s), the spectrum clearly separates into the low-frequency baseband error sin(φ1 − φ2) and the 2fc (${
          carrierHz * 2
        } Hz) sum term stripped by the loop LPF.`
      : `The FM-to-AM converter (H1(f) = j2π[f − (fc − BT/2)]) turns frequency deviation into envelope amplitude before the Envelope Detector${
          demodAngleMode === 'pm' ? ' + Baseband Integrator ∫dt for PM' : ''
        }.`,
    `Comparing all three detectors under σn = ${noiseRmsV.toFixed(2)} V: PLL = ${simData.pllErrorPct.toFixed(
      1,
    )}%, Discriminator = ${simData.discriminatorErrorPct.toFixed(1)}%, Detuned Slope = ${simData.slopeErrorPct.toFixed(1)}%.`,
  ];

  const visualsAndControls = (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
      <div className="xl:col-span-4 space-y-4 xl:sticky xl:top-4 xl:max-h-[calc(100vh-2rem)] xl:overflow-y-auto xl:pr-1">
        <SignalSourceCard
          sourceKind={sourceKind}
          onSourceKindChange={setSourceKind}
          messageFreqHz={messageFreqHz}
          onMessageFreqChange={setMessageFreqHz}
          messageAmpV={messageAmpV}
          onMessageAmpChange={setMessageAmpV}
          playingTarget={playingTarget}
          onTogglePlay={togglePlay}
          onAudioFileLoaded={(samples, sampleRate, name) =>
            setCustomAudio({ samples, sampleRate, name })
          }
          audioFileName={customAudio?.name ?? null}
          freqMinHz={80}
          freqMaxHz={340}
        />

        <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 space-y-3.5">
          <h2 className="text-sm font-semibold text-[var(--text-primary)] pb-2 border-b border-[var(--border-hairline)]">
            Demodulator Stage Controls &amp; Impairments
          </h2>

          <div>
            <span className="block text-xs text-[var(--text-secondary)] mb-1.5">
              Demodulator Architecture
            </span>
            <div className="grid grid-cols-1 gap-1.5">
              {(
                [
                  { id: 'discriminator', label: 'Limiter + Linear d/dt Discriminator' },
                  { id: 'slope', label: 'Detuned RLC Slope Tank + Envelope' },
                  { id: 'pll', label: 'Phase-Locked Loop (PLL) Detector' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setActiveMethod(m.id)}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-md border text-left transition-colors ${
                    activeMethod === m.id
                      ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                      : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => setLimiterEnabled(true)}
              className={`px-2 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                limiterEnabled
                  ? 'bg-emerald-600 text-white border-emerald-600'
                  : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
              }`}
            >
              Limiter ON (±Ac)
            </button>
            <button
              type="button"
              onClick={() => setLimiterEnabled(false)}
              className={`px-2 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                !limiterEnabled
                  ? 'bg-amber-600 text-white border-amber-600'
                  : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
              }`}
            >
              Bypass Limiter
            </button>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            {(
              [
                { id: 'fm', label: 'FM Demod' },
                { id: 'pm', label: 'PM (+ ∫dt)' },
              ] as const
            ).map((ang) => (
              <button
                key={ang.id}
                type="button"
                onClick={() => setDemodAngleMode(ang.id)}
                className={`px-2 py-1 text-xs font-medium rounded-md border transition-colors ${
                  demodAngleMode === ang.id
                    ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                    : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                }`}
              >
                {ang.label}
              </button>
            ))}
          </div>

          {/* Quick educational presets */}
          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              onClick={() => {
                setActiveMethod('discriminator');
                setLimiterEnabled(true);
                setAmFadingPct(35);
                setNoiseRmsV(0.05);
              }}
              className="px-1.5 py-1 text-[11px] font-medium rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              AM Rejected
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveMethod('discriminator');
                setLimiterEnabled(false);
                setAmFadingPct(45);
                setNoiseRmsV(0.03);
              }}
              className="px-1.5 py-1 text-[11px] font-medium rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              No Limiter
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveMethod('pll');
                setLimiterEnabled(true);
                setPllBandwidthHz(640);
                setNoiseRmsV(0.14);
              }}
              className="px-1.5 py-1 text-[11px] font-medium rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              PLL Lock
            </button>
          </div>

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">AM fading / interference depth</span>
              <span className="font-mono tabular-nums font-medium">{amFadingPct}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={60}
              step={5}
              value={amFadingPct}
              onChange={(e) => setAmFadingPct(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          {activeMethod === 'pll' && (
            <div className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3 space-y-2.5">
              <label className="block space-y-1">
                <div className="flex justify-between text-[11px] text-[var(--text-secondary)]">
                  <span>PLL Loop Bandwidth</span>
                  <span className="font-mono tabular-nums font-medium">{pllBandwidthHz} Hz</span>
                </div>
                <input
                  type="range"
                  min={120}
                  max={1400}
                  step={40}
                  value={pllBandwidthHz}
                  onChange={(e) => setPllBandwidthHz(Number(e.target.value))}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>
              <label className="block space-y-1">
                <div className="flex justify-between text-[11px] text-[var(--text-secondary)]">
                  <span>VCO Gain Scale kv (v = kf/kv·m)</span>
                  <span className="font-mono tabular-nums font-medium">{pllKvScale.toFixed(2)}×</span>
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={2.0}
                  step={0.1}
                  value={pllKvScale}
                  onChange={(e) => setPllKvScale(Number(e.target.value))}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>
            </div>
          )}

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Peak FM deviation Δf</span>
              <span className="font-mono tabular-nums font-medium">{peakDevHz} Hz</span>
            </div>
            <input
              type="range"
              min={200}
              max={1000}
              step={40}
              value={peakDevHz}
              onChange={(e) => setPeakDevHz(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Carrier frequency fc</span>
              <span className="font-mono tabular-nums font-medium">{carrierHz} Hz</span>
            </div>
            <input
              type="range"
              min={3000}
              max={6000}
              step={250}
              value={carrierHz}
              onChange={(e) => setCarrierHz(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Channel attenuation</span>
              <span className="font-mono tabular-nums font-medium">{attenuationDb.toFixed(1)} dB</span>
            </div>
            <input
              type="range"
              min={0}
              max={15}
              step={0.5}
              value={attenuationDb}
              onChange={(e) => setAttenuationDb(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Channel noise σn</span>
              <span className="font-mono tabular-nums font-medium">{noiseRmsV.toFixed(3)} V</span>
            </div>
            <input
              type="range"
              min={0}
              max={0.35}
              step={0.01}
              value={noiseRmsV}
              onChange={(e) => setNoiseRmsV(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>
        </div>
      </div>

      <div className="xl:col-span-8 space-y-5">
        <BlockFlowExplorer
          title={`FM/PM Demodulation Blocks: ${
            activeMethod === 'pll'
              ? 'Hard Limiter → Phase-Locked Loop (PD + LPF + VCO)'
              : activeMethod === 'slope'
              ? 'Hard Limiter → Detuned RLC Slope Tank → Envelope'
              : 'Hard Limiter → BPF → Linear d/dt H1(f) → Envelope'
          }`}
          subtitle="Click any block in the schematic or scroll down to trace AM noise stripping, 3fc clipping harmonics, FM-to-AM slope conversion, and PLL 2fc filtering."
          blocks={blocks}
          defaultSelectedId={activeMethod === 'pll' ? 'demod-pd' : 'demod-conv'}
        />
      </div>
    </div>
  );

  return (
    <PageTemplate
      groupLabel="Angle modulation"
      title="FM demodulation"
      note="Inspect every stage of FM/PM detection block by block: Hard Limiter (±Ac clipping to strip AM fading & spawn 3fc harmonics), Zonal BPF, Slope/Differentiator FM-to-AM conversion H1(f), Envelope Detector (+ ∫dt for PM), and Phase-Locked Loop (Multiplier e = r·s showing 0 Hz & 2fc terms → Loop LPF)."
      formulas={[
        { label: 'Slope Discriminator', tex: 'H_1(f)=j2\\pi\\!\\left[f-(f_c-B_T/2)\\right],\\quad \\frac{ds}{dt}\\propto A_c[f_c+k_f m(t)]' },
        { label: 'PLL Error', tex: 'e(t)=\\tfrac{1}{2}k_m A_c A_v[\\sin(\\phi_1-\\phi_2)+\\sin(4\\pi f_c t+\\phi_1+\\phi_2)]' },
        { label: 'Locked PLL', tex: '\\phi_1(t)=\\phi_2(t)\\implies v(t)=\\frac{k_f}{k_v}m(t)' },
      ]}
      visualsAndControls={visualsAndControls}
      observations={observations}
      readouts={readouts}
      onResetPage={handleReset}
    />
  );
}
