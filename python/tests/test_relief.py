import tempfile
import unittest
from pathlib import Path

from webgis.routes import shortest
from webgis.walk.evidence import count_buildings, fire_history, fire_index
from webgis.walk.scenario import assign, timed_objectives, choose
from webgis.walk.terrain import Terrain, densify, effort


class SourceTests(unittest.TestCase):
    def test_count_full_title_rows_once(self):
        def title(pk, accessory):
            row = ['']*77
            row[0], row[3], row[8], row[9] = pk, '2', '44131', '11111'
            row[23], row[28], row[34], row[43] = accessory, '120.1', '01000', '6'
            return row
        first = title('1', '0')
        second = title('3', '0')
        second[8] = '44133'
        rows = [first, title('2', '1'), second]
        gu, ri = count_buildings(rows, {'4413111111'})
        self.assertEqual(ri['4413111111'], dict(entries=2, main=1, housing=1, highRise=1, residentialArea=120))
        self.assertEqual(gu['44133']['entries'], 1)
        with self.assertRaises(ValueError):
            count_buildings([*rows, first], {'4413111111'})
        with self.assertRaises(ValueError):
            count_buildings(rows, {'4413100000'})

    def test_annual_records_and_missing_year(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp)/'history.csv'
            rows = ['화재발생년원일,시도,시군구,화재유형,장소대분류',
                    '2024-03-01 01:00,충청남도,아산시,임야,임야']
            for y in range(2020, 2025):
                for region in ['동남구', '서북구']:
                    rows.append(f'{y}-01-01 01:00,충청남도,천안시 {region},"건축,구조물",주거')
            path.write_text('\n'.join(rows), encoding='cp949')
            result = fire_history(path)
            self.assertEqual(result['44131'][2020], [1, 1, 1])
            self.assertEqual(sum(v[0] for annual in result.values() for v in annual.values()), 10)
            path.write_text('\n'.join(rows[:-1]), encoding='cp949')
            with self.assertRaises(ValueError):
                fire_history(path)

    def test_exposure_weights_and_no_population(self):
        rows = {k: dict(people=n, ledger=dict(main=m)) for k, n, m in
                [('44131a', 100, 20), ('44133b', 100, 10), ('44133c', None, 500)]}
        gu = {'44131': dict(main=400, structural=2), '44133': dict(main=400, structural=4)}
        self.assertEqual(fire_index(rows, gu, {'44131a': 50}), 2500)
        self.assertEqual(fire_index(rows, gu, {'44133b': 50}), 2500)
        rows['44131a']['ledger']['main'] = 40
        self.assertEqual(fire_index(rows, gu, {'44131a': 50}), 3333)


class TerrainTests(unittest.TestCase):
    def test_direction_clip_and_spacing(self):
        self.assertEqual(effort(100, 0), 100)
        self.assertEqual(effort(100, -5), 100)
        self.assertGreater(effort(100, 5), 100)
        self.assertGreater(effort(100, -20), 100)
        self.assertEqual(effort(10, 10), effort(10, 3))
        self.assertEqual(len(densify((0, 0), (61, 0))), 4)

    def test_weighted_path_can_detour(self):
        xy = {'a': (0, 0), 'b': (30, 0), 'c': (60, 0), 'd': (30, 18)}
        graph = {key: [] for key in xy}
        for a, b in [('a', 'b'), ('b', 'c'), ('a', 'd'), ('d', 'c')]:
            for p, q in ((a, b), (b, a)):
                graph[p].append((q, 30 if 'd' not in (p, q) else 35, (xy[p], xy[q])))
        self.assertEqual(shortest(graph, 'a')['c'][0], 'b')
        terrain = Terrain(lambda pts: [8 if p == xy['b'] else 0 for p in pts])
        terrain.weigh(graph)
        self.assertEqual(shortest(graph, 'a')['c'][0], 'd')
        self.assertGreater(terrain.counts['penalized'], 0)

    def test_separate_cohorts_shared_capacity_and_access(self):
        cell = dict(xy=(0, 0), older=30, people=100)
        terrain = Terrain(lambda pts: [0]*len(pts))
        path = [(10, 0), (500, 0)]
        terrain.fill(path)
        choices = list(terrain.records('k', cell, 1, (510, 0), path))
        self.assertEqual([v[0] for v in choices], [45900, 60000])
        self.assertEqual(len(list(terrain.records('k', cell, 1, (511, 0), path))), 1)
        needed = {('k', 0): 70, ('k', 1): 30}
        flows, served = assign(choices, {1: 80}, needed)
        self.assertEqual(served[('k', 1)], 10)
        rows = {'44131a': dict(people=100, ledger=dict(main=20))}
        gu = {'44131': dict(main=40, structural=4)}
        scores = timed_objectives(flows, rows, {k: dict(area='44131a') for k in needed}, gu)
        self.assertEqual(scores, (80, 10, 1, 70*14100, 8000))
        self.assertEqual(choose({'a': scores, 'b': (75, 15, 1, 100, 9100)})['fire'], 'b')

    def test_missing_elevation_does_not_become_flat(self):
        with self.assertRaises(ValueError):
            Terrain(lambda pts: [float('nan')]).fill([(0, 0)])
