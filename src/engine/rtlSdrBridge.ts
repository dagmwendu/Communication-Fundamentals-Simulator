import type { SdrHardwareCapabilities, SdrHardwareState } from './rtlSdrWebUsb';

export interface BridgeBinaryHeader {
  magic: string;
  seq: number;
  overflowOrDropped: boolean;
  directSamplingActive: boolean;
  clippingFlag: boolean;
  centerFreqHz: number;
  sampleRateHz: number;
  droppedTotal: number;
  iqUint8: Uint8Array;
}

/**
 * Decode binary frame packed by `rtl-sdr-bridge/bridge_server.py`:
 *   <4s I I Q I I  (28-byte header) + uint8 interleaved [I, Q, ...]
 */
export function decodeBridgeBinaryFrame(buffer: ArrayBuffer): BridgeBinaryHeader {
  if (buffer.byteLength < 28) {
    throw new Error('Malformed RTL-SDR bridge frame: header shorter than 28 bytes.');
  }
  const dv = new DataView(buffer);
  const magic = String.fromCharCode(
    dv.getUint8(0),
    dv.getUint8(1),
    dv.getUint8(2),
    dv.getUint8(3),
  );
  if (magic !== 'IQB1') {
    throw new Error(`Unexpected RTL-SDR bridge magic '${magic}'.`);
  }
  const seq = dv.getUint32(4, true);
  const flags = dv.getUint32(8, true);
  const freqLo = dv.getUint32(12, true);
  const freqHi = dv.getUint32(16, true);
  const centerFreqHz = freqHi * 4294967296 + freqLo;
  const sampleRateHz = dv.getUint32(20, true);
  const droppedTotal = dv.getUint32(24, true);
  const iqUint8 = new Uint8Array(buffer, 28);
  return {
    magic,
    seq,
    overflowOrDropped: (flags & 1) !== 0,
    directSamplingActive: (flags & 2) !== 0,
    clippingFlag: (flags & 4) !== 0,
    centerFreqHz,
    sampleRateHz,
    droppedTotal,
    iqUint8,
  };
}

export interface BridgeConnectParams {
  wsUrl: string;
  token: string;
  centerFreqHz: number;
  sampleRateHz: number;
  gainDb: number | null;
  autoAgc: boolean;
  ppm: number;
}

export interface BridgeTelemetry {
  packetsReceived: number;
  droppedFrames: number;
  overflowWarning: boolean;
  lastFrameAtMs: number;
}

export class RtlSdrBridgeClient {
  private ws: WebSocket | null = null;
  private state: SdrHardwareState = 'NOT CONNECTED';
  private capabilities: SdrHardwareCapabilities | null = null;
  private telemetry: BridgeTelemetry = {
    packetsReceived: 0,
    droppedFrames: 0,
    overflowWarning: false,
    lastFrameAtMs: 0,
  };
  private intentionalClose = false;

  get isConnected(): boolean {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN &&
      (this.state === 'CONNECTED' || this.state === 'STREAMING LIVE I/Q');
  }

  get currentState(): SdrHardwareState {
    return this.state;
  }

  getCapabilities(): SdrHardwareCapabilities | null {
    return this.capabilities;
  }

  getTelemetry(): BridgeTelemetry {
    return { ...this.telemetry };
  }

  connect(
    params: BridgeConnectParams,
    callbacks: {
      onStateChange: (state: SdrHardwareState, detail?: string) => void;
      onCapabilities: (caps: SdrHardwareCapabilities) => void;
      onPacket: (frame: BridgeBinaryHeader) => void;
      onError: (headline: string, detail: string) => void;
    },
  ): void {
    this.disconnect();
    this.intentionalClose = false;
    this.telemetry = {
      packetsReceived: 0,
      droppedFrames: 0,
      overflowWarning: false,
      lastFrameAtMs: 0,
    };

    const cleanUrl = params.wsUrl.trim() || 'ws://127.0.0.1:8765';
    if (!/^wss?:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/.*)?$/i.test(cleanUrl)) {
      this.state = 'ERROR';
      callbacks.onStateChange('ERROR', 'Bridge URL must point strictly to localhost / 127.0.0.1.');
      callbacks.onError(
        'Local bridge unavailable',
        'Security policy restricts the local RTL-SDR bridge to ws://127.0.0.1 or ws://localhost.',
      );
      return;
    }

