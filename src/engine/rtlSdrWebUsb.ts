import { RadioError, RadioErrorType } from '@jtarrio/webrtlsdr/errors.js';
import { RTL2832U } from '@jtarrio/webrtlsdr/rtlsdr/rtl2832u.js';
import type { RtlDevice } from '@jtarrio/webrtlsdr/rtlsdr/rtldevice.js';

type WebUsbDevice = Parameters<typeof RTL2832U.open>[0];
interface NavigatorWithUsb extends Navigator {
  usb?: {
    requestDevice: (options: { filters: Array<{ vendorId: number; productId?: number }> }) => Promise<WebUsbDevice>;
  };
}

export interface WebUsbCapability {
  supported: boolean;
  isSecureContext: boolean;
  reason?: string;
}

export function checkWebUsbSupport(): WebUsbCapability {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return { supported: false, isSecureContext: false, reason: 'Browser runtime required.' };
  }
  const secure = Boolean(window.isSecureContext);
  const hasUsb = 'usb' in navigator && typeof (navigator as Navigator & { usb?: unknown }).usb === 'object';
  if (!secure) {
    return {
      supported: false,
      isSecureContext: false,
      reason: 'WebUSB requires HTTPS (or localhost). Open the simulator over HTTPS in Chrome or Edge.',
    };
  }
  if (!hasUsb) {
    return {
      supported: false,
      isSecureContext: true,
      reason: 'This browser does not expose WebUSB. Use Chrome or Microsoft Edge on a desktop/laptop computer.',
    };
  }
  return { supported: true, isSecureContext: true };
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

export interface UsbConnectionDetails {
  deviceLabel: string;
  actualCenterFreqHz: number;
  actualSampleRateHz: number;
}

interface PendingHwUpdate {
  centerFreqHz?: number;
  sampleRateHz?: number;
  gainDb?: number | null;
  ppm?: number;
}

function formatUsbDiagnosticError(err: unknown): string {
  if (err instanceof RadioError) {
    switch (err.type) {
      case RadioErrorType.NoUsbSupport:
        return 'WebUSB is unavailable in this browser. Use desktop Chrome or Microsoft Edge over HTTPS.';
      case RadioErrorType.NoDeviceSelected:
        return 'No RTL-SDR USB dongle was selected in the browser chooser.';
      case RadioErrorType.UnsupportedDevice:
        return 'USB device opened, but its tuner chip is unsupported (R820T / R820T2 / R828D / R860 required).';
      case RadioErrorType.TunerError:
        return `RTL-SDR tuner error: ${err.message}`;
      case RadioErrorType.UsbTransferError:
      default:
        return `USB transfer failed (${err.message}). If on Windows, confirm WinUSB is installed on Interface 0 via Zadig; on Linux, unload dvb_usb_rtl28xxu.`;
    }
  }
  const msg = err instanceof Error ? err.message : String(err);
  if (/claim|access denied|security|unable to claim/i.test(msg)) {
    return (
      'Could not claim RTL-SDR USB Interface 0. On Windows, run Zadig and replace "Bulk-In, Interface (Interface 0)" with WinUSB. ' +
      'On Linux, run "sudo rmmod dvb_usb_rtl28xxu" and unplug/replug the dongle.'
    );
  }
  return msg || 'Failed to initialize RTL-SDR USB hardware.';
}

export class RtlSdrUsbSession {
  private usbDevice: WebUsbDevice | null = null;
  private rtl: RtlDevice | null = null;
  private streaming = false;
  private pendingUpdate: PendingHwUpdate = {};
  private loopDonePromise: Promise<void> | null = null;

  get isConnected(): boolean {
    return this.rtl !== null;
  }

  get deviceLabel(): string {
    if (!this.usbDevice) return 'Disconnected';
    const base = [this.usbDevice.manufacturerName, this.usbDevice.productName]
      .filter(Boolean)
      .join(' ')
      .trim();
    return base || 'RTL2832U / R820T2 USB';
  }

