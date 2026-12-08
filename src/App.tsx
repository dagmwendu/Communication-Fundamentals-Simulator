/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect } from 'react';
import { HelpDialog } from './components/HelpDialog';
import { HomePage } from './components/HomePage';
import { Sidebar } from './components/Sidebar';
import { TopicPlaceholderPage } from './components/TopicPlaceholderPage';
import { EngineDemoPage } from './components/EngineDemoPage';
import { CommunicationSystemPage } from './components/fundamentals/CommunicationSystemPage';
import { SignalsSpectraPage } from './components/fundamentals/SignalsSpectraPage';
import { FourierSeriesPage } from './components/fundamentals/FourierSeriesPage';
import { FourierTransformBandwidthPage } from './components/fundamentals/FourierTransformBandwidthPage';
import { SystemsFiltersPage } from './components/fundamentals/SystemsFiltersPage';
import { HilbertComplexEnvelopePage } from './components/fundamentals/HilbertComplexEnvelopePage';
import { RandomNoisePage } from './components/fundamentals/RandomNoisePage';
import { WhyModulatePage } from './components/am/WhyModulatePage';
import { ConventionalAmPage } from './components/am/ConventionalAmPage';
import { DsbScPage } from './components/am/DsbScPage';
import { SsbPage } from './components/am/SsbPage';
import { VsbPage } from './components/am/VsbPage';
import { PhaseFrequencyModulationPage } from './components/angle/PhaseFrequencyModulationPage';
import { FmSpectrumBandwidthPage } from './components/angle/FmSpectrumBandwidthPage';
import { FmGenerationPage } from './components/angle/FmGenerationPage';
import { FmDemodulationPage } from './components/angle/FmDemodulationPage';
import { SuperheterodyneReceiverPage } from './components/receivers/SuperheterodyneReceiverPage';
import { AmBroadcastReceiverPage } from './components/receivers/AmBroadcastReceiverPage';
import { FmBroadcastReceiverStereoPage } from './components/receivers/FmBroadcastReceiverStereoPage';
import { ChannelLinkBudgetPage } from './components/noise/ChannelLinkBudgetPage';
import { ThermalNoiseFigurePage } from './components/noise/ThermalNoiseFigurePage';
import { NoiseInAmDsbSsbPage } from './components/noise/NoiseInAmDsbSsbPage';
import { NoiseInFmPage } from './components/noise/NoiseInFmPage';
import { PreEmphasisDeEmphasisPage } from './components/noise/PreEmphasisDeEmphasisPage';
import { ComparingSchemesPage } from './components/noise/ComparingSchemesPage';
import { AudioVideoSystemPage } from './components/whole/AudioVideoSystemPage';
import { RtlSdrPage } from './components/real/RtlSdrPage';
import { AmBroadcastSystemPage } from './components/systems/AmBroadcastSystemPage';
import { FmStereoSystemPage } from './components/systems/FmStereoSystemPage';
import { AnalogTvSystemPage } from './components/systems/AnalogTvSystemPage';
import { HfSsbSystemPage } from './components/systems/HfSsbSystemPage';
import { WhereEveryTopicIsUsedPage } from './components/systems/WhereEveryTopicIsUsedPage';
import { useSimulatorStore } from './store/useSimulatorStore';

function renderTopicPage(topicId: string) {
  switch (topicId) {
    case 'communication-system':
      return <CommunicationSystemPage />;
    case 'signals-and-spectra':
      return <SignalsSpectraPage />;
    case 'fourier-series':
      return <FourierSeriesPage />;
    case 'fourier-transform-bandwidth':
      return <FourierTransformBandwidthPage />;
    case 'systems-and-filters':
      return <SystemsFiltersPage />;
    case 'hilbert-complex-envelope':
      return <HilbertComplexEnvelopePage />;
    case 'random-signals-noise':
      return <RandomNoisePage />;
    case 'why-modulate':
      return <WhyModulatePage />;
    case 'conventional-am':
      return <ConventionalAmPage />;
    case 'dsb-sc':
      return <DsbScPage />;
    case 'ssb':
      return <SsbPage />;
    case 'vsb':
      return <VsbPage />;
    case 'pm-and-fm':
      return <PhaseFrequencyModulationPage />;
    case 'fm-spectrum-bandwidth':
      return <FmSpectrumBandwidthPage />;
    case 'fm-generation':
      return <FmGenerationPage />;
    case 'fm-demodulation':
      return <FmDemodulationPage />;
    case 'superheterodyne-receiver':
      return <SuperheterodyneReceiverPage />;
    case 'am-broadcast-receiver':
      return <AmBroadcastReceiverPage />;
    case 'fm-broadcast-receiver-stereo':
      return <FmBroadcastReceiverStereoPage />;
    case 'channel-link-budget':
      return <ChannelLinkBudgetPage />;
    case 'thermal-noise-figure':
      return <ThermalNoiseFigurePage />;
    case 'noise-in-am-dsb-ssb':
      return <NoiseInAmDsbSsbPage />;
    case 'noise-in-fm':
      return <NoiseInFmPage />;
    case 'pre-emphasis-de-emphasis':
      return <PreEmphasisDeEmphasisPage />;
    case 'comparing-schemes':
      return <ComparingSchemesPage />;
    case 'audio-video-system':
      return <AudioVideoSystemPage />;
    case 'sys-am-broadcast':
      return <AmBroadcastSystemPage />;
    case 'sys-fm-broadcast-stereo':
      return <FmStereoSystemPage />;
    case 'sys-analog-tv':
      return <AnalogTvSystemPage />;
    case 'sys-hf-ssb':
      return <HfSsbSystemPage />;
    case 'sys-topic-map':
      return <WhereEveryTopicIsUsedPage />;
    case 'rtl-sdr':
      return <RtlSdrPage />;
    default:
      return <TopicPlaceholderPage topicId={topicId} />;
  }
}

export default function App() {
  const route = useSimulatorStore((s) => s.route);
  const navigateEngineDemo = useSimulatorStore((s) => s.navigateEngineDemo);
  const navigateTopic = useSimulatorStore((s) => s.navigateTopic);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1') {
      navigateEngineDemo();
    } else if (params.get('topic')) {
      const fs = params.get('focusStage');
      navigateTopic(params.get('topic')!, fs ? Number(fs) : undefined);
    }
  }, [navigateEngineDemo, navigateTopic]);

  return (
    <div className="min-h-screen flex bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <Sidebar />
      <main className="flex-1 min-w-0 pb-20 lg:pb-8">
        {route.kind === 'home' && <HomePage />}
        {route.kind === 'topic' && renderTopicPage(route.topicId)}
        {route.kind === 'engine-demo' && <EngineDemoPage />}
      </main>
      <HelpDialog />
    </div>
  );
}
