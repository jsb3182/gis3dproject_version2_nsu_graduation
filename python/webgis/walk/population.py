"""법정리별 주민등록 합계를 보존하고 WorldPop 분포로 격자별 출발 수요를 추정한다."""
from collections import defaultdict
import csv
from math import floor, isfinite
import re

import numpy as np
import shapely as sh
from pyproj import CRS

from ..cheonan import project, inverse
from . import extent


def registration(path, areas, *, city=False):
    results = {}
    months = set()
    with path.open(encoding='cp949', newline='') as stream:
        reader = csv.DictReader(stream)
        age = {name: int(m[1]) for name in reader.fieldnames
               if (m := re.fullmatch(r'(\d+)세(?:이상)?\s*[남여]자', name))}
        if any(list(age.values()).count(i) != 2 for i in range(111)):
            raise ValueError('연령별 인구 열 누락')
        for row in reader:
            key = row['법정동코드']
            if key not in areas:
                if key.startswith(('44131', '44133')) and (city or row['리명'].strip()):
                    raise ValueError('천안시 법정구역 경계 갱신 필요')
                continue
            if key in results or areas[key]['name'] != (row['읍면동명']+' '+row['리명']).strip():
                raise ValueError(f'중복 또는 명칭 불일치 {key}')
            total = int(row['계'])
            if (total != int(row['남자'])+int(row['여자']) or total != sum(int(row[k]) for k in age)
                    or any(int(row[k]) < 0 for k in age)):
                raise ValueError(f'주민등록 합계 불일치 {key}')
            months.add(row['기준연월'])
            results[key] = (total, sum(int(row[k]) for k, years in age.items() if years >= 65))
    if len(months) != 1 or len(results) < .95*len(areas):
        raise ValueError('입력 월 또는 연결한 법정리 수 확인 필요')
    return months.pop(), results


def apportion(total, weights):
    """최대 잔여법. 가중치 0인 칸에는 배분하지 않는다."""
    denom = sum(weights)
    if total < 0 or any(w < 0 or not isfinite(w) for w in weights) or (total and not denom):
        raise ValueError('인구 배분 근거 부족')
    if not total:
        return [0]*len(weights)
    quotas = [total*w/denom for w in weights]
    result = list(map(floor, quotas))
    for i in sorted(range(len(weights)), key=lambda i: result[i]-quotas[i])[:total-sum(result)]:
        result[i] += 1
    return result


def spatial_index(grid, *, city=False):
    areas, squares = {}, {}
    if (grid['size'], grid['crs']) != (500, 'EPSG:5179'):
        raise ValueError('천안시 500m 격자만 지원')
    for zone, region in grid['regions'].items():
        for row in region['rows']:
            code = row['code']
            if len(code) != 10 and not (city and len(code) == 8 and row['name'].endswith('동')):
                continue
            if code in areas:
                raise ValueError('법정구역 중복')
            geom = sh.geometry.shape({'type': 'MultiPolygon', 'coordinates': row['polygons']})
            geom = sh.transform(sh.make_valid(geom), project, interleaved=False)
            sh.prepare(geom)
            areas[code] = dict(name=row['name'], geometry=geom, zone=zone, cells=[])
            for i in row['cells']:
                x, y = project(*region['grid'][i])
                key = (int(x//500), int(y//500))
                if key in squares or abs(x % 500-250) > .1 or abs(y % 500-250) > .1:
                    raise ValueError('격자 위치 확인 필요')
                squares[key] = code, grid['codes'][zone][i]
                areas[code]['cells'].append(key)
    return areas, squares


def raster_samples(tif):
    import rasterio
    from rasterio.windows import from_bounds

    with rasterio.open(tif) as src:
        if not CRS.from_wkt(src.crs.to_wkt()).equals(CRS.from_epsg(4326), ignore_axis_order=True) or src.count != 1 or any(abs(r*1200-1) > .001 for r in src.res):
            raise ValueError('WorldPop 3초각 인구수 GeoTIFF 필요')
        window = from_bounds(*extent(), src.transform).round_offsets().round_lengths()
        image = src.read(1, window=window, masked=True)
        valid = image.compressed()
        if not len(valid) or not np.isfinite(valid).all() or valid.min() < 0:
            raise ValueError('인구 래스터 검증 실패')
        yy, xx = np.nonzero(~np.ma.getmaskarray(image))
        xs, ys = project(*(src.window_transform(window) * (xx+.5, yy+.5)))
    return xs, ys, image.data[yy, xx]


def points(tif, areas, squares):
    groups = defaultdict(list)
    for x, y, weight in zip(*raster_samples(tif)):
        key = int(x//500), int(y//500)
        if key in squares and sh.contains_xy(areas[squares[key][0]]['geometry'], x, y):
            groups[key].append((float(x), float(y), float(weight)))
    return groups


def anchor(tiles, buildings, geometry):
    # 인구 화소의 무게중심을 기본으로 한다. 주거 용도가 명시된 건물만 보조 위치로 사용한다.
    def mean(rows):
        total = sum(p[2] for p in rows)
        return tuple(sum(p[i]*p[2] for p in rows)/total for i in (0, 1))

    base = mean(tiles)
    if buildings:
        base = tuple((a+b)/2 for a, b in zip(base, mean(buildings)))
    if not sh.contains_xy(geometry, *base):
        base = min((p[:2] for p in tiles if p[2]), key=lambda p: (p[0]-base[0])**2+(p[1]-base[1])**2)
    return base


def demand(tif, census, areas, squares, homes):
    month, register = registration(census, areas)
    raster = points(tif, areas, squares)
    cells, summary = {}, {}
    for code, area in areas.items():
        keys = area['cells']
        total, older = register.get(code, (None, None))
        weights = [sum(p[2] for p in raster[k]) if raster[k] else None for k in keys]
        n = apportion(total or 0, [w or 0 for w in weights])
        seniors = apportion(older or 0, n)
        for i, key in enumerate(keys):
            coord = anchor(raster[key], homes[key], area['geometry']) if n[i] else None
            cells[squares[key][1]] = dict(area=code, people=n[i] if total is not None and weights[i] is not None else None,
                                           older=seniors[i], xy=coord, houses=len(homes[key]))
        summary[code] = dict(people=total, older=older, buildings=sum(len(homes[k]) for k in keys),
                             missing=weights.count(None), anchored=sum(bool(homes[k]) and bool(n[i]) for i, k in enumerate(keys)))
    return month, summary, cells


def lonlat(xy):
    return [round(t, 6) for t in inverse(*xy)]
