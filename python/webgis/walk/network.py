"""보행 가능한 OSM 선과 주거 용도 건물로 출발점, 교차점 및 시설까지의 경로를 계산한다."""
from collections import Counter, defaultdict
import json
from itertools import pairwise
from math import dist

from shapely import Point, Polygon, STRtree, LineString
from shapely.ops import transform

from ..cheonan import project
from ..routes import split_graph, shortest, trace
from ..siting import CLEARANCE, LIMIT
from . import extent
from .building_routes import BuildingRouter

ACCESS = 100
PUBLIC = {'yes', 'permissive', 'designated', 'official'}
LOCAL = {'footway', 'pedestrian', 'path', 'steps', 'living_street', 'residential', 'unclassified',
         'service', 'tertiary', 'tertiary_link', 'track'}
HOMES = {'apartments', 'residential', 'house', 'detached', 'semidetached_house', 'dormitory',
         'terrace', 'bungalow', 'farm', 'houseboat'}


def allowed(tags):
    if tags.get('foot') not in PUBLIC | {None}:
        return False
    if 'foot' not in tags and tags.get('access') not in PUBLIC | {None}:
        return False
    if 'foot:conditional' in tags or 'access:conditional' in tags:
        return False
    return not tags.get('barrier') or tags['barrier'] in ('bollard', 'cycle_barrier', 'entrance') or tags.get('foot') in PUBLIC


def walkable(tags):
    road = tags.get('highway')
    if (not allowed(tags) or tags.get('motorroad') == 'yes' or tags.get('area') == 'yes'
            or tags.get('oneway:foot', 'no') != 'no' or 'foot:forward' in tags or 'foot:backward' in tags
            or tags.get('service') in ('driveway', 'emergency_access', 'drive-through')
            or tags.get('sidewalk') == 'separate' or tags.get('construction')):
        return False
    if road in LOCAL:
        return True
    return road in {'primary', 'secondary', 'cycleway'} and (
        tags.get('foot') in PUBLIC or tags.get('sidewalk') in {'yes', 'left', 'right', 'both'})


def housing(tags):
    use = tags.get('building:use', tags.get('building'))
    if use not in HOMES:
        return 0
    raw = tags.get('building:levels', '')
    return int(raw) if raw.isdecimal() and 1 <= int(raw) <= 100 else 1


def read_osm(cache, areas, squares):
    blocked, edges, homes, stats = set(), {}, defaultdict(list), Counter()
    with cache.open(encoding='utf8') as fp:
        header = json.loads(next(fp))
        if header['bbox'] != list(extent()) or not header['date']:
            raise ValueError('천안시 OSM 추출 범위 또는 기준일 불일치')
        for line in fp:
            uid, tags, points = json.loads(line)
            if not points:
                if not allowed(tags):
                    blocked.add(uid)
                continue
            levels = housing(tags)
            if levels and len(points) >= 4 and points[0][0] == points[-1][0]:
                poly = transform(project, Polygon([p[1:] for p in points]))
                if poly.is_valid and poly.area > 0:
                    pt = poly.centroid
                    key = int(pt.x//500), int(pt.y//500)
                    if key in squares and areas[squares[key][0]]['geometry'].covers(pt):
                        homes[key].append((pt.x, pt.y, poly.area*levels))
                        stats['homes'] += 1
                        stats['withLevels'] += int(levels > 1)
            if not walkable(tags):
                continue
            coords = list(zip(*project(*zip(*(p[1:] for p in points)))))
            for pos, (p, q) in enumerate(pairwise(points)):
                a, b = p[0], q[0]
                if a == b or a in blocked or b in blocked:
                    continue
                xy = coords[pos:pos+2]
                if a > b:
                    a, b = b, a
                    xy.reverse()
                if xy[0] != xy[1] and (a, b) not in edges:
                    edges[a, b] = LineString(xy)
                    stats['segments'] += 1
                    if tags['highway'] in ('footway', 'pedestrian', 'steps', 'path'):
                        stats['paths'] += 1
    if not edges or not homes:
        raise ValueError('보행망 또는 주거건물 누락')
    return header['date'], stats, edges, homes


def junctions(graph, areas, sites):
    keys = sorted(areas)
    boundaries = STRtree([areas[k]['geometry'] for k in keys])
    shelters = STRtree([Point(xy) for xy in sites.values()])
    candidates = {}
    for node, edges in graph.items():
        if isinstance(node, tuple) or len({v for v, _, _ in edges}) < 3:
            continue
        xy = edges[0][2][0]
        location = Point(xy)
        matches = boundaries.query(location, predicate='within')
        if len(matches) and not len(shelters.query(location, predicate='dwithin', distance=CLEARANCE)):
            candidates[node] = keys[min(matches)], xy
    return candidates


def routes(edges, areas, cells, facilities, prior, terrain=None, *, buildings=False):
    if buildings and terrain is None:
        raise ValueError('건물별 경로에 방향별 경사 비용이 필요합니다.')
    origins = {k: c['xy'] for k, c in cells.items()
               if c['people'] or (buildings and c['people'] == 0 and c['xy'] is not None)}
    sites = {s['id']: project(s['lon'], s['lat']) for s in facilities}
    previous = {-(i+1): project(s['lon'], s['lat']) for i, s in enumerate(prior)}
    graph, snaps = split_graph(edges, [*origins.values(), *sites.values(), *previous.values()])
    candidates = junctions(graph, areas, sites)
    if terrain is not None:
        terrain.weigh(graph)
    if buildings:
        router = BuildingRouter(graph, terrain, origins, sites, previous, candidates, snaps, ACCESS)
        existing, previous_routes = router.index(cells)
        return existing, router, candidates, previous_routes
    targets = defaultdict(list)
    for site, xy in (sites | previous).items():
        if xy in snaps:
            targets[snaps[xy]].append((site, xy))
    for node, (_, xy) in candidates.items():
        targets[node].append((node, xy))

    existing, links = [], defaultdict(list)
    for cell, src in origins.items():
        start = snaps.get(src)
        if start is None:
            continue
        vertex = graph[start][0][2][0]
        if dist(src, vertex) > ACCESS:
            continue
        hops = shortest(graph, start, limit=LIMIT)
        for end in (hops.keys() & targets.keys()) | ({start} if start in targets else set()):
            for site, xy in targets[end]:
                if start == end:
                    route = (round(dist(src, vertex)+dist(vertex, xy), 1), [vertex, vertex])
                else:
                    route = trace(hops, end, xy, src)
                if not route:
                    continue
                meters, coords = route
                if not 0 < meters <= LIMIT or dist(coords[0], xy) > ACCESS:
                    continue
                if terrain is None:
                    records = [(meters, cell, site, coords[::-1])]
                else:
                    records = terrain.records(cell, cells[cell], site, xy, coords[::-1])
                if isinstance(site, int):
                    links[site].extend(records)
                else:
                    existing.extend(records)
    previous_routes = [record for key in previous for record in links.pop(key, [])]
    return sorted(existing), {k: sorted(v) for k, v in links.items()}, candidates, previous_routes
