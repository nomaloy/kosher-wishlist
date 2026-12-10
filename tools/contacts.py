#!/usr/bin/env python3
"""Find contact details (website, email, phone, Instagram) for every restaurant.

1. Match each place to OpenStreetMap by name and distance (from Geofabrik extracts,
   pre-filtered with osmium into food.geojsonseq).
2. For places with a website, read the home page and a contact page or two, and pick out
   email addresses and Instagram accounts.

Usage: python3 contacts.py restaurants.json food.geojsonseq out_dir
Writes out_dir/contacts.json and out_dir/contacts.csv
"""
import csv, json, math, re, sys, unicodedata
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import urljoin, urlparse
import urllib.request

UA = "NoshScoreBot/1.0 (+https://noshscore.com/#/contact)"
STOP = set("the and of kosher restaurant cafe caf grill pizza bar nyc ny glatt shop bakery deli sushi by at in on a".split())


def norm(s):
    s = unicodedata.normalize("NFD", s or "")
    s = "".join(c for c in s if unicodedata.category(c) != "Mn").lower()
    s = s.replace("&", " and ").replace("'", "").replace("’", "")
    return re.sub(r"[^a-z0-9]+", " ", s).strip()


def toks(s): return [w for w in norm(s).split() if w and w not in STOP]


def sim(a, b):
    na, nb = norm(a), norm(b)
    if not na or not nb: return 0
    if na == nb: return 1
    if na in nb or nb in na: return .9
    ta, tb = toks(a), set(toks(b))
    if not ta or not tb: return 0
    return sum(w in tb for w in ta) / min(len(ta), len(tb)) * .8


def dist(a, b, c, d):
    r = math.pi / 180
    x = (d - b) * r * math.cos((a + c) / 2 * r); y = (c - a) * r
    return math.hypot(x, y) * 6371e3


def centre(geom):
    t, c = geom["type"], geom["coordinates"]
    if t == "Point": return c[1], c[0]
    ring = c[0] if t == "Polygon" else c[0][0]
    return sum(p[1] for p in ring) / len(ring), sum(p[0] for p in ring) / len(ring)


KEYS = {"website": ["website", "contact:website", "url"], "phone": ["phone", "contact:phone"],
        "email": ["email", "contact:email"], "instagram": ["contact:instagram", "instagram"],
        "facebook": ["contact:facebook", "facebook"]}

EMAIL = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
BAD_EMAIL = re.compile(r"(sentry|wixpress|example\.|domain\.|email\.com|yourname|\.png|\.jpg|\.gif|\.webp|godaddy|squarespace|"
                       r"shopify|wordpress|@2x|toasttab|bentobox|grubhub|doordash|ubereats|seamless|slice|chownow|mysite)", re.I)
IG = re.compile(r"instagram\.com/([A-Za-z0-9_.]{2,30})/?", re.I)
IG_SKIP = {"p", "reel", "reels", "explore", "accounts", "stories", "tv", "share", "instagram"}


def get(url):
    try:
        req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "text/html"})
        with urllib.request.urlopen(req, timeout=12) as f:
            if "html" not in (f.headers.get("Content-Type") or "html"): return ""
            return f.read(600_000).decode("utf-8", "ignore")
    except Exception:
        return ""


def scan_site(site):
    """Home page plus up to two contact/about pages: emails and Instagram handles."""
    if not site: return {}
    if not site.startswith("http"): site = "https://" + site
    host = urlparse(site).netloc.lower().removeprefix("www.")
    pages, html = [site], get(site)
    for m in re.finditer(r'href=["\']([^"\']+)["\']', html):
        h = m.group(1)
        if re.search(r"contact|about|catering|info", h, re.I) and not h.startswith(("mailto:", "tel:", "#")):
            u = urljoin(site, h)
            if urlparse(u).netloc.lower().removeprefix("www.") == host and u not in pages: pages.append(u)
        if len(pages) >= 3: break
    text = html + "".join(get(u) for u in pages[1:])
    text = text.replace("&#64;", "@").replace("%40", "@").replace("[at]", "@").replace("(at)", "@")
    emails = []
    for e in EMAIL.findall(text):
        e = e.strip(".").lower()
        if not BAD_EMAIL.search(e) and e not in emails: emails.append(e)
    # prefer an address on the restaurant's own domain
    emails.sort(key=lambda e: (not e.endswith(host), len(e)))
    igs = [h for h in IG.findall(text) if h.lower() not in IG_SKIP]
    return {"emails": emails[:3], "instagram": igs[0] if igs else None, "site_ok": bool(html)}


