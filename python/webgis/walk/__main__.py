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
from .evidence import attach
from .terrain import dem, Terrain, NOTICE, SPEEDS


def build(tif, census, cache, *, ledger=None, fires=None, tiles=None, gis=None):
    grid = grid_data()
    areas, squares = spatial_index(grid)
    terrain = Terrain(dem(tiles)) if tiles else None
    day, stats, edges, homes = read_osm(cache, areas, squares)
    month, rows, cells = demand(tif, census, areas, squares, homes)
    districts = None
    if terrain:
        if month != '2026-11-30':
            raise ValueError('표제부와 등록인구의 기준월을 맞춰 주세요.')
        districts = attach(rows, ledger, fires)
        if gis:
            from .buildings import building_demand
            cells, audit = building_demand(gis, ledger, rows, areas, cells)
            print('건물 연결', {k: v for k, v in audit.items() if k != 'byArea'})
        previous = json.loads((DEST/('relief.json' if gis else 'residents.json')).read_bytes())
        prior = [dict(code=p['code'], lon=p['xy'][0], lat=p['xy'][1])
                 for p in previous['plans']['people']['pins']]
    else:
        previous = json.loads((DEST/'siting.json').read_bytes())
        prior = [s for s in previous['proposals'] if s['id'] in previous['selected']]
    if len(prior) != COUNT or any(s['code'] not in areas for s in prior):
        raise ValueError('기존 격자 최대 연결안 확인 필요')
    facilities = [s for s in json.loads((PUBLIC/'shelters.json').read_bytes()) if s['region'] in grid['codes']]
    num, size = capacity(grid, facilities)
    old, links, nodes, prior_routes = routes(edges, areas, cells, facilities, prior, terrain, buildings=bool(gis))
    result = optimize(rows, cells, facilities, old, links, nodes, size, prior_routes, districts, buildings=bool(gis))
    result.update(version=1, speed=SPEED, minutes=MINUTES, clearance=CLEARANCE, access=ACCESS, facilityCount=num,
                  registration=month, osm=day, worldPop='KOR 2025 R2025A v1', stats=stats, areas=rows,
                  population={k: p['people'] for k, p in cells.items()},
                  attribution='행정안전부 15099158 · WorldPop CC BY 4.0 doi:10.5258/SOTON/WP00839 · © OpenStreetMap contributors ODbL 1.0')
    if terrain:
        result.update(version=2, districts=districts, ledgerMonth='2026-11', terrain=terrain.counts,
                      speeds=SPEEDS, olderPopulation={k: p['older'] if p['people'] is not None else None
                                                      for k, p in cells.items()})
        result['attribution'] += ' · 국토교통부 건축HUB 표제부 · 소방청 화재발생 정보 · '+NOTICE
        print(terrain.counts, '고령층 기존 배정', sum(r[1] for r in result['before'] if r[6]))
    if gis:
        from .publication import add_homes
        add_homes(result, cells, audit)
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
    parser.add_argument('--ledger', type=Path, help='2026년 11월 전국 건축물대장 표제부 ZIP')
    parser.add_argument('--fires', type=Path, help='소방청 2020~2024년 화재발생 정보 CSV')
    parser.add_argument('--tiles', type=Path, help='Copernicus GLO-30 폴더')
    parser.add_argument('--gis', type=Path, help='브이월드 GIS건물통합정보 충남 SHP ZIP 또는 천안 WFS JSONL')
    args = parser.parse_args()
    if sum(bool(x) for x in (args.ledger, args.fires, args.tiles)) not in (0, 3):
        parser.error('표제부·화재·표고 세 자료를 함께 지정하세요.')
    if args.gis and not args.tiles:
        parser.error('건물별 분석에는 표제부·화재·표고가 필요합니다.')
    data = build(args.population, args.registration, args.osm, ledger=args.ledger, fires=args.fires,
                 tiles=args.tiles, gis=args.gis)
    if args.gis:
        from .publication import publish_files
        publish_files(data)
    else:
        write_json(DEST/('relief.json' if args.tiles else 'residents.json'), data)
