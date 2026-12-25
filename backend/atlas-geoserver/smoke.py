"""자체 컨테이너의 공개 진입점에서 실제 WMS 출력만 확인한다."""
from concurrent.futures import ThreadPoolExecutor
import re
import sys
from struct import unpack
from urllib.parse import urlencode
from urllib.request import HTTPRedirectHandler, Request, build_opener
from xml.etree import ElementTree

base = sys.argv[1].rstrip("/")
local = base == "http://127.0.0.1:18087"
if not local and not re.fullmatch(r"https://[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}", base):
    raise SystemExit("공개 배포 주소는 경로가 없는 HTTPS 호스트로 입력하세요.")


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


opener = build_opener(NoRedirect)


def read(path):
    request = Request(base + path, headers={"Origin": "https://shelter-atlas-jsb3182.web.app"})
    with opener.open(request, timeout=20) as response:
        if response.headers.get("Access-Control-Allow-Origin") != "*":
            raise RuntimeError("Pages에서 공개 레이어를 읽을 수 없습니다.")
        if response.status != 200 or response.geturl() != base + path:
            raise RuntimeError("unexpected server response")
        return response.headers.get_content_type(), response.read(2097153)


if read("/healthz")[1] != b"ok":
    raise RuntimeError("GeoServer is not ready")
caps = read("/wms?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetCapabilities")[1]
root = ElementTree.fromstring(caps)
if root.findtext(".//Layer/Name") != "atlas:network":
    raise RuntimeError("no atlas layer")
if not local:
    resource = root.find("./Capability/Request/GetMap//OnlineResource")
    if resource is None or resource.get("{http://www.w3.org/1999/xlink}href") != base + "/wms?":
        raise RuntimeError("ATLAS_PUBLIC_ORIGIN과 WMS 연결 문서의 주소를 대조하세요.")


def request_map(size, srs="EPSG:4326", bbox="126.90,36.68,127.36,36.96"):
    params = dict(SERVICE="WMS",VERSION="1.1.1",REQUEST="GetMap",LAYERS="atlas:network",
                  FORMAT="image/png",STYLES="",SRS=srs,BBOX=bbox,
                  WIDTH=size,HEIGHT=size,TRANSPARENT="TRUE")
    mime, png = read("/wms?" + urlencode(params))
    if (mime != "image/png" or not png.startswith(b"\x89PNG\r\n\x1a\n") or
            unpack(">II", png[16:24]) != (size, size) or not (1024 < len(png) <= 2097152)):
        raise RuntimeError("unexpected WMS data")
    print("GeoServer WMS", srs, size, "px", len(png), "bytes")


for size in (256, 512):
    request_map(size)
# 2D·3D 화면이 동시에 보낼 수 있는 Web Mercator 지도 요청을 격리된 검사에서만 반복한다.
if local:
    with ThreadPoolExecutor(max_workers=4) as pool:
        jobs = [pool.submit(request_map, 256, "EPSG:3857", f"{14127000+offset},4370000,14180000,4440000")
                for offset in range(0, 6000, 500)]
        for job in jobs:
            job.result()
else:
    request_map(256, "EPSG:3857", "14127000,4370000,14180000,4440000")
