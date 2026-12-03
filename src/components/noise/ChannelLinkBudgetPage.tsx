import { useMemo, useState } from 'react';
import { CheckCircle2, Radio } from 'lucide-react';
import { evaluateLinkBudget } from '../../engine/noiseAndLink';
import { useSimulatorStore } from '../../store/useSimulatorStore';
import { PageTemplate, type ReadoutItem } from '../PageTemplate';
import { BarChartPlot, LevelDiagramPlot, TheoryCurvePlot } from '../plots';

const DEFAULTS = {
  txPowerDbm: 24,
  txGainDbi: 6,
  rxGainDbi: 3,
  distanceKm: 8,
  carrierFreqMhz: 100,
  txCableLengthM: 12,
  rxCableLengthM: 10,
  cableLossDbPerM: 0.12,
  miscLossDb: 3,
  bandwidthKhz: 200,
  rxNoiseFigureDb: 4.0,
};

export function ChannelLinkBudgetPage() {
  const applyLinkBudgetToChains = useSimulatorStore((s) => s.applyLinkBudgetToChains);
  const linkChannelSync = useSimulatorStore((s) => s.linkChannelSync);

  const [txPowerDbm, setTxPowerDbm] = useState(DEFAULTS.txPowerDbm);
  const [txGainDbi, setTxGainDbi] = useState(DEFAULTS.txGainDbi);
  const [rxGainDbi, setRxGainDbi] = useState(DEFAULTS.rxGainDbi);
  const [distanceKm, setDistanceKm] = useState(DEFAULTS.distanceKm);
  const [carrierFreqMhz, setCarrierFreqMhz] = useState(DEFAULTS.carrierFreqMhz);
  const [txCableLengthM, setTxCableLengthM] = useState(DEFAULTS.txCableLengthM);
  const [rxCableLengthM, setRxCableLengthM] = useState(DEFAULTS.rxCableLengthM);
  const [cableLossDbPerM, setCableLossDbPerM] = useState(DEFAULTS.cableLossDbPerM);
  const [miscLossDb, setMiscLossDb] = useState(DEFAULTS.miscLossDb);
  const [bandwidthKhz, setBandwidthKhz] = useState(DEFAULTS.bandwidthKhz);
  const [rxNoiseFigureDb, setRxNoiseFigureDb] = useState(DEFAULTS.rxNoiseFigureDb);
  const [appliedBanner, setAppliedBanner] = useState<string | null>(null);

  const data = useMemo(
    () =>
      evaluateLinkBudget({
        txPowerDbm,
        txGainDbi,
        rxGainDbi,
        distanceKm,
        carrierFreqMhz,
        txCableLengthM,
        rxCableLengthM,
        cableLossDbPerM,
        miscLossDb,
        bandwidthKhz,
        rxNoiseFigureDb,
      }),
    [
      txPowerDbm,
      txGainDbi,
      rxGainDbi,
      distanceKm,
      carrierFreqMhz,
      txCableLengthM,
      rxCableLengthM,
      cableLossDbPerM,
      miscLossDb,
      bandwidthKhz,
      rxNoiseFigureDb,
    ],
  );

  const deltaBars = useMemo(
    () => [
      { label: 'TX Pwr', value: Math.abs(txPowerDbm), theoryValue: txPowerDbm, role: 'carrier' as const },
      { label: 'TX Cbl', value: data.txCableLossDb, role: 'noise' as const },
      { label: 'Gtx', value: txGainDbi, role: 'recovered' as const },
      { label: 'FSPL', value: data.fsplDb, role: 'noise' as const },
      { label: 'Misc', value: miscLossDb, role: 'noise' as const },
      { label: 'Grx', value: rxGainDbi, role: 'recovered' as const },
      { label: 'RX Cbl', value: data.rxCableLossDb, role: 'noise' as const },
    ],
    [txPowerDbm, data.txCableLossDb, txGainDbi, data.fsplDb, miscLossDb, rxGainDbi, data.rxCableLossDb],
  );

  const allLevels = data.waterfallStages.flatMap((s) => [s.signalDbm, s.noiseFloorDbm]);
  const yMinLevel = Math.floor((Math.min(...allLevels) - 10) / 10) * 10;
  const yMaxLevel = Math.ceil((Math.max(...allLevels) + 12) / 10) * 10;

  const yMinDist = Math.floor(Math.min(...data.sweepRxPowerDbm, data.rxNoiseFloorDbm) / 10) * 10 - 10;
  const yMaxDist = Math.ceil(Math.max(...data.sweepRxPowerDbm, data.rxNoiseFloorDbm) / 10) * 10 + 10;

  const handleApply = () => {
    const label = `${distanceKm.toFixed(1)} km @ ${carrierFreqMhz} MHz (SNR ${data.linkSnrDb.toFixed(1)} dB)`;
    applyLinkBudgetToChains({
      attenuationDb: data.mappedChainAttenDb,
      noiseRmsV: data.mappedChainNoiseRmsV,
      linkSnrDb: data.linkSnrDb,
      summaryLabel: label,
    });
    setAppliedBanner(
      `Applied ${data.mappedChainAttenDb.toFixed(1)} dB attenuation & ${data.mappedChainNoiseRmsV.toFixed(3)} V noise (preserving ${data.linkSnrDb.toFixed(1)} dB link SNR) to all demonstration chains.`,
    );
  };

  const resetPage = () => {
    setTxPowerDbm(DEFAULTS.txPowerDbm);
    setTxGainDbi(DEFAULTS.txGainDbi);
    setRxGainDbi(DEFAULTS.rxGainDbi);
    setDistanceKm(DEFAULTS.distanceKm);
    setCarrierFreqMhz(DEFAULTS.carrierFreqMhz);
    setTxCableLengthM(DEFAULTS.txCableLengthM);
    setRxCableLengthM(DEFAULTS.rxCableLengthM);
    setCableLossDbPerM(DEFAULTS.cableLossDbPerM);
    setMiscLossDb(DEFAULTS.miscLossDb);
    setBandwidthKhz(DEFAULTS.bandwidthKhz);
    setRxNoiseFigureDb(DEFAULTS.rxNoiseFigureDb);
    setAppliedBanner(null);
  };

  const readouts: ReadoutItem[] = [
    {
      id: 'fspl',
      label: 'Free-Space Path Loss',
      measured: data.fsplDb.toFixed(2),
      formula: (20 * Math.log10((4 * Math.PI * distanceKm * 1000) / data.wavelengthM)).toFixed(2),
      unit: 'dB',
      definition: `+${data.doubleDistanceStepDb.toFixed(2)} dB when doubled to ${(distanceKm * 2).toFixed(1)} km`,
      matchesFormula: true,
    },
    {
      id: 'prx',
      label: 'Received Signal Power Prx',
      measured: data.rxPowerDbm.toFixed(2),
      formula: (txPowerDbm + txGainDbi + rxGainDbi - data.totalLossesDb).toFixed(2),
      unit: 'dBm',
      definition: `EIRP ${data.eirpDbm.toFixed(1)} dBm − path & RX cable losses`,
      matchesFormula: true,
    },
    {
      id: 'noise-floor',
      label: 'Receiver Noise Floor N',
      measured: data.rxNoiseFloorDbm.toFixed(2),
      formula: (data.thermalNoiseDbm + rxNoiseFigureDb).toFixed(2),
      unit: 'dBm',
      definition: `kTB (${bandwidthKhz} kHz) + NF (${rxNoiseFigureDb.toFixed(1)} dB)`,
      matchesFormula: true,
    },
    {
      id: 'link-snr',
      label: 'Pre-Detection Link SNR',
      measured: data.linkSnrDb.toFixed(2),
      formula: (data.rxPowerDbm - data.rxNoiseFloorDbm).toFixed(2),
      unit: 'dB',
      definition: `Max 0-dB range ≈ ${data.maxRangeKm.toFixed(1)} km`,
      matchesFormula: true,
    },
  ];

  const observations = [
    `Doubling distance from ${distanceKm.toFixed(1)} km to ${(distanceKm * 2).toFixed(1)} km increases free-space loss by exact ${data.doubleDistanceStepDb.toFixed(2)} dB (${data.fsplDb.toFixed(1)} → ${data.fsplDoubleDistanceDb.toFixed(1)} dB).`,
    `Coaxial feedlines (${txCableLengthM} m TX + ${rxCableLengthM} m RX at ${cableLossDbPerM.toFixed(2)} dB/m) subtract ${(data.txCableLossDb + data.rxCableLossDb).toFixed(2)} dB before reaching free space or the receiver port.`,
    data.linkSnrDb >= 10
      ? `Received power (${data.rxPowerDbm.toFixed(1)} dBm) clears the ${data.rxNoiseFloorDbm.toFixed(1)} dBm noise floor with ${data.linkSnrDb.toFixed(1)} dB link SNR (max range ${data.maxRangeKm.toFixed(1)} km).`
      : `Low link margin (${data.linkSnrDb.toFixed(1)} dB SNR): boost Ptx, antenna gain, or shorten distance/cable length to lift Prx above ${data.rxNoiseFloorDbm.toFixed(1)} dBm.`,
  ];

  return (
    <PageTemplate
      groupLabel="Noise and link"
      title="Channel and link budget"
      note="Radio signals attenuate steadily across free space—losing 6 dB every time distance doubles—while feedline cables add loss and receivers add thermal noise. Summing transmit power, antenna gains, and every loss traces the waterfall from transmitter output down to the receiver noise floor."
      formulas={[
        { label: 'Free-Space Loss', tex: 'L_{\\text{FS}} = 20\\log_{10}\\!\\left(\\frac{4\\pi d f}{c}\\right)\\;(+6.02\\text{ dB per }2d)' },
        { label: 'Received Power', tex: 'P_{\\text{rx}} = P_{\\text{tx}} + G_{\\text{tx}} + G_{\\text{rx}} - L_{\\text{FS}} - L_{\\text{cables}} - L_{\\text{misc}}' },
      ]}
      visualsAndControls={
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Controls Column */}
          <div className="lg:col-span-4 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 space-y-3.5 lg:sticky lg:top-4">
            <div className="flex items-center justify-between border-b border-[var(--border-hairline)] pb-2">
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">Link Path Parameters</h2>
              <span className="text-xs font-mono text-[var(--text-muted)]">λ = {data.wavelengthM.toFixed(2)} m</span>
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setDistanceKm(5);
                  setCarrierFreqMhz(100);
                  setTxPowerDbm(24);
                }}
                className="px-2 py-1 text-xs font-medium rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] hover:border-[var(--accent-primary)] transition-colors"
              >
                5 km FM
              </button>
              <button
                type="button"
                onClick={() => setDistanceKm((d) => Math.min(80, Number((d * 2).toFixed(1))))}
                className="px-2 py-1 text-xs font-medium rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] hover:border-[var(--accent-primary)] transition-colors"
              >
                ×2 Distance
              </button>
              <button
                type="button"
                onClick={() => setDistanceKm((d) => Math.max(0.2, Number((d / 2).toFixed(1))))}
                className="px-2 py-1 text-xs font-medium rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] hover:border-[var(--accent-primary)] transition-colors"
              >
                ÷2 Distance
              </button>
            </div>

            <label className="block space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-[var(--text-secondary)]">Link distance d</span>
                <span className="font-mono tabular-nums font-medium">{distanceKm.toFixed(1)} km</span>
              </div>
              <input
                type="range"
                min={0.2}
                max={80}
                step={0.2}
                value={distanceKm}
                onChange={(e) => setDistanceKm(Number(e.target.value))}
                className="w-full accent-[var(--accent-primary)]"
              />
            </label>

            <label className="block space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-[var(--text-secondary)]">Cable loss per meter</span>
                <span className="font-mono tabular-nums font-medium">{cableLossDbPerM.toFixed(2)} dB/m</span>
              </div>
              <input
                type="range"
                min={0.02}
                max={0.4}
                step={0.01}
                value={cableLossDbPerM}
                onChange={(e) => setCableLossDbPerM(Number(e.target.value))}
                className="w-full accent-[var(--accent-primary)]"
              />
            </label>

            <div className="grid grid-cols-2 gap-2.5">
              <label className="block space-y-1">
                <div className="flex justify-between text-[11px]">
                  <span className="text-[var(--text-secondary)]">TX cable</span>
                  <span className="font-mono tabular-nums">{txCableLengthM} m</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={60}
                  step={1}
                  value={txCableLengthM}
                  onChange={(e) => setTxCableLengthM(Number(e.target.value))}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>
              <label className="block space-y-1">
                <div className="flex justify-between text-[11px]">
                  <span className="text-[var(--text-secondary)]">RX cable</span>
                  <span className="font-mono tabular-nums">{rxCableLengthM} m</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={60}
                  step={1}
                  value={rxCableLengthM}
                  onChange={(e) => setRxCableLengthM(Number(e.target.value))}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>
            </div>

            <label className="block space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-[var(--text-secondary)]">Transmit power Ptx</span>
                <span className="font-mono tabular-nums font-medium">{txPowerDbm.toFixed(1)} dBm</span>
              </div>
              <input
                type="range"
                min={0}
                max={43}
                step={0.5}
                value={txPowerDbm}
                onChange={(e) => setTxPowerDbm(Number(e.target.value))}
                className="w-full accent-[var(--accent-primary)]"
              />
            </label>

            <div className="grid grid-cols-2 gap-2.5">
              <label className="block space-y-1">
                <div className="flex justify-between text-[11px]">
                  <span className="text-[var(--text-secondary)]">TX gain Gtx</span>
                  <span className="font-mono tabular-nums">+{txGainDbi.toFixed(1)} dBi</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={20}
                  step={0.5}
                  value={txGainDbi}
                  onChange={(e) => setTxGainDbi(Number(e.target.value))}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>
              <label className="block space-y-1">
                <div className="flex justify-between text-[11px]">
                  <span className="text-[var(--text-secondary)]">RX gain Grx</span>
                  <span className="font-mono tabular-nums">+{rxGainDbi.toFixed(1)} dBi</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={20}
                  step={0.5}
                  value={rxGainDbi}
                  onChange={(e) => setRxGainDbi(Number(e.target.value))}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>
            </div>

            <label className="block space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-[var(--text-secondary)]">Carrier frequency fc</span>
                <span className="font-mono tabular-nums font-medium">{carrierFreqMhz} MHz</span>
              </div>
              <input
                type="range"
                min={30}
                max={2400}
                step={10}
                value={carrierFreqMhz}
                onChange={(e) => setCarrierFreqMhz(Number(e.target.value))}
                className="w-full accent-[var(--accent-primary)]"
              />
            </label>

            <div className="grid grid-cols-2 gap-2.5">
              <label className="block space-y-1">
                <div className="flex justify-between text-[11px]">
                  <span className="text-[var(--text-secondary)]">Fade/Misc loss</span>
                  <span className="font-mono tabular-nums">{miscLossDb.toFixed(1)} dB</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={18}
                  step={0.5}
                  value={miscLossDb}
                  onChange={(e) => setMiscLossDb(Number(e.target.value))}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>
              <label className="block space-y-1">
                <div className="flex justify-between text-[11px]">
                  <span className="text-[var(--text-secondary)]">Rx NF</span>
                  <span className="font-mono tabular-nums">{rxNoiseFigureDb.toFixed(1)} dB</span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={12}
                  step={0.5}
                  value={rxNoiseFigureDb}
                  onChange={(e) => setRxNoiseFigureDb(Number(e.target.value))}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>
            </div>

            <label className="block space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-[var(--text-secondary)]">Receiver bandwidth B</span>
                <span className="font-mono tabular-nums font-medium">{bandwidthKhz} kHz</span>
              </div>
              <input
                type="range"
                min={10}
                max={500}
                step={10}
                value={bandwidthKhz}
                onChange={(e) => setBandwidthKhz(Number(e.target.value))}
                className="w-full accent-[var(--accent-primary)]"
              />
            </label>

            <div className="pt-2 border-t border-[var(--border-hairline)] space-y-2">
              <button
                type="button"
                onClick={handleApply}
                className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold rounded-md bg-[var(--accent-primary)] text-white hover:opacity-95 transition-opacity"
              >
                <Radio className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Apply to demonstration chains</span>
              </button>
              <div className="text-[11px] font-mono text-[var(--text-muted)] text-center">
                Maps to {data.mappedChainAttenDb.toFixed(1)} dB atten &amp; {data.mappedChainNoiseRmsV.toFixed(3)} V noise
              </div>
              {(appliedBanner || linkChannelSync) && (
                <div className="rounded-md bg-emerald-500/10 border border-emerald-500/30 p-2.5 text-[11px] text-emerald-700 dark:text-emerald-300 flex items-start gap-2">
                  <CheckCircle2 className="h-3.5 w-3.5 mt-0.5 shrink-0" aria-hidden="true" />
                  <span>{appliedBanner ?? `Synced: ${linkChannelSync?.summaryLabel}`}</span>
                </div>
              )}
            </div>
          </div>

          {/* Visuals Column (Levels, Waterfall & Distance Curve) */}
          <div className="lg:col-span-8 space-y-4">
            <LevelDiagramPlot
              title="Link-Budget Level Waterfall (Signal Power vs Noise Floor)"
              stages={data.waterfallStages}
              yRangeDbm={[yMinLevel, yMaxLevel]}
              height={300}
              testId="link-budget-waterfall"
            />

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <TheoryCurvePlot
                title="Received Power Prx vs Distance"
                xLabel="Distance d (km)"
                yLabel="Power Level (dBm)"
                xUnit="km"
                yUnit="dBm"
                xRange={[0, 100]}
                yRange={[yMinDist, yMaxDist]}
                series={[
                  {
                    label: 'Received Prx(d)',
                    role: 'modulated',
                    x: data.sweepDistKm,
                    y: data.sweepRxPowerDbm,
                  },
                  {
                    label: 'Rx Noise Floor N',
                    role: 'noise',
                    x: data.sweepDistKm,
                    y: data.sweepNoiseFloorDbm,
                    dashed: true,
                  },
                ]}
                kneeAnnotation={{
                  x: Math.min(95, Math.max(2, distanceKm)),
                  y: data.rxPowerDbm,
                  label: `d=${distanceKm.toFixed(1)}km (${data.linkSnrDb.toFixed(1)} dB SNR)`,
                }}
                height={265}
                testId="link-distance-curve"
              />

              <BarChartPlot
                title="Link Gain & Loss Breakdown (dB)"
                xLabel="Link Element"
                yLabel="Magnitude (dB)"
                yUnit="dB"
                bars={deltaBars}
                height={265}
                testId="link-loss-breakdown"
              />
            </div>
          </div>
        </div>
      }
      observations={observations}
      readouts={readouts}
      onResetPage={resetPage}
    />
  );
}
