/**
 * Native Local Python RTL-SDR Service Client (`rtl_sdr_local/`).
 *
 * Strictly communicates with loopback HTTP/WebSocket on 127.0.0.1 (no WebUSB, no remote cloud relay).
 * Uses `X-SDR-Token` header on POST routes and `?token=` on WebSocket `/ws/iq`.
 */

export interface LocalServiceHealth {
  ok: boolean;
  service: string;
  version: string;
  bindHost: string;
  port: number;
  streaming: boolean;
  selectedDeviceIndex: number | null;
  requiresToken: boolean;
  driverInstalled: boolean;
  driverError?: string | null;
}

export interface LocalSdrDevice {
  index: number;
  name: string;
  serial?: string;
  tuner?: string;
  manufacturer?: string;
  product?: string;
}

export interface LocalDeviceCapabilities {
  deviceIndex: number;
  name: string;
  tuner: string;
  validGainsDb: number[];
  supportedSampleRatesHz: number[];
  minFreqHz: number;
  maxFreqHz: number;
  directSamplingSupported: boolean;
  notes?: string[];
}

export interface ConfigureResponse {
  ok: boolean;
  applied: {
    centerFreqHz: number;
    sampleRateHz: number;
    gainDb: number | null;
    autoGain: boolean;
    ppm: number;
    configId: number;
  };
  adjustments: string[];
}

export interface StreamTelemetry {
  connected: boolean;
  streaming: boolean;
  framesReceived: number;
  samplesReceived: number;
  bytesReceived: number;
  sequenceGaps: number;
  droppedTotal: number;
  overflowCount: number;
  clippingCount: number;
  throughputMsps: number;
  throughputMBps: number;
  lastSeq: number | null;
  lastError: string | null;
}

export const INITIAL_TELEMETRY: StreamTelemetry = {
  connected: false,
  streaming: false,
  framesReceived: 0,
  samplesReceived: 0,
  bytesReceived: 0,
  sequenceGaps: 0,
  droppedTotal: 0,
  overflowCount: 0,
  clippingCount: 0,
  throughputMsps: 0,
  throughputMBps: 0,
  lastSeq: null,
  lastError: null,
};

function sanitizeBaseUrl(url: string): string {
  const trimmed = url.trim().replace(/\/+$/, '');
  return trimmed || 'http://127.0.0.1:8765';
}

function toWsUrl(baseUrl: string, token: string): string {
  const clean = sanitizeBaseUrl(baseUrl);
  const wsBase = clean.startsWith('https://')
    ? 'wss://' + clean.slice('https://'.length)
    : clean.startsWith('http://')
    ? 'ws://' + clean.slice('http://'.length)
    : clean;
  const qs = token.trim() ? `?token=${encodeURIComponent(token.trim())}` : '';
  return `${wsBase}/ws/iq${qs}`;
}

export function isLoopbackUrl(url: string): boolean {
  try {
    const parsed = new URL(sanitizeBaseUrl(url));
    return parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost' || parsed.hostname === '[::1]';
  } catch {
    return false;
  }
}

export function describeLocalConnectionError(err: unknown, baseUrl: string): string {
  const raw = err instanceof Error ? err.message : String(err);
  const isHttpsPage = typeof window !== 'undefined' && window.location.protocol === 'https:';
  if (isHttpsPage && baseUrl.trim().startsWith('http://')) {
    return `Cannot reach ${baseUrl} from this HTTPS page (browser mixed-content / Private Network Access block, or local service not running). Run the local app on http://localhost:3000 with rtl_sdr_local started on your PC. Details: ${raw}`;
  }
  return `Local RTL-SDR service unreachable at ${baseUrl}. Start rtl_sdr_local/start_windows.bat (or python sdr_service.py) on 127.0.0.1. Details: ${raw}`;
}

export class RtlSdrLabClient {
  private baseUrl: string;
  private token: string;
  private ws: WebSocket | null = null;
  private telemetry: StreamTelemetry = { ...INITIAL_TELEMETRY };
  private windowStartMs = 0;
  private windowSamples = 0;
  private windowBytes = 0;

  constructor(baseUrl = 'http://127.0.0.1:8765', token = '') {
    this.baseUrl = sanitizeBaseUrl(baseUrl);
    this.token = token.trim();
  }

  public setConfig(baseUrl: string, token: string): void {
    this.baseUrl = sanitizeBaseUrl(baseUrl);
    this.token = token.trim();
  }

  private headers(): Record<string, string> {
    const h: Record<string, string> = { 'Content-Type': 'application/json' };
    if (this.token) h['X-SDR-Token'] = this.token;
    return h;
  }

