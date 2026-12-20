#!/usr/bin/env python3
"""Turn the raw website hours from hours_scan.py (scan/web.json) into OSM-style opening_hours
strings, one per place, for review before they go into tools/hours.json.

Usage: python3 -I hours_web.py restaurants.json web.json out.tsv
out.tsv: id | opening_hours | how (ld / text / text-multi) | page url | snippet (one line)
Only the restaurant's own website is used. Never Google.
"""
import json, re, sys

D = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"]
DN = {"sun": 0, "mon": 1, "tue": 2, "wed": 3, "thu": 4, "fri": 5, "sat": 6}
SCHEMA = {"sunday": 0, "monday": 1, "tuesday": 2, "wednesday": 3, "thursday": 4, "friday": 5, "saturday": 6}

DAYW = r"(?:sun(?:day)?s?|mon(?:day)?s?|tue(?:s|sday)?s?|wed(?:nesday|s)?s?|thu(?:r|rs|rsday)?s?|fri(?:day)?s?|sat(?:urday)?s?)\.?"
T = r"(?:\d{1,2}(?::\d\d)?\s*(?:am|pm)?|noon|midnight)"
SHAB = r"(?:shabbos|shabbat|sundown|sunset|candle ?lighting|zman|havdal\w*)"
END = rf"(?:(?:\d+(?:\.\d+)?\s*(?:hours?|hrs?|minutes?|mins?)\s*)?(?:before|prior to)\s*{SHAB}|{SHAB}|close|{T})"
START = rf"(?:(?:\d+(?:\.\d+)?\s*(?:hours?|hrs?|minutes?|mins?)\s*)?after\s*{SHAB}|{T})"
RANGE = rf"(?:{START})\s*-\s*(?:{END})"
DAYSPEC = rf"(?:{DAYW}(?:\s*(?:-|&|and|,|/)\s*{DAYW})*|daily|every ?day|7 days(?: a week)?|motzei\s*(?:shabbos|shabbat)|motz[ae]\"?sh?)"
LABEL = r"(?:\s*(?:brunch|lunch|dinner|night|nights|evening|evenings|hours|night hours))?"
RULE = re.compile(rf"({DAYSPEC}){LABEL}\s*[:.\-\s]*\s*((?:{RANGE}|closed)(?:\s*(?:,|&|and|/)\s*{RANGE})*)", re.I)


def clean(s):
    s = s.lower().replace("\u2013", "-").replace("\u2014", "-").replace("\u2012", "-").replace("\u2212", "-")
    s = re.sub(r"\b(a\.m\.?|a\. m\.)", "am", s); s = re.sub(r"\b(p\.m\.?|p\. m\.)", "pm", s)
    s = re.sub(r"\s+(to|until|till|til|thru|through)\s+", " - ", s)
    s = re.sub(r"(\d)\s*([ap])\b", r"\1\2m", s)            # 11a -> 11am
    s = re.sub(r"(\d)\.(\d\d)\s*(am|pm)", r"\1:\2\3", s)     # 11.30am
    s = s.replace("’", "'")
    return re.sub(r"[ \t]+", " ", s)


def days_of(spec):
    spec = spec.lower().strip()
    if re.match(r"daily|every ?day|7 days", spec): return list(range(7))
    if spec.startswith("motz"): return ["motzei"]
    toks = re.findall(rf"{DAYW}|-|&|and|,|/", spec)
    out, prev, rng = [], None, False
    for t in toks:
        if t == "-": rng = True; continue
        if t in ("&", "and", ",", "/"): continue
        d = DN[t[:3]]
        if rng and prev is not None:
            i = prev
            while i != d: i = (i + 1) % 7; out.append(i)
            rng = False
        else: out.append(d)
        prev = d
    return out


def tmin(t, ampm_hint=None):
    t = t.strip()
    if t == "noon": return 720, "pm"
    if t == "midnight": return 1440, "am"
    m = re.match(r"(\d{1,2})(?::(\d\d))?\s*(am|pm)?", t)
    h, mi, ap = int(m.group(1)), int(m.group(2) or 0), m.group(3)
    if h > 24 or mi > 59: raise ValueError(t)
    if ap == "am": h = 0 if h == 12 else h
    elif ap == "pm": h = h if h == 12 else h + 12
    return h * 60 + mi, ap


