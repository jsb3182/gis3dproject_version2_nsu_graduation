"""브이월드 건물 외곽선과 건축HUB 표제부를 일대일로 검증하고 법정리 인구를 배분한다."""
from collections import Counter, defaultdict, namedtuple
from datetime import datetime
import json
from math import isfinite
from os import PathLike
from pathlib import PurePosixPath
from random import Random
import re
from statistics import median
from zipfile import ZipFile

from pyproj import CRS, Transformer
import shapefile
import shapely as sh

from ..cheonan import inverse, project
from .evidence import DISTRICTS, ledger_rows
from .population import apportion, lonlat


# 2026년 11월 천안시 표제부의 구형 관리번호 접두부. 신형 22자리 번호는 자르지 않는다.
PREFIX = {'44131': '11691', '44133': '11701'}
FIELDS = ['A1', 'A2', 'A3', 'A8', 'A14', 'A19', 'A21', 'A23', 'A26']
MapRecord = namedtuple('MapRecord', FIELDS)
WFS_FIELDS = {'ufid', 'pnu', 'usability', 'totalarea', 'bldrgst_pk', 'geoidn', 'col_adm_se', 'grnd_flr'}


def _read_wfs(path, audit):
    """수집한 전국 건축물정보 레이어의 천안시 부분. 날짜는 수집일이며 원자료의 작성일과 다르다."""
    with open(path, encoding='utf-8-sig') as stream:
        header = json.loads(stream.readline())
        if (header.get('source') != 'lt_c_bldginfo' or type(header.get('count')) is not int
                or header['count'] < 1):
            raise ValueError('브이월드 건축물정보 WFS 수집 범위 확인 필요')
        audit['gisDate'] = datetime.strptime(header['date'], '%Y-%m-%d').date().isoformat()
        count = 0
        for count, line in enumerate(stream, 1):
            feature = json.loads(line)
            props = feature.get('properties')
            if feature.get('type') != 'Feature' or not isinstance(props, dict) or set(props) != WFS_FIELDS:
                raise ValueError('브이월드 건축물정보 WFS 필드 확인 필요')
            # 문자열로 받은 관리번호는 정수로 변환하지 않는다. 자릿수 손실은 다른 건물과의 오결합을 만든다.
            for name in WFS_FIELDS:
                value = props[name]
                if name in ('totalarea', 'grnd_flr'):
                    if value in (None, ''):
                        props[name] = None
                    elif type(value) not in (int, float) or not isfinite(value):
                        raise ValueError('WFS 면적·층수 형식 확인 필요')
                elif value is None:
                    props[name] = ''
                elif not isinstance(value, str):
                    raise ValueError('WFS 건물 식별자 형식 확인 필요')
                else:
                    props[name] = value.strip()
            rec = MapRecord(props['ufid'], props['pnu'], props['pnu'][:10], props['usability'],
                            props['totalarea'], props['bldrgst_pk'], props['geoidn'],
                            props['col_adm_se'], props['grnd_flr'])
            if rec.A23 not in DISTRICTS and rec.A3[:5] not in DISTRICTS:
                continue
            raw = feature.get('geometry')
            geom = None
            if raw and raw.get('type') in ('Polygon', 'MultiPolygon'):
                poly = sh.geometry.shape(raw)
                if not poly.is_empty and poly.is_valid and poly.area > 0:
                    west, south, east, north = poly.bounds
                    if not (124 < west < east < 132 and 33 < south < north < 39):
                        raise ValueError('WFS 건물 좌표계와 경도·위도 순서 확인 필요')
                    geom = sh.transform(sh.force_2d(poly), project, interleaved=False)
            yield rec, geom
        if count != header['count']:
            raise ValueError('WFS 수집 건수와 파일 행 수가 일치하지 않습니다.')


def _read_map(path, audit):
    """충남 전체 ZIP을 풀지 않고 읽는다. DBF 삭제 행이 있어도 SHX 순번으로 같은 도형을 찾는다."""
    with ZipFile(path) as archive:
        names = sorted(name for name in archive.namelist() if name.lower().endswith('.shp'))
        # 100만 행을 넘으면 동일한 기준일의 (2), (3) 등으로 나뉜다.
        hits = [re.fullmatch(r'AL_D010_44_(\d{8})(?:\((\d+)\))?\.shp', PurePosixPath(n).name) for n in names]
        if (not names or not all(hits) or len({h[1] for h in hits}) != 1 or
                sorted(int(h[2] or 1) for h in hits) != list(range(1, len(names)+1))):
            raise ValueError('충청남도 GIS건물통합정보 전체 SHP ZIP 필요')
        audit['gisDate'] = datetime.strptime(hits[0][1], '%Y%m%d').date().isoformat()
        for name in names:
            yield from _shapes(archive, name[:-4])


