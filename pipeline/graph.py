"""Walking network from OSM lines + multi-source Dijkstra (stdlib only)."""
import heapq
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common as C

WALK_M_PER_MIN = 80.0  # 4.8 km/h
NON_WALKABLE = {
    "motorway", "motorway_link", "construction", "proposed", "raceway",
    "bus_guideway", "abandoned", "disused",
}


class WalkGraph:
    def __init__(self):
        self.n = 0
        self.ids = {}
        self.adj = []      # list of list[(node, metres)]
        self.lat = []
        self.lon = []
        self.bucket = {}   # spatial hash -> [node]

    def node(self, lat, lon):
        key = (round(lat, 6), round(lon, 6))
        i = self.ids.get(key)
        if i is None:
            i = self.n
            self.ids[key] = i
            self.n += 1
            self.adj.append([])
            self.lat.append(lat)
            self.lon.append(lon)
            b = (int(lat / 0.004), int(lon / 0.004))
            self.bucket.setdefault(b, []).append(i)
        return i

    def edge(self, a, b, metres):
        if a == b:
            return
        self.adj[a].append((b, metres))
        self.adj[b].append((a, metres))

    def nearest(self, lat, lon):
        b = (int(lat / 0.004), int(lon / 0.004))
        best, bd = None, 1e18
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                for i in self.bucket.get((b[0] + dy, b[1] + dx), ()):
                    d = C.dist_m(lat, lon, self.lat[i], self.lon[i])
                    if d < bd:
                        best, bd = i, d
        return best, bd

    def dijkstra(self, sources, max_minutes=180.0):
        """Multi-source shortest path in minutes; returns list[float] (inf = unreachable)."""
        INF = float("inf")
        dist = [INF] * self.n
        pq = []
        for s in sources:
            if s is None:
                continue
            if dist[s] > 0.0:
                dist[s] = 0.0
                pq.append((0.0, s))
        heapq.heapify(pq)
        cap = max_minutes
        while pq:
            d, u = heapq.heappop(pq)
            if d > dist[u]:
                continue
            if d > cap:
                break
            for v, m in self.adj[u]:
                nd = d + m / WALK_M_PER_MIN
                if nd < dist[v] and nd <= cap:
                    dist[v] = nd
                    heapq.heappush(pq, (nd, v))
        return dist

    def cell_minutes(self, dist, nx, ny):
        """Nearest-node minutes per grid cell, sampled at the cell centre."""
        out = [None] * (nx * ny)
        for iy in range(ny):
            lat = C.S + (iy + 0.5) * C.DLAT
            for ix in range(nx):
                lon = C.W + (ix + 0.5) * C.DLON
                n, _ = self.nearest(lat, lon)
                if n is None:
                    continue
                d = dist[n]
                out[iy * nx + ix] = None if d == float("inf") else d
        return out


def build(lines_path):
    gj = C.load_json(lines_path)
    g = WalkGraph()
    kept = 0
    for f in gj["features"]:
        p = f["properties"]
        hw = p.get("highway")
        if not hw or hw in NON_WALKABLE:
            continue
        geom = f["geometry"]
        if geom["type"] == "LineString":
            parts = [geom["coordinates"]]
        elif geom["type"] == "MultiLineString":
            parts = geom["coordinates"]
        else:
            continue
        for pts in parts:
            prev = None
            for lon, lat in pts:
                n = g.node(lat, lon)
                if prev is not None:
                    g.edge(prev, n, C.dist_m(g.lat[prev], g.lon[prev], lat, lon))
                prev = n
            kept += 1
    print(f"[graph] {kept} walkable ways, {g.n} nodes")
    return g
