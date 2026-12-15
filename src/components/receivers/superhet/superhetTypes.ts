export type SuperhetComponentId =
  | 'antenna'
  | 'rf-preselector'
  | 'local-oscillator'
  | 'mixer'
  | 'if-filter'
  | 'detector'
  | 'audio-amp'
  | 'agc-path';

export interface SuperhetComponentMeta {
  id: SuperhetComponentId;
  shortLabel: string;
  title: string;
  roleColorHex: string;
  stageId: string | null; // Maps to 6-stage SignalChainSection IDs ('sh-ant'..'sh-aud')
  purpose: string;
  formulaTex: string;
  inputs: string[];
  outputDesc: string;
  isBranch?: boolean;
}

export const SUPERHET_COMPONENTS: SuperhetComponentMeta[] = [
  {
    id: 'antenna',
    shortLabel: 'Antenna',
    title: 'Antenna',
    roleColorHex: '#0284c7',
    stageId: 'sh-ant',
    purpose: 'The antenna receives the wanted station together with other stations and noise.',
    formulaTex: 'v_{\\text{ant}}(t) = s_w(t) + s_{\\text{adj}}(t) + s_{\\text{img}}(t) + n(t)',
    inputs: ['Free-space RF electromagnetic waves'],
    outputDesc: 'Composite RF signal (wanted + adjacent + image + noise)',
  },
  {
    id: 'rf-preselector',
    shortLabel: 'RF Preselector',
    title: 'RF Tuned Circuit / Preselector',
    roleColorHex: '#06b6d4',
    stageId: 'sh-rf',
    purpose: 'Selects a band around the desired station and attenuates the image frequency before mixing.',
    formulaTex: 'L_{\\text{img}} = -20\\log_{10}|H_{\\text{RF}}(f_{\\text{img}})|',
    inputs: ['Composite RF signal from antenna', 'AGC gain control (optional)'],
    outputDesc: 'Band-limited RF signal entering the mixer',
  },
  {
    id: 'local-oscillator',
    shortLabel: 'Local Osc.',
    title: 'Local Oscillator (LO)',
    roleColorHex: '#9333ea',
    stageId: null,
    isBranch: true,
    purpose: 'Generates a tunable sine wave offset by fIF from the desired station; feeds the mixer on a separate branch.',
    formulaTex: 'f_{\\text{LO}} = f_S \\pm f_{\\text{IF}}',
    inputs: ['Receiver tuning dial & injection side'],
    outputDesc: 'Pure tunable oscillator waveform v_LO(t)',
  },
  {
    id: 'mixer',
    shortLabel: 'Mixer',
    title: 'Mixer',
    roleColorHex: '#db2777',
    stageId: 'sh-mix',
    purpose: 'Combines RF and LO signals to produce sum and difference frequencies, translating the wanted station to fIF.',
    formulaTex: 'f_{\\text{IF}} = |f_{\\text{RF}} - f_{\\text{LO}}|',
    inputs: ['RF signal from the preselector', 'LO signal from the local oscillator'],
    outputDesc: 'Sum (fRF + fLO), difference (|fRF − fLO|), and image products',
  },
  {
    id: 'if-filter',
    shortLabel: 'IF Filter / Amp',
    title: 'IF Filter & IF Amplifier',
    roleColorHex: '#0d9488',
    stageId: 'sh-if',
    purpose: 'Applies one sharp, fixed-frequency bandpass filter to isolate the wanted IF channel and boosts its level.',
    formulaTex: 'H_{\\text{IF}}(f) = \\left[1 + \\left(\\frac{|f|-f_{\\text{IF}}}{B_{\\text{IF}}/2}\\right)^{N}\\right]^{-1/2}',
    inputs: ['Mixer output products', 'AGC variable-gain control voltage'],
    outputDesc: 'Isolated, amplified fixed-IF signal',
  },
  {
    id: 'detector',
    shortLabel: 'Demodulator',
    title: 'Selectable Demodulator',
    roleColorHex: '#ea580c',
    stageId: 'sh-det',
    purpose: 'Recovers the original message from the selected IF signal.',
    formulaTex: '\\hat{m}(t) = \\mathcal{D}\\{v_{\\text{IF}}(t)\\}',
    inputs: ['Filtered IF signal at fIF'],
    outputDesc: 'Recovered baseband signal fed to audio output',
  },
  {
    id: 'audio-amp',
    shortLabel: 'Audio & Spkr',
    title: 'Baseband / Audio Output',
    roleColorHex: '#16a34a',
    stageId: 'sh-aud',
    purpose: 'Low-pass filters residual IF products and amplifies the recovered message for the speaker.',
    formulaTex: 'y(t) = G_a \\cdot \\text{LPF}\\{d(t) - \\overline{d}\\}',
    inputs: ['Demodulated baseband signal'],
    outputDesc: 'Recovered baseband audio signal',
  },
  {
    id: 'agc-path',
    shortLabel: 'AGC Loop',
    title: 'AGC Control Path (Feedback)',
    roleColorHex: '#d97706',
    stageId: null,
    isBranch: true,
    purpose: 'Feedback loop that detects output level variations and adjusts RF/IF gain so fades and bursts stay steady.',
    formulaTex: 'G(t) \\leftarrow G(t) + \\alpha\\left(\\frac{V_{\\text{target}}}{V_{\\text{env}}(t)} - G(t)\\right)',
    inputs: ['Detected IF / envelope output level'],
    outputDesc: 'Control voltage V_ctrl(t) adjusting RF/IF stage gain',
  },
];

export const COMPONENT_META_MAP: Record<SuperhetComponentId, SuperhetComponentMeta> =
  Object.fromEntries(SUPERHET_COMPONENTS.map((c) => [c.id, c])) as Record<
    SuperhetComponentId,
    SuperhetComponentMeta
  >;

export const STAGE_TO_COMPONENT: Record<string, SuperhetComponentId> = {
  'sh-ant': 'antenna',
  'sh-rf': 'rf-preselector',
  'sh-mix': 'mixer',
  'sh-if': 'if-filter',
  'sh-det': 'detector',
  'sh-aud': 'audio-amp',
};
