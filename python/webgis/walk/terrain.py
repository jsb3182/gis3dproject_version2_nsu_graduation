"""표면고도에서 도로 방향별 보행비용을 계산한다. 평지보다 빠르게 걷는 효과는 허용하지 않는다."""
from itertools import pairwise
from math import ceil, dist, exp, isfinite

import numpy as np

from ..cheonan import inverse
from ..siting import SPEED, MINUTES
from . import extent

SPEEDS = (SPEED/3.6, .85)  # m/s, 65세 미만과 65세 이상
CUTOFF = MINUTES*60
NOTICE = ('produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH '
          '2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved.')


def effort(length, rise):
    """Tobler 식을 평지 기준으로 정규화한다. 짧은 도로에 생기는 표면고도 이상값을 제한한다."""
    if length == 0:
        return 0.
    grade = max(-.30, min(.30, rise/length))
    return length*exp(3.5*max(0., abs(grade+.05)-.05))


def densify(a, b):
    parts = max(1, ceil(dist(a, b)/30))
    return (a, *((a[0]+(b[0]-a[0])*i/parts, a[1]+(b[1]-a[1])*i/parts)
                 for i in range(1, parts)), b)


def dem(folder):
    from rasterio.merge import merge
    files = sorted(folder.glob('N3[67]_00_E12[67]_00.tif'))
    if len(files) != 4:
        raise ValueError('천안시 주변 Copernicus GLO-30 네 장 필요')
    west, south, east, north = extent()
    # 외곽에서 시작해 추출 범위를 벗어나는 OSM 선도 포함한다. GLO-30의 정수 초각이 화소 중심이다.
    bounds = tuple((round(x*3600)-.5)/3600 for x in (west-.08, south-.08, east+.08, north+.08))
    layers, transform = merge(files, bounds=bounds, nodata=-9999, dtype='float32')
    if (len(layers) != 1 or abs(transform.a*3600-1) > .001 or abs(transform.e*3600+1) > .001
            or not np.isfinite(layers).all() or layers.min() < -100 or layers.max() > 2000):
        raise ValueError('표고 타일 해상도·결측 확인 필요')
    # 3x3 이동평균으로 지붕·수목에 의한 급변을 완화한다. 원점은 화소 중심이다.
    z = layers[0].astype('float64')
    pad = np.pad(z, 1, mode='edge')
    smooth = sum(pad[i:i+len(z), j:j+z.shape[1]] for i in range(3) for j in range(3))/9

    def sample(points):
        lon, lat = inverse(*zip(*points))
        u, v = (~transform)*(np.asarray(lon), np.asarray(lat))
        u, v = u-.5, v-.5
        x, y = np.floor(u).astype(int), np.floor(v).astype(int)
        if x.min() < 0 or y.min() < 0 or x.max()+1 >= z.shape[1] or y.max()+1 >= z.shape[0]:
            raise ValueError('표고 타일 밖에 경로가 있습니다.')
        dx, dy = u-x, v-y
        return ((1-dy)*((1-dx)*smooth[y, x]+dx*smooth[y, x+1]) +
                dy*((1-dx)*smooth[y+1, x]+dx*smooth[y+1, x+1])).tolist()
    return sample


class Terrain:
    def __init__(self, sampler):
        self.sample = sampler
        self.z = {}
        self.counts = dict(directed=0, penalized=0)

    def fill(self, points):
        missing = list(dict.fromkeys(p for p in points if p not in self.z))
        for i in range(0, len(missing), 50000):
            part = missing[i:i+50000]
            heights = self.sample(part)
            if not all(isfinite(v) for v in heights):
                raise ValueError('유효하지 않은 표고')
            self.z.update(zip(part, heights, strict=True))

    def weigh(self, graph):
        # 한 방향에서만 분할해 역방향에도 정확히 같은 좌표들을 사용한다.
        def densified():
            for arcs in graph.values():
                for i, (v, length, line) in enumerate(arcs):
                    a, b = line
                    shape = densify(a, b) if a < b else densify(b, a)[::-1]
                    arcs[i] = v, length, shape
                    yield from shape
        self.fill(densified())
        for arcs in graph.values():
            for i, (v, length, line) in enumerate(arcs):
                cost = sum(effort(dist(a, b), self.z[b]-self.z[a]) for a, b in pairwise(line))
                arcs[i] = v, cost, line
                self.counts['directed'] += 1
                self.counts['penalized'] += int(cost > length+.001)

    def records(self, key, cell, site, end, line):
        # 두 연령군은 같은 경사계수를 쓰므로 시간 최단 경로가 같다. 연결부도 비용에 포함한다.
        start = cell['xy']
        self.fill([start, end])
        costs = [0.]
        rise = meters = 0.
        for a, b in pairwise([start, *line, end]):
            length = dist(a, b)
            dz = self.z[b]-self.z[a]
            meters += length
            rise += max(0., dz)
            costs.append(costs[-1]+effort(length, dz))
        for group, speed in enumerate(SPEEDS):
            n = cell['older'] if group else cell['people']-cell['older']
            if n and costs[-1] <= speed*CUTOFF:
                ticks = [round(d*100/speed) for d in costs]
                if ticks[-1]:
                    yield (ticks[-1], (key, group), site, (round(meters, 1), line, ticks, round(rise, 1)))
