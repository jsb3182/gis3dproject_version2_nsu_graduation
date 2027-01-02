"""원본 필지와 개인 주택을 제외한 천안시 격자·보행망·후보 검토 자료를 압축한다."""
import base64
from collections import Counter
import gzip
import json

from ..shelters import write_json
from .city_graph import BASE
from .city_land import classify


def pack():
    graph = json.loads((BASE/'graph.json').read_bytes())
    demand = json.loads((BASE/'demand.json').read_bytes())
    origins = [{k: v for k, v in c.items() if k not in ('node', 'access')} for c in graph['cells']]
    if origins != demand['cells'] or graph['areas'] != demand['areas']:
        raise ValueError('격자 수요 변경 후 보행망을 다시 생성하세요.')
    graph['registration'] = demand['registration']
    graph['attribution'] = (demand['attribution']+' · © OpenStreetMap contributors ODbL 1.0 · '
                            '국토교통부 브이월드 용도지역·토지소유정보 가공 · 전국초중등학교위치표준데이터')
    positions = [(p['lon'], p['lat']) for p in graph['candidates']]
    screens = classify(positions)
    for item, land in zip(graph['candidates'], screens, strict=True):
        item['land'] = land
    print('검토 지점', Counter(r['status'] for r in screens))
    # 대장·필지 키, 가구, 출발지 주소, 개별 건물 도형을 넣지 않는다.
    graph['cells'] = [{k: row[k] for k in ('code', 'lon', 'lat', 'node', 'access', 'people', 'older')}
                      for row in graph['cells']]
    for row in graph['areas'].values():
        row.pop('registrationCode', None)
    data = json.dumps(graph, separators=(',', ':'), ensure_ascii=False, allow_nan=False).encode()
    if len(screens) != 3747 or not any(r['public'] for r in screens):
        raise ValueError('후보 수 또는 국공유 검토 자료 확인 필요')
    return dict(schema='city-1', gzip=base64.b64encode(gzip.compress(data, mtime=0)).decode())


if __name__ == '__main__':
    write_json(BASE/'city.json', pack())
