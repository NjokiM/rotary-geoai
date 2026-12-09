"""Shared grid, geometry and IO helpers. No third-party deps beyond stdlib."""
import json
import math
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "data", "raw")
WORK = os.path.join(ROOT, "data", "work")
SITE = os.path.join(ROOT, "site")

# Nairobi county bbox (COD-AB KE047, KEN.047)
S, W, N, E = -1.4421478, 36.6634750, -1.1579771, 37.1036701

CELL_M = 250.0
M_PER_DEG_LAT = 110574.0
M_PER_DEG_LON = 111320.0 * math.cos(math.radians((S + N) / 2.0))

DLAT = CELL_M / M_PER_DEG_LAT
DLON = CELL_M / M_PER_DEG_LON
NY = int(math.ceil((N - S) / DLAT))
NX = int(math.ceil((E - W) / DLON))
NCELL = NX * NY


def cell_of(lat, lon):
    """Return (ix, iy) or None when outside the grid."""
    ix = int((lon - W) / DLON)
    iy = int((lat - S) / DLAT)
    if 0 <= ix < NX and 0 <= iy < NY:
        return ix, iy
    return None


def cell_idx(lat, lon):
    c = cell_of(lat, lon)
    return None if c is None else c[1] * NX + c[0]


def cell_center(i):
    iy, ix = divmod(i, NX)
    return S + (iy + 0.5) * DLAT, W + (ix + 0.5) * DLON


def cell_area_km2():
    return (DLAT * M_PER_DEG_LAT) * (DLON * M_PER_DEG_LON) / 1e6


def dist_m(lat1, lon1, lat2, lon2):
    """Equirectangular metres - adequate at city scale."""
    dx = (lon2 - lon1) * M_PER_DEG_LON
    dy = (lat2 - lat1) * M_PER_DEG_LAT
    return math.hypot(dx, dy)


def load_json(path):
    with open(path, "r", encoding="utf-8") as f:
        return json.load(f)


def dump_json(obj, path, compact=True):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        if compact:
            json.dump(obj, f, separators=(",", ":"), ensure_ascii=False)
        else:
            json.dump(obj, f, indent=1, ensure_ascii=False)


def walk_coords(geom):
    """Yield every (lon, lat) pair of any GeoJSON geometry."""
    if geom is None:
        return
    t, c = geom["type"], geom["coordinates"]
    if t == "Point":
        yield c
    elif t in ("LineString", "MultiPoint"):
        for p in c:
            yield p
    elif t in ("Polygon", "MultiLineString"):
        for ring in c:
            for p in ring:
                yield p
    elif t == "MultiPolygon":
        for poly in c:
            for ring in poly:
                for p in ring:
                    yield p


def point_in_ring(lon, lat, ring):
    inside = False
    n = len(ring)
    j = n - 1
    for i in range(n):
        xi, yi = ring[i][0], ring[i][1]
        xj, yj = ring[j][0], ring[j][1]
        if ((yi > lat) != (yj > lat)) and (
            lon < (xj - xi) * (lat - yi) / (yj - yi + 1e-18) + xi
        ):
            inside = not inside
        j = i
    return inside


class County:
    """Point-in-polygon test against the Nairobi MultiPolygon."""

    def __init__(self, geojson_path, srcid="KE047"):
        gj = load_json(geojson_path)
        feat = [f for f in gj["features"] if f["properties"]["adm1_srcid"] == srcid][0]
        self.geom = feat["geometry"]
        self.props = feat["properties"]
        self.rings = []
        polys = (
            self.geom["coordinates"]
            if self.geom["type"] == "MultiPolygon"
            else [self.geom["coordinates"]]
        )
        for poly in polys:
            self.rings.append((poly[0], poly[1:]))  # outer, holes

    def contains(self, lon, lat):
        for outer, holes in self.rings:
            if point_in_ring(lon, lat, outer):
                if any(point_in_ring(lon, lat, h) for h in holes):
                    continue
                return True
        return False


def b64_u8(values):
    """Base64 of a uint8 array - 4x smaller than a JSON number list."""
    import base64

    return base64.b64encode(bytes(values)).decode("ascii")


def simplify_line(pts, tol):
    """Douglas-Peucker, iterative."""
    if len(pts) < 3:
        return pts
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        a, b = stack.pop()
        if b <= a + 1:
            continue
        ax, ay = pts[a]
        bx, by = pts[b]
        dx, dy = bx - ax, by - ay
        norm = math.hypot(dx, dy)
        best, bi = -1.0, -1
        for i in range(a + 1, b):
            px, py = pts[i]
            if norm < 1e-12:
                d = math.hypot(px - ax, py - ay)  # degenerate segment: point distance
            else:
                d = abs(dy * (px - ax) - dx * (py - ay)) / norm
            if d > best:
                best, bi = d, i
        if best > tol:
            keep[bi] = True
            stack.append((a, bi))
            stack.append((bi, b))
    return [p for p, k in zip(pts, keep) if k]
