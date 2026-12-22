"""공개 JSON만 읽어 분리된 GeoServer 데이터 디렉터리를 초기화한다."""
import argparse
from pathlib import Path
import shutil
from xml.etree import ElementTree

from .geopackage import export_package
from .shelters import ROOT

SERVER = ROOT / "backend" / "gisgraduation_version2_backend" / "private" / "tiles"


def configure(target, ogr):
    if target.exists():
        raise FileExistsError("기존 GeoServer 설정을 보호합니다. 사용하지 않은 새 디렉터리를 지정하세요.")
    target.mkdir(parents=True)
    export_package(target / "data" / "coverage.gpkg", ogr)

    def put(path, xml):
        dest = target / path
        dest.parent.mkdir(parents=True, exist_ok=True)
        tree = ElementTree.ElementTree(ElementTree.fromstring(xml))
        ElementTree.indent(tree)
        tree.write(dest, encoding="utf-8", xml_declaration=True)

    # 기본 계정을 비롯한 기존 GeoServer 보안 파일은 복사하지 않는다.
    workspace = Path("workspaces/atlas")
    store = workspace / "atlas"
    layer = store / "network"
    uri = "https://jsb3182.github.io/gis3dproject_version2_nsu_graduation/atlas"
    put(workspace / "workspace.xml", """
      <workspace><id>WorkspaceInfoImpl-atlas</id><name>atlas</name><isolated>false</isolated></workspace>""")
    put(workspace / "namespace.xml", f"""
      <namespace><id>NamespaceInfoImpl-atlas</id><prefix>atlas</prefix>
      <uri>{uri}</uri><isolated>false</isolated></namespace>""")
    put(store / "datastore.xml", f"""
      <dataStore><id>DataStoreInfoImpl-atlas</id><name>atlas</name><type>GeoPackage</type>
        <enabled>true</enabled><workspace><id>WorkspaceInfoImpl-atlas</id></workspace>
        <connectionParameters><entry key="dbtype">geopkg</entry>
          <entry key="database">file:data/coverage.gpkg</entry>
          <entry key="namespace">{uri}</entry></connectionParameters>
      </dataStore>""")
    # 지원 범위보다 약간 넓은 충남 동북부 경계를 명시해 무관한 전 세계 타일 생성을 막는다.
    bounds = """<minx>126.90</minx><maxx>127.36</maxx><miny>36.68</miny>
                <maxy>36.96</maxy><crs>EPSG:4326</crs>"""
    put(layer / "featuretype.xml", f"""
      <featureType><id>FeatureTypeInfoImpl-network</id><name>network</name><nativeName>coverage</nativeName>
        <namespace><id>NamespaceInfoImpl-atlas</id></namespace><title>network</title><srs>EPSG:4326</srs>
        <nativeBoundingBox>{bounds}</nativeBoundingBox><latLonBoundingBox>{bounds}</latLonBoundingBox>
        <projectionPolicy>FORCE_DECLARED</projectionPolicy><enabled>true</enabled>
        <store class="dataStore"><id>DataStoreInfoImpl-atlas</id></store>
      </featureType>""")
    put(layer / "layer.xml", """
      <layer><name>network</name><id>LayerInfoImpl-research</id><type>VECTOR</type>
        <defaultStyle><id>StyleInfoImpl-network</id></defaultStyle>
        <resource class="featureType"><id>FeatureTypeInfoImpl-network</id></resource>
      </layer>""")
    put("styles/network.xml", """
      <style><id>StyleInfoImpl-network</id><name>network</name><format>sld</format>
        <languageVersion><version>1.0.0</version></languageVersion><filename>network.sld</filename>
      </style>""")
    shutil.copyfile(Path(__file__).with_name("network.sld"), target / "styles" / "network.sld")
    put("gwc-layers/LayerInfoImpl-research.xml", """
      <GeoServerTileLayer><id>LayerInfoImpl-research</id><enabled>true</enabled>
        <inMemoryCached>true</inMemoryCached><name>atlas:network</name>
        <mimeFormats><string>image/png</string></mimeFormats>
        <gridSubsets><gridSubset><gridSetName>EPSG:900913</gridSetName>
        <zoomStart>3</zoomStart><zoomStop>13</zoomStop></gridSubset></gridSubsets>
        <metaWidthHeight><int>2</int><int>2</int></metaWidthHeight>
        <expireCache>0</expireCache><expireClients>0</expireClients><gutter>0</gutter>
      </GeoServerTileLayer>""")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", type=Path, default=SERVER)
    parser.add_argument("--ogr", default="ogr2ogr")
    args = parser.parse_args()
    configure(args.output, args.ogr)
