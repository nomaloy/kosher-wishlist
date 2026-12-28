#!/usr/bin/env python3
"""Rebuild everything from tools/restaurants.json (the one master list).

Outputs:
  ../index.html                       Kosher Wishlist site (GitHub Pages)
  ../noshscore/data/restaurants.json  NoshScore public directory
  dist/kosher_app.html                Claude app version (publish to the artifact)
  dist/sheet_rows.json                Rows for the Google-style Sheet, by tab

Run:  python3 tools/build.py
"""
import json, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
os.makedirs(os.path.join(HERE, "dist"), exist_ok=True)
P = lambda *a: os.path.join(HERE, *a)

data = json.load(open(P("restaurants.json")))
# "last checked" comes from checks.json (queue.py --mark keeps it current)
CHECKS = json.load(open(P("checks.json")))
# opening hours (hours.json: OpenStreetMap now; owner/website hours later) — see hours_osm.js
HOURS = json.load(open(P("hours.json"))) if os.path.exists(P("hours.json")) else {}
for r in data:
    r.pop("lc", None)
    if CHECKS.get(r["id"]): r["lc"] = CHECKS[r["id"]]
tpl = open(P("app_template.html")).read()

# ---- sanity checks: catch broken edits before anything is published
REGS = {"nyc", "bergen", "monsey", "five", "passaic", "lakewood", "li", "westchester", "hp", "essex", "shore"}
ids = set()
for r in data:
    assert r.get("id") and r["id"] not in ids, f"duplicate or missing id: {r}"
    ids.add(r["id"])
    assert r.get("r") in REGS, f"bad region on {r['id']}"
    assert r.get("n") and r.get("a"), f"name/area missing on {r['id']}"
    if r["r"] == "nyc":
        assert r.get("h"), f"NYC entry needs a neighborhood (h): {r['id']}"

def obj(name):
    m = re.search(r"const " + name + r"\s*=\s*(\{.*?\});", tpl, re.S)
    return json.loads(m.group(1))
HOOD, TOWN = obj("HOOD"), obj("TOWN")
missing = [r["id"] for r in data if not (r.get("g") or (HOOD.get(r.get("h")) if r["r"] == "nyc" else TOWN.get(r["a"])))]
if missing:
    sys.exit("No map coordinates for: " + ", ".join(missing) +
             "\nAdd the neighborhood to HOOD or the town to TOWN in tools/app_template.html.")

