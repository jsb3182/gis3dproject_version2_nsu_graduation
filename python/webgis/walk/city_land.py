"""천안시 교차점의 용도지역과 인근 국공유 필지·국공립학교를 대조하는 연구용 선별 도구."""
import argparse
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import date
import json
import os
from pathlib import Path
import time
from urllib.parse import urlencode
from urllib.request import urlopen

import numpy as np
import shapely as sh

from ..cheonan import project
from ..shelters import ROOT, write_json
from .wfs import split

CACHE = ROOT/'.tmp/atlas-city'
ZONES = ('lt_c_uq111', 'lt_c_uq112', 'lt_c_uq113', 'lt_c_uq114')
EXTENT = (36.616, 127.005, 36.976, 127.437)
PARCEL = {'08': '대', '10': '학교용지', '11': '주차장'}
EXCLUDED = {'농림지역', '자연환경보전지역', '보전녹지지역', '보전관리지역'}
RADIUS = 100


def schools(source):
    """한국교육시설안전원 전국초중등학교위치표준데이터에서 운영 국공립 학교만 사용한다."""
    selected = {}
    for r in source['records']:
        if ('천안시 ' not in (r['소재지도로명주소'] or '') or r['운영상태'] != '운영'
                or r['설립형태'] not in ('국립', '공립')):
            continue
        x, y = float(r['경도']), float(r['위도'])
        if not (127 < x < 127.45 and 36.6 < y < 37) or r['학교ID'] in selected:
            raise ValueError('학교 위치 또는 학교ID 확인 필요')
        selected[r['학교ID']] = (x, y)
    if not selected:
        raise ValueError('천안시 국공립 학교 자료 누락')
    return [selected[k] for k in sorted(selected)]


def query(layer, box):
    """브이월드 WFS 공식 사양으로 수집. 인증값과 전체 요청 URL은 기록하지 않는다."""
    own = layer == 'dt_d160'
    if layer not in ZONES and not own:
        raise ValueError('허용하지 않은 자료')
    s, w, n, e = box
    if not (36.6 <= s < n <= 37 and 127 <= w < e <= 127.45):
        raise ValueError('조회 범위 확인 필요')
    params = dict(service='WFS', request='GetFeature', typename=layer, output='application/json',
                  srsname='EPSG:4326', bbox=','.join(map(str, box)), key=os.environ['ATLAS_VWORLD_KEY'],
                  domain=os.environ['ATLAS_SITE_ORIGIN'])
    params.update(dict(version='1.1.0', maxfeatures=1000) if own else dict(version='2.0.0', count=1000))
    try:
        with urlopen('https://api.vworld.kr/req/wfs?'+urlencode(params), timeout=45) as res:
            page = json.load(res)
        total = int(page.get('totalFeatures', page.get('numberMatched')))
        rows = []
        for f in page['features']:
            p = f['properties']
            if own:
                if (p['lbl'] == '국유지' and p['posesn_se_code'] in ('02', '04', '05')
                        and p['lndcgr_code'] in PARCEL and (p['pnu'] or '')[:5] in ('44131', '44133')):
                    rows.append([p['lndcgr_code'], f['geometry']])
            elif p['sido_name'] == '충청남도':
                rows.append([f['id'], p['uname'], p['ucode'], f['geometry']])
        return dict(total=total, returned=len(page['features']), rows=rows)
    except Exception:
        raise OSError('브이월드 WFS 응답·도메인·이용량 확인 필요') from None


def collect_zones(folder, read=query):
    for layer in ZONES:
        pending, items, calls = [EXTENT], {}, 0
        while pending:
            box = pending.pop()
            calls += 1
            if calls > 140:
                raise ValueError('용도지역 수집 범위 초과')
            page = read(layer, box)
            if page['total'] > 1000:
                pending.extend(split(box))
                continue
            if page['total'] != page['returned']:
                raise ValueError('용도지역 응답 개수 확인 필요')
            for key, *feature in page['rows']:
                items[key] = feature
        if not items:
            raise ValueError('용도지역 자료 없음')
        write_json(folder/(layer+'.json'), dict(layer=layer, rows=list(items.values()),
                                                calls=calls, date=date.today().isoformat()))


def parcel_boxes(points):
    # 중심점에서 100m까지 조회할 수 있도록 경위도 여백을 둔다.
    buckets = defaultdict(list)
    for x, y in points:
        buckets[int((x-127)*100), int((y-36)*100)].append((x, y))
    for _, group in sorted(buckets.items(), key=lambda pair: (-len(pair[1]), pair[0])):
        xs, ys = zip(*group)
        yield tuple(round(v, 6) for v in (min(ys)-.0011, min(xs)-.0013, max(ys)+.0011, max(xs)+.0013))


