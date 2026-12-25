// Second pass of the logo scan: opens the websites of places that still have no logo in a real
// browser (Playwright), for logos logo_scan.py can't see: drawn by JavaScript, inline SVG, CSS
// backgrounds, or an unlabelled image in the header. It identifies itself as NoshScoreBot; a site
// that refuses it is recorded and left alone.
// Runs in GitHub Actions (logo-scan.yml, mode "browser"). Every image is checked by eye before use.
// Usage: node tools/logo_browser.js tools/restaurants.json noshscore/data/logos.json out_dir
// Writes out_dir/logos.json {url: {ids, final, title, status, cands:[{why, url, file, alt}], err}} and out_dir/img/
const fs = require("fs"), path = require("path");
const { chromium } = require("playwright");
const [restF, logosF, out] = process.argv.slice(2);
const have = JSON.parse(fs.readFileSync(logosF, "utf8"));
const byUrl = {};
for (const p of JSON.parse(fs.readFileSync(restF, "utf8"))) if (p.w && !have[p.id]) (byUrl[p.w] = byUrl[p.w] || []).push(p.id);
const urls = Object.keys(byUrl).sort();
fs.mkdirSync(path.join(out, "img"), { recursive: true });

// runs inside the page: rank everything that could be the restaurant's logo
const grab = () => {
  const bad = /payment|visa|mastercard|doordash|uber|grubhub|seamless|facebook|instagram|tiktok|powered|badge|app-?store|google|accessib|userway|curbngo|yelp|tripadvisor/i;
  const home = a => a && (() => { try { const u = new URL(a.href); return u.host === location.host && u.pathname.length <= 1; } catch (e) { return false; } })();
  const list = [];
  for (const el of document.querySelectorAll("img,svg,a,div,span,h1")) {
    const tag = el.tagName.toLowerCase(), r = el.getBoundingClientRect(), cs = getComputedStyle(el);
    if (r.width < 28 || r.height < 16 || r.width > 1000) continue;
    const cls = e => (e && (e.className && e.className.baseVal !== undefined ? e.className.baseVal : e.className)) || "";
    let src = null;
    if (tag === "img") src = el.currentSrc || el.src;
    else if (tag !== "svg") { const m = /url\("?([^")]+)"?\)/.exec(cs.backgroundImage); if (!m) continue; src = m[1]; }
    if (tag !== "svg" && !src) continue;
    const a = el.closest("a"), file = src && !src.startsWith("data:") ? src.split("?")[0].split("/").pop() : "", hay = [file, el.alt, cls(el), el.id, cls(el.parentElement), cls(a), el.getAttribute("aria-label"), a && a.getAttribute("aria-label")].join(" ");
    if (bad.test(hay)) continue;
    const named = /logo|brand/i.test(hay), top = r.top + scrollY < 260, head = !!el.closest("header,nav,[class*=header i],[id*=header i]");
    if (tag === "svg" && !named && !(home(a) && r.width > 50)) continue;
    if (tag !== "img" && tag !== "svg" && !named) continue;
    const score = (named ? 4 : 0) + (home(a) ? 3 : 0) + (head ? 2 : 0) + (top ? 1 : 0);
    if (score < (tag === "img" && top && r.width < 500 ? 1 : 3)) continue;
    const c = { score, why: [tag, named && "named", home(a) && "home", head && "head"].filter(Boolean).join("+"), alt: (el.alt || "").slice(0, 80), color: cs.color };
    if (tag === "svg") {
      const k = el.cloneNode(true); k.setAttribute("xmlns", "http://www.w3.org/2000/svg");
      const f = el.querySelectorAll("*"), g = k.querySelectorAll("*");
      f.forEach((e, i) => { const s = getComputedStyle(e); if (s.fill) g[i].style.fill = s.fill; if (s.stroke !== "none") g[i].style.stroke = s.stroke; });
      if (!k.getAttribute("viewBox")) k.setAttribute("viewBox", `0 0 ${r.width} ${r.height}`);
      k.setAttribute("width", r.width * 2); k.setAttribute("height", r.height * 2); k.style.color = cs.color;
      c.svg = new XMLSerializer().serializeToString(k);
    } else c.url = new URL(src, location.href).href;
    list.push(c);
  }
  // last resorts: the big home-screen icon and the share image
  const link = document.querySelector('link[rel~="apple-touch-icon"]') || document.querySelector('link[rel~="icon"][sizes="192x192"],link[rel~="icon"][type="image/svg+xml"]');
  if (link) list.push({ score: 0.5, why: "icon", url: link.href });
  const og = document.querySelector('meta[property="og:image"]');
  if (og && og.content) list.push({ score: 0.4, why: "share", url: new URL(og.content, location.href).href });
  list.sort((x, y) => y.score - x.score);
  const seen = new Set();
  return { title: document.title.slice(0, 80), cands: list.filter(c => { const k = c.url || c.svg; if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 6) };
};

(async () => {
  const b = await chromium.launch();
  const ua = (await (await b.newPage()).evaluate(() => navigator.userAgent)) + " NoshScoreBot/1.0 (+https://noshscore.com/#/contact)";
  const ctx = await b.newContext({ userAgent: ua, viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 });
  const res = {}; let next = 0;
  const one = async (w, n) => {
    const o = { ids: byUrl[w], cands: [] }, p = await ctx.newPage(); res[w] = o;
    try {
      const r = await p.goto(w, { waitUntil: "domcontentloaded", timeout: 30000 });
      o.status = r && r.status(); o.final = p.url();
      if (o.status >= 400) throw new Error("HTTP " + o.status);
      await p.waitForTimeout(6000);
      Object.assign(o, await p.evaluate(grab));
      for (const [i, c] of o.cands.entries()) {
        const stem = String(n).padStart(4, "0") + "-" + i;
        try {
          let buf, svg = !!c.svg;
          if (svg) { buf = Buffer.from(c.svg); delete c.svg; }
          else if (c.url.startsWith("data:")) {
            const m = /^data:([^,]*),(.*)$/s.exec(c.url); svg = /svg/.test(m[1]);
            buf = /base64/.test(m[1]) ? Buffer.from(m[2], "base64") : Buffer.from(decodeURIComponent(m[2])); c.url = "data:";
          } else {
            const q = await ctx.request.get(c.url, { timeout: 20000 });
            if (!q.ok()) throw new Error("HTTP " + q.status());
            buf = await q.body(); svg = /svg/.test(q.headers()["content-type"] || "") || /^\s*(<\?xml|<svg)/.test(buf.slice(0, 200).toString());
          }
          if (buf.length > 3e6) throw new Error("too large");
          c.file = stem + (svg ? ".svg" : ".img");
          fs.writeFileSync(path.join(out, "img", c.file), buf);
          if (c.url && c.url.length > 400) c.url = c.url.slice(0, 400);
        } catch (e) { c.err = String(e).slice(0, 100); delete c.svg; }
      }
    } catch (e) { o.err = String(e).slice(0, 140); }
    await p.close().catch(() => {});
  };
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (next < urls.length) { const n = next++; await Promise.race([one(urls[n], n), new Promise(r => setTimeout(r, 90000))]); }
  }));
  fs.writeFileSync(path.join(out, "logos.json"), JSON.stringify(res, null, 0));
  console.log(urls.length, "sites,", Object.values(res).filter(o => o.cands.some(c => c.file)).length, "with candidates,", Object.values(res).filter(o => o.err).length, "failed");
  process.exit(0);
})();
