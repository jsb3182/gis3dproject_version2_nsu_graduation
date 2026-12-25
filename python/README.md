# 대피소 분석 자료 생성

천안시 전역의 500m 격자와 실제 집계를 연결할 때는 [webgis.hourly 전처리](../문서/WebGIS-시간대별-유동인구.md)를 사용한다. 아래 webgis.prepare는 종전 연구 시나리오를 재현하는 절차다.

원본 Python 연구 폴더는 로컬에 보존한다. `webgis`에는 접속 정보가 없는 공개용 전처리와 유전 탐색을 분리했다. Python 3.11 이상에서 이 폴더를 기준으로 실행한다.

```sh
python -m pip install -r requirements.txt
python -m webgis.prepare --grid "다바_격자.zip" --inbound "유입.xlsx" --outbound "유출.xlsx" --dump "../db/backup.sql"
python -m unittest discover -s tests
```

- 시설은 기존 CSV의 관리번호로 연결한다. 10만 명을 넘는 정원은 원천 재검토 전까지 결측으로 처리한다. 시설 좌표만으로 중복을 제거하지 않는다.
- 2025년 EPSG:5179 다바 도엽의 500m 정규 사각형 중심을 사용한다. 천안 두 구 경계 안에서 해당 구 시설 반경 2km 이내만 포함한다. 아산은 천안 경계 밖의 아산 시설 인접 격자이며 아산시 전역을 대표하지 않는다. 두 지역 모두 경계 간 이동은 모델링하지 않는다.
- 원본 SQL을 실행하지 않고 경계와 도로 COPY 블록만 읽는다. 자동차 전용 코드가 0인 링크의 양 끝점을 이어 만든 무방향 그래프에 250m 이내로 연결되면 연결 거리와 최단거리를 합한다. 연결 불가 또는 5km 초과 경로는 직선거리의 1.3배로 추정한다. 3km 안에서 비용이 낮은 시설 최대 12곳을 저장한다. 도보 전용망이 아니므로 실제 길찾기에 쓸 수 없다.
- 이동 통계의 네 번째 시트에서 관외 이동만 사용한다. 통계는 30분 이상 체류한 이동 건수이며 중복 방문을 포함한다. 공통 주차별 유입/유출 × 100은 비교용 지수다. 격자당 기본 수요(기본 500명)에 선택한 지수를 100으로 나눈 값을 곱해 반올림한다. 주민등록·실측 유동인구로 해석하지 않는다. 원본 통계, 개인별 경로, 건물 원본은 배포하지 않는다.
- 후보지 탐색은 고정한 시드로 현 시설 300m 밖의 접근 취약 격자 중 3곳을 고른다. 도보 4km/h, 10분, 가상 정원 2천 명, 기준 수요 가정에서 접근할 수 있는 인구를 대략 평가한다. 순차 선택 결과를 초기 개체로 포함해 비교하며 결과가 같을 수 있다. 후보 좌표는 건물이나 실제 지정 시설을 뜻하지 않는다.
- 원천 변경 시 세 파일의 기간·좌표계·열 정의를 확인한 뒤 시설과 분석 자료를 한 번에 갱신한다. 외부 원본은 커밋하지 않는다. 현 공개본의 전체 시설 자료는 `python -m webgis.shelters`로 단독 재현할 수 있다.

## 도로를 따라 이동하는 공개 모형

2026년 12월 1일 국토교통부 표준노드링크의 MOCT_LINK.shp, shx, dbf, prj를 같은 폴더에 둔다. Python 폴더에서 다음 명령으로 기존 격자·시설에 대응하는 경로만 갱신한다.

```sh
python -m pip install -r webgis/routes/requirements.txt
python -m webgis.routes --links /path/to/MOCT_LINK.shp
python -m unittest discover -s tests
```

- 공개판은 기존 simulation.json의 500m 격자와 12주 이동 지수에 road-routes.json의 도로 형상을 결합한다. 격자나 시설이 바뀌면 두 파일을 함께 다시 만든다. 기존 거리 자료는 과거 비교용 GeoServer 레이어에만 사용한다.
- ROAD_RANK 103~108, ROAD_TYPE 000, ROAD_USE 및 CONNECT 0, 제한속도 1~60 구간을 선택한다. 이 필터는 연구 가정이다. 차량용 링크는 보행 안전성을 보증하지 않는다.
- 방향이 다른 중복 링크는 짧은 쪽으로 통합한다. 같은 노드 ID만 연결하고 단순 평면 교차는 분리한다. 각 격자와 시설에서 가장 가까운 도로 선분에 투영해 임시 노드를 삽입하고 시설별로 역방향 다익스트라 탐색을 한다.
- 양 끝 연결 거리는 각각 250m 이내로 제한한다. 연결 거리를 합해 시속 5km로 20분 안에 도달할 수 있는 경로를 기록한다. 단절 구간은 미배정으로 남긴다. 같은 격자의 후보지에 배정된 인원만 0분 도착으로 본다. 원본 도로와 개인별 이동 자료는 포함하지 않는다.

## QGIS와 GeoServer에서 격자 확인

GDAL의 ogr2ogr이 설치된 환경에서 아래 명령으로 이미 공개된 simulation.json을 변환한다. QGIS에 내장된 실행 파일은 --ogr 옵션으로 지정할 수 있다.

    python -m webgis.geopackage
    ogrinfo -ro -so ../backend/gisgraduation_version2_backend/private/atlas/coverage.gpkg coverage

기존 파일은 보존한다. 다시 만들 때는 --output으로 다른 .gpkg 경로를 지정한다. EPSG:5179에서 500m 정사각형을 복원하고 EPSG:4326의 Polygon으로 변환한다. coverage에는 분석 권역 코드와 이름, 격자 크기, 최근접 경로의 추정 거리(m), 도로망 근사 여부(1 또는 0)만 담긴다. 각 격자의 인구는 포함하지 않는다.

