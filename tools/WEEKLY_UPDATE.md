# Weekly restaurant update

One master list, `tools/restaurants.json`, feeds everything:
- the Kosher Wishlist site (`index.html`, GitHub Pages)
- NoshScore (`noshscore/data/restaurants.json`)
- the Claude app (artifact `af35f14d-7dfe-4db2-979a-ece535388e15`)
- the Sheet (project `09dcc5ad-10ac-4fd3-8af5-f256822b4637`)

Never edit the outputs by hand. Edit `restaurants.json`, then run `python3 tools/build.py`.

## The rules the list follows
- Kosher only: a confirmed hechsher, a self-certified place, or a Verify place still inside its time limit (see "Kashrut rules"). Kosher places that are open on Shabbat stay, with `"os": 1` (see the record format).
- Areas: NYC (5 boroughs), Bergen County NJ, Monsey & Rockland County, the Five Towns (Lawrence, Cedarhurst, Woodmere, Hewlett, Inwood, plus Atlantic Beach), Passaic & Clifton NJ, Lakewood NJ (with Toms River, Jackson, Howell), Long Island beyond the Five Towns (Great Neck, West Hempstead, Roslyn, Plainview, Oceanside), Westchester NY, Highland Park & New Brunswick NJ, West Orange / Livingston / Roseland NJ, and the Jersey Shore (Deal, Oakhurst, Allenhurst, Long Branch). Skip everything else.
- Certifiers, "Self-certified" and "Verify": see "Kashrut rules" just below.
- No closed places. Permanently closed on Google Maps, or reported closed by a reliable source: remove it.
- Must be on Google Maps. A place you can't find on Maps is not added.
- Temporarily closed: keep it, and set the note to "Temporarily closed on Google Maps (Mon YYYY)". When it reopens, clear that note.
- Pastrami Queen stays on the list (Noam, Dec 8), even though it is self-certified and open on Shabbat. Don't flag it.

## Kashrut rules (Noam, Dec 28 2026)
1. **What confirms a certifier (`k`):** the agency's own list, an email or letter from the agency, or a certificate the restaurant presents that appears reliable.
   - A certificate appears reliable when it names the agency or rabbi, names this shop (name and address), and is not expired. A certificate with no expiry date counts only if it is dated within the past year.
   - A logo, a line of text ("under the CRC") or an expired certificate is not a certificate. It can still be the restaurant's own declaration (rule 3).
   - If the agency says the place isn't theirs, the agency's word wins over the certificate: don't name it, and bring the conflict to Noam.
   - If the certificate covers only part of the menu, say so in the note.
2. **Leads only, never confirmation:** the NY State registry, YeahThatsKosher, news items, synagogue lists and other directories. Ask the agency, or find the certificate.
3. **Self-certified (`"k": "Self-certified"`):** no confirmed certifier, but the restaurant itself says it is kosher, on its own website, menu, sign or social account, or in a message to us. A third-party site saying so doesn't count, and neither does the word "kosher" in the name on Google Maps. A chain's website that only marks a branch "Kosher" or "Kosher Certified" in a list of shop features doesn't count either (Noam, Dec 28: Playa Bowls and 16 Handles stay Verify). The note says what the restaurant claims and that no agency confirmed it. The site shows "Self-certified" and never lists it as a hechsher.
4. **Verify (`"k": "Verify"`):** neither of the above yet. Put what is known in the note. It is up for removal when 60 days have passed since we first asked an agency (or since it became Verify, when there was no one to ask), or as soon as its likely agency says no and no other certifier or declaration turns up.
5. **Never remove a place under these rules before Noam has seen the list and said yes.** When supervision ends, the place becomes Verify (or Self-certified if it declares itself kosher).
6. **Record the source.** Every time you set or confirm `k`, write the place's entry in `tools/cert_sources.json`: `k`, `src` (agency list / agency email / certificate / restaurant's declaration), `date` checked, and `url`, `by`, `said` or `until` (expiry) where they apply. For Verify: `asked` = the day we first asked an agency, or `since` when there was no one to ask.
7. **Recheck every certifier and declaration** every six months, and the whole list once in the month before Pesach. `python3 tools/cert_check.py` lists what is due, expired certificates and Verify places past 60 days. Places without a source on file get one the first time they are rechecked.

