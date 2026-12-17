# Weekly restaurant update

One master list, `tools/restaurants.json`, feeds everything:
- the Kosher Wishlist site (`index.html`, GitHub Pages)
- NoshScore (`noshscore/data/restaurants.json`)
- the Claude app (artifact `af35f14d-7dfe-4db2-979a-ece535388e15`)
- the Sheet (project `09dcc5ad-10ac-4fd3-8af5-f256822b4637`)

Never edit the outputs by hand. Edit `restaurants.json`, then run `python3 tools/build.py`.

## The rules the list follows
- Kosher only: a hechsher, and closed on Shabbat. A place open on Shabbat does not go on the list.
- Areas: NYC (5 boroughs), Bergen County NJ, Monsey & Rockland County, the Five Towns (Lawrence, Cedarhurst, Woodmere, Hewlett, Inwood, plus Atlantic Beach), Passaic & Clifton NJ, Lakewood NJ (with Toms River, Jackson, Howell), Long Island beyond the Five Towns (Great Neck, West Hempstead, Roslyn, Plainview, Oceanside), Westchester NY, Highland Park & New Brunswick NJ, West Orange / Livingston / Roseland NJ, and the Jersey Shore (Deal, Oakhurst, Allenhurst, Long Branch). Skip everything else.
- "Verify" in the hechsher field means no certifier was confirmed yet: confirm it (Vaad websites, yeahthatskosher directory, the restaurant's own site) and fill it in.
- No closed places. Permanently closed on Google Maps, or reported closed by a reliable source: remove it.
- Must be on Google Maps. A place you can't find on Maps is not added.
- Temporarily closed: keep it, and set the note to "Temporarily closed on Google Maps (Mon YYYY)". When it reopens, clear that note.
- Unknown hechsher: `"k": "Verify"`.
- Pastrami Queen stays on the list (Noam, Dec 8), even though it is self-certified and open on Shabbat. Don't flag it.

## Record format (`restaurants.json`)
`{"id","r","n","a","h"?,"ad","c","m","q","k","no"?,"s","g"}`
- `id`: region prefix + slug of the name, e.g. `nyc-sushi-tokyo-uws`, `five-anju`. Must be unique.
- `os`: 1 = certified kosher but OPEN ON SHABBAT. Keep these on the list (Noam's rule, Dec 7): they show an "Open on Shabbat" badge. When checking hours, set `os` for any place whose Google hours show it open on Saturday before nightfall; remove `os` if that changes.
- `pp`: price per person exactly as Google Maps shows it under the name ("$10–20", "$20–30", "$100+"). Update it when you check a place; leave it out if Google shows none.
- "Last checked" is not stored here: build.py takes it from `tools/checks.json`, which `queue.py --mark` updates. So always mark every place you checked (step 6), or its date goes stale on the site.
- `r`: `nyc` | `bergen` | `monsey` | `five` | `passaic` | `lakewood` (incl. Toms River, Jackson, Howell) | `li` (Great Neck, West Hempstead, Roslyn, Plainview) | `westchester` | `hp` (Highland Park, New Brunswick) | `essex` (West Orange, Livingston, Roseland) | `shore` (Deal, Oakhurst, Allenhurst, Long Branch)
- `n` name, `a` borough (NYC) or town, `h` NYC neighborhood (NYC only)
- `ad`: NYC: street address only ("1391 Coney Island Ave"). Elsewhere: full address with town, state, zip.
- `c` category: Restaurant, Cafe, Pizza, Takeout, Fast casual, Bakery, Cafe/Bagels, Dessert
- `g`: `[lat, lng]` of the restaurant itself, from Google Maps (places_search gives it). Needed for the maps and "near me".
- `w`: the restaurant's own website (optional), shown as a Website link on NoshScore. Only the place's official site (the one its Google Maps listing gives, or found on the restaurant's own pages), never a directory, delivery app or social profile. Leave it out when unsure.
- `ab`: optional short description (one to three plain sentences) of what the place serves, written from its own menu or website. Shown under the name on the app and static page, and its second sentence goes into the page's search description. No scores or opinions here; those belong in reviews.
- Page titles and search descriptions are built in `noshscore/seo/build_pages.py`: name + the place people search with it (towns around Monsey are titled "Monsey"), kosher + food, then Menu / Hours / Hechsher only when the page has them; descriptions lead with hechsher and the menu sentence of `ab`, trimmed to about 155 characters. Filling in `ab` and website hours improves both.
- `m`: Meat | Dairy | Pareve. `q` cuisine. `k` hechsher. `no` note. `s`: 1 for a buzzy top pick, else 0.
- A new NYC neighborhood or a new town needs coordinates in `HOOD` / `TOWN` in `tools/app_template.html` (build.py stops and says so).
- Keep records grouped by region and area, the way they are now.

## Steps
1. `python3 tools/queue.py > /tmp/batch.tsv` gives this week's ~170 places: every flagged one plus the ones checked longest ago (the whole list rotates about monthly).
2. Check each batch place on Google Maps (places_search if the session has it; otherwise the browser; otherwise web search). Note its price per person for `pp`. Look for: "permanently closed", "(CLOSED)" in the name, a new name at the same address, a moved address, no hours.
3. Look for news since the last run: search for kosher restaurant openings and closings in NYC, Brooklyn, Queens, Teaneck/Bergen County, Monsey, the Five Towns, Passaic, Lakewood, Great Neck/West Hempstead, Westchester, Highland Park, West Orange and Deal/Long Branch. Good sources: jewishlink.news "kosher openings and closings", yeahthatskosher.com, 5tjt.com, collive.com, the Vaads' own lists (rcbc.org for Bergen; directory.yeahthatskosher.com searched by town lists each place's certifier). Check each lead on Google Maps before adding.
4. Visitor reports: read `noshscore/data/listing_reports.json` (pull main first). A GitHub Action
   (`.github/workflows/export-reports.yml`) copies them there from Supabase every Sunday before this run,
   because the cloud session can't reach Supabase itself. Skip report ids already in `tools/reports_done.json`.
   Act on the ones you can confirm, list the rest for Noam, and add every id you looked at to `tools/reports_done.json`.
   If the file is missing or its last commit is over 8 days old, tell Noam the export isn't running.
5. Edit `tools/restaurants.json`. Added places get the note "Added <Mon D> (weekly update)".
6. `python3 tools/queue.py --mark <every id you checked>` then `python3 tools/build.py`.
7. Commit and push to `main` (message: "Weekly update <date>: +N added, -N removed, N changed").
8. Claude app: get the artifact's live version, then publish `tools/dist/kosher_app.html` as `index.html` to slug `af35f14d-7dfe-4db2-979a-ece535388e15`.
9. Sheet (node `6bf6bb84-e3f7`, engine `workbook`, tabs "NYC Kosher", "Bergen County", "Monsey & Area", "Five Towns", "Passaic & Clifton", "Lakewood", "Long Island", "Westchester", "Highland Park", "West Orange & Livingston", "Jersey Shore"). `tools/dist/sheet_rows.json` has the exact row for every place, keyed by tab and name.
   - Removed place: find its row by name (column B) and delete that row.
   - Added place: write its row after the last filled row (NYC from column B to M, other tabs B to L; the last two are price per person and last checked), and give column A the tab's existing dropdown (read it from `readCells` on column A).
   - Changed place: rewrite columns B onward of its row.
   - Every place you checked: update its "Last checked" cell (NYC column M, other tabs L) and price (NYC L, others K).
   - Never change column A: those are Noam's picks.
10. Report to Noam: what was removed, added and changed (one line each, with the reason), and anything you weren't sure enough to change. If nothing changed, say so in one line.

## Opening hours (tools/hours.json)
- Source today: OpenStreetMap `opening_hours` (open data, ODbL — the site credits "© OpenStreetMap contributors"). Do NOT copy Google hours onto the site; Google's terms don't allow it.
- Refresh: run the Overpass query (amenity restaurant/cafe/fast_food/ice_cream/bar + food shops with opening_hours) around our places, match by name within 250 m, write `id|opening_hours|check_date` lines, then `node tools/hours_osm.js raw.txt osm_ids.txt YYYY-MM-DD` and rebuild.
- Format: `w` = 7 day lists (Sunday first) of [start, end] minutes; end > 1440 runs past midnight; "s+60" / "s-120" = minutes from sunset (worked out in the browser).
- The site caps Friday at candle lighting and starts Saturday after Shabbat for any place not flagged `os:1`.
- Entries with src other than "osm" (owner or website hours, added by hand) are never overwritten by an OSM refresh.
- Website hours: `src: "web"`, `url` = the restaurant's own page that lists them, `cd` = the day you checked. The page credits that site instead of OpenStreetMap. Never take these from Google.

## Other names for search (`aka` in restaurants.json)
- Optional list of other names people search for: Hebrew names, old names, common spellings. Example: `"aka": ["אבאיטה", "Abaita Kosher"]`.
- The site search already forgives small typos, accents, apostrophes and "&"/"and", so add `aka` only for names that look different (Hebrew, a rename, a nickname).
