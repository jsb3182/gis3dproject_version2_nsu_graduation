import unittest
from unittest.mock import patch
from shapely.geometry import Point

from webgis.walk.activity import aggregate


def row(pk, use, area='42.0'):
    record = [''] * 77
    record[0], record[34], record[28] = pk, use, area
    record[8], record[9] = '44131', '10100'
    return record


class ActivityTest(unittest.TestCase):
    @patch('webgis.walk.activity.project', lambda x, y: (x, y))
    def test_use_ledger_code_and_grid_together(self):
        cells = [dict(code='44131101', lon=10, lat=25), dict(code='44131102', lon=20, lat=24)]
        rows = [row('a', '10000'), row('b', '07000'), row('c', '14000'), row('d', '17000', '0'),
                row('e', '04000'), row('f', '03000'), row('g', '17000', '12427255')]
        matches = {k: Point(12, 15) for k in 'acdefg'}
        matches['e'] = Point(510, 15)
        data = aggregate(cells, rows, matches)
        self.assertEqual(data['counts'], dict(edu=[1, 0], retail=[1, 0], work=[2, 0]))
        self.assertEqual(data['audit']['retail'], dict(ledger=3, matched=2, used=1))
        self.assertEqual(data['audit']['work'], dict(ledger=3, matched=3, used=2))

    @patch('webgis.walk.activity.project', lambda x, y: (x, y))
    def test_duplicate_cell(self):
        with self.assertRaises(ValueError):
            aggregate([dict(code='44131101', lon=10, lat=25)]*2, [], {})
