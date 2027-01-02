from io import BytesIO
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase, mock

import shapely as sh

from webgis.walk.city_land import collect_parcels, load_parcels, query, schools, screen, select


class TestCityLand(TestCase):
    def test_overlay_and_ownership(self):
        # 맨 앞 점에서 약 45m 떨어진 대지. 학교 중심은 마지막 점이다.
        sites = [(127.1, 36.8), (127.102, 36.8), (127.103, 36.8)]
        zones = [('제2종일반주거지역', sh.box(127.09, 36.79, 127.101, 36.81)),
                 ('농림지역', sh.box(127.101, 36.79, 127.1025, 36.81))]
        lots = [('08', sh.box(127.1005, 36.799, 127.1006, 36.801))]
        a, b, c = screen(sites, zones, lots, sites[2:])
        self.assertEqual((a['status'], a['public'], a['parcel']), ('priority', True, '대'))
        self.assertAlmostEqual(a['publicMeters'], 45, delta=1)
        self.assertEqual(b['status'], 'exclude')
        self.assertEqual((c['school'], c['zone'], c['status']), (0, '미확인', 'review'))
        self.assertIsNone(c['public'])
        self.assertIsNone(c['publicMeters'])

    def test_conservative_boundaries(self):
        self.assertEqual(select({'계획관리지역'}, 100, '10', 2)['status'], 'priority')
        self.assertIsNone(select({'계획관리지역'}, 100.1, '10', 2)['public'])
        self.assertEqual(select({'계획관리지역', '농림지역'}, 0, '08', 2)['status'], 'review')
        self.assertEqual(select({'보전관리지역'}, 0, '08', 2)['status'], 'exclude')
        self.assertEqual(select({'자연녹지지역'}, 0, '11', 2)['status'], 'review')
        self.assertIsNone(select({'계획관리지역'}, 0, '14', 2)['public'])
        with self.assertRaises(ValueError):
            screen([(36.8, 127.1)], [], [], [[127.1, 36.8]])

    def test_operating_schools(self):
        base = dict(학교ID='a', 소재지도로명주소='충청남도 천안시 서북구', 운영상태='운영',
                    설립형태='공립', 경도='127.15', 위도='36.82')
        rows = [base, dict(base, 운영상태='폐교'), dict(base, 설립형태='사립'), dict(base, 소재지도로명주소='아산시')]
        self.assertEqual(schools(dict(records=rows)), [(127.15, 36.82)])
        with self.assertRaises(ValueError):
            schools(dict(records=rows+[base]))

    def test_public_polygon_fields_only(self):
        props = dict(lbl='국유지', posesn_se_code='02', lndcgr_code='08', pnu='44131...')
        geometry = sh.geometry.mapping(sh.box(127.1, 36.8, 127.11, 36.81))
        records = [dict(properties=p, geometry=geometry) for p in (
            props, dict(props, lbl='개인'), dict(props, posesn_se_code='01'),
            dict(props, lndcgr_code='14'), dict(props, pnu='11110...'))]
        response = BytesIO(json.dumps(dict(features=records, totalFeatures=5)).encode())
        with mock.patch.dict('os.environ', ATLAS_VWORLD_KEY='example', ATLAS_SITE_ORIGIN='example.org'), \
                mock.patch('webgis.walk.city_land.urlopen', return_value=response):
            result = query('dt_d160', (36.8, 127.1, 36.81, 127.11))
        self.assertEqual(result['rows'], [['08', json.loads(json.dumps(geometry))]])
        self.assertNotIn('pnu', json.dumps(result))

    def test_split_and_resume(self):
        points = [(127.1, 36.8)]
        polygon = sh.geometry.mapping(sh.box(127.1, 36.8, 127.11, 36.81))
        page = dict(total=1, returned=1, rows=[['10', polygon]])
        reader = mock.Mock(side_effect=[dict(total=1001, returned=1000), page, page])
        with TemporaryDirectory() as tmp:
            self.assertEqual(collect_parcels(points, tmp, reader), 3)
            self.assertEqual(collect_parcels(points, tmp, reader), 3)
            self.assertEqual(reader.call_count, 3)
            self.assertEqual(len(load_parcels(Path(tmp))), 1)
        with TemporaryDirectory() as tmp, self.assertRaises(ValueError):
            collect_parcels(points, tmp, mock.Mock(return_value=dict(total=500, returned=300)))
