#!/usr/bin/env python3
"""Detect connected physical RTL-SDR USB devices."""
import json
import sys

try:
    from rtlsdr import RtlSdr, librtlsdr
except Exception as exc:
    print(json.dumps({"libraryAvailable": False, "error": str(exc), "devices": []}, indent=2))
    sys.exit(1)

count = int(librtlsdr.rtlsdr_get_device_count())
devices = []
for idx in range(count):
    name = librtlsdr.rtlsdr_get_device_name(idx)
    if isinstance(name, (bytes, bytearray)):
        name = name.decode("utf-8", errors="replace")
    devices.append({"index": idx, "name": str(name)})

print(json.dumps({"libraryAvailable": True, "count": count, "devices": devices}, indent=2))
