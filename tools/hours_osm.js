// Turns OpenStreetMap opening_hours text into a weekly schedule NoshScore can read.
// Usage: node hours_osm.js <raw.txt "id|opening_hours|check_date"> <osm ids file> <fetched YYYY-MM-DD>
// Output: merges into hours.json  {id: {oh, w:[Su..Sa][[start,end]], src:"osm", osm, cd, ck}}
// Times are minutes after midnight; an end past 1440 runs past midnight; "s+60"/"s-120" = minutes from sunset.
const fs = require("fs");
const D = ["Su","Mo","Tu","We","Th","Fr","Sa"];
const FIX = { // hand fixes for obvious typos / month rules the site can't show
  "bergen-zevy-s-pizza": "Mo-We 11:00-15:30; Th 11:00-20:00; Fr 11:00-14:00; Sa 21:00-24:00; Su 11:00-20:00",
  "nyc-bunch-o-bagels": "Su-Th 07:00-16:00; Fr 07:00-13:00",
};
const tm = s => { s = s.trim(); let m;
  if((m = s.match(/^\(?sunset([+-])(\d\d):(\d\d)\)?$/))) return `s${m[1]}${+m[2]*60 + +m[3]}`;
  if(/^\(?sunset\)?$/.test(s)) return "s+0";
  if((m = s.match(/^(\d\d?):(\d\d)$/))) return +m[1]*60 + +m[2];
  throw new Error("time " + s); };
function days(sel){
  const out = new Set();
  for(let part of sel.split(",").map(x => x.trim()).filter(Boolean)){
    if(part === "PH") continue;
    const m = part.match(/^(Mo|Tu|We|Th|Fr|Sa|Su)(?:-(Mo|Tu|We|Th|Fr|Sa|Su))?$/); if(!m) throw new Error("days " + part);
    let a = D.indexOf(m[1]), b = m[2] ? D.indexOf(m[2]) : a;
    for(let i = a; ; i = (i + 1) % 7){ out.add(i); if(i === b) break; }
  }
  return [...out];
}
function parse(oh){
  const w = [[],[],[],[],[],[],[]];
  oh.split(";").map(x => x.trim()).filter(Boolean).forEach((rule, ri, all) => {
    // a rule may hold extra ", Dd ..." rules (additive)
    const subs = rule.split(/(?<=[\d)f])\s*,\s*(?=(?:Mo|Tu|We|Th|Fr|Sa|Su)\b)/);
    const seen = new Set();
    subs.forEach(sub => {
      const m = sub.match(/^((?:(?:Mo|Tu|We|Th|Fr|Sa|Su|PH)(?:-(?:Mo|Tu|We|Th|Fr|Sa|Su))?\s*,?\s*)+)\s+(.*)$/);
      const ds = m ? days(m[1]) : [0,1,2,3,4,5,6], body = (m ? m[2] : sub).trim();
      const additive = !m && ri > 0 && !/^(Mo|Tu|We|Th|Fr|Sa|Su)/.test(all[ri-1]);
      ds.forEach(d => { if(!seen.has(d) && !additive) w[d] = []; seen.add(d); });
      if(body === "off" || body === "closed") return;
      body.split(/,(?![^()]*\))/).forEach(span => {
        const mm = span.trim().match(/^(\(?sunset[+-]?[\d:]*\)?|\d\d?:\d\d)-(\(?sunset[+-]?[\d:]*\)?|\d\d?:\d\d)$/); if(!mm) throw new Error("span " + span);
        let a = tm(mm[1]), b = tm(mm[2]);
        if(typeof a === "number" && typeof b === "number" && b <= a) b += 1440;
        if(typeof a === "string" && typeof b === "number" && b < 360) b += 1440;   // (sunset+1)-02:00
        ds.forEach(d => w[d].push([a, b]));
      });
    });
  });
  return w;
}
module.exports = {parse};
if(require.main === module){
  const [raw, osmf, ck] = process.argv.slice(2);
  const osm = fs.readFileSync(osmf, "utf8").split(/\s+/).filter(Boolean);
  const lines = fs.readFileSync(raw, "utf8").trim().split("\n");
  const outf = __dirname + "/hours.json";
  const H = fs.existsSync(outf) ? JSON.parse(fs.readFileSync(outf, "utf8")) : {};
  let ok = 0, bad = [];
  lines.forEach((ln, i) => { const [id, oh, cd] = ln.split("|");
    if(H[id] && H[id].src !== "osm") return;          // owner/website hours win over OSM
    try{ const src = FIX[id] || oh; H[id] = {oh: src, w: parse(src), src:"osm", osm: osm[i], cd: cd || undefined, ck}; ok++; }
    catch(e){ bad.push(id + ": " + e.message); } });
  fs.writeFileSync(outf, JSON.stringify(H, null, 0).replace(/\},"/g, '},\n"'));
  console.log("ok", ok, "failed", bad.length); bad.forEach(b => console.log("  ", b));
}
