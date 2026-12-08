# Local RTL-SDR Bridge (`ws://127.0.0.1:8765`)

The **Local RTL-SDR Bridge** lets you stream real hardware I/Q samples from a physical RTL2832U USB dongle into the browser simulator even when:
- the simulator is running inside an embedded iframe whose host `Permissions-Policy` blocks direct WebUSB, or
- your browser/OS blocks WebUSB interface claiming.

The bridge is **strictly receive-only**, binds only to `127.0.0.1` (localhost), checks the WebSocket `Origin` header, and enforces a local pairing token.

---

## Supported Hardware

- **Demodulator chip:** Realtek **RTL2832U**
- **Tuners:** **R820T / R820T2 / R828D / R860 / E4000** (e.g., RTL-SDR Blog V3/V4, Nooelec NESDR SMArt)
- **Nominal tuner tuning range:** ~24 MHz to ~1766 MHz (with direct Q-branch sampling below 24 MHz down to ~500 kHz on compatible hardware such as RTL-SDR Blog V3/V4)
- **Valid hardware sample rates:** `225,001–300,000` Hz or `900,001–3,200,000` Hz (recommended: `1,024,000` or `2,048,000` SPS)

---

## Installation

### 1. Python environment
Python 3.10+ is recommended:

```bash
cd rtl-sdr-bridge
python -m venv .venv
# Linux / macOS:
source .venv/bin/activate
# Windows PowerShell:
# .\.venv\Scripts\Activate.ps1

pip install -r requirements.txt
```

### 2. OS RTL-SDR drivers (`librtlsdr`)

#### Windows
1. Plug in the RTL-SDR USB dongle.
2. Install the **WinUSB** driver on **Bulk-In, Interface (Interface 0)** using **Zadig** (do not replace Interface 1 / HID if present, though Interface 0 is required).
3. Download official prebuilt Windows `librtlsdr` (`rtlsdr.dll` + `libusb-1.0.dll` matching your Python architecture, usually 64-bit) and add that folder to your Windows `PATH` (or place the DLLs alongside `bridge_server.py`).

#### Linux (Ubuntu / Debian)
```bash
sudo apt update && sudo apt install -y rtl-sdr librtlsdr-dev
```
If the Linux kernel DVB-T TV driver claims the dongle (`usb_claim_interface` error), unload it and blacklist it:
```bash
sudo rmmod dvb_usb_rtl28xxu rtl2832
echo 'blacklist dvb_usb_rtl28xxu' | sudo tee /etc/modprobe.d/blacklist-rtlsdr.conf
```
Ensure udev permissions allow non-root access (replug dongle afterward).

#### macOS (Homebrew)
```bash
brew install librtlsdr
```

---

## Starting & Stopping the Bridge

Start the bridge from `/rtl-sdr-bridge`:

```bash
python bridge_server.py
```

If you are opening the simulator from a custom HTTPS origin (not `http://localhost:3000`), add your origin to the allowlist:

```bash
python bridge_server.py --allow-origin https://your-simulator-host.example
```

Optional flags:
- `--port 8765` (default `8765`)
- `--device 0` (select dongle index `#0`, `#1`, ...)
- `--token my-local-token` (if omitted, a secure random pairing token is generated and printed on startup)

To connect in the simulator:
1. Select **LIVE RTL-SDR** mode.
2. Choose transport **B. Local RTL-SDR Bridge**.
3. Copy the **Pairing token** printed by `bridge_server.py` into the Bridge Token field and click **Connect Local Bridge**.

To stop the bridge: click **Disconnect Bridge** in the UI or press `Ctrl+C` in the terminal.

---

## Troubleshooting

- **"Origin '...' is not in bridge allowlist" (HTTP 403):** Restart `bridge_server.py` with `--allow-origin <exact-browser-origin>`.
- **"pyrtlsdr / librtlsdr could not be loaded":** Verify `librtlsdr` (`rtlsdr.dll` on Windows, `librtlsdr.so` on Linux, `librtlsdr.dylib` on macOS) is installed and matches 64-bit Python.
- **"usb_open error -12" / interface claimed:** Run Zadig (Windows WinUSB on Interface 0) or `sudo rmmod dvb_usb_rtl28xxu` (Linux).
- **Stream drops / overflows shown in UI:** Reduce sample rate from `2.4 MSPS` to `1.024 MSPS` or close heavy background tabs.
