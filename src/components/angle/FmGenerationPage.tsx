import { useEffect, useMemo, useState } from 'react';
import { Pause, Play, RotateCw } from 'lucide-react';
import {
  computeStageSpectrum,
  type AmSourceKind,
} from '../../engine/amplitudeModulation';
import {
  evaluateFmGenerationChain,
  type AngleMode,
  type FmGeneratorPath,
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

export function FmGenerationPage() {
  const resetCounter = useSimulatorStore((s) => s.resetCounter);
  const linkChannelSync = useSimulatorStore((s) => s.linkChannelSync);

  const [sourceKind, setSourceKind] = useState<AmSourceKind>('sinusoid');
  const [generatorPath, setGeneratorPath] = useState<FmGeneratorPath>('armstrong');
  const [angleMode, setAngleMode] = useState<AngleMode>('fm');
  const [messageFreqHz, setMessageFreqHz] = useState(150);
  const [messageAmpV, setMessageAmpV] = useState(1.0);
  const [carrierAmpV] = useState(1.5);
  const [nbfmCarrierHz] = useState(350);
  const [nbfmDevHz, setNbfmDevHz] = useState(45);
  const [multN1, setMultN1] = useState(3);
  const [multN2, setMultN2] = useState(3);
  const [mixerLoHz] = useState(1600);
  const [mixerSign, setMixerSign] = useState<'sum' | 'diff'>('sum');
  const [nbBeta, setNbBeta] = useState(0.25);
  const [vcoNonlinPct, setVcoNonlinPct] = useState(12);
  const [vcoDriftHz, setVcoDriftHz] = useState(220);
  const [loopBwHz, setLoopBwHz] = useState(30);
  const [attenuationDb, setAttenuationDb] = useState(() => linkChannelSync?.attenuationDb ?? 2.0);
  const [noiseRmsV, setNoiseRmsV] = useState(() => linkChannelSync?.noiseRmsV ?? 0.02);
  const [afcAnimating, setAfcAnimating] = useState(false);
  const [afcProgress, setAfcProgress] = useState(1.0);
  const [customAudio, setCustomAudio] = useState<{
    samples: Float32Array;
    sampleRate: number;
    name: string;
  } | null>(null);

  const handleReset = () => {
    setSourceKind('sinusoid');
    setGeneratorPath('armstrong');
    setAngleMode('fm');
    setMessageFreqHz(150);
    setMessageAmpV(1.0);
    setNbfmDevHz(45);
    setMultN1(3);
    setMultN2(3);
    setMixerSign('sum');
    setNbBeta(0.25);
    setVcoNonlinPct(12);
    setVcoDriftHz(220);
    setLoopBwHz(30);
    setAttenuationDb(2.0);
    setNoiseRmsV(0.02);
    setAfcAnimating(false);
    setAfcProgress(1.0);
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
    if (!afcAnimating) return;
    const id = window.setInterval(() => {
      setAfcProgress((prev) => {
        const next = prev + 0.035;
        if (next >= 1) {
          setAfcAnimating(false);
          return 1;
        }
        return next;
      });
    }, 55);
    return () => window.clearInterval(id);
  }, [afcAnimating]);

  const simData = useMemo(() => {
    return evaluateFmGenerationChain({
      sourceKind,
      generatorPath,
      angleMode,
      messageFreqHz,
      messageAmpV,
      carrierAmpV,
      nbfmCarrierHz,
      nbfmDevHz,
      multN1,
      multN2,
      mixerLoHz,
      mixerSign,
      vcoNonlinPct,
      vcoDriftHz,
      loopBwHz,
      nbBeta,
      attenuationDb,
      noiseRmsV,
      customAudioSamples: customAudio?.samples ?? null,
    });
  }, [
    sourceKind,
    generatorPath,
    angleMode,
    messageFreqHz,
    messageAmpV,
    carrierAmpV,
    nbfmCarrierHz,
    nbfmDevHz,
    multN1,
    multN2,
    mixerLoHz,
    mixerSign,
    vcoNonlinPct,
    vcoDriftHz,
    loopBwHz,
    nbBeta,
    attenuationDb,
    noiseRmsV,
    customAudio,
  ]);

  const { playingTarget, togglePlay } = useChainAudio({
    sourceKind,
    messageFreqHz,
    messageAmpV,
    attenuationDb,
    noiseRmsV,
    clippingSeverity:
      generatorPath === 'vco'
        ? vcoNonlinPct / 50
        : generatorPath === 'narrowband' && nbBeta > 0.5
        ? (nbBeta - 0.4) * 0.4
        : 0,
    customAudioBuffer: customAudio?.samples ?? null,
    customSampleRate: customAudio?.sampleRate,
  });

  const afcSlice = useMemo(() => {
    const count = Math.max(2, Math.round(afcProgress * simData.afcTimeMs.length));
    return {
      t: simData.afcTimeMs.slice(0, count),
      free: simData.afcFreeDriftHz.slice(0, count),
      stab: simData.afcStabilizedDriftHz.slice(0, count),
      curErr: simData.afcStabilizedDriftHz[count - 1] ?? 0,
    };
  }, [afcProgress, simData]);

  // Intermediate spectra computed lazily for active path
  const spectra = useMemo(() => {
    const sr = simData.sampleRateHz;
    return {
      msg: computeStageSpectrum(simData.messageSamples, sr),
      rx: computeStageSpectrum(simData.rxRfSamples, sr),
      rec: computeStageSpectrum(simData.recoveredSamples, sr),
      // Narrowband
      nbPhase: computeStageSpectrum(simData.nbPhaseModSamples, sr),
      nbQuad: computeStageSpectrum(simData.nbQuadProductSamples, sr),
      nbSum: computeStageSpectrum(simData.nbSumOutputSamples, sr),
      nbExact: computeStageSpectrum(simData.nbExactAngleSamples, sr),
      // Armstrong
      armNl: computeStageSpectrum(simData.armstrongMult1NonlinSamples, sr),
      armMixPre: computeStageSpectrum(simData.armstrongMixerPreBpfSamples, sr),
      // VCO
      vcoTune: computeStageSpectrum(simData.vcoTuneVoltageSamples, sr),
      vcoIdeal: computeStageSpectrum(simData.vcoIdealSamples, sr),
      vcoDist: computeStageSpectrum(simData.vcoDistortedSamples, sr),
      vcoDiv: computeStageSpectrum(simData.vcoDividedSamples, sr),
      vcoRef: computeStageSpectrum(simData.vcoCrystalRefSamples, sr),
    };
  }, [simData]);

  // Phase-noise penalty curve 20 log10(N) for Armstrong multiplier block
  const multNoiseCurve = useMemo(() => {
    const nVals = [1, 2, 3, 4, 6, 8, 9, 12, 16];
    const dbVals = nVals.map((nv) => Number((20 * Math.log10(nv)).toFixed(2)));
    return { nVals, dbVals };
  }, []);

  const fcMult1 = nbfmCarrierHz * multN1;
  const fcMix = mixerSign === 'diff' ? Math.max(400, Math.abs(fcMult1 - mixerLoHz)) : fcMult1 + mixerLoHz;
  const finalCenterHz = fcMix * multN2;
  const maxSpecAxis = simData.outputCarrierHz + Math.max(2200, simData.carsonBwHz * 0.85);

  const rfSliceCount = Math.min(simData.timeAxisSec.length, Math.round(simData.sampleRateHz * 0.0065));
  const fullSliceCount = Math.min(simData.timeAxisSec.length, 1200);

  const blocks: BlockFlowNode[] = useMemo(() => {
    if (generatorPath === 'narrowband') {
      const nbHighBeta = nbBeta > 0.35;
      return [
        {
          id: 'nb-inputs',
          section: 'modulator',
          diagramTitle: 'Block 1 · Sources',
          diagramSymbol: 'm, sin, cos',
          outputWireLabel: 'm(t), cI, cQ',
          blockTitle: 'Message m(t) & Quadrature 90° Carrier Shifter',
          ioSummary: `Baseband fm = ${messageFreqHz} Hz + 90° shifted Ac sin(ωct) & Ac cos(ωct)`,
          explanation:
            'Narrowband angle modulation splits the carrier oscillator (Ac sin ωct) and a 90°-shifted cosine branch (Ac cos ωct). For β ≪ 1, cos(φ) ≈ 1 and sin(φ) ≈ φ.',
          liveEffectNote: `Carrier fc = ${simData.nbCarrierHz} Hz; β = ${nbBeta.toFixed(2)} (${
            nbHighBeta ? 'exceeds small-angle limit!' : 'satisfies small-angle β ≪ 1'
          }).`,
          statusLabel: nbHighBeta ? 'β > 0.35 (AM error)' : 'Small-angle OK',
          statusTone: nbHighBeta ? 'warning' : 'nominal',
          formulaTex: 'c_s(t)=A_c\\sin(2\\pi f_c t),\\quad c_c(t)=A_c\\cos(2\\pi f_c t)',
          timeAxisSec: simData.timeAxisSec,
          timeTraces: [
            { label: 'Carrier cos(ωct)', role: 'carrier', samples: simData.nbCarrierCosSamples },
            { label: '90° Quad sin(ωct)', role: 'theory', samples: simData.nbCarrierSinSamples, dashed: true },
            { label: 'Message m(t)', role: 'message', samples: simData.messageSamples },
          ],
          rfSliceCount,
          basebandSliceCount: fullSliceCount,
          defaultZoom: 'rf',
          timePlotTitle: 'm(t) & 90° Carriers',
          specPlotTitle: 'Input |M(f)| & fc',
          freqHz: spectra.msg.freqHz,
          specTraces: [{ label: '|M(f)|', role: 'message', magValues: spectra.msg.magV }],
          specMaxFreqHz: simData.nbCarrierHz + 1200,
        },
        {
          id: 'nb-phase',
          section: 'modulator',
          diagramTitle: angleMode === 'fm' ? 'Block 2 · ∫ & βf' : 'Block 2 · Gain βp',
          diagramSymbol: angleMode === 'fm' ? 'βf ∫ m dt' : 'βp m(t)',
          outputWireLabel: 'φ(t)',
          blockTitle:
            angleMode === 'fm'
              ? 'Integrator + Deviation Gain → Phase Angle φ(t)'
              : 'Proportional Phase Gain βp → Phase Angle φ(t)',
          ioSummary: `Input: m(t) → ${angleMode === 'fm' ? 'Integrator ∫m(τ)dτ × kf' : 'Gain βp'} → Output: φ(t) (rad)`,
          explanation:
            angleMode === 'fm'
              ? 'To generate narrowband FM, the message passes through an integrator first so phase shifts proportionally to the integral of m(t).'
              : 'To generate narrowband PM, m(t) bypasses the integrator and modulates the phase angle directly.',
          liveEffectNote: `Peak phase excursion φ_peak = ${nbBeta.toFixed(2)} rad (${((nbBeta * 180) / Math.PI).toFixed(1)}°).`,
          formulaTex:
            angleMode === 'fm'
              ? '\\phi(t) = 2\\pi k_f\\!\\int_0^t m(\\tau)\\,d\\tau'
              : '\\phi(t) = k_p m(t)',
          timeAxisSec: simData.timeAxisSec,
          timeTraces: [
            { label: 'Phase φ(t) rad', role: 'carrier', samples: simData.nbPhaseModSamples },
            { label: 'Message m(t)', role: 'message', samples: simData.messageSamples, dashed: true },
          ],
          rfSliceCount: fullSliceCount,
          basebandSliceCount: fullSliceCount,
          defaultZoom: 'baseband',
          timePlotTitle: 'Angle φ(t) vs m(t)',
          specPlotTitle: 'Angle |Φ(f)|',
          freqHz: spectra.nbPhase.freqHz,
          specTraces: [{ label: '|Φ(f)|', role: 'carrier', magValues: spectra.nbPhase.magV }],
          specMaxFreqHz: Math.max(900, messageFreqHz * 4),
        },
        {
          id: 'nb-quad',
          section: 'modulator',
          diagramTitle: 'Block 3 · Quad ×',
          diagramSymbol: 'φ(t) × Ac sin',
          outputWireLabel: 'pQ(t)',
          blockTitle: 'Quadrature Product Multiplier pQ(t) = Ac sin(ωct)·φ(t)',
          ioSummary: 'Inputs: φ(t), Ac sin(ωct) → Multiplier (×) → Output: Quadrature Sidebands',
          explanation:
            'Multiplies the phase angle φ(t) by the quadrature sine carrier to place the upper and lower sidebands in 90° phase quadrature relative to the main cosine carrier.',
          liveEffectNote: 'Look at the spectrum: carrier is suppressed at fc here—only the two quadrature sidebands appear at fc ± fm!',
          formulaTex: 'p_Q(t) = A_c\\sin(2\\pi f_c t)\\cdot\\phi(t)',
          timeAxisSec: simData.timeAxisSec,
          timeTraces: [
            { label: 'Product pQ(t)', role: 'theory', samples: simData.nbQuadProductSamples },
          ],
          rfSliceCount,
          basebandSliceCount: fullSliceCount,
          defaultZoom: 'baseband',
          timePlotTitle: 'Quad Sidebands pQ(t)',
          specPlotTitle: 'Sidebands |PQ(f)|',
          freqHz: spectra.nbQuad.freqHz,
          specTraces: [{ label: '|PQ(f)| (fc ± fm)', role: 'theory', magValues: spectra.nbQuad.magV }],
          specMinFreqHz: Math.max(0, simData.nbCarrierHz - 1200),
          specMaxFreqHz: simData.nbCarrierHz + 1200,
        },
        {
          id: 'nb-sum',
          section: 'modulator',
          diagramTitle: 'Block 4 · Sum (−)',
          diagramSymbol: 'cos − pQ(t)',
          outputWireLabel: 's_NB(t)',
          blockTitle: 'Summing Junction s_NB(t) ≈ Ac cos(ωct) − Ac sin(ωct)·φ(t)',
          ioSummary: `Inputs: Ac cos(ωct) (+) & pQ(t) (−) → Sum → AM Ripple = ${simData.nbEnvelopeRipplePct.toFixed(1)}%`,
          explanation:
            'Adding the 90°-shifted carrier produces narrowband FM/PM. Because higher Bessel/Taylor terms are omitted, the true envelope swells as Ac√(1 + φ²).',
          liveEffectNote: nbHighBeta
            ? `Large β = ${nbBeta.toFixed(2)} breaks the β ≪ 1 assumption: AM envelope swells by ${simData.nbEnvelopeRipplePct.toFixed(1)}% vs exact constant-envelope FM!`
            : `Small β = ${nbBeta.toFixed(2)} keeps AM envelope ripple at ${simData.nbEnvelopeRipplePct.toFixed(1)}% (nearly constant envelope).`,
          statusLabel: nbHighBeta
            ? `AM ripple ${simData.nbEnvelopeRipplePct.toFixed(1)}%`
            : `Flat env (${simData.nbEnvelopeRipplePct.toFixed(1)}%)`,
          statusTone: nbHighBeta ? 'warning' : 'nominal',
          formulaTex: 's_{\\text{NB}}(t)\\approx A_c\\cos\\omega_c t - \\frac{\\beta A_c}{2}[\\cos(\\omega_c-\\omega_m)t-\\cos(\\omega_c+\\omega_m)t]',
          timeAxisSec: simData.timeAxisSec,
          timeTraces: [
            { label: 'NBFM Sum s_NB(t)', role: 'modulated', samples: simData.nbSumOutputSamples },
            { label: 'Exact cos(ωct+φ)', role: 'theory', samples: simData.nbExactAngleSamples, dashed: true },
          ],
          envelopeUpper: simData.nbSumEnvelopeSamples,
          rfSliceCount: fullSliceCount,
          basebandSliceCount: fullSliceCount,
          defaultZoom: 'baseband',
          timePlotTitle: 's_NB(t) & AM Envelope',
          specPlotTitle: 'NBFM vs Exact |S(f)|',
          freqHz: spectra.nbSum.freqHz,
          specTraces: [
            { label: '|S_NB(f)|', role: 'modulated', magValues: spectra.nbSum.magV },
            { label: '|S_exact(f)|', role: 'theory', magValues: spectra.nbExact.magV, dashed: true },
          ],
          specMinFreqHz: Math.max(0, simData.nbCarrierHz - 1400),
          specMaxFreqHz: simData.nbCarrierHz + 1400,
          bandwidthBracketHz: [
            Math.max(0, simData.nbCarrierHz - simData.carsonBwHz / 2),
            simData.nbCarrierHz + simData.carsonBwHz / 2,
          ],
        },
        {
          id: 'nb-rx',
          section: 'demodulator',
          diagramTitle: 'Channel + RX',
          diagramSymbol: 'BPF → Disc.',
          outputWireLabel: 'm̂(t)',
          blockTitle: 'Channel & Receiver Angle Recovery m̂(t)',
          ioSummary: `Channel (−${attenuationDb.toFixed(1)} dB, σn=${noiseRmsV.toFixed(2)} V) → Limiter/Discriminator → Output`,
          explanation:
            'Passes the narrowband angle-modulated signal through the noisy channel, recovers instantaneous frequency/phase, and low-pass filters back to m̂(t).',
          liveEffectNote: `Carson BT = ${simData.carsonBwHz.toFixed(0)} Hz; channel CNR = ${
            noiseRmsV > 1e-6 ? `${simData.channelSnrDb.toFixed(1)} dB` : '∞ dB'
          }.`,
          formulaTex: '\\hat{m}(t) = \\text{LPF}\\!\\left\\{\\frac{1}{k_f}\\frac{1}{2\\pi}\\frac{d\\phi}{dt}\\right\\}',
          timeAxisSec: simData.timeAxisSec,
          timeTraces: [
            { label: 'Recovered m̂(t)', role: 'recovered', samples: simData.recoveredSamples },
            { label: 'Original m(t)', role: 'message', samples: simData.messageSamples, dashed: true },
          ],
          rfSliceCount: fullSliceCount,
          basebandSliceCount: fullSliceCount,
          defaultZoom: 'baseband',
          timePlotTitle: 'Recovered vs m(t)',
          specPlotTitle: 'Baseband |M̂(f)|',
          freqHz: spectra.rec.freqHz,
          specTraces: [
            { label: '|M̂(f)|', role: 'recovered', magValues: spectra.rec.magV },
            { label: '|M(f)|', role: 'message', magValues: spectra.msg.magV, dashed: true },
          ],
          specMaxFreqHz: Math.max(900, messageFreqHz * 4),
          extraVisual: (
            <OriginalVsRecoveredPlot
              title="NBFM"
              timeAxisSec={simData.timeAxisSec.slice(0, fullSliceCount)}
              originalSamples={simData.messageSamples.slice(0, fullSliceCount)}
              recoveredSamples={simData.recoveredSamples.slice(0, fullSliceCount)}
              height={200}
            />
          ),
        },
      ];
    }

    if (generatorPath === 'vco') {
      const loopTooFast = loopBwHz >= messageFreqHz * 0.55;
      const nonlinearHigh = vcoNonlinPct > 8;
      return [
        {
          id: 'vco-sum',
          section: 'modulator',
          diagramTitle: 'Block 1 · Loop Σ',
          diagramSymbol: 'm(t) + v_corr',
          outputWireLabel: 'v_tune(t)',
          blockTitle: 'Summing Junction: Fast Message m(t) + Slow Loop Feedback v_corr(t)',
          ioSummary: `Inputs: m(t), LPF feedback (BW = ${loopBwHz} Hz) → Summing Σ → VCO Control Voltage`,
          explanation:
            'Because the message is added AFTER the slow loop filter, DC thermal drift is opposed by v_corr(t) while fast AC message fluctuations pass straight to the VCO.',
          liveEffectNote: loopTooFast
            ? `Loop BW (${loopBwHz} Hz) is too close to fm (${messageFreqHz} Hz)! Feedback mistakes m(t) for drift and attenuates it by ${simData.vcoLoopAttenDb.toFixed(1)} dB.`
            : `Slow loop (${loopBwHz} Hz ≪ fm=${messageFreqHz} Hz) rejects DC drift while letting fast m(t) pass (${simData.vcoLoopAttenDb.toFixed(2)} dB loss).`,
          statusLabel: loopTooFast
            ? `Loop cancels m(t) (−${simData.vcoLoopAttenDb.toFixed(1)} dB)`
            : 'Slow loop passes m(t)',
          statusTone: loopTooFast ? 'warning' : 'nominal',
          formulaTex: 'v_{\\text{tune}}(t) = m(t) + v_{\\text{drift}} + v_{\\text{corr}}(t),\\quad f_{\\text{loop}}\\ll f_m',
          timeAxisSec: simData.timeAxisSec,
          timeTraces: [
            { label: 'VCO v_tune(t)', role: 'carrier', samples: simData.vcoTuneVoltageSamples },
            { label: 'Loop v_corr(t)', role: 'noise', samples: simData.vcoLoopFeedbackSamples },
            { label: 'Message m(t)', role: 'message', samples: simData.messageSamples, dashed: true },
          ],
          rfSliceCount: fullSliceCount,
          basebandSliceCount: fullSliceCount,
          defaultZoom: 'baseband',
          timePlotTitle: 'Σ Control v_tune(t)',
          specPlotTitle: 'Control |V_tune(f)|',
          freqHz: spectra.vcoTune.freqHz,
          specTraces: [
            { label: '|V_tune(f)|', role: 'carrier', magValues: spectra.vcoTune.magV },
            { label: '|M(f)|', role: 'message', magValues: spectra.msg.magV, dashed: true },
          ],
          specMaxFreqHz: Math.max(900, messageFreqHz * 4),
        },
        {
          id: 'vco-tank',
          section: 'modulator',
          diagramTitle: 'Block 2 · VCO Tank',
          diagramSymbol: 'Varactor LC',
          outputWireLabel: 's_VCO(t)',
          blockTitle: 'Direct Wideband Varactor VCO Oscillator s_VCO(t)',
          ioSummary: `Input: v_tune(t) → Varactor Tank (NL=${vcoNonlinPct}%, Drift=${vcoDriftHz >= 0 ? '+' : ''}${vcoDriftHz} Hz) → Wideband RF`,
          explanation:
            'Varying a varactor diode capacitance inside an LC tank modulates instantaneous frequency directly. Quadratic varactor curvature generates 2nd-harmonic distortion unless predistorted.',
          liveEffectNote: nonlinearHigh
            ? `Varactor nonlinearity (${vcoNonlinPct}%) curves the f_inst vs V slope, spreading harmonic sidebands across Carson band.`
            : `Low nonlinearity (${vcoNonlinPct}%) produces nearly clean linear frequency deviation Δf = ${simData.formulaOutputDevHz} Hz.`,
          statusLabel: nonlinearHigh ? `NL ${vcoNonlinPct}% distortion` : 'Linear VCO tuning',
          statusTone: nonlinearHigh ? 'warning' : 'nominal',
          formulaTex: 'f_i(t) = f_c + \\Delta f_{\\text{drift}} + k_f m(t) + c_2 m^2(t)',
          timeAxisSec: simData.timeAxisSec,
          timeTraces: [
            { label: 'VCO Output s(t)', role: 'modulated', samples: simData.vcoDistortedSamples },
            { label: 'Ideal Linear VCO', role: 'theory', samples: simData.vcoIdealSamples, dashed: true },
          ],
          rfSliceCount,
          basebandSliceCount: rfSliceCount,
          defaultZoom: 'rf',
          timePlotTitle: 'VCO Output s_VCO(t)',
          specPlotTitle: 'VCO vs Ideal |S(f)|',
          freqHz: spectra.vcoDist.freqHz,
          specTraces: [
            { label: 'Active VCO', role: 'modulated', magValues: spectra.vcoDist.magV },
            { label: 'Ideal Linear', role: 'theory', magValues: spectra.vcoIdeal.magV, dashed: true },
          ],
          specMinFreqHz: Math.max(0, finalCenterHz - 2200),
          specMaxFreqHz: finalCenterHz + 2200,
          bandwidthBracketHz: [
            Math.max(0, finalCenterHz - simData.carsonBwHz / 2),
            finalCenterHz + simData.carsonBwHz / 2,
          ],
          extraVisual: (
            <TheoryCurvePlot
              title="VCO Tuning Characteristic f_inst"
              xLabel="Tuning Voltage v_tune (V)"
              yLabel="Instantaneous Freq (Hz)"
              xUnit="V"
              yUnit="Hz"
              series={[
                { label: 'Nonlinear Varactor', role: 'modulated', x: simData.vcoCurveVoltV, y: simData.vcoCurveNonlinFreqHz },
                { label: 'Ideal Linear VCO', role: 'theory', x: simData.vcoCurveVoltV, y: simData.vcoCurveLinearFreqHz, dashed: true },
              ]}
              xRange={[-1.5, 1.5]}
              yRange={[
                Math.floor(finalCenterHz - simData.formulaOutputDevHz * 1.8 - Math.abs(vcoDriftHz)),
                Math.ceil(finalCenterHz + simData.formulaOutputDevHz * 2.2 + Math.abs(vcoDriftHz)),
              ]}
              height={195}
            />
          ),
        },
        {
          id: 'vco-pll',
          section: 'modulator',
          diagramTitle: 'Block 3 · ÷N & PLL',
          diagramSymbol: `÷${Math.max(4, multN1 * multN2)} vs Xtal`,
          outputWireLabel: 'AFC Lock',
          blockTitle: `Frequency Divider (÷${Math.max(4, multN1 * multN2)}) & Crystal Phase Detector Loop`,
          ioSummary: `Divides RF down to ${(finalCenterHz / Math.max(4, multN1 * multN2)).toFixed(0)} Hz reference, compares vs Crystal, drives Slow Loop Filter`,
          explanation:
            'Because phase detectors operate best at kHz–MHz reference speeds, ÷N scales the VCO down to a crystal oscillator fc/N. Adjusting N tunes channels with one crystal!',
          liveEffectNote: `Residual AFC error after 40 ms loop settling: ${afcSlice.curErr.toFixed(1)} Hz (free drift ${vcoDriftHz >= 0 ? '+' : ''}${vcoDriftHz} Hz).`,
          formulaTex: 'f_{\\text{VCO}} = N\\cdot f_{\\text{crystal}},\\quad \\text{Error } e_{\\text{DC}} \\to 0',
          timeAxisSec: simData.timeAxisSec,
          timeTraces: [
            { label: 'Divided VCO ÷N', role: 'carrier', samples: simData.vcoDividedSamples },
            { label: 'Crystal Ref fc/N', role: 'theory', samples: simData.vcoCrystalRefSamples, dashed: true },
          ],
          rfSliceCount: fullSliceCount,
          basebandSliceCount: fullSliceCount,
          defaultZoom: 'baseband',
          timePlotTitle: '÷N VCO vs Crystal',
          specPlotTitle: 'Divided |V_div(f)|',
          freqHz: spectra.vcoDiv.freqHz,
          specTraces: [
            { label: '|V_div(f)|', role: 'carrier', magValues: spectra.vcoDiv.magV },
            { label: '|Crystal(f)|', role: 'theory', magValues: spectra.vcoRef.magV, dashed: true },
          ],
          specMaxFreqHz: Math.max(2000, (finalCenterHz / Math.max(4, multN1 * multN2)) * 2.5),
          extraVisual: (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-[var(--text-secondary)]">
                  Animated AFC Drift Cancellation (Loop BW = {loopBwHz} Hz)
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      if (afcProgress >= 0.99) setAfcProgress(0.05);
                      setAfcAnimating((v) => !v);
                    }}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-[var(--border-hairline)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)]"
                  >
                    {afcAnimating ? (
                      <>
                        <Pause className="h-3 w-3" aria-hidden="true" />
                        <span>Pause</span>
                      </>
                    ) : (
                      <>
                        <Play className="h-3 w-3" aria-hidden="true" />
                        <span>Animate</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAfcProgress(0.05);
                      setAfcAnimating(true);
                    }}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)]"
                  >
                    <RotateCw className="h-3 w-3" aria-hidden="true" />
                    <span>Replay</span>
                  </button>
                </div>
              </div>
              <TheoryCurvePlot
                title="AFC Carrier Drift Settling"
                xLabel="Loop Time (ms)"
                yLabel="Carrier Drift Error (Hz)"
                xUnit="ms"
                yUnit="Hz"
                series={[
                  { label: 'AFC stabilized', role: 'recovered', x: afcSlice.t, y: afcSlice.stab },
                  { label: 'Free VCO drift', role: 'noise', x: afcSlice.t, y: afcSlice.free, dashed: true },
                ]}
                xRange={[0, 40]}
                yRange={[-Math.max(100, Math.abs(vcoDriftHz) + 80), Math.max(100, Math.abs(vcoDriftHz) + 80)]}
                kneeAnnotation={{
                  x: afcSlice.t[Math.max(0, afcSlice.t.length - 1)] ?? 0,
                  y: afcSlice.curErr,
                  label: `${afcSlice.curErr.toFixed(1)} Hz`,
                }}
                height={180}
              />
            </div>
          ),
        },
        {
          id: 'vco-rx',
          section: 'demodulator',
          diagramTitle: 'Channel + RX',
          diagramSymbol: 'BPF → Disc.',
          outputWireLabel: 'm̂(t)',
          blockTitle: 'Channel & Receiver Discriminator Output m̂(t)',
          ioSummary: `Channel (−${attenuationDb.toFixed(1)} dB, σn=${noiseRmsV.toFixed(2)} V) → RX BPF & Discriminator → Recovered m̂(t)`,
          explanation:
            'Recovers the baseband waveform to expose any varactor harmonic distortion or low-frequency loop cancellation induced at the transmitter.',
          liveEffectNote: loopTooFast
            ? 'Amplitude of m̂(t) drops visibly because the wide loop filter cancelled low-frequency modulation!'
            : nonlinearHigh
            ? 'Asymmetry between positive & negative peaks reflects quadratic varactor nonlinearity.'
            : 'Clean waveform match confirms drift stabilization without baseband distortion.',
          formulaTex: '\\hat{m}(t)\\propto m_{\\text{tune}}(t)+c_2 m_{\\text{tune}}^2(t)',
          timeAxisSec: simData.timeAxisSec,
          timeTraces: [
            { label: 'Recovered m̂(t)', role: 'recovered', samples: simData.recoveredSamples },
            { label: 'Original m(t)', role: 'message', samples: simData.messageSamples, dashed: true },
          ],
          rfSliceCount: fullSliceCount,
          basebandSliceCount: fullSliceCount,
          defaultZoom: 'baseband',
          timePlotTitle: 'Recovered vs m(t)',
          specPlotTitle: 'Baseband |M̂(f)|',
          freqHz: spectra.rec.freqHz,
          specTraces: [
            { label: '|M̂(f)|', role: 'recovered', magValues: spectra.rec.magV },
            { label: '|M(f)|', role: 'message', magValues: spectra.msg.magV, dashed: true },
          ],
          specMaxFreqHz: Math.max(900, messageFreqHz * 4),
          extraVisual: (
            <OriginalVsRecoveredPlot
              title="Direct VCO"
              timeAxisSec={simData.timeAxisSec.slice(0, fullSliceCount)}
              originalSamples={simData.messageSamples.slice(0, fullSliceCount)}
              recoveredSamples={simData.recoveredSamples.slice(0, fullSliceCount)}
              height={200}
            />
          ),
        },
      ];
    }

    // Default Route: Indirect (Armstrong) Wideband FM Generator (Slides 46, 51-52)
    return [
      {
        id: 'arm-nbfm',
        section: 'modulator',
        diagramTitle: 'Block 1 · NB Mod',
        diagramSymbol: `fc1=${nbfmCarrierHz}, Δf=${nbfmDevHz}`,
        outputWireLabel: 's1(t)',
        blockTitle: 'Crystal-Stabilized Narrowband Modulator Stage s1(t)',
        ioSummary: `Input: m(t) → NBFM/NBPM on crystal f1 = ${nbfmCarrierHz} Hz → Output: Δf1 = ${nbfmDevHz} Hz (β1 = ${(
          nbfmDevHz / Math.max(1, messageFreqHz)
        ).toFixed(2)})`,
        explanation:
          'Starts with an ultra-stable crystal oscillator at a low carrier f1 where narrowband modulation (Δf1 ≪ fm) stays completely linear and drift-free.',
        liveEffectNote: `Stage 1 builds stability first: β1 = ${(nbfmDevHz / Math.max(1, messageFreqHz)).toFixed(2)}, Δf1 = ${nbfmDevHz} Hz.`,
        formulaTex: 's_1(t) = A_c\\cos\\!\\left(2\\pi f_1 t + 2\\pi \\Delta f_1 \\int m\\,d\\tau\\right)',
        timeAxisSec: simData.timeAxisSec,
        timeTraces: [
          { label: 'NBFM s1(t)', role: 'carrier', samples: simData.armstrongNbfmStage.timeSamples },
          { label: 'Message m(t)', role: 'message', samples: simData.messageSamples, dashed: true },
        ],
        rfSliceCount,
        basebandSliceCount: fullSliceCount,
        defaultZoom: 'baseband',
        timePlotTitle: 'NBFM Stage s1(t)',
        specPlotTitle: 'NBFM Spectrum |S1(f)|',
        freqHz: simData.armstrongNbfmStage.freqHz,
        specTraces: [{ label: `|S1(f)| (fc=${nbfmCarrierHz})`, role: 'carrier', magValues: simData.armstrongNbfmStage.magV }],
        specMaxFreqHz: nbfmCarrierHz * 2.5 + 800,
      },
      {
        id: 'arm-nl',
        section: 'modulator',
        diagramTitle: `Block 2 · x^${multN1} NL`,
        diagramSymbol: `cos^${multN1}(θ1)`,
        outputWireLabel: 'v_NL(t)',
        blockTitle: `Nonlinear Harmonic Generator (x^${multN1}) Before BPF`,
        ioSummary: `Input: s1(t) → Nonlinear Device (aN s1^${multN1}) → Generates DC, f1, ..., ${multN1}·f1 Harmonics`,
        explanation:
          'A frequency multiplier is simply a nonlinear device (class-C amplifier / diode) whose power expansion cos^N(θ) creates harmonics at integer multiples k·f1.',
        liveEffectNote: `Raising cos(θ1) to power ${multN1} shifts energy up to ${fcMult1} Hz alongside lower harmonics waiting to be filtered out.`,
        formulaTex: `\\cos^{${multN1}}(\\theta_1) \\to \\cdots + a_{${multN1}}\\cos(${multN1}\\theta_1)`,
        timeAxisSec: simData.timeAxisSec,
        timeTraces: [
          { label: `Nonlinear (s1)^${multN1}`, role: 'theory', samples: simData.armstrongMult1NonlinSamples },
        ],
        rfSliceCount,
        basebandSliceCount: rfSliceCount,
        defaultZoom: 'rf',
        timePlotTitle: `Nonlinear (s1)^${multN1} Wave`,
        specPlotTitle: 'Harmonics Pre-BPF',
        freqHz: spectra.armNl.freqHz,
        specTraces: [{ label: 'Pre-BPF Harmonics', role: 'theory', magValues: spectra.armNl.magV }],
        specMaxFreqHz: fcMult1 + 1400,
      },
      {
        id: 'arm-mult1',
        section: 'modulator',
        diagramTitle: `Block 3 · BPF ×${multN1}`,
        diagramSymbol: `fc=${fcMult1}, Δf=${nbfmDevHz * multN1}`,
        outputWireLabel: 's_N1(t)',
        blockTitle: `First Multiplier Bandpass Filter (×${multN1}) → Scales BOTH fc & Δf`,
        ioSummary: `Input: v_NL(t) → BPF @ ${fcMult1} Hz → Output: Δf = ${nbfmDevHz * multN1} Hz, β = ${(
          (nbfmDevHz * multN1) /
          Math.max(1, messageFreqHz)
        ).toFixed(2)}`,
        explanation:
          'Isolates the N1-th harmonic! Because the total angle θ(t) is multiplied by N1, BOTH the carrier frequency AND the deviation (Δf, β) scale by N1—along with phase noise (+20 log10 N1 dB).',
        liveEffectNote: `Phase noise rises by +${(20 * Math.log10(multN1)).toFixed(1)} dB here (20 log10 ${multN1}); keep early NBFM oscillator clean!`,
        formulaTex: `a_{${multN1}}\\cos[${multN1}(2\\pi f_1 t + \\phi(t))],\\quad \\Delta L = 20\\log_{10}N_1`,
        timeAxisSec: simData.timeAxisSec,
        timeTraces: [
          { label: `Filtered ×${multN1}`, role: 'modulated', samples: simData.armstrongMult1Stage.timeSamples },
        ],
        rfSliceCount,
        basebandSliceCount: rfSliceCount,
        defaultZoom: 'rf',
        timePlotTitle: `Post-BPF ×${multN1} Wave`,
        specPlotTitle: `×${multN1} Spectrum`,
        freqHz: simData.armstrongMult1Stage.freqHz,
        specTraces: [{ label: `fc=${fcMult1} Hz`, role: 'modulated', magValues: simData.armstrongMult1Stage.magV }],
        specMaxFreqHz: fcMult1 + 1400,
        extraVisual: (
          <TheoryCurvePlot
            title="Multiplier Phase Noise +20log10(N)"
            xLabel="Total Multiplication Factor N"
            yLabel="Phase Noise Rise (dB)"
            xUnit="×"
            yUnit="dB"
            series={[
              { label: '20 log10(N)', role: 'noise', x: multNoiseCurve.nVals, y: multNoiseCurve.dbVals },
            ]}
            xRange={[1, 16]}
            yRange={[0, 26]}
            kneeAnnotation={{
              x: simData.totalMultFactor,
              y: 20 * Math.log10(simData.totalMultFactor),
              label: `×${simData.totalMultFactor}: +${(20 * Math.log10(simData.totalMultFactor)).toFixed(1)} dB`,
            }}
            height={195}
          />
        ),
      },
      {
        id: 'arm-mix-pre',
        section: 'modulator',
        diagramTitle: 'Block 4 · LO Mixer',
        diagramSymbol: `× cos(ωLO)`,
        outputWireLabel: 'v_mix(t)',
        blockTitle: `Frequency Translator (Mixer × Crystal LO @ ${mixerLoHz} Hz) → Sum & Diff`,
        ioSummary: `Inputs: s_N1(t) @ ${fcMult1} Hz & LO @ ${mixerLoHz} Hz → Mixer → Dual Images`,
        explanation:
          'Shifts the intermediate FM carrier without modifying its phase deviation Δf! Before filtering, mixing produces both sum (N1·f1 + fLO) and difference (|N1·f1 − fLO|) copies.',
        liveEffectNote: `Observe two FM clusters at |${fcMult1} − ${mixerLoHz}| = ${Math.abs(
          fcMult1 - mixerLoHz,
        )} Hz and ${fcMult1 + mixerLoHz} Hz before BPF.`,
        formulaTex: '\\cos(N_1\\theta_1)\\cos\\omega_{\\text{LO}}t = \\tfrac{1}{2}[\\cos(N_1\\theta_1+\\omega_{\\text{LO}}t)+\\cos(N_1\\theta_1-\\omega_{\\text{LO}}t)]',
        timeAxisSec: simData.timeAxisSec,
        timeTraces: [
          { label: 'Mixer Pre-BPF', role: 'carrier', samples: simData.armstrongMixerPreBpfSamples },
        ],
        rfSliceCount,
        basebandSliceCount: rfSliceCount,
        defaultZoom: 'rf',
        timePlotTitle: 'Pre-BPF Mixer Output',
        specPlotTitle: 'Sum & Diff Images',
        freqHz: spectra.armMixPre.freqHz,
        specTraces: [{ label: '|V_mix(f)|', role: 'carrier', magValues: spectra.armMixPre.magV }],
        specMaxFreqHz: fcMult1 + mixerLoHz + 1200,
      },
      {
        id: 'arm-mix-bpf',
        section: 'modulator',
        diagramTitle: 'Block 5 · Mix BPF',
        diagramSymbol: `${mixerSign === 'sum' ? 'Sum' : 'Diff'} ${fcMix}`,
        outputWireLabel: 's_mix(t)',
        blockTitle: `Mixer Bandpass Filter → Shifts Carrier to ${fcMix} Hz (Δf UNCHANGED!)`,
        ioSummary: `Selected ${mixerSign === 'sum' ? 'Sum' : 'Difference'} Sideband @ fc = ${fcMix} Hz, Δf stays ${nbfmDevHz * multN1} Hz`,
        explanation:
          'Unlike a multiplier, mixing ONLY shifts the center carrier frequency (f_LO ± N1 f1). Instantaneous frequency deviation Δf and β remain strictly unchanged!',
        liveEffectNote: `fc shifted from ${fcMult1} Hz → ${fcMix} Hz while Δf stayed fixed at ${nbfmDevHz * multN1} Hz.`,
        formulaTex: `f_{\\text{mix}} = |N_1 f_1 ${mixerSign === 'sum' ? '+' : '-'} f_{\\text{LO}}| = ${fcMix}\\text{ Hz},\\; \\Delta f \\text{ unchanged}`,
        timeAxisSec: simData.timeAxisSec,
        timeTraces: [
          { label: `Mixer BPF (${fcMix} Hz)`, role: 'carrier', samples: simData.armstrongMixerStage.timeSamples },
        ],
        rfSliceCount,
        basebandSliceCount: rfSliceCount,
        defaultZoom: 'rf',
        timePlotTitle: 'Translated FM Wave',
        specPlotTitle: 'Mixer BPF Spectrum',
        freqHz: simData.armstrongMixerStage.freqHz,
        specTraces: [{ label: `fc=${fcMix} Hz`, role: 'carrier', magValues: simData.armstrongMixerStage.magV }],
        specMaxFreqHz: fcMult1 + mixerLoHz + 1200,
      },
      {
        id: 'arm-mult2',
        section: 'modulator',
        diagramTitle: `Block 6 · ×${multN2} PA`,
        diagramSymbol: `fc=${finalCenterHz}, Δf=${simData.formulaOutputDevHz}`,
        outputWireLabel: 's_FM(t)',
        blockTitle: `Final Multiplier (×${multN2}) & Power Amplifier Output s_FM(t)`,
        ioSummary: `Final Output: fc = ${finalCenterHz} Hz, Δf_out = ${simData.formulaOutputDevHz} Hz (${simData.totalMultFactor}×), β_out = ${simData.betaOut.toFixed(2)}`,
        explanation:
          'Second multiplier ×N2 boosts deviation to full wideband broadcast width while the class-C Power Amplifier transmits constant-envelope RF efficiently.',
        liveEffectNote: `Carson BT = ${simData.carsonBwHz.toFixed(0)} Hz; measured 99% power BW = ${simData.measuredBw99Hz.toFixed(0)} Hz.`,
        formulaTex: `\\Delta f_{\\text{out}} = N_1 N_2 \\Delta f_1 = ${simData.formulaOutputDevHz}\\text{ Hz},\\quad B_T=2(\\Delta f_{\\text{out}}+W)`,
        timeAxisSec: simData.timeAxisSec,
        timeTraces: [
          { label: `Final WBFM (${finalCenterHz} Hz)`, role: 'modulated', samples: simData.armstrongFinalStage.timeSamples },
        ],
        rfSliceCount,
        basebandSliceCount: rfSliceCount,
        defaultZoom: 'rf',
        timePlotTitle: 'Final PA Output s_FM(t)',
        specPlotTitle: 'Wideband Spectrum',
        freqHz: simData.armstrongFinalStage.freqHz,
        specTraces: [{ label: '|S_FM(f)|', role: 'modulated', magValues: simData.armstrongFinalStage.magV }],
        specMinFreqHz: Math.max(0, finalCenterHz - Math.max(2200, simData.carsonBwHz * 0.75)),
        specMaxFreqHz: maxSpecAxis,
        bandwidthBracketHz: [
          Math.max(0, finalCenterHz - simData.carsonBwHz / 2),
          finalCenterHz + simData.carsonBwHz / 2,
        ],
        extraVisual: (
          <div className="rounded-lg bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3.5 space-y-2">
            <div className="text-xs font-semibold text-[var(--text-primary)]">
              Armstrong Stage-by-Stage Scaling Summary
            </div>
            <table className="w-full text-left border-collapse text-[11px] font-mono tabular-nums">
              <thead>
                <tr className="border-b border-[var(--border-hairline)] text-[var(--text-muted)]">
                  <th className="py-1 font-sans font-medium">Block Stage</th>
                  <th className="py-1 font-sans font-medium">Carrier fc</th>
                  <th className="py-1 font-sans font-medium">Deviation Δf</th>
                  <th className="py-1 font-sans font-medium">Index β</th>
                  <th className="py-1 font-sans font-medium">Phase Noise</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)]">
                {simData.armstrongStageLabels.map((lbl, idx) => (
                  <tr key={`${idx}-${lbl}`}>
                    <td className="py-1 font-sans text-[var(--text-primary)] font-medium">{lbl}</td>
                    <td className="py-1">{simData.armstrongStageCarriersHz[idx]} Hz</td>
                    <td className="py-1 text-[var(--accent-primary)]">{simData.armstrongStageDevsHz[idx]} Hz</td>
                    <td className="py-1">
                      {(simData.armstrongStageDevsHz[idx] / Math.max(1, messageFreqHz)).toFixed(2)}
                    </td>
                    <td className="py-1">+{simData.armstrongPhaseNoisePenaltyDb[idx].toFixed(1)} dB</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ),
      },
      {
        id: 'arm-rx',
        section: 'demodulator',
        diagramTitle: 'Channel + RX',
        diagramSymbol: 'BPF → Disc.',
        outputWireLabel: 'm̂(t)',
        blockTitle: 'Channel & Receiver Wideband Discriminator Output m̂(t)',
        ioSummary: `Channel (−${attenuationDb.toFixed(1)} dB, σn=${noiseRmsV.toFixed(2)} V) → RX BPF @ ${finalCenterHz} Hz → Recovered m̂(t)`,
        explanation:
          'Passes the crystal-stable wideband FM signal through the noisy channel and demodulates instantaneous frequency back to baseband audio/waveform.',
        liveEffectNote: `Because β_out = ${simData.betaOut.toFixed(2)}, FM threshold processing lifts output SNR to ${
          noiseRmsV > 1e-6 ? `${simData.outputSnrDb.toFixed(1)} dB` : '∞ dB'
        }.`,
        formulaTex: '\\hat{m}(t)=\\text{LPF}\\!\\left\\{\\frac{1}{\\Delta f_{\\text{out}}}\\frac{1}{2\\pi}\\frac{d\\theta_{\\text{RX}}}{dt}\\right\\}',
        timeAxisSec: simData.timeAxisSec,
        timeTraces: [
          { label: 'Recovered m̂(t)', role: 'recovered', samples: simData.recoveredSamples },
          { label: 'Original m(t)', role: 'message', samples: simData.messageSamples, dashed: true },
        ],
        rfSliceCount: fullSliceCount,
        basebandSliceCount: fullSliceCount,
        defaultZoom: 'baseband',
        timePlotTitle: 'Recovered vs m(t)',
        specPlotTitle: 'Baseband |M̂(f)|',
        freqHz: spectra.rec.freqHz,
        specTraces: [
          { label: '|M̂(f)|', role: 'recovered', magValues: spectra.rec.magV },
          { label: '|M(f)|', role: 'message', magValues: spectra.msg.magV, dashed: true },
        ],
        specMaxFreqHz: Math.max(900, messageFreqHz * 4),
        extraVisual: (
          <OriginalVsRecoveredPlot
            title="Armstrong"
            timeAxisSec={simData.timeAxisSec.slice(0, fullSliceCount)}
            originalSamples={simData.messageSamples.slice(0, fullSliceCount)}
            recoveredSamples={simData.recoveredSamples.slice(0, fullSliceCount)}
            height={200}
          />
        ),
      },
    ];
  }, [
    generatorPath,
    angleMode,
    nbBeta,
    messageFreqHz,
    nbfmCarrierHz,
    nbfmDevHz,
    multN1,
    multN2,
    mixerLoHz,
    mixerSign,
    fcMult1,
    fcMix,
    finalCenterHz,
    vcoNonlinPct,
    vcoDriftHz,
    loopBwHz,
    attenuationDb,
    noiseRmsV,
    simData,
    spectra,
    multNoiseCurve,
    afcSlice,
    afcAnimating,
    afcProgress,
    rfSliceCount,
    fullSliceCount,
    maxSpecAxis,
  ]);

  const readouts: ReadoutItem[] = [
    {
      id: 'beta-out',
      label: 'Output Modulation Index β_out',
      measured: simData.betaOut.toFixed(2),
      formula:
        generatorPath === 'narrowband'
          ? nbBeta.toFixed(2)
          : ((nbfmDevHz * multN1 * multN2) / Math.max(1, messageFreqHz)).toFixed(2),
      unit: '',
      definition:
        generatorPath === 'narrowband'
          ? 'Small-angle index β ≪ 1'
          : `β_out = N·β1 (${multN1}×${multN2} = ${simData.totalMultFactor}×)`,
      matchesFormula: true,
    },
    {
      id: 'dev-out',
      label: 'Output Deviation Δf_out',
      measured: simData.outputDevHz.toFixed(0),
      formula: simData.formulaOutputDevHz.toFixed(0),
      unit: 'Hz',
      definition:
        generatorPath === 'narrowband'
          ? `Δf = β·fm = ${simData.formulaOutputDevHz.toFixed(0)} Hz`
          : `Δf_out = ${simData.totalMultFactor} × ${nbfmDevHz} Hz`,
      matchesFormula:
        generatorPath === 'armstrong' && sourceKind === 'sinusoid' && angleMode === 'fm'
          ? Math.abs(simData.outputDevHz - simData.formulaOutputDevHz) <=
            Math.max(45, simData.formulaOutputDevHz * 0.15)
          : null,
    },
    {
      id: 'bw',
      label: 'Carson vs Measured 99% BW',
      measured: simData.measuredBw99Hz.toFixed(0),
      formula: simData.carsonBwHz.toFixed(0),
      unit: 'Hz',
      definition: 'BT = 2(Δf_out + W) around final carrier',
      matchesFormula:
        Math.abs(simData.measuredBw99Hz - simData.carsonBwHz) <=
        Math.max(250, simData.carsonBwHz * 0.35),
    },
    {
      id: 'power-snr',
      label: 'TX Power / Output SNR',
      measured: `${simData.totalTxPowerW.toFixed(2)} W`,
      formula: `${(0.5 * carrierAmpV * carrierAmpV).toFixed(2)} W`,
      unit: noiseRmsV > 1e-6 ? `(${simData.outputSnrDb.toFixed(1)} dB)` : '(∞ dB)',
      definition: `Pt = Ac²/2; Out SNR vs CNR ${simData.channelSnrDb.toFixed(1)} dB`,
      matchesFormula: Math.abs(simData.totalTxPowerW - 0.5 * carrierAmpV * carrierAmpV) < 0.08,
    },
  ];

  const observations = [
    generatorPath === 'narrowband'
      ? `Narrowband approximation keeps envelope nearly flat (${simData.nbEnvelopeRipplePct.toFixed(
          1,
        )}% ripple at β = ${nbBeta.toFixed(2)}), but pushing β > 0.4 injects visible AM envelope swelling.`
      : generatorPath === 'vco'
      ? `Direct VCO loop BW (${loopBwHz} Hz) must stay far below fm (${messageFreqHz} Hz): raising loop BW near fm lets feedback cancel m(t) (−${simData.vcoLoopAttenDb.toFixed(
          1,
        )} dB attenuation).`
      : `Armstrong multipliers (×${multN1} and ×${multN2}) scale NBFM deviation from ${nbfmDevHz} Hz to ${simData.formulaOutputDevHz} Hz (${simData.totalMultFactor}×), while the LO mixer shifts carrier to ${fcMix} Hz with Δf unchanged.`,
    generatorPath === 'armstrong'
      ? `Each ×N frequency multiplier increases phase-noise floor by +20 log10(N) (+${(
          20 * Math.log10(simData.totalMultFactor)
        ).toFixed(1)} dB total), which is why low-phase-noise crystal oscillators start the chain.`
      : generatorPath === 'vco'
      ? `Varactor nonlinearity (${vcoNonlinPct}%) bends the f_inst vs v_tune curve, while the ÷${Math.max(
          4,
          multN1 * multN2,
        )} AFC loop pulls DC drift (${vcoDriftHz} Hz) toward ${afcSlice.curErr.toFixed(1)} Hz.`
      : `Switching between FM (with integrator) and PM (direct message phase) swaps whether phase or instantaneous frequency tracks m(t) directly.`,
    `Measured 99% power bandwidth (${simData.measuredBw99Hz.toFixed(0)} Hz) tracks Carson's prediction BT = ${simData.carsonBwHz.toFixed(0)} Hz across the transmitter output.`,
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
          freqMaxHz={320}
        />

        <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 space-y-3.5">
          <h2 className="text-sm font-semibold text-[var(--text-primary)] pb-2 border-b border-[var(--border-hairline)]">
            Angle Transmitter Architecture &amp; Tuning
          </h2>

          <div>
            <span className="block text-xs text-[var(--text-secondary)] mb-1.5">
              Generation Method (Click to rebuild blocks)
            </span>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'armstrong', label: 'Armstrong' },
                  { id: 'narrowband', label: 'Narrowband' },
                  { id: 'vco', label: 'Direct VCO' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setGeneratorPath(opt.id)}
                  className={`px-2 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
                    generatorPath === opt.id
                      ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                      : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            {(
              [
                { id: 'fm', label: 'FM (Integrator)' },
                { id: 'pm', label: 'PM (Direct φ)' },
              ] as const
            ).map((modeOpt) => (
              <button
                key={modeOpt.id}
                type="button"
                onClick={() => setAngleMode(modeOpt.id)}
                className={`px-2 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                  angleMode === modeOpt.id
                    ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                    : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                }`}
              >
                {modeOpt.label}
              </button>
            ))}
          </div>

          {/* Quick educational presets */}
          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              onClick={() => {
                setGeneratorPath('armstrong');
                setNbfmDevHz(45);
                setMultN1(3);
                setMultN2(3);
                setMixerSign('sum');
              }}
              className="px-1.5 py-1 text-[11px] font-medium rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              Crystal ×9
            </button>
            <button
              type="button"
              onClick={() => {
                setGeneratorPath('narrowband');
                setNbBeta(0.95);
              }}
              className="px-1.5 py-1 text-[11px] font-medium rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              NB Ripple
            </button>
            <button
              type="button"
              onClick={() => {
                setGeneratorPath('vco');
                setLoopBwHz(240);
                setVcoNonlinPct(22);
              }}
              className="px-1.5 py-1 text-[11px] font-medium rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              Fast Loop BW
            </button>
          </div>

          {generatorPath === 'narrowband' ? (
            <label className="block space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-[var(--text-secondary)]">Narrowband index β</span>
                <span className="font-mono tabular-nums font-medium">{nbBeta.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min={0.1}
                max={1.35}
                step={0.05}
                value={nbBeta}
                onChange={(e) => setNbBeta(Number(e.target.value))}
                className="w-full accent-[var(--accent-primary)]"
              />
            </label>
          ) : generatorPath === 'armstrong' ? (
            <div className="space-y-3">
              <label className="block space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-[var(--text-secondary)]">NBFM input deviation Δf1</span>
                  <span className="font-mono tabular-nums font-medium">{nbfmDevHz} Hz</span>
                </div>
                <input
                  type="range"
                  min={20}
                  max={80}
                  step={5}
                  value={nbfmDevHz}
                  onChange={(e) => setNbfmDevHz(Number(e.target.value))}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>

              <div className="grid grid-cols-2 gap-2.5">
                <label className="block space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-[var(--text-secondary)]">Mult N1</span>
                    <span className="font-mono tabular-nums font-medium">×{multN1}</span>
                  </div>
                  <input
                    type="range"
                    min={2}
                    max={4}
                    step={1}
                    value={multN1}
                    onChange={(e) => setMultN1(Number(e.target.value))}
                    className="w-full accent-[var(--accent-primary)]"
                  />
                </label>
                <label className="block space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-[var(--text-secondary)]">Mult N2</span>
                    <span className="font-mono tabular-nums font-medium">×{multN2}</span>
                  </div>
                  <input
                    type="range"
                    min={2}
                    max={4}
                    step={1}
                    value={multN2}
                    onChange={(e) => setMultN2(Number(e.target.value))}
                    className="w-full accent-[var(--accent-primary)]"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => setMixerSign('sum')}
                  className={`px-2 py-1 text-[11px] font-medium rounded border transition-colors ${
                    mixerSign === 'sum'
                      ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                      : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                  }`}
                >
                  Mix Sum (+{mixerLoHz} Hz)
                </button>
                <button
                  type="button"
                  onClick={() => setMixerSign('diff')}
                  className={`px-2 py-1 text-[11px] font-medium rounded border transition-colors ${
                    mixerSign === 'diff'
                      ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                      : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                  }`}
                >
                  Mix Diff (−{mixerLoHz} Hz)
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <label className="block space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-[var(--text-secondary)]">Slow Loop Filter BW</span>
                  <span className="font-mono tabular-nums font-medium">{loopBwHz} Hz</span>
                </div>
                <input
                  type="range"
                  min={10}
                  max={280}
                  step={10}
                  value={loopBwHz}
                  onChange={(e) => setLoopBwHz(Number(e.target.value))}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-[var(--text-secondary)]">VCO thermal drift</span>
                  <span className="font-mono tabular-nums font-medium">
                    {vcoDriftHz >= 0 ? '+' : ''}
                    {vcoDriftHz} Hz
                  </span>
                </div>
                <input
                  type="range"
                  min={-400}
                  max={400}
                  step={20}
                  value={vcoDriftHz}
                  onChange={(e) => setVcoDriftHz(Number(e.target.value))}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-[var(--text-secondary)]">Varactor nonlinearity</span>
                  <span className="font-mono tabular-nums font-medium">{vcoNonlinPct}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={35}
                  step={1}
                  value={vcoNonlinPct}
                  onChange={(e) => setVcoNonlinPct(Number(e.target.value))}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>
            </div>
          )}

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
              max={0.2}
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
          title={`FM/PM Generation Blocks: ${
            generatorPath === 'narrowband'
              ? 'Direct Narrowband Angle Modulator (β ≪ 1)'
              : generatorPath === 'vco'
              ? 'Direct Wideband VCO + Stabilized PLL/AFC Loop'
              : `Indirect Armstrong Chain (Crystal → ×${multN1} → Mixer → ×${multN2})`
          }`}
          subtitle="Click any block in the schematic or scroll down to inspect every intermediate signal waveform, harmonic spectrum, varactor curve, and loop behavior."
          blocks={blocks}
          defaultSelectedId={
            generatorPath === 'narrowband'
              ? 'nb-sum'
              : generatorPath === 'vco'
              ? 'vco-tank'
              : 'arm-mult1'
          }
        />
      </div>
    </div>
  );

  return (
    <PageTemplate
      groupLabel="Angle modulation"
      title="FM generation"
      note="Compare all three FM/PM transmitter architectures block by block: Direct Narrowband (β ≪ 1 quadrature synthesis), Direct Wideband VCO (varactor LC tank + slow ÷N PLL drift stabilization), and Indirect Armstrong (crystal NBFM → nonlinear ×N1 multipliers → LO mixer → ×N2 PA)."
      formulas={[
        { label: 'Narrowband', tex: 's_{\\text{NB}}(t)=A_c\\cos\\omega_c t - A_c\\sin\\omega_c t\\cdot\\phi(t)' },
        { label: 'Armstrong', tex: '\\Delta f_{\\text{out}}=N_1 N_2\\Delta f_1,\\quad f_{\\text{mix}}=|N_1 f_1\\pm f_{\\text{LO}}|' },
        { label: 'Multiplier Noise', tex: '\\Delta L = 20\\log_{10}(N)\\text{ dB}' },
      ]}
      visualsAndControls={visualsAndControls}
      observations={observations}
      readouts={readouts}
      onResetPage={handleReset}
    />
  );
}
