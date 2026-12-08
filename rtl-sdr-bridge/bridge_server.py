#!/usr/bin/env python3
"""
Receive-Only Local RTL-SDR WebSocket Bridge Server
--------------------------------------------------
Streams real RTL2832U raw interleaved 8-bit unsigned I/Q samples over localhost
(ws://127.0.0.1:8765) when browser direct WebUSB access is blocked by iframe
Permissions-Policy or OS driver constraints.

Security guarantees:
- Binds strictly to 127.0.0.1 (never exposed on external interfaces).
- Enforces WebSocket Origin header allowlisting.
- Requires a per-session pairing token on connection / auth handshake.
- Strictly receive-only: no transmit control paths exist.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import secrets
import struct
import sys
import time
from typing import Any, Optional
from urllib.parse import parse_qs, urlparse

try:
    import websockets
    from websockets.http11 import Response
    from websockets.datastructures import Headers
except ImportError:
    print(
        "ERROR: 'websockets' package not found. Install dependencies with:\n"
        "  pip install -r requirements.txt",
        file=sys.stderr,
    )
    sys.exit(1)

try:
    from rtlsdr import RtlSdr
except Exception as import_err:  # pragma: no cover - runtime hardware environment
    RtlSdr = None  # type: ignore[assignment,misc]
    PYRTLSDR_IMPORT_ERROR = str(import_err)
else:
    PYRTLSDR_IMPORT_ERROR = ""

FRAME_MAGIC = b"IQB1"
HEADER_STRUCT = struct.Struct("<4sIIQII")  # 28 bytes: magic, seq, flags, center_hz, rate_hz, dropped_total
DEFAULT_CHUNK_COMPLEX = 8192  # 16,384 uint8 bytes per packet

DEFAULT_ALLOWED_ORIGINS = {
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "https://localhost:3000",
    "https://127.0.0.1:3000",
    "https://aistudio.google.com",
}

R820T_FALLBACK_GAINS_DB = [
    0.0, 0.9, 1.4, 2.7, 3.7, 7.7, 8.7, 12.5, 14.4, 15.7,
    16.6, 19.7, 20.7, 22.9, 25.4, 28.0, 29.7, 32.8, 33.8, 36.4,
    37.2, 38.6, 40.2, 42.1, 43.4, 43.9, 44.5, 48.0, 49.6,
]


def is_origin_allowed(origin: Optional[str], allowed_origins: set[str]) -> bool:
    if not origin:
        return False
    clean = origin.strip().rstrip("/")
    if clean in allowed_origins:
        return True
    parsed = urlparse(clean)
    if parsed.scheme in ("http", "https") and parsed.hostname in ("localhost", "127.0.0.1"):
        return True
    # Allow user-specified wildcard prefixes such as *.usercontent.goog or *.run.app if passed explicitly
    for pattern in allowed_origins:
        if pattern.startswith("*.") and parsed.hostname:
            suffix = pattern[1:]  # ".example.com"
            if parsed.hostname.endswith(suffix) and parsed.scheme == "https":
                return True
    return False


def validate_sample_rate(rate_hz: int) -> bool:
    return (225_001 <= rate_hz <= 300_000) or (900_001 <= rate_hz <= 3_200_000)


class RtlSdrHardwareController:
    def __init__(self, device_index: int = 0) -> None:
        self.device_index = device_index
        self.sdr: Optional[Any] = None
        self.streaming = False
        self.center_freq_hz = 98_100_000
        self.sample_rate_hz = 1_024_000
        self.gain_db: Optional[float] = 28.0
        self.auto_agc = False
        self.ppm = 0
        self.direct_sampling = 0
        self.tuner_name = "Unknown"
        self.supported_gains_db: list[float] = list(R820T_FALLBACK_GAINS_DB)
        self.seq = 0
        self.dropped_frames = 0
        self.frame_queue: asyncio.Queue[bytes] = asyncio.Queue(maxsize=4)
        self._reader_task: Optional[asyncio.Task[None]] = None

    def open_device(self) -> dict[str, Any]:
        if RtlSdr is None:
            raise RuntimeError(
                "pyrtlsdr / librtlsdr could not be loaded: "
                f"{PYRTLSDR_IMPORT_ERROR}. Install librtlsdr & WinUSB/udev drivers (see README.md)."
            )
        if self.sdr is not None:
            return self.get_capabilities()
        try:
            sdr = RtlSdr(device_index=self.device_index)
        except Exception as exc:
            raise RuntimeError(f"Could not open RTL-SDR dongle #{self.device_index}: {exc}") from exc

        self.sdr = sdr
        try:
            tuner_type = sdr.get_tuner_type()
            self.tuner_name = str(tuner_type) if tuner_type is not None else "RTL2832U"
        except Exception:
            self.tuner_name = "RTL2832U / R820T2"

        try:
            gains = sdr.valid_gains_db
            if gains and len(gains) > 0:
                self.supported_gains_db = [round(float(g), 1) for g in gains]
        except Exception:
            self.supported_gains_db = list(R820T_FALLBACK_GAINS_DB)

        self.apply_config(
            center_freq_hz=self.center_freq_hz,
            sample_rate_hz=self.sample_rate_hz,
            gain_db=self.gain_db,
            auto_agc=self.auto_agc,
            ppm=self.ppm,
            direct_sampling=self.direct_sampling,
        )
        return self.get_capabilities()

    def apply_config(
        self,
        *,
        center_freq_hz: Optional[int] = None,
        sample_rate_hz: Optional[int] = None,
        gain_db: Optional[float] = None,
        auto_agc: Optional[bool] = None,
        ppm: Optional[int] = None,
        direct_sampling: Optional[int] = None,
    ) -> dict[str, Any]:
        if self.sdr is None:
            raise RuntimeError("RTL-SDR hardware is not opened.")

        if sample_rate_hz is not None:
            rate = int(sample_rate_hz)
            if not validate_sample_rate(rate):
                raise ValueError(
                    f"Unsupported RTL-SDR sample rate {rate} Hz. Valid ranges: 225001-300000 or 900001-3200000 Hz."
                )
            self.sdr.sample_rate = rate
            self.sample_rate_hz = int(self.sdr.sample_rate)

        if ppm is not None:
            clamped_ppm = max(-150, min(150, int(ppm)))
            self.sdr.freq_correction = clamped_ppm
            self.ppm = clamped_ppm

        if direct_sampling is not None and direct_sampling in (0, 1, 2):
            self.sdr.set_direct_sampling(direct_sampling)
            self.direct_sampling = direct_sampling

        if center_freq_hz is not None:
            freq = int(center_freq_hz)
            if freq < 500_000 or freq > 1_766_000_000:
                raise ValueError(f"Center frequency {freq} Hz is outside RTL-SDR tuning bounds.")
            if freq < 24_000_000 and self.direct_sampling == 0:
                # Automatically enable Q-branch direct sampling for HF/MF if requested
                try:
                    self.sdr.set_direct_sampling(2)
                    self.direct_sampling = 2
                except Exception:
                    pass
            elif freq >= 24_000_000 and self.direct_sampling != 0:
                try:
                    self.sdr.set_direct_sampling(0)
                    self.direct_sampling = 0
                except Exception:
                    pass
            self.sdr.center_freq = freq
            self.center_freq_hz = int(self.sdr.center_freq)

        if auto_agc is not None:
            self.auto_agc = bool(auto_agc)
        if gain_db is not None:
            self.gain_db = float(gain_db)

        if self.auto_agc:
            self.sdr.gain = "auto"
        elif self.gain_db is not None:
            # Snap to nearest valid discrete hardware gain
            nearest = min(self.supported_gains_db, key=lambda g: abs(g - self.gain_db))
            self.sdr.gain = nearest
            self.gain_db = nearest

        return self.get_capabilities()

    def get_capabilities(self) -> dict[str, Any]:
        return {
            "connected": self.sdr is not None,
            "streaming": self.streaming,
            "deviceIndex": self.device_index,
            "deviceLabel": f"RTL-SDR Bridge (#{self.device_index} · {self.tuner_name})",
            "tunerName": self.tuner_name,
            "minFreqHz": 500_000 if self.direct_sampling else 24_000_000,
            "maxFreqHz": 1_766_000_000,
            "tunerMinFreqHz": 24_000_000,
            "directSampling": self.direct_sampling,
            "centerFreqHz": self.center_freq_hz,
            "sampleRateHz": self.sample_rate_hz,
            "gainDb": self.gain_db,
            "autoAgc": self.auto_agc,
            "ppm": self.ppm,
            "supportedGainsDb": self.supported_gains_db,
            "droppedFrames": self.dropped_frames,
            "receiveOnly": True,
        }

    async def start_streaming(self, on_error: Any) -> None:
        if self.sdr is None:
            self.open_device()
        if self.streaming:
            return
        self.streaming = True
        self.seq = 0
        self.dropped_frames = 0
        while not self.frame_queue.empty():
            try:
                self.frame_queue.get_nowait()
            except asyncio.QueueEmpty:
                break
        loop = asyncio.get_running_loop()
        self._reader_task = asyncio.create_task(self._read_loop(loop, on_error))

    async def _read_loop(self, loop: asyncio.AbstractEventLoop, on_error: Any) -> None:
        assert self.sdr is not None
        num_bytes = DEFAULT_CHUNK_COMPLEX * 2
        while self.streaming and self.sdr is not None:
            try:
                raw_bytes = await loop.run_in_executor(None, self.sdr.read_bytes, num_bytes)
                if not self.streaming:
                    break
                payload = bytes(raw_bytes)
                if len(payload) < 256:
                    continue
                self.seq += 1
                clip_warn = 1 if (payload.count(0) + payload.count(255)) > len(payload) * 0.01 else 0
                overflow = 0
                if self.frame_queue.full():
                    try:
                        self.frame_queue.get_nowait()
                        self.dropped_frames += 1
                        overflow = 1
                    except asyncio.QueueEmpty:
                        pass
                flags = overflow | ((1 if self.direct_sampling else 0) << 1) | (clip_warn << 2)
                header = HEADER_STRUCT.pack(
                    FRAME_MAGIC,
                    self.seq,
                    flags,
                    int(self.center_freq_hz),
                    int(self.sample_rate_hz),
                    int(self.dropped_frames),
                )
                self.frame_queue.put_nowait(header + payload)
            except Exception as exc:
                if self.streaming:
                    self.streaming = False
                    await on_error(f"RTL-SDR USB read error: {exc}")
                break

    async def stop_streaming(self) -> None:
        self.streaming = False
        if self._reader_task is not None:
            self._reader_task.cancel()
            try:
                await self._reader_task
            except (asyncio.CancelledError, Exception):
                pass
            self._reader_task = None

    async def close_device(self) -> None:
        await self.stop_streaming()
        if self.sdr is not None:
            try:
                self.sdr.close()
            except Exception:
                pass
            self.sdr = None


async def handle_client(
    websocket: Any,
    *,
    token: str,
    device_index: int,
) -> None:
    controller = RtlSdrHardwareController(device_index=device_index)
    authenticated = False

    # Allow query parameter ?token=... for initial check if desired
    req_path = getattr(websocket, "request", None)
    path_str = req_path.path if req_path is not None else getattr(websocket, "path", "/")
    query = parse_qs(urlparse(path_str).query)
    if query.get("token", [""])[0] == token:
        authenticated = True

    async def send_json(obj: dict[str, Any]) -> None:
        try:
            await websocket.send(json.dumps(obj))
        except Exception:
            pass

    async def send_error(code: str, message: str) -> None:
        await send_json({"type": "error", "code": code, "message": message})

    async def sender_loop() -> None:
        while True:
            frame = await controller.frame_queue.get()
            await websocket.send(frame)

    sender_task: Optional[asyncio.Task[None]] = None

    try:
        await send_json({
            "type": "hello",
            "protocol": "rtl-sdr-bridge-v1",
            "authRequired": not authenticated,
            "receiveOnly": True,
            "pyrtlsdrAvailable": RtlSdr is not None,
        })

        if authenticated:
            sender_task = asyncio.create_task(sender_loop())

        async for raw_msg in websocket:
            if not isinstance(raw_msg, str):
                await send_error("UNSUPPORTED_FRAME", "Bridge accepts JSON control commands only (receive-only mode).")
                continue
            try:
                cmd = json.loads(raw_msg)
            except json.JSONDecodeError:
                await send_error("BAD_JSON", "Invalid JSON command.")
                continue

            cmd_type = str(cmd.get("type", "")).lower()

            if not authenticated:
                if cmd_type == "auth" and cmd.get("token") == token:
                    authenticated = True
                    sender_task = asyncio.create_task(sender_loop())
                    await send_json({"type": "auth_ok", "capabilities": controller.get_capabilities()})
                    continue
                await send_error("AUTH_REQUIRED", "Valid session pairing token required.")
                await websocket.close(code=4001, reason="Authentication required")
                return

            try:
                if cmd_type == "start":
                    if "centerFreqHz" in cmd:
                        controller.center_freq_hz = int(cmd["centerFreqHz"])
                    if "sampleRateHz" in cmd:
                        controller.sample_rate_hz = int(cmd["sampleRateHz"])
                    if "gainDb" in cmd and cmd["gainDb"] is not None:
                        controller.gain_db = float(cmd["gainDb"])
                    if "autoAgc" in cmd:
                        controller.auto_agc = bool(cmd["autoAgc"])
                    if "ppm" in cmd:
                        controller.ppm = int(cmd["ppm"])

                    caps = controller.open_device()
                    await controller.start_streaming(lambda m: send_error("STREAM_ERROR", m))
                    await send_json({"type": "status", "state": "STREAMING", "capabilities": controller.get_capabilities() or caps})

                elif cmd_type == "stop":
                    await controller.stop_streaming()
                    await send_json({"type": "status", "state": "CONNECTED", "capabilities": controller.get_capabilities()})

                elif cmd_type == "disconnect":
                    await controller.close_device()
                    await send_json({"type": "status", "state": "DISCONNECTED", "capabilities": controller.get_capabilities()})

                elif cmd_type == "set_freq":
                    caps = controller.apply_config(center_freq_hz=int(cmd["centerFreqHz"]))
                    await send_json({"type": "status", "capabilities": caps})

                elif cmd_type == "set_rate":
                    caps = controller.apply_config(sample_rate_hz=int(cmd["sampleRateHz"]))
                    await send_json({"type": "status", "capabilities": caps})

                elif cmd_type == "set_gain":
                    gain_val = cmd.get("gainDb")
                    caps = controller.apply_config(
                        gain_db=None if gain_val is None else float(gain_val),
                        auto_agc=(gain_val is None),
                    )
                    await send_json({"type": "status", "capabilities": caps})

                elif cmd_type == "set_agc":
                    caps = controller.apply_config(auto_agc=bool(cmd.get("enabled", False)))
                    await send_json({"type": "status", "capabilities": caps})

                elif cmd_type == "set_ppm":
                    caps = controller.apply_config(ppm=int(cmd.get("ppm", 0)))
                    await send_json({"type": "status", "capabilities": caps})

                elif cmd_type == "set_direct_sampling":
                    caps = controller.apply_config(direct_sampling=int(cmd.get("mode", 0)))
                    await send_json({"type": "status", "capabilities": caps})

                elif cmd_type == "status":
                    await send_json({"type": "status", "capabilities": controller.get_capabilities()})

                else:
                    await send_error("UNKNOWN_COMMAND", f"Unsupported receive-only command: '{cmd_type}'")

            except Exception as exc:
                await send_error("HARDWARE_ERROR", str(exc))

    finally:
        if sender_task is not None:
            sender_task.cancel()
        await controller.close_device()


async def run_server(port: int, token: str, device_index: int, allowed_origins: set[str]) -> None:
    def process_request(connection: Any, request: Any) -> Optional[Response]:
        origin = request.headers.get("Origin")
        if not is_origin_allowed(origin, allowed_origins):
            return Response(
                403,
                "Forbidden",
                Headers([("Content-Type", "text/plain")]),
                f"Origin '{origin}' is not in bridge allowlist.\n".encode("utf-8"),
            )
        return None

    print("=" * 68)
    print("RTL-SDR Receive-Only Local WebSocket Bridge")
    print(f"  Bind address   : ws://127.0.0.1:{port}")
    print(f"  Device index   : #{device_index}")
    print(f"  Pairing token  : {token}")
    print(f"  Allowed origins: {', '.join(sorted(allowed_origins))}")
    print(f"  Hardware lib   : {'READY (pyrtlsdr loaded)' if RtlSdr is not None else 'MISSING (' + PYRTLSDR_IMPORT_ERROR + ')'}")
    print("=" * 68)
    print("Paste the pairing token above into the RTL-SDR Bridge panel in the browser.")

    async with websockets.serve(
        lambda ws: handle_client(ws, token=token, device_index=device_index),
        host="127.0.0.1",
        port=port,
        process_request=process_request,
        max_size=1_048_576,
    ):
        await asyncio.Future()


def main() -> None:
    parser = argparse.ArgumentParser(description="Receive-only RTL-SDR local WebSocket bridge")
    parser.add_argument("--port", type=int, default=8765, help="Localhost port (default: 8765)")
    parser.add_argument("--device", type=int, default=0, help="RTL-SDR dongle index (default: 0)")
    parser.add_argument(
        "--token",
        type=str,
        default=os.environ.get("RTLSDR_BRIDGE_TOKEN", ""),
        help="Session pairing token (auto-generated if omitted)",
    )
    parser.add_argument(
        "--allow-origin",
        action="append",
        default=[],
        help="Additional allowed WebSocket Origin (repeatable, e.g. https://my-app.run.app)",
    )
    args = parser.parse_args()

    token = args.token.strip() or secrets.token_urlsafe(16)
    origins = set(DEFAULT_ALLOWED_ORIGINS)
    for item in args.allow_origin:
        for part in item.split(","):
            if part.strip():
                origins.add(part.strip().rstrip("/"))

    try:
        asyncio.run(run_server(args.port, token, args.device, origins))
    except KeyboardInterrupt:
        print("\nBridge server stopped.")


if __name__ == "__main__":
    main()
