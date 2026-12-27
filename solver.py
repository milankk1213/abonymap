"""Vegyes / vidéki kínai postás heurisztika. CPython és Pyodide alatt is fut."""
import json, networkx as nx
T = "_T"

def solve(net, start, visited=(), closed=True, match=True):
    H = nx.DiGraph()
    for e in net["edges"]:
        for u, v in [(e["u"], e["v"])] + ([] if e["oneway"] else [(e["v"], e["u"])]):
            if not H.has_edge(u, v) or e["len"] < H[u][v]["len"]:
                H.add_edge(u, v, len=e["len"], w=round(e["len"]*10), id=e["id"])
    if start not in H: raise ValueError("A kezdőpont nincs az úthálózaton")
    comp = (nx.descendants(H, start) & nx.ancestors(H, start)) | {start}
    H = H.subgraph(comp).copy()
    seen, L = set(visited), {e["id"]: e["len"] for e in net["edges"]}
    req = [e for e in net["edges"] if e["u"] in comp and e["v"] in comp and e["id"] not in seen and e.get("req", True)]
    lost = [e["id"] for e in net["edges"] if not (e["u"] in comp and e["v"] in comp)]
    arcs = [(e["u"], e["v"], e["id"]) for e in req if e["oneway"]]
    two = [(e["u"], e["v"], e["id"]) for e in req if not e["oneway"]]
    full = True
    if match:
        deg = {}
        for e in req:
            for n in (e["u"], e["v"]): deg[n] = deg.get(n, 0) + 1
        odd = [n for n in deg if deg[n] % 2]
        U, K = H.to_undirected(), nx.Graph()
        full = len(odd) <= 120
        for a in odd:
            d = nx.single_source_dijkstra_path_length(U, a, weight="len")
            near = sorted((d[b], b) for b in odd if b != a and b in d)
            for x, b in near if full else near[:10]: K.add_edge(a, b, w=x)
        for a, b in nx.min_weight_matching(K, weight="w"):
            p = nx.shortest_path(U, a, b, weight="len")
            for u, v in zip(p, p[1:]):
                f, r = H.has_edge(u, v), H.has_edge(v, u)
                if f and r: two.append((u, v, H[u][v]["id"]))
                elif f: arcs.append((u, v, H[u][v]["id"]))
                else: arcs.append((v, u, H[v][u]["id"]))
    # kétirányú élek irányítása Euler-bejárással (a páratlan csúcsok egy segédcsúcshoz kötve)
    M = nx.MultiGraph()
    for u, v, i in two: M.add_edge(u, v, id=i)
    for n in [n for n, d in M.degree() if d % 2]: M.add_edge(n, "_D", id=None)
    for c in nx.connected_components(M):
        S = M.subgraph(c)
        for u, v, k in nx.eulerian_circuit(S, keys=True):
            if S[u][v][k]["id"] is not None: arcs.append((u, v, S[u][v][k]["id"]))
    if not req: return dict(steps=[], total=0, required=0, extra=0, optimal=True, unreachable=lost)
    F = H.copy(); F.add_nodes_from(H, demand=0)
    if not closed:
        arcs.append((T, start, None))
        F.add_edges_from(((n, T) for n in H), w=0)
        F.add_node(T, demand=0)
    for u, v, _ in arcs:
        F.nodes[u]["demand"] += 1; F.nodes[v]["demand"] -= 1
    for u, fl in nx.min_cost_flow(F, weight="w").items():
        for v, n in fl.items():
            if n: arcs += [(u, v, None if v == T else H[u][v]["id"])] * n
    # különálló komponensek összekötése oda-vissza úttal
    joined = False
    while True:
        G = nx.Graph([(u, v) for u, v, _ in arcs]); G.add_node(start)
        main = nx.node_connected_component(G, start)
        other = set(G) - main
        if not other: break
        _, paths = nx.multi_source_dijkstra(H, [n for n in main if n != T], weight="len")
        b = min(other, key=lambda n: sum(H[x][y]["len"] for x, y in zip(paths[n], paths[n][1:])))
        for p in (paths[b], nx.shortest_path(H, b, paths[b][0], weight="len")):
            arcs += [(x, y, H[x][y]["id"]) for x, y in zip(p, p[1:])]
        joined = True
    D = nx.MultiDiGraph()
    for u, v, i in arcs: D.add_edge(u, v, id=i)
    circ = list(nx.eulerian_circuit(D, source=start if closed else T, keys=True))
    if not closed: circ = circ[1:-1]
    steps = [[D[u][v][k]["id"], u, v] for u, v, k in circ]
    total, need = sum(L[s[0]] for s in steps), sum(e["len"] for e in req)
    extra = total - need
    opt = extra < 1e-6 or (closed and match and full and not joined and not any(e["oneway"] for e in net["edges"]))
    return dict(steps=steps, total=total, required=need, extra=extra, optimal=opt, unreachable=lost)

def best(net, start, visited=(), closed=True):
    return min((solve(net, start, visited, closed, m) for m in (True, False)), key=lambda r: r["total"])

def best_json(net, start, visited, closed):
    return json.dumps(best(json.loads(net), start, json.loads(visited), closed))
