import { RadioError, RadioErrorType } from '@jtarrio/webrtlsdr/errors.js';
import { DirectSampling, type RtlDevice } from '@jtarrio/webrtlsdr/rtlsdr/rtldevice.js';
import { RTL2832U } from '@jtarrio/webrtlsdr/rtlsdr/rtl2832u.js';

type WebUsbDevice = Parameters<typeof RTL2832U.open>[0] & {
  vendorId?: number;
  productId?: number;
};

interface NavigatorWithUsb extends Navigator {
  usb?: {
    requestDevice: (options: {
      filters: Array<{ vendorId: number; productId?: number }>;
    }) => Promise<WebUsbDevice>;
    addEventListener?: (type: 'disconnect' | 'connect', cb: (ev: { device?: unknown }) => void) => void;
    removeEventListener?: (type: 'disconnect' | 'connect', cb: (ev: { device?: unknown }) => void) => void;
  };
}

export type SdrTransportKind = 'webusb' | 'bridge';

/**
 * All 11 explicit hardware states required for honest live RTL-SDR tracking.
 */
export type SdrHardwareState =
  | 'NOT CONNECTED'
  | 'CHECKING DEVICE'
  | 'USB PERMISSION REQUIRED'
  | 'USB POLICY BLOCKED'
  | 'DEVICE SELECTED'
  | 'INITIALIZING'
  | 'CONNECTED'
  | 'STREAMING LIVE I/Q'
  | 'STREAM INTERRUPTED'
  | 'DISCONNECTED'
  | 'ERROR';

export type SdrErrorCode =
  | 'USB_API_UNAVAILABLE'
  | 'INSECURE_CONTEXT'
  | 'USB_POLICY_BLOCKED'
  | 'USER_CANCELLED'
  | 'DEVICE_NOT_FOUND'
  | 'UNSUPPORTED_USB_DEVICE'
  | 'DEVICE_INIT_FAILED'
  | 'INTERFACE_CLAIMED'
  | 'DEVICE_DISCONNECTED'
  | 'USB_TRANSFER_FAILED'
  | 'STREAM_STOPPED'
  | 'LOCAL_BRIDGE_UNAVAILABLE';

export interface SdrDiagnosticError {
  code: SdrErrorCode;
  headline: string;
  explanation: string;
  remediationSteps: string[];
  rawMessage?: string;
}

export interface WebUsbPreflightResult {
  supported: boolean;
  isSecureContext: boolean;
  hasUsbApi: boolean;
  isEmbeddedIframe: boolean;
  policyAllowsUsb: boolean | null; // null = Feature/Permissions Policy JS API unavailable in browser
  browserSupported: boolean;
  diagnosticError?: SdrDiagnosticError;
}

export interface SdrHardwareCapabilities {
  transport: SdrTransportKind;
  deviceLabel: string;
  vendorId: number | null;
  productId: number | null;
  tunerName: string;
  minFreqHz: number;
  maxFreqHz: number;
  tunerMinFreqHz: number;
  supportsDirectSampling: boolean;
  directSamplingActive: boolean;
  actualCenterFreqHz: number;
  actualSampleRateHz: number;
  supportedGainsDb: number[];
  supportedSampleRatesHz: number[];
  autoAgcActive: boolean;
  actualGainDb: number | null;
  ppm: number;
}

export const R820T_GAIN_STEPS_DB: number[] = [
  0.0, 0.9, 1.4, 2.7, 3.7, 7.7, 8.7, 12.5, 14.4, 15.7,
  16.6, 19.7, 20.7, 22.9, 25.4, 28.0, 29.7, 32.8, 33.8, 36.4,
  37.2, 38.6, 40.2, 42.1, 43.4, 43.9, 44.5, 48.0, 49.6,
];

export const VALID_RTL_SAMPLE_RATES_HZ: number[] = [
  256_000,
  1_024_000,
  1_536_000,
  2_048_000,
  2_400_000,
];

export function isValidRtlSampleRateHz(rateHz: number): boolean {
  return (rateHz >= 225_001 && rateHz <= 300_000) || (rateHz >= 900_001 && rateHz <= 3_200_000);
}

