# Spindle

A living 3D shelf for a Discogs collection. Covers hang on an endless, draggable wall
(tilted on X and Y, turned 45°). Pick one and its jewel case flies out: spin it, open the
lid, lift the disc, flip it over to read the tracklist on the back inlay.

**Stack:** Three.js (r160) · GSAP 3 · Express 4 · a JSON file for the database. No build step.

## Run it

```bash
npm install
npm start          # → http://localhost:4173
```

Node 18 or newer. Data lives in `./data` (`db.json` plus cached covers); set
`SPINDLE_DATA=/some/path` to move it and `PORT` to change the port.

## Getting music in

| Route | How |
| --- | --- |
| **Import** | Add → *Import collection*. Enter a Discogs username. Public collections need nothing else; private ones (and all searching) need a personal access token from discogs.com → Settings → Developers. Wantlist comes along too. Re-importing is safe: releases are matched by Discogs id. |
| **Search** | Add → *Search Discogs*. Add any release to the shelf or the wantlist. |
| **By hand** | Add → *By hand*, with an optional cover upload. |
| **Demo** | On an empty shelf, *Load the demo crate* — 60-odd invented records. |

Tracklists, country, community numbers and the largest available scan are fetched from
`/releases/{id}` the first time a disc is opened, then kept.

## Artwork rules

- Spindle never uses Discogs thumbnails. It stores the full-size `cover_image`, and upgrades
  to the primary image from the release page when that is opened.
- Covers are downloaded once into `data/covers` and served same-origin (WebGL requires it).
- Uploads must be JPEG/PNG/WebP and at least **600 px** on the short side; smaller files are
  refused in the browser and again on the server.
- A release with no artwork gets a **house sleeve**: deterministic generative art drawn from
  its metadata at whatever resolution is needed. Stats → *Catalogue health* lists every disc
  that still needs a proper cover.

## Cases and artwork per part

Three case models live in `public/models` (GLB, metres, lid hinge on the `Lid` node):

| Type | Model | Printed parts |
| --- | --- | --- |
| Standard | `jewel_case_standard.glb` | front cover, inside booklet, tray card (spine · back · spine), tray card inside, disc |
| Double | `jewel_case_fatbox.glb` | as standard, plus disc 2 on the back of the hinged centre tray |
| Slim CD-5 | `jewel_case_cd5_slim.glb` | J-card (flap · spine · front · inside) and disc |

Each disc's **Case** section sets the type and the tray (clear, black, white). Until you
choose, Spindle guesses: `2×CD` → Double, `Single`/`Maxi` → Slim, otherwise Standard; black
tray before 1995, clear after. Each part under **Artwork** takes its own scan; anything
without one is printed from the release data. A tray-card scan may be the back panel alone
or the whole sheet with both spines; a full J-card scan replaces the slim case's front and
inside panels. To use different models, keep the node and material names
(`Lid`, `Booklet`, `TrayCard`, `Tray`, `Disc`…, `Paper_*`, `Plastic_*`, `Disc_*`).

## What's in the interface

- **Shelf / Wantlist** — the wall. Drag, scroll, or arrow keys; it drifts when left alone.
- **Disc view** — interactive jewel case (drag to turn; tap case to open; tap disc to lift it
  out; Flip; Spin), tracklist, year, label, format, runtime, cover palette, rating, spin log,
  notes, more by the artist, artwork replace, Discogs link. ← / → step through the current sort.
- **Sort & filter** — search, eight sorts (including by cover colour and shuffle), genre,
  decade, format, minimum rating, needs-artwork.
- **Stats** — timeline, genre disc, colour strip, most collected, on rotation + “dust one off”,
  catalogue health, artist completeness against the Discogs discography (with one-tap
  “Want”), goals, buying rhythm, wantlist with “Got it”.

Keys: `/` search · `Esc` close · arrows browse · `Space` open/close case · `F` flip.

## Layout

```
server.js            Express API, Discogs proxy, cover cache, uploads, db.json
public/index.html    shell + import map (three / gsap served from node_modules)
public/css/app.css
public/js/main.js    UI wiring          stage.js      WebGL wall + camera + case hand-off
          jewelcase.js  the case model  covers.js     loading, house sleeves, palettes
          stats.js      stats room      store.js      server / browser-only data backends
          util.js       sort + filter   demo.js       the invented crate
tools/build-static.js   `npm run build:static` → ./dist, a server-less demo (CDN libs)
```

## API

`GET /api/state` · `POST /api/items` · `PATCH|DELETE /api/items/:id` ·
`GET /api/items/:id/details` · `POST /api/items/:id/cover` (raw image body) ·
`GET /api/cover/:id` · `POST|DELETE /api/items/:id/art/:slot` · `GET /api/art/:id/:slot` · `PUT /api/goals` · `PUT /api/settings` ·
`GET /api/discogs/search?q=` · `POST /api/discogs/import` · `GET /api/discogs/import/status` ·
`GET /api/discogs/artist/:id/releases`

Discogs calls are serialised at one per ~1.05 s to stay inside the 60/min limit, so a
1,000-release collection imports in roughly 15 seconds; tracklists arrive lazily after that.

Spindle uses the Discogs API but is not affiliated with, sponsored or endorsed by Discogs.
