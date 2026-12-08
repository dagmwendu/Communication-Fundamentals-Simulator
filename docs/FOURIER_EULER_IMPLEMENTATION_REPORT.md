# Fourier Series, Fourier Transform & Bandwidth, and Euler's Identity Lab — Implementation Report

**Course:** ECEG-3174 — Analog and Digital Communication Systems Simulator (Addis Ababa University)

---

## 1. Features Preserved
- **Application Architecture & Navigation:** Preserved the entire sidebar syllabus (all 8 groups, 27 original topics, 5 Real-life Communication Systems, and RTL-SDR), `PageTemplate`, Light/Dark theme switcher, Help dialog, Reset controls, and KaTeX equation headers.
- **Unrelated Modules Untouched:** Amplitude Modulation (`Conventional AM`, `DSB-SC`, `SSB`, `VSB`), Angle Modulation, Receivers, Noise & Link, Whole System, Real-Life Communication Systems, RTL-SDR, and Home remain intact.
- **Plot Infrastructure:** Reused `TimePlot`, `SpectrumPlot`, `BarChartPlot`, and `TheoryCurvePlot` with built-in zoom/pan, marker crosshairs, hover readouts, and PNG export (`PlotFrame`), adding clean non-finite breaks in `TheoryCurvePlot` for null-masked phase gaps and symmetric signed bar baseline support in `BarChartPlot`.

## 2. New Signals Added
- **Fourier Series (`src/engine/fourierSeriesAdvanced.ts`):**
  - *9 Core Textbook Signals (default gallery with SVG sparklines):* DC signal, Sinusoidal signal, Cosine signal, Square wave, Triangle wave, Sawtooth wave, Periodic pulse train, Half-wave rectified sine, Full-wave rectified sine.
  - *9 Extended Signals (`MORE SIGNAL TYPES` collapsible drawer):* PWM waveform, Trapezoidal wave (adjustable rise/fall edge), Symmetrical pulse, Asymmetrical pulse, Clipped sinusoid (adjustable clip threshold), Bipolar rectangular, Unipolar rectangular, Ideal impulse train (explicitly marked as an infinite-power mathematical idealization), User-defined periodic harmonics (editable `aₙ`, `bₙ` table).
- **Fourier Transform & Bandwidth (`src/engine/fourierTransformAdvanced.ts`):**
  - *12 Core Textbook Signals (default gallery with SVG sparklines):* Unit impulse, Constant/DC, Cosine, Sine, Complex exponential, Rectangular pulse, Triangular pulse, Gaussian pulse, Decaying exponential (causal/anti-causal selector), Sinc signal, Damped sinusoid, Shifted rectangular pulse.
  - *10 Extended Signals (`MORE SIGNAL TYPES` collapsible drawer):* Unit step, Windowed ramp, Signum function, Double pulse, Multi-pulse burst, Windowed sinusoid, Linear chirp, Raised-cosine pulse (`β` roll-off), Gaussian-modulated sinusoid (Gabor), Sum of signals.
  - All infinite-energy / non-$L^1$ power and generalized waveforms are explicitly badged as **Distributional** with Dirac delta notation and notes.

## 3. Mathematical Corrections Made
1. **Harmonic Order Cap $N_{\max}$ vs Retained Nonzero Terms $K$:** Explicitly separated the maximum order slider $N_{\max}$ from the actual count of retained nonzero AC terms $K$ (e.g., for an odd-symmetric square wave, $K = 8$ nonzero harmonics requires $N_{\max} = 15$), preventing students from confusing index cap with active harmonic count.
2. **Complex ($c_n$) vs Trigonometric ($a_n, b_n$) Spectral Heights:** Fixed and separated two-sided complex coefficients ($|c_n|$ at $\pm n f_0$ with conjugate symmetry $c_{-n} = c_n^*$) from one-sided trigonometric harmonic amplitudes ($A_n = 2|c_n|$ for $n \ge 1$) so students can verify why two-sided lines are half the height of one-sided lines while conserving Parseval power.
3. **Dynamic Gibbs Ringing:** Replaced static overshoot assumptions with real-time measurement of peak overshoot and undershoot near the waveform discontinuity relative to step height $\Delta$, verifying asymptotic convergence toward $\approx 8.95\%$ as $N \to \infty$ and $\approx 0\%$ for continuous signals (triangle, trapezoidal, sine).
4. **Bandwidth Measurement Disambiguation:** Separated rectangular-pulse first positive zero ($f = 1/\tau_{\text{eff}} = 500\text{ Hz}$ for $\tau = 2\text{ ms}$) from the full two-sided main-lobe null-to-null width ($2/\tau_{\text{eff}} = 1000\text{ Hz}$), and displayed one-sided baseband $B$ alongside full two-sided $2B$ (or passband $\Delta f$ and $2\Delta f$ centered at $f_c$ when modulated) for 3 dB, null-to-null, 90% energy, and 99% energy definitions.
5. **Phase Null-Masking:** Masked $\angle X(f)$ with `NaN` wherever $|X(f)|$ approaches zero (`TheoryCurvePlot` lifts the pen across non-finite segments) so undefined phase across spectral nulls is never interpolated linearly.
6. **Uncalibrated Windowed FFT Normalization:** Removed erroneous coherent-gain division (`0.5` for Hann) on dt-weighted DFT transforms of finite-energy pulses so $\text{DFT} \cdot \Delta t$ accurately matches the analytical main-lobe integral $\int x(t)w(t)e^{-j2\pi f t}\,dt$, and clearly labeled all FFT traces as uncalibrated finite-window estimates rather than physical Watts.

