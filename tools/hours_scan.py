#!/usr/bin/env python3
"""Collect opening hours for every NoshScore place from the two sources we're allowed to use:

1. OpenStreetMap opening_hours (Overpass API), matched to our places by name within 250 m.
2. Each restaurant's OWN website (the `w` field): schema.org JSON-LD hours, plus the text
   around day names on the home page and its hours / contact / about / location pages.

Never Google. Runs in GitHub Actions (.github/workflows/hours-scan.yml) because the cloud
session can't reach most sites. The raw results are turned into tools/hours.json by hand /
with tools/hours_web.py, so a person or Claude can check each one.

Usage: python3 -I hours_scan.py restaurants.json hours.json out_dir
Writes out_dir/osm.tsv  (id|opening_hours|check_date|osm id|osm name|metres)
       out_dir/web.json {id: {w, ld:[...], snips:[{url, text}], err}}
"""
import html, json, os, re, sys, time
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import urljoin, urlparse
import urllib.request, urllib.parse

sys.path.append(os.path.dirname(os.path.abspath(__file__)))  # append: tools/queue.py must not shadow stdlib queue
from contacts import norm, sim, dist, UA  # noqa: E402

OVERPASS = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter",
            "https://maps.mail.ru/osm/tools/overpass/api/interpreter"]


def overpass(places):
    lats = [p["g"][0] for p in places]; lons = [p["g"][1] for p in places]
    bb = f"{min(lats)-.01},{min(lons)-.01},{max(lats)+.01},{max(lons)+.01}"
    q = f"""[out:json][timeout:300];
(nwr["opening_hours"]["amenity"~"^(restaurant|cafe|fast_food|ice_cream|bar|food_court|pub)$"]({bb});
 nwr["opening_hours"]["shop"~"^(bakery|deli|confectionery|pastry|butcher|supermarket|convenience|seafood|cheese|chocolate|coffee|tea|wine|greengrocer|food)$"]({bb}););
out center tags;"""
    for url in OVERPASS:
        try:
            req = urllib.request.Request(url, data=urllib.parse.urlencode({"data": q}).encode(), headers={"User-Agent": UA})
            return json.load(urllib.request.urlopen(req, timeout=400))["elements"]
        except Exception as e:
            print("overpass", url, e, file=sys.stderr)
    return []


def osm_match(places, els, today):
    out = []
    for p in places:
        best = None
        for e in els:
            t = e.get("tags", {}); lat = e.get("lat") or e.get("center", {}).get("lat"); lon = e.get("lon") or e.get("center", {}).get("lon")
            if lat is None or not t.get("name"): continue
            if abs(lat - p["g"][0]) > .003 or abs(lon - p["g"][1]) > .004: continue
            d = dist(p["g"][0], p["g"][1], lat, lon)
            if d > 250: continue
            names = [t.get(k) for k in ("name", "name:en", "alt_name", "old_name", "brand") if t.get(k)]
            s = max(max(sim(p["n"], n), sim(n, p["n"])) for n in names)
            for a in p.get("aka", []): s = max([s] + [sim(a, n) for n in names])
            if s < .6: continue
            score = s - d / 2500
            if not best or score > best[0]: best = (score, e, d, t)
        if best:
            _, e, d, t = best
            oh = t["opening_hours"].replace("|", "/").replace("\n", " ")
            cd = t.get("check_date:opening_hours") or t.get("check_date") or ""
            out.append(f'{p["id"]}|{oh}|{cd}|{e["type"][0]}{e["id"]}|{t.get("name")}|{round(d)}')
    return out


DAY = r"(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*\.?"
TIME = re.compile(r"\b\d{1,2}(?::\d\d)?\s*(?:a\.?m\.?|p\.?m\.?)|\b(?:noon|midnight)\b|\b\d{1,2}:\d\d\b|\bclosed\b|sundown|sunset|shabbos|shabbat", re.I)
DAYRE = re.compile(r"\b" + DAY + r"|\bdaily\b|\bevery day\b|\bmotzei\b|\bmotz[ae]\b|\berev\b", re.I)
LINK = re.compile(r"hour|contact|about|location|visit|info|find|store|order|menu", re.I)