def scan_urls(urls_f, out):
    """--urls mode: id<TAB>url per line -> CSV id,email,other_emails,instagram,site_ok."""
    from concurrent.futures import ThreadPoolExecutor
    items = [l.rstrip("\n").split("\t") for l in open(urls_f) if "\t" in l]
    with ThreadPoolExecutor(12) as ex:
        res = list(ex.map(lambda it: scan_site(it[1]), items))
    with open(out, "w", newline="") as f:
        w = csv.writer(f); w.writerow(["id", "email", "other_emails", "instagram", "site_ok"])
        for (i, _), r in zip(items, res):
            em = r.get("emails") or []
            w.writerow([i, em[0] if em else "", ";".join(em[1:]),
                        f"https://instagram.com/{r['instagram']}" if r.get("instagram") else "", r.get("site_ok")])


def main():
    if sys.argv[1] == "--urls":
        return scan_urls(sys.argv[2], sys.argv[3])
    rest_f, osm_f, out = sys.argv[1:4]
    places = json.load(open(rest_f))
    feats = []
    for line in open(osm_f):
        line = line.strip().lstrip("\x1e")
        if not line: continue
        f = json.loads(line); p = f.get("properties") or {}
        if not p.get("name"): continue
        try: lat, lon = centre(f["geometry"])
        except Exception: continue
        feats.append((lat, lon, p))
    print("osm features:", len(feats))
    # grid index ~0.01 degree
    grid = {}
    for f in feats: grid.setdefault((round(f[0], 2), round(f[1], 2)), []).append(f)

    res = {}
    for r in places:
        lat, lon = r["g"]
        best, bs = None, 0
        for dy in (-.01, 0, .01):
            for dx in (-.01, 0, .01):
                for f in grid.get((round(lat + dy, 2), round(lon + dx, 2)), []):
                    d = dist(lat, lon, f[0], f[1])
                    if d > 120: continue
                    p = f[2]
                    s = max([sim(r["n"], p.get("name")), sim(r["n"], p.get("name:en"))] + [sim(a, p.get("name")) for a in r.get("aka", [])]) - d / 2000
                    if s > bs: bs, best = s, f
        o = {"id": r["id"], "name": r["n"], "area": r.get("h") or r["a"], "region": r["r"], "address": r.get("ad", "")}
        if best and bs >= .55:
            p = best[2]
            o["osm_name"] = p.get("name"); o["match"] = round(bs, 2)
            for k, ks in KEYS.items():
                v = next((p[x] for x in ks if p.get(x)), None)
                if v: o[k] = v.split(";")[0].strip()
        res[r["id"]] = o
    print("matched:", sum("osm_name" in o for o in res.values()), "with website:", sum("website" in o for o in res.values()))

    todo = [o for o in res.values() if o.get("website")]
    with ThreadPoolExecutor(12) as ex:
        for o, s in zip(todo, ex.map(lambda o: scan_site(o["website"]), todo)):
            if s.get("emails") and not o.get("email"): o["email"] = s["emails"][0]
            if s.get("emails"): o["other_emails"] = ", ".join(e for e in s["emails"] if e != o.get("email"))
            if s.get("instagram") and not o.get("instagram"): o["instagram"] = s["instagram"]
            o["site_ok"] = s.get("site_ok")

    for o in res.values():
        ig = o.get("instagram")
        if ig:
            m = IG.search(ig)
            o["instagram"] = "@" + (m.group(1) if m else ig.lstrip("@").split("/")[0])
        o["channel"] = "email" if o.get("email") else "instagram" if o.get("instagram") else "phone" if o.get("phone") else "none"

    json.dump(list(res.values()), open(f"{out}/contacts.json", "w"), indent=1, ensure_ascii=False)
    cols = ["id", "name", "area", "region", "address", "channel", "email", "other_emails", "phone", "instagram", "website", "facebook", "osm_name", "match", "site_ok"]
    with open(f"{out}/contacts.csv", "w", newline="") as f:
        w = csv.DictWriter(f, cols, extrasaction="ignore"); w.writeheader(); w.writerows(res.values())
    from collections import Counter
    print("channels:", Counter(o["channel"] for o in res.values()))


if __name__ == "__main__":
    main()