    this.state = 'CHECKING DEVICE';
    callbacks.onStateChange('CHECKING DEVICE', `Connecting to ${cleanUrl}...`);

    let ws: WebSocket;
    try {
      ws = new WebSocket(cleanUrl);
      ws.binaryType = 'arraybuffer';
      this.ws = ws;
    } catch (err) {
      this.state = 'ERROR';
      const detail = err instanceof Error ? err.message : 'Unable to open WebSocket.';
      callbacks.onStateChange('ERROR', detail);
      callbacks.onError('Local bridge unavailable', detail);
      return;
    }

    let opened = false;
    const connectTimeout = window.setTimeout(() => {
      if (!opened && ws.readyState !== WebSocket.OPEN) {
        try {
          ws.close();
        } catch {
          // ignore
        }
        this.state = 'ERROR';
        callbacks.onStateChange('ERROR', 'Bridge connection timed out.');
        callbacks.onError(
          'Local bridge unavailable',
          `No RTL-SDR bridge responded at ${cleanUrl}. Run "python bridge_server.py" inside /rtl-sdr-bridge and verify the pairing token.`,
        );
      }
    }, 3500);

    ws.onopen = () => {
      opened = true;
      window.clearTimeout(connectTimeout);
      this.state = 'INITIALIZING';
      callbacks.onStateChange('INITIALIZING', 'Authenticating bridge session...');
      ws.send(JSON.stringify({ type: 'auth', token: params.token.trim() }));
    };

    ws.onmessage = (ev: MessageEvent) => {
      if (ev.data instanceof ArrayBuffer) {
        try {
          const decoded = decodeBridgeBinaryFrame(ev.data);
          this.telemetry.packetsReceived += 1;
          this.telemetry.droppedFrames = decoded.droppedTotal;
          this.telemetry.overflowWarning = decoded.overflowOrDropped;
          this.telemetry.lastFrameAtMs = Date.now();
          if (this.state !== 'STREAMING LIVE I/Q') {
            this.state = 'STREAMING LIVE I/Q';
            callbacks.onStateChange('STREAMING LIVE I/Q', 'Receiving real RTL-SDR I/Q bytes via bridge.');
          }
          callbacks.onPacket(decoded);
        } catch (err) {
          callbacks.onError(
            'Sample streaming stopped',
            err instanceof Error ? err.message : 'Invalid binary I/Q frame.',
          );
        }
        return;
      }

      if (typeof ev.data === 'string') {
        try {
          const msg = JSON.parse(ev.data) as {
            type?: string;
            code?: string;
            message?: string;
            capabilities?: {
              connected?: boolean;
              streaming?: boolean;
              deviceLabel?: string;
              tunerName?: string;
              minFreqHz?: number;
              maxFreqHz?: number;
              centerFreqHz?: number;
              sampleRateHz?: number;
              gainDb?: number | null;
              autoAgc?: boolean;
              ppm?: number;
              directSampling?: number;
              supportedGainsDb?: number[];
            };
          };

          if (msg.type === 'auth_ok') {
            this.state = 'CONNECTED';
            callbacks.onStateChange('CONNECTED', 'Bridge authenticated — starting dongle stream...');
            ws.send(
              JSON.stringify({
                type: 'start',
                centerFreqHz: Math.round(params.centerFreqHz),
                sampleRateHz: Math.round(params.sampleRateHz),
                gainDb: params.gainDb,
                autoAgc: params.autoAgc,
                ppm: Math.round(params.ppm),
              }),
            );
            return;
          }

          if (msg.type === 'status' && msg.capabilities) {
            const c = msg.capabilities;
            const mapped: SdrHardwareCapabilities = {
              transport: 'bridge',
              deviceLabel: c.deviceLabel ?? 'RTL-SDR Bridge',
              vendorId: null,
              productId: null,
              tunerName: c.tunerName ?? 'R820T2 / RTL2832U',
              minFreqHz: c.minFreqHz ?? 24_000_000,
              maxFreqHz: c.maxFreqHz ?? 1_766_000_000,
              tunerMinFreqHz: 24_000_000,
              supportsDirectSampling: true,
              directSamplingActive: Boolean(c.directSampling),
              actualCenterFreqHz: c.centerFreqHz ?? params.centerFreqHz,
              actualSampleRateHz: c.sampleRateHz ?? params.sampleRateHz,
              supportedGainsDb:
                c.supportedGainsDb && c.supportedGainsDb.length > 0
                  ? c.supportedGainsDb
                  : [0, 0.9, 1.4, 2.7, 3.7, 7.7, 8.7, 12.5, 14.4, 15.7, 16.6, 19.7, 20.7, 22.9, 25.4, 28, 29.7, 32.8, 33.8, 36.4, 37.2, 38.6, 40.2, 42.1, 43.4, 43.9, 44.5, 48, 49.6],
              supportedSampleRatesHz: [256_000, 1_024_000, 1_536_000, 2_048_000, 2_400_000, 2_800_000],
              autoAgcActive: Boolean(c.autoAgc),
              actualGainDb: c.gainDb ?? null,
              ppm: c.ppm ?? 0,
            };
            this.capabilities = mapped;
            callbacks.onCapabilities(mapped);
            return;
          }

          if (msg.type === 'error') {
            this.state = 'ERROR';
            const detail = msg.message ?? 'Bridge returned an error.';
            callbacks.onStateChange('ERROR', detail);
            callbacks.onError(
              msg.code === 'AUTH_REQUIRED' ? 'Local bridge authentication failed' : 'Hardware bridge error',
              detail,
            );
          }
        } catch {
          // ignore malformed non-JSON string
        }
      }
    };