def get(url):
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (compatible; " + UA + ")", "Accept": "text/html,*/*"})
    with urllib.request.urlopen(req, timeout=20) as r:
        if "html" not in (r.headers.get("Content-Type") or "html"): return r.geturl(), ""
        return r.geturl(), r.read(1_500_000).decode("utf-8", "replace")


def find_hours(o, acc):
    if isinstance(o, dict):
        for k, v in o.items():
            if k in ("openingHours", "openingHoursSpecification", "specialOpeningHoursSpecification"): acc.append({k: v, "name": o.get("name")})
            else: find_hours(v, acc)
    elif isinstance(o, list):
        for v in o: find_hours(v, acc)


def text_of(h):
    h = re.sub(r"(?is)<(script|style|noscript|svg|template)\b.*?</\1>", " ", h)
    h = re.sub(r"(?i)<br\s*/?>|</(p|div|li|tr|h\d|section|span|td|dt|dd)>", "\n", h)
    h = html.unescape(re.sub(r"<[^>]+>", " ", h))
    lines = [re.sub(r"[ \t\u00a0]+", " ", x).strip() for x in h.split("\n")]
    return [x for x in lines if x]


def snippets(lines):
    out, used = [], set()
    for i, ln in enumerate(lines):
        if i in used or not DAYRE.search(ln) or len(ln) > 400: continue
        lo, hi = max(0, i - 3), min(len(lines), i + 14)
        block = lines[lo:hi]
        if not any(TIME.search(x) for x in block): continue
        used.update(range(lo, hi))
        out.append("\n".join(block)[:900])
        if len(out) >= 5: break
    return out


def scan_site(p):
    res = {"w": p["w"], "ld": [], "snips": []}
    try:
        url, h = get(p["w"])
    except Exception as e:
        res["err"] = str(e)[:200]; return p["id"], res
    pages, seen = [(url, h)], {url.rstrip("/")}
    host = urlparse(url).netloc.replace("www.", "")
    links = []
    for m in re.finditer(r'(?is)<a\b[^>]*href=["\']([^"\'#]+)["\'][^>]*>(.*?)</a>', h):
        href, txt = m.group(1), re.sub(r"<[^>]+>", "", m.group(2))
        u = urljoin(url, href)
        if urlparse(u).netloc.replace("www.", "") != host or u.rstrip("/") in seen: continue
        if LINK.search(href) or LINK.search(txt):
            pri = 0 if re.search(r"hour|location|contact|visit|find", href + txt, re.I) else 1
            links.append((pri, u)); seen.add(u.rstrip("/"))
    for _, u in sorted(links)[:4]:
        try: pages.append(get(u))
        except Exception: pass
    for u, h in pages:
        for m in re.finditer(r'(?is)<script[^>]+application/ld\+json[^>]*>(.*?)</script>', h):
            try: find_hours(json.loads(m.group(1).strip()), res["ld"])
            except Exception: pass
        for s in snippets(text_of(h)):
            if s not in [x["text"] for x in res["snips"]]: res["snips"].append({"url": u, "text": s})
        for m in re.finditer(r'"(?:openingHours|opening_hours|hours|businessHours)"\s*:\s*(\[[^\]]{20,3000}\]|"[^"]{8,400}")', h):
            res.setdefault("raw", []).append({"url": u, "text": m.group(0)[:1500]})
    if "raw" in res: res["raw"] = res["raw"][:4]
    return p["id"], res


def main(rest_f, hours_f, out):
    os.makedirs(out, exist_ok=True)
    places = [p for p in json.load(open(rest_f)) if p.get("g")]
    have = json.load(open(hours_f)) if os.path.exists(hours_f) else {}
    today = time.strftime("%Y-%m-%d")
    els = overpass(places)
    print(len(els), "OSM elements with opening_hours", file=sys.stderr)
    lines = osm_match(places, els, today)
    open(os.path.join(out, "osm.tsv"), "w").write("\n".join(lines) + "\n")
    print(len(lines), "places matched in OSM", file=sys.stderr)
    todo = [p for p in places if p.get("w") and (have.get(p["id"], {}).get("src") != "web")]
    web = {}
    with ThreadPoolExecutor(16) as ex:
        for i, (pid, r) in enumerate(ex.map(scan_site, todo)):
            web[pid] = r
    json.dump(web, open(os.path.join(out, "web.json"), "w"), indent=1, ensure_ascii=False)
    print(len(web), "websites read;", sum(1 for r in web.values() if r["ld"]), "with JSON-LD hours;",
          sum(1 for r in web.values() if r["snips"]), "with hours text", file=sys.stderr)


if __name__ == "__main__":
    main(*sys.argv[1:4])
