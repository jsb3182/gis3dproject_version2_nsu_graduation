from pathlib import Path
from tempfile import TemporaryDirectory
import json
import unittest

from webgis.shelters import PUBLIC, read_shelters, REGIONS
from webgis.prepare import LOCAL, distances
from webgis.geopackage import features
from webgis.optimize import search
from webgis.mobility import indices
from webgis.tile_fingerprint import fingerprint


class CoverageTest(unittest.TestCase):
    def test_tile_fingerprint(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            style, tile = root / "network.sld", root / "1.png"
            style.write_bytes(b"layer\r\n")
            tile.write_bytes(b"png\r\n")
            expected = fingerprint([style, tile], root)
            style.write_bytes(b"layer\n")
            self.assertEqual(fingerprint([tile, style], root), expected)
            tile.write_bytes(b"png\n")
            self.assertNotEqual(fingerprint([style, tile], root), expected)
            tile.write_bytes(b"png\r\n")
            style.write_bytes(b"changed")
            self.assertNotEqual(fingerprint([style, tile], root), expected)
            self.assertNotEqual(fingerprint([style], root), expected)

    def test_coverage_layer(self):
        data = json.loads((PUBLIC / "simulation.json").read_text("utf-8"))
        polygons = list(features(data))
        self.assertEqual(len(polygons), sum(len(r["cells"]) for r in data["regions"].values()))
        for feature in polygons:
            ring, = feature["geometry"]["coordinates"]
            self.assertEqual(ring[0], ring[-1])
            x, y = LOCAL.transform(*ring[0])
            right, top = LOCAL.transform(*ring[2])
            self.assertAlmostEqual(right - x, 500, places=3)
            self.assertAlmostEqual(top - y, 500, places=3)
            self.assertIn(feature["properties"]["zone"], REGIONS)
        with self.assertRaises(ValueError):
            list(features({**data, "synthetic": False}))

    def test_road_distance(self):
        graph = {0: {1: 20, 2: 60}, 1: {2: 10}, 2: {}, 3: {}}
        self.assertEqual(distances(graph, 0), {0: 0, 1: 20, 2: 30})
        self.assertNotIn(2, distances(graph, 0, 25))

    def test_alignment(self):
        series = {key: {"2026.12.1주차": 100, "2026.11.4주차": 700} for key in REGIONS}
        outbound = {key: {"2026.12.1주차": 125} for key in REGIONS}
        self.assertEqual(indices(series, outbound)["34011"], [{"week": "2026.12.1주차", "index": 80}])

    def test_selection(self):
        args = ([(i * 500, 0) for i in range(15)], [500] * 15, [500] * 15)
        result = search(*args)
        self.assertEqual(search(*args), result)
        self.assertEqual(len(set(result[0])), 3)
        self.assertGreaterEqual(result[1], result[2])
        self.assertEqual(search([(0, 0)], [0], [0]), ([], 0, 0))

    def test_release(self):
        raw = read_shelters()
        self.assertEqual(json.loads((PUBLIC / "shelters.json").read_text("utf-8")), raw)
        by_id = {s["id"]: s for s in raw}
        self.assertEqual(len(by_id), len(raw))
        data = json.loads((PUBLIC / "simulation.json").read_text("utf-8"))
        self.assertTrue(data["synthetic"])
        self.assertEqual(set(data["regions"]), set(REGIONS))
        positions = set()
        for key, region in data["regions"].items():
            self.assertEqual(len(region["flow"]), 12)
            self.assertGreater(len(region["cells"]), 0)
            for item in region["cells"]:
                self.assertNotIn((item["lon"], item["lat"]), positions)
                positions.add((item["lon"], item["lat"]))
                self.assertTrue(0 < len(item["routes"]) <= 12)
                for sid, meters, road in item["routes"]:
                    self.assertEqual(by_id[sid]["region"], key)
                    self.assertGreater(meters, 0)
                    self.assertIn(road, (0, 1))
