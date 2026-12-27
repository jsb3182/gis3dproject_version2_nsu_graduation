"""보행 경로와 기존 시설 정원을 고정한 뒤, 남은 수요 배정의 파레토 대안을 비교한다."""
from collections import Counter
from functools import cache
from itertools import combinations
from math import dist, floor
from statistics import median

from ..siting import CLEARANCE, COUNT
from .nsga import archive, search
from .population import lonlat
from .evidence import fire_index

SEEDS = (42, 73, 101)


def capacity(grid, facilities):
    ids = {site for region in grid['regions'].values() for r in region['rows']
           if len(r['code']) == 10 for site in r['sites']}
    sizes = [s['capacity'] for s in facilities if s['id'] in ids]
    if len(ids) != len(sizes) or not sizes or min(sizes) < 1:
        raise ValueError('기존 법정리 시설 정원 확인 필요')
    return len(sizes), floor(median(sizes)+.5)


def assign(paths, available, need):
    """도착 순 배정. 동시간은 격자·시설 코드 순이다. 각 경로에 배정한 인원을 따로 보존한다."""
    assigned = Counter()
    result = []
    left = dict(available)
    for record in sorted(paths, key=lambda p: p[:3]):
        _, cell, site, _ = record
        count = min(need[cell]-assigned[cell], left[site])
        if count > 0:
            assigned[cell] += count
            left[site] -= count
            result.append((record, count))
    return result, assigned


def objectives(flows, rows, cells):
    # 65세 이상은 리 안에서 같은 비율이라는 가정. 고령자의 별도 주소나 속도를 만들지 않는다.
    gains = Counter()
    time = 0
    for (meters, cell, _, _), n in flows:
        gains[cells[cell]['area']] += n
        time += round(meters*10)*n
    people = sum(gains.values())
    older = round(sum(n*rows[k]['older']/rows[k]['people'] for k, n in gains.items()))
    fair = sum(n*10 >= rows[k]['people'] for k, n in gains.items())
    # 경로 없는 수요도 600초로 두어 적은 인원만 수용할 때 평균시간이 짧아지는 편향을 막는다.
    saved = people*60000-time*9  # 0.01초
    return people, older, fair, saved


def timed_objectives(flows, rows, cells, districts):
    gains = Counter()
    older = saved = 0
    for (ticks, key, _, _), n in flows:
        gains[cells[key]['area']] += n
        older += key[1]*n
        saved += (60000-ticks)*n
    fair = sum(n*10 >= rows[k]['people'] for k, n in gains.items())
    return sum(gains.values()), older, fair, saved, fire_index(rows, districts, gains)


def choose(front):
    minmax = [(min(v), max(v)) for v in zip(*front.values())]

    def compromise(score):
        return sum(((high-s)/(high-low))**2 if high > low else 0
                   for s, (low, high) in zip(score, minmax))

    choices = {}
    for name, sort_key in [('people', lambda s: s), ('older', lambda s: (s[1], s)),
                           ('equity', lambda s: (s[2], s)), ('balanced', lambda s: (-compromise(s), s))]:
        choices[name] = max(front, key=lambda k: sort_key(front[k]))
    if len(minmax) == 5:
        choices['fire'] = max(front, key=lambda k: (front[k][4], front[k]))
    return choices


def serialize(flows, cells):
    return [[cell, count, site, meters, lonlat(cells[cell]['xy']), list(map(lonlat, path))]
            for (meters, cell, site, path), count in flows]


def serialize_timed(flows, cells):
    return [[key[0], count, site, meters, lonlat(cells[key]['xy']), list(map(lonlat, path)), key[1], ticks, rise]
            for (_, key, site, (meters, path, ticks, rise)), count in flows]


def optimize(rows, cells, facilities, old, links, nodes, size, previous_routes, districts=None, *, buildings=False):
    encode = serialize
    if districts is not None:
        encode = serialize_timed
        cells = {(key, group): dict(area=c['area'], xy=c['xy'], people=n)
                 for key, c in cells.items() if c['people']
                 for group, n in enumerate([c['people']-c['older'], c['older']]) if n}
    if buildings:
        if districts is None:
            raise ValueError('건물별 모형에는 구별 화재 이력이 필요합니다.')
        router = links
        links = router.links
        encode = router.encode

    def measure(flows):
        if districts is not None:
            return timed_objectives(flows, rows, cells, districts)
        return objectives(flows, rows, cells)

    need = {k: c['people'] for k, c in cells.items() if c['people']}
    existing = {s['id']: s['capacity'] for s in facilities}
    before, served = assign(old, existing, need)
    remaining = {k: n-served[k] for k, n in need.items()}
    options = {site: [p for p in paths if remaining[p[1]]] for site, paths in links.items()}
    pool = sorted(site for site, paths in options.items()
                  if any(cells[p[1]]['area'] == nodes[site][0] for p in paths))

    def compatible(i, j):
        a, b = nodes[i], nodes[j]
        return a[0] != b[0] and dist(a[1], b[1]) > CLEARANCE

    def assign_more(sites):
        paths = (p for site in sites for p in options[site])
        return assign(paths, dict.fromkeys(sites, size), remaining)[0]

    @cache
    def evaluate(sites):
        return measure(assign_more(sites))

    evaluated = {}
    scores = []
    for seed in SEEDS:
        seen = search(pool, evaluate, compatible, seed=seed, count=COUNT)
        scores.append(max(seen.values())[0])
        evaluated.update(seen)
    front = archive(evaluated)
    upper = Counter()
    for site in pool:
        code = nodes[site][0]
        upper[code] = max(upper[code], evaluate((site,))[0])
    bound = sum(v for _, v in upper.most_common(COUNT))

    def describe(sites):
        chosen = list(sorted(sites, key=lambda s: (nodes[s][0], s)))
        flows = assign_more(chosen)
        if len({p[2] for p, n in flows}) != COUNT or not all(compatible(*pair) for pair in combinations(sites, 2)):
            raise ValueError('선정 결과에 비활성 또는 중복 후보가 있습니다.')
        return dict(pins=[dict(id=i, code=nodes[i][0], xy=lonlat(nodes[i][1])) for i in chosen],
                    routes=encode(flows, cells), scores=evaluate(sites))

    prior, _ = assign(previous_routes, {-i-1: size for i in range(COUNT)}, remaining)
    result = dict(priorGain=measure(prior)[0], eligible=len(pool), size=size, seeds=SEEDS, maxima=scores,
                  evaluated=len(evaluated), bound=bound, frontier=sorted(front.values()), before=encode(before, cells),
                  plans={name: describe(sites) for name, sites in choose(front).items()})
    if buildings:
        router.annotate(result)
    return result
