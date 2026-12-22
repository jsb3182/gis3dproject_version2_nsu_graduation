"""500m 격자와 시군구 이동 지수, 제한된 도로망을 정적 모의실험 자료로 변환한다."""
import argparse
import heapq
from collections import defaultdict
from math import hypot
from pathlib import Path
import struct
from zipfile import ZipFile

from pyproj import CRS, Transformer
from shapely import STRtree, force_2d, from_wkb, get_parts, get_srid, transform
from shapely.geometry import Point

from .mobility import indices, weekly_movement
from .optimize import search
from .shelters import ROOT, PUBLIC, REGIONS, read_shelters, write_json

WEB = Transformer.from_crs(5179, 4326, always_xy=True)
LOCAL = Transformer.from_crs(4326, 5179, always_xy=True)
ROAD = Transformer.from_crs(5174, 5179, always_xy=True)
ZONE_CODE = {"44131": "34011", "44133": "34012"}
CELL = 500
RADIUS = 2000


def grid_centers(path):
    # 제공된 정규 격자의 사각형 범위만 읽고 속성·원본 도형은 배포하지 않는다.
    with ZipFile(path) as archive:
        name = next(f for f in archive.namelist() if f.upper().endswith("_500M.SHP"))
        if CRS.from_wkt(archive.read(name[:-3] + "prj").decode()).to_epsg() != 5179:
            raise ValueError("격자 투영 불일치")
        data = archive.read(name)
    pos = 100
    while pos < len(data):
        words = struct.unpack_from(">i", data, pos + 4)[0]
        kind, x0, y0, x1, y1 = struct.unpack_from("<i4d", data, pos + 8)
        if words < 22 or kind != 5 or abs(x1 - x0 - CELL) > 0.01 or abs(y1 - y0 - CELL) > 0.01:
            raise ValueError("500m 정규 격자 형식 확인 필요")
        pos += 8 + 2 * words
        yield (x0 + CELL / 2, y0 + CELL / 2)


def layers(dump):
    # SQL을 실행하지 않는다. 명시한 두 COPY 구간의 지오메트리만 파싱한다.
    graph, zones = defaultdict(dict), {}
    with dump.open("rb") as file:
        for header in file:
            if not header.startswith((b"COPY public.link (", b"COPY public.chmergr (")):
                continue
            names = header.split(b"(", 1)[1].split(b")")[0].decode().split(", ")
            streets = "auto_exclu" in names
            for raw in file:
                if raw.startswith(b"\\."):
                    break
                fields = raw.rstrip(b"\r\n").split(b"\t")
                if streets and fields[names.index("auto_exclu")] != b"0":
                    continue
                wkb = fields[names.index("geom")]
                if wkb == b"\\N":
                    continue
                geom = from_wkb(wkb.decode())
                if get_srid(geom) != 5174:
                    raise ValueError("도로·경계 좌표계 불일치")
                # 일부 원본 링크에 포함된 높이와 측점값은 평면 거리에서 제외한다.
                geom = transform(force_2d(geom), ROAD.transform, interleaved=False)
                if not streets:
                    zone = fields[names.index("adm_sect_c")].decode()
                    if zone in ZONE_CODE:
                        zones[ZONE_CODE[zone]] = geom
                    continue
                for line in get_parts(geom):
                    a, b = (tuple(round(x, 1) for x in p) for p in (line.coords[0], line.coords[-1]))
                    if a != b:
                        old = graph[a].get(b, float("inf"))
                        graph[a][b] = graph[b][a] = min(old, line.length)
            if graph and len(zones) == 2:
                break
    if not graph or len(zones) != 2:
        raise ValueError("분석에 필요한 도로·두 구 경계가 없습니다.")
    return graph, zones


def distances(graph, start, maximum=5000):
    dist = {start: 0}
    queue = [(0, start)]
    while queue:
        cost, node = heapq.heappop(queue)
        if cost != dist[node]:
            continue
        for link, weight in graph[node].items():
            new = cost + weight
            if new <= maximum and new < dist.get(link, float("inf")):
                dist[link] = new
                heapq.heappush(queue, (new, link))
    return dist


def prepare(grid, inbound, outbound, dump, output):
    shelters = read_shelters()
    movement = indices(weekly_movement(inbound), weekly_movement(outbound))
    graph, zones = layers(dump)
    nodes = list(graph)
    tree = STRtree([Point(p) for p in nodes])

    def snap(p):
        node = nodes[tree.nearest(Point(p))]
        return node, hypot(p[0] - node[0], p[1] - node[1])

    facilities = [s for s in shelters if s["region"] in REGIONS]
    coords = [LOCAL.transform(s["lon"], s["lat"]) for s in facilities]
    index = STRtree([Point(p) for p in coords])
    snapped = [snap(p) for p in coords]
    costs = [distances(graph, node) if distance <= 250 else {} for node, distance in snapped]
    cells = defaultdict(list)
    for p in grid_centers(grid):
        center = Point(p)
        nearest = index.nearest(center)
        distance = center.distance(Point(coords[nearest]))
        if distance > RADIUS:
            continue
        region = next((k for k, g in zones.items() if g.covers(center)), None)
        if region is None and facilities[nearest]["region"] == "34040":
            region = "34040"
        if region is not None:
            cells[region].append(p)

    result = {}
    for code, label in REGIONS.items():
        records, candidates = [], []
        positions = [i for i, s in enumerate(facilities) if s["region"] == code]
        for p in sorted(cells[code]):
            node, offset = snap(p)
            routes, direct = [], []
            for i in positions:
                x, y = coords[i]
                d = hypot(x - p[0], y - p[1])
                if d > 3000:
                    continue
                target, extra = snapped[i]
                road = offset <= 250 and node in costs[i]
                cost = costs[i][node] + offset + extra if road else 1.3 * d
                direct.append(d)
                routes.append([facilities[i]["id"], max(1, round(cost)), int(road)])
            if not direct or min(direct) > RADIUS:
                continue
            routes.sort(key=lambda r: (r[1], r[0]))
            lon, lat = WEB.transform(*p)
            records.append(dict(lon=round(lon, 6), lat=round(lat, 6), routes=routes[:12]))
            candidates.append((p, min(direct)))
        if not records:
            raise ValueError(f"격자와 시설 교차 확인 필요 {label}")
        demand = [500 if r["routes"][0][1] > 4000 / 6 else 0 for r in records]
        best, score, baseline = search([c[0] for c in candidates], demand, [c[1] for c in candidates])
        result[code] = dict(name=label, flow=movement[code], cells=records,
                            candidates=best, greedy=baseline, score=score)
        print(label, len(records), "격자 / 도로망 최근접 경로",
              sum(r["routes"][0][2] for r in records), "개 / 지수", movement[code][0], "후보", best)
    write_json(output / "simulation.json", dict(version=1, cellSize=CELL, baseDemand=500,
                                               synthetic=True, regions=result))
    write_json(output / "shelters.json", shelters)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--grid", required=True, type=Path, help="500m 다바 격자 ZIP")
    parser.add_argument("--inbound", required=True, type=Path)
    parser.add_argument("--outbound", required=True, type=Path)
    parser.add_argument("--dump", type=Path, default=ROOT / "db" / "backup.sql")
    parser.add_argument("--output", type=Path, default=PUBLIC)
    args = parser.parse_args()
    prepare(args.grid, args.inbound, args.outbound, args.dump, args.output)
