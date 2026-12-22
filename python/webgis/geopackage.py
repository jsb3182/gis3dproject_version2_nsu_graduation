"""공개 모의실험 격자로 QGIS·GeoServer용 GeoPackage를 만든다. GDAL ogr2ogr 필요."""
import argparse
import json
from pathlib import Path
import subprocess

from .prepare import LOCAL, WEB
from .shelters import PUBLIC, ROOT

OUTPUT = ROOT / "backend" / "gisgraduation_version2_backend" / "private" / "atlas" / "coverage.gpkg"


def features(data):
    if data.get("cellSize") != 500 or data.get("version") != 1 or not data.get("synthetic"):
        raise ValueError("500m 모의실험 자료 버전 확인 필요")
    for zone, region in data["regions"].items():
        for cell in region["cells"]:
            # 공개 중심점의 소수점 반올림 오차를 제거한 뒤 원래 투영에서 사각형을 복원한다.
            x, y = map(round, LOCAL.transform(cell["lon"], cell["lat"]))
            corners = [WEB.transform(x + i, y + j) for i, j in
                       ((-250, -250), (250, -250), (250, 250), (-250, 250), (-250, -250))]
            nearest = cell["routes"][0]
            yield {"type": "Feature", "geometry": {"type": "Polygon", "coordinates": [corners]},
                   "properties": {"zone": zone, "region": region["name"], "cell_m": 500,
                                  "nearest_m": nearest[1], "road_approx": nearest[2]}}


def export_package(target, ogr):
    if target.exists() or target.suffix.lower() != ".gpkg":
        raise ValueError("기존 파일을 보존합니다. 새 .gpkg 경로를 지정하세요.")
    data = json.loads((PUBLIC / "simulation.json").read_text(encoding="utf-8"))
    collection = {"type": "FeatureCollection", "features": list(features(data))}
    target.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run([ogr, "-f", "GPKG", str(target), "/vsistdin/", "-nln", "coverage",
                    "-nlt", "POLYGON", "-a_srs", "EPSG:4326", "-lco", "SPATIAL_INDEX=YES"],
                   check=True, input=json.dumps(collection, ensure_ascii=False).encode("utf-8"))
    print(len(collection["features"]), "격자", target)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", type=Path, default=OUTPUT)
    parser.add_argument("--ogr", default="ogr2ogr")
    args = parser.parse_args()
    export_package(args.output, args.ogr)
