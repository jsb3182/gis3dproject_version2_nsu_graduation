import json
import unittest

import shapely as sh

from webgis.walk.disaster_outdoor import PAGE, prepare


class OutdoorTest(unittest.TestCase):
    def setUp(self):
        self.boundaries = {'44131': sh.box(127, 36.6, 127.4, 36.8),
                           '44133': sh.box(127, 36.8, 127.4, 37)}
        self.a = dict(sggCd='44130', vtAcmdfcltyNm='공원 A', lo='127.1', la='36.7',
                      shelDivTypeNm='공원', fcltyAr='3,000', rnDtlAdres='private', telno='private')
        self.b = dict(self.a, vtAcmdfcltyNm='운동장 B', shelDivTypeNm='학교운동장',
                      la='36.9', fcltyAr=None)

    def test_output_excludes_contact_fields_and_does_not_infer_capacity(self):
        output, counts = prepare([self.a, self.b], None, self.boundaries)
        self.assertEqual(counts, {'44131': 1, '44133': 1})
        self.assertEqual(set(output), {'source', 'url', 'updated', 'sites'})
        self.assertEqual(output['url'], PAGE)
        self.assertEqual(output['sites'][0],
                         dict(name='공원 A', lon=127.1, lat=36.7, type='공원', area=3000))
        self.assertIsNone(output['sites'][1]['area'])
        self.assertNotIn('private', json.dumps(output))
        self.assertNotIn('capacity', json.dumps(output))

    def test_rejects_partial_or_wrong_city(self):
        for rows in ([], [self.a], [self.a, dict(self.b, sggCd='11110')],
                     [self.a, dict(self.b, lo='128')], [self.a, dict(self.b, la='nan')]):
            with self.subTest(rows=len(rows)), self.assertRaises(ValueError):
                prepare(rows, None, self.boundaries)

    def test_duplicate_and_bad_area_fail_instead_of_overcounting(self):
        for row in (dict(self.a, lo=127.2), dict(self.a, vtAcmdfcltyNm='공원 C'),
                    dict(self.a, lo=127.2, vtAcmdfcltyNm='공원 C', fcltyAr=-1)):
            with self.subTest(row=row), self.assertRaises(ValueError):
                prepare([self.a, self.b, row], None, self.boundaries)
