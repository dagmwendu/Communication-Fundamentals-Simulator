#!/usr/bin/env python3
"""Check health of the running rtl_sdr_local service on 127.0.0.1."""
import argparse
import json
import sys
import urllib.request

parser = argparse.ArgumentParser()
parser.add_argument("--url", default="http://127.0.0.1:8765/health")
args = parser.parse_args()

try:
    with urllib.request.urlopen(args.url, timeout=3) as resp:
        data = json.loads(resp.read().decode("utf-8"))
        print(json.dumps(data, indent=2))
except Exception as exc:
    print(json.dumps({"status": "unreachable", "url": args.url, "error": str(exc)}, indent=2))
    sys.exit(1)
