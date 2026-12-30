/* A small card on phones offering to add NoshScore to the home screen. Runs on the app and on every static page.
   Shown only to someone on their second page or back from an earlier day, never on a first page, never inside
   Instagram's or Facebook's own browser (they can't add it), and never when already opened from the home screen.
   Closing it hides it for 60 days; ignoring it, for 7. Counting is in track.js. */
(() => {
"use strict";
const ua = navigator.userAgent, count = window.NOSH_COUNT || (() => {});
if(matchMedia("(display-mode: standalone)").matches || navigator.standalone === true) return;
// On iPhone only Safari and Chrome are sure to have "Add to Home Screen" under Share. Android's browser tells us itself.
const iphone = /iPhone/.test(ua) && (/CriOS\//.test(ua) || /Version\/[\d.]+ .*Safari\//.test(ua)) && !/GSA\/|FBAN|FBAV|Instagram|DuckDuckGo|EdgiOS|FxiOS/.test(ua);
const android = /Android/.test(ua);
if(!iphone && !android) return;

const KEY = "ns-app-hide", DAY = 864e5;
const hide = days => { try{ localStorage.setItem(KEY, String(Date.now() + days * DAY)); }catch(e){} };
let hidden = true; try{ hidden = +(localStorage.getItem(KEY) || 0) > Date.now(); }catch(e){}   // no storage: we couldn't remember a "no", so don't ask

let offer = null;   // Android's own install question, kept until our button is tapped
if(android) window.addEventListener("beforeinstallprompt", e => { e.preventDefault(); offer = e; });
if(hidden) return;

let pages = 0, back = false;
const seen = () => { try{ pages = +(sessionStorage.getItem("ns-pages") || 0) + 1; sessionStorage.setItem("ns-pages", pages); back = !!sessionStorage.getItem("ns-back"); }catch(e){} };
seen(); window.addEventListener("hashchange", seen);

const CSS = `.addapp{position:fixed;z-index:1100;left:12px;right:12px;bottom:calc(12px + env(safe-area-inset-bottom));max-width:440px;margin:0 auto;background:#fff;color:#1F2937;border:1px solid #ECE8E1;border-radius:18px;box-shadow:0 12px 34px rgba(31,41,55,.22);padding:14px;font:15px/1.4 "Inter",system-ui,sans-serif;animation:addapp .3s cubic-bezier(.2,.8,.2,1)}
@keyframes addapp{from{transform:translateY(24px);opacity:0}to{transform:none;opacity:1}}
@media (prefers-reduced-motion:reduce){.addapp{animation:none}}
.addapp .aarow{display:flex;align-items:center;gap:12px}.addapp img{width:48px;height:48px;border-radius:11px;flex:none}
.addapp .aatext{flex:1;min-width:0}.addapp b{font-weight:700}.addapp .aatext b{display:block;font:700 16px/1.25 "Plus Jakarta Sans","Inter",sans-serif}.addapp .aatext span{display:block;color:#6B7280;font-size:14px;margin-top:2px}
.addapp button{font:inherit;cursor:pointer;border:0}
.addapp .aax{position:relative;align-self:flex-start;flex:none;width:44px;height:44px;margin:-8px -8px 0 -8px;background:none;color:#6B7280;display:grid;place-items:center}
.addapp svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.addapp .aago{display:block;width:100%;min-height:44px;margin-top:12px;border-radius:999px;background:#C2412F;color:#fff;font-weight:600}
.addapp button:focus-visible{outline:3px solid #E05A47;outline-offset:2px;border-radius:12px}
.addapp ol{margin:12px 0 0;padding:12px 0 0;border-top:1px solid #ECE8E1;list-style:none;counter-reset:s}
.addapp li{counter-increment:s;position:relative;padding:0 0 10px 34px}.addapp li:last-child{padding-bottom:0}
.addapp li::before{content:counter(s);position:absolute;left:0;top:-1px;width:23px;height:23px;border-radius:50%;background:#FDECEA;color:#C2412F;font-weight:700;font-size:13px;display:grid;place-items:center}
.addapp li svg{width:18px;height:18px;vertical-align:-3px;color:#C2412F}.addapp li small{display:block;color:#6B7280;font-size:13.5px}`;
const SHARE = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V3M8 6.5 12 3l4 3.5M7 10H5v11h14V10h-2"/></svg>`;
const STEPS = `<ol><li>Tap <b>Share</b> ${SHARE} ${/CriOS\//.test(ua) ? "in the address bar." : "in Safari's toolbar.<small>Don't see it? Tap the three dots next to the address first.</small>"}</li>
<li>Scroll down and tap <b>Add to Home Screen</b>.</li><li>Tap <b>Add</b>.</li></ol>`;

let card = null;
function close(){ if(card){ card.remove(); card = null; document.body.style.paddingBottom = ""; } }
function show(){
  document.head.insertAdjacentHTML("beforeend", `<style>${CSS}</style>`);
  card = document.createElement("section");
  card.className = "addapp"; card.setAttribute("aria-label", "Add NoshScore to your home screen");
  card.innerHTML = `<div class="aarow"><img src="/icon-192.png" alt="" width="48" height="48"><div class="aatext"><b>Keep NoshScore on your phone</b><span>Add it to your home screen. No app store needed.</span></div>
    <button type="button" class="aax" aria-label="Close"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button></div>
    <button type="button" class="aago">${iphone ? "Show me how" : "Add to home screen"}</button>`;
  document.body.append(card);
  const room = () => { document.body.style.paddingBottom = card.offsetHeight + 24 + "px"; };   // the footer can still scroll clear of the card
  room(); hide(7); count("app-shown");
  card.querySelector(".aax").onclick = () => { hide(60); close(); };
  card.querySelector(".aago").onclick = async e => {
    count("app-tap"); hide(60);
    if(iphone){ e.currentTarget.remove(); card.insertAdjacentHTML("beforeend", STEPS); room(); const x = card.querySelector(".aax"); x.focus({preventScroll:true}); return; }
    const o = offer; offer = null; close();
    try{ await o.prompt(); }catch(err){}
  };
}
// Wait a few seconds into the page, and for any open restaurant, photo or sign-in window to close.
const born = Date.now();
const timer = setInterval(() => {
  if(document.hidden || Date.now() - born < 4000 || (pages < 2 && !back) || (android && !offer) || document.querySelector("dialog[open]")) return;
  clearInterval(timer); show();
}, 1000);
window.addEventListener("appinstalled", () => { clearInterval(timer); hide(3650); close(); });
})();
