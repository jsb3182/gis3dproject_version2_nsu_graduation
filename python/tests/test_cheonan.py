import unittest
from shapely.geometry import Point, box
from webgis.cheonan import assign, pack


class BoundaryTests(unittest.TestCase):
    def test_shared_edge_is_counted_once_and_outside_is_excluded(self):
        areas = {"b": box(1, 0, 2, 1), "a": box(0, 0, 1, 1)}
        ids, excluded = assign(areas, {1: Point(1, .5), 2: Point(1.2, .6), 3: Point(3, .5)})
        self.assertEqual(ids, {"a": [1], "b": [2]})
        self.assertEqual(excluded, [3])

    def test_planar_area_is_in_square_kilometers(self):
        row = pack("44131", "동남구", box(127.1, 36.8, 127.11, 36.81), [2], ["s"])
        self.assertTrue(.96 < row["area"] < 1.02)
        self.assertEqual(row["center"], [127.105, 36.805])
