import { TOPIC_GROUPS, getTopicById } from '../constants/topics';
import { AM_STAGE_DESCRIPTORS } from './amBroadcastSystem';
import { FM_STAGE_DESCRIPTORS } from './fmStereoSystem';
import { TV_STAGE_DESCRIPTORS } from './analogTvSystem';
import { HF_SSB_STAGE_DESCRIPTORS } from './hfSsbSystem';
import type { EndToEndSystemResult, StageDescriptor } from './endToEndShared';

export type RealLifeSystemId = EndToEndSystemResult['systemId'];
export type TopicCoverageStatus = 'direct' | 'supporting' | 'not-central';

export interface RealLifeSystemDefinition {
  systemId: RealLifeSystemId;
  topicId: string;
  title: string;
  shortName: string;
  modulationSummary: string;
  carrierBandLabel: string;
  stages: StageDescriptor[];
  systemSupportingTopics: Record<string, string>;
}

export const REAL_LIFE_SYSTEM_DEFINITIONS: RealLifeSystemDefinition[] = [
  {
    systemId: 'am-broadcast',
    topicId: 'sys-am-broadcast',
    title: 'AM Radio Broadcast',
    shortName: 'AM Radio',
    modulationSummary: 'Full-carrier AM + 455 kHz Superhet + AGC + Diode Envelope',
    carrierBandLabel: '530–1700 kHz MW',
    stages: AM_STAGE_DESCRIPTORS,
    systemSupportingTopics: {
      'rtl-sdr': 'Companion real-signals lab receives live/recorded AM envelope signals and IF/audio spectrum.',
    },
  },
  {
    systemId: 'fm-broadcast-stereo',
    topicId: 'sys-fm-broadcast-stereo',
    title: 'FM Radio Broadcast and Stereo',
    shortName: 'FM Radio',
    modulationSummary: '50/75 μs Pre/De-emphasis + MPX (19/38 kHz) + WBFM + Limiter/PLL',
    carrierBandLabel: '87.5–108 MHz VHF',
    stages: FM_STAGE_DESCRIPTORS,
    systemSupportingTopics: {
      'rtl-sdr': 'Companion real-signals lab captures real 88–108 MHz FM broadcast signals with visible 19 kHz stereo pilot.',
    },
  },
  {
    systemId: 'analog-tv',
    topicId: 'sys-analog-tv',
    title: 'Analog Television Broadcast',
    shortName: 'Analog TV',
    modulationSummary: 'VSB-AM Picture + Nyquist IF Slope + Intercarrier FM Sound',
    carrierBandLabel: '6 / 7 / 8 MHz VHF/UHF',
    stages: TV_STAGE_DESCRIPTORS,
    systemSupportingTopics: {},
  },
  {
    systemId: 'hf-ssb',
    topicId: 'sys-hf-ssb',
    title: 'HF Voice Radio (SSB)',
    shortName: 'HF SSB',
    modulationSummary: 'DSB-SC Balanced Mod + SSB (Filter/Hilbert) + Sky-Wave + BFO',
    carrierBandLabel: '3–30 MHz HF',
    stages: HF_SSB_STAGE_DESCRIPTORS,
    systemSupportingTopics: {},
  },
];

export interface TopicMatrixCell {
  systemId: RealLifeSystemId;
  systemTopicId: string;
  systemShortName: string;
  status: TopicCoverageStatus;
  stageNumbers: number[];
  stageTitles: string[];
  note: string;
}

export interface TopicIntegrationRow {
  topicId: string;
  topicTitle: string;
  groupId: string;
  groupLabel: string;
  topicSummary: string;
  overallClassification: TopicCoverageStatus;
  cells: Record<RealLifeSystemId, TopicMatrixCell>;
}

export interface TopicIntegrationMatrixResult {
  rows: TopicIntegrationRow[];
  summary: {
    totalExistingTopics: number;
    directlyUsedCount: number;
    supportingTheoryCount: number;
    notCentralCount: number;
    totalAccountedFor: number;
  };
}

export interface ReverseExplorerStageItem {
  systemId: RealLifeSystemId;
  systemTopicId: string;
  systemShortName: string;
  systemTitle: string;
  stageIndex: number;
  stageId: string;
  stageShortLabel: string;
  stageTitle: string;
  section: StageDescriptor['section'];
  purpose: string;
  topics: Array<{
    topicId: string;
    topicTitle: string;
    role: 'direct' | 'supporting';
    note?: string;
  }>;
}

