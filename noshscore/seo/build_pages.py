#!/usr/bin/env python3
"""Build plain HTML pages that search engines can read: one per restaurant
(/r/<id>/), one per region and area (/kosher/...), plus sitemap.xml.

The app itself lives at / and works from the #/ routes; these pages carry the
same facts as static HTML and link into the app for the map, reviews and lists.

Usage: python3 build_pages.py <restaurants.json> <site dir> [scores.json]
Scores come from the public restaurant_scores view. If scores.json is not
given, the script asks Supabase directly; if that fails, pages show no scores.
"""
import html, json, os, re, sys, urllib.parse, urllib.request
from collections import defaultdict
from datetime import date

BASE = "https://noshscore.com"
SB_URL = "https://emocjlbhxfzzumfyyqjo.supabase.co"
SB_KEY = "sb_publishable_SODEs2A_OoFDXVaZV8YOAg_cONO5jpy"   # public, read-only

REGIONS = [("nyc", "New York City", "NY"), ("bergen", "Bergen County", "NJ"), ("monsey", "Monsey & Rockland", "NY"),
           ("five", "the Five Towns", "NY"), ("passaic", "Passaic & Clifton", "NJ"), ("lakewood", "Lakewood", "NJ"),
           ("li", "Long Island", "NY"), ("westchester", "Westchester", "NY"), ("hp", "Highland Park", "NJ"),
           ("essex", "West Orange & Livingston", "NJ"), ("shore", "the Jersey Shore", "NJ")]
REG = {k: (n, s) for k, n, s in REGIONS}
REGSLUG = {"nyc": "nyc", "bergen": "bergen-county", "monsey": "monsey-rockland", "five": "five-towns",
           "passaic": "passaic-clifton", "lakewood": "lakewood", "li": "long-island", "westchester": "westchester",
           "hp": "highland-park", "essex": "west-orange-livingston", "shore": "jersey-shore"}
DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]
MIN_AREA = 3          # an area page needs at least this many places, so no page is nearly empty
MIN_COMBO = 3         # a food + area page (e.g. /kosher/nyc/uws/sushi/) needs at least this many places
# Which food + area pages Google may list. The others stay on the site for visitors, but are noindex and
# left out of the sitemap, and come back by themselves once they pass.
INDEX_COMBO = 4       # at least this many places
INDEX_FILLED = 3      # at least this many of them with a description, hours, a score or a photo
INDEX_OVERLAP = 0.7   # not this much the same list as a food page Google already gets

# Food pages for each area: (slug, H1 start, plural noun for the lede, test). Order matters: when two
# foods list exactly the same places in an area, only the first gets a page, so no two pages repeat.
def _f(r): return f'{r.get("cuisine") or ""} {r.get("cat") or ""}'.lower()
TOPICS = [
    ("dairy", "Kosher dairy restaurants", "dairy kosher places", lambda r: (r.get("type") or "").startswith("Dairy")),
    ("meat", "Kosher meat restaurants", "meat kosher places", lambda r: r.get("type") == "Meat"),
    ("pizza", "Kosher pizza", "kosher pizza places", lambda r: "pizza" in _f(r)),
    ("sushi", "Kosher sushi", "kosher sushi places", lambda r: re.search(r"sushi|omakase|poke", _f(r))),
    ("steakhouses", "Kosher steakhouses", "kosher steakhouses", lambda r: re.search(r"steak ?house", _f(r))),
    ("burgers", "Kosher burgers", "kosher burger places", lambda r: "burger" in _f(r)),
    ("chinese", "Kosher Chinese food", "kosher Chinese places", lambda r: "chinese" in _f(r)),
    ("israeli-middle-eastern", "Kosher Israeli & Middle Eastern food", "kosher Israeli and Middle Eastern places",
     lambda r: re.search(r"israeli|shawarma|falafel|middle eastern|mediterranean|kebab|yemenite|moroccan", _f(r))),
    ("delis", "Kosher delis", "kosher delis", lambda r: re.search(r"\bdeli\b", _f(r))),
    ("bagels", "Kosher bagels", "kosher bagel shops", lambda r: "bagel" in _f(r)),
    ("bakeries", "Kosher bakeries", "kosher bakeries", lambda r: "bakery" in _f(r)),
    ("cafes", "Kosher cafes & coffee shops", "kosher cafes and coffee shops", lambda r: re.search(r"\bcafe|coffee", _f(r))),
]
# On food pages the Lakewood and Highland Park regions are named as areas, so they don't read the same as
# their own town's pages ("Kosher pizza in the Lakewood area" vs "Kosher pizza in Lakewood, NJ").
REGION_FOOD_NAME = {"lakewood": "the Lakewood area", "hp": "the Highland Park area"}
THE = {"Bronx", "Diamond District", "Garment District", "Theater District"}
# Neighborhoods stored short in the data, spelled out the way people search them on food pages.
HOOD_FULL = {"UWS": "the Upper West Side", "UES": "the Upper East Side", "FiDi": "the Financial District",
             "Chelsea/Flatiron": "Chelsea & Flatiron", "Hudson Yards/Garment": "Hudson Yards"}

e = lambda s: html.escape(str(s or ""), quote=True)
slug = lambda s: re.sub(r"[^a-z0-9]+", "-", (s or "").lower().replace("&", "and").replace("'", "")).strip("-")


def tier(price):
    m = re.search(r"(\d+)\D*$", price or "")
    if not m: return 0
    if "+" in price: return 4
    hi = int(m.group(1))
    return 1 if hi <= 20 else 2 if hi <= 40 else 3 if hi <= 80 else 4


def fmt(n): return f"{round(n * 10) / 10:.1f}"


def clock(m):
    if isinstance(m, str):
        n = int(m[1:])
        dur = lambda k: " ".join(x for x in [f"{k // 60} hr" if k >= 60 else "", f"{k % 60} min" if k % 60 else ""] if x)
        if n == -18: return "candle lighting"
        if n == 0: return "sunset"
        if n < -18: return f"{dur(-18 - n)} before candle lighting"
        if n > 50 and (n - 50) % 30 == 0: return f"{dur(n - 50)} after Shabbat ends"   # Shabbat taken as ending 50 min after sunset, as in the app
        return f"{dur(abs(n))} {'before' if n < 0 else 'after'} sunset"
    m %= 1440
    if m == 0: return "midnight"
    if m == 720: return "noon"
    h, mi = divmod(m, 60)
    return f"{(h % 12) or 12}{':%02d' % mi if mi else ''} {'AM' if h < 12 else 'PM'}"


def hours_rows(h):
    rows = []
    for i, ivs in enumerate(h.get("w") or []):
        txt = ", ".join(f"{clock(a)} – {clock(b)}" for a, b in ivs) if ivs else "Closed"
        rows.append((DAYS[i], txt))
    return rows


def where(r):
    st = REG[r["reg"]][1]
    return ", ".join(x for x in ([r.get("hood"), r["area"]] if r["reg"] == "nyc" else [r["area"], st]) if x)


def kind(r):
    """'kosher dairy pizza place' style phrase."""
    t = (r.get("type") or "").lower()
    c = (r.get("cat") or "restaurant").lower()
    c = {"cafe/bagels": "cafe and bagel shop", "fast casual": "fast-casual spot", "takeout": "takeout spot",
         "pizza": "pizza place"}.get(c, c)
    return " ".join(x for x in ["kosher", t if t in ("meat", "dairy", "pareve") else "", c] if x)


MONSEY_SEARCH = {"Spring Valley", "Airmont", "Monsey (Airmont)", "Chestnut Ridge", "Montebello"}

def search_place(r):
    """The place name people search with: NYC neighborhood, else the town. Places in the
    towns around Monsey are searched as "Monsey" (e.g. "bravo pizza monsey")."""
    if r["reg"] == "monsey" and r["area"] in MONSEY_SEARCH: return "Monsey"
    return r.get("hood") or r["area"]


def credit_html(c):
    """A credit may carry a link, stored as "text||https://…"."""
    t, _, u = str(c).partition("||")
    if u and re.match(r'^https://[^\s"<>]+$', u):
        return f'<a href="{e(u)}" rel="noopener nofollow">{e(t)}</a>'
    return e(t)

def fetch_photos():
    """Approved photos, oldest first: {restaurant_id: [{url, credit}]}"""
    try:
        req = urllib.request.Request(f"{SB_URL}/rest/v1/restaurant_photos?select=*&order=created_at",
                                     headers={"apikey": SB_KEY, "Authorization": f"Bearer {SB_KEY}"})
        with urllib.request.urlopen(req, timeout=20) as f:
            out = defaultdict(list)
            for p in json.load(f):
                out[p["restaurant_id"]].append({"url": f"{SB_URL}/storage/v1/object/public/photos/{p['public_path']}", "credit": p.get("credit")})
            return out
    except Exception as ex:
        print("photos not loaded:", ex, file=sys.stderr)
        return {}


def fetch_scores():
    try:
        req = urllib.request.Request(f"{SB_URL}/rest/v1/restaurant_scores?select=*",
                                     headers={"apikey": SB_KEY, "Authorization": f"Bearer {SB_KEY}"})
        with urllib.request.urlopen(req, timeout=20) as f:
            return {s["restaurant_id"]: s for s in json.load(f)}
    except Exception as ex:
        print("scores not loaded:", ex, file=sys.stderr)
        return {}


