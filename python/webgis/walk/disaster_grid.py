"""천안시 재난 시나리오용 약 100m 환경 격자. 관측 재난 범위나 침수심을 담지 않는다.

EPSG:4326 외곽 경계, 북서쪽부터 행 우선. DEM만 little-endian uint16(m),
나머지는 uint8이다. 건물 수와 유효 지상층수 최댓값만 내보낸다.
"""
import argparse
from base64 import b64encode
from collections import Counter
from dataclasses import dataclass
import json
from math import ceil, floor, isfinite
from pathlib import Path

import numpy as np
import shapely as sh
from rasterio.features import rasterize
from rasterio.transform import from_origin

from ..cheonan import inverse
from ..shelters import ROOT, write_json
from . import grid_data
from .buildings import _read_map
from .evidence import DISTRICTS

DX, DY = .00112, .00090
NODATA = 65535


@dataclass(frozen=True)
class Grid:
    west: float
    north: float
    width: int
    height: int

    @property
    def bounds(self):
        return [self.west, round(self.north-self.height*DY, 8),
                round(self.west+self.width*DX, 8), self.north]

    @property
    def shape(self):
        return self.height, self.width

    @property
    def transform(self):
        return from_origin(self.west, self.north, DX, DY)

    def index(self, x, y):
        col = floor(round((x-self.west)/DX, 10))
        row = floor(round((self.north-y)/DY, 10))
        if 0 <= col < self.width and 0 <= row < self.height:
            return row, col
        return None


def city_grid():
    # 중심점이 없는 가장자리도 포함하도록 두 구의 경계를 합치고 사방 10칸을 둔다.
    districts = {row['code']: sh.geometry.shape(dict(type='MultiPolygon', coordinates=row['polygons']))
                 for region in grid_data()['regions'].values() for row in region['rows']
                 if len(row['code']) == 5}
    if set(districts) != {'44131', '44133'}:
        raise ValueError('천안시 두 구 경계 필요')
    west, south, east, north = sh.total_bounds(list(districts.values())).tolist()
    return Grid(round(west-10*DX, 8), round(north+10*DY, 8),
                ceil((east-west)/DX)+20, ceil((north-south)/DY)+20)


def elevation(folder, grid):
    """GLO-30 표면고도 원본의 겹치는 면적 가중 평균. 음수는 0m로 제한한다."""
    import rasterio
    from pyproj import CRS
    from rasterio.merge import merge
    from rasterio.warp import reproject, Resampling

    files = sorted(folder.glob('N3[67]_00_E12[67]_00.tif'))
    if len(files) != 4:
        raise ValueError('천안시 주변 Copernicus GLO-30 네 장 필요')
    for path in files:
        with rasterio.open(path) as src:
            crs = src.crs
            if (not crs or not CRS.from_wkt(crs.to_wkt()).equals(CRS.from_epsg(4326), ignore_axis_order=True)
                    or src.count != 1
                    or any(abs(v*3600-1) > .001 for v in src.res)):
                raise ValueError('WGS84 1초각 GLO-30 단일 밴드 필요')
    # 각 원본 화소 중심은 정수 초각. 타일 경계의 두 측면을 합친 후 한 번만 축소한다.
    bounds = tuple(((floor(v*3600)-1 if i < 2 else ceil(v*3600)+1)-.5)/3600
                   for i, v in enumerate(grid.bounds))
    z, transform = merge(files, bounds=bounds, nodata=-9999, dtype='float32')
    z[~np.isfinite(z) | (z < -100) | (z > 2000)] = -9999
    mean = np.empty(grid.shape, dtype='float32')
    reproject(z[0], mean, src_transform=transform, dst_transform=grid.transform,
              src_crs=crs, dst_crs=crs, src_nodata=-9999, dst_nodata=NODATA,
              resampling=Resampling.average)
    return np.maximum(np.rint(mean), 0).astype('<u2')


def osm_layer(tags, area):
    if area:
        if tags.get('natural') == 'water' or tags.get('landuse') in ('reservoir', 'basin') or (
                tags.get('waterway') == 'riverbank'):
            return 'water'
        if tags.get('natural') in ('wood', 'scrub') or tags.get('landuse') == 'forest':
            return 'forest'
    elif (tags.get('waterway') in ('river', 'stream', 'canal', 'drain', 'ditch')
          and tags.get('tunnel', 'no') == 'no' and tags.get('location') != 'underground'):
        return 'water'
    return None


def osm_masks(pbf, grid, audit):
    """선과 다중폴리곤을 포함해 격자와 닿는 수계·수목만 표시한다."""
    import osmium as osm

    stream = (osm.FileProcessor(str(pbf)).with_areas()
              .with_filter(osm.filter.EntityFilter(osm.osm.WAY | osm.osm.AREA))
              .with_filter(osm.filter.KeyFilter('waterway', 'natural', 'landuse')))
    audit['osmTimestamp'] = stream.header.get('osmosis_replication_timestamp')
    factory = osm.geom.WKBFactory()
    window = sh.box(*grid.bounds)
    sh.prepare(window)
    layers = dict(water=[], forest=[])
    for item in stream:
        layer = osm_layer(item.tags, item.is_area())
        if not layer:
            continue
        try:
            raw = factory.create_multipolygon(item) if item.is_area() else factory.create_linestring(item)
            geom = sh.from_wkb(raw)
        except (RuntimeError, sh.errors.GEOSException, osm.InvalidLocationError):
            audit['osmInvalidSource'] += 1
            continue
        if sh.intersects(window, geom):
            if not geom.is_valid:
                geom = sh.make_valid(geom)
            layers[layer].append(geom)
    masks = {}
    for key, shapes in layers.items():
        audit[key+'Features'] = len(shapes)
        if not shapes:
            raise ValueError(f'OSM {key} 자료 없음')
        masks[key] = rasterize(shapes, out_shape=grid.shape, transform=grid.transform,
                               all_touched=True, dtype='uint8')
    return masks