## Record format (`restaurants.json`)
`{"id","r","n","a","h"?,"ad","c","m","q","k","no"?,"s","g"}`
- `id`: region prefix + slug of the name, e.g. `nyc-sushi-tokyo-uws`, `five-anju`. Must be unique.
- `os`: 1 = kosher but OPEN ON SHABBAT. Keep these on the list (Noam's rule, Dec 7): they show an "Open on Shabbat" badge. When checking hours, set `os` for any place whose Google hours show it open on Saturday before nightfall; remove `os` if that changes.
- `pp`: price per person exactly as Google Maps shows it under the name ("$10–20", "$20–30", "$100+"). Update it when you check a place; leave it out if Google shows none.
- "Last checked" is not stored here: build.py takes it from `tools/checks.json`, which `queue.py --mark` updates. So always mark every place you checked (step 7), or its date goes stale on the site.
- `r`: `nyc` | `bergen` | `monsey` | `five` | `passaic` | `lakewood` (incl. Toms River, Jackson, Howell) | `li` (Great Neck, West Hempstead, Roslyn, Plainview) | `westchester` | `hp` (Highland Park, New Brunswick) | `essex` (West Orange, Livingston, Roseland) | `shore` (Deal, Oakhurst, Allenhurst, Long Branch)
- `n` name, `a` borough (NYC) or town, `h` NYC neighborhood (NYC only)
- `ad`: NYC: street address only ("1391 Coney Island Ave"). Elsewhere: full address with town, state, zip.
- `c` category: Restaurant, Cafe, Pizza, Takeout, Fast casual, Bakery, Cafe/Bagels, Dessert
- `g`: `[lat, lng]` of the restaurant itself, from Google Maps (places_search gives it). Needed for the maps and "near me".
- `w`: the restaurant's own website (optional), shown as a Website link on NoshScore. Only the place's official site (the one its Google Maps listing gives, or found on the restaurant's own pages), never a directory, delivery app or social profile. Leave it out when unsure.
- `ab`: optional short description (one to three plain sentences) of what the place serves, written from its own menu or website. Shown under the name on the app and static page, and its second sentence goes into the page's search description. No scores or opinions here; those belong in reviews.
- Page titles and search descriptions are built in `noshscore/seo/build_pages.py`: name + the place people search with it (towns around Monsey are titled "Monsey"), kosher + food, then Menu / Hours / Hechsher only when the page has them; descriptions lead with hechsher and the menu sentence of `ab`, trimmed to about 155 characters. Filling in `ab` and website hours improves both.
- The same script builds food + area pages (e.g. `/kosher/nyc/brooklyn/sushi/`, `/kosher/bergen-county/teaneck/dairy/`) for every region, town and NYC neighborhood page. Foods are the `TOPICS` list (matched on `type`, `cuisine` and `cat`); a page is made only with 3+ open places and never when the same list already has a page. Area pages link to them under "By food", and they go in the sitemap. Keeping `cuisine` accurate keeps these right.
- `m`: Meat | Dairy | Pareve. `q` cuisine. `k` hechsher. `no` note. `s`: 1 for a buzzy top pick, else 0.
- A new NYC neighborhood or a new town needs coordinates in `HOOD` / `TOWN` in `tools/app_template.html` (build.py stops and says so).
- Keep records grouped by region and area, the way they are now.

## Steps
1. `python3 tools/queue.py > /tmp/batch.tsv` gives this week's ~170 places: every flagged one plus the ones checked longest ago (the whole list rotates about monthly).
2. Check each batch place on Google Maps (places_search if the session has it; otherwise the browser; otherwise web search). Note its price per person for `pp`. Look for: "permanently closed", "(CLOSED)" in the name, a new name at the same address, a moved address, no hours.
3. Kashrut agency check (Noam, Dec 18). Do every week, for the whole list, not just the batch. See "Kashrut agency check" below for the sources and how to match.
   a. Still certified: for each agency that has a readable list, get the list and compare it with every place whose `k` names that agency. For agencies without a list, the NY State registry can raise a question but doesn't confirm (rule 2).
   b. Verify: try to resolve every `"k": "Verify"` place and every place with no `k`: agency, then certificate, then the restaurant's own declaration.
   c. New places: anything on an agency list in one of the guide's areas that isn't on our list is a lead. Check it on Google Maps and add it in step 6.
   d. Run `python3 tools/cert_check.py` and act on it: recheck what is due, and list the places past 60 days for Noam.
4. Look for news since the last run: search for kosher restaurant openings and closings in NYC, Brooklyn, Queens, Teaneck/Bergen County, Monsey, the Five Towns, Passaic, Lakewood, Great Neck/West Hempstead, Westchester, Highland Park, West Orange and Deal/Long Branch. Good sources: jewishlink.news "kosher openings and closings", yeahthatskosher.com, 5tjt.com, collive.com, the agency lists in "Kashrut agency check" below. Check each lead on Google Maps before adding.
   Map searches (Noam, Dec 30 2026): search Google Maps town by town with `tools/map_search.js` in Claude in Chrome. Do one region a week, in this order: monsey, li, westchester, passaic + five, lakewood + shore, hp + essex, bergen (first done Dec 30 2026), then start again. Note in the run log which region was done. This finds places whose certifier has no list we can read (Foster Village Kosher Deli and Snaxit were missed that way). A Maps "Kosher" label is only a lead: check who certifies the place before adding it, and check the agency's own site for a "no longer certified" notice (rcbcvaad.org posts them on its home page).
5. Visitor reports: read `noshscore/data/listing_reports.json` (pull main first). A GitHub Action
   (`.github/workflows/export-reports.yml`) copies them there from Supabase every Sunday before this run,
   because the cloud session can't reach Supabase itself. Skip report ids already in `tools/reports_done.json`.
   Act on the ones you can confirm, list the rest for Noam, and add every id you looked at to `tools/reports_done.json`.
   If the file is missing or its last commit is over 8 days old, tell Noam the export isn't running.
6. Edit `tools/restaurants.json`. Added places get the note "Added <Mon D> (weekly update)".
7. `python3 tools/queue.py --mark <every id you checked>` then `python3 tools/build.py`.
8. Commit and push to `main` (message: "Weekly update <date>: +N added, -N removed, N changed").
9. Claude app: get the artifact's live version, then publish `tools/dist/kosher_app.html` as `index.html` to slug `af35f14d-7dfe-4db2-979a-ece535388e15`.
10. Sheet (node `6bf6bb84-e3f7`, engine `workbook`, tabs "NYC Kosher", "Bergen County", "Monsey & Area", "Five Towns", "Passaic & Clifton", "Lakewood", "Long Island", "Westchester", "Highland Park", "West Orange & Livingston", "Jersey Shore"). `tools/dist/sheet_rows.json` has the exact row for every place, keyed by tab and name.
   - Removed place: find its row by name (column B) and delete that row.
   - Added place: write its row after the last filled row (NYC from column B to M, other tabs B to L; the last two are price per person and last checked), and give column A the tab's existing dropdown (read it from `readCells` on column A).
   - Changed place: rewrite columns B onward of its row.
   - Every place you checked: update its "Last checked" cell (NYC column M, other tabs L) and price (NYC L, others K).
   - Never change column A: those are Noam's picks.
11. Report to Noam: what was removed, added and changed (one line each, with the reason), and anything you weren't sure enough to change. Add one line for the agency check: how many places were confirmed on their agency's list, which "Verify" entries were resolved, and which agency pages couldn't be read this week. If nothing changed, say so in one line.

## Kashrut agency check
The certifier's own list is the best evidence that a place is certified today. Read pages with WebFetch (the cloud session's network blocks these hosts for curl). Big pages come back in parts: call again with the `offset` WebFetch gives until you have the whole list. Ask WebFetch to list every establishment's name and address, then match names in Python against `restaurants.json` (ignore case, punctuation, "kosher", "&"/"and"; match on address when names differ).

### What counts
- On the agency's list, with the same address: confirmed. If our `k` is different or "Verify", set `k` to that agency.
- Missing from a list that loaded fully, or the agency posts that the place is "no longer certified", "not under our supervision" or a kashrus alert: do NOT remove it on that alone. Confirm with a second source (the NY State registry only if it names a different certifier for that same store, the restaurant's own site or Instagram, yeahthatskosher, a news item). Two sources agree it lost its hechsher: remove it, reason "Lost <agency> certification (<source>)". Otherwise list it for Noam under "Needs your call".
- A list that didn't load, came back empty or looks cut off proves nothing. Say so in the report and move on.
- A place now under a different agency: change `k` and its entry in `cert_sources.json`, and say so in the report.

### Sources by agency
NY State registry (all NY areas: NYC, Monsey/Rockland, Five Towns, Long Island, Westchester). New York law makes every place that sells kosher food register its certifier; the state updates it weekly.
- Establishments: https://apps.agriculture.ny.gov/FS/kosher-establishment-registrations.html (one long table: name, address, certifier; read it in parts with `offset`)
- Registered certifiers: https://agriculture.ny.gov/kosher-certifier-registrations
- Read the whole table in Claude in Chrome with a script over every `<tr>` (1,286 rows on Dec 23); WebFetch only gets part of it.
- It lists owner company names more than store names, so match by street address, then confirm the store name on Google Maps.
- It is incomplete and has old entries (closed places, old addresses). A place missing from it proves nothing: never count that as the second source for a removal. A row counts as current only if the store name fits the place that is there now, not just the address.
- It is a lead, not confirmation (Noam, Dec 28): it named the Queens Vaad at an address the Vaad says isn't theirs. Use it to find whom to ask for the agencies below that have no list of their own (Tartikov, Tarnopol, CRC/Hisachdus, Kehilah, IKC, VHR, VKM, New Square, the individual rabbis).

Agencies with their own lists:
| `k` on our list | Agency list | Notes |
|---|---|---|
| VHQ | https://queensvaad.org/kashrus/certified-establishments/ | Queens + Great Neck. Long page: use `offset`. Each place also has queensvaad.org/location/<slug>/ |
| Vaad of the Five Towns | https://vaadhakashrus.org/establishments/ | Five Towns & Far Rockaway. Town pages: https://vaadhakashrus.org/listing-location/five-towns/ |
| CHK | https://chkosher.org/listings/ | Crown Heights. 3 pages: /listings/page/2/, /listings/page/3/ |
| RCBC | https://rcbcvaad.org/stores/ (also https://rcbcvaad.org/list-of-establishments/) | Bergen. Names only, no towns; advisories on https://rcbcvaad.org/. The old rcbc.org domain is for sale: don't use it. |
| Vaad of MetroWest | https://www.metrowestvaad.org | West Orange / Livingston. List and "no longer certified" notices are on the home page |
| Star-K | https://www.star-k.org/retail-establishments?cat=P1L9MECR | Restaurants/takeout; NY and NJ sections (#NY, #NJ) |
| OK | https://www.ok.org/restaurant-guide/ | Current guide, named by OK itself (Dec 23, 2026). The list loads by script, so open it in Claude in Chrome; WebFetch sees no entries. 95 places worldwide on Dec 23, 5 pages (`?paged=N`). It isn't complete: Sababa Bakery, which OK confirmed by email, is missing, so not being on it proves nothing. The 2016 guide (https://www.ok.org/article/tri-state-area-ok-kosher-restaurant-guide-2/) is only a hint. Confirm OK places by email (info@ok.org) |
| OU | https://oukosher.org/wp-json/kosher-api/v1/restaurants/posts?page=1 | The data behind https://oukosher.org/restaurants/; WebFetch reads it. 10 per page, about 11 pages (`total` gives the count). `company_terminated: true` means no longer OU. OU calls this its "featured" list and it isn't complete: being on it confirms a place, missing from it proves nothing |
| JSOR | https://www.jsor.org/ | Full list with addresses (116 on Dec 22), but only in a real browser: open it in Claude in Chrome and use get_page_text. If Chrome is offline, use yeahthatskosher and say so in the report |
| KCL | https://www.kclkashrus.org/ ("See Complete Listing" PDF) | Lakewood, Jackson, Toms River, Howell. Take the PDF link from the home page each week. Names only. The PDF posted on Dec 22, 2026 is dated December 2025, so missing from it proves nothing |

Agencies whose own list we can't read, so use the other sources:
| `k` | Site | Use instead |
|---|---|---|
| KOF-K | https://www.kof-k.org/ | Ask by email (info@kof-k.org); registry and yeahthatskosher are leads |
| Tarnopol | https://tarnopol.org/ (placeholder page) | Ask by email (kashrus@tarnopol.org); registry is a lead |

No public list found (Dec 2026): PCK (Passaic-Clifton), Vaad of Raritan Valley (vaadrv.org now redirects to the ROC NJ calendar), Vaad Hakashrus of Flatbush, Westchester Vaad, Vaad of Staten Island, Mishmeres Hakashrus, Chelkas Hakashrus, Machon L'Kashrus. Ask the agency by email, or find the certificate on the restaurant's own site; the registry (NY) and yeahthatskosher are leads only. If you find an agency site that works, add it to the tables above in the same commit.

Cross-agency directories (good for "Verify" and NJ, never the only source for a removal):
- https://directory.yeahthatskosher.com/ : each listing page (/listings/<id>) names the certifier under "Kosher Certification". Search by address: `https://directory.yeahthatskosher.com/?q=<address>&rad=1&unit=mi`
- https://www.vaad.org/new-jersey/ and https://www.vaad.org/list-of-vaads/ : agency contacts and symbols
- https://consumer.crckosher.org/acceptable-kashrus-agencies/ : agency names and websites

### New places from agency lists
An establishment on an agency list that isn't on ours, in one of the guide's areas, and is a restaurant, cafe, pizza, takeout, bakery or dessert place (not a caterer, supermarket, butcher, hall, nursing home or school): check it on Google Maps; if it's open, add it with `k` set to that agency and the usual note "Added <Mon D> (weekly update)". Put the ones you couldn't confirm on Maps under "Needs your call".

## Opening hours (tools/hours.json)
- Source today: OpenStreetMap `opening_hours` (open data, ODbL — the site credits "© OpenStreetMap contributors"). Do NOT copy Google hours onto the site; Google's terms don't allow it.
- Refresh: run the Overpass query (amenity restaurant/cafe/fast_food/ice_cream/bar + food shops with opening_hours) around our places, match by name within 250 m, write `id|opening_hours|check_date` lines, then `node tools/hours_osm.js raw.txt osm_ids.txt YYYY-MM-DD` and rebuild.
- Format: `w` = 7 day lists (Sunday first) of [start, end] minutes; end > 1440 runs past midnight; "s+60" / "s-120" = minutes from sunset (worked out in the browser).
- The site caps Friday at candle lighting and starts Saturday after Shabbat for any place not flagged `os:1`.
- Entries with src other than "osm" (owner or website hours, added by hand) are never overwritten by an OSM refresh.
- Website hours: `src: "web"`, `url` = the restaurant's own page that lists them, `cd` = the day you checked. The page credits that site instead of OpenStreetMap. Never take these from Google.
- Sign hours: `src: "sign"`, `cd` = the day the sign was photographed or seen, for hours read off the sign at the restaurant (no `url`). They beat the website when the two disagree.
- Bulk refresh (Dec 20): run the "Scan opening hours" Action (`.github/workflows/hours-scan.yml`, by hand). It runs `tools/hours_scan.py` (Overpass + each place's own `w` site: JSON-LD hours and the text around day names) and pushes `scan/osm.tsv` + `scan/web.json` to the `hours-scan-results` branch. Then `python3 -I tools/hours_web.py tools/restaurants.json web.json web.tsv` turns the site text into opening_hours strings. Before merging, drop: fewer than 5 days stated, spans under 30 min or over 20 h, sites shared by several places with one URL, multi-location pages whose snippet doesn't show the place's street number, and any web result that would close a day OpenStreetMap shows open. Spot-check a sample against the snippets.
- Browser pass (Dec 20): run the same Action with `mode: browser`. It runs `tools/hours_browser.js` (Playwright) on the sites of places still without hours, opens "All hours" panels, and pushes `scan/browser.json` (text around day names, page length and title) to `hours-scan-results`. Toast and other Cloudflare sites show "Just a moment..." to the runner: read those in Claude in Chrome instead (one tab, navigate then script). "N before Shabbat" is written as `(sunset-N-00:18)`. Skip a site when its two hours blocks disagree or its address differs from ours.