CSS = """
:root{--bg:#FAF9F6;--card:#fff;--ink:#1F2937;--mute:#6B7280;--line:#ECE8E1;--accent:#E05A47;--accent-d:#C2412F;--accent-soft:#FDECEA;
--meat-bg:#FEE2E2;--meat:#991B1B;--dairy-bg:#E0F2FE;--dairy:#075985;--pareve-bg:#DCFCE7;--pareve:#166534;--hi:#047857;--mid:#B45309;
--head:"Plus Jakarta Sans","Inter",system-ui,sans-serif;--body:"Inter",system-ui,-apple-system,"Segoe UI",sans-serif}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.6 var(--body)}
a{color:var(--accent-d)}a:hover{color:var(--ink)}:focus-visible{outline:3px solid var(--accent);outline-offset:2px;border-radius:6px}
.wrap{max-width:860px;margin:0 auto;padding:0 20px}
header{border-bottom:1px solid var(--line);background:var(--bg)}header .wrap{display:flex;align-items:center;justify-content:space-between;height:64px}
.wm{font:800 24px/1 var(--head);letter-spacing:-.045em;color:var(--ink);text-decoration:none}.wm b{color:var(--accent)}
.wm i{display:inline-block;width:.27em;height:.27em;border-radius:50%;background:var(--accent);margin-left:.1em}
.btn{display:inline-block;padding:10px 18px;border-radius:999px;border:1px solid var(--line);background:#fff;color:var(--ink);font-weight:600;text-decoration:none;font-size:15px}
.btn.primary{background:var(--accent-d);border-color:var(--accent-d);color:#fff}.btn.primary:hover{background:var(--ink);border-color:var(--ink)}
.crumbs{font-size:14px;color:var(--mute);margin:24px 0 8px}.crumbs a{color:var(--mute)}
h1{font:800 clamp(30px,5vw,42px)/1.1 var(--head);letter-spacing:-.03em;margin:0 0 8px}
h2{font:700 21px/1.3 var(--head);margin:36px 0 12px}
h3{font:700 17px/1.3 var(--head);margin:24px 0 8px}h3 a{color:var(--ink);text-decoration:none}h3 a:hover{color:var(--accent-d)}
.lede{color:var(--mute);margin:0 0 16px;font-size:17px}
.tags{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 18px;padding:0;list-style:none}
.tags li{font-size:13px;font-weight:600;padding:3px 10px;border-radius:999px;background:#F3F4F6}
.tags .meat{background:var(--meat-bg);color:var(--meat)}.tags .dairy{background:var(--dairy-bg);color:var(--dairy)}.tags .pareve{background:var(--pareve-bg);color:var(--pareve)}
.tags .shab{background:#FEF3C7;color:#92400E}.tags .warn{background:#FEF3C7;color:#92400E}.tags .self{background:#E0E7FF;color:#3730A3}
.acts{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 8px}
.card{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:20px 22px;margin:20px 0}
dl{display:grid;grid-template-columns:120px 1fr;gap:10px 16px;margin:0}dt{color:var(--mute)}dd{margin:0}
.scores{display:flex;gap:28px;flex-wrap:wrap}.score b{display:block;font:800 34px/1 var(--head)}.score span{color:var(--mute);font-size:14px}
.s-hi{color:var(--hi)}.s-mid{color:var(--mid)}
.ptier{font-weight:700;letter-spacing:.5px}.ptier i{font-style:normal;color:#D1D5DB}
table{border-collapse:collapse}td{padding:2px 18px 2px 0;vertical-align:top}
.fine{font-size:13px;color:var(--mute)}
.hero-img{margin:0 0 18px;border-radius:16px;overflow:hidden;position:relative}.hero-img img{display:block;width:100%;max-height:420px;object-fit:cover}
.hero-img figcaption{position:absolute;left:12px;bottom:8px;color:#fff;font-size:12px;text-shadow:0 1px 3px rgba(0,0,0,.6)}
.pics{display:flex;gap:10px;overflow-x:auto;padding-bottom:6px}.pics img{height:140px;border-radius:12px;object-fit:cover}
.list{list-style:none;padding:0;margin:0;columns:2;column-gap:28px}.list li{break-inside:avoid;padding:6px 0;border-bottom:1px solid var(--line)}
.list a{font-weight:600;text-decoration:none;color:var(--ink)}.list a:hover{color:var(--accent-d)}.list small{display:block;color:var(--mute);font-size:13px}
.areas{display:flex;flex-wrap:wrap;gap:8px;list-style:none;padding:0}.areas a{display:block;padding:6px 14px;border:1px solid var(--line);border-radius:999px;background:#fff;text-decoration:none;color:var(--ink);font-weight:600;font-size:15px}
.areas a:hover{border-color:var(--accent);color:var(--accent-d)}
footer{border-top:1px solid var(--line);margin-top:56px;padding:24px 0 40px;font-size:14px;color:var(--mute)}footer nav{display:flex;flex-wrap:wrap;gap:16px;margin-bottom:8px}
.story{max-width:680px;font-size:17px;line-height:1.7}.story h2{margin-top:32px}.story ol{padding-left:22px}.story li{margin:6px 0}
.story figure{margin:28px 0}.story figure img{display:block;width:100%;height:auto;border-radius:16px}.story figcaption,.reel figcaption{font-size:13px;line-height:1.5;color:var(--mute);margin-top:8px}
.stories{list-style:none;padding:0;margin:20px 0;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:24px}.stories a{display:block;color:var(--ink);text-decoration:none}
.stories img{display:block;width:100%;height:auto;border-radius:16px;margin-bottom:10px}.stories b{display:block;font:700 19px/1.3 var(--head)}.stories span{color:var(--mute);font-size:15px}.stories a:hover b{color:var(--accent-d)}
@media (max-width:600px){.stories{grid-template-columns:minmax(0,1fr)}}
.storytop{display:grid;grid-template-columns:minmax(0,1fr) 270px;gap:36px;align-items:start}.reel{margin:6px 0 0;position:sticky;top:20px}.reel video{display:block;width:100%;aspect-ratio:9/16;border-radius:16px;background:var(--ink)}
@media (max-width:760px){.storytop{grid-template-columns:minmax(0,1fr);gap:0}.reel{order:-1;position:static;max-width:300px;margin:4px auto 20px}}
@media (max-width:600px){.list{columns:1}dl{grid-template-columns:1fr;gap:2px}dd{margin-bottom:10px}}
"""


def page(path, title, desc, body, crumbs, jsonld=None, image=None, noindex=False):
    canon = f"{BASE}{path}"
    cr = " › ".join(f'<a href="{u}">{e(t)}</a>' if u else e(t) for t, u in crumbs)
    ld = "".join(f'<script type="application/ld+json">{json.dumps(j, ensure_ascii=False)}</script>' for j in (jsonld or []))
    bc = {"@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [
        {"@type": "ListItem", "position": i + 1, "name": t, **({"item": BASE + u} if u else {})} for i, (t, u) in enumerate(crumbs)]}
    return f"""<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{e(title)}</title>
<meta name="description" content="{e(desc)}">
<link rel="canonical" href="{canon}">
{'<meta name="robots" content="noindex,follow">' + chr(10) if noindex else ""}<meta property="og:type" content="website"><meta property="og:site_name" content="NoshScore">
<meta property="og:title" content="{e(title)}"><meta property="og:description" content="{e(desc)}">
<meta property="og:url" content="{canon}"><meta property="og:image" content="{e(image) if image else BASE + '/og-v4.jpg'}">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/favicon.ico" sizes="48x48"><link rel="icon" href="/icon-96.png" type="image/png" sizes="96x96"><link rel="icon" href="/icon.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="/apple-touch-icon.png"><link rel="manifest" href="/manifest.json">
<link rel="preload" href="/fonts/jakarta-800.woff2" as="font" type="font/woff2" crossorigin>
<style>@font-face{{font-family:'Inter';font-style:normal;font-weight:400;font-display:swap;src:url(/fonts/inter-400.woff2) format('woff2')}}@font-face{{font-family:'Inter';font-style:normal;font-weight:500;font-display:swap;src:url(/fonts/inter-500.woff2) format('woff2')}}@font-face{{font-family:'Inter';font-style:normal;font-weight:600;font-display:swap;src:url(/fonts/inter-600.woff2) format('woff2')}}@font-face{{font-family:'Inter';font-style:normal;font-weight:700;font-display:swap;src:url(/fonts/inter-700.woff2) format('woff2')}}@font-face{{font-family:'Plus Jakarta Sans';font-style:normal;font-weight:600;font-display:swap;src:url(/fonts/jakarta-600.woff2) format('woff2')}}@font-face{{font-family:'Plus Jakarta Sans';font-style:normal;font-weight:700;font-display:swap;src:url(/fonts/jakarta-700.woff2) format('woff2')}}@font-face{{font-family:'Plus Jakarta Sans';font-style:normal;font-weight:800;font-display:swap;src:url(/fonts/jakarta-800.woff2) format('woff2')}}</style>
<link rel="stylesheet" href="/seo.css">
<script type="application/ld+json">{json.dumps(bc, ensure_ascii=False)}</script>{ld}
</head><body>
<header><div class="wrap"><a class="wm" href="/" aria-label="NoshScore home">nosh<b>score</b><i></i></a><a class="btn" href="/#/">Search all places</a></div></header>
<main class="wrap">
<nav class="crumbs" aria-label="Breadcrumb">{cr}</nav>
{body}
</main>
<footer><div class="wrap"><nav aria-label="Site"><a href="/">NoshScore</a><a href="/kosher/">Kosher restaurants by area</a><a href="/stories/">Food stories</a><a href="/#/about">About</a><a href="/#/rules">Review rules</a><a href="/#/contact">Contact us</a><a href="/#/privacy">Privacy</a><a href="https://whatsapp.com/channel/0029VbEgO544Y9lnNzrBAs3w" target="_blank" rel="noopener">Follow on WhatsApp</a></nav>
<p>Scores are never for sale. Featured places are always labeled. Hours © OpenStreetMap contributors.</p></div></footer>
<script defer src="/config.js"></script><script defer src="/track.js"></script><script defer src="/install.js"></script>
<!-- Cloudflare Web Analytics: visit counts only, no cookies --><script defer src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon='{{"token": "cb005e76929d4cefbeaec810d453b9dd", "spa": true}}'></script>
</body></html>
"""


def write(site, path, text):
    p = os.path.join(site, path.strip("/"), "index.html") if path.endswith("/") else os.path.join(site, path.strip("/"))
    os.makedirs(os.path.dirname(p), exist_ok=True)
    open(p, "w").write(text)


def sunset_min(lat, lon, d):
    """Minutes after local midnight (EST, UTC-5) of sunset on date d, NOAA formula; close enough for
    'candle lighting is about 4:15 PM'."""
    import math
    n = d.timetuple().tm_yday
    g = 2 * math.pi / 365 * (n - 1 + (18 - 12) / 24)
    eq = 229.18 * (0.000075 + 0.001868 * math.cos(g) - 0.032077 * math.sin(g) - 0.014615 * math.cos(2 * g) - 0.040849 * math.sin(2 * g))
    dec = (0.006918 - 0.399912 * math.cos(g) + 0.070257 * math.sin(g) - 0.006758 * math.cos(2 * g) + 0.000907 * math.sin(2 * g)
           - 0.002697 * math.cos(3 * g) + 0.00148 * math.sin(3 * g))
    ha = math.degrees(math.acos(math.cos(math.radians(90.833)) / (math.cos(math.radians(lat)) * math.cos(dec))
                                - math.tan(math.radians(lat)) * math.tan(dec)))
    return round(720 - 4 * (lon - ha) - eq - 300)


