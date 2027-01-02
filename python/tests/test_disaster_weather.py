from datetime import datetime, timedelta
from unittest import TestCase

from webgis.walk.disaster_weather import FIELDS, select


class WeatherTests(TestCase):
    def setUp(self):
        n = 8784
        t = datetime(2024, 1, 1)
        self.raw = dict(time=[(t + timedelta(hours=i)).isoformat(timespec="minutes") for i in range(n)],
                        precipitation=[0]*n, wind_speed_10m=[2]*n, wind_direction_10m=[185]*n,
                        relative_humidity_2m=[55]*n)
        self.data = dict(hourly=self.raw, hourly_units=dict(zip(FIELDS, ["mm", "m/s", "°", "%"])),
                         utc_offset_seconds=32400)

    def test_select(self):
        self.raw["relative_humidity_2m"][:3] = [30, 35, 34]
        self.raw["precipitation"][1] = 15
        self.raw["wind_speed_10m"][:3] = [4, 10, 7]
        rows = select(self.data)
        self.assertEqual(rows["mild"]["wind"], 2)
        self.assertEqual(rows["dry"]["wind"], 7)
        self.assertEqual(rows["rain"]["time"], "2024-01-01T01:00")

    def test_units_and_continuity(self):
        self.data["hourly_units"][FIELDS[1]] = "km/h"
        with self.assertRaisesRegex(ValueError, "단위"):
            select(self.data)
        self.data["hourly_units"][FIELDS[1]] = "m/s"
        self.raw["time"][2] = self.raw["time"][1]
        with self.assertRaisesRegex(ValueError, "시각"):
            select(self.data)
