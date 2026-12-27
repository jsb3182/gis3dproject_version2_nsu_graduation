import io
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from zipfile import ZipFile

from pyproj import CRS, Transformer
import shapefile
from shapely import Point, box, transform
from shapely.geometry import shape

from webgis.walk.buildings import building_demand


CODE = '4413125021'
X, Y = 200000, 480000
PROJECT = Transformer.from_crs(5186, 5179, always_xy=True).transform
AREAS = {CODE: dict(geometry=Point(*PROJECT(X, Y)).buffer(1000))}
GRID = {'가': dict(area=CODE, people=5, older=2, xy=PROJECT(X, Y)),
        '나': dict(area=CODE, people=15, older=6, xy=PROJECT(X+400, Y))}


def title(i, units=2):
    row = ['']*77
    row[0], row[8], row[9] = '11691'+str(i), CODE[:5], CODE[5:]
    row[10:13] = ['0', f'{i:04}', '0000']
    row[23], row[28], row[34], row[36] = '0', '180', '02000', '공동주택'
    row[40:44] = [str(units), str(units), '8.5', '2']
    return row


def feature(i, **changes):
    return dict(dict(A1=f'G{i}', A2=CODE+f'1{i:04}0000', A3=CODE, A8='02000', A14=180,
                     A19=str(i), A21=f'B{i}', A23=CODE[:5], A26=2, position=i), **changes)


def archive(records, stem='AL_D010_44_20261209', crs=5186):
    files = {ext: io.BytesIO() for ext in ('shp', 'shx', 'dbf')}
    with shapefile.Writer(**files, shapeType=shapefile.POLYGON, encoding='cp949') as writer:
        for i in range(29):
            writer.field(f'A{i}', 'N' if i in (14, 26) else 'C', size=28, decimal=3 if i == 14 else 0)
        for rec in records:
            x = X + rec['position']*15
            writer.poly([[(x, Y), (x, Y+8), (x+10, Y+8), (x+10, Y), (x, Y)]])
            writer.record(*[rec.get(f'A{i}') for i in range(29)])
    data = io.BytesIO()
    with ZipFile(data, 'w') as z:
        for ext, buf in files.items():
            z.writestr(f'{stem}.{ext}', buf.getvalue())
        z.writestr(stem+'.prj', CRS.from_epsg(crs).to_wkt())
    return data


def run(records, ledger, people=20, older=8, **kwargs):
    return building_demand(archive(records, **kwargs), ledger, {CODE: dict(people=people, older=older)}, AREAS, GRID)


class MatchingTests(unittest.TestCase):
    def test_uses_registry_households_and_preserves_unmatched_as_grid(self):
        cells, audit = run([feature(1), feature(2, A19='')], [title(2, 3), title(1)])
        self.assertEqual(audit['gisDate'], '2026-12-09')
        self.assertEqual(audit['source'], 'SHP')
        self.assertEqual((audit['ledgerHousing'], audit['matched'], audit['missingId']), (2, 1, 1))
        self.assertEqual((audit['buildingPeople'], audit['fallbackPeople']), (8, 12))
        self.assertEqual((cells['가']['people'], cells['나']['people']), (3, 9))
        self.assertEqual(sum(c['older'] for c in cells.values()), 8)
        home = cells['B00001']
        self.assertEqual((home['units'], home['people'], home['floors'], home['height']), (2, 8, 2, 8.5))
        self.assertLess(Point(*home['xy']).distance(Point(*PROJECT(X+20, Y+4))), .01)
        geom = shape({'type': 'MultiPolygon', 'coordinates': home['polygons']})
        self.assertTrue(geom.covers(Point(home['lon'], home['lat'])))
        self.assertNotIn('116911', str(audit))
        self.assertNotIn('116911', str(cells))

    def test_rejects_conflicting_identifiers_footprints_and_parcels(self):
        features = [feature(1), feature(2), feature(3, A19='2'), feature(4), feature(5, A1='G4'),
                    feature(6, A21='B7'), feature(7), feature(8, position=9), feature(9),
                    feature(10, A2=feature(1)['A2']), feature(11, A8='01000'), feature(12, A14=181),
                    feature(13, A26=3), feature(14, position=500)]
        cells, audit = run(features, [title(i) for i in range(1, 15)])
        self.assertEqual(audit['matched'], 1)
        self.assertEqual(audit['reasons'], dict(ambiguous=7, noSerial=1, parcel=1, attributes=3, geometry=1))
        self.assertEqual((audit['duplicateSerial'], audit['duplicateShape']), (1, 1))
        self.assertEqual(sum(v['people'] for v in cells.values()), 20)
        self.assertEqual(sum(v['older'] for v in cells.values()), 8)
        self.assertTrue(all(v['older'] <= v['people'] for v in cells.values()))

    def test_no_suffix_join_on_new_ids_and_distinguishes_missing_from_zero(self):
        recent = title(1)
        recent[0] = '1'+'0'*20+'1'
        features = [feature(1), feature(2)]
        ledger = [recent, title(2)]
        cells, audit = run(features, ledger, None, None)
        self.assertEqual(audit['matched'], 1)
        self.assertIsNone(cells['B00001']['people'])
        self.assertIsNone(cells['B00001']['older'])
        self.assertIsNone(audit['byArea'][CODE]['buildingPeople'])
        cells, audit = run([feature(1, A19=recent[0]), feature(2)], ledger, 0, 0)
        self.assertEqual(audit['matched'], 2)
        self.assertEqual([v['people'] for v in cells.values()], [0, 0])

    def test_missing_unit_counts_and_non_residential_details(self):
        garage = title(3, 0)
        garage[36] = '지하주차장'
        cells, audit = run([feature(1), feature(2), feature(3)], [title(1), title(2, 0), garage])
        self.assertEqual(audit['areaPerUnit'], 90)
        self.assertEqual([c['people'] for c in cells.values()], [10, 10, 0])
        self.assertEqual(cells['B00002']['units'], 0)
        self.assertEqual(cells['B00003']['older'], 0)

    def test_equal_weights_do_not_depend_on_file_order(self):
        ledger = [title(i) for i in range(1, 21)]
        features = [feature(i) for i in range(1, 21)]
        cells, _ = run(features, ledger, 12, 6)
        other, _ = run(features[::-1], ledger[::-1], 12, 6)
        self.assertEqual(cells, other)
        self.assertEqual(sum(c['people'] for c in cells.values()), 12)
        self.assertEqual(sum(c['older'] for c in cells.values()), 6)
        self.assertTrue(all(c['older'] <= c['people'] for c in cells.values()))
        self.assertLess(sum(c['people'] for c in list(cells.values())[:12]), 12)

    def test_bad_inputs_fail_closed(self):
        with self.assertRaises(ValueError):
            run([feature(1)], [title(1), title(1)])
        with self.assertRaises(ValueError):
            run([feature(1)], [title(1)], 20, 21)
        with self.assertRaises(ValueError):
            run([feature(1)], [title(1)], stem='AL_D010_11_20261209')
        with self.assertRaises(ValueError):
            run([feature(1)], [title(1)], crs=4326)
        with self.assertRaises(ValueError):
            run([feature(1)], [title(2)])
        with self.assertRaises(ValueError):
            building_demand(archive([feature(1)]), [title(1)], {CODE: dict(people=20, older=8)},
                            {CODE: dict(geometry=box(0, 0, 1, 1))}, GRID)