def build_guides(site, data, urls, item, reg_url, headscore):
    """Holiday pages from seo/guides.json. A place is listed for the day when its own website
    (entries in the file) or OpenStreetMap hours (tools/hours.json) show it open that weekday.
    On a Friday, places that close for Shabbat are cut off at candle lighting."""
    gp = os.path.join(os.path.dirname(os.path.abspath(__file__)), "guides.json")
    if not os.path.exists(gp): return []
    cfg = json.load(open(gp))["guides"]
    byid = {r["id"]: r for r in data}
    links = []
    for G in cfg:
        day = date.fromisoformat(G["date"])
        dow = (day.weekday() + 1) % 7          # 0 = Sunday, as in hours "w"
        chk = date.fromisoformat(G["checked"]).strftime("%B %-d, %Y")
        web = {x["id"]: x for x in G.get("web", []) if x["id"] in byid}
        closed = {x["id"]: x for x in G.get("closed", []) if x["id"] in byid}
        unsure = {x["id"] for x in G.get("unsure", [])}   # signs it's closed that day, nothing we can cite: left off
        events = [x for x in G.get("events", []) if x["id"] in byid]

        def credit(x):
            """An entry with no url was sent in by the restaurant itself."""
            return (x.get("from") or "its website", x["url"]) if x.get("url") else ("the restaurant", "")

        def cite(src):
            t = f'({e(src[0])})'
            return f'<a href="{e(src[1])}" rel="noopener nofollow">{t}</a>' if src[1] else t

        def span(r, ivs):
            """'11 AM – 4 PM' for that date; sunset-relative times worked out for the place's own spot."""
            ss = sunset_min(r["g"][0], r["g"][1], day)
            out = []
            for a, b in ivs:
                a = ss + int(a[1:]) if isinstance(a, str) else a
                b = ss + int(b[1:]) if isinstance(b, str) else b
                cut = dow == 5 and not r.get("open_shabbat") and b > ss - 18
                if cut: b = ss - 18
                if b <= a: continue
                out.append(f"{clock(a)} – " + (f"candle lighting ({clock(b)})" if cut else clock(b)))
            return ", ".join(out), (max((b if not isinstance(b, str) else ss + int(b[1:])) for a, b in ivs) if ivs else 0)

        def serves_lunch(r, ivs):
            """Open for at least an hour between noon and 3 PM."""
            ss = sunset_min(r["g"][0], r["g"][1], day)
            mins = lambda t: ss + int(t[1:]) if isinstance(t, str) else t
            return any(min(mins(b), 900) - max(mins(a), 720) >= 60 for a, b in ivs)

        rows = []
        for r in data:
            if r["id"] in closed or r["id"] in unsure: continue
            if re.search(r"temporarily closed|closed for", r.get("note") or "", re.I): continue
            if r["id"] in web:
                ivs, src = web[r["id"]]["hours"], credit(web[r["id"]])
            elif r.get("hours") and (r["hours"].get("w") or [])[dow:dow + 1]:
                h = r["hours"]
                ivs = h["w"][dow]
                src = (("its website", h["url"]) if h.get("src") == "web" and h.get("url") else ("the restaurant", "") if h.get("src") in ("owner", "sign") else ("OpenStreetMap", "https://www.openstreetmap.org/copyright"))
            else:
                continue
            if not ivs: continue
            txt, last = span(r, ivs)
            if not txt: continue
            if G.get("evening_only") and last < 20 * 60: continue    # New Year's Eve: open until 8 PM or later
            if G.get("lunch_only") and not serves_lunch(r, ivs): continue    # New Year's Day: open for lunch before Shabbat
            rows.append((r, txt, src))

        def li(r, txt, src, extra=""):
            v = headscore(r)
            sc = f' · ★ {fmt(v)}' if v is not None else ""
            sub = " · ".join(x for x in [r.get("hood") or r["area"], r.get("cuisine") or r.get("cat")] if x)
            os_ = " · open on Shabbat" if r.get("open_shabbat") else ""
            s = f' {cite(src)}' if src else ""
            return (f'<li><a href="/r/{r["id"]}/">{e(r["n"])}</a><small>{e(sub)}{sc}{e(os_)}</small>'
                    f'<small>{e(G["day_name"])}: {e(txt)}{s}</small>{extra}</li>')

        order = {k: i for i, (k, _, _) in enumerate(REGIONS)}
        rows.sort(key=lambda x: (order[x[0]["reg"]], x[0]["n"].lower()))
        n = len(rows)
        ss_nyc = sunset_min(40.7128, -74.006, day)
        body = [f'<h1>{e(G["h1"])}</h1>']
        if G["key"] == "christmas":
            body.append(f'<p class="lede">Christmas Day falls on {e(G["day_name"])}, this year, so kosher restaurants that open will close before Shabbat. '
                        f'Candle lighting in New York City is about {clock(ss_nyc - 18)}. These {n} kosher places across NYC, New Jersey, Rockland and Long Island post hours that have them open on Fridays.</p>')
            desc = (f"{n} kosher restaurants in NYC, NJ, Monsey and Long Island open on Friday, Dec 25, 2026, including kosher Chinese, "
                    f"with hours. Shabbat starts about {clock(ss_nyc - 18)}.")
        elif G["key"] == "newyearsday":
            body.append(f'<p class="lede">New Year\'s Day is a Friday, so everyone is off and lunch is the meal to plan: kosher kitchens close before Shabbat. '
                        f'Candle lighting in New York City is about {clock(ss_nyc - 18)}. These {n} kosher places across NYC, New Jersey, Rockland, Long Island and Westchester post hours that have them open for lunch on Fridays.</p>')
            desc = (f"{n} kosher restaurants in NYC, NJ, Monsey and Long Island open for lunch on New Year's Day, Friday, Jan 1, 2027, "
                    f"with hours. Shabbat starts about {clock(ss_nyc - 18)}.")
        else:
            body.append(f'<p class="lede">New Year\'s Eve falls on {e(G["day_name"])}, a regular weeknight for kosher restaurants. '
                        f'Here are the kosher New Year\'s Eve parties we found, plus {n} places across NYC, New Jersey, Rockland and Long Island that post hours open until 8 PM or later on Thursdays.</p>')
            names = [byid[x["id"]]["n"].split(" (")[0].replace(" Steakhouse & Bar", "'s").replace("'s's", "'s") for x in events]
            desc = ""
            for k_ in range(len(names), -1, -1):
                lead = f"parties at {', '.join(names[:k_])}, plus " if k_ else "parties, plus "
                desc = f"Kosher New Year's Eve 2026 in NYC and NJ: {lead}{n} kosher restaurants open Thursday night, Dec 31, with hours."
                if len(desc) <= 160: break
        body.append(f'<div class="card"><p style="margin:0">Holiday hours can change. Hours here are each place\'s usual {e(G["day_name"].split(",")[0])} hours, '
                    f'from its own website or OpenStreetMap, checked {chk}. '
                    + ("Where a place announced different hours for the holiday, we show those. " if G["key"] in ("nye", "newyearsday") else "")
                    + {"christmas": "Most haven't posted special Christmas hours, so call ahead before you go.",
                       "newyearsday": "Some places open late or stay closed on New Year\'s Day, so call ahead before you go."}.get(
                           G["key"], "Book ahead for New Year\'s Eve, and call to check late hours.")
                    + '</p></div>')
        if events:
            body.append(f'<h2>New Year\'s Eve parties and specials</h2><ul class="list" style="columns:1">' + "".join(
                f'<li><a href="/r/{x["id"]}/">{e(byid[x["id"]]["n"])}</a><small>{e(byid[x["id"]].get("hood") or byid[x["id"]]["area"])}</small>'
                f'<small>{e(x["text"])} {cite(credit(x))}</small></li>' for x in events) + "</ul>")
        hl = G.get("highlight")
        if hl:
            hrows = [x for x in rows if re.search(hl["match"], f'{x[0].get("cuisine") or ""} {x[0].get("cat") or ""}', re.I)]
            if hrows:
                body.append(f'<h2>{e(hl["title"])}</h2><p>{e(hl["intro"])}</p><ul class="list">' + "".join(li(*x) for x in hrows) + "</ul>")
                if hl.get("more"): body.append(f'<p><a href="{e(hl["more"][0])}">{e(hl["more"][1])}</a></p>')
        body.append(f'<h2>{ {"christmas": "Open on ", "newyearsday": "Open for lunch on "}.get(G["key"], "Open for dinner on ")}{e(G["day_name"])}, by area</h2>')
        for k, name, _ in REGIONS:
            rr = [x for x in rows if x[0]["reg"] == k]
            if not rr: continue
            pretty = name[4:] if name.startswith("the ") else name
            body.append(f'<h3><a href="{reg_url(k)}">{e(pretty)}</a></h3><ul class="list">' + "".join(li(*x) for x in rr) + "</ul>")
        if closed:
            body.append(f'<h2>Closed on {e(G["day_name"])}</h2><ul class="list">' + "".join(
                f'<li><a href="/r/{x["id"]}/">{e(byid[x["id"]]["n"])}</a><small>{e(x["why"][:1].upper() + x["why"][1:])} '
                f'<a href="{e(x["url"])}" rel="noopener nofollow">(source)</a></small></li>' for x in closed.values()) + "</ul>")
        other = [x for x in cfg if x is not G]
        body.append('<div class="acts" style="margin-top:28px"><a class="btn primary" href="/#/">Search all kosher places</a>'
                    + "".join(f'<a class="btn" href="{x["path"]}">{e(x["label"])}</a>' for x in other)
                    + '<a class="btn" href="/kosher/">Browse by area</a></div>')
        body.append('<p class="fine">Know a kosher place that\'s open and missing here? <a href="/#/contact">Tell us</a>. '
                    'Each page shows the hechsher, or says when we haven\'t confirmed one. Places marked open on Shabbat are open Saturdays.</p>')
        ld = {"@context": "https://schema.org", "@type": "ItemList", "name": G["h1"], "numberOfItems": n,
              "itemListElement": [{"@type": "ListItem", "position": i + 1, "url": f"{BASE}/r/{r['id']}/", "name": r["n"]} for i, (r, _, _) in enumerate(rows)]}
        write(site, G["path"], page(G["path"], G["title"], desc, "\n".join(body),
                                    [("NoshScore", "/"), ("By area", "/kosher/"), (G["label"], None)], [ld],
                                    image=BASE + G["image"] if G.get("image") else None))
        urls.append((G["path"], G.get("updated", G["checked"])))
        links.append((G["path"], G["label"], n))
        print(f"guide {G['path']}: {n} places, {len(events)} events, {len(closed)} closed")
    return links


