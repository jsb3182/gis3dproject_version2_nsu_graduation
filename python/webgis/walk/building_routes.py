"""주거건물과 보완 격자의 보행시간을 계산하고 실제 배정된 경로만 복원한다."""
from collections import defaultdict
from heapq import heappop, heappush
from itertools import count, pairwise
from math import dist, inf

from .population import lonlat
from .terrain import CUTOFF, SPEEDS, effort


def distances(incoming, seeds, *, limit=inf, baseline=None, hops=None):
    """여러 도착점에서 역탐색한다. 링크 비용과 형상은 출발지→도착지 방향을 유지한다."""
    queue, best, order = [], {}, count()

    def visit(node, cost):
        if cost > limit or cost >= best.get(node, inf):
            return False
        if baseline is not None and cost >= baseline.get(node, inf):
            return False
        best[node] = cost
        heappush(queue, (cost, next(order), node))
        return True

    for node, cost in seeds:
        visit(node, cost)
    while queue:
        cost, _, node = heappop(queue)
        if cost != best[node]:
            continue
        for src, weight, shape in incoming[node]:
            if visit(src, cost + weight) and hops is not None:
                hops[src] = node, shape
    return best


def duration(cost, speed):
    # 600초를 조금이라도 넘긴 미배정 시간이 반올림으로 정원 부족처럼 보이지 않게 한다.
    ticks = round(100*cost/speed)
    return ticks if cost <= CUTOFF*speed else max(ticks, 100*CUTOFF + 1)


class BuildingRouter:
    """전체 교차점에 대해서는 도착 시간만 보관하고 선정된 시설별로 경로를 재사용한다."""

    def __init__(self, graph, terrain, origins, sites, previous, candidates, snaps, access):
        self.terrain = terrain
        self.origins = origins
        self.sites = sites
        self.previous = previous
        self.dest = sites | previous | {k: xy for k, (_, xy) in candidates.items()}
        self.incoming = defaultdict(list)
        for src, edges in graph.items():
            for dst, cost, shape in edges:
                self.incoming[dst].append((src, cost, shape))

        terrain.fill([*origins.values(), *sites.values(), *previous.values()])

        def connectors(points, start):
            for key, xy in points.items():
                if xy not in snaps:
                    continue
                node = snaps[xy]
                snap = graph[node][0][2][0]
                length = dist(snap, xy)
                if length <= access:
                    dz = terrain.z[snap] - terrain.z[xy]
                    yield key, (node, effort(length, dz if start else -dz))

        self.starts = dict(connectors(origins, True))
        self.ends = dict(connectors(sites | previous, False))
        self.ends.update({node: (node, 0.) for node in candidates})
        self.links = {}
        self.hops = {}
        self.vertices = {}

    def index(self, cells):
        demand = defaultdict(list)
        for code, (node, cost) in self.starts.items():
            cell = cells[code]
            if cell['people']:
                demand[node].append((code, cost, cell['people'] - cell['older'], cell['older']))

        existing, prior = [], []
        for site, seed in self.ends.items():
            costs = distances(self.incoming, [seed], limit=CUTOFF*max(SPEEDS))
            records = []
            for node in costs.keys() & demand.keys():
                for key, access, young, older in demand[node]:
                    cost = costs[node] + access
                    for group, n in enumerate((young, older)):
                        if n and cost <= CUTOFF*SPEEDS[group]:
                            records.append((duration(cost, SPEEDS[group]), (key, group), site, None))
            if not records:
                continue
            if site in self.sites:
                existing.extend(records)
            elif site in self.previous:
                prior.extend(records)
            else:
                self.links[site] = sorted(records)
        return sorted(existing), sorted(prior)

    def _line(self, key, site):
        if site not in self.hops:
            self.hops[site] = {}
            distances(self.incoming, [self.ends[site]], limit=CUTOFF*max(SPEEDS), hops=self.hops[site])
        hops = self.hops[site]
        node = self.starts[key][0]
        line = []
        while node != self.ends[site][0]:
            node, shape = hops[node]
            line.extend(shape[1:] if line else shape)
        if not line:  # 양 끝의 투영점이 같은 경우도 두 연결 구간을 독립적으로 계산한다.
            vertex = self.incoming[node][0][2][-1]
            line = [vertex, vertex]
        return line

    def encode(self, flows, _cells):
        output = []
        for (time, (key, group), site, _), n in flows:
            line = self._line(key, site)
            start, end = self.origins[key], self.dest[site]
            costs = [0.]
            rise = meters = 0.
            for a, b in pairwise([start, *line, end]):
                length = dist(a, b)
                dz = self.terrain.z[b] - self.terrain.z[a]
                meters += length
                rise += max(0., dz)
                costs.append(costs[-1] + effort(length, dz))
            ticks = [round(100*d/SPEEDS[group]) for d in costs]
            if abs(ticks[-1] - time) > 1:
                raise ValueError('경로 재구성과 도착 시간 불일치')
            # 역방향 누적과 순방향 누적의 부동소수점 반올림 차이만 보정한다.
            ticks = [min(t, time) for t in ticks[:-1]] + [time]
            indexes = [self.vertices.setdefault(xy, len(self.vertices)) for xy in line]
            output.append([key, n, site, round(meters, 1), lonlat(start), indexes, group, ticks, round(rise, 1)])
        return output

    def annotate(self, result):
        """정원 무관 최단 시간. 경로가 없으면 생략하고, 추가 후에는 단축된 값만 내보낸다."""
        def times(costs):
            return {k: [duration(costs[node] + access, v) for v in SPEEDS]
                    for k, (node, access) in self.starts.items() if node in costs}

        baseline = distances(self.incoming, [self.ends[s] for s in self.sites if s in self.ends])
        result['nearest'] = times(baseline)
        result['vertices'] = list(map(lonlat, self.vertices))
        for plan in result['plans'].values():
            seeds = [self.ends[p['id']] for p in plan['pins']]
            improved = times(distances(self.incoming, seeds, baseline=baseline))
            plan['nearest'] = {k: t for k, t in improved.items() if t != result['nearest'].get(k)}