  private async requestJson<T>(path: string, method: 'GET' | 'POST' = 'GET', body?: unknown): Promise<T> {
    if (!isLoopbackUrl(this.baseUrl)) {
      throw new Error('Security restriction: local RTL-SDR service URL must point to 127.0.0.1 or localhost.');
    }
    const resp = await fetch(`${this.baseUrl}${path}`, {
      method,
      headers: method === 'POST' ? this.headers() : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      cache: 'no-store',
    });
    const text = await resp.text();
    let data: unknown = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      throw new Error(`HTTP ${resp.status} non-JSON response from local service.`);
    }
    if (!resp.ok) {
      const msg = (data && typeof data === 'object' && 'error' in data)
        ? String((data as { error: unknown }).error)
        : `HTTP ${resp.status}`;
      throw new Error(msg);
    }
    return data as T;
  }

  public health(): Promise<LocalServiceHealth> {
    return this.requestJson<LocalServiceHealth>('/health');
  }

  public async listDevices(): Promise<LocalSdrDevice[]> {
    const res = await this.requestJson<{ devices: LocalSdrDevice[] }>('/devices');
    return Array.isArray(res.devices) ? res.devices : [];
  }

  public getCapabilities(deviceIndex?: number): Promise<LocalDeviceCapabilities> {
    const qs = deviceIndex !== undefined ? `?index=${encodeURIComponent(String(deviceIndex))}` : '';
    return this.requestJson<LocalDeviceCapabilities>(`/devices/capabilities${qs}`);
  }

  public selectDevice(index: number): Promise<{ ok: boolean; selectedIndex: number }> {
    return this.requestJson('/device/select', 'POST', { index });
  }

  public configure(params: {
    centerFreqHz: number;
    sampleRateHz: number;
    gainDb: number | null;
    autoGain: boolean;
    ppm: number;
  }): Promise<ConfigureResponse> {
    return this.requestJson('/configure', 'POST', params);
  }

  public startStream(): Promise<{ ok: boolean; streaming: boolean }> {
    return this.requestJson('/stream/start', 'POST', {});
  }

  public stopStream(): Promise<{ ok: boolean; streaming: boolean }> {
    return this.requestJson('/stream/stop', 'POST', {});
  }

  public openStreamSocket(handlers: {
    onFrame: (buffer: ArrayBuffer, telemetry: StreamTelemetry) => void;
    onStatus: (telemetry: StreamTelemetry) => void;
    onError: (message: string, telemetry: StreamTelemetry) => void;
  }): void {
    this.closeStreamSocket();
    if (!isLoopbackUrl(this.baseUrl)) {
      const msg = 'Security restriction: WebSocket stream must target 127.0.0.1 or localhost.';
      this.telemetry = { ...this.telemetry, lastError: msg, connected: false, streaming: false };
      handlers.onError(msg, { ...this.telemetry });
      return;
    }

    const wsUrl = toWsUrl(this.baseUrl, this.token);
    const ws = new WebSocket(wsUrl);
    ws.binaryType = 'arraybuffer';
    this.ws = ws;
    this.windowStartMs = performance.now();
    this.windowSamples = 0;
    this.windowBytes = 0;
    this.telemetry = { ...INITIAL_TELEMETRY };

    ws.onopen = () => {
      this.telemetry = { ...this.telemetry, connected: true, streaming: true, lastError: null };
      handlers.onStatus({ ...this.telemetry });
    };

    ws.onmessage = (ev: MessageEvent) => {
      if (!(ev.data instanceof ArrayBuffer)) return;
      const buf = ev.data;
      if (buf.byteLength < 40) return;
      const view = new DataView(buf);
      const magic = String.fromCharCode(
        view.getUint8(0),
        view.getUint8(1),
        view.getUint8(2),
        view.getUint8(3),
      );
      if (magic !== 'IQB2') return;

      const seq = view.getUint32(8, true);
      const flags = view.getUint32(12, true);
      const chunkSamples = view.getUint32(28, true);
      const droppedTotal = view.getUint32(36, true);

      let gaps = this.telemetry.sequenceGaps;
      if (this.telemetry.lastSeq !== null && seq > this.telemetry.lastSeq + 1) {
        gaps += seq - this.telemetry.lastSeq - 1;
      }

      this.windowSamples += chunkSamples;
      this.windowBytes += buf.byteLength;
      const now = performance.now();
      const elapsedSec = Math.max(0.001, (now - this.windowStartMs) / 1000);
      let msps = this.telemetry.throughputMsps;
      let mbps = this.telemetry.throughputMBps;
      if (elapsedSec >= 0.4) {
        msps = this.windowSamples / elapsedSec / 1e6;
        mbps = this.windowBytes / elapsedSec / (1024 * 1024);
        this.windowStartMs = now;
        this.windowSamples = 0;
        this.windowBytes = 0;
      }

      this.telemetry = {
        connected: true,
        streaming: true,
        framesReceived: this.telemetry.framesReceived + 1,
        samplesReceived: this.telemetry.samplesReceived + chunkSamples,
        bytesReceived: this.telemetry.bytesReceived + buf.byteLength,
        sequenceGaps: gaps,
        droppedTotal,
        overflowCount: this.telemetry.overflowCount + ((flags & 1) ? 1 : 0),
        clippingCount: this.telemetry.clippingCount + ((flags & 4) ? 1 : 0),
        throughputMsps: msps,
        throughputMBps: mbps,
        lastSeq: seq,
        lastError: null,
      };
      handlers.onFrame(buf, { ...this.telemetry });
    };

    ws.onerror = () => {
      const msg = describeLocalConnectionError(new Error('WebSocket error'), this.baseUrl);
      this.telemetry = { ...this.telemetry, lastError: msg, connected: false, streaming: false };
      handlers.onError(msg, { ...this.telemetry });
    };

    ws.onclose = () => {
      this.telemetry = { ...this.telemetry, connected: false, streaming: false };
      handlers.onStatus({ ...this.telemetry });
    };
  }

  public closeStreamSocket(): void {
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore close error
      }
      this.ws = null;
    }
    this.telemetry = { ...this.telemetry, connected: false, streaming: false };
  }
}