def _shapes(archive, stem):
    crs = CRS.from_wkt(archive.read(stem+'.prj').decode('utf-8-sig'))
    if not crs.is_projected or not crs.geodetic_crs.equals(CRS.from_epsg(4737), ignore_axis_order=True):
        raise ValueError('GIS건물통합정보 투영좌표계 확인 필요')
    convert = Transformer.from_crs(crs, 5179, always_xy=True).transform
    with archive.open(stem+'.shp') as shp, archive.open(stem+'.shx') as shx, archive.open(stem+'.dbf') as dbf, \
            shapefile.Reader(shp=shp, shx=shx, dbf=dbf, encoding='cp949') as data:
        if (data.shapeType != shapefile.POLYGON or data.numShapes != data.numRecords or
                [f[0] for f in data.fields[1:]] != [f'A{i}' for i in range(29)]):
            raise ValueError('GIS건물통합정보 열 또는 도형 확인 필요')
        for rec in data.iterRecords(fields=FIELDS):
            if rec.A23 not in DISTRICTS and rec.A3[:5] not in DISTRICTS:
                continue
            feature = data.shape(rec.oid)
            geom = None
            if feature.shapeType == shapefile.POLYGON:
                poly = sh.geometry.shape(feature.__geo_interface__)
                if poly.is_valid and not poly.is_empty and poly.area > 0:
                    geom = sh.transform(poly, convert, interleaved=False)
            yield rec, geom


def _serial(row):
    pk, gu = row[0], row[8]
    if pk.startswith(PREFIX[gu]) and len(pk) < 22:
        return gu, pk[5:]
    return gu, pk


def _match(records, homes, areas, audit):
    # 일련번호·건물통합식별번호·공간객체 식별값·도형 중 하나라도 중복이면 어느 쪽도 택하지 않는다.
    serials = Counter()
    ids = Counter()
    targets = {_serial(r) for r in homes}
    hits = {}
    for rec, geom in records:
        audit['gisRows'] += 1
        district = rec.A3[:5] if rec.A23 == '44130' and rec.A3[:5] in DISTRICTS else rec.A23
        serial = (district, rec.A19)
        keys = [('A1', rec.A1)]
        if rec.A21 and rec.A21 != 'NN':
            keys.append(('A21', rec.A21))
        if geom is not None:
            normalized = geom if geom.geom_type == 'MultiPolygon' else sh.MultiPolygon([geom])
            keys.append(('footprint', normalized.normalize().wkb))
        ids.update(keys)
        if not rec.A19:
            audit['missingId'] += 1
            continue
        serials[serial] += 1
        if serial in targets:
            hits[serial] = rec, geom, keys
    audit['duplicateSerial'] = sum(n > 1 for n in serials.values())
    audit['duplicateShape'] = sum(n > 1 for (kind, _), n in ids.items() if kind == 'footprint')
    matches = {}
    reasons = Counter()
    for row in homes:
        serial = _serial(row)
        code = row[8]+row[9]
        if serial not in hits:
            reasons['noSerial'] += 1
            continue
        rec, geom, keys = hits[serial]
        if serials[serial] != 1 or rec.A1 in ('', 'NN') or any(ids[k] != 1 for k in keys):
            reasons['ambiguous'] += 1
            continue
        if row[10] not in ('0', '1') or rec.A3 != code or rec.A2 != code+str(int(row[10])+1)+row[11]+row[12]:
            reasons['parcel'] += 1
            continue
        if (rec.A8 != row[34] or rec.A26 != int(row[43] or 0) or rec.A14 is None or
                not isfinite(rec.A14) or abs(rec.A14-float(row[28] or 0)) > .01):
            reasons['attributes'] += 1
            continue
        if geom is None or not areas[code]['geometry'].covers(geom.representative_point()):
            reasons['geometry'] += 1
            continue
        matches[row[0]] = geom
    audit['reasons'] = dict(reasons)
    audit['matched'] = len(matches)
    return matches


def _units(row):
    # 가구수와 세대수가 모두 기재된 경우가 있어 더하지 않는다.
    return max(int(row[40] or 0), int(row[41] or 0))


def _weight(row, typical):
    if _units(row):
        return _units(row)
    # 주용도가 공동주택이어도 경비실·상가·지하주차장 등에는 추정 인구를 만들지 않는다.
    if not re.search('주택|아파트|기숙사', row[36]) or not int(row[43] or 0):
        return 0
    if row[34] == '01000':
        return 1
    return float(row[28] or 0)/typical if typical else 0