  async connectAndConfigure(
    centerFreqHz: number,
    sampleRateHz: number,
    gainDb: number | null,
    ppm = 0,
  ): Promise<UsbConnectionDetails> {
    const cap = checkWebUsbSupport();
    if (!cap.supported) {
      throw new Error(cap.reason ?? 'WebUSB unavailable.');
    }

    await this.disconnect();

    const usbApi = (navigator as NavigatorWithUsb).usb;
    if (!usbApi) {
      throw new Error('WebUSB API is not exposed by this browser.');
    }

    let selected: WebUsbDevice;
    try {
      selected = await usbApi.requestDevice({ filters: RTL_SDR_USB_FILTERS });
    } catch (err) {
      throw new Error(formatUsbDiagnosticError(err));
    }

    try {
      if (!selected.opened) {
        await selected.open();
      }
      const rtl = await RTL2832U.open(selected);
      const actualSampleRateHz = await rtl.setSampleRate(sampleRateHz);
      if (ppm !== 0) {
        await rtl.setFrequencyCorrection(ppm);
      }
      const actualCenterFreqHz = await rtl.setCenterFrequency(centerFreqHz);
      await rtl.setGain(gainDb);
      await rtl.resetBuffer();

      this.usbDevice = selected;
      this.rtl = rtl;
      return {
        deviceLabel: this.deviceLabel,
        actualCenterFreqHz,
        actualSampleRateHz,
      };
    } catch (err) {
      await selected.close().catch(() => {});
      this.usbDevice = null;
      this.rtl = null;
      throw new Error(formatUsbDiagnosticError(err));
    }
  }

  /**
   * Queue hardware parameter changes so they execute safely between bulk USB reads.
   */
  queueConfigUpdate(update: PendingHwUpdate): void {
    this.pendingUpdate = { ...this.pendingUpdate, ...update };
  }

  startLoop(
    onPacket: (iqUint8: Uint8Array, tunedFreqHz: number) => void,
    onHardwareSync: (actualFreqHz: number, actualRateHz: number) => void,
    onError: (msg: string) => void,
  ): void {
    if (!this.rtl) return;
    this.streaming = true;

    const pump = async () => {
      let lastFreq = 0;
      let lastRate = 0;
      while (this.streaming && this.rtl) {
        // Apply any queued retuning / gain / sample rate updates before next read
        const pending = this.pendingUpdate;
        if (
          pending.sampleRateHz !== undefined ||
          pending.centerFreqHz !== undefined ||
          pending.gainDb !== undefined ||
          pending.ppm !== undefined
        ) {
          this.pendingUpdate = {};
          if (pending.ppm !== undefined) {
            await this.rtl.setFrequencyCorrection(pending.ppm);
          }
          if (pending.sampleRateHz !== undefined) {
            lastRate = await this.rtl.setSampleRate(pending.sampleRateHz);
          }
          if (pending.centerFreqHz !== undefined) {
            lastFreq = await this.rtl.setCenterFrequency(pending.centerFreqHz);
          }
          if (pending.gainDb !== undefined) {
            await this.rtl.setGain(pending.gainDb);
          }
          if (pending.sampleRateHz !== undefined || pending.centerFreqHz !== undefined) {
            await this.rtl.resetBuffer();
            if (lastFreq > 0 || lastRate > 0) {
              onHardwareSync(lastFreq, lastRate);
            }
          }
        }

        // Read 8192 complex I/Q pairs (16384 uint8 bytes = ~8 ms @ 1.024 MSPS)
        const block = await this.rtl.readSamples(8192);
        if (!this.streaming) break;
        const bytes = new Uint8Array(block.data);
        if (bytes.length >= 2048) {
          onPacket(bytes, block.frequency);
        }
      }
    };

    this.loopDonePromise = pump().catch((err: unknown) => {
      if (this.streaming) {
        this.streaming = false;
        onError(formatUsbDiagnosticError(err));
      }
    });
  }

  async disconnect(): Promise<void> {
    this.streaming = false;
    this.pendingUpdate = {};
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
  }
}
