#!/usr/bin/env python3
"""
Local Native Receive-Only RTL-SDR Hardware Service
--------------------------------------------------
Owns the physical RTL-SDR dongle natively via pyrtlsdr/librtlsdr (NO WebUSB)
and streams genuine binary I/Q frames over localhost (127.0.0.1) to the
Communication Systems Simulator browser DSP Web Worker.

REST endpoints:
  GET  /health
  GET  /devices
  GET  /devices/capabilities
  POST /device/select
  POST /configure
  POST /stream/start
  POST /stream/stop

Binary WebSocket stream:
  GET  /ws/iq   (IQB2 40-byte little-endian header + raw uint8 interleaved I/Q)

Security safeguards:
  - Binds strictly to 127.0.0.1 (refuses non-loopback bind addresses).
  - Strict Host header check (127.0.0.1 / localhost only).
  - Strict Origin allowlisting for browser REST & WebSocket requests.
  - Per-session pairing token printed to stdout for mutating/stream actions.
  - Strictly receive-only; no TX control paths exist.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import secrets
import signal
import struct
import sys
import threading
import time
from pathlib import Path
from typing import Any, Optional
from urllib.parse import urlparse

try:
    from aiohttp import web, WSMsgType
except ImportError:
    print(
        "ERROR: 'aiohttp' is required. Install dependencies inside rtl_sdr_local:\n"
        "  pip install -r requirements.txt",
        file=sys.stderr,
    )
    sys.exit(1)

try:
    from rtlsdr import RtlSdr
    from rtlsdr import librtlsdr
except Exception as import_err:  # pragma: no cover - hardware library optional in CI
    RtlSdr = None  # type: ignore[assignment,misc]
    librtlsdr = None  # type: ignore[assignment]
    PYRTLSDR_IMPORT_ERROR = str(import_err)
else:
    PYRTLSDR_IMPORT_ERROR = ""

# IQB2 40-byte little-endian header:
#   4s magic ("IQB2")
#   H  version (2)
#   H  sample_format (1 = uint8_interleaved_IQ, 2 = complex_float32_le_IQ)
#   I  seq
#   I  flags (bit0=overflow/dropped, bit1=direct_sampling, bit2=clipping, bit3=config_changed)
#   Q  center_freq_hz (uint64)
#   I  sample_rate_hz (uint32)
#   I  chunk_samples (complex sample count)
#   I  config_id (uint32 incremented on every successful configure)
#   I  dropped_total (uint32)
FRAME_MAGIC = b"IQB2"
FRAME_VERSION = 2
SAMPLE_FMT_UINT8_IQ = 1
HEADER_STRUCT = struct.Struct("<4sHHIIQIIII")
assert HEADER_STRUCT.size == 40

CONFIG_PATH = Path(__file__).resolve().parent / "config.json"

DEFAULT_CONFIG: dict[str, Any] = {
    "host": "127.0.0.1",
    "port": 8765,
    "allowed_origins": [
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "https://localhost:3000",
        "https://127.0.0.1:3000",
        "https://aistudio.google.com",
    ],
    "default_profile": {
        "center_freq_hz": 102_100_000,
        "sample_rate_hz": 2_400_000,
        "gain_db": 35.0,
        "auto_agc": False,
        "ppm": 0,
        "direct_sampling": 0,
    },
    "stream": {
        "chunk_complex_samples": 16384,
        "queue_max_chunks": 8,
    },
}


def load_config(path: Path) -> dict[str, Any]:
    if not path.exists():
        return json.loads(json.dumps(DEFAULT_CONFIG))
    with path.open("r", encoding="utf-8") as fh:
        data = json.load(fh)
    merged = json.loads(json.dumps(DEFAULT_CONFIG))
    for k in ("host", "port", "allowed_origins"):
        if k in data:
            merged[k] = data[k]
    if isinstance(data.get("default_profile"), dict):
        merged["default_profile"].update(data["default_profile"])
    if isinstance(data.get("stream"), dict):
        merged["stream"].update(data["stream"])
    return merged


def is_valid_host(host_header: Optional[str]) -> bool:
    if not host_header:
        return False
    host = host_header.split(":")[0].strip().lower()
    return host in ("127.0.0.1", "localhost")


def is_origin_allowed(origin: Optional[str], allowed: set[str]) -> bool:
    if not origin:
        # Allow local CLI tools (no Origin header) only on read-only checks
        return False
    clean = origin.strip().rstrip("/")
    if clean in allowed:
        return True
    parsed = urlparse(clean)
    if parsed.scheme in ("http", "https") and parsed.hostname in ("localhost", "127.0.0.1"):
        return True
    for pat in allowed:
        if pat.startswith("*.") and parsed.hostname and parsed.scheme == "https":
            if parsed.hostname.endswith(pat[1:]):
                return True
    return False


def is_valid_rtl_rate_hz(rate_hz: int) -> bool:
    return (225_001 <= rate_hz <= 300_000) or (900_001 <= rate_hz <= 3_200_000)


def enumerate_devices_sync() -> dict[str, Any]:
    if RtlSdr is None or librtlsdr is None:
        return {
            "libraryAvailable": False,
            "error": f"pyrtlsdr/librtlsdr unavailable: {PYRTLSDR_IMPORT_ERROR}",
            "devices": [],
        }
    try:
        count = int(librtlsdr.rtlsdr_get_device_count())
    except Exception as exc:
        return {
            "libraryAvailable": True,
            "error": f"Failed to enumerate RTL-SDR devices: {exc}",
            "devices": [],
        }
    devices: list[dict[str, Any]] = []
    for idx in range(count):
        try:
            name_raw = librtlsdr.rtlsdr_get_device_name(idx)
            name = name_raw.decode("utf-8", errors="replace") if isinstance(name_raw, (bytes, bytearray)) else str(name_raw)
        except Exception:
            name = f"RTL-SDR Device #{idx}"
        serial = ""
        try:
            serial_raw = RtlSdr.get_device_serial_addresses()[idx]
            serial = str(serial_raw)
        except Exception:
            serial = ""
        devices.append({
            "index": idx,
            "name": name,
            "serial": serial,
        })
    return {
        "libraryAvailable": True,
        "error": None,
        "devices": devices,
    }


def decode_tuner_name(sdr: Any) -> str:
    tuner_map = {
        0: "Unknown",
        1: "E4000",
        2: "FC0012",
        3: "FC0013",
        4: "FC2580",
        5: "R820T",
        6: "R828D",
    }
    try:
        t = sdr.get_tuner_type()
        if isinstance(t, int):
            return tuner_map.get(t, f"Tuner#{t}")
        return str(t)
    except Exception:
        return "Unknown"


def tuner_freq_range(tuner_name: str) -> tuple[int, int]:
    t = tuner_name.upper()
    if "E4000" in t:
        return (52_000_000, 2_200_000_000)
    if "FC0012" in t:
        return (22_000_000, 948_600_000)
    if "FC0013" in t:
        return (22_000_000, 1_100_000_000)
    if "R828D" in t:
        return (24_000_000, 1_766_000_000)
    return (24_000_000, 1_766_000_000)


class RtlSdrManager:
    def __init__(self, default_profile: dict[str, Any], chunk_complex: int, queue_max: int) -> None:
        self._lock = threading.RLock()
        self.default_profile = default_profile
        self.chunk_complex = max(2048, int(chunk_complex))
        self.queue_max = max(2, int(queue_max))

        self.selected_index: Optional[int] = None
        self.sdr: Optional[Any] = None
        self.tuner_name: str = "Not opened"
        self.device_label: str = "No device selected"
        self.supported_gains_db: list[float] = []
        self.min_freq_hz: int = 24_000_000
        self.max_freq_hz: int = 1_766_000_000
        self.supports_agc: bool = True

        self.center_freq_hz: int = int(default_profile["center_freq_hz"])
        self.sample_rate_hz: int = int(default_profile["sample_rate_hz"])
        self.gain_db: Optional[float] = float(default_profile["gain_db"])
        self.auto_agc: bool = bool(default_profile["auto_agc"])
        self.ppm: int = int(default_profile["ppm"])
        self.direct_sampling: int = int(default_profile.get("direct_sampling", 0))
        self.config_id: int = 1

        self.streaming: bool = False
        self._stop_event = threading.Event()
        self._reader_thread: Optional[threading.Thread] = None
        self._ws_clients: set[web.WebSocketResponse] = set()
        self._loop: Optional[asyncio.AbstractEventLoop] = None
        self._queue: Optional[asyncio.Queue[bytes]] = None

        self.seq: int = 0
        self.dropped_chunks: int = 0
        self.samples_read_total: int = 0
        self.bytes_streamed_total: int = 0
        self.last_error: Optional[str] = None
        self.last_chunk_at: float = 0.0
        self.stream_started_at: float = 0.0

    def attach_loop(self, loop: asyncio.AbstractEventLoop) -> None:
        self._loop = loop
        self._queue = asyncio.Queue(maxsize=self.queue_max)

    def select_and_open(self, device_index: int) -> dict[str, Any]:
        with self._lock:
            if RtlSdr is None:
                raise RuntimeError(
                    f"pyrtlsdr / librtlsdr could not be imported: {PYRTLSDR_IMPORT_ERROR}. "
                    "Install native librtlsdr + WinUSB/udev drivers first."
                )
            if self.streaming:
                self.stop_stream()
            if self.sdr is not None:
                self._close_locked()

            try:
                sdr = RtlSdr(device_index=int(device_index))
            except Exception as exc:
                self.last_error = f"Failed to open device #{device_index}: {exc}"
                raise RuntimeError(self.last_error) from exc

            self.sdr = sdr
            self.selected_index = int(device_index)
            self.tuner_name = decode_tuner_name(sdr)
            self.min_freq_hz, self.max_freq_hz = tuner_freq_range(self.tuner_name)

            try:
                name_raw = librtlsdr.rtlsdr_get_device_name(int(device_index))
                self.device_label = (
                    name_raw.decode("utf-8", errors="replace")
                    if isinstance(name_raw, (bytes, bytearray))
                    else str(name_raw)
                )
            except Exception:
                self.device_label = f"RTL-SDR #{device_index} ({self.tuner_name})"

            try:
                gains = sdr.valid_gains_db
                self.supported_gains_db = sorted([round(float(g), 1) for g in gains]) if gains else []
            except Exception:
                self.supported_gains_db = []

            self.last_error = None
            return self.configure(
                center_freq_hz=self.center_freq_hz,
                sample_rate_hz=self.sample_rate_hz,
                gain_db=self.gain_db,
                auto_agc=self.auto_agc,
                ppm=self.ppm,
                direct_sampling=self.direct_sampling,
            )

    def configure(
        self,
        *,
        center_freq_hz: Optional[int] = None,
        sample_rate_hz: Optional[int] = None,
        gain_db: Optional[float] = None,
        auto_agc: Optional[bool] = None,
        ppm: Optional[int] = None,
        direct_sampling: Optional[int] = None,
    ) -> dict[str, Any]:
        with self._lock:
            if self.sdr is None:
                raise RuntimeError("No RTL-SDR device is currently open. Call POST /device/select first.")
            adjustments: list[str] = []
            sdr = self.sdr

            if direct_sampling is not None:
                ds = int(direct_sampling)
                if ds not in (0, 1, 2):
                    raise ValueError("direct_sampling must be 0 (off), 1 (I), or 2 (Q).")
                try:
                    sdr.set_direct_sampling(ds)
                    self.direct_sampling = ds
                except Exception as exc:
                    adjustments.append(f"direct_sampling rejected: {exc}")

            if sample_rate_hz is not None:
                req_rate = int(sample_rate_hz)
                if not is_valid_rtl_rate_hz(req_rate):
                    raise ValueError(
                        f"Unsupported RTL-SDR sample rate {req_rate} Hz. Valid ranges: 225001..300000 or 900001..3200000 Hz."
                    )
                sdr.sample_rate = req_rate
                actual_rate = int(round(sdr.sample_rate))
                if actual_rate != req_rate:
                    adjustments.append(f"Driver adjusted sample rate from {req_rate} Hz to {actual_rate} Hz.")
                self.sample_rate_hz = actual_rate

            if ppm is not None:
                req_ppm = int(round(ppm))
                try:
                    sdr.freq_correction = req_ppm
                    actual_ppm = int(sdr.freq_correction)
                    if actual_ppm != req_ppm:
                        adjustments.append(f"Driver adjusted PPM from {req_ppm} to {actual_ppm}.")
                    self.ppm = actual_ppm
                except Exception as exc:
                    adjustments.append(f"PPM correction unavailable: {exc}")

            if center_freq_hz is not None:
                req_freq = int(center_freq_hz)
                if self.direct_sampling == 0 and (req_freq < self.min_freq_hz or req_freq > self.max_freq_hz):
                    raise ValueError(
                        f"Frequency {req_freq} Hz outside {self.tuner_name} tuner range ({self.min_freq_hz}..{self.max_freq_hz} Hz)."
                    )
                sdr.center_freq = req_freq
                actual_freq = int(round(sdr.center_freq))
                if actual_freq != req_freq:
                    adjustments.append(f"Driver tuned actual center frequency to {actual_freq} Hz.")
                self.center_freq_hz = actual_freq

            if auto_agc is not None:
                self.auto_agc = bool(auto_agc)
                try:
                    sdr.set_agc_mode(self.auto_agc)
                except Exception as exc:
                    self.supports_agc = False
                    adjustments.append(f"RTL2832 AGC mode not supported: {exc}")

            if auto_agc is True:
                try:
                    sdr.gain = "auto"
                    self.gain_db = None
                except Exception as exc:
                    adjustments.append(f"Tuner auto-gain failed: {exc}")
            elif gain_db is not None:
                req_gain = float(gain_db)
                if self.supported_gains_db:
                    nearest = min(self.supported_gains_db, key=lambda g: abs(g - req_gain))
                    if abs(nearest - req_gain) > 0.05:
                        adjustments.append(
                            f"Requested gain {req_gain:.1f} dB snapped to nearest supported gain {nearest:.1f} dB."
                        )
                    req_gain = nearest
                sdr.gain = req_gain
                try:
                    actual_gain = sdr.gain
                    self.gain_db = None if actual_gain == "auto" else round(float(actual_gain), 1)
                except Exception:
                    self.gain_db = req_gain

            self.config_id += 1
            caps = self.get_capabilities()
            caps["adjustments"] = adjustments
            return caps

    def get_capabilities(self) -> dict[str, Any]:
        with self._lock:
            opened = self.sdr is not None
            return {
                "deviceOpen": opened,
                "deviceIndex": self.selected_index,
                "deviceLabel": self.device_label,
                "tunerName": self.tuner_name,
                "minFreqHz": self.min_freq_hz,
                "maxFreqHz": self.max_freq_hz,
                "supportedSampleRatesHz": [240_000, 256_000, 1_024_000, 1_536_000, 2_048_000, 2_400_000, 2_560_000, 2_800_000, 3_200_000],
                "supportedGainsDb": self.supported_gains_db,
                "supportsAgc": self.supports_agc,
                "supportsDirectSampling": True,
                "actualCenterFreqHz": self.center_freq_hz if opened else None,
                "actualSampleRateHz": self.sample_rate_hz if opened else None,
                "actualGainDb": self.gain_db if opened else None,
                "autoAgcActive": self.auto_agc if opened else False,
                "ppm": self.ppm if opened else 0,
                "directSampling": self.direct_sampling if opened else 0,
                "streaming": self.streaming,
                "configId": self.config_id,
                "sampleFormat": "uint8_interleaved_IQ",
                "sampleFormatCode": SAMPLE_FMT_UINT8_IQ,
                "endianness": "little",
                "chunkComplexSamples": self.chunk_complex,
                "telemetry": {
                    "seq": self.seq,
                    "droppedChunks": self.dropped_chunks,
                    "samplesReadTotal": self.samples_read_total,
                    "bytesStreamedTotal": self.bytes_streamed_total,
                    "lastChunkAt": self.last_chunk_at,
                    "uptimeSec": (time.time() - self.stream_started_at) if self.streaming and self.stream_started_at > 0 else 0.0,
                },
                "lastError": self.last_error,
            }

    def start_stream(self) -> dict[str, Any]:
        with self._lock:
            if self.sdr is None:
                raise RuntimeError("No RTL-SDR device is open. Select a device first.")
            if self.streaming:
                return self.get_capabilities()
            self._stop_event.clear()
            self.streaming = True
            self.stream_started_at = time.time()
            self.seq = 0
            self.dropped_chunks = 0
            self.samples_read_total = 0
            self.bytes_streamed_total = 0
            self.last_error = None
            t = threading.Thread(target=self._reader_loop, name="rtlsdr-reader", daemon=True)
            self._reader_thread = t
            t.start()
            return self.get_capabilities()

    def _enqueue_frame(self, frame: bytes) -> None:
        if self._queue is None:
            return
        if self._queue.full():
            try:
                self._queue.get_nowait()
                self.dropped_chunks += 1
            except asyncio.QueueEmpty:
                pass
        try:
            self._queue.put_nowait(frame)
        except asyncio.QueueFull:
            self.dropped_chunks += 1

    def _reader_loop(self) -> None:
        raw_bytes_per_read = self.chunk_complex * 2
        prev_cfg_id = self.config_id
        while not self._stop_event.is_set():
            with self._lock:
                sdr = self.sdr
                if sdr is None or not self.streaming:
                    break
                freq_hz = self.center_freq_hz
                rate_hz = self.sample_rate_hz
                ds = self.direct_sampling
                cfg_id = self.config_id
            try:
                raw = sdr.read_bytes(raw_bytes_per_read)
            except Exception as exc:
                self.last_error = f"Hardware read error: {exc}"
                with self._lock:
                    self.streaming = False
                break
            if not raw:
                continue
            buf = bytes(raw)
            clipping = (0 in buf[:256]) or (255 in buf[:256])
            flags = 0
            if self.dropped_chunks > 0:
                flags |= 1
            if ds != 0:
                flags |= 2
            if clipping:
                flags |= 4
            if cfg_id != prev_cfg_id:
                flags |= 8
                prev_cfg_id = cfg_id
            self.seq += 1
            chunk_samples = len(buf) // 2
            self.samples_read_total += chunk_samples
            self.last_chunk_at = time.time()
            header = HEADER_STRUCT.pack(
                FRAME_MAGIC,
                FRAME_VERSION,
                SAMPLE_FMT_UINT8_IQ,
                self.seq,
                flags,
                int(freq_hz),
                int(rate_hz),
                int(chunk_samples),
                int(cfg_id),
                int(self.dropped_chunks),
            )
            frame = header + buf
            if self._loop is not None:
                self._loop.call_soon_threadsafe(self._enqueue_frame, frame)

    def stop_stream(self) -> dict[str, Any]:
        with self._lock:
            self.streaming = False
            self._stop_event.set()
            t = self._reader_thread
            self._reader_thread = None
        if t is not None and t.is_alive():
            t.join(timeout=1.5)
        return self.get_capabilities()

    def _close_locked(self) -> None:
        self.streaming = False
        self._stop_event.set()
        if self.sdr is not None:
            try:
                self.sdr.close()
            except Exception:
                pass
            self.sdr = None
            self.selected_index = None
            self.device_label = "Closed"
            self.tuner_name = "Not opened"

    def close(self) -> None:
        self.stop_stream()
        with self._lock:
            self._close_locked()


def make_app(config: dict[str, Any], pairing_token: Optional[str]) -> web.Application:
    allowed_origins = set(config.get("allowed_origins", []))
    mgr = RtlSdrManager(
        default_profile=config["default_profile"],
        chunk_complex=config["stream"]["chunk_complex_samples"],
        queue_max=config["stream"]["queue_max_chunks"],
    )

    @web.middleware
    async def security_middleware(request: web.Request, handler: Any) -> web.StreamResponse:
        if not is_valid_host(request.headers.get("Host")):
            return web.json_response({"error": "Invalid Host header. Loopback only."}, status=403)

        origin = request.headers.get("Origin")
        if origin is not None and not is_origin_allowed(origin, allowed_origins):
            return web.json_response({"error": f"Origin '{origin}' not allowed."}, status=403)

        if request.method == "OPTIONS":
            resp = web.Response(status=204)
            if origin and is_origin_allowed(origin, allowed_origins):
                resp.headers["Access-Control-Allow-Origin"] = origin
                resp.headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS"
                resp.headers["Access-Control-Allow-Headers"] = "Content-Type, X-SDR-Token"
                resp.headers["Vary"] = "Origin"
            return resp

        if request.method == "POST" and pairing_token:
            tok = request.headers.get("X-SDR-Token", "")
            if not secrets.compare_digest(tok, pairing_token):
                return web.json_response({"error": "Missing or invalid X-SDR-Token header."}, status=401)

        resp = await handler(request)
        if origin and is_origin_allowed(origin, allowed_origins):
            resp.headers["Access-Control-Allow-Origin"] = origin
            resp.headers["Vary"] = "Origin"
        return resp

    app = web.Application(middlewares=[security_middleware])
    app["mgr"] = mgr

    async def handle_health(_: web.Request) -> web.Response:
        return web.json_response({
            "status": "ok",
            "service": "rtl_sdr_local",
            "receiveOnly": True,
            "protocol": "IQB2",
            "tokenRequired": bool(pairing_token),
            "libraryAvailable": RtlSdr is not None,
            "libraryError": PYRTLSDR_IMPORT_ERROR or None,
            "deviceOpen": mgr.sdr is not None,
            "streaming": mgr.streaming,
        })

    async def handle_devices(_: web.Request) -> web.Response:
        return web.json_response(enumerate_devices_sync())

    async def handle_capabilities(_: web.Request) -> web.Response:
        return web.json_response(mgr.get_capabilities())

    async def handle_select_device(request: web.Request) -> web.Response:
        try:
            body = await request.json()
            idx = int(body.get("index", 0))
            caps = mgr.select_and_open(idx)
            return web.json_response(caps)
        except Exception as exc:
            return web.json_response({"error": str(exc)}, status=400)

    async def handle_configure(request: web.Request) -> web.Response:
        try:
            body = await request.json()
            caps = mgr.configure(
                center_freq_hz=body.get("centerFreqHz"),
                sample_rate_hz=body.get("sampleRateHz"),
                gain_db=body.get("gainDb"),
                auto_agc=body.get("autoAgc"),
                ppm=body.get("ppm"),
                direct_sampling=body.get("directSampling"),
            )
            return web.json_response(caps)
        except ValueError as exc:
            return web.json_response({"error": str(exc)}, status=422)
        except Exception as exc:
            return web.json_response({"error": str(exc)}, status=400)

    async def handle_stream_start(_: web.Request) -> web.Response:
        try:
            return web.json_response(mgr.start_stream())
        except Exception as exc:
            return web.json_response({"error": str(exc)}, status=400)

    async def handle_stream_stop(_: web.Request) -> web.Response:
        return web.json_response(mgr.stop_stream())

    async def handle_ws_iq(request: web.Request) -> web.WebSocketResponse:
        origin = request.headers.get("Origin")
        if origin is not None and not is_origin_allowed(origin, allowed_origins):
            raise web.HTTPForbidden(text="WebSocket origin rejected.")

        if pairing_token:
            tok = request.query.get("token", "")
            if not secrets.compare_digest(tok, pairing_token):
                raise web.HTTPUnauthorized(text="Missing or invalid pairing token.")

        ws = web.WebSocketResponse(max_msg_size=65536, heartbeat=15.0)
        await ws.prepare(request)
        mgr._ws_clients.add(ws)
        await ws.send_json({"type": "hello", "protocol": "IQB2", "capabilities": mgr.get_capabilities()})

        try:
            async for msg in ws:
                if msg.type == WSMsgType.TEXT:
                    try:
                        cmd = json.loads(msg.data)
                    except json.JSONDecodeError:
                        continue
                    action = cmd.get("type")
                    try:
                        if action == "start":
                            caps = mgr.start_stream()
                            await ws.send_json({"type": "status", "capabilities": caps})
                        elif action == "stop":
                            caps = mgr.stop_stream()
                            await ws.send_json({"type": "status", "capabilities": caps})
                        elif action == "configure":
                            caps = mgr.configure(
                                center_freq_hz=cmd.get("centerFreqHz"),
                                sample_rate_hz=cmd.get("sampleRateHz"),
                                gain_db=cmd.get("gainDb"),
                                auto_agc=cmd.get("autoAgc"),
                                ppm=cmd.get("ppm"),
                                direct_sampling=cmd.get("directSampling"),
                            )
                            await ws.send_json({"type": "status", "capabilities": caps})
                    except Exception as exc:
                        await ws.send_json({"type": "error", "message": str(exc)})
                elif msg.type in (WSMsgType.CLOSE, WSMsgType.ERROR):
                    break
        finally:
            mgr._ws_clients.discard(ws)
        return ws

    async def broadcaster(app_ref: web.Application) -> None:
        assert mgr._queue is not None
        while True:
            frame = await mgr._queue.get()
            if not mgr._ws_clients:
                continue
            stale: list[web.WebSocketResponse] = []
            for ws in list(mgr._ws_clients):
                if ws.closed:
                    stale.append(ws)
                    continue
                try:
                    await ws.send_bytes(frame)
                    mgr.bytes_streamed_total += len(frame)
                except Exception:
                    stale.append(ws)
            for ws in stale:
                mgr._ws_clients.discard(ws)

    async def on_startup(app_ref: web.Application) -> None:
        mgr.attach_loop(asyncio.get_running_loop())
        app_ref["broadcaster"] = asyncio.create_task(broadcaster(app_ref))

    async def on_cleanup(app_ref: web.Application) -> None:
        task = app_ref.get("broadcaster")
        if task:
            task.cancel()
        for ws in list(mgr._ws_clients):
            await ws.close()
        mgr.close()

    app.on_startup.append(on_startup)
    app.on_cleanup.append(on_cleanup)

    app.router.add_get("/health", handle_health)
    app.router.add_get("/devices", handle_devices)
    app.router.add_get("/devices/capabilities", handle_capabilities)
    app.router.add_post("/device/select", handle_select_device)
    app.router.add_post("/configure", handle_configure)
    app.router.add_post("/stream/start", handle_stream_start)
    app.router.add_post("/stream/stop", handle_stream_stop)
    app.router.add_get("/ws/iq", handle_ws_iq)
    return app


def main() -> None:
    parser = argparse.ArgumentParser(description="Local receive-only RTL-SDR service (127.0.0.1 only).")
    parser.add_argument("--config", type=Path, default=CONFIG_PATH)
    parser.add_argument("--port", type=int, default=None)
    parser.add_argument("--allow-origin", action="append", default=[])
    parser.add_argument("--token", type=str, default=None)
    parser.add_argument("--no-token", action="store_true", help="Disable session pairing token for isolated local tests.")
    args = parser.parse_args()

    cfg = load_config(args.config)
    if args.port is not None:
        cfg["port"] = int(args.port)
    if args.allow_origin:
        cfg["allowed_origins"] = list(set(cfg.get("allowed_origins", [])) | set(args.allow_origin))

    host = str(cfg.get("host", "127.0.0.1")).strip()
    if host not in ("127.0.0.1", "localhost"):
        print("ERROR: Refusing to bind to non-loopback address. Use 127.0.0.1.", file=sys.stderr)
        sys.exit(2)

    token: Optional[str] = None if args.no_token else (args.token or os.environ.get("SDR_LOCAL_TOKEN") or secrets.token_urlsafe(18))

    print("=" * 64)
    print("  RTL-SDR Local Receive-Only Service (IQB2 Binary Transport)")
    print(f"  Bind address : http://{host}:{cfg['port']}")
    print(f"  WebSocket    : ws://{host}:{cfg['port']}/ws/iq")
    print(f"  pyrtlsdr     : {'available' if RtlSdr is not None else 'MISSING (' + PYRTLSDR_IMPORT_ERROR + ')'}")
    if token:
        print(f"  Pairing Token: {token}")
    else:
        print("  Pairing Token: DISABLED (--no-token)")
    print("=" * 64)

    app = make_app(cfg, token)

    def _sig_handler(*_: Any) -> None:
        raise KeyboardInterrupt

    signal.signal(signal.SIGINT, _sig_handler)
    signal.signal(signal.SIGTERM, _sig_handler)
    web.run_app(app, host=host, port=int(cfg["port"]), print=None)


if __name__ == "__main__":
    main()
