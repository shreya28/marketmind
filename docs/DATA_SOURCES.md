# Data sources

Every dataset and third-party asset the platform uses, with its licence and what the platform does with it. Nothing
here is paid, and nothing needs an API key.

| Source | What | Licence | How it is used | Attribution shown |
| --- | --- | --- | --- | --- |
| OpenStreetMap via Overpass API (`overpass-api.de`) | Businesses and amenities (shops, food, health, education, finance, transport, public services, places of worship, fuel) and named places in the Tenkasi study area | ODbL 1.0 | Loaded into `businesses` and `places`; each record keeps its OSM id (`external_ref`) and raw tags, with a link back to osm.org | Record detail page, map footer, reports, README |
| Snapshot `backend/data/osm/tenkasi.json` | The same Overpass extract, saved so the demo works offline | ODbL 1.0 | Default input of the OSM pipeline | As above |
| OpenFreeMap (`tiles.openfreemap.org`) | Vector basemap styles (Positron, Dark, Liberty) built on OpenMapTiles | Free public service; data © OpenStreetMap contributors, schema © OpenMapTiles | Map background and 3D building footprints, loaded by the browser | Map attribution control |
| Noto Sans, Noto Serif (Google) | Fonts embedded in PDF reports (needed for the ₹ sign) | SIL Open Font Licence 1.1 (`backend/app/reports/fonts/OFL.txt`) | ReportLab PDF rendering | Licence file shipped with the fonts |
| Newsreader, Instrument Sans | Web fonts for the interface, via `next/font` (downloaded at build time, self-hosted) | SIL Open Font Licence 1.1 | UI typography | Not required |
| User uploads | Documents (PDF, DOCX, TXT, CSV, XLSX) and CSV time series | Owned by the uploader | Stored under `STORAGE_DIR`, chunked and embedded for the assistant | Each answer cites file and page/sheet/row |

## The Tenkasi extract

- **Area:** bounding box 8.80–9.40 °N, 77.15–77.62 °E. This is a rectangle around Tenkasi district, **not** the
  official district boundary, so some records may fall just outside the district and some edges may be missing.
- **Snapshot time:** OSM base timestamp 2026-12-21 04:14 UTC (recorded inside the file).
- **Loaded:** 568 businesses and 255 named places after validation and de-duplication.
- **Coverage:** OSM in this area is incomplete. Most records have no address, phone or opening hours. Of the 568
  businesses, 549 have no town (`addr:city`) recorded, and the platform leaves that blank rather than filling in the
  district name.
- **Live refresh:** `python -m scripts.fetch_osm tenkasi` (without `--snapshot`) queries Overpass with a descriptive
  User-Agent and backs off on failure. Overpass is a shared free service: run it rarely (the optional scheduler does
  it weekly), never in a loop.

## Category mapping

`classify_osm` in `backend/app/services/taxonomy.py` reads five OSM keys: `shop=*` (unknown shop types become
"General retail"), `amenity=*` (only the mapped amenities), `tourism` = hotel/guest house/motel/hostel, `office=*`
(government offices become public services) and `healthcare=*`. Elements that match none of these are not
businesses for this platform and are skipped. Unnamed points such as ATMs or bus stops are kept for density analysis
with a label like "Unnamed ATM" and a `_name_missing` flag; a name is never invented.

## What is deliberately not included

- **Population, income or spending data.** None is loaded, so the platform makes no demand-per-household claims. If
  one is added (for example Census of India 2011 Primary Census Abstract, Government Open Data Licence – India), it
  must go in as a `data_sources` record with publisher, URL, licence, publication date and coverage before any figure
  from it is shown.
- **Scraped data** from Google Maps, Justdial or similar. Their terms forbid it, and it would make the dataset
  impossible to share.
- **Personal data beyond what OSM publishes.** The import keeps a business's `phone` and `website` tags when
  OpenStreetMap has them, because they are published business contact details. Owner names and reviews are not
  collected. A sole trader's phone number can still be personal data under the DPDP Act, 2023: keep it only for the
  stated purpose (contacting the business), and remove it on request.

## Sample and test data

Tests create their own synthetic businesses around a fixed point in a separate `marketmind_test` database; they never
read the real extract. Records flagged `is_demo` can be hidden with `include_demo=false` and are excluded from model
training.