const NOT_CENTRAL_REASONS: Record<string, string> = {
  'conventional-am': 'Full-carrier DSB-AM is replaced here by suppressed-carrier or constant-envelope modulation.',
  'dsb-sc': 'This system retains a full or vestigial carrier instead of suppressed-carrier DSB-SC.',
  ssb: 'Pure SSB removes low frequencies/DC or uses wider deviation than narrowband HF speech.',
  vsb: 'Vestigial shaping is specific to wideband asymmetric video transmission.',
  'pm-and-fm': 'This broadcast chain uses amplitude/sideband modulation rather than wideband angle modulation.',
  'fm-spectrum-bandwidth': 'Bessel angle sidebands do not govern linear amplitude/SSB signals.',
  'fm-generation': 'VCO/Armstrong frequency synthesis belongs to FM transmitters.',
  'fm-demodulation': 'Envelope or BFO product detection is used instead of FM limiters/discriminators.',
  'am-broadcast-receiver': 'Dedicated 455 kHz MW AM broadcast receiver stages apply specifically to AM radio.',
  'fm-broadcast-receiver-stereo': '19 kHz pilot and 38 kHz L−R stereo decoding apply specifically to FM stereo radio.',
  'noise-in-am-dsb-ssb': 'This system uses FM angle detection rather than amplitude/product demodulation.',
  'noise-in-fm': 'Parabolic f² noise and FM capture threshold apply to angle-modulated FM links.',
  'pre-emphasis-de-emphasis': 'Pre/de-emphasis is modeled in the FM broadcast chain to flatten f² FM noise.',
  'audio-video-system': 'Demonstrates audio-only broadcast stages; full raster video scanlines appear in Analog TV.',
  'rtl-sdr': 'Dedicated hardware/recorded SDR practical lab (24–1766 MHz VHF/UHF band).',
};

/**
 * Dynamically builds the cross-system Topic Inventory Matrix directly from TOPIC_GROUPS
 * and the four declarative StageDescriptor arrays (zero duplicated manual lists).
 */
export function buildTopicIntegrationMatrix(): TopicIntegrationMatrixResult {
  const rows: TopicIntegrationRow[] = [];
  let directlyUsedCount = 0;
  let supportingTheoryCount = 0;
  let notCentralCount = 0;

  for (const group of TOPIC_GROUPS) {
    if (group.id === 'real-life-systems') continue;

    for (const topic of group.topics) {
      const cells = {} as Record<RealLifeSystemId, TopicMatrixCell>;
      let hasAnyDirect = false;
      let hasAnySupporting = false;

      for (const sys of REAL_LIFE_SYSTEM_DEFINITIONS) {
        const matchedStages = sys.stages.filter((st) =>
          st.relatedTopics.some((rt) => rt.topicId === topic.id),
        );

        let status: TopicCoverageStatus = 'not-central';
        let note = NOT_CENTRAL_REASONS[topic.id] ?? 'Not central to this specific broadcast architecture.';
        const stageNumbers = matchedStages.map((s) => s.index);
        const stageTitles = matchedStages.map((s) => s.title);

        if (matchedStages.length > 0) {
          const isDirect = matchedStages.some((st) =>
            st.relatedTopics.some((rt) => rt.topicId === topic.id && rt.role === 'direct'),
          );
          status = isDirect ? 'direct' : 'supporting';
          const stageNotes = matchedStages
            .map((st) => st.relatedTopics.find((rt) => rt.topicId === topic.id)?.note)
            .filter(Boolean);
          note = stageNotes[0] ?? topic.summary;
        } else if (sys.systemSupportingTopics[topic.id]) {
          status = 'supporting';
          note = sys.systemSupportingTopics[topic.id];
        }

        if (status === 'direct') hasAnyDirect = true;
        else if (status === 'supporting') hasAnySupporting = true;

        cells[sys.systemId] = {
          systemId: sys.systemId,
          systemTopicId: sys.topicId,
          systemShortName: sys.shortName,
          status,
          stageNumbers,
          stageTitles,
          note,
        };
      }

      const overallClassification: TopicCoverageStatus = hasAnyDirect
        ? 'direct'
        : hasAnySupporting
          ? 'supporting'
          : 'not-central';

      if (overallClassification === 'direct') directlyUsedCount++;
      else if (overallClassification === 'supporting') supportingTheoryCount++;
      else notCentralCount++;

      rows.push({
        topicId: topic.id,
        topicTitle: topic.title,
        groupId: group.id,
        groupLabel: group.label,
        topicSummary: topic.summary,
        overallClassification,
        cells,
      });
    }
  }

  return {
    rows,
    summary: {
      totalExistingTopics: rows.length,
      directlyUsedCount,
      supportingTheoryCount,
      notCentralCount,
      totalAccountedFor: directlyUsedCount + supportingTheoryCount + notCentralCount,
    },
  };
}

/**
 * Builds the Reverse Topic Explorer directly from the 4 real-life system stage descriptors:
 * lists every stage across AM Radio, FM Radio, Analog TV, and HF Voice Radio alongside
 * the exact existing syllabus topics it relies on.
 */
export function buildReverseTopicExplorer(): ReverseExplorerStageItem[] {
  const items: ReverseExplorerStageItem[] = [];
  for (const sys of REAL_LIFE_SYSTEM_DEFINITIONS) {
    for (const st of sys.stages) {
      items.push({
        systemId: sys.systemId,
        systemTopicId: sys.topicId,
        systemShortName: sys.shortName,
        systemTitle: sys.title,
        stageIndex: st.index,
        stageId: st.id,
        stageShortLabel: st.shortLabel,
        stageTitle: st.title,
        section: st.section,
        purpose: st.purpose,
        topics: st.relatedTopics.map((rt) => ({
          topicId: rt.topicId,
          topicTitle: getTopicById(rt.topicId)?.title ?? rt.topicId,
          role: rt.role,
          note: rt.note,
        })),
      });
    }
  }
  return items;
}
