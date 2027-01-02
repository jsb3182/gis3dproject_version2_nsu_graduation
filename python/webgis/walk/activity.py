"""용도별 비주거 주건축물을 기존 도시 모형의 법정구역·500m 격자 조각에 집계한다."""
import argparse
import base64
import gzip
import json
import math
from pathlib import Path

from ..cheonan import project
from ..shelters import ROOT, write_json
from .buildings import _match, _read_map, _serial
from .city_population import city_index, grid_data
from .evidence import ledger_rows

USES = {'edu': ('10000',), 'retail': ('03000', '04000', '07000'), 'work': ('14000', '17000')}
CATEGORY = {v: key for key, values in USES.items() for v in values}
BASE = ROOT / '.tmp/atlas-city'


def tile(code, xy):
    return code.ljust(10, '0'), int(xy[0] // 500), int(xy[1] // 500)


def aggregate(cells, rows, matches):
    index = {tile(c['code'], project(c['lon'], c['lat'])): i for i, c in enumerate(cells)}
    if len(index) != len(cells):
        raise ValueError('격자 조각 중복')
    counts = {k: [0] * len(cells) for k in USES}
    audit = {k: dict(ledger=0, matched=0, used=0) for k in USES}
    for row in rows:
        label = CATEGORY[row[34]]
        audit[label]['ledger'] += 1
        if row[0] not in matches:
            continue
        audit[label]['matched'] += 1
        origin = matches[row[0]].representative_point()
        i = index.get(tile(row[8] + row[9], (origin.x, origin.y)))
        area = float(row[28] or 0)
        # 연면적 이상치가 확인되어 유효성만 확인한다. 주택, 지번, 도형, 관리번호는 내보내지 않는다.
        if i is not None and math.isfinite(area) and area > 0:
            counts[label][i] += 1
            audit[label]['used'] += 1
    return dict(counts=counts, audit=audit)


def build(ledger, gis):
    areas, _ = city_index(grid_data())
    zones = {a['registrationCode']: a for a in areas.values()}
    data = json.loads((BASE / 'city.json').read_bytes())
    graph = json.loads(gzip.decompress(base64.b64decode(data['gzip'])))
    demand = json.loads((BASE / 'demand.json').read_bytes())
    if not all(all(row[k] == c[k] for k in ('code', 'lon', 'lat', 'people', 'older'))
               for row, c in zip(graph['cells'], demand['cells'], strict=True)):
        raise ValueError('공개 보행망과 출발점 순서 불일치')
    rows = [r for r in ledger_rows(ledger) if r[8]+r[9] in zones and r[23] == '0' and r[34] in CATEGORY]
    if len({_serial(r) for r in rows}) != len(rows):
        raise ValueError('대장 번호 중복')
    audit = dict(gisRows=0, missingId=0)
    matches = _match(_read_map(gis, audit), rows, zones, audit)
    return dict(version=1, city='v5', date=audit['gisDate'], **aggregate(graph['cells'], rows, matches))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--ledger', type=Path, required=True)
    parser.add_argument('--gis', type=Path, required=True)
    args = parser.parse_args()
    result = build(args.ledger, args.gis)
    print(result['date'], result['audit'])
    write_json(BASE / 'activity.json', result)
