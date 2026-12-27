"""표준노드링크에서 500m 격자와 시설 사이의 연구용 도로 경로만 추출한다."""
import argparse
import heapq
import json
from collections import defaultdict
from itertools import count
from math import dist
from pathlib import Path

from pyproj import CRS, Transformer
from shapely import STRtree
from shapely.geometry import LineString, Point
from shapely.ops import substring

from ..shelters import PUBLIC, write_json

# 화면에서 선택할 수 있는 최대 조건(시속 5km, 20분)과 출발·도착 연결 한도.
LIMIT = 5000 / 3
ACCESS = 250


def roads(source, bounds):
    import shapefile

    fields = ['F_NODE', 'T_NODE', 'ROAD_RANK', 'ROAD_TYPE', 'ROAD_USE', 'CONNECT', 'MAX_SPD']
    # 자동차 도로 자료이므로 일반 구간 중 제한속도 60 이하만 모의 보행 대상으로 삼는다.
    # 교차하는 선도 노드 ID가 같을 때만 연결한다. 반대 방향 링크의 중복은 한 번만 처리한다.
    edges = {}
    with shapefile.Reader(str(source), encoding='cp949') as reader:
        for feature in reader.iterShapeRecords(bbox=bounds, fields=fields):
            row = feature.record
            if (row.ROAD_USE != '0' or row.ROAD_RANK not in {'103', '104', '105', '106', '107', '108'}
                    or row.ROAD_TYPE != '000' or row.CONNECT != '0' or not 0 < (row.MAX_SPD or 0) <= 60):
                continue
            if len(feature.shape.parts) != 1 or not row.F_NODE or not row.T_NODE or row.F_NODE == row.T_NODE:
                continue
            a, b = sorted((row.F_NODE, row.T_NODE))
            coords = feature.shape.points
            line = LineString(coords if a == row.F_NODE else coords[::-1])
            if line.length > 0 and ((a, b) not in edges or line.length < edges[a, b].length):
                edges[a, b] = line
    if not edges:
        raise ValueError('분석 범위 안에 도로가 없습니다.')
    return edges


def split_graph(edges, points):
    """도로 선분에 수직으로 투영해 가상 노드를 삽입한다. 동일 링크 안에서도 우회하지 않는다."""
    pairs, lines = list(edges), list(edges.values())
    tree = STRtree(lines)
    cuts = defaultdict(dict)
    snaps = {}
    for xy in points:
        p = Point(xy)
        i = tree.nearest(p)
        line = lines[i]
        if p.distance(line) > ACCESS:
            continue
        at = round(line.project(p), 3)
        a, b = pairs[i]
        if at < 0.01:
            node = a
        elif line.length - at < 0.01:
            node = b
        else:
            node = cuts[i].setdefault(at, (int(i), at))
        snaps[xy] = node

    graph = defaultdict(list)
    for i, ((a, b), line) in enumerate(edges.items()):
        stops = [(0, a), *sorted(cuts[i].items()), (line.length, b)]
        for (lo, u), (hi, v) in zip(stops, stops[1:]):
            part = substring(line, lo, hi) if i in cuts else line
            path = tuple(part.coords)
            graph[u].append((v, part.length, path))
            graph[v].append((u, part.length, path[::-1]))
    return graph, snaps


def shortest(graph, target, *, limit=LIMIT):
    """시설에서 역방향 다익스트라 탐색 후 각 노드의 다음 링크와 원래 꺾임점을 보관한다."""
    order = count()
    queue, costs, hops = [(0, next(order), target)], {target: 0}, {}
    while queue:
        cost, _, node = heapq.heappop(queue)
        if cost != costs[node]:
            continue
        for other, length, shape in graph[node]:
            value = cost + length
            if value <= limit and value < costs.get(other, float('inf')):
                costs[other] = value
                hops[other] = (node, shape[::-1])
                heapq.heappush(queue, (value, next(order), other))
    return hops