def build_chinese_christmas(site, data, urls, reg_url, headscore):
    """/kosher/chinese-for-christmas/: every kosher Chinese place with its usual hours for Christmas Eve
    (Thursday), Christmas Day (Friday, cut off at candle lighting) and the Saturday night after.
    Hours come from the same sources as the holiday guides; the guides' own 'web' and 'closed' entries win."""
    gp = os.path.join(os.path.dirname(os.path.abspath(__file__)), "guides.json")
    if not os.path.exists(gp): return None
    full = json.load(open(gp))
    C = full.get("chinese_christmas")
    if not C: return None
    path = C["path"]
    xmas = date.fromisoformat(C["date"])
    eve, sat = date.fromordinal(xmas.toordinal() - 1), date.fromordinal(xmas.toordinal() + 1)
    G = {g["date"]: g for g in full["guides"]}
    DAYLBL = lambda d: f"{DAYS[(d.weekday() + 1) % 7][:3]}, {d.strftime('%b')} {d.day}"

    def hours_on(r, d):
        """(text, state) for that date: state is 'open', 'closed' or None when no hours are posted."""
        dow = (d.weekday() + 1) % 7
        g = G.get(d.isoformat()) or {}
        if any(x["id"] == r["id"] for x in g.get("closed", [])): return "closed", "closed"
        ov = next((x for x in g.get("web", []) if x["id"] == r["id"]), None)
        # the New Year's Eve guide holds usual Thursday hours read from each place's own site
        if not ov and dow == 4: ov = next((x for x in (G.get(C.get("thursday_from", "")) or {}).get("web", []) if x["id"] == r["id"]), None)
        w = (r.get("hours") or {}).get("w") or []
        if ov: ivs = ov["hours"]
        elif len(w) > dow: ivs = w[dow]
        else: return "hours not posted, call ahead", None
        ss = sunset_min(r["g"][0], r["g"][1], d)
        out = []
        for a, b in ivs:
            a = ss + int(a[1:]) if isinstance(a, str) else a
            b = ss + int(b[1:]) if isinstance(b, str) else b
            cut = dow == 5 and not r.get("open_shabbat") and b > ss - 18
            if cut: b = ss - 18
            if b <= a: continue
            out.append(f"{clock(a)} – " + (f"candle lighting ({clock(b)})" if cut else clock(b)))
        return (", ".join(out), "open") if out else ("closed", "closed")

    food = lambda r: f'{r.get("cuisine") or ""} {r.get("cat") or ""}'
    live = [r for r in data if not re.search(r"temporarily closed|closed for", r.get("note") or "", re.I)]
    chinese = [r for r in live if re.search(C["match"], food(r), re.I)]
    asian = [r for r in live if r not in chinese and re.search(C["also"], food(r), re.I)]
    order = {k: i for i, (k, _, _) in enumerate(REGIONS)}
    for lst in (chinese, asian): lst.sort(key=lambda r: (order[r["reg"]], r["n"].lower()))
    info = {r["id"]: (hours_on(r, eve), hours_on(r, xmas), hours_on(r, sat)) for r in chinese + asian}

    def li(r):
        v = headscore(r)
        sc = f' · ★ {fmt(v)}' if v is not None else ""
        sub = " · ".join(x for x in [r.get("hood") or r["area"], r.get("cuisine") or r.get("cat"), "Takeout" if r.get("cat") == "Takeout" and r.get("cuisine") else None] if x)
        os_ = " · open on Shabbat" if r.get("open_shabbat") else ""
        th, fr, sa = info[r["id"]]
        lines = f'<small>{DAYLBL(eve)}: {e(th[0])}</small><small>{DAYLBL(xmas)}: {e(fr[0])}</small>'
        if sa[1] == "open": lines += f'<small>{DAYLBL(sat)}{"" if r.get("open_shabbat") else ", after Shabbat"}: {e(sa[0])}</small>'
        return f'<li><a href="/r/{r["id"]}/">{e(r["n"])}</a><small>{e(sub)}{sc}{e(os_)}</small>{lines}</li>'

    n = len(chinese)
    n_eve = sum(1 for r in chinese if info[r["id"]][0][1] == "open")
    n_day = sum(1 for r in chinese if info[r["id"]][1][1] == "open")
    ss_nyc = sunset_min(40.7128, -74.006, xmas)
    y = xmas.year
    body = [f'<h1>Kosher Chinese food for Christmas {y}</h1>',
            f'<p class="lede">Christmas Day is a Friday this year, so the kosher Chinese dinner moves to Christmas Eve, Thursday, Dec 24. '
            f'Here are all {n} kosher Chinese restaurants in NYC, New Jersey, Rockland, Long Island and Westchester: {n_eve} post Thursday night hours, '
            f'and {n_day} are open on Friday, Dec 25, for lunch or takeout before Shabbat. Candle lighting in New York City is about {clock(ss_nyc - 18)}.</p>',
            '<div class="card"><p style="margin:0">Hours here are each place\'s usual Thursday, Friday and Saturday night hours, from its own website or OpenStreetMap. '
            'Christmas is the busiest night of the year for kosher Chinese, so order early and call ahead to check holiday hours.</p></div>',
            '<h2>Kosher Chinese restaurants, by area</h2>']
    for k, name, _ in REGIONS:
        rr = [r for r in chinese if r["reg"] == k]
        if not rr: continue
        pretty = name[4:] if name.startswith("the ") else name
        body.append(f'<h3><a href="{reg_url(k)}">{e(pretty)}</a></h3><ul class="list">' + "".join(li(r) for r in rr) + "</ul>")
    if asian:
        body.append('<h2>More kosher Asian restaurants</h2><p>Not strictly Chinese, but close enough when the craving hits: kosher pan-Asian and noodle spots.</p>'
                    '<ul class="list">' + "".join(li(r) for r in asian) + "</ul>")
    xg = G.get(xmas.isoformat())
    body.append('<div class="acts" style="margin-top:28px"><a class="btn primary" href="/#/">Search all kosher places</a>'
                + (f'<a class="btn" href="{xg["path"]}">Everything open on Christmas Day</a>' if xg else "")
                + '<a class="btn" href="/kosher/">Browse by area</a></div>')
    body.append('<p class="fine">Know a kosher Chinese place that\'s missing here? <a href="/#/contact">Tell us</a>. '
                'Each page shows the hechsher, or says when we haven\'t confirmed one. Places marked open on Shabbat are open Saturdays.</p>')
    title = f"Kosher Chinese Food for Christmas {y} · NYC & NJ | NoshScore"
    desc = (f"All {n} kosher Chinese restaurants in NYC, NJ, Monsey and Long Island with hours for Christmas Eve, Thursday Dec 24, "
            f"and Christmas Day, Friday Dec 25, {y}.")
    ld = {"@context": "https://schema.org", "@type": "ItemList", "name": f"Kosher Chinese food for Christmas {y}", "numberOfItems": n,
          "itemListElement": [{"@type": "ListItem", "position": i + 1, "url": f"{BASE}/r/{r['id']}/", "name": r["n"]} for i, r in enumerate(chinese)]}
    write(site, path, page(path, title, desc, "\n".join(body), [("NoshScore", "/"), ("By area", "/kosher/"), (C["label"], None)], [ld],
                           image=BASE + C["image"] if C.get("image") else None))
    urls.append((path, C["checked"]))
    print(f"guide {path}: {n} Chinese ({n_eve} Thursday night, {n_day} Friday), {len(asian)} other Asian")
    return (path, C["label"], n)


def build_home_from_israel(site, data, urls, item, reg_url, sortkey):
    """/kosher/home-from-israel/: where to take a gap-year student home for winter break, by what they
    missed. Sections come from seo/guides.json and reuse the TOPICS tests; scored places come first."""
    gp = os.path.join(os.path.dirname(os.path.abspath(__file__)), "guides.json")
    if not os.path.exists(gp): return None
    C = json.load(open(gp)).get("home_from_israel")
    if not C: return None
    tests = {t[0]: t[3] for t in TOPICS}
    live = [r for r in data if not re.search(r"temporarily closed|closed for", r.get("note") or "", re.I)]
    order = {k: i for i, (k, _, _) in enumerate(REGIONS)}
    rank = lambda r: (sortkey(r)[0], sortkey(r)[1], order[r["reg"]], r["n"].lower())     # scored first, then by area
    seen = {}

    def ul(rows, sub=lambda r: r.get("hood") or r["area"]):
        for r in rows: seen.setdefault(r["id"], r)
        return '<ul class="list">' + "".join(item(r, sub(r)) for r in rows) + "</ul>"

    def closes(r, dow):
        w = (r.get("hours") or {}).get("w") or []
        return max((b for _, b in w[dow] if not isinstance(b, str)), default=0) if len(w) > dow else 0

    body = ["<h1>Where to take your kid home from Israel</h1>",
            '<p class="lede">Home for winter break, and hungry. After a few months of falafel and schnitzel, these are the kosher meals that taste like '
            "New York and New Jersey: a deli sandwich, a bagel, takeout Chinese, a burger, and one big dinner with everyone at the table.</p>",
            '<div class="card"><p style="margin:0">Places that already have a score come first in each list, then the rest by area. Scores are never for sale, and no restaurant paid to be here.</p></div>']
    for s in C["sections"]:
        rows = sorted((r for r in live if tests[s["topic"]](r) and s.get("type") in (None, r.get("type"))), key=rank)
        if rows: body.append(f'<h2>{e(s["title"])} <span class="fine">{len(rows)}</span></h2><p>{e(s["intro"])}</p>' + ul(rows))
    L = C["late"]
    late = sorted((r for r in live if closes(r, 4) >= L["from"] or closes(r, 6) >= L["from"]), key=rank)

    def when(r):
        th, sa = closes(r, 4), closes(r, 6)
        bits = [f"Thu till {clock(th % 1440)}" if th >= L["from"] else None, f"Sat night till {clock(sa % 1440)}" if sa >= L["from"] else None]
        return " · ".join(x for x in [r.get("hood") or r["area"], *bits] if x)
    if late:
        body.append(f'<h2>{e(L["title"])} <span class="fine">{len(late)}</span></h2><p>{e(L["intro"])} Call ahead, hours can change.</p>' + ul(late, when))
    body.append('<h2>Closer to home</h2><ul class="areas">' + "".join(
        f'<li><a href="{reg_url(k)}">{e(n[4:] if n.startswith("the ") else n)}</a></li>' for k, n, _ in REGIONS if any(r["reg"] == k for r in data)) + "</ul>")
    body.append('<div class="acts" style="margin-top:28px"><a class="btn primary" href="/#/">Search all kosher places</a><a class="btn" href="/#/top">Top rated</a></div>')
    n = len(seen)
    title = "Where to Take Your Kid Home from Israel · Kosher NYC & NJ"
    desc = f"{n} kosher places in NYC, NJ and Long Island for a winter break reunion: delis, bagels, Chinese, burgers, steakhouses and late-night spots, with scores."
    ld = {"@context": "https://schema.org", "@type": "ItemList", "name": "Where to take your kid home from Israel", "numberOfItems": n,
          "itemListElement": [{"@type": "ListItem", "position": i + 1, "url": f"{BASE}/r/{r['id']}/", "name": r["n"]} for i, r in enumerate(seen.values())]}
    write(site, C["path"], page(C["path"], title, desc, "\n".join(body), [("NoshScore", "/"), ("By area", "/kosher/"), (C["label"], None)], [ld],
                                image=BASE + C["image"]))
    urls.append((C["path"], C["updated"]))
    print(f"guide {C['path']}: {n} places, {len(late)} open late")
    return (C["path"], C["label"], n)


