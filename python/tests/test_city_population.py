from collections import Counter
import csv
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

import numpy as np
import shapely as sh

from webgis.cheonan import inverse, project
from webgis.walk.city_population import allocate, city_index, fragments
from webgis.walk.population import registration, spatial_index


X, Y = 965000, 1860000


def grid():
    def row(code, name, left, right, ids):
        shape = sh.transform(sh.box(X+left, Y, X+right, Y+500), inverse, interleaved=False)
        return dict(code=code, name=name, polygons=[sh.geometry.mapping(shape)['coordinates']], cells=ids)
    rows = [row('44131', '동남구', 0, 1000, [0, 1]),
            row('44131101', '대흥동', 0, 150, []),
            row('44131102', '성황동', 150, 500, [0]),
            row('44131250', '목천읍', 500, 1000, [1]),
            row('4413125021', '목천읍 서리', 500, 1000, [1])]
    points = [inverse(X+250, Y+250), inverse(X+750, Y+250)]
    return dict(size=500, crs='EPSG:5179', codes={'34011': ['가', '나']},
                regions={'34011': dict(rows=rows, grid=points)})


class CityPopulationTest(unittest.TestCase):
    def test_grid_only_includes_dong_and_ri(self):
        areas, squares = city_index(grid())
        self.assertEqual(set(areas), {'44131101', '44131102', '4413125021'})
        self.assertEqual(areas['44131101']['registrationCode'], '4413110100')
        self.assertEqual(areas['4413125021']['registrationCode'], '4413125021')
        self.assertEqual(len(squares), 2)
        self.assertEqual(set(spatial_index(grid())[0]), {'4413125021'})
        broken = grid()
        broken['codes']['34011'][1] = '가'
        with self.assertRaises(ValueError):
            city_index(broken)

    def test_preserves_population_in_dong_with_no_grid_center(self):
        areas, squares = city_index(grid())
        samples = np.array([X+100, X+250, X+750]), np.full(3, Y+100), np.array([1, 2, 3])
        groups = fragments(samples, areas, squares)
        rows, cells = allocate(areas, squares, groups, {'4413110100': (31, 7), '4413110200': (10, 10)})
        self.assertIsNone(rows['4413125021']['people'])
        self.assertEqual([(c['id'], c['people'], c['older']) for c in cells], [('가', 31, 7), ('가', 10, 10)])
        self.assertEqual(len({c['key'] for c in cells}), 2)
        for c in cells:
            self.assertTrue(sh.contains_xy(areas[c['code']]['geometry'], *project(c['lon'], c['lat'])))
            self.assertEqual(set(c), {'key', 'id', 'code', 'lon', 'lat', 'people', 'older'})
        with self.assertRaises(ValueError):
            allocate(areas, squares, groups, {'4413110100': (2, 3)})

    def test_no_double_counting_in_overlapping_polygons(self):
        areas, squares = city_index(grid())
        areas['44131102']['geometry'] = areas['44131101']['geometry']
        samples = np.array([X+100]), np.array([Y+100]), np.array([7])
        groups = fragments(samples, areas, squares)
        self.assertEqual(Counter({k: sum(map(len, g.values())) for k, g in groups.items()}), {'44131101': 1})

    def test_register_by_code_instead_of_ambiguous_name(self):
        with TemporaryDirectory() as folder:
            path = Path(folder)/'age.csv'
            with path.open('w', encoding='cp949', newline='') as target:
                data = csv.writer(target)
                data.writerow(['법정동코드', '기준연월', '읍면동명', '리명', '계', '남자', '여자'] +
                              [f'{i}세{sex}자' for i in range(111) for sex in '남여'])
                data.writerow(['4413111700', '2026-11-30', '쌍용동', '', 8, 0, 8] + [0]*221 + [8])
                data.writerow(['4413310700', '2026-11-30', '쌍용동', '', 3, 3, 0] + [3] + [0]*221)
            expected = {'4413111700': (8, 8), '4413310700': (3, 0)}
            areas = {key: {'name': '쌍용동'} for key in expected}
            self.assertEqual(registration(path, areas, city=True), ('2026-11-30', expected))
            del areas['4413111700']
            with self.assertRaises(ValueError):
                registration(path, areas, city=True)
