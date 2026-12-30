// Looks on each listed restaurant's OWN website for a notice about given dates (holiday hours, closings, parties).
// Usage: node holiday_scan.js noshscore/data/restaurants.json out_dir "<regex>" "<weekday indexes, 0=Sun>"
// Writes out_dir/holiday.json {url: {ids:[...], hits:[{page, text}], err}}. Used by the "Scan opening hours" Action, mode holiday.
const fs = require("fs"), { chromium } = require("playwright");
const [, , src, out, rx, days] = process.argv;
let d = JSON.parse(fs.readFileSync(src)); d = Array.isArray(d) ? d : d.restaurants;
const RX = new RegExp(rx, "i"), D = days.split(",").map(Number);
const LINK = /hour|contact|location|visit|holiday|new.?year|event|nye|special|news/i;
const by = {};
for (const r of d) {
  const u = r.web || r.w || r.website; if (!u) continue;
  const w = r.hours && r.hours.w; if (!w || !D.some(i => (w[i] || []).length)) continue;
  (by[u.replace(/\/$/, "")] ||= []).push(r.id);
}
const hits = t => {
  const L = t.split("\n").map(x => x.trim()).filter(Boolean), o = [], used = new Set();
  L.forEach((x, i) => {
    if (used.has(i) || !RX.test(x)) return;
    const lo = Math.max(0, i - 3), hi = Math.min(L.length, i + 9);
    for (let j = lo; j < hi; j++) used.add(j);
    if (o.length < 5) o.push(L.slice(lo, hi).join("\n").slice(0, 900));
  });
  return o;
};
(async () => {
  const b = await chromium.launch(), res = {}, q = Object.keys(by);
  console.log(q.length, "sites");
  const read = async (c, u, wait) => {
    const p = await c.newPage();
    try {
      await p.goto(u, { waitUntil: "domcontentloaded", timeout: 25000 });
      await p.waitForTimeout(wait);
      let t = "";
      for (const f of p.frames()) t += "\n" + await f.evaluate(() => document.body ? document.body.innerText : "").catch(() => "");
      const alt = await p.$$eval("img[alt]", a => a.map(x => x.alt).join("\n")).catch(() => "");
      const links = await p.$$eval("a[href]", a => a.map(x => [x.href, x.innerText])).catch(() => []);
      return { t: t + "\n" + alt, links, url: p.url() };
    } finally { await p.close().catch(() => {}); }
  };
  const work = async () => {
    for (let u; (u = q.shift());) {
      const r = res[u] = { ids: by[u], hits: [], len: 0 };
      const c = await b.newContext({ ignoreHTTPSErrors: true });
      let timer; const limit = new Promise((_, no) => { timer = setTimeout(() => no(new Error("site took over 45 s")), 45000); });
      const visit = async () => {
        const h = await read(c, u, 6000), host = new URL(h.url).host;
        r.len = h.t.length;
        hits(h.t).forEach(text => r.hits.push({ page: h.url, text }));
        const seen = new Set([h.url.replace(/[#?].*|\/$/g, "")]), next = [];
        for (const [l, s] of h.links) {
          const k = l.replace(/[#?].*|\/$/g, "");
          if (seen.has(k) || !LINK.test(l + " " + s)) continue;
          try { if (new URL(l).host !== host) continue; } catch { continue; }
          seen.add(k); next.push([/new.?year|holiday|nye/i.test(l + s) ? 0 : 1, l]);
        }
        next.sort((a, b) => a[0] - b[0]);
        for (const [, l] of next.slice(0, 4)) {
          try { const g = await read(c, l, 2500); hits(g.t).forEach(text => { if (!r.hits.some(x => x.text === text)) r.hits.push({ page: g.url, text }); }); } catch {}
        }
      };
      const v = visit(); v.catch(() => {});
      try { await Promise.race([v, limit]); } catch (e) { r.err = String(e).slice(0, 160); }
      clearTimeout(timer);
      await Promise.race([c.close().catch(() => {}), new Promise(ok => setTimeout(ok, 5000))]);
    }
  };
  await Promise.all(Array.from({ length: 16 }, work));
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(out + "/holiday.json", JSON.stringify(res, null, 1));
  console.log(Object.values(res).filter(x => x.hits.length).length, "with hits", Object.values(res).filter(x => x.err).length, "errors");
  process.exit(0);
})();
