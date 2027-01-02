"""국민안전24 공개 검색 화면의 지진옥외대피장소 중 천안시만 집계한다.

공식 조회 https://www.safekorea.go.kr/safekorea-kor/em_m/emergency/emergency_eq4.html
공개 응답 https://www.safekorea.go.kr/safekorea-kor/nas-files/acmdfclty/44130.json

저장소 루트에서 Python의 모듈 검색 경로에 python/을 넣은 뒤 실행한다.
    python -m pip install playwright
    python -m playwright install chromium
    python -m webgis.walk.disaster_outdoor

설치된 Chrome을 이용할 때는 브라우저 설치 단계를 생략하고 --channel chrome을 준다.
로그인·API 키 없이 공개 화면의 충청남도 → 천안시 검색을 사용한다.
면적은 원자료 fcltyAr이며 수용 정원이 아니다. updated는 관측 시각이 아니라
공개 파일의 Last-Modified 헤더다. 전화번호, 도로명 주소, 내부 코드는 남기지 않는다.
"""
import argparse
from collections import Counter
from math import isfinite
from pathlib import Path

import shapely as sh

from ..shelters import ROOT, write_json
from . import grid_data

PAGE = 'https://www.safekorea.go.kr/safekorea-kor/em_m/emergency/emergency_eq4.html'
PUBLIC_LIST = 'https://www.safekorea.go.kr/safekorea-kor/nas-files/acmdfclty/44130.json'
SOURCE = '행정안전부 국민안전24 지진옥외대피장소 · 충청남도 천안시'


def fetch(channel=None):
    from playwright.sync_api import sync_playwright

    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True, channel=channel)
        try:
            page = browser.new_page(locale='ko-KR')
            page.goto(PAGE, wait_until='domcontentloaded')
            page.locator('#sido').select_option(label='충청남도')
            # 구별 항목이 아닌 시 단위 응답 하나에 두 구의 시설이 모두 담겨 있다.
            page.locator('#sgg').select_option(label='천안시')
            with page.expect_response(lambda r: r.url == PUBLIC_LIST) as pending:
                page.locator('button').filter(has_text='검색').click()
            response = pending.value
            if not response.ok:
                raise ValueError(f'천안시 지진옥외대피장소 조회 실패 HTTP {response.status}')
            rows = response.json()
            if not isinstance(rows, list) or not rows:
                raise ValueError('공개된 천안시 지진옥외대피장소 목록이 비어 있습니다.')
            page.wait_for_function(
                "n => Number(document.getElementById('total-num').textContent.trim()) === n",
                arg=len(rows))
            return rows, response.headers.get('last-modified')
        finally:
            browser.close()


def districts(grid):
    result = {row['code']: sh.make_valid(sh.geometry.shape(
        dict(type='MultiPolygon', coordinates=row['polygons'])))
        for region in grid['regions'].values() for row in region['rows'] if len(row['code']) == 5}
    if set(result) != {'44131', '44133'}:
        raise ValueError('천안시 두 구 경계 필요')
    return result


def prepare(rows, updated, boundaries):
    sites, names, coordinates = [], set(), set()
    coverage = Counter()
    for row in rows:
        if str(row['sggCd']) != '44130':
            raise ValueError('천안시 외 자료 혼입')
        name = (row['vtAcmdfcltyNm'] or '').strip()
        kind = (row['shelDivTypeNm'] or '').strip()
        lon, lat = float(row['lo']), float(row['la'])
        if not name or not kind or not isfinite(lon) or not isfinite(lat):
            raise ValueError('명칭, 구분 또는 좌표 확인 필요')
        codes = [code for code, geom in boundaries.items() if geom.covers(sh.Point(lon, lat))]
        if len(codes) != 1:
            raise ValueError('천안시 구 경계와 대피장소 좌표 대조 필요')
        if name in names or (lon, lat) in coordinates:
            raise ValueError('중복 명칭 또는 좌표 확인 필요')
        names.add(name)
        coordinates.add((lon, lat))
        coverage[codes[0]] += 1
        raw = row.get('fcltyAr')
        area = None if raw in (None, '') else float(str(raw).replace(',', ''))
        if area is not None and (not isfinite(area) or area <= 0):
            raise ValueError('시설면적 확인 필요')
        sites.append(dict(name=name, lon=lon, lat=lat, type=kind, area=area))
    if not sites or set(coverage) != set(boundaries):
        raise ValueError('천안시 두 구 중 누락된 대피장소 자료 확인 필요')
    return dict(source=SOURCE, url=PAGE, updated=updated, sites=sites), dict(coverage)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--channel', choices=('chrome', 'msedge'))
    parser.add_argument('--output', type=Path, default=ROOT/'.tmp/atlas-city/outdoor.json')
    args = parser.parse_args()
    areas = districts(grid_data())
    records, stamp = fetch(args.channel)
    output, counts = prepare(records, stamp, areas)
    write_json(args.output, output)
    print(output['updated'], len(output['sites']), counts, Counter(s['type'] for s in output['sites']))