def wfs_shapes(source, audit):
    """이전 WFS 비교 실험용. 일부 도심의 외곽선이 누락되어 기본 자료로 쓰지 않는다."""
    with source.open(encoding='utf-8-sig') as stream:
        header = json.loads(stream.readline())
        if header.get('source') != 'lt_c_bldginfo':
            raise ValueError('천안시 건축물정보 WFS 자료 필요')
        audit['buildingDate'] = header['date']
        for line in stream:
            feature = json.loads(line)
            raw = feature.get('geometry')
            if not raw or raw.get('type') not in ('MultiPolygon', 'Polygon'):
                yield None, None
                continue
            yield sh.force_2d(sh.geometry.shape(raw)), feature['properties'].get('grnd_flr')
    if header.get('count') != audit['buildingRows']:
        raise ValueError('건축물 행 수 확인 필요')


def gis_shapes(source, audit):
    """충남 SHP의 공간객체를 천안시 두 구만 골라 EPSG:5179 좌표로 읽는다."""
    for record, geom in _read_map(source, audit):
        if record.A3[:5] not in DISTRICTS and record.A23 not in DISTRICTS:
            continue
        yield geom, record.A26


def building_layers(source, grid, audit, *, projected=False):
    """외곽선의 내부 대표점 한 개씩을 집계한다. 층수 미상 건물도 밀도에 포함한다."""
    counts = np.zeros(grid.shape, dtype='uint32')
    floors = np.zeros(grid.shape, dtype='uint8')
    seen = set()
    reader = gis_shapes if projected else wfs_shapes
    for geom, n in reader(source, audit):
        audit['buildingRows'] += 1
        if geom is None or geom.is_empty or not geom.is_valid:
            audit['skippedGeometry'] += 1
            continue
        point = geom.representative_point()
        lon, lat = inverse(point.x, point.y) if projected else (point.x, point.y)
        pos = grid.index(lon, lat)
        if pos is None:
            audit['outside'] += 1
            continue
        # 같은 도형이 여러 번 나오면 수는 한 번만 더하고 층수는 유효한 최댓값을 쓴다.
        shape = sh.MultiPolygon([geom]) if geom.geom_type == 'Polygon' else geom
        key = shape.normalize().wkb
        if key not in seen:
            seen.add(key)
            counts[pos] += 1
        else:
            audit['repeatedGeometry'] += 1
        if type(n) in (int, float) and isfinite(n) and 1 <= n <= 120 and int(n) == n:
            floors[pos] = max(int(floors[pos]), min(60, int(n)))
            audit['validFloorRows'] += 1
        else:
            audit['unknownFloorRows'] += 1
    if not seen:
        raise ValueError('건축물 행 수 또는 대상 지역 확인 필요')
    audit['footprints'] = len(seen)
    audit['countCappedCells'] = int(np.count_nonzero(counts > 255))
    return dict(buildings=np.minimum(counts, 255).astype('uint8'), heightClass=floors)


def encode(grid, dem, water, forest, buildings, heightClass):
    """원본 속성·도형·식별자가 빠진 고정 형식만 공개한다."""
    output = dict(version=1, bounds=grid.bounds, width=grid.width, height=grid.height)
    for key, values in dict(dem=dem, water=water, forest=forest,
                            buildings=buildings, heightClass=heightClass).items():
        if values.shape != grid.shape or values.dtype != np.dtype('<u2' if key == 'dem' else 'uint8'):
            raise ValueError(f'{key} 격자 크기 또는 자료형 오류')
        if (key in ('water', 'forest') and values.max() > 1) or (key == 'heightClass' and values.max() > 60):
            raise ValueError(f'{key} 허용 범위 초과')
        output[key] = b64encode(values.tobytes(order='C')).decode('ascii')
    return output


def build(folder, pbf, gis, buildings=None):
    grid = city_grid()
    audit = Counter()
    z = elevation(folder, grid)
    masks = osm_masks(pbf, grid, audit)
    shapes = building_layers(buildings or gis, grid, audit, projected=buildings is None)
    audit['demMissing'] = int(np.count_nonzero(z == NODATA))
    if audit['demMissing'] == z.size:
        raise ValueError('표고 범위 오류')
    audit['demRange'] = [int(z.min()), int(z[z != NODATA].max())]
    for key, layer in {**masks, **shapes}.items():
        audit[key+'Cells'] = int(np.count_nonzero(layer))
    return encode(grid, z, **masks, **shapes), dict(audit)


if __name__ == '__main__':
    tmp = ROOT/'.tmp'
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dem', type=Path, default=tmp/'atlas-relief')
    parser.add_argument('--pbf', type=Path, default=tmp/'atlas-walk/korea.osm.pbf')
    group = parser.add_mutually_exclusive_group()
    group.add_argument('--gis', type=Path, default=tmp/'atlas-homes/AL_D010_44_20261209.zip',
                       help='충남 GIS건물통합정보 전체 ZIP')
    group.add_argument('--buildings', type=Path, help='비교 전용 WFS 캐시 JSONL')
    parser.add_argument('--output', type=Path, default=tmp/'atlas-city/terrain-all.json')
    args = parser.parse_args()
    result, stats = build(args.dem, args.pbf, args.gis, args.buildings)
    write_json(args.output, result)
    print(result['bounds'], result['width'], result['height'], stats)
