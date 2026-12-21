// Reads opening hours from restaurants' OWN websites with a real browser (Playwright), for the
// places hours_scan.py could not read: sites that draw their hours with JavaScript, hide them
// behind an "All hours" button (Toast), or refuse plain HTTP clients. Never Google.
// Runs in GitHub Actions (hours-scan.yml, mode "browser"); the text is turned into
// tools/hours.json by hand so every entry is checked.
// Usage: node tools/hours_browser.js tools/restaurants.json tools/hours.json out_dir
// Writes out_dir/browser.json {url: {ids:[...], pages:[{url, text}], err}}
const fs = require("fs");
const { chromium } = require("playwright");
const [restF, hoursF, out] = process.argv.slice(2);
const places = JSON.parse(fs.readFileSync(restF, "utf8"));
const have = fs.existsSync(hoursF) ? JSON.parse(fs.readFileSync(hoursF, "utf8")) : {};
const byUrl = {};
for (const p of places) if (p.w && !have[p.id]) (byUrl[p.w] = byUrl[p.w] || []).push(p.id);
const urls = Object.keys(byUrl);

// runs inside the page: open any "All hours" panels, then keep the lines around day names
const grab = async () => {
  const wait = t => new Promise(r => setTimeout(r, t));
  window.scrollTo(0, document.body.scrollHeight); await wait(1200);
  [...document.querySelectorAll("button,span,a[role=button],div[role=button]")]
    .filter(e => /^\s*(all hours|see hours|view hours|show hours|see all hours)\s*$/i.test(e.textContent || ""))
    .slice(0, 12).forEach(b => { try { b.click(); } catch (e) {} });
  await wait(1500);
  const L = document.body.innerText.split("\n").map(s => s.trim()).filter(s => s && s.length < 200);
  const day = /\b(mon|tue|wed|thu|fri|sat|sun)[a-z]*\b|\bdaily\b|every ?day|shab|motz|\bhours\b|\bopen\b/i;
  const time = /\d\s*(a\.?m|p\.?m|:\d\d)|closed|noon|midnight|sundown|sunset/i;
  const keep = new Set();
  L.forEach((l, i) => {
    if (day.test(l) && (time.test(l) || time.test(L[i + 1] || "") || time.test(L[i + 2] || "")))
      for (let j = i - 3; j <= i + 3; j++) if (L[j]) keep.add(j);
  });
  const text = [...keep].sort((a, b) => a - b).map(j => L[j]).join("\n").slice(0, 6000);
  const links = [...new Set([...document.links].map(a => [a.href.split("#")[0], a.textContent || ""])
    .filter(([h, t]) => /hour|contact|location|visit|about|find|info/i.test(h + " " + t) && h.startsWith("http"))
    .map(([h]) => h))];
  return { text, links, len: document.body.innerText.length, title: document.title.slice(0, 80) };
};

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({
    userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    locale: "en-US", timezoneId: "America/New_York", viewport: { width: 1280, height: 900 } });
  const res = {};
  const one = async url => {
    const r = { ids: byUrl[url], pages: [] };
    const page = await ctx.newPage();
    const visit = async u => {
      await page.goto(u, { waitUntil: "domcontentloaded", timeout: 30000 });
      await page.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => {});
      const g = await page.evaluate(grab);
      r.pages.push({ url: page.url(), text: g.text, len: g.len, title: g.title });
      return g.links;
    };
    try {
      const links = await visit(url);
      const host = new URL(page.url()).host.replace(/^www\./, "");
      const seen = new Set([page.url().replace(/\/$/, ""), url.replace(/\/$/, "")]);
      const more = links.filter(h => { try { return new URL(h).host.replace(/^www\./, "") === host; } catch (e) { return false; } })
        .filter(h => !seen.has(h.replace(/\/$/, "")) && !/\.(pdf|jpg|png)$/i.test(h))
        .sort((a, b) => (/hour|location|contact|visit/i.test(b) ? 1 : 0) - (/hour|location|contact|visit/i.test(a) ? 1 : 0));
      for (const u of more.slice(0, 3)) { try { await visit(u); } catch (e) {} }
    } catch (e) { r.err = String(e).slice(0, 200); }
    await page.close().catch(() => {});
    res[url] = r;
  };
  const queue = urls.slice();
  await Promise.all(Array.from({ length: 6 }, async () => { while (queue.length) await one(queue.shift()); }));
  await browser.close();
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(out + "/browser.json", JSON.stringify(res, null, 1));
  const ok = Object.values(res).filter(r => r.pages.some(p => p.text)).length;
  console.error(urls.length, "sites opened;", ok, "with hours text;", Object.values(res).filter(r => r.err).length, "errors");
})();
