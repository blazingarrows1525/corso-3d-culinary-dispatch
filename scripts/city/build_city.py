"""Build the compact Lower Manhattan dataset the 3D map and router use.

Inputs (downloaded, not committed): NYC OTI Building Footprints (NYC Open Data 5zhs-2jue),
NYC borough boundaries (gthc-hcne), NYC Parks properties (enfh-gkve) and OpenStreetMap streets (Overpass, ODbL).
Outputs: buildings.bin (gzip), streets.json, shore.json, parks.json.

Usage: python -I scripts/city/build_city.py <raw_dir> <osm_streets.json> <out_dir>
Building units are 1/8 m east/north of ORIGIN (heights in decimetres); streets use decimetres.
"""
import gzip, json, math, struct, sys
import numpy as np

raw, osm, out = sys.argv[1:4]
LAT0, LNG0 = 40.7350, -73.9965
KY = 111_132.0
KX = 111_320.0 * math.cos(math.radians(LAT0))

def xy(lng, lat): return ((lng - LNG0) * KX, (lat - LAT0) * KY)

def dp(p, tol):
    """Douglas-Peucker on an open polyline."""
    if len(p) < 3: return p
    a, b = np.array(p[0]), np.array(p[-1]); d = b - a; L = math.hypot(*d)
    q = np.array(p[1:-1]) - a
    dist = np.abs(d[0] * q[:, 1] - d[1] * q[:, 0]) / L if L > 1e-6 else np.hypot(q[:, 0], q[:, 1])
    i = int(dist.argmax())
    if dist[i] <= tol: return [p[0], p[-1]]
    return dp(p[: i + 2], tol)[:-1] + dp(p[i + 1 :], tol)

def ring(p, tol):
    if p[0] == p[-1]: p = p[:-1]
    if len(p) < 3: return []
    far = max(range(len(p)), key=lambda i: (p[i][0] - p[0][0]) ** 2 + (p[i][1] - p[0][1]) ** 2)
    return dp(p[: far + 1], tol)[:-1] + dp(p[far:] + [p[0]], tol)[:-1]

def area(p): return 0.5 * sum(p[i - 1][0] * p[i][1] - p[i][0] * p[i - 1][1] for i in range(len(p)))

# --- buildings -------------------------------------------------------------
seen, B = set(), []
for k in (1, 2, 3):
    for b in json.load(open(f"{raw}/b{k}.json", encoding="utf-8")):
        try: h = float(b.get("height_roof") or 0) * 0.3048
        except ValueError: continue
        if h < 3: continue
        for poly in b["the_geom"]["coordinates"]:
            pts = [xy(*c) for c in poly[0]]; key = (round(pts[0][0], 1), round(pts[0][1], 1), round(h))
            if key in seen: continue
            seen.add(key); r = ring(pts, 0.9)
            if len(r) < 3 or len(r) > 250: continue
            a = area(r)
            if abs(a) < 28: continue
            if a < 0: r = r[::-1]
            B.append((h, r))
