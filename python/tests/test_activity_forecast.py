from importlib.util import find_spec
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import numpy as np
from openpyxl import Workbook

from webgis.walk import activity_forecast as forecast


class ActivityForecastTest(unittest.TestCase):
    def test_workbooks_read_only_cheonan_external_trips(self):
        with TemporaryDirectory() as tmp:
            folder = Path(tmp)
            for i, flow in enumerate(forecast.FLOWS):
                book = Workbook()
                sheet = book.active
                sheet.title = '4.지역별 인구이동량_시군구'
                sheet.append(['시도', '시군구', '주차구분', '관내', '관외', '합계'])
                sheet.append(['충남', '천안시 동남구', '2022.12.5주차', 10, 30, 40])
                sheet.append(['충남', '아산시', '2023.01.1주차', 2, 3, 5])
                sheet.append(['충남', '천안시 동남구', '2023.01.1주차', 20, 10+i, 30+i])
                sheet.append(['충남', '천안시 서북구', '2023.01.1주차', 50, 14+i, 64+i])
                book.save(folder/f'{flow})인구이동.xlsx')
                book.close()
            data = forecast.load_series(folder)
            self.assertEqual(len(data), 4)
            self.assertEqual(data['동남구', '유입'], {'2023.01.1주차': 10})
            self.assertEqual(data['서북구', '유출'], {'2023.01.1주차': 15})

    def test_rejects_missing_duplicate_and_invalid_data(self):
        header = ('시도', '시군구', '주차구분', '관내', '관외', '합계')
        row = ('충남', '천안시 동남구', '2023.01.1주차', 20, 10, 30)
        for values in [(header, row, row), (header, (*row[:4], None, 20)),
                       (header, (*row[:4], -1, 19)), (row,)]:
            with self.assertRaises(ValueError):
                forecast.extract(iter(values))
        data = {(gu, flow): {forecast.label(i): i for i in range(205)}
                for flow in forecast.FLOWS for gu in forecast.DISTRICTS}
        series = data['서북구', '유입']
        series[forecast.label(205)] = series.pop(forecast.label(137))
        with self.assertRaises(ValueError):
            forecast.build(data)
        with self.assertRaises(ValueError):
            forecast.evaluate(np.zeros(205), 156, 204)

    def test_week_labels_and_features_use_only_history(self):
        self.assertEqual([forecast.label(i) for i in (0, 156, 203, 204, 205)],
                         ['2023.01.1주차', '2026.01.1주차', '2026.11.4주차', '2026.12.1주차', '2026.12.2주차'])
        v = np.arange(206, dtype=float)
        expected = [99, 98, 97, 96, 95.5, 48, 47, 49]
        self.assertEqual(forecast.features(v, 100), expected)
        v[100:] = np.nan
        self.assertEqual(forecast.features(v, 100), expected)

    def test_validation_slices_before_target_and_refits_after_validation(self):
        observed = np.arange(1001, 1206, dtype=float)
        calls = []

        def fake(history):
            calls.append(len(history))
            self.assertTrue(np.array_equal(history, observed[:len(history)]))
            return np.array([0, 5, 100, 200, 1201, 1400])

        with patch.object(forecast, 'predict', side_effect=fake):
            item = forecast.evaluate(observed, 156, 204)
        self.assertEqual(calls, [*range(156, 204), 205])
        self.assertEqual(item['selected'], 'forest')
        self.assertEqual(item['predicted'], 1200)
        self.assertEqual(item['models'][0]['wape'], 100)
        self.assertEqual(item['models'][0]['mae'], 1180.5)
        self.assertEqual(len(item['trend']), 12)
        self.assertEqual(item['index'], round(100*1200/1103, 1))
        self.assertEqual(set(item), {'selected', 'predicted', 'models', 'trend', 'index'})

    @unittest.skipUnless(find_spec('sklearn') and find_spec('xgboost'), '선택 설치한 예측 패키지가 필요합니다.')
    def test_models_handle_constant_inputs_and_seeded_replay(self):
        np.testing.assert_allclose(forecast.predict(np.full(155, 250.)), np.full(6, 250.))
        sample = np.random.default_rng(42).integers(9000, 20000, 180).astype(float)
        result = forecast.predict(sample)
        np.testing.assert_array_equal(result, forecast.predict(sample))
        np.testing.assert_allclose(result[:3], [sample[-1], sample[-4:].mean(), sample[-52]])
        self.assertTrue(np.all(np.isfinite(result)))