Compose를 쓸 때는 GeoServer의 /opt/atlas/coverage.gpkg에서 읽을 수 있다. 이 전용 폴더에는 지도에 쓸 자료만 둔다. 공개용 JSON에는 영향이 없다.

## 공개 WMTS 사용과 자동 갱신

[WMTS 연결 문서](https://shelter-atlas-jsb3182.web.app/data/WMTSCapabilities.xml)를 REST 방식 WMTS 클라이언트에서 연다. 레이어는 `atlas:network`, 좌표계는 EPSG:3857, 확대 단계는 3~13이다. [GDAL WMTS 드라이버](https://gdal.org/en/stable/drivers/raster/wmts.html)로 연결을 검사할 수 있다.

    gdalinfo "WMTS:https://shelter-atlas-jsb3182.web.app/data/WMTSCapabilities.xml,layer=atlas:network,tilematrix=10" -checksum

QGIS에서 XYZ Tiles 연결을 사용할 때는 아래 주소와 확대 범위를 지정하고 천안·아산으로 이동한다. 이 지역의 분석 범위에만 타일이 있다. 파랑은 도로망 근사, 주황은 직선거리 보정을 뜻한다.

    https://shelter-atlas-jsb3182.web.app/data/network/{z}/{x}/{y}.png

[수동 검증 워크플로](../.github/workflows/atlas-pages.yml)는 공개 격자를 GeoPackage로 바꾸고 전용 GeoServer와 GeoWebCache를 실행한다. WMTS를 통해 PNG 111개를 생성하고 서버를 종료한다. 이 워크플로는 현재 비활성화되어 있다. [Firebase 직접 배포](../문서/WebGIS-배포-운영.md#고정-주소에-직접-배포하기)는 미리 생성해 둔 분석 파일 해시, 타일 범위·형식을 검사하고 WMTS 연결 문서를 만든다. 동적 WMS·WFS와 GeoServer 관리 화면을 제공하려면 별도 서버가 필요하다.

[천안시 주제도 생성 절차](../문서/WebGIS-배포-운영.md#천안시-주제도)에 따라 브이월드 법정구역과 시설·격자를 연결한다. 집계 소속과 표시용 경계는 웹 배포본에만 포함한다.

## 독립 GeoServer 실행

Docker Compose와 GDAL이 있는 PC 또는 별도로 확보한 가상 서버에서 실행할 수 있다. Python 폴더에서 아래 명령으로 새 데이터 디렉터리를 준비한다.

    python -m webgis.geoserver
    cd ../backend/gisgraduation_version2_backend
    docker compose -f docker-compose.tiles.yml up -d

시작 전에 `GEOSERVER_ADMIN_PASSWORD`를 호스트의 비공개 환경 변수로 설정한다. `private/tiles` 폴더가 이미 준비돼 있으면 첫 번째 명령을 건너뛴다. 원본은 덮어쓰지 않는다. 갱신 시 `--output`으로 새 디렉터리를 지정하고 `ATLAS_TILE_DATA`에 새 절대 경로를 설정한다. 컨테이너는 `127.0.0.1:18087`에서만 수신하며 `restart: unless-stopped` 정책을 사용한다.

로컬 검증은 [GeoWebCache WMTS 정보](http://127.0.0.1:18087/geoserver/gwc/service/wmts?SERVICE=WMTS&REQUEST=GetCapabilities&VERSION=1.0.0)를 조회한다. Python 폴더에서 `python -m webgis.tiles --port 18087`로 타일을 갱신할 수 있다. 종료는 백엔드 폴더에서 `docker compose -f docker-compose.tiles.yml down`을 실행한다. 외부 실시간 운영에는 계속 가동할 서버와 HTTPS 구성이 필요하다. 관리 화면, REST 관리 API와 DB 포트는 비공개로 두고 필요한 지도 요청만 제한하여 제공한다.

## 기존 GeoServer에서 수동으로 웹 레이어 갱신

1. 로컬 GeoServer에서 atlas 작업공간을 만들고 GeoPackage의 coverage 테이블을 network라는 이름으로 발행한다. 좌표계는 EPSG:4326이다. 레이어에 webgis/network.sld를 기본 스타일로 적용한다.
2. [GeoWebCache 격자 설정](https://docs.geoserver.org/main/en/user/geowebcache/webadmin/gridsets/)에서 EPSG:900913, 256px, PNG를 사용한다. 자료나 스타일을 갱신하면 해당 레이어의 이전 캐시를 무효화하고 미리보기에서 파란색과 주황색을 점검한다.
3. Python 폴더에서 아래 명령을 실행한다. 포트는 로컬 GeoServer에 맞게 지정한다.

    python -m webgis.tiles --port 8080

4. 변환기는 127.0.0.1의 /geoserver/gwc/service/wmts에서 atlas:network 레이어만 요청한다. 단계 3~13의 타일을 모두 받은 다음 public/data/network에 기록하고 src/atlas/map/network.json에 표시 범위와 분석 데이터의 체크섬을 남긴다. 배경지도는 포함하지 않는다.
5. 프론트엔드의 npm test와 npm run build로 분석 자료, 체크섬, 타일 경로, 크기를 점검한다. 영역이 바뀌면 사용하지 않는 타일을 검토하고 분석 JSON·타일·범위 설정과 `webgis.tiles`가 기록한 `webgis/tiles.sha256`을 같이 커밋한다. 기존 공개 데이터만으로 개발할 때는 GeoServer가 필요 없다.
