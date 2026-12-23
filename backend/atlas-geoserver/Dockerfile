# 저장소 루트가 빌드 컨텍스트다. 기본 이미지와 데이터 생성기는 기존 WMTS 작업과 공유한다.
FROM docker.osgeo.org/geoserver:3.0.3@sha256:eeae96c4d1d38602bdfe1b97b4a1511564d9666b35a8e254a01da468ea0cd988 AS base

FROM base AS data
RUN apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends \
    gdal-bin python3-openpyxl python3-pyproj python3-shapely
COPY python/webgis /build/python/webgis
COPY fronteend/fronted/public/data/simulation.json /build/fronteend/fronted/public/data/simulation.json
WORKDIR /build/python
RUN python3 -m webgis.geoserver --output /atlas-data && \
    ogrinfo -so /atlas-data/data/coverage.gpkg coverage | grep 'Feature Count: [1-9]'

FROM base
RUN apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends gunicorn \
    && rm -rf /var/lib/apt/lists/*
COPY --from=data /atlas-data /opt/atlas-data
COPY backend/atlas-geoserver/server.xml /opt/config_overrides/server.xml
COPY backend/atlas-geoserver/gateway.py backend/atlas-geoserver/start.sh /opt/atlas/
ENV GEOSERVER_DATA_DIR=/opt/atlas-data/ SKIP_DEMO_DATA=true RUN_UNPRIVILEGED=true \
    CONFIG_OVERRIDES_DIR=/opt/config_overrides ROOT_WEBAPP_REDIRECT=false \
    JAVA_OPTS="-Xms96m -Xmx192m -Xss512k -XX:+UseSerialGC -XX:TieredStopAtLevel=1 -XX:+ExitOnOutOfMemoryError -XX:ActiveProcessorCount=2 -Djava.awt.headless=true"
HEALTHCHECK --interval=60s --start-period=180s --timeout=12s --retries=3 \
    CMD curl -fsS --max-time 10 http://127.0.0.1:8080/healthz || exit 1
ENTRYPOINT ["bash", "/opt/atlas/start.sh"]
