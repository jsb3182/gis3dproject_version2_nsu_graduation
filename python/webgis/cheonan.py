"""천안시 법정구역과 기존 연구용 격자·시설을 연결한다. 원본과 생성물은 커밋하지 않는다."""
import argparse
import json
from pathlib import Path
from urllib.request import Request, urlopen

import shapely
from pyproj import Transformer
from shapely.geometry import Point, shape, mapping
from shapely.ops import unary_union

DATA = Path(__file__).resolve().parents[2] / "fronteend/fronted/public/data"
ORIGIN = "https://shelter-atlas-jsb3182.web.app"
API = "https://ftmeorpmpdjklymzvnha.supabase.co/functions/v1/atlas-boundaries"
ZONES = {"44131": "34011", "44133": "34012"}
project = Transformer.from_crs(4326, 5179, always_xy=True).transform
inverse = Transformer.from_crs(5179, 4326, always_xy=True).transform


def load_rows(district, level, source):
    items = {}
    total = None
    for page in range(1, 13):
        if source:
            data = json.loads((source / f"{district}-{level}-{page}.json").read_text("utf-8"))
        else:
            url = f"{API}/{district}/{level}/{page}?forceFunctionRegion=ap-northeast-2"
            with urlopen(Request(url, headers={"Origin": ORIGIN}), timeout=35) as response:
                data = json.load(response)
        if total is not None and total != data["total"]:
            raise ValueError("수집 중 경계 건수 변경")
        total = data["total"]
        for item in data["items"]:
            code = item["code"]
            width = {"gu": 5, "town": 8, "ri": 10}[level]
            if len(code) != width or not code.startswith(district) or code in items:
                raise ValueError("중복 또는 다른 구역 코드")
            geom = shape({"type": "MultiPolygon", "coordinates": item["polygons"]})
            if not geom.is_valid:
                geom = shapely.make_valid(geom)
                geom = unary_union([p for p in shapely.get_parts(geom) if p.geom_type == "Polygon"])
            if geom.is_empty or not geom.is_valid or not geom.area:
                raise ValueError(f"잘못된 경계 {code}")
            items[code] = (item["name"].split()[-1], geom)
        if len(items) == total:
            return items
    raise ValueError("경계 페이지 누락")


def assign(areas, points):
    # 공유 경계 위의 격자는 코드 순으로 한 번만 집계한다. 근처 경계로 이동시키지 않는다.
    pending = dict(points)
    output = {}
    for code, geom in sorted(areas.items()):
        shapely.prepare(geom)
        included = [key for key, pt in pending.items() if geom.covers(pt)]
        output[code] = included
        for key in included:
            del pending[key]
    return output, list(pending)


def pack(code, name, geom, cells, sites):
    metric = shapely.transform(geom, project, interleaved=False)
    center = geom.representative_point()
    small = shapely.transform(metric.simplify(4, preserve_topology=True), inverse, interleaved=False)
    polygons = mapping(small)["coordinates"]
    if small.geom_type == "Polygon":
        polygons = [polygons]
    return dict(code=code, name=name, area=round(metric.area / 1e6, 4),
                center=[round(center.x, 6), round(center.y, 6)],
                polygons=[[[[round(x, 6), round(y, 6)] for x, y in ring]
                           for ring in polygon] for polygon in polygons],
                cells=cells, sites=sites)


def group(district, zone, cells, sites, source):
    def points(records):
        return {i: Point(rec["lon"], rec["lat"]) for i, rec in records}

    base = load_rows(district, "gu", source)
    towns = load_rows(district, "town", source)
    villages = load_rows(district, "ri", source)
    if any(code[:8] not in towns for code in villages):
        raise ValueError("상위 읍면 경계 누락")
    leaves = {code: row for code, row in towns.items() if row[0].endswith("동")}
    for code, (name, geom) in villages.items():
        leaves[code] = (towns[code[:8]][0] + " " + name, geom)
    # 구 경계 안의 시설·격자만 다룬다. 읍면동은 하위 법정동·리의 배정을 그대로 합산한다.
    boundary = base[district][1]
    site_pts = points((s["id"], s) for s in sites if s["region"] == zone)
    cell_pts = points(enumerate(cells))
    areas = {code: row[1] for code, row in leaves.items()}

    def index(points):
        inside = {i: pt for i, pt in points.items() if boundary.covers(pt)}
        ids, missing = assign(areas, inside)
        if missing:
            raise ValueError(f"{district} 경계 내부의 미분류 건수 {len(missing)}")
        for code in towns:
            if code not in ids:
                ids[code] = sorted(i for key in leaves if key.startswith(code) for i in ids[key])
        ids[district] = sorted(inside)
        return ids

    grid, facilities = index(cell_pts), index(site_pts)
    records = [pack(code, name, geom, grid[code], facilities[code])
               for code, (name, geom) in (base | towns | leaves).items()]
    print(district, "towns", len(towns), "villages", len(villages), "units", len(leaves),
          "grids", len(grid[district]), "/", len(cells), "sites", len(facilities[district]), "/", len(site_pts))
    return dict(rows=records, excluded=len(cells)-len(grid[district]),
                grid=[[c["lon"], c["lat"]] for c in cells],
                facilities={i: [p.x, p.y] for i, p in site_pts.items()})


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--source", type=Path, help="이전에 받은 경계 응답 폴더")
    args = parser.parse_args()
    sim = json.loads((DATA / "simulation.json").read_text("utf-8"))["regions"]
    sites = json.loads((DATA / "shelters.json").read_text("utf-8"))
    regions = {zone: group(code, zone, sim[zone]["cells"], sites, args.source)
               for code, zone in ZONES.items()}
    path = DATA / "cheonan.json"
    result = dict(version=1, source="국토교통부 브이월드 행정구역도", regions=regions)
    staging = path.with_suffix(".json.tmp")
    staging.write_text(json.dumps(result, ensure_ascii=False, allow_nan=False, separators=(",", ":")), "utf-8")
    staging.replace(path)


if __name__ == "__main__":
    main()
