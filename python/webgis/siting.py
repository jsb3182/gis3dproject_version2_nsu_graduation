"""천안시 법정리의 기존 도로 접근성 및 교차점 주변 3곳 추가 시나리오를 생성한다."""
import argparse
import json
from collections import defaultdict
from math import dist
from pathlib import Path

from shapely import STRtree
from shapely.geometry import Point

from .cheonan import ZONES, load_rows
from .hourly import DEST
from .optimize import evolve
from .routes import prepare_network, route_table, shortest, trace
from .shelters import PUBLIC, write_json

SPEED, MINUTES, COUNT, SEED = 4, 10, 3, 42
LIMIT = SPEED * MINUTES * 1000 / 60
CLEARANCE = 300


def solve(options, owners, zero, count=COUNT, distinct=None):
    """options[후보][새로 연결되는 중심] = 0.1m 단위 거리. 인원과 정원은 사용하지 않는다."""
    if len(options) < count or (distinct is not None and len(set(distinct.values())) < count):
        raise ValueError('시설 수보다 후보가 적습니다.')

    def score(group):
        if distinct is not None and len({distinct[site] for site in group}) != len(group):
            return -1, 0, 0
        best = {}
        for site in group:
            for key, length in options[site].items():
                best[key] = min(best.get(key, length), length)
        reached = {owners[key] for key in best}
        return len(best), len(reached & zero), -sum(best.values())

    # 주목표가 같은 조합은 기존 0개 리가 더 많이 개선되고 새 최단 경로 합이 짧은 순이다.
    pool = sorted(options, key=lambda key: (-len(options[key]), key))
    group, result, greedy = evolve(pool, count, score, SEED)
    winner = group
    trials = 0

    def certify(chosen, start, covered):
        # 합집합의 최대 크기는 남은 후보의 개별 개선 수 상위 합을 넘지 않는다.
        nonlocal result, winner, trials
        needed = count - len(chosen)
        if not needed:
            trials += 1
            value = score(chosen)
            if value > result or (value == result and sorted(chosen) < sorted(winner)):
                result, winner = value, chosen
            return
        for idx in range(start, len(pool)-needed+1):
            bound = len(covered) + sum(len(options[x]) for x in pool[idx:idx+needed])
            if bound < result[0]:
                break
            key = pool[idx]
            if distinct is not None and any(distinct[key] == distinct[k] for k in chosen):
                continue
            certify(chosen + [key], idx+1, covered.union(options[key]))

    genetic = result
    certify([], 0, set())
    return sorted(winner), dict(greedy=greedy[0], genetic=genetic[0], optimal=result[0],
                                newlyServed=result[1], checked=trials)


def junctions(graph, sites, encode, boundaries):
    """원본 노드 중 세 갈래 이상 교차점의 접근 위치를 찾는다. 가상 분할점은 제외한다."""
    shapes = {}
    for gu, zone in ZONES.items():
        for code, (_, geometry) in load_rows(gu, 'ri', boundaries).items():
            shapes[code] = (zone, geometry)
    keys = sorted(shapes)
    tree = STRtree([shapes[key][1] for key in keys])
    existing = [p for group in sites.values() for p in group.values()]
    locations, counts = {}, defaultdict(int)
    for node, edges in graph.items():
        if isinstance(node, tuple) or len({v for v, _, _ in edges}) < 3:
            continue
        xy = edges[0][2][0]
        if any(dist(xy, line[0]) > 15 for _, _, line in edges):
            continue
        lon, lat = encode([xy])[0]
        hits = tree.query(Point(lon, lat), predicate='intersects')
        if len(hits) == 0:
            continue
        code = keys[min(hits)]
        counts[code] += 1
        if any(dist(xy, other) <= CLEARANCE for other in existing):
            continue
        locations[node] = (shapes[code][0], code, xy, lon, lat)
    clear = defaultdict(int)
    for _, code, *_ in locations.values():
        clear[code] += 1
    return locations, counts, clear


