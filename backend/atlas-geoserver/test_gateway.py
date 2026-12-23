from struct import pack
from unittest import TestCase
from unittest.mock import patch
from urllib.parse import urlencode
from xml.etree import ElementTree

import gateway


class MapsTest(TestCase):
    def setUp(self):
        self.query = dict(service="WMS",version="1.1.1",request="GetMap",layers="atlas:network",
                          format="image/png",styles="",srs="EPSG:4326",bbox="126.9,36.68,127.36,36.96",
                          width=256,height=256,transparent="true")

    def run_request(self, query="", method="GET", path="/wms"):
        headers = []
        body = gateway.application(dict(REQUEST_METHOD=method, PATH_INFO=path, QUERY_STRING=query),
                                   lambda status, h: headers.extend([int(status[:3]),dict(h)]))
        return headers[0], headers[1], b"".join(body)

    def test_caps(self):
        status, _, xml = self.run_request("service=WMS&request=GetCapabilities")
        self.assertEqual(status, 200)
        self.assertEqual(ElementTree.fromstring(xml).findtext(".//Layer/Name"), "atlas:network")

    @patch("gateway.upstream")
    def test_only_public_read_requests(self, target):
        for change in [{"width":513},{"layers":"private"},{"bbox":"0,0,1,1"},{"bbox":"NaN,36,127,37"},
                       {"format":"text/html"},{"service":"WFS"},{"srs":"EPSG:5179"},{"styles":"other"},
                       {"request":"GetFeatureInfo"},{"other":"field"}]:
            self.assertEqual(self.run_request(urlencode(self.query | change))[0], 400)
        self.assertEqual(self.run_request(urlencode(self.query)+"&WIDTH=256")[0],400)
        self.assertEqual(self.run_request(path="/geoserver/web/")[0],404)
        self.assertEqual(self.run_request(method="POST")[0],405)
        target.assert_not_called()

    @patch("gateway.upstream")
    def test_map(self, target):
        png = b"\x89PNG\r\n\x1a\n" + b"\0"*8 + pack(">II",256,256)
        target.return_value = ("image/png",png)
        for change in [{},{"srs":"EPSG:3857","bbox":"14130000,4388000,14160000,4420000"}]:
            status, headers, body = self.run_request(urlencode(self.query | change))
            self.assertEqual((status,headers["Content-Type"],body),(200,"image/png",png))
            self.assertEqual(target.call_args.args[0]["LAYERS"],gateway.LAYER)
        target.return_value = ("text/html",b"upstream details")
        status, _, body = self.run_request(urlencode(self.query))
        self.assertEqual((status,body),(503,b""))

    @patch("gateway.upstream")
    def test_health(self, target):
        target.return_value = ("text/xml", b"<Name>atlas:network</Name>")
        self.assertEqual(self.run_request(path="/healthz")[0],200)
        target.side_effect = TimeoutError
        self.assertEqual(self.run_request(path="/healthz")[0],503)
