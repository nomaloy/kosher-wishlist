#!/usr/bin/env python3
"""What the kashrut rules say is due: rechecks, expired certificates, Verify places past their limit.

Reads restaurants.json and cert_sources.json (where each certifier came from, and when). Changes nothing.
  python3 tools/cert_check.py [YYYY-MM-DD]
"""
import json, os, sys
from datetime import date, timedelta

HERE = os.path.dirname(os.path.abspath(__file__))
load = lambda f: json.load(open(os.path.join(HERE, f)))
data, src = load("restaurants.json"), load("cert_sources.json")
today = date.fromisoformat(sys.argv[1]) if len(sys.argv) > 1 else date.today()
D = date.fromisoformat
out = {k: [] for k in ("Certificate expired", "Certificate expires within 30 days", "Source is older than six months",
                       "Certifier changed since the source was recorded", "Verify for 60 days or more: propose removal",
                       "Verify with no start date recorded", "No source recorded")}
for r in data:
    s, k, line = src.get(r["id"], {}), r.get("k") or "Verify", f'{r["id"]} | {r["n"]} | {r.get("k")}'
    if k == "Verify":
        start = s.get("asked") or s.get("since")
        if not start: out["Verify with no start date recorded"].append(line)
        elif D(start) + timedelta(days=60) <= today: out["Verify for 60 days or more: propose removal"].append(f"{line} | since {start}")
        continue
    if not s.get("date"): out["No source recorded"].append(line); continue
    if s["k"] != k: out["Certifier changed since the source was recorded"].append(line)
    if s.get("until"):
        if D(s["until"]) < today: out["Certificate expired"].append(f'{line} | {s["until"]}')
        elif D(s["until"]) <= today + timedelta(days=30): out["Certificate expires within 30 days"].append(f'{line} | {s["until"]}')
    if D(s["date"]) + timedelta(days=183) <= today: out["Source is older than six months"].append(f'{line} | {s["date"]}')
for h, v in out.items():
    print(f"\n{h}: {len(v)}")
    for x in v[:10] if h == "No source recorded" else v: print("  " + x)
