#!/usr/bin/env python3
"""Abony úthálózatának letöltése OSM-ből: data/network.json"""
import json, math, sys, urllib.request, urllib.parse, collections, pathlib
import networkx as nx
types = "trunk|primary|secondary|tertiary|unclassified|residential|living_street|trunk_link|primary_link|secondary_link|tertiary_link"
if "--tracks" in sys.argv: types += "|track"
Q = f'''[out:json][timeout:120];
area["boundary"="administrative"]["admin_level"="8"]["name"="Abony"]->.a;
way(area.a)["highway"~"^({types})$"]["access"!~"^(private|no)$"]["motor_vehicle"!~"^(private|no)$"]["motorcar"!~"^(private|no)$"]["area"!="yes"]->.r;
way(area.a)["landuse"~"^(residential|commercial|retail|industrial)$"]->.l;
.l out geom; .r out body; node(w.r); out skel; node(w.r)(area.a); out ids;'''
req = urllib.request.Request("https://overpass-api.de/api/interpreter",
    urllib.parse.urlencode({"data": Q}).encode(), {"User-Agent": "AbonyStreetExplorer/1.0"})
els = json.load(urllib.request.urlopen(req, timeout=180))["elements"]
ways = [e for e in els if e["type"] == "way" and "geometry" not in e]
zones = [[(p["lat"], p["lon"]) for p in e["geometry"]] for e in els if e["type"] == "way" and "geometry" in e]
pos = {e["id"]: [e["lat"], e["lon"]] for e in els if e["type"] == "node" and "lat" in e}
inside = {e["id"] for e in els if e["type"] == "node" and "lat" not in e}
use = collections.Counter(n for w in ways for n in w["nodes"])

def dist(a, b):
    y = (a[0]-b[0])*111195; x = (a[1]-b[1])*111195*math.cos(math.radians(a[0]))
    return math.hypot(x, y)

nodes, edges = {}, []
for w in ways:
    t, ns, k, seg = w["tags"], w["nodes"], 0, []
    ow = t.get("oneway")
    one = ow in ("yes", "1", "true", "-1") or (ow != "no" and (t.get("junction") == "roundabout" or t["highway"] == "motorway"))
    if ow == "-1": ns = ns[::-1]
    for i, n in enumerate(ns):
        if n in inside: seg.append(n)
        cut = n not in inside or i == len(ns)-1 or use[n] > 1
        if cut and len(seg) > 1:
            pts = [pos[x] for x in seg]
            u, v = str(seg[0]), str(seg[-1])
            nodes[u], nodes[v] = pts[0], pts[-1]
            edges.append(dict(id=f'{w["id"]}-{k}', u=u, v=v, oneway=one, name=t.get("name", "névtelen út"),
                              len=round(sum(map(dist, pts, pts[1:])), 1), pts=pts))
            k += 1
        if cut: seg = [n] if n in inside else []
if not edges: sys.exit("Nincs adat, próbáld újra később.")
def in_town(p):      # beépített területen belül vagy annak 40 m-es környezetében
    xy = lambda q: ((q[1]-p[1])*111195*math.cos(math.radians(p[0])), (q[0]-p[0])*111195)
    for z in zones:
        inside_z = False
        for a, b in zip(z, z[1:] + z[:1]):
            (ax, ay), (bx, by) = xy(a), xy(b)
            dx, dy = bx-ax, by-ay
            t = max(0, min(1, -(ax*dx+ay*dy)/(dx*dx+dy*dy or 1)))
            if math.hypot(ax+t*dx, ay+t*dy) < 40: return True
            if (ay > 0) != (by > 0) and ax - ay*dx/dy > 0: inside_z = not inside_z
        if inside_z: return True
    return False

if "--kulterulet" not in sys.argv:
    T = nx.Graph()
    for e in edges:
        pts, half = e["pts"], e["len"]/2
        for a, b in zip(pts, pts[1:]):
            d = dist(a, b)
            if d >= half: break
            half -= d
        k = min(1, half/(d or 1))
        if in_town([a[0]+k*(b[0]-a[0]), a[1]+k*(b[1]-a[1])]): T.add_edge(e["u"], e["v"])
    if not T: sys.exit("Nem található beépített terület. Futtasd így: python build_data.py --kulterulet")
    town = max(nx.connected_components(T), key=len)   # a szétszórt tanyacsoportok kimaradnak
    for e in edges:
        e["req"] = T.has_edge(e["u"], e["v"]) and e["u"] in town
    r = [e for e in edges if e["req"]]
    print(f'Belterület: {len(r)} szakasz, {sum(e["len"] for e in r)/1000:.1f} km')
pathlib.Path("data").mkdir(exist_ok=True)
json.dump(dict(nodes=nodes, edges=edges), open("data/network.json", "w"), ensure_ascii=False)
G = nx.DiGraph()
for e in edges:
    G.add_edge(e["u"], e["v"])
    if not e["oneway"]: G.add_edge(e["v"], e["u"])
cs = sorted(map(len, nx.strongly_connected_components(G)), reverse=True)
print(f'{len(edges)} szakasz, {sum(e["len"] for e in edges)/1000:.1f} km; összefüggő részek (csúcs): {cs[:10]}')
