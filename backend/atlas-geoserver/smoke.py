"""자체 컨테이너의 공개 진입점에서 실제 WMS 출력만 확인한다."""
import sys
from struct import unpack
from urllib.parse import urlencode
from urllib.request import urlopen
from xml.etree import ElementTree

base = sys.argv[1].rstrip("/")


def read(path):
    with urlopen(base + path, timeout=20) as response:
        if response.status != 200 or response.geturl() != base + path:
            raise RuntimeError("unexpected server response")
        return response.headers.get_content_type(), response.read(2097153)


if read("/healthz")[1] != b"ok":
    raise RuntimeError("GeoServer is not ready")
caps = read("/wms?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetCapabilities")[1]
if ElementTree.fromstring(caps).findtext(".//Layer/Name") != "atlas:network":
    raise RuntimeError("no atlas layer")
for size in [256, 512]:
    params = dict(SERVICE="WMS",VERSION="1.1.1",REQUEST="GetMap",LAYERS="atlas:network",
                  FORMAT="image/png",STYLES="",SRS="EPSG:4326",BBOX="126.90,36.68,127.36,36.96",
                  WIDTH=size,HEIGHT=size,TRANSPARENT="TRUE")
    mime, png = read("/wms?" + urlencode(params))
    if (mime != "image/png" or not png.startswith(b"\x89PNG\r\n\x1a\n") or
            unpack(">II", png[16:24]) != (size, size) or not (1024 < len(png) <= 2097152)):
        raise RuntimeError("unexpected WMS data")
    print("GeoServer WMS", size, "px", len(png), "bytes")
