import unittest
from itertools import combinations
from random import Random

from webgis.siting import solve


class SitingTest(unittest.TestCase):
    def test_overlap_and_village_constraint(self):
        options = {1: {'a': 70, 'b': 90}, 2: {'b': 30, 'c': 50}, 3: {'d': 100, 'e': 100},
                   4: {'e': 70}}
        owners = dict(a='A', b='A', c='A', d='B', e='C')
        sites, scores = solve(options, owners, set('ABC'), 2)
        self.assertEqual(sites, [2, 3])
        self.assertEqual(scores['optimal'], 4)
        self.assertEqual(scores['newlyServed'], 3)
        spread, scores = solve(options, owners, set('ABC'), 2, {1: 'B', 2: 'A', 3: 'A', 4: 'C'})
        self.assertEqual(spread, [1, 3])
        self.assertEqual(scores['optimal'], 4)
        with self.assertRaises(ValueError):
            solve(options, owners, set(), 2, dict.fromkeys(options, 'A'))

    def test_certification_matches_exhaustive_search(self):
        rng = Random(24)
        owners = {i: i//3 for i in range(18)}
        zero = {1, 2, 4}
        for _ in range(8):
            options = {i: {k: rng.randint(1, 6700) for k in rng.sample(range(18), rng.randint(1, 7))}
                       for i in range(14)}
            home = {i: i % 4 for i in options}

            def score(group):
                keys = set().union(*(options[i] for i in group))
                meters = sum(min(options[i][k] for i in group if k in options[i]) for k in keys)
                return -len(keys), -len({owners[k] for k in keys} & zero), meters, group

            for distinct in (None, home):
                allowed = (g for g in combinations(options, 3)
                           if not distinct or len({distinct[i] for i in g}) == 3)
                expected = min(allowed, key=score)
                actual, scores = solve(options, owners, zero, distinct=distinct)
                self.assertEqual(tuple(actual), expected)
                self.assertLessEqual(scores['greedy'], scores['genetic'])
                self.assertLessEqual(scores['genetic'], scores['optimal'])
