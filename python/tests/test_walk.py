import unittest
from collections import Counter
from itertools import combinations
from math import inf

from shapely import box

from webgis.fire_audit import spot
from webgis.walk.network import walkable, allowed, housing
from webgis.walk.nsga import archive, crowding, fronts, search
from webgis.walk.population import apportion, anchor
from webgis.walk.scenario import assign, objectives, choose, capacity


class WalkTest(unittest.TestCase):
    def test_missing_is_not_a_zero_demand_survey(self):
        self.assertEqual(apportion(7, [0, 1, 2, 1]), [0, 2, 3, 2])
        self.assertEqual(apportion(0, [0, 0]), [0, 0])
        for weights in ([0, 0], [-1, 2], [0, float('nan')]):
            with self.assertRaises(ValueError):
                apportion(10, weights)

    def test_apportion_never_moves_people_to_empty_tiles(self):
        for n in range(1, 200):
            group = apportion(n, [1.01, 0, .004, 1.88, 7])
            self.assertEqual(sum(group), n)
            self.assertEqual(group[1], 0)
            older = apportion(n//3, group)
            self.assertTrue(all(a <= b for a, b in zip(older, group)))

    def test_buildings_and_holes(self):
        tiles = [(2, 4, 1), (4, 4, 1)]
        homes = [(7, 4, 50)]
        region = box(0, 0, 10, 10)
        self.assertEqual(anchor(tiles, [], region), (3, 4))
        self.assertEqual(anchor(tiles, homes, region), (5, 4))
        self.assertEqual(anchor(tiles, homes, region.difference(box(4.5, 3, 6, 5))), (4, 4))
        self.assertEqual(housing({'building': 'yes'}), 0)
        self.assertEqual(housing({'building': 'residential', 'building:levels': '5'}), 5)
        self.assertEqual(housing({'building': 'house', 'building:use': 'office'}), 0)

    def test_public_walking_network(self):
        self.assertTrue(walkable({'highway': 'footway'}))
        self.assertTrue(walkable({'highway': 'primary', 'sidewalk': 'both'}))
        self.assertFalse(allowed({'barrier': 'wall'}))
        self.assertFalse(allowed({'barrier': 'gate', 'access': 'private'}))
        for tag in ({'access': 'private'}, {'foot': 'no'}, {'oneway:foot': 'yes'}, {'sidewalk': 'separate'},
                    {'highway': 'motorway'}, {'highway': 'construction'}, {'highway': 'primary'},
                    {'foot:conditional': 'no @ (sunset-sunrise)'}, {'motorroad': 'yes'}):
            self.assertFalse(walkable({'highway': 'residential', **tag}))

    def test_capacity_freezes_existing_assignments(self):
        need = {'a': 150, 'b': 75}
        flows, served = assign([(120, 'a', 'p', []), (100, 'b', 'p', [])], {'p': 100}, need)
        self.assertEqual(served, Counter(a=25, b=75))
        more, extra = assign([(40, 'a', 1, []), (80, 'a', 2, []), (30, 'b', 2, [])],
                             {1: 50, 2: 100}, {k: n-served[k] for k, n in need.items()})
        self.assertEqual([n for _, n in more], [50, 75])
        self.assertEqual(served+extra, Counter(need))
        self.assertEqual(objectives(more, {'r': {'people': 1250, 'older': 300}}, {'a': {'area': 'r'}}),
                         (125, 30, 1, 6780000))

    def test_median_for_ri_only(self):
        grid = {'regions': {'x': {'rows': [{'code': '4413100001', 'sites': ['a', 'b']},
                                             {'code': '44131000', 'sites': ['z']}]}}}
        self.assertEqual(capacity(grid, [{'id': 'a', 'capacity': 4}, {'id': 'b', 'capacity': 5},
                                        {'id': 'z', 'capacity': 100}]), (2, 5))

    def test_fronts_and_crowding(self):
        scores = {0: (2, 1), 1: (0, 3), 2: (1, 2), 3: (0, 1), 4: (0, 0), 5: (2, 1)}
        self.assertEqual([set(row) for row in fronts(scores)], [{0, 1, 2, 5}, {3}, {4}])
        self.assertEqual(set(archive(scores)), {0, 1, 2})
        self.assertEqual(crowding([0, 1, 2], scores), {0: inf, 1: inf, 2: 2})

    def test_repeatable_search_and_archive(self):
        def score(group):
            return sum(group), sum(x*x for x in group), -sum(group), 1
        def run():
            return search(list(range(10)), score, lambda a, b: a//2 != b//2, seed=42, size=12, generations=6)
        scores = run()
        self.assertEqual(run(), scores)
        self.assertTrue(all(len({k//2 for k in key}) == 3 for key in scores))
        possible = [score(p) for p in combinations(range(10), 3) if len({i//2 for i in p}) == 3]
        self.assertEqual(max(scores.values()), max(possible))
        self.assertTrue(set(choose(archive(scores)).values()).issubset(archive(scores)))

    def test_national_spot_format(self):
        self.assertEqual(spot('다바 0000 0000'), (900005, 1800005))
        self.assertEqual(spot('다바99999999'), (999995, 1899995))
        for key in (None, '다바0000', '라바00000000', '다바1234****'):
            self.assertIsNone(spot(key))