export function snapToNearestDiscreteGain(gainDb: number, gains: number[] = R820T_GAIN_STEPS_DB): number {
  if (gains.length === 0) return gainDb;
  let best = gains[0];
  let bestDiff = Math.abs(gainDb - best);
  for (let i = 1; i < gains.length; i++) {
    const d = Math.abs(gainDb - gains[i]);
    if (d < bestDiff) {
      best = gains[i];
      bestDiff = d;
    }
  }
  return best;
}

export const RTL_SDR_USB_FILTERS = [
  { vendorId: 0x0bda, productId: 0x2838 }, // RTL2838UHIDIR / RTL-SDR Blog V3/V4 / NooElec R820T2
  { vendorId: 0x0bda, productId: 0x2832 }, // Generic RTL2832U
  { vendorId: 0x0ccd, productId: 0x00d7 }, // TerraTec Cinergy T Stick
  { vendorId: 0x0ccd, productId: 0x00b3 }, // TerraTec NOXON DAB
  { vendorId: 0x1d19, productId: 0x1101 }, // Dexatek DK DVB-T
  { vendorId: 0x1f4d, productId: 0xb803 }, // GTek T803
  { vendorId: 0x185b, productId: 0x0620 }, // Compro Videomate U620F
  { vendorId: 0x1b80, productId: 0xd3a4 }, // Twintech UT-40
];

export function checkWebUsbPreflight(env?: {
  hasWindow?: boolean;
  isSecureContext?: boolean;
  hasUsb?: boolean;
  isEmbeddedIframe?: boolean;
  policyAllowsUsb?: boolean | null;
}): WebUsbPreflightResult {
  const hasWindow = env?.hasWindow ?? (typeof window !== 'undefined' && typeof navigator !== 'undefined');
  if (!hasWindow) {
    return {
      supported: false,
      isSecureContext: false,
      hasUsbApi: false,
      isEmbeddedIframe: false,
      policyAllowsUsb: null,
      browserSupported: false,
      diagnosticError: {
        code: 'USB_API_UNAVAILABLE',
        headline: 'USB API unavailable',
        explanation: 'WebUSB requires an active Chromium desktop browser session.',
        remediationSteps: ['Open the simulator in desktop Google Chrome or Microsoft Edge.'],
      },
    };
  }

  const secure = env?.isSecureContext ?? Boolean(window.isSecureContext);
  const hasUsb =
    env?.hasUsb ?? ('usb' in navigator && typeof (navigator as NavigatorWithUsb).usb === 'object');
  let embedded = false;
  if (env?.isEmbeddedIframe !== undefined) {
    embedded = env.isEmbeddedIframe;
  } else {
    try {
      embedded = window.self !== window.top;
    } catch {
      embedded = true;
    }
  }

  let policyAllows: boolean | null = null;
  if (env?.policyAllowsUsb !== undefined) {
    policyAllows = env.policyAllowsUsb;
  } else if (typeof document !== 'undefined') {
    const docAny = document as Document & {
      featurePolicy?: { allowsFeature?: (name: string) => boolean };
      permissionsPolicy?: { allowsFeature?: (name: string) => boolean };
    };
    const api = docAny.permissionsPolicy ?? docAny.featurePolicy;
    if (api && typeof api.allowsFeature === 'function') {
      try {
        policyAllows = Boolean(api.allowsFeature('usb'));
      } catch {
        policyAllows = null;
      }
    }
  }

  if (!secure) {
    return {
      supported: false,
      isSecureContext: false,
      hasUsbApi: hasUsb,
      isEmbeddedIframe: embedded,
      policyAllowsUsb: policyAllows,
      browserSupported: hasUsb,
      diagnosticError: {
        code: 'INSECURE_CONTEXT',
        headline: 'Insecure browser context',
        explanation: 'Browser WebUSB hardware access requires HTTPS or http://localhost.',
        remediationSteps: [
          'Load the application over HTTPS or http://localhost:3000.',
          'Or use Transport B (Local RTL-SDR Bridge) if running locally.',
        ],
      },
    };
  }

  if (!hasUsb) {
    return {
      supported: false,
      isSecureContext: true,
      hasUsbApi: false,
      isEmbeddedIframe: embedded,
      policyAllowsUsb: policyAllows,
      browserSupported: false,
      diagnosticError: {
        code: 'USB_API_UNAVAILABLE',
        headline: 'USB API unavailable',
        explanation:
          'This browser does not expose navigator.usb (WebUSB). Firefox and Safari do not support WebUSB.',
        remediationSteps: [
          'Use Google Chrome or Microsoft Edge on desktop/laptop.',
          'Or switch Hardware Transport to B. Local RTL-SDR Bridge (ws://127.0.0.1:8765) alongside the Python bridge.',
        ],
      },
    };
  }

  if (policyAllows === false) {
    return {
      supported: false,
      isSecureContext: true,
      hasUsbApi: true,
      isEmbeddedIframe: embedded,
      policyAllowsUsb: false,
      browserSupported: true,
      diagnosticError: buildPolicyBlockedError(embedded),
    };
  }

  return {
    supported: true,
    isSecureContext: true,
    hasUsbApi: true,
    isEmbeddedIframe: embedded,
    policyAllowsUsb: policyAllows,
    browserSupported: true,
  };
}