data_js = json.dumps(data, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")

# ---- 1. Claude app (map tiles are blocked in the Claude sandbox: draw county outlines instead)
outlines = open(P("outlines.json")).read()
open(P("dist", "kosher_app.html"), "w").write(tpl.replace("__DATA__", data_js).replace("__MAPTILES__", "false").replace("__OUTLINES__", outlines))

# ---- 2. Kosher Wishlist GitHub site (picks in localStorage, GPS, no Claude-only code)
t = tpl
def rep(a, b):
    global t
    assert t.count(a) == 1, a[:70]
    t = t.replace(a, b)
rep('const picks = {};', 'const SEED = __SEED__;\nconst picks = {};')
start = t.index('(async () => {\n  try{ db = window.claude')
end = t.index('})();', start) + len('})();')
t = t[:start] + '''(() => {
  let saved = null;
  try{ saved = JSON.parse(localStorage.getItem("kw-picks")||"null"); }catch(e){}
  Object.assign(picks, saved || SEED);
  local = true;
  $("sync").textContent = saved ? "Picks saved on this device." : "Picks copied from your Claude app on Nov 19. Changes here save on this device.";
  renderAll();
})();''' + t[end:]
rep('function here(){ return (PLACES.find(p=>p[0]===st.near)||PLACES[0])[2]; }',
'''let GPS = null;
function here(){ if(st.near==="gps" && GPS) return GPS; return (PLACES.find(p=>p[0]===st.near)||PLACES[0])[2]; }''')
rep('''  $("near").innerHTML = PLACES.map(''', '''  $("near").innerHTML = (GPS?`<option value="gps" ${st.near==="gps"?"selected":""}>My current location</option>`:"") + PLACES.map(''')
rep('''      <a class="gm" href="https://www.google.com/maps/search/kosher+restaurants+near+me" target="_blank" rel="noopener">Use my GPS in Google Maps ↗</a>''',
'''      <button class="gm" id="locate" type="button">Use my location</button>''')
rep('$("near").addEventListener("change"', '''$("locate").addEventListener("click", () => {
  if(!navigator.geolocation){ $("sync").textContent = "This browser can't share your location."; return; }
  $("locate").textContent = "Finding you…";
  navigator.geolocation.getCurrentPosition(p => {
    GPS = [p.coords.latitude, p.coords.longitude]; st.near = "gps"; st.tab = "near";
    $("locate").textContent = "Update my location"; renderAll();
  }, () => { $("locate").textContent = "Use my location"; $("sync").textContent = "Location was blocked. Allow it for this site in your browser settings, or pick a place from the list."; }, {enableHighAccuracy:true, timeout:15000, maximumAge:60000});
});
$("near").addEventListener("change"''')
rep('.gm{display:inline-flex;', '.gm{border:0;cursor:pointer;display:inline-flex;')
rep('try{ const s = JSON.parse(localStorage.getItem("kw-ui")||"{}"); Object.assign(st, s, {q:""}); }catch(e){}',
    'try{ const s = JSON.parse(localStorage.getItem("kw-ui")||"{}"); Object.assign(st, s, {q:""}); if(st.near==="gps") st.near="home"; }catch(e){}')
rep('<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">\n<meta name="apple-mobile-web-app-capable" content="yes">\n<meta name="theme-color" content="#b8321f">\n' + open(P("head_icons.txt")).read().rstrip("\n"))
t2 = re.sub(r'  if\(window\.claude && window\.claude\.use\)\{.*?\n    \}\n  \}\n', '', t, count=1, flags=re.S)
assert t2 != t; t = t2
t = t.replace("__DATA__", data_js).replace("__SEED__", open(P("seed.json")).read()).replace("__MAPTILES__", "true").replace("__OUTLINES__", "null")
assert "claude.use" not in t
open(os.path.join(ROOT, "index.html"), "w").write(t)

# ---- 3. NoshScore public directory (no personal picks, internal notes cleaned)
out = []
for r in data:
    g = r.get("g") or (HOOD.get(r.get("h")) if r["r"] == "nyc" else TOWN.get(r["a"]))
    no = r.get("no") or ""
    no = re.sub(r"Added \w+ \d+ \((Maps sweep|weekly update)\);?\s*", "", no)
    no = re.sub(r"Re-added: now on Google Maps at this address;?\s*", "", no).strip(" ;")
    k = r.get("k")
    if k in (None, "Verify"): k = None
    self_cert = k == "Self-certified"   # the restaurant says it is kosher; no certifier confirmed. Never shown as a hechsher.
    if self_cert: k = None
    ad = r.get("ad") or ""
    if r["r"] == "nyc" and ad and not re.search(r"\bNY\b", ad): ad = f"{ad}, {r['a']}, NY"
    rec = {"id": r["id"], "reg": r["r"], "n": r["n"], "area": r["a"], "hood": r.get("h"), "ad": ad,
           "cat": r.get("c"), "type": r.get("m"), "cuisine": r.get("q"), "cert": k, "self": self_cert or None, "note": no or None, "open_shabbat": bool(r.get("os")), "price": r.get("pp"), "checked": r.get("lc"),
           "g": [round(g[0], 4), round(g[1], 4)]}
    if r.get("w"): rec["web"] = r["w"]              # the restaurant's own website
    if r.get("aka"): rec["aka"] = r["aka"]          # other names people search for (spellings, Hebrew, old names)
    if r.get("ab"): rec["about"] = r["ab"]          # short plain description of the place, from its own menu/site
    h = HOURS.get(r["id"])
    if h: rec["hours"] = {x: h[x] for x in ("w", "src", "osm", "url", "cd") if h.get(x)}
    out.append({x: v for x, v in rec.items() if v not in (None, "")})
os.makedirs(os.path.join(ROOT, "noshscore", "data"), exist_ok=True)
# A place added to noshscore/data/restaurants.json by hand (not to the master list) is lost here and its
# /r/<id>/ page starts returning 404 in Google (Hudson Bistro & Bar, Dec 2026). Say which pages go away.
_prev = os.path.join(ROOT, "noshscore", "data", "restaurants.json")
if os.path.exists(_prev):
    _gone = sorted({x["id"] for x in json.load(open(_prev))} - {x["id"] for x in out})
    if _gone:
        print("Leaving the site (their /r/ pages will 404):", ", ".join(_gone),
              "\nIf any of these were added by hand to noshscore/data/restaurants.json, add them to tools/restaurants.json instead.")
json.dump(out, open(os.path.join(ROOT, "noshscore", "data", "restaurants.json"), "w"), ensure_ascii=False, separators=(",", ":"))

# ---- 4. Sheet rows (what each tab's row should say, keyed by name)
TAB = {"nyc": "NYC Kosher", "bergen": "Bergen County", "monsey": "Monsey & Area", "five": "Five Towns", "passaic": "Passaic & Clifton", "lakewood": "Lakewood", "li": "Long Island", "westchester": "Westchester", "hp": "Highland Park", "essex": "West Orange & Livingston", "shore": "Jersey Shore"}
rows = {v: {} for v in TAB.values()}
for r in data:
    star = "★" if r.get("s") else None
    if r["r"] == "nyc":   # columns B:K
        row = [r["n"], star, r["a"], r.get("h"), r.get("ad"), r.get("c"), r.get("m"), r.get("q"), r.get("k"), r.get("no"), r.get("pp"), r.get("lc")]
    else:                 # columns B:J, then K price per person, L last checked
        row = [r["n"], star, r["a"], r.get("ad"), r.get("c"), r.get("m"), r.get("q"), r.get("k"), r.get("no"), r.get("pp"), r.get("lc")]
    rows[TAB[r["r"]]][r["n"]] = row
json.dump(rows, open(P("dist", "sheet_rows.json"), "w"), ensure_ascii=False, indent=1)

from collections import Counter
print("Built", len(data), "restaurants:", dict(Counter(r["r"] for r in data)))
