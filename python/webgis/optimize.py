"""격자 후보 3곳을 찾는 소규모 유전 탐색. 법적·물리적 설치 적합성은 평가하지 않는다."""
from math import hypot
from random import Random

CANDIDATE_CAPACITY = 2000


def search(points, demand, existing, count=3, seed=42):
    # 비교 조건은 도보 4km/h, 10분, 직선거리의 1.3배다.
    radius = (4000 / 6) / 1.3
    options = {i: [j for j, q in enumerate(points)
                   if demand[j] > 0 and hypot(p[0] - q[0], p[1] - q[1]) <= radius]
               for i, p in enumerate(points) if existing[i] > 300 and demand[i] > 0}
    size = min(count, len(options))
    if not size:
        return [], 0, 0

    def score(group):
        # 한 격자의 인구를 중복 집계하지 않는다. 점수는 이 조건에서의 접근 개선 추정치다.
        covered = set().union(*(options[i] for i in group))
        return min(sum(demand[j] for j in covered), len(group) * CANDIDATE_CAPACITY)

    return evolve(sorted(options), size, score, seed)


def evolve(pool, size, score, seed=42):
    """기존 탐욕 초기화와 엘리트 교차·돌연변이를 서로 다른 적합도 함수에 공통으로 적용한다."""
    if not 0 < size <= len(pool) or len(set(pool)) != len(pool):
        raise ValueError('중복 없는 후보군과 유효한 설치 수가 필요합니다.')
    greedy = []
    for _ in range(size):
        greedy.append(max((i for i in pool if i not in greedy), key=lambda i: score(greedy + [i])))
    rng = Random(seed)
    population = [greedy] + [rng.sample(pool, size) for _ in range(39)]
    for _ in range(24):
        elite = sorted(population, key=score, reverse=True)[:10]
        population = elite[:]
        for _ in range(30):
            parents = sorted(set(rng.choice(elite) + rng.choice(elite)))
            child = rng.sample(parents, size)
            if rng.random() < 0.3:
                child.pop()
                child.append(rng.choice([i for i in pool if i not in child]))
            population.append(child)
    best = max(population, key=score)
    return sorted(best), score(best), score(greedy)
