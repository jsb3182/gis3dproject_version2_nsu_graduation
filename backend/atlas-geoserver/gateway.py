"""공개 격자 한 레이어의 WMS 1.1.1 요청만 새로 만들어 내부 GeoServer에 전달한다."""
from http.client import HTTPConnection, HTTPException
import math
import os
import re
from struct import unpack
from urllib.parse import parse_qsl, urlencode

LAYER = "atlas:network"
BOUNDS = (126.90, 36.68, 127.36, 36.96)
ORIGIN = os.environ.get("ATLAS_PUBLIC_ORIGIN", "")
if ORIGIN and not re.fullmatch(r"https://[a-z0-9][a-z0-9.-]+[a-z0-9]", ORIGIN):
    raise ValueError("ATLAS_PUBLIC_ORIGIN에는 공개 HTTPS 호스트만 지정하세요.")
URL = ORIGIN + "/wms?"
CAPABILITIES = f"""<?xml version="1.0" encoding="UTF-8"?>
<WMT_MS_Capabilities version="1.1.1" xmlns:xlink="http://www.w3.org/1999/xlink">
<Service><Name>OGC:WMS</Name><Title>대피지도 거리 계산 근거</Title>
<OnlineResource xlink:type="simple" xlink:href="{URL}"/></Service>
<Capability><Request>
<GetCapabilities><Format>application/vnd.ogc.wms_xml</Format><DCPType><HTTP><Get>
<OnlineResource xlink:type="simple" xlink:href="{URL}"/></Get></HTTP></DCPType></GetCapabilities>
<GetMap><Format>image/png</Format><DCPType><HTTP><Get>
<OnlineResource xlink:type="simple" xlink:href="{URL}"/></Get></HTTP></DCPType></GetMap>
</Request><Exception><Format>application/vnd.ogc.se_xml</Format></Exception>
<Layer queryable="0"><Name>{LAYER}</Name><Title>천안·아산 거리 계산 근거</Title>
<SRS>EPSG:4326</SRS><SRS>EPSG:3857</SRS>
<LatLonBoundingBox minx="{BOUNDS[0]}" miny="{BOUNDS[1]}" maxx="{BOUNDS[2]}" maxy="{BOUNDS[3]}"/>
</Layer></Capability></WMT_MS_Capabilities>""".encode()
LIMIT = 2 * 1024 * 1024


def parameters(query):
    args = {}
    for name, value in parse_qsl(query, strict_parsing=True, keep_blank_values=True, max_num_fields=14):
        key = name.upper()
        if key in args:
            raise ValueError
        args[key] = value
    if args.pop("SERVICE", "WMS").upper() != "WMS" or args.pop("VERSION", "1.1.1") != "1.1.1":
        raise ValueError
    method = args.pop("REQUEST", "").lower()
    if method == "getcapabilities" and not args:
        return None
    if method != "getmap" or args.pop("LAYERS", "") != LAYER or args.pop("STYLES", ""):
        raise ValueError
    if args.pop("FORMAT", "").lower() != "image/png":
        raise ValueError
    transparent = args.pop("TRANSPARENT", "FALSE").upper()
    srs = args.pop("SRS", "").upper()
    width, height = (int(args.pop(k, "0")) for k in ("WIDTH", "HEIGHT"))
    bbox = [float(v) for v in args.pop("BBOX", "").split(",")]
    if args or transparent not in {"TRUE", "FALSE"} or srs not in {"EPSG:4326", "EPSG:3857"}:
        raise ValueError
    if not (1 <= width <= 512 and 1 <= height <= 512 and all(map(math.isfinite, bbox))):
        raise ValueError
    w, s, e, n = bbox
    if srs == "EPSG:3857":
        if max(map(abs, bbox)) > 20037509:
            raise ValueError
        w, e = [math.degrees(x / 6378137) for x in (w, e)]
        s, n = [math.degrees(math.atan(math.sinh(y / 6378137))) for y in (s, n)]
    if not (-180 <= w < e <= 180 and -90 <= s < n <= 90
            and w < BOUNDS[2] and s < BOUNDS[3] and e > BOUNDS[0] and n > BOUNDS[1]):
        raise ValueError
    return dict(SERVICE="WMS", VERSION="1.1.1", REQUEST="GetMap", LAYERS=LAYER, STYLES="",
                FORMAT="image/png", TRANSPARENT=transparent, SRS=srs, WIDTH=width, HEIGHT=height,
                BBOX=",".join(map(str, bbox)))


def upstream(args):
    conn = HTTPConnection("127.0.0.1", 18080, timeout=12)
    try:
        conn.request("GET", "/geoserver/wms?" + urlencode(args))
        response = conn.getresponse()
        body = response.read(LIMIT + 1)
        if response.status != 200 or len(body) > LIMIT:
            raise OSError
        return response.getheader("Content-Type", "").split(";")[0], body
    finally:
        conn.close()


def application(env, start_response):
    def reply(status, data=b"", mime="text/plain", cache="no-store"):
        start_response(status, [("Content-Type", mime), ("Content-Length", str(len(data))),
                                ("Cache-Control", cache), ("X-Content-Type-Options", "nosniff"),
                                ("Access-Control-Allow-Origin", "*")])
        return [data]

    if env["REQUEST_METHOD"] != "GET":
        return reply("405 Method Not Allowed")
    path = env["PATH_INFO"]
    try:
        if path == "/healthz":
            _, xml = upstream(dict(SERVICE="WMS", REQUEST="GetCapabilities", VERSION="1.1.1"))
            if LAYER.encode() not in xml:
                raise OSError
            return reply("200 OK", b"ok")
        if path != "/wms":
            return reply("404 Not Found")
        args = parameters(env.get("QUERY_STRING", ""))
        if args is None:
            return reply("200 OK", CAPABILITIES, "application/vnd.ogc.wms_xml")
        mime, data = upstream(args)
        if (mime != "image/png" or len(data) < 24 or not data.startswith(b"\x89PNG\r\n\x1a\n")
                or unpack(">II", data[16:24]) != (args["WIDTH"], args["HEIGHT"])):
            raise OSError
        return reply("200 OK", data, mime, "public, max-age=600")
    except (ValueError, OverflowError):
        return reply("400 Bad Request")
    except (OSError, HTTPException):
        return reply("503 Service Unavailable")
