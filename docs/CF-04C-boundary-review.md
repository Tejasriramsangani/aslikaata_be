# CF-04C — Vijayawada candidate boundary review

**Superseded by CF-04B-S.** Booking now uses Google verified city, state and country components. This boundary research remains a historical record only; no operational polygon approval is required.

**Status: UNAPPROVED. Do not apply to staging or production.** Prepared 2026-12-08.

## Source and provenance

- Source: [DataMeet Vijayawada municipal spatial data](https://github.com/datameet/Municipal_Spatial_Data/tree/master/Vijayawada), pinned boundary and ward file commit `8c03089704a7207124537bdcee3c01d285991d96` (committed 2018-04-12). The survey/publication date of the geography itself is not stated.
- The directory README specifies **CC BY-SA 2.5 India**. This is more specific than the repository's general CC BY 4.0 notice. Preserve DataMeet attribution and verify reuse terms before operational publication.
- The Shapefile `.prj` states WGS 1984 geographic degrees and an EGM96 vertical datum. The source GeoJSON positions have `[longitude, latitude, 0]`; the candidate drops only the zero elevation coordinate to meet the backend's two-dimensional GeoJSON contract.
- Original files: `vijayawada-municipal-boundary-source.geojson`, `vijayawada-wards-historical-reference.geojson`, and `vijayawada-boundary-source-shp.zip`. The earlier OSM Point file `vijayawada-boundary.geojson` remains untouched.

## Geometry and geographic extent

- Candidate: `vijayawada-municipal-boundary-candidate.geojson`; one Polygon, one closed ring, 247 positions, no detected self-intersections. The runtime validator accepts it. Coordinates are WGS84 longitude first, latitude second.
- Bounding box `[80.58665837398485, 16.47866045881318, 80.68436594433291, 16.584444497815355]`.
- Approximate planar area **61.76 km²**. This is a diagnostic estimate, not an authoritative survey area.
- Companion file contains **77 numbered ward polygons** (1–77), each accepted by the runtime polygon validator. Ward and outer-boundary extents and approximate summed areas match; disconnected operational coverage has not been field-verified.
- Coordinate-only previews: `vijayawada-municipal-boundary-preview.svg` and `.png`. They have no basemap; green is the historical source outline, fine lines are its ward shapes, and markers are coordinate checks.

| Check | Longitude, latitude | Candidate result |
|---|---|---|
| OSM city Point | 80.6238204, 16.5191525 | Inside |
| East of candidate | 80.7000, 16.5300 | Outside |
| West of candidate | 80.5750, 16.5300 | Outside |
| South of candidate | 80.6300, 16.4700 | Outside |

## Coverage discrepancy and approval gate

- The [2024 UN-Habitat city profile](https://www.unhabitat.org.in/sites/default/files/2024-11/city_profile_and_diagnostic_report_vijayawada_compressed.pdf#page=32) describes **64 wards and 61.88 km²**, while this DataMeet file has 77 wards. The close area figures do not reconcile the ward count.
- The [Andhra Pradesh 2026 delimitation gazette](https://egazette.servantsofknowledge.in/details/in.gazette.andhra_weekly.2026-09-14.546/) describes **86 wards**. The 2018 DataMeet geometry cannot establish coverage of these newly delimited wards. The [official Vijayawada GIS map](https://vijayawada.cdma.ap.gov.in/ulbprofile/vijayawada/gis-map/) and [Vijayawada SDI](https://acupcb.spav.ac.in/vijayawada-sdi.php) may help review current boundaries, but no downloadable current polygon with verified publication date and reuse licence was established here.
- The outer perimeter, newly delimited ward areas, and locations near roads/canals or outside the old municipal edge require operational review. Do not equate municipal jurisdiction with a doorstep pickup promise.
- No approval metadata has been fabricated. The candidate has `approvalStatus: UNAPPROVED`, unknown survey date, and no operational coverage approval. It cannot satisfy the CF-04B booking gate.

## Safe configuration and rollback

This section describes the superseded CF-04C proposal. The boundary preparation and configuration scripts were removed by CF-04B-S. Do not follow the historical command below.

`node scripts/configure-vijayawada-boundary.mjs` validates the candidate offline and performs **no database access** by default. `--inspect --environment isolated|staging|production --expected-db NAME` reads the canonical `VJA_C` division only when a URI is supplied through `CF04C_MONGODB_URI`. Application requires `--apply`, a matching `--confirm-environment`, an explicit approval file bound to the candidate SHA-256, and `--backup-dir`. The script backs up the prior boundary and metadata before its conditional update and is idempotent when the exact approved configuration is already present. The historical candidate cannot be applied while marked `UNAPPROVED`.

For a later authorized rollback, first inspect the saved backup and confirm its environment, database and division ID. Then restore exactly its `previous` boundary and approval fields to that one canonical division in a transaction or conditional update, verify the restored record, and retain the backup and audit record. No rollback or application was run in CF-04C.
