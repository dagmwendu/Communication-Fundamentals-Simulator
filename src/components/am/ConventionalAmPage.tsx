import { useEffect, useMemo, useState } from 'react';
import {
  computeStageSpectrum,
  evaluateConventionalAmChain,
  type AmSourceKind,
  type ConventionalAmModulatorMethod,
} from '../../engine/amplitudeModulation';
import { useSimulatorStore } from '../../store/useSimulatorStore';
import { MathFormula } from '../MathBlock';
import { PageTemplate, type ReadoutItem } from '../PageTemplate';
import {
  OriginalVsRecoveredPlot,
  PhasorPlot,
  SankeyFlowPlot,
  TheoryCurvePlot,
  TrapezoidLissajousPlot,
} from '../plots';
import { BlockFlowExplorer, type BlockFlowNode } from './BlockFlowExplorer';
import { SignalSourceCard } from './SignalSourceCard';
import { useChainAudio } from './useChainAudio';

const AM_USES_ROWS = [
  { service: 'MW Broadcast', band: '531–1602 kHz (530–1700 R2)', notes: '9 kHz or 10 kHz spacing; simple diode receivers' },
  { service: 'SW Broadcast', band: '≈ 2.3–26 MHz', notes: 'Ionospheric sky-wave, long distance' },
  {
    service: 'Aviation VHF Voice',
    band: '118–137 MHz',
    notes: 'No strong capture effect (weaker signal is not silenced—audible heterodyne warns of simultaneous keying, though overlapping speech still interferes)',
  },
  { service: "Citizens' Band", band: '≈ 27 MHz', notes: 'AM and SSB' },
];

const MU_DEMO_PRESETS: Array<{
  mu: number;
  regime: string;
  summary: string;
}> = [
  { mu: 0.25, regime: 'Under-modulated', summary: 'Small sidebands (η = 3.0%); wide safety margin above zero-crossing.' },
  { mu: 0.64, regime: 'Under-modulated', summary: 'Typical broadcast index (η = 17.0%); clean positive envelope.' },
  { mu: 1.0, regime: 'Critical (μ = 1)', summary: 'Envelope touches zero cleanly; max distortionless tone efficiency 33.33%.' },
  { mu: 1.2, regime: 'Over-modulated', summary: 'Envelope crosses zero (phase flips 180°); passive diode detector fails!' },
];

