"""천안 500m 격자와 시간대별 집계의 연결 기준을 만든다. 코드만으로 수요를 만들지 않는다."""
import argparse
import csv
import json
import re
import struct
from datetime import datetime
from io import BytesIO
from pathlib import Path
from zipfile import ZipFile

from pyproj import CRS
from shapely.geometry import Point

from .cheonan import ZONES, group, inverse, load_rows
from .routes import build_routes
from .finegrid import build_subcells
from .shelters import PUBLIC, REGIONS, ROOT, write_json

DEST = ROOT / "supabase/functions/atlas-hourly/assets"
CODE = re.compile(r"[가-힣]{2}\d{2}[ab]\d{2}[ab]")


def grid_centers(folder, boundary):
    """도엽 이름 대신 EPSG:5179 도곽과 중심점으로 선택한다."""
    import shapefile
    seen = set()
    west, south, east, north = boundary.bounds
    for path in sorted(folder.rglob("*.zip")):
        with ZipFile(path) as archive:
            for name in archive.namelist():
                if not name.lower().endswith("_500m.shp"):
                    continue
                with archive.open(name) as stream:
                    bounds = struct.unpack_from("<4d", stream.read(100), 36)
                if CRS.from_wkt(archive.read(name[:-3]+"prj").decode()).to_epsg() != 5179:
                    raise ValueError("격자 좌표계 불일치")
                lo, bottom = inverse(bounds[0], bounds[1])
                hi, top = inverse(bounds[2], bounds[3])
                if hi < west-.1 or lo > east+.1 or top < south-.1 or bottom > north+.1:
                    continue
                with shapefile.Reader(shp=BytesIO(archive.read(name)),
                                      dbf=BytesIO(archive.read(name[:-3]+"dbf")),
                                      encoding="utf-8") as reader:
                    if "GRID_CD" not in [f[0] for f in reader.fields[1:]]:
                        raise ValueError("GRID_CD 누락")
                    for shape in reader.iterShapeRecords(fields=["GRID_CD"]):
                        x, y, x2, y2 = shape.shape.bbox
                        if abs(x2-x-500) > .01 or abs(y2-y-500) > .01:
                            raise ValueError("정규 500m 격자가 아닙니다.")
                        lon, lat = inverse(x+250, y+250)
                        if not boundary.covers(Point(lon, lat)):
                            continue
                        code = shape.record.GRID_CD
                        if not CODE.fullmatch(code) or code in seen:
                            raise ValueError("격자 코드 오류 또는 중복")
                        seen.add(code)
                        yield dict(code=code, lon=round(lon, 6), lat=round(lat, 6))


def build(folder, source, links, output):
    import shapely
    sites = json.loads((PUBLIC / "shelters.json").read_text("utf-8"))
    regions, geometry, codes = {}, {}, set()
    for district, zone in ZONES.items():
        border = load_rows(district, "gu", source)[district][1]
        shapely.prepare(border)
        cells = sorted(grid_centers(folder, border), key=lambda c: c["code"])
        if not cells or codes.intersection(c["code"] for c in cells):
            raise ValueError("구별 격자 누락 또는 중복")
        codes.update(c["code"] for c in cells)
        membership = group(district, zone, cells, sites, source)
        if membership["excluded"]:
            raise ValueError("행정구역과 격자 불일치")
        regions[zone] = dict(name=REGIONS[zone], cells=cells, candidates=[])
        geometry[zone] = membership
    routes = build_routes(links, regions, sites)
    # 원본 SHP, DBF와 개별 관측 원본은 출력 폴더로 복사하지 않는다.
    grid = dict(version=1, size=500, crs="EPSG:5179", regions=geometry,
                codes={k: [c["code"] for c in r["cells"]] for k, r in regions.items()})
    build_subcells(folder, grid, output)
    write_json(output/"grid.json", grid)
    write_json(output/"roads.json", routes)
    print("천안 500m 격자", len(codes), "관측 인구를 생성하지 않았습니다.")


def read_observations(path, codes):
    """공개 가능한 정수 집계만 시간별로 묶는다. 빈칸은 미관측, 0은 관측값이다."""
    result, seen = {}, set()
    with path.open("r", encoding="utf-8-sig", newline="") as stream:
        rows = csv.DictReader(stream)
        if rows.fieldnames != ["GRID_CD", "date", "hour", "population"]:
            raise ValueError("CSV 열은 GRID_CD,date,hour,population 순서여야 합니다.")
        for i, row in enumerate(rows, 2):
            if None in row or None in row.values():
                raise ValueError(f"{i}행 열 개수 오류")
            code, day, hour, value = (v.strip() for v in row.values())
            if code in codes and not (day or hour or value):
                continue  # 화면에서 내려받은 양식 중 작성하지 않은 행
            if code not in codes or not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", day):
                raise ValueError(f"{i}행 천안 격자 코드 또는 날짜 오류")
            datetime.strptime(day, "%Y-%m-%d")
            if not re.fullmatch(r"[01]?[0-9]|2[0-3]", hour):
                raise ValueError(f"{i}행 시간 오류")
            key = f"{day}T{int(hour):02}"
            if (code, key) in seen:
                raise ValueError(f"{i}행 중복 격자 시각")
            seen.add((code, key))
            if value == "":
                continue
            if not re.fullmatch(r"[0-9]{1,7}", value):
                raise ValueError(f"{i}행 인구는 음이 아닌 7자리 이하 정수여야 합니다.")
            result.setdefault(key, {})[code] = int(value)
    if not result:
        raise ValueError("관측값이 없습니다.")
    return dict(sorted(result.items()))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--grid", type=Path, required=True)
    parser.add_argument("--source", type=Path, help="기존 브이월드 경계 응답 폴더")
    parser.add_argument("--links", type=Path, required=True)
    parser.add_argument("--output", type=Path, default=DEST)
    parser.add_argument("--public-counts", type=Path, help="재배포가 허용된 시간대별 집계 CSV만 지정")
    parser.add_argument("--public-source", help="배포 자료의 출처와 기준")
    args = parser.parse_args()
    if bool(args.public_counts) != bool(args.public_source):
        parser.error("공개용 CSV와 출처를 함께 지정하세요.")
    build(args.grid, args.source, args.links, args.output)
    counts = {}
    if args.public_counts:
        data = json.loads((args.output/"grid.json").read_text(encoding="utf-8"))
        counts = read_observations(args.public_counts, {c for rows in data["codes"].values() for c in rows})
    write_json(args.output/"hours.json", dict(source=args.public_source, timezone="Asia/Seoul", hours=counts))


if __name__ == "__main__":
    main()
