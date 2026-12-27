"""기존 천안시 격자를 활용한 상주인구 추정과 보행 접근성 연구."""
import json

from ..hourly import DEST


def grid_data():
    return json.loads((DEST / 'grid.json').read_bytes())


def extent():
    lon, lat = zip(*(p for region in grid_data()['regions'].values() for p in region['grid']))
    return min(lon)-.045, min(lat)-.04, max(lon)+.045, max(lat)+.04