def trace(hops, start, src, dst):
    coords = []
    while start in hops:
        start, shape = hops[start]
        if coords and dist(coords[-1], shape[0]) > 15:
            return None
        coords.extend(shape[1:] if coords and coords[-1] == shape[0] else shape)
    if len(coords) < 2:
        return None
    access = (dist(src, coords[0]), dist(dst, coords[-1]))
    length = sum(access) + LineString(coords).length
    if length > LIMIT or max(access) > ACCESS:
        return None
    return round(length, 1), coords


def generate(source, output, public=PUBLIC):
    original = json.loads((public / 'simulation.json').read_text('utf-8'))['regions']
    facilities = json.loads((public / 'shelters.json').read_text('utf-8'))
    write_json(output, build_routes(source, original, facilities))


def build_routes(source, original, facilities):
    """기존 모의 격자와 별도 시간대 격자에 같은 거리·연결 기준을 적용한다."""
    origins, sites, graph, snaps, encode = prepare_network(source, original, facilities)
    return route_table(original, origins, sites, graph, snaps, encode)


def prepare_network(source, original, facilities):
    """기존 시설과 신규 후보 비교에 동일한 도로 구간과 투영 노드를 제공한다."""
    crs = CRS.from_wkt(source.with_suffix('.prj').read_text('ascii'))
    if not crs.is_projected or crs.axis_info[0].unit_name != 'metre':
        raise ValueError('도로 링크의 미터 좌표계가 필요합니다.')
    local = Transformer.from_crs(4326, crs, always_xy=True)
    web = Transformer.from_crs(crs, 4326, always_xy=True)

    def project(item):
        return local.transform(item['lon'], item['lat'])

    def encode(points):
        x, y = web.transform(*zip(*points))
        return [[round(a, 6), round(b, 6)] for a, b in zip(x, y)]

    origins = {code: [project(c) for c in area['cells']] for code, area in original.items()}
    sites = {code: {s['id']: project(s) for s in facilities if s['region'] == code} for code in original}
    points = [p for cells in origins.values() for p in cells] + [p for group in sites.values() for p in group.values()]
    x, y = zip(*points)
    edges = roads(source, (min(x)-2000, min(y)-2000, max(x)+2000, max(y)+2000))
    graph, snaps = split_graph(edges, points)
    print('도로 링크', len(edges), '노드', len(graph))
    return origins, sites, graph, snaps, encode


def route_table(original, origins, sites, graph, snaps, encode):
    result = {}
    for code, cells in origins.items():
        area = original[code]
        rows = [[c['lon'], c['lat'], []] for c in area['cells']]
        targets = dict(sites[code])
        for i in area['candidates']:
            targets[f'candidate-{i}'] = cells[i]
        for key, dst in targets.items():
            if dst not in snaps:
                if key.startswith('candidate-'):
                    # 동일 격자에 후보를 설치하는 가정은 도로 연결이 필요 없다.
                    rows[int(key.split('-')[1])][2].append([key, 0, []])
                continue
            hops = shortest(graph, snaps[dst])
            for i, src in enumerate(cells):
                if src == dst and key == f'candidate-{i}':
                    rows[i][2].append([key, 0, []])
                    continue
                if snaps.get(src) not in hops:
                    continue
                route = trace(hops, snaps[src], src, dst)
                if route:
                    meters, coords = route
                    rows[i][2].append([key, meters, encode(coords)])
        for row in rows:
            row[2].sort(key=lambda p: (p[1], p[0]))
        result[code] = rows
        print(code, '격자', len(rows), '도로 연결', sum(bool(r[2]) for r in rows),
              '경로', sum(len(r[2]) for r in rows))
    return dict(version=1, access=ACCESS, regions=result)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--links', type=Path, required=True)
    parser.add_argument('--output', type=Path, default=PUBLIC / 'road-routes.json')
    args = parser.parse_args()
    generate(args.links, args.output)