def offset(s):
    m = re.match(r"(\d+(?:\.\d+)?)\s*(hours?|hrs?|minutes?|mins?)", s)
    if not m: return 0
    return round(float(m.group(1)) * (60 if m.group(2).startswith("h") else 1))


def fmt(m):
    return f"{m // 60:02d}:{m % 60:02d}"


def span(rng, dows):
    a, b = [x.strip() for x in re.split(r"\s*-\s*", rng, maxsplit=1)]
    if re.search(SHAB, b) or b == "close":
        if b == "close": raise ValueError("close")
        if 5 not in dows: raise ValueError("shabbat end on non-friday")
        sb = f"(sunset-{fmt(18 + offset(b))})"
        sa = tmin(a)[0]
        return f"{fmt(sa)}-{sb}"
    if re.search(SHAB, a):
        sa = f"(sunset+{fmt(50 + offset(a))})"
        eb = tmin(b)[0]
        return f"{sa}-{fmt(eb if eb <= 1440 else eb)}"
    (x, xa), (y, ya) = tmin(a), tmin(b)
    if xa is None and ya == "pm" and x < 720 and x + 720 < y: x += 720       # 5-10pm, but 11-10pm / 11:30-3pm stay am
    if xa is None and ya == "am" and x >= y and x < 720: x += 720               # 6-2am = 6pm-2am
    if xa and ya is None and y <= x and y < 720 and y + 720 > x: y += 720      # 11am-10 = 11am-10pm
    if xa is None and ya is None and max(x, y) < 13 * 60 and not re.search(r"\d:\d\d", a + b):
        raise ValueError("no am/pm")
    if y == 1440: y = 0
    return f"{fmt(x)}-{fmt(y)}"


def parse_text(txt):
    """Return {dow: [spans]} from free text, or None."""
    t = clean(txt)
    rules = {}
    for m in RULE.finditer(t):
        dows = days_of(m.group(1))
        if not dows: continue
        body = m.group(2).strip()
        if dows == ["motzei"]: dows = [6]; body_is_motzei = True
        else: body_is_motzei = False
        if body == "closed": spans = []
        else:
            spans = []
            for r in re.findall(RANGE, body, re.I):
                try: spans.append(span(r, dows))
                except Exception: return None
        for d in dows:
            if d not in rules or (body_is_motzei and not rules[d]): rules[d] = list(spans); continue
            if not spans or spans == rules[d]: continue
            if not rules[d]: rules[d] = list(spans); continue
            # the same day again with other times: lunch + dinner is fine, overlapping times means two locations
            mins = lambda x: [tuple(int(t[:2]) * 60 + int(t[3:5]) if t[0].isdigit() else -1 for t in v.split("-", 1)) for v in x]
            for a, b in mins(spans):
                for c, e in mins(rules[d]):
                    if a >= 0 and c >= 0 and a < (e if e > c else e + 1440) and c < (b if b > a else b + 1440): return None
            rules[d] += [x for x in spans if x not in rules[d]]
    return rules or None


def coalesce(sp):
    out = []
    for v in sp:
        if out and out[-1].split("-", 1)[1] == v.split("-", 1)[0] and v[0].isdigit(): out[-1] = out[-1].split("-", 1)[0] + "-" + v.split("-", 1)[1]
        else: out.append(v)
    return out


def to_oh(rules):
    rules = {d: coalesce(v) for d, v in rules.items()}
    parts = []
    for d in range(7):
        if d not in rules: continue
        parts.append(f"{D[d]} " + (",".join(rules[d]) if rules[d] else "off"))
    # merge consecutive identical days
    out, i = [], 0
    days = [d for d in range(7) if d in rules]
    groups = []
    for d in days:
        v = ",".join(rules[d]) if rules[d] else "off"
        if groups and groups[-1][2] == v and groups[-1][1] == d - 1: groups[-1][1] = d
        else: groups.append([d, d, v])
    return "; ".join((D[a] if a == b else f"{D[a]}-{D[b]}") + " " + v for a, b, v in groups)