    ws.onerror = () => {
      window.clearTimeout(connectTimeout);
      if (!this.intentionalClose && !opened) {
        this.state = 'ERROR';
        callbacks.onStateChange('ERROR', 'Bridge connection failed.');
        callbacks.onError(
          'Local bridge unavailable',
          `Could not reach ${cleanUrl}. Ensure rtl-sdr-bridge/bridge_server.py is running with matching origin & token.`,
        );
      }
    };

    ws.onclose = (ev: CloseEvent) => {
      window.clearTimeout(connectTimeout);
      if (this.intentionalClose) {
        this.state = 'DISCONNECTED';
        callbacks.onStateChange('DISCONNECTED', 'Bridge disconnected cleanly.');
        return;
      }
      if (this.state !== 'ERROR') {
        this.state = 'DISCONNECTED';
        const reason = ev.reason || `Bridge socket closed (code ${ev.code}).`;
        callbacks.onStateChange('DISCONNECTED', reason);
        if (!opened) {
          callbacks.onError(
            'Local bridge unavailable',
            `Bridge connection closed (${reason}). Start python bridge_server.py in /rtl-sdr-bridge.`,
          );
        } else {
          callbacks.onError('Sample streaming stopped', reason);
        }
      }
    };
  }

  sendConfig(cmd: {
    centerFreqHz?: number;
    sampleRateHz?: number;
    gainDb?: number | null;
    autoAgc?: boolean;
    ppm?: number;
  }): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    if (cmd.sampleRateHz !== undefined) {
      this.ws.send(JSON.stringify({ type: 'set_rate', sampleRateHz: Math.round(cmd.sampleRateHz) }));
    }
    if (cmd.ppm !== undefined) {
      this.ws.send(JSON.stringify({ type: 'set_ppm', ppm: Math.round(cmd.ppm) }));
    }
    if (cmd.centerFreqHz !== undefined) {
      this.ws.send(JSON.stringify({ type: 'set_freq', centerFreqHz: Math.round(cmd.centerFreqHz) }));
    }
    if (cmd.autoAgc !== undefined) {
      this.ws.send(JSON.stringify({ type: 'set_agc', enabled: cmd.autoAgc }));
    }
    if (cmd.gainDb !== undefined && !cmd.autoAgc) {
      this.ws.send(JSON.stringify({ type: 'set_gain', gainDb: cmd.gainDb }));
    }
  }

  disconnect(): void {
    this.intentionalClose = true;
    if (this.ws) {
      try {
        if (this.ws.readyState === WebSocket.OPEN) {
          this.ws.send(JSON.stringify({ type: 'disconnect' }));
        }
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
    this.state = 'DISCONNECTED';
    this.capabilities = null;
  }
}
