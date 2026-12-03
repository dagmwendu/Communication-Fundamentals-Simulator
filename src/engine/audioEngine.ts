import { createSeededRng } from './dsp';
import type { EngineBlockConfig } from './types';

export type AudioListenTarget = 'original' | 'processed';

/**
 * Web Audio playback engine that streams the active source or processed stage
 * smoothly in real time with gain limiting.
 */
export class SignalAudioEngine {
  private ctx: AudioContext | null = null;
  private gainNode: GainNode | null = null;
  private scriptNode: ScriptProcessorNode | null = null;
  private blocks: EngineBlockConfig[] = [];
  private target: AudioListenTarget = 'original';
  private playing = false;
  private volume = 0.25;
  private sampleIndex = 0;
  private rng = createSeededRng(777);

  configure(blocks: EngineBlockConfig[], target: AudioListenTarget, volume = this.volume): void {
    this.blocks = blocks;
    this.target = target;
    this.volume = Math.max(0, Math.min(0.8, volume));
    if (this.gainNode && this.ctx) {
      this.gainNode.gain.setTargetAtTime(this.playing ? this.volume : 0, this.ctx.currentTime, 0.02);
    }
  }

  async play(): Promise<boolean> {
    if (typeof window === 'undefined') return false;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return false;

    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.gainNode = this.ctx.createGain();
      this.gainNode.gain.value = 0;
      this.scriptNode = this.ctx.createScriptProcessor(1024, 0, 1);
      this.scriptNode.onaudioprocess = (ev) => this.fillAudioBuffer(ev.outputBuffer);
      this.scriptNode.connect(this.gainNode);
      this.gainNode.connect(this.ctx.destination);
    }

    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }

    this.playing = true;
    this.gainNode?.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.02);
    return true;
  }

  pause(): void {
    this.playing = false;
    if (this.gainNode && this.ctx) {
      this.gainNode.gain.setTargetAtTime(0, this.ctx.currentTime, 0.02);
    }
  }

  isPlaying(): boolean {
    return this.playing;
  }

  private fillAudioBuffer(buffer: AudioBuffer): void {
    const out = buffer.getChannelData(0);
    const fs = buffer.sampleRate;
    if (!this.playing || this.blocks.length === 0) {
      out.fill(0);
      return;
    }

    const srcBlock = this.blocks.find((b) => b.type === 'source');
    if (!srcBlock || srcBlock.type !== 'source') {
      out.fill(0);
      return;
    }

    const p = srcBlock.params;
    const f = Math.min(4000, Math.max(40, p.frequencyHz));
    const amp = Math.min(1.5, Math.max(0, p.amplitudeV));

    let linearScale = 1;
    let noiseRms = 0;
    if (this.target === 'processed') {
      for (const b of this.blocks) {
        if (b.type === 'gain') {
          linearScale *= b.gainLinear;
        } else if (b.type === 'channel') {
          linearScale *= Math.pow(10, -b.attenuationDb / 20);
          noiseRms += b.noiseRmsV;
        }
      }
    }

    for (let i = 0; i < out.length; i++) {
      const t = this.sampleIndex / fs;
      this.sampleIndex += 1;

      let s = 0;
      if (p.waveform === 'sinusoid') {
        s = amp * Math.sin(2 * Math.PI * f * t);
      } else if (p.waveform === 'triangle') {
        const sym = p.symmetry || 0.5;
        const ph = ((t * f) % 1 + 1) % 1;
        s = amp * (ph < sym ? -1 + (2 * ph) / sym : 1 - (2 * (ph - sym)) / (1 - sym));
      } else if (p.waveform === 'pulse') {
        const duty = p.dutyCycle || 0.5;
        const ph = ((t * f) % 1 + 1) % 1;
        s = ph < duty ? amp : -amp;
      } else {
        const tones = p.tones.length > 0 ? p.tones : [{ frequencyHz: f, amplitudeV: amp, phaseDeg: 0 }];
        for (const tone of tones) {
          const tf = Math.min(4000, Math.max(40, tone.frequencyHz));
          s += tone.amplitudeV * Math.sin(2 * Math.PI * tf * t + (tone.phaseDeg * Math.PI) / 180);
        }
      }

      let sample = s * linearScale;
      if (noiseRms > 0) {
        const u1 = Math.max(1e-9, this.rng());
        const u2 = this.rng();
        const gauss = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
        sample += noiseRms * gauss;
      }

      // Soft limiter to prevent harsh clipping
      out[i] = Math.tanh(sample * 0.45);
    }
  }

  dispose(): void {
    this.pause();
    if (this.scriptNode) {
      this.scriptNode.disconnect();
      this.scriptNode = null;
    }
    if (this.gainNode) {
      this.gainNode.disconnect();
      this.gainNode = null;
    }
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
