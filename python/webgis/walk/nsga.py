"""정수 후보 집합에 대한 NSGA-II. 모든 목적함수는 클수록 좋다."""
from itertools import combinations
from math import inf
from random import Random


def dominates(x, y):
    return x != y and all(a >= b for a, b in zip(x, y, strict=True))


def fronts(scores):
    groups = {}
    for key, score in scores.items():
        groups.setdefault(score, []).append(key)
    over = {p: [] for p in groups}
    count = dict.fromkeys(groups, 0)
    for p, q in combinations(groups, 2):
        if dominates(p, q):
            over[p].append(q)
            count[q] += 1
        elif dominates(q, p):
            over[q].append(p)
            count[p] += 1
    row = [p for p in groups if not count[p]]
    while row:
        yield [key for p in row for key in groups[p]]
        next_row = []
        for p in row:
            for q in over[p]:
                count[q] -= 1
                if count[q] == 0:
                    next_row.append(q)
        row = next_row


def crowding(front, scores):
    distances = dict.fromkeys(front, 0.)
    for axis in range(len(scores[front[0]])):
        def value(key):
            return scores[key][axis]
        order = sorted(front, key=value)
        width = value(order[-1])-value(order[0])
        if not width:
            continue
        distances[order[0]] = distances[order[-1]] = inf
        for i in range(1, len(order)-1):
            distances[order[i]] += (value(order[i+1])-value(order[i-1]))/width
    return distances


def select(scores, size):
    survivors = {}
    for rank, row in enumerate(fronts(scores)):
        gap = crowding(row, scores)
        for key in sorted(row, key=lambda k: (-gap[k], k)):
            survivors[key] = rank, -gap[key]
            if len(survivors) == size:
                return survivors
    return survivors


def archive(scores):
    """탐색한 전체 조합의 비지배 해를 보관한다. 동점은 번호순으로 하나만 둔다."""
    best = {}
    for key, s in sorted(scores.items()):
        if s in best or any(dominates(b, s) for b in best):
            continue
        best = {b: k for b, k in best.items() if not dominates(s, b)}
        best[s] = key
    return {k: s for s, k in best.items()}


def search(pool, evaluate, compatible, *, seed, size=80, generations=50, count=3):
    rng = Random(seed)
    seen = {}

    def score(key):
        if key not in seen:
            seen[key] = evaluate(key)
        return seen[key]

    def repair(order):
        chosen = []
        for site in order:
            if all(site != x and compatible(site, x) for x in chosen):
                chosen.append(site)
                if len(chosen) == count:
                    return tuple(sorted(chosen))
        return None

    def fill(batch, exclude=()):
        for _ in range(size*100):
            if len(batch) == size:
                return
            order = rng.sample(pool, min(len(pool), count*4))
            key = repair(order)
            if key and key not in exclude:
                batch[key] = score(key)
        raise ValueError('호환 가능한 서로 다른 후보 조합 부족')

    initial = {}
    single = {site: evaluate((site,)) for site in pool}
    # 목적별 탐욕 해를 시작 집단에 한 번씩 넣고, 나머지는 무작위로 초기화한다.
    for i in range(len(next(iter(single.values())))):
        key = repair(sorted(pool, key=lambda s: (single[s][i], single[s]), reverse=True))
        if key is not None:
            initial[key] = score(key)
    fill(initial)
    parents = select(initial, size)
    for _ in range(generations):
        keys = list(parents)

        def tournament():
            return min(rng.sample(keys, 2), key=parents.get)

        children = {}
        for _ in range(8*size):
            if len(children) == size:
                break
            order = sorted(set(tournament()+tournament()))
            rng.shuffle(order)
            if rng.random() < .4:
                order.insert(0, rng.choice(pool))
            key = repair(order)
            if key and key not in parents:
                children[key] = score(key)
        fill(children, parents)
        parents = select({k: score(k) for k in [*parents, *children]}, size)
    return seen
