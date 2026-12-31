(() => {
"use strict";

const CFG = window.NOSH_CONFIG || {};
const LIVE = !!(CFG.supabaseUrl && CFG.supabaseAnonKey && window.supabase);
const sb = LIVE ? window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseAnonKey) : null;

const REGIONS = [["all","All areas"],["nyc","NYC"],["bergen","Bergen County"],["monsey","Monsey & Rockland"],["five","Five Towns"],["passaic","Passaic & Clifton"],["lakewood","Lakewood"],["li","Long Island"],["westchester","Westchester"],["hp","Highland Park"],["essex","West Orange & Livingston"],["shore","Jersey Shore"]];
const REGNAME = Object.fromEntries(REGIONS);

let DATA = [], BYID = {};
let SCORES = {};            // id -> {official_score, community_score, community_count}
let LOGOS = {};             // id -> [file, plate]: the restaurant's own logo, shown on the cover until it has a photo. plate: "l" white, "d" dark (light logo), or the logo's own background "#rrggbb"
let PHOTOS = {};            // id -> [{id, public_path, credit, url}] approved photos, oldest first
let FEAT = {};              // id -> featured row (blurb, link, link_label, ends_on)
let user = null, profile = null, isAdmin = false;
let here = null;            // [lat,lng] when the visitor shares location
let hereAt = 0;             // when we got it; a tab can stay open for days while its owner moves around
const HERE_MS = 5 * 60e3;
const st = {reg:"all", sub:"", q:"", type:"", cat:"", sort:"score", view:"list", shown:12, chip:"", price:new Set(), pin:null, radius:1, list:"", open:false, grp:"", occ:"", cert:""};
/* "What are you craving?" tiles: groups built from each place's kind and cuisine. */
const GROUPS = [
  ["pizza", "Pizza", "A slice of heaven", /pizza/i],
  ["burgers", "Burgers", "Burger me up", /burger/i],
  ["sushi", "Sushi", "Let's roll", /sushi|omakase|poke|japanese/i],
  ["steak", "Steak & grill", "Meat your match", /steak|grill|bbq|\bmeat\b|smokehouse/i],
  ["bagels", "Bagels & bakery", "Hole lotta love", /bagel|bakery|pastr|patisserie|donut/i],
  ["cafe", "Cafés", "Coffee & cake", /caf[eé]|coffee|juice|bowls|dairy restaurant/i],
  ["deli", "Delis", "A taste of home", /deli|sandwich|appetizing/i],
  ["israeli", "Israeli & Middle Eastern", "Pita perfect", /israeli|falafel|shawarma|middle eastern|mediterranean|persian|bukharian|yemen|moroccan|schnitzel/i],
  ["asian", "Chinese & Asian", "Wok this way", /chinese|asian|thai|indian|korean/i]
];
const heroArt = n => `<div class="heroart" aria-hidden="true"><span class="blob b1"></span><span class="blob b2"></span><span class="blob b3"></span><img class="cut c1" src="img/food/hero-pastrami.webp" alt="" width="440" height="421"><img class="cut c2" src="img/food/hero-pizza.webp" alt="" width="380" height="232"><img class="cut c3" src="img/food/hero-bagel.webp" alt="" width="320" height="228"><span class="hnote">real places,<br>honest scores</span><span class="badge717"><b>${n}</b>kosher places</span></div>`;
/* Nosh City: a hand-drawn map of the areas NoshScore covers (illustrative, not to scale).
   Each shape is an area filter: [region, sub-area]. */
const CITY = [
  ["monsey", "", "Rockland", "#D9E5C3", [[150,20],[300,18],[305,80],[290,135],[200,150],[140,120],[130,60]], [220,88]],
  ["westchester", "", "Westchester", "#ECE3CC", [[340,20],[580,20],[585,120],[520,160],[430,170],[360,165],[335,100]], [462,92]],
  ["bergen", "", "Bergen County", "#EBDDBB", [[150,170],[285,160],[300,210],[300,300],[285,340],[200,350],[150,300],[140,230]], [222,262]],
  ["passaic", "", "Passaic", "#F2D9C6", [[40,170],[135,175],[140,250],[100,270],[45,255]], [90,222]],
  ["essex", "", "West Orange", "#E3D4EA", [[40,282],[135,277],[150,322],[140,382],[60,392],[35,342]], [93,338]],
  ["nyc", "Bronx", "Bronx", "#EFE4CE", [[345,190],[440,185],[460,215],[450,255],[395,270],[355,255]], [403,232]],
  ["nyc", "Manhattan", "Manhattan", "#F4D7AE", [[320,215],[345,225],[356,280],[350,350],[335,410],[312,440],[295,430],[292,370],[300,290],[310,240]], [326,352], -78, [332,252]],
  ["nyc", "Queens", "Queens", "#D6E6C4", [[385,290],[470,280],[505,300],[505,385],[465,420],[400,420],[375,375]], [442,352]],
  ["nyc", "Brooklyn", "Brooklyn", "#F3C9B3", [[345,440],[380,425],[455,430],[490,455],[470,520],[400,545],[345,525],[330,480]], [410,490]],
  ["nyc", "Staten Island", "Staten Island", "#EFE4CE", [[220,470],[295,460],[315,505],[290,555],[225,560],[200,520]], [258,512]],
  ["li", "", "Long Island", "#F6E2A6", [[520,250],[596,236],[598,430],[562,448],[526,410],[516,330]], [562,370], -90, [557,272]],
  ["five", "", "Five Towns", "#BFE0DE", [[505,452],[560,462],[566,505],[522,526],[496,494]], [531,490]],
  ["hp", "", "Highland Park", "#D9E5C3", [[110,430],[200,420],[218,480],[192,522],[125,518],[98,470]], [158,472]],
  ["lakewood", "", "Lakewood", "#F6D2A8", [[95,600],[228,588],[248,660],[218,722],[128,728],[88,665]], [168,660]],
  ["shore", "", "Jersey Shore", "#F2CFC0", [[262,560],[330,575],[346,650],[322,760],[268,770],[252,690]], [302,700], -80, [298,600]]
];
const cityCount = ([reg, sub]) => DATA.filter(r => r.reg === reg && (!sub || r.area === sub)).length;
function wobble(pts, seedStart){
  let seed = seedStart; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const p = [];
  pts.forEach((a, i) => { const b = pts[(i + 1) % pts.length]; for(let k = 0; k < 3; k++){ const t = k / 3; p.push([a[0] + (b[0] - a[0]) * t + (rnd() - .5) * 2.4 * (k ? 1 : .4), a[1] + (b[1] - a[1]) * t + (rnd() - .5) * 2.4 * (k ? 1 : .4)]); } });
  const n = p.length, f = v => v.toFixed(1); let d = `M${f(p[0][0])},${f(p[0][1])}`;
  for(let i = 0; i < n; i++){ const p0 = p[(i - 1 + n) % n], p1 = p[i], p2 = p[(i + 1) % n], p3 = p[(i + 2) % n];
    d += `C${f(p1[0] + (p2[0] - p0[0]) / 6)},${f(p1[1] + (p2[1] - p0[1]) / 6)} ${f(p2[0] - (p3[0] - p1[0]) / 6)},${f(p2[1] - (p3[1] - p1[1]) / 6)} ${f(p2[0])},${f(p2[1])}`; }
  return d + "Z";
}
function cityMap(){
  const tree = (x, y, s = 1) => `<circle cx="${x}" cy="${y}" r="${5*s}" fill="#9DBA7E" stroke="#1F2A26" stroke-width="1"/><line x1="${x}" y1="${y+5*s}" x2="${x}" y2="${y+9*s}" stroke="#1F2A26"/>`;
  const tower = (x, y, w, h) => `<rect x="${x}" y="${y-h}" width="${w}" height="${h}" fill="#FFFCF6" stroke="#1F2A26" stroke-width="1"/>`;
  const brown = x => `<rect x="${x}" y="508" width="9" height="15" fill="#C98663" stroke="#1F2A26" stroke-width="1"/><rect x="${x+3}" y="517" width="3" height="6" fill="#1F2A26"/>`;
  const waves = [[60,440],[40,560],[380,600],[470,600],[540,700],[420,700],[250,420],[365,135],[30,720],[480,180]].map(([x,y]) => `<path d="M${x} ${y}q5 -5 10 0t10 0" fill="none" stroke="#5FA9A8" stroke-width="1.6" stroke-linecap="round"/>`).join("");
  const shapes = CITY.map((c, i) => {
    const n = cityCount(c), lab = c[2], [lx, ly] = c[5], rot = c[6];
    return `<g class="area${n ? "" : " empty"}" data-i="${i}" tabindex="0" role="button" aria-pressed="${st.reg === c[0] && st.sub === c[1]}" aria-label="${esc(lab)}: ${n} kosher places">
      <path d="${wobble(c[4], 7 + i * 13)}" fill="${c[3]}"/>
      <text class="alabel" x="${lx}" y="${ly}" text-anchor="middle"${rot ? ` transform="rotate(${rot} ${lx} ${ly})"` : ""}>${esc(lab)}</text>
      <g class="apin" transform="translate(${c[7] ? c[7][0] : lx} ${c[7] ? c[7][1] : ly - 30})"><circle r="15"/><text dy="5" text-anchor="middle">${n}</text></g></g>`;
  }).join("");
  const deco = `<g aria-hidden="true" class="deco">${tree(185,52)}${tree(200,64,.8)}${tree(520,60)}${tree(540,75,.8)}${tree(175,318)}${tree(60,365,.8)}${tree(150,700)}${tree(118,500,.8)}
    ${brown(380)}${brown(391)}${brown(402)}</g>`;
  return `<svg class="citymap" viewBox="0 0 600 790" role="group" aria-label="Map of the areas NoshScore covers. Select an area to see its places.">
    <rect width="600" height="790" fill="#BFE2DE"/>${waves}
    <text class="wlabel" x="318" y="150" transform="rotate(-84 318 150)" text-anchor="middle">Hudson River</text>
    <text class="wlabel" x="430" y="640">Atlantic Ocean</text>
    ${shapes}<g class="dishes" aria-hidden="true">${CITY_DISHES}</g>${deco}
    <g transform="translate(560 750)" aria-hidden="true"><circle r="17" fill="#FFFCF6" stroke="#1F2A26"/><path d="M0 -13L4 0L0 13L-4 0Z" fill="#CC3F24" stroke="#1F2A26" stroke-width=".8"/><text y="-21" text-anchor="middle" class="wlabel">N</text></g>
  </svg>`;
}
/* Hand-drawn dishes on the Nosh City map, one or two per area. */
const CITY_DISHES = "<g class=\"dish\" data-a=\"0\" transform=\"translate(268 116) scale(1.25)\"><g class=\"dw\"><title>kugel</title><rect x=\"-19\" y=\"-9\" width=\"38\" height=\"20\" rx=\"3\" fill=\"#C98A3E\" stroke=\"#1F2A26\" stroke-width=\"1.4\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><path d=\"M-19 -3h38\" fill=\"none\" stroke=\"#1F2A26\" stroke-width=\"1.4\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><rect x=\"-19\" y=\"-9\" width=\"38\" height=\"6\" rx=\"3\" fill=\"#F0C46A\" stroke=\"#1F2A26\" stroke-width=\"1.4\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><path d=\"M-12 4l3 -2M-2 6l3 -2M8 3l3 -2\" fill=\"none\" stroke=\"#1F2A26\" stroke-width=\"1.4\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><text y=\"36.0\" text-anchor=\"middle\" class=\"dlab\" transform=\"scale(0.800)\">kugel</text></g></g><g class=\"dish\" data-a=\"0\" transform=\"translate(160 124) scale(0.95)\"><g class=\"dw\"><title>challah</title><ellipse cx=\"-12\" cy=\"2\" rx=\"9\" ry=\"7\" fill=\"#D99A48\" stroke=\"#1F2A26\" stroke-width=\"1.4\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><ellipse cx=\"0\" cy=\"0\" rx=\"10\" ry=\"9\" fill=\"#E0A754\" stroke=\"#1F2A26\" stroke-width=\"1.4\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><ellipse cx=\"12\" cy=\"2\" rx=\"9\" ry=\"7\" fill=\"#D99A48\" stroke=\"#1F2A26\" stroke-width=\"1.4\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><path d=\"M-6 -5l3 3M4 -6l2 3M-14 -1l2 2M12 -1l2 2\" fill=\"none\" stroke=\"#FFF2D6\" stroke-width=\"1.6\" stroke-linecap=\"round\"/><text y=\"30.0\" text-anchor=\"middle\" class=\"dlab\" transform=\"scale(1.053)\">challah</text></g></g><g class=\"dish\" data-a=\"1\" transform=\"translate(420 124) scale(1.25)\"><g class=\"dw\"><title>babka</title><path d=\"M-20 10V-4q0 -10 20 -10t20 10V10z\" fill=\"#E2B477\" stroke=\"#1F2A26\" stroke-width=\"1.4\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><path d=\"M-14 8q-2 -12 6 -14M-3 9q-3 -13 6 -16M8 9q-2 -11 6 -13\" fill=\"none\" stroke=\"#5A3221\" stroke-width=\"3\" stroke-linecap=\"round\"/><text y=\"36.0\" text-anchor=\"middle\" class=\"dlab\" transform=\"scale(0.800)\">babka</text></g></g><g class=\"dish\" data-a=\"1\" transform=\"translate(538 124) scale(1.0)\"><g class=\"dw\"><title>rugelach</title><path d=\"M-18 6Q-10 -16 18 -6Q8 -2 4 10Q-6 14 -18 6z\" fill=\"#D9A15D\" stroke=\"#1F2A26\" stroke-width=\"1.4\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><path d=\"M-12 4Q-4 -6 10 -5M-6 8Q0 0 6 2\" fill=\"none\" stroke=\"#5A3221\" stroke-width=\"2.2\" stroke-linecap=\"round\"/><text y=\"31.0\" text-anchor=\"middle\" class=\"dlab\" transform=\"scale(1.000)\">rugelach</text></g></g><g class=\"dish\" data-a=\"2\" transform=\"translate(222 298) scale(1.3)\"><g class=\"dw\"><title>shawarma</title><path d=\"M-14 -10q-2 -10 6 -8q4 -8 9 -2q6 -6 10 1q6 1 3 9z\" fill=\"#B9653A\" stroke=\"#1F2A26\" stroke-width=\"1.4\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><path d=\"M-9 -16l2 -4M2 -17l1 -4M9 -14l3 -3\" fill=\"none\" stroke=\"#5E9B4F\" stroke-width=\"2.6\" stroke-linecap=\"round\"/><path d=\"M-15 -10h30L3 20q-3 3 -6 0z\" fill=\"#EFD3A0\" stroke=\"#1F2A26\" stroke-width=\"1.4\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><path d=\"M-10 -2h20M-6 7h12\" fill=\"none\" stroke=\"#D9B47C\" stroke-width=\"1.4\"/><text y=\"37.0\" text-anchor=\"middle\" class=\"dlab\" transform=\"scale(0.769)\">shawarma</text></g></g><g class=\"dish\" data-a=\"2\" transform=\"translate(262 196) scale(0.8)\"><g class=\"dw\"><title>bagel & lox</title><circle r=\"17\" fill=\"#D9984F\" stroke=\"#1F2A26\" stroke-width=\"1.4\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><path d=\"M-15 -4q8 -6 15 -2t15 -2l1 6q-8 4 -16 1t-15 2z\" fill=\"#F08A5D\" stroke=\"#1F2A26\" stroke-width=\"1.4\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><circle r=\"5\" fill=\"#FFFCF6\" stroke=\"#1F2A26\" stroke-width=\"1.4\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><path d=\"M-8 -11l1 1M9 -12l1 1M12 9l1 1M-11 10l1 1\" stroke=\"#1F2A26\" stroke-width=\"1.4\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><text y=\"27.0\" text-anchor=\"middle\" class=\"dlab\" transform=\"scale(1.250)\">bagel & lox</text></g></g><g class=\"dish\" data-a=\"3\" transform=\"translate(92 242) scale(0.8)\"><g class=\"dw\"><title>hamantasch</title><path d=\"M0 -18Q4 -18 17 6Q19 11 13 12H-13Q-19 11 -17 6Q-4 -18 0 -18z\" fill=\"#E7B36A\" stroke=\"#1F2A26\" stroke-width=\"1.4\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><circle cy=\"2\" r=\"6\" fill=\"#7A2A3A\" stroke=\"#1F2A26\" stroke-width=\"1.4\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><text y=\"27.0\" text-anchor=\"middle\" class=\"dlab\" transform=\"scale(1.250)\">hamantasch</text></g></g><g class=\"dish\" data-a=\"4\" transform=\"translate(112 366) scale(1.0)\"><g class=\"dw\"><title>matzo ball soup</title><circle cx=\"-6\" cy=\"-4\" r=\"7\" fill=\"#F1E0B4\" stroke=\"#1F2A26\" stroke-width=\"1.4\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><circle cx=\"6\" cy=\"-5\" r=\"6\" fill=\"#F1E0B4\" stroke=\"#1F2A26\" stroke-width=\"1.4\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><path d=\"M-20 -2h40q0 16 -20 16t-20 -16z\" fill=\"#FFFCF6\" stroke=\"#1F2A26\" stroke-width=\"1.4\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><path d=\"M-16 1h32\" stroke=\"#E9B23A\" stroke-width=\"3\"/><path d=\"M-6 -16q-3 -4 0 -7M5 -16q-3 -4 0 -7\" fill=\"none\" stroke=\"#1F2A26\" stroke-width=\"1.4\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><text y=\"31.0\" text-anchor=\"middle\" class=\"dlab\" transform=\"scale(1.000)\">matzo ball soup</text></g></g><g class=\"dish\" data-a=\"5\" transform=\"translate(422 250) scale(0.8)\"><g class=\"dw\"><title>challah</title><ellipse cx=\"-12\" cy=\"2\" rx=\"9\" ry=\"7\" fill=\"#D99A48\" stroke=\"#1F2A26\" stroke-width=\"1.4\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><ellipse cx=\"0\" cy=\"0\" rx=\"10\" ry=\"9\" fill=\"#E0A754\" stroke=\"#1F2A26\" stroke-width=\"1.4\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><ellipse cx=\"12\" cy=\"2\" rx=\"9\" ry=\"7\" fill=\"#D99A48\" stroke=\"#1F2A26\" stroke-width=\"1.4\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><path d=\"M-6 -5l3 3M4 -6l2 3M-14 -1l2 2M12 -1l2 2\" fill=\"none\" stroke=\"#FFF2D6\" stroke-width=\"1.6\" stroke-linecap=\"round\"/><text y=\"27.0\" text-anchor=\"middle\" class=\"dlab\" transform=\"scale(1.250)\">challah</text></g></g><g class=\"dish\" data-a=\"6\" transform=\"translate(316 408) scale(0.72)\"><g class=\"dw\"><title>pastrami</title><path d=\"M-18 6h36v7q0 4 -4 4h-28q-4 0 -4 -4z\" fill=\"#C9965E\" stroke=\"#1F2A26\" stroke-width=\"1.4\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><path d=\"M-20 -1q20 -6 40 0q0 7 -2 7h-36q-2 0 -2 -7z\" fill=\"#C2505A\" stroke=\"#1F2A26\" stroke-width=\"1.4\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><path d=\"M-14 1q14 -4 28 0\" fill=\"none\" stroke=\"#F2B4B0\" stroke-width=\"1.6\"/><path d=\"M-18 -4q0 -12 18 -12t18 12z\" fill=\"#C9965E\" stroke=\"#1F2A26\" stroke-width=\"1.4\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><path d=\"M-8 -9l1 0M3 -11l1 0M9 -7l1 0\" stroke=\"#1F2A26\" stroke-width=\"1.4\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><text y=\"25.4\" text-anchor=\"middle\" class=\"dlab\" transform=\"scale(1.389)\">pastrami</text></g></g><g class=\"dish\" data-a=\"7\" transform=\"translate(448 384) scale(1.2)\"><g class=\"dw\"><title>shashlik</title><path d=\"M-20 14L18 -16\" stroke=\"#1F2A26\" stroke-width=\"1.4\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><path d=\"M-12 18L22 -8\" stroke=\"#1F2A26\" stroke-width=\"1.4\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><rect x=\"-15\" y=\"1\" width=\"10\" height=\"10\" rx=\"2\" fill=\"#9C4A2E\" transform=\"rotate(-38 -10 6)\" stroke=\"#1F2A26\" stroke-width=\"1.4\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><rect x=\"-7\" y=\"-5\" width=\"10\" height=\"10\" rx=\"2\" fill=\"#C9783F\" transform=\"rotate(-38 -2 0)\" stroke=\"#1F2A26\" stroke-width=\"1.4\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><rect x=\"1\" y=\"-11\" width=\"10\" height=\"10\" rx=\"2\" fill=\"#9C4A2E\" transform=\"rotate(-38 6 -6)\" stroke=\"#1F2A26\" stroke-width=\"1.4\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><rect x=\"-7\" y=\"5\" width=\"10\" height=\"10\" rx=\"2\" fill=\"#B5562F\" transform=\"rotate(-38 -2 10)\" stroke=\"#1F2A26\" stroke-width=\"1.4\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><rect x=\"1\" y=\"-1\" width=\"10\" height=\"10\" rx=\"2\" fill=\"#D88B3E\" transform=\"rotate(-38 6 4)\" stroke=\"#1F2A26\" stroke-width=\"1.4\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><rect x=\"9\" y=\"-7\" width=\"10\" height=\"10\" rx=\"2\" fill=\"#9C4A2E\" transform=\"rotate(-38 14 -2)\" stroke=\"#1F2A26\" stroke-width=\"1.4\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><text y=\"35.0\" text-anchor=\"middle\" class=\"dlab\" transform=\"scale(0.833)\">shashlik</text></g></g><g class=\"dish\" data-a=\"8\" transform=\"translate(356 490) scale(1.05)\"><g class=\"dw\"><title>knish</title><path d=\"M-16 -8q0 -8 16 -8t16 8v14q0 8 -16 8t-16 -8z\" fill=\"#D7A05A\" stroke=\"#1F2A26\" stroke-width=\"1.4\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><ellipse cy=\"-8\" rx=\"16\" ry=\"6\" fill=\"#E8B96E\" stroke=\"#1F2A26\" stroke-width=\"1.4\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><path d=\"M-4 -9q4 -3 8 0\" fill=\"none\" stroke=\"#1F2A26\" stroke-width=\"1.4\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><text y=\"32.0\" text-anchor=\"middle\" class=\"dlab\" transform=\"scale(0.952)\">knish</text></g></g><g class=\"dish\" data-a=\"8\" transform=\"translate(466 480) scale(1.0)\"><g class=\"dw\"><title>rugelach</title><path d=\"M-18 6Q-10 -16 18 -6Q8 -2 4 10Q-6 14 -18 6z\" fill=\"#D9A15D\" stroke=\"#1F2A26\" stroke-width=\"1.4\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><path d=\"M-12 4Q-4 -6 10 -5M-6 8Q0 0 6 2\" fill=\"none\" stroke=\"#5A3221\" stroke-width=\"2.2\" stroke-linecap=\"round\"/><text y=\"31.0\" text-anchor=\"middle\" class=\"dlab\" transform=\"scale(1.000)\">rugelach</text></g></g><g class=\"dish\" data-a=\"9\" transform=\"translate(258 527) scale(0.8)\"><g class=\"dw\"><title>black & white</title><circle r=\"17\" fill=\"#FFFCF6\" stroke=\"#1F2A26\" stroke-width=\"1.4\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><path d=\"M0 -17a17 17 0 0 1 0 34z\" fill=\"#3A2A22\"/><circle r=\"17\" fill=\"none\" stroke=\"#1F2A26\" stroke-width=\"1.4\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><text y=\"27.0\" text-anchor=\"middle\" class=\"dlab\" transform=\"scale(1.250)\">black & white</text></g></g><g class=\"dish\" data-a=\"10\" transform=\"translate(560 298) scale(0.65)\"><g class=\"dw\"><title>bagel & lox</title><circle r=\"17\" fill=\"#D9984F\" stroke=\"#1F2A26\" stroke-width=\"1.4\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><path d=\"M-15 -4q8 -6 15 -2t15 -2l1 6q-8 4 -16 1t-15 2z\" fill=\"#F08A5D\" stroke=\"#1F2A26\" stroke-width=\"1.4\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><circle r=\"5\" fill=\"#FFFCF6\" stroke=\"#1F2A26\" stroke-width=\"1.4\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><path d=\"M-8 -11l1 1M9 -12l1 1M12 9l1 1M-11 10l1 1\" stroke=\"#1F2A26\" stroke-width=\"1.4\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><text y=\"24.0\" text-anchor=\"middle\" class=\"dlab\" transform=\"scale(1.538)\">bagel & lox</text></g></g><g class=\"dish\" data-a=\"11\" transform=\"translate(550 508) scale(0.8)\"><g class=\"dw\"><title>kosher sushi</title><circle r=\"15\" fill=\"#2E4A3A\" stroke=\"#1F2A26\" stroke-width=\"1.4\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><circle r=\"10\" fill=\"#FFFCF6\" stroke=\"#1F2A26\" stroke-width=\"1.4\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><circle r=\"5\" fill=\"#F08A6C\" stroke=\"#1F2A26\" stroke-width=\"1.4\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><text y=\"27.0\" text-anchor=\"middle\" class=\"dlab\" transform=\"scale(1.250)\">kosher sushi</text></g></g><g class=\"dish\" data-a=\"12\" transform=\"translate(174 489) scale(0.95)\"><g class=\"dw\"><title>latkes</title><ellipse cy=\"8\" rx=\"18\" ry=\"6\" fill=\"#C9852F\" stroke=\"#1F2A26\" stroke-width=\"1.4\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><ellipse cy=\"1\" rx=\"17\" ry=\"6\" fill=\"#DB9A3E\" stroke=\"#1F2A26\" stroke-width=\"1.4\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><ellipse cy=\"-6\" rx=\"16\" ry=\"6\" fill=\"#E7B04E\" stroke=\"#1F2A26\" stroke-width=\"1.4\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><path d=\"M-4 -12q4 -4 8 0q-4 2 -8 0z\" fill=\"#F4E2B8\" stroke=\"#1F2A26\" stroke-width=\"1.4\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><text y=\"30.0\" text-anchor=\"middle\" class=\"dlab\" transform=\"scale(1.053)\">latkes</text></g></g><g class=\"dish\" data-a=\"13\" transform=\"translate(212 698) scale(1.1)\"><g class=\"dw\"><title>cholent</title><path d=\"M-18 -4h36v10q0 10 -18 10t-18 -10z\" fill=\"#4E5A55\" stroke=\"#1F2A26\" stroke-width=\"1.4\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><path d=\"M-22 -4h44\" stroke=\"#1F2A26\" stroke-width=\"1.4\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><path d=\"M-16 -4q16 -12 32 0z\" fill=\"#6B7A73\" stroke=\"#1F2A26\" stroke-width=\"1.4\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><circle cy=\"-11\" r=\"2.5\" fill=\"#1F2A26\"/><path d=\"M-24 2h6M18 2h6\" stroke=\"#1F2A26\" stroke-width=\"1.4\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><path d=\"M-6 -18q-3 -4 0 -8M6 -18q-3 -4 0 -8\" fill=\"none\" stroke=\"#1F2A26\" stroke-width=\"1.4\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><text y=\"33.0\" text-anchor=\"middle\" class=\"dlab\" transform=\"scale(0.909)\">cholent</text></g></g><g class=\"dish\" data-a=\"13\" transform=\"translate(122 690) scale(0.8)\"><g class=\"dw\"><title>kugel</title><rect x=\"-19\" y=\"-9\" width=\"38\" height=\"20\" rx=\"3\" fill=\"#C98A3E\" stroke=\"#1F2A26\" stroke-width=\"1.4\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><path d=\"M-19 -3h38\" fill=\"none\" stroke=\"#1F2A26\" stroke-width=\"1.4\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><rect x=\"-19\" y=\"-9\" width=\"38\" height=\"6\" rx=\"3\" fill=\"#F0C46A\" stroke=\"#1F2A26\" stroke-width=\"1.4\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><path d=\"M-12 4l3 -2M-2 6l3 -2M8 3l3 -2\" fill=\"none\" stroke=\"#1F2A26\" stroke-width=\"1.4\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><text y=\"27.0\" text-anchor=\"middle\" class=\"dlab\" transform=\"scale(1.250)\">kugel</text></g></g><g class=\"dish\" data-a=\"14\" transform=\"translate(285 633) scale(0.75)\"><g class=\"dw\"><title>kibbeh</title><path d=\"M-20 0Q-10 -12 0 -12T20 0Q10 12 0 12T-20 0z\" fill=\"#9B5A2E\" stroke=\"#1F2A26\" stroke-width=\"1.4\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><path d=\"M-10 -4q10 -4 20 0\" fill=\"none\" stroke=\"#C88452\" stroke-width=\"2\"/><path d=\"M14 8q4 2 6 0\" fill=\"none\" stroke=\"#5E9B4F\" stroke-width=\"2.4\" stroke-linecap=\"round\"/><text y=\"26.0\" text-anchor=\"middle\" class=\"dlab\" transform=\"scale(1.333)\">kibbeh</text></g></g>";
/* What each area is known for, matching the dishes drawn on the map. */
const CITY_KNOWN = [["kugel", "challah"], ["babka", "rugelach"], ["shawarma", "bagel & lox"], ["hamantasch"], ["matzo ball soup"], ["challah"], ["pastrami"], ["shashlik"], ["knish", "rugelach"], ["black & white cookies"], ["bagel & lox"], ["kosher sushi"], ["latkes"], ["cholent", "kugel"], ["kibbeh"]];
const kindOf = r => `${r.cat || ""} ${r.cuisine || ""}`;
const priceLo = r => { const m = (r.price || "").match(/\d+/); return m ? +m[0] : null; };
const priceHi = r => { const m = (r.price || "").match(/\d+/g); return m ? +m[m.length - 1] + ((r.price || "").includes("+") ? 1000 : 0) : null; };
/* Occasions: a rough guide from kind of place and price. */
const OCCASIONS = [
  ["date", "Date night", r => (priceLo(r) ?? 0) >= 40 || (/steak|omakase|fine|bistro|wine/i.test(kindOf(r)) && (priceLo(r) ?? 0) >= 20)],
  ["cheap", "Cheap eats", r => priceHi(r) != null && priceHi(r) <= 20],
  ["quick", "Quick bite", r => /pizza|bagel|falafel|shawarma|takeout|sandwich|coffee|bakery|fried chicken|juice|burger|donut/i.test(kindOf(r))],
  ["family", "Family dinner", r => /pizza|burger|chinese|grill|schnitzel|fried chicken|bbq|mexican|italian|restaurant/i.test(kindOf(r)) && (priceHi(r) == null || priceHi(r) <= 60)],
  ["shabbat", "Shabbat takeout", r => /bakery|takeout|cater|deli|prepared|appetizing/i.test(kindOf(r) + " " + r.n)]
];
const TILE_IMG = {pizza:"pizza", burgers:"burger", sushi:"sushi", steak:"steak", bagels:"bagel", cafe:"dessert", deli:"pastrami", israeli:"falafel"};
const GICON = {
  pizza: '<svg viewBox="0 0 48 48"><path d="M8 12c10-5 22-5 32 0L24 42z" fill="#F6C453"/><path d="M8 12c10-5 22-5 32 0" stroke-width="5" stroke="#C9772E"/><path d="M8 12c10-5 22-5 32 0L24 42z"/><circle cx="20" cy="19" r="3" fill="#D9452B"/><circle cx="28" cy="25" r="3" fill="#D9452B"/><circle cx="23" cy="31" r="2.5" fill="#D9452B"/></svg>',
  burgers: '<svg viewBox="0 0 48 48"><path d="M8 22c0-8 7-12 16-12s16 4 16 12z" fill="#E9A75A"/><rect x="7" y="25" width="34" height="6" rx="3" fill="#7A4A2A"/><path d="M8 27h32" stroke="#6CA56B" stroke-width="3"/><path d="M9 34h30c0 3-2 5-5 5H14c-3 0-5-2-5-5z" fill="#E9A75A"/></svg>',
  sushi: '<svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="15" fill="#2E4A3A"/><circle cx="24" cy="24" r="10" fill="#FFF8EC"/><circle cx="24" cy="24" r="5" fill="#F08A6C"/></svg>',
  steak: '<svg viewBox="0 0 48 48"><path d="M12 14c8-6 24-4 27 6s-6 18-17 18S5 30 8 22c1-3 2-6 4-8z" fill="#B8503A"/><path d="M14 22c5-3 13-3 18 1" stroke="#F3D3B5" stroke-width="2.5"/><circle cx="31" cy="27" r="4" fill="#F3E6D3"/></svg>',
  bagels: '<svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="15" fill="#E2A65B"/><circle cx="24" cy="24" r="5" fill="#FFF8EC"/><path d="M15 17l1 1M30 15l1 1M33 28l1 1M17 31l1 1M24 12v1" stroke-width="2.5"/></svg>',
  cafe: '<svg viewBox="0 0 48 48"><path d="M10 20h24v8c0 7-5 11-12 11s-12-4-12-11z" fill="#FFF8EC"/><path d="M34 23h3a4 4 0 0 1 0 8h-4"/><path d="M17 8c-2 3 2 5 0 8M24 8c-2 3 2 5 0 8"/></svg>',
  deli: '<svg viewBox="0 0 48 48"><path d="M8 34L24 10l16 24z" fill="#D9A066"/><path d="M12 30h24" stroke="#B5463A" stroke-width="3"/><path d="M14 26h20" stroke="#E7B9A6" stroke-width="3"/><path d="M8 34L24 10l16 24z"/></svg>',
  israeli: '<svg viewBox="0 0 48 48"><path d="M7 24a17 17 0 0 0 34 0z" fill="#EBC58A"/><circle cx="17" cy="21" r="4" fill="#9A6A2E"/><circle cx="25" cy="19" r="4" fill="#9A6A2E"/><circle cx="32" cy="21" r="3.5" fill="#6CA56B"/></svg>',
  asian: '<svg viewBox="0 0 48 48"><path d="M8 24h32c0 9-7 15-16 15S8 33 8 24z" fill="#FFF8EC"/><path d="M12 24c2-5 6-7 12-7s10 2 12 7" fill="#F2D27A"/><path d="M30 6l-6 16M38 9l-11 14"/></svg>'
};
const tier = r => { const m = String(r.price||"").match(/(\d+)\D*$/); if(!m) return 0; if(/\+/.test(r.price)) return 4; const hi = +m[1]; return hi <= 20 ? 1 : hi <= 40 ? 2 : hi <= 80 ? 3 : 4; };
const PAGE = 12;
let SAVED = new Set(), LISTS = [];
try{ LISTS = JSON.parse(localStorage.getItem("ns-lists") || "null"); }catch(e){ LISTS = null; }
if(!Array.isArray(LISTS)){
  LISTS = []; let old = []; try{ old = JSON.parse(localStorage.getItem("ns-saved") || "[]"); }catch(e){}
  if(old.length) LISTS.push({id:"l" + Date.now().toString(36), name:"Saved", ids:old});
}
const isUuid = v => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
let SRV = new Set(), PUSHT = null;
const writeLocal = () => { SAVED = new Set(LISTS.flatMap(l => l.ids)); try{ localStorage.setItem("ns-lists", JSON.stringify(LISTS)); }catch(e){} };
const saveLists = () => { if(user) LISTS.forEach(l => { if(isUuid(l.id)) l.p = 1; }); writeLocal(); if(user){ clearTimeout(PUSHT); PUSHT = setTimeout(pushLists, 700); } };
async function pushLists(){
  if(!LIVE || !user) return;
  const rows = LISTS.filter(l => isUuid(l.id) && l.p).map(l => ({id:l.id, user_id:user.id, name:l.name, place_ids:l.ids, updated_at:new Date().toISOString()}));
  const gone = [...SRV].filter(id => !LISTS.some(l => l.id === id));
  try{
    if(rows.length){ const {error} = await sb.from("lists").upsert(rows); if(error) throw error; }
    if(gone.length){ const {error} = await sb.from("lists").delete().in("id", gone); if(error) throw error; }
    const sent = new Set(rows.map(r => r.id)); LISTS.forEach(l => { if(sent.has(l.id)) delete l.p; });
    SRV = new Set(LISTS.filter(l => isUuid(l.id)).map(l => l.id)); writeLocal();
  }catch(e){ console.warn("lists sync", e); }
}
let SYNCED = 0, SYNCING = null;
function syncLists(){ return SYNCING || (SYNCING = doSync().finally(() => { SYNCING = null; })); }
async function doSync(){
  if(!LIVE || !user) return;
  const {data, error} = await sb.from("lists").select("id,name,place_ids").order("created_at");
  if(error){ console.warn("lists sync", error); return; }
  SYNCED = Date.now();
  const S = data.map(r => ({id:r.id, name:r.name, ids:r.place_ids || []}));
  const byId = new Map(S.map(l => [l.id, l]));
  let dirty = false;
  for(const l of LISTS){
    if(isUuid(l.id) && byId.has(l.id)){ if(l.p){ Object.assign(byId.get(l.id), {name:l.name, ids:l.ids, p:1}); dirty = true; } continue; }
    if(isUuid(l.id) && !l.p) continue;            // deleted on another device
    const same = S.find(x => x.name.toLowerCase() === l.name.toLowerCase());
    if(same){ l.ids.forEach(i => same.ids.includes(i) || same.ids.push(i)); same.p = 1; }
    else { if(!isUuid(l.id)){ const old = l.id; l.id = crypto.randomUUID(); if(st.list === old) st.list = l.id; } S.push({id:l.id, name:l.name, ids:l.ids, p:1}); }
    dirty = true;
  }
  if(st.list && !S.some(l => l.id === st.list)) st.list = "";
  LISTS = S; SRV = new Set(data.map(r => r.id)); writeLocal();
  if(dirty) await pushLists();
  document.querySelectorAll("[data-save]").forEach(x => refreshHeart(x.dataset.save));
  if(st.chip === "saved" && typeof window.__drawHome === "function") window.__drawHome();
}
writeLocal();
const newList = (name, ids = []) => {
  name = name.trim().slice(0, 40); if(!name) return null;
  const ex = LISTS.find(l => l.name.toLowerCase() === name.toLowerCase());
  if(ex){ ids.forEach(i => ex.ids.includes(i) || ex.ids.push(i)); saveLists(); return ex; }
  const l = {id: user && crypto.randomUUID ? crypto.randomUUID() : "l" + Date.now().toString(36) + Math.random().toString(36).slice(2,5), name, ids:[...ids]}; LISTS.push(l); saveLists(); return l;
};

const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const fmt = n => (Math.round(n*10)/10).toFixed(1);
const band = n => n == null ? "none" : n >= 8.5 ? "s-hi" : n >= 7 ? "s-mid" : "s-low";
const when = d => new Date(d).toLocaleDateString("en-US",{month:"short",day:"numeric",year:"numeric"});
const mapUrl = r => "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(r.n + ", " + (r.ad || r.area));
function km(a,b){const R=6371,t=x=>x*Math.PI/180,dl=t(b[0]-a[0]),dn=t(b[1]-a[1]);const h=Math.sin(dl/2)**2+Math.cos(t(a[0]))*Math.cos(t(b[0]))*Math.sin(dn/2)**2;return 2*R*Math.asin(Math.sqrt(h));}
const origin = () => st.pin || here;
const miles = r => origin() && r.g ? km(origin(), r.g)*0.621371 : null;
const headScore = id => { const s = SCORES[id]; if(!s) return null; return s.official_score ?? s.community_score ?? null; };

function badge(n, label, big){
  if(n == null) return `<div class="score none${big?" big":""}" aria-label="Not scored yet"><span>–</span>${label?`<small>${esc(label)}</small>`:""}</div>`;
  return `<div class="score ${band(n)}${big?" big":""}" aria-label="${esc(label||"Score")} ${fmt(n)} out of 10"><span><i aria-hidden="true">★</i>${fmt(n)}</span>${label?`<small>${esc(label)}</small>`:""}</div>`;
}
function typeTag(t){ if(!t) return ""; const c = /^Meat/.test(t)?"meat":/^Dairy/.test(t)?"dairy":/^Pareve/.test(t)?"pareve":""; return `<span class="tag ${c}">${esc(t)}</span>`; }

/* ---------- data ---------- */
async function loadData(){
  const r = await fetch("data/restaurants.json"); DATA = await r.json();
  DATA.forEach(x => BYID[x.id] = x);
  try{ LOGOS = await (await fetch("data/logos.json")).json(); }catch(e){ LOGOS = {}; }
}
async function loadPhotos(){
  if(!LIVE) return;
  const {data, error} = await sb.from("restaurant_photos").select("*").order("created_at");
  if(error){ console.warn(error); return; }
  PHOTOS = {};
  data.forEach(p => (PHOTOS[p.restaurant_id] ||= []).push({...p, url: sb.storage.from("photos").getPublicUrl(p.public_path).data.publicUrl}));
}
const photo1 = r => (PHOTOS[r.id] || [])[0];
/* A credit can carry a link, stored as "text||https://…". */
const creditHTML = c => { const [t, u] = String(c).split("||"); return u && /^https:\/\/[^\s"<>]+$/.test(u) ? `<a href="${esc(u)}" target="_blank" rel="noopener nofollow">${esc(t)}</a>` : esc(t); };

async function loadFeatured(){
  if(!LIVE) return;
  const {data, error} = await sb.from("featured").select("*");
  if(error){ console.warn(error); return; }
  const today = new Date().toISOString().slice(0,10);
  FEAT = {}; data.filter(f => !f.ends_on || f.ends_on >= today).forEach(f => FEAT[f.restaurant_id] = f);
}
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
function subscribeHtml(src, title){
  return `<form class="subscribe" data-src="${esc(src)}" novalidate>
    <div class="subtxt"><h2>${esc(title || "New scores, every week")}</h2><p>One short email with the places we scored and the openings worth a trip. Unsubscribe anytime.</p></div>
    <div class="subrow"><label class="sr" for="se-${esc(src)}">Email</label>
      <input id="se-${esc(src)}" type="email" name="email" required autocomplete="email" placeholder="you@example.com">
      <input type="text" name="website" tabindex="-1" autocomplete="off" class="hp" aria-hidden="true">
      <button class="btn primary">Sign me up</button></div>
    <p class="submsg" role="status" aria-live="polite"></p></form>`;
}
document.addEventListener("submit", async e => {
  const f = e.target.closest("form.subscribe"); if(!f) return;
  e.preventDefault();
  const msg = f.querySelector(".submsg"), btn = f.querySelector("button"), email = f.email.value.trim().toLowerCase();
  if(f.website.value) return;
  if(!EMAIL_RE.test(email)){ msg.className = "submsg bad"; msg.textContent = "That email doesn't look right. Check it and try again."; f.email.focus(); return; }
  if(!LIVE){ msg.textContent = "Signups open soon."; return; }
  btn.disabled = true; btn.textContent = "Signing you up…";
  const {error} = await sb.from("subscribers").insert({email, source: f.dataset.src});
  btn.disabled = false; btn.textContent = "Sign me up";
  if(error && error.code !== "23505"){ msg.className = "submsg bad"; msg.textContent = "Couldn't sign you up just now. Try again in a minute."; return; }
  f.querySelector(".subrow").hidden = true;
  msg.className = "submsg ok"; msg.textContent = "You're on the list. The next email comes on the next scoring day.";
});

async function loadScores(){
  if(!LIVE) return;
  const {data, error} = await sb.from("restaurant_scores").select("*");
  if(error){ console.warn(error); return; }
  SCORES = {}; data.forEach(s => SCORES[s.restaurant_id] = s);
  const off = await sb.from("review_feed").select("restaurant_id,body").eq("is_official", true).not("body", "is", null);
  OFFNOTE = {}; (off.data || []).forEach(x => { const c = cardLine(x.body); if(c) OFFNOTE[x.restaurant_id] = c; });
}
let OFFNOTE = {};

/* ---------- auth ---------- */
async function loadUser(){
  if(!LIVE) return;
  const {data:{session}} = await sb.auth.getSession();
  user = session?.user || null; profile = null; isAdmin = false;
  if(user){
    const [{data:p}, {data:a}] = await Promise.all([
      sb.from("profiles").select("*").eq("id", user.id).maybeSingle(),
      sb.from("admins").select("user_id").eq("user_id", user.id).maybeSingle()
    ]);
    profile = p; isAdmin = !!a;
    if(isAdmin) try{ localStorage.setItem("ns-admin", "1"); }catch(e){}   // track.js skips browsers an admin has signed in on
  }
}
function renderAuth(){
  const box = $("#authbox");
  if(!LIVE){ box.innerHTML = ""; return; }
  if(!user){ box.innerHTML = `<button class="btn small" id="signin">Sign in</button>`; $("#signin").onclick = signInDialog; return; }
  box.innerHTML = `<a class="btn small" href="#/me">${esc(profile?.display_name || "My reviews")}</a>`;
}
function dialog(html){ const d = $("#dlg"); $("#dlgbody").innerHTML = html; if(!d.open) d.showModal(); return d; }
function closeDialog(){ const d = $("#dlg"); if(d.open) d.close(); }
$("#dlg").addEventListener("click", e => { if(e.target.id === "dlg" || e.target.closest('a[href^="#/"]')) closeDialog(); });

function signInDialog(){
  dialog(`<h2>Sign in to review</h2>
    <p class="muted">We'll email you a sign-in link. No password needed. See how we use your email in the <a href="#/privacy">privacy policy</a>.</p>
    <form id="sf"><label class="lbl" for="em">Email</label>
    <input id="em" type="email" required autocomplete="email" placeholder="you@example.com">
    <div class="err" id="serr"></div>
    <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:6px">
      <button type="button" class="btn" id="sx">Cancel</button><button class="btn primary">Email me a link</button></div></form>`);
  $("#sx").onclick = closeDialog;
  $("#sf").onsubmit = async e => {
    e.preventDefault();
    const email = $("#em").value.trim();
    const {error} = await sb.auth.signInWithOtp({email, options:{emailRedirectTo: location.origin + location.pathname}});
    if(error){ $("#serr").textContent = error.message; return; }
    $("#dlgbody").innerHTML = `<h2>Check your email</h2><p>We sent a sign-in link to <b>${esc(email)}</b>. Open it on this device and you'll come back here signed in.</p><div style="text-align:right"><button class="btn" id="sx2">Close</button></div>`;
    $("#sx2").onclick = closeDialog;
  };
}
function nameDialog(then){
  dialog(`<h2>Pick a display name</h2><p class="muted">Shown next to your reviews.</p>
    <form id="nf"><input id="nm" type="text" required minlength="2" maxlength="40" placeholder="e.g. Moshe Cohen">
    <div class="err" id="nerr"></div>
    <div style="text-align:right"><button class="btn primary">Save</button></div></form>`);
  $("#nf").onsubmit = async e => {
    e.preventDefault();
    const display_name = $("#nm").value.trim();
    const {data, error} = await sb.from("profiles").upsert({id:user.id, display_name}).select().single();
    if(error){ $("#nerr").textContent = error.message; return; }
    profile = data; closeDialog(); renderAuth(); then && then();
  };
}

/* ---------- views ---------- */
function setNav(k){ document.querySelectorAll(".mainnav a").forEach(a => a.classList.toggle("on", a.dataset.nav === k)); }

/* ---------- opening hours (times are New York time) ---------- */
const DAYS = ["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"];
const NYF = new Intl.DateTimeFormat("en-US", {timeZone:"America/New_York", year:"numeric", month:"numeric", day:"numeric", weekday:"short", hour:"numeric", minute:"numeric", hourCycle:"h23"});
const nyParts = t => Object.fromEntries(NYF.formatToParts(t).map(x => [x.type, x.value]));
function nyNow(){
  const p = nyParts(new Date());
  return {d: ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"].indexOf(p.weekday), m: (+p.hour % 24) * 60 + +p.minute, ymd: [+p.year, +p.month, +p.day]};
}
const addDays = ([y,m,d], k) => { const t = new Date(Date.UTC(y, m-1, d + k)); return [t.getUTCFullYear(), t.getUTCMonth()+1, t.getUTCDate()]; };
// NOAA sunset, in minutes after New York midnight
const SUN = {};
function sunsetNY(lat, lon, y, mo, d){
  const key = `${lat.toFixed(2)},${lon.toFixed(2)},${y}-${mo}-${d}`; if(SUN[key] != null) return SUN[key];
  const rad = Math.PI/180, J = Date.UTC(y, mo-1, d, 12) / 86400000 + 2440587.5, n = Math.round(J - 2451545 + 0.0008);
  const Js = n - lon/360, M = (357.5291 + 0.98560028*Js) % 360, C = 1.9148*Math.sin(M*rad) + 0.02*Math.sin(2*M*rad) + 0.0003*Math.sin(3*M*rad);
  const L = (M + C + 180 + 102.9372) % 360, Jt = 2451545 + Js + 0.0053*Math.sin(M*rad) - 0.0069*Math.sin(2*L*rad);
  const dec = Math.asin(Math.sin(L*rad)*Math.sin(23.4397*rad)), cw = (Math.sin(-0.833*rad) - Math.sin(lat*rad)*Math.sin(dec)) / (Math.cos(lat*rad)*Math.cos(dec));
  const p = nyParts(new Date((Jt + Math.acos(cw)/rad/360 - 2440587.5) * 86400000));
  return SUN[key] = (+p.hour % 24)*60 + +p.minute;
}
// a day's intervals as plain minutes, with sunset rules worked out for that date
// Places that keep Shabbat: Friday ends by candle lighting (18 min before sunset), Saturday starts after Shabbat ends (about 50 min after sunset)
function dayIv(r, dow, ymd, raw){
  const ss = () => sunsetNY(r.g[0], r.g[1], ...ymd);
  let iv = (r.hours.w[dow] || []).map(x => x.map(t => typeof t === "number" ? t : ss() + +t.slice(1)));
  if(!r.open_shabbat && !raw){
    if(dow === 5) iv = iv.map(([a,b]) => [a, Math.min(b, ss() - 18)]);
    if(dow === 6) iv = iv.map(([a,b]) => [Math.max(a, ss() + 50), b]);
    iv = iv.filter(([a,b]) => b > a);
  }
  return iv;
}
const hasSun = (r, dow) => (r.hours.w[dow] || []).some(iv => iv.some(t => typeof t !== "number"));
const hm = m => { m = ((m % 1440) + 1440) % 1440; if(m === 0) return "midnight"; if(m === 720) return "noon";
  const h = Math.floor(m / 60), mi = m % 60; return `${h % 12 || 12}${mi ? ":" + String(mi).padStart(2,"0") : ""} ${h < 12 ? "AM" : "PM"}`; };
function openState(r){
  if(!r.hours?.w || !r.g) return null;
  const {d, m, ymd} = nyNow(), yd = addDays(ymd, -1);
  let cur = dayIv(r, d, ymd).find(([a,b]) => a <= m && m < b);
  if(!cur){ const iv = dayIv(r, (d + 6) % 7, yd).find(([a,b]) => b > 1440 && m < b - 1440); if(iv) cur = [iv[0] - 1440, iv[1] - 1440]; }
  if(cur){ const left = cur[1] - m; return {open:true, soon:left <= 60, txt: left <= 60 ? `Closes soon · ${hm(cur[1])}` : `Open until ${hm(cur[1])}`}; }
  for(let k = 0; k < 7; k++){
    const dd = (d + k) % 7, nx = dayIv(r, dd, addDays(ymd, k)).filter(([a]) => k > 0 || a > m).sort((a,b) => a[0] - b[0])[0];
    if(nx) return {open:false, txt: `Closed · opens ${k === 0 ? "" : k === 1 ? "tomorrow " : DAYS[dd].slice(0,3) + " "}${hasSun(r, dd) ? "about " : ""}${hm(nx[0])}`};
  }
  return {open:false, txt:"Closed"};
}
function hoursTable(r){
  const {d, ymd} = nyNow(), o = openState(r);
  const rows = [0,1,2,3,4,5,6].map(i => { const k = (i - d + 7) % 7, iv = dayIv(r, i, addDays(ymd, k)), cut = JSON.stringify(iv) !== JSON.stringify(dayIv(r, i, addDays(ymd, k), true)), sun = hasSun(r, i) || cut;
    const txt = iv.length ? iv.map(([a,b]) => b - a >= 1440 ? "Open 24 hours" : `${hm(a)} – ${hm(b)}`).join(", ") : "Closed";
    return `<tr${i === d ? ' class="today"' : ""}><th scope="row">${DAYS[i]}</th><td>${esc(txt)}${sun ? ` <span class="muted small">(${cut ? (i === 5 ? "closes for Shabbat" : "opens after Shabbat") : "set by sunset"})</span>` : ""}</td></tr>`; }).join("");
  const osm = r.hours.osm ? `https://www.openstreetmap.org/${{n:"node",w:"way",r:"relation"}[r.hours.osm[0]]}/${r.hours.osm.slice(1)}` : "https://www.openstreetmap.org/copyright";
  // hours checked by hand on the restaurant's own website (src "web", url = the page they came from); src "owner" = the restaurant sent them to us; src "sign" = read off the hours sign at the restaurant
  const own = r.hours.src === "web" && /^https?:\/\/[^\s"'<>]+$/i.test(r.hours.url || "");
  const credit = own ? `Hours from <a href="${esc(r.hours.url)}" target="_blank" rel="noopener">${esc(r.n)}'s website</a>${r.hours.cd ? `, last checked ${checkedTxt(r.hours.cd)}` : ""}`
    : r.hours.src === "sign" ? `Hours from the sign on the door at ${esc(r.n)}${r.hours.cd ? `, seen ${checkedTxt(r.hours.cd)}` : ""}`
    : r.hours.src === "owner" ? `Hours sent to NoshScore by ${esc(r.n)}${r.hours.cd ? `, ${checkedTxt(r.hours.cd)}` : ""}`
    : `Hours from <a href="${osm}" target="_blank" rel="noopener">OpenStreetMap</a>${r.hours.cd ? `, last confirmed there ${checkedTxt(r.hours.cd)}` : ""}`;
  return `<p class="hrs ${o.open ? (o.soon ? "soon" : "open") : "shut"}">${esc(o.txt)}</p><table class="htable">${rows}</table>
    <p class="muted small">${credit}. Friday, holiday and Chol Hamoed hours often change, so call ahead.</p>`;
}

/* ---------- search: forgiving about spelling, accents and other names ---------- */
const norm = v => (v || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/['’‘`´.]/g, "").replace(/&/g, " and ").replace(/[^a-z0-9\u0590-\u05ff]+/g, " ").trim();
function idx(r){
  if(!r._t){ r._t = norm([r.n, (r.aka||[]).join(" "), r.area, r.hood, r.cuisine, r.cat, r.cert, r.self ? "self-certified" : "", r.ad].join(" ")); r._tok = [...new Set(r._t.split(" "))];
    r._nm = [r.n, ...(r.aka||[])].map(x => norm(x).replace(/ /g, "")); }
  return r;
}
function edits(a, b, max){ // spelling distance (swaps count as one), stops early past max
  if(Math.abs(a.length - b.length) > max) return max + 1;
  let p2 = null, p = Array.from({length:b.length+1}, (_, j) => j);
  for(let i = 1; i <= a.length; i++){
    const c = [i]; let lo = i;
    for(let j = 1; j <= b.length; j++){
      c[j] = Math.min(p[j] + 1, c[j-1] + 1, p[j-1] + (a[i-1] === b[j-1] ? 0 : 1));
      if(p2 && i > 1 && j > 1 && a[i-1] === b[j-2] && a[i-2] === b[j-1]) c[j] = Math.min(c[j], p2[j-2] + 1);
      lo = Math.min(lo, c[j]);
    }
    if(lo > max) return max + 1; p2 = p; p = c;
  }
  return p[b.length];
}
const exactHit = (r, qn) => { idx(r); const qs = qn.replace(/ /g, ""); return qn.split(" ").every(w => r._t.includes(w)) || (qs.length > 2 && r._nm.some(n => n.includes(qs))); };
function fuzzyCost(r, qn){
  idx(r);
  if(!r._ntok) r._ntok = [...new Set(norm([r.n, ...(r.aka||[])].join(" ")).split(" "))].filter(t => t.length > 1);
  let cost = 0;
  const near = (w, toks, max) => { let b = max + 1, pre = 0;
    for(const t of toks){ if(t.length < 3) continue;
      const d = Math.min(edits(w, t, max), t.length > w.length + 1 ? edits(w, t.slice(0, w.length), max) + 0.25 : max + 1);
      if(d < b || (d === b && t[0] === w[0])){ b = d; pre = t[0] === w[0] && t[1] === w[1] ? 0 : 0.3; } }
    return b > max ? null : b + pre; };
  for(const w of qn.split(" ")){
    if(r._ntok.some(t => t.includes(w))) continue;
    if(r._t.includes(w)){ cost += 0.2; continue; }
    if(w.length < 3) return null;
    const max = w.length <= 5 ? 1 : w.length <= 8 ? 2 : 3;
    const inName = near(w, r._ntok, max), whole = Math.min(...r._nm.map(n => edits(w, n, max)));
    const other = near(w, r._tok, max);
    const c = Math.min(inName ?? 99, whole <= max ? whole : 99, other != null ? other + 1 : 99);
    if(c >= 99) return null; cost += c;
  }
  return cost;
}
/* ---------- drop-down suggestions under the homepage search ---------- */
const HOODNAME = {UWS:"Upper West Side", UES:"Upper East Side", FiDi:"Financial District"};
const HOODAKA = {"Lower East Side":"LES", "Boro Park":"Borough Park", "Five Towns":"5 Towns"};
// A place listed under two agencies counts for both. Where our sources disagree, it counts for neither.
const certsOf = r => !r.cert || /sources differ/i.test(r.cert) ? [] : r.cert.replace(/\(.*?\)/g, "").split(/\s*[\/&]\s*/).map(x => x.trim()).filter(Boolean);
let SGX = null;
function suggIndex(){
  if(SGX) return SGX;
  const areas = [], seen = new Set();
  const add = (reg, sub, label) => {
    if(seen.has(label)) return; seen.add(label);
    const n = DATA.filter(r => r.reg === reg && (!sub || r.area === sub || (reg === "nyc" && r.hood === sub))).length;
    if(n) areas.push({kind:"area", reg, sub, label, n, keys:[label, sub, HOODAKA[label]].filter(Boolean).map(norm)});
  };
  REGIONS.forEach(([k, l]) => { if(k !== "all") add(k, "", l); });
  DATA.forEach(r => { add(r.reg, r.area, r.area); if(r.reg === "nyc" && r.hood) add("nyc", r.hood, HOODNAME[r.hood] || r.hood); });
  const foods = GROUPS.map(([k, l, tag, re]) => ({kind:"food", grp:k, label:l, tag, re, n:DATA.filter(r => re.test(kindOf(r))).length, keys:[norm(l)]}));
  const cc = {}; DATA.forEach(r => certsOf(r).forEach(c => cc[c] = (cc[c] || 0) + 1));
  const certs = Object.entries(cc).map(([c, n]) => ({kind:"cert", cert:c, label:c, n, keys:[norm(c)]}));
  const places = DATA.map(r => ({kind:"place", r, label:r.n, keys:[r.n, ...(r.aka || [])].map(norm)}));
  return SGX = {areas, foods, certs, places};
}
// 0: the whole name, 1: starts the name, 2: starts a word in it; null: no match.
const suggRank = (o, qn) => { let b = null; for(const k of o.keys){ const v = k === qn ? 0 : k.startsWith(qn) ? 1 : (" " + k).includes(" " + qn) ? 2 : null; if(v != null && (b == null || v < b)) b = v; } return b; };
function suggest(q){
  const qn = norm(q); if(!qn) return [];
  const X = suggIndex(), hits = (L, max, tie) => L.map(o => [suggRank(o, qn), o]).filter(x => x[0] != null).sort((a, b) => a[0] - b[0] || tie(a[1], b[1])).slice(0, max);
  const big = (a, b) => b.n - a.n || a.label.localeCompare(b.label);
  // "pizza teaneck", "sushi in great neck": a food and an area together.
  const w = qn.split(" ").filter(x => !["in", "near", "kosher"].includes(x)), both = [];
  for(let i = 1; i < w.length; i++) for(const [f, a] of [[w.slice(0, i), w.slice(i)], [w.slice(i), w.slice(0, i)]]){
    if(f.join(" ").length < 3) continue;
    const F = X.foods.find(o => suggRank(o, f.join(" ")) != null); if(!F) continue;
    X.areas.map(o => [suggRank(o, a.join(" ")), o]).filter(x => x[0] != null).sort((x, y) => x[0] - y[0] || big(x[1], y[1])).slice(0, 3).forEach(([, A]) => {
      const n = DATA.filter(r => r.reg === A.reg && (!A.sub || r.area === A.sub || (A.reg === "nyc" && r.hood === A.sub)) && F.re.test(kindOf(r))).length;
      const name = `${F.label} ${/Side$/.test(A.label) ? "on the" : /^Bronx|Five Towns|District$|Shore$/.test(A.label) ? "in the" : "in"} ${A.label}`;
      if(n && !both.some(b => b.label === name)) both.push({kind:"both", grp:F.grp, reg:A.reg, sub:A.sub, label:name, n});
    });
  }
  const other = [...hits(X.foods, 2, big), ...hits(X.areas, 3, big), ...hits(X.certs, 2, big)].sort((a, b) => a[0] - b[0]).map(x => x[1]);
  const top = [...both.slice(0, 3), ...other].slice(0, 5);
  let P = hits(X.places, 8, (a, b) => (headScore(b.r.id) ?? -1) - (headScore(a.r.id) ?? -1) || a.label.localeCompare(b.label));
  const exact = P.filter(x => x[0] === 0).map(x => x[1]); P = P.filter(x => x[0] > 0).map(x => x[1]);
  let out = [...exact, ...top, ...P].slice(0, 7);
  if(!out.length && qn.length > 3) out = X.places.map(o => [fuzzyCost(o.r, qn), o]).filter(x => x[0] != null && x[0] < 2).sort((a, b) => a[0] - b[0] || a[1].label.localeCompare(b[1].label)).slice(0, 4).map(x => x[1]);
  return out;
}
const markHit = (label, q) => { // bold the letters that were typed
  const w = q.trim().split(/\s+/).filter(Boolean).map(x => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).sort((a, b) => b.length - a.length);
  if(!w.length) return esc(label);
  return label.split(new RegExp(`((?<![\\p{L}\\p{N}])(?:${w.join("|")}))`, "giu")).map((x, i) => i % 2 ? `<mark>${esc(x)}</mark>` : esc(x)).join("");
};
function suggRow(o, i, q){
  const pic = g => TILE_IMG[g] ? `<img src="img/food/${TILE_IMG[g]}.webp" alt="">` : GICON[g] || ICON.plate;
  const places = n => `${n} ${n === 1 ? "place" : "places"}`;
  let ic, sub, tag;
  if(o.kind === "place"){ const r = o.r, g = GROUPS.find(x => x[3].test(kindOf(r))); ic = g ? pic(g[0]) : ICON.plate; sub = [HOODNAME[r.hood] || r.hood || r.area, r.type, r.cert || (r.self ? "Self-certified" : "")].filter(Boolean).join(" · "); tag = "Restaurant"; }
  else if(o.kind === "area"){ ic = ICON.pin; sub = places(o.n); tag = "Area"; }
  else if(o.kind === "cert"){ ic = `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="m8 12.5 2.8 2.8L16 9.8"/></svg>`; sub = places(o.n); tag = "Hechsher"; }
  else { ic = pic(o.grp); sub = (o.tag ? o.tag + " · " : "") + places(o.n); tag = "Craving"; }
  return `<li role="option" id="sg${i}" data-sg="${i}" aria-selected="false"><span class="sgi" aria-hidden="true">${ic}</span><span class="sgt"><b>${markHit(o.label, q)}</b><small>${esc(sub)}</small></span><span class="sgk k-${o.kind}">${tag}</span></li>`;
}
let FUZZY = null; // {q, names:[...]} when the search had to guess

function filtered(){
  const qn = norm(st.q).replace(/ (in|near) (?=.)/g, " "); // "sushi in great neck"
  const base = r =>
    (st.reg === "all" || r.reg === st.reg) &&
    (!st.sub || (r.reg === "nyc" ? (r.hood === st.sub || r.area === st.sub) : r.area === st.sub)) &&
    (!st.type || (r.type||"").startsWith(st.type)) &&
    (!st.cert || certsOf(r).includes(st.cert)) &&
    (!st.cat || r.cat === st.cat) &&
    (!st.grp || (GROUPS.find(g => g[0] === st.grp) || [,,,/./])[3].test(kindOf(r))) &&
    (!st.occ || (OCCASIONS.find(o => o[0] === st.occ) || [,,() => true])[2](r)) &&
    (!st.price.size || st.price.has(tier(r))) &&
    (!st.pin || (r.g && km(st.pin, r.g)*0.621371 <= st.radius)) &&
    (!st.open || openState(r)?.open);
  let L = DATA.filter(r => base(r) && (!qn || exactHit(r, qn)));
  FUZZY = null;
  if(qn && !L.length){
    const C = DATA.filter(base).map(r => [r, fuzzyCost(r, qn)]).filter(x => x[1] != null).sort((a,b) => a[1] - b[1] || a[0].n.localeCompare(b[0].n));
    if(C.length){ const top = C[0][1]; L = C.filter(x => x[1] <= top + 0.5).map(x => x[0]);
      FUZZY = {q: st.q.trim(), names: [...new Set(C.filter(x => x[1] === top).slice(0, 6).map(x => x[0].n.replace(/\s*\(.*?\)\s*/g, "")))].slice(0, 2)};
      return L; }
  }
  const by = {
    score: (a,b) => (headScore(b.id) ?? -1) - (headScore(a.id) ?? -1) || a.n.localeCompare(b.n),
    reviews: (a,b) => (SCORES[b.id]?.community_count||0) - (SCORES[a.id]?.community_count||0) || a.n.localeCompare(b.n),
    az: (a,b) => a.n.localeCompare(b.n),
    near: (a,b) => (miles(a) ?? 1e9) - (miles(b) ?? 1e9)
  }[st.pin ? "near" : st.sort];
  return L.sort(by);
}
function pts(n){ return n == null ? `<span class="pts none">not yet scored</span>` : `<span class="pts ${band(n)}" aria-label="Score ${fmt(n)} out of 10">${fmt(n)}</span>`; }
function checkedTxt(d){ const [y,m,dd]=d.split("-").map(Number); return new Date(y,m-1,dd).toLocaleDateString("en-US",{month:"long",day:"numeric",year:"numeric"}); }
function kind(t){ if(!t) return ""; const c = /^Meat/.test(t)?"meat":/^Dairy/.test(t)?"dairy":/^Pareve/.test(t)?"pareve":""; return `<span class="kind ${c}">${esc(t)}</span>`; }
const ICON = {
  clock: `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>`,
  share: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V3M7 8l5-5 5 5M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/></svg>`,
  plus: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>`,
  heart: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.3 4.2 12.6a4.9 4.9 0 0 1 6.9-6.9l.9.9.9-.9a4.9 4.9 0 0 1 6.9 6.9z"/></svg>`,
  search: `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.6-3.6"/></svg>`,
  x: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>`,
  sliders: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/></svg>`,
  list: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/></svg>`,
  nav: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 11 21 3l-8 18-2-8z"/></svg>`,
  pin: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>`,
  plate: `<svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="17"/><circle cx="24" cy="24" r="10"/><path d="M6 8v10M3 8v6a3 3 0 0 0 6 0V8M6 18v22M42 8c-3 2-4 7-4 12h4v20"/></svg>`
};
const coverArt = r => { const l = LOGOS[r.id]; return l ? `<span class="clogo${l[1] === "d" ? " dk" : ""}"${l[1][0] === "#" ? ` style="background:${esc(l[1])}"` : ""}><img src="img/logos/${esc(l[0])}.webp" alt="" loading="lazy" decoding="async"></span>` : coverName(r); };
const coverName = r => { const n = r.n.replace(/\s*\((?:formerly|sources|inside)[^)]*\)/i, "").trim(); const L = n.length; return `<span class="cname ${L <= 10 ? "l1" : L <= 18 ? "l2" : L <= 28 ? "l3" : "l4"}">${esc(n)}</span>`; };
// small line icons for the covers: meat = flame, dairy = cup, pareve = leaf
const TICON = {
  meat: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3c.6 3.2 4.5 5.2 4.5 9.7A4.5 4.5 0 0 1 12 17.2a4.5 4.5 0 0 1-4.5-4.5c0-2.2 1.2-3.6 2.4-4.6.1 1.6.9 2.7 2 3.1-.8-2.6-.4-5.3.1-8.2z"/><path d="M6 21h12"/></svg>`,
  dairy: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 9h11v4.5A5.5 5.5 0 0 1 10.5 19h0A5.5 5.5 0 0 1 5 13.5z"/><path d="M16 10.5h1.5a2.5 2.5 0 0 1 0 5H16"/><path d="M8.5 3.5c-.6.9.6 1.6 0 2.5M12 3.5c-.6.9.6 1.6 0 2.5"/></svg>`,
  pareve: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 19c0-8 5-13.5 14-14-.5 9-6 14-14 14z"/><path d="M5 19l8-8"/></svg>`,
  none: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3v8M5 3v4a2 2 0 0 0 4 0V3M7 11v10M16 3c-1.7 0-3 2.4-3 5.5S14.3 13 16 13v8"/></svg>`,
};
const tcls = t => /^Meat/.test(t||"") ? "meat" : /^Dairy/.test(t||"") ? "dairy" : /^Pareve/.test(t||"") ? "pareve" : "none";
function pills(r){
  return `${r.type ? `<span class="pill ${tcls(r.type)}">${esc(r.type.split(" ")[0])}</span>` : ""}${r.cert ? `<span class="pill cert">${esc(r.cert)}</span>` : r.self ? `<span class="pill self">Self-certified</span>` : `<span class="pill warn">Hechsher unconfirmed</span>`}${r.open_shabbat ? `<span class="pill osb">Open on Shabbat</span>` : ""}`;
}
// community badge on a card: people icon, average, and how many reviews it's from
const PEOPLE = `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3.2"/><path d="M3.5 19c.6-3.4 2.8-5.2 5.5-5.2s4.9 1.8 5.5 5.2"/><circle cx="17" cy="9" r="2.5"/><path d="M15.8 14c2.4-.3 4.3 1.2 4.7 4.2"/></svg>`;
function cpill(s){
  const c = s.community_score, n = s.community_count || 0;
  if(c == null || !n) return "";
  return `<span class="cpill ${band(c)}" aria-label="Community score ${fmt(c)} out of 10 from ${n} review${n > 1 ? "s" : ""}">${PEOPLE}<b>${fmt(c)}</b><small>(${n})</small></span>`;
}
function spill(v){ return v == null ? `<span class="spill none">Not yet scored</span>` : `<span class="spill ${band(v)}" aria-label="Score ${fmt(v)} out of 10"><i aria-hidden="true">★</i> ${fmt(v)}</span>`; }
const PNAME = ["","under $20","$20–40","$40–80","$80+"];
const ptier = r => { const t = tier(r); return t ? `<span class="ptier" title="${PNAME[t]} per person" aria-label="Price ${t} of 4, ${PNAME[t]} per person">${"$".repeat(t)}<i aria-hidden="true">${"$".repeat(4-t)}</i></span>` : ""; };
function saveBtn(r){ const on = SAVED.has(r.id); return `<button type="button" class="save" data-save="${esc(r.id)}" aria-pressed="${on}" aria-label="${on ? esc(r.n) + " is saved. Change lists" : "Save " + esc(r.n) + " to a list"}" aria-haspopup="dialog">${ICON.heart}</button>`; }
function card(r){
  const s = SCORES[r.id] || {};
  const v = s.official_score ?? s.community_score ?? null, d = miles(r), n = s.community_count || 0;
  const where = [r.hood, r.area].filter(Boolean).join(", ");
  const ft = FEAT[r.id];
  return `<article class="card${ft?" feat":""}">
    <div class="cover t-${tcls(r.type)}${photo1(r)?" hasph":""}" aria-hidden="true">${photo1(r) ? `<img class="cphoto" src="${esc(photo1(r).url)}" alt="" loading="lazy" decoding="async">` : coverArt(r)}${r.cuisine?`<span class="cuis">${esc(r.cuisine)}</span>`:""}<span class="cico">${TICON[tcls(r.type)]}</span></div>
    <div class="pillrow">${s.official_score != null ? spill(s.official_score) + cpill(s) : s.community_count ? cpill(s) : spill(null)}</div>${saveBtn(r)}
    <div class="cbody">
      ${ft?`<span class="ftag">Featured</span>`:""}
      <h3><a href="#/r/${encodeURIComponent(r.id)}">${esc(r.n)}</a></h3>
      <p class="where">${esc(where)}${d!=null?` · ${d<10?d.toFixed(1):Math.round(d)} mi${st.pin?" from pin":""}`:""}${tier(r)?` · ${ptier(r)}`:""}</p>
      ${(() => { const o = openState(r); return o ? `<p class="hrs ${o.open ? (o.soon ? "soon" : "open") : "shut"}">${esc(o.txt)}</p>` : ""; })()}
      ${OFFNOTE[r.id] ? `<p class="chl">${OFFNOTE[r.id].k ? `<b>${OFFNOTE[r.id].k}:</b> ` : ""}${esc(OFFNOTE[r.id].t)}</p>` : ""}
      <div class="pills">${pills(r)}</div>
    </div>
  </article>`;
}
document.addEventListener("click", e => {
  const b = e.target.closest("[data-save]"); if(!b) return;
  e.preventDefault(); e.stopPropagation();
  saveSheet(b.dataset.save);
});
function refreshHeart(id){
  const on = SAVED.has(id), n = BYID[id]?.n || "";
  document.querySelectorAll(`[data-save="${CSS.escape(id)}"]`).forEach(x => {
    const was = x.getAttribute("aria-pressed") === "true";
    x.setAttribute("aria-pressed", on); x.setAttribute("aria-label", on ? n + " is saved. Change lists" : "Save " + n + " to a list");
    if(on && !was){ x.classList.remove("pop"); void x.offsetWidth; x.classList.add("pop"); }
  });
}
const SUGG = ["Want to try", "Date night", "Family dinner", "Quick lunch"];
function saveSheet(id){
  const r = BYID[id]; if(!r) return;
  const render = () => {
    const d = dialog(`<div class="savesheet"><h2>Save to a list</h2><p class="muted">${esc(r.n)}</p>
      ${LISTS.length ? `<div class="lrows">${LISTS.map(l => `<label class="lrow"><input type="checkbox" data-l="${l.id}"${l.ids.includes(id) ? " checked" : ""}><span class="lname">${esc(l.name)}</span><span class="lcount" data-lc="${l.id}">${l.ids.length}</span></label>`).join("")}</div>` : ""}
      <form class="lnew" id="lnew"><label for="lnewq">${LISTS.length ? "Or start a new list" : "Start your first list"}</label><div class="lnewrow"><input type="text" id="lnewq" maxlength="40" placeholder="e.g. Ski trip, L.D.'s birthday" autocomplete="off"><button class="btn" type="submit">Create</button></div></form>
      <div class="lsugg">${SUGG.filter(x => !LISTS.some(l => l.name.toLowerCase() === x.toLowerCase())).map(x => `<button type="button" class="chip" data-sugg="${esc(x)}">${ICON.plus || "+"} ${esc(x)}</button>`).join("")}</div>
      <p class="muted small">${user ? "Your lists are saved to your account and show up on every device you sign in on." : "Lists stay on this phone or computer. Sign in to have them on all your devices."}</p>
      <div class="dlgacts"><button class="btn primary" id="ldone">Done</button></div></div>`);
    d.querySelectorAll("[data-l]").forEach(c => c.onchange = () => {
      const l = LISTS.find(x => x.id === c.dataset.l); if(!l) return;
      c.checked ? (l.ids.includes(id) || l.ids.push(id)) : (l.ids = l.ids.filter(x => x !== id));
      saveLists(); d.querySelector(`[data-lc="${l.id}"]`).textContent = l.ids.length;
    });
    $("#lnew").onsubmit = e => { e.preventDefault(); if(newList($("#lnewq").value, [id])) render(); else $("#lnewq").focus(); };
    d.querySelectorAll("[data-sugg]").forEach(b => b.onclick = () => { newList(b.dataset.sugg, [id]); render(); });
    $("#ldone").onclick = closeDialog;
    return d;
  };
  const d = render();
  d.addEventListener("close", () => { refreshHeart(id); if(st.chip === "saved" && typeof window.__drawHome === "function") window.__drawHome(); }, {once:true});
}
async function shareList(l){
  const url = location.origin + location.pathname + "#/list?n=" + encodeURIComponent(l.name) + "&p=" + l.ids.map(encodeURIComponent).join(",");
  if(navigator.share){ try{ await navigator.share({title: l.name + " · NoshScore", text: `My kosher list "${l.name}" on NoshScore`, url}); return; }catch(e){ if(e && e.name === "AbortError") return; } }
  try{ await navigator.clipboard.writeText(url); alertBox(`Link copied. Anyone who opens it sees "${l.name}" and can save their own copy.`); }
  catch(e){ dialog(`<h2>Share "${esc(l.name)}"</h2><p class="muted">Copy this link:</p><input type="text" readonly value="${esc(url)}" onclick="this.select()"><div class="dlgacts"><button class="btn primary" id="ax">Done</button></div>`); $("#ax").onclick = closeDialog; }
}
function viewShared(q){
  setNav("home");
  const name = (q.get("n") || "Shared list").slice(0, 40), ids = (q.get("p") || "").split(",").map(decodeURIComponent).filter(i => BYID[i]);
  document.title = name + " · NoshScore";
  $("#main").innerHTML = `<section class="hero shared"><p class="muted">A list shared on NoshScore</p><h1>${esc(name)}</h1><p>${ids.length} place${ids.length === 1 ? "" : "s"}</p>
    ${ids.length ? `<button type="button" class="btn primary" id="keep">${ICON.heart}Save to my lists</button>` : ""}</section>
    <div class="grid">${ids.length ? ids.map(i => card(BYID[i])).join("") : `<div class="emptybox">${ICON.search}<h3>This list is empty</h3><p>The places in this link aren't on NoshScore anymore.</p><a class="btn primary" href="#/">Browse all places</a></div>`}</div>`;
  if($("#keep")) $("#keep").onclick = () => {
    let n = name; if(LISTS.some(l => l.name.toLowerCase() === n.toLowerCase())) n = name + " (shared)";
    const l = newList(n, ids); ids.forEach(refreshHeart);
    st.chip = "saved"; st.list = l.id; st.type = ""; location.hash = "#/";
  };
}

/* Homepage shortcuts, right under the search: links into the area pages and the top scored places,
   so a visitor sees a way in without scrolling past the tiles and the map. */
const REGSLUG = {nyc:"nyc", bergen:"bergen-county", monsey:"monsey-rockland", five:"five-towns", passaic:"passaic-clifton", lakewood:"lakewood", li:"long-island", westchester:"westchester", hp:"highland-park", essex:"west-orange-livingston", shore:"jersey-shore"};
const slugify = s => String(s || "").toLowerCase().replace(/&/g, "and").replace(/'/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
function areaLinks(){
  // Same addresses as seo/build_pages.py: one page per region, and one per NYC borough with 3+ places.
  const L = [], boro = {};
  DATA.filter(r => r.reg === "nyc").forEach(r => boro[r.area] = (boro[r.area] || 0) + 1);
  Object.entries(boro).filter(([, n]) => n >= 3).forEach(([b, n]) => L.push([b, `/kosher/nyc/${slugify(b)}/`, n]));
  REGIONS.forEach(([k, l]) => { if(k === "all" || k === "nyc" || !REGSLUG[k]) return; const n = DATA.filter(r => r.reg === k).length; if(n) L.push([l, `/kosher/${REGSLUG[k]}/`, n]); });
  return L.sort((a, b) => b[2] - a[2]).map(([l, u, n]) => `<a class="chip" href="${u}">${esc(l)} <b>${n}</b></a>`).join("");
}
/* Holiday guides (static pages built from seo/guides.json). Each chip shows until the day after its date. */
const HOLIDAYS = [["/kosher/christmas-day/", "Open on Christmas Day", "2026-12-26"], ["/kosher/new-years-eve/", "New Year's Eve", "2027-01-01"], ["/kosher/new-years-day/", "New Year's Day lunch", "2027-01-02"]];
function holidayLinks(){
  const now = Date.now(), L = HOLIDAYS.filter(([, , until]) => now < Date.parse(until + "T05:00:00Z"));
  if(!L.length) return "";
  return `<section class="arealinks holidays" aria-labelledby="hgh"${st.q.trim() ? " hidden" : ""}><div class="sechead"><h2 id="hgh">Holiday guides</h2></div><nav class="arow" aria-label="Holiday guides">${L.map(([u, l]) => `<a class="chip" href="${u}">${esc(l)}</a>`).join("")}</nav></section>`;
}
function topNow(){
  const L = DATA.filter(r => SCORES[r.id]?.official_score != null).sort((a,b) => SCORES[b.id].official_score - SCORES[a.id].official_score || a.n.localeCompare(b.n)).slice(0, 6);
  if(L.length < 3) return "";
  return `<div class="sechead"><h2 id="tnh">Top rated right now</h2><a href="#/top">See all top rated</a></div><ol class="toplist">${L.map((r, i) => `<li><a href="#/r/${encodeURIComponent(r.id)}"><span class="rk" aria-hidden="true">${i + 1}</span><span class="tn"><b>${esc(r.n)}</b><small>${esc([r.hood || r.area, r.type].filter(Boolean).join(" · "))}</small></span>${spill(SCORES[r.id].official_score)}</a></li>`).join("")}</ol>`;
}

function picks(list){
  const L = list.filter(r => SCORES[r.id]?.official_score != null).sort((a,b) => SCORES[b.id].official_score - SCORES[a.id].official_score).slice(0,8);
  if(L.length < 2) return "";
  const ctx = [st.type, st.reg !== "all" ? (REGIONS.find(x => x[0] === st.reg)||[])[1] : "", st.sub].filter(Boolean).join(" · ");
  return `<div class="sechead"><h2 id="pk">The best right now${ctx ? `<span class="ctx">${esc(ctx)}</span>` : ""}</h2><a href="#/top">See all top rated</a></div><div class="pickrow">${L.map(card).join("")}</div>`;
}

function viewHome(){
  setNav("home");
  const cats = [...new Set(DATA.map(r => r.cat).filter(Boolean))].sort();
  $("#main").innerHTML = `
  <section class="hero home"><div class="herotext"><h1>Where to eat kosher,<br><em>scored out of ten.</em></h1>
    <p>${DATA.length.toLocaleString("en-US")} kosher places across NYC, New Jersey, Rockland, Long Island and Westchester. One official reviewer scores each one, and anyone can add their own.</p></div>${heroArt(DATA.length.toLocaleString("en-US"))}</section>
  <div class="finder" id="finder">
    <label class="searchpill">${ICON.search}<span class="sr">Search</span><input id="q" type="search" placeholder="Search a place, food, town or hechsher" value="${esc(st.q)}" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="search" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="sugg"></label>
    <ul class="sugg" id="sugg" role="listbox" aria-label="Suggestions" hidden></ul>
    <div class="chips" role="group" aria-label="Quick filters"><button type="button" class="chip fbtn" id="fopen" aria-haspopup="dialog">${ICON.sliders}Filters<span class="fnum" id="fnum" hidden></span></button>${[["","All"],["near","Near me"],["top","Top rated"],["Meat","Meat"],["Dairy","Dairy"],["Pareve","Pareve"],["saved","Saved"]].map(([k,l]) => `<button type="button" class="chip q-${(k||"all").toLowerCase()}" data-chip="${k}" aria-pressed="${st.chip===k}">${k==="saved"?ICON.heart:k==="near"?ICON.pin:""}${l}</button>${k==="near"?`<button type="button" class="chip q-open" id="openchip" aria-pressed="${st.open}">${ICON.clock}Open now</button>`:""}`).join("")}</div>
  </div>
  ${holidayLinks()}
  <section class="arealinks" aria-labelledby="arh"${st.q.trim() ? " hidden" : ""}><div class="sechead"><h2 id="arh">Browse by area</h2><a href="/kosher/">All areas</a></div><nav class="arow" aria-label="Kosher restaurants by area">${areaLinks()}</nav></section>
  <section class="topnow" id="topnow" aria-labelledby="tnh" hidden></section>
  <section class="crave" aria-labelledby="crh"${st.q.trim() ? " hidden" : ""}><h2 id="crh">What are you craving?</h2>
    <div class="tiles" role="group" aria-label="Kinds of food">${GROUPS.map(([k,l,tag,re]) => `<button type="button" class="tile g-${k}" data-grp="${k}" aria-pressed="${st.grp===k}">${TILE_IMG[k] ? `<img class="timg" src="img/food/${TILE_IMG[k]}.webp" alt="" loading="lazy" decoding="async">` : `<span class="tico" aria-hidden="true">${GICON[k]}</span>`}<b>${l}</b><i>${tag}</i><small>${DATA.filter(r => re.test(kindOf(r))).length} places</small></button>`).join("")}</div>
    <div class="occ" role="group" aria-label="Occasions"><span>Or pick an occasion</span>${OCCASIONS.map(([k,l]) => `<button type="button" class="chip" data-occ="${k}" aria-pressed="${st.occ===k}">${l}</button>`).join("")}</div>
  </section>
  <section class="ncity" aria-labelledby="nch"${st.q.trim() ? " hidden" : ""}>
    <div class="nctext"><h2 id="nch">Nosh City</h2><p class="nclede">Pick an area. Find your flavor.</p>
      <p>A hand-drawn map of everywhere we cover, from Monsey to the Jersey Shore. Tap an area to see its places.</p>
      <div class="ncpanel" id="ncpanel" hidden></div>
      <div class="ncchips" role="group" aria-label="Areas">${CITY.map((c, i) => [i, cityCount(c)]).filter(x => x[1]).sort((x, y) => y[1] - x[1]).slice(0, 10).map(([i, n]) => `<button type="button" class="chip" data-city="${i}" aria-pressed="${st.reg === CITY[i][0] && st.sub === CITY[i][1]}">${esc(CITY[i][2])} <b>${n}</b></button>`).join("")}</div></div>
    <div class="ncmap">${cityMap()}<div class="nctip" aria-hidden="true" hidden></div><button type="button" class="ncout" data-back hidden>${ICON.x}<span>Zoom out</span></button></div>
  </section>
  <section class="picks" id="picks" aria-labelledby="pk"></section>
  <div class="sechead listhead" id="allhead"><div><h2>All places</h2><div class="count" id="count" aria-live="polite"></div></div>
    <div class="seg" role="group" aria-label="View"><button type="button" data-view="list" aria-pressed="${st.view==="list"}">List</button><button type="button" data-view="map" aria-pressed="${st.view==="map"}">Map</button></div></div>
  <div class="activef" id="activef"></div><p class="didyou" id="didyou" hidden></p><div class="listbar" id="listbar" hidden></div>
  <dialog class="dlg fsheet" id="fdlg" aria-labelledby="fdt"><form method="dialog" id="fform">
    <div class="fhead"><h2 id="fdt">Filters</h2><button type="button" class="iconbtn" id="fx" aria-label="Close filters">${ICON.x}</button></div>
    <div class="fbody">
      <fieldset><legend>Area</legend><div class="chips wrap">${REGIONS.map(([k,l]) => `<button type="button" class="chip" data-reg="${k}" aria-pressed="${st.reg===k}">${l}</button>`).join("")}</div>
        <select id="sub" class="inp" aria-label="Neighborhood or town" hidden></select></fieldset>
      <fieldset><legend>Price per person</legend><div class="chips wrap">${[[1,"$","under $20"],[2,"$$","$20–40"],[3,"$$$","$40–80"],[4,"$$$$","$80+"]].map(([k,l,h]) => `<button type="button" class="chip pchip" data-price="${k}" aria-pressed="${st.price.has(k)}"><b>${l}</b><small>${h}</small></button>`).join("")}</div></fieldset>
      <fieldset><legend>Kind of place</legend><select id="cat" class="inp" aria-label="Kind of place"><option value="">All kinds</option>${cats.map(c => `<option>${esc(c)}</option>`).join("")}</select></fieldset>
      <fieldset><legend>Sort by</legend><select id="sort" class="inp" aria-label="Sort by"><option value="score">Highest score</option><option value="reviews">Most reviewed</option><option value="az">A to Z</option><option value="near">Nearest to me</option></select></fieldset>
    </div>
    <div class="ffoot"><button type="button" class="linkbtn" id="fclear">Clear all</button><button type="button" class="btn primary" id="fgo">Show places</button></div>
  </form></dialog>
  <div class="grid" id="grid"></div><div class="morewrap" id="morewrap" hidden><button type="button" class="btn" id="more"></button></div><div id="mapwrap" hidden>
    <form class="mapbar" id="geo" role="search"><label class="sr" for="geoq">Search an address or town</label><input id="geoq" type="search" placeholder="Search an address or town" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false"><button class="btn small primary">Go</button></form>
    <p class="maphint" id="maphint">${ICON.pin}Tap the map to drop a pin and see places around it</p>
    <div id="nsmap" role="region" aria-label="Map of restaurants. Tap the map to drop a pin."></div><button type="button" class="btn maplist" data-view="list">${ICON.list}Show list</button></div><div id="subwrap">${subscribeHtml("home")}</div>`;
  $("#cat").value = st.cat; $("#sort").value = st.sort;
  const subs = () => {
    const sel = $("#sub");
    if(st.reg === "all"){ sel.hidden = true; st.sub = ""; return; }
    const R = DATA.filter(r => r.reg === st.reg);
    let html;
    if(st.reg === "nyc"){
      const B = [...new Set(R.map(r => r.area))].sort();
      html = B.map(b => `<option value="${esc(b)}">All of ${esc(b)}</option><optgroup label="${esc(b)}">${[...new Set(R.filter(r => r.area === b).map(r => r.hood).filter(Boolean))].sort().map(h => `<option>${esc(h)}</option>`).join("")}</optgroup>`).join("");
    } else html = [...new Set(R.map(r => r.area))].sort().map(t => `<option>${esc(t)}</option>`).join("");
    sel.innerHTML = `<option value="">${st.reg === "nyc" ? "All neighborhoods" : "All towns"}</option>` + html;
    sel.value = st.sub; if(sel.value !== st.sub) st.sub = "";
    sel.hidden = false;
  };
  subs();
  $("#sub").onchange = e => { st.sub = e.target.value; st.shown = PAGE; draw(); };
  const nFilters = () => (st.reg !== "all") + !!st.sub + st.price.size + !!st.cat + st.open;
  const summary = () => {
    const n = nFilters(); $("#fnum").hidden = !n; $("#fnum").textContent = n;
    const tags = [st.grp ? (GROUPS.find(g => g[0] === st.grp) || [])[1] : "", st.occ ? (OCCASIONS.find(o => o[0] === st.occ) || [])[1] : "", st.open ? "Open now" : "", st.cert, st.reg !== "all" ? (REGIONS.find(x => x[0] === st.reg)||[])[1] : "", st.sub, ...[...st.price].sort().map(p => "$".repeat(p)), st.cat].filter(Boolean);
    const pin = st.pin ? `<span class="pinbar">${ICON.pin}Within <select id="rad" aria-label="Distance from pin">${[0.5,1,2,5,10].map(m => `<option value="${m}"${st.radius===m?" selected":""}>${m} mi</option>`).join("")}</select> of your pin<button type="button" class="linkbtn" id="unpin">Remove pin</button></span>` : "";
    $("#activef").innerHTML = pin + (tags.length ? tags.map(t => `<span class="pill">${esc(t)}</span>`).join("") + `<button type="button" class="linkbtn" id="aclear">Clear filters</button>` : "");
    if($("#aclear")) $("#aclear").onclick = clearAll;
    if($("#rad")) $("#rad").onchange = e => { st.radius = +e.target.value; FIT = ""; reset(); };
    if($("#unpin")) $("#unpin").onclick = () => { st.pin = null; reset(); };
  };
  const clearAll = () => { st.reg = "all"; st.sub = ""; st.price.clear(); st.cat = ""; st.pin = null; st.open = false; st.grp = ""; st.occ = ""; st.cert = ""; syncCrave(); syncCity(); if($("#openchip")) $("#openchip").setAttribute("aria-pressed", false); syncSheet(); subs(); reset(); };
  const syncSheet = () => {
    document.querySelectorAll("#fdlg [data-reg]").forEach(x => x.setAttribute("aria-pressed", x.dataset.reg === st.reg));
    document.querySelectorAll("[data-price]").forEach(x => x.setAttribute("aria-pressed", st.price.has(+x.dataset.price)));
    $("#cat").value = st.cat; $("#sort").value = st.sort;
  };
  const draw = () => {
    let L = filtered();
    if(st.chip === "saved"){
      if(st.list && !LISTS.some(l => l.id === st.list)) st.list = "";
      const cur = LISTS.find(l => l.id === st.list);
      L = L.filter(r => cur ? cur.ids.includes(r.id) : SAVED.has(r.id));
    }
    drawLists();
    if(st.chip === "top") L = L.filter(r => headScore(r.id) != null);
    const T = st.q.trim() ? "" : topNow();
    $("#topnow").innerHTML = T; $("#topnow").hidden = !T;
    // With nothing chosen, the top places already sit at the top of the page, so this row only shows for a filter.
    // Sorted by distance it stays away: its high scorers can be an hour from the visitor.
    const narrowed = st.grp || st.occ || st.cert || st.reg !== "all" || st.sub || st.type || st.cat || st.price.size || st.open || st.chip;
    const P = narrowed && !st.q.trim() && !st.pin && st.sort !== "near" && !["saved","top"].includes(st.chip) && st.view === "list" ? picks(L) : "";
    $("#picks").innerHTML = P; $("#picks").hidden = !P;
    summary();
    const nm = filtered().length; $("#fgo").textContent = `Show ${nm} place${nm===1?"":"s"}`;
    $("#maphint").innerHTML = st.pin ? `${ICON.pin}Drag the pin or tap somewhere else to move it` : `${ICON.pin}Tap the map to drop a pin and see places around it`;
    $("#count").textContent = `${L.length} place${L.length===1?"":"s"}`;
    const dy = $("#didyou");
    if(FUZZY){ dy.hidden = false; dy.innerHTML = `No exact match for “${esc(FUZZY.q)}”. Did you mean ${FUZZY.names.map(n => `<button type="button" class="linkbtn" data-q="${esc(n)}">${esc(n)}</button>`).join(" or ")}? Showing close matches.`; }
    else dy.hidden = true;
    const m = st.view === "map";
    $("#grid").hidden = m; $("#mapwrap").hidden = !m; $("#subwrap").hidden = m;
    if(m){ $("#morewrap").hidden = true; drawMap(L, p => { st.pin = p; reset(); }); return; }
    if(st.sort !== "near"){ const F = L.filter(r => FEAT[r.id]); if(F.length){ const ids = new Set(F.map(r => r.id)); L.splice(0, L.length, ...F, ...L.filter(r => !ids.has(r.id))); } }
    const S = L.slice(0, st.shown);
    $("#grid").innerHTML = L.length ? S.map(card).join("") : emptyState();
    const left = L.length - S.length;
    $("#morewrap").hidden = left <= 0;
    $("#more").textContent = `Show ${Math.min(PAGE, left)} more`;
    $("#count").textContent = L.length > S.length ? `Showing ${S.length} of ${L.length} places` : `${L.length} place${L.length===1?"":"s"}`;
  };
  const reset = () => { st.shown = PAGE; draw(); };
  const syncCrave = () => {
    document.querySelectorAll("[data-grp]").forEach(x => x.setAttribute("aria-pressed", x.dataset.grp === st.grp));
    document.querySelectorAll("[data-occ]").forEach(x => x.setAttribute("aria-pressed", x.dataset.occ === st.occ));
  };
  document.querySelector(".crave").addEventListener("click", e => {
    const t = e.target.closest("[data-grp],[data-occ]"); if(!t) return;
    if(t.dataset.grp !== undefined) st.grp = st.grp === t.dataset.grp ? "" : t.dataset.grp;
    else st.occ = st.occ === t.dataset.occ ? "" : t.dataset.occ;
    syncCrave(); reset();
    if(st.grp || st.occ){
      const h = $("#allhead"), r = h.getBoundingClientRect();
      if(r.top > innerHeight * 0.6 || r.top < 0) h.scrollIntoView({behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start"});
    }
  });
  window.__drawHome = draw;
  const drawLists = () => {
    const lb = $("#listbar");
    if(st.chip !== "saved" || !LISTS.length){ lb.hidden = true; return; }
    const cur = LISTS.find(l => l.id === st.list);
    lb.hidden = false;
    lb.innerHTML = `<div class="chips lchips" role="group" aria-label="Your lists"><button type="button" class="chip" data-list="" aria-pressed="${!cur}">All saved <span class="n">${SAVED.size}</span></button>${LISTS.map(l => `<button type="button" class="chip" data-list="${l.id}" aria-pressed="${cur === l}">${esc(l.name)} <span class="n">${l.ids.length}</span></button>`).join("")}<button type="button" class="chip addl" id="addl">+ New list</button></div>
      ${cur ? `<div class="lacts"><button type="button" class="btn primary" id="lshare"${cur.ids.length ? "" : " disabled"}>${ICON.share || ""}Share list</button><button type="button" class="btn" id="lren">Rename</button><button type="button" class="linkbtn" id="ldel">Delete list</button></div>` : ""}`;
  };
  $("#listbar").onclick = e => {
    const b = e.target.closest("button"); if(!b) return;
    const cur = LISTS.find(l => l.id === st.list);
    if(b.dataset.list !== undefined){ st.list = b.dataset.list; reset(); return; }
    if(b.id === "addl" || b.id === "lren"){
      const ren = b.id === "lren";
      dialog(`<h2>${ren ? "Rename list" : "New list"}</h2><form id="lnf"><input type="text" id="lnq" maxlength="40" value="${ren ? esc(cur.name) : ""}" placeholder="e.g. Ski trip" aria-label="List name" autocomplete="off"><div class="dlgacts"><button type="button" class="btn" id="lnx">Cancel</button><button class="btn primary" type="submit">${ren ? "Save" : "Create"}</button></div></form>`);
      $("#lnq").focus(); $("#lnx").onclick = closeDialog;
      $("#lnf").onsubmit = ev => { ev.preventDefault(); const v = $("#lnq").value.trim().slice(0, 40); if(!v) return $("#lnq").focus();
        if(ren){ cur.name = v; saveLists(); } else { const l = newList(v); st.list = l.id; }
        closeDialog(); reset(); };
      return;
    }
    if(b.id === "lshare" && cur) return shareList(cur);
    if(b.id === "ldel" && cur){
      dialog(`<h2>Delete "${esc(cur.name)}"?</h2><p class="muted">The ${cur.ids.length} place${cur.ids.length === 1 ? "" : "s"} stay in any other lists they're in.</p><div class="dlgacts"><button class="btn" id="lnx">Cancel</button><button class="btn primary" id="lok">Delete list</button></div>`);
      $("#lnx").onclick = closeDialog;
      $("#lok").onclick = () => { const ids = cur.ids; LISTS = LISTS.filter(l => l !== cur); saveLists(); ids.forEach(refreshHeart); st.list = ""; closeDialog(); reset(); };
    }
  };
  const emptyState = () => st.chip === "saved" && (!SAVED.size || st.list)
    ? `<div class="emptybox">${ICON.heart}<h3>${st.list ? "This list is empty" : "Nothing saved yet"}</h3><p>Tap the heart on any place to add it to a list, like "Ski trip" or "Date night". ${user ? "Your lists follow you to every device you sign in on." : "Sign in to keep them on all your devices."}</p><button type="button" class="btn primary" data-go="top">Explore top rated</button></div>`
    : st.chip === "top" && !Object.keys(SCORES).length
    ? `<div class="emptybox">${ICON.plate}<h3>No scores yet</h3><p>Scores are on their way. Meanwhile, browse every place and add your own score.</p><button type="button" class="btn primary" data-go="">Browse all places</button></div>`
    : st.open ? `<div class="emptybox">${ICON.clock}<h3>Nothing open right now</h3><p>No place that matches has listed hours saying it's open now. Hours are still being added, so some open places may be missing.</p><button type="button" class="btn primary" data-go="clear">Clear filters</button></div>`
    : `<div class="emptybox">${ICON.search}<h3>No places match</h3><p>Try a shorter search, another area, or clear the filters.</p><button type="button" class="btn primary" data-go="clear">Clear filters</button></div>`;
  $("#grid").addEventListener("click", e => {
    const g = e.target.closest("[data-go]"); if(!g) return;
    if(g.dataset.go === "clear"){ st.q = ""; st.reg = "all"; st.sub = ""; st.cat = ""; st.type = ""; st.chip = ""; st.price.clear(); st.pin = null; st.open = false; st.grp = ""; st.occ = ""; st.cert = ""; viewHome(); return; }
    setChip(g.dataset.go);
  });
  const setChip = k => {
    if(k === "near"){ document.querySelectorAll("[data-chip]").forEach(x => x.setAttribute("aria-pressed", x.dataset.chip === k)); st.chip = "near"; st.type = "";
      // "Near me" means around the visitor, so an area or pin picked earlier no longer applies.
      st.reg = "all"; st.sub = ""; st.pin = null; syncSheet(); subs(); syncCity();
      setSort("near"); return; }
    st.chip = k; st.type = ["Meat","Dairy","Pareve"].includes(k) ? k : "";
    if(k === "top" || (st.sort === "near" && k === "")) st.sort = "score";
    document.querySelectorAll("[data-chip]").forEach(x => x.setAttribute("aria-pressed", x.dataset.chip === k));
    $("#sort").value = st.sort; reset();
    (st.view === "list" && $("#picks").innerHTML ? $("#picks") : $("#allhead")).scrollIntoView({behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block:"start"});
  };
  document.querySelectorAll("[data-chip]").forEach(b => b.onclick = () => setChip(b.dataset.chip));
  $("#openchip").onclick = () => { st.open = !st.open; $("#openchip").setAttribute("aria-pressed", st.open); reset(); };
  $("#more").onclick = () => {
    const first = st.shown; st.shown += PAGE; draw();
    const c = $("#grid").children[first]?.querySelector("h3 a"); if(c) c.focus({preventScroll:false});
  };

  document.querySelectorAll("[data-view]").forEach(b => b.onclick = () => {
    st.view = b.dataset.view; document.querySelectorAll(".seg [data-view]").forEach(x => x.setAttribute("aria-pressed", x.dataset.view === st.view)); draw();
    if(st.view === "list") $("#allhead").scrollIntoView({block:"start"});
  });
  const F = $("#fdlg");
  $("#fopen").onclick = () => { syncSheet(); F.showModal(); };
  $("#fx").onclick = $("#fgo").onclick = () => F.close();
  F.addEventListener("click", e => { if(e.target === F) F.close(); });
  F.addEventListener("close", () => $("#allhead").scrollIntoView({block:"start"}));
  $("#fclear").onclick = clearAll;
  document.querySelectorAll("[data-price]").forEach(b => b.onclick = () => { const p = +b.dataset.price; st.price.has(p) ? st.price.delete(p) : st.price.add(p); b.setAttribute("aria-pressed", st.price.has(p)); reset(); });
  const syncCity = () => {
    document.querySelectorAll(".ncity [data-i], .ncity [data-city]").forEach(x => { const c = CITY[x.dataset.i ?? x.dataset.city]; x.setAttribute("aria-pressed", st.reg === c[0] && st.sub === c[1]); });
  };
  const pickCity = (i, force) => {
    const c = CITY[i], same = !force && st.reg === c[0] && st.sub === c[1];
    st.reg = same ? "all" : c[0]; st.sub = same ? "" : c[1];
    document.querySelectorAll("#fdlg [data-reg]").forEach(x => x.setAttribute("aria-pressed", x.dataset.reg === st.reg));
    subs(); syncCity(); reset();
    if(!same){ const h = $("#allhead"); h.scrollIntoView({behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start"}); }
  };
  const nc = document.querySelector(".ncity");
  /* Nosh City: tapping an area zooms the map into it and opens a little card
     with its top scores; "See all" then filters the list below. */
  const cmap = nc.querySelector(".citymap"), panel = $("#ncpanel"), tip = nc.querySelector(".nctip");
  const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  const VB0 = [0, 0, 600, 790]; let vbNow = VB0.slice(), vbRaf = 0, openI = -1;
  const setVB = v => { vbNow = v; cmap.setAttribute("viewBox", v.map(n => n.toFixed(1)).join(" ")); };
  const zoomTo = to => {
    cancelAnimationFrame(vbRaf); if(still()) return setVB(to);
    const from = vbNow.slice(), t0 = performance.now();
    const step = now => { const k = Math.min(1, (now - t0) / 650), e = 1 - Math.pow(1 - k, 3); setVB(from.map((f, j) => f + (to[j] - f) * e)); if(k < 1) vbRaf = requestAnimationFrame(step); };
    vbRaf = requestAnimationFrame(step);
  };
  const boxOf = i => {
    const P = CITY[i][4], xs = P.map(p => p[0]), ys = P.map(p => p[1]);
    let w = Math.max(Math.max(...xs) - Math.min(...xs) + 110, 230), h = Math.max(...ys) - Math.min(...ys) + 110;
    if(w / h > 600 / 790) h = w * 790 / 600; else w = h * 600 / 790;
    const cx = (Math.max(...xs) + Math.min(...xs)) / 2, cy = (Math.max(...ys) + Math.min(...ys)) / 2;
    return [Math.min(Math.max(cx - w / 2, 0), 600 - w), Math.min(Math.max(cy - h / 2, 0), 790 - h), w, h];
  };
  const shown = r => { const s = SCORES[r.id] || {}; return s.official_score ?? (s.community_count >= 3 ? s.community_score : null); };
  const openCity = i => {
    const c = CITY[i], n = cityCount(c), known = CITY_KNOWN[i] || [];
    const top = DATA.filter(r => r.reg === c[0] && (!c[1] || r.area === c[1]) && shown(r) != null).sort((a, b) => shown(b) - shown(a)).slice(0, 3);
    panel.innerHTML = `<button type="button" class="linkbtn ncback" data-back>← Whole map</button>
      <h3 tabindex="-1">${esc(c[2])}</h3>
      <p class="nck"><b>${n}</b> kosher ${n === 1 ? "place" : "places"}${known.length ? `<span>Known for ${esc(known.join(" & "))}</span>` : ""}</p>
      ${top.length ? `<p class="nct">Top scores here</p><ol class="nctop">${top.map(r => `<li><a href="#/r/${encodeURIComponent(r.id)}"><span class="ncn"><b>${esc(r.n)}</b><small>${esc(r.cuisine || r.cat || "")}</small></span><span class="ncs">${fmt(shown(r))}</span></a></li>`).join("")}</ol>`
        : `<p class="ncnone">No scores here yet. Eaten at one? Your review could be the first.</p>`}
      ${n ? `<button type="button" class="btn primary" data-all="${i}">See all ${n} ${n === 1 ? "place" : "places"}</button>` : ""}`;
    panel.hidden = false; nc.classList.add("zoomed"); openI = i; nc.querySelector(".ncout").hidden = false;
    cmap.querySelectorAll(".area").forEach(a => a.classList.toggle("on", +a.dataset.i === i));
    zoomTo(boxOf(i)); tip.hidden = true;
    panel.querySelector("h3").focus({preventScroll: true});
    if(matchMedia("(max-width:860px)").matches) panel.scrollIntoView({behavior: still() ? "auto" : "smooth", block: "nearest"});
  };
  const closeCity = () => {
    if(openI < 0) return; const i = openI; openI = -1;
    panel.hidden = true; nc.classList.remove("zoomed"); nc.querySelector(".ncout").hidden = true;
    cmap.querySelectorAll(".area.on").forEach(a => a.classList.remove("on"));
    zoomTo(VB0); cmap.querySelector(`.area[data-i="${i}"]`)?.focus({preventScroll: true});
  };
  nc.addEventListener("click", e => {
    if(e.target.closest("[data-back]")) return closeCity();
    const all = e.target.closest("[data-all]"); if(all) return pickCity(+all.dataset.all, true);
    const chip = e.target.closest("[data-city]"); if(chip) return pickCity(+chip.dataset.city);
    const a = e.target.closest(".area[data-i]");
    if(a){ const i = +a.dataset.i; i === openI ? closeCity() : openCity(i); }
    else if(openI >= 0 && e.target.closest(".citymap")) closeCity(); // a tap on the water zooms back out
  });
  nc.addEventListener("keydown", e => {
    const t = e.target.closest(".area[data-i]");
    if(t && (e.key === "Enter" || e.key === " ")){ e.preventDefault(); const i = +t.dataset.i; i === openI ? closeCity() : openCity(i); }
    if(e.key === "Escape" && openI >= 0) closeCity();
  });
  // Hover: a small hand-written label follows the pointer and the area's dishes wiggle.
  if(matchMedia("(hover: hover) and (pointer: fine)").matches){
    const box = nc.querySelector(".ncmap"); let hov = -1;
    cmap.addEventListener("pointermove", e => {
      const a = e.target.closest(".area[data-i]"), i = a ? +a.dataset.i : -1;
      if(i !== hov){
        cmap.querySelectorAll(".dish.wig").forEach(d => d.classList.remove("wig"));
        if(i >= 0) cmap.querySelectorAll(`.dish[data-a="${i}"]`).forEach(d => d.classList.add("wig"));
        hov = i;
      }
      if(i < 0 || i === openI){ tip.hidden = true; return; }
      const n = cityCount(CITY[i]), r = box.getBoundingClientRect();
      tip.innerHTML = `<b>${esc(CITY[i][2])}</b> ${n} ${n === 1 ? "place" : "places"}<i>tap to explore</i>`;
      tip.hidden = false;
      tip.style.left = Math.min(e.clientX - r.left + 14, r.width - tip.offsetWidth - 6) + "px";
      tip.style.top = Math.max(e.clientY - r.top - tip.offsetHeight - 10, 6) + "px";
    });
    cmap.addEventListener("pointerleave", () => { tip.hidden = true; hov = -1; cmap.querySelectorAll(".dish.wig").forEach(d => d.classList.remove("wig")); });
  }
  // The areas pop onto the map the first time it scrolls into view.
  if(!still() && "IntersectionObserver" in window && !window.__cityShown){
    cmap.classList.add("pre");
    cmap.querySelectorAll(".area").forEach((a, k) => a.style.setProperty("--d", `${k * 45}ms`));
    cmap.querySelectorAll(".dish").forEach(d => d.querySelector(".dw").style.setProperty("--d", `${(+d.dataset.a) * 45 + 250}ms`));
    const io = new IntersectionObserver(es => { if(es.some(x => x.isIntersecting)){ io.disconnect(); window.__cityShown = true; requestAnimationFrame(() => cmap.classList.remove("pre")); } }, {threshold: .25});
    io.observe(cmap);
  }
  // While someone is searching, the results sit right under the search box:
  // the craving tiles step aside and the box moves to the top of the screen.
  const searchMode = () => {
    const on = !!st.q.trim();
    document.querySelectorAll(".crave, .ncity, .arealinks").forEach(x => x.hidden = on);
    if(on){
      const f = $("#q").closest(".finder") || $("#q");
      const top = f.getBoundingClientRect().top;
      const stick = parseFloat(getComputedStyle(f).top) || 0;
      if(top > stick + 8) scrollBy({top: top - stick, behavior: "auto"});
    }
  };
  $("#q").oninput = e => { st.q = e.target.value; reset(); searchMode(); showSugg(); };
  /* Drop-down: foods, areas, hechshers and places that match what's typed so far. */
  const qi = $("#q"), sg = $("#sugg"); let S = [], cur = -1;
  const hideSugg = () => { sg.hidden = true; cur = -1; qi.setAttribute("aria-expanded", "false"); qi.removeAttribute("aria-activedescendant"); };
  const showSugg = () => {
    S = suggest(st.q); if(!S.length) return hideSugg();
    const n = filtered().length;
    if(n && !FUZZY) S.push({kind:"all"});
    sg.innerHTML = S.map((o, i) => o.kind === "all" ? `<li role="option" id="sg${i}" data-sg="${i}" aria-selected="false" class="sgall">${ICON.search}<span>See all ${n} ${n === 1 ? "result" : "results"} for “${esc(st.q.trim())}”</span></li>` : suggRow(o, i, st.q)).join("");
    sg.hidden = false; sg.scrollTop = 0; cur = -1; qi.setAttribute("aria-expanded", "true"); qi.removeAttribute("aria-activedescendant");
    // Stay above the bottom of the screen, and above a phone's keyboard.
    const vv = window.visualViewport, bottom = vv ? vv.offsetTop + vv.height : innerHeight;
    sg.style.maxHeight = Math.max(170, bottom - sg.getBoundingClientRect().top - 12) + "px";
  };
  const moveSugg = d => {
    cur = (cur + d + S.length + (cur < 0 && d < 0 ? 1 : 0)) % S.length;
    sg.querySelectorAll("[data-sg]").forEach((x, i) => { x.setAttribute("aria-selected", i === cur); if(i === cur) x.scrollIntoView({block:"nearest"}); });
    qi.setAttribute("aria-activedescendant", "sg" + cur);
  };
  const pickSugg = o => {
    hideSugg(); qi.blur();
    if(o.kind === "all") return toList();
    if(o.kind === "place"){ location.hash = "#/r/" + encodeURIComponent(o.r.id); return; }
    // The count on the row is for the whole site, so filters picked earlier step aside.
    st.q = qi.value = ""; st.type = ""; st.chip = ""; if(st.sort === "near") st.sort = "score";
    document.querySelectorAll("[data-chip]").forEach(x => x.setAttribute("aria-pressed", x.dataset.chip === ""));
    clearAll();
    st.reg = o.reg || "all"; st.sub = o.sub || ""; st.grp = o.grp || ""; st.cert = o.cert || "";
    syncCrave(); syncCity(); syncSheet(); subs(); reset(); searchMode();
    $("#allhead").scrollIntoView({block:"start"});
  };
  qi.addEventListener("focus", () => { if(st.q.trim()) showSugg(); });
  qi.addEventListener("blur", hideSugg);
  qi.addEventListener("keydown", e => {
    if(e.isComposing) return;
    const open = !sg.hidden;
    if(e.key === "ArrowDown" || e.key === "ArrowUp"){ if(!open){ showSugg(); if(sg.hidden) return; } e.preventDefault(); moveSugg(e.key === "ArrowDown" ? 1 : -1); }
    else if(e.key === "Enter"){ if(open && cur >= 0){ e.preventDefault(); pickSugg(S[cur]); } else if(st.q.trim()){ hideSugg(); qi.blur(); toList(); } }
    else if(e.key === "Escape" && open){ e.preventDefault(); hideSugg(); }
  });
  sg.addEventListener("mousedown", e => e.preventDefault()); // keep the box focused until the click lands
  sg.addEventListener("click", e => { const li = e.target.closest("[data-sg]"); if(li) pickSugg(S[+li.dataset.sg]); });
  $("#didyou").onclick = e => { const b = e.target.closest("[data-q]"); if(!b) return; st.q = b.dataset.q; $("#q").value = st.q; reset(); searchMode(); };
  document.querySelectorAll("#fdlg [data-reg]").forEach(b => b.onclick = () => { st.reg = b.dataset.reg; st.sub = ""; document.querySelectorAll("#fdlg [data-reg]").forEach(x => x.setAttribute("aria-pressed", x === b)); subs(); syncCity(); reset(); });
  $("#cat").onchange = e => { st.cat = e.target.value; reset(); };
  const setSort = v => {
    st.sort = v; st.shown = PAGE; $("#sort").value = v;
    if(v !== "near" && st.chip === "near"){ st.chip = ""; document.querySelectorAll("[data-chip]").forEach(x => x.setAttribute("aria-pressed", x.dataset.chip === "")); }
    if(st.sort === "near" && (!here || Date.now() - hereAt > HERE_MS)){ askLocation(); return; }
    draw();
    if(st.sort === "near") toList();
  };
  // The list sits far below the search box, so bring it into view.
  const toList = () => $("#allhead").scrollIntoView({behavior: still() ? "auto" : "smooth", block: "start"});
  const offNear = () => { st.sort = "score"; $("#sort").value = "score"; if(st.chip === "near"){ st.chip = ""; document.querySelectorAll("[data-chip]").forEach(x => x.setAttribute("aria-pressed", x.dataset.chip === "")); } draw(); };
  const useAddress = () => { closeDialog(); st.view = "map"; document.querySelectorAll(".seg [data-view]").forEach(x => x.setAttribute("aria-pressed", x.dataset.view === "map")); draw(); setTimeout(() => { $("#allhead").scrollIntoView({block:"start"}); $("#geoq") && $("#geoq").focus(); }, 300); };
  const locate = () => {
    $("#count").textContent = "Finding you…"; toList();
    navigator.geolocation.getCurrentPosition(p => { closeDialog(); here = [p.coords.latitude, p.coords.longitude]; hereAt = Date.now(); FIT = ""; try{ localStorage.setItem("ns-loc", "1"); }catch(e){} st.shown = PAGE; draw(); toList(); },
      err => { offNear(); locHelp(err && err.code === 1); },
      {enableHighAccuracy:false, timeout:12000, maximumAge:300000});
  };
  const locHelp = denied => {
    const ua = navigator.userAgent, ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && "ontouchend" in document), android = /Android/.test(ua);
    const steps = !denied ? "" : ios ? `<ol class="locsteps"><li>In Safari, tap the <b>page menu</b> next to the address bar (the lines or <b>aA</b> icon), then <b>Website Settings</b>, and set <b>Location</b> to <b>Ask</b> or <b>Allow</b>.</li><li>If it still doesn't ask: open the iPhone <b>Settings</b> app, go to <b>Privacy &amp; Security</b>, <b>Location Services</b>, <b>Safari Websites</b>, and choose <b>While Using the App</b>.</li><li>Come back here and tap <b>Try again</b>.</li></ol>`
      : android ? `<ol class="locsteps"><li>Tap the <b>settings icon</b> on the left of the address bar, then <b>Permissions</b>, and turn <b>Location</b> on.</li><li>Make sure location is on in your phone's quick settings.</li><li>Tap <b>Try again</b>.</li></ol>`
      : `<ol class="locsteps"><li>Click the <b>settings icon</b> on the left of the address bar and allow <b>Location</b> for noshscore.com.</li><li>Click <b>Try again</b>.</li></ol>`;
    dialog(`<h2>${denied ? "Location is blocked for this site" : "We couldn't find your location"}</h2>
      <p class="muted">${denied ? "Your phone is set to not share your location with noshscore.com, so it can't ask you again from here. To turn it on:" : "Your phone didn't return a location. Check that location is on and try again."}</p>${steps}
      <p class="muted">Or skip it and search a street or town to see what's around it.</p>
      <div class="dlgacts"><button class="btn ghost" id="lnah">Search address</button><button class="btn primary" id="lretry">Try again</button></div>`);
    $("#lnah").onclick = useAddress;
    $("#lretry").onclick = () => { closeDialog(); st.sort = "near"; $("#sort").value = "near"; locate(); };
  };
  const askLocation = async () => {
    if(!navigator.geolocation){ alertBox("This browser can't share its location. Search an address on the map instead."); offNear(); return; }
    let state = "";
    try{ state = (await navigator.permissions.query({name:"geolocation"})).state; }catch(e){}
    let ok = false; try{ ok = localStorage.getItem("ns-loc") === "1"; }catch(e){}
    if(state === "granted" || (ok && state !== "denied")) return locate();
    if(state === "denied") return locHelp(true);
    dialog(`<div class="locask"><span class="locico">${ICON.pin}</span><h2>See places near you?</h2>
      <p class="muted">NoshScore uses your location to sort places by distance. It stays on your phone and is never saved or shared.</p>
      <p class="muted small">Next, your phone will ask. Tap <b>Allow</b>.</p></div>
      <div class="dlgacts"><button class="btn ghost" id="lno">Not now</button><button class="btn primary" id="lyes">Allow location</button></div>`);
    $("#lno").onclick = () => { closeDialog(); offNear(); };
    $("#lyes").onclick = () => { closeDialog(); locate(); };
  };
  $("#sort").onchange = e => setSort(e.target.value);
  $("#geo").onsubmit = async e => {
    e.preventDefault();
    const q = $("#geoq").value.trim(); if(!q) return;
    const b = $("#geo button"); b.disabled = true; b.textContent = "…";
    try{
      const u = "https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=us&viewbox=-75.2,41.6,-72.6,39.9&bounded=1&q=" + encodeURIComponent(q);
      const [hit] = await fetch(u, {headers:{"Accept-Language":"en"}}).then(r => r.json());
      if(!hit){ alertBox("Couldn't find that place. Try a street address or a town name."); }
      else { st.pin = [+hit.lat, +hit.lon]; FIT = ""; reset(); }
    }catch(err){ alertBox("Address search isn't working right now. Tap the map to drop a pin instead."); }
    b.disabled = false; b.textContent = "Go";
  };
  draw();
}

let LEAFLET = null;
function loadLeaflet(){
  if(window.L) return Promise.resolve();
  return LEAFLET ||= new Promise((ok, fail) => {
    const base = "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/";
    const css = document.createElement("link"); css.rel = "stylesheet"; css.href = base + "leaflet.min.css"; document.head.append(css);
    const js = document.createElement("script"); js.src = base + "leaflet.min.js";
    js.onload = () => ok(); js.onerror = () => { LEAFLET = null; js.remove(); fail(); };
    document.head.append(js);
  });
}
let LMAP = null, LAYER = null, FIT = "";
let PIN = null, RING = null, ONPIN = null;
function drawMap(list, onPin){
  ONPIN = onPin;
  if(!window.L){
    // The map library loads only when someone opens the map.
    loadLeaflet().then(() => { if(document.getElementById("nsmap")) drawMap(list, onPin); })
      .catch(() => { $("#count").textContent += " · map unavailable right now"; });
    return;
  }
  if(!LMAP || !document.body.contains(LMAP.getContainer())){
    LMAP = L.map("nsmap", {preferCanvas:true, minZoom:8, maxZoom:18, scrollWheelZoom:false}); FIT = "";
    LMAP.on("focus click", () => LMAP.scrollWheelZoom.enable());
    LMAP.on("click", e => { FIT = "pinned"; ONPIN && ONPIN([e.latlng.lat, e.latlng.lng]); });
    PIN = RING = null;
    LMAP.on("mouseout", () => LMAP.scrollWheelZoom.disable());
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {maxZoom:19,
      attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'}).addTo(LMAP);
  }
  setTimeout(() => LMAP.invalidateSize(), 0);
  if(LAYER) LAYER.remove();
  LAYER = L.layerGroup().addTo(LMAP);
  const C = {"s-hi":"#047857","s-mid":"#F59E0B","s-low":"#6B7280","none":"#E05A47"};
  const pts = [], seen = {};
  list.forEach(r => {
    if(!r.g) return;
    const v = headScore(r.id);
    // places at the exact same point (same building, next-door shops) are fanned out a few meters so each can be tapped
    const key = r.g.join(","), k = seen[key] = (seen[key] || 0) + 1;
    const at = k === 1 ? r.g : [r.g[0] + 0.00009 * Math.sin(k * 2.1), r.g[1] + 0.00012 * Math.cos(k * 2.1)];
    const mk = L.circleMarker(at, {radius: v != null ? 8 : 6, weight:2, color:"#fff", fillColor: C[band(v)], fillOpacity:.95});
    mk.bindTooltip(`${esc(r.n)}${v!=null?` · ${fmt(v)}`:""}`, {direction:"top", offset:[0,-6]});
    mk.bindPopup(`<div class="pp"><b>${esc(r.n)}</b><br><span class="muted">${esc([r.hood, r.area].filter(Boolean).join(", "))}${r.type?` · ${esc(r.type)}`:""}</span>
      <div style="display:flex;gap:10px;align-items:center;margin-top:8px">${badge(v, v!=null ? (SCORES[r.id]?.official_score!=null?"Official":"Community") : "")}<a class="btn small primary" href="#/r/${encodeURIComponent(r.id)}">Open</a></div></div>`, {maxWidth:260});
    mk.addTo(LAYER); pts.push(r.g);
  });
  if(here){ L.circleMarker(here, {radius:9, weight:3, color:"#1d4ed8", fillColor:"#60a5fa", fillOpacity:1}).bindTooltip("You").addTo(LAYER); }
  if(st.pin){
    const icon = L.divIcon({className:"pinicon", html:`<svg viewBox="0 0 32 42" aria-hidden="true"><path d="M16 41S3 25.5 3 15.5a13 13 0 0 1 26 0C29 25.5 16 41 16 41z"/><circle cx="16" cy="15.5" r="5"/></svg>`, iconSize:[32,42], iconAnchor:[16,41]});
    if(!PIN){ PIN = L.marker(st.pin, {icon, draggable:true, keyboard:true, title:"Your pin", zIndexOffset:1000}).addTo(LMAP);
      PIN.on("dragend", () => { const p = PIN.getLatLng(); FIT = "pinned"; ONPIN && ONPIN([p.lat, p.lng]); }); }
    else PIN.setLatLng(st.pin);
    if(!RING) RING = L.circle(st.pin, {radius: st.radius*1609.34, color:"#E05A47", weight:1.5, fillColor:"#E05A47", fillOpacity:.07, interactive:false}).addTo(LMAP);
    else { RING.setLatLng(st.pin); RING.setRadius(st.radius*1609.34); }
  } else { if(PIN){ PIN.remove(); PIN = null; } if(RING){ RING.remove(); RING = null; } }
  const near = st.sort === "near" && here;
  const key = st.pin ? "pin|" + st.radius + "|" + st.pin.join(",") : [st.reg, st.sub, st.q, st.type, st.cat, near ? "near" : ""].join("|");
  if(FIT === "pinned"){ FIT = key; }
  else if(key !== FIT){ FIT = key; if(st.pin) LMAP.fitBounds(RING.getBounds(), {padding:[20,20]}); else if(pts.length) LMAP.fitBounds(near ? [here, ...pts.slice(0, PAGE)] : pts, {padding:[30,30], maxZoom:15}); }
}

function viewTop(){
  setNav("top");
  const regBtns = REGIONS.map(([k,l]) => `<button class="chip" data-reg="${k}" aria-pressed="${st.reg===k}">${l}</button>`).join("");
  $("#main").innerHTML = `<section class="hero"><h1>Top rated</h1><p>The highest official scores. Community scores count once a place has at least 3 reviews.</p></section>
    <div class="regions" role="group" aria-label="Area">${regBtns}</div><ol class="board" id="board"></ol>`;
  const draw = () => {
    const L = DATA.filter(r => st.reg === "all" || r.reg === st.reg).map(r => {
      const s = SCORES[r.id] || {}; const v = s.official_score ?? (s.community_count >= 3 ? s.community_score : null);
      return {r, v, lbl: s.official_score != null ? "Official" : "Community"};
    }).filter(x => x.v != null).sort((a,b) => b.v - a.v).slice(0, 50);
    $("#board").innerHTML = L.length ? L.map((x,i) => `<li><a href="#/r/${encodeURIComponent(x.r.id)}"><span class="rank">${i+1}</span>${badge(x.v)}<span><b>${esc(x.r.n)}</b><br><span class="muted">${esc([x.r.hood,x.r.area].filter(Boolean).join(", "))} · ${x.lbl}</span></span></a></li>`).join("")
      : `<li class="empty">No scores yet${LIVE ? ". Be the first to review a place." : ". Reviews open soon."}</li>`;
  };
  document.querySelectorAll("[data-reg]").forEach(b => b.onclick = () => { st.reg = b.dataset.reg; document.querySelectorAll("[data-reg]").forEach(x => x.setAttribute("aria-pressed", x === b)); draw(); });
  draw();
}

// the restaurant's own website (r.web), only if it is a plain http(s) link
const webUrl = r => /^https?:\/\/[^\s"'<>]+$/i.test(r.web || "") ? r.web : "";
const webHost = r => { try { return new URL(webUrl(r)).hostname.replace(/^www\./, ""); } catch(e){ return "Website"; } };

// marks a link so track.js counts its clicks
const counted = (kind, r) => `data-count="${kind}" data-place="${esc(r.id)}"`;
const featKind = r => /menu/i.test(FEAT[r.id].link_label || "") ? "menu" : "website";

async function viewRestaurant(id){
  const r = BYID[id];
  const D = $("#drawer"), body = $("#dbody");
  if(!D.open){ D.showModal(); document.body.classList.add("locked"); }
  if(!r){ body.innerHTML = `<div class="emptybox">${ICON.search}<h3>That place isn't on NoshScore</h3><p>It may have closed or moved.</p><button type="button" class="btn primary" data-close>Back to all places</button></div>`; return; }
  document.title = `${r.n} · NoshScore`;
  const s = SCORES[r.id] || {};
  body.innerHTML = `
  <div class="dcover t-${tcls(r.type)}${photo1(r)?" hasph":""}">${photo1(r) ? `<img class="cphoto" src="${esc(photo1(r).url)}" alt="${esc(r.n)}">${photo1(r).credit?`<span class="credit">${creditHTML(photo1(r).credit)}</span>`:""}` : `<span aria-hidden="true">${coverArt(r)}</span>`}<span class="cico" aria-hidden="true">${TICON[tcls(r.type)]}</span>${saveBtn(r)}</div>
  <section class="rhead">
    <div class="info"><h1 id="dtitle">${esc(r.n)}</h1>
      <p class="dek">${esc([r.cuisine, r.cat].filter(Boolean).join(" · "))}${tier(r) ? `${r.cuisine || r.cat ? " · " : ""}${ptier(r)}` : ""}</p>
      <div class="pills">${pills(r)}</div>
      ${r.about ? `<p class="about">${esc(r.about)}</p>` : ""}
      <div class="acts2">
        <a class="btn small" href="https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent([r.n, r.ad || r.area].join(", "))}" ${counted("directions", r)} target="_blank" rel="noopener">${ICON.nav}Google Maps</a>
        ${r.g ? `<a class="btn small" href="https://waze.com/ul?ll=${r.g[0]},${r.g[1]}&navigate=yes" ${counted("waze", r)} target="_blank" rel="noopener">${ICON.nav}Waze</a>` : ""}
        ${FEAT[r.id]?.link ? `<a class="btn small" href="${esc(FEAT[r.id].link)}" ${counted(featKind(r), r)} target="_blank" rel="noopener sponsored">${esc(FEAT[r.id].link_label || "Website")}</a>` : webUrl(r) ? `<a class="btn small" href="${esc(webUrl(r))}" ${counted("website", r)} target="_blank" rel="noopener">Website ↗</a>` : ""}
      </div>
      <dl class="facts">
        <dt>Address</dt><dd><a href="${mapUrl(r)}" ${counted("address", r)} target="_blank" rel="noopener">${esc(r.ad || r.area)} ↗</a></dd>
        <dt>Area</dt><dd>${esc([r.hood, r.area, REGNAME[r.reg]].filter(Boolean).join(", "))}</dd>
        ${webUrl(r) ? `<dt>Website</dt><dd><a href="${esc(webUrl(r))}" ${counted("website", r)} target="_blank" rel="noopener">${esc(webHost(r))} ↗</a></dd>` : ""}
        <dt>Hechsher</dt><dd>${r.cert ? esc(r.cert) : r.self ? `<span class="tag self">Self-certified</span> The restaurant says it's kosher. We haven't confirmed a certifier.` : `<span class="tag warn">Not confirmed yet</span>`}</dd>
        <dt>Hours</dt><dd>${r.hours ? hoursTable(r) : `<span class="muted">Not listed yet.</span>`}</dd>
        ${r.price ? `<dt>Price</dt><dd>${ptier(r)} <span class="num">${esc(r.price)}</span> per person</dd>` : ""}
        ${r.checked ? `<dt>Last checked</dt><dd>${checkedTxt(r.checked)}</dd>` : ""}
      </dl>
      ${r.note ? `<div class="note">${esc(r.note)}</div>` : ""}
      ${FEAT[r.id] ? `<div class="featbox"><span class="ftag">Featured</span>${FEAT[r.id].blurb?`<p>${esc(FEAT[r.id].blurb)}</p>`:""}${FEAT[r.id].link?`<a class="btn small primary" href="${esc(FEAT[r.id].link)}" ${counted(featKind(r), r)} target="_blank" rel="noopener sponsored">${esc(FEAT[r.id].link_label || "Visit website")} ↗</a>`:""}<p class="fine">Featured places pay to be listed first. It never changes their score.</p></div>` : ""}
      ${LIVE ? `<p style="margin:12px 0 0"><button class="linkbtn" id="fix">Closed, moved or wrong info? Tell us</button> · <a class="linkbtn" href="#/business?r=${encodeURIComponent(r.id)}">Own this restaurant?</a> · <a class="linkbtn" href="#/photos/${encodeURIComponent(r.id)}">${PHOTOS[r.id]?.length ? "Add photos" : "Add the first photo"}</a></p>` : ""}
    </div>
    <div class="scores">
      <div class="scorebox">${badge(s.official_score, "", true)}<div class="lbl">Official score</div></div>
      <div class="scorebox">${badge(s.community_score, "", true)}<div class="lbl">Community${s.community_count?`, ${s.community_count} review${s.community_count>1?"s":""}`:""}</div></div>
    </div>
  </section>
  ${gallery(r)}
  <div id="off"></div>
  <div class="panel" id="form"></div>
  <h2 class="revh">Community reviews</h2><div id="revs"><p class="muted">Loading…</p></div>
  ${isAdmin ? `<div class="panel adminpanel" id="featadmin"></div>` : ""}`;
  $("#dclose").focus({preventScroll:true});
  renderForm(r, null);
  if(isAdmin) featAdmin(r);
  // Admins reorder photos; the order is kept by rewriting their upload times one second apart.
  document.querySelectorAll("[data-phmove]").forEach(b => b.onclick = async () => {
    const list = PHOTOS[r.id].slice(), from = list.findIndex(x => x.id === b.dataset.phmove), to = +b.dataset.to;
    const [m] = list.splice(from, 1); list.splice(to, 0, m);
    const base = Math.min(...list.map(x => Date.parse(x.created_at)));
    b.disabled = true;
    for(let k = 0; k < list.length; k++){
      const {error} = await sb.from("photo_submissions").update({created_at: new Date(base + k * 1000).toISOString()}).eq("id", list[k].id);
      if(error) return alertBox(error.message);
    }
    await loadPhotos(); viewRestaurant(r.id);
  });
  document.querySelectorAll("[data-unphoto]").forEach(b => b.onclick = async () => {
    if(!confirm("Take this photo off the site?")) return;
    const p = PHOTOS[r.id].find(x => x.id === b.dataset.unphoto);
    await sb.storage.from("photos").remove([p.public_path]);
    const {error} = await sb.from("photo_submissions").update({status: "rejected", reviewed_at: new Date().toISOString()}).eq("id", p.id);
    if(error) return alertBox(error.message);
    await loadPhotos(); viewRestaurant(r.id);
  });
  if(LIVE) $("#fix").onclick = () => user ? listingDialog(r) : signInDialog();
  if(!LIVE){
    $("#revs").innerHTML = `<div class="empty">Reviews open soon.</div>`;
    return;
  }
  const {data, error} = await sb.from("review_feed").select("*").eq("restaurant_id", r.id).order("created_at", {ascending:false});
  if(error){ $("#revs").innerHTML = `<div class="empty">Couldn't load reviews. Try again in a moment.</div>`; return; }
  const off = data.find(x => x.is_official), com = data.filter(x => !x.is_official);
  $("#off").innerHTML = off ? `<h2>The official review</h2><figure class="official">${off.body ? `<div class="offbody">${reviewBody(off.body)}</div>` : `<p class="pending">Scored ${fmt(off.score)} out of 10. Full tasting notes are coming.</p>`}<figcaption>NoshScore, ${when(off.created_at)}. Scored ${fmt(off.score)} out of 10.</figcaption></figure>` : "";
  $("#revs").innerHTML = com.length ? com.map(rv => reviewHtml(rv)).join("") : `<div class="empty">No community reviews yet. ${user ? "Add the first one." : "Sign in and add the first one."}</div>`;
  const mine = user && data.find(x => x.user_id === user.id);
  renderForm(r, mine || null);
  document.querySelectorAll("[data-del]").forEach(b => b.onclick = async () => {
    if(!confirm("Delete this review? This can't be undone.")) return;
    const {error} = await sb.from("reviews").delete().eq("id", b.dataset.del);
    if(error) return alertBox(error.message);
    await loadScores(); viewRestaurant(id);
  });
  document.querySelectorAll("[data-rep]").forEach(b => b.onclick = () => reportDialog(+b.dataset.rep));
}
function reviewHtml(rv){
  const own = user && rv.user_id === user.id;
  return `<article class="review">${badge(rv.score)}<div style="min-width:0;flex:1">
    <div class="who">${esc(rv.display_name)}<span class="when">${when(rv.created_at)}</span></div>
    ${rv.body ? reviewBody(rv.body) : ""}
    <div class="acts">${own || isAdmin ? `<button class="linkbtn" data-del="${rv.id}">Delete</button>` : ""}${user && !own ? `<button class="linkbtn" data-rep="${rv.id}">Report</button>` : ""}</div>
  </div></article>`;
}
function reportDialog(reviewId){
  dialog(`<h2>Report this review</h2><form id="rf"><label class="lbl" for="why">What's wrong with it?</label>
    <textarea id="why" maxlength="500" placeholder="Spam, offensive, not about this restaurant…"></textarea><div class="err" id="rerr"></div>
    <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:10px"><button type="button" class="btn" id="rx">Cancel</button><button class="btn primary">Send report</button></div></form>`);
  $("#rx").onclick = closeDialog;
  $("#rf").onsubmit = async e => {
    e.preventDefault();
    const {error} = await sb.from("reports").insert({review_id: reviewId, reason: $("#why").value.trim() || null});
    if(error && !/duplicate/i.test(error.message)){ $("#rerr").textContent = error.message; return; }
    $("#dlgbody").innerHTML = `<h2>Thanks</h2><p>The site owner will take a look.</p><div style="text-align:right"><button class="btn" id="rx2">Close</button></div>`;
    $("#rx2").onclick = closeDialog;
  };
}
function listingDialog(r){
  dialog(`<h2>What's wrong with this listing?</h2><form id="lf">
    ${["Closed for good","Temporarily closed","Wrong hours","Moved / wrong address","Hechsher changed","Other"].map((k,i)=>`<label class="check"><input type="radio" name="k" value="${k}" ${i?"":"checked"}> ${k}</label>`).join("")}
    <label class="lbl" for="lwhy">Details <span class="muted">(optional)</span></label>
    <textarea id="lwhy" maxlength="500" placeholder="e.g. New address, or the new hechsher"></textarea><div class="err" id="lerr"></div>
    <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:10px"><button type="button" class="btn" id="lx">Cancel</button><button class="btn primary">Send</button></div></form>`);
  $("#lx").onclick = closeDialog;
  $("#lf").onsubmit = async e => {
    e.preventDefault();
    const kind = new FormData(e.target).get("k");
    const {error} = await sb.from("reports").insert({restaurant_id: r.id, kind, reason: $("#lwhy").value.trim() || null});
    if(error){ $("#lerr").textContent = error.message; return; }
    $("#dlgbody").innerHTML = `<h2>Thanks</h2><p>We check listing reports every week.</p><div style="text-align:right"><button class="btn" id="lx2">Close</button></div>`;
    $("#lx2").onclick = closeDialog;
  };
}
/* Reviews in the new format: tasting notes, then labeled "Order this", "Skip this" and "Good for" lines.
   They live in the review text, so older reviews and the database stay as they are. */
const RV_LINE = /^(Order this|Skip this|Good for):\s*(.*)$/i;
function parseReview(body){
  const out = {notes: "", order: "", skip: "", good: []}, rest = [];
  (body || "").split("\n").forEach(line => {
    const m = line.match(RV_LINE);
    if(!m) return rest.push(line);
    const k = m[1].toLowerCase();
    if(k === "good for") out.good = m[2].split(",").map(x => x.trim()).filter(Boolean);
    else out[k === "order this" ? "order" : "skip"] = m[2].trim();
  });
  out.notes = rest.join("\n").trim();
  return out;
}
function buildReview(p){
  const one = t => t.replace(/\s+/g, " ").trim();
  return [p.notes.trim(), one(p.order) && `Order this: ${one(p.order)}`, one(p.skip) && `Skip this: ${one(p.skip)}`, p.good.length && `Good for: ${p.good.join(", ")}`].filter(Boolean).join("\n") || null;
}
function reviewBody(body){
  const p = parseReview(body);
  return `${p.notes ? `<p class="rnotes">${esc(p.notes)}</p>` : ""}
    ${p.order || p.skip ? `<dl class="hilo">${p.order ? `<dt class="hi">Order this</dt><dd>${esc(p.order)}</dd>` : ""}${p.skip ? `<dt class="lo">Skip this</dt><dd>${esc(p.skip)}</dd>` : ""}</dl>` : ""}
    ${p.good.length ? `<p class="goodfor"><span>Good for</span>${p.good.map(g => { const o = OCCASIONS.find(x => x[1] === g); return o ? `<button type="button" class="chip small" data-gf="${o[0]}">${esc(g)}</button>` : `<span class="chip small">${esc(g)}</span>`; }).join("")}</p>` : ""}`;
}
/* One line for the card: the "Order this" pick, or the start of the notes. */
function cardLine(body){
  const p = parseReview(body);
  if(p.order) return {k: "Order", t: p.order};
  if(p.notes){ const t = p.notes.split(/(?<=[.!?])\s/)[0]; return {k: "", t: t.length > 110 ? t.slice(0, 107).trimEnd() + "…" : t}; }
  return null;
}
document.addEventListener("click", e => {
  const b = e.target.closest("[data-gf]"); if(!b) return;
  const k = b.dataset.gf, pick = () => { st.occ = ""; document.querySelector(`[data-occ="${k}"]`)?.click(); };
  if(location.hash === "#/" || location.hash === ""){ closeDrawer(); pick(); }
  else { window.addEventListener("hashchange", () => setTimeout(pick, 50), {once: true}); location.hash = "#/"; }
});
const scoreWord = n => n >= 9.5 ? "Among the best" : n >= 8.5 ? "Great" : n >= 7 ? "Good" : n >= 5 ? "Okay" : "Wouldn't go back";
function renderForm(r, mine){
  const box = $("#form");
  if(!LIVE){ box.innerHTML = `<h2>Your score</h2><p class="muted">Reviews open soon. Check back to add your score for ${esc(r.n)}.</p>`; return; }
  if(!user){ box.innerHTML = `<h2>Been here?</h2><p class="muted">Sign in with your email to give ${esc(r.n)} a score.</p><button class="btn primary" id="go">Sign in to review</button>`; $("#go").onclick = signInDialog; return; }
  const v = mine ? +mine.score : null;   // new reviews start with no score: the reviewer has to pick one
  box.innerHTML = `<h2>${mine ? "Edit your review" : "Your score"}</h2>
    <form id="rvf" novalidate><label class="lbl" for="sn" id="sclbl">Score from 0 to 10</label>
    <p class="muted small scale" id="scale">Under 5: wouldn't go back · 5 to 6.9: okay · 7 to 8.4: good · 8.5 to 9.4: great · 9.5 and up: among the best of its kind</p>
    <div class="slider${v == null ? " unset" : ""}">
      <input id="sc" type="range" min="0" max="10" step="0.1" value="${v ?? 0}" aria-labelledby="sclbl" aria-describedby="scale"${v == null ? ' aria-valuetext="No score picked yet"' : ""}>
      <input id="sn" class="inp scnum" type="text" inputmode="decimal" autocomplete="off" maxlength="4" placeholder="–" value="${v == null ? "" : v}" aria-labelledby="sclbl" aria-describedby="scale">
    </div>
    <p class="scword" id="sw" aria-live="polite">${v == null ? "Slide or type a score" : scoreWord(v)}</p>
    ${(() => { const p = parseReview(mine?.body); return `
    <label class="lbl" for="bd">Tasting notes <span class="muted">(optional)</span></label>
    <textarea id="bd" maxlength="1600" placeholder="What did you eat, and how was it? Taste, portions, service, the room.">${esc(p.notes)}</textarea>
    <label class="lbl" for="bo">Order this <span class="muted">(the highlight)</span></label>
    <input id="bo" class="inp" type="text" maxlength="150" placeholder="The dish you'd come back for" value="${esc(p.order)}">
    <label class="lbl" for="bk">Skip this <span class="muted">(the lowlight)</span></label>
    <input id="bk" class="inp" type="text" maxlength="150" placeholder="What let you down, if anything" value="${esc(p.skip)}">
    <fieldset class="gfpick"><legend class="lbl">Good for</legend>${OCCASIONS.map(([k,l]) => `<label class="check inline"><input type="checkbox" value="${esc(l)}"${p.good.includes(l) ? " checked" : ""}> ${esc(l)}</label>`).join("")}</fieldset>`; })()}
    ${isAdmin ? `<label class="check"><input type="checkbox" id="of" ${mine?.is_official?"checked":""}> Post as the official NoshScore review</label>` : ""}
    <div class="err" id="ferr"></div>
    <p class="muted small" style="margin:8px 0 0">By posting you agree to the <a href="#/rules">review rules</a>. Your display name and review are public.</p>
    <div style="display:flex;gap:8px;margin-top:10px"><button class="btn primary" id="rvgo" style="flex:1"${v == null ? " disabled" : ""}>${v == null ? "Pick a score to post" : mine ? "Update review" : "Post review"}</button></div>
    </form>`;
  let picked = v;
  const show = n => {
    picked = n; const sl = $("#sc"), wrap = sl.parentElement;
    wrap.classList.toggle("unset", n == null);
    if(n == null){ sl.setAttribute("aria-valuetext", "No score picked yet"); $("#sw").textContent = "Slide or type a score"; $("#sw").className = "scword"; }
    else { sl.removeAttribute("aria-valuetext"); $("#sw").textContent = `${fmt(n)} · ${scoreWord(n)}`; $("#sw").className = "scword " + band(n); }
    $("#rvgo").disabled = n == null; $("#rvgo").textContent = n == null ? "Pick a score to post" : mine ? "Update review" : "Post review";
    $("#ferr").textContent = "";
  };
  $("#sc").oninput = e => { const n = Math.round(+e.target.value * 10) / 10; $("#sn").value = n; show(n); };
  $("#sn").oninput = e => {
    const t = e.target.value.trim().replace(",", ".");
    if(t === ""){ show(null); return; }
    const n = +t;
    if(!Number.isFinite(n) || n < 0 || n > 10){ show(null); $("#ferr").textContent = "Scores go from 0 to 10."; return; }
    const r1 = Math.round(n * 10) / 10; $("#sc").value = r1; show(r1);
  };
  $("#sn").onblur = e => { if(picked != null) e.target.value = picked; };
  $("#rvf").onsubmit = async e => {
    e.preventDefault();
    if(picked == null){ $("#ferr").textContent = "Pick a score first: slide the bar or type a number from 0 to 10."; $("#sn").focus(); return; }
    if(!profile) return nameDialog(() => $("#rvf").requestSubmit());
    const row = {restaurant_id: r.id, user_id: user.id, score: picked, body: buildReview({notes: $("#bd").value, order: $("#bo").value, skip: $("#bk").value, good: [...document.querySelectorAll(".gfpick input:checked")].map(x => x.value)}), is_official: isAdmin ? $("#of").checked : false};
    const {error} = await sb.from("reviews").upsert(row, {onConflict:"restaurant_id,user_id"});
    if(error){ $("#ferr").textContent = error.message; return; }
    await loadScores(); viewRestaurant(r.id);
  };
}

function featAdmin(r){
  const f = FEAT[r.id] || {}, box = $("#featadmin");
  box.innerHTML = `<h2>Featured listing</h2><p class="muted">Only you see this.${FEAT[r.id] ? " This place is featured now." : ""}</p>
    <form id="ff"><label class="lbl" for="fb">Line shown on the listing <span class="muted">(optional, 200 characters)</span></label>
    <textarea id="fb" maxlength="200" style="min-height:70px" placeholder="e.g. New lunch menu, Sun–Thu 12–3">${esc(f.blurb||"")}</textarea>
    <label class="lbl" for="fl">Button link <span class="muted">(optional, https://)</span></label><input id="fl" class="inp" type="url" value="${esc(f.link||"")}" placeholder="https://">
    <label class="lbl" for="fx">Button text</label><input id="fx" class="inp" type="text" maxlength="30" value="${esc(f.link_label||"")}" placeholder="Visit website">
    <label class="lbl" for="fe">Featured until <span class="muted">(blank = no end date)</span></label><input id="fe" class="inp" type="date" value="${esc(f.ends_on||"")}">
    <div class="err" id="fferr"></div>
    <div style="display:flex;gap:8px;margin-top:10px"><button class="btn primary" style="flex:1">${FEAT[r.id] ? "Save changes" : "Feature this place"}</button>${FEAT[r.id] ? `<button type="button" class="btn" id="funf">Stop featuring</button>` : ""}</div></form>`;
  $("#ff").onsubmit = async e => {
    e.preventDefault();
    const link = $("#fl").value.trim();
    if(link && !/^https:\/\//i.test(link)){ $("#fferr").textContent = "The link has to start with https://"; return; }
    const row = {restaurant_id: r.id, blurb: $("#fb").value.trim() || null, link: link || null, link_label: $("#fx").value.trim() || null, ends_on: $("#fe").value || null};
    const {error} = await sb.from("featured").upsert(row, {onConflict:"restaurant_id"});
    if(error){ $("#fferr").textContent = error.message; return; }
    await loadFeatured(); viewRestaurant(r.id);
  };
  if($("#funf")) $("#funf").onclick = async () => { await sb.from("featured").delete().eq("restaurant_id", r.id); await loadFeatured(); viewRestaurant(r.id); };
}

function gallery(r){
  const ps = PHOTOS[r.id] || [];
  if(ps.length < 2 && !isAdmin) return "";
  if(!ps.length) return "";
  return `<section class="gallery" aria-label="Photos of ${esc(r.n)}">${ps.map((p, i) => `<figure><a href="${esc(p.url)}" target="_blank" rel="noopener"><img src="${esc(p.url)}" alt="${esc(r.n)}" loading="lazy" decoding="async"></a>${p.credit?`<figcaption>${creditHTML(p.credit)}</figcaption>`:""}${isAdmin?`<span class="phadmin"><span class="phnum">${i+1}</span>${i?`<button class="linkbtn" data-phmove="${esc(p.id)}" data-to="0" title="Make this the main photo">Main</button><button class="linkbtn" data-phmove="${esc(p.id)}" data-to="${i-1}" aria-label="Move earlier">◀</button>`:"<span class=\"muted\">Main photo</span>"}${i<ps.length-1?`<button class="linkbtn" data-phmove="${esc(p.id)}" data-to="${i+1}" aria-label="Move later">▶</button>`:""}<button class="linkbtn" data-unphoto="${esc(p.id)}">Remove</button></span>`:""}</figure>`).join("")}</section>`;
}

// Shrink to at most 1600px and re-encode as JPEG. This also drops hidden photo data such as GPS location.
function shrink(file){
  return new Promise((ok, bad) => {
    const img = new Image(), u = URL.createObjectURL(file);
    img.onload = () => {
      const k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement("canvas");
      c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(u);
      c.toBlob(b => b ? ok(b) : bad(new Error("Couldn't read that photo")), "image/jpeg", 0.85);
    };
    img.onerror = () => { URL.revokeObjectURL(u); bad(new Error(`${file.name} isn't a photo we can read. Try a JPEG or PNG.`)); };
    img.src = u;
  });
}

function viewPhotos(id){
  setNav("");
  const r = BYID[id];
  if(!r){
    $("#main").innerHTML = `<section class="hero"><h1>Add photos</h1><p class="lede">Open the restaurant's page on NoshScore and tap <b>Add photos</b> under its details.</p><p><a class="btn primary" href="#/">Find the restaurant</a></p></section>`;
    return;
  }
  document.title = `Add photos of ${r.n} · NoshScore`;
  const have = (PHOTOS[r.id] || []).length, MAXP = isAdmin ? 20 : 5;
  $("#main").innerHTML = `<section class="hero narrow"><h1>Add photos of ${esc(r.n)}</h1>
    <p class="lede">Photos help people choose where to eat. Send up to ${MAXP}: the storefront, the inside, and your best dishes work well. ${have ? `${have} photo${have>1?"s are":" is"} already on its page.` : "It doesn't have any photos yet."}</p></section>
    <form class="panel cform" id="pf" novalidate>
      <label class="lbl" for="pfiles">Photos (up to ${MAXP})${isAdmin ? ` <span class="muted">· shown in file-name order, the first is the main photo</span>` : ""}</label>
      <input type="file" id="pfiles" accept="image/jpeg,image/png,image/webp,image/heic" multiple>
      <div class="pthumbs" id="pthumbs"></div>
      <label class="lbl" for="prole">You are</label>
      <select id="prole"><option value="owner">The owner or manager</option><option value="staff">On the staff</option><option value="customer">A customer</option></select>
      <label class="lbl" for="pname">Your name <span class="muted">(optional)</span></label>
      <input id="pname" maxlength="120" autocomplete="name">
      <label class="lbl" for="pemail">Your email <span class="muted">(optional, so we can tell you when they're up)</span></label>
      <input id="pemail" type="email" maxlength="200" autocomplete="email">
      <fieldset class="pcredit"><legend class="lbl">Credit under the photos</legend>
        <label><input type="radio" name="pc" value="place" checked> ${esc(r.n)}</label>
        <label><input type="radio" name="pc" value="name"> My name</label>
        <label><input type="radio" name="pc" value="none"> No credit</label>
        ${isAdmin ? `<label><input type="radio" name="pc" value="custom"> Custom credit</label>
        <div class="pcustom"><input id="pctext" maxlength="120" placeholder="Photos courtesy of …"><input id="pcurl" type="url" maxlength="200" placeholder="Link, e.g. https://example.com (optional)"></div>` : ""}
      </fieldset>
      <label class="consent"><input type="checkbox" id="pok"> I took these photos or have the right to share them, and I give NoshScore permission to show them on its website and in its listings. People in the photos have agreed to be shown.</label>
      <div class="err" id="perr" role="alert"></div>
      <button class="btn primary" id="pgo">Send photos</button>
      <p class="fine">We review every photo before it goes up, usually within a few days. We may crop photos or choose not to use some. Need a photo removed later? <a href="#/contact?t=listing">Tell us</a>.</p>
    </form>`;
  let files = [];
  $("#pfiles").onchange = e => {
    files = [...e.target.files].sort((a, b) => a.name.localeCompare(b.name, undefined, {numeric: true})).slice(0, MAXP);
    $("#perr").textContent = e.target.files.length > MAXP ? `Only the first ${MAXP} photos will be sent.` : "";
    $("#pthumbs").innerHTML = files.map(f => `<img src="${URL.createObjectURL(f)}" alt="">`).join("");
  };
  $("#pf").onsubmit = async e => {
    e.preventDefault();
    const err = $("#perr"), go = $("#pgo");
    if(!files.length) return err.textContent = "Choose at least one photo.";
    if(!$("#pok").checked) return err.textContent = "Please tick the box to confirm you can share these photos.";
    const name = $("#pname").value.trim(), email = $("#pemail").value.trim(), pc = $("#pf").querySelector("[name=pc]:checked").value;
    if(pc === "name" && !name) return err.textContent = "Add your name, or choose a different credit.";
    if(email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return err.textContent = "Check the email address.";
    let credit = pc === "place" ? `Photo: ${r.n}` : pc === "name" ? `Photo: ${name}` : null;
    if(pc === "custom"){
      const t = $("#pctext").value.trim(), u = $("#pcurl").value.trim();
      if(!t) return err.textContent = "Add the credit text, or choose a different credit.";
      if(u && !/^https:\/\/[^\s"<>]+$/.test(u)) return err.textContent = "The credit link should start with https://";
      credit = u ? `${t}||${u}` : t;
    }
    err.textContent = ""; go.disabled = true;
    let sent = 0;
    try {
      for(const f of files){
        go.textContent = `Sending ${sent + 1} of ${files.length}…`;
        const blob = await shrink(f);
        const path = `${r.id}/${crypto.randomUUID()}.jpg`;
        const up = await sb.storage.from("photo-uploads").upload(path, blob, {contentType: "image/jpeg"});
        if(up.error) throw up.error;
        const {error} = await sb.from("photo_submissions").insert({restaurant_id: r.id, upload_path: path, name: name || null, email: email || null, role: $("#prole").value, credit, consent: true});
        if(error) throw error;
        sent++;
      }
      $("#pf").outerHTML = `<div class="panel"><h2 style="margin-top:0">Thank you!</h2><p>We got ${sent} photo${sent>1?"s":""} of ${esc(r.n)}. We'll review ${sent>1?"them":"it"} and add ${sent>1?"them":"it"} to the page${email ? `, then email you at ${esc(email)}` : ""}.</p><p><a class="btn" href="#/r/${encodeURIComponent(r.id)}">Back to ${esc(r.n)}</a></p></div>`;
    } catch(x){
      go.disabled = false; go.textContent = "Send photos";
      err.textContent = (sent ? `${sent} photo${sent>1?"s were":" was"} sent. ` : "") + (x.message?.includes("exceeded") ? "One photo is too large." : "Something went wrong sending the photos. Try again, or email them to hello@noshscore.com.");
    }
  };
}

async function loadPhotoQueue(){
  const box = $("#pq"); if(!box) return;
  const {data, error} = await sb.from("photo_submissions").select("*").eq("status", "pending").order("created_at");
  if(error){ box.innerHTML = `<div class="empty">Couldn't load photos.</div>`; return; }
  if(!data.length){ box.innerHTML = `<div class="empty">No photos waiting.</div>`; return; }
  const {data:signed} = await sb.storage.from("photo-uploads").createSignedUrls(data.map(x => x.upload_path), 3600);
  const U = Object.fromEntries((signed||[]).map(x => [x.path, x.signedUrl]));
  const ROLE = {owner: "Owner or manager", staff: "Staff", customer: "Customer"};
  const groups = [...new Set(data.map(x => x.restaurant_id))];
  box.innerHTML = `<div class="pqbar">
      <label class="check inline"><input type="checkbox" id="pqall"> Select all (${data.length})</label>
      ${groups.length > 1 ? groups.map(g => `<button class="linkbtn" data-pqgrp="${esc(g)}">Select ${esc(BYID[g]?.n || g)} (${data.filter(x => x.restaurant_id === g).length})</button>`).join("") : ""}
      <span class="pqsel" id="pqsel"></span>
      <button class="btn small primary" id="pqok" disabled>Approve selected</button>
      <button class="linkbtn" id="pqno" disabled>Reject selected</button>
    </div>
    <div class="pqueue">${data.map(x => `<article class="pqi"><label class="pqpick"><input type="checkbox" data-pqid="${x.id}" aria-label="Select this photo"></label><a href="${esc(U[x.upload_path]||"")}" target="_blank" rel="noopener"><img src="${esc(U[x.upload_path]||"")}" alt=""></a>
    <div><b><a href="#/r/${encodeURIComponent(x.restaurant_id)}">${esc(BYID[x.restaurant_id]?.n || x.restaurant_id)}</a></b>
    <p class="small">${esc(ROLE[x.role] || x.role || "")}${x.name ? ` · ${esc(x.name)}` : ""}${x.email ? ` · <a href="mailto:${esc(x.email)}">${esc(x.email)}</a>` : ""}<br>${x.credit ? creditHTML(x.credit) : "No credit"} · ${when(x.created_at)}</p>
    <div class="acts"><button class="btn small primary" data-pok="${x.id}">Approve</button><button class="linkbtn" data-pno="${x.id}">Reject</button></div></div></article>`).join("")}</div>`;
  const row = id => data.find(x => x.id === id);
  const approve = async x => {
    const dl = await sb.storage.from("photo-uploads").download(x.upload_path);
    if(dl.error) throw dl.error;
    const up = await sb.storage.from("photos").upload(x.upload_path, dl.data, {contentType: "image/jpeg"});
    if(up.error && !/exists|duplicate/i.test(up.error.message)) throw up.error;
    const {error} = await sb.from("photo_submissions").update({status: "approved", public_path: x.upload_path, reviewed_at: new Date().toISOString()}).eq("id", x.id);
    if(error) throw error;
    await sb.storage.from("photo-uploads").remove([x.upload_path]);
  };
  const reject = async x => {
    await sb.storage.from("photo-uploads").remove([x.upload_path]);
    await sb.from("photo_submissions").update({status: "rejected", reviewed_at: new Date().toISOString()}).eq("id", x.id);
  };
  box.querySelectorAll("[data-pok]").forEach(b => b.onclick = async () => {
    b.disabled = true; b.textContent = "Approving…";
    try { await approve(row(b.dataset.pok)); } catch(e){ b.disabled = false; b.textContent = "Approve"; return alertBox(e.message); }
    await loadPhotos(); loadPhotoQueue();
  });
  box.querySelectorAll("[data-pno]").forEach(b => b.onclick = async () => { await reject(row(b.dataset.pno)); loadPhotoQueue(); });
  // Several at once: tick photos (or a whole restaurant) and approve or reject them together, oldest first so their order holds.
  const boxes = () => [...box.querySelectorAll("[data-pqid]")];
  const picked = () => data.filter(x => boxes().find(c => c.dataset.pqid === x.id)?.checked);
  const sync = () => {
    const n = picked().length;
    $("#pqsel").textContent = n ? `${n} selected` : "";
    $("#pqok").disabled = $("#pqno").disabled = !n;
    $("#pqok").textContent = n ? `Approve ${n}` : "Approve selected";
    $("#pqall").checked = n === data.length;
  };
  box.addEventListener("change", e => { if(e.target.matches("[data-pqid]")) sync(); });
  $("#pqall").onchange = e => { boxes().forEach(c => c.checked = e.target.checked); sync(); };
  box.querySelectorAll("[data-pqgrp]").forEach(b => b.onclick = () => {
    const ids = new Set(data.filter(x => x.restaurant_id === b.dataset.pqgrp).map(x => x.id));
    boxes().forEach(c => c.checked = ids.has(c.dataset.pqid)); sync();
  });
  const runAll = async (fn, verb) => {
    const list = picked(); let done = 0;
    $("#pqok").disabled = $("#pqno").disabled = true;
    try {
      for(const x of list){ $("#pqsel").textContent = `${verb} ${done + 1} of ${list.length}…`; await fn(x); done++; }
    } catch(e){ alertBox(`${done} of ${list.length} done. ${e.message}`); }
    await loadPhotos(); loadPhotoQueue();
  };
  $("#pqok").onclick = () => runAll(approve, "Approving");
  $("#pqno").onclick = () => { if(confirm(`Reject ${picked().length} photo${picked().length>1?"s":""}?`)) runAll(reject, "Rejecting"); };
}

function viewBusiness(pre){
  setNav("biz");
  document.title = "For restaurant owners · NoshScore";
  const r0 = pre ? BYID[pre] : null;
  $("#main").innerHTML = `<article class="prose biz">
  <h1>For restaurant owners</h1>
  <p>Kosher diners use NoshScore to decide where to eat tonight. Here's how to make sure they find you.</p>
  <div class="bizgrid">
    <section><h2>Fix your listing</h2><p>Free. Send us your current hours, address, hechsher, menu link or photos and we'll update the page.</p></section>
    <section><h2>Get featured</h2><p>Your restaurant shows first in your area, marked Featured, with a short line about you and a button to your menu, ordering or reservations.</p></section>
    <section><h2>In the weekly email</h2><p>A clearly marked spot in the email that goes out with our new scores.</p></section>
  </div>
  <p class="rule"><b>Scores are never for sale.</b> Paying for a featured spot never changes a score, and featured places are always labeled. That's why diners trust the scores, and why being here is worth something.</p>
  <h2 id="ft">Tell us what you need</h2>
  <form id="bf" class="bizform" novalidate>
    <label class="lbl" for="bfr">Restaurant</label>
    <input id="bfr" class="inp" list="bfl" required maxlength="120" value="${esc(r0 ? r0.n : "")}" placeholder="Start typing the name">
    <datalist id="bfl">${DATA.map(r => `<option value="${esc(r.n)}">${esc([r.hood, r.area].filter(Boolean).join(", "))}</option>`).join("")}</datalist>
    <div class="two"><div><label class="lbl" for="bfn">Your name</label><input id="bfn" class="inp" required maxlength="80" autocomplete="name"></div>
    <div><label class="lbl" for="bfo">Your role <span class="muted">(optional)</span></label><input id="bfo" class="inp" maxlength="60" placeholder="Owner, manager…"></div></div>
    <div class="two"><div><label class="lbl" for="bfe">Email</label><input id="bfe" class="inp" type="email" required maxlength="200" autocomplete="email"></div>
    <div><label class="lbl" for="bfp">Phone <span class="muted">(optional)</span></label><input id="bfp" class="inp" type="tel" maxlength="40" autocomplete="tel"></div></div>
    <label class="lbl" for="bfi">What can we help with?</label>
    <select id="bfi" class="inp"><option>Update my listing</option><option>Get featured</option><option>The weekly email</option><option>Something else</option></select>
    <label class="lbl" for="bfm">Message <span class="muted">(optional)</span></label>
    <textarea id="bfm" maxlength="1000" placeholder="New hours, a new hechsher, what you'd like to promote…"></textarea>
    <input type="text" name="website" id="bfw" tabindex="-1" autocomplete="off" class="hp" aria-hidden="true">
    <div class="err" id="bferr" role="alert"></div>
    <button class="btn primary" id="bfs">Send</button>
  </form></article>`;
  $("#bf").onsubmit = async e => {
    e.preventDefault();
    const err = t => { $("#bferr").textContent = t; };
    if($("#bfw").value) return;
    const name = $("#bfr").value.trim(), contact = $("#bfn").value.trim(), email = $("#bfe").value.trim().toLowerCase();
    if(!name) return err("Tell us which restaurant."), $("#bfr").focus();
    if(contact.length < 2) return err("Add your name."), $("#bfn").focus();
    if(!EMAIL_RE.test(email)) return err("That email doesn't look right."), $("#bfe").focus();
    if(!LIVE) return err("The form opens soon. Please try again later.");
    const match = DATA.find(r => r.n.toLowerCase() === name.toLowerCase());
    $("#bfs").disabled = true; $("#bfs").textContent = "Sending…";
    const {error} = await sb.from("business_inquiries").insert({restaurant_id: (r0 && r0.n === name ? r0.id : match?.id) || null, restaurant_name: name, contact_name: contact,
      role: $("#bfo").value.trim() || null, email, phone: $("#bfp").value.trim() || null, interest: $("#bfi").value, message: $("#bfm").value.trim() || null});
    if(error){ $("#bfs").disabled = false; $("#bfs").textContent = "Send"; return err("Couldn't send just now. Check your connection and try again in a minute."); }
    $("#bf").outerHTML = `<div class="sent" role="status"><h3>Thanks, ${esc(contact.split(" ")[0])}.</h3><p>We got your message about ${esc(name)} and will reply to ${esc(email)} within two business days.</p></div>`;
  };
}

async function viewMe(){
  setNav("");
  if(!LIVE || !user){ location.hash = "#/"; return; }
  $("#main").innerHTML = `<section class="hero"><h1>${esc(profile?.display_name || "Your reviews")}</h1>
    <p>${esc(user.email)} · <button class="linkbtn" id="ren">Change display name</button> · <button class="linkbtn" id="out">Sign out</button>${isAdmin ? ` · <a href="#/admin">Admin</a>` : ""}</p></section><div id="mine" style="padding:18px 0 40px"><p class="muted">Loading…</p></div>`;
  $("#out").onclick = async () => { await sb.auth.signOut(); user = profile = null; isAdmin = false; renderAuth(); location.hash = "#/"; };
  $("#ren").onclick = () => nameDialog(() => viewMe());
  $("#main").insertAdjacentHTML("beforeend", `<section class="danger"><h2>Delete my account</h2><p class="muted">This deletes your account, display name, reviews, scores, saved lists and reports right away. It can't be undone.</p><button class="btn" id="delacc">Delete my account</button></section>`);
  $("#delacc").onclick = () => {
    dialog(`<h2>Delete your account?</h2><p>Your account (${esc(user.email)}), display name, reviews, scores, saved lists and reports will be deleted for good. This can't be undone.</p>
      <label class="lbl" for="dconf">Type <b>DELETE</b> to confirm</label><input id="dconf" class="inp" type="text" autocomplete="off" autocapitalize="characters" autocorrect="off" spellcheck="false">
      <div class="err" id="derr"></div>
      <div class="dlgacts"><button class="btn" id="dno">Keep my account</button><button class="btn primary" id="dyes" disabled>Delete my account</button></div>`);
    $("#dconf").oninput = e => { $("#dyes").disabled = e.target.value.trim().toUpperCase() !== "DELETE"; };
    $("#dno").onclick = closeDialog;
    $("#dyes").onclick = async () => {
      $("#dyes").disabled = true; $("#dyes").textContent = "Deleting…";
      const {error} = await sb.rpc("delete_my_account");
      if(error){ $("#derr").textContent = "That didn't work. Try again, or contact us and we'll delete it for you."; $("#dyes").disabled = false; $("#dyes").textContent = "Delete my account"; return; }
      try{ await sb.auth.signOut({scope: "local"}); }catch(e){}
      user = profile = null; isAdmin = false; LISTS = []; writeLocal(); renderAuth();
      dialog(`<h2>Your account is deleted</h2><p>Your reviews, scores and lists are gone. Thanks for being part of NoshScore.</p><div class="dlgacts"><button class="btn primary" id="dok">OK</button></div>`);
      $("#dok").onclick = () => { closeDialog(); location.hash = "#/"; };
    };
  };
  const {data} = await sb.from("reviews").select("*").eq("user_id", user.id).order("updated_at", {ascending:false});
  $("#mine").innerHTML = data?.length ? data.map(rv => { const r = BYID[rv.restaurant_id]; return `<a class="review" style="text-decoration:none" href="#/r/${encodeURIComponent(rv.restaurant_id)}">${badge(+rv.score)}<div><div class="who">${esc(r?.n || rv.restaurant_id)}${rv.is_official?` <span class="tag">Official</span>`:""}<span class="when">${when(rv.updated_at)}</span></div>${rv.body?`<p>${esc(rv.body)}</p>`:""}</div></a>`; }).join("")
    : `<div class="empty">You haven't reviewed anything yet. <a href="#/">Find a place</a></div>`;
}

async function viewAdmin(){
  setNav("");
  if(!isAdmin){ location.hash = "#/"; return; }
  $("#main").innerHTML = `<section class="hero"><h1>Admin</h1></section>
    <div class="adminsum" id="asum"><p class="muted">Loading…</p></div>
    <h2>Where visitors come from</h2><div id="traffic"><p class="muted">Loading…</p></div>
    <h2 style="margin-top:28px">Photos waiting for approval</h2><div id="pq"><p class="muted">Loading…</p></div>
    <h2 style="margin-top:28px">New community reviews</h2><div id="newrevs"><p class="muted">Loading…</p></div>
    <h2 style="margin-top:28px">Messages</h2><div id="msgs"></div>
    <h2 style="margin-top:28px">Restaurant owners</h2><div id="inq"></div>
    <h2 style="margin-top:28px">Reports</h2><div id="reps" style="padding:4px 0 40px"><p class="muted">Loading…</p></div>`;
  const [{data:subs}, {data:inq}, {data:fts}] = await Promise.all([
    sb.from("subscribers").select("email,source,created_at").order("created_at", {ascending:false}),
    sb.from("business_inquiries").select("*").order("created_at", {ascending:false}),
    sb.from("featured").select("*")]);
  loadNewReviews(0); loadPhotoQueue(); loadTraffic(7);
  const {data:msgs} = await sb.from("contact_messages").select("*").order("created_at", {ascending:false});
  const TL = Object.fromEntries(TOPICS);
  $("#msgs").innerHTML = msgs?.length ? msgs.map(x => `<article class="review"><div style="flex:1;min-width:0"><div class="who">${esc(TL[x.topic] || x.topic)}<span class="when">${when(x.created_at)}</span></div>
    <p><b>${esc(x.name || "No name")}</b> · <a href="mailto:${esc(x.email)}?subject=${encodeURIComponent("Re: your message to NoshScore")}">${esc(x.email)}</a>${x.user_id ? ` · <span class="muted small">signed-in user</span>` : ""}</p>
    <p style="white-space:pre-wrap">${esc(x.message)}</p><div class="acts"><button class="linkbtn" data-msg="${x.id}">Done, delete</button></div></div></article>`).join("") : `<div class="empty">No messages.</div>`;
  document.querySelectorAll("[data-msg]").forEach(b => b.onclick = async () => { await sb.from("contact_messages").delete().eq("id", b.dataset.msg); viewAdmin(); });
  const today = new Date().toISOString().slice(0,10);
  const live = (fts||[]).filter(f => !f.ends_on || f.ends_on >= today);
  $("#asum").innerHTML = `<div class="stat"><b>${subs?.length || 0}</b><span>on the email list</span>${subs?.length ? `<button class="linkbtn" id="csv">Download as CSV</button>` : ""}</div>
    <div class="stat"><b>${inq?.length || 0}</b><span>owner messages</span></div>
    <div class="stat"><b>${live.length}</b><span>featured now</span>${live.length ? `<span class="muted small">${live.map(f => `<a href="#/r/${encodeURIComponent(f.restaurant_id)}">${esc(BYID[f.restaurant_id]?.n || f.restaurant_id)}</a>${f.ends_on?` until ${when(f.ends_on+"T12:00")}`:""}`).join(", ")}</span>` : `<span class="muted small">Feature a place from its page.</span>`}</div>`;
  if($("#csv")) $("#csv").onclick = () => {
    const q = v => /[",\n]/.test(v) ? '"'+String(v).replace(/"/g,'""')+'"' : v;
    const csv = "email,signed_up,where\n" + subs.map(x => [x.email, x.created_at.slice(0,10), x.source||""].map(q).join(",")).join("\n");
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([csv], {type:"text/csv"})); a.download = "noshscore-email-list.csv"; a.click();
  };
  $("#inq").innerHTML = inq?.length ? inq.map(x => `<article class="review"><div style="flex:1;min-width:0"><div class="who">${x.restaurant_id ? `<a href="#/r/${encodeURIComponent(x.restaurant_id)}">${esc(x.restaurant_name)}</a>` : esc(x.restaurant_name)}<span class="tag">${esc(x.interest||"")}</span><span class="when">${when(x.created_at)}</span></div>
    <p><b>${esc(x.contact_name)}</b>${x.role?`, ${esc(x.role)}`:""} · <a href="mailto:${esc(x.email)}">${esc(x.email)}</a>${x.phone?` · <a href="tel:${esc(x.phone)}">${esc(x.phone)}</a>`:""}</p>
    ${x.message?`<p>${esc(x.message)}</p>`:""}<div class="acts"><button class="linkbtn" data-inq="${x.id}">Done, remove</button></div></div></article>`).join("") : `<div class="empty">No messages from restaurants yet.</div>`;
  document.querySelectorAll("[data-inq]").forEach(b => b.onclick = async () => { if(!confirm("Remove this message?")) return; await sb.from("business_inquiries").delete().eq("id", b.dataset.inq); viewAdmin(); });
  const {data:reps} = await sb.from("reports").select("*").order("created_at", {ascending:false});
  if(!reps?.length){ $("#reps").innerHTML = `<div class="empty">No reports. All quiet.</div>`; return; }
  const lst = reps.filter(x => x.restaurant_id);
  const listHtml = lst.length ? `<h2>Listing reports</h2>` + lst.map(rp => `<article class="review"><div style="flex:1"><div class="who"><a href="#/r/${encodeURIComponent(rp.restaurant_id)}">${esc(BYID[rp.restaurant_id]?.n || rp.restaurant_id)}</a><span class="when">${when(rp.created_at)}</span></div><p><b>${esc(rp.kind||"")}</b> ${esc(rp.reason||"")}</p><div class="acts"><button class="linkbtn" data-keep="${rp.id}">Done, remove</button></div></div></article>`).join("") + `<h2 style="margin-top:24px">Reported reviews</h2>` : "";
  const ids = [...new Set(reps.filter(x => x.review_id).map(x => x.review_id))];
  const {data:revs} = await sb.from("review_feed").select("*").in("id", ids);
  const R = Object.fromEntries((revs||[]).map(x => [x.id, x]));
  $("#reps").innerHTML = listHtml + reps.filter(x => x.review_id).map(rp => { const rv = R[rp.review_id]; if(!rv) return ""; const r = BYID[rv.restaurant_id];
    return `<article class="review">${badge(+rv.score)}<div style="flex:1;min-width:0"><div class="who">${esc(rv.display_name)} on <a href="#/r/${encodeURIComponent(rv.restaurant_id)}">${esc(r?.n||rv.restaurant_id)}</a></div>
      ${rv.body?`<p>${esc(rv.body)}</p>`:""}<p class="muted">Reported: ${esc(rp.reason||"no reason given")}</p>
      <div class="acts"><button class="linkbtn" data-kill="${rv.id}">Delete review</button><button class="linkbtn" data-keep="${rp.id}">Keep it, dismiss report</button></div></div></article>`; }).join("");
  document.querySelectorAll("[data-kill]").forEach(b => b.onclick = async () => { if(!confirm("Delete this review?")) return; await sb.from("reviews").delete().eq("id", b.dataset.kill); await loadScores(); viewAdmin(); });
  document.querySelectorAll("[data-keep]").forEach(b => b.onclick = async () => { await sb.from("reports").delete().eq("id", b.dataset.keep); viewAdmin(); });
}

// Admin: visits by source and clicks on directions, website and menu links (see track.js)
const COUNT_NAMES = {directions:"Google Maps", waze:"Waze", address:"Address link", website:"Website", menu:"Menu"};
const SOURCE_NAMES = {fbgroup:"Facebook group", fbpage:"Our Facebook Page", facebook:"Facebook, untagged", instagram:"Instagram", whatsapp:"WhatsApp", email:"Email", partner:"Partner site", google:"Google", bing:"Bing", duckduckgo:"DuckDuckGo", homescreen:"Home screen icon", direct:"Direct or unknown app", unknown:"Unknown"};
async function loadTraffic(days){
  const box = $("#traffic"); if(!box) return;
  const {data, error} = await sb.rpc("site_stats", {p_days:days});
  if(error){ box.innerHTML = `<div class="empty">Counts couldn't load. ${esc(error.message)}</div>`; return; }
  const table = (head, rows) => rows.length ? `<table class="ctable"><thead><tr>${head.map(h => `<th>${h}</th>`).join("")}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table>` : `<p class="muted">Nothing counted yet.</p>`;
  const name = x => esc(SOURCE_NAMES[x.source] || x.source) + (x.campaign ? `: ${esc(x.campaign)}` : "");
  box.innerHTML = `<p>${[7, 28, 90].map(d => d === days ? `<b>Last ${d} days</b>` : `<button class="linkbtn" data-days="${d}">Last ${d} days</button>`).join(" · ")}</p>
    <p class="muted small">Came back: the same browser was here on an earlier day. Counted since December 26, 2026, and on the low side, because some phones clear this.</p>
    <div class="cgrid"><div><h3>Sources</h3>${table(["Came from", "Visits", "Came back", "Clicks"], data.sources.map(x => [name(x), x.visits, x.returns ?? 0, x.clicks]))}</div>
    <div><h3>Buttons</h3>${table(["Button", "Clicks"], data.buttons.map(x => [esc(COUNT_NAMES[x.event] || x.event), x.clicks]))}</div>
    ${data.app ? `<div><h3>Add to home screen</h3>${table(["Step", "Count"], [["Saw the card", data.app.shown], ["Tapped the button", data.app.taps], ["Phones that added it", data.app.added], ["Visits from the icon", data.app.opens]])}</div>` : ""}
    <div><h3>Most clicked places</h3>${table(["Place", "Clicks"], data.places.map(x => [`<a href="#/r/${encodeURIComponent(x.restaurant_id)}">${esc(BYID[x.restaurant_id]?.n || x.restaurant_id)}</a>`, x.clicks]))}</div>
    <div><h3>First page they saw</h3>${table(["Page", "Visits"], data.pages.map(x => [esc(x.page), x.visits]))}</div></div>`;
  box.querySelectorAll("[data-days]").forEach(b => b.onclick = () => loadTraffic(+b.dataset.days));
}

// Admin: newest community reviews first. "New" marks ones posted since the admin last looked.
async function loadNewReviews(from){
  const box = $("#newrevs"); if(!box) return;
  const PAGE = 25;
  let seen = ""; try { seen = localStorage.getItem("ns-admin-seen") || ""; } catch(e){}
  const {data, error} = await sb.from("review_feed").select("*").eq("is_official", false).order("created_at", {ascending:false}).range(from, from + PAGE - 1);
  if(error){ box.innerHTML = `<div class="empty">Couldn't load reviews. Try again in a moment.</div>`; return; }
  if(!from && !data.length){ box.innerHTML = `<div class="empty">No community reviews yet.</div>`; return; }
  const html = data.map(rv => { const r = BYID[rv.restaurant_id], fresh = seen && rv.created_at > seen;
    return `<article class="review">${badge(+rv.score)}<div style="flex:1;min-width:0"><div class="who">${esc(rv.display_name)} on <a href="#/r/${encodeURIComponent(rv.restaurant_id)}">${esc(r?.n || rv.restaurant_id)}</a>${fresh ? `<span class="tag">New</span>` : ""}<span class="when">${when(rv.created_at)}</span></div>
      ${rv.body ? `<p>${esc(rv.body)}</p>` : `<p class="muted small">Score only, no text.</p>`}
      <div class="acts"><button class="linkbtn" data-killrev="${rv.id}">Delete review</button></div></div></article>`; }).join("");
  const more = data.length === PAGE ? `<p><button class="btn small" id="morerevs">Show older reviews</button></p>` : "";
  if(!from) box.innerHTML = html + more; else { $("#morerevs")?.parentElement.remove(); box.insertAdjacentHTML("beforeend", html + more); }
  if(!from && data[0]) try { localStorage.setItem("ns-admin-seen", data[0].created_at); } catch(e){}
  if($("#morerevs")) $("#morerevs").onclick = () => loadNewReviews(from + PAGE);
  box.querySelectorAll("[data-killrev]").forEach(b => b.onclick = async () => {
    if(!confirm("Delete this review? This can't be undone.")) return;
    const {error} = await sb.from("reviews").delete().eq("id", b.dataset.killrev);
    if(error) return alertBox(error.message);
    await loadScores(); b.closest("article").remove();
  });
}

function viewAbout(){
  setNav("about");
  $("#main").innerHTML = `<article class="prose"><h1>About NoshScore</h1>
  <p>NoshScore is a directory of kosher restaurants in NYC, Bergen County, Passaic, Monsey, Lakewood, Long Island, Westchester, Highland Park, West Orange and the Jersey Shore, with honest scores from 0 to 10.</p>
  <p><b>Never for sale.</b> No restaurant can pay for a higher score, a better review or to have a bad review removed. Every score is the reviewer's own opinion, and it stays that way.</p>
  <p><b>Official score.</b> One reviewer eats, scores and writes up each place. That's the big number on every restaurant.</p>
  <p><b>Community score.</b> Anyone can sign in with an email and add a score and a review. The community score is the average of those.</p>
  <p><b>Kashrus.</b> The hechsher shown for each place comes from public listings and may be out of date. "Self-certified" means the restaurant says it's kosher, but we haven't confirmed a kashrus agency or rabbi behind it. Places marked "not confirmed" need checking. Always look at the certificate in the restaurant before you eat.</p>
  <p><b>Fair reviews.</b> Review what you ate and how it was. Reviews that are abusive, fake or about something else get removed. Use "Report" on any review that crosses the line.</p>
  <p><b>Featured places.</b> Restaurants can pay to be listed first in their area. They're always marked Featured, and it never changes a score. <a href="#/business">For restaurant owners</a></p>
  <h2>Who runs NoshScore</h2>
  <p>NoshScore is an independent site run from New Jersey. It isn't owned by or connected to any restaurant, kashrus agency or delivery app. Its only income is Featured listings, which are always labeled and never change a score or a review.</p>
  <p>Questions, a problem with your account, or a review you think breaks the rules? <a href="#/contact">Contact us</a>. Read how we handle your information in the <a href="#/privacy">privacy policy</a>, and what's allowed in reviews in the <a href="#/rules">review rules</a>.</p>
  ${subscribeHtml("about")}</article>`;
}

/* ---------- contact, privacy, review rules ---------- */
const TOPICS = [["general","A question or suggestion"],["account","My account or deleting it"],["privacy","My personal information"],["review","A review on the site"],["listing","Wrong details on a listing"],["press","Press or partnerships"],["other","Something else"]];
function viewContact(pre){
  setNav("");
  const mail = window.NOSH_CONFIG?.contactEmail;
  $("#main").innerHTML = `<article class="prose"><h1>Contact us</h1>
  <p>Send us a message and we'll reply by email, usually within a few days.${mail ? ` You can also email <a href="mailto:${esc(mail)}">${esc(mail)}</a>.` : ""}</p>
  <ul class="tips">
    <li><b>Own a restaurant?</b> To update your listing or get Featured, use the <a href="#/business">restaurant owners form</a>.</li>
    <li><b>Want to delete your account?</b> Sign in, tap your name at the top of the page, then <b>Delete my account</b> at the bottom. It's instant. If you can't sign in, pick "My account or deleting it" below.</li>
    <li><b>A review breaks the rules?</b> If you're signed in, tap <b>Report</b> under it. Or tell us here.</li>
  </ul>
  <form id="cf" class="cform" novalidate>
    <label class="lbl" for="ct">What's it about?</label>
    <select id="ct" class="inp">${TOPICS.map(([k,l]) => `<option value="${k}"${k === pre ? " selected" : ""}>${l}</option>`).join("")}</select>
    <label class="lbl" for="cn">Your name <span class="muted">(optional)</span></label>
    <input id="cn" class="inp" type="text" maxlength="80" autocomplete="name">
    <label class="lbl" for="ce">Your email</label>
    <input id="ce" class="inp" type="email" required maxlength="200" autocomplete="email" value="${esc(user?.email || "")}" placeholder="you@example.com">
    <label class="lbl" for="cm">Message</label>
    <textarea id="cm" required maxlength="4000" placeholder="How can we help?"></textarea>
    <div class="hp" aria-hidden="true"><label>Leave this empty <input id="cw" type="text" tabindex="-1" autocomplete="off"></label></div>
    <div class="err" id="cerr"></div>
    <button class="btn primary" id="cgo">Send message</button>
  </form>
  <p class="muted small">We use what you send only to answer you. See the <a href="#/privacy">privacy policy</a>.</p></article>`;
  $("#cf").onsubmit = async e => {
    e.preventDefault(); const err = $("#cerr"); err.textContent = "";
    if($("#cw").value) return;                                     // bots fill hidden fields
    const email = $("#ce").value.trim(), message = $("#cm").value.trim();
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){ err.textContent = "Enter an email address so we can reply."; $("#ce").focus(); return; }
    if(message.length < 5){ err.textContent = "Write a short message first."; $("#cm").focus(); return; }
    if(!LIVE){ err.textContent = "Messages aren't open yet. Please try again soon."; return; }
    $("#cgo").disabled = true; $("#cgo").textContent = "Sending…";
    const {error} = await sb.from("contact_messages").insert({topic: $("#ct").value, name: $("#cn").value.trim() || null, email, message});
    if(error){ $("#cgo").disabled = false; $("#cgo").textContent = "Send message"; err.textContent = "That didn't send. Check your connection and try again."; return; }
    $("#cf").outerHTML = `<div class="sent"><h2>Message sent</h2><p>Thanks. We'll reply to ${esc(email)}.</p></div>`;
  };
}
function viewPrivacy(){
  setNav("");
  $("#main").innerHTML = `<article class="prose legal"><h1>Privacy policy</h1>
  <p class="muted">Last updated December 26, 2026</p>
  <p>NoshScore (noshscore.com) is an independent kosher restaurant guide run from New Jersey. This page explains what we collect, why, who helps us run the site, and how to delete your information. Questions: <a href="#/contact?t=privacy">contact us</a> or email <a href="mailto:hello@noshscore.com">hello@noshscore.com</a>.</p>
  <h2>What we collect</h2>
  <ul>
    <li><b>If you sign in:</b> your email address (to send sign-in links), the display name you choose, your scores and reviews, the places you save to lists, and any reviews or listings you report.</li>
    <li><b>If you join the email list:</b> your email address and the page you signed up from.</li>
    <li><b>If you write to us:</b> through the contact form or the restaurant owners form, what you send: your name, email, phone if you give it, and your message.</li>
    <li><b>We don't collect:</b> passwords (there are none), payment details, or your location (see below). We don't use advertising trackers.</li>
    <li><b>Visit counts:</b> we use Cloudflare Web Analytics to count visits: which pages are viewed, which site you came from, your country, and your type of device and browser. It sets no cookies, doesn't follow you to other sites, and doesn't tell us who you are.</li>
    <li><b>Links and buttons:</b> we keep daily totals of where visits come from (for example, a link we posted in a Facebook group) of visits from browsers that were here on an earlier day, of clicks on directions, website and menu links, and of how many phones were offered, and added, the home screen icon. These are totals only: we don't store who clicked, an IP address or an exact time.</li>
  </ul>
  <h2>What's public</h2>
  <p>Your display name, your scores and reviews, and their dates are shown on the site to everyone. Your email address is never shown. Pick a display name you're comfortable sharing.</p>
  <h2>Your location</h2>
  <p>When you tap <b>Near me</b>, your browser asks whether to share your location. If you allow it, your location is used only inside your browser to sort places by distance. It is never sent to NoshScore or saved. When you search an address on the map, the text you type is sent to OpenStreetMap's address search to find it.</p>
  <h2>Saved on your device</h2>
  <p>Your browser keeps your sign-in session, your saved lists (when you're not signed in), a note that you allowed location, whether you closed or used the home screen offer, the date of your last visit (it stays on your device and is never sent to us), and, until you close the tab, which link brought you here, so the site works the next time you visit. Clearing your browser's site data removes them. We don't use cookies for tracking.</p>
  <h2>Who helps us run the site</h2>
  <p>We don't sell or rent your information, and we don't share it with advertisers. These services handle data on our behalf so the site can work:</p>
  <ul>
    <li><b>Supabase:</b> stores accounts, reviews, lists, messages and the daily totals above, and handles sign-in.</li>
    <li><b>Resend:</b> sends sign-in emails, and sends us a copy of each contact-form message.</li>
    <li><b>ImprovMX:</b> forwards email sent to our noshscore.com addresses to our inbox.</li>
    <li><b>GitHub Pages:</b> hosts the website.</li>
    <li><b>Cloudflare Web Analytics:</b> counts visits (see above).</li>
    <li><b>OpenStreetMap:</b> map images, address search and opening hours.</li>
    <li><b>Google Fonts, jsDelivr and cdnjs:</b> deliver the site's fonts and code libraries.</li>
  </ul>
  <p>Like any website, these services receive your IP address and browser details when your browser connects to them.</p>
  <h2>How long we keep it</h2>
  <p>Account information, reviews and lists stay until you delete them or your account. Messages are deleted after we've handled them. You stay on the email list until you ask to be removed.</p>
  <h2>Your choices</h2>
  <ul>
    <li><b>Delete your account:</b> sign in, tap your name at the top of the page, then <b>Delete my account</b>. Your account, display name, reviews, scores, saved lists and reports are deleted right away and can't be recovered.</li>
    <li><b>Change things:</b> edit or delete any of your reviews on the restaurant's page, or change your display name from the page with your name.</li>
    <li><b>Anything else:</b> to get a copy of your information, leave the email list, or delete a message you sent, <a href="#/contact?t=privacy">contact us</a>. We'll reply within 30 days.</li>
  </ul>
  <h2>Children</h2>
  <p>NoshScore isn't meant for children under 13, and we don't knowingly collect their information. If you think a child has signed up, <a href="#/contact?t=account">tell us</a> and we'll delete the account.</p>
  <h2>Changes</h2>
  <p>If we change this policy, we'll update this page and the date at the top. Big changes will also be announced on the site.</p></article>`;
}
function viewRules(){
  setNav("");
  $("#main").innerHTML = `<article class="prose legal"><h1>Review rules</h1>
  <p>NoshScore works when scores are honest. By posting a score or review you agree to these rules.</p>
  <h2>What a review should be</h2>
  <ul>
    <li><b>Your own visit.</b> Review places you actually ate at or ordered from, based on your own experience.</li>
    <li><b>One per place.</b> You get one score and review per place. If things change, edit it.</li>
    <li><b>About the experience.</b> Food, service, value, cleanliness, atmosphere, waiting times. Tell people what you ordered.</li>
  </ul>
  <h2>What's not allowed</h2>
  <ul>
    <li><b>Conflicts of interest.</b> Don't review a place you own, work at or have a stake in, its competitors, or a place owned by family or close friends.</li>
    <li><b>Paid or traded reviews.</b> No reviews in exchange for money, free food, discounts or other favors, and no asking others to post them.</li>
    <li><b>Attacks on people.</b> No hate, threats, harassment or insults, and no naming or describing staff members in a hurtful way.</li>
    <li><b>Private information.</b> No phone numbers, addresses or other personal details about anyone.</li>
    <li><b>Kashrus accusations.</b> We don't rule on kashrus. If you have a kashrus concern, take it to the certifying agency. To tell us a listing's hechsher is out of date, use <b>Closed, moved or wrong info?</b> on the listing.</li>
    <li><b>Spam.</b> No ads, links, copied text or reviews that aren't about the place.</li>
  </ul>
  <h2>How we moderate</h2>
  <ul>
    <li>Signed-in users can tap <b>Report</b> under a review, and anyone can <a href="#/contact?t=review">tell us</a> about one. We check reports every week.</li>
    <li>We remove reviews that break these rules, and may remove accounts that keep breaking them.</li>
    <li>We don't remove reviews because they're negative, or because a restaurant asks us to.</li>
    <li>No one can pay to post, change, hide or remove a review or a score. Featured listings are always labeled and never change scores.</li>
  </ul>
  <h2>Official scores</h2>
  <p>The big score on each listing comes from NoshScore's own reviewer, who follows the same rules. The community score is the average of everyone else's scores.</p>
  <p>Questions about a review? <a href="#/contact?t=review">Contact us</a>.</p></article>`;
}

function alertBox(msg){ dialog(`<p>${esc(msg)}</p><div style="text-align:right"><button class="btn" id="ax">OK</button></div>`); $("#ax").onclick = closeDialog; }

/* ---------- router ---------- */
let BASE = null;   // the page under the drawer
function closeDrawer(){
  const D = $("#drawer"); if(D.open) D.close();
  document.body.classList.remove("locked");
}
async function route(){
  const h = location.hash.replace(/^#/, "") || "/";
  const m = h.match(/^\/r\/(.+)$/);
  if(m){
    if(BASE === null){ BASE = "/"; viewHome(); }
    await viewRestaurant(decodeURIComponent(m[1]));
    return;
  }
  const wasOpen = $("#drawer").open;
  closeDrawer();
  document.title = "NoshScore: Kosher restaurant reviews in NY & NJ, scored out of 10";
  if(wasOpen && h === BASE){ await loadScores(); if(h === "/" && window.__drawHome) window.__drawHome(); return; }
  BASE = h;
  window.scrollTo(0, 0);
  const T = t => { document.title = t + " · NoshScore"; };
  if(h === "/top"){ viewTop(); T("Top rated kosher restaurants"); }
  else if(h === "/me") await viewMe();
  else if(h === "/admin") await viewAdmin();
  else if(h === "/about"){ viewAbout(); T("About"); }
  else if(h.startsWith("/contact") && (T("Contact us"), true)) viewContact(new URLSearchParams(h.split("?")[1]||"").get("t") || "general");
  else if(h === "/privacy"){ viewPrivacy(); T("Privacy policy"); }
  else if(h === "/rules"){ viewRules(); T("Review rules"); }
  else if(h.startsWith("/list")) viewShared(new URLSearchParams(h.split("?")[1]||""));
  else if(h.startsWith("/photos")){ viewPhotos(decodeURIComponent(h.split("/")[2] || "")); }
  else if(h.startsWith("/business")) viewBusiness(new URLSearchParams(h.split("?")[1]||"").get("r"));
  else viewHome();
}

/* Scores, Featured and photos from the last visit, so a returning visitor sees them at once. */
const CACHE_KEY = "ns-cache-v1";
function readCache(){
  try{
    const c = JSON.parse(localStorage.getItem(CACHE_KEY) || "null"); if(!c) return false;
    const today = new Date().toISOString().slice(0,10);
    SCORES = c.s || {}; PHOTOS = c.p || {};
    FEAT = Object.fromEntries(Object.entries(c.f || {}).filter(([, f]) => !f.ends_on || f.ends_on >= today));
    return true;
  }catch(e){ return false; }
}
function writeCache(){ try{ localStorage.setItem(CACHE_KEY, JSON.stringify({s:SCORES, f:FEAT, p:PHOTOS})); }catch(e){} }

async function start(){
  if(!LIVE){ const b = $("#banner"); b.hidden = false; b.textContent = "Preview: the directory is live. Scores and reviews open soon."; }
  // Magic-link redirects can land with tokens instead of a route
  if(/access_token|error_description/.test(location.hash)) history.replaceState(null, "", location.pathname + "#/");
  window.addEventListener("hashchange", route);
  const D = $("#drawer");
  const leave = () => { if(/^#\/r\//.test(location.hash)) location.hash = "#" + (BASE || "/"); };
  D.addEventListener("cancel", e => { e.preventDefault(); leave(); });
  D.addEventListener("click", e => { if(e.target === D || e.target.closest("[data-close]")) leave(); });
  $("#dclose").onclick = leave;

  // The page's headline is already in index.html, so it shows before any code runs.
  // On a return visit the homepage draws straight away from the restaurant list plus
  // the scores saved last time, and fresh scores, photos, Featured and sign-in fill
  // in when they arrive. A first visit waits for the scores, so the list doesn't jump.
  const cached = readCache();
  const rest = Promise.all([loadUser(), loadScores(), loadFeatured(), loadPhotos()]);
  await loadData();
  const curPath = () => location.hash.replace(/^#/, "") || "/";
  const early = cached && curPath() === "/";
  if(early){ route(); $("#main").classList.remove("booting"); }
  await rest;
  writeCache();
  renderAuth();
  syncLists();
  document.addEventListener("visibilitychange", () => { if(document.visibilityState === "visible" && user && Date.now() - SYNCED > 60000) syncLists(); });
  if(LIVE){
    sb.auth.onAuthStateChange(async (ev) => {
      if(ev === "SIGNED_IN" || ev === "SIGNED_OUT"){
        await loadUser(); renderAuth();
        if(ev === "SIGNED_IN") await syncLists();
        if(ev === "SIGNED_OUT"){ LISTS = []; SRV = new Set(); writeLocal(); }
        if(ev === "SIGNED_IN" && !profile) nameDialog(route); else route();
      }
    });
  }
  if(early && curPath() === "/" && BASE === "/" && window.__drawHome) window.__drawHome();
  else await route();
  $("#main").classList.remove("booting");
}
start();
})();