## 4. Fourier-Series Improvements (`FourierSeriesPage.tsx`)
- Interactive core sparkline gallery + collapsible `MORE SIGNAL TYPES`, live controls for $f_0$, $T_0$, amplitude $A$, DC offset $V_{\text{dc}}$, phase offset $\phi_0$, symmetry preset (`canonical`, `even`, `odd`), duty cycle, pulse position, clipping level, rise edge, and custom harmonics.
- Progressive synthesis playback (`Play`/`Pause`, `Step ±1 nonzero term`, `Reset N=1`, `Slow/Med/Fast` speeds), toggles for 1st harmonic / partial-sum overlays and synthesis error $x(t) - x_N(t)$, and zoomed Gibbs transition plot.
- Synchronized Complex/Trig bar charts (`|cₙ|`/`2|cₙ|`, `∠cₙ`, Pair Power), Parseval balance verification comparing time-domain numerical integral $\frac{1}{T_0}\int_0^{T_0}|x(t)|^2\,dt$ against $\sum|c_n|^2$, collapsible coefficient inspector table, and CSV export.

## 5. Fourier-Transform Improvements (`FourierTransformBandwidthPage.tsx`)
- Dynamic per-signal controls (only showing relevant controls such as $\tau$, $t_0$, polarity, triangle symmetry, causal/anti-causal toggle, $\alpha$, $f_c$, chirp $f_0/f_1$, roll-off $\beta$, spacing $\Delta$, pulse count) plus global `Shift +2ms`, `Scale (2t)`, and `Modulate` switches.
- Spectrum view modes: Linear $|X(f)|$, Normalized, dB, $\mathrm{Re}\{X(f)\}$, $\mathrm{Im}\{X(f)\}$; Two-sided vs One-sided; Wrapped vs Unwrapped phase in Degrees or Radians; spectral annotations (`1st null`, `fc`, `Peak`), and CSV export.
- Three dedicated expandable laboratory panels:
  1. **Fourier Transform Properties (9 Interactive Demonstrations):** Time shift, Time scaling, Frequency shift, Modulation, Differentiation, Integration, Convolution, Multiplication, and Parseval finite-energy check—each comparing original vs transformed time and magnitude spectra side by side with parameter sliders.
  2. **FFT Sampling, Windowing & Leakage:** Configurable $F_s$, $N$, and Rectangular/Hann/Hamming/Blackman windows displaying bin spacing $\Delta f = F_s/N$, Nyquist $F_s/2$, observation duration $T_{\text{obs}}$, and analytical overlay.
  3. **Fourier Series vs Fourier Transform:** Interactive pulse-train period $T_0$ and pulse-width $\tau$ experiment illustrating discrete spectral lines spaced at $f_0 = 1/T_0$ filling in underneath $(1/T_0)|X_{\text{pulse}}(f)|$ as $T_0$ increases.

## 6. Euler's 2D Complex Plane Visualizer (`Euler2DCanvas.tsx`)
- Models $z(t) = A(t)e^{j\phi(t)}$ with synchronized real-axis ($\cos$) and imaginary-axis ($\sin$) drop projections, unit circle $|e^{j\phi}|=1$, angle $\theta$ arc, rotation indicator ($\circlearrowleft$ CCW for $+f$, $\circlearrowright$ CW for $-f$), and synchronized time-domain waveforms.
- **Modes A–F:** Constant Amplitude, Varying Amplitude (6 envelopes distinguishing unit phasor from scaled tip), Varying Angular Frequency (increasing, decreasing, linear chirp, FM), Varying Phase (initial, offset, PM, $180^\circ$ reversal, negative frequency), Combined $A(t)+\phi(t)$, and Multi-Phasor Sum ($z_1 + z_2 + z_3$).
- Play/Pause/Step ±/Reset/Time scrubber, visibility toggles, and live numeric readouts ($\mathrm{Re}\{z\}$, $\mathrm{Im}\{z\}$, $|z(t)|$, $\arg(z)$, $\omega_i$, $f_i$).

