import unittest
from collections import defaultdict
from math import dist

from shapely import LineString, box

from webgis.cheonan import inverse
from webgis.walk.building_routes import BuildingRouter, duration
from webgis.walk.network import routes
from webgis.walk.population import lonlat
from webgis.walk.scenario import assign, optimize
from webgis.walk.terrain import Terrain, SPEEDS, effort


class BuildingRoutesTest(unittest.TestCase):
    def test_directed_cost_access_and_unserved(self):
        # 첫 건물은 경사와 양쪽 연결부 때문에 65세 이상만 시간 제한을 초과한다.
        points = {1: (0, 0), 2: (450, 0), 3: (850, 0), 4: (950, 0)}
        graph = defaultdict(list)
        for a, b in [(1, 2), (3, 4)]:
            for src, dst in [(a, b), (b, a)]:
                shape = points[src], points[dst]
                graph[src].append((dst, dist(*shape), shape))
        terrain = Terrain(lambda pts: [x/20 for x, _ in pts])
        terrain.weigh(graph)
        origins = {'B1': (-10, 0), 'B2': (0, 101), 'B3': (900, 0), 'B4': (440, 0)}
        cells = {k: dict(people=10, older=2) for k in origins}
        cells['B4'].update(people=0, older=0)
        sites = {'ok': (460, 0), 'far': (0, 101)}
        snaps = {(-10, 0): 1, (0, 101): 1, (900, 0): 3, (440, 0): 2, (460, 0): 2}
        router = BuildingRouter(graph, terrain, origins, sites, {}, {1: ('ri', (0, 0))}, snaps, 100)
        existing, _ = router.index(cells)
        self.assertEqual([p[1:3] for p in existing], [(('B1', 0), 'ok')])
        flows, _ = assign(existing, {'ok': 3}, {('B1', 0): 8})
        output = {'plans': {'extra': {'pins': [{'id': 1}]}}}
        encoded = router.encode(flows, cells)
        router.annotate(output)
        nearest = output['nearest']
        self.assertEqual(set(nearest), {'B1', 'B4'})  # 연결부 초과, 단절된 도로 제외
        self.assertEqual(nearest['B1'], [round(100*effort(470, 23.5)/speed) for speed in SPEEDS])
        self.assertGreater(nearest['B1'][1], 60000)
        self.assertEqual(encoded[0][1:4], [3, 'ok', 470.])
        self.assertEqual(encoded[0][7][-1], nearest['B1'][0])
        self.assertEqual(encoded[0][8], 23.5)
        self.assertEqual(output['plans']['extra']['nearest'],
                         {'B1': [round(100*effort(10, .5)/speed) for speed in SPEEDS]})
        self.assertEqual(duration(510., .85), 60000)
        self.assertEqual(duration(510.001, .85), 60001)

    def test_building_nsga_and_shared_vertices(self):
        # 서로 단절된 13개 마을. 첫 마을의 기존 시설은 10분 거리보다 멀다.
        areas, cells, rows, edges = {}, {}, {}, {}
        for i in range(1, 14):
            x, y = 960000 + i*1500, 1860000
            code = f'44131{i:05d}'
            areas[code] = dict(geometry=box(x-200, y-200, x+1000, y+200))
            rows[code] = dict(people=20+i, older=i, ledger=dict(main=1))
            cells[f'B{i}'] = dict(area=code, people=20+i, older=i, xy=(x+50, y+10))
            for j, offset in enumerate([(-100, 0), (800, 0), (0, -100)], 1):
                end = x+offset[0], y+offset[1]
                edges[10*i, 10*i+j] = LineString([(x, y), end])
        lon, lat = inverse(961500+800, y)
        facilities = [dict(id='s', capacity=200, lon=lon, lat=lat)]
        prior = [dict(zip(('lon', 'lat'), inverse(960000+i*1500+10, y))) for i in range(1, 4)]
        terrain = Terrain(lambda pts: [0]*len(pts))
        old, router, nodes, previous = routes(edges, areas, cells, facilities, prior, terrain, buildings=True)
        self.assertFalse(old)
        result = optimize(rows, cells, facilities, old, router, nodes, 200, previous,
                          {'44131': dict(main=13, structural=4)}, buildings=True)
        self.assertEqual(result['priorGain'], 66)
        self.assertEqual(result['eligible'], 13)
        self.assertEqual(result['maxima'], [96]*3)
        self.assertEqual(set(result['nearest']), {'B1'})
        self.assertGreater(result['nearest']['B1'][0], 60000)
        self.assertEqual(set(result['plans']), {'people', 'older', 'balanced', 'equity', 'fire'})
        for plan in result['plans'].values():
            self.assertEqual(plan['scores'][:3], (96, 36, 3))
            self.assertEqual(set(plan['nearest']), {'B11', 'B12', 'B13'})
            self.assertEqual(sum(r[1] for r in plan['routes']), 96)
            self.assertEqual(len(plan['routes']), 6)
            for code, n, site, meters, xy, line, group, ticks, rise in plan['routes']:
                self.assertEqual(meters, 60.)
                self.assertEqual(rise, 0)
                self.assertEqual(len(ticks), len(line)+2)
                self.assertEqual(ticks[-1], plan['nearest'][code][group])
                self.assertEqual(xy, lonlat(cells[code]['xy']))
                self.assertEqual(result['vertices'][line[-1]], lonlat(nodes[site][1]))
        self.assertEqual(len(result['vertices']), 9)  # 3개×3점, 연령·배치안 사이에 중복 저장하지 않는다.
