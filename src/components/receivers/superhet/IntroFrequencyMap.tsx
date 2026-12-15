import { useState } from 'react';
import { MathFormula } from '../../MathBlock';
import type { SuperhetLabResult } from '../../../engine/superhetLab';

interface IntroFrequencyMapProps {
  simData: SuperhetLabResult;
  injectionSide: 'high-side' | 'low-side';
}

type FormulaKey = 'if' | 'high' | 'low' | 'img';

export function IntroFrequencyMap({ simData, injectionSide }: IntroFrequencyMapProps) {
  const [openFormula, setOpenFormula] = useState<FormulaKey | null>(null);

  const fS = simData.wantedCarrierHz;
  const fIF = simData.ifFreqHz;
  const fLO = simData.loFreqHz;
  const fImg = simData.imageFreqRawHz;

  const formulaDetails: Record<
    FormulaKey,
    { label: string; tex: string; explain: string; example: string }
  > = {
    if: {
      label: 'Intermediate Freq',
      tex: 'f_{\\text{IF}} = |f_{\\text{RF}} - f_{\\text{LO}}|',
      explain: 'Mixing shifts the selected RF signal to one fixed IF so a single sharp filter rejects neighbors.',
      example: `|${fS} − ${fLO}| = ${Math.abs(fS - fLO)} Hz (target ${fIF} Hz)`,
    },
    high: {
      label: 'High-Side LO',
      tex: 'f_{\\text{LO}} = f_S + f_{\\text{IF}}',
      explain: 'Local oscillator sits above the desired station; image lies at fS + 2fIF.',
      example: `${fS} + ${fIF} = ${fS + fIF} Hz`,
    },
    low: {
      label: 'Low-Side LO',
      tex: 'f_{\\text{LO}} = f_S - f_{\\text{IF}}',
      explain: 'Local oscillator sits below the desired station; image lies at fS − 2fIF (must stay > 0 Hz).',
      example: `${fS} − ${fIF} = ${fS - fIF} Hz`,
    },
    img: {
      label: 'Image Separation',
      tex: '|f_{\\text{Image}} - f_S| = 2f_{\\text{IF}}',
      explain: 'A second station 2fIF away mixes to the same fIF; larger fIF pushes it farther out for the RF filter.',
      example: `|${fImg} − ${fS}| = ${Math.abs(fImg - fS)} Hz (= 2 × ${fIF} Hz)`,
    },
  };

  // Frequency diagram axis (0 .. maxF)
  const maxF = Math.max(22000, fS + 2 * fIF + 2500, fLO + 2000);
  const toX = (f: number) => 28 + Math.max(0, Math.min(1, f / maxF)) * 384;

  const xIF = toX(fIF);
  const xS = toX(fS);
  const xLO = toX(fLO);
  const xImg = fImg >= 0 ? toX(fImg) : 28;

  return (
    <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 space-y-3">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
        <div className="lg:col-span-7 space-y-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-medium uppercase tracking-wide text-[var(--accent-primary)]">
              Receivers
            </span>
            <span className="text-[11px] font-mono text-[var(--text-muted)]">
              · {simData.displayScaleLabel}
            </span>
          </div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--text-primary)]">
            Superheterodyne receiver
          </h1>
          <p className="text-xs sm:text-sm text-[var(--text-secondary)] leading-relaxed">
            <strong>
              A superheterodyne receiver converts the selected RF station to a fixed intermediate frequency (IF), allowing one fixed, selective IF filter to separate the wanted station.
            </strong>
          </p>

          {/* Clickable essential formulas */}
          <div className="flex flex-wrap gap-2 pt-0.5">
            {(['if', 'high', 'low', 'img'] as FormulaKey[]).map((key) => {
              const active = openFormula === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setOpenFormula(active ? null : key)}
                  aria-expanded={active}
                  className={`px-2.5 py-1.5 rounded-md border text-left text-xs transition-colors cursor-pointer ${
                    active
                      ? 'bg-[var(--bg-surface-muted)] border-[var(--accent-primary)] ring-1 ring-[var(--accent-primary)]'
                      : 'bg-[var(--bg-surface-muted)]/60 border-[var(--border-hairline)] hover:border-[var(--accent-primary)]/60'
                  }`}
                >
                  <div className="text-[9.5px] uppercase tracking-wide text-[var(--text-muted)]">
                    {formulaDetails[key].label}
                  </div>
                  <div className="text-[11px]">
                    <MathFormula tex={formulaDetails[key].tex} />
                  </div>
                </button>
              );
            })}
          </div>

          {openFormula && (
            <div className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--accent-primary)]/40 px-3 py-2 text-xs space-y-0.5">
              <div className="text-[var(--text-primary)]">{formulaDetails[openFormula].explain}</div>
              <div className="font-mono text-[11px] text-[var(--accent-primary)]">
                Live: {formulaDetails[openFormula].example}
              </div>
            </div>
          )}
        </div>

        {/* Visual frequency diagram showing Desired, LO, Image, and Fixed IF */}
        <div className="lg:col-span-5 rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3">
          <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)] mb-1">
            <span>Frequency Plan ({injectionSide === 'high-side' ? 'High-Side' : 'Low-Side'})</span>
            <span className="font-mono">0 → {(maxF / 1000).toFixed(0)} kHz</span>
          </div>
          <svg viewBox="0 0 440 112" className="w-full h-auto" role="img" aria-label="Superheterodyne frequency diagram">
            {/* Baseline axis */}
            <line x1="24" y1="84" x2="418" y2="84" stroke="currentColor" strokeOpacity="0.35" strokeWidth="1.5" />

            {/* 2*fIF separation bracket between fS and fImg */}
            {fImg >= 0 && (
              <>
                <line
                  x1={Math.min(xS, xImg)}
                  y1="16"
                  x2={Math.max(xS, xImg)}
                  y2="16"
                  stroke="#e11d48"
                  strokeWidth="1.2"
                  strokeDasharray="3 2"
                />
                <text
                  x={(xS + xImg) / 2}
                  y="12"
                  textAnchor="middle"
                  className="fill-rose-600 dark:fill-rose-400"
                  fontSize="9"
                  fontFamily="IBM Plex Mono, monospace"
                  fontWeight="600"
                >
                  2fIF = {(2 * fIF / 1000).toFixed(1)}k
                </text>
              </>
            )}

            {/* Fixed IF marker */}
            <rect x={xIF - 10} y="48" width="20" height="36" fill="#0d9488" fillOpacity="0.22" stroke="#0d9488" strokeWidth="1.5" rx="2" />
            <text x={xIF} y="42" textAnchor="middle" fontSize="9.5" fontWeight="700" className="fill-teal-700 dark:fill-teal-300">
              IF
            </text>
            <text x={xIF} y="98" textAnchor="middle" fontSize="8.5" fontFamily="IBM Plex Mono, monospace" className="fill-teal-700 dark:fill-teal-300">
              {(fIF / 1000).toFixed(1)}k
            </text>

            {/* Desired station marker */}
            <line x1={xS} y1="30" x2={xS} y2="84" stroke="#0284c7" strokeWidth="3.5" strokeLinecap="round" />
            <text x={xS} y="25" textAnchor="middle" fontSize="9.5" fontWeight="700" className="fill-sky-700 dark:fill-sky-300">
              fS
            </text>
            <text x={xS} y="98" textAnchor="middle" fontSize="8.5" fontFamily="IBM Plex Mono, monospace" className="fill-sky-700 dark:fill-sky-300">
              {(fS / 1000).toFixed(1)}k
            </text>

            {/* Local oscillator marker */}
            <line x1={xLO} y1="40" x2={xLO} y2="84" stroke="#9333ea" strokeWidth="2.8" strokeDasharray="4 2" />
            <text x={xLO} y="36" textAnchor="middle" fontSize="9.5" fontWeight="700" className="fill-purple-700 dark:fill-purple-300">
              LO
            </text>
            <text x={xLO} y="98" textAnchor="middle" fontSize="8.5" fontFamily="IBM Plex Mono, monospace" className="fill-purple-700 dark:fill-purple-300">
              {(fLO / 1000).toFixed(1)}k
            </text>

            {/* Image station marker */}
            {fImg >= 0 ? (
              <>
                <line x1={xImg} y1="34" x2={xImg} y2="84" stroke="#e11d48" strokeWidth="2.6" />
                <text x={xImg} y="29" textAnchor="middle" fontSize="9.5" fontWeight="700" className="fill-rose-700 dark:fill-rose-300">
                  IMG
                </text>
                <text x={xImg} y="98" textAnchor="middle" fontSize="8.5" fontFamily="IBM Plex Mono, monospace" className="fill-rose-700 dark:fill-rose-300">
                  {(fImg / 1000).toFixed(1)}k
                </text>
              </>
            ) : (
              <text x="120" y="72" fontSize="9" className="fill-rose-600 dark:fill-rose-400">
                Low-side image &lt; 0 Hz ({fImg} Hz)
              </text>
            )}
          </svg>
        </div>
      </div>
    </div>
  );
}
