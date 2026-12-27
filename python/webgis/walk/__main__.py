"""천안 법정리 주민등록인구 기반 대피소 후보와 비교 경로를 생성한다."""
import argparse
import json
from pathlib import Path

from ..hourly import DEST
from ..shelters import PUBLIC, write_json
from ..siting import SPEED, MINUTES, CLEARANCE, COUNT
from . import grid_data
from .network import ACCESS, read_osm, routes
from .population import spatial_index, demand
from .scenario import capacity, optimize


def build(tif, census, cache):
    grid = grid_data()
    areas, squares = spatial_index(grid)
    day, stats, edges, homes = read_osm(cache, areas, squares)
    month, rows, cells = demand(tif, census, areas, squares, homes)
    previous = json.loads((DEST/'siting.json').read_bytes())
    prior = [s for s in previous['proposals'] if s['id'] in previous['selected']]
    if len(prior) != COUNT or any(s['code'] not in areas for s in prior):
        raise ValueError('기존 격자 최대 연결안 확인 필요')
    facilities = [s for s in json.loads((PUBLIC/'shelters.json').read_bytes()) if s['region'] in grid['codes']]
    num, size = capacity(grid, facilities)
    old, links, nodes, prior_routes = routes(edges, areas, cells, facilities, prior)
    result = optimize(rows, cells, facilities, old, links, nodes, size, prior_routes)
    result.update(version=1, speed=SPEED, minutes=MINUTES, clearance=CLEARANCE, access=ACCESS, facilityCount=num,
                  registration=month, osm=day, worldPop='KOR 2025 R2025A v1', stats=stats, areas=rows,
                  population={k: p['people'] for k, p in cells.items()},
                  attribution='행정안전부 15099158 · WorldPop CC BY 4.0 doi:10.5258/SOTON/WP00839 · © OpenStreetMap contributors ODbL 1.0')
    print(month, day, stats, '기존 배정', sum(r[1] for r in result['before']), '이전 안 증가', result['priorGain'])
    print('검토한 조합', result['evaluated'], '비지배 해', len(result['frontier']), '신규 인원 상한', result['bound'])
    for name, plan in result['plans'].items():
        print(name, plan['scores'], [areas[p['code']]['name'] for p in plan['pins']])
    return result


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--population', type=Path, required=True)
    parser.add_argument('--registration', type=Path, required=True)
    parser.add_argument('--osm', type=Path, required=True, help='webgis.walk.extract로 만든 지역별 캐시')
    args = parser.parse_args()
    data = build(args.population, args.registration, args.osm)
    write_json(DEST/'residents.json', data)
