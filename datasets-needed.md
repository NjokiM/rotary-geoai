# Datasets needed — the honest shopping list

What this build already has, what it is still missing, who holds it, and what the missing data would
actually change. Everything below is either in `data/` (and therefore baked into the site) or
explicitly marked absent — **no proxy is published for a missing lens**.

Retrieved **2026-12-09** unless stated.

---

## 1. What is already in the build

| Dataset | What it provides | Licence | Source | In the build |
|---|---|---|---|---|
| **OpenStreetMap — Kenya extract** (Geofabrik, 2026-12-08) | shops, transit stops, health facilities, schools, land use, buildings, roads, water, green space | ODbL 1.0 | https://download.geofabrik.de/africa/kenya.html | 24,003 POIs · 78,094 road ways · 72,686 building centroids · 232 water · 379 green |
| **WorldPop constrained, 100 m, Kenya (R2024B v1)** | modelled resident population 2020 | CC-BY 4.0 | https://www.worldpop.org/ | 4,204,202 residents across 11,313 county cells |
| **JRC GLOFAS flood hazard, RP100, 3 arcsec** | modelled river-flood depth, 1-in-100-year | CC-BY 4.0 | https://jeodpp.jrc.ec.europa.eu/ftp/jrc-opendata/CEMS-GLOFAS/flood_hazard/ | 248 cells with depth > 0; 8,444 residents, 44 buildings exposed |
| **JRC GHSL GHS-BUILT-S, epochs 2000 & 2020 (R2023A)** | built-up surface per ~100 m pixel | CC-BY 4.0 | https://jeodpp.jrc.ec.europa.eu/ftp/jrc-opendata/GHSL/ | 80,425,384 m² (2000) → 95,447,024 m² (2020) |
| **FEWS NET / HDX Kenya NDVI, subnational** | county mean vegetation index vs long-term average | CC-BY 4.0 | https://data.humdata.org/dataset/ken-ndvi-subnational | 8 counties, latest obs 2026-11-11; Nairobi −8.1% |
| **OCHA COD-AB Kenya boundaries** | county + subcounty polygons (2019 boundaries) | CC-BY 4.0 | https://data.humdata.org/dataset/cod-ab-ken | county outline + 17 subcounties |

Everything above is baked at build time; the site makes **no network requests** at runtime.

---

## 2. What is missing, and what it would buy

Priority: **critical** = the lens is visibly weaker without it; **high** = would replace a caveat
with a fact; **medium** = nice to have.

| # | Missing data | Which lens it fixes | Who holds it | Cost / access | Priority |
|---|---|---|---|---|---|
| 1 | **Drainage network + maintenance records** (pipes, culverts, blocked/dredged status) | Floods — the single biggest gap. GLOFAS sees rivers, not drains, and drains cause most Nairobi flood deaths | Nairobi City County Water & Sanitation; Athi Water Works Development Agency | FOI request; some layers in county GIS | **critical** |
| 2 | **Flash-flood / historical inundation points** (citizen reports, Red Cross, disaster records) | Floods — ground truth to validate or contradict the model | Kenya Red Cross, NDOC, county disaster unit, HDX | Often open on HDX after events | **critical** |
| 3 | **Clinic service registers** (which facility offers maternity, lab, TB, HIV; opening hours; whether still open) | Health — "1,012 facilities" overstates usable care | County Dept of Health; KMFL; facility surveys (SARAM) | FOI / partner request | **critical** |
| 4 | **School capacity + enrolment** (places, class sizes, public/private, ECDE) | Schools — a nearby full school is not access | Ministry of Education county office; NEMIS | FOI request | high |
| 5 | **Matatu route frequencies and fares** (per route, per hour, peak/off-peak) | Transport — stop density ≠ service | NAMATA, SACCO records, Digital Matatus (partial) | Digital Matatus GTFS is partly open; frequencies need NAMATA | high |
| 6 | **Building footprints with use + floors** (residential/commercial, storeys) | Retail + Growth — surface change ≠ buildings, and demand needs residents, not area | County planning (development permits), OSM Buildings (partial), Google/OSM ML extracts | Paid or FOI; OSM buildings incomplete | high |
| 7 | **Development permits / approved plans** | Growth — GHSL shows what got built, permits show what was allowed | County Physical Planning | FOI; paper archives | high |
| 8 | **Informal settlement extents + population** (updated post-2020) | Population + all access lenses — WorldPop 2020 misses new settlements and undercounts informal ones | Map Kibera / GroundTruth, UN-Habitat, county | Partnership; some open | high |
| 9 | **Agricultural parcels / crop type** (county agriculture office, KALRO) | Agriculture — 159 farmland-only cells is a mapping gap, not the truth | County Agriculture Dept, KALRO, Ministry of Agriculture | FOI / research agreement | high |
| 10 | **Market vendor counts and catchments** (City Market, Wakulima, Gikomba, Toi) | Retail + Agriculture — the food-trade story the CBD lens can't tell | County market master; market associations | Interview-based; not published | medium |
| 11 | **Footpath / informal path network** (beyond OSM's mapped roads) | Health + Schools — walk times assume a passable network; informal shortcuts are missing | OSM survey, Map Kibera | A Saturday mapathon can start this | medium |
| 12 | **Security / lighting / gender-safety data** | Health + Schools — walk time that ignores safety overstates access | Community organisations, UN Women Safer Cities | Sensitive; needs ethics review | medium |
| 13 | **Air quality, waste collection, water points** | Would extend the lens set beyond the brief | NEMA, county, OpenAQ | Partly open (OpenAQ, sensors) | medium |
| 14 | **Electricity connections / transformer load** | Growth — pressure on services, not just surface | KPLC | Restricted | medium |

---

## 3. What to ask for first (one paragraph you can paste into a letter)

> We are building an open, offline map of Nairobi county that answers seven practical questions —
> retail density, transit access, clinic walk time, flood exposure, farmed land, school walk time
> and built-up growth — from open data only, with a published confidence note for each. To turn two
> weak lenses into strong ones we request: (1) the drainage network with maintenance status, and any
> historical flood incident points; (2) the register of health facilities with services offered and
> operating status. Both would be published with attribution and the same confidence framing, and
> neither involves personal data.

---

## 4. Datasets deliberately NOT used

| Data | Why not |
|---|---|
| **Google / Meta building footprints** | Licence forbids redistribution of derived layers in some terms; OSM keeps the build cleanly ODbL |
| **Any commercial POI database** | Not redistributable; would make the site unshareable |
| **Call-detail records / mobile positioning** | Personal data. The brief forbids it, and it is not needed for any of the seven lenses |
| **Synthetic or interpolated surfaces for missing lenses** | An earlier build synthesised a flood score from terrain and river distance. It was removed: a made-up surface is worse than a blank one, because a blank one prompts a question |

---

## 5. How to add a dataset

1. Drop the raw file into `data/work/` (GeoJSON, GeoTIFF or CSV with lon/lat).
2. Aggregate to the grid in `src/bake.py` — `agg_cells(name, values, mode)` where mode is `sum` for
   counts and population, `max` for depths, `mean` for indices.
3. Add the lens definition to `LENS_META` in `site/js/core.js` (question, decision, what it says,
   what it cannot say, confidence, source key) and add the source to `SRC` in `site/data/meta.js`
   via `bake.py`.
4. `python3 src/bake.py` — it rewrites `site/data/*.js` and re-stamps every asset hash.
5. Verify in a browser: the new lens must appear in the rail, the mobile chip bar, the legend, and
   the presenter sequence, with zero console errors.
