#!/usr/bin/env python3
"""Find each restaurant's own logo on its OWN website (the `w` field), for the card covers.

For every distinct website it reads the home page and collects, in this order:
  logo  an <img> whose src / alt / class / id says "logo" (or the JSON-LD `logo`)
  touch the apple-touch-icon
  icon  a large or SVG favicon
It never takes food photos (og:image is only recorded, not downloaded). Each image is saved
as a PNG at most 480 px wide (SVGs as they are), so a person or Claude can check them
before anything goes on the site.

Runs in GitHub Actions (.github/workflows/logo-scan.yml) because the cloud session can't
reach most sites. Needs Pillow. -P keeps tools/queue.py from shadowing the stdlib queue.

Usage: python3 -P logo_scan.py restaurants.json out_dir
Writes out_dir/logos.json {website: {ids:[...], cands:[{kind, url, file, w, h}], og, err}}
       out_dir/img/<n>-<kind>.png|svg
"""
import html, io, json, os, re, sys
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import urljoin
import urllib.request

from PIL import Image

sys.path.append(os.path.dirname(os.path.abspath(__file__)))
from contacts import UA  # noqa: E402

MAXB = 3_000_000
TAG = re.compile(r"<(img|link|meta)\b[^>]*>", re.I)
ATTR = re.compile(r"""([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))""")
NOT_OURS = re.compile(r"payment|visa|mastercard|doordash|ubereats|grubhub|facebook|instagram|powered|badge|app-?store|google-?play", re.I)


def get(url, accept="text/html,*/*"):
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (compatible; " + UA + ")", "Accept": accept})
    with urllib.request.urlopen(req, timeout=20) as r:
        return r.read(MAXB), r.headers.get("Content-Type", ""), r.geturl()


def attrs(tag):
    return {m.group(1).lower(): html.unescape(m.group(2) or m.group(3) or m.group(4) or "") for m in ATTR.finditer(tag)}


def first_src(a):
    s = a.get("src") or a.get("data-src") or a.get("data-lazy-src") or ""
    if (not s or s.startswith("data:")) and (a.get("srcset") or a.get("data-srcset")):
        s = (a.get("srcset") or a.get("data-srcset")).split(",")[-1].strip().split(" ")[0]
    return "" if s.startswith("data:") else s


def size_of(a):
    m = re.search(r"(\d+)x\d+", a.get("sizes", ""))
    return int(m.group(1)) if m else 0


def candidates(page, base):
    logo, touch, icon, og = [], [], [], None
    for m in TAG.finditer(page):
        a = attrs(m.group(0)); kind = m.group(1).lower()
        if kind == "img":
            src = first_src(a)
            hay = " ".join([src, a.get("alt", ""), a.get("class", ""), a.get("id", ""), a.get("title", "")])
            if src and "logo" in hay.lower() and not NOT_OURS.search(hay):
                logo.append(urljoin(base, src))
        elif kind == "link":
            rel = a.get("rel", "").lower(); href = a.get("href", "")
            if not href: continue
            if "apple-touch-icon" in rel: touch.append((size_of(a), urljoin(base, href)))
            elif "icon" in rel and (size_of(a) >= 96 or href.lower().split("?")[0].endswith(".svg")): icon.append((size_of(a), urljoin(base, href)))
        elif a.get("property", "").lower() == "og:image" and a.get("content"):
            og = urljoin(base, a["content"])
    for m in re.finditer(r'"logo"\s*:\s*(?:"([^"]+)"|\{[^{}]*?"url"\s*:\s*"([^"]+)")', page):
        logo.append(urljoin(base, (m.group(1) or m.group(2)).replace("\\/", "/")))
    out, seen = [], set()
    for kind, urls in (("logo", logo[:3]), ("touch", [u for _, u in sorted(touch, reverse=True)[:1]]), ("icon", [u for _, u in sorted(icon, reverse=True)[:1]])):
        for u in urls:
            if u not in seen: seen.add(u); out.append({"kind": kind, "url": u})
    return out, og


def save(c, stem, out):
    data, ctype, _ = get(c["url"], "image/*,*/*")
    if "svg" in ctype or c["url"].lower().split("?")[0].endswith(".svg") or data.lstrip()[:5] in (b"<?xml", b"<svg "):
        if len(data) > 400_000: raise ValueError("svg too large")
        c["file"] = stem + ".svg"
        with open(os.path.join(out, "img", c["file"]), "wb") as f: f.write(data)
        return
    im = Image.open(io.BytesIO(data)); im.load()
    c["w"], c["h"] = im.size
    im = im.convert("RGBA")
    im.thumbnail((480, 480), Image.LANCZOS)
    c["file"] = stem + ".png"
    im.save(os.path.join(out, "img", c["file"]))


def scan(job):
    n, w, ids, out = job
    res = {"ids": ids, "cands": []}
    try:
        raw, _, final = get(w)
        res["final"] = final
        cands, og = candidates(raw.decode("utf-8", "replace"), final)
        if og: res["og"] = og
        for i, c in enumerate(cands):
            try: save(c, f"{n:04d}-{c['kind']}{i}", out)
            except Exception as e: c["err"] = str(e)[:120]
        res["cands"] = cands
    except Exception as e:
        res["err"] = str(e)[:160]
    return w, res


def main(rest_f, out):
    os.makedirs(os.path.join(out, "img"), exist_ok=True)
    sites = {}
    for p in json.load(open(rest_f, encoding="utf-8")):
        if p.get("w"): sites.setdefault(p["w"], []).append(p["id"])
    jobs = [(n, w, ids, out) for n, (w, ids) in enumerate(sorted(sites.items()))]
    with ThreadPoolExecutor(16) as ex:
        res = dict(ex.map(scan, jobs))
    json.dump(res, open(os.path.join(out, "logos.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=0)
    got = sum(1 for r in res.values() if any(c.get("file") for c in r["cands"]))
    print(f"{len(res)} websites, {got} with at least one image, {sum(1 for r in res.values() if r.get('err'))} unreachable")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