def collect_parcels(points, folder, read=query):
    """브이월드 WFS 1.1 토지소유공간정보. 사유 필지·식별정보는 저장하지 않는다."""
    folder = Path(folder)/'parcels'
    folder.mkdir(parents=True, exist_ok=True)
    pending = list(parcel_boxes(points))

    def tile(box):
        path = folder/('_'.join(map(str, box))+'.json')
        if path.exists():
            return json.loads(path.read_bytes())['total']
        for retry in range(3):
            try:
                page = read('dt_d160', box)
            except OSError:
                if retry == 2:
                    raise
                time.sleep(1+retry)
                continue
            total = int(page['total'])
            if total < 0 or (total <= 1000 and total != page['returned']):
                raise ValueError('국공유 필지 응답 건수 확인 필요')
            write_json(path, dict(total=total, rows=page['rows'] if total <= 1000 else []))
            return total

    checked = 0
    with ThreadPoolExecutor(max_workers=4) as pool:
        while pending:
            batch, pending = pending[:16], pending[16:]
            checked += len(batch)
            if checked > 1800:
                raise ValueError('조회 범위 확인 필요')
            for box, count in zip(batch, pool.map(tile, batch)):
                if count > 1000:
                    if min(box[2]-box[0], box[3]-box[1]) < .0001:
                        raise ValueError('필지 응답이 조회 한도를 초과합니다.')
                    pending.extend(split(box))
    return checked


def select(zones, meters, kind, school):
    """용도지역은 교차점 기준이며, 국공유 필지까지의 거리와 학교까지의 거리를 구분한다."""
    known = kind in PARCEL and 0 <= meters <= RADIUS
    zone = ' / '.join(sorted(zones)) if zones else '미확인'
    status = 'review'
    if zone in EXCLUDED:
        status = 'exclude'
    elif known and len(zones) == 1 and zone.endswith(('주거지역', '상업지역', '계획관리지역')):
        status = 'priority'
    return dict(zone=zone, status=status, public=True if known else None,
                publicMeters=round(meters) if known else None, parcel=PARCEL[kind] if known else None,
                school=round(school))


def load_parcels(folder):
    seen = {}
    for path in sorted((folder/'parcels').glob('*.json')):
        for kind, geom in json.loads(path.read_bytes())['rows']:
            if kind not in PARCEL:
                raise ValueError('국공유 검토 지목 확인 필요')
            polygon = sh.geometry.shape(geom)
            seen[kind, polygon.wkb] = polygon
    return [(k[0], v) for k, v in seen.items()]


def screen(points, zones, lots, school_points):
    xyz = np.asarray(points, dtype=float)
    if xyz.size == 0:
        return []
    if xyz.ndim != 2 or xyz.shape[1] != 2 or not np.all(np.isfinite(xyz)):
        raise ValueError('경위도 좌표 쌍 필요')
    if np.any((xyz < [127, 36.60]) | (xyz > [127.45, 37])):
        raise ValueError('천안시 범위 밖 좌표')
    if not len(school_points):
        raise ValueError('천안시 국공립 학교 자료 누락')
    locations = sh.points(xyz)
    metric = sh.transform(locations, project, interleaved=False)
    memberships = [set() for _ in points]
    if zones:
        names, shapes = zip(*zones)
        geometries = np.array(shapes)
        broken = ~sh.is_valid(geometries)
        geometries[broken] = sh.make_valid(geometries[broken])
        for i, j in sh.STRtree(geometries).query(locations, predicate='intersects').T:
            memberships[i].add(names[j] or '미확인')
    school_tree = sh.STRtree(sh.transform(sh.points(school_points), project, interleaved=False))
    distances = sh.distance(metric, school_tree.geometries[school_tree.nearest(metric)])
    nearest = [(float('inf'), '') for _ in points]
    if lots:
        kinds, shapes = zip(*lots)
        polygons = sh.transform(np.asarray(shapes), project, interleaved=False)
        broken = ~sh.is_valid(polygons)
        polygons[broken] = sh.make_valid(polygons[broken])
        pairs, meters = sh.STRtree(polygons).query_nearest(metric, max_distance=RADIUS, return_distance=True)
        for (i, j), dist in zip(pairs.T, meters):
            nearest[i] = min(nearest[i], (float(dist), kinds[j]))
    return [select(codes, dist, kind, float(school))
            for codes, (dist, kind), school in zip(memberships, nearest, distances)]


def classify(points, folder=CACHE):
    """WGS84 (경도, 위도) 목록을 입력 순서대로 반환한다. 국공유 필지 미확인은 null이다."""
    zones = []
    for layer in ZONES:
        page = json.loads((folder/(layer+'.json')).read_bytes())
        if page['layer'] != layer:
            raise ValueError('용도지역 계층 확인 필요')
        zones.extend((name, sh.geometry.shape(geom)) for name, _, geom in page['rows'])
    school_points = json.loads((folder/'schools.json').read_bytes())
    return screen(list(points), zones, load_parcels(folder), school_points)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--schools', required=True, type=Path, help='전국초중등학교위치표준데이터 JSON')
    parser.add_argument('--graph', required=True, type=Path, help='후보가 포함된 도시 그래프 JSON')
    parser.add_argument('--folder', type=Path, default=CACHE)
    args = parser.parse_args()
    candidates = json.loads(args.graph.read_bytes())['candidates']
    coordinates = [(p['lon'], p['lat']) for p in candidates]
    write_json(args.folder/'schools.json', schools(json.loads(args.schools.read_bytes())))
    collect_zones(args.folder)
    print('국공유지 조회 구역', collect_parcels(coordinates, args.folder))
    print('입지 분류', len(classify(coordinates, args.folder)))
