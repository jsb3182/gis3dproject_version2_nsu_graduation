"""AI Hub 518 학습 라벨의 천안시 공간 연계 가능성만 집계한다. 원본·개별 위치는 출력하지 않는다."""
import argparse
from collections import Counter
import json
from pathlib import Path
import re
from zipfile import ZipFile, is_zipfile

import shapely
from shapely.geometry import shape

from .cheonan import inverse
from .hourly import DEST


def spot(value):
    """국가지점번호 10m 칸의 중앙을 UTM-K로 환산한다. 다바는 천안시 전역을 포함한다."""
    key = re.sub(r'\s+', '', str(value))
    if not re.fullmatch(r'다바[0-9]{8}', key):
        return None
    return 900005 + int(key[2:6])*10, 1800005 + int(key[6:])*10


def audit(folder):
    regions = json.loads((DEST / 'grid.json').read_bytes())['regions']
    shapes = {r['code']: shape({'type': 'MultiPolygon', 'coordinates': r['polygons']})
              for zone in regions.values() for r in zone['rows'] if len(r['code']) in (5, 10)}
    for geom in shapes.values():
        shapely.prepare(geom)
    counts, places = Counter(), Counter()
    for path in sorted(folder.rglob('*.zip')):
        if not is_zipfile(path):
            counts['invalidZip'] += 1
            continue
        with ZipFile(path) as z:
            counts['archives'] += 1
            for f in z.infolist():
                if f.filename.lower().endswith(('.jpg', '.png', '.jpeg')):
                    counts['images'] += 1
                if not f.filename.lower().endswith('.json'):
                    continue
                if f.file_size > 2_000_000:
                    raise ValueError('라벨 크기 확인 필요')
                item = json.loads(z.read(f))
                counts['labels'] += 1
                xy = spot(item['image'].get('nation_spot_cd'))
                if xy:
                    places[xy] += 1
    for xy, n in places.items():
        point = shapely.Point(inverse(*xy))
        inside = [k for k, poly in shapes.items() if poly.covers(point)]
        if any(len(k) == 5 for k in inside):
            counts['citySpots'] += 1
            counts['cityLabels'] += n
            if any(len(k) == 10 for k in inside):
                counts['riSpots'] += 1
                counts['riLabels'] += n
    return {key: counts[key] for key in ('archives', 'invalidZip', 'images', 'labels',
                                          'cityLabels', 'citySpots', 'riLabels', 'riSpots')}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('folder', type=Path)
    print(audit(parser.parse_args().folder))
