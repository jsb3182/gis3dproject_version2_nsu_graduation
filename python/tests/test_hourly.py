import tempfile
import unittest
from pathlib import Path

from webgis.hourly import read_observations


class HourlyInputTests(unittest.TestCase):
    def parse(self, data):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "observed.csv"
            path.write_text("GRID_CD,date,hour,population\n"+data, encoding="utf-8-sig")
            return read_observations(path, {"가상A", "가상B"})

    def test_missing_and_zero(self):
        result = self.parse("가상B,,,\n가상A,2024-02-29,0,0\n가상B,2024-02-29,0,\n가상A,2024-02-29,13,7")
        self.assertEqual(result, {"2024-02-29T00": {"가상A": 0}, "2024-02-29T13": {"가상A": 7}})

    def test_invalid_records(self):
        for row in ("가상A,2025-02-29,12,1", "가상A,2024-02-29,24,1", "가상A,2024-02-29,00,-1",
                    "가상A,2024-02-29,0,1\n가상A,2024-02-29,00,3", "미등록,2024-02-29,01,9",
                    "가상A,,,1", "가상A,2024-02-29,,",
                    "가상A,2024-02-29,0,", "가상A,2024-02-29,00,1,미허용"):
            with self.subTest(row=row), self.assertRaises(ValueError):
                self.parse(row)
