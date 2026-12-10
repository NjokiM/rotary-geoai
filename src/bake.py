"""Bake the seven lens layers from the extracted layers + downloaded rasters.

Outputs site/data/meta.js      ->  window.GRID_DATA = {...}
Outputs site/data/lens-data.js ->  window.LENS_DATA = {...}
Writes compact base64 uint8/uint16 arrays per lens plus vectors and metadata.
Every output value keeps its source, date and licence alongside it.
"""
import base64
import hashlib
import argparse
import csv
import datetime
import json
import math
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)).replace('/src','/pipeline'))
import common as C
import graph as G

import numpy as np
import rasterio
from rasterio.windows import from_bounds

TODAY = datetime.date.today().isoformat()
NODATA8, NODATA16 = 255, 65535

# ---------------------------------------------------------------- source registry
SOURCES = {
    "osm": {
        "name": "OpenStreetMap via Geofabrik Kenya extract",
        "url": "https://download.geofabrik.de/africa/kenya.html",
        "licence": "ODbL 1.0 (OpenStreetMap contributors)",
        "retrieved": TODAY,
        "note": "Features mapped as of the extract date; completeness varies by area.",
    },
    "glofas": {
        "name": "GLOFAS Global Flood Hazard (river flooding, return period)",
        "url": "https://jeodpp.jrc.ec.europa.eu/ftp/jrc-opendata/CEMS-GLOFAS/flood_hazard/",
        "licence": "European Commission JRC open data (CC-BY 4.0)",
        "retrieved": TODAY,
        "note": "Modelled RIVER flood depth for a stated return period. It does NOT model flash flooding, drainage failure or coastal surge - the mechanisms behind most Nairobi floods.",
    },
    "ghsl": {
        "name": "GHS-BUILT-S built-up surface, epochs 2000 and 2020 (R2023A, 3 arcsec)",
        "url": "https://jeodpp.jrc.ec.europa.eu/ftp/jrc-opendata/GHSL/",
        "licence": "European Commission JRC open data (CC-BY 4.0)",
        "retrieved": TODAY,
        "note": "Built-up surface area per pixel, not individual buildings. Change between epochs shows apparent built-up growth, not verified new buildings.",
    },
    "worldpop": {
        "name": "WorldPop constrained population 2020, 100 m (R2024B v1, Kenya)",
        "url": "https://www.worldpop.org/",
        "licence": "CC-BY 4.0",
        "retrieved": TODAY,
        "note": "Modelled resident population. Does not count daytime movement, informal settlement growth since 2020, or occupants of unmapped structures.",
    },
    "ndvi": {
        "name": "Kenya NDVI at subnational level (MODIS-based, county)",
        "url": "https://data.humdata.org/dataset/ken-ndvi-subnational",
        "licence": "CC-BY 4.0 (via HDX / FEWS NET)",
        "retrieved": TODAY,
        "note": "Vegetation index mean (vim) against a long-term average (vim_avg); viq is the ratio in percent. Greenness, not crop yield.",
    },
    "codab": {
        "name": "Kenya subnational administrative boundaries (COD-AB)",
        "url": "https://data.humdata.org/dataset/cod-ab-ken",
        "licence": "CC-BY 4.0 (OCHA)",
        "retrieved": TODAY,
    },
}

# ---------------------------------------------------------------- helpers


def raster_window(path):
    with rasterio.open(path) as src:
        win = from_bounds(C.W, C.S, C.E, C.N, src.transform)
        arr = src.read(1, window=win)
        return arr, src.nodata, src.transform * rasterio.Affine.translation(win.col_off, win.row_off)


def sample(path, mask_fn=None):
    """Sample a raster at every grid-cell centre. Returns np.float32 array (NaN outside)."""
    with rasterio.open(path) as src:
        win = from_bounds(C.W, C.S, C.E, C.N, src.transform)
        arr = src.read(1, window=win)
        tr = src.transform * rasterio.Affine.translation(win.col_off, win.row_off)
        nod = src.nodata
        out = np.full(C.NCELL, np.nan, dtype=np.float32)
        for iy in range(C.NY):
            lat = C.S + (iy + 0.5) * C.DLAT
            for ix in range(C.NX):
                lon = C.W + (ix + 0.5) * C.DLON
                col, row = ~tr * (lon, lat)
                c, r = int(col), int(row)
                if 0 <= r < arr.shape[0] and 0 <= c < arr.shape[1]:
                    v = float(arr[r, c])
                    if nod is None or v != nod:
                        out[iy * C.NX + ix] = v
        if mask_fn is not None:
            out[~mask_fn] = np.nan
        return out


