import { SignalBufferPool, evaluateBlockGraph } from './dsp';
import type { EngineBlockConfig, WorkerCommand, WorkerFrameMessage } from './types';

let pool = new SignalBufferPool(1024);
let blocks: EngineBlockConfig[] = [];
let simTimeSec = 0;
let frameCounter = 0;
let playing = true;
let timerId: ReturnType<typeof setInterval> | null = null;
let lastTickMs = 0;

function emitFrame(): void {
  if (blocks.length === 0) return;
  const result = evaluateBlockGraph(blocks, simTimeSec, pool, frameCounter);
  const msg: WorkerFrameMessage = { type: 'frame', result };
  self.postMessage(msg);
}

function tick(): void {
  const now = performance.now();
  const dtSec = lastTickMs > 0 ? Math.min(0.05, (now - lastTickMs) / 1000) : 1 / 60;
  lastTickMs = now;

  if (playing) {
    // Visual sweep rate: 0.008 s of waveform time per real second so kHz/100Hz waves glide smoothly
    simTimeSec += dtSec * 0.008;
    frameCounter += 1;
    emitFrame();
  }
}

function ensureLoop(): void {
  if (timerId !== null) return;
  lastTickMs = performance.now();
  timerId = setInterval(tick, 16);
}

function stopLoop(): void {
  if (timerId !== null) {
    clearInterval(timerId);
    timerId = null;
  }
}

self.onmessage = (event: MessageEvent<WorkerCommand>) => {
  const cmd = event.data;
  if (cmd.type === 'configure') {
    if (cmd.sampleCount && cmd.sampleCount !== pool.fftSize) {
      pool = new SignalBufferPool(cmd.sampleCount);
    }
    if (cmd.blocks) {
      blocks = cmd.blocks;
    }
    if (typeof cmd.playing === 'boolean') {
      playing = cmd.playing;
    }
    emitFrame();
    if (playing) {
      ensureLoop();
    }
    return;
  }

  if (cmd.type === 'start') {
    playing = true;
    emitFrame();
    ensureLoop();
    return;
  }

  if (cmd.type === 'stop') {
    playing = false;
    stopLoop();
    return;
  }

  if (cmd.type === 'step') {
    if (typeof cmd.simTimeSec === 'number') {
      simTimeSec = cmd.simTimeSec;
    } else {
      simTimeSec += 0.0005;
    }
    frameCounter += 1;
    emitFrame();
  }
};