def build_day_off(site, data, urls, reg_url, headscore):
    """/kosher/mlk-day-with-kids/: kid-friendly kosher places for a school-free Monday. The main sections list only
    places whose posted Monday hours cover lunch or the afternoon; sections marked any_hours also take places
    with no posted hours and say so. Settings are in seo/guides.json under "day_off"."""
    gp = os.path.join(os.path.dirname(os.path.abspath(__file__)), "guides.json")
    if not os.path.exists(gp): return None
    C = json.load(open(gp)).get("day_off")
    if not C: return None
    day = date.fromisoformat(C["date"])
    dow = (day.weekday() + 1) % 7          # 0 = Sunday, as in hours "w"
    live = [r for r in data if not re.search(r"temporarily closed|closed for", r.get("note") or "", re.I)]
    order = {k: i for i, (k, _, _) in enumerate(REGIONS)}
    seen = {}

    def hours(r):
        """That weekday's intervals: None when no hours are posted, [] when closed."""
        w = (r.get("hours") or {}).get("w") or []
        return w[dow] if len(w) > dow else None

    def daytime(r):
        ivs = hours(r) or []
        return any(not isinstance(a, str) and not isinstance(b, str) and min(b, 1020) - max(a, 660) >= 60 for a, b in ivs)   # an hour or more between 11 AM and 5 PM

    def li(r):
        seen.setdefault(r["id"], r)
        v = headscore(r)
        sc = f' · ★ {fmt(v)}' if v is not None else ""
        sub = " · ".join(x for x in [r.get("hood") or r["area"], r.get("cuisine") or r.get("cat")] if x)
        ivs = hours(r)
        when = "Mondays: " + ", ".join("open 24 hours" if (a, b) == (0, 1440) else f"{clock(a)} – {clock(b)}" for a, b in ivs) if ivs else "Monday hours not posted, call first"
        return f'<li><a href="/r/{r["id"]}/">{e(r["n"])}</a><small>{e(sub)}{sc}</small><small>{e(when)}</small></li>'

    body = [f'<h1>{e(C["h1"])}</h1>', f'<p class="lede">{e(C["lede"])}</p>',
            f'<div class="card"><p style="margin:0">{e(C["note"])}</p></div>']
    for s in C["sections"]:
        rows = [r for r in live if (r["id"] in s["ids"] if "ids" in s else re.search(s["match"], _f(r)))
                and not re.search(s.get("skip", r"$^"), f'{r["n"]} {_f(r)}', re.I)]
        rows = [r for r in rows if daytime(r) or (s.get("any_hours") and hours(r) is None)]
        rows.sort(key=lambda r: (headscore(r) is None, -(headscore(r) or 0), hours(r) is None, order[r["reg"]], r["n"].lower()))
        if rows: body.append(f'<h2>{e(s["title"])} <span class="fine">{len(rows)}</span></h2><p>{e(s["intro"])}</p><ul class="list">' + "".join(map(li, rows)) + "</ul>")
    body.append('<h2>Closer to home</h2><ul class="areas">' + "".join(
        f'<li><a href="{reg_url(k)}">{e(n[4:] if n.startswith("the ") else n)}</a></li>' for k, n, _ in REGIONS if any(r["reg"] == k for r in data)) + "</ul>")
    body.append('<div class="acts" style="margin-top:28px"><a class="btn primary" href="/#/">Search all kosher places</a><a class="btn" href="/#/top">Top rated</a></div>')
    n = len(seen)
    ld = {"@context": "https://schema.org", "@type": "ItemList", "name": C["h1"], "numberOfItems": n,
          "itemListElement": [{"@type": "ListItem", "position": i + 1, "url": f"{BASE}/r/{r['id']}/", "name": r["n"]} for i, r in enumerate(seen.values())]}
    write(site, C["path"], page(C["path"], C["title"], C["desc"].format(n=n), "\n".join(body), [("NoshScore", "/"), ("By area", "/kosher/"), (C["label"], None)], [ld],
                                image=BASE + C["image"]))
    urls.append((C["path"], C["updated"]))
    print(f"guide {C['path']}: {n} places")
    return (C["path"], C["label"], n)


def build_stories(site, data, urls, item, headscore):
    """/stories/ and /stories/<slug>/: a dish's true story with its reel, and the NoshScore places whose own menu
    lists the dish. Text, sources and places are in seo/stories.json; the video and pictures are in stories/<slug>/.
    Only stories marked live are built, newest first (all of them with PREVIEW_STORIES=1)."""
    sp = os.path.join(os.path.dirname(os.path.abspath(__file__)), "stories.json")
    if not os.path.exists(sp): return []
    byid = {r["id"]: r for r in data}
    order = {k: i for i, (k, _, _) in enumerate(REGIONS)}
    cfg = json.load(open(sp))
    live = sorted((S for S in cfg["stories"] if S.get("live") or os.environ.get("PREVIEW_STORIES")), key=lambda S: S["published"], reverse=True)
    if not live: return []
    sec = cfg["section"]

    def cards(L):
        return '<ul class="stories">' + "".join(
            f'<li><a href="/stories/{S["slug"]}/"><img src="/stories/{S["slug"]}/{S["share"]}" width="1200" height="630" alt="" loading="lazy">'
            f'<b>{e(S["label"])}</b><span>{e(S["teaser"])}</span></a></li>' for S in L) + "</ul>"

    for S in live:
        path = f'/stories/{S["slug"]}/'
        places = [(byid[x["id"]], x) for x in S["places"] if x["id"] in byid
                  and not re.search(r"temporarily closed|closed for", byid[x["id"]].get("note") or "", re.I)]
        places.sort(key=lambda x: (headscore(x[0]) is None, -(headscore(x[0]) or 0), order[x[0]["reg"]], x[0]["n"].lower()))
        n = len(places)

        def li(r, x):
            v = headscore(r)
            sc = f' · <span class="{ "s-hi" if v >= 8.5 else "s-mid" if v >= 7 else ""}">★ {fmt(v)}</span>' if v is not None else ""
            sub = " · ".join(b for b in [r.get("hood") or r["area"], r.get("cert") or ("self-certified" if r.get("self") else "hechsher not confirmed yet"),
                                         "open on Shabbat" if r.get("open_shabbat") else None] if b)
            return (f'<li><a href="/r/{r["id"]}/">{e(r["n"])}</a><small>{e(sub)}{sc}</small>'
                    f'<small>{e(x["has"])} <a href="{e(x["menu"])}" rel="noopener nofollow" style="font-weight:400;color:var(--mute);text-decoration:underline">(menu)</a></small></li>')

        def block(b):
            if "list" in b: return "<ol>" + "".join(f"<li>{e(t)}</li>" for t in b["list"]) + "</ol>"
            if "ul" in b: return "<ul>" + "".join(f"<li>{e(t)}</li>" for t in b["ul"]) + "</ul>"
            if "img" in b: return (f'<figure><img src="{path}{b["img"]}" width="{b["w"]}" height="{b["h"]}" alt="{e(b["alt"])}" loading="lazy">'
                                   f'<figcaption>{e(b["cap"])}</figcaption></figure>')
            if "h" in b: return f'<h2>{e(b["h"])}</h2>'
            return f'<p>{e(b["p"])}</p>'

        also = ""
        if S.get("also"):    # the best scored places of the same cuisine
            A = S["also"]
            top = sorted((r for r in data if headscore(r) is not None and re.search(A["match"], _f(r)) and r["id"] not in {x["id"] for x in S["places"]}
                          and not re.search(r"temporarily closed|closed for", r.get("note") or "", re.I)), key=lambda r: (-headscore(r), r["n"].lower()))[:A["max"]]
            also = (f'<h2>{e(A["title"])}</h2><p>{e(A["intro"])}</p><ul class="list">{"".join(item(r, r.get("hood") or r["area"]) for r in top)}</ul>' if top else "") + \
                   f'<p><a href="{e(A["more"][0])}">{e(A["more"][1])}</a></p>'
        others = [x for x in live if x is not S][:4]
        V = S["video"]
        chk = date.fromisoformat(S["places_checked"]).strftime("%B %-d, %Y")
        body = (f'<h1>{e(S["h1"])}</h1><p class="lede">{e(S["lede"])}</p>'
                f'<div class="storytop"><article class="story">{"".join(map(block, S["body"]))}</article>'
                f'<figure class="reel"><video controls playsinline preload="none" poster="{path}{V["poster"]}" aria-label="{e(V["name"])}"><source src="{path}{V["file"]}" type="video/mp4"></video>'
                f'<figcaption>{e(V["caption"])}</figcaption></figure></div>'
                f'<h2>{e(S["places_title"])}</h2><p>{e(S["places_intro"].format(n=n))}</p><ul class="list">{"".join(li(*x) for x in places)}</ul>'
                f'<p class="fine">Menus checked {chk}. Know a kosher place that belongs here? <a href="/#/contact">Tell us</a>.</p>{also}'
                f'<div class="card"><p style="margin:0 0 14px">{e(S["ask"])}</p><div class="acts" style="margin:0"><a class="btn primary" href="/#/">Search all kosher places</a><a class="btn" href="/kosher/">Browse by area</a></div></div>'
                f'<h2>Sources</h2><ul class="fine">{"".join(f"""<li><a href="{e(u)}" rel="noopener">{e(t)}</a></li>""" for t, u in S["sources"])}</ul>'
                + (f'<h2>More food stories</h2>{cards(others)}' if others else ""))
        img = f'{BASE}{path}{S["share"]}'
        desc = S["desc"].format(n=n)
        org = {"@type": "Organization", "name": "NoshScore", "url": BASE + "/"}
        ld = [{"@context": "https://schema.org", "@type": "Article", "headline": S["h1"], "description": desc, "image": [img], "datePublished": S["published"],
               "dateModified": S["updated"], "author": org, "publisher": org, "mainEntityOfPage": BASE + path},
              {"@context": "https://schema.org", "@type": "VideoObject", "name": V["name"], "description": V["desc"], "uploadDate": V["uploaded"] + f'T{V.get("time", "16:30")}:00-05:00',
               "duration": V["duration"], "thumbnailUrl": [f'{BASE}{path}{V["poster"]}'], "contentUrl": f'{BASE}{path}{V["file"]}'}]
        write(site, path, page(path, S["title"], desc, body, [("NoshScore", "/"), (sec["h1"], "/stories/"), (S["label"], None)], ld, image=img))
        urls.append((path, S["updated"]))
        print(f"story {path}: {n} places")
    ld = {"@context": "https://schema.org", "@type": "ItemList", "name": sec["h1"], "numberOfItems": len(live),
          "itemListElement": [{"@type": "ListItem", "position": i + 1, "url": f'{BASE}/stories/{S["slug"]}/', "name": S["h1"]} for i, S in enumerate(live)]}
    write(site, "/stories/", page("/stories/", sec["title"], sec["desc"], f'<h1>{e(sec["h1"])}</h1><p class="lede">{e(sec["lede"])}</p>{cards(live)}',
                                  [("NoshScore", "/"), (sec["h1"], None)], [ld], image=f'{BASE}/stories/{live[0]["slug"]}/{live[0]["share"]}'))
    urls.append(("/stories/", max([sec["updated"]] + [S["updated"] for S in live])))
    return [(f'/stories/{S["slug"]}/', S["label"]) for S in live]


