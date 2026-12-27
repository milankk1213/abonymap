import random, networkx as nx
from solver import best

def grid(n, p, seed):
    r, edges = random.Random(seed), []
    for i, (a, b) in enumerate(nx.grid_2d_graph(n, n).edges()):
        edges.append(dict(id=str(i), u=str(a), v=str(b), len=r.randint(50, 200), oneway=r.random() < p))
    return dict(edges=edges)

for seed in range(30):
    net, closed = grid(5, .15 if seed % 2 else 0, seed), seed % 3 > 0
    E = {e["id"]: e for e in net["edges"]}
    seen = [str(i) for i in range(0, 40, 2)] if seed % 5 == 0 else []
    s = "(0, 0)"; r = best(net, s, seen, closed); st = r["steps"]
    need = set(E) - set(seen) - set(r["unreachable"])
    assert need <= {x[0] for x in st}, seed
    assert not st or st[0][1] == s
    assert all(a[2] == b[1] for a, b in zip(st, st[1:]))
    assert not (closed and st) or st[-1][2] == s
    for i, u, v in st:
        assert (u, v) == (E[i]["u"], E[i]["v"]) or (not E[i]["oneway"] and (v, u) == (E[i]["u"], E[i]["v"]))
print("30 teszteset rendben")
