/* Town-by-town Google Maps search for kosher places we don't have.
   Paste into Claude in Chrome's javascript_tool on an open google.com/maps tab (keep the tab in front).
   Set REGION, run it, then read window.__found every ~40 s until window.__done is true.
   Compare the names and addresses with restaurants.json; every new one is a lead, not a confirmed kosher place. */
const REGION = "bergen";
const TOWNS = {
  bergen: "Closter,Cresskill,Demarest,Norwood,Northvale,Old Tappan,Harrington Park,Tenafly,Alpine,Englewood Cliffs,Englewood,Fort Lee,Leonia,Palisades Park,Edgewater,Cliffside Park,Fairview,Ridgefield,Little Ferry,Hackensack,Bogota,Bergenfield,Dumont,New Milford,Oradell,River Edge,Emerson,Westwood,Hillsdale,Woodcliff Lake,Park Ridge,Montvale,River Vale,Paramus,Maywood,Rochelle Park,Saddle Brook,Elmwood Park,Garfield,Lodi,Hasbrouck Heights,Lyndhurst,Rutherford,East Rutherford,Fair Lawn,Glen Rock,Ridgewood,Ho-Ho-Kus,Waldwick,Midland Park,Wyckoff,Franklin Lakes,Oakland,Mahwah,Ramsey,Allendale,Upper Saddle River,Teaneck|NJ",
  passaic: "Passaic,Clifton|NJ",
  monsey: "Monsey,Spring Valley,Airmont,Suffern,Montebello,Chestnut Ridge,Nanuet,New City,Pomona,Wesley Hills,Pearl River,Nyack,West Nyack,Haverstraw,New Square|NY",
  five: "Lawrence,Cedarhurst,Woodmere,Hewlett,Inwood,Atlantic Beach|NY",
  li: "Great Neck,West Hempstead,Roslyn,Plainview,Oceanside,Long Beach,Merrick,Bellmore,Syosset,Jericho,New Hyde Park,Garden City,Rockville Centre,Lynbrook,Valley Stream,Franklin Square|NY",
  westchester: "Scarsdale,New Rochelle,White Plains,Yonkers,Mount Vernon,Eastchester,Larchmont,Mamaroneck,Rye Brook,Harrison|NY",
  lakewood: "Lakewood,Toms River,Jackson,Howell|NJ",
  hp: "Highland Park,New Brunswick,East Brunswick,Edison|NJ",
  essex: "West Orange,Livingston,Roseland|NJ",
  shore: "Deal,Oakhurst,Allenhurst,Long Branch,West Long Branch,Eatontown|NJ",
};
window.__found = {}; window.__done = false;
(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const [names, state] = TOWNS[REGION].split("|");
  for (const town of names.split(",")) {
    const q = `kosher food ${town} ${state}`;
    try {
      const box = document.querySelector("input[name=q]") || document.querySelector("#searchboxinput");
      box.focus();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(box, q);
      box.dispatchEvent(new Event("input", { bubbles: true }));
      await wait(300);
      box.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true }));
      await wait(300);
      document.querySelector('button[aria-label="Search"]')?.click();
      await wait(4000);
      const feed = document.querySelector("div[role=feed]");
      if (feed) { feed.scrollTo(0, feed.scrollHeight); await wait(1200); }
      const links = feed ? [...feed.querySelectorAll('a[href*="/maps/place/"]')] : [];
      for (const a of links) {
        const name = (a.getAttribute("aria-label") || "").replace(" · Visited link", "");
        const info = (a.parentElement.innerText || "").split("\n").filter(x => /·|Closed|Open/.test(x) && !/Visited link/.test(x)).join(" / ");
        if (/kosher|glatt|jewish/i.test(name + info)) window.__found[name] ||= info.slice(0, 140);
      }
      if (!feed) window.__found["ONE RESULT for " + town] = (document.querySelector("h1")?.innerText || "").slice(0, 80);
    } catch (e) { window.__found["ERROR " + town] = e.message; }
  }
  window.__done = true;
})();
