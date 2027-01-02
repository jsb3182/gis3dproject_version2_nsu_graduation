"""천안시 공개 격자에서 20분 내 접근 가능한 OSM 보행망을 경사·신호와 함께 묶는다."""
from collections import Counter
import json
from math import dist

from ..cheonan import project, inverse
from ..routes import split_graph
from ..shelters import ROOT, PUBLIC, write_json
from . import grid_data, extent
from .network import read_osm, junctions, ACCESS
from .building_routes import distances
from .city_population import city_index
from .terrain import Terrain, dem, effort, NOTICE, SPEEDS

BASE = ROOT/'.tmp/atlas-city'
WALK = ROOT/'.tmp/atlas-walk'


def crossing_nodes(source):
    import osmium as osm
    w, s, e, n = extent()
    data = osm.FileProcessor(str(source)).with_filter(osm.filter.EntityFilter(osm.osm.NODE))
    data = data.with_filter(osm.filter.KeyFilter('highway', 'crossing'))
    result = {}
    for node in data:
        if not node.location.valid() or not (w < node.lon < e and s < node.lat < n):
            continue
        tag = node.tags.get('highway')
        if tag == 'traffic_signals' or node.tags.get('crossing') == 'traffic_signals':
            result[node.id] = 2
        elif tag == 'crossing':
            result[node.id] = 1
    return result


def stair_links(cache):
    from itertools import pairwise
    stairs = set()
    with cache.open(encoding='utf8') as stream:
        next(stream)
        for line in stream:
            if '"steps"' in line:
                _, tags, points = json.loads(line)
                if tags.get('highway') == 'steps':
                    stairs.update(tuple(sorted((a[0], b[0]))) for a, b in pairwise(points))
    return stairs


def build():
    grid = grid_data()
    areas, squares = city_index(grid)
    cache = WALK/'walk.jsonl'
    controls = crossing_nodes(WALK/'korea.osm.pbf')
    stairs = stair_links(cache)
    print('교차점 표지·계단', len(controls), len(stairs))
    day, stats, edges, _ = read_osm(cache, areas, squares)
    demand = json.loads((BASE/'demand.json').read_bytes())
    cells = demand['cells']
    sites = [dict(id=r['id'], name=r['name'], lon=r['lon'], lat=r['lat'], capacity=r['capacity'])
             for r in json.loads((PUBLIC/'shelters.json').read_bytes()) if r['region'] in grid['codes']]
    all_points = cells+sites
    points = [project(c['lon'], c['lat']) for c in all_points]
    graph, snaps = split_graph(edges, points)
    stair_ids = {i for i, pair in enumerate(edges) if pair in stairs}
    del edges
    terrain = Terrain(dem(ROOT/'.tmp/atlas-relief'))
    terrain.fill(points)
    starts = []
    for i, (c, xy) in enumerate(zip(all_points, points)):
        c.update(node=-1, access=0)
        if xy not in snaps:
            continue
        node = snaps[xy]
        target = graph[node][0][2][0]
        length = dist(xy, target)
        if length > ACCESS:
            continue
        terrain.fill([target])
        dz = terrain.z[target]-terrain.z[xy]
        c.update(node=node, access=round(effort(length, dz if i < len(cells) else -dz), 2))
        if i < len(cells):
            starts.append((node, 0))
    # 20분 평지 이동 한계 밖의 노드는 어떤 선택에서도 이용되지 않는다.
    reachable = distances(graph, starts, limit=1200*max(SPEEDS)+5)
    graph = {u: [arc for arc in arcs if arc[0] in reachable] for u, arcs in graph.items() if u in reachable}
    ids = {u: i for i, u in enumerate(u for u in graph if graph[u])}
    for c in all_points:
        c['node'] = ids.get(c['node'], -1)
    shelters = dict(zip((s['id'] for s in sites), points[len(cells):]))
    options = junctions(graph, areas, shelters)
    # 250m 칸마다 중심에 가까운 교차점 한 곳을 남긴다.
    best = {}
    for u, (code, (x, y)) in options.items():
        key = (int(x//250), int(y//250))
        score = (x % 250 - 125)**2+(y % 250 - 125)**2
        best[key] = min(best.get(key, (float('inf'),)), (score, u, code))
    terrain.weigh(graph)
    coords = [graph[u][0][2][0] for u in ids]
    lons, lats = inverse(*zip(*coords))
    lnglat = [(round(x, 6), round(y, 6)) for x, y in zip(lons, lats)]
    nodes = []
    links = []
    flags = Counter()
    for u, i in ids.items():
        x, y = lnglat[i]
        nodes.extend([round((x-127)*1e6), round((y-36)*1e6)])
        if u in controls:
            flags[controls[u]] += 1
        for v, cost, shape in graph[u]:
            if ids[v] < i:
                continue
            reverse = next(weight for other, weight, _ in graph[v] if other == u)
            step = (any(t[0] in stair_ids for t in (u, v) if isinstance(t, tuple))
                    if isinstance(u, tuple) or isinstance(v, tuple) else (min(u, v), max(u, v)) in stairs)
            flags[3] += int(step)
            links.extend([i, ids[v], max(1, round(cost*100)), max(1, round(reverse*100)), int(step)])
    candidates = [dict(id=ids[u], lon=lnglat[ids[u]][0], lat=lnglat[ids[u]][1], code=code)
                  for _, u, code in sorted(best.values())]
    events = [[i, controls[u]] for u, i in ids.items() if u in controls]
    print('노드·구간·입지', len(ids), len(links)//5, len(candidates), flags)
    print('보행망 연결 출발지·시설', len(starts), sum(s['node'] >= 0 for s in sites))
    return dict(version=1, osm=day, terrain=NOTICE, audit=demand['audit'], areas=demand['areas'],
                cells=cells, sites=sites, candidates=candidates, nodes=nodes, links=links, controls=events,
                counts=dict(crossings=flags[1], signals=flags[2], steps=flags[3], segments=stats['segments']))


if __name__ == '__main__':
    write_json(BASE/'graph.json', build())
