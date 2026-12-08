export interface TopicItem {
  id: string;
  title: string;
  groupId: string;
  summary: string;
  built?: boolean;
}

export interface TopicGroup {
  id: string;
  label: string;
  topics: TopicItem[];
}

export const PROJECT_DETAILS = {
  simulatorName: 'Communication System Simulator',
  university: 'Addis Ababa University',
  college: 'College of Technology and Built Environment',
  course: 'Communication Systems (ECEG-3174)',
  assignment: 'Assignment 1',
  instructor: 'Dr. Bethelehem Seifu',
  submissionDate: 'Dec - 20 - 2026',
  logoPath: '/assets/aistudio/image_74fc28ac.png',
  description:
    'An interactive visual simulator for undergraduate Communication Systems, tracing signals, spectra, and analog modulation stage by stage from transmitter to receiver.',
  students: [
    { no: 1, name: 'Abdi Fufa', id: 'UGR/0161/16' },
    { no: 2, name: 'Bader Jemal', id: 'UGR/5120/16' },
    { no: 3, name: 'Birke Tamene', id: 'UGR/1143/16' },
    { no: 4, name: 'Dagmawi Wondu', id: 'UGR/2089/16' },
    { no: 5, name: 'Fiyameta Berihun', id: 'UGR/9558/16' },
  ],
} as const;

