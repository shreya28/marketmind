# Data sources

Every dataset and third-party asset the platform uses, with its licence and what the platform does with it. Nothing
here is paid, and nothing needs an API key.

| Source | What | Licence | How it is used | Attribution shown |
| --- | --- | --- | --- | --- |
| OpenStreetMap via Overpass API (`overpass-api.de`) | Businesses and amenities (shops, food, health, education, finance, transport, public services, places of worship, fuel) and named places in the 38 districts of Tamil Nadu | ODbL 1.0 | Loaded into `businesses` and `places`; each record keeps its OSM id (`external_ref`) and raw tags, with a link back to osm.org | Record detail page, map footer, reports, README |
| District boundaries `backend/data/regions/tamil_nadu.json` | Outlines and headquarters of the 38 districts, built by `scripts/build_regions.py` and simplified | ODbL 1.0 | Region picker, map outlines, deciding which district a record is in | Map footer |
| Snapshots `backend/data/osm/<district>.json.gz` | The same Overpass extracts, one compressed file per district (3 MB in all), saved so the app works offline | ODbL 1.0 | Default input of the OSM pipeline | As above |
| OpenFreeMap (`tiles.openfreemap.org`) | Vector basemap styles (Positron, Dark, Liberty) built on OpenMapTiles | Free public service; data © OpenStreetMap contributors, schema © OpenMapTiles | Map background and 3D building footprints, loaded by the browser | Map attribution control |
| Noto Sans, Noto Serif (Google) | Fonts embedded in PDF reports (needed for the ₹ sign) | SIL Open Font Licence 1.1 (`backend/app/reports/fonts/OFL.txt`) | ReportLab PDF rendering | Licence file shipped with the fonts |
| Newsreader, Instrument Sans | Web fonts for the interface, via `next/font` (downloaded at build time, self-hosted) | SIL Open Font Licence 1.1 | UI typography | Not required |
| User uploads | Documents (PDF, DOCX, TXT, CSV, XLSX) and CSV time series | Owned by the uploader | Stored under `STORAGE_DIR`, chunked and embedded for the assistant | Each answer cites file and page/sheet/row |

## The Tamil Nadu extract

- **Area:** all 38 districts of Tamil Nadu, using each district's OpenStreetMap boundary. A record belongs to the
  district whose boundary contains it. The outlines are simplified (about 150 m) and are not official or legal
  boundaries; together they cover 130,072 sq km.
- **Snapshot date:** 23 December 2026 (each file records when it was fetched).
- **Loaded:** 46,290 businesses and 14,740 named places after validation and removing 280 duplicates or
  out-of-area records. Chennai has the most (9,349), Ariyalur the fewest (159).
- **Coverage:** OpenStreetMap is incomplete, and unevenly so. About 96% of the businesses have no phone number, 89%
  have no address and 6,233 have no name. **A lower count can mean less mapping rather than fewer businesses**, so
  compare districts with care.
- **Outside the state:** the first Tenkasi import used a rectangle that reached into Kerala. The 11 businesses from
  that import that lie outside every district are kept in the database but not counted in any area.
- **Live refresh:** `python -m scripts.fetch_osm tamil-nadu` (or one district, for example `tenkasi`) queries
  Overpass one district at a time and pauses between districts; if Overpass is busy, the saved file is used and the
  run log says so. Overpass is a shared free service: run it rarely (the optional scheduler does it weekly), never
  in a loop.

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