export function ConventionalAmPage() {
  const resetCounter = useSimulatorStore((s) => s.resetCounter);
  const linkChannelSync = useSimulatorStore((s) => s.linkChannelSync);

  const [modulatorMethod, setModulatorMethod] =
    useState<ConventionalAmModulatorMethod>('square-law');
  const [sourceKind, setSourceKind] = useState<AmSourceKind>('sinusoid');
  const [messageFreqHz, setMessageFreqHz] = useState(140);
  const [messageAmpV, setMessageAmpV] = useState(1.0);
  const [carrierAmpV, setCarrierAmpV] = useState(1.8);
  const [carrierHz, setCarrierHz] = useState(3500);
  const [modulationIndex, setModulationIndex] = useState(0.64);
  const [a1Coeff, setA1Coeff] = useState(1.0);
  const [a2Coeff, setA2Coeff] = useState(0.32);
  const [cubicMode, setCubicMode] = useState(false);
  const [a3Coeff, setA3Coeff] = useState(0.08);
  const [diodeThresholdV, setDiodeThresholdV] = useState(0.0);
  const [bpfWidthScale, setBpfWidthScale] = useState(1.5);
  const [loadResistanceOhm, setLoadResistanceOhm] = useState(1.0);
  const [audioBandwidthHz, setAudioBandwidthHz] = useState(900);
  const [attenuationDb, setAttenuationDb] = useState(() => linkChannelSync?.attenuationDb ?? 2.0);
  const [noiseRmsV, setNoiseRmsV] = useState(() => linkChannelSync?.noiseRmsV ?? 0.03);
  const [rcTimeMs, setRcTimeMs] = useState(0.85);
  const [customAudio, setCustomAudio] = useState<{
    samples: Float32Array;
    sampleRate: number;
    name: string;
  } | null>(null);

  const activeA3 = modulatorMethod === 'square-law' && cubicMode ? a3Coeff : 0;

  const handleReset = () => {
    setModulatorMethod('square-law');
    setSourceKind('sinusoid');
    setMessageFreqHz(140);
    setMessageAmpV(1.0);
    setCarrierAmpV(1.8);
    setCarrierHz(3500);
    setModulationIndex(0.64);
    setA1Coeff(1.0);
    setA2Coeff(0.32);
    setCubicMode(false);
    setA3Coeff(0.08);
    setDiodeThresholdV(0.0);
    setBpfWidthScale(1.5);
    setLoadResistanceOhm(1.0);
    setAudioBandwidthHz(900);
    setAttenuationDb(2.0);
    setNoiseRmsV(0.03);
    setRcTimeMs(0.85);
  };

  useEffect(() => {
    if (resetCounter > 0) handleReset();
  }, [resetCounter]);

  useEffect(() => {
    if (!linkChannelSync) return;
    setAttenuationDb(linkChannelSync.attenuationDb);
    setNoiseRmsV(linkChannelSync.noiseRmsV);
  }, [linkChannelSync]);

  const applyMuDemoPreset = (targetMu: number) => {
    if (modulatorMethod === 'direct') {
      setModulationIndex(targetMu);
      return;
    }
    if (modulatorMethod === 'square-law') {
      setCubicMode(false);
      setA1Coeff(1.0);
      setMessageAmpV(1.0);
      // ka = 2*a2/a1, Am = 1.0 => a2 = targetMu / 2 fits cleanly in [0.05, 0.65]
      setA2Coeff(Number((targetMu / 2).toFixed(3)));
      return;
    }
    // Switching: for Vgamma = 0, mu = (4 / (pi * Ac)) * Am => adjust Am cleanly
    setDiodeThresholdV(0.0);
    const neededAm = (targetMu * Math.PI * carrierAmpV) / 4;
    if (neededAm <= 1.5 && neededAm >= 0.2) {
      setMessageAmpV(Number(neededAm.toFixed(2)));
    } else {
      // Switch to Direct AM if Ac makes Am fall outside [0.2, 1.5]
      setModulatorMethod('direct');
      setModulationIndex(targetMu);
    }
  };

  const simData = useMemo(() => {
    return evaluateConventionalAmChain({
      sourceKind,
      messageFreqHz,
      messageAmpV,
      carrierAmpV,
      carrierHz,
      modulationIndex,
      attenuationDb,
      noiseRmsV,
      rcTimeMs,
      modulatorMethod,
      a1Coeff,
      a2Coeff,
      a3Coeff: activeA3,
      diodeThresholdV,
      bpfWidthScale,
      loadResistanceOhm,
      customAudioSamples: customAudio?.samples ?? null,
      customAudioSampleRateHz: customAudio?.sampleRate,
      audioBandwidthHz,
    });
  }, [
    sourceKind,
    messageFreqHz,
    messageAmpV,
    carrierAmpV,
    carrierHz,
    modulationIndex,
    attenuationDb,
    noiseRmsV,
    rcTimeMs,
    modulatorMethod,
    a1Coeff,
    a2Coeff,
    activeA3,
    diodeThresholdV,
    bpfWidthScale,
    loadResistanceOhm,
    customAudio,
    audioBandwidthHz,
  ]);

  const activeMu = simData.effectiveMu;
  const clippingSeverity =
    (activeMu > 1 ? activeMu - 1 : 0) + (simData.rcStatus !== 'optimal' ? 0.35 : 0);

  const { playingTarget, togglePlay } = useChainAudio({
    sourceKind,
    messageFreqHz,
    messageAmpV,
    attenuationDb,
    noiseRmsV,
    clippingSeverity,
    customAudioBuffer: customAudio?.samples ?? null,
    customSampleRate: customAudio?.sampleRate,
  });

  const effCurve = useMemo(() => {
    const muAxis: number[] = [];
    const etaPct: number[] = [];
    for (let m = 0; m <= 1.2; m += 0.05) {
      muAxis.push(Number(m.toFixed(2)));
      etaPct.push(((m * m) / (2 + m * m)) * 100);
    }
    return { muAxis, etaPct };
  }, []);

  const blockSpectra = useMemo(() => {
    const sr = simData.sampleRateHz;
    return {
      carrierSpec: computeStageSpectrum(simData.carrierSamples, sr),
      summerSpec: computeStageSpectrum(simData.summerSamples, sr),
    };
  }, [simData.carrierSamples, simData.summerSamples, simData.sampleRateHz]);

  const msgStage = simData.stages[0];
  const modStage = simData.stages.find((s) => s.id === 'am-mod') ?? simData.stages[1];
  const chStage = simData.stages.find((s) => s.id === 'am-ch') ?? simData.stages[2];
  const rectStage = simData.stages.find((s) => s.id === 'am-rect') ?? simData.stages[3];
  const rcStage = simData.stages.find((s) => s.id === 'am-rc') ?? simData.stages[4];
  const outStage = simData.stages.find((s) => s.id === 'am-out') ?? simData.stages[5];

  const rfSliceCount = Math.min(msgStage.timeAxisSec.length, Math.round(simData.sampleRateHz * 0.0065));
  const envSliceCount = Math.min(msgStage.timeAxisSec.length, Math.round(simData.sampleRateHz * 0.036));
  const rectSliceCount = Math.min(msgStage.timeAxisSec.length, Math.round(simData.sampleRateHz * 0.02));

  const maxPreBpfSpecFreqHz =
    modulatorMethod === 'switching'
      ? carrierHz * 5.25
      : simData.isCubicActive
      ? carrierHz * 3.35
      : carrierHz * 2.35;

  const acEff = simData.effectiveCarrierAmp;
  const sbPeakV = (activeMu * acEff) / 2;

  const amSpectrumAnnotations = useMemo(() => {
    return [
      {
        x: carrierHz,
        y: acEff * 0.85,
        label: `fc (${carrierHz} Hz)`,
      },
    ];
  }, [carrierHz, acEff]);

  const sourceShapeExplanation =
    sourceKind === 'sinusoid'
      ? `Single-tone cosine produces two discrete sideband lines at fc ± fm (${(carrierHz - messageFreqHz).toFixed(0)} Hz and ${(carrierHz + messageFreqHz).toFixed(0)} Hz), each of amplitude μAc/2 = ${sbPeakV.toFixed(3)} V.`
      : sourceKind === 'triangle'
      ? `Triangle wave has odd harmonics at fm, 3fm, 5fm… decaying rapidly as 1/n² (98.7% power within W = ${simData.messageBwHz.toFixed(0)} Hz), creating mirrored harmonic sidebands in [fc − W, fc + W].`
      : sourceKind === 'pulse'
      ? `Rectangular pulse train has slow 1/n harmonic roll-off (W ≈ 5·fm = ${simData.messageBwHz.toFixed(0)} Hz), creating wide symmetric sinc-weighted sidebands around fc.`
      : `Real/multi-tone audio occupies a continuous baseband up to W = ${simData.messageBwHz.toFixed(0)} Hz, producing mirror-image lower (LSB) and upper (USB) spectral bands across BT = 2W = ${simData.transmissionBwHz.toFixed(0)} Hz.`;

  const blocks: BlockFlowNode[] = useMemo(() => {
    const list: BlockFlowNode[] = [
      {
        id: 'am-inputs',
        section: 'modulator',
        diagramTitle: 'Block 1 · Sources',
        diagramSymbol: 'm(t) & Ac cos',
        outputWireLabel: 'm(t), c(t)',
        blockTitle: 'Source Message m(t) & Carrier Oscillator c(t)',
        ioSummary: `Baseband W = ${simData.messageBwHz.toFixed(0)} Hz (99%: ${simData.measuredMsgBw99Hz.toFixed(0)} Hz), Carrier fc = ${carrierHz} Hz`,
        explanation:
          'Starts with the baseband message m(t) near 0 Hz and unmodulated RF carrier c(t) = Ac cos(2πfct).',
        entersText: `Two independent generator signals: baseband m(t) (peak ${messageAmpV.toFixed(2)} V, W = ${simData.messageBwHz.toFixed(0)} Hz) and carrier c(t) (peak ${carrierAmpV.toFixed(2)} V at fc = ${carrierHz} Hz).`,
        operationText: 'Synthesizes time-aligned baseband and carrier waveforms (no mixing or nonlinearity yet).',
        changesText: `In time, m(t) varies slowly while c(t) oscillates at fc. In frequency, |M(f)| sits in [0, W] and |C(f)| is a single impulse at fc. ${sourceShapeExplanation}`,
        liveEffectNote: `fc / W = ${(carrierHz / Math.max(1, simData.messageBwHz)).toFixed(1)}× — ${simData.hasSpectralOverlap ? 'Warning: fc too close to W for nonlinear separation!' : 'Clean separation margin.'}`,
        statusLabel: 'Two uncoupled inputs',
        statusTone: 'nominal',
        formulaTex: 'm(t),\\quad c(t)=A_c\\cos(2\\pi f_c t)',
        timeAxisSec: msgStage.timeAxisSec,
        timeTraces: [
          { label: 'Carrier c(t) [V]', role: 'carrier', samples: simData.carrierSamples },
          { label: 'Message m(t) [V]', role: 'message', samples: simData.messageSamples },
        ],
        rfSliceCount,
        basebandSliceCount: envSliceCount,
        defaultZoom: 'rf',
        timePlotTitle: 'Inputs: m(t) & Carrier c(t)',
        specPlotTitle: 'Input Spectra: |M(f)| & |C(f)|',
        freqHz: msgStage.freqHz,
        specTraces: [
          { label: '|M(f)| baseband', role: 'message', magValues: msgStage.magV },
          { label: '|C(f)| spike at fc', role: 'carrier', magValues: blockSpectra.carrierSpec.magV },
        ],
        specMaxFreqHz: Math.max(carrierHz * 1.4, carrierHz + simData.messageBwHz * 1.5),
      },
    ];

    if (modulatorMethod === 'square-law') {
      list.push(
        {
          id: 'am-adder',
          section: 'modulator',
          diagramTitle: 'Block 2 · Adder',
          diagramSymbol: 'vi = m(t) + c(t)',
          outputWireLabel: 'vi(t)',
          blockTitle: 'Linear Adder (Summer) Output vi(t)',
          ioSummary: 'Inputs: m(t), c(t) → Linear Sum → Output: vi(t)',
          explanation:
            'Linearly sums m(t) and Ac cos(2πfct). No sidebands exist yet around fc.',
          entersText: 'Uncoupled baseband m(t) and carrier c(t) = Ac cos(2πfct).',
          operationText: 'Superposition (linear addition): vi(t) = m(t) + Ac cos(2πfct).',
          changesText:
            'In time, the high-frequency carrier shifts vertically with m(t) while its peak-to-peak envelope stays constant at 2Ac. In frequency, |Vi(f)| contains ONLY |M(f)| and |C(f)|—zero sidebands exist yet.',
          liveEffectNote:
            'Notice that linear addition cannot translate M(f) to fc ± fm; a nonlinear or switching element is mandatory next.',
          statusLabel: 'Zero sidebands (linear)',
          statusTone: 'nominal',
          formulaTex: 'v_i(t) = m(t) + A_c\\cos(2\\pi f_c t)',
          timeAxisSec: msgStage.timeAxisSec,
          timeTraces: [
            { label: 'Added vi(t) [V]', role: 'carrier', samples: simData.summerSamples },
            { label: 'Message m(t) [V]', role: 'message', samples: simData.messageSamples, dashed: true },
          ],
          rfSliceCount,
          basebandSliceCount: envSliceCount,
          defaultZoom: 'rf',
          timePlotTitle: 'Adder Output vi(t) = m + c',
          specPlotTitle: 'Adder Spectrum |Vi(f)|',
          freqHz: blockSpectra.summerSpec.freqHz,
          specTraces: [
            { label: '|Vi(f)| (no sidebands yet)', role: 'carrier', magValues: blockSpectra.summerSpec.magV },
          ],
          specMaxFreqHz: Math.max(carrierHz * 1.4, carrierHz + simData.messageBwHz * 1.5),
        },
        {
          id: 'am-nonlinear',
          section: 'modulator',
          diagramTitle: simData.isCubicActive ? 'Block 3 · Cubic NL' : 'Block 3 · Square-Law',
          diagramSymbol: simData.isCubicActive ? 'a1·vi+a2·vi²+a3·vi³' : 'vo = a1·vi + a2·vi²',
          outputWireLabel: 'vo(t)',
          blockTitle: simData.isCubicActive
            ? 'Nonideal Cubic Nonlinear Device Output vo(t)'
            : 'Ideal Square-Law Nonlinear Device Output vo(t)',
          ioSummary: simData.isCubicActive
            ? `Input: vi(t) → a1=${a1Coeff.toFixed(2)}, a2=${a2Coeff.toFixed(2)}, a3=${activeA3.toFixed(2)} → Output: vo(t)`
            : `Input: vi(t) → a1=${a1Coeff.toFixed(2)}, a2=${a2Coeff.toFixed(2)} (a3=0) → Output: vo(t)`,
          explanation: simData.isCubicActive
            ? 'Nonideal cubic nonlinearity adds carrier gain shift, fc ± 2fm intermodulation, and 3fc harmonic.'
            : 'Ideal quadratic transfer creates the cross-term 2·a2·Ac·m(t)cos(ωct) plus unwanted baseband a2·m²(t) and 2fc harmonic.',
          entersText: 'Linear sum vi(t) = m(t) + Ac cos(2πfct).',
          operationText: simData.isCubicActive
            ? 'Applies polynomial vo = a1·vi + a2·vi² + a3·vi³ (nonideal diode/transistor with 3rd-order term).'
            : 'Applies ideal quadratic curve vo = a1·vi + a2·vi² (a3 = 0).',
          changesText: simData.isCubicActive
            ? 'In time, positive and negative peaks bend asymmetrically with cubic compression/expansion. In frequency, beside wanted AM around fc and 2fc/m²(0..2W), cubic a3 adds in-band IMD at fc ± 2fm, baseband m³ (0..3W), and a 3fc harmonic.'
            : 'In time, positive half-cycles stretch upward more than negative dips. In frequency, squaring splits energy into DC + baseband (m, m² over 0..2W), the wanted AM band at [fc − W, fc + W], and an unwanted 2fc harmonic.',
          liveEffectNote: simData.hasSpectralOverlap
            ? `SPECTRAL OVERLAP: fc (${carrierHz} Hz) ≤ ${simData.isCubicActive ? '5W' : '3W'} (${((simData.isCubicActive ? 5 : 3) * simData.messageBwHz).toFixed(0)} Hz)! Unwanted baseband products collide with the lower sideband.`
            : simData.isCubicActive
            ? `Nonideal a3 = ${activeA3.toFixed(2)} shifts carrier to ${acEff.toFixed(2)} V (ideal ${(a1Coeff * carrierAmpV).toFixed(2)} V) and adds fc±2fm IMD (${simData.cubicImd2fmAmpV.toFixed(3)} V) + 3fc (${simData.cubicThirdHarmonicAmpV.toFixed(3)} V).`
            : `Ideal ka = 2a2/a1 = ${simData.effectiveKa.toFixed(2)} V⁻¹ (μ = ${activeMu.toFixed(2)}). Baseband 2W = ${(2 * simData.messageBwHz).toFixed(0)} Hz < fc − W (${(carrierHz - simData.messageBwHz).toFixed(0)} Hz).`,
          statusLabel: simData.hasSpectralOverlap
            ? `Overlap: fc ≤ ${simData.isCubicActive ? '5W' : '3W'}!`
            : simData.isCubicActive
            ? 'Nonideal cubic IMD + 3fc'
            : `Clean fc > 3W (ka=${simData.effectiveKa.toFixed(2)})`,
          statusTone: simData.hasSpectralOverlap || simData.isCubicActive ? 'warning' : 'nominal',
          formulaTex: simData.isCubicActive
            ? 'v_o = a_1 v_i + a_2 v_i^2 + a_3 v_i^3'
            : 'v_o = a_1 v_i + a_2 v_i^2 \\supset a_1 A_c\\!\\left[1+\\frac{2a_2}{a_1}m(t)\\right]\\!\\cos\\omega_c t',
          derivationTex: simData.isCubicActive
            ? 'a_3(m+A_c\\cos\\omega_c t)^3 \\supset \\!\\left(\\tfrac{3}{4}a_3 A_c^3 + 3a_3 A_c m^2\\right)\\cos\\omega_c t + \\tfrac{1}{4}a_3 A_c^3\\cos 3\\omega_c t + \\tfrac{3}{2}a_3 A_c^2 m(t)(1+\\cos 2\\omega_c t)'
            : 'v_o = a_1 m + a_1 A_c\\cos\\omega_c t + a_2 m^2 + 2a_2 A_c m\\cos\\omega_c t + \\tfrac{a_2 A_c^2}{2}(1+\\cos 2\\omega_c t)',
          timeAxisSec: msgStage.timeAxisSec,
          timeTraces: [
            { label: 'Nonlinear vo(t) [V]', role: 'modulated', samples: simData.nonlinearRawSamples },
            { label: 'Input vi(t) [V]', role: 'theory', samples: simData.summerSamples, dashed: true },
          ],
          rfSliceCount,
          basebandSliceCount: envSliceCount,
          defaultZoom: 'rf',
          timePlotTitle: 'Nonlinear Output vo(t)',
          specPlotTitle: simData.isCubicActive ? 'Pre-BPF |Vo(f)| (m², fc, 2fc, 3fc)' : 'Pre-BPF |Vo(f)| (m², fc, 2fc)',
          freqHz: simData.nonlinearSpecFreqHz,
          specTraces: [
            { label: 'Pre-BPF |Vo(f)|', role: 'carrier', magValues: simData.nonlinearSpecMagV },
            { label: 'Wanted AM band', role: 'modulated', magValues: modStage.magV },
          ],
          specMaxFreqHz: maxPreBpfSpecFreqHz,
          bandwidthBracketHz: [
            Math.max(0, carrierHz - simData.bpfBandwidthHz / 2),
            carrierHz + simData.bpfBandwidthHz / 2,
          ],
          extraVisual: (
            <TheoryCurvePlot
              title="Device Transfer Curve: vo vs vi"
              xLabel="Input Voltage vi (V)"
              yLabel="Output Voltage vo (V)"
              xUnit="V"
              yUnit="V"
              series={[
                {
                  label: simData.isCubicActive
                    ? 'vo(vi) = a1·vi + a2·vi² + a3·vi³ (Nonideal Cubic)'
                    : 'vo(vi) = a1·vi + a2·vi² (Ideal Square-Law, a3 = 0)',
                  role: 'modulated',
                  x: simData.nlTransferVi,
                  y: simData.nlTransferVo,
                },
              ]}
              xRange={[simData.nlTransferVi[0] ?? -3, simData.nlTransferVi[simData.nlTransferVi.length - 1] ?? 3]}
              yRange={[
                Math.min(...simData.nlTransferVo) - 0.5,
                Math.max(...simData.nlTransferVo) + 0.5,
              ]}
              height={195}
            />
          ),
        },
        {
          id: 'am-bpf',
          section: 'modulator',
          diagramTitle: 'Block 4 · BPF',
          diagramSymbol: `BPF @ ${carrierHz} Hz`,
          outputWireLabel: 's_AM(t)',
          blockTitle: 'Bandpass Filter (fc) → Transmitted AM Signal s_AM(t)',
          ioSummary: `Input: vo(t) → BPF (fc = ${carrierHz} Hz, -3 dB BW = ${simData.bpfBandwidthHz.toFixed(0)} Hz; AM BT = ${simData.transmissionBwHz.toFixed(0)} Hz) → Output: s_AM(t)`,
          explanation:
            'Extracts the AM band [fc − W, fc + W] while suppressing baseband m + m² and higher carrier harmonics.',
          entersText: 'Broadband nonlinear output vo(t) containing DC, baseband (0..2W), AM at fc, and 2fc (plus 3fc if a3 ≠ 0).',
          operationText: `4th-order Butterworth BPF centered at fc = ${carrierHz} Hz with -3 dB passband ${simData.bpfBandwidthHz.toFixed(0)} Hz (${bpfWidthScale.toFixed(1)}× guard over occupied BT = 2W = ${simData.transmissionBwHz.toFixed(0)} Hz so sideband edges suffer minimal roll-off).`,
          changesText: `In time, the DC offset and baseband wander vanish, leaving a symmetric RF carrier modulated by envelope ±Ac_eff[1 + ka m(t)]. In frequency, only carrier fc and sidebands in [fc − W, fc + W] remain.${simData.isCubicActive ? ' Note: cubic fc ± 2fm products inside the passband cannot be removed by the BPF.' : ''}`,
          liveEffectNote:
            activeMu > 1
              ? `OVER-MODULATION (μ = ${activeMu.toFixed(2)} > 1): algebraic envelope crosses zero and flips carrier phase by 180°!`
              : `BPF isolates clean AM (μ = ${activeMu.toFixed(2)}, Ac_eff = ${acEff.toFixed(2)} V, sidebands = ${sbPeakV.toFixed(2)} V, η = ${simData.efficiencyPct.toFixed(1)}%).`,
          statusLabel: activeMu > 1 ? `Over-modulated (μ=${activeMu.toFixed(2)})` : `Clean AM (μ=${activeMu.toFixed(2)})`,
          statusTone: activeMu > 1 ? 'warning' : 'nominal',
          formulaTex: 's_{\\text{AM}}(t) = A_{c,\\text{eff}}\\!\\left[1 + k_a m(t)\\right]\\cos(2\\pi f_c t)',
          timeAxisSec: modStage.timeAxisSec,
          timeTraces: [{ label: 'AM s_AM(t) [V]', role: 'modulated', samples: modStage.timeSamples }],
          rfSliceCount,
          basebandSliceCount: envSliceCount,
          defaultZoom: 'baseband',
          timePlotTitle: 'BPF Output s_AM(t) & Envelope',
          specPlotTitle: 'AM Spectrum |S_AM(f)| (BT = 2W)',
          envelopeUpper: modStage.envelopeUpper,
          envelopeLower: modStage.envelopeLower,
          freqHz: modStage.freqHz,
          specTraces: [{ label: '|S_AM(f)|', role: 'modulated', magValues: modStage.magV }],
          specMinFreqHz: Math.max(0, carrierHz - Math.max(700, simData.messageBwHz * 3.0)),
          specMaxFreqHz: carrierHz + Math.max(700, simData.messageBwHz * 3.0),
          bandwidthBracketHz: [
            Math.max(0, carrierHz - simData.transmissionBwHz / 2),
            carrierHz + simData.transmissionBwHz / 2,
          ],
          specAnnotations: amSpectrumAnnotations,
        },
      );
    } else if (modulatorMethod === 'switching') {
      const fC = simData.switchingFourierCoeffs;
      list.push(
        {
          id: 'am-adder',
          section: 'modulator',
          diagramTitle: 'Block 2 · Adder',
          diagramSymbol: 'v1 = m(t) + Ac cos',
          outputWireLabel: 'v1(t)',
          blockTitle: 'Linear Summer Output v1(t) = Ac cos(2πfct) + m(t)',
          ioSummary: 'Inputs: m(t), c(t) → Linear Sum → Output: v1(t)',
          explanation: 'Combines large carrier Ac cos(2πfct) with message m(t) before the diode switch.',
          entersText: `Message m(t) (peak ${messageAmpV.toFixed(2)} V) and dominant carrier c(t) (Ac = ${carrierAmpV.toFixed(2)} V).`,
          operationText: 'Linear summation v1(t) = Ac cos(2πfct) + m(t) with Ac ≫ |m(t)|.',
          changesText:
            'In time, carrier polarity governs threshold crossings when Ac ≫ |m|. In frequency, only baseband |M(f)| and carrier spike |C(f)| are present—no sidebands yet.',
          liveEffectNote:
            carrierAmpV < messageAmpV * 1.4
              ? `Caution: Ac/|m| = ${(carrierAmpV / Math.max(0.05, messageAmpV)).toFixed(2)}× is small; raise Ac for ideal periodic diode switching.`
              : `Ac dominates (Ac/|m| = ${(carrierAmpV / Math.max(0.05, messageAmpV)).toFixed(2)}×) for crisp periodic switching p(t).`,
          statusLabel: carrierAmpV < messageAmpV * 1.4 ? 'Low Ac/|m| ratio' : 'Ac dominates polarity',
          statusTone: carrierAmpV < messageAmpV * 1.4 ? 'warning' : 'nominal',
          formulaTex: 'v_1(t) = A_c\\cos(2\\pi f_c t) + m(t),\\quad A_c \\gg |m(t)|',
          timeAxisSec: msgStage.timeAxisSec,
          timeTraces: [
            { label: 'Summer v1(t) [V]', role: 'carrier', samples: simData.summerSamples },
            { label: 'Message m(t) [V]', role: 'message', samples: simData.messageSamples, dashed: true },
          ],
          rfSliceCount,
          basebandSliceCount: envSliceCount,
          defaultZoom: 'rf',
          timePlotTitle: 'Summer Output v1(t)',
          specPlotTitle: 'Summer Spectrum |V1(f)|',
          freqHz: blockSpectra.summerSpec.freqHz,
          specTraces: [
            { label: '|V1(f)|', role: 'carrier', magValues: blockSpectra.summerSpec.magV },
          ],
          specMaxFreqHz: Math.max(carrierHz * 1.4, carrierHz + simData.messageBwHz * 1.5),
        },
        {
          id: 'am-switch',
          section: 'modulator',
          diagramTitle: 'Block 3 · Diode',
          diagramSymbol: `Switch Vγ=${diodeThresholdV.toFixed(1)}V`,
          outputWireLabel: 'v2(t)',
          blockTitle: 'Diode Switching Stage Output v2(t) = max(0, v1(t) − Vγ)',
          ioSummary: `Input: v1(t) → Diode (Vγ = ${diodeThresholdV.toFixed(2)} V, duty D = ${(simData.switchingDutyCycle * 100).toFixed(1)}%) → Output: v2(t)`,
          explanation:
            'Diode conducts when v1 ≥ Vγ, multiplying v1(t)−Vγ by periodic switching pulse train p(t).',
          entersText: 'Linear sum v1(t) = Ac cos(2πfct) + m(t).',
          operationText:
            'Half-wave diode switching v2(t) = max(0, v1 − Vγ) ≈ (v1 − Vγ)·p(t), where p(t) has duty cycle D = arccos(Vγ/Ac)/π.',
          changesText: `In time, negative excursions below Vγ are clipped to 0 V, forming half-wave pulses modulated by m(t). In frequency, Fourier expansion of p(t) generates DC (a0=${fC.a0.toFixed(2)}), fundamental fc (a1=${fC.a1.toFixed(3)}), ${Math.abs(fC.a2) > 0.02 ? `2fc (a2=${fC.a2.toFixed(3)}), ` : ''}3fc (a3=${fC.a3.toFixed(3)}), and 5fc (a5=${fC.a5.toFixed(3)}).`,
          liveEffectNote: `D = ${(simData.switchingDutyCycle * 100).toFixed(1)}% → Ac_eff = ${acEff.toFixed(2)} V, ka = ${simData.effectiveKa.toFixed(2)} V⁻¹ (μ = ${activeMu.toFixed(2)}). Pre-BPF spectrum shows 0, fc, ${Math.abs(fC.a2) > 0.02 ? '2fc, ' : ''}3fc, 5fc.`,
          statusLabel: `Duty ${(simData.switchingDutyCycle * 100).toFixed(0)}% (fc, 3fc, 5fc)`,
          statusTone: 'nominal',
          formulaTex: 'p(t)=D+\\sum_{n=1}^{\\infty}\\frac{2}{n\\pi}\\sin(n\\pi D)\\cos(2\\pi n f_c t)',
          derivationTex:
            'D=\\frac{\\arccos(V_\\gamma/A_c)}{\\pi},\\; v_2|_{f_c}=\\!\\left[\\frac{A_c\\theta_c-V_\\gamma\\sin\\theta_c}{\\pi}\\right]\\!\\cos\\omega_c t + \\frac{2\\sin(\\pi D)}{\\pi}m(t)\\cos\\omega_c t',
          timeAxisSec: msgStage.timeAxisSec,
          timeTraces: [
            { label: 'Diode out v2(t) [V]', role: 'modulated', samples: simData.nonlinearRawSamples },
            { label: 'Switch gate p(t)', role: 'carrier', samples: simData.switchingPulseSamples, dashed: true },
          ],
          rfSliceCount,
          basebandSliceCount: envSliceCount,
          defaultZoom: 'rf',
          timePlotTitle: 'Diode Out v2(t) & Gate p(t)',
          specPlotTitle: 'Pre-BPF |V2(f)| (0, fc, 3fc, 5fc)',
          freqHz: simData.nonlinearSpecFreqHz,
          specTraces: [
            { label: 'Pre-BPF |V2(f)|', role: 'carrier', magValues: simData.nonlinearSpecMagV },
            { label: 'Post-BPF AM', role: 'modulated', magValues: modStage.magV },
          ],
          specMaxFreqHz: maxPreBpfSpecFreqHz,
          bandwidthBracketHz: [
            Math.max(0, carrierHz - simData.bpfBandwidthHz / 2),
            carrierHz + simData.bpfBandwidthHz / 2,
          ],
          extraVisual: (
            <TheoryCurvePlot
              title={`Diode Characteristic: v2 vs v1 (Vγ=${diodeThresholdV.toFixed(2)} V)`}
              xLabel="Diode Input v1 (V)"
              yLabel="Diode Output v2 (V)"
              xUnit="V"
              yUnit="V"
              series={[
                { label: 'v2 = max(0, v1 − Vγ)', role: 'modulated', x: simData.nlTransferVi, y: simData.nlTransferVo },
              ]}
              xRange={[simData.nlTransferVi[0] ?? -3, simData.nlTransferVi[simData.nlTransferVi.length - 1] ?? 3]}
              yRange={[-0.2, Math.max(2, ...simData.nlTransferVo) + 0.3]}
              height={195}
            />
          ),
        },
        {
          id: 'am-bpf',
          section: 'modulator',
          diagramTitle: 'Block 4 · BPF',
          diagramSymbol: `BPF @ ${carrierHz} Hz`,
          outputWireLabel: 's_AM(t)',
          blockTitle: 'Bandpass Filter Output s_AM(t)',
          ioSummary: `Input: v2(t) → BPF (fc = ${carrierHz} Hz, -3 dB BW = ${simData.bpfBandwidthHz.toFixed(0)} Hz; AM BT = ${simData.transmissionBwHz.toFixed(0)} Hz) → Output: s_AM(t)`,
          explanation: 'Extracts only the fundamental fc AM band, stripping baseband m(t) and odd/even switching harmonics.',
          entersText: 'Switched diode pulses v2(t) containing baseband, fc, (2fc if Vγ > 0), 3fc, and 5fc.',
          operationText: `Tuned BPF at fc = ${carrierHz} Hz passes [fc − W, fc + W] with -3 dB width ${simData.bpfBandwidthHz.toFixed(0)} Hz.`,
          changesText:
            'In time, half-wave clipping smooths back into a symmetric ±Ac_eff[1 + ka m(t)] RF envelope. In frequency, DC, baseband, 2fc, 3fc, and 5fc harmonics vanish, leaving only carrier fc and sidebands.',
          liveEffectNote: `Output carrier = ${acEff.toFixed(2)} V (Ac/2 = ${(carrierAmpV * 0.5).toFixed(2)} V at Vγ = 0), sidebands = ${sbPeakV.toFixed(2)} V, μ = ${activeMu.toFixed(2)}.`,
          statusLabel: activeMu > 1 ? `Over-modulated (μ=${activeMu.toFixed(2)})` : `Clean AM (μ=${activeMu.toFixed(2)})`,
          statusTone: activeMu > 1 ? 'warning' : 'nominal',
          formulaTex:
            diodeThresholdV <= 1e-4
              ? 'v_o|_{f_c} = \\frac{A_c}{2}\\!\\left[1 + \\frac{4}{\\pi A_c}m(t)\\right]\\cos\\omega_c t'
              : 'v_o|_{f_c} = A_{c,\\text{eff}}(V_\\gamma)\\left[1 + k_a(V_\\gamma)m(t)\\right]\\cos\\omega_c t',
          timeAxisSec: modStage.timeAxisSec,
          timeTraces: [{ label: 'AM s_AM(t) [V]', role: 'modulated', samples: modStage.timeSamples }],
          rfSliceCount,
          basebandSliceCount: envSliceCount,
          defaultZoom: 'baseband',
          timePlotTitle: 'BPF Output s_AM(t) & Envelope',
          specPlotTitle: 'AM Spectrum |S_AM(f)| (BT = 2W)',
          envelopeUpper: modStage.envelopeUpper,
          envelopeLower: modStage.envelopeLower,
          freqHz: modStage.freqHz,
          specTraces: [{ label: '|S_AM(f)|', role: 'modulated', magValues: modStage.magV }],
          specMinFreqHz: Math.max(0, carrierHz - Math.max(700, simData.messageBwHz * 3.0)),
          specMaxFreqHz: carrierHz + Math.max(700, simData.messageBwHz * 3.0),
          bandwidthBracketHz: [
            Math.max(0, carrierHz - simData.transmissionBwHz / 2),
            carrierHz + simData.transmissionBwHz / 2,
          ],
          specAnnotations: amSpectrumAnnotations,
        },
      );
    } else {
      list.push({
        id: 'am-bpf',
        section: 'modulator',
        diagramTitle: 'Block 2 · AM Mod',
        diagramSymbol: `μ=${modulationIndex.toFixed(2)} Mod`,
        outputWireLabel: 's_AM(t)',
        blockTitle: 'Direct Conventional AM Modulator s_AM(t)',
        ioSummary: `Inputs: m(t), c(t) → Ac[1 + μ m_n(t)]cos → Output: s_AM(t) (BT = ${simData.transmissionBwHz.toFixed(0)} Hz)`,
        explanation: 'Directly implements s(t) = Ac[1 + ka m(t)]cos(2πfct).',
        entersText: `Message m(t) (W = ${simData.messageBwHz.toFixed(0)} Hz) and carrier c(t) = ${carrierAmpV.toFixed(2)} cos(2π·${carrierHz}t).`,
        operationText: `Amplitude modulation with depth μ = ${modulationIndex.toFixed(2)}: s(t) = Ac[1 + ka m(t)]cos(2πfct).`,
        changesText: `In time, the carrier amplitude tracks Ac[1 + μ m_norm(t)]. In frequency, M(f) shifts to fc ± W with carrier ${acEff.toFixed(2)} V and each sideband at ${sbPeakV.toFixed(3)} V. ${sourceShapeExplanation}`,
        liveEffectNote:
          activeMu > 1
            ? `OVER-MODULATION (μ = ${modulationIndex.toFixed(2)} > 1): envelope dips negative and flips carrier phase by 180°!`
            : activeMu === 1
            ? `CRITICAL MODULATION (μ = 1.00): envelope touches zero cleanly; max distortionless tone efficiency 33.3%.`
            : `μ = ${modulationIndex.toFixed(2)} keeps 1 + ka·m(t) > 0 everywhere for distortionless envelope detection.`,
        statusLabel:
          activeMu > 1 ? 'Over-modulated (μ > 1)' : activeMu >= 0.99 ? 'Critical (μ = 1.0)' : `μ = ${modulationIndex.toFixed(2)}`,
        statusTone: activeMu > 1 ? 'warning' : 'nominal',
        formulaTex: 's_{\\text{AM}}(t) = A_c\\!\\left[1 + k_a m(t)\\right]\\cos(2\\pi f_c t)',
        derivationTex:
          'A_c[1+\\mu\\cos\\omega_m t]\\cos\\omega_c t = A_c\\cos\\omega_c t + \\tfrac{\\mu A_c}{2}\\cos(\\omega_c+\\omega_m)t + \\tfrac{\\mu A_c}{2}\\cos(\\omega_c-\\omega_m)t',
        timeAxisSec: modStage.timeAxisSec,
        timeTraces: [{ label: 'AM s_AM(t) [V]', role: 'modulated', samples: modStage.timeSamples }],
        rfSliceCount,
        basebandSliceCount: envSliceCount,
        defaultZoom: 'baseband',
        timePlotTitle: 'Modulated s_AM(t) & Envelope',
        specPlotTitle: 'AM Spectrum |S_AM(f)| (BT = 2W)',
        envelopeUpper: modStage.envelopeUpper,
        envelopeLower: modStage.envelopeLower,
        freqHz: modStage.freqHz,
        specTraces: [{ label: '|S_AM(f)|', role: 'modulated', magValues: modStage.magV }],
        specMinFreqHz: Math.max(0, carrierHz - Math.max(700, simData.messageBwHz * 3.0)),
        specMaxFreqHz: carrierHz + Math.max(700, simData.messageBwHz * 3.0),
        bandwidthBracketHz: [
          Math.max(0, carrierHz - simData.transmissionBwHz / 2),
          carrierHz + simData.transmissionBwHz / 2,
        ],
        specAnnotations: amSpectrumAnnotations,
      });
    }

    list.push(
      {
        id: 'am-ch',
        section: 'channel',
        diagramTitle: 'Channel + Rx BPF',
        diagramSymbol: `-${attenuationDb.toFixed(0)}dB, σ=${noiseRmsV.toFixed(2)}`,
        outputWireLabel: 'r(t)',
        blockTitle: 'Channel Attenuation, AWGN & Receiver Front-End BPF',
        ioSummary: `Input: s_AM(t) → −${attenuationDb.toFixed(1)} dB + n(t) → Rx BPF (BT = ${simData.transmissionBwHz.toFixed(0)} Hz) → r(t)`,
        explanation: 'Models path loss α, additive white Gaussian noise, and front-end RF bandpass filtering.',
        entersText: 'Transmitted RF waveform s_AM(t) over [fc − W, fc + W].',
        operationText: `Scales amplitude by α = 10^(−${attenuationDb.toFixed(1)}/20) = ${Math.pow(10, -attenuationDb / 20).toFixed(3)}, adds broadband AWGN (σn = ${noiseRmsV.toFixed(3)} V), and applies an Rx BPF of width ≈ BT = ${simData.transmissionBwHz.toFixed(0)} Hz.`,
        changesText:
          'In time, signal amplitude shrinks and fuzzy noise rides on the RF envelope. In frequency, out-of-band noise is rejected while narrowband noise inside BT = 2W passes into the detector.',
        liveEffectNote:
          noiseRmsV > 1e-6
            ? `Pre-detection Input SNR = ${simData.channelSnrDb.toFixed(1)} dB (Formula: ${simData.formulaChannelSnrDb.toFixed(1)} dB, CNR = ${simData.preCnrDb.toFixed(1)} dB) in BT = ${simData.transmissionBwHz.toFixed(0)} Hz.`
            : 'Noise-free channel; signal attenuated by path loss only.',
        formulaTex: 'r(t) = \\alpha\\,s_{\\text{AM}}(t) + n_{\\text{BPF}}(t),\\quad B_T = 2W',
        timeAxisSec: chStage.timeAxisSec,
        timeTraces: [{ label: 'Received r(t) [V]', role: 'noise', samples: simData.rxRfSamples }],
        rfSliceCount,
        basebandSliceCount: envSliceCount,
        defaultZoom: 'baseband',
        timePlotTitle: 'Rx BPF Output r(t)',
        specPlotTitle: 'Rx BPF Spectrum |R(f)|',
        freqHz: chStage.freqHz,
        specTraces: [{ label: '|R(f)|', role: 'noise', magValues: chStage.magV }],
        specMinFreqHz: Math.max(0, carrierHz - Math.max(1800, simData.messageBwHz * 2.2)),
        specMaxFreqHz: carrierHz + Math.max(1800, simData.messageBwHz * 2.2),
      },
      {
        id: 'am-rect',
        section: 'demodulator',
        diagramTitle: 'Demod 1 · Diode',
        diagramSymbol: 'max(0, r(t))',
        outputWireLabel: 'v_rect(t)',
        blockTitle: 'Envelope Detector Stage 1: Half-Wave Diode Rectifier',
        ioSummary: 'Input: r(t) → Forward/Reverse Bias Diode → Output: v_rect(t)',
        explanation: 'Half-wave rectifies r(t) passively without needing a local oscillator.',
        entersText: 'Bandlimited noisy RF waveform r(t) centered at fc.',
        operationText: 'Ideal diode conducts when r(t) > 0 (forward-biased ON) and blocks when r(t) ≤ 0 (reverse-biased OFF).',
        changesText:
          'In time, negative RF half-cycles are clipped to 0 V, leaving positive pulses whose peaks trace |envelope|. In frequency, nonlinear rectification regenerates baseband energy near [0, W] plus DC and 2fc harmonics.',
        liveEffectNote:
          activeMu > 1
            ? 'OVER-MODULATION FAILURE: because the diode only detects |envelope|, negative envelope regions fold upward—creating severe 2nd-harmonic distortion!'
            : 'Spectrum now shows regenerated baseband peak near fm alongside rectified carrier & 2fc peaks.',
        statusLabel: activeMu > 1 ? 'Rectified fold-over!' : 'No LO required (passive)',
        statusTone: activeMu > 1 ? 'warning' : 'nominal',
        formulaTex: 'v_{\\text{rect}}(t) = \\max\\!\\big(0,\\, r(t)\\big)',
        timeAxisSec: rectStage.timeAxisSec,
        timeTraces: [
          { label: 'Rectified v_rect(t) [V]', role: 'carrier', samples: rectStage.timeSamples },
        ],
        rfSliceCount,
        basebandSliceCount: rectSliceCount,
        defaultZoom: 'rf',
        timePlotTitle: 'Diode Rectified v_rect(t)',
        specPlotTitle: 'Rectified |V_rect(f)|',
        freqHz: rectStage.freqHz,
        specTraces: [{ label: '|V_rect(f)|', role: 'carrier', magValues: rectStage.magV }],
        specMaxFreqHz: carrierHz * 2.2,
      },
      {
        id: 'am-rc',
        section: 'demodulator',
        diagramTitle: 'Demod 2 · RC Filter',
        diagramSymbol: `RC = ${rcTimeMs.toFixed(2)} ms`,
        outputWireLabel: 'v_RC(t)',
        blockTitle: 'Envelope Detector Stage 2: RC Peak-Tracking Filter',
        ioSummary: `Input: v_rect(t) → RC Charge/Discharge (RC = ${rcTimeMs.toFixed(2)} ms) → Output: v_RC(t)`,
        explanation:
          'Capacitor charges rapidly to peaks (diode ON) and discharges exponentially through R (diode OFF).',
        entersText: 'Half-wave rectified pulses v_rect(t).',
        operationText:
          'When v_rect ≥ v_C, diode conducts and charges C to the carrier peak; when v_rect < v_C, diode turns OFF and C discharges exponentially with τ = RC.',
        changesText: `In time, carrier gaps are bridged into a smooth positive envelope + DC pedestal. In frequency, RC acts as a lowpass filter attenuating fc and 2fc components. Note: upper slope limit √(1−μ²)/(2πμfm) is derived for sinusoidal AM; 1/fc = ${simData.rcPeriodMinMs.toFixed(2)} ms (practical ripple floor ≈ 2.2/fc = ${simData.rcMinMs.toFixed(2)} ms).`,
        liveEffectNote:
          simData.rcStatus === 'too-fast'
            ? `RC = ${rcTimeMs.toFixed(2)} ms < ${simData.rcMinMs.toFixed(2)} ms → TOO FAST: sawtooth carrier ripple leaks through (detector gain drops to ${simData.detectorGainRatio.toFixed(2)}×)!`
            : simData.rcStatus === 'diagonal-clipping'
            ? `RC = ${rcTimeMs.toFixed(2)} ms > ${simData.rcMaxMs.toFixed(2)} ms → TOO SLOW: diagonal clipping misses steep falling slopes!`
            : `RC = ${rcTimeMs.toFixed(2)} ms ∈ [${simData.rcMinMs.toFixed(2)}, ${simData.rcMaxMs.toFixed(2)}] ms → Optimal sinusoidal tracking (1/fc = ${simData.rcPeriodMinMs.toFixed(2)} ms).`,
        statusLabel:
          simData.rcStatus === 'optimal'
            ? 'RC Optimal'
            : simData.rcStatus === 'too-fast'
            ? 'Carrier Ripple'
            : 'Diagonal Clipping',
        statusTone: simData.rcStatus === 'optimal' ? 'nominal' : 'warning',
        formulaTex: '\\frac{1}{f_c} \\ll RC \\le \\frac{\\sqrt{1 - \\mu^2}}{\\mu\\,2\\pi f_m}',
        derivationTex:
          '\\left|\\frac{d}{dt}e^{-t/(RC)}\\right| \\ge \\left|\\frac{d}{dt}[1+\\mu\\cos\\omega_m t]\\right| \\implies \\frac{1}{RC} \\ge \\frac{\\mu\\omega_m\\sin\\omega_m t}{1+\\mu\\cos\\omega_m t} \\implies RC \\le \\frac{\\sqrt{1-\\mu^2}}{\\mu\\,2\\pi f_m}',
        timeAxisSec: rcStage.timeAxisSec,
        timeTraces: [
          { label: 'RC Output v_RC(t) [V]', role: 'recovered', samples: rcStage.timeSamples },
          { label: 'Rectified v_rect(t) [V]', role: 'theory', samples: rectStage.timeSamples, dashed: true },
        ],
        rfSliceCount: Math.min(rcStage.timeAxisSec.length, Math.round(simData.sampleRateHz * 0.015)),
        basebandSliceCount: rectSliceCount,
        defaultZoom: 'baseband',
        timePlotTitle: 'RC Tracking vs Rectified',
        specPlotTitle: 'RC Spectrum |V_RC(f)|',
        freqHz: rcStage.freqHz,
        specTraces: [{ label: '|V_RC(f)|', role: 'recovered', magValues: rcStage.magV }],
        specMaxFreqHz: carrierHz * 1.4,
        extraVisual: (
          <TheoryCurvePlot
            title="Sinusoidal RC Design Window"
            xLabel="Modulation index μ"
            yLabel="RC Time Constant (ms)"
            xUnit=""
            yUnit="ms"
            series={[
              { label: 'Upper bound √(1−μ²)/(2πμfm)', role: 'modulated', x: simData.rcCurveMu, y: simData.rcCurveMaxMs },
              { label: 'Practical ripple floor (2.2/fc)', role: 'carrier', x: simData.rcCurveMu, y: simData.rcCurveLowerMs, dashed: true },
            ]}
            xRange={[0.1, 1.0]}
            yRange={[0, 6]}
            kneeAnnotation={{
              x: Math.min(0.98, Math.max(0.1, activeMu)),
              y: Math.min(5.8, rcTimeMs),
              label: `RC=${rcTimeMs.toFixed(2)} ms`,
            }}
            height={195}
          />
        ),
      },
      {
        id: 'am-out',
        section: 'demodulator',
        diagramTitle: 'Demod 3 · DC Block',
        diagramSymbol: 'Remove DC → m̂(t)',
        outputWireLabel: 'm̂(t)',
        blockTitle: 'DC-Blocking Capacitor → Final Recovered Output m̂(t)',
        ioSummary: `Input: v_RC(t) → DC Block + Baseband W=${simData.messageBwHz.toFixed(0)} Hz → Output: m̂(t)`,
        explanation:
          'Removes the steady carrier DC pedestal so only the zero-mean baseband waveform m̂(t) reaches the speaker.',
        entersText: 'Smoothed positive envelope v_RC(t) sitting on top of the DC carrier pedestal.',
        operationText: 'Series DC-blocking capacitor subtracts the mean pedestal, followed by causal baseband smoothing.',
        changesText:
          'In time, the waveform centers around 0 V to match m(t) (with physical RC droop sag and lag if uncalibrated). In frequency, the DC spike vanishes, leaving baseband [0, W] plus any noise or harmonic distortion.',
        liveEffectNote:
          activeMu > 1
            ? `Over-modulation distortion (μ = ${activeMu.toFixed(2)} > 1): envelope folding drops waveform SINAD to ${simData.outputSinadDb.toFixed(1)} dB.`
            : noiseRmsV > 1e-6
            ? `Post-detection Output SNR (in W) = ${simData.outputSnrDb.toFixed(1)} dB vs Linear Theory = ${simData.formulaOutputSnrDb.toFixed(1)} dB (Waveform SINAD = ${simData.outputSinadDb.toFixed(1)} dB).`
            : `Noise-free recovery: waveform SINAD = ${simData.outputSinadDb.toFixed(1)} dB, passive detector gain ratio = ${simData.detectorGainRatio.toFixed(2)}×.`,
        statusLabel: activeMu > 1 ? 'Envelope distorted (μ > 1)' : 'Faithful recovery',
        statusTone: activeMu > 1 ? 'warning' : 'nominal',
        formulaTex: '\\hat{m}(t) \\propto v_{\\text{RC}}(t) - \\overline{v_{\\text{RC}}}',
        timeAxisSec: outStage.timeAxisSec,
        timeTraces: [
          { label: 'Recovered m̂(t) [V]', role: 'recovered', samples: simData.recoveredSamples },
          { label: 'Original m(t) [V]', role: 'theory', samples: simData.messageSamples, dashed: true },
        ],
        rfSliceCount: envSliceCount,
        basebandSliceCount: envSliceCount,
        defaultZoom: 'baseband',
        timePlotTitle: 'Final m̂(t) vs Original m(t)',
        specPlotTitle: 'Recovered Baseband |M̂(f)|',
        freqHz: outStage.freqHz,
        specTraces: [
          { label: '|M̂(f)|', role: 'recovered', magValues: outStage.magV },
          { label: '|M(f)| orig', role: 'message', magValues: msgStage.magV, dashed: true },
        ],
        specMaxFreqHz: Math.max(900, simData.messageBwHz * 3.5),
        extraVisual: (
          <OriginalVsRecoveredPlot
            title="AM"
            timeAxisSec={msgStage.timeAxisSec.slice(0, envSliceCount)}
            originalSamples={simData.messageSamples.slice(0, envSliceCount)}
            recoveredSamples={simData.recoveredSamples.slice(0, envSliceCount)}
            height={195}
          />
        ),
      },
    );

    return list;
  }, [
    simData,
    blockSpectra,
    msgStage,
    modStage,
    chStage,
    rectStage,
    rcStage,
    outStage,
    modulatorMethod,
    carrierHz,
    carrierAmpV,
    messageFreqHz,
    messageAmpV,
    a1Coeff,
    a2Coeff,
    activeA3,
    diodeThresholdV,
    bpfWidthScale,
    modulationIndex,
    attenuationDb,
    noiseRmsV,
    rcTimeMs,
    activeMu,
    acEff,
    sbPeakV,
    rfSliceCount,
    envSliceCount,
    rectSliceCount,
    maxPreBpfSpecFreqHz,
    amSpectrumAnnotations,
    sourceShapeExplanation,
  ]);

  const readouts: ReadoutItem[] = [
    {
      id: 'bw',
      label: 'AM Transmission BW (BT = 2W)',
      measured: simData.transmissionBwHz.toFixed(0),
      formula: simData.transmissionBwHz.toFixed(0),
      unit: 'Hz',
      definition: `Occupied [fc − W, fc + W]; BPF -3 dB width = ${simData.bpfBandwidthHz.toFixed(0)} Hz (${bpfWidthScale.toFixed(1)}× guard)`,
      matchesFormula: true,
    },
    {
      id: 'power',
      label: `Total AM Power Pt (R = ${simData.loadResistanceOhm} Ω)`,
      measured: simData.totalTxPowerW.toFixed(4),
      formula: simData.formulaTxPowerW.toFixed(4),
      unit: 'W',
      definition: `Pc=${simData.carrierPowerW.toFixed(3)} W, PUSB=${simData.usbPowerW.toFixed(4)} W, PLSB=${simData.lsbPowerW.toFixed(4)} W`,
      matchesFormula: Math.abs(simData.totalTxPowerW - simData.formulaTxPowerW) <= Math.max(0.05, simData.formulaTxPowerW * 0.1),
    },
    {
      id: 'pre-snr',
      label: 'Pre-Detection Input SNR (BT = 2W)',
      measured: noiseRmsV > 1e-6 ? simData.channelSnrDb.toFixed(1) : '∞',
      formula: noiseRmsV > 1e-6 ? simData.formulaChannelSnrDb.toFixed(1) : '∞',
      unit: 'dB',
      definition: `Si / Ni inside Rx BPF (2W = ${simData.transmissionBwHz.toFixed(0)} Hz); CNR = ${noiseRmsV > 1e-6 ? `${simData.preCnrDb.toFixed(1)} dB` : '∞'}`,
      matchesFormula: noiseRmsV > 1e-6 ? Math.abs(simData.channelSnrDb - simData.formulaChannelSnrDb) <= 2.0 : null,
    },
    {
      id: 'post-snr',
      label: 'Post-Detection Output SNR (W)',
      measured:
        noiseRmsV > 1e-6
          ? simData.outputSnrDb.toFixed(1)
          : `${simData.outputSinadDb.toFixed(1)} SINAD`,
      formula: noiseRmsV > 1e-6 ? simData.formulaOutputSnrDb.toFixed(1) : '∞ (linear)',
      unit: 'dB',
      definition:
        activeMu > 1
          ? `Over-modulated SINAD = ${simData.outputSinadDb.toFixed(1)} dB (envelope folding distortion!)`
          : `Baseband noise SNR in W = ${simData.messageBwHz.toFixed(0)} Hz vs 2·FoM·SNR_i`,
      matchesFormula:
        noiseRmsV > 1e-6 && activeMu <= 1 && simData.rcStatus === 'optimal'
          ? Math.abs(simData.outputSnrDb - simData.formulaOutputSnrDb) <= 2.5
          : null,
      toleranceNote:
        activeMu > 1
          ? 'Over-mod distortion'
          : simData.preCnrDb < 11 && noiseRmsV > 1e-6
          ? 'Below AM threshold'
          : undefined,
    },
    {
      id: 'mu',
      label: 'Modulation Index μ',
      measured: simData.measuredMu.toFixed(3),
      formula: activeMu.toFixed(3),
      unit: '',
      definition:
        activeMu > 1
          ? `Signed μ = ${simData.measuredMu.toFixed(2)} (rectified trapezoid saturates at ${simData.trapezoidEnvelopeMu.toFixed(2)})`
          : modulatorMethod === 'square-law'
          ? simData.isCubicActive
            ? 'Cubic compression/expansion modifies effective carrier & ka'
            : `ka = 2a2/a1 = ${simData.effectiveKa.toFixed(2)} V⁻¹ → μ = ka·Am`
          : modulatorMethod === 'switching'
          ? `Duty D=${(simData.switchingDutyCycle * 100).toFixed(0)}% → ka = ${simData.effectiveKa.toFixed(2)} V⁻¹`
          : 'Trapezoid (Hmax − Hmin) / (Hmax + Hmin)',
      matchesFormula:
        activeMu <= 1.0 &&
        !simData.hasSpectralOverlap &&
        Math.abs(simData.measuredMu - activeMu) <= 0.1,
      toleranceNote:
        activeMu > 1
          ? 'Over-modulated (μ > 1)'
          : simData.hasSpectralOverlap
          ? `Overlap fc ≤ ${simData.isCubicActive ? '5W' : '3W'}`
          : undefined,
    },
  ];

  const observations = [
    modulatorMethod === 'square-law'
      ? simData.isCubicActive
        ? `Nonideal Cubic Square-Law (a3 = ${activeA3.toFixed(2)}): carrier shifts to ${acEff.toFixed(2)} V, creating in-band fc±2fm IMD (${simData.cubicImd2fmAmpV.toFixed(3)} V) and 3fc harmonic (${simData.cubicThirdHarmonicAmpV.toFixed(3)} V). Ideal ka = 2a2/a1 no longer holds strictly.`
        : `Ideal Square-Law (a3 = 0, ka = 2a2/a1 = ${simData.effectiveKa.toFixed(2)} V⁻¹, μ = ${activeMu.toFixed(2)}): ${
            simData.hasSpectralOverlap
              ? `fc = ${carrierHz} Hz ≤ 3W (${(3 * simData.messageBwHz).toFixed(0)} Hz), so unwanted baseband a2·m²(t) overlaps the lower sideband!`
              : `fc = ${carrierHz} Hz > 3W keeps baseband m² (0..2W) cleanly separated from [fc − W, fc + W].`
          }`
      : modulatorMethod === 'switching'
      ? `Switching Modulator (Vγ = ${diodeThresholdV.toFixed(2)} V, D = ${(simData.switchingDutyCycle * 100).toFixed(1)}%): effective carrier = ${acEff.toFixed(2)} V (${(carrierAmpV * 0.5).toFixed(2)} V at Vγ=0), ka = ${simData.effectiveKa.toFixed(2)} V⁻¹, Fourier a1 = ${simData.switchingFourierCoeffs.a1.toFixed(3)}.`
      : activeMu > 1
      ? `Over-modulation (μ = ${activeMu.toFixed(2)} > 1) causes envelope phase inversion (180°) and folds negative excursions upward in diode detection.`
      : `Modulation index μ = ${activeMu.toFixed(2)} keeps 1 + ka·m(t) ≥ 0 with η = ${simData.efficiencyPct.toFixed(1)}% sideband efficiency.`,
    simData.rcStatus === 'diagonal-clipping'
      ? `RC = ${rcTimeMs.toFixed(2)} ms > sinusoidal upper bound ${simData.rcMaxMs.toFixed(2)} ms: capacitor lags falling slopes (diagonal clipping).`
      : simData.rcStatus === 'too-fast'
      ? `RC = ${rcTimeMs.toFixed(2)} ms < ripple floor ${simData.rcMinMs.toFixed(2)} ms (1/fc = ${simData.rcPeriodMinMs.toFixed(2)} ms): carrier ripple leaks through and detector gain drops to ${simData.detectorGainRatio.toFixed(2)}×.`
      : `RC = ${rcTimeMs.toFixed(2)} ms sits inside [2.2/fc, √(1−μ²)/(μ·2πfm)] = [${simData.rcMinMs.toFixed(2)}, ${simData.rcMaxMs.toFixed(2)}] ms (1/fc = ${simData.rcPeriodMinMs.toFixed(2)} ms).`,
    `At R = ${simData.loadResistanceOhm} Ω: Carrier Pc = ${simData.carrierPowerW.toFixed(3)} W, USB = ${simData.usbPowerW.toFixed(4)} W, LSB = ${simData.lsbPowerW.toFixed(4)} W, Total Pt = ${simData.totalTxPowerW.toFixed(3)} W (tone η max = 33.33% at μ = 1).`,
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
          audioSampleRateHz={customAudio?.sampleRate ?? null}
          audioBandwidthHz={audioBandwidthHz}
          onAudioBandwidthChange={setAudioBandwidthHz}
          effectiveBandwidthHz={simData.messageBwHz}
        />

        <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 space-y-3.5">
          <h2 className="text-sm font-semibold text-[var(--text-primary)] pb-2 border-b border-[var(--border-hairline)]">
            Tunable Modulator &amp; Detector Controls
          </h2>

          <div>
            <span className="block text-xs text-[var(--text-secondary)] mb-1.5">
              AM Generator Architecture
            </span>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'square-law', label: 'Square-Law' },
                  { id: 'switching', label: 'Switching' },
                  { id: 'direct', label: 'Direct AM' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setModulatorMethod(opt.id)}
                  className={`px-2 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                    modulatorMethod === opt.id
                      ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                      : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {modulatorMethod === 'square-law' && (
            <div className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-[var(--text-primary)]">
                  {cubicMode ? 'Nonideal Cubic (a3 ≠ 0)' : 'Ideal Square-Law (a3 = 0)'}
                </span>
                <div className="flex items-center gap-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-0.5">
                  <button
                    type="button"
                    onClick={() => setCubicMode(false)}
                    className={`px-1.5 py-0.5 text-[10px] font-medium rounded ${
                      !cubicMode
                        ? 'bg-[var(--accent-primary)] text-white'
                        : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    Ideal
                  </button>
                  <button
                    type="button"
                    onClick={() => setCubicMode(true)}
                    className={`px-1.5 py-0.5 text-[10px] font-medium rounded ${
                      cubicMode
                        ? 'bg-[var(--accent-primary)] text-white'
                        : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    Cubic a3
                  </button>
                </div>
              </div>
              <div className="text-[11px] font-mono text-[var(--accent-primary)] flex justify-between">
                <span>ka = {simData.effectiveKa.toFixed(2)} V⁻¹</span>
                <span>μ = {activeMu.toFixed(2)}</span>
              </div>
              <label className="block space-y-1">
                <div className="flex justify-between text-[11px] text-[var(--text-secondary)]">
                  <span>Linear term a1</span>
                  <span className="font-mono tabular-nums">{a1Coeff.toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={2.0}
                  step={0.05}
                  value={a1Coeff}
                  onChange={(e) => setA1Coeff(Number(e.target.value))}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>
              <label className="block space-y-1">
                <div className="flex justify-between text-[11px] text-[var(--text-secondary)]">
                  <span>Quadratic term a2</span>
                  <span className="font-mono tabular-nums">{a2Coeff.toFixed(2)} V⁻¹</span>
                </div>
                <input
                  type="range"
                  min={0.05}
                  max={0.65}
                  step={0.02}
                  value={a2Coeff}
                  onChange={(e) => setA2Coeff(Number(e.target.value))}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>
              {cubicMode && (
                <label className="block space-y-1">
                  <div className="flex justify-between text-[11px] text-[var(--text-secondary)]">
                    <span>Cubic distortion a3</span>
                    <span className="font-mono tabular-nums">{a3Coeff.toFixed(2)} V⁻²</span>
                  </div>
                  <input
                    type="range"
                    min={-0.15}
                    max={0.15}
                    step={0.01}
                    value={a3Coeff}
                    onChange={(e) => setA3Coeff(Number(e.target.value))}
                    className="w-full accent-[var(--accent-primary)]"
                  />
                </label>
              )}
              <div className="grid grid-cols-3 gap-1 pt-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setCubicMode(false);
                    setSourceKind('sinusoid');
                    setMessageFreqHz(140);
                    setCarrierHz(3500);
                    setA1Coeff(1.0);
                    setA2Coeff(0.32);
                  }}
                  className="px-1.5 py-1 text-[10px] font-medium rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  Clean (fc&gt;3W)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCubicMode(false);
                    setSourceKind('triangle');
                    setMessageFreqHz(340);
                    setCarrierHz(1250);
                  }}
                  className="px-1.5 py-1 text-[10px] font-medium rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  Overlap (fc≤3W)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCubicMode(false);
                    setSourceKind('sinusoid');
                    setCarrierHz(3500);
                    setA1Coeff(1.0);
                    setA2Coeff(0.6);
                    setMessageAmpV(1.0);
                  }}
                  className="px-1.5 py-1 text-[10px] font-medium rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  Over-mod (μ&gt;1)
                </button>
              </div>
            </div>
          )}

          {modulatorMethod === 'switching' && (
            <div className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3 space-y-2.5">
              <div className="text-[11px] font-medium text-[var(--text-primary)] flex justify-between">
                <span>Gen II: Diode Switch p(t)</span>
                <span className="font-mono text-[var(--accent-primary)]">
                  ka = {simData.effectiveKa.toFixed(2)} V⁻¹
                </span>
              </div>
              <label className="block space-y-1">
                <div className="flex justify-between text-[11px] text-[var(--text-secondary)]">
                  <span>Diode threshold Vγ</span>
                  <span className="font-mono tabular-nums">{diodeThresholdV.toFixed(2)} V</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={0.6}
                  step={0.05}
                  value={diodeThresholdV}
                  onChange={(e) => setDiodeThresholdV(Number(e.target.value))}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>
              <div className="text-[10px] font-mono grid grid-cols-2 gap-1 text-[var(--text-muted)]">
                <span>Duty D = {(simData.switchingDutyCycle * 100).toFixed(1)}%</span>
                <span>Ac_eff = {acEff.toFixed(2)} V</span>
                <span>a0={simData.switchingFourierCoeffs.a0.toFixed(2)}, a1={simData.switchingFourierCoeffs.a1.toFixed(2)}</span>
                <span>a3={simData.switchingFourierCoeffs.a3.toFixed(2)}, μ={activeMu.toFixed(2)}</span>
              </div>
            </div>
          )}

          {modulatorMethod === 'direct' && (
            <label className="block space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-[var(--text-secondary)]">Modulation index μ</span>
                <span className="font-mono tabular-nums font-medium">
                  {modulationIndex.toFixed(2)} {modulationIndex > 1 ? '(Over-mod)' : modulationIndex === 1 ? '(Critical)' : ''}
                </span>
              </div>
              <input
                type="range"
                min={0.1}
                max={1.5}
                step={0.05}
                value={modulationIndex}
                onChange={(e) => setModulationIndex(Number(e.target.value))}
                className="w-full accent-[var(--accent-primary)]"
              />
            </label>
          )}

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Carrier frequency fc</span>
              <span className="font-mono tabular-nums font-medium">{carrierHz} Hz</span>
            </div>
            <input
              type="range"
              min={1000}
              max={6500}
              step={250}
              value={carrierHz}
              onChange={(e) => setCarrierHz(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Carrier amplitude Ac</span>
              <span className="font-mono tabular-nums font-medium">{carrierAmpV.toFixed(2)} V</span>
            </div>
            <input
              type="range"
              min={0.6}
              max={2.6}
              step={0.1}
              value={carrierAmpV}
              onChange={(e) => setCarrierAmpV(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          {modulatorMethod !== 'direct' && (
            <label className="block space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-[var(--text-secondary)]">Tx BPF -3 dB guard scale</span>
                <span className="font-mono tabular-nums font-medium">
                  {bpfWidthScale.toFixed(1)}× (2W) = {simData.bpfBandwidthHz.toFixed(0)} Hz
                </span>
              </div>
              <input
                type="range"
                min={1.0}
                max={2.4}
                step={0.1}
                value={bpfWidthScale}
                onChange={(e) => setBpfWidthScale(Number(e.target.value))}
                className="w-full accent-[var(--accent-primary)]"
              />
            </label>
          )}

          <div className="space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Load resistance R</span>
              <span className="font-mono tabular-nums font-medium">{loadResistanceOhm} Ω</span>
            </div>
            <div className="grid grid-cols-4 gap-1">
              {[1, 10, 50, 75].map((rVal) => (
                <button
                  key={rVal}
                  type="button"
                  onClick={() => setLoadResistanceOhm(rVal)}
                  className={`px-2 py-1 text-[11px] font-mono rounded border transition-colors ${
                    loadResistanceOhm === rVal
                      ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                      : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                  }`}
                >
                  {rVal} Ω
                </button>
              ))}
            </div>
          </div>

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Detector RC time constant</span>
              <span className="font-mono tabular-nums font-medium">{rcTimeMs.toFixed(2)} ms</span>
            </div>
            <input
              type="range"
              min={0.05}
              max={5.0}
              step={0.05}
              value={rcTimeMs}
              onChange={(e) => setRcTimeMs(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
            <div className="text-[11px] font-mono text-[var(--text-muted)] flex justify-between">
              {activeMu > 1 ? (
                <>
                  <span>1/fc={simData.rcPeriodMinMs.toFixed(2)} ms | Envelope &lt; 0</span>
                  <span className="text-amber-600 dark:text-amber-400">Over-mod (μ &gt; 1)</span>
                </>
              ) : (
                <>
                  <span>
                    1/fc={simData.rcPeriodMinMs.toFixed(2)} | [{simData.rcMinMs.toFixed(2)},{' '}
                    {simData.rcMaxMs.toFixed(2)}] ms
                  </span>
                  <span
                    className={
                      simData.rcStatus === 'optimal'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-amber-600 dark:text-amber-400'
                    }
                  >
                    {simData.rcStatus === 'optimal'
                      ? 'Optimal'
                      : simData.rcStatus === 'too-fast'
                      ? 'Ripple'
                      : 'Diag. clip'}
                  </span>
                </>
              )}
            </div>
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Channel attenuation α</span>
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
              max={1.2}
              step={0.02}
              value={noiseRmsV}
              onChange={(e) => setNoiseRmsV(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>
        </div>
      </div>

      <div className="xl:col-span-8 space-y-5">
        {/* Part 1: Conventional AM Theory & Interactive Modulation Index Explorer */}
        <section className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 sm:p-5 space-y-3.5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Conventional AM Fundamentals &amp; Modulation Index Regimes
              </h2>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5 leading-relaxed">
                Conventional AM adds a full carrier to the message envelope so passive diode detection needs no local oscillator.
                For a cosine tone <span className="font-mono">m(t) = Am cos(2πfmt)</span>, modulation index <span className="font-mono">μ = ka Am</span> splits RF power into a carrier at <span className="font-mono">fc</span> and two symmetric sidebands at <span className="font-mono">fc ± fm</span> across <span className="font-mono">BT = 2W</span>.
              </p>
            </div>
            <div className="text-xs font-mono px-2.5 py-1 rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] shrink-0">
              Active μ = {activeMu.toFixed(2)} ·{' '}
              <span className={activeMu > 1 ? 'text-amber-600 dark:text-amber-400 font-semibold' : 'text-emerald-600 dark:text-emerald-400 font-semibold'}>
                {activeMu > 1 ? 'Over-modulated' : Math.abs(activeMu - 1) <= 0.03 ? 'Critical (μ = 1)' : 'Under-modulated'}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 text-xs">
            <div className="rounded bg-[var(--bg-surface-muted)] px-3 py-2 overflow-x-auto">
              <MathFormula tex="s(t)=A_c\![1+k_a m(t)]\cos(2\pi f_c t),\quad \mu=k_a A_m" />
            </div>
            <div className="rounded bg-[var(--bg-surface-muted)] px-3 py-2 overflow-x-auto">
              <MathFormula tex="s(t)=A_c\cos(2\pi f_c t)+\frac{\mu A_c}{2}\cos\big(2\pi(f_c+f_m)t\big)+\frac{\mu A_c}{2}\cos\big(2\pi(f_c-f_m)t\big)" />
            </div>
          </div>

          {/* Interactive Modulation Index Preset Bar */}
          <div className="space-y-2">
            <div className="text-[11px] font-semibold text-[var(--text-secondary)]">
              Interactive Modulation-Index Demonstration (click μ to inspect envelope &amp; detector behavior):
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {MU_DEMO_PRESETS.map((preset) => {
                const isActive = Math.abs(activeMu - preset.mu) < 0.03;
                return (
                  <button
                    key={preset.mu}
                    type="button"
                    onClick={() => applyMuDemoPreset(preset.mu)}
                    className={`text-left rounded-md border p-2 transition-colors ${
                      isActive
                        ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                        : 'bg-[var(--bg-surface-muted)] border-[var(--border-hairline)] text-[var(--text-primary)] hover:border-[var(--accent-primary)]'
                    }`}
                  >
                    <div className="text-xs font-mono font-semibold">μ = {preset.mu.toFixed(2)}</div>
                    <div className={`text-[10px] font-medium ${isActive ? 'text-white/90' : 'text-[var(--text-secondary)]'}`}>
                      {preset.regime}
                    </div>
                  </button>
                );
              })}
            </div>
            <div className="text-[11px] text-[var(--text-secondary)] bg-[var(--bg-surface-muted)]/60 rounded px-3 py-2 border border-[var(--border-hairline)]">
              {activeMu > 1 ? (
                <span>
                  <strong className="text-amber-700 dark:text-amber-400">Over-modulation (μ = {activeMu.toFixed(2)} &gt; 1):</strong>{' '}
                  1 + ka·m(t) turns negative, reversing carrier phase by 180°. Because a diode rectifier passes only |1 + ka·m(t)|, negative excursions fold upward and prevent faithful envelope detection.
                </span>
              ) : Math.abs(activeMu - 1) <= 0.03 ? (
                <span>
                  <strong className="text-[var(--text-primary)]">Critical Modulation (μ ≈ 1.00):</strong>{' '}
                  The envelope grazes 0 V without phase reversal, achieving maximum distortionless tone efficiency η = 33.33%.
                </span>
              ) : (
                <span>
                  <strong className="text-[var(--text-primary)]">Under-modulation (μ = {activeMu.toFixed(2)} &lt; 1):</strong>{' '}
                  The envelope stays strictly positive (min = {(acEff * (1 - activeMu)).toFixed(2)} V, max = {(acEff * (1 + activeMu)).toFixed(2)} V), allowing distortionless passive diode recovery.
                </span>
              )}
            </div>
          </div>

          <details className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)]/50 px-3 py-2 text-xs">
            <summary className="cursor-pointer font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] select-none">
              Key Symbols, Physical Quantities &amp; Power / Spectral Breakdown (R = {simData.loadResistanceOhm} Ω)
            </summary>
            <div className="mt-2 pt-2 border-t border-[var(--border-hairline)] grid grid-cols-1 md:grid-cols-2 gap-3 text-[11px] text-[var(--text-secondary)] leading-relaxed">
              <div className="space-y-1">
                <div><strong className="text-[var(--text-primary)]">Carrier (fc = {carrierHz} Hz):</strong> Amplitude Ac_eff = {acEff.toFixed(2)} V; unmodulated RF reference carrying no information.</div>
                <div><strong className="text-[var(--text-primary)]">USB &amp; LSB (fc ± fm):</strong> Mirror sidebands carrying the actual message; peak {sbPeakV.toFixed(3)} V each for a single tone.</div>
                <div><strong className="text-[var(--text-primary)]">Sensitivity ka &amp; Index μ:</strong> ka ({simData.effectiveKa.toFixed(2)} V⁻¹) sets depth per volt; μ = ka·Am ({activeMu.toFixed(2)}) sets fractional envelope swing.</div>
                <div><strong className="text-[var(--text-primary)]">Bandwidth BT = 2W:</strong> Occupied RF span = {simData.transmissionBwHz.toFixed(0)} Hz; Rx/Tx BPF uses a {bpfWidthScale.toFixed(1)}× guard passband ({simData.bpfBandwidthHz.toFixed(0)} Hz).</div>
              </div>
              <div className="space-y-1 font-mono">
                <div>Pc = Ac_eff² / (2R) = {simData.carrierPowerW.toFixed(4)} W</div>
                <div>PUSB = μ²Pc / 4 = {simData.usbPowerW.toFixed(4)} W</div>
                <div>PLSB = μ²Pc / 4 = {simData.lsbPowerW.toFixed(4)} W</div>
                <div>PSB = PUSB + PLSB = {simData.sidebandPowerW.toFixed(4)} W</div>
                <div>Pt = Pc + PSB = {simData.formulaTxPowerW.toFixed(4)} W (meas: {simData.totalTxPowerW.toFixed(4)} W)</div>
                <div>η = PSB / Pt = {simData.efficiencyPct.toFixed(2)}% (tone formula: {simData.formulaEfficiencyPct.toFixed(2)}%)</div>
              </div>
            </div>
          </details>
        </section>

        <BlockFlowExplorer
          title={
            modulatorMethod === 'square-law'
              ? simData.isCubicActive
                ? 'Conventional AM Pipeline: Nonideal Cubic Modulator → Envelope Detector'
                : 'Conventional AM Pipeline: Ideal Square-Law Modulator → Envelope Detector'
              : modulatorMethod === 'switching'
              ? 'Conventional AM Pipeline: Diode Switching Modulator → Envelope Detector'
              : 'Conventional AM Pipeline: Direct AM → Envelope Detector'
          }
          subtitle="Follow the output waveform and spectrum at every wire in the modulator and demodulator—each block states what enters, what operation runs, and how time/frequency change."
          blocks={blocks}
          defaultSelectedId={modulatorMethod === 'direct' ? 'am-bpf' : 'am-nonlinear'}
        />

        {/* Supplementary Geometry, Power Budget & Practical Applications */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <PhasorPlot
            title="AM Carrier & Sideband Phasor"
            vectors={[
              { label: 'Carrier Ac_eff', role: 'carrier', amplitudeV: acEff, frequencyHz: 0, phaseRad: 0 },
              {
                label: 'USB (+fm)',
                role: 'modulated',
                amplitudeV: sbPeakV,
                frequencyHz: messageFreqHz,
                phaseRad: 0,
              },
              {
                label: 'LSB (-fm)',
                role: 'message',
                amplitudeV: sbPeakV,
                frequencyHz: -messageFreqHz,
                phaseRad: 0,
              },
            ]}
            maxRadiusV={acEff * (1 + Math.min(1.5, activeMu)) * 1.15}
            height={220}
          />
          <TrapezoidLissajousPlot
            title="AM Trapezoid Pattern"
            xSignal={simData.trapezoidX}
            ySignal={simData.trapezoidY}
            mode="trapezoid"
            rangeV={Math.max(2, acEff * (1 + Math.min(1.5, activeMu)) * 1.1)}
            height={220}
          />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <SankeyFlowPlot
            title={`AM Power Flow (R = ${simData.loadResistanceOhm} Ω)`}
            nodes={[
              { id: 'tx', label: 'Total Pt', column: 0, powerW: simData.totalTxPowerW, role: 'modulated' },
              { id: 'car', label: 'Carrier Pc', column: 1, powerW: simData.carrierPowerW, role: 'carrier' },
              { id: 'usb', label: 'USB PUSB', column: 1, powerW: simData.usbPowerW, role: 'recovered' },
              { id: 'lsb', label: 'LSB PLSB', column: 1, powerW: simData.lsbPowerW, role: 'message' },
            ]}
            links={[
              { fromId: 'tx', toId: 'car', powerW: simData.carrierPowerW, role: 'carrier' },
              { fromId: 'tx', toId: 'usb', powerW: simData.usbPowerW, role: 'recovered' },
              { fromId: 'tx', toId: 'lsb', powerW: simData.lsbPowerW, role: 'message' },
            ]}
            showLegend={false}
            height={215}
          />
          <TheoryCurvePlot
            title="Efficiency η (Max 33.3%)"
            xLabel="Modulation index μ"
            yLabel="Efficiency η (%)"
            xUnit=""
            yUnit="%"
            series={[
              { label: 'Tone efficiency η(μ)', role: 'theory', x: effCurve.muAxis, y: effCurve.etaPct, dashed: true },
            ]}
            xRange={[0, 1.2]}
            yRange={[0, 58]}
            kneeAnnotation={{
              x: Math.min(1.2, activeMu),
              y: simData.efficiencyPct,
              label: `η = ${simData.efficiencyPct.toFixed(1)}%`,
            }}
            height={215}
          />
        </div>

        <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-7 space-y-2">
            <h3 className="text-xs font-semibold text-[var(--text-primary)]">
              Where Conventional AM Is Used (and Why)
            </h3>
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[var(--border-hairline)] text-[11px] text-[var(--text-muted)]">
                  <th className="py-1.5 pr-2 font-medium">Service</th>
                  <th className="py-1.5 pr-2 font-medium">Band</th>
                  <th className="py-1.5 font-medium">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)]">
                {AM_USES_ROWS.map((row) => (
                  <tr key={row.service}>
                    <td className="py-1.5 pr-2 font-medium text-[var(--text-primary)]">{row.service}</td>
                    <td className="py-1.5 pr-2 font-mono text-[11px] text-[var(--text-secondary)]">{row.band}</td>
                    <td className="py-1.5 text-[11px] text-[var(--text-muted)]">{row.notes}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="lg:col-span-5 rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3 space-y-2 text-xs">
            <h3 className="font-semibold text-[var(--text-primary)]">Trade-offs &amp; Aviation Note</h3>
            <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
              <strong className="text-[var(--text-primary)]">Advantages:</strong> Passive 3-part diode + RC envelope detection requires no local oscillator, keeping receivers rugged and low-cost. Unlike FM, AM has a much weaker capture effect—so a stronger station does not completely silence a weaker one; instead both produce an audible beat/heterodyne alerting pilots to simultaneous transmissions (though overlapping transmissions still interfere and degrade intelligibility).
            </p>
            <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
              <strong className="text-[var(--text-primary)]">Disadvantages:</strong> Low power efficiency (≥ 66.7% of power stays in the unmodulated carrier for a tone) and 2× redundant spectral bandwidth (BT = 2W).
            </p>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <PageTemplate
      groupLabel="Amplitude modulation"
      title="Conventional AM"
      note="Explore Conventional AM theory, under/critical/over-modulation (μ = 0.25, 0.64, 1.0, 1.2), Generation I Square-Law (ideal & nonideal cubic), Generation II Diode Switching, and the 3-stage Envelope Detector."
      formulas={[
        { label: 'AM & Power', tex: 's(t)=A_c[1+k_a m(t)]\\cos\\omega_c t,\\; P_c=\\frac{A_c^2}{2R},\\; \\eta=\\frac{\\mu^2}{2+\\mu^2}' },
        { label: 'Square-Law', tex: 'v_o=a_1 v_i+a_2 v_i^2,\\; k_a=\\frac{2a_2}{a_1},\\; f_c>3W' },
        { label: 'Switching', tex: 'p(t)=D+\\sum_{n=1}^{\\infty}\\frac{2}{n\\pi}\\sin(n\\pi D)\\cos(2\\pi n f_c t)' },
        { label: 'RC Design', tex: '\\frac{1}{f_c}\\ll RC\\le\\frac{\\sqrt{1-\\mu^2}}{\\mu\\,2\\pi f_m}' },
      ]}
      visualsAndControls={visualsAndControls}
      observations={observations}
      readouts={readouts}
      onResetPage={handleReset}
    />
  );
}