## 7. Euler's 3D Helix Visualizer (`Euler3DHelixCanvas.tsx`)
- Interactive Canvas 3D renderer representing $H(t) = (A(t)\cos\phi(t), A(t)\sin\phi(t), t)$ where the $Z$-axis explicitly serves as a geometric time coordinate rather than implying a complex number is physically 3D.
- Supports all 6 trajectory modes (constant helix, varying radius $A(t)$, varying frequency pitch, varying phase, linear chirp, combined AM+FM), pointer-drag camera orbit, zoom slider/buttons, camera preset views (Isometric, Front $XY$, Top $XZ$, Side $YZ$), reset camera/parameters, and independent toggleable synchronized `XY` (complex plane), `XZ` (real vs time), and `YZ` (imaginary vs time) wall projections.

## 8. Communication-System Connections (`EulerCommsLab.tsx` & Hilbert Deep Link)
- Integrated **7 interactive communication system examples (Modes A–G):** Unmodulated Carrier, Conventional AM (including $\mu > 1$ overmodulation zero-crossing and $180^\circ$ phase flip), DSB-SC (phase reversal at zero crossings and interactive demonstration of why envelope detection rectifies $|m(t)|$ while coherent detection recovers signed $m(t)$), FM (constant envelope $|z|=A_c$ with varying $\omega_i(t)$), PM (constant envelope with phase tracking $k_p m(t)$), I/Q Baseband & Hilbert Analytic Signal ($I(t)+jQ(t)$ and single-sideband shifting), and Frequency Translation ($x(t)\cos 2\pi f_c t$ via $\pm f_c$ counter-rotating phasors).
- Connected directly from **Hilbert Transform and Complex Envelope** via an `"Open in Euler's Identity & Complex Exponential Lab →"` button (`focusStage=99`), avoiding any duplicate module.

## 9. Tests Performed
- **Unit & Mathematical Tests (`npx --yes tsx --test src/engine/*.test.ts`):** All **78 tests across 9 suites passed** (`0` failures), including 14 dedicated tests in `src/engine/fourierEuler.test.ts` covering multiple amplitudes, DC offsets, duty cycles, $N_{\max}$ vs $K$, Parseval balances, dynamic Gibbs overshoot, transform pairs, null-masked phase breaks, 9 transform property checks, dt-weighted FFT comparison, FS-vs-FT line spacing, and Euler 2D/3D/Comms math invariants.
- **Type Check & Production Build:** Both `npm run build` (`compile_applet`) and `tsc --noEmit` (`lint_applet`) passed with zero warnings/errors.
- **Headless Browser Verification (`playwright-cli`):** Verified rendered DOM, SVG/Canvas plots, Light and Dark themes, desktop (`1440×900`) and mobile (`390×844`) responsive reflow (`scrollWidth === innerWidth`), dynamic `What to notice` text updates, and zero runtime console/page errors across `fourier-series`, `fourier-transform-bandwidth`, `focusStage=99` Euler 2D/3D/Comms tabs, and `hilbert-complex-envelope`.

## 10. Remaining Limitations
- Browser-based continuous Fourier Transforms and Parseval integrals are necessarily evaluated over finite symmetric time/frequency grids (e.g., $\pm 8\text{ ms}$, $\pm 3\text{ kHz}$), so high-frequency spectral tails beyond $\pm 3\text{ kHz}$ on slow-decay discontinuous signals (such as $\text{rect}(t/\tau)$) introduce a bounded tail-truncation residual in Rayleigh energy checks (noted transparently in the readout tolerance).
- Generalized / infinite-energy distributions (`δ(t)`, `1`, `cos`, `sin`, `e^{j2πf₀t}`, `u(t)`, `sgn(t)`) cannot be plotted as literal infinite-height Dirac delta spikes; they are rendered using finite-width kernel markers in the spectrum paired with explicit **Distributional** notes and exact symbolic expressions.
- The 3D Helix visualizer uses a custom lightweight 3D projection canvas renderer without introducing Three.js as an extra bundle dependency; camera rotation, zoom, and orthogonal projections remain smooth on software-rendered environments.