def agg_cells(path, how="sum"):
    """Scatter every raster pixel into the 250 m grid.

    how="sum" for areal/extensive quantities (population counts, built-up m2):
    a 250 m cell is the total of the finer pixels that fall inside it.
    how="max" for intensive quantities (flood depth): the peak pixel covering
    the cell. Sampling one pixel per cell instead would under-count extensive
    layers by the pixel-area ratio (~7x for 100 m pixels, ~13x spread for 3 km
    GLOFAS cells) and would make the numbers silently wrong.
    """
    with rasterio.open(path) as src:
        win = from_bounds(C.W, C.S, C.E, C.N, src.transform)
        arr = src.read(1, window=win).astype(np.float64)
        tr = src.transform * rasterio.Affine.translation(win.col_off, win.row_off)
        nod = src.nodata
    if nod is not None:
        arr[arr == nod] = np.nan
    if arr.min() < 0 and how == "sum":
        arr[arr < 0] = np.nan
    nr, nc = arr.shape
    rows, cols = np.mgrid[0:nr, 0:nc]
    lons = tr.c + (cols + 0.5) * tr.a
    lats = tr.f + (rows + 0.5) * tr.e
    ix = np.floor((lons - C.W) / C.DLON).astype(np.int32)
    iy = np.floor((C.N - lats) / C.DLAT).astype(np.int32)
    ok = (ix >= 0) & (ix < C.NX) & (iy >= 0) & (iy < C.NY) & ~np.isnan(arr)
    flat = (iy[ok] * C.NX + ix[ok]).ravel()
    vals = arr[ok].ravel()
    out = np.zeros(C.NCELL, dtype=np.float32)
    if how == "sum":
        acc = np.zeros(C.NCELL, dtype=np.float64)
        np.add.at(acc, flat, vals)
        out[:] = acc
    else:
        mx = np.full(C.NCELL, -np.inf, dtype=np.float64)
        np.maximum.at(mx, flat, vals)
        hit = mx > -np.inf
        out[hit] = mx[hit].astype(np.float32)
        out[~hit] = np.nan
    return out


def smooth(arr, nx, ny, radius=1):
    """3x3 (or 5x5) box sum, NaN-safe."""
    a = np.nan_to_num(arr, nan=0.0)
    acc = np.zeros_like(a)
    for dy in range(-radius, radius + 1):
        for dx in range(-radius, radius + 1):
            acc += np.roll(np.roll(a, dy, axis=0), dx, axis=1)
    return acc


def u8_scaled(vals, lo, hi):
    """0-100 uint8 with 255 = no data."""
    out = np.full(len(vals), 255, dtype=np.uint8)
    span = (hi - lo) or 1.0
    for i, v in enumerate(vals):
        if v is None or (isinstance(v, float) and math.isnan(v)) or v < 0:
            continue
        out[i] = int(max(0, min(100, round((v - lo) / span * 100))))
    return out


def u16_scaled(vals, scale):
    out = np.full(len(vals), NODATA16, dtype=np.uint16)
    for i, v in enumerate(vals):
        if v is None or (isinstance(v, float) and math.isnan(v)):
            continue
        out[i] = int(max(0, min(NODATA16 - 1, round(v / scale))))
    return out


def b64(arr):
    return base64.b64encode(arr.tobytes()).decode("ascii")


def ghsl_path(year):
    """Resolve the real GHSL filename, e.g. GHS_BUILT_S_E2020_..._R10_C22.tif."""
    d = os.path.join(C.RAW, f"ghsl_{year}")
    cands = sorted(n for n in os.listdir(d)
                   if n.startswith("GHS_BUILT_S") and n.endswith(".tif"))
    if not cands:
        raise FileNotFoundError(f"no GHS_BUILT_S tif in {d}")
    return os.path.join(d, cands[0])


def _pip(x, y, ring):
    """Ray-cast point-in-ring test (no shapely dependency)."""
    inside = False
    j = len(ring) - 1
    for i in range(len(ring)):
        xi, yi = ring[i]
        xj, yj = ring[j]
        if (yi > y) != (yj > y):
            xint = (xj - xi) * (y - yi) / ((yj - yi) or 1e-12) + xi
            if x < xint:
                inside = not inside
        j = i
    return inside


