#!/usr/bin/env python3
"""Check restaurant websites before they are linked on NoshScore.

For each line "id<TAB>name<TAB>url" read the home page and report whether it loads,
where it ends up, its title, and whether the restaurant's name appears on it.

Usage: python3 check_sites.py sites.tsv out.tsv
"""
import csv, html, re, sys, unicodedata
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import urlparse
import urllib.request

UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"
STOP = set("the and of kosher restaurant cafe caf grill pizza bar nyc ny nj glatt shop bakery deli sushi by at in on a co "
           "st ave street avenue east west north south uws ues brooklyn queens manhattan new york".split())


def norm(s):
    s = unicodedata.normalize("NFD", s or "")
    s = "".join(c for c in s if unicodedata.category(c) != "Mn").lower()
    s = s.replace("&", " and ").replace("'", "").replace("’", "")
    return re.sub(r"[^a-z0-9]+", " ", s).strip()


def toks(s): return [w for w in norm(re.sub(r"\(.*?\)", " ", s)).split() if len(w) > 1 and w not in STOP]


def check(item):
    i, name, url = item
    res = {"id": i, "url": url, "status": "", "final": "", "title": "", "hit": ""}
    try:
        req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "text/html,*/*", "Accept-Language": "en-US"})
        with urllib.request.urlopen(req, timeout=20) as f:
            res["status"], res["final"] = f.status, f.geturl()
            body = f.read(800_000).decode("utf-8", "ignore")
    except urllib.error.HTTPError as e:
        res["status"] = e.code; body = ""
    except Exception as e:
        res["status"] = type(e).__name__; body = ""
    m = re.search(r"<title[^>]*>(.*?)</title>", body, re.I | re.S)
    res["title"] = re.sub(r"\s+", " ", html.unescape(m.group(1))).strip()[:120] if m else ""
    hay = norm(html.unescape(re.sub(r"<[^>]+>", " ", body))) + " " + norm(urlparse(res["final"] or url).netloc.replace(".", " "))
    hay = " " + hay.replace(" ", "  ") + " "
    host = norm(urlparse(res["final"] or url).netloc).replace(" ", "")
    t = toks(name)
    found = [w for w in t if f" {w} " in hay or w in host]
    res["hit"] = f"{len(found)}/{len(t)}"
    return res


def main():
    items = [l.rstrip("\n").split("\t")[:3] for l in open(sys.argv[1]) if l.count("\t") >= 2]
    with ThreadPoolExecutor(16) as ex:
        out = list(ex.map(check, items))
    with open(sys.argv[2], "w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=["id", "url", "status", "final", "title", "hit"], delimiter="\t")
        w.writeheader(); w.writerows(out)
    print("loaded:", sum(o["status"] == 200 for o in out), "of", len(out))


if __name__ == "__main__":
    main()
