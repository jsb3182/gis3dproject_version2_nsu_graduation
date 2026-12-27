"""공개 지도에는 대장번호·지번·주소 없이 연구용 번호와 분석에 사용한 항목만 제공한다."""
from collections import Counter
import shapely as sh

from ..shelters import ROOT, write_json
from .population import lonlat


def offsets(polygons, center):
    """WGS84 소수점 6자리. 대표점 기준의 정수 차분으로 내부 링까지 보존한다."""
    def ring_offsets(ring):
        if len(ring) < 4 or tuple(ring[0]) != tuple(ring[-1]):
            raise ValueError('건물 외곽선이 닫히지 않았습니다.')
        return [round((v-center[i])*1e6) for pt in ring[:-1] for i, v in enumerate(pt)]
    packed = [[ring_offsets(ring) for ring in poly] for poly in polygons]
    parts = [sh.Polygon(rings[0], rings[1:]) for rings in
             [[list(zip(r[::2], r[1::2])) for r in poly] for poly in packed]]
    rounded = sh.MultiPolygon(parts)
    if rounded.is_valid:
        return packed
    # 매우 짧은 변이 반올림으로 교차하는 경우만 보정한다. 대표점과 면적은 별도 검증한다.
    snapped = sh.set_precision(rounded.buffer(0), 1)
    if (not snapped.is_valid or snapped.is_empty or not snapped.contains(sh.Point(0, 0))
            or abs(snapped.area-rounded.area) > .001*rounded.area):
        raise ValueError('건물 대표점 또는 외곽선 정밀도 검증 오류')
    parts = sh.geometry.mapping(snapped)['coordinates']
    return [[[int(v) for pt in ring[:-1] for v in pt] for ring in poly]
            for poly in ([parts] if snapped.geom_type == 'Polygon' else parts)]


def add_homes(data, cells, audit):
    origins = {code: [] for code in data['areas']}
    people, older, buildings = Counter(), Counter(), Counter()
    mapped = 0
    for key, cell in sorted(cells.items()):
        code, n, senior = cell['area'], cell['people'], cell['older']
        home = key.startswith('B')
        if not home and not n:
            continue
        if n is None:
            if data['areas'][code]['people'] is not None:
                raise ValueError('건물별 인구 누락')
            senior = None
        elif not 0 <= senior <= n:
            raise ValueError('건물별 연령 배정 오류')
        center = lonlat(cell['xy'])
        entry = [key, *center, n, senior]
        if home:
            if not key[1:].isdigit() or not cell['polygons']:
                raise ValueError('건물 식별자·외곽선 검증 오류')
            buildings[code] += 1
            mapped += n or 0
            entry.extend([cell['kind'], cell['floors'], cell['height'], cell['units'],
                          cell['floorArea'], offsets(cell['polygons'], center)])
        origins[code].append(entry)
        people[code] += n or 0
        older[code] += senior or 0
    for code, area in data['areas'].items():
        if (people[code] != (area['people'] or 0) or older[code] != (area['older'] or 0)
                or buildings[code] > area['ledger']['housing']):
            raise ValueError('법정리 인구·주거동 검산 실패')
    if sum(buildings.values()) != audit['matched'] or not mapped:
        raise ValueError('주거용 건축물 연결 건수 확인 필요')
    del data['population'], data['olderPopulation']
    data.update(version=3, origins=origins, audit={**audit, 'mappedPeople': mapped,
                                              'gridPeople': sum(people.values())-mapped})
    data['attribution'] = '국토교통부 브이월드 GIS건물통합정보(가공) · '+data['attribution']


def publish_files(data):
    # 기존 격자 분석과 별도 버전으로 유지한다. 함수 번들과 Firebase 빌드에는 넣지 않는다.
    write_json(ROOT/'.tmp/atlas-homes/homes.json', data)