def cover_fraction(rings_per_feature, sub=5):
    """Percent of each 250 m cell covered by the polygons, by sub-point test.

    A cell is divided into sub x sub sample points and the value is the share
    that fall inside a polygon. Testing only the cell centre would silently
    drop every polygon smaller than the grid: most mapped farmland parcels here
    are 100-200 m across, so a centre-only test found 5 cells where the
    polygons actually touch 631. Overlap takes the max, never the sum.
    """
    hits = np.zeros(C.NCELL, dtype=np.uint8)
    offs = [(k + 0.5) / sub for k in range(sub)]
    for ring in rings_per_feature:
        if len(ring) < 4:
            continue
        xs = [p[0] for p in ring]
        ys = [p[1] for p in ring]
        ix0 = max(0, int((min(xs) - C.W) / C.DLON))
        ix1 = min(C.NX - 1, int((max(xs) - C.W) / C.DLON))
        iy0 = max(0, int((C.N - max(ys)) / C.DLAT))
        iy1 = min(C.NY - 1, int((C.N - min(ys)) / C.DLAT))
        for iy in range(iy0, iy1 + 1):
            # iy counts DOWN from the north edge (row 0 is the top row), so the
            # cell's southern edge is C.N - (iy + 1) * DLAT. Deriving it from C.S
            # instead silently tests a mirrored row and finds nothing.
            base = C.N - (iy + 1) * C.DLAT
            for ix in range(ix0, ix1 + 1):
                left = C.W + ix * C.DLON
                n = 0
                for oy in offs:
                    y = base + oy * C.DLAT
                    for ox in offs:
                        if _pip(left + ox * C.DLON, y, ring):
                            n += 1
                if n:
                    i = iy * C.NX + ix
                    v = min(100, round(n * 100 / (sub * sub)))
                    if v > hits[i]:
                        hits[i] = v
    out = np.full(C.NCELL, NODATA8, dtype=np.uint8)
    out[hits > 0] = hits[hits > 0]
    return out


def building_cells(path):
    """Per-cell building counts straight from the OSM GeoJSON.

    The CSV driver's GEOMETRY=AS_XY emits nothing for non-point geometry, and a
    PostGIS round-trip would make the pipeline depend on a database server.
    Bounding-box centre is accurate to well inside one 250 m cell for a building.
    """
    counts = np.zeros(C.NCELL, dtype=np.int32)
    gj = C.load_json(path)
    n = 0
    for f in gj["features"]:
        geom = f["geometry"]
        polys = geom["coordinates"] if geom["type"] == "MultiPolygon" else [geom["coordinates"]]
        for poly in polys:
            ring = poly[0]
            if len(ring) < 4:
                continue
            lon = sum(p[0] for p in ring) / len(ring)
            lat = sum(p[1] for p in ring) / len(ring)
            i = C.cell_idx(lat, lon)
            if i is not None:
                counts[i] += 1
                n += 1
            break  # largest/first polygon only: a building is one footprint
    return counts, n


def ndvi_series(path, pcode):
    """Annual NDVI means for one area code: [(year, vim, vim_avg), ...]."""
    per = {}
    with open(path) as f:
        for row in csv.DictReader(f):
            if row["PCODE"] != pcode or row["adm_level"] != "1":
                continue
            y = row["date"][:4]
            a = per.setdefault(y, [[], []])
            try:
                a[0].append(float(row["vim"]))
                a[1].append(float(row["vim_avg"]))
            except ValueError:
                pass
    return [[int(y), round(sum(v) / len(v), 4), round(sum(a) / len(a), 4)]
            for y, (v, a) in sorted(per.items()) if v and a]


from otags import other_tags


# ---------------------------------------------------------------- main


