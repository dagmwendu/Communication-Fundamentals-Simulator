import { SignalBufferPool, evaluateBlockGraph } from './dsp';
import type {
  EngineBlockConfig,
  GraphEvaluationResult,
  WorkerCommand,
  WorkerFrameMessage,
} from './types';

export type FrameListener = (result: GraphEvaluationResult) => void;

export class SignalEngineClient {
  private worker: Worker | null = null;
  private fallbackPool = new SignalBufferPool(1024);
  private listeners = new Set<FrameListener>();
  private latestResult: GraphEvaluationResult | null = null;
  private currentBlocks: EngineBlockConfig[] = [];
  private isPlaying = true;
  private fallbackTimer: ReturnType<typeof setInterval> | null = null;
  private simTime = 0;
  private frameCount = 0;

  constructor() {
    if (typeof Worker !== 'undefined') {
      try {
        this.worker = new Worker(new URL('./signalWorker.ts', import.meta.url), {
          type: 'module',
        });
        this.worker.onmessage = (event: MessageEvent<WorkerFrameMessage>) => {
          if (event.data?.type === 'frame') {
            this.latestResult = event.data.result;
            this.listeners.forEach((cb) => cb(event.data.result));
          }
        };
      } catch {
        this.worker = null;
      }
    }
  }

  subscribe(listener: FrameListener): () => void {
    this.listeners.add(listener);
    if (this.latestResult) {
      listener(this.latestResult);
    }
    return () => {
      this.listeners.delete(listener);
    };
  }

  configure(blocks: EngineBlockConfig[], playing = this.isPlaying): void {
    this.currentBlocks = blocks;
    this.isPlaying = playing;
    if (this.worker) {
      const cmd: WorkerCommand = {
        type: 'configure',
        blocks,
        playing,
      };
      this.worker.postMessage(cmd);
    } else {
      this.evaluateSync();
      if (playing && !this.fallbackTimer) {
        this.fallbackTimer = setInterval(() => {
          if (this.isPlaying) {
            this.simTime += 0.00013;
            this.frameCount += 1;
            this.evaluateSync();
          }
        }, 16);
      }
    }
  }

  setPlaying(playing: boolean): void {
    this.isPlaying = playing;
    if (this.worker) {
      this.worker.postMessage({ type: playing ? 'start' : 'stop' } satisfies WorkerCommand);
    } else if (!playing && this.fallbackTimer) {
      clearInterval(this.fallbackTimer);
      this.fallbackTimer = null;
    } else if (playing) {
      this.configure(this.currentBlocks, true);
    }
  }

  step(): void {
    if (this.worker) {
      this.worker.postMessage({ type: 'step' } satisfies WorkerCommand);
    } else {
      this.simTime += 0.0005;
      this.frameCount += 1;
      this.evaluateSync();
    }
  }

  getLatest(): GraphEvaluationResult | null {
    return this.latestResult;
  }

  private evaluateSync(): void {
    if (this.currentBlocks.length === 0) return;
    const res = evaluateBlockGraph(
      this.currentBlocks,
      this.simTime,
      this.fallbackPool,
      this.frameCount,
    );
    this.latestResult = res;
    this.listeners.forEach((cb) => cb(res));
  }

  dispose(): void {
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    if (this.fallbackTimer) {
      clearInterval(this.fallbackTimer);
      this.fallbackTimer = null;
    }
    this.listeners.clear();
  }
}
