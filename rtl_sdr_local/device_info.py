#!/usr/bin/env python3
"""Query real tuner capabilities for an RTL-SDR device index."""
import argparse
import json
import sys

try:
    from rtlsdr import RtlSdr
except Exception as exc:
    print(json.dumps({"error": f"pyrtlsdr unavailable: {exc}"}, indent=2))
    sys.exit(1)

parser = argparse.ArgumentParser()
parser.add_argument("--index", type=int, default=0)
args = parser.parse_args()

sdr = None
try:
    sdr = RtlSdr(device_index=args.index)
    tuner = sdr.get_tuner_type()
    gains = [round(float(g), 1) for g in sdr.valid_gains_db]
    print(json.dumps({
        "index": args.index,
        "tunerType": str(tuner),
        "supportedGainsDb": gains,
        "defaultCenterFreqHz": int(round(sdr.center_freq)),
        "defaultSampleRateHz": int(round(sdr.sample_rate)),
        "freqCorrectionPpm": int(sdr.freq_correction),
    }, indent=2))
except Exception as exc:
    print(json.dumps({"error": str(exc)}, indent=2))
    sys.exit(2)
finally:
    if sdr is not None:
        sdr.close()
