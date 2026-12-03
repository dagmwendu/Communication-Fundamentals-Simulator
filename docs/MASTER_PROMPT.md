# Master Prompt — Communication System Simulator

## PROJECT DETAILS
- **SIMULATOR NAME:** Communication System Simulator
- **UNIVERSITY:** Addis Ababa University, College of Technology and Built Environment
- **COURSE:** Communication Systems (ECEG-3174)
- **ASSIGNMENT:** Assignment 1
- **INSTRUCTOR:** Dr. Bethelehem Seifu
- **SUBMITTED BY:**
  1. Abdi Fufa — UGR/0161/16
  2. Bader Jemal — UGR/5120/16
  3. Birke Tamene — UGR/1143/16
  4. Dagmawi Wondu — UGR/2089/16
  5. Fiyameta Berihun — UGR/9558/16
- **SUBMISSION DATE:** Dec - 20 - 2026
- **LOGO:** `/assets/aistudio/image_74fc28ac.png` (stored at `/public/assets/aistudio/image_74fc28ac.png`). Use it on the home page and at the top of the sidebar.

## ROLE
You are a principal communications engineer, a senior front-end designer and a university lecturer. Build the simulator named in the PROJECT DETAILS: an interactive learning and visualization simulator for an undergraduate Communication Systems course, covering the fundamentals of signals and systems and analog communication systems (AM, DSB-SC, SSB, VSB, FM and PM, superheterodyne receivers, noise performance). Digital communication is out of scope.

## WHAT IT IS, AND WHAT IT IS NOT
- It is a visual learning tool: very short notes, key formulas where needed, and polished, animated, tunable plots and curves that show the effect of every parameter.
- It is NOT a laboratory manual. No experiments, procedures, worksheets, quizzes, scores, grading modes, test dashboards or instructor modes.
- Its strongest feature: for every modulation and demodulation technique, show the WHOLE CHAIN stage by stage (message, modulator, channel, each receiver stage, recovered output). Plot the output of every stage in time and in frequency, and let the student change parameters, noise and impairments and watch the effect travel through the chain.

## SCOPE (fundamentals to analog communication only)
- **Include:** the communication system model; signals and spectra; Fourier series and transform; bandwidth; systems and filters; Hilbert transform and complex envelope; random signals and noise basics; why modulate; AM; DSB-SC; SSB; VSB; superheterodyne receivers; phase and frequency modulation, spectrum and bandwidth, generation and demodulation; channel and link budget; thermal noise and noise figure; noise in AM, DSB-SC, SSB and FM; pre-emphasis and de-emphasis; complete AM and FM receivers with FM stereo.
- **Exclude:** any page or control about implementation techniques (windowing, FFT internals, Welch estimation, FIR or IIR design, resampling, calibration). Use such techniques silently inside the code; never make them topics. Digital techniques (sampling, I/Q samples, digital demodulation) may appear ONLY on the Real Signals page, where they are needed to show how a software-defined radio processes a real signal.

## INPUTS
Sinusoid, triangle and pulse signals (frequency, amplitude, and shape parameters); an audio file; a video clip of at most 30 s (reject longer clips with a clear message); and on the Real Signals page an RTL-SDR (live) or bundled recorded captures. Inputs feed whole-system visualizations; they are not experiments.

## NAVIGATION AND LAYOUT
- Topics are listed in a LEFT SIDEBAR, grouped by area. Clicking a topic opens its own page. The sidebar collapses to a drawer on small screens.
- NO top toolbar, NO top tabs, NO top banner. Everything for a page is inside the page.
- Each page, in this order:
  1. A short note card, at most about 60 words plus the key formulas in KaTeX;
  2. Interactive visuals with sliders beside them;
  3. For modulation and demodulation topics, the stage-by-stage chain;
  4. Two or three updating one-line observations ("what to notice");
  5. Key readouts (bandwidth, power, SNR, modulation index, as relevant) showing the measured value next to the formula value;
  6. A small Reset-this-page button.
- The first card of every chain page is the signal source (sinusoid, triangle, pulse, audio file, video where relevant). It is a card in the page, not a toolbar.
- Sidebar bottom: Help (a short five-point guide) and Reset all.
- First page: a Home page with the simulator name, the university logo, course, assignment, instructor, submitted-by, submission date, and a Start button that opens the first topic.

## NAMING RULE
Never use build-order words in the app, file names, documents, comments or commit messages: no "phase", "step", "week" or numbering of build stages. Name everything by its topic.

## VISUAL STANDARD (graphs are a main deliverable)
- Animation and interactivity everywhere it explains something: rotating phasors and I/Q trajectories; spectra that slide as the carrier changes; envelopes that follow the message; partial Fourier sums that build up; Bessel line spectra that grow with modulation index; filters whose response sweeps; signals flowing through the chain.
- Chart types to use as needed: oscilloscope-style time plots with envelope overlay, spectrum plots with markers and bandwidth brackets, waterfall and spectrogram, 3D time-frequency view, trapezoid and Lissajous patterns, Bode plots, polar patterns, bar charts, heat maps, Sankey power-flow, level diagrams along a chain, curves with theory drawn as a dashed overlay, original-versus-recovered side by side.
- Every plot has a title, labeled axes with units and a legend where needed. All plots update live while a slider moves. Key values are annotated on the plot (null positions, bandwidth brackets, sideband levels, threshold knee).
- One consistent color code (message, carrier, modulated, noise, recovered, theory), colorblind-safe, dark and light themes, smooth 60 fps, PNG export of any plot.
- Prefer a chart over a table wherever a chart can show the idea.

## CORRECTNESS RULES
- Every number on screen comes from the actual simulation. No fake or hardcoded results. Presets are saved parameter states only.
- Use Hz (never radian frequency). State dB versus linear, V versus W, dBm versus dBFS. Define every SNR (signal, noise, bandwidth) next to its value.
- Theory curves are dashed overlays, and key readouts show a small "matches formula" tick when measured and formula values agree within a stated tolerance. If they disagree, show it honestly.
- On the Real Signals page, label each signal Simulated, Recorded or Live. Never present generated data as live or measured.
- Receive-only radio. For cellular bands, show spectrum only; never demodulate, decode or intercept user content.

## ARCHITECTURE
React + TypeScript (strict), Vite, Tailwind, Zustand, KaTeX. A block-graph signal engine in which every stage exposes its output signal for plotting, running in Web Workers with an audio path. Preallocated buffers, seeded noise, 60 fps, responsive layout. Deployable to a public HTTPS link.

## ASSIGNMENT REQUIREMENTS THAT MUST ALWAYS WORK
Inputs: sinusoid, triangle, pulse, audio file, video clip up to 30 s. A transmitter, a channel (at least attenuation and noise) and a receiver. Fourier and Hilbert transforms. Displays: time domain, frequency domain, phasor, spectrum waterfall, demodulated signal beside the original, audio playback, video reconstruction. Controls for signal type, frequency, amplitude, modulation parameters and noise level or SNR; all plots update when a parameter changes; play and pause for the original and the recovered signal; readouts of bandwidth, power and SNR; a Reset button; a short help panel usable without explanation.

## WORKING PROTOCOL
- I will send one build prompt at a time. Do only that one.
- Start with a short plan, then implement completely. No placeholders, unfinished functions or dead buttons.
- End with: what was built, known limitations, and an update to `/docs/STATE.md` (file map, what works, open problems, what comes next). Remind me to save to GitHub.
- Do not change earlier pages unless the prompt says so or a bug requires it; if you do, say what changed.
- Keep the app deployable at all times.