def main():
    data_path, site = sys.argv[1], sys.argv[2]
    data = json.load(open(data_path))
    scores = json.load(open(sys.argv[3])) if len(sys.argv) > 3 else fetch_scores()
    if isinstance(scores, list): scores = {s["restaurant_id"]: s for s in scores}
    photos = fetch_photos()
    open(os.path.join(site, "seo.css"), "w").write(CSS.strip() + "\n")

    def headscore(r):
        s = scores.get(r["id"]) or {}
        return s.get("official_score") if s.get("official_score") is not None else (
            s.get("community_score") if (s.get("community_count") or 0) >= 3 else None)

    def sortkey(r):
        v = headscore(r)
        return (v is None, -(v or 0), r["n"].lower())

    # area pages: region -> area (borough/town); NYC also neighborhoods
    by_reg = defaultdict(list); by_area = defaultdict(list); by_hood = defaultdict(list)
    for r in data:
        by_reg[r["reg"]].append(r); by_area[(r["reg"], r["area"])].append(r)
        if r["reg"] == "nyc" and r.get("hood"): by_hood[r["hood"]].append(r)
    reg_url = lambda k: f"/kosher/{REGSLUG[k]}/"
    multi_area = {k for k in REG if len({r["area"] for r in by_reg[k]}) > 1}

    def area_url(reg, area):
        if reg not in multi_area or len(by_area[(reg, area)]) < MIN_AREA: return reg_url(reg)
        return f"{reg_url(reg)}{slug(area)}/"

    def hood_url(h):
        return f"/kosher/nyc/{slug(h)}/" if h and len(by_hood[h]) >= MIN_AREA else None

    def item(r, sub=None):
        v = headscore(r)
        sc = f' · <span class="{ "s-hi" if v >= 8.5 else "s-mid" if v >= 7 else ""}">★ {fmt(v)}</span>' if v is not None else ""
        bits = [x for x in [r.get("type"), r.get("cuisine") if r.get("cuisine") != r.get("type") else None, sub] if x]
        return f'<li><a href="/r/{r["id"]}/">{e(r["n"])}</a><small>{e(" · ".join(bits))}{sc}</small></li>'

    urls = [("/", None), ("/kosher/", None)]
    hidden = []         # restaurant pages kept out of Google for now (see "thin" below)

    # ---- restaurant pages
    for r in data:
        s = scores.get(r["id"]) or {}
        off, com, cnt = s.get("official_score"), s.get("community_score"), s.get("community_count") or 0
        loc = where(r)
        t = tier(r.get("price"))
        tl = (r.get("type") or "").lower()
        tags = [f'<li class="{tl}">{e(r["type"])}</li>' if tl in ("meat", "dairy", "pareve") else "",
                f'<li>{e(r["cuisine"])}</li>' if r.get("cuisine") and r["cuisine"] not in (r.get("cat"), r.get("type")) else "", f'<li>{e(r["cat"])}</li>' if r.get("cat") else "",
                f'<li>{e(r["cert"])}</li>' if r.get("cert") else '<li class="self">Self-certified</li>' if r.get("self") else '<li class="warn">Hechsher not confirmed yet</li>',
                '<li class="shab">Open on Shabbat</li>' if r.get("open_shabbat") else ""]
        price = f'<span class="ptier" aria-label="Price {t} of 4">{"$" * t}<i aria-hidden="true">{"$" * (4 - t)}</i></span> {e(r["price"])} per person' if t else ""
        web = r.get("web") if re.match(r"https?://[^\s\"'<>]+$", r.get("web") or "") else None   # the restaurant's own site
        maps = f"https://www.google.com/maps/search/?api=1&query={urllib.request.quote(r['n'] + ', ' + (r.get('ad') or r['area']))}"
        au = area_url(r["reg"], r["area"]); hu = hood_url(r.get("hood"))
        area_links = " · ".join(x for x in [f'<a href="{hu}">{e(r["hood"])}</a>' if hu else e(r.get("hood") or ""),
                                            f'<a href="{au}">{e(r["area"])}</a>', f'<a href="{reg_url(r["reg"])}">{e(REG[r["reg"]][0])}</a>'] if x)
        facts = [("Address", f'<a href="{maps}" data-count="address" data-place="{r["id"]}" rel="noopener">{e(r.get("ad") or r["area"])}</a>'),
                 ("Area", area_links),
                 ("Website", f'<a href="{e(web)}" data-count="website" data-place="{r["id"]}" target="_blank" rel="noopener">{e(urllib.parse.urlparse(web).netloc.removeprefix("www."))}</a>') if web else None,
                 ("Hechsher", e(r["cert"]) if r.get("cert") else "Self-certified. The restaurant says it's kosher. We haven't confirmed a certifier." if r.get("self") else "Not confirmed yet"),
                 ("Price", price) if price else None,
                 ("Last checked", e(date.fromisoformat(r["checked"]).strftime("%B %-d, %Y"))) if r.get("checked") else None]
        facts = "".join(f"<dt>{a}</dt><dd>{b}</dd>" for a, b in [f for f in facts if f])
        hrs = ""
        if r.get("hours"):
            rows = "".join(f"<tr><td>{d}</td><td>{e(x)}</td></tr>" for d, x in hours_rows(r["hours"]))
            h = r["hours"]
            if h.get("src") == "web" and re.match(r"https?://[^\s\"'<>]+$", h.get("url") or ""):
                when = f', last checked {date.fromisoformat(h["cd"]).strftime("%B %-d, %Y")}' if h.get("cd") else ""
                src = f'Hours from <a href="{e(h["url"])}" target="_blank" rel="noopener">{e(r["n"])}\'s website</a>{when}'
            elif h.get("src") == "sign":
                when = f', seen {date.fromisoformat(h["cd"]).strftime("%B %-d, %Y")}' if h.get("cd") else ""
                src = f'Hours from the sign on the door at {e(r["n"])}{when}'
            elif h.get("src") == "owner":
                when = f', {date.fromisoformat(h["cd"]).strftime("%B %-d, %Y")}' if h.get("cd") else ""
                src = f'Hours sent to NoshScore by {e(r["n"])}{when}'
            else:
                src = "Hours from OpenStreetMap"
            hrs = f'<h2>Hours</h2><table>{rows}</table><p class="fine">{src}. Friday, holiday and Chol Hamoed hours often change, so call ahead.</p>'
        sc = []
        if off is not None: sc.append(f'<div class="score"><b class="{"s-hi" if off >= 8.5 else "s-mid" if off >= 7 else ""}">{fmt(off)}</b><span>NoshScore official review</span></div>')
        if cnt: sc.append(f'<div class="score"><b>{fmt(com)}</b><span>Community, {cnt} rating{"s" if cnt != 1 else ""}</span></div>')
        scorebox = (f'<div class="card"><div class="scores">{"".join(sc)}</div></div>' if sc else
                    f'<div class="card"><p style="margin:0">Not scored yet. Been there? <a href="/#/r/{r["id"]}">Be the first to rate {e(r["n"])}</a>.</p></div>')
        note = f'<p><strong>{e(r["note"])}</strong></p>' if r.get("note") else ""
        about = f'<p class="about">{e(r["about"])}</p>' if r.get("about") else ""
        near = sorted([x for x in by_area[(r["reg"], r["area"])] if x["id"] != r["id"]], key=lambda x: (x.get("hood") != r.get("hood"), sortkey(x)))[:10]
        nearhtml = f'<h2>More kosher places in {e(r.get("hood") or r["area"])}</h2><ul class="list">{"".join(item(x) for x in near)}</ul>' if near else ""
        cuis = r.get("cuisine")
        ph = photos.get(r["id"], [])
        hero = (f'<figure class="hero-img"><img src="{e(ph[0]["url"])}" alt="{e(r["n"])}">' +
                (f'<figcaption>{credit_html(ph[0]["credit"])}</figcaption>' if ph[0].get("credit") else "") + "</figure>") if ph else ""
        more = f'<h2>Photos</h2><div class="pics">{"".join(f"""<img src="{e(x["url"])}" alt="{e(r["n"])}" loading="lazy">""" for x in ph[1:])}</div>' if len(ph) > 1 else ""
        body = f"""{hero}<h1>{e(r["n"])}</h1>
<p class="lede">A {e(kind(r))}{f" serving {e(cuis)} food" if cuis and cuis.lower() not in (r.get("cat") or "").lower() and cuis != r.get("type") else ""} in {e(loc)}.</p>
{about}<ul class="tags">{"".join(tags)}</ul>{note}
<div class="acts"><a class="btn primary" href="/#/r/{r["id"]}">Rate it or read reviews</a><a class="btn" href="{maps}" data-count="directions" data-place="{r["id"]}" rel="noopener">Directions</a>{f'<a class="btn" href="{e(web)}" data-count="website" data-place="{r["id"]}" target="_blank" rel="noopener">Website</a>' if web else ""}</div>
{scorebox}
<div class="card"><dl>{facts}</dl></div>
{more}{hrs}{nearhtml}
<p class="fine">Have a photo of {e(r["n"])}? <a href="/#/photos/{r["id"]}">Add it here</a>.</p>"""
        # What people searching a restaurant's name want to know, up front: is it kosher,
        # under which hechsher, meat or dairy, what's on the menu, and how it scores.
        # Google shows about 155 characters of the description and 60 of the title, so
        # both are built in order of importance and trimmed to fit.
        tw = (r.get("type") or "").lower()
        food = (r.get("cuisine") or r.get("cat") or "restaurant").replace(" / ", " & ")
        if not re.match(r"(Israeli|Chinese|Italian|Japanese|Persian|Bukharian|Moroccan|Yemenite|Mexican|Thai|Indian|Korean|Asian|Middle Eastern|Mediterranean|American|French|Georgian|Uzbek|Argentin|Brazilian|Kosher|Jewish|Ashkenazi|Sephardi|Russian|Ukrainian|Hungarian|Polish|Spanish|Greek|Turkish|Lebanese|Syrian|Iraqi|Ethiopian|Tex|New York)", food):
            food = food[:1].lower() + food[1:]
        place = r.get("hood") or r["area"]
        sp = search_place(r)
        lead = (f'{r["n"]} in {place}{f" ({sp} area)" if sp != place else ""}: kosher' +
                (f' {tw}' if tw in ("meat", "dairy", "pareve") and tw not in food.lower() else "") + f' {food}' +
                (f' under {r["cert"]}' if r.get("cert") else "") + ".")
        bits = [lead]
        if r.get("open_shabbat"): bits.append("Open on Shabbat.")
        if off is not None: bits.append(f"NoshScore {fmt(off)}/10.")
        elif cnt: bits.append(f"Community score {fmt(com)}/10 from {cnt} rating{'s' if cnt != 1 else ''}.")
        if r.get("about"):   # the menu sentence: the second one when the first only says where it is
            ss = [x.strip() for x in re.split(r"(?<=\.)\s+", r["about"]) if x.strip()]
            menu = ss[1] if len(ss) > 1 else ss[0]
            room = 158 - len(" ".join(bits)) - 1 - (len(" Hours and reviews.") if r.get("hours") else 0)
            if len(menu) > room:
                head = menu[:room - 1]
                cut = head.rsplit(",", 1)[0] if "," in head else ""
                if len(cut) < 0.7 * len(head): cut = head.rsplit(" ", 1)[0]
                cut = re.sub(r"\s+(and|or|with|like|plus|the|a|of|in)$", "", cut.rstrip(" ,;"))
                menu = cut + "…" if room > 40 else ""
            if menu: bits.append(menu)
        tail = (["Hours, address and reviews.", "Hours and reviews."] if r.get("hours") else ["Address, directions and reviews."])
        if r.get("price") and not r.get("about"): bits.append(f'{r["price"]} per person.')
        for t_ in tail:
            if len(" ".join(bits + [t_])) <= 160: bits.append(t_); break
        desc = " ".join(bits)
        ld = {"@context": "https://schema.org", "@type": "Restaurant", "name": r["n"], "url": f"{BASE}/r/{r['id']}/",
              "address": {"@type": "PostalAddress", "streetAddress": (r.get("ad") or "").split(",")[0], "addressLocality": r.get("hood") or r["area"],
                          "addressRegion": REG[r["reg"]][1], "addressCountry": "US"},
              "geo": {"@type": "GeoCoordinates", "latitude": r["g"][0], "longitude": r["g"][1]},
              "servesCuisine": [x for x in ["Kosher", r.get("cuisine")] if x]}
        if web: ld["sameAs"] = web
        if r.get("price"): ld["priceRange"] = r["price"]
        if ph: ld["image"] = [x["url"] for x in ph[:5]]
        if cnt: ld["aggregateRating"] = {"@type": "AggregateRating", "ratingValue": fmt(com), "bestRating": "10", "worstRating": "0", "ratingCount": cnt}
        headv = off if off is not None else (com if cnt else None)
        # Title: name and the place people type with it, then what the page answers.
        # Only promise hours or a menu when the page has them.
        offers = (["Menu"] if r.get("about") else []) + (["Hours"] if r.get("hours") else []) + (["Hechsher"] if r.get("cert") else [])
        food_s = food + (f" · {fmt(headv)}/10" if headv is not None else "")
        nm = r["n"] if sp.lower() in r["n"].lower() or "(" in r["n"] else f'{r["n"]}, {sp}'
        join = lambda o: o[0] if len(o) == 1 else ", ".join(o[:-1]) + " & " + o[-1]
        title = next((t_ for pat in ("{nm} · Kosher {food} · {ot} | NoshScore", "{nm} · Kosher {food} · {ot}")
                      for k_ in range(len(offers), 0, -1)
                      for t_ in [pat.format(nm=nm, food=food_s, ot=join(offers[:k_]))] if len(t_) <= 62), None)
        if not title:   # too long for any extra: name, place and food only (Google trims past ~60)
            title = f"{nm} · Kosher {food_s}" + (" | NoshScore" if len(f"{nm} · Kosher {food_s} | NoshScore") <= 62 else "")
        crumbs = [("NoshScore", "/"), (re.sub(r"^the ", "", REG[r["reg"]][0]), reg_url(r["reg"]))]
        if au != reg_url(r["reg"]): crumbs.append((r["area"], au))
        crumbs.append((r["n"], None))
        # A page with nothing but a name and address is kept out of Google (noindex, not in the sitemap)
        # until it has a description, hours, a score or a photo. It stays on the site and in the lists.
        thin = not (r.get("about") or r.get("hours") or sc or ph)
        write(site, f"/r/{r['id']}/", page(f"/r/{r['id']}/", title, desc, body, crumbs, [ld], ph[0]["url"] if ph else None, noindex=thin))
        if thin: hidden.append(r["id"])
        else: urls.append((f"/r/{r['id']}/", r.get("checked")))

    # ---- food + area pages: /kosher/<area path>/<food>/, e.g. /kosher/nyc/brooklyn/sushi/
    # Built for every region, town/borough and NYC neighborhood page, only when at least MIN_COMBO
    # open places match, and never when the same list already has a page (the same food in the
    # wider area, or an earlier food in the same area).
    nodes = []          # (url, name for headings, places, ancestor urls, crumbs up to the area)
    for k, name, st in REGIONS:
        if not by_reg[k]: continue
        pretty = name[4:] if name.startswith("the ") else name
        nodes.append((reg_url(k), REGION_FOOD_NAME.get(k, name), by_reg[k], [], [("NoshScore", "/"), (pretty, reg_url(k))]))
        for a in sorted({r["area"] for r in by_reg[k]}):
            u = area_url(k, a)
            if u != reg_url(k):
                nodes.append((u, (f"the {a}" if a in THE else a) if k == "nyc" else f"{a}, {st}", by_area[(k, a)], [reg_url(k)],
                              [("NoshScore", "/"), (pretty, reg_url(k)), (a, u)]))
    for h in sorted(by_hood):
        u = hood_url(h)
        if not u: continue
        boro = by_hood[h][0]["area"]; bu = area_url("nyc", boro)
        anc = ([bu] if bu != reg_url("nyc") else []) + [reg_url("nyc")]
        nodes.append((u, HOOD_FULL.get(h, f"the {h}" if h in THE else h), by_hood[h], anc, [("NoshScore", "/"), ("New York City", reg_url("nyc"))]
                      + ([(boro, bu)] if bu != reg_url("nyc") else []) + [(h, u)]))
    cap = lambda t: t[:1].upper() + t[1:]
    is_open = lambda r: not re.search(r"temporarily closed|closed for", r.get("note") or "", re.I)
    combo_sets = {}     # (area url, food slug) -> frozenset of ids, for the duplicate checks
    combos = defaultdict(list)   # area url -> [(food url, label, count)]
    pending = []
    for u, name, places, anc, crumbs in nodes:
        seen = set()
        for ts, h1, noun, test in TOPICS:
            pl = [r for r in places if is_open(r) and test(r)]
            ids = frozenset(r["id"] for r in pl)
            if len(pl) < MIN_COMBO or ids in seen: continue
            if any(combo_sets.get((a, ts)) == ids for a in anc): continue   # same list as the wider area
            if len(ids) == len([r for r in places if is_open(r)]): continue   # same list as the area page itself
            seen.add(ids); combo_sets[(u, ts)] = ids
            assert not any(n[0] == f"{u}{ts}/" for n in nodes), f"food page would replace an area page: {u}{ts}/"
            pending.append((u, name, pl, crumbs, ts, h1, noun))
            combos[u].append((f"{u}{ts}/", cap(h1.removeprefix("Kosher ").replace(" restaurants", "")), len(pl)))
    node_by_url = {n[0]: n for n in nodes}

    def food_item(r, show_where):
        v = headscore(r)
        sc = f' · <span class="{ "s-hi" if v >= 8.5 else "s-mid" if v >= 7 else ""}">★ {fmt(v)}</span>' if v is not None else ""
        t = tier(r.get("price"))
        bits = [x for x in [r.get("type"), r.get("cuisine") if r.get("cuisine") != r.get("type") else None,
                            (r.get("hood") or r["area"]) if show_where else None,
                            r.get("cert") or ("self-certified" if r.get("self") else "hechsher not confirmed yet"), "$" * t if t else None,
                            "open on Shabbat" if r.get("open_shabbat") else None] if x]
        return f'<li><a href="/r/{r["id"]}/">{e(r["n"])}</a><small>{e(" · ".join(bits))}{sc}</small></li>'

    def in_place(name):
        return f"on {name}" if name.startswith("the Upper") else f"in {name}"

    hidden_ids = set(hidden)
    indexed = []        # id sets of the food pages Google gets; wider areas come first in pending
    food_hidden = 0
    for u, name, pl, crumbs, ts, h1, noun in pending:
        path = f"{u}{ts}/"
        ids = combo_sets[(u, ts)]
        weak = (len(ids) < INDEX_COMBO or len(ids - hidden_ids) < INDEX_FILLED
                or any(len(ids & o) / len(ids | o) >= INDEX_OVERLAP for o in indexed))
        if weak: food_hidden += 1
        else: indexed.append(ids)
        pl = sorted(pl, key=sortkey)
        scored = [x for x in pl if headscore(x) is not None]
        timed = [x for x in pl if x.get("hours")]
        n = len(pl)
        heading = f"{h1} {in_place(name)}"
        types = defaultdict(int)
        for x in pl: types[(x.get("type") or "").split("/")[0]] += 1
        mix = ", ".join(f"{c} {t.lower()}" for t, c in sorted(types.items(), key=lambda kv: -kv[1]) if t in ("Meat", "Dairy", "Pareve"))
        certs = defaultdict(int)
        for x in pl:
            if x.get("cert"): certs[x["cert"]] += 1
        cert_s = ", ".join(f"{c} ({k})" for c, k in sorted(certs.items(), key=lambda kv: (-kv[1], kv[0]))[:4])
        tiers = sorted({tier(x.get("price")) for x in pl} - {0})
        shab = sum(1 for x in pl if x.get("open_shabbat"))
        wheres = {x.get("hood") or x["area"] for x in pl}
        lede = (f'{n} {noun} {e(in_place(name))}' + (f" ({mix})" if mix and ts not in ("dairy", "meat") else "") +
                (f", {len(timed)} with opening hours listed." if timed else ".") +
                (f' The highest scored right now is <a href="/r/{scored[0]["id"]}/">{e(scored[0]["n"])}</a> at {fmt(headscore(scored[0]))}.' if scored else ""))
        facts = []
        if cert_s: facts.append(f"Hechsherim here: {e(cert_s)}.")
        if len(tiers) > 1:
            lo = next(x["price"] for x in pl if tier(x.get("price")) == tiers[0])
            hi = next(x["price"] for x in pl if tier(x.get("price")) == tiers[-1])
            facts.append(f"Prices run from about {e(lo)} to {e(hi)} per person.")
        if shab: facts.append(f'{shab} {"is" if shab == 1 else "are"} open on Shabbat.')
        others = [x for x in combos[u] if x[0] != path]
        wider = [(a, node_by_url[a][1]) for a in node_by_url[u][3] if (a, ts) in combo_sets]
        narrower = [(n_[0], n_[1]) for n_ in nodes if u in n_[3] and (n_[0], ts) in combo_sets and u == n_[3][0]]
        body = [f"<h1>{e(heading)}</h1>", f'<p class="lede">{lede}</p>']
        if facts: body.append(f'<p>{" ".join(facts)}</p>')
        body.append(f'<div class="acts"><a class="btn primary" href="/#/">Search and map them on NoshScore</a><a class="btn" href="{u}">All kosher places {e(in_place(name))}</a></div>')
        body.append(f'<h2>{"All " + str(n) if n > 1 else "The"} {e(noun)}{", best scored first" if scored else ""}</h2>'
                    f'<ul class="list">{"".join(food_item(x, len(wheres) > 1) for x in pl)}</ul>')
        if narrower:
            body.append(f'<h2>By area</h2><ul class="areas">' + "".join(
                f'<li><a href="{a}{ts}/">{e(nm.removeprefix("the "))} <span class="fine">{len(combo_sets[(a, ts)])}</span></a></li>' for a, nm in narrower) + "</ul>")
        if wider:
            body.append(f'<p>See also: ' + " · ".join(f'<a href="{a}{ts}/">{e(h1)} {e(in_place(nm))}</a>' for a, nm in wider) + ".</p>")
        if others:
            body.append(f'<h2>More kosher food {e(in_place(name))}</h2><ul class="areas">' + "".join(
                f'<li><a href="{a}">{e(l)} <span class="fine">{c}</span></a></li>' for a, l, c in others) + "</ul>")
        body.append('<p class="fine">Know a place that belongs here? <a href="/#/contact">Tell us</a>. Scores are never for sale.</p>')
        top3 = ", ".join(x["n"] for x in (scored or pl)[:3])
        desc = f"{n} {noun} {in_place(name)}, {"best scored first" if scored else "including"}: {top3}. Hechsher, prices and hours where known."
        if len(desc) > 160: desc = f"{n} {noun} {in_place(name)}, with hechsher, prices and hours where known."
        title = next((t_ for t_ in (f"{heading} · {n} places{', rated' if scored else ''} | NoshScore", f"{heading} | NoshScore", heading)
                      if len(t_) <= 62), heading)
        ld = {"@context": "https://schema.org", "@type": "ItemList", "name": heading, "numberOfItems": n,
              "itemListElement": [{"@type": "ListItem", "position": i + 1, "url": f"{BASE}/r/{r['id']}/", "name": r["n"]} for i, r in enumerate(pl)]}
        write(site, path, page(path, title, desc, "\n".join(body), crumbs + [(cap(h1.removeprefix("Kosher ")), None)], [ld], noindex=weak))
        if not weak: urls.append((path, max((x.get("checked") or "") for x in pl) or None))
    print(f"food pages: {len(pending)}, {food_hidden} of them kept out of Google until they are fuller")

    def food_links(u):
        c = combos.get(u)
        return f'<h2>By food</h2><ul class="areas">{"".join(f"""<li><a href="{a}">{e(l)} <span class="fine">{n}</span></a></li>""" for a, l, n in c)}</ul>' if c else ""

    # ---- area pages
    def listing(path, name, places, crumbs, sub_links="", intro=""):
        sub_links = food_links(path) + sub_links
        places = sorted(places, key=sortkey)
        scored = [x for x in places if headscore(x) is not None]
        types = defaultdict(int)
        for x in places: types[x.get("type") or "Other"] += 1
        mix = ", ".join(f'{n} {t.lower()}' for t, n in sorted(types.items(), key=lambda kv: -kv[1]) if t in ("Meat", "Dairy", "Pareve"))
        top = f' The highest scored right now is <a href="/r/{scored[0]["id"]}/">{e(scored[0]["n"])}</a> at {fmt(headscore(scored[0]))}.' if scored else ""
        sub = lambda x: x.get("hood") if x["reg"] == "nyc" and x.get("hood") != name else (x["area"] if x["area"] != name else None)
        body = f"""<h1>Kosher restaurants in {e(name)}</h1>
<p class="lede">{len(places)} kosher places{f" ({mix})" if mix else ""}, with hechsher, prices, hours and scores.{top}</p>{intro}
<div class="acts"><a class="btn primary" href="/#/">Search and map them on NoshScore</a></div>
{sub_links}<h2>All {len(places)} places{", best scored first" if scored else ""}</h2><ul class="list">{"".join(item(x, sub(x)) for x in places)}</ul>"""
        desc = f"{len(places)} kosher restaurants in {name}: meat, dairy and pareve, with hechsher, prices, hours and scores out of ten."
        write(site, path, page(path, f"Kosher restaurants in {name} · scores, hours & hechsher | NoshScore", desc, body, crumbs))
        urls.append((path, max((x.get("checked") or "") for x in places) or None))

    reg_links = []
    for k, name, st in REGIONS:
        places = by_reg[k]
        if not places: continue
        pretty = name[4:] if name.startswith("the ") else name
        subs = ""
        if k in multi_area:
            areas = sorted({r["area"] for r in places}, key=lambda a: (-len(by_area[(k, a)]), a))
            links = [f'<li><a href="{area_url(k, a)}">{e(a)} <span class="fine">{len(by_area[(k, a)])}</span></a></li>' for a in areas if area_url(k, a) != reg_url(k)]
            if k == "nyc":
                hoods = sorted([h for h in by_hood if hood_url(h)], key=lambda h: (-len(by_hood[h]), h))
                links_h = [f'<li><a href="{hood_url(h)}">{e(h)} <span class="fine">{len(by_hood[h])}</span></a></li>' for h in hoods]
                subs = f'<h2>By borough</h2><ul class="areas">{"".join(links)}</ul><h2>By neighborhood</h2><ul class="areas">{"".join(links_h)}</ul>'
            elif links:
                subs = f'<h2>By town</h2><ul class="areas">{"".join(links)}</ul>'
        listing(reg_url(k), pretty, places, [("NoshScore", "/"), ("By area", "/kosher/"), (pretty, None)], subs)
        reg_links.append(f'<li><a href="{reg_url(k)}">{e(pretty)} <span class="fine">{len(places)}</span></a></li>')
        for a in {r["area"] for r in places}:
            u = area_url(k, a)
            if u != reg_url(k):
                label = a if k == "nyc" else f"{a}, {st}"
                listing(u, label, by_area[(k, a)], [("NoshScore", "/"), (pretty, reg_url(k)), (a, None)])
    for h in by_hood:
        u = hood_url(h)
        if not u: continue
        boro = by_hood[h][0]["area"]
        crumbs = [("NoshScore", "/"), ("New York City", reg_url("nyc"))] + ([(boro, area_url("nyc", boro))] if area_url("nyc", boro) != reg_url("nyc") else []) + [(h, None)]
        listing(u, f"{h}, {boro}" if h != boro else h, by_hood[h], crumbs)

    # ---- holiday guides (seo/guides.json): e.g. /kosher/christmas-day/, /kosher/new-years-eve/
    guide_links = build_guides(site, data, urls, item, reg_url, headscore)
    cc = build_chinese_christmas(site, data, urls, reg_url, headscore)
    if cc: guide_links.append(cc)
    hi = build_home_from_israel(site, data, urls, item, reg_url, sortkey)
    if hi: guide_links.append(hi)
    do = build_day_off(site, data, urls, reg_url, headscore)
    if do: guide_links.append(do)
    story_links = build_stories(site, data, urls, item, headscore)

    body = f"""<h1>Kosher restaurants by area</h1>
<p class="lede">{len(data)} kosher places across New York City, New Jersey, Rockland, Long Island and Westchester, each with its hechsher where confirmed, price, hours and an honest score out of ten.</p>
<ul class="areas">{"".join(reg_links)}</ul>
{f'<h2>Holiday guides</h2><ul class="areas">{"".join(f"""<li><a href="{u}">{e(l)} <span class="fine">{n}</span></a></li>""" for u, l, n in guide_links)}</ul>' if guide_links else ""}
{f'<h2><a href="/stories/" style="color:inherit">Food stories</a></h2><ul class="areas">{"".join(f"""<li><a href="{u}">{e(l)}</a></li>""" for u, l in story_links)}</ul>' if story_links else ""}
<div class="acts" style="margin-top:24px"><a class="btn primary" href="/#/">Search and map all places</a><a class="btn" href="/#/top">Top rated</a></div>"""
    write(site, "/kosher/", page("/kosher/", "Kosher restaurants in NYC, NJ, Rockland & Long Island | NoshScore",
                                 f"Browse {len(data)} kosher restaurants by area, with hechsher, prices, hours and scores out of ten.", body,
                                 [("NoshScore", "/"), ("By area", None)]))

    # ---- sitemap + robots
    sm = "".join(f"<url><loc>{BASE}{u}</loc>{f'<lastmod>{d}</lastmod>' if d else ''}</url>\n" for u, d in urls)
    open(os.path.join(site, "sitemap.xml"), "w").write(
        f'<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n{sm}</urlset>\n')
    # Search engines are welcome, and so are AI tools that answer people's questions (ChatGPT-User, OAI-SearchBot,
    # Claude-User, Claude-SearchBot, PerplexityBot, Google-Extended for Gemini). Crawlers that only collect training
    # data are asked to stay out. Google-Extended covers both Gemini's answers and training; it has no separate switch.
    AI_BOTS = ["GPTBot", "ClaudeBot", "anthropic-ai", "Applebot-Extended", "CCBot", "Bytespider", "meta-externalagent",
               "Amazonbot", "cohere-ai", "Diffbot", "Omgilibot"]
    robots = "User-agent: *\nAllow: /\n\n" + "".join(f"User-agent: {b}\nDisallow: /\n\n" for b in AI_BOTS) + f"Sitemap: {BASE}/sitemap.xml\n"
    open(os.path.join(site, "robots.txt"), "w").write(robots)
    print(f"pages: {len(urls)} in the sitemap ({len(data)} restaurants, {len(hidden)} kept out of Google until they have content), scores for {len(scores)} places")


if __name__ == "__main__":
    main()
