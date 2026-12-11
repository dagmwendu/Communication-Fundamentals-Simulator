import { AlertTriangle, CheckCircle2, XCircle } from 'lucide-react';
import type { LinkStatusKind } from '../../../engine/channelLinkBudget';

export interface SensitivityMarginMeterProps {
  rxPowerDbm: number;
  rxPowerStaticDbm: number;
  rxPowerMinFadeDbm: number;
  rxSensitivityDbm: number;
  requiredMarginDb: number;
  requiredPowerDbm: number;
  linkMarginDb: number;
  excessMarginDb: number;
  linkStatus: LinkStatusKind;
  combinedNoisePlusIntDbm: number;
}

export function SensitivityMarginMeter({
  rxPowerDbm,
  rxPowerStaticDbm,
  rxPowerMinFadeDbm,
  rxSensitivityDbm,
  requiredMarginDb,
  requiredPowerDbm,
  linkMarginDb,
  excessMarginDb,
  linkStatus,
  combinedNoisePlusIntDbm,
}: SensitivityMarginMeterProps) {
  const minScale = Math.min(rxSensitivityDbm - 20, rxPowerMinFadeDbm - 10, combinedNoisePlusIntDbm - 10, -140);
  const maxScale = Math.max(requiredPowerDbm + 25, rxPowerStaticDbm + 15, -20);
  const toPct = (v: number) => Math.min(100, Math.max(0, ((v - minScale) / (maxScale - minScale)) * 100));

  const sensPct = toPct(rxSensitivityDbm);
  const reqPct = toPct(requiredPowerDbm);
  const prPct = toPct(rxPowerDbm);
  const prStaticPct = toPct(rxPowerStaticDbm);
  const prMinPct = toPct(rxPowerMinFadeDbm);

  const statusMeta =
    linkStatus === 'reliable'
      ? {
          title: 'RELIABLE LINK — Sufficient Link Margin',
          desc: `Pr (${rxPowerDbm.toFixed(2)} dBm) exceeds Psens + M (${requiredPowerDbm.toFixed(
            2,
          )} dBm) by +${excessMarginDb.toFixed(2)} dB.`,
          classes:
            'bg-emerald-500/10 border-emerald-500/40 text-emerald-800 dark:text-emerald-300',
          Icon: CheckCircle2,
        }
      : linkStatus === 'marginal'
      ? {
          title: 'MARGINAL LINK — Below Required Link Margin',
          desc: `Pr (${rxPowerDbm.toFixed(2)} dBm) is above sensitivity (${rxSensitivityDbm.toFixed(
            1,
          )} dBm) by ${linkMarginDb.toFixed(2)} dB, but falls short of the ${requiredMarginDb.toFixed(
            1,
          )} dB required margin by ${Math.abs(excessMarginDb).toFixed(2)} dB. Fading or weather shifts can trigger outages.`,
          classes: 'bg-amber-500/10 border-amber-500/40 text-amber-800 dark:text-amber-300',
          Icon: AlertTriangle,
        }
      : {
          title: 'LINK OUTAGE — Received Power Below Receiver Sensitivity',
          desc: `Pr (${rxPowerDbm.toFixed(2)} dBm) is ${Math.abs(linkMarginDb).toFixed(
            2,
          )} dB below Psens (${rxSensitivityDbm.toFixed(
            1,
          )} dBm). The receiver cannot reliably demodulate the signal.`,
          classes: 'bg-rose-500/10 border-rose-500/40 text-rose-800 dark:text-rose-300',
          Icon: XCircle,
        };

  const StatusIcon = statusMeta.Icon;

  return (
    <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 space-y-4">
      <div className={`rounded-md border p-3 flex items-start gap-2.5 ${statusMeta.classes}`}>
        <StatusIcon className="h-4 w-4 mt-0.5 shrink-0" aria-hidden="true" />
        <div className="space-y-0.5 text-xs">
          <div className="font-semibold">{statusMeta.title}</div>
          <p className="opacity-95 leading-relaxed">{statusMeta.desc}</p>
        </div>
      </div>

      {/* Linear dBm Gauge */}
      <div className="space-y-2">
        <div className="flex justify-between text-[11px] font-mono text-[var(--text-muted)]">
          <span>{minScale.toFixed(0)} dBm</span>
          <span>Receiver Power Operating Scale</span>
          <span>{maxScale.toFixed(0)} dBm</span>
        </div>

        <div className="relative h-10 rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] overflow-hidden">
          {/* Outage region (< Psens) */}
          <div
            className="absolute inset-y-0 left-0 bg-rose-500/20"
            style={{ width: `${sensPct}%` }}
          />
          {/* Marginal region (Psens to Psens + M) */}
          <div
            className="absolute inset-y-0 bg-amber-500/20"
            style={{ left: `${sensPct}%`, width: `${Math.max(0, reqPct - sensPct)}%` }}
          />
          {/* Reliable region (>= Psens + M) */}
          <div
            className="absolute inset-y-0 right-0 bg-emerald-500/20"
            style={{ left: `${reqPct}%` }}
          />

          {/* Threshold lines */}
          <div
            className="absolute inset-y-0 w-0.5 bg-amber-600 dark:bg-amber-400"
            style={{ left: `${sensPct}%` }}
            title={`Psens = ${rxSensitivityDbm.toFixed(1)} dBm`}
          />
          <div
            className="absolute inset-y-0 w-0.5 bg-emerald-600 dark:bg-emerald-400"
            style={{ left: `${reqPct}%` }}
            title={`Psens + M = ${requiredPowerDbm.toFixed(1)} dBm`}
          />

          {/* Static Pr & Worst-case fade range bar */}
          <div
            className="absolute top-3.5 h-3 rounded-full bg-sky-500/35 border border-sky-500/60"
            style={{
              left: `${Math.min(prMinPct, prStaticPct)}%`,
              width: `${Math.max(1.5, Math.abs(prStaticPct - prMinPct))}%`,
            }}
            title={`Multipath range from worst fade ${rxPowerMinFadeDbm.toFixed(1)} dBm to static ${rxPowerStaticDbm.toFixed(1)} dBm`}
          />

          {/* Current Pr marker */}
          <div
            className="absolute top-1 bottom-1 w-1.5 -ml-[3px] rounded bg-[var(--accent-primary)] shadow"
            style={{ left: `${prPct}%` }}
            title={`Current Pr = ${rxPowerDbm.toFixed(2)} dBm`}
          />
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-mono tabular-nums pt-1">
          <div className="rounded bg-[var(--bg-surface-muted)] p-2 border border-[var(--border-hairline)]">
            <div className="text-[10px] font-sans text-[var(--text-muted)]">Sensitivity (Psens)</div>
            <div className="font-semibold text-[var(--text-primary)]">{rxSensitivityDbm.toFixed(1)} dBm</div>
          </div>
          <div className="rounded bg-[var(--bg-surface-muted)] p-2 border border-[var(--border-hairline)]">
            <div className="text-[10px] font-sans text-[var(--text-muted)]">Required (Psens + M)</div>
            <div className="font-semibold text-[var(--text-primary)]">{requiredPowerDbm.toFixed(1)} dBm</div>
          </div>
          <div className="rounded bg-[var(--bg-surface-muted)] p-2 border border-[var(--border-hairline)]">
            <div className="text-[10px] font-sans text-[var(--text-muted)]">Link Margin (Pr − Psens)</div>
            <div
              className={`font-semibold ${
                linkMarginDb >= requiredMarginDb
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : linkMarginDb >= 0
                  ? 'text-amber-700 dark:text-amber-400'
                  : 'text-rose-700 dark:text-rose-400'
              }`}
            >
              {linkMarginDb >= 0 ? '+' : ''}
              {linkMarginDb.toFixed(2)} dB
            </div>
          </div>
          <div className="rounded bg-[var(--bg-surface-muted)] p-2 border border-[var(--border-hairline)]">
            <div className="text-[10px] font-sans text-[var(--text-muted)]">Worst-Fade Pr</div>
            <div className="font-semibold text-[var(--text-primary)]">{rxPowerMinFadeDbm.toFixed(2)} dBm</div>
          </div>
        </div>
      </div>
    </div>
  );
}
