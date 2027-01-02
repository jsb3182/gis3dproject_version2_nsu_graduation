from base64 import b64decode
from collections import Counter
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import patch

import numpy as np
from pyproj import CRS
import rasterio
from rasterio.transform import from_origin
import shapely as sh

from webgis.cheonan import project
from webgis.walk.disaster_grid import (
    DX, DY, Grid, NODATA, building_layers, elevation, encode, osm_layer, osm_masks,
)


class DisasterGridTest(unittest.TestCase):
    def test_north_first_and_half_open_edges(self):
        grid = Grid(127, 37, 2, 3)
        west, south, east, north = grid.bounds
        self.assertEqual(grid.index(west, north), (0, 0))
        self.assertEqual(grid.index(west+DX, north-2*DY), (2, 1))
        self.assertIsNone(grid.index(east, north))
        self.assertIsNone(grid.index(west, south))

    def test_only_rasters_and_little_endian_metres(self):
        grid = Grid(127, 37, 2, 2)
        z = np.array([[1, 256], [513, NODATA]], dtype='<u2')
        blank = np.zeros(grid.shape, dtype='uint8')
        model = encode(grid, z, blank, blank, blank, blank)
        self.assertEqual(set(model), {'version', 'bounds', 'width', 'height',
                                      'dem', 'water', 'forest', 'buildings', 'heightClass'})
        self.assertEqual(b64decode(model['dem']), bytes([1, 0, 0, 1, 1, 2, 255, 255]))
        with self.assertRaises(ValueError):
            encode(grid, z, blank+2, blank, blank, blank)
        with self.assertRaises(ValueError):
            encode(grid, z, blank, blank, blank, blank[:1])

    def test_dem_mosaic_at_four_tile_corners(self):
        with TemporaryDirectory() as tmp:
            folder = Path(tmp)
            for lon in (126, 127):
                for lat in (36, 37):
                    west = 127-(8.5 if lon == 126 else .5)/3600
                    north = 37+(7.5 if lat == 37 else -.5)/3600
                    path = folder/f'N{lat}_00_E{lon}_00.tif'
                    values = np.full((8, 8), 100 if lat == 37 else 10, dtype='float32')
                    if lon == 127:
                        values += 60
                    with rasterio.open(path, 'w', driver='GTiff', width=8, height=8, count=1,
                                       crs=CRS.from_epsg(4326).to_wkt(), dtype='float32',
                                       transform=from_origin(west, north, 1/3600, 1/3600)) as src:
                        src.write(values, 1)
            result = elevation(folder, Grid(127-DX, 37+DY, 2, 2))
            self.assertEqual(result.dtype, np.dtype('<u2'))
            self.assertTrue(100 < result[0, 0] < 160)
            self.assertEqual(result[0, 1], 160)
            self.assertTrue(10 < result[1, 0] < 100)
            self.assertTrue(70 < result[1, 1] < 160)

    def test_buildings_use_one_interior_point_and_reject_unreasonable_levels(self):
        grid = Grid(127, 37, 2, 2)
        features = []
        for i, level in enumerate([1, 70, 700, None, -4, 1.5]):
            x = 127+(i % 2)*DX+.0001
            y = 37-(i // 2)*.0001-.00015
            features.append(dict(geometry=sh.geometry.mapping(sh.box(x, y, x+.00003, y+.00003)),
                                 properties=dict(grnd_flr=level, address='private')))
        features.append(features[0])
        rows = [dict(source='lt_c_bldginfo', count=len(features), date='2026-12-27'), *features]
        with TemporaryDirectory() as tmp:
            path = Path(tmp)/'points.jsonl'
            path.write_text('\n'.join(map(json.dumps, rows)), encoding='utf-8')
            audit = Counter()
            result = building_layers(path, grid, audit)
        self.assertEqual(result['buildings'].tolist(), [[3, 3], [0, 0]])
        self.assertEqual(result['heightClass'].tolist(), [[1, 60], [0, 0]])
        self.assertEqual(audit['unknownFloorRows'], 4)
        self.assertEqual(audit['repeatedGeometry'], 1)

    def test_projected_gis_is_scoped_to_cheonan_and_uses_above_ground_floors(self):
        grid = Grid(127, 37, 2, 2)
        x, y = project(127+1.5*DX, 37-1.5*DY)
        footprint = sh.box(x-2, y-2, x+2, y+2)
        records = [
            (SimpleNamespace(A3='4413300000', A23='44130', A26=18), footprint),
            (SimpleNamespace(A3='4413100000', A23='44131', A26=2), None),
            (SimpleNamespace(A3='4420000000', A23='44200', A26=44), footprint),
        ]
        audit = Counter()
        with patch('webgis.walk.disaster_grid._read_map', return_value=records):
            result = building_layers('district.zip', grid, audit, projected=True)
        self.assertEqual(audit['buildingRows'], 2)
        self.assertEqual(audit['skippedGeometry'], 1)
        self.assertEqual(result['buildings'].tolist(), [[0, 0], [0, 1]])
        self.assertEqual(result['heightClass'].tolist(), [[0, 0], [0, 18]])

    def test_osm_stream_crosses_window_and_closed_forest_fills_cell(self):
        self.assertIsNone(osm_layer({'waterway': 'dam'}, False))
        self.assertIsNone(osm_layer({'waterway': 'stream', 'tunnel': 'culvert'}, False))
        self.assertEqual(osm_layer({'waterway': 'riverbank'}, True), 'water')
        self.assertEqual(osm_layer({'natural': 'scrub'}, True), 'forest')
        xml = """<osm version="0.6">
          <node id="1" lon="126.99" lat="36.9997"/><node id="2" lon="127.02" lat="36.9997"/>
          <node id="3" lon="127.0002" lat="36.999"/><node id="4" lon="127.0008" lat="36.999"/>
          <node id="5" lon="127.0008" lat="36.9985"/><node id="6" lon="127.0002" lat="36.9985"/>
          <way id="10"><nd ref="1"/><nd ref="2"/><tag k="waterway" v="stream"/></way>
          <way id="11"><nd ref="3"/><nd ref="4"/><nd ref="5"/><nd ref="6"/><nd ref="3"/>
            <tag k="landuse" v="forest"/></way>
        </osm>"""
        with TemporaryDirectory() as tmp:
            path = Path(tmp)/'test.osm'
            path.write_text(xml, encoding='utf-8')
            result = osm_masks(path, Grid(127, 37, 2, 2), Counter())
        self.assertEqual(result['water'].tolist(), [[1, 1], [0, 0]])
        self.assertEqual(result['forest'].tolist(), [[0, 0], [1, 0]])
