"""브이월드 건축물정보 WFS 2.0에서 천안 법정리 범위를 분할 조회한다."""
import argparse
from collections import deque
from datetime import datetime, timedelta, timezone
import json
import os
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import urlopen

import shapely as sh

from . import grid_data
from .buildings import WFS_FIELDS
from .evidence import DISTRICTS

LAYER = 'lt_c_bldginfo'


def boxes(grid):
    polygons = [sh.make_valid(sh.geometry.shape(dict(type='MultiPolygon', coordinates=r['polygons'])))
                for v in grid['regions'].values() for r in v['rows'] if len(r['code']) == 10]
    bounds = sh.union_all(polygons).buffer(.0003)
    if not sh.box(127.005, 36.616, 127.437, 36.976).covers(bounds):
        raise ValueError('천안시 법정리 수집 범위 재검토 필요')
    for i in range(18):
        for j in range(18):
            s, w = 36.616+i*.020, 127.005+j*.024
            if bounds.intersects(sh.box(w, s, w+.024, s+.020)):
                yield tuple(round(v, 6) for v in (s, w, s+.020, w+.024))


def split(box):
    s, w, n, e = box
    if n-s > (e-w)*.8:
        m = round((s+n)/2, 7)
        return (s, w, m, e), (m, w, n, e)
    m = round((w+e)/2, 7)
    return (s, w, n, m), (s, m, n, e)


def fetch(box):
    # 키는 호출 중에만 읽는다. 예외 메시지에 요청 주소가 포함되지 않도록 한다.
    params = dict(service='WFS', version='2.0.0', request='GetFeature', typename=LAYER,
                  count=1000, output='application/json', srsname='EPSG:4326',
                  bbox=','.join(map(str, box)), key=os.environ['ATLAS_VWORLD_KEY'],
                  domain=os.environ['ATLAS_SITE_ORIGIN'])
    try:
        with urlopen('https://api.vworld.kr/req/wfs?'+urlencode(params), timeout=40) as response:
            result = json.load(response)
        return dict(total=result.get('totalFeatures', result.get('numberMatched')), features=result['features'])
    except Exception:
        raise RuntimeError('브이월드 WFS 연결, 등록 도메인과 허용량 확인 필요') from None


def collect(initial, read):
    pending = deque(initial)
    features = {}
    requests = copies = 0
    while pending:
        box = pending.popleft()
        requests += 1
        if requests > 720:
            raise ValueError('수집 범위 초과')
        page = read(box)
        count = int(page['total'])
        if count > 1000:
            pending.extend(split(box))
            continue
        records = page['features']
        if count != len(records) or len({f['id'] for f in records}) != count:
            raise ValueError('수신한 건물 수가 응답 건수와 다릅니다.')
        for f in records:
            p = f['properties']
            if (p['pnu'] or '')[:5] not in DISTRICTS and p['col_adm_se'] not in DISTRICTS:
                continue
            item = dict(type='Feature', geometry=f['geometry'], properties={k: p[k] for k in sorted(WFS_FIELDS)})
            if f['id'] in features:
                if features[f['id']] != item:
                    raise ValueError('인접 영역 동일 객체의 속성·도형 변경')
                copies += 1
            features[f['id']] = item
    if not features:
        raise ValueError('천안시 건물 응답 없음')
    return features, requests, copies


def save(output, initial, read=fetch):
    date = datetime.now(timezone(timedelta(hours=9))).date().isoformat()
    items, requests, copies = collect(initial, read)
    header = dict(source=LAYER, date=date, count=len(items), requests=requests, duplicates=copies)
    output.parent.mkdir(parents=True, exist_ok=True)
    with output.open('x', encoding='utf8') as fp:
        fp.write(json.dumps(header)+'\n')
        for key in sorted(items):
            fp.write(json.dumps(items[key], separators=(',', ':'), allow_nan=False)+'\n')
    print(header)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', type=Path, help='새 JSONL 경로')
    args = parser.parse_args()
    if args.output.exists() or args.output.suffix != '.jsonl':
        parser.error('기존 자료와 다른 JSONL 경로를 지정하세요.')
    save(args.output, boxes(grid_data()))
