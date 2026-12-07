#!/usr/bin/env python3
"""Print this week's places to re-check on Google Maps.

Picks every flagged place (notes like "temporarily closed",
"address to confirm", "coming soon", "no hours"...) plus the places checked
longest ago, so the whole list is covered about once a month.

  python3 tools/queue.py            # default batch of 135
  python3 tools/queue.py --mark ID1 ID2 ...   # record those as checked today
"""
import json, os, sys, datetime, hashlib

HERE = os.path.dirname(os.path.abspath(__file__))
data = json.load(open(os.path.join(HERE, "restaurants.json")))
checks_path = os.path.join(HERE, "checks.json")
checks = json.load(open(checks_path))
today = str(datetime.date.today())

if len(sys.argv) > 1 and sys.argv[1] == "--mark":
    for i in sys.argv[2:]:
        checks[i] = today
    json.dump(checks, open(checks_path, "w"), indent=0, sort_keys=True)
    print("Marked", len(sys.argv) - 2, "as checked", today)
    sys.exit()

N = int(sys.argv[1]) if len(sys.argv) > 1 else 135
FLAGS = ("temporarily closed", "address to confirm", "coming soon", "no hours", "check before",
         "call first", "new opening", "opening date", "reopened temporarily", "for sale")
def flagged(r):
    note = (r.get("no") or "").lower()
    return any(f in note for f in FLAGS)

stable = lambda i: hashlib.md5(i.encode()).hexdigest()
flag = [r for r in data if flagged(r)]
rest = sorted((r for r in data if not flagged(r)), key=lambda r: (checks.get(r["id"], "2000-01-01"), stable(r["id"])))
# flagged places get checked every other week, so they don't crowd out the rotation
flag_due = [r for r in flag if checks.get(r["id"], "2000-01-01") <= str(datetime.date.today() - datetime.timedelta(days=13))]
flag_due = flag_due[: N // 2]
batch = flag_due + rest[: max(0, N - len(flag_due))]
for r in batch:
    print("\t".join([r["id"], r["n"], r.get("ad") or "", r["a"], r.get("h") or "", r.get("k") or "-",
                     "FLAG" if flagged(r) else "", (r.get("no") or "")[:80]]))
print(f"# {len(batch)} to check ({len(flag_due)} flagged, {len(batch)-len(flag_due)} rotation). Total {len(data)}.", file=sys.stderr)