class WfsTests(unittest.TestCase):
    def test_chungnam_multipart_shp_uses_both_parts(self):
        combined = io.BytesIO()
        with ZipFile(combined, 'w') as dest:
            for i, suffix in enumerate(('', '(2)'), 1):
                with ZipFile(archive([feature(i, A23='44130')], 'AL_D010_44_20261209'+suffix)) as source:
                    for name in source.namelist():
                        dest.writestr(name, source.read(name))
        _, audit = building_demand(combined, [title(1), title(2)], {CODE: dict(people=20, older=8)}, AREAS, GRID)
        self.assertEqual(audit['matched'], 2)

    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name)/'cheonan.jsonl'

    def feature(self, i, **props):
        project = Transformer.from_crs(5186, 4326, always_xy=True).transform
        x = X + i*15
        geom = transform(box(x, Y, x+10, Y+8), project, interleaved=False)
        fields = dict(ufid=f'{i:028d}', geoidn=f'B{i:016d}', pnu=feature(i)['A2'], col_adm_se=CODE[:5],
                      bldrgst_pk=str(i), usability='02000', totalarea=180., grnd_flr=2)
        return dict(type='Feature', geometry=geom.__geo_interface__, properties=fields | props)

    def demand(self, features, **meta):
        header = dict(source='lt_c_bldginfo', date='2026-12-27', count=len(features))
        self.path.write_text('\n'.join(json.dumps(r) for r in [header | meta, *features]), encoding='utf8')
        return building_demand(self.path, [title(1), title(2)], {CODE: dict(people=20, older=8)}, AREAS, GRID)

    def test_same_population_and_position_as_full_shp(self):
        cells, audit = self.demand([self.feature(1), self.feature(2, bldrgst_pk=None, totalarea=None)])
        shp, _ = run([feature(1)], [title(1), title(2)])
        self.assertEqual(audit['source'], 'WFS')
        self.assertEqual(audit['gisDate'], '2026-12-27')
        self.assertEqual(audit['missingId'], 1)
        self.assertEqual(audit['matched'], 1)
        self.assertEqual(cells.keys(), shp.keys())
        for key, row in cells.items():
            for field in ('people', 'older'):
                self.assertEqual(row[field], shp[key][field])
            self.assertLess(Point(*row['xy']).distance(Point(*shp[key]['xy'])), .01)

    def test_city_reporting_code_requires_verified_district_parcel(self):
        _, audit = self.demand([self.feature(1, col_adm_se='44130'),
                                self.feature(2, col_adm_se='44130', pnu='44133'+'0'*14)])
        self.assertEqual(audit['matched'], 1)
        self.assertEqual(audit['reasons'], {'noSerial': 1})

    def test_incomplete_or_wrong_layer_and_bad_coordinates(self):
        with self.assertRaises(ValueError):
            self.demand([self.feature(1)], count=2)
        with self.assertRaises(ValueError):
            self.demand([self.feature(1)], source='lt_c_spbd')
        with self.assertRaises(ValueError):
            self.demand([self.feature(1, ufid=1)])
        with self.assertRaises(ValueError):
            self.demand([self.feature(1, ufid='NN')])
        with self.assertRaises(ValueError):
            self.demand([self.feature(1, unexpected='')])
        with self.assertRaises(ValueError):
            self.demand([self.feature(1) | {'geometry': box(X, Y, X+10, Y+8).__geo_interface__}])
