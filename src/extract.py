"""Extract Nairobi layers from the Geofabrik Kenya extract with GDAL's OSM driver.

Layers produced in data/work/:
  pois.geojson        points: shops, health, schools, transport, civic
  roads.geojson       lines: highway=* (display + walking graph)
  water_raw.geojson   multipolygons: natural=water
  green_raw.geojson   multipolygons: parks, forest, grass, recreation
  farm_raw.geojson    multipolygons: farmland, orchards, nurseries, greenhouses
  buildings_raw.geojson multipolygons: building=* (centroids derived in bake; the CSV
                      driver's GEOMETRY=AS_XY silently drops non-point geometry, and a
                      PostGIS round-trip adds a server dependency this pipeline hasn't)
  subcounties.geojson the 17 Nairobi sub-counties from COD-AB

Usage: python3 src/extract.py [--only pois,roads,...]
  --only  comma-separated subset of layers to re-extract (default: all)
Runs the whole extraction by default; it takes several minutes and rewrites
data/work/*.geojson in place.
"""
import argparse
import csv
import os
import subprocess
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)).replace('/src','/pipeline'))
import common as C

PBF = os.path.join(C.RAW, "kenya.osm.pbf")
SPAT = f"{C.W} {C.S} {C.E} {C.N}"

POI_WHERE = (
    "highway = 'bus_stop' OR barrier = 'gate' OR man_made IS NOT NULL OR place IS NOT NULL "
    "OR other_tags LIKE '%\"shop\"=>%' OR other_tags LIKE '%\"amenity\"=>%' "
    "OR other_tags LIKE '%\"public_transport\"=>%' OR other_tags LIKE '%\"office\"=>%' "
    "OR other_tags LIKE '%\"railway\"=>%'"
)


def ogr(args, label):
    # GeoJSON driver can't DeleteLayer; remove destination first
    out_idx = next((i for i, a in enumerate(args) if a.endswith(".geojson") and "=" not in a), None)
    if out_idx is not None:
        try:
            os.remove(args[out_idx])
        except FileNotFoundError:
            pass
    cmd = ["ogr2ogr", "-q", "-overwrite", "-skipfailures"] + args
    print(f"[{label}] {' '.join(cmd[-6:])}")
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode != 0:
        print(f"  FAILED rc={r.returncode}: {r.stderr[-800:]}")
        return False
    return True


LAYERS = {
    "pois": lambda: ogr(
        ["-f", "GeoJSON", os.path.join(C.WORK, "pois_raw.geojson"), PBF, "points",
         "-spat"] + SPAT.split() + ["-where", POI_WHERE],
        "pois",
    ),
    "roads": lambda: ogr(
        ["-f", "GeoJSON", os.path.join(C.WORK, "roads_raw.geojson"), PBF, "lines",
         "-spat"] + SPAT.split() + ["-where", "highway IS NOT NULL", "-simplify", "0.00002"],
        "roads",
    ),
    "water": lambda: ogr(
        ["-f", "GeoJSON", os.path.join(C.WORK, "water_raw.geojson"), PBF, "multipolygons",
         "-spat"] + SPAT.split() + ["-where", "natural = 'water'", "-simplify", "0.00005"],
        "water",
    ),
    "green": lambda: ogr(
        ["-f", "GeoJSON", os.path.join(C.WORK, "green_raw.geojson"), PBF, "multipolygons",
         "-spat"] + SPAT.split() + ["-where",
         "leisure = 'park' OR landuse IN ('forest','grass','recreation_ground','meadow') "
         "OR natural IN ('wood','scrub')"],
        "green",
    ),
    "farm": lambda: ogr(
        ["-f", "GeoJSON", os.path.join(C.WORK, "farm_raw.geojson"), PBF, "multipolygons",
         "-spat"] + SPAT.split() + ["-where",
         "landuse IN ('farmland','farm','farmyard','orchard','plant_nursery',"
         "'greenhouse_horticulture','aquaculture') OR natural = 'grassland'"],
        "farm",
    ),
    "buildings": lambda: ogr(
        ["-f", "GeoJSON", os.path.join(C.WORK, "buildings_raw.geojson"), PBF, "multipolygons",
         "-spat"] + SPAT.split() + ["-where", "building IS NOT NULL", "-simplify", "0.00002"],
        "buildings",
    ),
    "subcounties": None,   # bound below, once subcounties() is defined
}

def run(only=None):
    os.makedirs(C.WORK, exist_ok=True)
    names = list(LAYERS) if not only else only
    for name in names:
        if name not in LAYERS:
            sys.exit(f"unknown layer {name!r}; choose from {', '.join(LAYERS)}")
        LAYERS[name]()


def subcounties():
    gj = C.load_json(os.path.join(C.RAW, "ken_admin", "ken_admin2.geojson"))
    out = []
    for f in gj["features"]:
        p = f["properties"]
        if p.get("adm1_pcode") != "KEN.047":
            continue
        geom = f["geometry"]
        polys = geom["coordinates"] if geom["type"] == "MultiPolygon" else [geom["coordinates"]]
        rings = []
        for poly in polys:
            ring = C.simplify_line([tuple(x) for x in poly[0]], 0.0004)
            rings.append([[round(x, 5), round(y, 5)] for x, y in ring])
        out.append({"type": "Feature",
                    "properties": {"name": p["adm2_name"], "pcode": p["adm2_pcode"],
                                   "area_km2": round(p["area_sqkm"], 1)},
                    "geometry": {"type": "MultiPolygon",
                                 "coordinates": [[r] for r in rings]}})
    C.dump_json({"type": "FeatureCollection", "features": out},
                os.path.join(C.WORK, "subcounties.geojson"))
    print(f"[subcounties] {len(out)} features")

LAYERS["subcounties"] = subcounties


if __name__ == "__main__":
    ap = argparse.ArgumentParser(
        description="Extract Nairobi layers from the Geofabrik Kenya extract "
                    "with GDAL's OSM driver. Writes data/work/*.geojson.")
    ap.add_argument("--only", default=None,
                    help="comma-separated subset of layers: " + ",".join(LAYERS))
    a = ap.parse_args()
    only = [s.strip() for s in a.only.split(",") if s.strip()] if a.only else None
    run(only)