def main(stamp=True):
    os.makedirs(os.path.join(C.SITE, "data"), exist_ok=True)
    county = C.County(os.path.join(C.RAW, "ken_admin", "ken_admin1.geojson"))
    in_county = np.array([
        county.contains(C.W + (ix + 0.5) * C.DLON, C.S + (iy + 0.5) * C.DLAT)
        for iy in range(C.NY) for ix in range(C.NX)
    ])
    print(f"[grid] {C.NX} x {C.NY} = {C.NCELL} cells, {in_county.sum()} inside county")

    # ---- POIs -------------------------------------------------------
    pois = C.load_json(os.path.join(C.WORK, "pois_raw.geojson"))["features"]
    cats = {"shop": [], "health": [], "school": [], "transport": [], "market": []}
    for f in pois:
        p = dict(f["properties"])
        for k, v in other_tags(f["properties"]).items():
            p.setdefault(k, v)
        geom = f["geometry"]
        if geom["type"] != "Point":
            pts = list(C.walk_coords(geom))
            if not pts:
                continue
            lon, lat = pts[len(pts) // 2]
        else:
            lon, lat = geom["coordinates"]
        if not county.contains(lon, lat):
            continue
        amen = (p.get("amenity") or "").lower()
        if p.get("shop"):
            cats["shop"].append((lat, lon, p.get("name") or p["shop"], p["shop"]))
        elif amen in ("clinic", "pharmacy", "hospital", "doctors", "dentist"):
            cats["health"].append((lat, lon, p.get("name") or amen, amen))
        elif amen in ("school", "college", "university", "kindergarten"):
            cats["school"].append((lat, lon, p.get("name") or amen, amen))
        elif p.get("public_transport") or p.get("highway") == "bus_stop" or amen == "bus_station":
            cats["transport"].append((lat, lon, p.get("name") or "stop", p.get("public_transport") or "stop"))
        elif amen == "marketplace":
            cats["market"].append((lat, lon, p.get("name") or "market", amen))
    counts = {k: len(v) for k, v in cats.items()}
    print("[pois]", counts)

    # ---- per-cell densities -----------------------------------------
    def density(points, weight=1.0):
        arr = np.zeros(C.NCELL, dtype=np.float32)
        for lat, lon, *_ in points:
            i = C.cell_idx(lat, lon)
            if i is not None:
                arr[i] += weight
        return arr

    shop_arr = density(cats["shop"])
    trans_arr = density(cats["transport"])
    retail = smooth(shop_arr.reshape(C.NY, C.NX).copy(), C.NX, C.NY).ravel()
    transport = smooth(trans_arr.reshape(C.NY, C.NX).copy(), C.NX, C.NY).ravel()

    # ---- population -------------------------------------------------
    print("[pop] reading WorldPop (pixel-sum per cell) ...")
    pop = agg_cells(os.path.join(C.RAW, "ken_pop.tif"), "sum")
    print(f"[pop] bbox total {pop.sum():,.0f}")
    pop[~in_county] = 0.0
    print(f"[pop] total {pop.sum():,.0f} people in county cells")

    # ---- floods -----------------------------------------------------
    print("[flood] reading GLOFAS RP100 / RP20 (max pixel per cell) ...")
    fl100 = agg_cells(os.path.join(C.RAW, "glofas_rp100.tif"), "max")
    fl20 = agg_cells(os.path.join(C.RAW, "glofas_rp20.tif"), "max")
    fl100[~in_county] = np.nan
    fl20[~in_county] = np.nan
    flood_cm = np.zeros(C.NCELL, dtype=np.float32)
    flood_cm[:] = np.nan_to_num(fl100, nan=0.0) * 100.0
    flood_cm[flood_cm > 254] = 254.0
    exposed_pop = float(np.nansum(pop[flood_cm > 0]))
    exposed_cells = int((flood_cm > 0).sum())
    print(f"[flood] cells with depth>0: {exposed_cells}, exposed pop {exposed_pop:,.0f}")

    # ---- growth -----------------------------------------------------
    print("[growth] reading GHSL 2000 / 2020 (m2 sum per cell) ...")
    b2000 = agg_cells(ghsl_path(2000), "sum")
    b2020 = agg_cells(ghsl_path(2020), "sum")
    b2000[~in_county] = np.nan
    b2020[~in_county] = np.nan
    print(f"[growth] 2000 {np.nansum(b2000):,.0f} m2, 2020 {np.nansum(b2020):,.0f} m2")

    # ---- buildings --------------------------------------------------
    bcount, bn = building_cells(os.path.join(C.WORK, "buildings_raw.geojson"))
    print(f"[buildings] {bn:,} footprint centres")
    bld_flood = int(bcount[flood_cm > 0].sum())
    print(f"[buildings] in flood depth>0 cells: {bld_flood:,}")

    # ---- agriculture ------------------------------------------------
    print("[agri] farmland / grassland polygons ...")
    farm_gj = C.load_json(os.path.join(C.WORK, "farm_raw.geojson"))
    farm_rings = []
    for f in farm_gj["features"]:
        geom = f["geometry"]
        polys = geom["coordinates"] if geom["type"] == "MultiPolygon" else [geom["coordinates"]]
        for poly in polys:
            farm_rings.append([tuple(p) for p in poly[0]])
    green_gj = C.load_json(os.path.join(C.WORK, "green_raw.geojson"))
    green_rings = []
    for f in green_gj["features"]:
        geom = f["geometry"]
        polys = geom["coordinates"] if geom["type"] == "MultiPolygon" else [geom["coordinates"]]
        for poly in polys:
            green_rings.append([tuple(p) for p in poly[0]])
    farm_cells_only = int((cover_fraction(farm_rings)[in_county] != NODATA8).sum())
    agri8 = cover_fraction(farm_rings + green_rings)
    agri8[~in_county] = NODATA8
    agri_cells = int((agri8 != NODATA8).sum())
    ndvi_ke047 = ndvi_series(os.path.join(C.RAW, "ken_ndvi.csv"), "KE047")
    print(f"[agri] {len(farm_rings)} farm rings ({farm_cells_only} county cells) + "
          f"{len(green_rings)} green rings -> {agri_cells} cells; NDVI years {len(ndvi_ke047)}")

    # ---- walking graph ----------------------------------------------
    g = G.build(os.path.join(C.WORK, "roads_raw.geojson"))
    hsrc = [g.nearest(lat, lon)[0] for lat, lon, *_ in cats["health"]]
    ssrc = [g.nearest(lat, lon)[0] for lat, lon, *_ in cats["school"]]
    print("[dijkstra] health ...")
    hd = g.cell_minutes(g.dijkstra(hsrc), C.NX, C.NY)
    print("[dijkstra] schools ...")
    sd = g.cell_minutes(g.dijkstra(ssrc), C.NX, C.NY)

    # ---- NDVI by county ----------------------------------------------
    import csv as _csv
    nd = {}
    with open(os.path.join(C.RAW, "ken_ndvi.csv")) as f:
        for row in _csv.DictReader(f):
            if row["adm_level"] != "1":
                continue
            nd.setdefault(row["PCODE"], []).append(row)
    latest = {}
    for pc, rows in nd.items():
        rows.sort(key=lambda r: r["date"])
        latest[pc] = rows[-1]
    ndvi_counties = {}
    gj = C.load_json(os.path.join(C.RAW, "ken_admin", "ken_admin1.geojson"))
    for f in gj["features"]:
        p = f["properties"]
        pc = p.get("adm1_srcid")
        if pc not in latest:
            continue
        r = latest[pc]
        ndvi_counties[p["adm1_name"]] = {
            "date": r["date"], "vim": float(r["vim"]), "vim_avg": float(r["vim_avg"]),
            "viq": float(r["viq"]),
        }
    ndvi_date = max(v["date"] for v in ndvi_counties.values())
    print(f"[ndvi] {len(ndvi_counties)} counties, latest {ndvi_date}")

    # ---- assemble lens layers ---------------------------------------
    hd8 = []
    for v in hd:
        hd8.append(NODATA8 if v is None else int(max(0, min(254, round(v)))))
    sd8 = []
    for v in sd:
        sd8.append(NODATA8 if v is None else int(max(0, min(254, round(v)))))

    retail8 = u8_scaled(retail, 0.0, float(retail.max()))
    transport8 = u8_scaled(transport, 0.0, float(transport.max()))
    for a8 in (retail8, transport8):
        a8[~in_county] = 255
    flood8 = np.where(flood_cm > 0, flood_cm, 0).astype(np.uint8)
    flood8[~in_county] = 255

    growth_u16 = u16_scaled(
        [None if math.isnan(a) else max(0.0, (b or 0) - (a or 0))
         for a, b in zip(b2000.ravel(), b2020.ravel())], 1.0)
    pop_u16 = u16_scaled(pop.ravel(), 1.0)
    bld_u16 = u16_scaled([float(x) for x in bcount.ravel()], 1.0)
    # Outside the county there is no data, not "zero people / zero buildings".
    pop_u16[~in_county] = NODATA16
    bld_u16[~in_county] = NODATA16

    # ---- vectors -----------------------------------------------------
    def feat_lines(classes, tol):
        gj = C.load_json(os.path.join(C.WORK, "roads_raw.geojson"))
        out = []
        for f in gj["features"]:
            p = f["properties"]
            if p.get("highway") not in classes:
                continue
            geom = f["geometry"]
            if geom["type"] != "LineString":
                continue
            pts = C.simplify_line([(x, y) for x, y in geom["coordinates"]], tol)
            if len(pts) < 2:
                continue
            out.append({"c": p["highway"], "n": p.get("name"), "p":
                        [[round(x, 5), round(y, 5)] for x, y in pts]})
        return out

    major = feat_lines({"motorway", "trunk", "primary", "secondary", "tertiary",
                        "motorway_link", "trunk_link", "primary_link"}, 0.00025)
    print(f"[roads] major {len(major)} (minor roads omitted to stay under 1 MB)")

    def area_layer(path):
        gj = C.load_json(path)
        out = []
        for f in gj["features"]:
            geom = f["geometry"]
            polys = geom["coordinates"] if geom["type"] == "MultiPolygon" else [geom["coordinates"]]
            rings = []
            for poly in polys:
                ring = C.simplify_line([tuple(x) for x in poly[0]], 0.0003)
                if len(ring) >= 4:
                    rings.append([[round(x, 5), round(y, 5)] for x, y in ring])
            if rings:
                out.append(rings)
        return out

    water = area_layer(os.path.join(C.WORK, "water_raw.geojson"))
    green = area_layer(os.path.join(C.WORK, "green_raw.geojson"))
    subs = C.load_json(os.path.join(C.WORK, "subcounties.geojson"))["features"]

    # ---- write --------------------------------------------------------
    data = {
        "grid": {"S": C.S, "W": C.W, "N": C.N, "E": C.E, "nx": C.NX, "ny": C.NY,
                 "dlat": round(C.DLAT, 10), "dlon": round(C.DLON, 10),
                 "cell_m": C.CELL_M, "cell_km2": round(C.cell_area_km2(), 5),
                 "cells_in_county": int(in_county.sum())},
        "sources": SOURCES,
        "stats": {
            "shops": counts["shop"], "health": counts["health"], "schools": counts["school"],
            "transport": counts["transport"], "markets": counts["market"],
            "buildings": int(bcount.sum()),
            "population": round(float(pop.sum())),
            "flood_cells": exposed_cells, "flood_pop": round(exposed_pop),
            "flood_buildings": bld_flood,
            "built_2000_m2": round(float(np.nansum(b2000))),
            "built_2020_m2": round(float(np.nansum(b2020))),
            "ndvi_date": ndvi_date, "ndvi_counties": len(ndvi_counties),
            "farm_cells": agri_cells, "farm_rings": len(farm_rings),
            "farm_only_cells": farm_cells_only,
        },
        "ndvi": ndvi_counties,
        "ndvi_series": ndvi_ke047,
        "non_walkable": sorted(G.NON_WALKABLE),
        "county": [[round(x, 5), round(y, 5)] for x, y in
                   C.simplify_line([tuple(x) for x in
                                    _outer(county.geom)], 0.0006)],
        "subcounties": subs,
        "roads_major": major,
        "water": water, "green": green,
        "health_pts": [[round(la, 5), round(lo, 5), n, t] for la, lo, n, t in cats["health"]],
        "school_pts": [[round(la, 5), round(lo, 5), n, t] for la, lo, n, t in cats["school"]],
    }
    lenses = {
        "retail": {"enc": "u8", "b64": b64(retail8),
                   "legend": "Shop density (mapped shops per cell, smoothed)", "scale": [0, 100]},
        "transport": {"enc": "u8", "b64": b64(transport8),
                      "legend": "Matatu stop / stage density", "scale": [0, 100]},
        "health": {"enc": "u8", "b64": b64(np.array(hd8, dtype=np.uint8)),
                   "legend": "Walk minutes to nearest mapped clinic, pharmacy or hospital", "scale": [0, 180], "nodata": 255},
        "schools": {"enc": "u8", "b64": b64(np.array(sd8, dtype=np.uint8)),
                    "legend": "Walk minutes to nearest mapped school", "scale": [0, 180], "nodata": 255},
        "floods": {"enc": "u8", "b64": b64(flood8),
                   "legend": "Modelled river-flood depth, 1-in-100-year (cm)", "scale": [0, 200], "nodata": 255},
        "agriculture": {"enc": "u8", "b64": b64(agri8),
                        "legend": "Mapped farm or green land cover (percent of the cell inside an agricultural, park, forest or grassland polygon)",
                        "scale": [0, 100], "nodata": 255},
        "growth": {"enc": "u16", "b64": b64(growth_u16),
                   "legend": "New built-up surface 2000 -> 2020 (m2 per cell)", "scale": [0, 30000], "nodata": 65535},
        "population": {"enc": "u16", "b64": b64(pop_u16),
                       "legend": "Modelled residents per cell (WorldPop 2020)", "scale": [0, 2500], "nodata": 65535},
        "buildings": {"enc": "u16", "b64": b64(bld_u16),
                      "legend": "Mapped buildings per cell (OpenStreetMap)", "scale": [0, 400], "nodata": 65535},
    }
    # per-lens non-null cell counts (acceptance: bake prints these)
    for name, spec in lenses.items():
        raw = base64.b64decode(spec["b64"])
        arr = np.frombuffer(raw, dtype="<u2" if spec["enc"] == "u16" else np.uint8)
        nd = spec.get("nodata", NODATA16 if spec["enc"] == "u16" else 255)
        print(f"[lens] {name:11s} non-null {int((arr != nd).sum()):6d} / {C.NCELL}"
              f"  max {int(arr[arr != nd].max()) if (arr != nd).any() else 0}")

    out = "window.GRID_DATA=" + json.dumps(data, separators=(",", ":"), ensure_ascii=False) + ";\n"
    with open(os.path.join(C.SITE, "data", "meta.js"), "w") as f:
        f.write(out)
    out2 = "window.LENS_DATA=" + json.dumps(lenses, separators=(",", ":")) + ";\n"
    with open(os.path.join(C.SITE, "data", "lens-data.js"), "w") as f:
        f.write(out2)
    for p in ("meta.js", "lens-data.js"):
        s = os.path.getsize(os.path.join(C.SITE, "data", p))
        print(f"[write] {p}: {s:,} bytes {'OK' if s < 1048576 else 'OVER 1MB'}")
    if stamp:
        stamp_assets()
    print("[done]")


def stamp_assets():
    """Rewrite ?v=<hash> on every local asset in index.html.

    The site is served as plain static files with a long-lived browser cache, so
    an edited css/js file can otherwise be shadowed by the copy already on the
    visitor's disk — the talk would run against code that no longer exists. The
    hash covers exactly the files the page loads, so it only changes when one of
    them actually changes.
    """
    pages = ["index.html"]
    assets = []
    for root, _dirs, files in os.walk(C.SITE):
        if any(part.startswith(".") for part in os.path.relpath(root, C.SITE).split(os.sep)):
            continue
        for f in sorted(files):
            rel = os.path.relpath(os.path.join(root, f), C.SITE).replace(os.sep, "/")
            if rel.startswith(("css/", "js/", "data/")) and f.endswith((".css", ".js")):
                assets.append(rel)
    h = hashlib.sha256()
    for rel in sorted(assets):
        with open(os.path.join(C.SITE, rel), "rb") as f:
            h.update(rel.encode() + b"\0" + f.read() + b"\0")
    ver = h.hexdigest()[:10]
    for page in pages:
        path = os.path.join(C.SITE, page)
        if not os.path.exists(path):
            continue
        with open(path) as f:
            html = f.read()
        new, n = re.subn(r'((?:src|href)="(?:css|js|data)/[^"?]+)(?:\?v=[^"]*)?(")',
                         lambda m: f"{m.group(1)}?v={ver}{m.group(2)}", html)
        if n and new != html:
            with open(path, "w") as f:
                f.write(new)
        print(f"[stamp] {page}: v={ver} on {n} assets")


def _outer(geom):
    """Return the largest outer ring of the county MultiPolygon."""
    polys = geom["coordinates"] if geom["type"] == "MultiPolygon" else [geom["coordinates"]]
    best, best_len = None, -1
    for poly in polys:
        r = poly[0]
        if len(r) > best_len:
            best, best_len = r, len(r)
    return best


if __name__ == "__main__":
    ap = argparse.ArgumentParser(
        description="Bake the county-wide grid, lens layers and stats into "
                    "site/data/meta.js and site/data/lens-data.js, then stamp "
                    "the asset version hash into site/index.html.")
    ap.add_argument("--no-stamp", action="store_true",
                    help="skip the ?v= asset-hash rewrite on index.html")
    a = ap.parse_args()
    main(stamp=not a.no_stamp)
