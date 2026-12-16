# `rtl_sdr_local` — Native Receive-Only RTL-SDR Service

This service owns a physical RTL-SDR USB dongle natively via `pyrtlsdr` + `librtlsdr` (no WebUSB or browser driver access) and streams genuine binary I/Q frames over `127.0.0.1:8765` to the Communication Systems Simulator.

## 1. Windows Setup
1. Install the WinUSB driver on Interface 0 of your RTL-SDR dongle using Zadig (`https://zadig.akeo.ie/`).
2. Download the Windows `librtlsdr` binaries (`rtlsdr.dll`, `libusb-1.0.dll`) and place them on your `PATH` or inside this folder.
3. Run:
   ```bat
   start_windows.bat
   ```
4. Copy the printed **Pairing Token** into the simulator's **LIVE RTL-SDR** connection panel.
5. Stop cleanly using `Ctrl+C` or `stop_windows.bat`.

## 2. Linux Setup
```bash
sudo apt-get install -y rtl-sdr librtlsdr-dev python3-venv
# Optional udev rule so non-root users can open the RTL-SDR:
# echo 'SUBSYSTEM=="usb", ATTRS{idVendor}=="0bda", ATTRS{idProduct}=="2838", MODE="0666"' | sudo tee /etc/udev/rules.d/20-rtlsdr.rules
# sudo udevadm control --reload-rules && sudo udevadm trigger

cd rtl_sdr_local
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python3 sdr_service.py
```

## 3. Diagnostic Utilities
- `python3 detect_devices.py` — List connected RTL-SDR dongles.
- `python3 device_info.py --index 0` — Query actual tuner type & supported gains.
- `python3 health_check.py` — Check whether `http://127.0.0.1:8765/health` is alive.

## 4. API & Binary Protocol (`IQB2`)
Strictly bound to `127.0.0.1` with Host validation, Origin allowlisting, and per-session pairing token (`X-SDR-Token` on `POST` routes, `?token=` on `/ws/iq`):
- `GET /health`
- `GET /devices`
- `GET /devices/capabilities`
- `POST /device/select` (`{ "index": 0 }`)
- `POST /configure` (`{ "centerFreqHz", "sampleRateHz", "gainDb", "autoAgc", "ppm", "directSampling" }`)
- `POST /stream/start`
- `POST /stream/stop`
- `GET /ws/iq` (40-byte little-endian `IQB2` header + raw `uint8` interleaved `[I, Q, ...]`)

Header layout (`<4sHHIIQIIII`, 40 bytes):
`magic("IQB2"), version(2), sample_format(1=uint8_IQ), seq, flags, center_freq_hz, sample_rate_hz, chunk_samples, config_id, dropped_total`

Flags: `bit0=dropped/overflow`, `bit1=direct_sampling`, `bit2=clipping`, `bit3=config_changed`.

## 5. Hosted Preview vs Local Frontend
HTTPS hosted previews (such as Google AI Studio Preview) may block `http://127.0.0.1` / `ws://127.0.0.1` calls due to browser **mixed-content** or **Private Network Access** policies. When that happens:
- Run the simulator locally (`npm run dev` on `http://localhost:3000`) alongside `rtl_sdr_local/sdr_service.py` for genuine live hardware access.
- **Recorded GNU Radio FM I/Q** mode works directly in both hosted Preview and local dev without hardware.

## 6. Troubleshooting
- **Device busy / open error**: Close SDR#, GQRX, CubicSDR, or GNU Radio using the dongle, then re-run `detect_devices.py`.
- **Origin rejected**: Pass `--allow-origin https://your-origin.example` when starting `sdr_service.py` or add it to `config.json`.
- **Driver adjusted gain/rate**: Check `capabilities.adjustments` — R820T/R820T2 tuners only accept discrete gain steps and standard sample-rate bands (`225001..300000` or `900001..3200000` Hz).
