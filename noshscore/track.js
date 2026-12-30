/* Counts where visits come from and clicks on directions, website and menu links, as daily totals
   (setup_v8_counts.sql, setup_v9_returning.sql, setup_v10_home_screen.sql). No cookies and no visitor id. Runs on the app and on every static page.

   Tagged links: add ?from=<source>-<detail> before any #, e.g.
     https://noshscore.com/kosher/bergen-county/teaneck/?from=fbgroup-teaneck-moms
   Sources in use: fbgroup, fbpage, instagram, whatsapp, email, partner. Standard utm_source /
   utm_campaign tags work too. The tag is removed from the address bar once read, so a visitor who
   copies the link and shares it somewhere else isn't counted under the first place. */
(() => {
"use strict";
const CFG = window.NOSH_CONFIG || {};
const KEY = "ns-from";
const ss = {get(){ try{ return JSON.parse(sessionStorage.getItem(KEY) || "null"); }catch(e){ return null; } }, set(v){ try{ sessionStorage.setItem(KEY, JSON.stringify(v)); }catch(e){} }};
const clean = s => String(s || "").toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
const own = h => /(^|\.)noshscore\.com$/.test(h);

// Search engines and link previews load pages too, e.g. Google's test when a page is sent for indexing.
// The letter before "bot" keeps Cubot phones, which are real visitors.
const BOT = /[^u]bot\b|crawler|spider|Google-InspectionTool|GoogleOther|Google-Read-Aloud|Chrome-Lighthouse|HeadlessChrome|facebookexternalhit|meta-externalagent/i;
// Off for bots, automated browsers, copies of the site on other addresses, and browsers an admin has signed in on.
const off = () => { try{ if(localStorage.getItem("ns-admin")) return true; }catch(e){} return BOT.test(navigator.userAgent) || navigator.webdriver || !own(location.hostname) || !CFG.supabaseUrl; };

// The page without its query. Sign-in links put private tokens after the #, so only plain routes are kept.
function page(){
  const h = location.hash.split("?")[0];
  return (location.pathname + (/^#\/[A-Za-z0-9/_-]+$/.test(h) ? h : "")).slice(0, 150);
}
function send(event, from, restaurant){
  if(off()) return;
  // keepalive lets the request finish while the browser leaves for the map or the restaurant's site
  fetch(CFG.supabaseUrl + "/rest/v1/rpc/count_event", {method:"POST", keepalive:true,
    headers:{"Content-Type":"application/json", apikey:CFG.supabaseAnonKey},
    body:JSON.stringify({p_event:event, p_source:from.s, p_campaign:from.c, p_page:page(), p_restaurant:restaurant || ""})}).catch(() => {});
}

function readTag(){
  const u = new URL(location.href), q = u.searchParams;
  let s = "", c = "";
  if(q.get("from")){ const t = clean(q.get("from")), i = t.indexOf("-"); s = i < 0 ? t : t.slice(0, i); c = i < 0 ? "" : t.slice(i + 1); }
  else if(q.get("utm_source")){ s = clean(q.get("utm_source")); c = clean(q.get("utm_campaign")); }
  const tags = [...q.keys()].filter(k => k === "from" || k.startsWith("utm_"));
  if(tags.length){ tags.forEach(k => q.delete(k)); history.replaceState(history.state, "", u.pathname + u.search + u.hash); }
  return s ? {s, c} : null;
}
const SITES = [[/(^|\.)(facebook\.com|fb\.com|messenger\.com)$/, "facebook"], [/(^|\.)instagram\.com$/, "instagram"], [/(^|\.)(whatsapp\.com|wa\.me|wl\.co)$/, "whatsapp"],
  [/^mail\.google\.com$/, "email"], [/(^|\.)google\.[a-z.]+$|^com\.google\.android\.googlequicksearchbox$/, "google"], [/(^|\.)bing\.com$/, "bing"], [/(^|\.)duckduckgo\.com$/, "duckduckgo"]];
// 404.html forwards old addresses here and leaves the visitor's real referrer in ns-ref.
let ref = document.referrer;
try{ const r = sessionStorage.getItem("ns-ref"); if(r !== null){ ref = r; sessionStorage.removeItem("ns-ref"); } }catch(e){}
function guess(){   // no tag: the site they came from, or the app whose built-in browser this is
  let h = ""; try{ h = new URL(ref).hostname; }catch(e){}
  const ua = navigator.userAgent;
  if(h) return {s:(SITES.find(x => x[0].test(h)) || [0, clean(h.replace(/^www\./, ""))])[1], c:""};
  if(/Instagram/.test(ua)) return {s:"instagram", c:""};
  if(/FBAN|FBAV|FB_IAB/.test(ua)) return {s:"facebook", c:""};
  return {s:"direct", c:""};
}

// True when this browser was last here on an earlier day. Only the date of the last visit is kept, on the
// device; it is never sent. A second visit on the same day doesn't count as coming back.
function cameBack(){
  try{
    const today = new Date().toLocaleDateString("en-CA", {timeZone:"America/New_York"}), last = localStorage.getItem("ns-last-visit");
    localStorage.setItem("ns-last-visit", today);
    return !!last && last < today;
  }catch(e){ return false; }
}

// Opened from the icon on a phone's home screen (see install.js)
const icon = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;

let from = ss.get();
const tag = readTag();
let inside = false; try{ inside = own(new URL(ref).hostname); }catch(e){}
const nav = (performance.getEntriesByType("navigation")[0] || {}).type || "navigate";
const signIn = /access_token|error_description/.test(location.hash);
if((tag || !inside) && nav === "navigate" && !signIn){
  from = tag || (icon ? {s:"homescreen", c:""} : guess()); ss.set(from); send("visit", from);
  if(cameBack()){ send("return", from); try{ sessionStorage.setItem("ns-back", "1"); }catch(e){} }
}
if(!from) from = {s:"unknown", c:""};
// The first time a phone opens the site from its icon counts as one phone that added it. iPhones don't
// report the adding itself, and this works the same way on both.
if(icon) try{ if(!localStorage.getItem("ns-app-added")){ localStorage.setItem("ns-app-added", "1"); send("app-added", from); } }catch(e){}
window.NOSH_COUNT = event => send(event, from);   // for install.js

const onClick = e => {
  if(e.type === "auxclick" && e.button !== 1) return;
  const a = e.target.closest && e.target.closest("a[data-count]");
  if(a) send(a.dataset.count, from, a.dataset.place);
};
document.addEventListener("click", onClick, true);
document.addEventListener("auxclick", onClick, true);
})();
