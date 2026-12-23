"""로컬 GeoServer가 렌더링한 분석용 WMTS 타일만 정적 배포 폴더에 저장한다."""
import argparse
from hashlib import sha256
from http.client import HTTPConnection
import json
from math import asinh, floor, pi, radians, tan
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.parse import urlencode

from .geopackage import features
from .shelters import PUBLIC, write_json
from .tile_fingerprint import STAMP, files, fingerprint

CONFIG = PUBLIC.parent.parent / "src" / "atlas" / "map" / "network.json"


def tile_keys(bounds, low, high):
    def x(lon):
        return floor((lon + 180) / 360 * (1 << z))

    def y(lat):
        return floor((1 - asinh(tan(radians(lat))) / pi) / 2 * (1 << z))

    west, south, east, north = bounds
    for z in range(low, high + 1):
        for col in range(x(west), x(east) + 1):
            for row in range(y(north), y(south) + 1):
                yield z, col, row


def render(port):
    raw = (PUBLIC / "simulation.json").read_bytes().replace(b"\r\n", b"\n")
    points = [p for f in features(json.loads(raw)) for p in f["geometry"]["coordinates"][0]]
    xs, ys = zip(*points)
    bbox = [min(xs), min(ys), max(xs), max(ys)]
    keys = list(tile_keys(bbox, 3, 13))
    if not 0 < len(keys) <= 250:
        raise ValueError("배포 타일 범위 또는 용량 확인 필요")
    config = {"extent": bbox, "minZoom": 3, "maxZoom": 13, "count": len(keys),
              "source": sha256(raw).hexdigest()}
    # 외부 배경지도는 수집하지 않는다. 로컬 연구용 레이어의 표준 WMTS 요청으로 한정한다.
    service = HTTPConnection("127.0.0.1", port, timeout=20)
    with TemporaryDirectory() as temp:
        try:
            for z, col, row in keys:
                query = urlencode(dict(SERVICE="WMTS", VERSION="1.0.0", REQUEST="GetTile",
                                       LAYER="atlas:network", STYLE="", FORMAT="image/png",
                                       TILEMATRIXSET="EPSG:900913", TILEMATRIX=f"EPSG:900913:{z}",
                                       TILECOL=col, TILEROW=row))
                service.request("GET", "/geoserver/gwc/service/wmts?" + query)
                response = service.getresponse()
                body = response.read(1048577)
                if response.status != 200 or response.getheader("Content-Type", "").split(";")[0] != "image/png" or \
                        not body.startswith(b"\x89PNG\r\n\x1a\n") or len(body) > 1048576:
                    raise ValueError(f"WMTS 응답 확인 필요 {z}/{col}/{row} HTTP {response.status}")
                (Path(temp) / f"{z}-{col}-{row}").write_bytes(body)
        finally:
            service.close()
        for z, col, row in keys:
            path = PUBLIC / "network" / str(z) / str(col) / f"{row}.png"
            path.parent.mkdir(exist_ok=True, parents=True)
            path.write_bytes((Path(temp) / f"{z}-{col}-{row}").read_bytes())
    write_json(CONFIG, config)
    STAMP.write_text(fingerprint(files()) + "\n", encoding="ascii")
    print(len(keys), "개 WMTS 타일 검증 완료")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=8080)
    render(parser.parse_args().port)
