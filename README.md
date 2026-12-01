# kbh-explorer

A friendlier way to explore the historical photos of Copenhagen on [kbhbilleder.dk](https://kbhbilleder.dk):
a scroll feed of photos next to a map that follows along, with "seen" tracking, stars, filters and
keyboard navigation.

> **Unofficial community tool.** kbh-explorer is not affiliated with, or endorsed by, Københavns Museum,
> Københavns Stadsarkiv or Frederiksberg Stadsarkiv. All photos and metadata belong to the institutions
> behind kbhbilleder.dk. This is a personal prototype for testing ideas before talking to the archive.

**Live:** https://tkjaer.github.io/kbh-explorer/

## What it does (step 1)

- **Scroll feed + pinned map.** A virtualized feed of photos (tested with ~176k records). The map pans to the
  photo you are looking at, highlights it and draws a direction cone when the photo has a heading.
- **Hover preview on the map.** Hover a point to see a thumbnail. If that photo is on screen in the feed,
  its card is highlighted too. Click a point to jump the feed to that photo.
- **Filters:** free text (title, description, tags, place, photographer), a year range slider over a decade
  histogram, photographer, district, license (one checkbox per value plus a "Free to use" preset),
  "only this map area", "unseen only" and "starred only". Sort by year, distance from the map centre, or
  random order.
- **Seen tracking.** A photo counts as seen once it has been at least 60% visible for 1.5 seconds, or when
  you open it. Seen photos are dimmed in the feed and grey on the map, and the header shows
  "Seen X of Y" for the current filter.
- **Stars** for favourites.
- **Keyboard:** `j`/`k` next/previous · `s` star · `x` mark seen and go to next · `space`/`enter` open
  large view · `esc` close · `u` toggle unseen-only · `n` jump to nearest unseen · `/` search. In the large
  view: `+`/`-` zoom · `0` reset zoom · arrow keys pan while zoomed (otherwise previous/next) · `esc` resets
  the zoom first, then closes.
- **Large view** with the full image, metadata, a ready-made credit line, the license and a link to the
  original page on kbhbilleder.dk.
- **Download & order note** in the large view, based on the license. For free photos it says "Free download
  in full resolution (W × H) on kbhbilleder.dk" and adds the non-commercial condition for CC BY-NC. For
  protected photos it says that download is not available and that higher resolution can be ordered from the
  archive ([bestil-billeder](https://kbhbilleder.dk/bestil-billeder)). Photos without a stated license only
  get a link to their page. Free photos also get a small ⬇ mark in the feed. Download links go to the
  photo's page on kbhbilleder.dk, not to the file, so you download it there with the archive's own license
  information.
- **Zoom and pan** in the large view. Click to zoom in at that point; click again or double-click to reset.
  Drag to pan. See [Zoom and image resolution](#zoom-and-image-resolution).
  - **Mouse:** the scroll wheel zooms around the cursor.
  - **Trackpad:** pinch to zoom, two-finger scroll to pan while zoomed (it does nothing when not zoomed), and
    a sideways two-finger swipe goes to the previous/next photo when not zoomed (one photo per swipe, also
    with macOS scroll momentum).
  - `Ctrl`/`⌘` + scroll always zooms. **Touch screens:** pinch to zoom, drag to pan, swipe sideways for
    previous/next.
  - Mouse wheel and trackpad are told apart per scroll gesture, from the size, direction and rate of the
    wheel events (similar to MapLibre's heuristic). If the guess is wrong, the small **Scroll** button in the
    top-right corner of the large view switches between _auto_ (shows the detected device), _zoom_ and _pan_.
    The choice is saved with your settings and included in the data export.
- **Shareable URLs.** The URL hash holds the map position, filters, sort order and current photo, so a URL
  is effectively a saved search.
- **Your data stays local.** Seen and starred photos and settings live in IndexedDB, separate from the
  cached photo catalog. You can export and import them as a versioned JSON file (merge or replace).

## Getting the photo catalog

kbhbilleder.dk has no public API or data dump yet. Its search endpoint is behind a WAF browser challenge and
does not allow cross-origin requests, so this site cannot fetch the data itself. Instead:

1. Open **Import & data** in kbh-explorer and drag the **📷 kbh-explorer import** bookmarklet to your
   bookmarks bar.
2. Open https://kbhbilleder.dk in another tab and click the bookmarklet.
3. The bookmarklet loads [`bookmarklet.js`](src/bookmarklet/main.ts) from this site. It pages through the
   site's own search API from inside your browser session: about 36 requests of 5,000 records, at most
   roughly one per second, with retries and backoff. It keeps only the fields the explorer needs, with
   descriptions shortened and tags capped. A small panel shows progress.
4. Click **Open in kbh-explorer**. The data goes to the explorer tab via `postMessage`. The explorer
   accepts messages only from `https://kbhbilleder.dk`, validates every record and stores the catalog in
   IndexedDB. Alternatively, click **Download JSON** and load the file on the Import page.

A full import takes about 3–5 minutes and stores roughly 175k records. To try things out quickly, use the
**200 sample photos** button. The sample contains free-licensed metadata only.

All knowledge of the source format lives in one adapter module, [`src/data/kbhAdapter.ts`](src/data/kbhAdapter.ts).
The rest of the app uses a small normalized record type ([`src/data/types.ts`](src/data/types.ts)), so an
official dump or API could replace the bookmarklet without touching the UI. Each record keeps `modified`,
and the catalog keeps `maxModified`, so incremental refresh can be added later.

## Zoom and image resolution

The large view starts with the thumbnail, then shows the large version kbhbilleder.dk offers. When you zoom
in further than that version's resolution, it swaps in a sharper one where available:

- **Free photos** (public domain, CC, "Ingen kendte rettigheder") have an unwatermarked `full` version on
  the image server. It is a JPEG made on the fly from the master scan, usually 4,000–6,000 px wide (2–4 MB),
  so zooming shows real detail. Some scans are huge (up to ~31,000 px / 500 megapixels). To avoid running
  out of memory, `full` is used only up to 50 megapixels (25 on phones and low-memory devices). Above that,
  the zoom stays on the ~2,000 px version and points to kbhbilleder.dk.
- **Copyright-protected photos** only have a watermarked version of about 2,000 px, so that is the limit.

`full` sizes are part of the catalog since this feature was added. **Re-import the catalog** (or reload the
sample) if zoom never goes beyond the large version.

**Deep-zoom tiles (not used, possible follow-up).** About 4,300 records have `tilezoom_enabled`. Their
Deep Zoom (DZI) tiles are on the Stadsarkiv tile host used by its _kildeviser_. For free photos the tiles
have the same resolution as `full`, so they would only help with the very large scans above the decode
limit. They are not used here because the host is undocumented and the `.dzi` descriptor has no CORS
headers. It would also need a tiled viewer such as OpenSeadragon. Tiles of protected records would be
unwatermarked, so a tiled viewer must be limited to free photos. If the archive endorses the tile service,
a tiled viewer for very large free scans would be a small, isolated addition.

## Licensing, crediting and polite use

- **Images are hotlinked, never copied or re-hosted.** Thumbnails, previews, large and full-resolution versions
  load directly from kbhbilleder.dk's image server. The repository contains no image files.
- Every photo view shows the license, the photographer and institution, and a link to the original page
  (`https://kbhbilleder.dk/{collection}/{id}`).
- The credit line follows [kbhbilleder.dk/kreditering](https://kbhbilleder.dk/kreditering), e.g.
  _"Gammel Strand, 1840. Fotograf: Aymard Charles Théodore Neubourg, Københavns Museum"_. Copyrighted
  photos use the "Fotograf: © Navn. Institution" form.
- License notes link to [Rettigheder og brug](https://kbhbilleder.dk/rettigheder-og-brug). Photos marked
  _Beskyttet af ophavsret_ are for private viewing only; any other use needs permission.
- kbh-explorer never downloads or offers files itself. The "Download & order" note only tells you what
  kbhbilleder.dk offers and links to the photo's page or the archive's order page.
- The bookmarklet names itself in its panel, is rate limited, and only needs to run occasionally.
- The committed test fixtures ([`public/sample.json`](public/sample.json) and
  [`src/data/fixtures/raw-hits.json`](src/data/fixtures/raw-hits.json)) contain only metadata of public
  domain, CC-BY or "Ingen kendte rettigheder" photos.
- Basemap: [OpenFreeMap](https://openfreemap.org) © [OpenMapTiles](https://openmaptiles.org), data ©
  [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors.
- The code is MIT licensed (see [LICENSE](LICENSE)). The license covers the code only, not the photos or
  metadata.

## Relation to the kbhbilleder.dk wishlist

The archive keeps a public list of
[wishes for the further development of kbhbilleder.dk](https://kbhbilleder.dk/onsker-til-videreudvikling-af-kbhbilleder-dk).
This prototype demonstrates the following (unofficially, on top of the existing data):

| Wish (translated)                                                              | In kbh-explorer                                                                                        |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| See a larger version by hovering the small image in a search result            | Hovering a map point shows a thumbnail preview; the large view is one key away                         |
| "My favourites": save favourite photos                                         | Stars, "starred only" filter, and export/import of your data                                           |
| Visualise how the collections are dated, e.g. with a slider in the filter menu | Year range slider over a live decade histogram                                                         |
| Save a search                                                                  | All view state lives in the URL, so a bookmark or link is a saved search                               |
| Search via the map / photos from a specific area _(already done on the site)_  | Map with every geolocated photo, "only this map area" and distance sort                                |
| Open API / downloadable metadata dump (SQLite, GeoJSON …)                      | Not possible yet; the bookmarklet is a workaround, and the adapter layer is ready for an official dump |
| Advanced search on specific fields                                             | Separate photographer, district and license filters combined with free text                            |
| Better mobile view                                                             | Responsive layout with the map as a strip above the feed                                               |
| Magnify part of a photo with a "loupe"                                         | Click, wheel or pinch to zoom anywhere in the large view                                               |
| Better zoom, e.g. tiles to zoom very far in (as in Stadsarkivets kildeviser)   | Zoom swaps in the unwatermarked full-resolution JPEG of free photos; tiles are a possible follow-up    |

Not in scope yet (later steps): collections and tours, then-and-now, viewshed queries, historical map
layers and a "mystery location" mode.

## Development

Requires Node ≥ 22.18. Node runs the TypeScript scripts directly.

```sh
npm install
npm run dev        # http://localhost:5173/kbh-explorer/
npm run check      # svelte-check / TypeScript
npm run lint       # ESLint
npm test           # Vitest unit tests (adapter, filters, URL state, seen logic, stores, receiver)
npm run build      # production build to dist/ (app + dist/bookmarklet.js)
npm run e2e        # Playwright tests against `vite preview` and public/sample.json
```

- `npm run fixture` uses a headless Chromium (`$CHROMIUM_PATH`, a locally cached Playwright headless shell,
  or Playwright's bundled browser) to open kbhbilleder.dk. The browser passes the WAF challenge there, and
  the script fetches a small, free-licensed-only sample:
  - `fixtures/dev-sample.json`: about 2,000 records. It is gitignored and served only by `vite dev` via the
    "Load dev sample" button.
  - `public/sample.json`: 200 records.
  - `src/data/fixtures/raw-hits.json`: a few raw API hits used by the adapter tests.
- In dev, `/kbh-explorer/bookmarklet.js` is built on demand, so the import bookmarklet also works against
  `npm run dev`.
- CI (`.github/workflows/ci.yml`) runs lint, typecheck, unit tests, the build and the e2e tests. On pushes
  to `main`, `.github/workflows/pages.yml` deploys `dist/` to GitHub Pages; enable Pages with source
  "GitHub Actions" in the repository settings.

### Layout

```
src/data/       adapter (only place that knows kbhbilleder.dk's format), validation, catalog store, protocol
src/core/       pure logic: catalog index, filters/sort/histogram, spatial queries, URL state, credit, seen tracking, zoom
src/user/       user data store (seen/stars/settings) and export/import
src/lib/        app state (Svelte 5 runes), strings (all UI text, ready for i18n), receiver, loader bookmarklet
src/ui/         Feed, PhotoCard, MapPane, Filters, YearRange, Lightbox, ZoomImage, ImportPage, ReceivePage
src/bookmarklet/ script injected on kbhbilleder.dk
```
