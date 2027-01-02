"""천안시 법정동·리 주민등록인구를 기존 500m 격자와 교차해 보행 분석용으로 집계한다."""
import argparse
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np
import shapely as sh

from ..cheonan import project
from ..shelters import ROOT, write_json
from . import grid_data
from .buildings import _match, _read_map, _serial
from .evidence import DISTRICTS, count_buildings, ledger_rows
from .population import anchor, apportion, lonlat, raster_samples, registration, spatial_index


def city_index(grid):
    """지도에는 법정동 8자리·리 10자리 코드를 유지한다. 대장·주민등록 자료만 10자리다."""
    areas, squares = spatial_index(grid, city=True)
    ids = [row[1] for row in squares.values()]
    if len(set(ids)) != len(ids) or len(ids) != sum(map(len, grid['codes'].values())):
        raise ValueError('천안시 500m 원본 격자 누락 또는 중복')
    for code, area in areas.items():
        if not code.isdigit() or code[:5] not in DISTRICTS or area['geometry'].area <= 0:
            raise ValueError('법정동·리 코드 또는 도형 확인 필요')
        area.update(gu=DISTRICTS[code[:5]][3:], registrationCode=code.ljust(10, '0'))
    if len({a['registrationCode'] for a in areas.values()}) != len(areas):
        raise ValueError('법정동코드 변환 중 중복')
    return areas, squares


def fragments(samples, areas, squares):
    # 중심점이 전혀 없는 대흥동·오룡동도 각 화소가 실제로 속한 동에 집계한다.
    # 경계 단순화에 따른 겹침은 코드순으로 한 번만 반영한다.
    xs, ys, weights = samples
    codes = sorted(areas)
    boundaries = sh.STRtree([areas[code]['geometry'] for code in codes])
    indices, owners = boundaries.query(sh.points(xs, ys), predicate='within')
    assigned = np.full(len(xs), len(codes), dtype=int)
    np.minimum.at(assigned, indices, owners)
    groups = defaultdict(lambda: defaultdict(list))
    for i in np.flatnonzero(assigned != len(codes)):
        x, y = float(xs[i]), float(ys[i])
        key = int(x//500), int(y//500)
        if key in squares:
            groups[codes[assigned[i]]][key].append((x, y, float(weights[i])))
    return groups


def allocate(areas, squares, groups, register):
    rows, cells = {}, []
    for code, area in sorted(areas.items()):
        regcode = area['registrationCode']
        people, older = register.get(regcode, (None, None))
        tiles = [(key, points, sum(p[2] for p in points)) for key, points in sorted(groups[code].items())]
        assigned = apportion(people or 0, [w for _, _, w in tiles])
        aged = apportion(older or 0, assigned)
        if sum(assigned) != (people or 0) or sum(aged) != (older or 0):
            raise ValueError(f'법정구역 총인구 또는 고령층 배분 불일치 {code}')
        rows[code] = dict(name=area['name'], gu=area['gu'], zone=area['zone'], registrationCode=regcode,
                          people=people, older=older, fragments=len(tiles), origins=sum(n > 0 for n in assigned))
        for (key, points, _), n, k in zip(tiles, assigned, aged):
            if not n:
                continue
            center = anchor(points, [], area['geometry'])
            lon, lat = lonlat(center)
            x, y = project(lon, lat)
            if (not sh.contains_xy(area['geometry'], x, y) or (int(x//500), int(y//500)) != key
                    or not 0 <= k <= n):
                raise ValueError(f'격자 출발점 위치 또는 인원 확인 필요 {code}')
            gid = squares[key][1]
            cells.append(dict(key=f'{code}-{gid}', id=gid, code=code, lon=lon, lat=lat, people=n, older=k))
    return rows, cells


def attach_ledger(ledger, gis, areas, rows):
    records = list(ledger_rows(ledger))
    by_id = {a['registrationCode']: a for a in areas.values()}
    districts, buildings = count_buildings(records, by_id)
    excluded = sum(r[8]+r[9] not in by_id for r in records)
    # 행정구역 단위 일대일 검증 건수만 남긴다. 주택별 위치·세대수·식별자는 내보내지 않는다.
    homes = [r for r in records if r[8]+r[9] in by_id and r[23] == '0' and r[34] in ('01000', '02000')]
    if len({_serial(r) for r in homes}) != len(homes):
        raise ValueError('건축물대장 일련번호 중복')
    audit = dict(gisRows=0, missingId=0, unmatchedLedgerArea=excluded, ledgerHousing=len(homes))
    matches = _match(_read_map(gis, audit), homes, by_id, audit)
    linked = Counter(r[8]+r[9] for r in homes if r[0] in matches)
    if not matches or sum(linked.values()) != len(matches):
        raise ValueError('GIS건물통합정보 대조 실패')
    for row in rows.values():
        regcode = row['registrationCode']
        row.update(ledger=buildings[regcode], matched=linked[regcode])
    return districts, audit


def build(population, census, ledger, gis):
    areas, squares = city_index(grid_data())
    if Counter(map(len, areas)) != {8: 31, 10: 148}:
        raise ValueError('천안시 31동·148리 경계를 확인하세요.')
    month, register = registration(census, {a['registrationCode']: a for a in areas.values()}, city=True)
    if month != '2026-11-30' or any(len(c) == 8 and a['registrationCode'] not in register for c, a in areas.items()):
        raise ValueError('2026년 11월 주민등록인구·법정동 누락 확인 필요')
    rows, cells = allocate(areas, squares, fragments(raster_samples(population), areas, squares), register)
    districts, audit = attach_ledger(ledger, gis, areas, rows)
    return dict(registration=month, worldPop='KOR 2025 R2025A v1', ledgerMonth='2026-11',
                gridSize=500, gridCount=len(squares), districts=districts, audit=audit, areas=rows, cells=cells,
                attribution='행정안전부 15099158 · WorldPop CC BY 4.0 doi:10.5258/SOTON/WP00839 · '
                            '국토교통부 브이월드 행정구역도·GIS건물통합정보(가공) · 건축HUB 표제부')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--population', type=Path, required=True, help='2025 WorldPop GeoTIFF')
    parser.add_argument('--registration', type=Path, required=True, help='2026년 11월 법정동 주민등록인구 CSV')
    parser.add_argument('--ledger', type=Path, required=True, help='전국 건축물대장 표제부 ZIP')
    parser.add_argument('--gis', type=Path, required=True, help='충남 GIS건물통합정보 전체 SHP ZIP')
    args = parser.parse_args()
    model = build(args.population, args.registration, args.ledger, args.gis)
    write_json(ROOT/'.tmp/atlas-city/demand.json', model)
    print(model['audit'])
    for size in (8, 10):
        rows = [v for c, v in model['areas'].items() if len(c) == size]
        print('구역', len(rows), '결측', [r['name'] for r in rows if r['people'] is None],
              {k: sum(v[k] or 0 for v in rows) for k in ('people', 'older', 'origins', 'matched')})