def analyze(grid, roads, network, boundaries):
    origins, sites, graph, snaps, encode = network
    nodes, counts, clear = junctions(graph, sites, encode, boundaries)
    owners, zero, paths = {}, set(), defaultdict(dict)
    rows = {}
    for zone, region in grid['regions'].items():
        for row in region['rows']:
            code = row['code']
            if len(code) != 10:
                continue
            before = 0
            for i in row['cells']:
                cell = grid['codes'][zone][i]
                if cell in owners:
                    raise ValueError('법정리 출발점 중복')
                owners[cell] = code
                old = roads['regions'][zone][i][2]
                if any(length <= LIMIT for _, length, _ in old):
                    before += 1
                origin = origins[zone][i]
                if origin not in snaps:
                    continue
                hops = shortest(graph, snaps[origin])
                for node in hops.keys() & nodes.keys():
                    target_zone, _, target, _, _ = nodes[node]
                    if target_zone != zone:
                        continue
                    route = trace(hops, node, target, origin)
                    if route and route[0] <= LIMIT:
                        paths[node][cell] = (route[0], route[1][::-1])
            if row['cells'] and not before:
                zero.add(code)
            rows[code] = dict(total=len(row['cells']), before=before, junctions=counts[code],
                              clear=clear[code], eligible=0, local=None)

    existing = {grid['codes'][zone][i] for zone, rec in roads['regions'].items()
                for i, (_, _, links) in enumerate(rec) if any(m <= LIMIT for _, m, _ in links)}
    options, by_area = {}, defaultdict(list)
    for key, node in enumerate(sorted(paths, key=str), 1):
        _, code, _, _, _ = nodes[node]
        gain = {k: round(m*10) for k, (m, _) in paths[node].items() if k not in existing}
        own = [length for k, length in gain.items() if owners[k] == code]
        if not own or code not in rows:
            continue
        options[key] = gain
        by_area[code].append((-len(own), sum(own), key, node))
    selected, scores = solve(options, owners, zero)
    placement = {key: code for code, group in by_area.items() for _, _, key, _ in group}
    spread, spread_scores = solve(options, owners, zero, distinct=placement)
    finalists = set(selected + spread)
    identifiers = {}
    for code, choices in by_area.items():
        rows[code]['eligible'] = len(choices)
        rows[code]['local'] = min(choices)[2]
        finalists.add(rows[code]['local'])
        identifiers.update({key: node for _, _, key, node in choices})
    proposals = []
    for key in sorted(finalists):
        node = identifiers[key]
        _, code, _, lon, lat = nodes[node]
        connections = [[cell, meters, encode(line)] for cell, (meters, line) in sorted(paths[node].items())]
        proposals.append(dict(id=key, code=code, lon=lon, lat=lat, paths=connections))
    return dict(version=1, speed=SPEED, minutes=MINUTES, seed=SEED, clearance=CLEARANCE,
                selected=selected, scores=scores, spread=spread, spreadScores=spread_scores,
                eligible=len(options), areas=rows, proposals=proposals)


def build(links, boundaries, directory=DEST):
    grid, roads = [json.loads((directory / file).read_bytes()) for file in ('grid.json', 'roads.json')]
    sites = json.loads((PUBLIC/'shelters.json').read_bytes())
    original = {zone: dict(cells=[dict(lon=lon, lat=lat) for lon, lat in region['grid']], candidates=[])
                for zone, region in grid['regions'].items()}
    network = prepare_network(links, original, sites)
    if route_table(original, *network) != roads:
        raise ValueError('기존 경로와 일치하는 원본 도로망이 필요합니다.')
    plan = analyze(grid, roads, network, boundaries)
    print('적격 교차점', plan['eligible'], '추천 가능 리', sum(row['local'] is not None for row in plan['areas'].values()),
          '최대 연결', plan['scores'], '분산 배치', plan['spreadScores'])
    write_json(directory/'siting.json', plan)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--links', type=Path, required=True)
    parser.add_argument('--boundaries', type=Path, required=True)
    args = parser.parse_args()
    build(args.links, args.boundaries)
