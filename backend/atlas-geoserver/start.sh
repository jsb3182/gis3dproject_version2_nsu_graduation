#!/bin/bash
set -euo pipefail
# 8080은 필터를 거친 공개 응답만 제공한다. 내부 GeoServer는 루프백에서만 수신한다.
gunicorn --chdir /opt/atlas --bind 0.0.0.0:8080 --user nobody --group nogroup \
  --workers 1 --threads 2 --timeout 25 --limit-request-line 2048 --limit-request-fields 40 \
  --worker-tmp-dir /tmp gateway:application &
gateway=$!
GEOSERVER_ADMIN_PASSWORD="$(od -An -N32 -tx1 /dev/urandom | tr -d ' \n')" bash /opt/startup.sh &
geoserver=$!
stop() {
    kill -TERM "$gateway" "$geoserver" 2>/dev/null || true
    wait "$gateway" "$geoserver" 2>/dev/null || true
}
trap stop EXIT
trap 'exit 0' TERM INT
wait -n "$gateway" "$geoserver"
exit 1
