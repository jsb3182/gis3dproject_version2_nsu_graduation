"""건물·출발지 정보를 제거한 법정리·시설·연령별 비교 자료를 만든다."""
from collections import Counter, defaultdict
import json

from ..shelters import ROOT, write_json


def common_paths(routes, vertices):
    """여러 출발지가 공유하는 도착부만 한 선으로 그린다. 집에서 도로까지의 연결선은 버린다."""
    tails = defaultdict(lambda: defaultdict(set))
    for key, _, site, _, _, indexes, *_ in routes:
        for i in range(len(indexes)-2, -1, -1):
            tails[site][tuple(indexes[i:])].add(key)
    paths = {}
    for site, choices in tails.items():
        safe = [line for line, origins in choices.items() if len(origins) >= 5]
        if safe:
            route = max(safe, key=lambda r: (len(r), len(choices[r]), r))
            paths[site] = [[round(v, 5) for v in vertices[i]] for i in route]
    return paths


def summary(data):
    if data['version'] != 3:
        raise ValueError('건물별 분석 결과 필요')
    area = {row[0]: code for code, entries in data['origins'].items() for row in entries}

    def group(routes):
        bins = defaultdict(Counter)
        duration, climb = Counter(), Counter()
        for origin, n, site, _, _, _, cohort, ticks, rise in routes:
            key = (area[origin], site, cohort)
            bins[key][5*((ticks[-1]+499)//500)] += n
            duration[key] += n*ticks[-1]
            climb[key] += n*rise
        return dict(paths=common_paths(routes, data['vertices']),
                    arrivals=[[*key, duration[key], round(climb[key], 1), sorted(counts.items())]
                              for key, counts in sorted(bins.items())])

    keep = ('size', 'eligible', 'priorGain', 'bound', 'evaluated', 'seeds', 'maxima', 'frontier',
            'speed', 'minutes', 'clearance', 'access', 'facilityCount', 'registration', 'osm',
            'worldPop', 'areas', 'districts', 'attribution', 'ledgerMonth', 'speeds')
    audit = {k: data['audit'][k] for k in ('source', 'gisDate', 'ledgerHousing', 'matched',
                                           'mappedPeople', 'gridPeople')}
    areas = {code: dict(row, matched=data['audit']['byArea'][code]['matched'])
             for code, row in data['areas'].items()}
    output = {k: data[k] for k in keep}
    output.update(version=4, areas=areas, audit=audit, before=group(data['before']),
                  plans={name: dict(pins=p['pins'], scores=p['scores'], **group(p['routes']))
                         for name, p in data['plans'].items()})
    return output


def accessibility(data):
    """도로를 따라 시설까지 걸리는 이론 시간. 인구·가구·배정 여부와 내부 번호를 싣지 않는다."""
    modes = sorted(data['plans'])
    features = []
    for code, entries in data['origins'].items():
        for row in entries:
            if len(row) != 11:
                continue
            key, lon, lat, _, _, kind, floors, height, _, area, shape = row
            prior = data['nearest'].get(key)
            changes = {mode: data['plans'][mode]['nearest'][key] for mode in modes
                       if key in data['plans'][mode]['nearest']}
            features.append([lon, lat, code, kind, floors, height, area, shape, prior, changes])
    return dict(version=1, source='국토교통부 브이월드 GIS건물통합정보 · 건축HUB 표제부 · © OpenStreetMap contributors',
                date=data['audit']['gisDate'], features=sorted(features, key=lambda r: r[:2]))


if __name__ == '__main__':
    folder = ROOT/'.tmp/atlas-homes'
    model = json.loads((folder/'homes.json').read_bytes())
    write_json(folder/'summary.json', summary(model))
    write_json(folder/'access.json', accessibility(model))
