import { useEffect, useMemo, useRef } from 'react';
import { getPlotPalette } from '../../constants/palette';
import { DEFAULT_PLOT_MARGIN, PlotFrame } from './PlotFrame';
import { drawCartesianFrame, drawMarkersAndCrosshair } from './plotCanvasUtils';

export interface WaterfallPlotProps {
  title: string;
  freqHz: Float32Array;
  spectrumDbFS: Float32Array;
  maxFreqHz?: number;
  historyRows?: number;
  dbRange?: [number, number];
  showLegend?: boolean;
  height?: number;
  testId?: string;
}

/**
 * Viridis-inspired perceptual color ramp (256 RGBA entries) for spectrogram intensity.
 */
function buildColorLut(): Uint8Array {
  const lut = new Uint8Array(256 * 4);
  const stops = [
    [12, 16, 40],
    [32, 74, 135],
    [22, 148, 138],
    [138, 201, 68],
    [250, 231, 33],
  ];
  for (let i = 0; i < 256; i++) {
    const t = (i / 255) * (stops.length - 1);
    const idx = Math.min(stops.length - 2, Math.floor(t));
    const frac = t - idx;
    const c0 = stops[idx];
    const c1 = stops[idx + 1];
    lut[i * 4] = Math.round(c0[0] + (c1[0] - c0[0]) * frac);
    lut[i * 4 + 1] = Math.round(c0[1] + (c1[1] - c0[1]) * frac);
    lut[i * 4 + 2] = Math.round(c0[2] + (c1[2] - c0[2]) * frac);
    lut[i * 4 + 3] = 255;
  }
  return lut;
}