export const TOPIC_GROUPS: TopicGroup[] = [
  {
    id: 'fundamentals',
    label: 'Fundamentals',
    topics: [
      {
        id: 'communication-system',
        title: 'The communication system',
        groupId: 'fundamentals',
        summary: 'End-to-end model linking source, transmitter, channel, receiver, and destination.',
        built: true,
      },
      {
        id: 'signals-and-spectra',
        title: 'Signals and spectra',
        groupId: 'fundamentals',
        summary: 'Time-domain waveforms paired with magnitude and phase spectra in Hz.',
        built: true,
      },
      {
        id: 'fourier-series',
        title: 'Fourier series',
        groupId: 'fundamentals',
        summary: 'Harmonic decomposition of periodic signals and partial-sum synthesis.',
        built: true,
      },
      {
        id: 'fourier-transform-bandwidth',
        title: 'Fourier transform and bandwidth',
        groupId: 'fundamentals',
        summary: 'Continuous spectra, energy spectral density, and essential bandwidth measures.',
        built: true,
      },
      {
        id: 'systems-and-filters',
        title: 'Systems and filters',
        groupId: 'fundamentals',
        summary: 'Linear time-invariant transfer functions, Bode plots, and distortionless transmission.',
        built: true,
      },
      {
        id: 'hilbert-complex-envelope',
        title: 'Hilbert transform and complex envelope',
        groupId: 'fundamentals',
        summary: 'Analytic signals, quadrature components, and baseband equivalent representation.',
        built: true,
      },
      {
        id: 'random-signals-noise',
        title: 'Random signals and noise',
        groupId: 'fundamentals',
        summary: 'Probability density functions, autocorrelation, and power spectral density.',
        built: true,
      },
    ],
  },
  {
    id: 'amplitude-modulation',
    label: 'Amplitude modulation',
    topics: [
      {
        id: 'why-modulate',
        title: 'Why modulate',
        groupId: 'amplitude-modulation',
        summary: 'Frequency translation for antenna sizing, multiplexing, and channel matching.',
        built: true,
      },
      {
        id: 'conventional-am',
        title: 'Conventional AM',
        groupId: 'amplitude-modulation',
        summary: 'Full-carrier amplitude modulation, modulation index, envelope detection, and trapezoid patterns.',
        built: true,
      },
      {
        id: 'dsb-sc',
        title: 'DSB-SC',
        groupId: 'amplitude-modulation',
        summary: 'Double-sideband suppressed-carrier modulation and coherent synchronous detection.',
        built: true,
      },
      {
        id: 'ssb',
        title: 'SSB',
        groupId: 'amplitude-modulation',
        summary: 'Single-sideband generation via Hilbert phase shift and sideband filtering.',
        built: true,
      },
      {
        id: 'vsb',
        title: 'VSB',
        groupId: 'amplitude-modulation',
        summary: 'Vestigial-sideband shaping for wideband baseband signals with low-frequency content.',
        built: true,
      },
    ],
  },
  {
    id: 'angle-modulation',
    label: 'Angle modulation',
    topics: [
      {
        id: 'pm-and-fm',
        title: 'Phase and frequency modulation',
        groupId: 'angle-modulation',
        summary: 'Instantaneous phase and frequency deviation under constant-envelope modulation.',
        built: true,
      },
      {
        id: 'fm-spectrum-bandwidth',
        title: 'FM spectrum and bandwidth',
        groupId: 'angle-modulation',
        summary: 'Bessel sideband amplitudes and Carson bandwidth rule across modulation indices.',
        built: true,
      },
      {
        id: 'fm-generation',
        title: 'FM generation',
        groupId: 'angle-modulation',
        summary: 'Direct VCO modulation and indirect Armstrong narrowband-to-wideband synthesis.',
        built: true,
      },
      {
        id: 'fm-demodulation',
        title: 'FM demodulation',
        groupId: 'angle-modulation',
        summary: 'Frequency discrimination, limiter-detector stages, and phase-locked loop tracking.',
        built: true,
      },
    ],
  },
  {
    id: 'receivers',
    label: 'Receivers',
    topics: [
      {
        id: 'superheterodyne-receiver',
        title: 'Superheterodyne receiver',
        groupId: 'receivers',
        summary: 'RF front-end, local oscillator mixing, IF selectivity, and image frequency rejection.',
        built: true,
      },
      {
        id: 'am-broadcast-receiver',
        title: 'AM broadcast receiver',
        groupId: 'receivers',
        summary: 'Complete medium-wave superheterodyne chain with AGC and envelope recovery.',
        built: true,
      },
      {
        id: 'fm-broadcast-receiver-stereo',
        title: 'FM broadcast receiver and stereo',
        groupId: 'receivers',
        summary: 'FM IF limiting, discriminator, 19 kHz pilot tone, and L+R / L-R stereo matrix.',
        built: true,
      },
    ],
  },
  {
    id: 'noise-and-link',
    label: 'Noise and link',
    topics: [
      {
        id: 'channel-link-budget',
        title: 'Channel and link budget',
        groupId: 'noise-and-link',
        summary: 'Path loss, antenna gain, cascaded level diagram, and received power in dBm.',
        built: true,
      },
      {
        id: 'thermal-noise-figure',
        title: 'Thermal noise and noise figure',
        groupId: 'noise-and-link',
        summary: 'Johnson-Nyquist noise power kTB and Friis cascaded noise figure analysis.',
        built: true,
      },
      {
        id: 'noise-in-am-dsb-ssb',
        title: 'Noise in AM, DSB-SC and SSB',
        groupId: 'noise-and-link',
        summary: 'Pre-detection versus post-detection SNR and threshold behavior in envelope detection.',
        built: true,
      },
      {
        id: 'noise-in-fm',
        title: 'Noise in FM',
        groupId: 'noise-and-link',
        summary: 'Parabolic FM noise spectrum, capture improvement, and FM threshold knee.',
        built: true,
      },
      {
        id: 'pre-emphasis-de-emphasis',
        title: 'Pre-emphasis and de-emphasis',
        groupId: 'noise-and-link',
        summary: 'High-frequency boost and receiver attenuation to flatten FM output noise.',
        built: true,
      },
      {
        id: 'comparing-schemes',
        title: 'Comparing the schemes',
        groupId: 'noise-and-link',
        summary: 'Bandwidth efficiency, power efficiency, and output SNR trade-offs across schemes.',
        built: true,
      },
    ],
  },
  {
    id: 'whole-system',
    label: 'Whole system',
    topics: [
      {
        id: 'audio-video-system',
        title: 'Audio and video through the system',
        groupId: 'whole-system',
        summary: 'Streaming real audio and up-to-30 s video clips through modulation, channel, and recovery.',
        built: true,
      },
    ],
  },
  {
    id: 'real-life-systems',
    label: 'Real-life communication systems',
    topics: [
      {
        id: 'sys-am-broadcast',
        title: 'AM Radio Broadcast',
        groupId: 'real-life-systems',
        summary: 'Complete 16-stage medium-wave AM broadcast chain from studio audio to envelope recovery.',
        built: true,
      },
      {
        id: 'sys-fm-broadcast-stereo',
        title: 'FM Radio Broadcast and Stereo',
        groupId: 'real-life-systems',
        summary: 'Complete 17-stage VHF FM stereo multiplex chain with pre/de-emphasis, limiter, and 19/38 kHz decoding.',
        built: true,
      },
      {
        id: 'sys-analog-tv',
        title: 'Analog Television Broadcast',
        groupId: 'real-life-systems',
        summary: 'Complete 15-stage VSB-AM video and FM intercarrier sound broadcast chain with snow, ghosting, and Nyquist IF shaping.',
        built: true,
      },
      {
        id: 'sys-hf-ssb',
        title: 'HF Voice Radio (SSB)',
        groupId: 'real-life-systems',
        summary: 'Complete 13-stage 3–30 MHz SSB voice transceiver with Filter/Phasing methods, PA IMD, sky-wave fading, crystal IF, and BFO.',
        built: true,
      },
      {
        id: 'sys-topic-map',
        title: 'Where Every Topic Is Used',
        groupId: 'real-life-systems',
        summary: 'Dynamic cross-system syllabus index connecting all 27 course topics and 61 hardware stages across AM, FM, TV, and HF SSB.',
        built: true,
      },
    ],
  },
  {
    id: 'real-signals',
    label: 'Real signals',
    topics: [
      {
        id: 'rtl-sdr',
        title: 'RTL-SDR',
        groupId: 'real-signals',
        summary: 'Receive-only live RTL2832U hardware (WebUSB & local bridge) and synthetic SDR lab with 9-stage DSP inspection.',
        built: true,
      },
    ],
  },
];

export const ALL_TOPICS: TopicItem[] = TOPIC_GROUPS.flatMap((g) => g.topics);

export function getTopicById(id: string): TopicItem | undefined {
  return ALL_TOPICS.find((t) => t.id === id);
}

export function getGroupByTopicId(id: string): TopicGroup | undefined {
  return TOPIC_GROUPS.find((g) => g.topics.some((t) => t.id === id));
}
