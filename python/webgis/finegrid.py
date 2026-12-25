"""배포된 천안 500m 격자와 SGIS 원본 100m 격자의 포함 관계를 검사한다."""
import argparse
import json
import re
import struct
from io import BytesIO
from pathlib import Path
from zipfile import ZipFile

import shapefile
from pyproj import CRS

from .cheonan import project
from .shelters import ROOT, write_json


def parent_code(code):
    if not re.fullmatch(r"[가-힣]{2}[0-9]{6}", code):
        raise ValueError("100m GRID_CD 형식 오류")
    return code[:4] + ("a" if code[4] < "5" else "b") + code[5:7] + ("a" if code[7] < "5" else "b")


def source_cells(folder, extent):
    west, south, east, north = extent
    for path in sorted(folder.rglob("*.zip")):
        with ZipFile(path) as archive:
            entries = {name.lower(): name for name in archive.namelist()}
            for key, name in entries.items():
                if not key.endswith("_100m.shp"):
                    continue
                with archive.open(name) as stream:
                    left, bottom, right, top = struct.unpack_from("<4d", stream.read(100), 36)
                if right <= west or left >= east or top <= south or bottom >= north:
                    continue
                if CRS.from_wkt(archive.read(entries[key[:-3]+"prj"]).decode()).to_epsg() != 5179:
                    raise ValueError("100m 격자 좌표계 불일치")
                # ZIP을 디스크에 풀지 않는다. 범위와 겹치는 도엽의 코드 및 좌표만 읽는다.
                parts = {ext: BytesIO(archive.read(entries[key[:-3]+ext])) for ext in ("shp", "shx", "dbf")}
                with shapefile.Reader(**parts, encoding="utf-8") as reader:
                    for item in reader.iterShapeRecords(fields=["GRID_CD"], bbox=extent):
                        yield item.record.GRID_CD, item.shape.bbox


def crosswalk(parents, cells):
    children = {code: {} for code in parents.values()}
    seen = set()
    for code, (x, y, right, top) in cells:
        origin = (x // 500 * 500, y // 500 * 500)
        parent = parents.get(origin)
        if not parent:
            continue
        slot = (x - origin[0], y - origin[1])
        if (right - x != 100 or top - y != 100 or x % 100 or y % 100
                or parent_code(code) != parent
                or int(code[4]) % 5 * 100 != slot[0] or int(code[7]) % 5 * 100 != slot[1]):
            raise ValueError("100m 격자의 좌표와 500m 상위 코드 불일치")
        if code in seen or slot in children[parent]:
            raise ValueError("100m 격자 중복")
        children[parent][slot] = code
        seen.add(code)
    if not parents or len(children) != len(parents) or any(len(row) != 25 for row in children.values()):
        raise ValueError("500m 격자별로 서로 다른 100m 격자 25개가 필요합니다.")
    return {parent: sorted(row.values()) for parent, row in children.items()}


def build_subcells(folder, grid, output):
    if grid["size"] != 500 or grid["crs"] != "EPSG:5179":
        raise ValueError("상위 격자 기준 불일치")
    parents = {}
    for zone, codes in grid["codes"].items():
        for code, center in zip(codes, grid["regions"][zone]["grid"], strict=True):
            x, y = project(*center)
            origin = (x // 500 * 500, y // 500 * 500)
            if origin in parents or abs(x-origin[0]-250) > .1 or abs(y-origin[1]-250) > .1:
                raise ValueError("500m 격자 중심 또는 위치 중복 확인 필요")
            parents[origin] = code
    xs, ys = zip(*parents)
    extent = (min(xs), min(ys), max(xs)+500, max(ys)+500)
    mapping = crosswalk(parents, source_cells(folder, extent))
    write_json(output/"subcells.json", mapping)
    print("500m 격자", len(mapping), "개와 100m 격자", sum(map(len, mapping.values())), "개 연결 검증 완료")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--grid", type=Path, required=True)
    parser.add_argument("--output", type=Path, default=ROOT/"supabase/functions/atlas-hourly/assets")
    args = parser.parse_args()
    current = json.loads((args.output/"grid.json").read_text(encoding="utf-8"))
    build_subcells(args.grid, current, args.output)