def _origin(row, geom, n, seniors):
    xy = geom.representative_point().coords[0]
    geo = sh.transform(geom, inverse, interleaved=False)
    parts = sh.geometry.mapping(geo)['coordinates']
    polygons = [parts] if geo.geom_type == 'Polygon' else parts
    lon, lat = lonlat(xy)
    return dict(area=row[8]+row[9], people=n, older=seniors, xy=xy, lon=lon, lat=lat,
                polygons=[[[[round(x, 7), round(y, 7)] for x, y in ring] for ring in poly] for poly in polygons],
                floors=int(row[43] or 0), height=float(row[42] or 0), floorArea=float(row[28] or 0),
                units=_units(row), kind=row[34])


def _spread(total, weights, seed):
    # 같은 크기 주택의 정수 잔여분이 대장 등록순이나 특정 주택단지에 몰리지 않도록 동률 순서만 섞는다.
    order = list(range(len(weights)))
    Random(seed).shuffle(order)
    result = [0]*len(order)
    for i, n in zip(order, apportion(total, [weights[j] for j in order])):
        result[i] = n
    return result


def _allocate(rows, homes, matches, fallback, audit):
    groups, grids = defaultdict(list), defaultdict(list)
    unit_area = []
    for row in homes:
        groups[row[8]+row[9]].append(row)
        if row[34] == '02000' and _units(row) and float(row[28] or 0) > 0:
            unit_area.append(float(row[28])/_units(row))
    typical = median(unit_area) if unit_area else None
    for key, grid in sorted(fallback.items()):
        if grid['people']:
            grids[grid['area']].append((key, grid))

    cells, summary = {}, {}
    index = 0
    for code, info in sorted(rows.items()):
        people, older = info['people'], info['older']
        if (people is None) != (older is None) or not 0 <= (older or 0) <= (people or 0):
            raise ValueError('법정리 연령별 인구 확인 필요')
        titles = sorted(groups[code], key=lambda r: r[0])
        weights = [_weight(r, typical) for r in titles]
        # 미연결 주택을 포함한 전체 대장에 먼저 정수 배분해 매칭률에 따른 과대평가를 줄인다.
        counts = _spread((people or 0) if any(weights) else 0, weights, code+'-people')
        seniors = _spread((older or 0) if any(weights) else 0, counts, code+'-older')
        assigned = aged = matched = 0
        for row, n, k in zip(titles, counts, seniors):
            if row[0] not in matches:
                continue
            index += 1
            matched += 1
            assigned += n
            aged += k
            cells[f'B{index:05d}'] = _origin(row, matches[row[0]], n if people is not None else None,
                                            k if older is not None else None)
        # 건물 위치를 확인하지 못한 몫은 기존 리 내 500m 인구분포에만 배분한다.
        left, remaining = (people or 0)-assigned, (older or 0)-aged
        residual = apportion(left, [g['people'] for _, g in grids[code]])
        for (key, grid), n, k in zip(grids[code], residual, apportion(remaining, residual)):
            if n:
                if key in cells or key.startswith('B') or not grid['xy']:
                    raise ValueError('보전용 격자 위치·코드 확인 필요')
                cells[key] = dict(grid, people=n, older=k)
        summary[code] = dict(ledgerHousing=len(titles), matched=matched,
                             buildingPeople=assigned if people is not None else None,
                             buildingOlder=aged if older is not None else None,
                             fallbackPeople=left if people is not None else None,
                             fallbackOlder=remaining if older is not None else None)
    audit['byArea'] = summary
    audit['areaPerUnit'] = typical
    for field in ('buildingPeople', 'buildingOlder', 'fallbackPeople', 'fallbackOlder'):
        audit[field] = sum(s[field] or 0 for s in summary.values())
    return cells


def building_demand(gis_zip, ledger, rows, areas, fallback):
    """법정리별 합계와 고령층을 보존한 건물·보전격자 출발점 및 비식별 검증 집계를 반환한다."""
    records = ledger_rows(ledger) if isinstance(ledger, (str, PathLike)) else ledger
    homes = [r for r in records if r[8]+r[9] in rows and r[23] == '0' and r[34] in ('01000', '02000')]
    if (not homes or len({r[0] for r in homes}) != len(homes) or len({_serial(r) for r in homes}) != len(homes)
            or any(not r[0].isdigit() or not _serial(r)[1] for r in homes)):
        raise ValueError('주거용 주건축물 표제부 식별자 중복 또는 누락')
    wfs = isinstance(gis_zip, (str, PathLike)) and str(gis_zip).lower().endswith('.jsonl')
    audit = dict(ledgerHousing=len(homes), gisRows=0, missingId=0, source='WFS' if wfs else 'SHP')
    features = _read_wfs(gis_zip, audit) if wfs else _read_map(gis_zip, audit)
    matches = _match(features, homes, areas, audit)
    if not matches:
        raise ValueError('일대일 검증된 주거용 주건축물 없음')
    return _allocate(rows, homes, matches, fallback, audit), audit
