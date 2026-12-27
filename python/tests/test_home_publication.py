import unittest

from webgis.walk.publication import add_homes
from webgis.walk.wfs import collect
from webgis.walk.summary import accessibility, common_paths
from webgis.walk.buildings import WFS_FIELDS
from webgis.cheonan import project


class PublicationTests(unittest.TestCase):
    def test_shared_roads_require_distinct_origins_and_access_excludes_population(self):
        paths = [[f'B{i}', 1, 5, 100, [], [i, 6, 7]] for i in range(5)]
        coords = [[127+i/1000, 36.8] for i in range(8)]
        self.assertEqual(common_paths(paths[:-1]*3, coords), {})
        self.assertEqual(common_paths(paths, coords), {5: coords[6:]})
        row = ['B1', 127, 36.8, 90, 6, '02000', 3, 11, 30, 180, []]
        data = dict(origins={'A': [row]}, nearest={}, plans={}, audit={'gisDate': '2026-12-09'})
        result = accessibility(data)
        row[3], row[4], row[8] = 1, 0, 1
        self.assertEqual(result, accessibility(data))
        self.assertNotIn('B1', str(result))

    def test_page_split_deduplicates_features_without_combining_distinct_ids(self):
        fields = dict.fromkeys(WFS_FIELDS)
        fields.update(pnu="4413100000000000000", owner="비공개")
        first = dict(id='fid1', properties=fields, geometry=None)
        second = dict(first, id='fid2')
        pages = iter([dict(total=1800), dict(total=1, features=[first]),
                      dict(total=2, features=[first, second])])
        features, n, repeated = collect([(36.7, 127.2, 36.8, 127.3)], lambda _: next(pages))
        self.assertEqual((len(features), n, repeated), (2, 3, 1))
        self.assertNotIn('owner', features['fid1']['properties'])
        with self.assertRaises(ValueError):
            collect([1], lambda _: dict(total=2, features=[first]))
        records = iter([first, dict(first, properties=dict(fields, totalarea=8))])
        with self.assertRaises(ValueError):
            collect([1, 2], lambda _: dict(total=1, features=[next(records)]))

    def test_export_only_public_fields_and_preserve_area_totals(self):
        ring = [[127, 36.8], [127.0001, 36.8], [127, 36.8001], [127, 36.8]]
        point = dict(area='A', people=4, older=1, xy=project(127, 36.8))
        cells = {'B00001': dict(point, polygons=[[ring]], kind='02000', floors=3,
                                units=3, floorArea=180, height=11, address='비공개'),
                 'grid': point}
        data = dict(population={}, olderPopulation={}, attribution='출처',
                    areas={'A': dict(people=8, older=2, ledger=dict(housing=2))})
        add_homes(data, cells, dict(matched=1))
        self.assertNotIn('비공개', str(data))
        self.assertEqual(data['origins']['A'][0][-1], [[[0, 0, 100, 0, 0, 100]]])
        self.assertEqual(data['audit']['gridPeople'], 4)
        self.assertEqual(data['audit']['mappedPeople'], 4)
        cells['grid']['older'] = 0
        with self.assertRaises(ValueError):
            add_homes(data, cells, dict(matched=1))