B.sort(key=lambda b: (int(b[1][0][0] // 250), int(b[1][0][1] // 250)))
counts = bytes(len(r) for _, r in B)
heights = np.array([round(h * 10) for h, _ in B], "<u2").tobytes()
q = np.array([[round(x * 8), round(y * 8)] for _, r in B for x, y in r], np.int32)
assert np.abs(q).max() < 32767, np.abs(q).max()
d = np.diff(q, axis=0, prepend=np.zeros((1, 2), np.int32))
wrap = ((d + 32768) % 65536 - 32768).astype("<i2")
blob = struct.pack("<4sII", b"CTY1", len(B), len(q)) + counts + b"\0" * (-len(counts) % 4) + heights + b"\0" * (-len(heights) % 4) + wrap[:, 0].tobytes() + b"\0" * (-len(q) * 2 % 4) + wrap[:, 1].tobytes()
open(f"{out}/buildings.bin", "wb").write(gzip.compress(blob, 9, mtime=0))
print("buildings", len(B), "verts", len(q), "raw", len(blob), "gz", len(gzip.compress(blob, 9)), "tallest", max(h for h, _ in B))

# --- streets ---------------------------------------------------------------
els = json.load(open(osm, encoding="utf-8"))["elements"]
pos = {e["id"]: xy(e["lon"], e["lat"]) for e in els if e["type"] == "node"}
ways = [e for e in els if e["type"] == "way"]
RANK = {"trunk": 4, "primary": 4, "primary_link": 3, "secondary": 3, "secondary_link": 3, "tertiary": 2}
use = {}
for w in ways:
    for i, n in enumerate(w["nodes"]): use[n] = use.get(n, 0) + (2 if i in (0, len(w["nodes"]) - 1) else 1)
inb = lambda p: -2100 < p[0] < 2600 and -3900 < p[1] < 3400
idx, nodes, names, nidx, edges = {}, [], [""], {"": 0}, []
def nid(p):
    k = (round(p[0] * 10), round(p[1] * 10))
    if k not in idx: idx[k] = len(nodes); nodes.append(k)
    return idx[k]
for w in ways:
    t = w["tags"]; nm = t.get("name", "")
    if nm not in nidx: nidx[nm] = len(names); names.append(nm)
    one = {"yes": 1, "-1": -1}.get(t.get("oneway"), 0)
    if t.get("oneway:bicycle") == "no" or t.get("cycleway:left") == "opposite_lane": one = 0
    seg = []
    for n in w["nodes"]:
        p = pos.get(n)
        if p is None or not inb(p): seg = []; continue
        seg.append(p)
        if len(seg) > 1 and use[n] > 1:
            s = dp(seg, 1.5)
            if one == -1: s = s[::-1]
            for a, b in zip(s, s[1:]):
                i, j = nid(a), nid(b)
                if i != j: edges.append((i, j, RANK.get(t["highway"], 1), 1 if one else 0, nidx[nm]))
            seg = [p]
# keep the largest weakly connected component so every route can be solved
par = list(range(len(nodes)))
def f(a):
    while par[a] != a: par[a] = par[par[a]]; a = par[a]
    return a
for e in edges: par[f(e[0])] = f(e[1])
from collections import Counter
root = Counter(f(i) for i in range(len(nodes))).most_common(1)[0][0]
keep = [i for i in range(len(nodes)) if f(i) == root]; m = {o: n for n, o in enumerate(keep)}
edges = [(m[a], m[b], c, o, n) for a, b, c, o, n in edges if a in m and b in m]
doc = {"origin": [LAT0, LNG0], "kx": round(KX, 3), "ky": KY, "names": names, "nodes": [v for i in keep for v in nodes[i]], "edges": [v for e in edges for v in e]}
json.dump(doc, open(f"{out}/streets.json", "w", encoding="utf-8"), separators=(",", ":"), ensure_ascii=False)
print("streets nodes", len(keep), "edges", len(edges), "names", len(names), "bytes", len(json.dumps(doc, separators=(",", ":"))))

# --- shoreline -------------------------------------------------------------
man = next(b for b in json.load(open(f"{raw}/boro_gthc-hcne.json", encoding="utf-8")) if b["boroname"] == "Manhattan")
R = max((p[0] for p in man["the_geom"]["coordinates"]), key=len)
P = [xy(*c) for c in R]
def clip(p, ax, lim, keepgt):
    o = []
    for i in range(len(p)):
        a, b = p[i - 1], p[i]; ia, ib = ((a[ax] > lim) == keepgt), ((b[ax] > lim) == keepgt)
        if ia != ib:
            t = (lim - a[ax]) / (b[ax] - a[ax]); o.append((a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])))
        if ib: o.append(b)
    return o
for ax, lim, gt in ((0, -4000, True), (0, 5000, False), (1, -5000, True), (1, 5200, False)): P = clip(P, ax, lim, gt)
P = ring(P, 2.0); json.dump([round(v, 1) for p in P for v in p], open(f"{out}/shore.json", "w"), separators=(",", ":")); print("shore", len(P))

# --- parks -----------------------------------------------------------------
parks = []
for p in json.load(open(f"{raw}/parks.json", encoding="utf-8")):
    if float(p.get("acres") or 0) < 0.35: continue
    for poly in p["multipolygon"]["coordinates"]:
        r = [xy(*c) for c in poly[0]]
        if not any(inb(q) for q in r): continue
        r = ring(r, 2.5)
        if len(r) >= 3 and abs(area(r)) > 900: parks.append({"name": p.get("signname", ""), "ring": [round(v) for q in (r if area(r) > 0 else r[::-1]) for v in q]})
json.dump(parks, open(f"{out}/parks.json", "w", encoding="utf-8"), separators=(",", ":"), ensure_ascii=False); print("parks", len(parks), [p["name"] for p in parks][:12])