def from_ld(ld):
    for x in ld:
        if "openingHours" in x:
            v = x["openingHours"]; v = v if isinstance(v, list) else [v]
            items = [i.strip() for s in v if isinstance(s, str) for i in re.split(r";|\n|(?<=[\dDdFf]),\s*(?=[A-Za-z]{2}[a-z]*(?:\s*-\s*[A-Za-z]+)?\s+(?:\d|closed|off))", s) if i.strip()]
            rules = {}
            for it in items:
                m = re.match(r"^([A-Za-z,\-\s]+?)\s+((?:\d{1,2}:\d\d\s*-\s*\d{1,2}:\d\d\s*,?\s*)+|closed|off)$", it, re.I)
                if not m: rules = None; break
                ds = days_of(re.sub(r"\b(mo|tu|we|th|fr|sa|su)\b", lambda k: {"mo":"mon","tu":"tue","we":"wed","th":"thu","fr":"fri","sa":"sat","su":"sun"}[k.group(1).lower()], m.group(1).lower()))
                if not ds: rules = None; break
                sp = [] if m.group(2).lower() in ("closed", "off") else [f"{int(a):02d}:{b}-{int(c):02d}:{d}" for a, b, c, d in re.findall(r"(\d{1,2}):(\d\d)\s*-\s*(\d{1,2}):(\d\d)", m.group(2))]
                for d in ds:
                    if not sp: rules[d] = []
                    else: rules.setdefault(d, []); rules[d] += [x for x in sp if x not in rules[d]]
            if rules: return to_oh(rules)
            pr = parse_text("\n".join(items))
            if pr: return to_oh(pr)
        if "openingHoursSpecification" in x:
            v = x["openingHoursSpecification"]; v = v if isinstance(v, list) else [v]
            rules = {}
            for sp in v:
                if not isinstance(sp, dict) or not sp.get("opens"): continue
                dw = sp.get("dayOfWeek"); dw = dw if isinstance(dw, list) else [dw]
                if not sp.get("closes"): continue
                try: o, c = (fmt(tmin(clean(x))[0] % 1440) for x in (sp["opens"][:8], sp["closes"][:8]))
                except Exception: continue
                for d in dw:
                    if not isinstance(d, str): continue
                    k = d.rsplit("/", 1)[-1].lower()
                    if k in SCHEMA:
                        rules.setdefault(SCHEMA[k], [])
                        if o == c == "00:00": rules[SCHEMA[k]] = []
                        else: rules[SCHEMA[k]].append(f"{o}-{c}")
            if rules: return to_oh(rules)
    return None


def nearby(snips, place):
    """Pick the snippet that mentions this place's street or town when a site lists several locations."""
    ad = (place.get("ad") or "").lower()
    keys = [k for k in re.findall(r"[a-z]{4,}", ad) if k not in ("street", "avenue", "road", "unit", "suite")]
    num = re.match(r"\s*([\d-]+)", ad)
    keys = ([num.group(1)] if num else []) + keys[:2] + [x.lower() for x in (place.get("h"), place.get("a")) if x]
    best = None
    for s in snips:
        low = s["text"].lower()
        hit = sum(1 for k in keys if k and k in low)
        if hit and (not best or hit > best[0]): best = (hit, s)
    return best[1] if best else None


def main(rest_f, web_f, out_f):
    P = {p["id"]: p for p in json.load(open(rest_f))}
    W = json.load(open(web_f))
    rows = []
    for pid, r in W.items():
        p = P.get(pid)
        if not p: continue
        oh, how, url, snip = None, "", r["w"], ""
        if r.get("ld"):
            oh = from_ld(r["ld"]); how = "ld"
        if not oh and r.get("snips"):
            parsed = []
            for s in r["snips"]:
                pr = parse_text(s["text"])
                if pr and len(pr) >= 3: parsed.append((s, to_oh(pr)))
            uniq = {o for _, o in parsed}
            if len(uniq) == 1:
                s, oh = parsed[0]; how, url, snip = "text", s["url"], s["text"]
            elif len(uniq) > 1:
                s = nearby([x for x, _ in parsed], p)
                if s: oh = dict((x["text"], o) for x, o in parsed)[s["text"]]; how, url, snip = "text-multi", s["url"], s["text"]
                else: how = "ambiguous"; snip = " || ".join(sorted(uniq))
        rows.append([pid, oh or "", how, url, snip.replace("\n", " / ").replace("|", "/")[:300]])
    with open(out_f, "w") as f:
        for r in rows: f.write("|".join(r) + "\n")
    print(sum(1 for r in rows if r[1]), "of", len(rows), "sites gave hours", file=sys.stderr)


if __name__ == "__main__":
    main(*sys.argv[1:4])
