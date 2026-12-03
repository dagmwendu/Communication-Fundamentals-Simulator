import { TimePlot } from './TimePlot';

export interface OriginalVsRecoveredPlotProps {
  title?: string;
  timeAxisSec: Float32Array;
  originalSamples: Float32Array;
  recoveredSamples: Float32Array;
  showLegend?: boolean;
  height?: number;
  testId?: string;
}

export function OriginalVsRecoveredPlot({
  title = 'Original vs recovered message',
  timeAxisSec,
  originalSamples,
  recoveredSamples,
  showLegend = true,
  height = 240,
  testId,
}: OriginalVsRecoveredPlotProps) {
  return (
    <div
      data-testid={testId}
      className="grid grid-cols-1 md:grid-cols-2 gap-4"
    >
      <TimePlot
        title={`${title} — Original m(t)`}
        timeAxisSec={timeAxisSec}
        traces={[{ label: 'Original m(t)', role: 'message', samples: originalSamples }]}
        showLegend={showLegend}
        height={height}
      />
      <TimePlot
        title={`${title} — Recovered m̂(t)`}
        timeAxisSec={timeAxisSec}
        traces={[
          { label: 'Recovered m̂(t)', role: 'recovered', samples: recoveredSamples },
          { label: 'Reference m(t)', role: 'theory', samples: originalSamples, dashed: true },
        ]}
        showLegend={showLegend}
        height={height}
      />
    </div>
  );
}
