"""Baut daten/lawinenregionen.json aus den EAWS-Mikroregionen (regions.avalanches.org).
Die Originaldateien erlauben keinen Browser-Abruf (kein CORS) und sind groß,
deshalb werden sie hier einmal vereinfacht und mit der App ausgeliefert.
Aufruf:  python3 werkzeuge/lawinenregionen_bauen.py   (im Ordner Sportwetter)
"""
import json, urllib.request, math, pathlib

GEBIETE = ["AT-02", "AT-03", "AT-04", "AT-05", "AT-06", "AT-07", "AT-08", "DE-BY", "IT-32-BZ"]
URL = "https://regions.avalanches.org/micro-regions/{}_micro-regions.geojson.json"
TOLERANZ = 0.002  # Grad, ca. 150–200 m

def rdp(pkte, eps):
    if len(pkte) < 3:
        return pkte
    (x1, y1), (x2, y2) = pkte[0], pkte[-1]
    dx, dy = x2 - x1, y2 - y1
    n = math.hypot(dx, dy) or 1e-12
    dmax, idx = 0, 0
    for i in range(1, len(pkte) - 1):
        x0, y0 = pkte[i]
        d = abs(dy * x0 - dx * y0 + x2 * y1 - y2 * x1) / n if n > 1e-12 else math.hypot(x0 - x1, y0 - y1)
        if d > dmax:
            dmax, idx = d, i
    if dmax > eps:
        return rdp(pkte[:idx + 1], eps)[:-1] + rdp(pkte[idx:], eps)
    return [pkte[0], pkte[-1]]

aus = {}
for g in GEBIETE:
    with urllib.request.urlopen(URL.format(g)) as r:
        d = json.load(r)
    for f in d["features"]:
        rid = f["properties"]["id"]
        geo = f["geometry"]
        polys = geo["coordinates"] if geo["type"] == "MultiPolygon" else [geo["coordinates"]]
        ringe = []
        for poly in polys:
            ring = [(round(p[0], 4), round(p[1], 4)) for p in poly[0]]  # nur Außenring
            ring = rdp(ring, TOLERANZ)
            if len(ring) >= 4:
                ringe.append([[round(x, 3), round(y, 3)] for x, y in ring])
        if not ringe:
            continue
        xs = [p[0] for r in ringe for p in r]; ys = [p[1] for r in ringe for p in r]
        aus[rid] = {"b": [min(xs), min(ys), max(xs), max(ys)], "p": ringe}

ziel = pathlib.Path(__file__).resolve().parent.parent / "daten" / "lawinenregionen.json"
ziel.parent.mkdir(exist_ok=True)
ziel.write_text(json.dumps({"Sportwetter": "EAWS-Mikroregionen, vereinfacht", "quelle": "regions.avalanches.org", "regionen": aus}, separators=(",", ":")))
print(len(aus), "Regionen,", ziel.stat().st_size // 1024, "KB ->", ziel)