export function WaterfallPlot({
  title,
  freqHz,
  spectrumDbFS,
  maxFreqHz,
  historyRows = 96,
  dbRange = [-90, 5],
  showLegend = true,
  height = 270,
  testId,
}: WaterfallPlotProps) {
  const webglCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const lut = useMemo(() => buildColorLut(), []);
  const bins = Math.max(32, spectrumDbFS.length);
  const defaultMaxHz = useMemo(() => {
    if (maxFreqHz) return maxFreqHz;
    if (freqHz.length === 0) return 2000;
    return Math.min(freqHz[freqHz.length - 1], 2000);
  }, [freqHz, maxFreqHz]);

  const maxBinIdx = useMemo(() => {
    if (freqHz.length === 0) return bins;
    for (let i = 0; i < freqHz.length; i++) {
      if (freqHz[i] >= defaultMaxHz) return Math.max(16, i);
    }
    return freqHz.length;
  }, [freqHz, defaultMaxHz, bins]);

  // Ring buffer texture data (historyRows x maxBinIdx RGBA)
  const ringDataRef = useRef<{
    pixels: Uint8Array;
    cols: number;
    rows: number;
    head: number;
  }>({
    pixels: new Uint8Array(maxBinIdx * historyRows * 4),
    cols: maxBinIdx,
    rows: historyRows,
    head: 0,
  });

  if (ringDataRef.current.cols !== maxBinIdx || ringDataRef.current.rows !== historyRows) {
    ringDataRef.current = {
      pixels: new Uint8Array(maxBinIdx * historyRows * 4),
      cols: maxBinIdx,
      rows: historyRows,
      head: 0,
    };
  }

  // Push latest spectrum row into ring buffer
  useEffect(() => {
    const ring = ringDataRef.current;
    const rowOffset = ring.head * ring.cols * 4;
    const [dbMin, dbMax] = dbRange;
    const span = Math.max(1, dbMax - dbMin);
    for (let c = 0; c < ring.cols; c++) {
      const db = spectrumDbFS[c] ?? dbMin;
      const norm = Math.max(0, Math.min(1, (db - dbMin) / span));
      const lutIdx = Math.round(norm * 255) * 4;
      const p = rowOffset + c * 4;
      ring.pixels[p] = lut[lutIdx];
      ring.pixels[p + 1] = lut[lutIdx + 1];
      ring.pixels[p + 2] = lut[lutIdx + 2];
      ring.pixels[p + 3] = 255;
    }
    ring.head = (ring.head + 1) % ring.rows;
  }, [spectrumDbFS, dbRange, lut]);

  // WebGL2 renderer setup & frame update
  const glStateRef = useRef<{
    gl: WebGL2RenderingContext;
    program: WebGLProgram;
    tex: WebGLTexture;
    uHead: WebGLUniformLocation | null;
    uBounds: WebGLUniformLocation | null;
  } | null>(null);

  useEffect(() => {
    const canvas = webglCanvasRef.current;
    if (!canvas) return;
    const gl = canvas.getContext('webgl2', { preserveDrawingBuffer: true });
    if (!gl) return;

    const vs = `#version 300 es
      in vec2 aPos;
      out vec2 vUv;
      void main() {
        vUv = aPos * 0.5 + 0.5;
        gl_Position = vec4(aPos, 0.0, 1.0);
      }`;
    const fs = `#version 300 es
      precision mediump float;
      in vec2 vUv;
      uniform sampler2D uTex;
      uniform float uHead;
      uniform vec4 uBounds; // x0, y0, x1, y1 in normalized [0,1]
      out vec4 outColor;
      void main() {
        if (vUv.x < uBounds.x || vUv.x > uBounds.z || vUv.y < uBounds.y || vUv.y > uBounds.w) {
          outColor = vec4(0.0, 0.0, 0.0, 0.0);
          return;
        }
        float u = (vUv.x - uBounds.x) / max(0.001, uBounds.z - uBounds.x);
        float v = (vUv.y - uBounds.y) / max(0.001, uBounds.w - uBounds.y);
        float scrolledV = fract(uHead - (1.0 - v));
        outColor = texture(uTex, vec2(u, scrolledV));
      }`;

    const compile = (type: number, src: string) => {
      const sh = gl.createShader(type)!;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      return sh;
    };

    const prog = gl.createProgram()!;
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, vs));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(prog);

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
      gl.STATIC_DRAW,
    );
    const loc = gl.getAttribLocation(prog, 'aPos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);

    glStateRef.current = {
      gl,
      program: prog,
      tex,
      uHead: gl.getUniformLocation(prog, 'uHead'),
      uBounds: gl.getUniformLocation(prog, 'uBounds'),
    };

    return () => {
      gl.deleteTexture(tex);
      gl.deleteProgram(prog);
      glStateRef.current = null;
    };
  }, []);

  return (
    <PlotFrame
      title={title}
      xLabel="Frequency (Hz)"
      yLabel="Time History (s)"
      xUnit="Hz"
      yUnit="s"
      height={height}
      showLegend={showLegend}
      webglCanvasRef={webglCanvasRef}
      testId={testId}
      defaultViewport={{
        xMin: 0,
        xMax: defaultMaxHz,
        yMin: -historyRows * 0.016,
        yMax: 0,
      }}
      renderCanvas={({ ctx2d, width, height: h, margin, viewport, markers, hover, theme, showLegend: leg }) => {
        const palette = getPlotPalette(theme);
        // Clear 2D overlay transparently except frame around plot area
        ctx2d.clearRect(0, 0, width, h);
        const { plotW, plotH, toPx, toPy } = drawCartesianFrame(
          ctx2d,
          width,
          h,
          margin,
          viewport,
          palette,
          'Frequency (Hz)',
          'Time History (s)',
          title,
        );

        // Draw WebGL spectrogram inside the inner plot rectangle
        const glState = glStateRef.current;
        const glCanvas = webglCanvasRef.current;
        const ring = ringDataRef.current;
        if (glState && glCanvas) {
          const dpr = Math.min(window.devicePixelRatio || 1, 2);
          const gw = Math.floor(width * dpr);
          const gh = Math.floor(h * dpr);
          if (glCanvas.width !== gw || glCanvas.height !== gh) {
            glCanvas.width = gw;
            glCanvas.height = gh;
          }
          const { gl, program, tex, uHead, uBounds } = glState;
          gl.viewport(0, 0, gw, gh);
          gl.clearColor(0, 0, 0, 0);
          gl.clear(gl.COLOR_BUFFER_BIT);
          gl.useProgram(program);
          gl.bindTexture(gl.TEXTURE_2D, tex);
          gl.texImage2D(
            gl.TEXTURE_2D,
            0,
            gl.RGBA,
            ring.cols,
            ring.rows,
            0,
            gl.RGBA,
            gl.UNSIGNED_BYTE,
            ring.pixels,
          );

          const x0 = DEFAULT_PLOT_MARGIN.left / width;
          const x1 = (DEFAULT_PLOT_MARGIN.left + plotW) / width;
          const y1 = 1 - DEFAULT_PLOT_MARGIN.top / h;
          const y0 = 1 - (DEFAULT_PLOT_MARGIN.top + plotH) / h;

          gl.uniform1f(uHead, ring.head / ring.rows);
          gl.uniform4f(uBounds, x0, y0, x1, y1);
          gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

          // Make inner area of 2D overlay transparent so WebGL layer shows through
          ctx2d.clearRect(margin.left + 1, margin.top + 1, plotW - 2, plotH - 2);
        }

        if (leg) {
          // Compact dBFS colorbar legend in top-right corner
          const barW = 90;
          const barH = 10;
          const bx = margin.left + plotW - barW - 10;
          const by = margin.top + 10;
          ctx2d.fillStyle = 'rgba(15, 23, 42, 0.78)';
          ctx2d.fillRect(bx - 4, by - 4, barW + 8, barH + 22);
          for (let i = 0; i < barW; i++) {
            const lutIdx = Math.round((i / (barW - 1)) * 255) * 4;
            ctx2d.fillStyle = `rgb(${lut[lutIdx]}, ${lut[lutIdx + 1]}, ${lut[lutIdx + 2]})`;
            ctx2d.fillRect(bx + i, by, 1, barH);
          }
          ctx2d.strokeStyle = palette.axis;
          ctx2d.strokeRect(bx + 0.5, by + 0.5, barW, barH);
          ctx2d.fillStyle = '#F8FAFC';
          ctx2d.font = '500 9px "IBM Plex Mono", monospace';
          ctx2d.textAlign = 'left';
          ctx2d.textBaseline = 'top';
          ctx2d.fillText(`${dbRange[0]} dBFS`, bx, by + 13);
          ctx2d.textAlign = 'right';
          ctx2d.fillText(`${dbRange[1]} dBFS`, bx + barW, by + 13);
        }

        drawMarkersAndCrosshair(
          ctx2d,
          margin,
          plotW,
          plotH,
          toPx,
          toPy,
          markers,
          hover,
          'Hz',
          's',
          palette,
        );
      }}
    />
  );
}