export function buildPolicyBlockedError(isEmbeddedIframe: boolean, rawMessage?: string): SdrDiagnosticError {
  return {
    code: 'USB_POLICY_BLOCKED',
    headline: 'USB ACCESS BLOCKED BY THE HOST ENVIRONMENT',
    explanation: isEmbeddedIframe
      ? 'This embedded frame does not have WebUSB hardware permission enabled by the host Permissions-Policy.'
      : 'The active HTTP Permissions-Policy header blocks browser WebUSB (usb) access on this page.',
    remediationSteps: [
      'Recommended: Open the deployed app directly in a standalone Chrome or Edge browser tab (outside any embedded workspace preview iframe).',
      'Alternatively, connect via Transport B: Local RTL-SDR Bridge (run python bridge_server.py inside /rtl-sdr-bridge).',
      'If you control the embedding host, grant iframe allow="usb" and ensure HTTP Permissions-Policy permits usb=(self).',
    ],
    rawMessage,
  };
}

export function classifyUsbError(
  err: unknown,
  context?: { phase?: 'requestDevice' | 'open' | 'stream'; isEmbeddedIframe?: boolean },
): SdrDiagnosticError {
  const msg = err instanceof Error ? err.message : String(err);
  const name = err instanceof Error ? err.name : '';
  const embedded = context?.isEmbeddedIframe ?? false;

  // 1. Permissions Policy explicitly blocks usb feature
  if (/permissions policy|disallowed by permissions policy|feature ["']?usb["']?/i.test(msg)) {
    return buildPolicyBlockedError(embedded, msg);
  }

  // 2. User cancelled / dismissed USB chooser without picking a device
  if (
    (err instanceof RadioError && err.type === RadioErrorType.NoDeviceSelected) ||
    name === 'NotFoundError' ||
    /no device selected|no device was selected|chooser cancelled/i.test(msg)
  ) {
    if (context?.phase === 'open' || /no rtl-sdr|device not found/i.test(msg)) {
      return {
        code: 'DEVICE_NOT_FOUND',
        headline: 'Device not found',
        explanation: 'No matching RTL2832U USB receiver responded at the requested USB endpoint.',
        remediationSteps: [
          'Plug the RTL-SDR dongle directly into a computer USB port (avoid unpowered hubs).',
          'Check Device Manager (Windows) or lsusb (Linux) to confirm vendor 0x0bda / product 0x2838 or 0x2832.',
        ],
        rawMessage: msg,
      };
    }
    return {
      code: 'USER_CANCELLED',
      headline: 'User cancelled device selection',
      explanation: 'No RTL-SDR USB dongle was chosen in the browser USB device prompt.',
      remediationSteps: [
        'Plug in your RTL2832U dongle, click Connect RTL-SDR Hardware again, and select the device in Chrome/Edge.',
      ],
      rawMessage: msg,
    };
  }

  // 3. No USB support
  if (err instanceof RadioError && err.type === RadioErrorType.NoUsbSupport) {
    return {
      code: 'USB_API_UNAVAILABLE',
      headline: 'USB API unavailable',
      explanation: 'This browser does not support navigator.usb.',
      remediationSteps: [
        'Use desktop Chrome or Microsoft Edge over HTTPS or localhost.',
        'Or use Transport B (Local RTL-SDR Bridge).',
      ],
      rawMessage: msg,
    };
  }

  // 4. Unsupported tuner chip
  if (
    (err instanceof RadioError && err.type === RadioErrorType.UnsupportedDevice) ||
    /unsupported tuner|unsupported device/i.test(msg)
  ) {
    return {
      code: 'UNSUPPORTED_USB_DEVICE',
      headline: 'Unsupported USB device',
      explanation:
        'A USB device was opened, but its tuner chip is unsupported (R820T / R820T2 / R828D / R860 tuner required).',
      remediationSteps: [
        'Verify you selected the RTL2832U / Bulk-In Interface 0 device.',
      ],
      rawMessage: msg,
    };
  }

  // 5. Interface already claimed / OS kernel driver / missing WinUSB
  if (
    name === 'SecurityError' ||
    name === 'NetworkError' ||
    /claim|access denied|unable to claim|busy|interface/i.test(msg)
  ) {
    return {
      code: 'INTERFACE_CLAIMED',
      headline: 'USB interface already claimed',
      explanation:
        'The operating system driver or another SDR application already holds Interface 0 of the RTL-SDR dongle.',
      remediationSteps: [
        'Windows: Close SDR#/HDSDR, run Zadig, select "Bulk-In, Interface (Interface 0)", and install WinUSB.',
        'Linux: Run "sudo rmmod dvb_usb_rtl28xxu rtl2832" and replug the dongle.',
        'Alternatively, run the Local RTL-SDR Bridge (Transport B), which uses native librtlsdr.',
      ],
      rawMessage: msg,
    };
  }

  // 6. Disconnected mid-stream
  if (/disconnect|device was disconnected|device unavailable/i.test(msg)) {
    return {
      code: 'DEVICE_DISCONNECTED',
      headline: 'Device disconnected',
      explanation: 'The RTL-SDR USB dongle was physically unplugged or reset on the USB bus.',
      remediationSteps: [
        'Reconnect the dongle securely and click Connect RTL-SDR Hardware again.',
      ],
      rawMessage: msg,
    };
  }

  // 7. Tuner / initialization failure
  if (err instanceof RadioError && err.type === RadioErrorType.TunerError) {
    return {
      code: 'DEVICE_INIT_FAILED',
      headline: 'Device initialization failed',
      explanation: `Tuner PLL or register configuration failed: ${msg}`,
      remediationSteps: [
        'Confirm requested frequency lies inside the tuner range (24–1766 MHz, or <24 MHz with direct sampling).',
        'Unplug and replug the dongle if the tuner chip failed to lock.',
      ],
      rawMessage: msg,
    };
  }

  // 8. USB transfer failed / stream stopped
  if (
    (err instanceof RadioError && err.type === RadioErrorType.UsbTransferError) ||
    /transfer/i.test(msg) ||
    context?.phase === 'stream'
  ) {
    return {
      code: context?.phase === 'stream' ? 'STREAM_STOPPED' : 'USB_TRANSFER_FAILED',
      headline: context?.phase === 'stream' ? 'Sample streaming stopped' : 'USB transfer failed',
      explanation: `USB bulk I/Q transfer interrupted (${msg}).`,
      remediationSteps: [
        'Try lowering the ADC sample rate to 1.024 MSPS or plugging into a root USB port.',
        'On Windows verify WinUSB on Interface 0; on Linux ensure dvb_usb_rtl28xxu is unloaded.',
      ],
      rawMessage: msg,
    };
  }

  return {
    code: 'DEVICE_INIT_FAILED',
    headline: 'Device initialization failed',
    explanation: msg || 'Failed to initialize RTL-SDR USB hardware.',
    remediationSteps: [
      'Verify WinUSB (Windows) or udev/module blacklist (Linux) and reconnect the dongle.',
    ],
    rawMessage: msg,
  };
}

interface PendingHwUpdate {
  centerFreqHz?: number;
  sampleRateHz?: number;
  gainDb?: number | null;
  ppm?: number;
  directSampling?: DirectSampling;
}

export interface UsbSessionCallbacks {
  onStateChange: (state: SdrHardwareState, detail?: string) => void;
  onCapabilities: (caps: SdrHardwareCapabilities) => void;
  onPacket: (iqUint8: Uint8Array, tunedFreqHz: number, clippingPct: number) => void;
  onError: (diag: SdrDiagnosticError, nextState: SdrHardwareState) => void;
}

export class RtlSdrUsbSession {
  private usbDevice: WebUsbDevice | null = null;
  private rtl: RtlDevice | null = null;
  private streaming = false;
  private connectInFlight = false;
  private policyBlockedDetected = false;
  private state: SdrHardwareState = 'NOT CONNECTED';
  private pendingUpdate: PendingHwUpdate = {};
  private loopDonePromise: Promise<void> | null = null;
  private disconnectListener: ((ev: { device?: unknown }) => void) | null = null;
  private capabilities: SdrHardwareCapabilities | null = null;

  get isConnected(): boolean {
    return this.rtl !== null;
  }

  get currentState(): SdrHardwareState {
    return this.state;
  }

  get isPolicyBlocked(): boolean {
    return this.policyBlockedDetected;
  }

  get deviceLabel(): string {
    if (!this.usbDevice) return 'Disconnected';
    const base = [this.usbDevice.manufacturerName, this.usbDevice.productName]
      .filter(Boolean)
      .join(' ')
      .trim();
    return base || 'RTL2832U / R820T2 USB';
  }

  getCapabilities(): SdrHardwareCapabilities | null {
    return this.capabilities;
  }

  async connectAndStart(
    config: {
      centerFreqHz: number;
      sampleRateHz: number;
      gainDb: number | null;
      ppm: number;
    },
    callbacks: UsbSessionCallbacks,
  ): Promise<void> {
    if (this.connectInFlight) return;
    this.connectInFlight = true;

    try {
      const preflight = checkWebUsbPreflight();
      if (this.policyBlockedDetected) {
        const err = buildPolicyBlockedError(preflight.isEmbeddedIframe);
        this.state = 'USB POLICY BLOCKED';
        callbacks.onStateChange('USB POLICY BLOCKED', err.headline);
        callbacks.onError(err, 'USB POLICY BLOCKED');
        return;
      }

      this.state = 'CHECKING DEVICE';
      callbacks.onStateChange('CHECKING DEVICE', 'Checking browser WebUSB & Permissions Policy...');

      if (!preflight.supported && preflight.diagnosticError) {
        const nextState: SdrHardwareState =
          preflight.diagnosticError.code === 'USB_POLICY_BLOCKED' ? 'USB POLICY BLOCKED' : 'ERROR';
        if (nextState === 'USB POLICY BLOCKED') this.policyBlockedDetected = true;
        this.state = nextState;
        callbacks.onStateChange(nextState, preflight.diagnosticError.headline);
        callbacks.onError(preflight.diagnosticError, nextState);
        return;
      }

      if (!isValidRtlSampleRateHz(config.sampleRateHz)) {
        const err: SdrDiagnosticError = {
          code: 'DEVICE_INIT_FAILED',
          headline: 'Device initialization failed',
          explanation: `Sample rate ${config.sampleRateHz} Hz is unsupported by RTL2832U (valid: 225–300 kHz or 900–3200 kHz).`,
          remediationSteps: ['Choose 0.256, 1.024, 1.536, 2.048, or 2.400 MSPS.'],
        };
        this.state = 'ERROR';
        callbacks.onStateChange('ERROR', err.headline);
        callbacks.onError(err, 'ERROR');
        return;
      }

      await this.disconnect();

      const usbApi = (navigator as NavigatorWithUsb).usb;
      if (!usbApi) {
        const err = classifyUsbError(new RadioError('No WebUSB', RadioErrorType.NoUsbSupport), {
          phase: 'requestDevice',
          isEmbeddedIframe: preflight.isEmbeddedIframe,
        });
        this.state = 'ERROR';
        callbacks.onStateChange('ERROR', err.headline);
        callbacks.onError(err, 'ERROR');
        return;
      }

      this.state = 'USB PERMISSION REQUIRED';
      callbacks.onStateChange('USB PERMISSION REQUIRED', 'Select your RTL-SDR dongle in the browser USB chooser...');

      let selected: WebUsbDevice;
      try {
        selected = await usbApi.requestDevice({ filters: RTL_SDR_USB_FILTERS });
      } catch (err) {
        const diag = classifyUsbError(err, {
          phase: 'requestDevice',
          isEmbeddedIframe: preflight.isEmbeddedIframe,
        });
        if (diag.code === 'USB_POLICY_BLOCKED') {
          this.policyBlockedDetected = true;
          this.state = 'USB POLICY BLOCKED';
          callbacks.onStateChange('USB POLICY BLOCKED', diag.headline);
          callbacks.onError(diag, 'USB POLICY BLOCKED');
        } else {
          this.state = diag.code === 'USER_CANCELLED' ? 'DISCONNECTED' : 'ERROR';
          callbacks.onStateChange(this.state, diag.headline);
          callbacks.onError(diag, this.state);
        }
        return;
      }

      this.state = 'DEVICE SELECTED';
      callbacks.onStateChange('DEVICE SELECTED', 'USB device selected — opening interface...');

      try {
        this.state = 'INITIALIZING';
        callbacks.onStateChange('INITIALIZING', 'Claiming Interface 0 & initializing R820T/R828D tuner...');

        if (!selected.opened) {
          await selected.open();
        }
        const rtl = await RTL2832U.open(selected);

        // Enable Q-branch direct sampling automatically if < 24 MHz (MW/HF), otherwise off
        const useDirect = config.centerFreqHz < 24_000_000;
        await rtl.setDirectSamplingMethod(useDirect ? DirectSampling.Q : DirectSampling.Off);

        const actualSampleRateHz = await rtl.setSampleRate(config.sampleRateHz);
        if (config.ppm !== 0) {
          await rtl.setFrequencyCorrection(config.ppm);
        }
        const actualCenterFreqHz = await rtl.setCenterFrequency(config.centerFreqHz);
        const snappedGain = config.gainDb === null ? null : snapToNearestDiscreteGain(config.gainDb);
        await rtl.setGain(snappedGain);
        await rtl.resetBuffer();

        this.usbDevice = selected;
        this.rtl = rtl;

        const caps: SdrHardwareCapabilities = {
          transport: 'webusb',
          deviceLabel: this.deviceLabel,
          vendorId: typeof selected.vendorId === 'number' ? selected.vendorId : null,
          productId: typeof selected.productId === 'number' ? selected.productId : null,
          tunerName: 'R820T / R820T2 / R828D (RTL2832U)',
          minFreqHz: useDirect ? 500_000 : 24_000_000,
          maxFreqHz: 1_766_000_000,
          tunerMinFreqHz: 24_000_000,
          supportsDirectSampling: true,
          directSamplingActive: useDirect,
          actualCenterFreqHz,
          actualSampleRateHz,
          supportedGainsDb: [...R820T_GAIN_STEPS_DB],
          supportedSampleRatesHz: [...VALID_RTL_SAMPLE_RATES_HZ],
          autoAgcActive: snappedGain === null,
          actualGainDb: snappedGain,
          ppm: config.ppm,
        };
        this.capabilities = caps;
        this.state = 'CONNECTED';
        callbacks.onStateChange('CONNECTED', 'Dongle initialized — waiting for first live I/Q frame...');
        callbacks.onCapabilities(caps);

        // Watch physical USB unplug events
        if (usbApi.addEventListener) {
          const onUsbDisconnect = (ev: { device?: unknown }) => {
            if (ev.device && selected && ev.device !== selected) return;
            if (!this.streaming && !this.rtl) return;
            void this.disconnect();
            this.state = 'DISCONNECTED';
            callbacks.onStateChange('DISCONNECTED', 'USB dongle unplugged.');
            callbacks.onError(
              {
                code: 'DEVICE_DISCONNECTED',
                headline: 'Device disconnected',
                explanation: 'The RTL-SDR USB dongle was disconnected from the USB port.',
                remediationSteps: ['Replug the dongle and click Connect RTL-SDR Hardware.'],
              },
              'DISCONNECTED',
            );
          };
          this.disconnectListener = onUsbDisconnect;
          usbApi.addEventListener('disconnect', onUsbDisconnect);
        }

        this.startStreamLoop(callbacks);
      } catch (err) {
        await selected.close().catch(() => {});
        this.usbDevice = null;
        this.rtl = null;
        const diag = classifyUsbError(err, {
          phase: 'open',
          isEmbeddedIframe: preflight.isEmbeddedIframe,
        });
        this.state = 'ERROR';
        callbacks.onStateChange('ERROR', diag.headline);
        callbacks.onError(diag, 'ERROR');
      }
    } finally {
      this.connectInFlight = false;
    }
  }

  queueConfigUpdate(update: PendingHwUpdate): void {
    this.pendingUpdate = { ...this.pendingUpdate, ...update };
  }

  private startStreamLoop(callbacks: UsbSessionCallbacks): void {
    if (!this.rtl) return;
    this.streaming = true;

    const pump = async () => {
      while (this.streaming && this.rtl) {
        const pending = this.pendingUpdate;
        if (
          pending.sampleRateHz !== undefined ||
          pending.centerFreqHz !== undefined ||
          pending.gainDb !== undefined ||
          pending.ppm !== undefined ||
          pending.directSampling !== undefined
        ) {
          this.pendingUpdate = {};
          let rateChanged = false;
          let freqChanged = false;
          if (pending.ppm !== undefined) {
            await this.rtl.setFrequencyCorrection(pending.ppm);
            if (this.capabilities) this.capabilities.ppm = pending.ppm;
          }
          if (pending.sampleRateHz !== undefined && isValidRtlSampleRateHz(pending.sampleRateHz)) {
            const actualRate = await this.rtl.setSampleRate(pending.sampleRateHz);
            if (this.capabilities) this.capabilities.actualSampleRateHz = actualRate;
            rateChanged = true;
          }
          if (pending.directSampling !== undefined) {
            await this.rtl.setDirectSamplingMethod(pending.directSampling);
            if (this.capabilities) {
              this.capabilities.directSamplingActive = pending.directSampling !== DirectSampling.Off;
            }
          }
          if (pending.centerFreqHz !== undefined) {
            const needDirect = pending.centerFreqHz < 24_000_000;
            await this.rtl.setDirectSamplingMethod(needDirect ? DirectSampling.Q : DirectSampling.Off);
            const actualFreq = await this.rtl.setCenterFrequency(pending.centerFreqHz);
            if (this.capabilities) {
              this.capabilities.actualCenterFreqHz = actualFreq;
              this.capabilities.directSamplingActive = needDirect;
            }
            freqChanged = true;
          }
          if (pending.gainDb !== undefined) {
            const snapped = pending.gainDb === null ? null : snapToNearestDiscreteGain(pending.gainDb);
            await this.rtl.setGain(snapped);
            if (this.capabilities) {
              this.capabilities.autoAgcActive = snapped === null;
              this.capabilities.actualGainDb = snapped;
            }
          }
          if (rateChanged || freqChanged) {
            await this.rtl.resetBuffer();
          }
          if (this.capabilities) {
            callbacks.onCapabilities({ ...this.capabilities });
          }
        }

        const block = await this.rtl.readSamples(8192);
        if (!this.streaming) break;
        const bytes = new Uint8Array(block.data);
        if (bytes.length >= 2048) {
          let clipped = 0;
          for (let i = 0; i < bytes.length; i++) {
            if (bytes[i] === 0 || bytes[i] === 255) clipped++;
          }
          const clippingPct = (clipped / bytes.length) * 100;
          if (this.state !== 'STREAMING LIVE I/Q') {
            this.state = 'STREAMING LIVE I/Q';
            callbacks.onStateChange('STREAMING LIVE I/Q', 'Receiving live 8-bit hardware I/Q samples.');
          }
          callbacks.onPacket(bytes, block.frequency, clippingPct);
        }
      }
    };

    this.loopDonePromise = pump().catch((err: unknown) => {
      if (this.streaming) {
        this.streaming = false;
        const diag = classifyUsbError(err, { phase: 'stream' });
        const nextState: SdrHardwareState =
          diag.code === 'DEVICE_DISCONNECTED' ? 'DISCONNECTED' : 'STREAM INTERRUPTED';
        this.state = nextState;
        callbacks.onStateChange(nextState, diag.headline);
        callbacks.onError(diag, nextState);
      }
    });
  }

  async disconnect(): Promise<void> {
    this.streaming = false;
    this.pendingUpdate = {};
    if (this.disconnectListener && typeof navigator !== 'undefined') {
      const usbApi = (navigator as NavigatorWithUsb).usb;
      usbApi?.removeEventListener?.('disconnect', this.disconnectListener);
      this.disconnectListener = null;
    }
    if (this.loopDonePromise) {
      await Promise.race([
        this.loopDonePromise.catch(() => {}),
        new Promise<void>((r) => setTimeout(r, 350)),
      ]);
      this.loopDonePromise = null;
    }
    if (this.rtl) {
      await this.rtl.close().catch(() => {});
      this.rtl = null;
    }
    if (this.usbDevice) {
      await this.usbDevice.close().catch(() => {});
      this.usbDevice = null;
    }
    this.capabilities = null;
    if (this.state !== 'USB POLICY BLOCKED') {
      this.state = 'DISCONNECTED';
    }
  }
}
